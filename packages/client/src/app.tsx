import type React from "react";
import { Suspense } from "react";
import { Navigate, Outlet, Route, Routes, useLocation, useParams } from "react-router";
import { accountRoutes, domainDetailRoutes } from "./app-routes";
import { useAuth } from "./features/auth/auth-context";
import { LoginPage } from "./features/auth/login-page";
// 報告書の画面の読み込み中の表示。report-ui.tsx などの紙面の部品は最初に読み込まない
import { ReportLoading, type ReportScreen } from "./features/reports/components/report-status";
import { Layout } from "./layout";
import { lazyPage } from "./lazy-page";
import { ErrorState } from "./shared/components/error-state";
import { PageSkeleton } from "./shared/components/skeleton";
import { useDocumentTitle } from "./shared/hooks/use-document-title";

const DeletedItemsPage = lazyPage(() =>
  import("./features/admin/pages/deleted-items-page").then((m) => m.DeletedItemsPage),
);
const AttributeListPage = lazyPage(() =>
  import("./features/attributes/pages/attribute-list-page").then((m) => m.AttributeListPage),
);
const DomainAddPage = lazyPage(() =>
  import("./features/domains/pages/domain-add-page").then((m) => m.DomainAddPage),
);
const DomainBulkAddPage = lazyPage(() =>
  import("./features/domains/pages/domain-bulk-add-page").then((m) => m.DomainBulkAddPage),
);
const DomainEditPage = lazyPage(() =>
  import("./features/domains/pages/domain-edit-page").then((m) => m.DomainEditPage),
);
const DomainListPage = lazyPage(() =>
  import("./features/domains/pages/domain-list-page").then((m) => m.DomainListPage),
);
const EndpointImportPage = lazyPage(() =>
  import("./features/endpoints/pages/endpoint-import-page").then((m) => m.EndpointImportPage),
);
const FindingAddPage = lazyPage(() =>
  import("./features/findings/pages/finding-add-page").then((m) => m.FindingAddPage),
);
const FindingDetailPage = lazyPage(() =>
  import("./features/findings/pages/finding-detail-page").then((m) => m.FindingDetailPage),
);
const FindingEditPage = lazyPage(() =>
  import("./features/findings/pages/finding-edit-page").then((m) => m.FindingEditPage),
);
const FindingHistoryPage = lazyPage(() =>
  import("./features/findings/pages/finding-history-page").then((m) => m.FindingHistoryPage),
);
const FindingListPage = lazyPage(() =>
  import("./features/findings/pages/finding-list-page").then((m) => m.FindingListPage),
);
const UserFindingsPage = lazyPage(() =>
  import("./features/findings/pages/user-findings-page").then((m) => m.UserFindingsPage),
);
const UserReviewsPage = lazyPage(() =>
  import("./features/findings/pages/user-reviews-page").then((m) => m.UserReviewsPage),
);
const PerspectiveAddPage = lazyPage(() =>
  import("./features/perspectives/pages/perspective-add-page").then((m) => m.PerspectiveAddPage),
);
const PerspectiveDetailPage = lazyPage(() =>
  import("./features/perspectives/pages/perspective-detail-page").then(
    (m) => m.PerspectiveDetailPage,
  ),
);
const PerspectiveEditPage = lazyPage(() =>
  import("./features/perspectives/pages/perspective-edit-page").then((m) => m.PerspectiveEditPage),
);
const PerspectiveImportPage = lazyPage(() =>
  import("./features/perspectives/pages/perspective-import-page").then(
    (m) => m.PerspectiveImportPage,
  ),
);
const PerspectiveListPage = lazyPage(() =>
  import("./features/perspectives/pages/perspective-list-page").then((m) => m.PerspectiveListPage),
);
const ReportSettingsPage = lazyPage(() =>
  import("./features/reports/pages/report-settings-page").then((m) => m.ReportSettingsPage),
);
const ScanRunDetailPage = lazyPage(() =>
  import("./features/scan-runs/pages/scan-run-detail-page").then((m) => m.ScanRunDetailPage),
);
const SettingsPage = lazyPage(() =>
  import("./features/settings/pages/settings-page").then((m) => m.SettingsPage),
);
const TemplateAddPage = lazyPage(() =>
  import("./features/templates/pages/template-add-page").then((m) => m.TemplateAddPage),
);
const TemplateDetailPage = lazyPage(() =>
  import("./features/templates/pages/template-detail-page").then((m) => m.TemplateDetailPage),
);
const TemplateEditPage = lazyPage(() =>
  import("./features/templates/pages/template-edit-page").then((m) => m.TemplateEditPage),
);
const TemplateHistoryPage = lazyPage(() =>
  import("./features/templates/pages/template-history-page").then((m) => m.TemplateHistoryPage),
);
const TemplateListPage = lazyPage(() =>
  import("./features/templates/pages/template-list-page").then((m) => m.TemplateListPage),
);
const TestItemDetailPage = lazyPage(() =>
  import("./features/test-items/pages/test-item-detail-page").then((m) => m.TestItemDetailPage),
);
const UserTestItemsPage = lazyPage(() =>
  import("./features/test-items/pages/user-test-items-page").then((m) => m.UserTestItemsPage),
);
const UserApiTokensPage = lazyPage(() =>
  import("./features/api-tokens/pages/user-api-tokens-page").then((m) => m.UserApiTokensPage),
);
const UserCreatePage = lazyPage(() =>
  import("./features/users/pages/user-create-page").then((m) => m.UserCreatePage),
);
const UserListPage = lazyPage(() =>
  import("./features/users/pages/user-list-page").then((m) => m.UserListPage),
);

