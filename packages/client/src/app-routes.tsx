import type React from "react";
import { Suspense } from "react";
import { Navigate, Route } from "react-router";
import { DomainDetailSkeleton } from "./features/domains/components/domain-detail-skeleton";
import { lazyPage } from "./lazy-page";
import { PageSkeleton, SkeletonBlock } from "./shared/components/skeleton";
import { withoutBasePath } from "./shared/utils/base-path";

const AccountLayout = lazyPage(() =>
  import("./features/account/pages/account-layout").then((m) => m.AccountLayout),
);
const ApiTokensPage = lazyPage(
  () => import("./features/api-tokens/pages/api-tokens-page").then((m) => m.ApiTokensPage),
  { tab: true },
);
const ChangePasswordPage = lazyPage(
  () => import("./features/users/pages/change-password-page").then((m) => m.ChangePasswordPage),
  { tab: true },
);
/** ドメイン詳細のタブの読み込み。キーは URL の `/domains/:id/` の後ろ（概要は空） */
const domainTabLoaders: Record<string, () => Promise<React.ComponentType>> = {
  "": () =>
    import("./features/test-items/pages/domain-overview-tab").then((m) => m.DomainOverviewTab),
  findings: () =>
    import("./features/findings/pages/domain-findings-tab").then((m) => m.DomainFindingsTab),
  tests: () => import("./features/test-items/pages/domain-tests-tab").then((m) => m.DomainTestsTab),
  authz: () => import("./features/authz/pages/domain-authz-tab").then((m) => m.DomainAuthzTab),
  credentials: () =>
    import("./features/credentials/pages/domain-credentials-tab").then(
      (m) => m.DomainCredentialsTab,
    ),
  endpoints: () =>
    Promise.all([
      import("./features/endpoints/pages/domain-endpoints-tab"),
      import("./features/scan-runs/components/endpoint-scan-runs"),
    ]).then(([{ DomainEndpointsTab }, { EndpointScanRuns }]) => () => (
      <DomainEndpointsTab relatedSection={EndpointScanRuns} />
    )),
  flows: () => import("./features/flows/pages/domain-flows-tab").then((m) => m.DomainFlowsTab),
  scans: () => import("./features/scan-runs/pages/domain-scans-tab").then((m) => m.DomainScansTab),
  history: () =>
    import("./features/domains/pages/domain-history-tab").then((m) => m.DomainHistoryTab),
};

const DomainDetailLayout = lazyPage(() => {
  // DomainDetailLayout はドメインを取得するまでタブを描かないので、開いた URL のタブを同時に読み込み始める。
  // 失敗はタブを描くときの読み込み（lazyPage）で画面に示すので、ここでは記録だけ残す
  const tab = withoutBasePath(window.location.pathname).split("/")[3] ?? "";
  if (Object.hasOwn(domainTabLoaders, tab)) {
    domainTabLoaders[tab]().catch((error: unknown) => {
      console.warn("タブの先読みに失敗しました", error);
    });
  }
  return import("./features/domains/pages/domain-detail-layout").then((m) => m.DomainDetailLayout);
});
const DomainOverviewTab = lazyPage(domainTabLoaders[""], { tab: true });
const DomainFindingsTab = lazyPage(domainTabLoaders.findings, { tab: true });
const DomainTestsTab = lazyPage(domainTabLoaders.tests, { tab: true });
const DomainAuthzTab = lazyPage(domainTabLoaders.authz, { tab: true });
const DomainCredentialsTab = lazyPage(domainTabLoaders.credentials, { tab: true });
const DomainEndpointsTab = lazyPage(domainTabLoaders.endpoints, { tab: true });
const DomainFlowsTab = lazyPage(domainTabLoaders.flows, { tab: true });
const DomainScansTab = lazyPage(domainTabLoaders.scans, { tab: true });
const DomainHistoryTab = lazyPage(domainTabLoaders.history, { tab: true });

/** タブの中身の読み込み中も親の見出しとタブを残す */
const tab = (Tab: React.ComponentType) => (
  <Suspense fallback={<SkeletonBlock />}>
    <Tab />
  </Suspense>
);

/**
 * ドメイン詳細とタブの子ルート。<Routes> の子として `{domainDetailRoutes()}` と書く。
 * Routes は子の Route 要素だけを読むので、関数で Route 要素を返す。
 * 各 feature のタブを組み合わせるので、features の外に置く。
 */
export const domainDetailRoutes = () => (
  <Route
    path="/domains/:id"
    element={
      // DomainDetailLayout の取得中のスケルトンと同じ形にして、読み込みの間に見出しの位置を動かさない
      <Suspense fallback={<DomainDetailSkeleton />}>
        <DomainDetailLayout />
      </Suspense>
    }
  >
    <Route index element={tab(DomainOverviewTab)} />
    <Route path="findings" element={tab(DomainFindingsTab)} />
    <Route path="tests" element={tab(DomainTestsTab)} />
    <Route path="authz" element={tab(DomainAuthzTab)} />
    <Route path="credentials" element={tab(DomainCredentialsTab)} />
    <Route path="endpoints" element={tab(DomainEndpointsTab)} />
    <Route path="flows" element={tab(DomainFlowsTab)} />
    <Route path="scans" element={tab(DomainScansTab)} />
    <Route path="history" element={tab(DomainHistoryTab)} />
  </Route>
);

/** 個人設定とタブの子ルート。`/account/password` などの URL はタブとして残す */
export const accountRoutes = () => (
  <Route
    path="/account"
    element={
      <Suspense fallback={<PageSkeleton tabs breadcrumbs={false} />}>
        <AccountLayout />
      </Suspense>
    }
  >
    <Route index element={<Navigate to="/account/password" replace />} />
    <Route path="password" element={tab(ChangePasswordPage)} />
    <Route path="api-tokens" element={tab(ApiTokensPage)} />
  </Route>
);
