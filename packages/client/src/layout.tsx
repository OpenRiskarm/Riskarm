import {
  Bug,
  CircleUser,
  Globe,
  Inbox,
  LayoutTemplate,
  ListChecks,
  LogOut,
  type LucideIcon,
  Menu as MenuIcon,
  Moon,
  Settings,
  Sun,
  Tags,
  Trash2,
  Users,
} from "lucide-react";
import type React from "react";
import { useId } from "react";
import { Link, NavLink, Outlet, useLocation } from "react-router";
import { useAuth } from "./features/auth/auth-context";
import { DemoNotice } from "./features/demo/demo-notice";
import { IS_DEMO } from "./features/demo/is-demo";
import { currentNavItem, type NavTarget } from "./layout-nav";
import { AdminBadge } from "./shared/components/badge";
import { IconButton } from "./shared/components/button";
import { PageIcons } from "./shared/components/page-icons";
import { PageSkeleton, Skeleton } from "./shared/components/skeleton";
import { focusRingClass, insetFocusRingClass } from "./shared/components/styles";
import { toast } from "./shared/components/toast";
import { Tooltip } from "./shared/components/tooltip";
import { useStoredFlag } from "./shared/hooks/use-stored-flag";
import { setTheme, useTheme } from "./shared/hooks/use-theme";

/** サイドバーのナビと個人設定のリンクで共通の見た目。現在地は aria-current="page" で示す */
const sidebarItemClass = (isOpen: boolean) =>
  `selection-bar-start flex w-full items-center gap-3 py-2 text-sm text-text-primary transition-colors duration-fast hover:bg-row-hover ${insetFocusRingClass} aria-[current=page]:selection-bar-on aria-[current=page]:bg-selected aria-[current=page]:font-medium ${
    isOpen ? "px-4" : "justify-center"
  }`;

interface NavItemData extends NavTarget {
  icon: LucideIcon;
  label: string;
}

/** 閉じたサイドバーでは名前を表示しないので、ツールチップと aria-label で名前を示す */
const NavItem: React.FC<{ item: NavItemData; isOpen: boolean; current: boolean }> = ({
  item: { to, icon: Icon, label },
  isOpen,
  current,
}) => (
  <li>
    <Tooltip content={isOpen ? undefined : label} side="right">
      {/* 現在地はパスだけで決まらない（Finding の詳細はドメイン）ので、NavLink の判定を使わない */}
      <Link
        to={to}
        aria-current={current ? "page" : undefined}
        aria-label={isOpen ? undefined : label}
        // ツールチップは名前と同じ文なので、説明として二重に読み上げさせない
        aria-describedby={undefined}
        className={sidebarItemClass(isOpen)}
      >
        <Icon className="size-5 shrink-0" aria-hidden="true" />
        {isOpen && <span className="truncate">{label}</span>}
      </Link>
    </Tooltip>
  </li>
);

/** 見出しは開いた状態だけ表示し、閉じた状態では区切り線で分ける */
const NavGroup: React.FC<{ label: string; isOpen: boolean; children: React.ReactNode }> = ({
  label,
  isOpen,
  children,
}) => {
  const labelId = useId();
  return (
    <div className="flex flex-col gap-1">
      <span
        id={labelId}
        className={isOpen ? "px-4 text-xs font-medium text-text-secondary" : "sr-only"}
      >
        {label}
      </span>
      {!isOpen && <hr className="mx-3 border-border" />}
      <ul aria-labelledby={labelId}>{children}</ul>
    </div>
  );
};

/** 読み込み中のナビ。ログイン中のユーザーで変わらないグループ（管理を除く）の形にそろえる */
const NAV_SKELETON_GROUPS = [3, 2, 2];

