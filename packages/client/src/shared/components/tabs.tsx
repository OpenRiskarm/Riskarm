import { Tabs as TabsPrimitive } from "radix-ui";
import type React from "react";
import { NavLink } from "react-router";
import { insetFocusRingClass } from "./styles";

const tabClass = `selection-bar-bottom inline-flex items-center px-4 py-2 text-sm font-medium text-text-secondary transition-colors duration-fast hover:text-text-primary ${insetFocusRingClass} whitespace-nowrap`;

export interface RouteTab {
  to: string;
  label: string;
  /** 配下のパスでは選択中にしない（概要タブなど、親と同じパスのタブに付ける） */
  end?: boolean;
}

/**
 * 子ルートを切り替えるタブ。選択中は URL で決まり、NavLink が aria-current="page" を付ける。
 * 再読み込みや戻る操作でも同じタブが開く。
 */
export const RouteTabs: React.FC<{ tabs: readonly RouteTab[]; label: string }> = ({
  tabs,
  label,
}) => (
  <nav aria-label={label} className="border-b border-border">
    {/* 幅が足りないときは折り返さずに横へスクロールする。フォーカスの枠は切れないよう内側に描く */}
    <ul className="-mb-px flex gap-1 overflow-x-auto">
      {tabs.map((tab) => (
        <li key={tab.to} className="shrink-0">
          <NavLink
            to={tab.to}
            end={tab.end}
            className={`${tabClass} aria-[current=page]:text-text-primary aria-[current=page]:selection-bar-on`}
          >
            {tab.label}
          </NavLink>
        </li>
      ))}
    </ul>
  </nav>
);

export interface PanelTab {
  value: string;
  label: string;
  content: React.ReactNode;
}

/**
 * 画面の一部を切り替えるタブ（ダイアログの中など、URL に持たないもの）。見た目は RouteTabs と同じ。
 * 隠したタブも描画したままにし、検索の条件やスクロールの位置を保つ
 */
export const Tabs: React.FC<{
  tabs: readonly PanelTab[];
  label: string;
  className?: string;
  /** 選んでいるタブを呼び出し側で持つとき */
  value?: string;
  onValueChange?: (value: string) => void;
}> = ({ tabs, label, className = "", value, onValueChange }) => (
  <TabsPrimitive.Root
    defaultValue={value === undefined ? tabs[0]?.value : undefined}
    value={value}
    onValueChange={onValueChange}
    className={`flex flex-col ${className}`}
  >
    <TabsPrimitive.List aria-label={label} className="flex shrink-0 gap-1 border-b border-border">
      {tabs.map((tab) => (
        <TabsPrimitive.Trigger
          key={tab.value}
          value={tab.value}
          className={`-mb-px ${tabClass} aria-selected:text-text-primary aria-selected:selection-bar-on`}
        >
          {tab.label}
        </TabsPrimitive.Trigger>
      ))}
    </TabsPrimitive.List>
    {tabs.map((tab) => (
      <TabsPrimitive.Content
        key={tab.value}
        value={tab.value}
        forceMount
        // forceMount では Radix が hidden を付けないので、選ばれていないタブは状態の属性で隠す
        className={`flex min-h-0 flex-1 flex-col pt-4 data-[state=inactive]:hidden ${insetFocusRingClass}`}
      >
        {tab.content}
      </TabsPrimitive.Content>
    ))}
  </TabsPrimitive.Root>
);
