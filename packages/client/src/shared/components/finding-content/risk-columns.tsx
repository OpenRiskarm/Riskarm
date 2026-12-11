import {
  type Feasibility,
  feasibilityValues,
  type RiskLevel,
  riskLevelFilterValues,
  type Severity,
  severityValues,
} from "@riskarm/shared";
import type { ListFilterBinding } from "../../hooks/use-list-params";
import {
  type ColumnFilter,
  centerColumnMeta,
  createDataColumnHelper,
  type DataColumn,
  toFilterOptions,
} from "../data-table";
import { FeasibilityBadge, FindingRiskBadge, SeverityBadge } from "./risk-badge";

interface Rated {
  notFound: boolean;
  riskLevel: RiskLevel;
  severity: Severity;
  feasibility: Feasibility;
}

type RiskFilterKey = "riskLevel" | "severity" | "feasibility";

/** 被害度・実現度は危険度から読み取れるので、パネルを開いて表が狭いときは隠す */
const centerHiddenWithPanel = { ...centerColumnMeta, hideWithPanel: true };

/** Finding とテンプレートの一覧の危険度・被害度・実現度の列。未検出は被害度・実現度を「-」にする */
export function riskColumns<T extends Rated>(): DataColumn<T>[] {
  const helper = createDataColumnHelper<T>();
  return [
    helper.accessor((row) => row.riskLevel, {
      id: "riskLevel",
      header: "危険度",
      meta: centerColumnMeta,
      cell: ({ row: { original } }) => <FindingRiskBadge item={original} />,
    }),
    helper.accessor((row) => row.severity, {
      id: "severity",
      header: "被害度",
      meta: centerHiddenWithPanel,
      cell: ({ row: { original } }) =>
        original.notFound ? "-" : <SeverityBadge value={original.severity} />,
    }),
    helper.accessor((row) => row.feasibility, {
      id: "feasibility",
      header: "実現度",
      meta: centerHiddenWithPanel,
      cell: ({ row: { original } }) =>
        original.notFound ? "-" : <FeasibilityBadge value={original.feasibility} />,
    }),
  ];
}

const RISK_OPTIONS = toFilterOptions(riskLevelFilterValues);
const SEVERITY_OPTIONS = toFilterOptions(severityValues);
const FEASIBILITY_OPTIONS = toFilterOptions(feasibilityValues);

/** riskColumns の列の検索欄。キーは列 id と同じクエリ名 */
export function riskColumnFilters(list: {
  filter: (key: RiskFilterKey) => ListFilterBinding;
}): Record<RiskFilterKey, ColumnFilter> {
  return {
    riskLevel: {
      kind: "select",
      label: "危険度",
      options: RISK_OPTIONS,
      ...list.filter("riskLevel"),
    },
    severity: {
      kind: "select",
      label: "被害度",
      options: SEVERITY_OPTIONS,
      ...list.filter("severity"),
    },
    feasibility: {
      kind: "select",
      label: "実現度",
      options: FEASIBILITY_OPTIONS,
      ...list.filter("feasibility"),
    },
  };
}
