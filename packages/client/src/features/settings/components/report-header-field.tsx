import {
  ALLOWED_MIME_TYPES,
  parseHexColor,
  type ReportHeader,
  type UpdateSettingsInput,
  validateAttachmentFile,
} from "@riskarm/shared";
import { Upload } from "lucide-react";
import type React from "react";
import { useContext, useId, useRef, useState } from "react";
import {
  type Control,
  type UseFormSetValue,
  useController,
  useFormState,
  useWatch,
} from "react-hook-form";
import ReactCrop from "react-image-crop";
import "react-image-crop/dist/ReactCrop.css";
import { uploadAttachmentApi } from "../../../shared/api/attachments";
import { ActionIcons } from "../../../shared/components/action-icons";
import { Button } from "../../../shared/components/button";
import { FormDisabledContext } from "../../../shared/components/disabled-fieldset";
import { FieldLabel, TextField } from "../../../shared/components/field";
import { uploadFailureMessage } from "../../../shared/components/markdown-editor/image-file";
import { fieldErrorClass } from "../../../shared/components/styles";
import { toast } from "../../../shared/components/toast";
import { Tooltip } from "../../../shared/components/tooltip";
import {
  REPORT_HEADER_ASPECT,
  ReportHeaderBand,
} from "../../reports/components/report-header-band";
import {
  fitLogoInBand,
  keepLogoMinHeight,
  type LogoPlacement,
  limitLogoPlacement,
  logoCrop,
  logoPlacementRange,
} from "../report-header-logo";

const CROP_ARIA_LABELS = {
  cropArea: "ロゴの位置（矢印キーで移動）",
  nwDragHandle: "ロゴの左上",
  nDragHandle: "ロゴの上端",
  neDragHandle: "ロゴの右上",
  eDragHandle: "ロゴの右端",
  seDragHandle: "ロゴの右下",
  sDragHandle: "ロゴの下端",
  swDragHandle: "ロゴの左下",
  wDragHandle: "ロゴの左端",
};

const PLACEMENT_FIELDS = [
  ["x", "reportHeaderLogoX", "左（%）"],
  ["y", "reportHeaderLogoY", "上（%）"],
  ["height", "reportHeaderLogoHeight", "高さ（%）"],
] as const;

/** ドラッグで決まる位置は端数が長いので、0.1% まで表示する。数値欄で入れた値も同じ桁に丸める */
const roundForDisplay = (value: number) => Math.round(value * 10) / 10;

/** 幅や高さの属性が無い SVG は縦横比が 0 や NaN になる */
const aspectOf = (image: HTMLImageElement) => {
  const aspect = image.naturalWidth / image.naturalHeight;
  return Number.isFinite(aspect) && aspect > 0 ? aspect : 1;
};

/**
 * 報告書のヘッダーの帯。帯の実物の上でロゴをドラッグ・リサイズして置き、帯の色を選ぶ。
 * 値はフォームに書き込み、「設定を保存」で保存する
 */
