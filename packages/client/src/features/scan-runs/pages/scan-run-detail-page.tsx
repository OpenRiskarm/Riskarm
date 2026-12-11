import type React from "react";
import { Navigate, useNavigate, useParams } from "react-router";
import { ErrorState } from "../../../shared/components/error-state";
import { PageHeader } from "../../../shared/components/page-header";
import { PageSkeleton } from "../../../shared/components/skeleton";
import { domainBreadcrumbs, domainPaths } from "../../../shared/domain-outlet";
import { useAuth } from "../../auth/auth-context";
import { useDomainQuery } from "../../domains/use-domains";
import { ScanRunContent, useDeleteScanRunAction } from "../components/scan-run-panel";
import { useScanRunQuery } from "../use-scan-runs";

/** スキャン記録の詳細画面。パネルと同じ入力欄とファイルを、画面の幅で表示する */
export const ScanRunDetailPage: React.FC = () => {
  const params = useParams<{ id: string; scanId: string }>();
  const domainId = Number.parseInt(params.id ?? "", 10);
  const scanRunId = Number.parseInt(params.scanId ?? "", 10);
  const navigate = useNavigate();
  const { user } = useAuth();
  const query = useScanRunQuery(domainId, scanRunId);
  const domainQuery = useDomainQuery(domainId);
  const run = query.data;
  // ドメインを取得できなければ、見せるだけにし、編集の操作を出さない
  const readOnly = domainQuery.data?.deleted ?? true;
  // フックは取得の前にも呼ぶので、記録が無い間は null を渡す
  const deleteAction = useDeleteScanRunAction(domainId, run ?? null, readOnly, () =>
    navigate(domainPaths.scans(domainId)),
  );

  if (query.isLoading || domainQuery.isLoading) {
    // 作成者かどうかは記録を読み込むまで分からないので、管理者のときだけ「…」の高さを取る
    return <PageSkeleton actions={user?.isAdmin} />;
  }
  if (query.error || !run) {
    return (
      <ErrorState
        error={query.error}
        notFoundMessage="スキャン記録が見つかりません。"
        back={{ to: domainPaths.scans(domainId), label: "スキャン記録に戻る" }}
      />
    );
  }
  // URL のドメインが違っても、記録のドメインの画面として開き直す
  if (run.domainId !== domainId) {
    return <Navigate to={domainPaths.scanRunDetail(run.domainId, run.id)} replace />;
  }

  return (
    <>
      <PageHeader
        title={run.tool}
        breadcrumbs={domainBreadcrumbs({ id: domainId, name: domainQuery.data?.name }, "scans", {
          label: run.tool,
        })}
        menuItems={deleteAction ? [deleteAction] : undefined}
      />
      {/* 見出しの操作はほかの画面と同じくページの右端に置き、フォームの本文だけを幅で区切る */}
      <section aria-label="スキャン記録" className="max-w-3xl">
        <ScanRunContent
          domainId={domainId}
          run={run}
          readOnly={readOnly}
          onReload={async () => {
            const result = await query.refetch();
            if (result.error) throw result.error;
            return result.data;
          }}
        />
      </section>
    </>
  );
};
