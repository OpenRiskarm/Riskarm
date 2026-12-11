import { ChevronRight } from "lucide-react";
import type React from "react";
import { Link } from "react-router";
import { useDocumentTitle } from "../hooks/use-document-title";
import { type RowAction, RowActionsMenu } from "./row-actions-menu";
import { linkClass } from "./styles";
import { type RouteTab, RouteTabs } from "./tabs";

export interface BreadcrumbItem {
  label: string;
  /** 省略した項目は現在のページとして扱う */
  to?: string;
}

const crumbTextClass = "min-w-0 truncate";

export const Breadcrumbs: React.FC<{ items: readonly BreadcrumbItem[] }> = ({ items }) => (
  <nav aria-label="パンくずリスト" className="text-sm">
    {/*
     * 項目を grid の列に並べる。列は 0 から全文の幅まで空きを等しく分けて広がるので、空きのある間は全文を出し、
     * 足りないときは全文の幅に届かない長い項目だけを省略する
     */}
    <ol className="grid auto-cols-[minmax(0,max-content)] grid-flow-col items-center gap-1 text-text-secondary">
      {items.map((item, index) => (
        <li
          key={`${item.to ?? "current"}:${item.label}`}
          className="flex min-w-0 items-center gap-1"
        >
          {index > 0 && <ChevronRight className="size-3.5 shrink-0" aria-hidden="true" />}
          {/* 長い題名は 1 行で省略し、全文を title で示す。見出しに全文があるので、パンくずの行の高さを保つ */}
          {item.to ? (
            <Link to={item.to} title={item.label} className={`${linkClass} ${crumbTextClass}`}>
              {item.label}
            </Link>
          ) : (
            <span
              aria-current="page"
              title={item.label}
              className={`${crumbTextClass} text-text-primary`}
            >
              {item.label}
            </span>
          )}
        </li>
      ))}
    </ol>
  </nav>
);

interface PageHeaderProps {
  /** 画面の見出し（h1）。文書の題名（タブの名前）にも使う */
  title: string;
  breadcrumbs?: readonly BreadcrumbItem[];
  /** 見出しの下の補足（URL や期間など）。要素ごとに間隔を空けて1行に並べる */
  meta?: React.ReactNode;
  /** 画面全体に対する操作。見出しの右に並べ、primary を最後（右端）に置く */
  actions?: React.ReactNode;
  /** 削除や使う頻度の低い操作。actions の右の「…」メニューに入れる */
  menuItems?: readonly RowAction[];
  /** 削除済みなど、画面全体の状態の知らせ。見出しとタブの間に置く */
  notice?: React.ReactNode;
  /** 子ルートを切り替えるタブ。label はタブのナビの名前 */
  tabs?: { label: string; items: readonly RouteTab[] };
}

export const PageHeader: React.FC<PageHeaderProps> = ({
  title,
  breadcrumbs,
  meta,
  actions,
  menuItems,
  notice,
  tabs,
}) => {
  useDocumentTitle(title);
  return (
    <header className="mb-6 flex flex-col gap-1">
      {breadcrumbs && breadcrumbs.length > 0 && <Breadcrumbs items={breadcrumbs} />}
      {/* 操作の列は縮めず、長い見出しは操作の左で折り返す。題名の長さで操作の位置を変えない */}
      <div className="flex items-start justify-between gap-4">
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <h1 className="text-xl font-semibold text-balance text-text-primary wrap-anywhere">
            {title}
          </h1>
          {meta && (
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-text-secondary">
              {meta}
            </div>
          )}
        </div>
        {(actions || menuItems) && (
          <div className="flex shrink-0 items-center gap-2">
            {actions}
            {menuItems && <RowActionsMenu items={menuItems} />}
          </div>
        )}
      </div>
      {notice && <div className="mt-3">{notice}</div>}
      {tabs && (
        <div className="mt-3">
          <RouteTabs tabs={tabs.items} label={tabs.label} />
        </div>
      )}
    </header>
  );
};
