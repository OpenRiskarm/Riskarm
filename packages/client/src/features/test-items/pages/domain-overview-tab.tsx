import type React from "react";
import { useDomainOutlet } from "../../../shared/domain-outlet";
import { AttributeBadges } from "../../attributes/components/attribute-fields";
import { TestItemPanel, useTestPanel } from "../components/test-item-panel";
import { TestMatrix } from "../components/test-matrix";

/** ドメインの基本情報と、エンドポイント × 診断観点のマトリクス */
export const DomainOverviewTab: React.FC = () => {
  const { domain } = useDomainOutlet();
  const panel = useTestPanel();

  // 同じ名前の項目が並ぶことがあるので位置もキーに含める
  const surveyItems = domain.surveyItems.map((text, order) => ({ key: `${order}-${text}`, text }));

  // URL と診断期間はページの見出しの下に出している
  return (
    <div className="flex flex-col gap-8">
      {(domain.description || surveyItems.length > 0 || domain.attributeIds.length > 0) && (
        <dl className="flex max-w-3xl flex-col border-t border-border text-sm">
          {domain.description && (
            <OverviewRow term="説明">
              <span className="whitespace-pre-wrap">{domain.description}</span>
            </OverviewRow>
          )}
          {domain.attributeIds.length > 0 && (
            <OverviewRow term="属性">
              <AttributeBadges ids={domain.attributeIds} />
            </OverviewRow>
          )}
          {surveyItems.length > 0 && (
            <OverviewRow term="診断実施項目">
              <ul className="list-disc list-inside">
                {surveyItems.map((item) => (
                  <li key={item.key}>{item.text}</li>
                ))}
              </ul>
            </OverviewRow>
          )}
        </dl>
      )}

      <TestMatrix
        domainId={domain.id}
        readOnly={domain.deleted}
        selectedId={panel.id}
        onOpen={panel.open}
      />
      {panel.id !== null && (
        <TestItemPanel
          domainId={domain.id}
          testItemId={panel.id}
          readOnly={domain.deleted}
          onClose={panel.close}
        />
      )}
    </div>
  );
};

const OverviewRow: React.FC<{ term: string; children: React.ReactNode }> = ({ term, children }) => (
  <div className="flex gap-4 border-b border-border py-2">
    <dt className="w-32 shrink-0 font-medium text-text-secondary">{term}</dt>
    <dd className="min-w-0 text-text-primary">{children}</dd>
  </div>
);
