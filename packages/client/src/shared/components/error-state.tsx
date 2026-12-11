import type React from "react";
import { ApiError } from "../api/client";
import { describeError } from "../api/query-client";
import { ActionIcons } from "./action-icons";
import { Button, ButtonLink } from "./button";
import { errorBoxClass } from "./styles";

interface ErrorStateProps {
  error: unknown;
  /** 何の取得に失敗したか。原因の前に「{title}: 」として付ける */
  title?: string;
  /** 渡すと、404 やデータ無しを「見つかりません」として示す（失敗として扱わない） */
  notFoundMessage?: string;
  back?: { to: string; label: string };
  /** 見つからないときの戻り先。省略すると back */
  notFoundBack?: { to: string; label: string };
  onRetry?: () => void;
  /** 再試行のボタンの文言。既定は「再試行」 */
  retryLabel?: string;
  /** 再試行中。再試行のボタンを処理中にする */
  retrying?: boolean;
  /** 画面全体を置き換える表示にする（詳細画面で対象を取得できなかったときなど） */
  fullPage?: boolean;
  /** 題名を画面の h1 にする。既定は fullPage のとき。画面の h1 が別にあるとき（タブの中身）は false */
  pageTitle?: boolean;
}

/** 取得の失敗を、原因と次の操作（再試行・戻る）と一緒に示す */
export const ErrorState: React.FC<ErrorStateProps> = ({
  error,
  title,
  notFoundMessage,
  back,
  notFoundBack = back,
  onRetry,
  retryLabel = "再試行",
  retrying = false,
  fullPage = notFoundMessage !== undefined,
  pageTitle = fullPage,
}) => {
  const isNotFound =
    notFoundMessage !== undefined &&
    (!error || (error instanceof ApiError && error.status === 404));

  const backTo = isNotFound ? notFoundBack : back;
  const actions = (onRetry || backTo) && (
    <div className="flex flex-wrap gap-2">
      {onRetry && !isNotFound && (
        <Button
          variant="secondary"
          size="sm"
          outline
          icon={ActionIcons.reload}
          pending={retrying}
          onClick={onRetry}
        >
          {retryLabel}
        </Button>
      )}
      {backTo && (
        <ButtonLink to={backTo.to} variant="secondary" size="sm" outline icon={ActionIcons.back}>
          {backTo.label}
        </ButtonLink>
      )}
    </div>
  );

  // h1 は p や文中の文字と同じ見た目になる。data-error-message は操作のボタンを除いた文を取り出す目印
  const Title = pageTitle ? "h1" : isNotFound ? "p" : "span";
  const message = isNotFound ? (
    <Title data-error-message>{notFoundMessage}</Title>
  ) : (
    <div role="alert" data-error-message className={errorBoxClass}>
      <Title className={title ? "inline" : "inline font-bold"}>{title || "エラー"}</Title>
      <span className={title ? undefined : "font-bold"}>: </span>
      <span>{describeError(error)}</span>
    </div>
  );

  if (fullPage) {
    return (
      // レイアウトの main の中に置くので、見出しの位置から画面の中ほどまでを使う
      <div className="flex min-h-[50vh] flex-col items-center justify-center gap-4 p-8 text-text-secondary">
        {message}
        {actions}
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-3">
      {message}
      {actions}
    </div>
  );
};
