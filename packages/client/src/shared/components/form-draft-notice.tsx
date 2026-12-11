import { ArchiveRestore, CloudCheck } from "lucide-react";
import type React from "react";
import { useRef } from "react";
import type { PendingDraft } from "../hooks/use-form-draft";
import { formatDateTime, formatTime } from "../utils/date";
import { ActionIcons } from "./action-icons";
import { AnimatedSlot } from "./animated-slot";
import { Button } from "./button";
import { warningBoxClass } from "./styles";

interface DraftRestoreBannerProps {
  pending: PendingDraft | null;
  /** 置いた flex の並びの gap（Tailwind の gap-3 などの値） */
  parentGap: React.ComponentProps<typeof AnimatedSlot>["parentGap"];
  onRestore: () => void;
  onDiscard: () => void;
}

/**
 * 前回の未保存の入力が残っているときに、復元するか破棄するかを選ばせる。
 * 高さを伸び縮みさせて出し入れし、下の欄が動く理由を見せる
 */
export const DraftRestoreBanner: React.FC<DraftRestoreBannerProps> = ({
  pending,
  parentGap,
  onRestore,
  onDiscard,
}) => (
  <AnimatedSlot parentGap={parentGap} side="bottom">
    {pending && (
      <DraftRestoreNotice pending={pending} onRestore={onRestore} onDiscard={onDiscard} />
    )}
  </AnimatedSlot>
);

const DraftRestoreNotice: React.FC<{
  pending: PendingDraft;
  onRestore: () => void;
  onDiscard: () => void;
}> = ({ pending, onRestore, onDiscard }) => {
  const ref = useRef<HTMLElement>(null);
  // 押したボタンはこの知らせごと消えるので、フォームの最初の欄へフォーカスを移す。
  // 隠れている欄（プレビュー中のエディタなど）はフォーカスできないので次の欄へ、欄が無ければフォームのボタンへ移す
  const thenFocusFirstField = (action: () => void) => () => {
    const banner = ref.current;
    const form = banner?.closest("form");
    const candidates = [
      ...(form?.querySelectorAll<HTMLElement>(
        "input:not([type='hidden']):not([type='file']):not(:disabled), textarea:not(:disabled), select:not(:disabled), [contenteditable='true']",
      ) ?? []),
      ...(form?.querySelectorAll<HTMLElement>("button:not(:disabled)") ?? []),
    ].filter((element) => !banner?.contains(element));
    action();
    for (const candidate of candidates) {
      candidate.focus();
      if (document.activeElement === candidate) return;
    }
  };
  return (
    <section
      ref={ref}
      aria-label="未保存の下書き"
      // 知らせの下には、置き場が空ける親の gap に 16px を加えた間隔を空ける
      className={`${warningBoxClass} mb-4 flex items-start gap-3 text-warning-text`}
    >
      <ArchiveRestore className="w-5 h-5 shrink-0 mt-0.5" aria-hidden="true" />
      <div className="flex-1 text-sm leading-relaxed flex flex-col gap-1">
        <p className="font-semibold">
          未保存の下書きがあります（{formatDateTime(pending.savedAt.toISOString())}）
        </p>
        {pending.serverUpdated && (
          <p>
            下書きの保存後にサーバーの内容が更新されています。復元するとその更新を上書きします。
          </p>
        )}
        <div className="flex gap-2 pt-1">
          <Button
            size="sm"
            variant="secondary"
            icon={ActionIcons.restore}
            onClick={thenFocusFirstField(onRestore)}
          >
            復元
          </Button>
          <Button
            size="sm"
            variant="danger"
            icon={ActionIcons.delete}
            onClick={thenFocusFirstField(onDiscard)}
          >
            破棄
          </Button>
        </div>
      </div>
    </section>
  );
};

/** 保存ボタンの横に出す「下書き保存済み HH:MM」 */
export const DraftSavedStatus: React.FC<{ savedAt: Date | null }> = ({ savedAt }) => (
  // 最初の保存も読み上げられるよう、保存する前から空の領域を置く。空の間はフッターの並びと間隔に加えない
  <span
    role="status"
    className={savedAt ? "inline-flex items-center gap-1 text-xs text-text-secondary" : "sr-only"}
  >
    {savedAt && (
      <>
        <CloudCheck className="w-3.5 h-3.5" aria-hidden="true" />
        下書き保存済み {formatTime(savedAt)}
      </>
    )}
  </span>
);
