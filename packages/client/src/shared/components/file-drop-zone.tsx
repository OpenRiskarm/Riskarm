import { FileUp } from "lucide-react";
import type React from "react";
import { useRef, useState } from "react";
import { focusRingClass, linkClass } from "./styles";

interface FileDropZoneProps {
  /** ファイル選択の accept 属性 */
  accept?: string;
  multiple?: boolean;
  disabled?: boolean;
  onFiles: (files: File[]) => void;
}

/**
 * ドラッグ＆ドロップかクリックでファイルを選ぶ領域。
 * 止めるときは disabled 属性を使わない。フォーカスが外れ、ドロップが既定の動作（ファイルを開く）になるため
 */
export const FileDropZone: React.FC<FileDropZoneProps> = ({
  accept,
  multiple = false,
  disabled = false,
  onFiles,
}) => {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [isDragging, setIsDragging] = useState(false);
  const take = (files: FileList | null | undefined) => {
    const list = Array.from(files ?? []);
    const chosen = multiple ? list : list.slice(0, 1);
    if (chosen.length > 0) onFiles(chosen);
  };

  return (
    <>
      <input
        ref={fileInputRef}
        type="file"
        accept={accept}
        multiple={multiple}
        className="hidden"
        tabIndex={-1}
        aria-hidden="true"
        onChange={(e) => {
          take(e.target.files);
          e.target.value = "";
        }}
      />
      <button
        type="button"
        aria-disabled={disabled || undefined}
        onDragOver={(e) => {
          e.preventDefault();
          if (!disabled) setIsDragging(true);
        }}
        onDragLeave={() => setIsDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setIsDragging(false);
          if (!disabled) take(e.dataTransfer.files);
        }}
        onClick={() => {
          if (!disabled) fileInputRef.current?.click();
        }}
        className={`w-full border-2 border-dashed rounded-sm p-6 text-center cursor-pointer transition-colors duration-fast ${focusRingClass} aria-disabled:cursor-not-allowed aria-disabled:opacity-60 ${
          isDragging
            ? "border-text-secondary bg-surface-sunken"
            : "border-border hover:border-border-strong bg-surface-sunken/50"
        }`}
      >
        <FileUp className="size-8 text-text-secondary mx-auto mb-2" aria-hidden="true" />
        <span className="text-sm font-medium text-text-primary">
          ドラッグ＆ドロップ、または
          <span className={`${linkClass} ml-1`}>クリックして選択</span>
        </span>
      </button>
    </>
  );
};
