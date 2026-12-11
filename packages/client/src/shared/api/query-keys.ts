import type { QueryClient } from "@tanstack/react-query";
import type { ListParams } from "../hooks/use-list-params";
import type {
  FindingFilter,
  PerspectiveFilters,
  TestItemFilters,
  UserFindingRole,
} from "./list-filters";

// TanStack Query のキーのうち、複数の feature（または shared）が読み書き・無効化するもの。
// 一つの feature だけで使うキーはその feature に置く

export const authzKeys = {
  all: ["authz"] as const,
  domain: (domainId: number) => [...authzKeys.all, domainId] as const,
  matrix: (domainId: number) => [...authzKeys.domain(domainId), "matrix"] as const,
  deletedRoles: (domainId: number) => [...authzKeys.domain(domainId), "deleted-roles"] as const,
  roles: (domainId: number) => [...authzKeys.domain(domainId), "roles"] as const,
};

export const domainsKeys = {
  all: ["domains"] as const,
  lists: () => [...domainsKeys.all, "list"] as const,
  list: (params: ListParams, deleted?: "only") =>
    [...domainsKeys.lists(), { ...params, deleted }] as const,
  // ドメインの追加・削除で選択肢も古くなるので、一覧と一緒に無効化されるよう lists の下に置く
  options: () => [...domainsKeys.lists(), "options"] as const,
  details: () => [...domainsKeys.all, "detail"] as const,
  detail: (id: number) => [...domainsKeys.details(), id] as const,
};

export const endpointsKeys = {
  all: ["endpoints"] as const,
  // ドメインのエンドポイントの一覧と選択肢。追加・更新・削除でまとめて無効化する
  domain: (domainId: number) => [...endpointsKeys.all, "domain", domainId] as const,
  list: (domainId: number, params: ListParams, deleted?: "include") =>
    [...endpointsKeys.domain(domainId), "list", { ...params, deleted }] as const,
  options: (domainId: number) => [...endpointsKeys.domain(domainId), "options"] as const,
  detail: (id: number) => [...endpointsKeys.all, "detail", id] as const,
};

export const findingsKeys = {
  all: ["findings"] as const,
  lists: () => [...findingsKeys.all, "list"] as const,
  list: (params: ListParams, filter: FindingFilter) =>
    [...findingsKeys.lists(), { ...params, ...filter }] as const,
  domainList: (domainId: number, params: ListParams) =>
    [...findingsKeys.lists(), "domain", domainId, params] as const,
  // 本文の参照の候補とタイトル。一覧とは別に無効化する（invalidateFindingLists）
  allOptions: () => [...findingsKeys.all, "options"] as const,
  options: (domainId: number) => [...findingsKeys.allOptions(), domainId] as const,
  // ユーザーの担当・レビューの一覧。Finding の一覧と一緒に無効化されるよう lists の下に置く
  userLists: (userId: number) => [...findingsKeys.lists(), "user", userId] as const,
  userList: (userId: number, role: UserFindingRole, params: ListParams) =>
    [...findingsKeys.userLists(userId), role, params] as const,
  details: () => [...findingsKeys.all, "detail"] as const,
  detail: (id: number) => [...findingsKeys.details(), id] as const,
};

export const flowsKeys = {
  all: ["flows"] as const,
  // ドメインの一覧。追加・更新・削除・復元でまとめて無効化する
  domain: (domainId: number) => [...flowsKeys.all, "domain", domainId] as const,
  list: (domainId: number, deleted?: "include") =>
    [...flowsKeys.domain(domainId), "list", { deleted }] as const,
  // ステップはエンドポイントとロールの名前を持つので、それらの変更でまとめて無効化する
  details: () => [...flowsKeys.all, "detail"] as const,
  detail: (id: number) => [...flowsKeys.details(), id] as const,
};

export const perspectivesKeys = {
  all: ["perspectives"] as const,
  lists: () => [...perspectivesKeys.all, "list"] as const,
  list: (params: ListParams, filters: PerspectiveFilters) =>
    [...perspectivesKeys.lists(), params, filters] as const,
  // 診断観点の変更で分類の候補と選択肢も古くなるので、一覧と一緒に無効化されるよう lists の下に置く
  categories: (deleted?: "only") => [...perspectivesKeys.lists(), "categories", deleted] as const,
  allOptions: () => [...perspectivesKeys.lists(), "options"] as const,
  options: (domainId?: number) => [...perspectivesKeys.allOptions(), domainId ?? null] as const,
  details: () => [...perspectivesKeys.all, "detail"] as const,
  detail: (id: number) => [...perspectivesKeys.details(), id] as const,
};

