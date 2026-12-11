import {
  autocompletion,
  CompletionContext,
  type CompletionResult,
  insertCompletionText,
  selectedCompletionIndex,
  setSelectedCompletion,
  startCompletion,
} from "@codemirror/autocomplete";
import { syntaxTree } from "@codemirror/language";
import {
  EditorSelection,
  EditorState,
  type Extension,
  Prec,
  StateEffect,
  StateField,
} from "@codemirror/state";
import {
  Decoration,
  EditorView,
  layer,
  RectangleMarker,
  ViewPlugin,
  WidgetType,
} from "@codemirror/view";
import {
  type FindingOption,
  type FindingRefRange,
  findFindingRefs,
  findingRefMarkdown,
} from "@riskarm/shared";
import { createElement, FileSymlink } from "lucide";
import { toast } from "../toast";

/** 参照の前に置くアイコン。読み上げは本文の文字で足りるので隠す */
class FindingRefIcon extends WidgetType {
  eq() {
    return true;
  }

  toDOM() {
    const wrapper = document.createElement("span");
    wrapper.className = "cm-finding-ref-icon";
    wrapper.setAttribute("aria-hidden", "true");
    wrapper.append(createElement(FileSymlink, { width: 14, height: 14 }));
    return wrapper;
  }
}

// shortcut: エディタの構文木は Subscript・Superscript・URL の自動リンクの拡張を含めて解析したもので、findFindingRefs は
// それを解析し直さず、描画（marked）でも確かめない。そのため ~[x](finding:1)~ や ^[x](finding:1)^、[参考][XSS](finding:3) や
// [[重要] XSS](finding:1) のような参照には目印を付けず（プレビューと報告書ではリンクになる）、空白を挟まずにパスの無い URL の
// 直後に書いた参照には目印を付ける（描画では URL の一部になる）。
// 描画と合わせるには参照を含む文書を入力のたびに解析し直す必要があり、長い文書で入力が遅くなる
const findRefs = (state: EditorState) => findFindingRefs(state.doc.toString(), syntaxTree(state));

/** 文書の参照。長い文書は少しずつ解析されるので、解析が進んだときも探し直す */
const findingRefsField = StateField.define<readonly FindingRefRange[]>({
  create: findRefs,
  update: (refs, tr) =>
    tr.docChanged || syntaxTree(tr.startState) !== syntaxTree(tr.state) ? findRefs(tr.state) : refs,
});

// アイコンにも参照の色（.cm-finding-ref）を付けるため、mark は開始位置を含め（inclusiveStart）、
// アイコンは開始位置の後ろ（side: 1）に置く
const refMark = Decoration.mark({ class: "cm-finding-ref", inclusiveStart: true });
const refIcon = Decoration.widget({ widget: new FindingRefIcon(), side: 1 });

/**
 * 参照の背景。選択と同じく文字の下の層に描き、選択の層より下に置く（優先度の低い層ほど下になる）。
 * mark の装飾に背景を付けると、その下の層に描く選択が隠れる。
 * 範囲から描くと選択と同じく折り返しの行末まで塗るので、描画した参照の行ごとの矩形から描く（座標の基準は選択の層と同じ）
 */
const findingRefBackground = Prec.lowest(
  layer({
    above: false,
    class: "cm-finding-ref-layer",
    markers: (view) => {
      const scroller = view.scrollDOM.getBoundingClientRect();
      const left = scroller.left - view.scrollDOM.scrollLeft * view.scaleX;
      const top = scroller.top - view.scrollDOM.scrollTop * view.scaleY;
      return [...view.contentDOM.querySelectorAll(".cm-finding-ref")].flatMap((element) =>
        [...element.getClientRects()].map(
          (rect) =>
            new RectangleMarker(
              "cm-finding-ref-background",
              rect.left - left,
              rect.top - top,
              rect.width,
              rect.height,
            ),
        ),
      );
    },
    update: (update) =>
      update.docChanged ||
      update.geometryChanged ||
      update.viewportChanged ||
      update.startState.field(findingRefsField) !== update.state.field(findingRefsField),
  }),
);

/** 本文の Finding の参照を、通常のリンクと見分けられる色・背景・アイコンで示す。記法は表示したまま編集できる */
export const findingRefHighlight: Extension = [
  findingRefsField,
  EditorView.decorations.compute([findingRefsField], (state) =>
    Decoration.set(
      state
        .field(findingRefsField)
        .flatMap((ref) => [refMark.range(ref.from, ref.to), refIcon.range(ref.from)]),
      true,
    ),
  ),
  findingRefBackground,
];

const CODE_NODES = new Set(["InlineCode", "FencedCode", "CodeBlock"]);

/** pos の後ろの文字がコードの中か。`[[` の位置で調べるので、直前で終わるインラインコードは含めない */
function isInCode(state: EditorState, pos: number): boolean {
  for (let node = syntaxTree(state).resolveInner(pos, 1); node.parent; node = node.parent) {
    if (CODE_NODES.has(node.name)) return true;
  }
  return false;
}

