import {
  AuthzTarget,
  FINDING_FLOWS_MAX,
  FINDING_FLOWS_TOO_MANY,
  FINDING_LOCATIONS_MAX,
  type FindingLocation,
  type FindingLocationInput,
  findingLocationInputSchema,
  findingLocationKey,
  findingTestItemSchema,
} from "@riskarm/shared";
import { z } from "zod";
import { findingContentFormFields } from "../../shared/components/finding-content/content-form";

const OTHER_SUFFIX = `:${AuthzTarget.OTHER}`;

/**
 * 発生箇所のロールの選択欄の値。自分のデータはロールの id だけ（"5"）、他の利用者のデータは "5:OTHER"。
 * 自分のデータの値を変えないので、対象を追加する前の下書きもそのまま読める
 */
export function roleChoiceValue(roleId: number | null, target: AuthzTarget): string {
  if (roleId === null) return "";
  return target === AuthzTarget.OTHER ? `${roleId}${OTHER_SUFFIX}` : String(roleId);
}

export function parseRoleChoice(value: string): { roleId: number | null; target: AuthzTarget } {
  if (value === "") return { roleId: null, target: AuthzTarget.OWN };
  return value.endsWith(OTHER_SUFFIX)
    ? { roleId: Number(value.slice(0, -OTHER_SUFFIX.length)), target: AuthzTarget.OTHER }
    : { roleId: Number(value), target: AuthzTarget.OWN };
}

/** 発生箇所の行。endpointId・roleId は選択欄の値（未選択は空文字、roleId は roleChoiceValue） */
export const locationRowSchema = z
  .object({
    endpointId: z.string(),
    // ロールを追加する前の下書きの行には無い
    roleId: z.string().default(""),
    // 下書きの行も空文字を持つので、既定値は使わない
    parameter: findingLocationInputSchema.shape.parameter.unwrap(),
  })
  .refine((row) => row.endpointId !== "" || (row.parameter === "" && row.roleId === ""), {
    path: ["endpointId"],
    message: "エンドポイントを選択してください",
  });

export type LocationRow = z.input<typeof locationRowSchema>;

export const emptyLocationRow: LocationRow = { endpointId: "", roleId: "", parameter: "" };

/** すべて空の行は送らない */
export function fromLocationRows(rows: readonly LocationRow[]): Required<FindingLocationInput>[] {
  return rows
    .filter((row) => row.endpointId !== "")
    .map((row) => ({
      endpointId: Number(row.endpointId),
      parameter: row.parameter.trim(),
      ...parseRoleChoice(row.roleId ?? ""),
    }));
}

/** fromLocationRows の逆 */
export const toLocationRow = ({
  endpointId,
  parameter,
  roleId,
  target,
}: Required<FindingLocationInput>): LocationRow => ({
  endpointId: String(endpointId),
  roleId: roleChoiceValue(roleId, target),
  parameter,
});

export function toLocationRows(locations: readonly FindingLocation[]): LocationRow[] {
  return locations.map(({ endpointId, parameter, role }) => ({
    endpointId: String(endpointId),
    roleId: role ? roleChoiceValue(role.id, role.target) : "",
    parameter,
  }));
}

const locationRowsSchema = z
  .array(locationRowSchema)
  .max(FINDING_LOCATIONS_MAX, `発生箇所は${FINDING_LOCATIONS_MAX}件以内で入力してください`)
  .refine((rows) => {
    const keys = fromLocationRows(rows).map(findingLocationKey);
    return new Set(keys).size === keys.length;
  }, "同じエンドポイント・パラメータ・ロールの発生箇所が重複しています");

export const findingFormSchema = z.object({
  ...findingContentFormFields,
  locations: locationRowsSchema.default([]),
  /** 紐づける診断項目。送るときは id だけにする */
  testItems: z.array(findingTestItemSchema).default([]),
  /** 関係する遷移フロー */
  flowIds: z.array(z.number().int()).max(FINDING_FLOWS_MAX, FINDING_FLOWS_TOO_MANY).default([]),
  version: z.number().int().optional(),
});

export type FindingFormInput = z.input<typeof findingFormSchema>;
export type FindingFormData = z.output<typeof findingFormSchema>;
