import { mkdir, rename, unlink } from "node:fs/promises";
import { join } from "node:path";
import {
  authzCells,
  authzSplitEndpoints,
  domainCredentials,
  domainRoles,
  domains,
  endpoints,
  findings,
  findingTemplates,
  flowSteps,
  flows,
  perspectives,
  scanRuns,
  testItems,
} from "@riskarm/server/src/db/schema";
import { createTemplateSchema } from "@riskarm/shared";
import { describe, expect, it } from "vitest";
import { admin, alice, bob, setupSync } from "../test/sync-harness";
import { newFile, pull, push, status } from "./commands";
import { NEW_FILE_FIELDS } from "./fields";
import { kinds } from "./kinds";

const FINDING = "domains/10/findings/100.md";
const BOBS_FINDING = "domains/10/findings/101.md";
const TEMPLATE = "templates/1.md";
const DOMAIN = "domains/10/domain.md";

async function setup(options?: Parameters<typeof setupSync>[0]) {
  const context = await setupSync(options);
  const { db } = context;
  await db.insert(domains).values({
    id: 10,
    name: "example",
    url: "https://example.com",
    startDate: "2026-10-01",
    endDate: "2026-10-31",
  });
  await db.insert(endpoints).values({ id: 1, domainId: 10, method: "GET", path: "/search" });
  await db.insert(findings).values([
    { id: 100, title: "XSS", domainId: 10, assignedUserId: alice.id, description: "説明" },
    { id: 101, title: "SQLi", domainId: 10, assignedUserId: bob.id },
  ]);
  await db.insert(findingTemplates).values({ id: 1, title: "テンプレート" });
  await pull(context.context);
  context.lines.length = 0;

  /** ファイルの文字列を置き換える。置き換える文字列が無ければ、テストの誤りとして失敗させる */
  const edit = async (path: string, from: string, to: string) => {
    const content = await context.read(path);
    if (!content.includes(from)) throw new Error(`${path} に ${from} がありません`);
    await context.write(path, content.replace(from, to));
  };
  const finding = async (id: number) =>
    (await db.select().from(findings)).find((row) => row.id === id);
  const statusOf = (outcomes: Awaited<ReturnType<typeof push>>) =>
    Object.fromEntries(outcomes.map((outcome) => [outcome.path, outcome.status]));
  return { ...context, edit, finding, statusOf };
}

const all = { paths: [], delete: false };

/** 削除していないロールの ID を、並び順に並べる */
const orderedRoleIds = async (db: Awaited<ReturnType<typeof setupSync>>["db"]) =>
  (await db.select().from(domainRoles))
    .filter((role) => !role.deleted)
    .sort((left, right) => left.sortOrder - right.sortOrder)
    .map(({ id }) => id);