const NavSkeleton: React.FC<{ isOpen: boolean }> = ({ isOpen }) => (
  <div aria-hidden="true" className="flex flex-col gap-4">
    {NAV_SKELETON_GROUPS.map((count, group) => (
      // biome-ignore lint/suspicious/noArrayIndexKey: 中身の無い固定数のグループ
      <div key={group} className="flex flex-col gap-1">
        {isOpen ? (
          <div className="flex h-4 items-center px-4">
            <Skeleton className="h-3 w-16" />
          </div>
        ) : (
          <hr className="mx-3 border-border" />
        )}
        {Array.from({ length: count }, (_, item) => (
          <div
            // biome-ignore lint/suspicious/noArrayIndexKey: 中身の無い固定数の項目
            key={item}
            className={`flex h-9 items-center gap-3 ${isOpen ? "px-4" : "justify-center"}`}
          >
            <Skeleton className="size-5 shrink-0" />
            {isOpen && <Skeleton className="h-4 w-24" />}
          </div>
        ))}
      </div>
    ))}
  </div>
);

/** 読み込み中にユーザー欄の操作を止める理由 */
const LOADING_REASON = "ログインを確認しています";

const ThemeToggle: React.FC<{ disabledReason: string | undefined }> = ({ disabledReason }) => {
  const next = useTheme() === "dark" ? "light" : "dark";
  return (
    <IconButton
      icon={next === "light" ? Sun : Moon}
      label={`${next === "light" ? "ライトモード" : "ダークモード"}に切り替え`}
      size="md"
      disabledReason={disabledReason}
      onClick={() => setTheme(next)}
    />
  );
};

interface LayoutProps {
  /**
   * ログインの確認中。ナビとユーザー欄をスケルトンにして操作を止め、本文には PageSkeleton を置く。
   * ProtectedRoute の読み込み中の表示に使う（子のルートは描かない）
   */
  loading?: boolean;
}

