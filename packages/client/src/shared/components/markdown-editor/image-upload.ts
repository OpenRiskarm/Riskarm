import { StateEffect, StateField } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";
import { validateAttachmentFile } from "@riskarm/shared";
import { captionAltText, imageAlt, uploadFailureMessage } from "./image-file";

/** エディタに残っていると lint で警告する（保存されると壊れた画像になるため） */
export const UPLOADING_PLACEHOLDER_PATTERN = /!\[アップロード中\(\d+\): [^\]\n]*\]\(\)/g;

let sequence = 0;

function uploadingPlaceholder(id: number, file: File): string {
  return `![アップロード中(${id}): ${imageAlt(file.name)}]()`;
}

export function extractImageFiles(data: DataTransfer | null): File[] {
  return Array.from(data?.files ?? []).filter((file) => file.type.startsWith("image/"));
}

/**
 * 貼り付けた内容が文章（表・段落）なら true。Excel や Word は文章と一緒に画像も載せるが、
 * その場合は文章として貼り付けたい。ブラウザの「画像をコピー」は <img> だけの HTML と URL の文字、
 * Finder のコピーはファイル名の文字だけを伴うので、HTML に文字があるかで区別する。
 */
export function isRichTextPaste(data: DataTransfer | null): boolean {
  if (!data || !Array.from(data.types ?? []).includes("text/html")) return false;
  const html = data.getData("text/html");
  const text = new DOMParser().parseFromString(html, "text/html").body.textContent ?? "";
  return text.trim() !== "";
}

export interface ImageUploadHandlers {
  /** アップロードして Markdown に埋め込む URL を返す */
  upload: (file: File) => Promise<string>;
  onError: (message: string) => void;
}

interface Range {
  from: number;
  to: number;
}

const trackBatch = StateEffect.define<{ id: number } & Range>();
const untrackBatch = StateEffect.define<number>();

/**
 * 挿入したひとまとまり（前後の改行を含む）の範囲を、以降の編集に追従させて覚えておく。
 * 失敗時に、挿入した改行だけを正確に取り除くために使う。
 * エディタの拡張に常に含めること（appendConfig で追加すると、再構成されたときに消える）。
 */
export const imageUploadTracking = StateField.define<Map<number, Range>>({
  create: () => new Map(),
  update(ranges, tr) {
    if (!tr.docChanged && tr.effects.length === 0) return ranges;
    const next = new Map<number, Range>();
    for (const [id, { from, to }] of ranges) {
      // 範囲の外側（直前・直後）に書かれた文字は範囲に含めない
      const mappedFrom = tr.changes.mapPos(from, 1);
      // 範囲が空になった後に同じ位置へ挿入されても、始点が終点を越えないようにする
      next.set(id, { from: mappedFrom, to: Math.max(mappedFrom, tr.changes.mapPos(to, -1)) });
    }
    for (const effect of tr.effects) {
      if (effect.is(trackBatch)) next.set(effect.value.id, effect.value);
      if (effect.is(untrackBatch)) next.delete(effect.value);
    }
    return next;
  },
});

/** 失敗したプレースホルダを取り除く変更を決める */
function removalFor(
  doc: string,
  placeholder: Range,
  batch: Range | undefined,
  batchIsEmptyAfter: boolean,
): Range {
  if (batch && batchIsEmptyAfter) return batch;
  const lineStart = placeholder.from === 0 || doc[placeholder.from - 1] === "\n";
  const lineEnd = placeholder.to === doc.length || doc[placeholder.to] === "\n";
  const inBatch = (pos: number) => batch !== undefined && pos >= batch.from && pos < batch.to;
  // 行を丸ごと占めているときだけ、挿入時に追加した区切りの改行も一緒に消す
  if (lineStart && lineEnd) {
    if (doc[placeholder.to] === "\n" && inBatch(placeholder.to)) {
      return { from: placeholder.from, to: placeholder.to + 1 };
    }
    if (doc[placeholder.from - 1] === "\n" && inBatch(placeholder.from - 1)) {
      return { from: placeholder.from - 1, to: placeholder.to };
    }
  }
  return placeholder;
}

/**
 * 画像を `pos` に挿入する。アップロード完了まではプレースホルダを置き、
 * 完了後に `![caption](url)` へ置き換える。caption はレポートで画像の下に表示し、空なら表示しない。
 * 途中で文書が編集されても置き換え位置はずれない。すべて失敗したときは挿入前の文面に戻す。
 */
export async function insertImageUploads(
  view: EditorView,
  files: File[],
  pos: number,
  { upload, onError }: ImageUploadHandlers,
  caption = "",
): Promise<void> {
  const valid = files.filter((file) => {
    const reason = validateAttachmentFile(file);
    if (reason) onError(`${file.name}: ${reason}`);
    return !reason;
  });
  if (valid.length === 0) return;
  const alt = captionAltText(caption);

  const batchId = ++sequence;
  const jobs = valid.map((file) => ({ file, placeholder: uploadingPlaceholder(++sequence, file) }));
  const line = view.state.doc.lineAt(pos);
  const lead = pos === line.from ? "" : "\n";
  const trail = pos === line.to ? "" : "\n";
  const insert = `${lead}${jobs.map((job) => job.placeholder).join("\n")}${trail}`;
  view.dispatch({
    changes: { from: pos, insert },
    selection: { anchor: pos + insert.length },
    effects: trackBatch.of({ id: batchId, from: pos, to: pos + insert.length }),
    scrollIntoView: true,
    userEvent: "input",
  });

  let remaining = jobs.length;
  let succeeded = 0;

  const settle = (placeholder: string, markdown: string | null) => {
    remaining--;
    if (markdown !== null) succeeded++;
    // ユーザーが消していたり、エディタが閉じられていたりしたら何もしない
    if (!view.dom.isConnected) return;
    const doc = view.state.doc.toString();
    const from = doc.indexOf(placeholder);
    const untrack = remaining === 0 ? untrackBatch.of(batchId) : [];
    if (from < 0) {
      view.dispatch({ effects: untrack });
      return;
    }
    const target = { from, to: from + placeholder.length };
    let change: Range & { insert: string };
    if (markdown !== null) {
      change = { ...target, insert: markdown };
    } else {
      // 範囲が分からない（拡張が無い・プレースホルダが範囲の外へ動かされた）ときは
      // プレースホルダだけを消す控えめな後始末にする
      const tracked = view.state.field(imageUploadTracking, false)?.get(batchId);
      const batch =
        tracked && tracked.from <= target.from && target.to <= tracked.to ? tracked : undefined;
      const onlyNewlinesLeft =
        batch !== undefined &&
        remaining === 0 &&
        succeeded === 0 &&
        /^\n*$/.test(doc.slice(batch.from, target.from) + doc.slice(target.to, batch.to));
      change = { ...removalFor(doc, target, batch, onlyNewlinesLeft), insert: "" };
    }
    view.dispatch({ changes: change, effects: untrack, userEvent: "input" });
  };

  await Promise.all(
    jobs.map(async ({ file, placeholder }) => {
      let url: string;
      try {
        url = await upload(file);
      } catch (error) {
        settle(placeholder, null);
        onError(uploadFailureMessage(file, error));
        return;
      }
      settle(placeholder, `![${alt}](${url})`);
    }),
  );
}
