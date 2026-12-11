import type React from "react";
import { Navigate, useParams } from "react-router";
import { DetailSection } from "../../../shared/components/detail-section";
import { ErrorState } from "../../../shared/components/error-state";
import { MarkdownViewer } from "../../../shared/components/markdown-viewer";
import { PageHeader } from "../../../shared/components/page-header";
import { ReferenceList } from "../../../shared/components/reference-list";
import { PageSkeleton } from "../../../shared/components/skeleton";
import { scrollingAsideColumnClass } from "../../../shared/components/styles";
import { domainBreadcrumbs, domainPaths } from "../../../shared/domain-outlet";
import { TestItemEditor } from "../components/test-item-editor";
import { useTestItemQuery } from "../use-test-items";

export const TestItemDetailPage: React.FC = () => {
  const params = useParams<{ id: string; testId: string }>();
  const domainId = Number.parseInt(params.id ?? "", 10);
  const testItemId = Number.parseInt(params.testId ?? "", 10);
  const {
    data: item,
    isLoading,
    error,
  } = useTestItemQuery(Number.isNaN(testItemId) ? null : testItemId);

  if (isLoading) {
    return <PageSkeleton />;
  }
  if (error || !item) {
    return (
      <ErrorState
        error={error}
        notFoundMessage="診断項目が見つかりません。"
        back={{ to: domainPaths.overview(domainId), label: "ドメインの詳細に戻る" }}
      />
    );
  }
  // URL のドメインが違っても、項目のドメインの画面として開き直す
  if (item.domainId !== domainId) {
    return <Navigate to={domainPaths.testItem(item.domainId, item.id)} replace />;
  }

  const { perspective } = item;

  return (
    // 左が短くても右の列を画面の下端まで伸ばすよう、main の残りの高さまで広げる
    <div className="flex flex-1 flex-col">
      <PageHeader
        title={perspective.title}
        breadcrumbs={domainBreadcrumbs({ id: item.domainId, name: item.domain.name }, "tests", {
          label: perspective.title,
        })}
      />
      {/*
        左で結果を編集し、右の診断観点は読みながら編集できるよう画面の高さに収めて独立してスクロールさせる。
        右の列は中身の高さを行の高さに含めず（contain-size）、行の高さ（左の高さか画面の残り）に合わせる。
        右の列を画面の高さで伸ばすと、見出しの分だけページ全体がスクロールする
      */}
      <div className="grid flex-1 grid-cols-[minmax(0,1fr)_28rem] items-start gap-8">
        <section aria-label="診断項目の結果" className="min-w-0">
          <TestItemEditor item={item} />
        </section>
        <section
          aria-label="診断観点"
          className={`${scrollingAsideColumnClass} self-stretch contain-size`}
        >
          <p className="text-sm text-text-secondary">{perspective.category}</p>
          {perspective.description && (
            <DetailSection title="診断観点">
              <MarkdownViewer content={perspective.description} />
            </DetailSection>
          )}
          {perspective.procedure && (
            <DetailSection title="確認方法">
              <MarkdownViewer content={perspective.procedure} />
            </DetailSection>
          )}
          {perspective.remediation && (
            <DetailSection title="対策方法">
              <MarkdownViewer content={perspective.remediation} />
            </DetailSection>
          )}
          {perspective.references.length > 0 && (
            <DetailSection title="参考文献">
              <ReferenceList references={perspective.references} />
            </DetailSection>
          )}
        </section>
      </div>
    </div>
  );
};
