import { ChevronDown, ChevronUp, Maximize2 } from "lucide-react";
import type React from "react";
import {
  createContext,
  useContext,
  useEffect,
  useEffectEvent,
  useId,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import { DISCARD_INPUT_TITLE, useLeaveConfirm } from "../hooks/use-leave-confirm";
import { ActionIcons } from "./action-icons";
import { IconButton, IconButtonLink } from "./button";
import { useConfirm } from "./confirm-dialog";
import { FormFooter } from "./form-section";
import { isModalOpen, isTextEntryTarget, PANEL_KEYS } from "./keyboard-shortcuts";
import { useLiveStatus } from "./live-status";
import { DialogCancelButton } from "./modal-dialog";
import { SectionHeadingLevelContext } from "./section-heading";
import { focusRingClass } from "./styles";

/** 前後のボタンを押せない理由。移れるときは undefined */
const siblingDisabledReason = (
  move: (() => void) | null,
  outsideList: boolean | undefined,
  edgeReason: string,
) => (move ? undefined : outsideList ? "表示中の一覧にない項目です" : edgeReason);

/** 一覧のリンク（PanelLink、DetailTitleLink）、「ページで開く」、サイドバーなどのリンクで離れる前に確かめる */
const LeaveLinkConfirm: React.FC = () => {
  useLeaveConfirm(true);
  return null;
};

/** 前後の項目へ移る操作。端の項目と、表示中の一覧にない項目では null */
export interface PanelSiblings {
  previous: (() => void) | null;
  next: (() => void) | null;
  /** 開いている項目が表示中の一覧にない。移れない理由を端の項目と分けて示す */
  outsideList?: boolean;
}

/**
 * 表示中の一覧（DataTable のページ）の中で、開いている項目の前後へ移る操作を作る。
 * 開いている項目が一覧に無い（検索の条件や並べ替えで外れた、別のページの項目を URL で開いた、一覧の取得前）ときは、
 * どちらへも移れない
 *
 * @example
 * siblings={panelSiblings(query.data?.items, panel.id, panel.open)}
 */
export function panelSiblings(
  items: readonly { id: number }[] | undefined,
  currentId: number | null,
  open: (id: number) => void,
): PanelSiblings {
  const index = items?.findIndex((item) => item.id === currentId) ?? -1;
  const at = (offset: number) => {
    const item = index === -1 ? undefined : items?.[index + offset];
    return item === undefined ? null : () => open(item.id);
  };
  return { previous: at(-1), next: at(1), outsideList: index === -1 };
}

/** 開いているパネルの、保存していない入力を破棄してよいかの確認。入力が無い間は null */
let confirmDiscard: ((options: DiscardOptions) => Promise<boolean>) | null = null;

interface DiscardOptions {
  /** 破棄してよいと答えた後にフォーカスを移す要素。null なら確認を開く前の要素へ戻す */
  focusAfterDiscard?: () => HTMLElement | null;
}

/**
 * 開いているパネルに保存していない入力があれば、破棄してよいかを確かめてから action を実行する。
 * リンクでない、パネルを開き替える操作（一覧の行、追加のボタン）とパネルを閉じる操作で使う。入力が無ければすぐ実行する
 *
 * @example
 * <Button onClick={() => void leavePanel(openNewPanel)}>遷移フローを追加</Button>
 */
export async function leavePanel(action: () => void, options: DiscardOptions = {}): Promise<void> {
  if (confirmDiscard && !(await confirmDiscard(options))) return;
  action();
}

/**
 * J / K を前後の移動に使わない場所。文字の入力欄、Markdown のエディタ（contenteditable）、
 * 文字キーで選ぶ radiogroup、文字キーで項目を探すメニューと一覧では、その部品のキー操作を優先する。
 * checkbox や radio の上でも移らない（input をすべて除く）
 */
function isSiblingKeyTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return true;
  return !(
    isTextEntryTarget(target) ||
    target.closest(
      "input, [role='radiogroup'], [role='menu'], [role='menubar'], [role='listbox']",
    ) !== null
  );
}

/**
 * パネルの中の入力欄に autoFocus を付けてよいか。パネルを開いたときだけ true にし、
 * J / K や前後のボタンで移った後と、パネルの外（詳細画面など）では false にする
 */
const PanelAutoFocusContext = createContext(false);

