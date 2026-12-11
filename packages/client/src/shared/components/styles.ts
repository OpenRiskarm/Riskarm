/** フォーカスの枠。部品から 2px 離した 2px の線にする */
export const focusRingClass =
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus";

/** 内側に描くフォーカスの枠。間隔を詰めて並べた部品で、枠が隣の部品に重ならないようにする */
export const insetFocusRingClass =
  "focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus";

/**
 * 入力欄の枠と背景。状態（フォーカス・無効・エラー）の見た目は使う側の変種で付ける。
 * トランジションは色と影だけに付け、大きさの変化には付けない
 */
const fieldSurfaceClass =
  "bg-surface-raised/80 backdrop-blur-xs border border-border-input rounded-sm shadow-xs text-text-primary transition-[color,background-color,border-color,box-shadow] duration-normal";

// 入力欄は field.tsx の部品を使う。高さは 1 行の欄だけに付ける（fieldHeightClass）。
// aria-disabled はフォーカスを残したまま押せなくした欄（ComboboxField）で、disabled と同じ見た目にする
export const fieldClass = `block w-full px-3 py-2 text-sm ${fieldSurfaceClass} placeholder:text-text-secondary ${focusRingClass} focus:border-focus disabled:bg-surface-raised/50 disabled:border-border/50 disabled:text-text-muted disabled:placeholder:text-text-muted disabled:cursor-not-allowed disabled:shadow-none aria-disabled:bg-surface-raised/50 aria-disabled:border-border/50 aria-disabled:text-text-muted aria-disabled:cursor-not-allowed aria-disabled:shadow-none aria-invalid:border-danger`;
export const fieldHeightClass = "h-9";

/** 中の部品（ブロックと一覧を開くボタン）を囲む入力欄の枠。状態は中の部品から受け取る */
export const fieldFrameClass = `${fieldSurfaceClass} focus-within:border-focus focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-focus has-disabled:bg-surface-raised/50 has-disabled:border-border/50 has-disabled:text-text-muted has-disabled:cursor-not-allowed has-disabled:shadow-none has-aria-invalid:border-danger`;

const compactFieldSurfaceClass =
  "border rounded-sm px-2 bg-surface-raised text-text-primary placeholder:text-text-secondary border-border-input disabled:opacity-50 aria-disabled:opacity-50 aria-disabled:cursor-not-allowed aria-invalid:border-danger";

/** 見出しの横や表のツールバー・セルに置く小さな入力欄。フォーカスの枠は置く場所に合わせて付ける */
export const compactFieldBaseClass = `h-8 text-sm ${compactFieldSurfaceClass}`;
export const compactFieldClass = `${compactFieldBaseClass} ${focusRingClass}`;

/** 表の見出しの下の検索欄。見出しの行を低く保つため、ツールバーの欄より 1 段小さくする */
export const filterFieldBaseClass = `h-7 text-xs ${compactFieldSurfaceClass}`;

/** ラベルの文字。横に部品を並べるときは、並べた行に mb-2 を付ける */
export const labelTextClass = "block text-sm font-medium text-text-primary";
export const labelClass = `${labelTextClass} mb-2`;

/** ページの中の節の見出し */
export const sectionTitleClass = "text-base font-semibold text-text-primary";

/** リンクの文字。色で本文と分け、下線はホバーのときだけ出す */
export const linkClass = `text-link hover:text-link-hover hover:underline ${focusRingClass}`;

/** 項目名と値を2列に並べる dl。長いユーザー名や選択欄で情報欄の幅を超えないよう、値の列を縮められるようにする */
export const metaListClass =
  "grid grid-cols-[auto_minmax(0,1fr)] items-center gap-x-4 gap-y-2 text-sm [&_dd]:min-w-0 [&_dd]:wrap-break-word";
export const metaTermClass = "text-text-secondary";

export const warningBoxClass = "border-l-2 border-warning bg-warning-surface px-4 py-3";

export const errorBoxClass =
  "border-l-2 border-danger bg-danger-surface px-4 py-3 text-danger-text";

