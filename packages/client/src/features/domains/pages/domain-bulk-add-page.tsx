import { domainKeys, MAX_DOMAIN_IMPORT_ROWS } from "@riskarm/shared";
import { List } from "lucide-react";
import type React from "react";
import { useMemo } from "react";
import { ButtonLink } from "../../../shared/components/button";
import { ErrorState } from "../../../shared/components/error-state";
import { ImportWizard } from "../../../shared/components/import-wizard/import-wizard";
import type { ImportColumn } from "../../../shared/components/import-wizard/types";
import { PageHeader } from "../../../shared/components/page-header";
import { Skeleton } from "../../../shared/components/skeleton";
import {
  DOMAIN_FIELD_LABELS,
  type DomainDraft,
  domainCsvFormat,
  domainRowKeys,
  validateDomainDraft,
} from "../domain-import";
import { useBulkCreateDomainsMutation, useDomainOptionsQuery } from "../use-domains";

const FORMATS = [domainCsvFormat];

const rowLabel = (draft: DomainDraft) => draft.name;

const COLUMNS: ImportColumn<DomainDraft>[] = (
  ["name", "url", "description", "startDate", "endDate", "surveyItems"] as const
).map((id) => ({ id, header: DOMAIN_FIELD_LABELS[id], editable: true }));

export const DomainBulkAddPage: React.FC = () => {
  const optionsQuery = useDomainOptionsQuery();
  const bulkCreateMutation = useBulkCreateDomainsMutation();
  const existingKeys = useMemo(
    () =>
      new Set(
        (optionsQuery.data ?? []).flatMap((option) =>
          domainKeys({ name: option.label, url: option.url }),
        ),
      ),
    [optionsQuery.data],
  );

  return (
    <div>
      <PageHeader
        title="ドメインのインポート"
        breadcrumbs={[{ label: "ドメイン", to: "/domains" }, { label: "ドメインのインポート" }]}
      />
      {/* 登録後の再取得が失敗しても、結果やプレビューを消さない */}
      {optionsQuery.error && !optionsQuery.data ? (
        <ErrorState
          title="登録済みのドメインを取得できませんでした"
          error={optionsQuery.error}
          onRetry={() => optionsQuery.refetch()}
        />
      ) : optionsQuery.isPending ? (
        <div aria-busy="true" className="flex flex-col gap-3">
          <Skeleton className="h-10 w-80" />
          <Skeleton className="h-40 w-full" />
        </div>
      ) : (
        <ImportWizard
          formats={FORMATS}
          columns={COLUMNS}
          validate={validateDomainDraft}
          getKeys={domainRowKeys}
          existingKeys={existingKeys}
          allowDuplicates
          maxRows={MAX_DOMAIN_IMPORT_ROWS}
          importMutation={bulkCreateMutation}
          rowLabel={rowLabel}
          doneActions={
            <ButtonLink to="/domains" variant="primary" icon={List}>
              ドメインへ
            </ButtonLink>
          }
        />
      )}
    </div>
  );
};