export const Layout: React.FC<LayoutProps> = ({ loading = false }) => {
  const { user, logout } = useAuth();
  const { pathname } = useLocation();
  const [isOpen, setIsOpen] = useStoredFlag("isSidebarOpen", true);
  const asideId = useId();

  const handleLogout = async () => {
    try {
      await logout();
      toast.success("ログアウトしました");
    } catch (error) {
      console.error("ログアウト処理に失敗しました", error);
      toast.error("ログアウト処理中にエラーが発生しました");
    }
    // ログイン画面へは ProtectedRoute が今の履歴を置き換えて移す
  };

  const width = isOpen ? "w-52" : "w-16";

  const navGroups: { label: string; items: NavItemData[] }[] = [
    ...(user
      ? [
          {
            label: "自分の作業",
            items: [
              { to: `/users/${user.id}/findings`, icon: Inbox, label: "担当Finding" },
              {
                to: `/users/${user.id}/test-items`,
                icon: PageIcons.assignedTestItems,
                label: "担当診断項目",
              },
              { to: `/users/${user.id}/reviews`, icon: PageIcons.reviews, label: "レビュー待ち" },
            ],
          },
        ]
      : []),
    {
      label: "診断",
      items: [
        { to: "/domains", icon: Globe, label: "ドメイン", matchChildren: true },
        { to: "/findings", icon: Bug, label: "Finding", matchChildren: true },
      ],
    },
    {
      label: "ライブラリ",
      items: [
        { to: "/templates", icon: LayoutTemplate, label: "テンプレート", matchChildren: true },
        { to: "/perspectives", icon: ListChecks, label: "診断観点", matchChildren: true },
      ],
    },
    ...(user?.isAdmin
      ? [
          {
            label: "管理",
            items: [
              { to: "/users", icon: Users, label: "ユーザー" },
              { to: "/attributes", icon: Tags, label: "属性" },
              { to: "/settings", icon: Settings, label: "システム設定" },
              {
                to: "/admin/deleted-items",
                icon: Trash2,
                label: "削除済みアイテム",
                matchChildren: true,
              },
            ],
          },
        ]
      : []),
  ];
  const current = currentNavItem(
    pathname,
    navGroups.flatMap((group) => group.items),
  );

  return (
    <div className="flex min-h-screen bg-surface">
      <div className={`${width} shrink-0 transition-all duration-slow`}>
        <aside
          id={asideId}
          className={`${width} fixed z-50 flex h-screen flex-col overflow-y-auto border-r border-border bg-surface text-text-primary transition-all duration-slow`}
        >
          <div className={`flex items-center p-4 ${isOpen ? "justify-between" : "justify-center"}`}>
            {/* 画面の見出し（h1）は各画面の PageHeader に置くので、アプリ名は見出しにしない */}
            {isOpen && <span className="text-xl font-bold">Riskarm</span>}
            <button
              type="button"
              onClick={() => setIsOpen((open) => !open)}
              aria-label={isOpen ? "サイドバーを閉じる" : "サイドバーを開く"}
              aria-expanded={isOpen}
              aria-controls={asideId}
              className={`cursor-pointer rounded-sm p-2 text-text-secondary hover:bg-row-hover ${focusRingClass}`}
            >
              <MenuIcon className="size-5" aria-hidden="true" />
            </button>
          </div>
          <nav
            aria-label="メイン"
            aria-busy={loading || undefined}
            className="mt-2 flex flex-1 flex-col gap-4"
          >
            {loading ? (
              <NavSkeleton isOpen={isOpen} />
            ) : (
              navGroups.map((group) => (
                <NavGroup key={group.label} label={group.label} isOpen={isOpen}>
                  {group.items.map((item) => (
                    <NavItem key={item.to} item={item} isOpen={isOpen} current={item === current} />
                  ))}
                </NavGroup>
              ))
            )}
          </nav>
          <div
            className={`flex items-center gap-1 border-t border-border py-2 ${isOpen ? "pr-2" : "flex-col"}`}
          >
            {loading && (
              <div
                aria-hidden="true"
                className={`flex h-9 min-w-0 flex-1 items-center gap-3 ${isOpen ? "px-4" : "justify-center"}`}
              >
                <Skeleton className="size-5 shrink-0" />
                {isOpen && <Skeleton className="h-4 w-20" />}
              </div>
            )}
            {!loading && user && (
              <Tooltip content={isOpen ? undefined : user.username} side="right">
                <NavLink
                  to="/account"
                  aria-label={isOpen ? undefined : user.username}
                  aria-describedby={undefined}
                  className={`${sidebarItemClass(isOpen)} min-w-0 flex-1`}
                >
                  <CircleUser className="size-5 shrink-0" aria-hidden="true" />
                  {/* 横に並べると、テーマとログアウトのボタンの幅の分だけ名前が切り詰められる */}
                  {isOpen && (
                    <span className="flex min-w-0 flex-col items-start gap-0.5">
                      <span className="max-w-full truncate">{user.username}</span>
                      {user.isAdmin && <AdminBadge />}
                    </span>
                  )}
                </NavLink>
              </Tooltip>
            )}
            <ThemeToggle disabledReason={loading ? LOADING_REASON : undefined} />
            <IconButton
              icon={LogOut}
              label="ログアウト"
              size="md"
              disabledReason={loading ? LOADING_REASON : undefined}
              onClick={handleLogout}
            />
          </div>
        </aside>
      </div>
      {/*
        サイドバーの横に左寄せで置き、幅の上限はページの中の列に付ける。サイドパネル（右に固定、幅 36rem）が
        開いている間は、パネルの幅と右の余白だけ右を空けて表などを隠さない。
        縦の flex にして、ページの中の列が画面の高さまで伸びられるようにする（一覧の高さは index.css の data-fill-screen）
      */}
      <main className="flex min-h-dvh w-full min-w-0 flex-1 flex-col px-8 py-6 with-side-panel:pr-152">
        {IS_DEMO && <DemoNotice className="mb-6" />}
        {loading ? <PageSkeleton /> : <Outlet />}
      </main>
    </div>
  );
};
