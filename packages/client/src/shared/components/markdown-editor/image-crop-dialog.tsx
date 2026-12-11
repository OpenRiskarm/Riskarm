import { Crop as CropIcon, ImagePlus } from "lucide-react";
import type React from "react";
import { useEffect, useId, useRef, useState } from "react";
import ReactCrop, { type PercentCrop } from "react-image-crop";
import "react-image-crop/dist/ReactCrop.css";
import { useMountedRef } from "../../hooks/use-mounted-ref";
import { Button } from "../button";
import { TextField } from "../field";
import { DialogCancelButton, DialogFooter, DialogHeader, ModalDialog } from "../modal-dialog";
import { fieldErrorClass } from "../styles";
import { imageAlt } from "./image-file";

export interface ImageCropResult {
  file: File;
  /** 画像の下に表示する文。空なら表示しない */
  caption: string;
}

interface ImageCropDialogProps {
  /** 切り抜く画像。描画している間だけ開く */
  file: File;
  /** 切り抜き後・元画像のまま・キャンセル(null) のいずれかで呼ばれる */
  onResolve: (result: ImageCropResult | null) => void;
  /** 閉じた後にフォーカスを戻す要素 */
  returnFocusTo?: () => HTMLElement | null | undefined;
}

/** 開いた直後は画像全体を選択しておき、必要なら枠を縮めてもらう */
const FULL_CROP: PercentCrop = { unit: "%", x: 0, y: 0, width: 100, height: 100 };

/** 元画像の画素で切り抜く（表示サイズは使わない）。証跡の画質を保つため PNG で出力する */
async function cropImage(image: HTMLImageElement, crop: PercentCrop, name: string): Promise<File> {
  const sx = Math.round((crop.x / 100) * image.naturalWidth);
  const sy = Math.round((crop.y / 100) * image.naturalHeight);
  const sw = Math.max(1, Math.round((crop.width / 100) * image.naturalWidth));
  const sh = Math.max(1, Math.round((crop.height / 100) * image.naturalHeight));
  const canvas = document.createElement("canvas");
  canvas.width = sw;
  canvas.height = sh;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Canvas 2D コンテキストを取得できません");
  context.drawImage(image, sx, sy, sw, sh, 0, 0, sw, sh);
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
  if (!blob) throw new Error("切り抜いた画像を生成できませんでした");
  return new File([blob], `${imageAlt(name)}.png`, { type: "image/png" });
}

export const ImageCropDialog: React.FC<ImageCropDialogProps> = ({
  file,
  onResolve,
  returnFocusTo,
}) => {
  const titleId = useId();
  const imageRef = useRef<HTMLImageElement>(null);
  const [crop, setCrop] = useState<PercentCrop>(FULL_CROP);
  const [caption, setCaption] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isCropping, setIsCropping] = useState(false);
  // 閉じた後に届いた切り抜き結果は捨てる
  const mounted = useMountedRef();
  // 作成と解放を同じ effect で行う（StrictMode で effect をやり直しても解放済みの URL を残さない）
  const [imageUrl, setImageUrl] = useState<string | null>(null);
  // 読み込み前は元画像の画素数が 0 なので、切り抜くと 1x1 の空画像になってしまう
  const [isLoaded, setIsLoaded] = useState(false);

  useEffect(() => {
    const url = URL.createObjectURL(file);
    setImageUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  const hasSelection = crop.width > 0 && crop.height > 0;

  const handleCrop = async () => {
    if (!imageRef.current) return;
    setIsCropping(true);
    try {
      const cropped = await cropImage(imageRef.current, crop, file.name);
      if (mounted.current) onResolve({ file: cropped, caption });
    } catch (e) {
      console.error("画像の切り抜きに失敗しました", e);
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setIsCropping(false);
    }
  };

  return (
    <ModalDialog
      aria-labelledby={titleId}
      size="lg"
      // 切り抜き処理中は結果を待つ
      preventDismiss={isCropping}
      onDismiss={() => onResolve(null)}
      returnFocusTo={returnFocusTo}
    >
      <DialogHeader id={titleId} icon={CropIcon}>
        画像の切り抜き
      </DialogHeader>
      <div className="flex max-h-[70vh] justify-center overflow-auto bg-surface-sunken p-4">
        {imageUrl && (
          <ReactCrop crop={crop} onChange={(_, percent) => setCrop(percent)}>
            <img
              ref={imageRef}
              src={imageUrl}
              alt="切り抜き対象の画像"
              onLoad={() => setIsLoaded(true)}
              onError={() => {
                console.error("切り抜き対象の画像を読み込めませんでした", file.name);
                setError("画像を読み込めませんでした。「そのまま挿入」をお試しください");
              }}
              className="max-h-[65vh] max-w-full"
            />
          </ReactCrop>
        )}
      </div>
      <TextField
        label="キャプション"
        value={caption}
        onChange={(e) => setCaption(e.target.value)}
        disabled={isCropping}
        className="px-6 pt-4"
      />
      {error && (
        <p role="alert" className={`px-6 pt-3 ${fieldErrorClass}`}>
          {error}
        </p>
      )}
      <DialogFooter>
        <DialogCancelButton size="sm" disabled={isCropping} onClick={() => onResolve(null)} />
        <Button
          variant="secondary"
          size="sm"
          icon={ImagePlus}
          disabled={isCropping}
          onClick={() => onResolve({ file, caption })}
        >
          そのまま挿入
        </Button>
        <Button
          variant="primary"
          size="sm"
          icon={CropIcon}
          onClick={handleCrop}
          disabled={!hasSelection || !isLoaded}
          pending={isCropping}
        >
          切り抜いて挿入
        </Button>
      </DialogFooter>
    </ModalDialog>
  );
};
