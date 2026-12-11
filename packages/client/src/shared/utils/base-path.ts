/** 配信するパス（Vite の base）。ルートで配信するときは空文字。router の basename に使う */
export const BASE_PATH = import.meta.env.BASE_URL.replace(/\/$/, "");

/** location や a 要素のパスから BASE_PATH を除き、router のパスにする */
export function withoutBasePath(pathname: string, basePath = BASE_PATH): string {
  if (!basePath) return pathname;
  if (pathname === basePath) return "/";
  return pathname.startsWith(`${basePath}/`) ? pathname.slice(basePath.length) : pathname;
}