export const scanRunsKeys = {
  all: ["scan-runs"] as const,
  // ドメインの一覧と、エンドポイントを指定した一覧。追加・更新・削除でまとめて無効化する
  domain: (domainId: number) => [...scanRunsKeys.all, "domain", domainId] as const,
  list: (domainId: number, endpointId?: number) =>
    [...scanRunsKeys.domain(domainId), { endpointId }] as const,
  // 詳細画面の1件。ドメインの一覧と一緒に無効化されるよう、ドメインの下に置く
  detail: (domainId: number, id: number) =>
    [...scanRunsKeys.domain(domainId), "detail", id] as const,
  tools: () => [...scanRunsKeys.all, "tools"] as const,
  upload: () => [...scanRunsKeys.all, "upload"] as const,
};

// 設定の保存で all ごと無効にする。表示用の設定（display）は shared で読むので、ここに置く
export const settingsKeys = {
  all: ["settings"] as const,
  display: ["settings", "display"] as const,
};

export const templatesKeys = {
  all: ["templates"] as const,
  lists: () => [...templatesKeys.all, "list"] as const,
  list: (params: ListParams, deleted?: "only") =>
    [...templatesKeys.lists(), { ...params, deleted }] as const,
  // テンプレートの変更で選択肢も古くなるので、一覧と一緒に無効化されるよう lists の下に置く
  options: () => [...templatesKeys.lists(), "options"] as const,
  categories: (deleted?: "only") => [...templatesKeys.lists(), "categories", deleted] as const,
  details: () => [...templatesKeys.all, "detail"] as const,
  detail: (id: number) => [...templatesKeys.details(), id] as const,
};

export const testItemsKeys = {
  all: ["test-items"] as const,
  matrix: (domainId: number) => [...testItemsKeys.all, "matrix", domainId] as const,
  domainLists: (domainId: number) => [...testItemsKeys.all, "domain", domainId] as const,
  domainList: (domainId: number, params: ListParams, filters: TestItemFilters) =>
    [...testItemsKeys.domainLists(domainId), params, filters] as const,
  details: () => [...testItemsKeys.all, "detail"] as const,
  detail: (id: number) => [...testItemsKeys.details(), id] as const,
  users: () => [...testItemsKeys.all, "user"] as const,
  user: (userId: number, params: ListParams) => [...testItemsKeys.users(), userId, params] as const,
};

/**
 * Finding を含む一覧をすべて無効化する。ユーザーの担当・レビュー一覧（findingsKeys.lists の下）、認可マトリクス、診断項目の詳細（関連 Finding）も Finding を表示するので含める。
 * Finding の作成・更新・削除・復元、ドメインの削除・復元の後に呼ぶ。
 */
export function invalidateFindingLists(queryClient: QueryClient): void {
  queryClient.invalidateQueries({ queryKey: findingsKeys.lists() });
  // 参照の候補は進捗や担当の変更では変わらないので、すぐには読み直さず、次に表示するときに読み直す（D1 の読み取りを抑える）
  queryClient.invalidateQueries({ queryKey: findingsKeys.allOptions(), refetchType: "none" });
  // 認可マトリクスは、発生箇所でセルに紐づけた Finding のタイトルと進捗を表示する
  queryClient.invalidateQueries({ queryKey: authzKeys.all });
  // 診断項目の詳細は、関連 Finding のタイトル・進捗・リスクを表示する
  queryClient.invalidateQueries({ queryKey: testItemsKeys.details() });
  // 他の利用者のデータの発生箇所を保存・復元すると、サーバーがエンドポイントを分割し直す
  invalidateEndpointOptions(queryClient);
}

/**
 * 参照の候補（タイトル・未検出か・削除）を変える操作（作成・更新・削除・復元）の後に、表示中の参照を取り直す。
 * 進捗や担当の変更では候補は変わらないので呼ばない（invalidateFindingLists は次に表示するときに取り直す）
 */
export function refreshFindingOptions(queryClient: QueryClient): void {
  queryClient.invalidateQueries({ queryKey: findingsKeys.allOptions() });
}

/** 発生箇所のエンドポイントの選択肢（認可の分割の有無を含む）を、すべてのドメインで取り直させる */
export function invalidateEndpointOptions(queryClient: QueryClient): void {
  queryClient.invalidateQueries({
    queryKey: endpointsKeys.all,
    predicate: (query) => query.queryKey.at(-1) === "options",
  });
}
