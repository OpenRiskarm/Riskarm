import { useQuery } from "@tanstack/react-query";
import { fetchRevisionApi, fetchRevisionListApi } from "./revision-api";

// 対象の詳細のキーとは分ける。詳細の無効化（紐づけた遷移フローの変更など）で、変わらないバージョンの内容を読み直さない
const listKey = (apiPath: string) => ["revisions", apiPath];

/** apiPath は対象の API（/api/findings/1）。一覧は開くたびに読み直す（既定の staleTime） */
export function useRevisionListQuery(apiPath: string) {
  return useQuery({
    queryKey: listKey(apiPath),
    queryFn: () => fetchRevisionListApi(apiPath),
  });
}

/** バージョンの内容。参照先の名前や削除の有無は読むたびにサーバで引くので、一覧と同じく開くたびに読み直す */
export function useRevisionQuery<S>(apiPath: string, version: number | undefined) {
  return useQuery({
    queryKey: [...listKey(apiPath), version],
    queryFn: () => fetchRevisionApi<S>(apiPath, version as number),
    enabled: version !== undefined,
  });
}
