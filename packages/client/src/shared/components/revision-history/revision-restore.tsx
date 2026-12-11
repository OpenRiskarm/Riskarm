import { parseAsInteger, useQueryState } from "nuqs";
import type React from "react";
import { useCallback, useEffect, useState } from "react";
import { ActionIcons } from "../action-icons";
import { Button, ButtonLink } from "../button";
import { ErrorState } from "../error-state";
import { warningBoxClass } from "../styles";
import { useRevisionQuery } from "./revision-queries";

/** 編集画面の URL で、読み込むバージョンを渡すクエリ */
const REVISION_PARAM = "revision";

/** バージョンの内容で編集する画面のパス */
export const revisionEditPath = (editPath: string, version: number) =>
  `${editPath}?${REVISION_PARAM}=${version}`;

/**
 * 比較先のバージョンの内容で編集する画面へのリンク。編集画面の項目（fields）がバージョンより後に変わっていなければ、
 * バージョンの内容は今の内容と同じなので、押せない理由を示す
 *
 * @example
 * <RevisionEditLink to={revisionEditPath(`/templates/${id}/edit`, version)} laterChanges={laterChanges} fields={TEMPLATE_KEYS}>
 *   v{version} の内容で編集
 * </RevisionEditLink>
 */
export const RevisionEditLink: React.FC<{
  to: string;
  /** バージョンより後のバージョンで変わった項目のキー（RevisionHistory の restoreActions が渡す） */
  laterChanges: ReadonlySet<string>;
  /** 編集画面で変えられる項目のキー */
  fields: readonly string[];
  children: React.ReactNode;
}> = ({ to, laterChanges, fields, children }) =>
  !fields.some((key) => laterChanges.has(key)) ? (
    <Button
      variant="secondary"
      size="sm"
      icon={ActionIcons.edit}
      disabledReason="今の内容と同じバージョンです"
    >
      {children}
    </Button>
  ) : (
    <ButtonLink to={to} variant="secondary" size="sm" icon={ActionIcons.edit}>
      {children}
    </ButtonLink>
  );

/**
 * 編集画面で、URL の ?revision=n のバージョンを読み込む。読み込めたら URL から外し、読み込んだバージョンを保つ
 * （再読み込みや最新の内容の読み込み直しで、バージョンの内容をもう一度入れない）。
 * フォームは restored を受け取ったら、保存済みの内容を既定値に残したまま入力を置き換える。
 * バージョンを読み込めるまでは編集画面を出さず、読み込めなければ failure を編集画面の代わりに出す
 * （読み込む前の入力を、後から届いたバージョンで置き換えないため）
 *
 * @example
 * const revision = useRevisionToRestore<TemplateRevisionSnapshot>(`/api/templates/${id}`, `/templates/${id}/history`);
 * if (revision.loading) return <PageSkeleton />;
 * if (revision.failure) return revision.failure;
 * <TemplateForm restored={revision.restored?.snapshot} … />
 */
export function useRevisionToRestore<S>(apiPath: string, historyPath: string) {
  const [requested, setRequested] = useQueryState(
    REVISION_PARAM,
    parseAsInteger.withOptions({ history: "replace" }),
  );
  const query = useRevisionQuery<S>(apiPath, requested ?? undefined);
  const [loaded, setLoaded] = useState<{ apiPath: string; version: number; snapshot: S }>();
  const clear = useCallback(() => setLoaded(undefined), []);
  // 同じ画面のまま別の対象の編集に移ったら、前の対象のバージョンは入れない
  const restored = loaded?.apiPath === apiPath ? loaded : undefined;

  useEffect(() => {
    if (!query.data) return;
    setLoaded({ apiPath, ...query.data });
    void setRequested(null);
  }, [query.data, apiPath, setRequested]);

  useEffect(() => {
    if (query.error) console.error(`バージョン ${requested} を読み込めませんでした`, query.error);
  }, [query.error, requested]);

  const failure = query.error ? (
    <ErrorState
      error={query.error}
      title={`v${requested} の内容を読み込めませんでした`}
      notFoundMessage={`v${requested} が見つかりません。`}
      onRetry={() => query.refetch()}
      retrying={query.isFetching}
      back={{ to: historyPath, label: "更新履歴に戻る" }}
    />
  ) : undefined;

  return {
    restored,
    /** バージョンを読み込んでいる間（接続が無くて待っている間も含む）。フォームを作るのを待つ */
    loading: requested !== null && !query.data && !query.error,
    failure,
    notice: restored && (
      <p role="status" className={warningBoxClass}>
        v{restored.version} の内容を読み込みました。保存すると新しいバージョンとして記録されます。
      </p>
    ),
    /** 最新の内容を読み込み直したときや、下書きを復元してバージョンの内容を置き換えたときに呼ぶ */
    clear,
  };
}
