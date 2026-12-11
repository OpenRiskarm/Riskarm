import { List } from "lucide-react";
import type React from "react";
import { useMemo } from "react";
import { ButtonLink } from "../../../shared/components/button";
import { ErrorState } from "../../../shared/components/error-state";
import { ImportWizard } from "../../../shared/components/import-wizard/import-wizard";
import { PageHeader } from "../../../shared/components/page-header";
import { Skeleton } from "../../../shared/components/skeleton";
import { useTemplateOptionsQuery } from "../../templates/use-templates";
import {
  perspectiveRowKey,
  perspectiveTransferFormat,
  TRANSFER_IMPORT_COLUMNS,
  type TransferDraft,
  templateRowKey,
  transferRowKeys,
  validateTransferDraft,
} from "../perspective-import";
import { useImportPerspectivesMutation, usePerspectiveOptionsQuery } from "../use-perspectives";

const FORMATS = [perspectiveTransferFormat];

const rowLabel = (draft: TransferDraft) => draft.title;

export const PerspectiveImportPage: React.FC = () => {
  const templateOptions = useTemplateOptionsQuery();
  // domainId を省略するとグローバルの有効な診断観点だけになり、サーバーの重複の判定とそろう
  const perspectiveOptions = usePerspectiveOptionsQuery();
  const importMutation = useImportPerspectivesMutation();
  const existingKeys = useMemo(
    () =>
      new Set([
        ...(templateOptions.data ?? []).map((option) => templateRowKey(option.label)),
        ...(perspectiveOptions.data ?? []).map((option) =>
          perspectiveRowKey({ target: option.target, title: option.label }),
        ),
      ]),
    [templateOptions.data, perspectiveOptions.data],
  );

  // 登録後の再取得が失敗しても、結果やプレビューを消さない
  const error =
    (!templateOptions.data && templateOptions.error) ||
    (!perspectiveOptions.data && perspectiveOptions.error);

  return (
    <div>
      <PageHeader
        title="診断観点とテンプレートのインポート"
        breadcrumbs={[
          { label: "診断観点", to: "/perspectives" },
          { label: "診断観点とテンプレートのインポート" },
        ]}
      />
      {error ? (
        <ErrorState
          title="登録済みの診断観点とテンプレートを取得できませんでした"
          error={error}
          onRetry={() => {
            templateOptions.refetch();
            perspectiveOptions.refetch();
          }}
        />
      ) : templateOptions.isPending || perspectiveOptions.isPending ? (
        <div aria-busy="true" className="flex flex-col gap-3">
          <Skeleton className="h-10 w-80" />
          <Skeleton className="h-40 w-full" />
        </div>
      ) : (
        <ImportWizard
          formats={FORMATS}
          columns={TRANSFER_IMPORT_COLUMNS}
          validate={validateTransferDraft}
          getKeys={transferRowKeys}
          existingKeys={existingKeys}
          allowDuplicates={false}
          importMutation={importMutation}
          rowLabel={rowLabel}
          doneActions={
            <>
              <ButtonLink to="/perspectives" variant="primary" icon={List}>
                診断観点へ
              </ButtonLink>
              <ButtonLink to="/templates" variant="secondary" outline icon={List}>
                テンプレートへ
              </ButtonLink>
            </>
          }
        />
      )}
    </div>
  );
};
