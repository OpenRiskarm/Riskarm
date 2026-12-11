export interface RenderDomainContext {
  id?: number;
  name?: string;
  url?: string | null;
  startDate?: string | null;
  endDate?: string | null;
  description?: string | null;
}

/** 呼び出し側は DB 行をそのまま渡すため、差し込めるキーをここで限定する */
const RENDERABLE_KEYS = new Set<string>([
  "id",
  "name",
  "url",
  "startDate",
  "endDate",
  "description",
]);

const PLACEHOLDER = /\{\{\s*domain\.([a-zA-Z0-9_]+)\s*\}\}/g;

export interface ReportTitlePart {
  text: string;
  /** `{{ domain.xxx }}` に差し込んだ値。表紙ではこの途中で改行しない */
  variable: boolean;
}

/**
 * レポートタイトルを固定の文字と `{{ domain.xxx }}` に差し込んだ値に分ける。空の部分は含めない。
 * テンプレートエンジンではないので、未知のキーは空文字になる。
 */
export function reportTitleParts(template: string, domain: RenderDomainContext): ReportTitlePart[] {
  const parts: ReportTitlePart[] = [];
  let rest = 0;
  for (const match of template.matchAll(PLACEHOLDER)) {
    parts.push({ text: template.slice(rest, match.index), variable: false });
    const key = match[1];
    const value = RENDERABLE_KEYS.has(key) ? domain[key as keyof RenderDomainContext] : null;
    parts.push({ text: value == null ? "" : String(value), variable: true });
    rest = match.index + match[0].length;
  }
  parts.push({ text: template.slice(rest), variable: false });
  return parts.filter((part) => part.text !== "");
}

export function renderReportTitle(template: string, domain: RenderDomainContext): string {
  return reportTitleParts(template, domain)
    .map((part) => part.text)
    .join("");
}
