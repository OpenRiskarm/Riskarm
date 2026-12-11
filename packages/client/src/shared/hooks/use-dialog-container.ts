import { useCallback, useState } from "react";

/**
 * showModal した `<dialog>` の外は inert になり、body へ Portal したポップアップは操作できない。
 * 起点の要素に ref を付けると、最も近い dialog を返す。Portal の container に渡す。
 *
 * @example
 * const [anchorRef, container] = useDialogContainer();
 * <Popover.Trigger ref={anchorRef} /> … <Popover.Portal container={container}>
 */
export function useDialogContainer(): [
  anchorRef: (anchor: Element | null) => void,
  container: HTMLElement | undefined,
] {
  const [container, setContainer] = useState<HTMLElement | undefined>(undefined);
  const anchorRef = useCallback(
    (anchor: Element | null) => setContainer(anchor?.closest("dialog") ?? undefined),
    [],
  );
  return [anchorRef, container];
}
