import type { SyncRevision } from "@riskarm/shared";
import { describe, expect, it } from "vitest";
import { buildHistory, type EntitySnapshot, type FileChange, type HistoryInput } from "./history";
import { parseRecord, revisionKinds } from "./kinds";

const alice = { id: 1, username: "alice" };
const bob = { id: 2, username: "bob" };

const findingData = (overrides: Record<string, unknown> = {}) => ({
  title: "XSS",
  notFound: false,
  severity: "高",
  feasibility: "高",
  severityReason: "",
  feasibilityReason: "",
  description: "説明",
  reproductionSteps: ["手順"],
  solutions: "",
  otherRemarks: "",
  references: [],
  locations: [],
  testItemIds: [],
  flowIds: [],
  status: "OPEN",
  assignedUserId: 1,
  reviewerUserId: null,
  deleted: false,
  ...overrides,
});

const finding = (version: number, data = findingData()): EntitySnapshot => ({
  entity: "finding",
  id: 100,
  version,
  domainId: 10,
  createdAt: "2026-09-01T00:00:00.000Z",
  data,
});

let nextRowId = 1;
const row = (
  version: number,
  before: Record<string, unknown> | null,
  overrides: Partial<SyncRevision> = {},
): SyncRevision => ({
  id: nextRowId++,
  entityType: "finding",
  entityId: 100,
  version,
  changedFields: Object.keys(before ?? {}),
  before,
  user: alice,
  createdAt: `2026-10-0${version}T00:00:00.000Z`,
  ...overrides,
});

const PATH = "domains/10/findings/100.md";

function build(input: Partial<HistoryInput> & Pick<HistoryInput, "rows">) {
  return buildHistory({ snapshots: [], existing: () => undefined, ...input });
}

/** 書き込みの変更の内容。削除や変更なしは、内容の検証で失敗させる */
const contentOf = (change: FileChange | undefined) =>
  change && "content" in change ? change.content : "";
const titleOf = (change: FileChange | undefined) =>
  parseRecord(revisionKinds.finding, contentOf(change)).fields.title;

