import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import { languages } from "@codemirror/language-data";
import { diagnosticCount, forceLinting, openLintPanel } from "@codemirror/lint";
import { Prec, type StateCommand } from "@codemirror/state";
import { EditorView, keymap } from "@codemirror/view";
import CodeMirror, { type BasicSetupOptions, ExternalChange } from "@uiw/react-codemirror";
import { Columns2, LoaderCircle, TriangleAlert } from "lucide-react";
import type React from "react";
import {
  useContext,
  useDeferredValue,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { uploadAttachmentApi } from "../../api/attachments";
import { useTheme } from "../../hooks/use-theme";
import type { MarkdownRender } from "../../utils/markdown";
import { ActionIcons } from "../action-icons";
import { FormDisabledContext } from "../disabled-fieldset";
import { FindingRefScopeContext } from "../finding-content/finding-ref-scope";
import { MarkdownViewer } from "../markdown-viewer";
import { SegmentedControl, type SegmentedOption } from "../segmented-control";
import { toast } from "../toast";
import { EditorToolbar, FORMAT_KEYBINDINGS } from "./editor-toolbar";
import {
  findingRefCompletion,
  findingRefHighlight,
  findingRefTheme,
  insertFindingRef,
} from "./finding-ref-extension";
import { ImageCropDialog } from "./image-crop-dialog";
import {
  extractImageFiles,
  imageUploadTracking,
  insertImageUploads,
  isRichTextPaste,
} from "./image-upload";
import { markdownLinter } from "./lint";
import { MarkdownHelp } from "./markdown-help";

export interface MarkdownEditorProps {
  value: string;
  onChange: (value: string) => void;
  onBlur?: () => void;
  /** 見出しとなる要素の id。エディタの accessible name になる */
  labelId: string;
  placeholder?: string;
  /** 空のときの高さ（行数）。内容に合わせて 70vh まで伸びる */
  minRows?: number;
  /** 画像アップロードの開始・終了を通知する（保存ボタンの抑止に使う） */
  onUploadingChange?: (uploading: boolean) => void;
  /** プレビューの描画方法。保存後の表示（再現手順など）と揃えるときに渡す */
  render?: MarkdownRender;
  /** 入力の誤りを示す要素の id。渡すとエディタを不正な入力として読み上げ、その文に関連付ける */
  errorId?: string;
  /** react-hook-form が入力の誤りのある欄へフォーカスを移すときに使う */
  ref?: React.Ref<{ focus: () => void }>;
}

type ViewMode = "write" | "preview" | "split";

const VIEW_MODES: readonly SegmentedOption<ViewMode>[] = [
  { value: "write", label: "編集", icon: ActionIcons.edit },
  { value: "preview", label: "プレビュー", icon: ActionIcons.preview },
  { value: "split", label: "分割", icon: Columns2 },
];

// 描画のたびに新しいオブジェクトを渡すと、@uiw/react-codemirror が毎回設定を作り直す
const BASIC_SETUP: BasicSetupOptions = {
  lineNumbers: false,
  foldGutter: false,
  highlightActiveLine: false,
  highlightActiveLineGutter: false,
  autocompletion: false,
  searchKeymap: false,
};

const editorTheme = EditorView.theme({
  "&": { fontSize: "0.875rem", backgroundColor: "transparent" },
  "&.cm-focused": { outline: "none" },
  // 行の高さをプレビュー（leading-relaxed）と同じにする
  ".cm-scroller": { lineHeight: "var(--leading-relaxed)" },
  ".cm-content": {
    fontFamily: "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace",
    padding: "8px 0",
  },
  ".cm-line": { padding: "0 12px" },
  // 通常の入力欄の placeholder と同じ色
  ".cm-placeholder": { color: "var(--color-text-secondary)" },
  ".cm-gutters": { backgroundColor: "transparent" },
});

/** 外部から来た value に文書を揃える。onChange へは返さない */
function syncDocument(view: EditorView, value: string) {
  if (view.state.doc.toString() === value) return;
  view.dispatch({
    changes: { from: 0, to: view.state.doc.length, insert: value },
    annotations: ExternalChange.of(true),
  });
}

export const MarkdownEditor: React.FC<MarkdownEditorProps> = ({
  value,
  onChange,
  onBlur,
  labelId,
  placeholder,
  minRows = 4,
  onUploadingChange,
  render,
  errorId,
  ref,
}) => {
  const theme = useTheme();
  const viewRef = useRef<EditorView | null>(null);
  const [mode, setMode] = useState<ViewMode>("split");
  const formDisabled = useContext(FormDisabledContext);
  const findingRefScope = useContext(FindingRefScopeContext);
  const [cropTarget, setCropTarget] = useState<File | null>(null);
  const [pendingUploads, setPendingUploads] = useState(0);
  const [issueCount, setIssueCount] = useState(0);
  const previewValue = useDeferredValue(value);
  // @uiw/react-codemirror に value を渡すと、入力直後の描画で届いた value を保留し、200ms 後に
  // 文書をその値へ戻す。その間に別の編集（2枚目の画像のアップロード完了など）があると古い内容に戻る。
  // そこでライブラリには初期値だけを渡し、外部からの変更（テンプレート適用・下書き復元）はここで反映する。
  // layout effect は描画と同じコミット内で走るので、value と文書の間に別の編集が割り込まない
  // （親が value を transition や遅延で渡すと、その間に別の編集が割り込み、入力が巻き戻る）
  const [initialValue] = useState(value);
  const latestValue = useRef(value);
  latestValue.current = value;
  const [view, setView] = useState<EditorView | null>(null);
  useLayoutEffect(() => {
    if (viewRef.current) syncDocument(viewRef.current, value);
  }, [value]);
  // ビューは初回の描画より後に作られるので、それまでの value の変更をここで反映する。
  // ライブラリが作成時に初期値へ揃える処理（子の passive effect）より後に走らせる
  useEffect(() => {
    if (view) syncDocument(view, latestValue.current);
  }, [view]);

  const isUploading = pendingUploads > 0;
  const reportedUploading = useRef(false);
  useEffect(() => {
    if (reportedUploading.current === isUploading) return;
    reportedUploading.current = isUploading;
    onUploadingChange?.(isUploading);
  }, [isUploading, onUploadingChange]);
  const latestOnUploadingChange = useRef(onUploadingChange);
  latestOnUploadingChange.current = onUploadingChange;
  useEffect(
    () => () => {
      // アップロード中に外されても、フォーム側の「アップロード中」が残らないようにする
      if (reportedUploading.current) latestOnUploadingChange.current?.(false);
    },
    [],
  );

  const startUploads = async (files: File[], pos?: number, caption?: string) => {
    const view = viewRef.current;
    if (!view || files.length === 0) return;
    setPendingUploads((n) => n + 1);
    try {
      await insertImageUploads(
        view,
        files,
        pos ?? view.state.selection.main.head,
        {
          upload: async (file) => (await uploadAttachmentApi(file)).url,
          onError: (message) => toast.error(message),
        },
        caption,
      );
    } finally {
      setPendingUploads((n) => n - 1);
    }
  };

  // CodeMirror の拡張は一度だけ作るので、最新の処理は ref 経由で呼ぶ
  const dropHandlers = useRef({ startUploads, setCropTarget });
  dropHandlers.current = { startUploads, setCropTarget };
  const latestFindingRefScope = useRef(findingRefScope);
  latestFindingRefScope.current = findingRefScope;
  // 参照の目印と候補は Finding の画面（同じドメインの Finding がある）だけで出す
  const refsEnabled = findingRefScope !== null;
  const excludeFindingId = findingRefScope?.excludeId;

  const extensions = useMemo(
    () => [
      markdown({ base: markdownLanguage, codeLanguages: languages }),
      EditorView.lineWrapping,
      EditorView.contentAttributes.of({
        "aria-labelledby": labelId,
        ...(errorId && { "aria-invalid": "true", "aria-describedby": errorId }),
      }),
      // Mod-i などは CodeMirror 既定のキー割り当てより優先する
      Prec.high(keymap.of(FORMAT_KEYBINDINGS)),
      EditorView.domEventHandlers({
        paste(event) {
          const files = extractImageFiles(event.clipboardData);
          // Excel などは文章と一緒に表の画像も載せるので、そのときは文章の貼り付けを優先する
          if (files.length === 0 || isRichTextPaste(event.clipboardData)) return false;
          event.preventDefault();
          // スクリーンショット1枚の貼り付けは、必要な範囲だけ切り抜けるようにする。
          // SVG は切り抜くと PNG に変わるのでそのまま挿入する
          if (files.length === 1 && files[0].type !== "image/svg+xml") {
            dropHandlers.current.setCropTarget(files[0]);
          } else void dropHandlers.current.startUploads(files);
          return true;
        },
        drop(event, view) {
          const files = extractImageFiles(event.dataTransfer);
          if (files.length === 0) return false;
          event.preventDefault();
          const pos = view.posAtCoords({ x: event.clientX, y: event.clientY }) ?? undefined;
          void dropHandlers.current.startUploads(files, pos);
          return true;
        },
      }),
      imageUploadTracking,
      // 参照はリンクにする画面（FindingRefScope）だけで示す。プレビューが文字のままの画面では目印を付けない
      ...(refsEnabled
        ? [
            findingRefHighlight,
            findingRefCompletion(
              () => latestFindingRefScope.current?.loadOptions() ?? Promise.resolve([]),
              excludeFindingId,
              () => latestFindingRefScope.current?.hasLoadedOptions() ?? false,
            ),
          ]
        : []),
      markdownLinter,
      // 件数は linter の結果をそのまま使う（同じ検査を描画のたびに繰り返さない）
      EditorView.updateListener.of((update) => setIssueCount(diagnosticCount(update.state))),
      // 枠の背景はフィールドと揃えるので、oneDark の背景色より優先させる
      Prec.highest(editorTheme),
      // 候補の一覧の色も oneDark より優先させる
      Prec.highest(findingRefTheme),
    ],
    [labelId, errorId, refsEnabled, excludeFindingId],
  );

  const runCommand = (command: StateCommand) => {
    const view = viewRef.current;
    if (!view) return;
    command(view);
    view.focus();
  };

  // プレビュー中はエディタが非表示なので、編集表示に戻してから操作する
  const withEditorShown = (action: (view: EditorView) => void) => {
    const run = () => {
      if (viewRef.current) action(viewRef.current);
    };
    if (mode === "preview") {
      setMode("write");
      requestAnimationFrame(run);
    } else {
      run();
    }
  };

  const openIssues = () =>
    withEditorShown((view) => {
      forceLinting(view);
      openLintPanel(view);
    });

  useImperativeHandle(ref, () => ({ focus: () => withEditorShown((view) => view.focus()) }));

  const showEditor = mode !== "preview";
  const showPreview = mode !== "write";

  return (
    <fieldset
      aria-labelledby={labelId}
      className="@container rounded-sm border border-border-input bg-surface-raised/80 shadow-xs text-text-primary focus-within:border-focus focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-focus"
    >
      <div className="flex flex-wrap items-center justify-between gap-1 border-b border-border bg-surface-sunken/60 px-1.5 py-1 rounded-t-sm">
        <EditorToolbar
          disabled={!showEditor}
          onCommand={runCommand}
          onPickImages={(files) => void startUploads(files)}
          onInsertFindingRef={
            refsEnabled
              ? () => {
                  if (viewRef.current) insertFindingRef(viewRef.current);
                }
              : undefined
          }
        />

        <div className="flex items-center gap-1">
          <MarkdownHelp />
          <SegmentedControl
            aria-label="表示"
            size="sm"
            value={mode}
            onChange={setMode}
            options={VIEW_MODES}
          />
        </div>
      </div>

      <div className={mode === "split" ? "grid grid-cols-1 @3xl:grid-cols-2" : ""}>
        <div className={showEditor ? "min-w-0" : "hidden"}>
          <CodeMirror
            value={initialValue}
            onChange={onChange}
            onBlur={onBlur}
            // 囲んだフォームが保存中などで入力不可のとき。fieldset の disabled は編集領域に効かない
            editable={!formDisabled}
            readOnly={formDisabled}
            onCreateEditor={(view) => {
              viewRef.current = view;
              setView(view);
            }}
            extensions={extensions}
            placeholder={placeholder}
            minHeight={`${minRows * 1.5 + 1}rem`}
            maxHeight="70vh"
            basicSetup={BASIC_SETUP}
            theme={theme}
          />
        </div>
        {showPreview && (
          <section
            aria-label="プレビュー表示"
            className={`min-w-0 overflow-auto px-3 py-2 max-h-[70vh] ${
              mode === "split" ? "border-t @3xl:border-t-0 @3xl:border-l border-border" : ""
            }`}
            style={{ minHeight: `${minRows * 1.5 + 1}rem` }}
          >
            {previewValue.trim() ? (
              <MarkdownViewer content={previewValue} render={render} />
            ) : (
              <p className="text-sm text-text-secondary">プレビューする内容がありません。</p>
            )}
          </section>
        )}
      </div>

      <div className="flex items-center justify-end gap-3 border-t border-border px-3 py-1 text-xs text-text-secondary">
        {isUploading && (
          <span role="status" className="inline-flex items-center gap-1 text-info-text">
            <LoaderCircle className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
            画像をアップロード中…
          </span>
        )}
        {issueCount > 0 && (
          <button
            type="button"
            onClick={openIssues}
            className="inline-flex items-center gap-1 rounded-sm px-1 text-warning-text cursor-pointer hover:bg-surface-hover focus-visible:outline-2 focus-visible:outline-warning"
          >
            <TriangleAlert className="w-3.5 h-3.5" aria-hidden="true" />
            確認事項 {issueCount} 件
          </button>
        )}
        <span>{value.length} 文字</span>
      </div>

      {cropTarget && (
        <ImageCropDialog
          file={cropTarget}
          returnFocusTo={() => viewRef.current?.contentDOM}
          onResolve={(result) => {
            setCropTarget(null);
            if (result) void startUploads([result.file], undefined, result.caption);
          }}
        />
      )}
    </fieldset>
  );
};