export const usePanelAutoFocus = () => useContext(PanelAutoFocusContext);

const UnsavedChangesContext = createContext<((unsaved: boolean) => void) | null>(null);

/**
 * パネルの中のフォームに保存していない入力があることを SidePanel に知らせる。
 * 前後の項目へ移る前に、破棄してよいかを確かめるために使う。パネルの外では何もしない
 *
 * @example
 * const { formState: { isDirty } } = useForm(…);
 * useReportUnsavedChanges(isDirty);
 */
export function useReportUnsavedChanges(unsaved: boolean): void {
  const report = useContext(UnsavedChangesContext);
  useEffect(() => {
    report?.(unsaved);
    // 別の項目へ移ってフォームが外れたら、入力も無くなる
    return () => report?.(false);
  }, [report, unsaved]);
}

const PanelFooterContext = createContext<{
  element: HTMLElement | null;
  requestClose: () => void;
} | null>(null);

/**
 * フォームの保存の行。SidePanel の中ではパネルの下端に [キャンセル][children] を置き、
 * 「キャンセル」は保存していない入力があれば確かめてから閉じる。status は左端に置く。
 * パネルの外（詳細画面など）では、その場に FormFooter（sticky なし）として描く。
 * パネルの中ではフォームの外に描くので、送信ボタンには form 属性を付ける
 *
 * @example
 * <form id={formId}>…</form>
 * <PanelFooter status={saveResult.element}>
 *   <Button type="submit" form={formId} variant="primary" icon={ActionIcons.save}>保存</Button>
 * </PanelFooter>
 */
export const PanelFooter: React.FC<{ status?: React.ReactNode; children: React.ReactNode }> = ({
  status,
  children,
}) => {
  const panel = useContext(PanelFooterContext);
  if (!panel) {
    return (
      <FormFooter sticky={false} status={status}>
        {children}
      </FormFooter>
    );
  }
  if (!panel.element) return null;
  return createPortal(
    <>
      {status && <div className="mr-auto">{status}</div>}
      <DialogCancelButton onClick={panel.requestClose} />
      {children}
    </>,
    panel.element,
  );
};

interface SidePanelProps {
  title: React.ReactNode;
  onClose: () => void;
  /** 見出しの横に置く操作（編集画面へのリンクなど）。前後の移動と「ページで開く」の間に置く */
  actions?: React.ReactNode;
  /** 項目を 1 つの画面で開くときのパス。「ページで開く」に使う */
  pageTo?: string;
  /** 「閉じる」の左に置く「…」メニュー（RowActionsMenu）。削除など使う頻度の低い操作を入れる */
  menu?: React.ReactNode;
  /** DataTable から開いたパネルの前後の項目（panelSiblings で作る）。マトリクスから開いたパネルには渡さない */
  siblings?: PanelSiblings;
  /**
   * 前後へ移ったときに読み上げる、隣の項目と区別できる項目の名前。取得の間は undefined にし、
   * 取得できた時点で渡す（仮の題名を読み上げない）。前後へ移れるパネルで渡す
   */
  itemLabel?: string;
  children: React.ReactNode;
  /**
   * 閉じたときにフォーカスを戻す先。要素を返せば開く前にフォーカスしていた要素より優先する
   * （開いたまま別の項目へ切り替えたとき、最後の項目へ戻すため）
   */
  returnFocusTo?: () => HTMLElement | null;
}

/**
 * 画面の右端に画面の高さで置く非モーダルのパネル。本文（layout.tsx の main）がパネルの幅だけ右を空け、背後を操作できる。
 * 開閉の状態（`?test=ID` など）は呼び出し側が URL で持ち、閉じたら onClose で消す。
 */
