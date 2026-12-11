import {
  type DomainImportField,
  type DomainImportRow,
  domainImportFields,
  domainImportRowSchema,
  domainKeys,
  parseDelimitedText,
  parseSurveyItems,
  resolveDomainHeader,
} from "@riskarm/shared";
import {
  fromZodResult,
  type RowValidation,
} from "../../shared/components/import-wizard/import-preview";
import type { ImportFormat, MappedColumns } from "../../shared/components/import-wizard/types";

/** プレビューで直せるよう、すべて文字列で持つ。診断実施項目は `;` 区切り */
export type DomainDraft = Record<DomainImportField, string>;

export const DOMAIN_FIELD_LABELS: Record<DomainImportField, string> = {
  name: "ドメイン名",
  description: "説明",
  url: "URL",
  startDate: "開始日",
  endDate: "終了日",
  surveyItems: "診断実施項目",
};

const emptyDraft = (): DomainDraft =>
  Object.fromEntries(domainImportFields.map((field) => [field, ""])) as DomainDraft;

/**
 * 編集しやすい `;` 区切りにそろえる。区切り文字を含む項目があるときは、
 * 読み直しても同じ項目になるよう JSON 配列のまま残す。
 */
const formatSurveyItems = (items: string[]): string =>
  items.some((item) => /[;,]/.test(item)) ? JSON.stringify(items) : items.join("; ");

function toMappedColumns(text: string): MappedColumns<DomainDraft> {
  const [header, ...records] = parseDelimitedText(text);
  if (!header) throw new Error("見出しの行がありません");
  const headers = header.fields.map((field) => field.trim());
  return {
    headers,
    mapping: headers.map(resolveDomainHeader),
    fields: domainImportFields.map((id) => ({ id, label: DOMAIN_FIELD_LABELS[id] })),
    build: (mapping) =>
      records.map((record) => {
        const draft = emptyDraft();
        mapping.forEach((field, index) => {
          if (field !== null)
            draft[field as DomainImportField] = record.fields[index]?.trim() ?? "";
        });
        draft.surveyItems = formatSurveyItems(parseSurveyItems(draft.surveyItems));
        return draft;
      }),
  };
}

export const domainCsvFormat: ImportFormat<DomainDraft> = {
  id: "csv",
  label: "CSV / TSV",
  accept: ".csv,.tsv,.txt",
  // 他に形式が無いので、内容があれば CSV / TSV とみなす
  detect: (text) => text.trim() !== "",
  parse: async (text) => toMappedColumns(text),
};

export const validateDomainDraft = (draft: DomainDraft): RowValidation<DomainImportRow> =>
  fromZodResult(
    domainImportRowSchema.safeParse({
      ...draft,
      surveyItems: parseSurveyItems(draft.surveyItems),
    }),
  );

export const domainRowKeys = (row: DomainImportRow): string[] => domainKeys(row);