describe("riskarm push", () => {
  it("変わった項目だけを取得したときのバージョンで送り、送信後はサーバーの内容と履歴に一致する", async () => {
    const { context, edit, finding, log, run, statusOf } = await setup();
    await edit(FINDING, "title: XSS", "title: XSS（反射型）");
    await edit(FINDING, "説明\n", "新しい説明\n2 行目\n");

    const outcomes = await push(context, all);

    expect(statusOf(outcomes)).toEqual({ [FINDING]: "sent" });
    expect(await finding(100)).toMatchObject({
      title: "XSS（反射型）",
      description: "新しい説明\n2 行目",
      version: 2,
    });
    expect(await run("status", "--porcelain")).toBe("");
    // 送信した変更は、トークンのユーザーのコミットとして履歴に入る
    expect((await log(FINDING)).at(-1)).toMatch(/^alice\|.*\|finding\/100 v2: title, description$/);
    expect(statusOf(await push(context, all))).toEqual({});
  });

  it("サーバーでも変更されたファイルは送らず、他のファイルは送る", async () => {
    const { context, edit, finding, send, read, db, statusOf } = await setup();
    await edit(FINDING, "title: XSS", "title: ローカル");
    await edit(TEMPLATE, "title: テンプレート", "title: T2");
    await send(alice, "PUT", "/api/findings/100", { title: "サーバー", version: 1 });

    const outcomes = await push(context, all);

    expect(statusOf(outcomes)).toEqual({ [FINDING]: "conflict", [TEMPLATE]: "sent" });
    expect((await finding(100))?.title).toBe("サーバー");
    expect((await db.select().from(findingTemplates).get())?.title).toBe("T2");
    expect(await read(FINDING)).toContain("title: ローカル");
    // 同じ行を両方で変えたので、取り込んだファイルに競合の印が残る。解消するまで送らず、送信済みのファイルも送らない
    expect(await read(FINDING)).toContain("<<<<<<< 手元の編集");
    expect(statusOf(await push(context, all))).toEqual({ [FINDING]: "invalid" });
    expect((await db.select().from(findingTemplates).get())?.version).toBe(2);
  });

  it("進捗とレビュアーは専用の API に、段の数だけ分けて送る", async () => {
    const { context, edit, finding, statusOf } = await setup();
    await edit(FINDING, "status: NOT_STARTED", "status: COMPLETED");
    await edit(FINDING, "reviewerUserId: null", `reviewerUserId: ${bob.id}`);
    await edit(FINDING, "title: XSS", "title: XSS2");

    expect(statusOf(await push(context, all))).toEqual({ [FINDING]: "sent" });

    expect(await finding(100)).toMatchObject({
      title: "XSS2",
      status: "COMPLETED",
      reviewerUserId: bob.id,
      // 本文、レビュアー、進捗 2 段
      version: 5,
    });
  });

  it("権限の無い変更は失敗として示し、他のファイルは送る", async () => {
    const { context, edit, finding, lines, statusOf } = await setup();
    await edit(BOBS_FINDING, "title: SQLi", "title: 他人の Finding");
    await edit(FINDING, "title: XSS", "title: 自分の Finding");

    const outcomes = await push(context, all);

    expect(statusOf(outcomes)).toEqual({ [BOBS_FINDING]: "failed", [FINDING]: "sent" });
    expect((await finding(101))?.title).toBe("SQLi");
    expect(lines.join("\n")).toMatch(
      /失敗: domains\/10\/findings\/101\.md（.*担当者または管理者のみ/,
    );
  });

  it("管理者のトークンは、担当していない Finding も送れる", async () => {
    const { context, edit, finding, statusOf } = await setup({
      tokenUser: admin,
      adminToken: true,
    });
    await edit(BOBS_FINDING, "title: SQLi", "title: 管理者の編集");
    await edit(BOBS_FINDING, `assignedUserId: ${bob.id}`, `assignedUserId: ${alice.id}`);

    expect(statusOf(await push(context, all))).toEqual({ [BOBS_FINDING]: "sent" });

    expect(await finding(101)).toMatchObject({ title: "管理者の編集", assignedUserId: alice.id });
  });

  it("検証に失敗したファイルは、理由をすべて示して送らない", async () => {
    const { context, edit, write, finding, db, lines, statusOf } = await setup();
    await edit(FINDING, "severity: その他", "severity: 最高");
    await edit(FINDING, "title: XSS", 'title: ""');
    await edit(BOBS_FINDING, "version: 1", "version: 9");
    await edit(TEMPLATE, "title: テンプレート", "title: T2\nunknownKey: 1");
    await write(DOMAIN, "---\nid: [\n---\n");

    const outcomes = await push(context, all);

    expect(statusOf(outcomes)).toEqual({
      [FINDING]: "invalid",
      [BOBS_FINDING]: "invalid",
      [TEMPLATE]: "invalid",
      [DOMAIN]: "invalid",
    });
    const output = lines.join("\n");
    expect(output).toMatch(/100\.md（.*title: .*severity: /);
    expect(output).toMatch(/101\.md（version は変更できません）/);
    expect(output).toMatch(/templates\/1\.md（template に無い項目です: unknownKey）/);
    expect(output).toMatch(/domain\.md（frontmatter を YAML として読めません/);
    expect((await finding(100))?.version).toBe(1);
    expect((await db.select().from(findingTemplates).get())?.version).toBe(1);
  });

  it("数字でない名前のファイルを作成し、ID の名前に改名する", async () => {
    const { context, write, read, run, db, statusOf } = await setup();
    await write(
      "domains/10/findings/new-csrf.md",
      "---\ntitle: CSRF\nseverity: 中\nfeasibility: 中\n---\n<!-- riskarm:description -->\nトークンが無い\n",
    );
    await write("templates/new.md", "---\ntitle: 新しいテンプレート\n---\n");

    const outcomes = await push(context, all);

    const created = (await db.select().from(findings)).find((row) => row.title === "CSRF");
    expect(created).toMatchObject({ description: "トークンが無い", assignedUserId: alice.id });
    const path = `domains/10/findings/${created?.id}.md`;
    expect(statusOf(outcomes)).toEqual({ [path]: "sent", "templates/2.md": "sent" });
    expect(await read(path)).toContain(`id: ${created?.id}\nversion: 1\ntitle: CSRF`);
    expect(await run("status", "--porcelain")).toBe("");
    // もう一度送っても二重に作成しない
    expect(statusOf(await push(context, all))).toEqual({});
    expect(await db.select().from(findings)).toHaveLength(3);
  });

  it("新規のファイルに書けない項目と、数字の名前の新規のファイルは検証エラーにする", async () => {
    const { context, write, lines, statusOf } = await setup();
    await write("domains/10/findings/new-a.md", "---\nid: 5\ntitle: A\nstatus: WIP\n---\n");
    await write("domains/10/findings/999.md", "---\ntitle: B\n---\n");
    await write("domains/10/findings/new-b.md", "---\ntitle: C\nstatus: UNKNOWN\n---\n");

    const outcomes = await push(context, all);

    expect(statusOf(outcomes)).toEqual({
      "domains/10/findings/new-a.md": "invalid",
      "domains/10/findings/999.md": "invalid",
      "domains/10/findings/new-b.md": "invalid",
    });
    expect(lines.join("\n")).toMatch(/new-a\.md（新規のファイルには id を書けません/);
    expect(lines.join("\n")).toMatch(/999\.md（数字の名前は取得したファイルに使います/);
    expect(lines.join("\n")).toMatch(/new-b\.md（status: .*のいずれかにしてください/);
  });

  it("削除したファイルは --delete を付けたときだけ送り、権限が無ければ失敗として示す", async () => {
    const { context, dir, finding, run, statusOf } = await setup();
    await unlink(join(dir, FINDING));

    expect(statusOf(await push(context, all))).toEqual({ [FINDING]: "skipped" });
    expect((await finding(100))?.deleted).toBe(false);

    // --delete だけでは送らない。削除するファイルのパスを指定したときだけ送る
    // （ディレクトリの指定や指定なしでは、移しただけのファイルを削除しかねない）
    for (const paths of [[], ["domains/10/findings"], ["domains"]]) {
      expect(statusOf(await push(context, { paths, delete: true }))).toEqual({
        [FINDING]: "skipped",
      });
    }
    expect((await finding(100))?.deleted).toBe(false);

    // 一般のトークンは削除できない
    expect(statusOf(await push(context, { paths: [FINDING], delete: true }))).toEqual({
      [FINDING]: "failed",
    });
    expect((await finding(100))?.deleted).toBe(false);
    await run("restore", FINDING);
    expect(await run("status", "--porcelain")).toBe("");
  });

  it("管理者のトークンは --delete で Finding とテンプレートを削除できる", async () => {
    const { context, dir, finding, db, run, statusOf } = await setup({
      tokenUser: admin,
      adminToken: true,
    });
    await unlink(join(dir, FINDING));
    await unlink(join(dir, TEMPLATE));

    const outcomes = await push(context, { paths: [FINDING, TEMPLATE], delete: true });

    expect(statusOf(outcomes)).toEqual({ [FINDING]: "sent", [TEMPLATE]: "sent" });
    expect((await finding(100))?.deleted).toBe(true);
    expect((await db.select().from(findingTemplates).get())?.deleted).toBe(true);
    expect(await run("status", "--porcelain")).toBe("");
    expect(await run("ls-files", FINDING, TEMPLATE)).toBe("");
  });

  it("ドメインの基本情報と報告書の設定を、それぞれの API とバージョンで送る", async () => {
    const { context, edit, db, run, statusOf } = await setup();
    await edit(DOMAIN, "name: example", "name: example2");
    await edit(DOMAIN, "reportLayout: standard", "reportLayout: cover");

    expect(statusOf(await push(context, all))).toEqual({ [DOMAIN]: "sent" });

    expect(await db.select().from(domains).get()).toMatchObject({
      name: "example2",
      reportLayout: "cover",
      version: 3,
      reportConfigVersion: 2,
    });
    expect(await run("status", "--porcelain")).toBe("");
  });

  it("同期先の最上位（.）を指定するとすべての変更を送り、変更の無いパスの指定は示す", async () => {
    const { context, edit, lines, statusOf } = await setup();
    await edit(FINDING, "title: XSS", "title: A");

    expect(statusOf(await push(context, { paths: ["templates"], delete: false }))).toEqual({});
    expect(lines.join("\n")).toMatch(/templates に変更はありません/);

    expect(statusOf(await push(context, { paths: ["."], delete: false }))).toEqual({
      [FINDING]: "sent",
    });
  });

  it("作業ツリーにも取得した内容にも無いパスと、同期先の外のパスを指定すると、取得の前にエラーにする", async () => {
    const { context, dir, edit, requested, statusOf } = await setup();
    await edit(FINDING, "title: XSS", "title: A");
    await unlink(join(dir, TEMPLATE));
    requested.length = 0;

    for (const path of ["domains/10/findings/999.md", "domain", "../outside"]) {
      await expect(push(context, { paths: [path], delete: false })).rejects.toThrow(path);
    }
    expect(requested).toEqual([]);

    // 削除したファイルとそのディレクトリは、取得した内容にあるので指定できる
    expect(
      statusOf(
        await push(context, { paths: ["templates/", "domains/10/findings"], delete: false }),
      ),
    ).toEqual({ [TEMPLATE]: "skipped", [FINDING]: "sent" });
  });

  it("本文に id: の行がある別のファイルや、同期先と同じ内容のファイルがあっても、指定した削除を送る", async () => {
    const { context, dir, db, write, statusOf } = await setup({
      tokenUser: admin,
      adminToken: true,
    });
    await write(
      "domains/10/findings/new-idor.md",
      "---\ntitle: IDOR\n---\n<!-- riskarm:description -->\nパラメータを\nid: 1\nに変える\n",
    );
    await unlink(join(dir, TEMPLATE));

    const outcomes = await push(context, { paths: [TEMPLATE], delete: true });

    expect(statusOf(outcomes)).toEqual({ [TEMPLATE]: "sent" });
    expect((await db.select().from(findingTemplates).get())?.deleted).toBe(true);
  });

  it("指定したパスの変更だけを送る", async () => {
    const { context, edit, finding, db, statusOf } = await setup();
    await edit(FINDING, "title: XSS", "title: A");
    await edit(TEMPLATE, "title: テンプレート", "title: T2");

    expect(statusOf(await push(context, { paths: ["domains/10/"], delete: false }))).toEqual({
      [FINDING]: "sent",
    });

    expect((await finding(100))?.title).toBe("A");
    expect((await db.select().from(findingTemplates).get())?.title).toBe("テンプレート");
  });

  it("送信の後に取り込みの前で中断していても、同じ変更をもう一度送らない", async () => {
    const { context, api, edit, finding, run, statusOf } = await setup();
    await edit(FINDING, "title: XSS", "title: 送信済み");
    // 送信だけが済んだ状態（同期先にも作業中のブランチにも取り込んでいない）
    await api.json("PUT", "/api/findings/100", { json: { title: "送信済み", version: 1 } });

    expect(statusOf(await push(context, all))).toEqual({});

    expect((await finding(100))?.version).toBe(2);
    expect(await run("status", "--porcelain")).toBe("");
  });

  it("競合の印が残るファイルと、同期の対象ではないファイルは送らない", async () => {
    const { context, write, read, statusOf } = await setup();
    await write(
      FINDING,
      `<<<<<<< Updated upstream\n${await read(FINDING)}=======\n>>>>>>> Stashed changes\n`,
    );
    await write("notes.txt", "メモ");

    expect(statusOf(await push(context, all))).toEqual({
      [FINDING]: "invalid",
      "notes.txt": "skipped",
    });
  });
});

