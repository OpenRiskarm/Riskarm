import { sql } from "drizzle-orm";
import { domains, findings, findingTemplates } from "../../db/schema";
import { activeDomainExists } from "../domains/query";

/**
 * 同期の API で見える行の条件。管理者にも削除済みの行を返さない
 * （同期先ではファイルの有無が削除を表し、復元は画面から行う）
 */
export const syncVisible = {
  finding: sql`${findings.deleted} = 0 AND ${activeDomainExists(findings.domainId)}`,
  // 単項の + で deleted の索引を使わせず、主キーの範囲（after、ids）で読ませる。
  // 索引を使うと、1 ページごとに削除されていないドメインをすべて読んで並べ替える
  domain: sql`+${domains.deleted} = 0`,
  template: sql`+${findingTemplates.deleted} = 0`,
};
