import {
  type DomainRevisionSnapshot,
  REPORT_LAYOUT_LABELS,
  REPORT_SECTION_LABELS,
  reportSectionsOrDefault,
} from "@riskarm/shared";
import type React from "react";
import { DeletedBadge } from "../../../shared/components/badge";
import type { RevisionField } from "../../../shared/components/revision-history/revision-fields";
import { RevisionHistory } from "../../../shared/components/revision-history/revision-history";
import {
  RevisionEditLink,
  revisionEditPath,
} from "../../../shared/components/revision-history/revision-restore";
import { domainPaths, useDomainOutlet } from "../../../shared/domain-outlet";
import { formatDate } from "../../../shared/utils/date";
import { useAttributesLoadError } from "../../attributes/components/attribute-fields";
import { useAttributeNames } from "../../attributes/use-attributes";

type Snapshot = DomainRevisionSnapshot;

// 2 つの編集画面がそれぞれ変える項目。削除はどちらの画面でも変えない
const BASIC_KEYS = [
  "name",
  "description",
  "url",
  "startDate",
  "endDate",
  "surveyItems",
  "attributeIds",
] satisfies (keyof Snapshot)[];
const REPORT_KEYS = ["reportLayout", "reportAuthor", "reportSections"] satisfies (keyof Snapshot)[];

/** 報告書の構成を、節ごとに見出しを付けた 1 つの文章にする。null は既定の構成 */
export const sectionsText = (sections: Snapshot["reportSections"]) =>
  reportSectionsOrDefault(sections)
    .map((section) => {
      if (section.kind === "text") {
        const pageBreak = section.pageBreakBefore ? "（前で改ページする）" : "";
        return `■ ${section.title}${pageBreak}\n${section.body}`;
      }
      const notes =
        section.kind === "appendix"
          ? `${section.enabled ? "" : "（含めない）"}${section.flows ? "（遷移フローを含める）" : ""}`
          : "";
      return `■ ${REPORT_SECTION_LABELS[section.kind]}${notes}`;
    })
    .join("\n\n");

const value = (
  key: keyof Snapshot,
  label: string,
  render: (snapshot: Snapshot) => React.ReactNode,
): RevisionField<Snapshot> => ({ kind: "value", key, label, value: (s) => s[key], render });

/** ドメインの基本情報と報告書の設定の更新履歴 */
export const DomainHistoryTab: React.FC = () => {
  const { domain } = useDomainOutlet();
  const attributeName = useAttributeNames();
  const attributesError = useAttributesLoadError();

  // 編集画面の並びに、報告書の設定を続ける
  const fields: RevisionField<Snapshot>[] = [
    { kind: "text", key: "name", label: "ドメイン名", text: (s) => s.name },
    { kind: "text", key: "description", label: "説明", text: (s) => s.description },
    value("url", "URL", (s) => s.url || "-"),
    value("startDate", "開始日", (s) => formatDate(s.startDate)),
    value("endDate", "終了日", (s) => formatDate(s.endDate)),
    {
      kind: "text",
      key: "surveyItems",
      label: "診断実施項目",
      text: (s) => s.surveyItems.join("\n"),
    },
    {
      kind: "list",
      key: "attributeIds",
      label: "属性",
      items: (s) => s.attributeIds.map((id) => ({ key: String(id), label: attributeName(id) })),
    },
    value("reportLayout", "報告書のレイアウト", (s) => REPORT_LAYOUT_LABELS[s.reportLayout]),
    value("reportAuthor", "表紙の作成者", (s) => s.reportAuthor || "システム設定の作成者"),
    {
      kind: "text",
      key: "reportSections",
      label: "報告書の構成",
      text: (s) => sectionsText(s.reportSections),
    },
    value("deleted", "削除", (s) => (s.deleted ? <DeletedBadge /> : "-")),
  ];

  const history = (
    <RevisionHistory
      apiPath={`/api/domains/${domain.id}`}
      fields={fields}
      // 削除済みのドメインはサーバーが更新を受け付けない
      restoreActions={
        domain.deleted
          ? undefined
          : (version, laterChanges) => (
              <>
                <RevisionEditLink
                  to={revisionEditPath(domainPaths.edit(domain.id), version)}
                  laterChanges={laterChanges}
                  fields={BASIC_KEYS}
                >
                  基本情報を v{version} の内容で編集
                </RevisionEditLink>
                <RevisionEditLink
                  to={revisionEditPath(domainPaths.reportSettings(domain.id), version)}
                  laterChanges={laterChanges}
                  fields={REPORT_KEYS}
                >
                  報告書の設定を v{version} の内容で編集
                </RevisionEditLink>
              </>
            )
      }
    />
  );
  return (
    <div className="flex flex-col gap-6">
      {attributesError}
      {history}
    </div>
  );
};