describe("riskarm push: 送信の後の失敗と、ファイルの操作", () => {
  it("送信の後の取得に失敗しても結果を示し、次の実行でサーバーの内容に置き換える", async () => {
    const { context, lines, edit, write, read, run, onceAfter, failNextSync, statusOf } =
      await setup();
    // サーバーは前後の空白を除いて保存する
    await edit(FINDING, "title: XSS", 'title: "XSS2 "');
    await write("domains/10/findings/new-a.md", "---\ntitle: 新規\n---\n");
    onceAfter("/api/domains/10/findings", async () => failNextSync());

    await expect(push(context, all)).rejects.toThrow(/接続が切れました/);

    expect(lines.join("\n")).toMatch(/送信: domains\/10\/findings\/100\.md/);
    expect(lines.join("\n")).toMatch(/送信: .* → domains\/10\/findings\/102\.md（作成）/);

    // 送信済みのファイルを競合として扱わず、サーバーが保存した内容にする
    expect(statusOf(await push(context, all))).toEqual({});
    expect(await read(FINDING)).toContain("version: 2\ntitle: XSS2\n");
    expect(await read("domains/10/findings/102.md")).toContain("id: 102\nversion: 1\ntitle: 新規");
    expect(await run("status", "--porcelain")).toBe("");
  });

  it("送信の後に編集したファイルは、次の実行で上書きしない", async () => {
    const { context, edit, read, onceAfter, failNextSync, statusOf } = await setup();
    await edit(FINDING, "title: XSS", "title: 1 回目");
    onceAfter("/api/findings/100", async () => failNextSync());
    await expect(push(context, all)).rejects.toThrow(/接続が切れました/);

    await edit(FINDING, "title: 1 回目", "title: 2 回目");

    expect(statusOf(await push(context, all))).toEqual({ [FINDING]: "conflict" });
    expect(await read(FINDING)).toContain("title: 2 回目");
  });

  it("作成した ID の名前のファイルが既にあっても、そのファイルを上書きしない", async () => {
    const { context, write, read, db, statusOf } = await setup();
    const draft = "---\ntitle: 下書き\n---\n";
    await write("domains/10/findings/102.md", draft);
    await write("domains/10/findings/new-a.md", "---\ntitle: 新規\n---\n");

    const outcomes = await push(context, all);

    expect(statusOf(outcomes)).toMatchObject({ "domains/10/findings/102.md": "sent" });
    expect(await read("domains/10/findings/102.md")).toBe(draft);
    expect((await db.select().from(findings)).map((row) => row.title)).toContain("新規");
    // 作成済みのファイルは残さない（もう一度送っても二重に作成しない）
    await push(context, all);
    expect(await db.select().from(findings)).toHaveLength(3);
  });

  it("ファイルの名前を変えて --delete を付けても、削除を送らない", async () => {
    const { context, dir, db, lines, statusOf } = await setup({
      tokenUser: admin,
      adminToken: true,
    });
    await rename(join(dir, TEMPLATE), join(dir, "templates/xss-template.md"));

    const outcomes = await push(context, {
      paths: [TEMPLATE, "templates/xss-template.md"],
      delete: true,
    });

    expect(statusOf(outcomes)).toEqual({
      [TEMPLATE]: "invalid",
      "templates/xss-template.md": "invalid",
    });
    expect(await db.select().from(findingTemplates)).toHaveLength(1);
    expect(lines.join("\n")).toMatch(/templates\/1\.md（同じ id のファイルが別の名前にあります/);
  });

  it("ファイルを数字の名前に変えたり別のディレクトリに移しても、--delete で削除を送らない", async () => {
    const { context, dir, db, finding, statusOf } = await setup({
      tokenUser: admin,
      adminToken: true,
    });
    await db.insert(domains).values({ id: 11, name: "other", url: "https://other.example.com" });
    await pull(context);
    await rename(join(dir, FINDING), join(dir, "domains/10/findings/200.md"));
    await mkdir(join(dir, "domains/11/findings"), { recursive: true });
    await rename(join(dir, BOBS_FINDING), join(dir, "domains/11/findings/101.md"));

    const outcomes = await push(context, { paths: [FINDING, BOBS_FINDING], delete: true });

    expect(Object.values(statusOf(outcomes))).toEqual(["invalid", "invalid"]);
    expect((await finding(100))?.deleted).toBe(false);
    expect((await finding(101))?.deleted).toBe(false);
  });

  it("同期の対象ではない場所や別の種類の場所に移したファイル、読めなくなったファイルも、削除として送らない", async () => {
    const { context, dir, db, send, read, write, finding, statusOf } = await setup({
      tokenUser: admin,
      adminToken: true,
    });
    // Finding 100 と同じ ID のテンプレート
    await db.insert(findingTemplates).values({ id: 100, title: "ID が Finding と同じ" });
    const third = await send(alice, "POST", "/api/domains/10/findings", { title: "3 件目" });
    await pull(context);
    const thirdPath = `domains/10/findings/${third.id}.md`;
    await mkdir(join(dir, "backup"), { recursive: true });
    await rename(join(dir, thirdPath), join(dir, "backup/finding.md"));
    // 改行を CRLF に変えて移すと、frontmatter として読めなくなる
    await write("moved.md", (await read(BOBS_FINDING)).replaceAll("\n", "\r\n"));
    await unlink(join(dir, BOBS_FINDING));
    // 同じ ID の、取得済みの別の種類のファイルの上に移す
    await rename(join(dir, FINDING), join(dir, "templates/100.md"));

    const deleted = [thirdPath, BOBS_FINDING, FINDING];
    const outcomes = await push(context, { paths: deleted, delete: true });

    expect(statusOf(outcomes)).toEqual(
      Object.fromEntries(deleted.map((path) => [path, "invalid"])),
    );
    for (const id of [100, 101, third.id as number]) {
      expect((await finding(id))?.deleted, String(id)).toBe(false);
    }
    expect(await db.select().from(findingTemplates)).toHaveLength(2);
  });

  it("送信した直後にサーバーで削除されたファイルは、取得した内容に無いことを示す", async () => {
    const { context, lines, edit, send, onceAfter, statusOf } = await setup();
    await edit(FINDING, "title: XSS", "title: 送信");
    onceAfter("/api/findings/100", () => send(admin, "DELETE", "/api/findings/100"));

    expect(statusOf(await push(context, all))).toEqual({ [FINDING]: "sent" });

    expect(lines.join("\n")).toMatch(
      /警告: 送信した domains\/10\/findings\/100\.md が、取得した内容にありません/,
    );
  });

  it("取得する内容と同じ名前の未追跡のファイルがあるときは、移してから取得する手順を示す", async () => {
    const { context, lines, write, read, send, statusOf } = await setup();
    const draft = "---\ntitle: 下書き\n---\n";
    await write("domains/10/findings/102.md", draft);
    await send(alice, "POST", "/api/domains/10/findings", { title: "他のユーザーが作成" });

    expect((await pull(context)).merge).toBe("blocked");

    expect(lines.join("\n")).toMatch(/domains\/10\/findings\/102\.md/);
    expect(lines.join("\n")).toMatch(/同期先の外に移してから riskarm pull/);
    expect(lines.join("\n")).not.toMatch(/git stash/);
    expect(await read("domains/10/findings/102.md")).toBe(draft);
    lines.length = 0;
    expect(statusOf(await push(context, all))).toEqual({
      "domains/10/findings/102.md": "conflict",
    });
    expect(lines.join("\n")).toMatch(/102\.md（.*同期先の外に移してから/);
  });

  it("定期の取得は、未追跡のファイルで止めたとき、取得する内容と同じ名前の新しいファイルだけを示す", async () => {
    const { context, lines, write, edit, send } = await setup();
    await write("domains/10/findings/102.md", "---\ntitle: 下書き\n---\n");
    await edit(FINDING, "title: XSS", "title: 手元の編集");
    await send(alice, "PUT", "/api/findings/100", { title: "サーバーの編集", version: 1 });
    await send(alice, "POST", "/api/domains/10/findings", { title: "他のユーザーが作成" });

    expect((await pull(context, { merge: false })).merge).toBe("blocked");

    expect(lines.join("\n")).toMatch(/同期先の外に移してから/);
    expect(lines).toContain("対象のファイル: domains/10/findings/102.md");
  });

  it("サーバーと同じ項目の未追跡のファイルは、競合にせずサーバーの内容に置き換える", async () => {
    const { context, write, send, run, statusOf } = await setup();
    await send(alice, "POST", "/api/templates", { title: "他のユーザーが作成" });
    await status(context);
    // 取得した内容と項目が同じで、書式だけが違う
    const remote = await run("show", "riskarm:templates/2.md");
    await write("templates/2.md", `${remote.replace("title: ", "title:   ")}\n`);

    expect(statusOf(await push(context, all))).toEqual({});

    expect(await run("status", "--porcelain")).toBe("");
  });

  it("サブディレクトリから、相対パスを指定して送れる", async () => {
    const { context, dir, edit, finding, statusOf } = await setup();
    await edit(FINDING, "title: XSS", "title: A");
    await edit(TEMPLATE, "title: テンプレート", "title: T2");

    const outcomes = await push(
      { ...context, dir: join(dir, "domains/10") },
      { paths: ["findings/100.md"], delete: false },
    );

    expect(statusOf(outcomes)).toEqual({ [FINDING]: "sent" });
    expect((await finding(100))?.title).toBe("A");
  });

  it("取得したファイルから項目の行を消したら、検証エラーにする", async () => {
    const { context, edit, db, lines, statusOf } = await setup();
    await edit(TEMPLATE, "title: テンプレート\n", "");
    await edit(DOMAIN, "startDate: 2026-10-01", "startDate: null");

    expect(statusOf(await push(context, all))).toEqual({
      [TEMPLATE]: "invalid",
      [DOMAIN]: "invalid",
    });

    expect(lines.join("\n")).toMatch(/templates\/1\.md（title の行がありません/);
    expect((await db.select().from(findingTemplates).get())?.version).toBe(1);
  });

  it("index から外したファイルや ./ で始まるパスの指定でも、1 回だけ送る", async () => {
    const { context, edit, run, finding, statusOf } = await setup();
    await edit(FINDING, "title: XSS", "title: A");
    await run("rm", "-q", "--cached", FINDING);

    expect(
      statusOf(await push(context, { paths: ["./domains/10/findings"], delete: false })),
    ).toEqual({
      [FINDING]: "sent",
    });

    expect((await finding(100))?.version).toBe(2);
  });

  it("本文の ======= の行（見出しの下線）を競合の印として扱わない", async () => {
    const { context, edit, finding, statusOf } = await setup();
    await edit(FINDING, "説明\n", "見出し\n=======\n本文\n");

    expect(statusOf(await push(context, all))).toEqual({ [FINDING]: "sent" });

    expect((await finding(100))?.description).toBe("見出し\n=======\n本文");
  });

  it("git add した新規のファイルも、作成の後に差分を残さない", async () => {
    const { context, write, run, statusOf } = await setup();
    await write("templates/new.md", "---\ntitle: 新規\n---\n");
    await run("add", "templates/new.md");

    expect(statusOf(await push(context, all))).toEqual({ "templates/2.md": "sent" });

    expect(await run("status", "--porcelain")).toBe("");
  });

  it("書式だけを変えたファイルは送らず、元の書式に戻したことを示す", async () => {
    const { context, edit, finding, run, statusOf } = await setup();
    await edit(FINDING, "title: XSS", "title:   'XSS'");

    expect(statusOf(await push(context, all))).toEqual({ [FINDING]: "unchanged" });

    expect((await finding(100))?.version).toBe(1);
    expect(await run("status", "--porcelain")).toBe("");
  });

  it("紐づける診断項目を変えたときも、発生箇所はファイルに書いたとおりにする", async () => {
    const { context, db, edit, read, statusOf } = await setup();
    await db.insert(perspectives).values({ id: 1, title: "SQLi" });
    await db.insert(testItems).values({ id: 1, domainId: 10, endpointId: 1, perspectiveId: 1 });
    await edit(FINDING, "testItemIds: []", "testItemIds: [1]");

    expect(statusOf(await push(context, all))).toEqual({ [FINDING]: "sent" });

    // サーバーは、発生箇所を省略した要求では診断項目のエンドポイントを発生箇所に加える
    expect(await read(FINDING)).toContain("locations: []\ntestItemIds:\n  - 1\n");
  });
});

