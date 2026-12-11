import type { FindingLocation, FindingResponse } from "@riskarm/shared";
import type React from "react";
import { emptyValue } from "../detail-section";
import { metaTermClass } from "../styles";
import { formatLocation } from "./location-format";
import { FeasibilityBadge, FindingRiskBadge, SeverityBadge } from "./risk-badge";

/** 編集できるのは管理者と担当者。削除済みは編集させない */
export function canEditFinding(
  finding: Pick<FindingResponse, "deleted" | "assignedUserId">,
  user: { id: number; isAdmin: boolean } | null | undefined,
): boolean {
  return !finding.deleted && Boolean(user?.isAdmin || finding.assignedUserId === user?.id);
}

/** 危険度・被害度・実現度。未検出は危険度だけを「未検出」と示す */
export const FindingRiskTerms: React.FC<{
  finding: Pick<FindingResponse, "notFound" | "riskLevel" | "severity" | "feasibility">;
}> = ({ finding }) => (
  <>
    <dt className={metaTermClass}>危険度</dt>
    <dd>
      <FindingRiskBadge item={finding} />
    </dd>
    <dt className={metaTermClass}>被害度</dt>
    <dd>{finding.notFound ? "-" : <SeverityBadge value={finding.severity} />}</dd>
    <dt className={metaTermClass}>実現度</dt>
    <dd>{finding.notFound ? "-" : <FeasibilityBadge value={finding.feasibility} />}</dd>
  </>
);

/** 発生箇所の一覧。無ければ「-」 */
export const FindingLocationList: React.FC<{ locations: readonly FindingLocation[] }> = ({
  locations,
}) =>
  locations.length > 0 ? (
    <ul className="flex flex-col gap-1 font-mono text-sm text-text-primary">
      {locations.map((location) => (
        <li
          key={`${location.endpointId}-${location.parameter}-${location.role?.id ?? ""}-${location.role?.target ?? ""}`}
          className="break-all"
        >
          {formatLocation(location)}
        </li>
      ))}
    </ul>
  ) : (
    emptyValue
  );
