import { matchPath } from "react-router";

export interface NavTarget {
  to: string;
  /** 配下のページ（/domains/5 など）でも現在地として示す */
  matchChildren?: boolean;
}

/** Finding の詳細・編集・更新履歴。パンくずと同じくドメイン配下の画面として扱う */
const DOMAIN_FINDING_PATHS = ["/findings/:id", "/findings/:id/edit", "/findings/:id/history"];

/** パスに対応するサイドバーの現在の項目。どれにも当たらなければ undefined */
export const currentNavItem = <T extends NavTarget>(
  pathname: string,
  items: readonly T[],
): T | undefined => {
  const path = DOMAIN_FINDING_PATHS.some((pattern) => matchPath(pattern, pathname))
    ? "/domains"
    : pathname;
  return items.find(({ to, matchChildren = false }) =>
    matchPath({ path: to, end: !matchChildren }, path),
  );
};