export const SidePanel: React.FC<SidePanelProps> = ({
  title,
  onClose,
  actions,
  pageTo,
  menu,
  siblings,
  itemLabel,
  children,
  returnFocusTo,
}) => {
  const titleId = useId();
  const panelRef = useRef<HTMLElement>(null);
  const titleRef = useRef<HTMLHeadingElement>(null);
  // 前後へ移った回数。移った後は autoFocus を止め、移るたびに移った先を読み上げる
  const [moveCount, setMoveCount] = useState(0);
  const navigated = moveCount > 0;
  // 見出しの文字の変化だけでは読み上げられないので、移った先の項目の名前を知らせる。
  // 移るたびに未通知のフラグを立て、名前が取得できた時点で一度だけ知らせる（保存で名前を変えたときなどは知らせない）
  const { announce, region: liveStatus } = useLiveStatus();
  const announcePending = useRef(false);
  // biome-ignore lint/correctness/useExhaustiveDependencies: 移るたびに、同じ名前でも知らせる
  useEffect(() => {
    if (!announcePending.current || !itemLabel) return;
    announcePending.current = false;
    announce(itemLabel);
  }, [moveCount, itemLabel, announce]);
  const confirm = useConfirm();
  // パネルの中のフォームが useReportUnsavedChanges で知らせる、保存していない入力の有無
  const [unsavedChanges, setUnsavedChanges] = useState(false);
  // PanelFooter が保存の行を描き込む、パネルの下端の要素
  const [footerElement, setFooterElement] = useState<HTMLDivElement | null>(null);
  // 閉じるときの最新の戻り先を使う（開いたまま別の項目へ切り替えることがある）
  const returnFocusRef = useRef(returnFocusTo);
  returnFocusRef.current = returnFocusTo;
  // パネル内の autoFocus より前に記録するため、effect でなく最初の描画時に読む
  const [opener] = useState(() => document.activeElement);
  /** 閉じた後にフォーカスを戻す要素 */
  const closedFocusTarget = () =>
    returnFocusRef.current?.() ??
    (opener instanceof HTMLElement && opener.isConnected && opener !== document.body
      ? opener
      : null);

  // パネルを開き替える・閉じる操作（leavePanel）が、保存していない入力を破棄してよいかを確かめられるようにする
  useEffect(() => {
    if (!unsavedChanges) return;
    const ask = ({ focusAfterDiscard }: DiscardOptions) =>
      confirm({
        title: DISCARD_INPUT_TITLE,
        confirmLabel: "破棄",
        danger: true,
        returnFocusTo: (confirmed) => (confirmed ? (focusAfterDiscard?.() ?? null) : null),
      });
    confirmDiscard = ask;
    return () => {
      if (confirmDiscard === ask) confirmDiscard = null;
    };
  }, [unsavedChanges, confirm]);
  // 閉じたら作り直されない要素（一覧の行など）へフォーカスを戻す
  const requestClose = () => void leavePanel(onClose, { focusAfterDiscard: closedFocusTarget });

  const siblingButtonsRef = useRef<HTMLSpanElement>(null);
  const moveTo = (move: (() => void) | null | undefined) => {
    if (!move) return;
    // 本文と「ページで開く」などは次の項目の読み込みの間に作り直されたり消えたりするので、
    // パネルの中のフォーカスは見出しへ移す。描き続ける前後のボタンにあるフォーカスは残す。
    // 確認で取り消したときは、確認を開く前の要素へ戻す
    const active = document.activeElement;
    const heading =
      panelRef.current?.contains(active) && !siblingButtonsRef.current?.contains(active)
        ? titleRef.current
        : null;
    return leavePanel(
      () => {
        heading?.focus();
        announcePending.current = true;
        setMoveCount((count) => count + 1);
        move();
      },
      { focusAfterDiscard: () => heading },
    );
  };

  // biome-ignore lint/correctness/useExhaustiveDependencies: 開いたときのパネルを記録し、閉じたときだけフォーカスを戻す
  useEffect(() => {
    const panel = panelRef.current;
    if (!panel) return;
    return () => {
      // StrictMode の擬似的なアンマウントでは DOM に残るので、実際に外れたときだけ戻す
      if (panel.isConnected) return;
      // ユーザーが別の行などへ移したフォーカスは動かさない
      const active = document.activeElement;
      const lostFocus = active === null || active === document.body || panel.contains(active);
      if (!lostFocus) return;
      closedFocusTarget()?.focus();
    };
  }, []);

  // 最新の onClose と前後の項目を読むので、描画のたびに keydown を付け直さない
  const handleKeyDown = useEffectEvent((event: KeyboardEvent) => {
    // 押し続けたときの繰り返しで、移動と履歴と取得を積み重ねない
    if (event.defaultPrevented || event.repeat) return;
    // IME の変換中のキー（keyCode 229）では閉じたり移ったりしない
    if (event.isComposing || event.keyCode === 229) return;
    if (isModalOpen()) return;
    if (event.key === "Escape") {
      // パネルの外の入力欄（候補の一覧、Markdown のエディタなど）の Esc はその欄の操作に使う。
      // 開いたままのプレビューを横に置いて入力を続ける画面で、パネルを閉じない
      const target = event.target;
      if (isTextEntryTarget(target) && !panelRef.current?.contains(target as Node)) return;
      requestClose();
      return;
    }
    if (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;
    if (!isSiblingKeyTarget(event.target)) return;
    const move =
      event.code === `Key${PANEL_KEYS.next}`
        ? siblings?.next
        : event.code === `Key${PANEL_KEYS.previous}`
          ? siblings?.previous
          : undefined;
    if (move === undefined) return;
    event.preventDefault();
    void moveTo(move);
  });
  useEffect(() => {
    const listener = (event: KeyboardEvent) => handleKeyDown(event);
    document.addEventListener("keydown", listener);
    return () => document.removeEventListener("keydown", listener);
  }, []);

  return createPortal(
    <aside
      ref={panelRef}
      aria-labelledby={titleId}
      // パネルを開いている間だけ、layout.tsx の main の右にパネルの幅の余白を取るための data 属性
      data-side-panel
      className="fixed inset-y-0 right-0 z-50 flex w-xl flex-col border-l border-border bg-surface-raised text-text-primary shadow-lg motion-safe:transition-transform motion-safe:duration-normal motion-safe:starting:translate-x-full"
    >
      {/* 高さを固定し、「編集」などのボタンが後から出ても本文の位置を変えない */}
      <header className="flex h-14 shrink-0 items-center gap-2 border-b border-border px-6">
        {/* J / K で見出しへ移したフォーカスの枠を文字の幅に合わせるため、残りの幅は外側の要素が取る */}
        <div className="min-w-0 flex-1">
          {/* 長い題名は 2 行まで出し、高さ 56px の見出しに収める。切れた題名は title で全文を読めるようにする */}
          <h2
            ref={titleRef}
            id={titleId}
            tabIndex={-1}
            title={typeof title === "string" ? title : undefined}
            className={`w-fit max-w-full line-clamp-2 break-words text-base leading-5 font-semibold ${focusRingClass}`}
          >
            {title}
          </h2>
        </div>
        {/* 前後のボタンのまとまりと後ろの操作の間を 16px 空ける */}
        {siblings && (
          <span ref={siblingButtonsRef} className="mr-2 flex shrink-0 items-center gap-2">
            <IconButton
              icon={ChevronUp}
              label="前の項目"
              shortcut={PANEL_KEYS.previous}
              disabledReason={siblingDisabledReason(
                siblings.previous,
                siblings.outsideList,
                "このページの最初の項目です",
              )}
              onClick={() => void moveTo(siblings.previous)}
            />
            <IconButton
              icon={ChevronDown}
              label="次の項目"
              shortcut={PANEL_KEYS.next}
              disabledReason={siblingDisabledReason(
                siblings.next,
                siblings.outsideList,
                "このページの最後の項目です",
              )}
              onClick={() => void moveTo(siblings.next)}
            />
          </span>
        )}
        {actions}
        {pageTo && <IconButtonLink to={pageTo} icon={Maximize2} label="ページで開く" />}
        {menu}
        <IconButton icon={ActionIcons.close} label="閉じる" onClick={requestClose} />
      </header>
      <div className="flex-1 overflow-y-auto p-6">
        <UnsavedChangesContext.Provider value={setUnsavedChanges}>
          <PanelAutoFocusContext.Provider value={!navigated}>
            <PanelFooterContext value={{ element: footerElement, requestClose }}>
              <SectionHeadingLevelContext value={3}>{children}</SectionHeadingLevelContext>
            </PanelFooterContext>
          </PanelAutoFocusContext.Provider>
        </UnsavedChangesContext.Provider>
      </div>
      {liveStatus}
      {unsavedChanges && <LeaveLinkConfirm />}
      {/* PanelFooter が描くまでは線も余白も出さない */}
      <div
        ref={setFooterElement}
        className="flex items-center justify-end gap-2 border-t border-border px-6 py-3 empty:hidden"
      />
    </aside>,
    document.body,
  );
};
