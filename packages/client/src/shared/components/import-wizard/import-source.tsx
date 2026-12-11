import { formatFileSize } from "@riskarm/shared";
import type React from "react";
import { useId, useState } from "react";
import { ActionIcons } from "../action-icons";
import { Button, IconButton } from "../button";
import { SelectField, TextAreaField } from "../field";
import { FileDropZone } from "../file-drop-zone";
import { errorBoxClass } from "../styles";
import type { ImportFormat } from "./types";

export interface ImportSourceValue {
  text: string;
  /** ファイルから読んだときのファイル名。貼り付けなら null */
  fileName: string | null;
  /** ユーザーが選んだ形式。null は自動判定 */
  formatId: string | null;
}

interface ImportSourceProps<TDraft> {
  formats: readonly ImportFormat<TDraft>[];
  value: ImportSourceValue;
  onChange: (value: ImportSourceValue) => void;
  onLoad: (format: ImportFormat<TDraft>, text: string) => void;
  loading: boolean;
  error: string | null;
}

const AUTO = "";

const formatSize = (text: string) => formatFileSize(new Blob([text]).size);

/** インポートの最初の手順。ファイル（選択・ドラッグ＆ドロップ）か貼り付けで内容を受け取り、形式を決める */
export function ImportSource<TDraft>({
  formats,
  value,
  onChange,
  onLoad,
  loading,
  error,
}: ImportSourceProps<TDraft>): React.ReactElement {
  const [readError, setReadError] = useState<string | null>(null);
  const errorId = useId();

  // 入力を変えたら、前のファイルの読み込み失敗は消す
  const change = (next: ImportSourceValue) => {
    setReadError(null);
    onChange(next);
  };

  const detected = value.text.trim()
    ? formats.find((format) => format.detect(value.text))
    : undefined;
  const format = value.formatId === null ? detected : formats.find((f) => f.id === value.formatId);
  const accept = [...new Set(formats.flatMap((f) => f.accept.split(",")))].join(",");

  const readFile = (file: File) => {
    setReadError(null);
    file.text().then(
      (text) => {
        const next = { ...value, text, fileName: file.name };
        onChange(next);
        // 形式が決まればそのまま読み込む（手順を1つ減らす）
        const nextFormat =
          value.formatId === null
            ? formats.find((f) => f.detect(text))
            : formats.find((f) => f.id === value.formatId);
        if (nextFormat) onLoad(nextFormat, text);
      },
      (cause: unknown) => {
        console.error("インポートするファイルの読み込みに失敗しました", file.name, cause);
        setReadError(
          `「${file.name}」を読み込めませんでした。ファイルを確認して選び直してください`,
        );
      },
    );
  };

  const blockedReason = !value.text.trim()
    ? "ファイルを選ぶか、内容を貼り付けてください"
    : !format
      ? "形式を判定できません。形式を選んでください"
      : undefined;

  const shownError = error ?? readError;

  return (
    <div className="flex flex-col gap-4">
      <SelectField
        label="形式"
        className="w-80"
        value={value.formatId ?? AUTO}
        onChange={(e) => change({ ...value, formatId: e.target.value || null })}
      >
        <option value={AUTO}>{`自動判定${detected ? `（${detected.label}）` : ""}`}</option>
        {formats.map((f) => (
          <option key={f.id} value={f.id}>
            {f.label}
          </option>
        ))}
      </SelectField>

      <FileDropZone accept={accept} onFiles={([file]) => readFile(file)} />

      {value.fileName !== null ? (
        <div className="flex items-center gap-2 text-sm text-text-primary">
          <span className="font-medium">{value.fileName}</span>
          <span className="text-text-secondary tabular-nums">{formatSize(value.text)}</span>
          <IconButton
            icon={ActionIcons.close}
            label="ファイルの選択を解除"
            onClick={() => change({ ...value, text: "", fileName: null })}
          />
        </div>
      ) : (
        <TextAreaField
          label="貼り付け"
          rows={10}
          value={value.text}
          onChange={(e) => change({ ...value, text: e.target.value })}
          inputClassName="font-mono text-xs"
          aria-describedby={shownError ? errorId : undefined}
        />
      )}

      {shownError && (
        <p id={errorId} role="alert" className={`${errorBoxClass} text-sm`}>
          {shownError}
        </p>
      )}

      <Button
        variant="primary"
        icon={ActionIcons.import}
        className="self-end"
        pending={loading}
        disabledReason={blockedReason}
        onClick={() => {
          if (format && !blockedReason) onLoad(format, value.text);
        }}
      >
        読み込む
      </Button>
    </div>
  );
}