describe("バージョンの記録からコミット列を作る", () => {
  it("同期先に無い対象は、最初の記録より前の内容を初回の内容にし、記録ごとにコミットする", () => {
    const rows = [
      row(2, { title: "初版" }),
      row(3, { description: "前の説明", solutions: "前の対策" }, { user: bob }),
    ];

    const { baseline, commits, warnings } = build({ rows, snapshots: [finding(3)] });

    expect(warnings).toEqual([]);
    expect(baseline.map((change) => change.path)).toEqual([PATH]);
    const first = parseRecord(revisionKinds.finding, contentOf(baseline[0]));
    expect(first).toMatchObject({
      id: 100,
      version: 1,
      fields: { title: "初版", description: "前の説明", solutions: "前の対策" },
      readOnly: { createdAt: "2026-09-01T00:00:00.000Z" },
    });
    expect(
      commits.map(({ author, date, message }) => ({
        author,
        date,
        subject: message.split("\n")[0],
      })),
    ).toEqual([
      {
        author: { name: "alice", email: "alice@riskarm.invalid" },
        date: "2026-10-02T00:00:00.000Z",
        subject: "finding/100 v2: title",
      },
      {
        author: { name: "bob", email: "bob@riskarm.invalid" },
        date: "2026-10-03T00:00:00.000Z",
        subject: "finding/100 v3: description, solutions",
      },
    ]);
    expect(commits[0]?.message).toContain(`Riskarm-Revision: ${rows[0]?.id}`);
    const second = parseRecord(revisionKinds.finding, contentOf(commits[0]?.changes[0]));
    expect(second).toMatchObject({
      version: 2,
      fields: { title: "XSS", description: "前の説明" },
    });
    expect(parseRecord(revisionKinds.finding, contentOf(commits[1]?.changes[0])).fields).toEqual(
      expect.objectContaining({ description: "説明", solutions: "" }),
    );
  });

  it("同期先にある対象は、同期先のバージョンに続く記録だけをコミットする", () => {
    const { baseline, commits, warnings } = build({
      rows: [row(4, { title: "v3 の題名" })],
      snapshots: [finding(4)],
      existing: () => ({ path: PATH, version: 3 }),
    });

    expect(warnings).toEqual([]);
    expect(baseline).toEqual([]);
    expect(commits).toHaveLength(1);
    expect(titleOf(commits[0]?.changes[0])).toBe("XSS");
  });

  it("対象をまたいで記録の順に並べる", () => {
    const template: EntitySnapshot = {
      entity: "template",
      id: 1,
      version: 2,
      data: { title: "T2", category: "" },
    };
    const rows = [
      row(2, { title: "A" }),
      row(2, { title: "T1" }, { entityType: "template", entityId: 1 }),
      row(3, { title: "B" }),
    ];

    const { commits } = build({ rows, snapshots: [finding(3), template] });

    expect(commits.map((commit) => commit.message.split("\n")[0])).toEqual([
      "finding/100 v2: title",
      "template/1 v2: title",
      "finding/100 v3: title",
    ]);
  });

  it("見えなくなった対象は、最後の記録のコミットでファイルを削除する", () => {
    const rows = [
      row(4, null, { changedFields: ["title"] }),
      row(5, null, { changedFields: ["deleted"] }),
    ];

    const { baseline, commits } = build({ rows, existing: () => ({ path: PATH, version: 3 }) });

    expect(baseline).toEqual([]);
    expect(commits).toEqual([
      expect.objectContaining({
        message: expect.stringContaining("finding/100 v5: deleted"),
        changes: [{ path: PATH, delete: true }],
      }),
    ]);
  });

  it("同期先に無く、今も見えない対象は何もコミットしない", () => {
    expect(build({ rows: [row(2, null, { changedFields: ["deleted"] })] })).toEqual({
      baseline: [],
      commits: [],
      warnings: [],
    });
  });

  it("削除して復元した対象は、削除のバージョンでファイルを削除し、復元のバージョンで戻す", () => {
    const rows = [row(4, { deleted: false }), row(5, { deleted: true })];

    const { commits } = build({
      rows,
      snapshots: [finding(5)],
      existing: () => ({ path: PATH, version: 3 }),
    });

    expect(commits[0]?.changes).toEqual([{ path: PATH, delete: true }]);
    expect(titleOf(commits[1]?.changes[0])).toBe("XSS");
  });

  it("見えなくなったドメインは、配下ごと削除する", () => {
    const rows = [row(2, null, { entityType: "domain", entityId: 10, changedFields: ["deleted"] })];

    const { commits } = build({
      rows,
      existing: () => ({ path: "domains/10/domain.md", version: 1 }),
    });

    expect(commits[0]?.changes).toEqual([{ path: "domains/10", delete: true }]);
  });

  it("同期先のバージョンと記録が続かない対象は、今の内容を 1 コミットにして警告する", () => {
    const { baseline, commits, warnings } = build({
      rows: [row(7, { title: "v6 の題名" })],
      snapshots: [finding(7)],
      existing: () => ({ path: PATH, version: 3 }),
    });

    expect(baseline).toEqual([]);
    expect(warnings).toEqual([expect.stringContaining("finding/100")]);
    expect(commits).toHaveLength(1);
    expect(commits[0]?.message).toContain("finding/100 v7");
    expect(titleOf(commits[0]?.changes[0])).toBe("XSS");
  });

  it("記録の無い新しい対象は、初回の内容に含める", () => {
    const { baseline, commits } = build({ rows: [], snapshots: [finding(1)] });

    expect(commits).toEqual([]);
    expect(baseline.map((change) => change.path)).toEqual([PATH]);
  });

  it("今のバージョンが記録より進んでいるときは、取得のやり直しが要るので例外にする", () => {
    expect(() => build({ rows: [row(2, { title: "A" })], snapshots: [finding(3)] })).toThrow(
      /finding\/100/,
    );
  });

  it("削除されたユーザーの変更は、ユーザーの名前を持たない著者にし、著者名の記号を除く", () => {
    const rows = [
      row(2, { title: "A" }, { user: null }),
      row(3, { title: "B" }, { user: { id: 9, username: "a<b>\nc" } }),
    ];

    const { commits } = build({ rows, snapshots: [finding(3)] });

    expect(commits.map((commit) => commit.author)).toEqual([
      { name: "deleted-user", email: "deleted-user@riskarm.invalid" },
      { name: "abc", email: "abc@riskarm.invalid" },
    ]);
  });
});
