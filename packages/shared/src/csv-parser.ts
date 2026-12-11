/** CSV / TSV の1行。rowNumber は元の文字列での開始行（1始まり） */
export interface RawCsvRecord {
  rowNumber: number;
  fields: string[];
}

function tokenize(text: string, delimiter: string): { records: RawCsvRecord[]; error?: string } {
  const records: RawCsvRecord[] = [];
  let currentFields: string[] = [];
  let currentField = "";
  let insideQuote = false;
  // 引用を閉じた後の " は文字として扱う（`""` の空フィールドの後など）
  let fieldWasQuoted = false;
  let currentRow = 1;
  let recordStartRow = 1;

  const len = text.length;

  for (let i = 0; i < len; i++) {
    const char = text[i];

    if (insideQuote) {
      if (char === '"') {
        if (i + 1 < len && text[i + 1] === '"') {
          currentField += '"';
          i++;
        } else {
          insideQuote = false;
        }
      } else {
        if (char === "\n") {
          currentRow++;
        }
        currentField += char;
      }
    } else {
      // 引用はフィールドの先頭の " だけで始まる（TSV の `5" display` などは文字のまま）
      if (char === '"' && currentField === "" && !fieldWasQuoted) {
        insideQuote = true;
        fieldWasQuoted = true;
      } else if (char === delimiter) {
        currentFields.push(currentField);
        currentField = "";
        fieldWasQuoted = false;
      } else if (char === "\r") {
        if (i + 1 < len && text[i + 1] === "\n") {
          i++;
        }
        currentFields.push(currentField);
        currentField = "";
        fieldWasQuoted = false;
        records.push({ rowNumber: recordStartRow, fields: currentFields });
        currentFields = [];
        currentRow++;
        recordStartRow = currentRow;
      } else if (char === "\n") {
        currentFields.push(currentField);
        currentField = "";
        fieldWasQuoted = false;
        records.push({ rowNumber: recordStartRow, fields: currentFields });
        currentFields = [];
        currentRow++;
        recordStartRow = currentRow;
      } else {
        currentField += char;
      }
    }
  }

  if (insideQuote) {
    return { records: [], error: `行 ${recordStartRow}: クォートが閉じられていません` };
  }

  if (currentField.length > 0 || currentFields.length > 0) {
    currentFields.push(currentField);
    records.push({ rowNumber: recordStartRow, fields: currentFields });
  }

  return { records };
}

/** 診断実施項目の列。JSON 配列、`;` 区切り、`,` 区切りのどれでも受け付ける */
export function parseSurveyItems(raw: string): string[] {
  const trimmed = raw.trim();
  if (!trimmed) return [];

  if (trimmed.startsWith("[") && trimmed.endsWith("]")) {
    try {
      const parsed = JSON.parse(trimmed);
      if (Array.isArray(parsed)) {
        return parsed.map((item) => String(item).trim()).filter(Boolean);
      }
    } catch {
      // JSON として読めなければ区切り文字で分ける
    }
  }

  const cleaned = trimmed.replace(/^\[/, "").replace(/\]$/, "").trim();
  const delimiter = cleaned.includes(";") ? ";" : ",";
  return cleaned
    .split(delimiter)
    .map((item) => item.trim())
    .filter(Boolean);
}

/** インポートできるドメインの項目 */
export const domainImportFields = [
  "name",
  "description",
  "url",
  "startDate",
  "endDate",
  "surveyItems",
] as const;

export type DomainImportField = (typeof domainImportFields)[number];

/** 見出しの表記ゆれ（大小文字・区切り記号・別名）を吸収する対応表 */
const HEADER_ALIASES: Record<string, DomainImportField> = {
  name: "name",
  domain: "name",
  domainname: "name",
  description: "description",
  url: "url",
  startdate: "startDate",
  enddate: "endDate",
  surveyitems: "surveyItems",
  surveyitem: "surveyItems",
  ドメイン名: "name",
  説明: "description",
  開始日: "startDate",
  終了日: "endDate",
  診断実施項目: "surveyItems",
  // 名前を変える前の見出し。以前の見出しのまま作った CSV もインポートできる
  検査実施項目: "surveyItems",
};

/** 見出しに対応する項目。対応する項目の無い見出しは null（ユーザーが割り当てる） */
export function resolveDomainHeader(header: string): DomainImportField | null {
  return (
    HEADER_ALIASES[
      header
        .trim()
        .toLowerCase()
        .replace(/[_\s-]/g, "")
    ] ?? null
  );
}

/**
 * CSV / TSV を行と列に分ける。1行目（見出し）にタブがあれば TSV とみなす
 * （クォート内の値のタブで誤判定しないよう、1行目だけで判定する）。
 * BOM と空行を除く。
 *
 * @throws クォートが閉じられていないとき（行番号付きのメッセージ）
 */
export function parseDelimitedText(text: string): RawCsvRecord[] {
  const withoutBom = text.replace(/^\uFEFF/, "");
  const firstLine = withoutBom.split(/\r?\n/).find((line) => line.trim()) ?? "";
  const { records, error } = tokenize(withoutBom, firstLine.includes("\t") ? "\t" : ",");
  if (error) throw new Error(error);
  return records.filter((record) => record.fields.some((field) => field.trim().length > 0));
}
