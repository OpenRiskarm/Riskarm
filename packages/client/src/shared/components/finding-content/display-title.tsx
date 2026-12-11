import { findingDisplayTitle } from "@riskarm/shared";
import type React from "react";
import { useDisplaySettingsQuery } from "../../hooks/use-display-settings";

export { findingDisplayTitle };

/** 画面用。設定を読み終えるまでは前に付ける文字なしで表示する */
export function useFindingDisplayTitle() {
  const notFoundPrefix = useDisplaySettingsQuery().data?.notFoundPrefix;
  return (finding: { title: string; notFound: boolean }) =>
    findingDisplayTitle(finding, notFoundPrefix);
}

/** 列の定義のようにフックを呼べない場所で使う */
export const FindingDisplayTitle: React.FC<{ finding: { title: string; notFound: boolean } }> = ({
  finding,
}) => useFindingDisplayTitle()(finding);
