import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import type { DefaultValues, FieldValues, UseFormReturn } from "react-hook-form";
import { getToken } from "../api/client";
import { toast } from "../components/toast";

const DRAFT_NAMESPACE = "riskarm:draft:";
/** 保存する値の形を変えたらバージョンを上げる。古いバージョンの下書きは discardLegacyFormDrafts で破棄する */
const STORAGE_PREFIX = `${DRAFT_NAMESPACE}v3:`;
const SAVE_DELAY_MS = 1000;
const CLEARED_EVENT = "riskarm:draft-cleared";

/**
 * 下書きの持ち主（ログイン中のユーザー）。共有端末で別の人の下書きを出さないよう、
 * 保存先をユーザーごとに分ける。未ログインなら下書きを扱わない。
 */
export const FormDraftScope = createContext<string | undefined>(undefined);

/**
 * 入力と送信の前後を比べる時刻。端末の時計は NTP などの補正で後ろへ戻ることがあるので、
 * 同じページの中では前回より戻らないようにする（戻ると、送信より前の入力が後の入力に見える）
 */
let lastNow = 0;
function monotonicNow(): number {
  lastNow = Math.max(lastNow, Date.now());
  return lastNow;
}

const storageKeyOf = (scope: string, draftKey: string) => `${STORAGE_PREFIX}${scope}:${draftKey}`;

interface StoredDraft<T> {
  savedAt: string;
  baseVersion?: number;
  values: T;
}

export interface PendingDraft {
  savedAt: Date;
  /** 下書きを取った後にサーバーの内容が更新されている */
  serverUpdated: boolean;
}

function readDraft<T>(storageKey: string): StoredDraft<T> | null {
  const raw = localStorage.getItem(storageKey);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as StoredDraft<T>;
    if (typeof parsed?.savedAt !== "string" || typeof parsed.values !== "object") {
      throw new Error("下書きの形式が不正です");
    }
    return parsed;
  } catch (error) {
    console.error(`下書き ${storageKey} を読み込めませんでした。破棄します`, error);
    localStorage.removeItem(storageKey);
    return null;
  }
}

interface ClearedDetail {
  /** 対象の保存先。"*" はすべて */
  storageKey: string;
  /** 保存に成功した送信の時刻。これより後に入力された下書き（保存中に開き直して書いたもの）は残す */
  submittedAt?: number;
}

/** 送信した時点の持ち主と下書きを保持する、後始末の関数。保存に成功したら clear を呼ぶ */
export interface DraftSubmission {
  /**
   * 下書きを消す。画面を離れた後に呼んでもよい。送信より後に入力した下書きは残す
   * （保存中に画面を離れて戻り、新しく書き始めた下書きを消さない）
   */
  clear: () => void;
}

const NO_SUBMISSION: DraftSubmission = { clear: () => {} };

function startDraftSubmission(
  scope: string | undefined,
  draftKey: string | undefined,
): DraftSubmission {
  // 未ログインや下書きを扱わないフォームでは、後始末も要らない
  if (scope === undefined || draftKey === undefined) return NO_SUBMISSION;
  const storageKey = storageKeyOf(scope, draftKey);
  const submittedAt = monotonicNow();
  return {
    clear: () => {
      window.dispatchEvent(
        new CustomEvent<ClearedDetail>(CLEARED_EVENT, { detail: { storageKey, submittedAt } }),
      );
      const stored = readDraft(storageKey);
      if (stored && Date.parse(stored.savedAt) <= submittedAt) localStorage.removeItem(storageKey);
    },
  };
}

/**
 * 入力を意図的に捨てるときに使う（最新の内容を読み込み直すなど）。返り値に draftKey を渡すと、
 * ログイン中のユーザーの下書きと、表示中のフォームの保存待ちの変更を消す。
 */
export function useClearFormDraft(): (draftKey: string) => void {
  const scope = useContext(FormDraftScope);
  return useCallback(
    (draftKey: string) => {
      if (scope === undefined) return;
      const storageKey = storageKeyOf(scope, draftKey);
      window.dispatchEvent(
        new CustomEvent<ClearedDetail>(CLEARED_EVENT, { detail: { storageKey } }),
      );
      localStorage.removeItem(storageKey);
    },
    [scope],
  );
}

