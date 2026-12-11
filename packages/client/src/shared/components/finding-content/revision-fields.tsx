import type { FindingResponse } from "@riskarm/shared";
import type { RevisionField } from "../revision-history/revision-fields";
import { FeasibilityBadge, SeverityBadge } from "./risk-badge";

type Content = Pick<
  FindingResponse,
  | "title"
  | "notFound"
  | "severity"
  | "feasibility"
  | "severityReason"
  | "feasibilityReason"
  | "description"
  | "reproductionSteps"
  | "solutions"
  | "otherRemarks"
  | "references"
>;

/** 再現手順を、手順の番号を見出しにした 1 つの文章にする。空の手順は詳細画面と同じく除く */
export const stepsText = (steps: readonly string[]) =>
  steps
    .filter((step) => step.trim() !== "")
    .map((step, index) => `手順 ${index + 1}\n${step}`)
    .join("\n\n");

/** 参考文献を 1 件 1 行の文章にする。同じ文献を重ねて登録できるので、追加・削除の一覧にせず行で比べる */
const referencesText = (references: Content["references"]) =>
  references
    .map(({ title, publisher, url }) =>
      [publisher ? `${title}（${publisher}）` : title, url].filter(Boolean).join(" "),
    )
    .join("\n");

/**
 * Finding とテンプレートの本文の項目。並びは各画面で決めるので、キーで引けるようにする
 *
 * @example
 * const { title, description } = findingContentRevisionFields<TemplateRevisionSnapshot>();
 */
export function findingContentRevisionFields<S extends Content>() {
  return {
    title: { kind: "text", key: "title", label: "タイトル", text: (s) => s.title },
    notFound: {
      kind: "value",
      key: "notFound",
      label: "未検出",
      value: (s) => s.notFound,
      render: (s) => (s.notFound ? "はい" : "いいえ"),
    },
    severity: {
      kind: "value",
      key: "severity",
      label: "被害度",
      value: (s) => s.severity,
      render: (s) => <SeverityBadge value={s.severity} />,
    },
    feasibility: {
      kind: "value",
      key: "feasibility",
      label: "実現度",
      value: (s) => s.feasibility,
      render: (s) => <FeasibilityBadge value={s.feasibility} />,
    },
    severityReason: {
      kind: "text",
      key: "severityReason",
      label: "被害度の理由",
      text: (s) => s.severityReason,
    },
    feasibilityReason: {
      kind: "text",
      key: "feasibilityReason",
      label: "実現度の理由",
      text: (s) => s.feasibilityReason,
    },
    description: { kind: "text", key: "description", label: "説明", text: (s) => s.description },
    reproductionSteps: {
      kind: "text",
      key: "reproductionSteps",
      label: "再現手順",
      text: (s) => stepsText(s.reproductionSteps),
    },
    solutions: { kind: "text", key: "solutions", label: "対策方法", text: (s) => s.solutions },
    otherRemarks: {
      kind: "text",
      key: "otherRemarks",
      label: "補足",
      text: (s) => s.otherRemarks,
    },
    references: {
      kind: "text",
      key: "references",
      label: "参考文献",
      text: (s) => referencesText(s.references),
    },
  } satisfies Record<keyof Content, RevisionField<S>>;
}
