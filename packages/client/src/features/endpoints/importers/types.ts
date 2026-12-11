import type { EndpointImportItemInput, EndpointParameter, EndpointSource } from "@riskarm/shared";
import type { ImportFormat, ParsedRows } from "../../../shared/components/import-wizard/types";

/**
 * インポートするファイルから読み取ったエンドポイント（検証前）。プレビューで直せるよう全項目を持つ。
 * origin が空ならドメインの URL を使う。
 */
export type ImportedEndpoint = Required<Omit<EndpointImportItemInput, "parameters">> & {
  parameters: EndpointParameter[];
};

/** エンドポイントのインポート形式。`endpointImporters` に登録すると、ウィザードの形式に加わる */
export interface EndpointImporter extends ImportFormat<ImportedEndpoint, EndpointSource> {
  parse: (text: string) => Promise<ParsedRows<ImportedEndpoint>>;
}