const ALL_DRAFTS = "*";

/** ログアウト時に呼ぶ。端末に診断内容を残さないよう、全ユーザーの下書きを消す */
export function clearAllFormDrafts(): void {
  // 表示中のフォームが保存待ちの入力を書き戻さないよう、先に知らせる
  window.dispatchEvent(
    new CustomEvent<ClearedDetail>(CLEARED_EVENT, { detail: { storageKey: ALL_DRAFTS } }),
  );
  removeDrafts(() => true);
}

/** 起動時に呼ぶ。今のバージョンと形が違う下書きは復元できないので消す */
export function discardLegacyFormDrafts(): void {
  removeDrafts((key) => !key.startsWith(STORAGE_PREFIX));
}

function removeDrafts(shouldRemove: (key: string) => boolean): void {
  const keys = Array.from({ length: localStorage.length }, (_, i) => localStorage.key(i));
  for (const key of keys) {
    if (key?.startsWith(DRAFT_NAMESPACE) && shouldRemove(key)) localStorage.removeItem(key);
  }
}

interface UseFormDraftOptions<T extends FieldValues> {
  /** 未指定なら下書きを扱わない */
  draftKey: string | undefined;
  form: UseFormReturn<T>;
  /**
   * 編集対象のサーバー上の最新のバージョン。下書きを取った後に更新されたかの判定（警告）に使う。
   * 下書きの基準のバージョンは、フォームの既定値の version から取る
   */
  serverVersion?: number;
  /**
   * 更新履歴のバージョンの内容。保存済みの内容を既定値に残したまま入力を置き換え、未保存の変更として扱う。
   * バージョンはいつでも開き直せるので、入れたまま変えずに離れたときは、提案中の下書きを置き換えない。
   * バージョンが変わったときだけ作り直す
   */
  restored?: T;
  /** 提案中の下書きを復元して、入れたバージョンの内容を置き換えたときに呼ぶ（バージョンを読み込んだ旨の表示を消す） */
  onRestoredReplaced?: () => void;
}

/**
 * フォームの入力を localStorage に自動保存し、次に開いたときに復元を提案する。
 * 残っていた下書きは勝手に反映せず、復元か破棄を選ぶまで上書きもしない。
 */