/** ![ は画像、\[ は文字の [ なので、その位置の [[ は置き換えても参照にならない */
function isRefBlocked(state: EditorState, pos: number): boolean {
  const before = state.sliceDoc(pos - 1, pos);
  return before === "!" || before === "\\";
}

/** `[[` から入力位置までの検索語。改行と角括弧を含めない */
const REF_TRIGGER = /\[\[[^[\]\n]*/;

/** 検索語に使える文字。`[[` の後ろの文字がこれに一致するあいだは、候補を読み直さずに検索語に合うものだけを表示する */
const REF_QUERY = /^[^[\]\n]*$/;

const LOAD_FAILED = "参照の候補を取得できません";

/** 候補を読み込めなかった `[[` の位置を記録する（undefined で消す） */
const setRefLoadFailure = StateEffect.define<number | undefined>();

/**
 * 候補を読み込めなかった `[[` の位置。前の編集に合わせて動かし、その `[[` を消したり間に入力したりしたら消す
 * （同じ位置に打ち直した `[[` は新しい `[[` として読み直す）
 */
const refLoadFailureField = StateField.define<number | undefined>({
  create: () => undefined,
  update(pos, tr) {
    for (const effect of tr.effects) if (effect.is(setRefLoadFailure)) return effect.value;
    if (pos === undefined || !tr.docChanged) return pos;
    let touched = false;
    tr.changes.iterChangedRanges((fromA, toA) => {
      if (fromA < pos + 2 && (toA > pos || fromA > pos)) touched = true;
    });
    return touched ? undefined : tr.changes.mapPos(pos, 1);
  },
});

/**
 * `[[` に続けて入力したタイトルで、同じドメインの Finding を候補に出す。
 * 読み込めなかった `[[` では、入力を続けても読み直さない（CodeMirror は候補の無い結果を保持しないので、失敗した位置を refLoadFailureField に記録する）。
 * ツールバーの操作（explicit）では読み直す。
 * 選ぶと `[[検索語` を `[タイトル](finding:ID)` に置き換える。括弧の自動入力で後ろに付いた `]]` も除く
 */
export function findingRefCompletionSource(
  loadOptions: () => Promise<FindingOption[]>,
  excludeId: number | undefined,
  hasLoadedOptions: () => boolean = () => false,
) {
  return async (context: CompletionContext): Promise<CompletionResult | null> => {
    const match = context.matchBefore(REF_TRIGGER);
    if (!match || isInCode(context.state, match.from)) return null;
    if (isRefBlocked(context.state, match.from)) return null;
    const failedAt = context.state.field(refLoadFailureField, false);
    // 失敗の後に通知の再試行などで候補を読めていれば、同じ [[ でも読み直す
    if (match.from === failedAt && !context.explicit && !hasLoadedOptions()) return null;
    const { view } = context;
    let options: FindingOption[];
    try {
      options = await loadOptions();
      if (failedAt !== undefined) view?.dispatch({ effects: setRefLoadFailure.of(undefined) });
    } catch (error) {
      // 失敗の通知は FindingRefScope が出す（本文の表示の失敗と合わせて 1 つ）
      console.error(LOAD_FAILED, error);
      // 読み込みのあいだに前の文字が変わると match.from はずれるので、今の入力位置の [[ に記録する
      const current =
        view &&
        new CompletionContext(view.state, view.state.selection.main.head, false).matchBefore(
          REF_TRIGGER,
        );
      if (current) view.dispatch({ effects: setRefLoadFailure.of(current.from) });
      return null;
    }
    const candidates = options.filter((option) => option.id !== excludeId);
    const titleCounts = new Map<string, number>();
    for (const { title } of candidates) titleCounts.set(title, (titleCounts.get(title) ?? 0) + 1);
    return {
      from: match.from + 2,
      validFor: REF_QUERY,
      options: candidates.map((option) => ({
        label: option.title,
        // 同じタイトルの Finding は ID で見分ける
        detail:
          [option.notFound && "未検出", (titleCounts.get(option.title) ?? 0) > 1 && `#${option.id}`]
            .filter(Boolean)
            .join(" ") || undefined,
        apply: (view: EditorView, _completion: unknown, from: number, to: number) => {
          const closing = view.state.sliceDoc(to, to + 2) === "]]" ? 2 : 0;
          view.dispatch(
            insertCompletionText(
              view.state,
              findingRefMarkdown(option.id, option.title),
              from - 2,
              to + closing,
            ),
          );
        },
      })),
    };
  };
}

/**
 * ポインターを重ねた候補を選択中にする（コンボボックスと同じく、強調する候補は 1 つ）。
 * 候補の一覧は contentDOM の外にあるので、エディタ全体で受け取る
 */
const hoverSelectsCompletion = ViewPlugin.define((view) => {
  // 一覧のスクロールで、止まったままのポインターの mousemove が届くブラウザがある。キーボードでの移動を戻さないよう、
  // ポインターが動いたときだけ選ぶ
  let last = { x: Number.NaN, y: Number.NaN };
  const onMouseMove = (event: MouseEvent) => {
    if (event.clientX === last.x && event.clientY === last.y) return;
    last = { x: event.clientX, y: event.clientY };
    const option = (event.target as Element).closest?.(".cm-tooltip-autocomplete li[role=option]");
    // 候補の要素の id は「一覧の id-番号」
    const index = option ? Number(option.id.slice(option.id.lastIndexOf("-") + 1)) : Number.NaN;
    if (Number.isInteger(index) && selectedCompletionIndex(view.state) !== index) {
      view.dispatch({ effects: setSelectedCompletion(index) });
    }
  };
  view.dom.addEventListener("mousemove", onMouseMove);
  return { destroy: () => view.dom.removeEventListener("mousemove", onMouseMove) };
});

/** 参照の候補。Markdown の言語が加える候補（HTML のタグなど）は出さない */
export function findingRefCompletion(
  loadOptions: () => Promise<FindingOption[]>,
  excludeId: number | undefined,
  hasLoadedOptions?: () => boolean,
): Extension {
  return [
    autocompletion({
      override: [findingRefCompletionSource(loadOptions, excludeId, hasLoadedOptions)],
      icons: false,
    }),
    hoverSelectsCompletion,
    refLoadFailureField,
    EditorState.phrases.of({ Completions: "Findingの候補" }),
  ];
}

/**
 * ツールバーの「Findingへの参照を挿入」。選択した文字は消さずに検索語にし、前に `[[` を置いて候補を開く。
 * 改行や角括弧を含む選択は検索語にできないので、選択の後ろに `[[` を置く。! や \ の直後では空白を挟む。
 * コードの中には挿入せず、その理由を知らせる。候補で置き換えられるのは 1 か所なので、複数の選択はメインの選択だけにする。
 * 日本語入力中は `[` が「「」になるので、この操作で参照を挿入できるようにする
 */
export function insertFindingRef(view: EditorView): void {
  const { state } = view;
  const range = state.selection.main;
  const at = REF_QUERY.test(state.sliceDoc(range.from, range.to)) ? range.from : range.to;
  view.focus();
  // ! や \ の直後では、空白を挟んで画像やエスケープにしない
  const insert = isRefBlocked(state, at) ? " [[" : "[[";
  // 挿入した後で調べる。閉じのフェンスの後ろなど、コードの終わりに置くとコードの中に入る
  const inserted = state.update({ changes: { from: at, insert } }).state;
  if (isInCode(inserted, at + insert.length - 2)) {
    toast.info(IN_CODE);
    return;
  }
  view.dispatch({
    changes: { from: at, insert },
    selection: EditorSelection.cursor(range.to + insert.length),
    scrollIntoView: true,
    userEvent: "input",
  });
  startCompletion(view);
}

const IN_CODE = "コードの中には参照を挿入できません";

/** 参照の色と候補の一覧。色はトークンだけを使い、ライトとダークの両方で読める組み合わせにする */
export const findingRefTheme = EditorView.theme({
  ".cm-finding-ref, .cm-finding-ref *": { color: "var(--color-link)" },
  ".cm-finding-ref-background": {
    backgroundColor: "var(--color-surface-sunken)",
    borderRadius: "var(--radius-sm)",
  },
  ".cm-finding-ref-icon": {
    display: "inline-block",
    verticalAlign: "-2px",
    marginInline: "1px 2px",
  },
  ".cm-tooltip.cm-tooltip-autocomplete": {
    border: "1px solid var(--color-border-strong)",
    backgroundColor: "var(--color-surface-raised)",
    boxShadow: "var(--shadow-lg)",
  },
  // 一覧の項目はコンボボックスの項目（itemClass）と同じ寸法にし、一致した文字に下線を引かない（下線はリンクを表す）
  ".cm-tooltip.cm-tooltip-autocomplete > ul": {
    fontFamily: "inherit",
    maxHeight: "16rem",
    padding: "4px",
  },
  ".cm-tooltip.cm-tooltip-autocomplete > ul > li": {
    display: "flex",
    alignItems: "baseline",
    padding: "6px 8px",
    lineHeight: "1.25rem",
    color: "var(--color-text-primary)",
  },
  // 長いタイトルはタイトルだけを省略し、同じタイトルを見分ける補足（未検出・#ID）を残す
  ".cm-completionLabel": {
    minWidth: 0,
    overflow: "hidden",
    textOverflow: "ellipsis",
  },
  ".cm-completionMatchedText": { textDecoration: "none" },
  ".cm-tooltip.cm-tooltip-autocomplete > ul > li[aria-selected]": {
    backgroundColor: "var(--color-surface-hover)",
    color: "var(--color-text-primary)",
    boxShadow: "inset 2px 0 0 var(--color-accent-strong)",
  },
  ".cm-completionDetail": {
    flexShrink: 0,
    marginInlineStart: "8px",
    fontStyle: "normal",
    color: "var(--color-text-secondary)",
  },
  // ダークの surface-hover の上では text-secondary が 4.5:1 に届かない
  ".cm-tooltip.cm-tooltip-autocomplete > ul > li[aria-selected] .cm-completionDetail": {
    color: "var(--color-text-primary)",
  },
});
