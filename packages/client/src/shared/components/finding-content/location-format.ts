import { authzRoleLabel, endpointLabel, type FindingLocation } from "@riskarm/shared";

export { endpointLabel } from "@riskarm/shared";

/** 発生箇所の表示。「METHOD origin+path（パラメータ）［ロール: 名前］」 */
export function formatLocation(location: FindingLocation): string {
  const label = endpointLabel(location);
  const parameter = location.parameter ? `（${location.parameter}）` : "";
  const role = location.role ? `［ロール: ${authzRoleLabel(location.role)}］` : "";
  return `${label}${parameter}${role}`;
}