export function useFormDraft<T extends FieldValues>({
  draftKey,
  form,
  serverVersion,
  restored,
  onRestoredReplaced,
}: UseFormDraftOptions<T>) {
  const scope = useContext(FormDraftScope);
  const storageKey = scope && draftKey ? storageKeyOf(scope, draftKey) : undefined;

  const [stored, setStored] = useState<StoredDraft<T> | null>(() =>
    storageKey ? readDraft<T>(storageKey) : null,
  );
  const [savedAt, setSavedAt] = useState<Date | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const hasUnsaved = useRef(false);
  // 最後に入力した時刻。下書きの savedAt にし、保存に成功した送信より後の入力かを見分ける
  const lastChangeAt = useRef<number | null>(null);
  // 入力の元のバージョンは、フォームの既定値（表示中のサーバーの内容）の version。
  // 下書きを復元した後は、既定値が変わる（最新の内容を読み込み直す）までは下書きのバージョンを使う
  const restoredBase = useRef<{
    whenDefaults: number | undefined;
    base: number | undefined;
  } | null>(null);
  const defaultsVersion = useCallback((): number | undefined => {
    const version = (form.formState.defaultValues as { version?: unknown } | undefined)?.version;
    return typeof version === "number" ? version : undefined;
  }, [form]);
  const currentBaseVersion = useCallback(() => {
    const defaults = defaultsVersion();
    const restored = restoredBase.current;
    return restored && restored.whenDefaults === defaults ? restored.base : defaults;
  }, [defaultsVersion]);
  const offerPending = stored !== null;
  const storedRef = useRef(stored);
  storedRef.current = stored;
  // バージョンの内容を入れた直後の値。ここから変えていなければ、ユーザーの入力は無い
  const restoredValues = useRef<string | null>(null);

  const cancelPendingSave = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
  }, []);

  const save = useCallback(() => {
    // 閉じるときなどに待たずに保存したら、待っていた保存は取り消す
    // （残すと、保存に成功して下書きを消した後に、古い入力で下書きを書き戻す）
    cancelPendingSave();
    if (!storageKey) return;
    // バージョンの内容を入れたままの入力は下書きにしない（バージョンはいつでも開き直せる）
    if (JSON.stringify(form.getValues()) === restoredValues.current) return;
    const draft: StoredDraft<T> = {
      // 保存した時刻でなく入力した時刻にする（閉じるときにまとめて保存しても、送信より前の入力と分かる）
      savedAt: new Date(lastChangeAt.current ?? monotonicNow()).toISOString(),
      baseVersion: currentBaseVersion(),
      values: form.getValues(),
    };
    try {
      localStorage.setItem(storageKey, JSON.stringify(draft));
      setSavedAt(new Date(draft.savedAt));
    } catch (error) {
      console.error(`下書き ${storageKey} を保存できませんでした`, error);
      toast.error(
        `下書きを保存できませんでした: ${error instanceof Error ? error.message : error}`,
      );
    }
  }, [storageKey, form, currentBaseVersion, cancelPendingSave]);
  const latestSave = useRef(save);
  latestSave.current = save;
  const latestForm = useRef(form);
  latestForm.current = form;

  useEffect(
    () => () => {
      // 復元か破棄かを選ばずに画面を離れた場合も、今回の入力がユーザーの知らないうちに失われないようにする
      const onlyRestored =
        restoredValues.current === JSON.stringify(latestForm.current.getValues());
      if (storedRef.current !== null && hasUnsaved.current && !onlyRestored) {
        latestSave.current();
        toast.info("前回の下書きを、今回の未保存の入力で置き換えました");
      }
    },
    [],
  );

  useEffect(() => {
    if (!storageKey) return;
    // form.formState は前回の描画の値なので、reset で既定値を変えた直後も今の既定値と比べられる subscribe を使う
    const unsubscribe = form.subscribe({
      formState: { values: true },
      callback: ({ values, defaultValues }) => {
        const serialized = JSON.stringify(values);
        const isDirty = serialized !== JSON.stringify(defaultValues);
        // 復元の提案中でも、未保存の入力があることは離脱時の確認に使う
        hasUnsaved.current = isDirty;
        lastChangeAt.current = monotonicNow();
        cancelPendingSave();
        // 提案中の古い下書きは、復元か破棄を選ぶまで上書きしない
        if (offerPending) return;
        // バージョンの内容に戻した入力も、保存済みの内容に戻した入力と同じく下書きを消す
        if (isDirty && serialized !== restoredValues.current) {
          timer.current = setTimeout(save, SAVE_DELAY_MS);
        } else {
          localStorage.removeItem(storageKey);
          setSavedAt(null);
        }
      },
    });
    return () => {
      unsubscribe();
      // 画面を離れる直前の入力も失わない
      if (timer.current) save();
    };
  }, [storageKey, offerPending, form, save, cancelPendingSave]);

  // 入力の購読の後に置き、バージョンの内容と保存済みの内容の差を未保存の変更として購読に判定させる。
  // 購読は reset の中で呼ばれるので、バージョンの内容は reset の前に控える
  useEffect(() => {
    if (!restored) return;
    restoredValues.current = JSON.stringify(restored);
    form.reset(restored as DefaultValues<T>, { keepDefaultValues: true });
    restoredValues.current = JSON.stringify(form.getValues());
  }, [form, restored]);

  useEffect(() => {
    if (!storageKey) return;
    const forget = () => {
      cancelPendingSave();
      hasUnsaved.current = false;
      setSavedAt(null);
      setStored(null);
    };
    const onCleared = (event: Event) => {
      const { storageKey: target, submittedAt } = (event as CustomEvent<ClearedDetail>).detail;
      if (target !== storageKey && target !== ALL_DRAFTS) return;
      if (submittedAt !== undefined) {
        // 保存中は入力できないので、送信より後の入力は、保存中に開き直したフォームのものだけ。
        // 提案中の下書きと入力の新しい方が送信より後なら、そのフォームの入力として残す
        const latestInput = Math.max(
          lastChangeAt.current ?? Number.NEGATIVE_INFINITY,
          storedRef.current ? Date.parse(storedRef.current.savedAt) : Number.NEGATIVE_INFINITY,
        );
        if (latestInput > submittedAt) return;
      }
      localStorage.removeItem(storageKey);
      forget();
    };
    // 別のタブが同じ保存先を消しても（同じドメインの新規登録を並行して書いている等）、
    // こちらの未保存の入力は書き戻して守る。ただしログアウトで消された場合は端末に残さない
    const onStorage = (event: StorageEvent) => {
      if (event.key !== storageKey || event.newValue !== null) return;
      if (!getToken()) {
        // ログアウト（またはセッション切れ）後なので書き戻さない。表示中の入力は離脱時の確認で守る
        cancelPendingSave();
        return;
      }
      if (hasUnsaved.current) {
        cancelPendingSave();
        save();
      }
    };
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      if (!hasUnsaved.current) return;
      if (timer.current) save();
      event.preventDefault();
    };
    window.addEventListener(CLEARED_EVENT, onCleared);
    window.addEventListener("storage", onStorage);
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => {
      window.removeEventListener(CLEARED_EVENT, onCleared);
      window.removeEventListener("storage", onStorage);
      window.removeEventListener("beforeunload", onBeforeUnload);
    };
  }, [storageKey, save, cancelPendingSave]);

  const restore = useCallback(() => {
    if (!stored) return;
    // 欄を追加する前に保存した下書きには、その欄の値が無い。無い欄は既定値（サーバーの内容）で補う
    const merged = { ...form.formState.defaultValues, ...stored.values };
    // rebase で基準のバージョンだけを進めた下書きは、入力の値のバージョンも基準に合わせて送る
    const values =
      stored.baseVersion !== undefined && "version" in merged
        ? { ...merged, version: stored.baseVersion }
        : merged;
    // 既定値（サーバーの内容）は残し、復元した内容を「変更あり」として扱う
    form.reset(values as DefaultValues<T>, { keepDefaultValues: true });
    hasUnsaved.current = true;
    restoredBase.current = { whenDefaults: defaultsVersion(), base: stored.baseVersion };
    setSavedAt(new Date(stored.savedAt));
    setStored(null);
    if (restoredValues.current !== null) {
      restoredValues.current = null;
      onRestoredReplaced?.();
    }
  }, [form, stored, defaultsVersion, onRestoredReplaced]);

  /**
   * 入力の元のバージョンを from から to へ進める。フォームとは別に同じ対象を更新した（担当者の変更など）後に呼び、
   * 自分の更新をサーバー側の更新と見なさないようにする。基準が from でない下書きは変えない
   */
  const rebase = useCallback(
    (from: number, to: number) => {
      if (currentBaseVersion() === from) {
        restoredBase.current = { whenDefaults: defaultsVersion(), base: to };
      }
      setStored((current) =>
        current?.baseVersion === from ? { ...current, baseVersion: to } : current,
      );
      if (!storageKey) return;
      const saved = readDraft<T>(storageKey);
      if (saved?.baseVersion === from) {
        localStorage.setItem(storageKey, JSON.stringify({ ...saved, baseVersion: to }));
      }
    },
    [storageKey, currentBaseVersion, defaultsVersion],
  );

  const discard = useCallback(() => {
    if (!storageKey) return;
    localStorage.removeItem(storageKey);
    setStored(null);
    // 提案中に打ち込んでいた内容は、破棄を選んだ時点で下書きにする
    if (hasUnsaved.current) save();
  }, [storageKey, save]);

  const pending: PendingDraft | null = stored
    ? {
        savedAt: new Date(stored.savedAt),
        serverUpdated:
          serverVersion !== undefined &&
          stored.baseVersion !== undefined &&
          serverVersion > stored.baseVersion,
      }
    : null;

  /**
   * 送信を始めるときに呼ぶ。返り値は送信した時点の持ち主と下書きを保持する、後始末の関数で、
   * フォームは onSubmit で画面に渡す（画面は保存に成功したら clear を呼ぶ）
   */
  const beginSubmission = useCallback(
    () => startDraftSubmission(scope, draftKey),
    [scope, draftKey],
  );

  return {
    pending,
    restore,
    discard,
    rebase,
    /** 入力の元のバージョン。復元した下書きでは下書きのバージョン、rebase の後は進めたバージョン */
    baseVersion: currentBaseVersion,
    savedAt,
    beginSubmission,
  };
}
