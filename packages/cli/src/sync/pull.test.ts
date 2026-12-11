import { rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import {
  domains,
  endpoints,
  findings,
  findingTemplates,
  perspectives,
  testItems,
} from "@riskarm/server/src/db/schema";
import { seedUsers } from "@riskarm/server/src/test/seed";
import { describe, expect, it } from "vitest";
import { admin, alice, bob, setupSync } from "../test/sync-harness";
import { pull, push, status, watch } from "./commands";
import { parseRecord, revisionKinds } from "./kinds";

const FINDING = "domains/10/findings/100.md";
const SECOND = "domains/10/findings/101.md";

async function setup(options?: Parameters<typeof setupSync>[0]) {
  const context = await setupSync(options);
  const { db } = context;
  await db.insert(domains).values({
    id: 10,
    name: "example",
    url: "https://example.com",
    createdAt: "2026-09-01T00:00:00.000Z",
  });
  await db.insert(endpoints).values({ id: 1, domainId: 10, method: "GET", path: "/search" });
  await db.insert(findings).values({
    id: 100,
    title: "XSS",
    domainId: 10,
    assignedUserId: alice.id,
    description: "説明",
    createdAt: "2026-09-02T00:00:00.000Z",
  });
  await db.insert(findingTemplates).values({ id: 1, title: "テンプレート" });
  return context;
}

const until = async (condition: () => Promise<boolean> | boolean) => {
  for (let i = 0; i < 1000 && !(await condition()); i++) {
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
};

describe("riskarm pull", () => {
  it("初回は全データをファイルにし、バージョンの記録を変更したユーザーと日時のコミットにする", async () => {
    const { context, send, log, read, run } = await setup();
    await send(alice, "PUT", "/api/findings/100", { title: "XSS（反射型）", version: 1 });
    await send(bob, "PUT", "/api/templates/1", { category: "入力値検証" });
    await send(alice, "PUT", "/api/findings/100", { description: "新しい説明", version: 2 });

    const result = await pull(context);

    expect(result.merge).toBe("updated");
    const history = await log();
    // 最後は、履歴を残さない種類（エンドポイントなど）をまとめたコミット
    expect(history.map((line) => line.split("|")[0])).toEqual([
      "Riskarm",
      "alice",
      "bob",
      "alice",
      "Riskarm",
    ]);
    expect(history.slice(1, 4).map((line) => line.split("|")[2])).toEqual([
      "finding/100 v2: title",
      "template/1 v2: category",
      "finding/100 v3: description",
    ]);
    // 日時は履歴の日時（UTC）。git のバージョンによっては、%aI の UTC が Z で出力される
    expect(history[1]).toMatch(/^alice\|\d{4}-\d{2}-\d{2}T[\d:]+(?:Z|\+00:00)\|/);

    const finding = parseRecord(revisionKinds.finding, await read(FINDING));
    expect(finding).toMatchObject({
      id: 100,
      version: 3,
      fields: { title: "XSS（反射型）", description: "新しい説明", assignedUserId: alice.id },
    });
    expect(await read("templates/1.md")).toContain("category: 入力値検証");
    expect(await read("domains/10/domain.md")).toContain("name: example");
    // 履歴の無い内容は、最初の記録より前のコミットにある
    expect(await run("show", "HEAD~4:domains/10/findings/100.md")).toContain("title: XSS\n");
    expect(await read("domains/10/endpoints/1.md")).toContain(
      'method: GET\norigin: ""\npath: /search',
    );
    expect(await read("users.yaml")).toContain("username: alice");
    expect(await run("status", "--porcelain")).toBe("");
  });

  it("2 回目からは前回より後の変更だけをコミットし、変更が無ければ何もコミットしない", async () => {
    const { context, send, log, read, run } = await setup();
    await pull(context);
    const before = await run("rev-parse", "HEAD");
    expect((await pull(context)).commits).toBe(0);
    expect(await run("rev-parse", "HEAD")).toBe(before);

    await send(bob, "PUT", "/api/domains/10", { name: "example2" });
    const created = await send(alice, "POST", "/api/domains/10/findings", { title: "新規" });
    await send(alice, "PUT", `/api/findings/${created.id}`, { title: "新規 2", version: 1 });
    const result = await pull(context);

    expect(result.commits).toBeGreaterThan(0);
    expect(await log("domains/10/domain.md")).toEqual([
      expect.stringMatching(/^Riskarm\|/),
      expect.stringMatching(/^bob\|.*\|domain\/10 v2: name$/),
    ]);
    // 新しい Finding は、作成時の内容と、その後の変更のコミットになる
    const path = `domains/10/findings/${created.id}.md`;
    expect((await log(path)).map((line) => line.split("|")[2])).toEqual([
      "取得: 履歴の無い内容",
      `finding/${created.id} v2: title`,
    ]);
    expect(await read(path)).toContain("title: 新規 2");
  });

  it("削除された Finding とドメインのファイルを、削除したユーザーのコミットで削除する", async () => {
    const { context, send, log, run } = await setup();
    await pull(context);

    await send(admin, "DELETE", "/api/findings/100");
    await pull(context);

    expect((await log(FINDING)).at(-1)).toMatch(/^admin\|.*\|finding\/100 v2: deleted$/);
    expect(await run("ls-files", "domains/10")).toBe(
      "domains/10/domain.md\ndomains/10/endpoints/1.md",
    );

    await send(admin, "DELETE", "/api/domains/10");
    await pull(context);
    expect(await run("ls-files", "domains")).toBe("");

    // 復元すると、ドメインと配下の Finding を今の内容で取得し直す
    await send(admin, "PUT", "/api/domains/10/restore");
    await send(admin, "PUT", "/api/findings/100/restore");
    await pull(context);
    expect((await run("ls-files", "domains")).split("\n")).toEqual([
      "domains/10/domain.md",
      "domains/10/endpoints/1.md",
      FINDING,
    ]);
  });

  it("削除されたテンプレートのファイルを削除する", async () => {
    const { context, send, run } = await setup();
    await pull(context);

    await send(admin, "DELETE", "/api/templates/1");
    await pull(context);

    expect(await run("ls-files", "templates")).toBe("");
  });

  it("ローカルで変更したファイルと重ならない変更は取り込み、ローカルの変更を残す", async () => {
    const { context, send, read, write, run } = await setup();
    await pull(context);
    const edited = (await read(FINDING)).replace("title: XSS", "title: ローカルの編集");
    await write(FINDING, edited);

    await send(bob, "PUT", "/api/templates/1", { title: "T2" });
    const result = await pull(context);

    expect(result.merge).toBe("updated");
    expect(await read("templates/1.md")).toContain("title: T2");
    expect(await read(FINDING)).toBe(edited);
    expect(await run("status", "--porcelain")).toBe(` M ${FINDING}`);
  });

  it("定期の取得（merge: false）は、サーバーの変更が編集中のファイルに重なると、作業ツリーを書き換えずに手順を示す", async () => {
    const { context, lines, send, read, write, run } = await setup();
    await pull(context);
    const edited = (await read(FINDING)).replace("title: XSS", "title: ローカルの編集");
    await write(FINDING, edited);
    const head = await run("rev-parse", "HEAD");

    await send(alice, "PUT", "/api/findings/100", { title: "サーバーの編集", version: 1 });
    await send(bob, "PUT", "/api/templates/1", { title: "T2" });
    const result = await pull(context, { merge: false });

    expect(result.merge).toBe("blocked");
    expect(await read(FINDING)).toBe(edited);
    expect(await read("templates/1.md")).toContain("title: テンプレート");
    expect(await run("rev-parse", "HEAD")).toBe(head);
    // 同期先のブランチには取得してある
    expect(await run("show", `riskarm:${FINDING}`)).toContain("title: サーバーの編集");
    expect(lines.join("\n")).toMatch(/riskarm pull/);
  });

  it("ローカルでコミットしていると止め、取り消し方を示す", async () => {
    const { context, write, run } = await setup();
    await pull(context);
    await write(FINDING, "x");
    await run("-c", "user.name=t", "-c", "user.email=t@example.com", "commit", "-qam", "local");

    await expect(pull(context)).rejects.toThrow(/git reset --soft riskarm/);
  });

  it("同期先ではない git リポジトリや、空ではないディレクトリでは実行しない", async () => {
    const { context, write, run } = await setup();
    await write("memo.txt", "x");
    await expect(pull(context)).rejects.toThrow(/空ではありません/);

    await run("init", "-q");
    await run("add", "memo.txt");
    await run("-c", "user.name=t", "-c", "user.email=t@example.com", "commit", "-qm", "first");
    await expect(pull(context)).rejects.toThrow(/同期先ではない/);
  });

  it("watch は取得を繰り返し、失敗を示して続け、中断の合図で止まる", async () => {
    const { context, lines, send, read, write, run } = await setup();
    const controller = new AbortController();
    const watching = watch(context, {
      interval: 0.01,
      fullInterval: 3600,
      signal: controller.signal,
    });
    const titleIs = (title: string) => async () =>
      (await read(FINDING).catch(() => "")).includes(`title: ${title}\n`);

    await until(titleIs("XSS"));
    await send(alice, "PUT", "/api/findings/100", { title: "2 回目", version: 1 });
    await until(titleIs("2 回目"));
    expect(await read(FINDING)).toContain("title: 2 回目");

    // ローカルのコミットがあると取得できない。内容を示し、取り消した後の取得で続ける
    await write(FINDING, "x");
    await run("-c", "user.name=t", "-c", "user.email=t@example.com", "commit", "-qam", "local");
    await until(() => lines.some((line) => line.includes("取得に失敗しました")));
    expect(lines.join("\n")).toMatch(/取得に失敗しました: ローカルに 1 件のコミット/);
    await run("reset", "-q", "--hard", "riskarm");
    await send(alice, "PUT", "/api/findings/100", { title: "3 回目", version: 2 });
    await until(titleIs("3 回目"));
    expect(await read(FINDING)).toContain("title: 3 回目");

    controller.abort();
    await watching;
  });

  it("watch は、取り込めない状態と取得の失敗を、同じ状態の間は 1 回だけ示し、git の英語の文面を表示しない", async () => {
    const { context, lines, send, read, write, run, requested, missing } = await setup();
    await pull(context);
    await write(FINDING, (await read(FINDING)).replace("title: XSS", "title: 手元の編集"));
    await send(alice, "PUT", "/api/findings/100", { title: "サーバーの編集", version: 1 });
    lines.length = 0;
    const controller = new AbortController();
    const watching = watch(context, {
      interval: 0.01,
      fullInterval: 3600,
      signal: controller.signal,
    });
    // 取得ごとに 1 回か 2 回読む。5 回読めば、2 回の取得を終えている
    const fetches = () => requested.filter((path) => path === "/api/sync/revisions").length;
    const start = fetches();

    await until(() => fetches() >= start + 5);
    expect(lines.filter((line) => line.includes("作業ツリーは更新していません"))).toHaveLength(1);
    expect(lines).toContain(`対象のファイル: ${FINDING}`);
    expect(lines.join("\n")).not.toMatch(/would be overwritten|error:/i);

    missing.add("/api/sync/revisions");
    const before = fetches();
    // 失敗する取得は 1 回だけ読む
    await until(() => fetches() >= before + 3);
    expect(lines.filter((line) => line.startsWith("取得に失敗しました"))).toHaveLength(1);

    // 取得に成功した後は、同じ失敗をもう一度示す
    missing.delete("/api/sync/revisions");
    await run("checkout", "--", FINDING);
    await until(() => lines.includes("Riskarm の変更を取り込みました"));
    missing.add("/api/sync/revisions");
    const failures = () => lines.filter((line) => line.startsWith("取得に失敗しました"));
    await until(() => failures().length >= 2);
    expect(failures()).toHaveLength(2);

    controller.abort();
    await watching;
  }, 30_000);

  it("status は取得だけを行い、ローカルの変更と取り込んでいない変更の数を示す", async () => {
    const { context, lines, send, read, write } = await setup();
    await pull(context);
    await write("templates/1.md", (await read("templates/1.md")).replace("テンプレート", "編集"));
    await send(alice, "PUT", "/api/findings/100", { title: "サーバーの編集", version: 1 });
    lines.length = 0;

    await status(context);

    expect(lines.join("\n")).toMatch(/ローカルの変更:\n M templates\/1\.md/);
    expect(lines.join("\n")).toMatch(/取り込んでいない Riskarm の変更が 1 件/);
    // 作業ツリーには取り込まない
    expect(await read(FINDING)).toContain("title: XSS\n");
  });

  it("取得の途中で保存された変更も、記録と内容をそろえて取得する", async () => {
    const { context, send, log, read, onceAfter } = await setup();
    // 今のバージョンを読み終えた後に、別のユーザーが保存する
    onceAfter("/api/sync/domains", () =>
      send(alice, "PUT", "/api/findings/100", { title: "途中の保存", version: 1 }),
    );

    await pull(context);

    expect(await read(FINDING)).toContain("version: 2\ntitle: 途中の保存\n");
    expect((await log(FINDING)).map((line) => line.split("|")[2])).toEqual([
      "取得: 履歴の無い内容",
      "finding/100 v2: title",
    ]);
  });

  it("取得の途中でドメインが削除されたら、読み終えていた配下の Finding を残さない", async () => {
    const { context, send, run, onceAfter } = await setup();
    await pull(context);
    const domain = await send(alice, "POST", "/api/domains", { name: "新規" });
    await send(alice, "POST", `/api/domains/${domain.id}/findings`, { title: "配下" });
    onceAfter("/api/sync/domains", () => send(admin, "DELETE", `/api/domains/${domain.id}`));

    await pull(context);

    expect(await run("ls-files", `domains/${domain.id}`)).toBe("");
  });

  it("Finding を編集した後にドメインが削除されたら、ファイルの削除はドメインを削除したユーザーのコミットにする", async () => {
    const { context, send, log } = await setup();
    await pull(context);
    await send(alice, "PUT", "/api/findings/100", { title: "編集", version: 1 });
    await send(admin, "DELETE", "/api/domains/10");

    await pull(context);

    expect((await log(FINDING)).at(-1)).toMatch(/^admin\|.*\|domain\/10 v2: deleted$/);
  });

  it("中断した実行が残したロックは外して続け、動いている実行のロックは外れるまで待つ", async () => {
    const { context, dir } = await setup();
    await pull(context);
    const lock = join(dir, ".git", "riskarm.lock");

    // 存在しないプロセスの ID
    await writeFile(lock, "2147483646\n");
    await expect(pull(context)).resolves.toMatchObject({ merge: "up-to-date" });

    await writeFile(lock, `${process.pid}\n`);
    let released = false;
    setTimeout(() => {
      released = true;
      void rm(lock);
    }, 300);
    await expect(pull(context)).resolves.toMatchObject({ merge: "up-to-date" });
    expect(released).toBe(true);
  });

  it("全件の読み直しでは、前の取得から変わった種類だけを読む", async () => {
    const { context, send, read, requested, missing } = await setup();
    await pull(context);
    const rowsRead = () =>
      requested.filter((path) => /^\/api\/(sync\/[a-z-]+s|users\/options)$/.test(path)).sort();
    const reset = () => {
      requested.length = 0;
    };

    reset();
    await pull(context);
    // バージョンの記録と、新しい対象の確認だけを読む
    expect(rowsRead()).toEqual([
      "/api/sync/domains",
      "/api/sync/findings",
      "/api/sync/revisions",
      "/api/sync/stamps",
      "/api/sync/templates",
    ]);

    // 全件を読み直さない取得を挟んでも、前に読んだ変更の回数を覚えている
    await pull(context, { full: false });
    await send(alice, "PUT", "/api/endpoints/1", { path: "/find", version: 1 });
    reset();
    await pull(context);
    // 未設定のセルのファイルを作るために、エンドポイント・ロール・セルは一緒に読む
    expect(rowsRead()).toEqual(
      expect.arrayContaining(["/api/sync/endpoints", "/api/sync/roles", "/api/sync/authz-cells"]),
    );
    expect(rowsRead()).not.toContain("/api/sync/test-items");
    expect(rowsRead()).not.toContain("/api/users/options");
    expect(await read("domains/10/endpoints/1.md")).toContain("path: /find");

    // 変更の回数を返さないサーバーでは、すべての種類を読む
    missing.add("/api/sync/stamps");
    reset();
    await pull(context);
    expect(rowsRead()).toEqual(
      expect.arrayContaining([
        "/api/sync/test-items",
        "/api/sync/attributes",
        "/api/users/options",
      ]),
    );
  });

  /** 2 つのドメインに診断項目を 1 件ずつ作成して取得する。testItemsRead は、前の呼び出しの後に送った診断項目の要求の URL を返す */
  async function setupTestItems() {
    const context = await setup();
    const { db, requestedUrls } = context;
    await db.insert(domains).values({ id: 20, name: "other", url: "https://other.example.com" });
    await db.insert(endpoints).values({ id: 2, domainId: 20, method: "GET", path: "/other" });
    await db.insert(perspectives).values({ id: 1, title: "SQLi" });
    await db.insert(testItems).values([
      { id: 1, domainId: 10, endpointId: 1, perspectiveId: 1 },
      { id: 2, domainId: 20, endpointId: 2, perspectiveId: 1 },
    ]);
    await pull(context.context);
    const testItemsRead = () => {
      const urls = requestedUrls.filter((url) => url.startsWith("/api/sync/test-items"));
      requestedUrls.length = 0;
      return urls;
    };
    testItemsRead();
    return { ...context, testItemsRead };
  }

  it("診断項目は、変更の回数が変わったドメインだけを読み直す", async () => {
    const { context, send, read, run, testItemsRead } = await setupTestItems();

    await send(alice, "PATCH", "/api/test-items/1", { progress: "WIP" });
    // 全件を読み直さない取得を挟んでも、前に読んだドメインごとの回数を状態に残す
    await pull(context, { full: false });
    await pull(context);

    expect(testItemsRead()).toEqual([
      expect.stringMatching(/^\/api\/sync\/test-items\?.*domainId=10/),
    ]);
    expect(await read("domains/10/test-items/1.md")).toContain("progress: WIP");
    expect(await run("ls-files", "domains/20/test-items")).toBe("domains/20/test-items/2.md");
  });

  it("ドメインの診断項目が 1 ページを超えると、診断観点と ID の組で続きを読む", async () => {
    const { context, db, read, run, pageLimit, testItemsRead } = await setupTestItems();
    await db.insert(endpoints).values({ id: 3, domainId: 10, method: "GET", path: "/list" });
    await db.insert(perspectives).values({ id: 2, title: "XSS" });
    // 診断観点と ID の順は 1, 4, 3, 5。ID の順と違うので、after だけでは続きを読めない
    await db.insert(testItems).values([
      { id: 3, domainId: 10, endpointId: 3, perspectiveId: 2 },
      { id: 4, domainId: 10, endpointId: 3, perspectiveId: 1 },
      { id: 5, domainId: 10, endpointId: 1, perspectiveId: 2 },
    ]);
    pageLimit.set("/api/sync/test-items", 1);

    await pull(context);

    expect(testItemsRead()).toContainEqual(expect.stringMatching(/afterPerspectiveId=2/));
    expect(await run("ls-files", "domains/10/test-items")).toBe(
      ["1", "3", "4", "5"].map((id) => `domains/10/test-items/${id}.md`).join("\n"),
    );
    expect(await read("domains/10/test-items/5.md")).toContain("perspectiveId: 2");
  });

  it("ドメインの削除と復元で、そのドメインの診断項目のファイルを削除し、戻す", async () => {
    const { context, send, run, testItemsRead } = await setupTestItems();

    await send(admin, "DELETE", "/api/domains/10");
    await pull(context);
    expect(testItemsRead()).toEqual([expect.stringMatching(/domainId=10/)]);
    expect(await run("ls-files", "domains/*/test-items/*")).toBe("domains/20/test-items/2.md");

    await send(admin, "PUT", "/api/domains/10/restore");
    await pull(context);
    expect(await run("ls-files", "domains/*/test-items/*")).toBe(
      "domains/10/test-items/1.md\ndomains/20/test-items/2.md",
    );
  });

  it("ドメインごとの回数を返さないサーバーでは、すべての診断項目を読む", async () => {
    const { context, send, read, rewrite, testItemsRead } = await setupTestItems();
    rewrite.set("/api/sync/stamps", ({ testItemsByDomain: _, ...body }) => body);

    await send(alice, "PATCH", "/api/test-items/2", { progress: "WIP" });
    await pull(context);

    expect(testItemsRead()).toEqual([expect.not.stringMatching(/domainId/)]);
    expect(await read("domains/20/test-items/2.md")).toContain("progress: WIP");
  });

  it("status は、同期先のブランチの上やサブディレクトリからでも同期先を壊さない", async () => {
    const { context, dir, lines, send, run } = await setup();
    await pull(context);
    await send(alice, "PUT", "/api/findings/100", { title: "サーバーの編集", version: 1 });

    await status({ ...context, dir: join(dir, "domains", "10") });
    expect(lines.join("\n")).toMatch(/取り込んでいない Riskarm の変更が 1 件/);

    await run("switch", "-q", "riskarm");
    await expect(status(context)).rejects.toThrow(/riskarm ブランチは Riskarm の内容の写し/);
    await run("switch", "-q", "--detach", "main");
    await expect(pull(context)).rejects.toThrow(/ブランチをチェックアウト/);
  });
});

describe("riskarm pull: 編集中のファイルへの取り込み", () => {
  it("両方で変更したファイルは、サーバーの変更を編集に重ね、version はサーバーの値にする", async () => {
    const { context, lines, send, read, write } = await setup();
    await pull(context);
    // version の直後の行を手元で変え、サーバーは離れた本文を変える
    await write(FINDING, (await read(FINDING)).replace("title: XSS", "title: 手元の編集"));
    await send(alice, "PUT", "/api/findings/100", { description: "サーバーの説明", version: 1 });
    await send(bob, "PUT", "/api/templates/1", { title: "T2" });

    expect((await pull(context)).merge).toBe("updated");
    const merged = await read(FINDING);
    expect(merged).toContain("title: 手元の編集");
    expect(merged).toContain("サーバーの説明");
    expect(merged).toContain("version: 2");
    expect(merged).not.toContain("<<<<<<<");
    expect(await read("templates/1.md")).toContain("title: T2");
    expect(lines.join("\n")).toMatch(/Riskarm で変わった項目: description/);
  });

  it("同じ行を両方で変えたときは、その行にだけ競合の印を残し、印を解消するまで次の取り込みを止める", async () => {
    const { context, lines, send, read, write } = await setup();
    await pull(context);
    await write(FINDING, (await read(FINDING)).replace("title: XSS", "title: 手元の編集"));
    await send(alice, "PUT", "/api/findings/100", { title: "サーバーの編集", version: 1 });

    await pull(context);
    const merged = await read(FINDING);
    expect(merged).toMatch(
      /<<<<<<< 手元の編集\ntitle: 手元の編集\n=======\ntitle: サーバーの編集\n>>>>>>> Riskarm/,
    );
    expect(merged.match(/<<<<<<</g)).toHaveLength(1);

    await send(alice, "PUT", "/api/findings/100", { description: "再度", version: 2 });
    lines.length = 0;
    expect((await pull(context)).merge).toBe("blocked");
    expect(await read(FINDING)).toBe(merged);
    expect(lines.join("\n")).toMatch(/競合の印/);
  });

  it("Riskarm で削除されたファイルの編集は残し、手元で削除したファイルは Riskarm の変更で戻す", async () => {
    const { context, lines, send, read, write, dir, db } = await setup();
    await db
      .insert(findings)
      .values({ id: 101, title: "SQLi", domainId: 10, assignedUserId: alice.id });
    await pull(context);
    const edited = (await read(FINDING)).replace("title: XSS", "title: 手元の編集");
    await write(FINDING, edited);
    await rm(join(dir, SECOND));
    await send(admin, "DELETE", "/api/findings/100");
    await send(alice, "PUT", "/api/findings/101", { title: "サーバーの編集", version: 1 });

    await pull(context);
    expect(await read(FINDING)).toBe(edited);
    expect(await read(SECOND)).toContain("title: サーバーの編集");
    expect(lines.join("\n")).toMatch(/Riskarm で削除されています/);
    expect(lines.join("\n")).toMatch(/削除を取り消しました/);
  });

  it("手元の内容が Riskarm と同じファイルと、Riskarm で別の ID に置き換わったファイルも取り込む", async () => {
    const { context, lines, send, read, write, run, db } = await setup();
    await pull(context);
    await write(FINDING, (await read(FINDING)).replace("説明", "手元の説明"));
    await send(alice, "PUT", "/api/findings/100", { description: "サーバーの説明", version: 1 });
    expect((await pull(context, { merge: false })).merge).toBe("blocked");
    await run("restore", "--source=riskarm", "--", FINDING);
    expect((await pull(context)).merge).toBe("updated");

    // 削除と、内容の似た作成は、git の差分では名前の変更に見える
    const edited = (await read(FINDING)).replace("title: XSS", "title: 手元の編集");
    await write(FINDING, edited);
    await send(admin, "DELETE", "/api/findings/100");
    await db.insert(findings).values({
      id: 101,
      title: "XSS",
      domainId: 10,
      assignedUserId: alice.id,
      description: "サーバーの説明",
    });
    lines.length = 0;
    expect((await pull(context)).merge).toBe("updated");
    expect(await read(FINDING)).toBe(edited);
    expect(lines.join("\n")).toMatch(/Riskarm で削除されています/);
  });

  it("push は、Riskarm の変更と項目が重ならないファイルを、重ねてからその実行で送る", async () => {
    const { context, send, read, write, db } = await setup();
    await pull(context);
    await write(FINDING, (await read(FINDING)).replace("title: XSS", "title: 手元の編集"));
    await send(alice, "PUT", "/api/findings/100", { description: "サーバーの説明", version: 1 });

    expect(await push(context, { paths: [], delete: false })).toEqual([
      expect.objectContaining({ path: FINDING, status: "sent" }),
    ]);
    expect(await db.select().from(findings).get()).toMatchObject({
      title: "手元の編集",
      description: "サーバーの説明",
    });
    const sent = await read(FINDING);
    expect(sent).toContain("title: 手元の編集");
    expect(sent).toContain("サーバーの説明");
  });

  it("隣り合う行の別の項目を手元と Riskarm で変えても、競合の印を付けずに重ねる", async () => {
    const { context, send, read, write } = await setup();
    await pull(context);
    await write(FINDING, (await read(FINDING)).replace("severity: その他", "severity: 高"));
    await send(alice, "PUT", "/api/findings/100", { feasibility: "中", version: 1 });

    expect((await pull(context)).merged).toEqual([
      expect.objectContaining({ path: FINDING, held: false }),
    ]);
    const merged = parseRecord(revisionKinds.finding, await read(FINDING));
    expect(merged).toMatchObject({ version: 2, fields: { severity: "高", feasibility: "中" } });
    expect(await read(FINDING)).not.toContain("<<<<<<<");
  });

  it("手元で書式だけを変えたファイルは、Riskarm の内容にして、重ねたファイルとしては示さない", async () => {
    const { context, send, read, write, run } = await setup();
    await pull(context);
    await write(FINDING, (await read(FINDING)).replace("title: XSS", "title:   'XSS'"));
    await send(alice, "PUT", "/api/findings/100", { description: "サーバーの説明", version: 1 });

    expect((await pull(context)).merged).toEqual([]);
    expect(await run("status", "--porcelain")).toBe("");
  });

  it("送信しないファイル（users.yaml）は、Riskarm の変更を編集に重ね、push で競合として示さない", async () => {
    const { context, db, read, write } = await setup();
    await pull(context);
    // Riskarm の変更（carol の追加）は末尾なので、先頭の行とは競合しない
    await write("users.yaml", `# メモ\n${await read("users.yaml")}`);
    await seedUsers(db, [{ id: 4, username: "carol", isAdmin: false }]);
    // バージョンの記録を持たない種類の編集があると、push はユーザーの一覧まで読み直す
    const endpoint = "domains/10/endpoints/1.md";
    await write(endpoint, (await read(endpoint)).replace("path: /search", "path: /find"));

    expect(await push(context, { paths: [], delete: false })).toEqual([
      expect.objectContaining({ path: endpoint, status: "sent" }),
    ]);
    const merged = await read("users.yaml");
    expect(merged).toMatch(/^# メモ\n/);
    expect(merged).toContain("username: carol");
    expect(merged).not.toContain("<<<<<<<");
  });

  it("送信しないファイルが Riskarm の変更と競合するときは、Riskarm の内容にして、手元の内容を git stash の一覧の外に残す", async () => {
    const { context, db, lines, read, write, run } = await setup();
    await pull(context);
    // ユーザーの stash は、取り込みの後も一覧の先頭に残り、pop で戻せる
    await write(FINDING, (await read(FINDING)).replace("title: XSS", "title: ユーザーの退避"));
    await run(
      ...["-c", "user.name=t", "-c", "user.email=t@example.com"],
      ...["stash", "push", "-m", "ユーザーの退避"],
    );
    const local = `${await read("users.yaml")}# メモ\n`;
    await write("users.yaml", local);
    await seedUsers(db, [{ id: 4, username: "carol", isAdmin: false }]);

    expect((await pull(context)).merged).toEqual([
      expect.objectContaining({ path: "users.yaml", held: false }),
    ]);
    const merged = await read("users.yaml");
    expect(merged).toContain("username: carol");
    expect(merged).not.toContain("# メモ");
    expect(await run("status", "--porcelain")).toBe("");
    expect(lines.join("\n")).toContain("git show refs/riskarm/kept:users.yaml");
    expect(`${await run("show", "refs/riskarm/kept:users.yaml")}\n`).toBe(local);
    expect(await run("stash", "list", "--format=%s")).toMatch(/^[^\n]*ユーザーの退避$/);
    await run("stash", "pop", "--quiet");
    expect(await read(FINDING)).toContain("title: ユーザーの退避");
    expect(await read("users.yaml")).toBe(merged);

    // 印を残さないので、次の取り込みは止まらず、中断した取り込みとしても示さない
    await seedUsers(db, [{ id: 5, username: "dave", isAdmin: false }]);
    lines.length = 0;
    expect((await pull(context)).merge).toBe("updated");
    expect(await read("users.yaml")).toContain("username: dave");
    expect(lines.join("\n")).not.toMatch(/中断/);
  });

  it("中断した取り込みの編集が git stash に残っていれば、警告する", async () => {
    const { context, lines, read, write, run } = await setup();
    await pull(context);
    await write(FINDING, (await read(FINDING)).replace("title: XSS", "title: 手元の編集"));
    await run(
      ...["-c", "user.name=t", "-c", "user.email=t@example.com"],
      ...["stash", "push", "-m", "riskarm: Riskarm の変更を取り込む前の編集"],
    );

    await pull(context);
    expect(lines.join("\n")).toMatch(/前回の取り込みが中断/);
  });

  it("手元で削除した送信しないファイルは、Riskarm で変更されると戻し、送信を案内しない", async () => {
    const { context, db, dir, read, run } = await setup();
    await pull(context);
    await rm(join(dir, "users.yaml"));
    await seedUsers(db, [{ id: 4, username: "carol", isAdmin: false }]);

    expect((await pull(context)).merged).toEqual([
      expect.objectContaining({ path: "users.yaml", held: false }),
    ]);
    expect(await read("users.yaml")).toContain("username: carol");
    expect(await run("status", "--porcelain")).toBe("");
  });

  it("push は、指定したパスの外で重ねたファイルを送らず、後で riskarm push で送信するように示す", async () => {
    const { context, lines, send, read, write, db } = await setup();
    await db
      .insert(findings)
      .values({ id: 101, title: "SQLi", domainId: 10, assignedUserId: alice.id });
    await pull(context);
    await write(FINDING, (await read(FINDING)).replace("title: XSS", "title: 手元の編集"));
    await write(SECOND, (await read(SECOND)).replace("title: SQLi", "title: 手元の SQLi"));
    await send(alice, "PUT", "/api/findings/101", { description: "サーバーの説明", version: 1 });

    expect(await push(context, { paths: [FINDING], delete: false })).toEqual([
      expect.objectContaining({ path: FINDING, status: "sent" }),
    ]);
    expect(lines.join("\n")).toMatch(
      new RegExp(`取り込み: ${SECOND}（.*送信していなければ riskarm push で送信します`),
    );
    const merged = await read(SECOND);
    expect(merged).toContain("title: 手元の SQLi");
    expect(merged).toContain("サーバーの説明");
  });

  it("項目として読めないファイルは、行ごとに重ねて送らず、読めない理由を示す", async () => {
    const { context, send, read, write } = await setup();
    await pull(context);
    await write(FINDING, (await read(FINDING)).replace("title: XSS", "title: XSS\nunknownKey: 1"));
    await send(alice, "PUT", "/api/findings/100", { description: "サーバーの説明", version: 1 });

    expect(await push(context, { paths: [], delete: false })).toEqual([
      expect.objectContaining({
        path: FINDING,
        status: "conflict",
        detail: expect.stringMatching(/unknownKey/),
      }),
    ]);
    const merged = await read(FINDING);
    expect(merged).toContain("unknownKey: 1");
    expect(merged).toContain("サーバーの説明");
  });

  it("両方で同じ項目を別の値に変えたファイルは送らず、競合の表示は指定したパスのファイルに限る", async () => {
    const { context, send, read, write, db } = await setup();
    await db
      .insert(findings)
      .values({ id: 101, title: "SQLi", domainId: 10, assignedUserId: alice.id });
    await pull(context);
    await write(FINDING, (await read(FINDING)).replace("説明", "手元の説明"));
    await write(SECOND, (await read(SECOND)).replace("title: SQLi", "title: 手元の編集"));
    await send(alice, "PUT", "/api/findings/101", { title: "サーバーの編集", version: 1 });

    expect(await push(context, { paths: [FINDING], delete: false })).toEqual([
      expect.objectContaining({ path: FINDING, status: "sent" }),
    ]);
    expect(await push(context, { paths: [SECOND], delete: false })).toEqual([
      expect.objectContaining({ path: SECOND, status: "invalid" }),
    ]);
    expect(await read(SECOND)).toContain("<<<<<<< 手元の編集");
  });
});