export const ReportHeaderField: React.FC<{
  control: Control<UpdateSettingsInput>;
  setValue: UseFormSetValue<UpdateSettingsInput>;
  isUploading: boolean;
  onUploadingChange: (uploading: boolean) => void;
}> = ({ control, setValue, isUploading, onUploadingChange }) => {
  const header = useWatch({ control }) as ReportHeader;
  const { errors, defaultValues } = useFormState({ control });
  const headerError = errors.reportHeaderLogo?.message;
  // 帯の色の誤りは 2 つの欄で同じ文なので、色の行の下に 1 行で出し、誤りのある欄を枠の色で示す
  const colorError = (errors.reportHeaderColorStart ?? errors.reportHeaderColorEnd)?.message;
  const colorErrorId = useId();
  // 入力中の値が 16 進の色として解釈できない間は、色見本と帯に保存済みの色を示す
  const shownColor = (name: HeaderColorName) =>
    parseHexColor(header[name]) ?? parseHexColor(defaultValues?.[name] ?? "") ?? "#000000";
  const shownHeader = {
    ...header,
    reportHeaderColorStart: shownColor("reportHeaderColorStart"),
    reportHeaderColorEnd: shownColor("reportHeaderColorEnd"),
  };
  const formDisabled = useContext(FormDisabledContext);
  const [logoAspect, setLogoAspect] = useState<number | null>(null);
  const [logoLoadFailed, setLogoLoadFailed] = useState(false);
  // 帯に収める調整は、選び直したロゴと、読み込みの前に数値欄で位置を変えたロゴだけに行う。
  // 保存済みのロゴにも行うと、ReactCrop の丸めの誤差で位置が変わり、読み込んだだけで未保存の変更になる
  const fitNextLogo = useRef(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  // 数値欄で入力中の文字と、そのときフォームに書いた値。
  // 範囲に収めて値が変わったときと、保存や再取得などでフォームの値が変わったときは、文字の代わりに値を示す
  const [editingPlacement, setEditingPlacement] = useState<{
    key: keyof LogoPlacement;
    text: string;
    written: number;
  } | null>(null);
  const typedText = (key: keyof LogoPlacement) =>
    editingPlacement?.key === key && editingPlacement.written === placement[key]
      ? editingPlacement.text
      : undefined;

  const setPlacement = ({ x, y, height }: LogoPlacement) => {
    setValue("reportHeaderLogoX", x, { shouldDirty: true });
    setValue("reportHeaderLogoY", y, { shouldDirty: true });
    setValue("reportHeaderLogoHeight", height, { shouldDirty: true });
  };
  const placement: LogoPlacement = {
    x: header.reportHeaderLogoX,
    y: header.reportHeaderLogoY,
    height: header.reportHeaderLogoHeight,
  };
  const range = logoPlacementRange(placement, logoAspect);
  // 読み込み中（縦横比が分かる前）は入力でき、読み込んだときに帯へ収める
  const placementDisabledReason = !header.reportHeaderLogo
    ? "ロゴがありません"
    : logoLoadFailed
      ? "ロゴの画像を読み込めませんでした"
      : undefined;

  const setLogo = (url: string | null) => {
    setLogoAspect(null);
    setLogoLoadFailed(false);
    fitNextLogo.current = url !== null;
    setValue("reportHeaderLogo", url, { shouldDirty: true });
  };

  const upload = async (file: File) => {
    const reason = validateAttachmentFile(file);
    if (reason) {
      toast.error(`${file.name}: ${reason}`);
      return;
    }
    onUploadingChange(true);
    try {
      setLogo((await uploadAttachmentApi(file)).url);
    } catch (error) {
      toast.error(uploadFailureMessage(file, error));
    } finally {
      onUploadingChange(false);
    }
  };

  return (
    <>
      <div>
        <FieldLabel
          htmlFor="reportHeaderLogoFile"
          label="ロゴ"
          help={{
            label: "ロゴの配置",
            content:
              "ロゴをドラッグして動かし、四隅で大きさを変えます。SVG は width と height の属性が無いと縦横比が正しく出ません。",
          }}
        />
        <div className="flex flex-col gap-2">
          <div style={{ aspectRatio: REPORT_HEADER_ASPECT }}>
            <ReportHeaderBand header={shownHeader} className="size-full">
              {header.reportHeaderLogo && logoAspect !== null && (
                <ReactCrop
                  // 帯の全面に重ね、選択範囲の外を暗くしない。取っ手・フォーカスの色・枠の動きはこの帯だけで変える。
                  // ReactCrop の CSS は layer の外にあるので、変数は要素に置き、規則は important で上書きする。
                  // JS の文字列にすると \_ のエスケープが消え、Tailwind の任意値では _ が空白になるので、属性に直接書く
                  className="absolute! inset-0 block! [&_.ReactCrop\_\_child-wrapper]:size-full [&_.ReactCrop\_\_crop-mask]:hidden [--rc-drag-handle-size:--spacing(6)] [--rc-focus-color:var(--color-focus)] motion-reduce:[&_.ReactCrop\_\_crop-selection]:animate-none!"
                  crop={logoCrop(placement, logoAspect)}
                  aspect={logoAspect}
                  keepSelection
                  // 下限が 0 だと、取っ手を反対の角より先へ動かしたときに選択範囲が裏返る。
                  // 実際の下限は数値欄と同じ割合（%）で onChange で止める（minHeight は表示している帯の上の px）
                  minHeight={1}
                  disabled={formDisabled}
                  ariaLabels={CROP_ARIA_LABELS}
                  onChange={(_, crop) =>
                    setPlacement(keepLogoMinHeight(placement, crop, logoAspect))
                  }
                >
                  <div className="size-full" />
                </ReactCrop>
              )}
            </ReportHeaderBand>
          </div>
          {/* ロゴの縦横比を読む。帯の中の img は配置で大きさが変わるので別に読み込む */}
          {header.reportHeaderLogo && (
            <img
              key={header.reportHeaderLogo}
              src={header.reportHeaderLogo}
              alt=""
              hidden
              onLoad={(event) => {
                const aspect = aspectOf(event.currentTarget);
                setLogoAspect(aspect);
                setLogoLoadFailed(false);
                if (fitNextLogo.current) {
                  fitNextLogo.current = false;
                  setPlacement(fitLogoInBand(placement, aspect));
                }
              }}
              onError={() => {
                console.error("ロゴの画像を読み込めませんでした", header.reportHeaderLogo);
                setLogoAspect(null);
                setLogoLoadFailed(true);
                fitNextLogo.current = false;
              }}
            />
          )}
          {(logoLoadFailed || headerError) && (
            <p role="alert" className={fieldErrorClass}>
              {logoLoadFailed ? "ロゴの画像を読み込めませんでした" : headerError}
            </p>
          )}
          {/* ドラッグと同じフォームの値を書き換える。入力した文字を表示し、範囲に収めて変えた値はすぐ表示する */}
          <fieldset aria-label="ロゴの位置" className="flex gap-x-6">
            {PLACEMENT_FIELDS.map(([key, name, label]) => (
              // ロゴが無い・読み込めない間は、フォーカスを残して値を変えられなくし、理由をツールチップで示す。
              // Tooltip の ref とイベントは TextField から input に渡る
              <Tooltip
                key={name}
                content={placementDisabledReason}
                openOnPress={placementDisabledReason !== undefined}
              >
                <TextField
                  id={name}
                  label={label}
                  type="number"
                  inputMode="decimal"
                  aria-disabled={placementDisabledReason !== undefined || undefined}
                  readOnly={placementDisabledReason !== undefined}
                  // 支援技術にも実際の範囲を伝える。範囲は値の表示と同じ桁に丸め、表示した値が範囲の外に出ないようにする
                  min={roundForDisplay(range[key].min)}
                  max={roundForDisplay(range[key].max)}
                  step="any"
                  className="w-24"
                  value={typedText(key) ?? roundForDisplay(placement[key])}
                  error={errors[name]?.message}
                  onChange={(event) => {
                    const text = event.target.value;
                    const value = event.target.valueAsNumber;
                    // 空欄や「-」などの入力の途中は値を変えない
                    if (!Number.isFinite(value)) {
                      setEditingPlacement({ key, text, written: placement[key] });
                      return;
                    }
                    // 縦横比が分かる前に変えた位置は、ロゴを読み込んだときに帯の中へ収める
                    if (logoAspect === null) fitNextLogo.current = header.reportHeaderLogo !== null;
                    const next = limitLogoPlacement(
                      placement,
                      key,
                      roundForDisplay(value),
                      logoAspect,
                    );
                    // 範囲に収めたり丸めたりして変わった値は、入力した文字の代わりにすぐ示す
                    setEditingPlacement(
                      next[key] === value ? { key, text, written: next[key] } : null,
                    );
                    setPlacement(next);
                  }}
                  onBlur={() => setEditingPlacement(null)}
                  // Enter で保存したときは欄にフォーカスが残るので、保存する値を示す
                  onKeyDown={(event) => {
                    if (event.key === "Enter") setEditingPlacement(null);
                  }}
                />
              </Tooltip>
            ))}
          </fieldset>
          <div className="flex gap-2">
            <Button
              variant="secondary"
              outline
              size="sm"
              icon={Upload}
              pending={isUploading}
              onClick={() => fileInputRef.current?.click()}
            >
              ロゴを選択
            </Button>
            <Button
              variant="secondary"
              outline
              size="sm"
              icon={ActionIcons.delete}
              disabledReason={
                isUploading
                  ? "ロゴのアップロードが終わると削除できます"
                  : header.reportHeaderLogo
                    ? undefined
                    : "ロゴがありません"
              }
              onClick={() => setLogo(null)}
            >
              ロゴを削除
            </Button>
          </div>
          <input
            ref={fileInputRef}
            id="reportHeaderLogoFile"
            type="file"
            accept={ALLOWED_MIME_TYPES.join(",")}
            aria-label="ロゴの画像"
            className="hidden"
            onChange={(event) => {
              const file = event.target.files?.[0];
              event.target.value = "";
              if (file) void upload(file);
            }}
          />
        </div>
      </div>

      <div>
        <div className="flex gap-x-6">
          {(
            [
              ["reportHeaderColorStart", "帯の色（左端）"],
              ["reportHeaderColorEnd", "帯の色（右端）"],
            ] as const
          ).map(([name, label]) => (
            <HeaderColorField
              key={name}
              control={control}
              name={name}
              label={label}
              shownColor={shownColor(name)}
              errorId={colorError ? colorErrorId : undefined}
            />
          ))}
        </div>
        {colorError && (
          <p id={colorErrorId} className={`mt-1 ${fieldErrorClass}`}>
            {colorError}
          </p>
        )}
      </div>
    </>
  );
};

type HeaderColorName = "reportHeaderColorStart" | "reportHeaderColorEnd";

/**
 * 帯の色。色見本で選ぶか、16 進の値を入力・貼り付けする。どちらも同じフォームの値を書き換える。
 * 入力した文字を表示し、16 進の色として解釈できる値（#abc、ABCDEF など）は # 付きの 6 桁にしてフォームに書く。
 * 16 進の色として解釈できない値はそのまま書き、保存のときの検証で誤りを示す（誤りの文は errorId の要素に置く）
 */
const HeaderColorField: React.FC<{
  control: Control<UpdateSettingsInput>;
  name: HeaderColorName;
  label: string;
  /** 色見本に示す色 */
  shownColor: string;
  errorId?: string;
}> = ({ control, name, label, shownColor, errorId }) => {
  const { field, fieldState } = useController({ control, name });
  const [typed, setTyped] = useState<string | null>(null);
  return (
    <div>
      <FieldLabel htmlFor={name} label={label} />
      <div className="flex items-start gap-2">
        <input
          type="color"
          aria-label={`${label}の色見本`}
          value={shownColor}
          // 欄の値が 16 進の色として解釈できない間、色見本は保存済みの色を示す。
          // 同じ色を選ぶと変更のイベントが起きないので、開くときに欄の値を色見本の色にする
          onClick={() => {
            if (parseHexColor(field.value) !== null) return;
            setTyped(null);
            field.onChange(shownColor);
          }}
          onChange={(event) => {
            setTyped(null);
            field.onChange(event.target.value);
          }}
          className="block h-9 w-16 shrink-0 cursor-pointer rounded-sm border border-border-input bg-surface"
        />
        <TextField
          id={name}
          ref={field.ref}
          name={field.name}
          className="w-32"
          inputClassName="font-mono"
          autoComplete="off"
          spellCheck={false}
          value={typed ?? field.value}
          onChange={(event) => {
            const text = event.target.value;
            setTyped(text);
            field.onChange(parseHexColor(text) ?? text.trim());
          }}
          onBlur={() => {
            setTyped(null);
            field.onBlur();
          }}
          aria-invalid={fieldState.invalid || undefined}
          aria-describedby={fieldState.invalid ? errorId : undefined}
        />
      </div>
    </div>
  );
};
