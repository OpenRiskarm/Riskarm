import type React from "react";
import { Fragment } from "react";
import { ActionIcons } from "./action-icons";
import { ButtonLink } from "./button";
import { ErrorState } from "./error-state";
import { SectionContent, SectionHeading } from "./section-heading";
import { type PanelSiblings, SidePanel } from "./side-panel";
import { SkeletonBlock } from "./skeleton";

interface PreviewPanelProps {
  /** 取得前は種別の名前（「Finding」など）を渡す */
  title: string;
  onClose: () => void;
  /** 取得できたら詳細画面のパスを渡す。取得前は undefined */
  detailTo: string | undefined;
  /** 編集できるときだけ編集画面のパスを渡す */
  editTo?: string;
  error: unknown;
  onRetry: () => void;
  notFoundMessage: string;
  /** 閉じたときにフォーカスを戻す、一覧の中のリンク */
  returnFocusTo: () => HTMLElement | null;
  /** 一覧の前後の項目（panelSiblings で作る） */
  siblings?: PanelSiblings;
  /** 取得できたときの中身。取得前は undefined を渡すとスケルトンを出す */
  children: React.ReactNode | undefined;
}

/**
 * 一覧の行から開き、項目の要点を見せるパネル。見出しの横に「編集」と「ページで開く」を置く。
 * 開閉は呼び出し側が URL（`?finding=ID` など）で持つ
 */
export const PreviewPanel: React.FC<PreviewPanelProps> = ({
  title,
  onClose,
  detailTo,
  editTo,
  error,
  onRetry,
  notFoundMessage,
  returnFocusTo,
  siblings,
  children,
}) => (
  <SidePanel
    title={title}
    // 取得前の title は種別の名前なので、前後へ移ったときは取得できてから読み上げる
    itemLabel={children !== undefined ? title : undefined}
    onClose={onClose}
    returnFocusTo={returnFocusTo}
    siblings={siblings}
    pageTo={detailTo}
    actions={
      detailTo &&
      editTo && (
        <ButtonLink to={editTo} variant="secondary" size="sm" outline icon={ActionIcons.edit}>
          編集
        </ButtonLink>
      )
    }
  >
    {children !== undefined ? (
      // 前後の項目へ移ったときに、前の項目の入力などの状態を残さない
      <Fragment key={detailTo}>{children}</Fragment>
    ) : error ? (
      <ErrorState
        error={error}
        notFoundMessage={notFoundMessage}
        fullPage={false}
        onRetry={onRetry}
      />
    ) : (
      <SkeletonBlock rows={6} rowClassName="h-5 w-full" />
    )}
  </SidePanel>
);

/** パネルの中の見出し付きの段落 */
export const PreviewSection: React.FC<{ title: string; children: React.ReactNode }> = ({
  title,
  children,
}) => (
  <section>
    <SectionHeading className="mb-2 text-sm font-semibold text-text-primary">
      {title}
    </SectionHeading>
    <SectionContent>{children}</SectionContent>
  </section>
);