// チェックボックスとラジオは同じ accent-strong にする（accent はホバーの面とのコントラスト比が 3:1 に満たない）
export const checkboxClass = `h-4 w-4 accent-accent-strong cursor-pointer ${focusRingClass}`;

export const radioClass = `size-4 accent-accent-strong cursor-pointer ${focusRingClass}`;

/** 欄の下のエラーの文。欄との間隔は置く側で付ける */
export const fieldErrorClass = "text-sm text-danger-text";

/** 欄の下の、保存は妨げない注意の文。先頭に TriangleAlert を置く。欄との間隔は置く側で付ける */
export const fieldWarningClass = "flex items-center gap-1 text-sm text-warning-text";

/**
 * 画面に収める一覧（data-fill-screen を付けた DataTable やマトリクス、index.css）で、main から表までの間に置く要素。
 * 見出しなどの下の残りの高さを表に渡す。一覧でない画面では、ふつうの縦の並びと同じに見える
 */
export const fillColumnClass = "flex min-h-0 flex-col";

/** 詳細・編集の画面で、主な内容（可変幅）の右に補助の情報欄（20rem）を並べる */
export const mainWithAsideClass = "grid grid-cols-[minmax(0,1fr)_20rem] items-start gap-8";
/**
 * mainWithAsideClass の右の列を折りたたんだ形。右の列は縦の帯（開閉ボタン 36px・左の余白 24px・罫線 1px）の幅。
 * 開いた形との間で列の幅を遷移できるよう、auto ではなく長さで書く
 */
export const mainWithCollapsedAsideClass =
  "grid grid-cols-[minmax(0,1fr)_calc(2.25rem+1.5rem+1px)] items-start gap-8";
/** mainWithAsideClass の右の情報欄。スクロールしても画面の上に残す。項目の間隔は置く側で付ける */
export const asideColumnClass = "sticky top-6 flex min-w-0 flex-col border-l border-border pl-6";
/** 画面の高さに収めて独立してスクロールする asideColumnClass。長い右の列を、左を読みながら最後まで見られる */
export const scrollingAsideColumnClass = `${asideColumnClass} gap-6 max-h-[calc(100dvh-3rem)] overflow-y-auto pr-1 pb-1`;
/** asideColumnClass を縦の帯に折りたたんだ形。罫線は列の高さに伸ばし、画面の上に残すのは帯の中身 */
export const collapsedAsideColumnClass =
  "flex min-w-0 flex-col self-stretch border-l border-border pl-6";

/**
 * メニュー・Popover・コンボボックスの一覧の枠。角丸を付けず、強い枠線と影で背景と分ける。
 * 文字の色は body から継ぐので、変えるときは使う側で付ける
 */
export const popoverPanelClass = "border border-border-strong bg-surface-raised shadow-lg";

/** 属性などの名前の小さなブロック。余白は使う側で付ける */
export const chipClass =
  "inline-flex items-center rounded-sm border border-border text-xs whitespace-nowrap text-text-secondary";

// 高さは外枠に持たせ、項目は枠の内側いっぱいに伸ばす。項目に高さを持たせると、
// 枠線の分だけ外枠からはみ出し、下端の選択中の帯が overflow-hidden で切れる
const SEGMENTED_CONTROL_SIZE_CLASSES = {
  sm: { root: "h-7", item: "px-2 text-xs" },
  md: { root: "h-8", item: "px-3 text-sm" },
};

/** SegmentedControl の外枠と項目の幅と高さを決める class。読み込み中のスケルトンを同じ大きさにするときにも使う */
export const segmentedControlBoxClasses = (size: "sm" | "md") => ({
  root: `inline-flex border ${SEGMENTED_CONTROL_SIZE_CLASSES[size].root}`,
  item: `inline-flex min-w-0 items-center gap-1.5 border-l first:border-l-0 ${SEGMENTED_CONTROL_SIZE_CLASSES[size].item}`,
  checkedItem: "font-medium",
});