/**
 * ログインしていなければログイン画面へ移し、ログインの後に戻れるよう元の画面を state.from に渡す（ログアウトした後は渡さない）。
 * children を渡さなければ子のルートを描く。fallback はログインの確認中の表示
 */
const ProtectedRoute: React.FC<{ fallback: React.ReactNode; children?: React.ReactNode }> = ({
  fallback,
  children,
}) => {
  const { user, isLoading, authError, retryAuth, loggedOut } = useAuth();
  const location = useLocation();

  if (isLoading) {
    return fallback;
  }

  if (authError) {
    return <AuthCheckFailure error={authError} onRetry={retryAuth} />;
  }

  if (!user) {
    return <Navigate to="/login" replace state={loggedOut ? undefined : { from: location }} />;
  }

  return children ?? <Outlet />;
};

const AuthCheckFailure: React.FC<{ error: unknown; onRetry: () => void }> = ({
  error,
  onRetry,
}) => {
  useDocumentTitle("ログインの確認に失敗しました");
  return (
    <main>
      <ErrorState error={error} title="ログインの確認に失敗しました" onRetry={onRetry} fullPage />
    </main>
  );
};

const AdminRoute: React.FC = () => {
  const { user } = useAuth();

  if (!user?.isAdmin) {
    return <Navigate to="/domains" replace />;
  }

  return <Outlet />;
};

/**
 * Layout の本文。画面を読み込む間は、サイドバーを残して本文だけをスケルトンにする。
 * アプリの中の移動は transition にしない（main.tsx）ので、まだ読み込んでいない画面へ移るとすぐにスケルトンを出す
 */
const PageOutlet: React.FC = () => (
  <Suspense fallback={<PageSkeleton />}>
    <Outlet />
  </Suspense>
);

/**
 * 見出しの周り（パンくずリストの有無・操作・タブ・補足の行）や右の列が既定のスケルトンと違う画面は、読み込み中も画面と同じ形のスケルトンにし、
 * 読み込みの後に見出しや列を動かさない。ほかの画面は PageOutlet のスケルトンを使う
 */
const withSkeleton = (
  Page: React.ComponentType,
  skeleton: React.ComponentProps<typeof PageSkeleton>,
) => (
  <Suspense fallback={<PageSkeleton {...skeleton} />}>
    <Page />
  </Suspense>
);

/** スキャン記録の詳細は、管理者にだけ操作のボタンがある */
const ScanRunDetailRoute: React.FC = () => {
  const { user } = useAuth();
  return (
    <Suspense fallback={<PageSkeleton actions={user?.isAdmin} />}>
      <ScanRunDetailPage />
    </Suspense>
  );
};

const NotFoundPage: React.FC = () => {
  useDocumentTitle("ページが見つかりません");
  return (
    <ErrorState
      error={null}
      notFoundMessage="ページが見つかりません。"
      back={{ to: "/domains", label: "ドメインに戻る" }}
    />
  );
};

/**
 * 報告書の画面は報告書の書体（report-fonts.css）や印刷の規則（report-print.css）を使うので、開いたときに初めて読み込む。
 * Layout の外に置くので、ログインの確認中も画面の読み込み中も、ツールバーと紙面の形のスケルトンを出す
 */
function reportPage(
  screen: ReportScreen,
  load: () => Promise<React.ComponentType>,
): React.ReactElement {
  const Page = lazyPage(load, { standalone: true });
  const loading = <ReportLoading screen={screen} />;
  return (
    <ProtectedRoute fallback={loading}>
      <Suspense fallback={loading}>
        <Page />
      </Suspense>
    </ProtectedRoute>
  );
}

const fullReportPage = reportPage("domain", () =>
  import("./features/reports/pages/full-report-preview-page").then((m) => m.FullReportPreviewPage),
);
const findingReportPage = reportPage("finding", () =>
  import("./features/reports/pages/finding-report-preview-page").then(
    (m) => m.FindingReportPreviewPage,
  ),
);
const vulnerabilityListPage = reportPage("vulnerabilities", () =>
  import("./features/reports/pages/vulnerability-list-page").then((m) => m.VulnerabilityListPage),
);

/**
 * 旧URL `/reports/domain/:id` `/reports/finding/:id` のブックマークを現行の報告書URLへ転送する。
 * サーバーはこのパスで報告書を返さない（未認証での閲覧を防ぐため）。
 */
