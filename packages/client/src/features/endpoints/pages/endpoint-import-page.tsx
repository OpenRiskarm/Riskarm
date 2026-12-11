import { endpointKey, MAX_IMPORT_ENDPOINTS } from "@riskarm/shared";
import { List } from "lucide-react";
import type React from "react";
import { useMemo } from "react";
import { useParams } from "react-router";
import { ButtonLink } from "../../../shared/components/button";
import { ErrorState } from "../../../shared/components/error-state";
import { ImportWizard } from "../../../shared/components/import-wizard/import-wizard";
import { PageHeader } from "../../../shared/components/page-header";
import { Skeleton } from "../../../shared/components/skeleton";
import { domainBreadcrumbs, domainPaths } from "../../../shared/domain-outlet";
import { useDomainQuery } from "../../domains/use-domains";
import {
  ENDPOINT_IMPORT_COLUMNS,
  importedEndpointKeys,
  mergeByStoredKey,
  validateImportedEndpoint,
} from "../endpoint-import";
import { endpointImporters, type ImportedEndpoint } from "../importers";
import { useEndpointOptionsQuery, useImportEndpointsMutation } from "../use-endpoints";

const rowLabel = (draft: ImportedEndpoint) => `${draft.method} ${draft.path}`;

export const EndpointImportPage: React.FC = () => {
  const domainId = Number.parseInt(useParams<{ id: string }>().id ?? "", 10);
  const domainQuery = useDomainQuery(domainId);
  const optionsQuery = useEndpointOptionsQuery(domainId);
  const importMutation = useImportEndpointsMutation(domainId);
  const domainUrl = domainQuery.data?.url ?? "";

  const validate = useMemo(() => validateImportedEndpoint(domainUrl), [domainUrl]);
  const formats = useMemo(
    () =>
      endpointImporters.map((importer) => ({
        ...importer,
        parse: async (text: string) => {
          const parsed = await importer.parse(text);
          return { ...parsed, rows: mergeByStoredKey(parsed.rows, domainUrl) };
        },
      })),
    [domainUrl],
  );
  const existingKeys = useMemo(
    () => new Set((optionsQuery.data ?? []).map(endpointKey)),
    [optionsQuery.data],
  );

  const listPath = domainPaths.endpoints(domainId);
  // 登録後の再取得が失敗しても、結果やプレビューを消さない
  const error =
    (!domainQuery.data && domainQuery.error) || (!optionsQuery.data && optionsQuery.error);
  const domain = domainQuery.data;

  return (
    <div>
      <PageHeader
        title="エンドポイントのインポート"
        breadcrumbs={domainBreadcrumbs({ id: domainId, name: domain?.name }, "endpoints", {
          label: "インポート",
        })}
      />
      {error ? (
        <ErrorState
          title="インポートの準備に失敗しました"
          error={error}
          onRetry={() => {
            domainQuery.refetch();
            optionsQuery.refetch();
          }}
          back={{ to: listPath, label: "エンドポイントに戻る" }}
        />
      ) : !domain || optionsQuery.isPending ? (
        <div aria-busy="true" className="flex flex-col gap-3">
          <Skeleton className="h-10 w-80" />
          <Skeleton className="h-40 w-full" />
        </div>
      ) : domain.deleted ? (
        <ErrorState
          error={null}
          notFoundMessage="削除されたドメインにはインポートできません。"
          fullPage={false}
          back={{ to: listPath, label: "エンドポイントに戻る" }}
        />
      ) : (
        <ImportWizard
          formats={formats}
          columns={ENDPOINT_IMPORT_COLUMNS}
          validate={validate}
          getKeys={importedEndpointKeys}
          existingKeys={existingKeys}
          allowDuplicates={false}
          maxRows={MAX_IMPORT_ENDPOINTS}
          importMutation={importMutation}
          rowLabel={rowLabel}
          doneActions={
            <ButtonLink to={listPath} variant="primary" icon={List}>
              エンドポイントへ
            </ButtonLink>
          }
        />
      )}
    </div>
  );
};
