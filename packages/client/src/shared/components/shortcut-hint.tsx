import { Keyboard } from "lucide-react";
import type React from "react";
import { useEffect, useId, useRef, useState } from "react";
import { useDialogContainer } from "../hooks/use-dialog-container";
import { isInsideControl } from "../hooks/use-grid-navigation";
import { Button } from "./button";
import { GLOBAL_SHORTCUT_GROUPS, type ShortcutHelpItem } from "./keyboard-shortcuts";
import { DialogFooter, DialogHeader, dialogBodyClass, ModalDialog } from "./modal-dialog";
import { SectionContent, SectionHeading } from "./section-heading";
import { focusRingClass } from "./styles";

const kbdClass =
  "rounded-sm border border-border-strong bg-surface-sunken px-1.5 py-0.5 font-mono text-xs text-text-primary";

const OPEN_HELP_ITEM: ShortcutHelpItem = { keys: "?", label: "この一覧を開く" };

interface ShortcutHintProps {
  /** 行に常に出す、よく使うキー（3〜4個）。useGridNavigation の hintItems を渡す */
  featured: readonly ShortcutHelpItem[];
  /** 一覧の「この画面」に出すキー。useGridNavigation の helpItems に、画面で効くほかのキーを加えて渡す */
  shortcuts: readonly ShortcutHelpItem[];
}

const ShortcutList: React.FC<{ items: readonly ShortcutHelpItem[] }> = ({ items }) => (
  <dl className="flex flex-col gap-2">
    {items.map((item) => (
      <div key={`${item.keys}:${item.label}`} className="flex items-baseline gap-4">
        <dt className="w-40 shrink-0">
          <kbd className={kbdClass}>{item.keys}</kbd>
        </dt>
        <dd className="text-text-secondary">{item.label}</dd>
      </div>
    ))}
  </dl>
);

/**
 * キー操作のできる表やマトリクスの下に置くヒント行。
 * 「すべてのキー操作」か `?` キー（入力欄の中を除く）で、この画面と全体のキーの一覧をモーダルで開く。
 * 閉じるとフォーカスは開く前の要素（`?` を押したセルかボタン）へ戻る
 */
export const ShortcutHint: React.FC<ShortcutHintProps> = ({ featured, shortcuts }) => {
  const [open, setOpen] = useState(false);
  const [anchorRef, ownDialog] = useDialogContainer();
  const titleId = useId();
  const headingRef = useRef<HTMLHeadingElement>(null);
  const screenTitleId = useId();
  const globalTitleId = useId();

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "?" || event.defaultPrevented || event.ctrlKey || event.metaKey) return;
      if (event.altKey || isInsideControl(event.target)) return;
      // 別の dialog やメニューの中では開かない。そちらのキー操作の途中で一覧が重なる
      const layer = event.target instanceof Element && event.target.closest("dialog, [role=menu]");
      if (layer && layer !== ownDialog) return;
      event.preventDefault();
      setOpen(true);
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [ownDialog]);

  return (
    <div className="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-1 text-xs text-text-secondary">
      {featured.map((item) => (
        <span key={item.keys} className="inline-flex items-center gap-1.5">
          <kbd className={kbdClass}>{item.keys}</kbd>
          {item.label}
        </span>
      ))}
      <button
        ref={anchorRef}
        type="button"
        onClick={() => setOpen(true)}
        aria-keyshortcuts="?"
        className={`group inline-flex cursor-pointer items-center gap-1.5 rounded-sm text-text-primary ${focusRingClass}`}
      >
        {/* キーは aria-keyshortcuts で伝えるので、名前に記号を含めない */}
        <span aria-hidden="true" className="contents">
          <kbd className={kbdClass}>?</kbd>
        </span>
        <span className="text-link group-hover:text-link-hover group-hover:underline">
          すべてのキー操作
        </span>
      </button>
      {open && (
        <ModalDialog
          aria-labelledby={titleId}
          size="lg"
          onDismiss={() => setOpen(false)}
          // 読むだけの長い一覧なので見出しにフォーカスを置き、先頭から見えるようにする
          initialFocus={() => headingRef.current}
        >
          <DialogHeader id={titleId} icon={Keyboard} titleRef={headingRef}>
            キーボード操作
          </DialogHeader>
          <div className={`${dialogBodyClass} text-sm`}>
            <div className="grid grid-cols-2 gap-6">
              <section aria-labelledby={screenTitleId} className="flex flex-col gap-3">
                <SectionHeading id={screenTitleId} className="font-semibold text-text-primary">
                  この画面
                </SectionHeading>
                <ShortcutList items={[...shortcuts, OPEN_HELP_ITEM]} />
              </section>
              <section aria-labelledby={globalTitleId} className="flex flex-col gap-3">
                <SectionHeading id={globalTitleId} className="font-semibold text-text-primary">
                  全体
                </SectionHeading>
                <SectionContent>
                  {GLOBAL_SHORTCUT_GROUPS.map((group) => (
                    <div key={group.title} className="flex flex-col gap-2">
                      <SectionHeading className="text-xs font-medium text-text-secondary">
                        {group.title}
                      </SectionHeading>
                      <ShortcutList items={group.items} />
                    </div>
                  ))}
                </SectionContent>
              </section>
            </div>
          </div>
          <DialogFooter>
            <Button variant="secondary" outline onClick={() => setOpen(false)}>
              閉じる
            </Button>
          </DialogFooter>
        </ModalDialog>
      )}
    </div>
  );
};
