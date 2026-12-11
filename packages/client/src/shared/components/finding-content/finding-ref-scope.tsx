import type { FindingOption } from "@riskarm/shared";
import { queryOptions, useQuery, useQueryClient } from "@tanstack/react-query";
import type React from "react";
import { createContext, useEffect, useMemo, useRef, useState } from "react";
import { fetchFindingOptionsApi } from "../../api/finding-options";
import { describeError } from "../../api/query-client";
import { findingsKeys } from "../../api/query-keys";
import { ActionIcons } from "../action-icons";
import { Button } from "../button";
import { toast } from "../toast";

/**
 * ドメインの参照できる Finding。本文に参照があるときと候補を出すときだけ読む（D1 は読んだ行の数で課金される）。
 * 本文の欄ごとの表示や続けての入力で読み直さないよう、少しのあいだ前の結果を使う
 */
export const findingOptionsQuery = (domainId: number) =>
  queryOptions({
    queryKey: findingsKeys.options(domainId),
    queryFn: () => fetchFindingOptionsApi(domainId),
    staleTime: 30_000,
  });

interface FindingRefScopeValue {
  domainId: number;
  /** 編集中の Finding。参照の候補から除く */
  excludeId?: number;
  loadOptions: () => Promise<FindingOption[]>;
  /** 候補を一度でも読めているか（通知の再試行で読めたときも含む） */
  hasLoadedOptions: () => boolean;
}

/**
 * 本文の Finding の参照の解決に使うドメイン。Finding の画面だけに置く。
 * 無い場所（テンプレートなど）では、参照は [ ] の中の文字だけになり、エディタに参照の目印と候補も出ない
 */
export const FindingRefScopeContext = createContext<FindingRefScopeValue | null>(null);

export const FindingRefScope: React.FC<{
  domainId: number;
  excludeId?: number;
  children: React.ReactNode;
}> = ({ domainId, excludeId, children }) => {
  const queryClient = useQueryClient();
  const value = useMemo(
    () => ({
      domainId,
      excludeId,
      // 取り直せなかったときは、前に読んだ候補があればそれを使う
      loadOptions: async () => {
        try {
          return await queryClient.fetchQuery(findingOptionsQuery(domainId));
        } catch (error) {
          const cached = queryClient.getQueryData(findingOptionsQuery(domainId).queryKey);
          if (!cached) throw error;
          console.error("参照の候補を取り直せないので、前に読んだ候補を使います", error);
          return cached;
        }
      },
      hasLoadedOptions: () =>
        queryClient.getQueryData(findingOptionsQuery(domainId).queryKey) !== undefined,
    }),
    [queryClient, domainId, excludeId],
  );
  return (
    <FindingRefScopeContext value={value}>
      {/* ドメインが変わったら、前のドメインの通知を閉じて、新しいドメインの開いた時点から見る */}
      <FindingOptionsLoadError key={domainId} domainId={domainId} />
      {children}
    </FindingRefScopeContext>
  );
};

const LOAD_FAILED = "参照先のFindingを取得できません";
const LOAD_FAILED_TOAST = "finding-options-error";

/**
 * 参照の候補を読めなかったことの通知。本文の表示とエディタの候補は同じ候補を読むので、画面ごとに 1 つだけ出す。
 * 読み込みは本文の表示とエディタが始めるので、ここでは読まずに結果だけを見る。
 * 前に読んだ候補が残っていれば知らせない（参照はリンクのまま）。画面を離れたら閉じる
 */
const FindingOptionsLoadError: React.FC<{ domainId: number }> = ({ domainId }) => {
  const { data, error, errorUpdatedAt, isFetching, refetch } = useQuery({
    ...findingOptionsQuery(domainId),
    enabled: false,
  });
  // 取り直しを始めると error は消えるので、原因は最後の失敗のものを示す
  const lastError = useRef<unknown>(null);
  if (error) lastError.current = error;
  const [retrying, setRetrying] = useState(false);
  useEffect(() => {
    if (!isFetching) setRetrying(false);
  }, [isFetching]);
  const notified = useRef(false);
  // この画面を開く前の失敗は知らせない（本文の表示が読み直す）。取り直しの最中は、結果が出るまで知らせない。
  // 出している通知は再試行の最中も処理中として残す。通知は時間で閉じるので、失敗のたびに出し直す
  const [errorAtMount] = useState(errorUpdatedAt);
  const failedAt =
    !data && errorUpdatedAt > errorAtMount && (!isFetching || notified.current)
      ? errorUpdatedAt
      : 0;
  useEffect(() => {
    if (!failedAt) {
      if (notified.current) toast.dismiss(LOAD_FAILED_TOAST);
      notified.current = false;
      return;
    }
    notified.current = true;
    toast.error(LOAD_FAILED, {
      id: LOAD_FAILED_TOAST,
      description: `参照は [ ] の中の文字で表示し、参照の候補は出せません。${describeError(lastError.current)}`,
      action: (
        <Button
          size="sm"
          variant="secondary"
          icon={ActionIcons.reload}
          pending={retrying}
          onClick={() => {
            setRetrying(true);
            void refetch();
          }}
        >
          再試行
        </Button>
      ),
    });
  }, [failedAt, retrying, refetch]);
  useEffect(
    () => () => {
      if (notified.current) toast.dismiss(LOAD_FAILED_TOAST);
    },
    [],
  );
  return null;
};
