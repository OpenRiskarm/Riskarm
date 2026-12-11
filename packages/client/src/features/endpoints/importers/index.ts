import { burpImporter } from "./burp";
import { harImporter } from "./har";
import { openApiImporter } from "./openapi";
import { postmanImporter } from "./postman";
import type { EndpointImporter } from "./types";

export type { EndpointImporter, ImportedEndpoint } from "./types";

/**
 * 登録済みのインポートの形式。自動判定はこの順に detect を試す。
 * Postman と HAR はどちらも JSON なので、目印の強い Postman を先に置く。
 */
export const endpointImporters: readonly EndpointImporter[] = [
  openApiImporter,
  postmanImporter,
  harImporter,
  burpImporter,
];
