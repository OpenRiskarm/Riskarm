import { act, renderHook } from "@testing-library/react";
import type React from "react";
import { useForm } from "react-hook-form";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { toast } from "../components/toast";

// 時刻の前後を比べる時計はモジュールが持つので、テストごとに読み込み直して前のテストの時刻を持ち越さない
let clearAllFormDrafts: typeof import("./use-form-draft").clearAllFormDrafts;
let discardLegacyFormDrafts: typeof import("./use-form-draft").discardLegacyFormDrafts;
let FormDraftScope: typeof import("./use-form-draft").FormDraftScope;
let useClearFormDraft: typeof import("./use-form-draft").useClearFormDraft;
let useFormDraft: typeof import("./use-form-draft").useFormDraft;

vi.mock("../components/toast", () => ({ toast: { info: vi.fn(), error: vi.fn() } }));

interface Values {
  title: string;
  body: string;
  /** 表示しているサーバーの内容のバージョン。下書きの基準のバージョンになる */
  version?: number;
}

/** ユーザー 1 の下書き */
const STORAGE_KEY = "riskarm:draft:v3:1:finding:1";

const scopeWrapper = ({ children }: { children: React.ReactNode }) => (
  <FormDraftScope.Provider value="1">{children}</FormDraftScope.Provider>
);

function setup(
  options: {
    draftKey?: string;
    serverVersion?: number;
    scope?: string | undefined;
    restored?: Values;
    onRestoredReplaced?: () => void;
  } = {},
) {
  const scope = "scope" in options ? options.scope : "1";
  const wrapper = ({ children }: { children: React.ReactNode }) => (
    <FormDraftScope.Provider value={scope}>{children}</FormDraftScope.Provider>
  );
  return renderHook(
    ({ serverVersion }: { serverVersion?: number }) => {
      const form = useForm<Values>({
        defaultValues: { title: "", body: "", version: options.serverVersion },
      });
      const draft = useFormDraft({
        draftKey: options.draftKey ?? "finding:1",
        form,
        serverVersion,
        restored: options.restored,
        onRestoredReplaced: options.onRestoredReplaced,
      });
      return { form, draft };
    },
    { wrapper, initialProps: { serverVersion: options.serverVersion } },
  );
}

function beforeUnloadPrevented() {
  const event = new Event("beforeunload", { cancelable: true });
  window.dispatchEvent(event);
  return event.defaultPrevented;
}

/** 保存先に置く下書き。savedAt はエポックからのミリ秒 */
const draftAt = (savedAt: number) => ({
  savedAt: new Date(savedAt).toISOString(),
  values: { title: "", body: "" },
});

function storedValues() {
  const raw = localStorage.getItem(STORAGE_KEY);
  return raw ? JSON.parse(raw) : null;
}

