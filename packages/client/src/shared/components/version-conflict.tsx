import type React from "react";
import { useCallback, useEffect, useRef, useState } from "react";
import { ApiError } from "../api/client";
import { describeError } from "../api/query-client";
import { useMountedRef } from "../hooks/use-mounted-ref";
import { ActionIcons } from "./action-icons";
import { Button } from "./button";
import { errorBoxClass } from "./styles";

interface VersionConflictMessages {
  /** 取り直せたときの知らせ */
  conflict: string;
  /** 取り直せなかったときの知らせの前半。後ろに理由と「もう一度保存すると取得し直します。」を続ける */
  reloadFailed: string;
}

const DEFAULT_MESSAGES: VersionConflictMessages = {
  conflict:
    "他のユーザーが先に更新しました。入力はそのままです。もう一度保存すると、あなたの入力で最新のバージョンを上書きします。",
  reloadFailed: "他のユーザーが先に更新しましたが、最新のバージョンを取得できませんでした",
};

/**
 * 編集フォームの version の競合（409）の扱い。送る version はフォームが基にしたバージョンで、
 * 再接続時の再取得などでは新しくしない。更新するのは保存できたとき、競合のあとに取り直せたとき、
 * 「最新の内容を読み込む」ときだけ。
 *
 * @example
 * const versionConflict = useVersionConflict({
 *   current: flow,
 *   reload: async () => (await query.refetch()).data,
 *   applyLatest: (latest) => reset(toFormValues(latest)),
 *   subject: "遷移フロー",
 * });
 * mutate(
 *   { ...values, version: versionConflict.baseVersion },
 *   { onSuccess: versionConflict.adopt, onError: versionConflict.showConflict },
 * );
 * // フォームの先頭に {versionConflict.notice}、保存のボタンは versionConflict.overwriting で「上書き保存」にする
 *
 * 「最新の内容を読み込む」は、競合のときに取り直した内容と current のうち新しいほうを読み込む。
 *
 * 再取得で届く新しい内容（current）をフォームに反映する画面は adoptWhenClean を渡す。入力の途中、競合の取り直しの間、
 * 競合の知らせを出している間は反映しない。
 *
 * 409 に version の競合以外（キーの重複など）もある画面は isVersionConflict で見分ける。showConflict は
 * それらに false を返すので、呼び出し側が showMessage で同じ場所に理由を出せる
 */
export function useVersionConflict<T extends { version: number }>({
  current,
  reload,
  applyLatest,
  subject,
  adoptWhenClean,
  isVersionConflict = () => true,
  onConflictAfterUnmount,
  messages = DEFAULT_MESSAGES,
}: {
  /** キャッシュにある最新の内容。新規作成のフォームでは null か undefined */
  current: T | null | undefined;
  /** 最新の内容を取り直す。失敗したら例外を投げる。無ければ 409 を無視する（新規作成のフォームなど） */
  reload: (() => Promise<T | undefined>) | undefined;
  /** 取り直した内容をフォームに戻す */
  applyLatest: (latest: T) => void;
  /** 取り直しの失敗のログに使う名前（「遷移フロー」など） */
  subject: string;
  /** フォームに未保存の変更があるか。渡すと、変更が無いときに current の新しい内容を反映する */
  adoptWhenClean?: { dirty: boolean };
  /** 409 のうち version の競合か。既定ではすべての 409 */
  isVersionConflict?: (error: ApiError) => boolean;
  /** 画面を閉じた後に競合が届いたとき。取り直しも知らせの表示もしない */
  onConflictAfterUnmount?: () => void;
  /** 知らせの文言。既定は内容の全体についての文言 */
  messages?: VersionConflictMessages;
}): {
  baseVersion: number | undefined;
  /** 競合のあとで、保存するとあなたの入力で上書きする状態 */
  overwriting: boolean;
  /**
   * version の競合なら最新の内容を取り直して知らせ、true を返す。
   * それ以外のエラーは false を返す（通知は呼び出し側か MutationCache に任せる）
   */
  showConflict: (error: unknown) => Promise<boolean>;
  /** 保存の応答や読み込んだ最新の内容をフォームの基にする。applyLatest も呼ぶ */
  adopt: (value: T) => void;
  /** 競合の知らせと同じ場所に、取り直しの無い理由を出す（キーの重複など） */
  showMessage: (message: string) => void;
  /** 送信の前に、前の競合の知らせを消す */
  clearNotice: () => void;
  notice: React.ReactElement | null;
} {
  const [baseVersion, setBaseVersion] = useState(current?.version);
  const [latest, setLatest] = useState<T | null>(null);
  const [conflict, setConflict] = useState<{ message: string; stale: boolean } | null>(null);
  const reloading = useRef(false);
  const mounted = useMountedRef();
  const applyLatestRef = useRef(applyLatest);
  applyLatestRef.current = applyLatest;

  const adopt = useCallback((value: T) => {
    applyLatestRef.current(value);
    setBaseVersion(value.version);
    setLatest(null);
    setConflict(null);
  }, []);

  const showConflict = async (error: unknown) => {
    if (
      !(error instanceof ApiError && error.status === 409 && isVersionConflict(error)) ||
      !reload
    ) {
      return false;
    }
    if (!mounted.current) {
      onConflictAfterUnmount?.();
      return true;
    }
    reloading.current = true;
    try {
      const reloaded = await reload();
      // 取り直しの間に画面を閉じたり別の内容へ移ったりしたら、表示を変えない
      if (!mounted.current) return true;
      if (reloaded) {
        setBaseVersion(reloaded.version);
        setLatest(reloaded);
      }
      setConflict({ message: messages.conflict, stale: true });
    } catch (reloadError) {
      console.error(`最新の${subject}を取得できませんでした`, reloadError);
      if (!mounted.current) return true;
      setConflict({
        message: `${messages.reloadFailed}: ${describeError(reloadError)}。もう一度保存すると取得し直します。`,
        stale: false,
      });
    } finally {
      reloading.current = false;
    }
    return true;
  };

  const cleanLatest = adoptWhenClean && !adoptWhenClean.dirty ? current : undefined;
  useEffect(() => {
    if (!cleanLatest || reloading.current || conflict) return;
    if (baseVersion === undefined || cleanLatest.version > baseVersion) adopt(cleanLatest);
  }, [cleanLatest, conflict, baseVersion, adopt]);

  // 知らせの間に再接続時の再取得などでキャッシュがさらに進んだら、そちらを読み込む
  const newest = latest && current && current.version > latest.version ? current : latest;
  const notice = conflict && (
    <div role="alert" className={`${errorBoxClass} flex flex-col gap-2 text-sm`}>
      <p>{conflict.message}</p>
      {conflict.stale && newest && (
        <Button
          variant="secondary"
          size="sm"
          outline
          icon={ActionIcons.reload}
          className="self-start"
          onClick={() => adopt(newest)}
        >
          最新の内容を読み込む
        </Button>
      )}
    </div>
  );

  return {
    baseVersion,
    overwriting: latest !== null,
    showConflict,
    adopt,
    showMessage: (message) => setConflict({ message, stale: false }),
    clearNotice: () => setConflict(null),
    notice,
  };
}
