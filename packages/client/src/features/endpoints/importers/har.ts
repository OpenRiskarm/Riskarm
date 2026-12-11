import { type EndpointParameter, EndpointSource } from "@riskarm/shared";
import { ExclusionCounter } from "../../../shared/components/import-wizard/types";
import { isRecord } from "../../../shared/utils/is-record";
import { type ConcreteRequest, fromConcreteRequests, parseJson } from "./concrete-requests";
import type { EndpointImporter } from "./types";

const formParameters = (postData: unknown): EndpointParameter[] => {
  if (!isRecord(postData) || !Array.isArray(postData.params)) return [];
  return postData.params.flatMap((param) =>
    isRecord(param) && typeof param.name === "string" && param.name
      ? [{ name: param.name, in: "body" as const, required: false }]
      : [],
  );
};

export const harImporter: EndpointImporter = {
  id: EndpointSource.HAR,
  label: "HAR",
  accept: ".har,.json",
  // HAR は最上位が log だけのオブジェクト
  detect: (text) => /^\s*\{\s*"log"\s*:/.test(text),
  parse: async (text) => {
    const har = parseJson(text, "HAR");
    if (!isRecord(har) || !isRecord(har.log) || !Array.isArray(har.log.entries)) {
      throw new Error("HAR の log.entries がありません");
    }

    const excluded = new ExclusionCounter();
    const requests: ConcreteRequest[] = har.log.entries.flatMap((entry): ConcreteRequest[] => {
      const request = isRecord(entry) ? entry.request : undefined;
      const { method, url, postData } = isRecord(request) ? request : {};
      if (typeof method !== "string" || typeof url !== "string") {
        excluded.add("メソッドか URL が無い", entry);
        return [];
      }
      const content =
        isRecord(entry) && isRecord(entry.response) ? entry.response.content : undefined;
      const mimeType =
        isRecord(content) && typeof content.mimeType === "string" ? content.mimeType : "";
      return [{ method, url, mimeType, parameters: formParameters(postData) }];
    });

    return fromConcreteRequests(requests, EndpointSource.HAR, excluded);
  },
};