const LegacyReportRedirect: React.FC<{ kind: "domains" | "findings" }> = ({ kind }) => {
  const params = useParams();
  const id = kind === "domains" ? params.domainId : params.findingId;

  if (!id) {
    return <Navigate to="/domains" replace />;
  }
  return <Navigate to={`/${kind}/${id}/report`} replace />;
};

export const App: React.FC = () => {
  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />

      <Route element={<ProtectedRoute fallback={<Layout loading />} />}>
        <Route element={<Layout />}>
          <Route element={<PageOutlet />}>
            <Route path="/" element={<Navigate to="/domains" replace />} />
            <Route path="/domains" element={withSkeleton(DomainListPage, { breadcrumbs: false })} />
            <Route path="/domains/add" element={<DomainAddPage />} />
            {domainDetailRoutes()}
            <Route path="/domains/:id/edit" element={<DomainEditPage />} />
            <Route path="/domains/:id/report/settings" element={<ReportSettingsPage />} />
            <Route path="/domains/:id/tests/:testId" element={<TestItemDetailPage />} />
            <Route path="/domains/:id/scans/:scanId" element={<ScanRunDetailRoute />} />
            <Route path="/domains/:id/endpoints/import" element={<EndpointImportPage />} />
            <Route
              path="/domains/:domainId/findings/add"
              element={withSkeleton(FindingAddPage, { aside: true })}
            />

            <Route
              path="/findings"
              element={withSkeleton(FindingListPage, { breadcrumbs: false })}
            />
            <Route
              path="/findings/:id"
              element={withSkeleton(FindingDetailPage, {
                aside: true,
                actions: true,
              })}
            />
            <Route
              path="/findings/:id/edit"
              element={withSkeleton(FindingEditPage, { aside: true })}
            />
            <Route
              path="/findings/:id/history"
              element={withSkeleton(FindingHistoryPage, { aside: true })}
            />

            <Route
              path="/templates"
              element={withSkeleton(TemplateListPage, { breadcrumbs: false })}
            />
            <Route path="/templates/add" element={withSkeleton(TemplateAddPage, { aside: true })} />
            <Route
              path="/templates/:id"
              element={withSkeleton(TemplateDetailPage, {
                aside: true,
                actions: true,
              })}
            />
            <Route
              path="/templates/:id/edit"
              element={withSkeleton(TemplateEditPage, { aside: true })}
            />
            <Route
              path="/templates/:id/history"
              element={withSkeleton(TemplateHistoryPage, { aside: true })}
            />

            <Route
              path="/perspectives"
              element={withSkeleton(PerspectiveListPage, { breadcrumbs: false })}
            />
            <Route
              path="/perspectives/add"
              element={withSkeleton(PerspectiveAddPage, { aside: true })}
            />
            <Route
              path="/perspectives/:id"
              element={withSkeleton(PerspectiveDetailPage, { aside: true, actions: true })}
            />
            <Route
              path="/perspectives/:id/edit"
              element={withSkeleton(PerspectiveEditPage, { aside: true })}
            />

            {accountRoutes()}

            <Route
              path="/users/:id/findings"
              element={withSkeleton(UserFindingsPage, { breadcrumbs: false })}
            />
            <Route
              path="/users/:id/reviews"
              element={withSkeleton(UserReviewsPage, { breadcrumbs: false })}
            />
            <Route
              path="/users/:id/test-items"
              element={withSkeleton(UserTestItemsPage, { breadcrumbs: false })}
            />

            <Route element={<AdminRoute />}>
              <Route path="/domains/bulk-add" element={<DomainBulkAddPage />} />
              <Route path="/perspectives/import" element={<PerspectiveImportPage />} />
              <Route path="/users" element={withSkeleton(UserListPage, { breadcrumbs: false })} />
              <Route path="/users/create" element={<UserCreatePage />} />
              <Route path="/users/:id/api-tokens" element={<UserApiTokensPage />} />
              <Route
                path="/admin/deleted-items"
                element={<Navigate to="/admin/deleted-items/domains" replace />}
              />
              <Route
                path="/admin/deleted-items/:type"
                element={withSkeleton(DeletedItemsPage, {
                  breadcrumbs: false,
                  tabs: true,
                  meta: false,
                })}
              />
              <Route
                path="/settings"
                element={withSkeleton(SettingsPage, { breadcrumbs: false })}
              />
              <Route
                path="/attributes"
                element={withSkeleton(AttributeListPage, { breadcrumbs: false })}
              />
            </Route>

            <Route path="*" element={<NotFoundPage />} />
          </Route>
        </Route>
      </Route>

      <Route path="/domains/:domainId/report" element={fullReportPage} />
      <Route path="/domains/:domainId/vulnerabilities" element={vulnerabilityListPage} />
      <Route path="/findings/:findingId/report" element={findingReportPage} />

      <Route path="/reports/domain/:domainId" element={<LegacyReportRedirect kind="domains" />} />
      <Route
        path="/reports/finding/:findingId"
        element={<LegacyReportRedirect kind="findings" />}
      />
    </Routes>
  );
};