describe("riskarm push: バージョンの記録を持たない種類", () => {
  async function setupPlain(options?: Parameters<typeof setupSync>[0]) {
    const context = await setupSync(options);
    const { db } = context;
    await db.insert(domains).values({ id: 10, name: "example", url: "https://example.com" });
    await db.insert(endpoints).values({ id: 1, domainId: 10, method: "GET", path: "/search" });
    await db.insert(domainRoles).values({ id: 1, domainId: 10, name: "一般" });
    await db.insert(perspectives).values({ id: 1, title: "SQLi" });
    await db
      .insert(testItems)
      .values({ id: 1, domainId: 10, endpointId: 1, perspectiveId: 1, note: "メモ" });
    await db.insert(flows).values({ id: 1, domainId: 10, name: "購入" });
    await db.insert(flowSteps).values({ flowId: 1, sortOrder: 0, content: "手順", endpointId: 1 });
    await db
      .insert(domainCredentials)
      .values({ id: 1, domainId: 10, username: "user1", password: "p@ss" });
    await pull(context.context);
    context.lines.length = 0;
    const edit = async (path: string, from: string, to: string) => {
      const content = await context.read(path);
      if (!content.includes(from)) throw new Error(`${path} に ${from} がありません`);
      await context.write(path, content.replace(from, to));
    };
    const statusOf = (outcomes: Awaited<ReturnType<typeof push>>) =>
      Object.fromEntries(outcomes.map((outcome) => [outcome.path, outcome.status]));
    return { ...context, edit, statusOf };
  }

  it("エンドポイント、診断項目、フロー、認証情報、診断観点、ロールの変更を送り、送信後は差分が残らない", async () => {
    const { context, db, edit, run, statusOf } = await setupPlain();
    await edit("domains/10/endpoints/1.md", "path: /search", "path: /search/{id}");
    await edit("domains/10/endpoints/1.md", "assigneeUserId: null", "assigneeUserId: 1");
    await edit("domains/10/test-items/1.md", "progress: NOT_STARTED", "progress: COMPLETED");
    await edit("domains/10/test-items/1.md", "メモ\n", "新しいメモ\n");
    await edit("domains/10/flows/1.md", "name: 購入", "name: 購入の流れ");
    await edit("domains/10/credentials/1.md", "password: p@ss", "password: new-pass");
    await edit("perspectives/1.md", "title: SQLi", "title: SQL インジェクション");
    await edit("domains/10/roles/1.md", "name: 一般", "name: 一般の利用者");

    const outcomes = await push(context, all);

    expect(Object.values(statusOf(outcomes))).toEqual(Array(6).fill("sent"));
    expect(await db.select().from(endpoints).get()).toMatchObject({
      path: "/search/{id}",
      assigneeUserId: 1,
    });
    expect(await db.select().from(testItems).get()).toMatchObject({
      progress: "COMPLETED",
      note: "新しいメモ",
    });
    // フローと認証情報は全体を置き換える API。変えていない項目（ステップ、ユーザー名）も残る
    expect(await db.select().from(flows).get()).toMatchObject({ name: "購入の流れ" });
    expect(await db.select().from(flowSteps)).toMatchObject([{ content: "手順", endpointId: 1 }]);
    expect(await db.select().from(domainCredentials).get()).toMatchObject({
      username: "user1",
      password: "new-pass",
    });
    expect(await db.select().from(perspectives).get()).toMatchObject({
      title: "SQL インジェクション",
    });
    expect(await db.select().from(domainRoles).get()).toMatchObject({ name: "一般の利用者" });
    expect(await run("status", "--porcelain")).toBe("");
    expect(statusOf(await push(context, all))).toEqual({});
  });

  it("サーバーでも変更された、バージョンの無い種類のファイルは送らない", async () => {
    const { context, db, edit, send, statusOf } = await setupPlain();
    await edit("domains/10/roles/1.md", "name: 一般", "name: ローカル");
    await send(alice, "PUT", "/api/authz/roles/1", { name: "サーバー" });

    expect(statusOf(await push(context, all))).toEqual({ "domains/10/roles/1.md": "conflict" });

    expect(await db.select().from(domainRoles).get()).toMatchObject({ name: "サーバー" });
  });

  it("診断項目の進捗を手元で、結果を Riskarm で変えたときは、重ねて送る", async () => {
    const { context, db, edit, send, read, run, statusOf } = await setupPlain();
    await edit("domains/10/test-items/1.md", "progress: NOT_STARTED", "progress: COMPLETED");
    await send(alice, "PATCH", "/api/test-items/1", { result: "PASSED" });

    expect(statusOf(await push(context, all))).toEqual({ "domains/10/test-items/1.md": "sent" });

    expect(await db.select().from(testItems).get()).toMatchObject({
      progress: "COMPLETED",
      result: "PASSED",
    });
    expect(await read("domains/10/test-items/1.md")).not.toContain("<<<<<<<");
    expect(await run("status", "--porcelain")).toBe("");
  });

  it("ロールの sortOrder は、同じドメインのロールの並び順が Riskarm で変わっていれば送らない", async () => {
    const { context, db, edit, send, statusOf } = await setupPlain({
      tokenUser: admin,
      adminToken: true,
    });
    await db.insert(domainRoles).values([
      { id: 2, domainId: 10, name: "管理者", sortOrder: 1 },
      { id: 3, domainId: 10, name: "ゲスト", sortOrder: 2 },
    ]);
    await pull(context);
    const role = "domains/10/roles/1.md";
    const order = async (id: number) =>
      (await db.select().from(domainRoles)).find((row) => row.id === id)?.sortOrder;

    // 並び順が変わっていなければ、名前の変更と重ねて送る
    await edit(role, "sortOrder: 0", "sortOrder: 2");
    await send(admin, "PUT", "/api/authz/roles/1", { name: "一般の利用者" });
    expect(statusOf(await push(context, all))).toEqual({ [role]: "sent" });
    expect(await order(1)).toBe(2);

    // 一般（最後）を先頭に移す間に、Riskarm で管理者とゲストを入れ替え、一般の名前を変える
    await edit(role, "sortOrder: 2", "sortOrder: 0");
    await send(admin, "PUT", "/api/domains/10/authz/roles/order", { roleIds: [3, 2, 1] });
    await send(admin, "PUT", "/api/authz/roles/1", { name: "一般" });
    expect(statusOf(await push(context, all))).toEqual({ [role]: "conflict" });
    expect(await order(1)).toBe(2);
  });

  it("手元で sortOrder を変えたロールは、Riskarm でそのファイルが変わっていなくても、同じドメインの並び順が変わっていれば送らない", async () => {
    const { context, db, edit, send, statusOf } = await setupPlain({
      tokenUser: admin,
      adminToken: true,
    });
    await db.insert(domainRoles).values([
      { id: 2, domainId: 10, name: "管理者", sortOrder: 1 },
      { id: 3, domainId: 10, name: "ゲスト", sortOrder: 2 },
    ]);
    await pull(context);
    // 手元で一般と管理者を、Riskarm で管理者とゲストを入れ替える
    await edit("domains/10/roles/1.md", "sortOrder: 0", "sortOrder: 1");
    await edit("domains/10/roles/2.md", "sortOrder: 1", "sortOrder: 0");
    await send(admin, "PUT", "/api/domains/10/authz/roles/order", { roleIds: [1, 3, 2] });

    const outcomes = await push(context, all);

    expect(statusOf(outcomes)).toEqual({
      "domains/10/roles/1.md": "conflict",
      "domains/10/roles/2.md": "conflict",
    });
    expect(await orderedRoleIds(db)).toEqual([1, 3, 2]);
    // Riskarm で一般の sortOrder は変わっていないので、両方で変えた項目としては示さない
    const detail = outcomes.find((outcome) => outcome.path === "domains/10/roles/1.md")?.detail;
    expect(detail).toMatch(/並び順が Riskarm で変わりました/);
    expect(detail).not.toMatch(/両方で変えた項目/);
  });

  it("定期の取得は、手元で sortOrder を変えたロールと同じドメインのロールの並び順が Riskarm で変わると取り込まず、pull で示した後の push で送る", async () => {
    const { context, db, edit, send, run, lines, statusOf } = await setupPlain({
      tokenUser: admin,
      adminToken: true,
    });
    await db.insert(domainRoles).values([
      { id: 2, domainId: 10, name: "管理者", sortOrder: 1 },
      { id: 3, domainId: 10, name: "ゲスト", sortOrder: 2 },
    ]);
    await pull(context);
    const role = "domains/10/roles/1.md";
    await edit(role, "sortOrder: 0", "sortOrder: 2");
    await send(admin, "PUT", "/api/domains/10/authz/roles/order", { roleIds: [1, 3, 2] });
    const head = await run("rev-parse", "HEAD");
    lines.length = 0;

    expect((await pull(context, { merge: false })).merge).toBe("blocked");
    expect(await run("rev-parse", "HEAD")).toBe(head);
    expect(lines).toContain(`対象のファイル: ${role}`);
    // Riskarm でこのファイルは変わっていないので、重なりとしては示さない
    expect(lines.join("\n")).toMatch(/並び順が Riskarm で変わりました/);
    expect(lines.join("\n")).not.toMatch(/重なっています|変更を重ねます/);

    lines.length = 0;
    expect((await pull(context)).merged).toEqual([
      expect.objectContaining({ path: role, held: true }),
    ]);
    expect(lines.join("\n")).toMatch(/並び順が Riskarm で変わりました/);
    expect(statusOf(await push(context, all))).toEqual({ [role]: "sent" });
    // Riskarm の並び順（一般、ゲスト、管理者）で、一般を最後に移す
    expect(await orderedRoleIds(db)).toEqual([3, 2, 1]);
  });

  it("並び順が Riskarm で変わり、同じロールの別の項目も両方で変えたときは、両方を示して送らない", async () => {
    const { context, db, edit, send, statusOf } = await setupPlain({
      tokenUser: admin,
      adminToken: true,
    });
    await db.insert(domainRoles).values([
      { id: 2, domainId: 10, name: "管理者", sortOrder: 1 },
      { id: 3, domainId: 10, name: "ゲスト", sortOrder: 2 },
    ]);
    await pull(context);
    const role = "domains/10/roles/1.md";
    await edit(role, "sortOrder: 0", "sortOrder: 2");
    await edit(role, "name: 一般", "name: 手元の名前");
    // 一般の位置は変えずに管理者とゲストを入れ替え、一般の名前を変える
    await send(admin, "PUT", "/api/domains/10/authz/roles/order", { roleIds: [1, 3, 2] });
    await send(admin, "PUT", "/api/authz/roles/1", { name: "Riskarm の名前" });

    const outcomes = await push(context, all);

    expect(statusOf(outcomes)).toEqual({ [role]: "conflict" });
    expect(await orderedRoleIds(db)).toEqual([1, 3, 2]);
    const detail = outcomes[0]?.detail;
    expect(detail).toMatch(/両方で変えた項目: name/);
    expect(detail).toMatch(/並び順が Riskarm で変わりました/);
  });

  it("Riskarm で手元と同じ sortOrder に変わったロールは、並び順が変わっていても競合にしない", async () => {
    const { context, db, edit, send, run, statusOf } = await setupPlain({
      tokenUser: admin,
      adminToken: true,
    });
    await db.insert(domainRoles).values([
      { id: 2, domainId: 10, name: "管理者", sortOrder: 1 },
      { id: 3, domainId: 10, name: "ゲスト", sortOrder: 2 },
    ]);
    await pull(context);
    await edit("domains/10/roles/1.md", "sortOrder: 0", "sortOrder: 2");
    await send(admin, "PUT", "/api/domains/10/authz/roles/order", { roleIds: [2, 3, 1] });

    expect(statusOf(await push(context, all))).toEqual({});
    expect(await orderedRoleIds(db)).toEqual([2, 3, 1]);
    expect(await run("status", "--porcelain")).toBe("");
  });

  it("並び順が Riskarm で変わったドメインに、sortOrder を書いて新しく作ったロールは、pull の後の push で作成する", async () => {
    const { context, db, write, send, statusOf } = await setupPlain({
      tokenUser: admin,
      adminToken: true,
    });
    await db.insert(domainRoles).values([
      { id: 2, domainId: 10, name: "管理者", sortOrder: 1 },
      { id: 3, domainId: 10, name: "ゲスト", sortOrder: 2 },
    ]);
    await pull(context);
    await write("domains/10/roles/new.md", "---\nname: 監査\nsortOrder: 0\n---\n");
    await send(admin, "PUT", "/api/domains/10/authz/roles/order", { roleIds: [1, 3, 2] });

    expect(statusOf(await push(context, all))).toEqual({ "domains/10/roles/new.md": "conflict" });
    expect(await db.select().from(domainRoles)).toHaveLength(3);

    expect(statusOf(await push(context, all))).toEqual({ "domains/10/roles/4.md": "sent" });
    expect(await orderedRoleIds(db)).toEqual([4, 1, 3, 2]);
  });

  it("認可のセルは、ファイル名で対象を決めて値を置く", async () => {
    const { context, db, write, read, edit, run, statusOf } = await setupPlain();
    const path = "domains/10/authz/1-1-OWN.md";
    await write(path, "---\nexpected: ALLOW\nactual: DENY\n---\n<!-- riskarm:note -->\n要確認\n");
    await write("domains/10/authz/cell.md", "---\nexpected: ALLOW\n---\n");

    const outcomes = await push(context, all);

    expect(statusOf(outcomes)).toEqual({
      [path]: "sent",
      "domains/10/authz/cell.md": "invalid",
    });
    expect(await db.select().from(authzCells)).toMatchObject([
      {
        endpointId: 1,
        roleId: 1,
        target: "OWN",
        expected: "ALLOW",
        actual: "DENY",
        note: "要確認",
      },
    ]);
    expect(await read(path)).toBe(
      "---\nversion: 1\nexpected: ALLOW\nactual: DENY\n---\n<!-- riskarm:note -->\n要確認\n",
    );
    expect(await run("status", "--porcelain")).toBe("?? domains/10/authz/cell.md");

    await edit(path, "actual: DENY", "actual: ALLOW");
    expect(statusOf(await push(context, { paths: [path], delete: false }))).toEqual({
      [path]: "sent",
    });
    expect(await db.select().from(authzCells)).toMatchObject([{ actual: "ALLOW", note: "要確認" }]);
  });

  it("認可のセルは、同じドメインのエンドポイントとロールの、決まった形の名前のファイルだけを送る", async () => {
    const { context, db, write, lines, statusOf } = await setupPlain();
    await db.insert(domains).values({ id: 11, name: "other", url: "https://other.example.com" });
    await pull(context);
    const cell = "---\nexpected: ALLOW\n---\n";
    // エンドポイント 1 とロール 1 はドメイン 10 のもの
    await write("domains/11/authz/1-1-OWN.md", cell);
    await write("domains/10/authz/01-1-OWN.md", cell);
    await write("domains/10/authz/1-9-OWN.md", cell);

    const outcomes = await push(context, all);

    expect(statusOf(outcomes)).toEqual({
      "domains/11/authz/1-1-OWN.md": "invalid",
      "domains/10/authz/01-1-OWN.md": "invalid",
      "domains/10/authz/1-9-OWN.md": "invalid",
    });
    expect(await db.select().from(authzCells)).toEqual([]);
    expect(lines.join("\n")).toMatch(
      /domains\/11\/authz\/1-1-OWN\.md（.*エンドポイント 1 がこのドメインにありません/,
    );
    expect(lines.join("\n")).toMatch(/1-9-OWN\.md（.*ロール 9 がこのドメインにありません/);
  });

  it("送信の後の取得に失敗し、その後に全件を読み直していても、短い間隔の取得で送信済みのファイルを置き換える", async () => {
    const { context, edit, read, run, onceAfter, failNextSync } = await setupPlain();
    await edit("domains/10/roles/1.md", "name: 一般", "name: 送信済み");
    onceAfter("/api/authz/roles/1", async () => failNextSync());
    await expect(push(context, all)).rejects.toThrow(/接続が切れました/);
    // status は、バージョンの記録を持たない種類を編集しているとき全件を読み直す
    await status(context);
    expect(await run("show", "riskarm:domains/10/roles/1.md")).toContain("name: 送信済み");

    expect((await pull(context, { full: false })).merge).not.toBe("blocked");

    expect(await read("domains/10/roles/1.md")).toContain("name: 送信済み");
    expect(await run("status", "--porcelain")).toBe("");
  });

  it("取得は、バージョンの記録を持たない種類の変更と削除を、全件を読み直したときに反映する", async () => {
    const { context, send, read, run } = await setupPlain();
    await send(alice, "PUT", "/api/authz/roles/1", { name: "サーバーで変更" });
    await send(alice, "DELETE", "/api/credentials/1");

    await pull(context, { full: false });
    expect(await read("domains/10/roles/1.md")).toContain("name: 一般");

    await pull(context);
    expect(await read("domains/10/roles/1.md")).toContain("name: サーバーで変更");
    expect(await run("ls-files", "domains/10/credentials")).toBe("");
  });

  it("エンドポイントとロールを作成し、認証情報を削除できる。診断項目は作成できない", async () => {
    const { context, dir, db, write, statusOf } = await setupPlain();
    await write("domains/10/endpoints/new-login.md", "---\nmethod: POST\npath: /login\n---\n");
    await write("domains/10/roles/new.md", "---\nname: 管理者\n---\n");
    await write("domains/10/test-items/new.md", "---\nprogress: COMPLETED\n---\n");
    await unlink(join(dir, "domains/10/credentials/1.md"));

    const outcomes = await push(context, {
      paths: ["domains/10", "domains/10/credentials/1.md"],
      delete: true,
    });

    expect(statusOf(outcomes)).toEqual({
      "domains/10/endpoints/2.md": "sent",
      "domains/10/roles/2.md": "sent",
      "domains/10/test-items/new.md": "invalid",
      "domains/10/credentials/1.md": "sent",
    });
    expect(await db.select().from(endpoints)).toHaveLength(2);
    expect(await db.select().from(domainRoles)).toHaveLength(2);
    expect(await db.select().from(domainCredentials)).toEqual([]);
  });

  it("ドメイン、遷移フロー、ドメイン固有の診断観点、スキャン記録、遷移フローと参照を持つ Finding を作成し、スキャン記録の更新では変えていない項目を保つ", async () => {
    const { context, db, write, read, edit, run, statusOf } = await setupPlain();
    await db
      .insert(findings)
      .values({ id: 100, title: "XSS", domainId: 10, assignedUserId: alice.id });
    await pull(context);
    await write(
      "domains/new-site/domain.md",
      "---\nname: 新規\nurl: https://new.example.com\n---\n",
    );
    await write(
      "domains/10/flows/new.md",
      "---\nname: 退会\nsteps:\n  - content: 退会する\n    endpointId: 1\n---\n",
    );
    await write(
      "perspectives/new.md",
      "---\ntitle: 手順の省略\ncategory: 遷移\ntarget: FLOW\ndomainId: 10\n---\n<!-- riskarm:procedure -->\n途中の手順を省略する\n",
    );
    await write(
      "domains/10/scan-runs/new.md",
      '---\ntool: nuclei\nexecutedAt: "2026-11-01T00:00:00.000Z"\nendpointIds: [1]\n---\n<!-- riskarm:note -->\nメモ\n',
    );
    await write(
      "domains/10/findings/new.md",
      "---\ntitle: 手順の省略\nseverity: 中\nfeasibility: 中\nflowIds: [1]\n---\n<!-- riskarm:description -->\n[XSS](finding:100) と同じ画面\n",
    );

    const outcomes = await push(context, all);

    expect(Object.values(statusOf(outcomes))).toEqual(Array(5).fill("sent"));
    expect(await db.select().from(domains)).toHaveLength(2);
    expect((await db.select().from(flows)).at(-1)).toMatchObject({ name: "退会" });
    expect((await db.select().from(perspectives)).at(-1)).toMatchObject({
      target: "FLOW",
      domainId: 10,
      procedure: "途中の手順を省略する",
    });
    const created = (await db.select().from(findings)).at(-1);
    expect(await read(`domains/10/findings/${created?.id}.md`)).toMatch(
      /flowIds:\n {2}- 1\n[\s\S]*riskLevel: 中\n[\s\S]*\[XSS\]\(finding:100\) と同じ画面/,
    );
    expect(await run("status", "--porcelain")).toBe("");

    const scanRun = await db.select().from(scanRuns).get();
    await edit(`domains/10/scan-runs/${scanRun?.id}.md`, "メモ\n", "確認済み\n");
    expect(Object.values(statusOf(await push(context, all)))).toEqual(["sent"]);
    expect(await db.select().from(scanRuns).get()).toMatchObject({
      tool: "nuclei",
      note: "確認済み",
      executedAt: "2026-11-01T00:00:00.000Z",
    });
  });

  it("未設定の認可のセルもファイルになり、編集して送れる。OTHER のファイルは、エンドポイントを分けると現れ、解除すると消える", async () => {
    const { context, db, edit, read, run, statusOf } = await setupPlain();
    const [own, other] = ["domains/10/authz/1-1-OWN.md", "domains/10/authz/1-1-OTHER.md"];
    expect(await read(own)).toContain("expected: null\nactual: UNVERIFIED\n");
    expect(await run("ls-files", other)).toBe("");

    await edit(own, "actual: UNVERIFIED", "actual: ALLOW");
    await edit("domains/10/endpoints/1.md", "authzSplit: false", "authzSplit: true");
    expect(Object.values(statusOf(await push(context, all)))).toEqual(["sent", "sent"]);
    expect(await db.select().from(authzCells)).toMatchObject([{ target: "OWN", actual: "ALLOW" }]);

    await edit(other, "expected: null", "expected: DENY");
    expect(statusOf(await push(context, all))).toEqual({ [other]: "sent" });

    // 解除の後は、値を置いた OTHER の行がサーバーに残っていてもファイルにしない。OTHER のセルの変更と同じ送信では解除せず、次の送信で解除する
    await edit("domains/10/endpoints/1.md", "authzSplit: true", "authzSplit: false");
    await edit(other, "expected: DENY", "expected: ALLOW");
    // 送信するパスに指定していないセルの変更も見る
    expect(
      statusOf(await push(context, { paths: ["domains/10/endpoints/1.md"], delete: false })),
    ).toEqual({ "domains/10/endpoints/1.md": "invalid" });
    expect(statusOf(await push(context, all))).toEqual({
      "domains/10/endpoints/1.md": "invalid",
      [other]: "sent",
    });
    expect(Object.values(statusOf(await push(context, all)))).toEqual(["sent"]);
    expect(await db.select().from(authzSplitEndpoints)).toEqual([]);
    expect(await run("ls-files", "domains/10/authz")).toBe(own);
    expect(await run("status", "--porcelain")).toBe("");
  });

  it("分けていないエンドポイントの OTHER のセルは失敗し、分割と同じ送信なら送れる", async () => {
    const { context, db, edit, write, lines, statusOf } = await setupPlain();
    const path = "domains/10/authz/1-1-OTHER.md";
    await write(path, "---\nexpected: DENY\nactual: ALLOW\n---\n");

    expect(statusOf(await push(context, all))).toEqual({ [path]: "failed" });
    expect(lines.join("\n")).toMatch(/authzSplit を true/);

    // authz/ は endpoints/ より前のパスだが、分割を先に送る
    await edit("domains/10/endpoints/1.md", "authzSplit: false", "authzSplit: true");
    expect(Object.values(statusOf(await push(context, all)))).toEqual(["sent", "sent"]);
    expect(await db.select().from(authzCells)).toMatchObject([
      { target: "OTHER", expected: "DENY", actual: "ALLOW" },
    ]);
  });

  it("ロールの sortOrder の変更を、作成と削除を含めて 1 回の並べ替えで送る", async () => {
    const { context, dir, db, edit, read, write, requested, run } = await setupPlain({
      tokenUser: admin,
      adminToken: true,
    });
    await db.insert(domainRoles).values([
      { id: 2, domainId: 10, name: "管理者", sortOrder: 1 },
      { id: 3, domainId: 10, name: "ゲスト", sortOrder: 2 },
    ]);
    await pull(context);
    // 一般を最後の位置に移す（同じ値のゲストの後になる）
    await edit("domains/10/roles/1.md", "sortOrder: 0", "sortOrder: 2");
    await push(context, all);
    expect(await read("domains/10/roles/1.md")).toContain("sortOrder: 2");
    await edit("domains/10/roles/1.md", "sortOrder: 2", "sortOrder: 0");
    await push(context, all);
    requested.length = 0;
    // ゲストを先頭に移し、管理者を削除し、新規のロールを 2 番目に置く
    await edit("domains/10/roles/3.md", "sortOrder: 2", "sortOrder: 0");
    await unlink(join(dir, "domains/10/roles/2.md"));
    await write("domains/10/roles/new.md", "---\nname: 監査\nsortOrder: 1\n---\n");

    const outcomes = await push(context, {
      paths: ["domains/10/roles", "domains/10/roles/2.md"],
      delete: true,
    });

    expect(outcomes.filter((outcome) => outcome.status !== "sent")).toEqual([]);
    expect(requested.filter((path) => path.endsWith("/authz/roles/order"))).toHaveLength(1);
    const roles = (await db.select().from(domainRoles)).filter((role) => !role.deleted);
    expect(
      roles.sort((left, right) => left.sortOrder - right.sortOrder).map((role) => role.name),
    ).toEqual(["ゲスト", "一般", "監査"]);
    expect(await run("status", "--porcelain")).toBe("");
  });

  it("新規の Finding の進捗とレビュアー、新規のエンドポイントの分割を、作成に続けて送り、結果に元のパスを示す", async () => {
    const { context, db, write, lines, run, statusOf } = await setupPlain();
    await write(
      "domains/10/findings/new-xss.md",
      `---\ntitle: XSS\nseverity: 中\nfeasibility: 中\nstatus: COMPLETED\nreviewerUserId: ${bob.id}\nassignedUserId: ${alice.id}\n---\n`,
    );
    await write(
      "domains/10/endpoints/new.md",
      "---\nmethod: POST\npath: /login\nauthzSplit: true\n---\n",
    );

    const outcomes = await push(context, all);

    expect(statusOf(outcomes)).toEqual({
      "domains/10/endpoints/2.md": "sent",
      "domains/10/findings/1.md": "sent",
    });
    expect(lines.join("\n")).toContain(
      "送信: domains/10/findings/new-xss.md → domains/10/findings/1.md（作成）",
    );
    expect(await db.select().from(findings).get()).toMatchObject({
      status: "COMPLETED",
      reviewerUserId: bob.id,
    });
    expect(await db.select().from(authzSplitEndpoints)).toEqual([{ endpointId: 2 }]);
    expect(await run("status", "--porcelain")).toBe("");
  });

  it("作成に続く要求が拒否されても、ファイルは ID の名前になり、送り直しても二重に作成しない", async () => {
    const { context, db, write, edit, lines, run, statusOf } = await setupPlain();
    // 担当者（作成したユーザー）は、COMPLETED から REVIEWED に進められない
    await write(
      "domains/10/findings/new.md",
      "---\ntitle: XSS\nseverity: 中\nfeasibility: 中\nstatus: REVIEWED\n---\n",
    );

    expect(statusOf(await push(context, all))).toEqual({ "domains/10/findings/1.md": "failed" });
    expect(lines.join("\n")).toMatch(/作成しました（domains\/10\/findings\/new\.md → /);
    expect(await run("status", "--porcelain")).toBe("");

    await edit("domains/10/findings/1.md", "title: XSS", "title: 反射型 XSS");
    expect(statusOf(await push(context, all))).toEqual({ "domains/10/findings/1.md": "sent" });
    expect(await db.select().from(findings)).toMatchObject([
      { title: "反射型 XSS", status: "COMPLETED" },
    ]);
  });

  it("作成の後に変えられない項目の変更は検証エラーにする", async () => {
    const { context, edit, lines, statusOf } = await setupPlain();
    await edit("perspectives/1.md", "target: ENDPOINT", "target: FLOW");
    await edit("domains/10/test-items/1.md", "perspectiveId: 1", "perspectiveId: 2");

    expect(statusOf(await push(context, all))).toEqual({
      "perspectives/1.md": "invalid",
      "domains/10/test-items/1.md": "invalid",
    });
    expect(lines.join("\n")).toMatch(/target は作成の後に変更できません/);
    expect(lines.join("\n")).toMatch(/perspectiveId は変更できません/);
  });
});

