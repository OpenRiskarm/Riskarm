import {
  AUTHZ_ACTUAL_LABELS,
  AUTHZ_EXPECTATION_LABELS,
  AUTHZ_EXPECTATION_UNSET_LABEL,
  type AuthzActual,
  type AuthzExpectation,
  authzActualValues,
  authzExpectationValues,
} from "@riskarm/shared";
import { Ban, CircleCheck, CircleDashed, type LucideIcon } from "lucide-react";

/** 期待の未設定（null）を、選択肢の値として扱うための値 */
export const UNSET = "UNSET";
export type ExpectationChoice = AuthzExpectation | typeof UNSET;

export interface AuthzChoice<T extends string> {
  value: T;
  label: string;
  icon: LucideIcon;
  /** 文字とアイコンの色。許可は success、拒否は danger、未設定と未確認は無し */
  toneClass?: string;
}

const ICONS: Record<AuthzActual | typeof UNSET, LucideIcon> = {
  ALLOW: CircleCheck,
  DENY: Ban,
  UNVERIFIED: CircleDashed,
  UNSET: CircleDashed,
};

const TONE_CLASSES: Partial<Record<AuthzActual | typeof UNSET, string>> = {
  ALLOW: "text-success-text",
  DENY: "text-danger-text",
};

/** 並びは数字キーの割当（1, 2, 3）と同じ */
export const EXPECTATION_CHOICES: readonly AuthzChoice<ExpectationChoice>[] = [
  ...authzExpectationValues.map((value) => ({
    value,
    label: AUTHZ_EXPECTATION_LABELS[value],
    icon: ICONS[value],
    toneClass: TONE_CLASSES[value],
  })),
  { value: UNSET, label: AUTHZ_EXPECTATION_UNSET_LABEL, icon: ICONS.UNSET },
];

export const ACTUAL_CHOICES: readonly AuthzChoice<AuthzActual>[] = authzActualValues.map(
  (value) => ({
    value,
    label: AUTHZ_ACTUAL_LABELS[value],
    icon: ICONS[value],
    toneClass: TONE_CLASSES[value],
  }),
);

export const toExpectationChoice = (expected: AuthzExpectation | null): ExpectationChoice =>
  expected ?? UNSET;

export const fromExpectationChoice = (choice: ExpectationChoice): AuthzExpectation | null =>
  choice === UNSET ? null : choice;

export function expectationChoice(
  expected: AuthzExpectation | null,
): AuthzChoice<ExpectationChoice> {
  return EXPECTATION_CHOICES.find(
    (choice) => choice.value === toExpectationChoice(expected),
  ) as AuthzChoice<ExpectationChoice>;
}

export function actualChoice(actual: AuthzActual): AuthzChoice<AuthzActual> {
  return ACTUAL_CHOICES.find((choice) => choice.value === actual) as AuthzChoice<AuthzActual>;
}
