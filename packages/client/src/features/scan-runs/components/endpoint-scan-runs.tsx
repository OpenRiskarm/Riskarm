import { Paperclip } from "lucide-react";
import type React from "react";
import { Link } from "react-router";
import { ErrorState } from "../../../shared/components/error-state";
import { SectionHeading } from "../../../shared/components/section-heading";
import { SkeletonBlock } from "../../../shared/components/skeleton";
import { labelTextClass, linkClass } from "../../../shared/components/styles";
import { domainPaths } from "../../../shared/domain-outlet";
import { formatDateTime } from "../../../shared/utils/date";
import { useScanRunsQuery } from "../use-scan-runs";

/** エンドポイントを対象にしたスキャン記録。各記録はスキャンタブのパネルで開く */
export const EndpointScanRuns: React.FC<{ domainId: number; endpointId: number }> = ({
  domainId,
  endpointId,
}) => {
  const query = useScanRunsQuery(domainId, endpointId);

  return (
    <section aria-labelledby={`endpoint-${endpointId}-scans`} className="flex flex-col gap-2">
      <SectionHeading id={`endpoint-${endpointId}-scans`} className={labelTextClass}>
        スキャン記録
      </SectionHeading>
      {query.isPending ? (
        <SkeletonBlock rows={2} rowClassName="h-5 w-full" />
      ) : query.error ? (
        <ErrorState
          title="スキャン記録の取得に失敗しました"
          error={query.error}
          onRetry={() => query.refetch()}
        />
      ) : query.data.length === 0 ? (
        <p className="text-sm text-text-secondary">
          このエンドポイントのスキャン記録はまだありません。
        </p>
      ) : (
        <ul className="flex flex-col gap-1 text-sm">
          {query.data.map((run) => (
            <li key={run.id} className="flex items-center gap-2">
              <Link to={domainPaths.scanRun(domainId, run.id)} className={linkClass}>
                {run.tool}
              </Link>
              <span className="text-text-secondary tabular-nums">
                {formatDateTime(run.executedAt)}
              </span>
              {run.files.length > 0 && (
                <span className="inline-flex items-center gap-1 text-text-secondary">
                  <Paperclip className="size-3.5" aria-hidden="true" />
                  <span className="sr-only">ファイル</span>
                  {run.files.length} 件
                </span>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
};
