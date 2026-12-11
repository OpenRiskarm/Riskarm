import autoAnimate from "@formkit/auto-animate";

const LIVE_REGION_SELECTOR = "[role=alert], [role=status], [aria-live]";

/**
 * 消える子は auto-animate が入れ直して縮めてから取り除く。入れ直した子に Tab で入ったり、role="alert" などの読み上げが
 * 繰り返されたりしないよう、入れ直す前（auto-animate の MutationObserver より先に作り、先に呼ばれる）に inert にして
 * 読み上げから外す。並べ替えで動いた子は接続したままなので変えない。
 * auto-animate の destroy は縮める途中の動きを止めるだけで、入れ直した子を残すので、止めるときに取り除く
 */
function excludeRemovedChildren(element: HTMLElement) {
  const leaving = new Set<Element>();
  const observer = new MutationObserver((records) => {
    for (const node of leaving) if (node.parentNode !== element) leaving.delete(node);
    for (const record of records) {
      for (const node of record.removedNodes) {
        if (!(node instanceof Element) || node.isConnected) continue;
        leaving.add(node);
        node.toggleAttribute("inert", true);
        for (const live of [node, ...node.querySelectorAll(LIVE_REGION_SELECTOR)]) {
          if (live.matches("[role=alert], [role=status]")) live.removeAttribute("role");
          live.removeAttribute("aria-live");
        }
      }
    }
  });
  observer.observe(element, { childList: true });
  return () => {
    observer.disconnect();
    for (const node of leaving) if (node.parentNode === element) node.remove();
  };
}

/**
 * 子の追加・削除・並べ替えをアニメーションで見せる ref コールバック。どこに何が増え、何が消えたかを見せる箇所だけに使う。
 * 親の高さも伸び縮みするので、通常のフローの中で表示・非表示を切り替える通知の親要素にも使う。
 * 削除・移動と親の高さは duration-normal（200ms）で動かす。追加は auto-animate がその 1.5 倍（300ms）をかけ、前半は透明のままにする。
 * prefers-reduced-motion では auto-animate が動かさない。
 */
export function animateChildren(element: HTMLElement | null) {
  if (!element) return;
  const stopExcluding = excludeRemovedChildren(element);
  const controller = autoAnimate(element, { duration: 200 });
  return () => {
    controller.destroy?.();
    stopExcluding();
  };
}