describe("useFormDraft", () => {
  beforeEach(async () => {
    localStorage.clear();
    vi.useFakeTimers();
    vi.resetModules();
    ({
      clearAllFormDrafts,
      discardLegacyFormDrafts,
      FormDraftScope,
      useClearFormDraft,
      useFormDraft,
    } = await import("./use-form-draft"));
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("開いただけでは下書きを作らない", () => {
    setup();
    act(() => vi.advanceTimersByTime(5000));
    expect(storedValues()).toBeNull();
  });

  it("ユーザーの変更を 1 秒後に保存し、保存時刻を返す", () => {
    const { result } = setup({ serverVersion: 3 });
    act(() => result.current.form.setValue("body", "途中", { shouldDirty: true }));
    act(() => vi.advanceTimersByTime(999));
    expect(storedValues()).toBeNull();
    act(() => vi.advanceTimersByTime(1));
    expect(storedValues()).toMatchObject({ baseVersion: 3, values: { title: "", body: "途中" } });
    expect(result.current.draft.savedAt).toBeInstanceOf(Date);
  });

  it("下書きの基準バージョンは編集を始めた時点のものにする（競合後に最新版を取得しても変えない）", () => {
    // フォームがバージョン 3 の内容を表示している間は、サーバーのバージョンが進んでも基準は 3（他の人の更新を警告できる）
    const { result, rerender } = setup({ serverVersion: 3 });
    rerender({ serverVersion: 5 });
    act(() => result.current.form.setValue("body", "途中", { shouldDirty: true }));
    act(() => vi.advanceTimersByTime(1000));
    expect(storedValues()?.baseVersion).toBe(3);
  });

  it("残っていた下書きは自動では反映せず、復元を選ぶとフォームに戻す", () => {
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        savedAt: "2026-09-24T01:02:00.000Z",
        baseVersion: 1,
        values: { title: "前回", body: "続き" },
      }),
    );
    const { result } = setup({ serverVersion: 2 });
    expect(result.current.form.getValues("title")).toBe("");
    expect(result.current.draft.pending?.savedAt).toEqual(new Date("2026-09-24T01:02:00.000Z"));
    expect(result.current.draft.pending?.serverUpdated).toBe(true);

    act(() => result.current.draft.restore());
    // 下書きの基準のバージョンで送る（サーバーの新しいバージョンで上書きしない）
    expect(result.current.form.getValues()).toEqual({ title: "前回", body: "続き", version: 1 });
    expect(result.current.form.formState.isDirty).toBe(true);
    expect(result.current.draft.pending).toBeNull();
  });

  it("欄を追加する前の下書きを復元すると、無い欄は既定値で補う", () => {
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({ savedAt: "2026-09-24T01:02:00.000Z", values: { title: "前回" } }),
    );
    const { result } = setup();
    act(() => result.current.draft.restore());
    expect(result.current.form.getValues()).toEqual({
      title: "前回",
      body: "",
      version: undefined,
    });
  });

  describe("フォームとは別に対象を更新した（担当者の変更など）後の rebase", () => {
    it("提案中の下書きの基準を進め、自分の更新をサーバー側の更新と見なさない。復元するとそのバージョンで送る", () => {
      localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({
          savedAt: "2026-09-24T01:02:00.000Z",
          baseVersion: 3,
          values: { title: "前回", body: "", version: 3 },
        }),
      );
      const { result, rerender } = setup({ serverVersion: 3 });

      act(() => result.current.draft.rebase(3, 4));
      rerender({ serverVersion: 4 });
      expect(result.current.draft.pending?.serverUpdated).toBe(false);
      expect(storedValues()?.baseVersion).toBe(4);

      act(() => result.current.draft.restore());
      expect(result.current.form.getValues("version")).toBe(4);
    });

    it("後から保存する下書きは進めたバージョンを基準にする", () => {
      const { result } = setup({ serverVersion: 3 });
      act(() => result.current.draft.rebase(3, 4));
      act(() => result.current.form.setValue("body", "途中", { shouldDirty: true }));
      act(() => vi.advanceTimersByTime(1000));
      expect(storedValues()?.baseVersion).toBe(4);
    });

    it("基準と違うバージョンからは進めない（古い下書きの警告は残す）", () => {
      localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({ savedAt: "2026-09-24T01:02:00.000Z", baseVersion: 2, values: {} }),
      );
      const { result, rerender } = setup({ serverVersion: 3 });
      act(() => result.current.draft.rebase(3, 4));
      rerender({ serverVersion: 4 });
      expect(result.current.draft.pending?.serverUpdated).toBe(true);
      expect(storedValues()?.baseVersion).toBe(2);
    });
  });

  it("破棄を選ぶと下書きを消す", () => {
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({ savedAt: new Date().toISOString(), values: { title: "x", body: "" } }),
    );
    const { result } = setup();
    act(() => result.current.draft.discard());
    expect(result.current.draft.pending).toBeNull();
    expect(storedValues()).toBeNull();
  });

  it("復元か破棄を選ぶまでは古い下書きを上書きしない", () => {
    const old = { savedAt: new Date().toISOString(), values: { title: "古い", body: "" } };
    localStorage.setItem(STORAGE_KEY, JSON.stringify(old));
    const { result } = setup();
    act(() => result.current.form.setValue("body", "新しい", { shouldDirty: true }));
    act(() => vi.advanceTimersByTime(2000));
    expect(storedValues()).toEqual(old);
  });

  it("壊れた下書きは無視してエラーを記録する", () => {
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
    localStorage.setItem(STORAGE_KEY, "{broken");
    const { result } = setup();
    expect(result.current.draft.pending).toBeNull();
    expect(consoleError).toHaveBeenCalled();
    consoleError.mockRestore();
  });

  it("保存に成功したら、保存待ちの変更も取り消して下書きを消す（保存成功直後に下書きが復活しない）", () => {
    const { result } = setup();
    act(() => result.current.form.setValue("body", "送信済み", { shouldDirty: true }));
    const submission = result.current.draft.beginSubmission();
    act(() => submission.clear());
    act(() => vi.advanceTimersByTime(2000));
    expect(storedValues()).toBeNull();
    expect(result.current.draft.savedAt).toBeNull();
  });

  // 端末の時計は NTP などの補正で後ろへ戻ることがある
  it.each([
    ["保存待ちのまま", 0],
    ["下書きを保存した後で", 1000],
  ])("%s時計が戻っても、送信より前の入力の下書きは保存の成功で消す", (_name, waitMs) => {
    const { result } = setup();
    act(() => result.current.form.setValue("body", "送信した", { shouldDirty: true }));
    act(() => vi.advanceTimersByTime(waitMs));
    vi.setSystemTime(Date.now() - 60_000);
    const submission = result.current.draft.beginSubmission();
    act(() => submission.clear());
    act(() => vi.advanceTimersByTime(2000));
    expect(storedValues()).toBeNull();
  });

  it("保存中に画面を閉じても、保存に成功したら閉じるときに保存した下書きを消す", () => {
    const { result, unmount } = setup();
    act(() => result.current.form.setValue("body", "送信した", { shouldDirty: true }));
    const submission = result.current.draft.beginSubmission();
    unmount();
    expect(storedValues()?.values.body).toBe("送信した");
    submission.clear();
    expect(storedValues()).toBeNull();
  });

  it("保存待ちのまま閉じたら、閉じるときに保存した後で、待っていた保存が下書きを書き戻さない", () => {
    const { result, unmount } = setup();
    act(() => result.current.form.setValue("body", "送信した", { shouldDirty: true }));
    const submission = result.current.draft.beginSubmission();
    unmount();
    submission.clear();
    act(() => vi.advanceTimersByTime(2000));
    expect(storedValues()).toBeNull();
  });

  it("useClearFormDraft はログイン中のユーザーの下書きだけを消す", () => {
    localStorage.setItem("riskarm:draft:v3:1:note:1", JSON.stringify(draftAt(0)));
    localStorage.setItem("riskarm:draft:v3:2:note:1", JSON.stringify(draftAt(0)));
    const { result } = renderHook(() => useClearFormDraft(), { wrapper: scopeWrapper });
    result.current("note:1");
    expect(Object.keys(localStorage)).toEqual(["riskarm:draft:v3:2:note:1"]);
  });

  it("下書きがある間はページ離脱時に確認を出す", () => {
    const { result } = setup();
    expect(beforeUnloadPrevented()).toBe(false);
    act(() => result.current.form.setValue("body", "途中", { shouldDirty: true }));
    expect(beforeUnloadPrevented()).toBe(true);
  });

  describe("復元の提案中に入力した場合", () => {
    const old = { savedAt: "2026-09-24T00:00:00.000Z", values: { title: "古い", body: "" } };

    it("離脱時の確認は出す（ユーザーの知らないうちに入力が失われない）", () => {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(old));
      const { result } = setup();
      act(() => result.current.form.setValue("body", "新しい入力", { shouldDirty: true }));
      expect(beforeUnloadPrevented()).toBe(true);
    });

    it("破棄を選んだら、その時点の入力を下書きにする", () => {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(old));
      const { result } = setup();
      act(() => result.current.form.setValue("body", "新しい入力", { shouldDirty: true }));
      act(() => result.current.draft.discard());
      expect(storedValues()?.values).toEqual({ title: "", body: "新しい入力" });
    });

    it("どちらも選ばずに画面を離れたら、新しい入力で下書きを置き換えて知らせる", () => {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(old));
      const { result, unmount } = setup();
      act(() => result.current.form.setValue("body", "新しい入力", { shouldDirty: true }));
      unmount();
      expect(storedValues()?.values).toEqual({ title: "", body: "新しい入力" });
      expect(toast.info).toHaveBeenCalledWith("前回の下書きを、今回の未保存の入力で置き換えました");
    });
  });

  describe("更新履歴のバージョンの内容（restored）", () => {
    const old = { savedAt: "2026-09-24T00:00:00.000Z", values: { title: "古い", body: "" } };
    const restored = { title: "バージョン", body: "バージョンの本文" };

    it("バージョンの内容を入力に入れ、未保存の変更として離脱時に確認を出す", () => {
      const { result } = setup({ restored });
      expect(result.current.form.getValues()).toEqual(restored);
      expect(result.current.form.formState.defaultValues).toEqual({ title: "", body: "" });
      expect(beforeUnloadPrevented()).toBe(true);
    });

    it("バージョンの内容を入れただけでは下書きを保存せず、変えたら下書きにする", () => {
      const { result } = setup({ restored });
      act(() => vi.advanceTimersByTime(2000));
      expect(storedValues()).toBeNull();

      act(() => result.current.form.setValue("body", "直した本文", { shouldDirty: true }));
      act(() => vi.advanceTimersByTime(2000));
      expect(storedValues()?.values).toEqual({ title: "バージョン", body: "直した本文" });
    });

    it("保存済みの内容と同じバージョンを入れても、未保存の変更にしない", () => {
      setup({ restored: { title: "", body: "" } });
      expect(beforeUnloadPrevented()).toBe(false);
    });

    it("提案中の下書きは、バージョンの内容を入れたまま離れても置き換えない（バージョンは開き直せる）", () => {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(old));
      const { unmount } = setup({ restored });
      unmount();
      expect(storedValues()?.values).toEqual(old.values);
      expect(toast.info).not.toHaveBeenCalled();
    });

    it("バージョンの内容を変えてから離れたら、その入力で提案中の下書きを置き換える", () => {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(old));
      const { result, unmount } = setup({ restored });
      act(() => result.current.form.setValue("body", "直した本文", { shouldDirty: true }));
      unmount();
      expect(storedValues()?.values).toEqual({ title: "バージョン", body: "直した本文" });
    });

    it("提案中の下書きを破棄しても、バージョンの内容を入れたままなら下書きにしない", () => {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(old));
      const { result } = setup({ restored });
      act(() => result.current.draft.discard());
      expect(storedValues()).toBeNull();
      expect(result.current.draft.savedAt).toBeNull();
    });

    it("別のタブで下書きが消されても、バージョンの内容を入れたままなら書き戻さない", () => {
      localStorage.setItem("riskarm_token", "t");
      setup({ restored });
      act(() => {
        window.dispatchEvent(new StorageEvent("storage", { key: STORAGE_KEY, newValue: null }));
      });
      expect(storedValues()).toBeNull();
    });

    it("変えた入力をバージョンの内容に戻したら、下書きを消す", () => {
      const { result } = setup({ restored });
      act(() => result.current.form.setValue("body", "直した本文", { shouldDirty: true }));
      act(() => vi.advanceTimersByTime(1000));
      expect(storedValues()).not.toBeNull();

      act(() => result.current.form.setValue("body", restored.body, { shouldDirty: true }));
      expect(storedValues()).toBeNull();
      expect(result.current.draft.savedAt).toBeNull();
    });

    it("提案中の下書きを復元したら、バージョンの内容を置き換えたことを知らせる", () => {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(old));
      const onRestoredReplaced = vi.fn();
      const { result } = setup({ restored, onRestoredReplaced });
      act(() => result.current.draft.restore());
      expect(result.current.form.getValues()).toMatchObject(old.values);
      expect(onRestoredReplaced).toHaveBeenCalledOnce();
    });
  });

  it("下書きはユーザーごとに分け、別のユーザーには提案しない", () => {
    localStorage.setItem(
      "riskarm:draft:v3:2:finding:1",
      JSON.stringify({ savedAt: new Date().toISOString(), values: { title: "他人", body: "" } }),
    );
    const { result } = setup({ scope: "1" });
    expect(result.current.draft.pending).toBeNull();
  });

  it("未ログイン（scope なし）では何もしない", () => {
    const { result } = setup({ scope: undefined });
    act(() => result.current.form.setValue("body", "x", { shouldDirty: true }));
    act(() => vi.advanceTimersByTime(2000));
    expect(localStorage.length).toBe(0);
  });

  it("別のタブで同じ下書きが消されても、こちらの未保存の入力は書き戻して守る", () => {
    // 同じドメインの新規登録を2つのタブで書いている場合など（ログイン中）
    localStorage.setItem("riskarm_token", "t");
    const { result } = setup();
    act(() => result.current.form.setValue("body", "こちらの入力", { shouldDirty: true }));
    act(() => vi.advanceTimersByTime(1000));
    localStorage.removeItem(STORAGE_KEY);
    act(() => {
      window.dispatchEvent(new StorageEvent("storage", { key: STORAGE_KEY, newValue: null }));
    });
    expect(storedValues()?.values).toEqual({ title: "", body: "こちらの入力" });
    expect(beforeUnloadPrevented()).toBe(true);
  });

  it("別のタブでログアウトして下書きが消されたら、書き戻さずに破棄する", () => {
    localStorage.setItem("riskarm_token", "t");
    const { result, unmount } = setup();
    act(() => result.current.form.setValue("body", "途中", { shouldDirty: true }));
    act(() => vi.advanceTimersByTime(1000));
    // ログアウトしたタブはトークンを消してから下書きを消す
    localStorage.removeItem("riskarm_token");
    localStorage.removeItem(STORAGE_KEY);
    act(() => {
      window.dispatchEvent(new StorageEvent("storage", { key: STORAGE_KEY, newValue: null }));
    });
    unmount();
    expect(storedValues()).toBeNull();
  });

  it("トークンが無い状態で下書きが消されても、表示中の未保存の入力は離脱時の確認で守る", () => {
    // セッション切れで全タブのトークンが消えた後、別タブがフォームを既定値に戻した場合など
    const { result } = setup();
    act(() => result.current.form.setValue("body", "途中", { shouldDirty: true }));
    act(() => {
      window.dispatchEvent(new StorageEvent("storage", { key: STORAGE_KEY, newValue: null }));
    });
    act(() => vi.advanceTimersByTime(2000));
    expect(storedValues()).toBeNull();
    expect(beforeUnloadPrevented()).toBe(true);
  });

  it("下書きの savedAt は入力した時刻にする（閉じるときにまとめて保存しても送信より前の入力と分かる）", () => {
    const { result, unmount } = setup();
    act(() => result.current.form.setValue("body", "途中", { shouldDirty: true }));
    const editedAt = Date.now();
    act(() => vi.advanceTimersByTime(500));
    unmount();
    expect(Date.parse(storedValues().savedAt)).toBe(editedAt);
  });

  it("フォームを最新の内容にした（既定値を変えた）後は、そのバージョンを下書きの基準にする", () => {
    const { result } = setup({ serverVersion: 3 });
    act(() => result.current.form.reset({ title: "", body: "", version: 4 }));
    act(() => result.current.form.setValue("body", "途中", { shouldDirty: true }));
    act(() => vi.advanceTimersByTime(1000));
    expect(storedValues()?.baseVersion).toBe(4);
  });

  it("フォームを最新の内容にしただけでは、変更として下書きを作らない", () => {
    const { result } = setup({ serverVersion: 3 });
    act(() => result.current.form.reset({ title: "最新", body: "", version: 4 }));
    act(() => vi.advanceTimersByTime(1000));
    expect(storedValues()).toBeNull();
    expect(beforeUnloadPrevented()).toBe(false);
  });

  it("保存中に画面を離れて戻り、新しく入力した下書きは、前の保存の成功で消さない", () => {
    const first = setup();
    act(() => first.result.current.form.setValue("body", "送信した", { shouldDirty: true }));
    const submission = first.result.current.draft.beginSubmission();
    first.unmount();
    localStorage.removeItem(STORAGE_KEY);

    act(() => vi.advanceTimersByTime(10));
    const second = setup();
    act(() => second.result.current.form.setValue("body", "開き直して入力", { shouldDirty: true }));
    act(() => submission.clear());
    act(() => vi.advanceTimersByTime(1000));
    expect(storedValues()?.values.body).toBe("開き直して入力");
  });

  it("戻ってきた画面が提案している、送信の後に書いた下書きは、前の保存の成功で消さない", () => {
    const first = setup();
    const submission = first.result.current.draft.beginSubmission();
    first.unmount();
    // 保存中に戻ってきた画面で書いた下書き（さらに画面を開き直して提案している）
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        ...draftAt(Date.now() + 1000),
        values: { title: "", body: "戻って書いた" },
      }),
    );
    const second = setup();
    expect(second.result.current.draft.pending).not.toBeNull();
    act(() => submission.clear());
    expect(second.result.current.draft.pending).not.toBeNull();
    expect(storedValues()?.values.body).toBe("戻って書いた");
  });

  it("clearAllFormDrafts は下書きだけを消す（ログアウト時）", () => {
    localStorage.setItem("riskarm:draft:v3:1:a", "{}");
    localStorage.setItem("riskarm:draft:v3:2:b", "{}");
    localStorage.setItem("riskarm_token", "t");
    clearAllFormDrafts();
    expect(Object.keys(localStorage)).toEqual(["riskarm_token"]);
  });

  it("discardLegacyFormDrafts は形の違う旧版の下書きだけを消す", () => {
    localStorage.setItem("riskarm:draft:1:finding:1", "{}");
    localStorage.setItem("riskarm:draft:v2:1:finding:1", "{}");
    localStorage.setItem(STORAGE_KEY, "{}");
    localStorage.setItem("other", "{}");

    discardLegacyFormDrafts();

    expect(localStorage.getItem("riskarm:draft:1:finding:1")).toBeNull();
    expect(localStorage.getItem("riskarm:draft:v2:1:finding:1")).toBeNull();
    expect(localStorage.getItem(STORAGE_KEY)).toBe("{}");
    expect(localStorage.getItem("other")).toBe("{}");
  });

  it("clearAllFormDrafts の後は、表示中のフォームも下書きを書き戻さない", () => {
    const { result, unmount } = setup();
    act(() => result.current.form.setValue("body", "途中", { shouldDirty: true }));
    act(() => clearAllFormDrafts());
    // 消した後は、画面を離れるときの確認も出さない
    expect(beforeUnloadPrevented()).toBe(false);
    unmount();
    act(() => vi.advanceTimersByTime(2000));
    expect(storedValues()).toBeNull();
  });

  it("draftKey が無ければ何もしない", () => {
    const { result } = setup({ draftKey: "" });
    act(() => result.current.form.setValue("body", "x", { shouldDirty: true }));
    act(() => vi.advanceTimersByTime(2000));
    expect(localStorage.length).toBe(0);
  });
});
