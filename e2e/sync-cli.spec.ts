import { execFile, spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { expect, test } from "@playwright/test";
import { callApi, createDomain, loginAsRole } from "./helpers";

const run = promisify(execFile);
const CLI = join(import.meta.dirname, "../packages/cli/dist/cli.mjs");

test.beforeAll(async () => {
  // ビルドした CLI を、ユーザーと同じく node で起動する
  await run("pnpm", ["--filter", "@riskarm/cli", "build"]);
});

test("同期 CLI で取得した Finding を編集して送信し、履歴を git で調べられる", async ({
  page,
  baseURL,
}) => {
  await loginAsRole(page, "engineer");
  const { token } = await callApi<{ token: string }>(page, "POST", "/api/api-tokens", {
    name: `sync-e2e-${Date.now()}`,
    expiresInDays: 30,
  });
  const domain = await createDomain(page, `同期 ${Date.now()}`);
  const finding = await callApi<{ id: number; version: number }>(
    page,
    "POST",
    `/api/domains/${domain.id}/findings`,
    { title: "同期の前" },
  );
  await callApi(page, "PUT", `/api/findings/${finding.id}`, {
    description: "画面で書いた説明",
    version: finding.version,
  });

  const dir = await mkdtemp(join(tmpdir(), "riskarm-e2e-"));
  try {
    const env = { ...process.env, RISKARM_URL: baseURL, RISKARM_TOKEN: token };
    const riskarm = (...args: string[]) => run("node", [CLI, ...args], { cwd: dir, env });
    const git = async (...args: string[]) => (await run("git", args, { cwd: dir })).stdout.trim();

    await riskarm("pull");
    const path = `domains/${domain.id}/findings/${finding.id}.md`;
    const content = await readFile(join(dir, path), "utf8");
    expect(content).toContain("title: 同期の前");
    expect(content).toContain("<!-- riskarm:description -->\n画面で書いた説明\n");
    // 画面での変更は、変更したユーザーのコミットになっている
    expect(await git("log", "--format=%an|%s", "-1", "--", path)).toBe(
      `engineer|finding/${finding.id} v2: description`,
    );

    await writeFile(join(dir, path), content.replace("title: 同期の前", "title: 同期の後"));
    const { stdout } = await riskarm("push");
    expect(stdout).toContain(`送信: ${path}`);

    const updated = await callApi<{ title: string; version: number }>(
      page,
      "GET",
      `/api/findings/${finding.id}`,
    );
    expect(updated).toMatchObject({ title: "同期の後", version: 3 });
    expect(await git("status", "--porcelain")).toBe("");
    expect(await git("log", "--format=%s", "-1", "--", path)).toBe(
      `finding/${finding.id} v3: title`,
    );
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("riskarm api は応答だけを標準出力に出し、失敗の種類を終了コードで区別する", async ({
  page,
  baseURL,
}) => {
  await loginAsRole(page, "engineer");
  const { token } = await callApi<{ token: string }>(page, "POST", "/api/api-tokens", {
    name: `api-e2e-${Date.now()}`,
    expiresInDays: 30,
  });
  const domain = await createDomain(page, `API ${Date.now()}`);

  const dir = await mkdtemp(join(tmpdir(), "riskarm-e2e-"));
  try {
    const env = { ...process.env, RISKARM_URL: baseURL, RISKARM_TOKEN: token };
    const riskarm = (...args: string[]) => run("node", [CLI, ...args], { cwd: dir, env });

    const me = await riskarm("api", "GET", "/api/auth/check");
    expect(JSON.parse(me.stdout)).toMatchObject({ username: "engineer" });
    const routes = await riskarm("routes");
    expect(routes.stdout.split("\n")).toContain("GET /api/auth/check");

    // 同期先の中では書き込みの後に取得まで行う。取得の表示は標準出力に混ぜない
    await riskarm("pull");
    const imported = await riskarm(
      "api",
      "POST",
      `/api/domains/${domain.id}/endpoints/import`,
      "--json",
      JSON.stringify({ endpoints: [{ method: "GET", path: "/from-cli", source: "manual" }] }),
    );
    expect(JSON.parse(imported.stdout)).toMatchObject({ created: 1 });
    const { stdout: files } = await run("git", ["ls-files", `domains/${domain.id}/endpoints`], {
      cwd: dir,
    });
    expect(files.trim().split("\n")).toHaveLength(1);

    // 出力を受ける側（head など）が先に閉じても、例外で終了しない
    const closed = spawn("node", [CLI, "routes"], { cwd: dir, env });
    closed.stdout.destroy();
    let stderr = "";
    closed.stderr.on("data", (chunk) => {
      stderr += chunk;
    });
    const [code] = await once(closed, "close");
    expect({ code, stderr }).toEqual({ code: 0, stderr: "" });

    await expect(riskarm("api", "GET", "/api/findings/999999999")).rejects.toMatchObject({
      code: 1,
    });
    await expect(riskarm("api", "FETCH", "/api/auth/check")).rejects.toMatchObject({ code: 2 });
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
