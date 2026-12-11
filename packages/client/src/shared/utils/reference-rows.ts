import { REFERENCES_MAX, type Reference, referenceSchema } from "@riskarm/shared";
import { z } from "zod";

/** フォームで編集する参考文献の1行。発行元が無いときも空文字で持つ */
export interface ReferenceRow {
  title: string;
  url: string;
  publisher: string;
}

export const emptyReferenceRow: ReferenceRow = { title: "", url: "", publisher: "" };

const isBlankRow = (row: ReferenceRow) =>
  row.title.trim() === "" && row.url.trim() === "" && row.publisher.trim() === "";

/** 参考文献の行の検証。空の行は送らずに除くので検証せず、入力のある行は保存時と同じ規則で検証する */
export const referenceRowsSchema = z
  .array(
    z
      .object({ title: z.string(), url: z.string(), publisher: z.string() })
      .superRefine((row, ctx) => {
        if (isBlankRow(row)) return;
        for (const issue of referenceSchema.safeParse(row).error?.issues ?? []) {
          ctx.addIssue({ code: "custom", message: issue.message, path: issue.path });
        }
      }),
  )
  .refine(
    (rows) => rows.filter((row) => !isBlankRow(row)).length <= REFERENCES_MAX,
    `参考文献は${REFERENCES_MAX}件以内で入力してください`,
  );

export const toReferenceRows = (references: readonly Reference[]): ReferenceRow[] =>
  references.map(({ title, url, publisher }) => ({ title, url, publisher: publisher ?? "" }));

/** 検証済みの行を API に送る形にする。空の行は除く */
export const fromReferenceRows = (rows: readonly ReferenceRow[]): Reference[] =>
  rows.filter((row) => !isBlankRow(row)).map((row) => referenceSchema.parse(row));