describe("riskarm new", () => {
  it("雛形は、その種類の編集できる項目だけを持つ", () => {
    for (const [name, fields] of Object.entries(NEW_FILE_FIELDS)) {
      const kind = kinds.find((candidate) => candidate.name === name);
      const writable = [...(kind?.meta ?? []), ...Object.keys(kind?.body ?? {})];
      expect(
        Object.keys(fields).filter((key) => !writable.includes(key)),
        name,
      ).toEqual([]);
    }
  });

  it("Finding とテンプレートの雛形の被害度と実現度は、画面や API で作成したときの既定と同じ", () => {
    const { severity, feasibility } = createTemplateSchema.parse({ title: "x" });
    for (const name of ["finding", "template"]) {
      expect(NEW_FILE_FIELDS[name], name).toMatchObject({ severity, feasibility });
    }
  });

  it("雛形に必須の値を書けば送信できる。数字の名前、既存のファイル、作成できない種類は拒否する", async () => {
    const { context, db, read, write } = await setupSync();
    await db.insert(domains).values({ id: 10, name: "example", url: "https://example.com" });
    await pull(context);

    const path = await newFile(context, { kind: "finding", domainId: 10, name: "new-xss" });
    expect(path).toBe("domains/10/findings/new-xss.md");
    await write(path, (await read(path)).replace('title: ""', "title: XSS"));
    expect((await push(context, all)).map((outcome) => outcome.status)).toEqual(["sent"]);
    expect(await db.select().from(findings)).toMatchObject([{ title: "XSS" }]);

    await newFile(context, { kind: "role", domainId: 10 });
    await expect(newFile(context, { kind: "role", domainId: 10 })).rejects.toThrow(/既にあります/);
    await expect(newFile(context, { kind: "role", domainId: 10, name: "7" })).rejects.toThrow(
      /数字だけ/,
    );
    await expect(newFile(context, { kind: "role" })).rejects.toThrow(/--domain/);
    await expect(newFile(context, { kind: "authzCell", domainId: 10 })).rejects.toThrow(
      /取得した .* のファイルを編集/,
    );
  });
});
