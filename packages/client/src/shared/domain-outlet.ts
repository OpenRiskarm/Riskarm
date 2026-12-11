import { type AuthzCellKey, AuthzTarget, type DomainResponse } from "@riskarm/shared";
import { useOutletContext } from "react-router";
import type { BreadcrumbItem } from "./components/page-header";
import type { RouteTab } from "./components/tabs";

export interface DomainOutletContext {
  domain: DomainResponse;
}

/** ドメイン詳細のタブ（子ルート）で、レイアウトが読み込んだドメインを受け取る */
export const useDomainOutlet = () => useOutletContext<DomainOutletContext>();

/** ドメイン詳細と、その配下の画面のパス。概要は index ルート */
export const domainPaths = {
  overview: (domainId: number) => `/domains/${domainId}`,
  edit: (domainId: number) => `/domains/${domainId}/edit`,
  report: (domainId: number) => `/domains/${domainId}/report`,
  reportSettings: (domainId: number) => `/domains/${domainId}/report/settings`,
  vulnerabilities: (domainId: number) => `/domains/${domainId}/vulnerabilities`,
  endpoints: (domainId: number) => `/domains/${domainId}/endpoints`,
  endpointImport: (domainId: number) => `/domains/${domainId}/endpoints/import`,
  tests: (domainId: number) => `/domains/${domainId}/tests`,
  authz: (domainId: number) => `/domains/${domainId}/authz`,
  /** セルのパネルを開いた認可タブ。自分のデータは target を付けない（useAuthzCellPanel と同じ形） */
  authzCell: (domainId: number, cell: AuthzCellKey) =>
    `/domains/${domainId}/authz?endpoint=${cell.endpointId}&role=${cell.roleId}${
      cell.target === AuthzTarget.OTHER ? `&target=${cell.target}` : ""
    }`,
  credentials: (domainId: number) => `/domains/${domainId}/credentials`,
  flows: (domainId: number) => `/domains/${domainId}/flows`,
  findings: (domainId: number) => `/domains/${domainId}/findings`,
  scans: (domainId: number) => `/domains/${domainId}/scans`,
  history: (domainId: number) => `/domains/${domainId}/history`,
  /** スキャン記録のパネルを開いた一覧 */
  scanRun: (domainId: number, scanRunId: number) => `/domains/${domainId}/scans?scan=${scanRunId}`,
  scanRunDetail: (domainId: number, scanRunId: number) => `/domains/${domainId}/scans/${scanRunId}`,
  /** query はFinding の作成の初期値（templateId / testItemId / endpointId と roleId、他の利用者のデータは target=OTHER） */
  findingAdd: (domainId: number, query?: URLSearchParams) =>
    `/domains/${domainId}/findings/add${query ? `?${query}` : ""}`,
  testItem: (domainId: number, testItemId: number) => `/domains/${domainId}/tests/${testItemId}`,
};

/** ドメイン詳細のタブ。読み込み中のスケルトンにも同じタブを描くので、ドメインの id だけで作る */
export const domainTabs = (domainId: number): { label: string; items: readonly RouteTab[] } => ({
  label: "ドメイン詳細のタブ",
  items: [
    { to: domainPaths.overview(domainId), label: "概要", end: true },
    { to: domainPaths.findings(domainId), label: "Finding" },
    { to: domainPaths.tests(domainId), label: "診断項目" },
    { to: domainPaths.authz(domainId), label: "認可" },
    { to: domainPaths.credentials(domainId), label: "アカウント" },
    { to: domainPaths.endpoints(domainId), label: "エンドポイント" },
    { to: domainPaths.flows(domainId), label: "遷移フロー" },
    { to: domainPaths.scans(domainId), label: "スキャン" },
    { to: domainPaths.history(domainId), label: "更新履歴" },
  ],
});

/** パンくずの階層にするタブ。domainTabs の項目のうち、配下に画面を持つもの */
type DomainTabPath = "findings" | "tests" | "endpoints" | "scans";

/**
 * ドメイン配下の画面のパンくず。「ドメイン > ドメイン名 > タブ > 続く階層」の順に並べる。
 * name は読み込み中に undefined を渡す（階層の数とリンク先は読み込みの前後で変えない）。
 * 続く階層が無ければ、最後の階層を現在のページにする
 */
export const domainBreadcrumbs = (
  domain: { id: number; name: string | undefined },
  tab: DomainTabPath | null,
  ...rest: BreadcrumbItem[]
): BreadcrumbItem[] => {
  const tabPath = tab && domainPaths[tab](domain.id);
  const tabItem = domainTabs(domain.id).items.find((item) => item.to === tabPath);
  const steps: BreadcrumbItem[] = [
    { label: "ドメイン", to: "/domains" },
    { label: domain.name ?? "…", to: domainPaths.overview(domain.id) },
    ...(tabItem ? [{ label: tabItem.label, to: tabItem.to }] : []),
  ];
  if (rest.length > 0) return [...steps, ...rest];
  return steps.map((step, index) => (index === steps.length - 1 ? { label: step.label } : step));
};
