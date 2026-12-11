import type { Feasibility, Severity } from "@riskarm/shared";
import { PanelRightClose, PanelRightOpen } from "lucide-react";
import type React from "react";
import { useId } from "react";
import { type FieldValues, type Path, type UseFormReturn, useWatch } from "react-hook-form";
import { useStoredFlag } from "../../hooks/use-stored-flag";
import { AnimatedSlot } from "../animated-slot";
import { IconButton } from "../button";
import { CheckboxField } from "../field";
import { FormFooter, FormSection, MarkedHeading } from "../form-section";
import { type FieldHelp, HelpTooltip } from "../help-tooltip";
import { LEFTOVER_MARKERS_HELP } from "../markdown-editor/leftover-markers";
import { MarkdownField } from "../markdown-editor/markdown-field";
import { StepListField } from "../markdown-editor/step-list-field";
import { ReferenceListField } from "../reference-list-field";
import { SectionHeading } from "../section-heading";
import {
  asideColumnClass,
  collapsedAsideColumnClass,
  labelTextClass,
  mainWithAsideClass,
  mainWithCollapsedAsideClass,
  sectionTitleClass,
} from "../styles";
import { RiskMatrixField } from "./risk-matrix-field";

/**
 * Finding・テンプレート・診断観点の編集・作成画面の配置。左にフォームの節と保存の行、右の列に aside を置く。
 * aside は <form> の外に置き、Enter で送信されないようにする。保存の行も <form> の外にあるので、
 * 送信ボタンには form={formId} を付ける。aside を保存の行より前で読めるよう、DOM では節 → aside → 保存の行の順に置く。
 * aside の先頭には asideLabel を見出しとして出し、aside の名前にする（折りたたんで見出しを隠しても名前は残る）。
 * collapsedSummary を渡すと、2 列の幅で aside を縦の細い帯に折りたためる（帯には開閉ボタンの下に collapsedSummary を出す）。
 * 折りたたんでも aside の中身はアンマウントせず CSS で隠す
 *
 * @example
 * <EditorLayout formId={formId} onSubmit={handleSubmit(save)} asideLabel="分類と属性" aside={…}
 *   footer={<Button type="submit" variant="primary" form={formId}>保存</Button>}>
 *   <FormSection title="基本情報" variant="marked">…</FormSection>
 * </EditorLayout>
 */
export const EditorLayout: React.FC<{
  formId: string;
  onSubmit: React.FormEventHandler<HTMLFormElement>;
  /** フォームの節 */
  children: React.ReactNode;
  asideLabel: string;
  aside: React.ReactNode;
  /** FormFooter の中身 */
  footer: React.ReactNode;
  collapsedSummary?: React.ReactNode;
  /** aside の見出しの意匠。FormSection の variant とそろえる */
  variant?: "plain" | "marked";
}> = ({
  formId,
  onSubmit,
  children,
  asideLabel,
  aside,
  footer,
  collapsedSummary,
  variant = "marked",
}) => {
  const [asideOpen, setAsideOpen] = useStoredFlag("isEditorAsideOpen", true);
  const asideContentId = useId();
  const asideHeadingId = useId();
  const collapsible = collapsedSummary !== undefined;
  const collapsed = collapsible && !asideOpen;
  const toggle = collapsible && (
    // サイドバーの開閉ボタンと同じ 36px 四方。開閉の前後で同じ位置に出し、アイコンの中心を先頭の行にそろえる
    <IconButton
      icon={collapsed ? PanelRightOpen : PanelRightClose}
      label={`${asideLabel}を${collapsed ? "開く" : "閉じる"}`}
      size="md"
      className="size-9"
      aria-expanded={!collapsed}
      aria-controls={asideContentId}
      onClick={() => setAsideOpen((open) => !open)}
    />
  );
  return (
    // 開閉では右の列の幅を動かし、情報が右へ畳まれて本文が広がったことを見せる
    <div
      className={`${collapsed ? mainWithCollapsedAsideClass : mainWithAsideClass} motion-safe:transition-[grid-template-columns] motion-safe:duration-slow motion-safe:ease-in-out`}
    >
      <form id={formId} onSubmit={onSubmit} className="flex min-w-0 flex-col gap-8">
        {children}
      </form>
      {/* 右の列を aside が 2 行分取るので、保存の行は左の列の 2 行目に入る。
          閉じた帯は罫線を列の高さに伸ばし、帯の中身だけを画面の上に残す */}
      <aside
        aria-labelledby={asideHeadingId}
        className={`${collapsed ? collapsedAsideColumnClass : asideColumnClass} gap-6 col-start-2 row-span-2 row-start-1`}
      >
        {collapsible &&
          (collapsed ? (
            // 閉じた直後の列はまだ開いた幅なので、帯の幅に固定して右に寄せ、開閉ボタンを開いたときと同じ右端に置いたままにする
            <div className="sticky top-4 -mt-2 flex w-9 flex-col items-center gap-3 self-end">
              {toggle}
              {collapsedSummary}
            </div>
          ) : (
            <div className="absolute -top-2 right-0">{toggle}</div>
          ))}
        {/* 開くときに狭い列で折り返し直さないよう、中身は開いた列の幅（20rem から左の余白と罫線を除く）に固定し、
            列の幅が動いている間に列の外へはみ出す分を切る。フォーカスの枠（4px）は切らないよう、切る線をその分外に置く
            （sticky の aside で切ると overflow-clip-margin が効かないので、その内側で切る） */}
        <div
          id={asideContentId}
          className={`overflow-clip [overflow-clip-margin:0.25rem] ${collapsed ? "hidden" : ""}`}
        >
          <div className="flex w-[calc(20rem-1.5rem-1px)] flex-col gap-6">
            {/* 開閉ボタンは見出しの行の右端に重なるので、線をボタンの手前で止める */}
            {variant === "marked" ? (
              <MarkedHeading id={asideHeadingId} className={collapsible ? "pr-11" : ""}>
                {asideLabel}
              </MarkedHeading>
            ) : (
              // 左の FormSection（plain）と同じ上の線と余白を付け、左右の見出しの高さをそろえる
              <SectionHeading
                id={asideHeadingId}
                className={`border-t border-border pt-4 ${sectionTitleClass}`}
              >
                {asideLabel}
              </SectionHeading>
            )}
            {aside}
          </div>
        </div>
      </aside>
      <FormFooter>{footer}</FormFooter>
    </div>
  );
};

/** 穴埋めの記号の説明。画面には置かず、各入力欄の ? から出す */
export const placeholderHelp = (label: string): FieldHelp => ({
  label: `${label}の穴埋めの記号`,
  content: (
    <div className="flex flex-col gap-1">
      <p>{LEFTOVER_MARKERS_HELP.title}</p>
      <ul className="list-disc pl-4">
        {LEFTOVER_MARKERS_HELP.markers.map((marker) => (
          <li key={marker}>{marker}</li>
        ))}
      </ul>
    </div>
  ),
});

const STEPS_HELP = placeholderHelp("再現手順");

interface EditorFields extends FieldValues {
  notFound?: boolean;
  severity?: Severity;
  feasibility?: Feasibility;
}

interface SectionProps<T extends EditorFields, TOut extends FieldValues> {
  form: UseFormReturn<T, unknown, TOut>;
  onUploadingChange: (uploading: boolean) => void;
}

/** 未検出の切り替え、被害度 × 実現度、評価の理由。未検出では評価の欄を出さない（報告書にも出ない） */
export function RiskEvaluationSection<T extends EditorFields, TOut extends FieldValues>({
  form: { control, register },
  onUploadingChange,
}: SectionProps<T, TOut>) {
  const notFound = useWatch({ control, name: "notFound" as Path<T> });
  return (
    <FormSection title="リスク評価" variant="marked">
      <CheckboxField
        label="発見されなかった脆弱性として扱う"
        {...register("notFound" as Path<T>)}
      />
      <AnimatedSlot parentGap={4} side="top">
        {!notFound && (
          <div className="flex flex-col gap-4">
            <RiskMatrixField control={control} />
            <MarkdownField
              control={control}
              name={"severityReason" as Path<T>}
              label="被害度の理由"
              help={placeholderHelp("被害度の理由")}
              minRows={2}
              onUploadingChange={onUploadingChange}
            />
            <MarkdownField
              control={control}
              name={"feasibilityReason" as Path<T>}
              label="実現度の理由"
              help={placeholderHelp("実現度の理由")}
              minRows={2}
              onUploadingChange={onUploadingChange}
            />
          </div>
        )}
      </AnimatedSlot>
    </FormSection>
  );
}

/**
 * 説明・再現手順・対策方法・補足。再現手順は未検出でも報告書に出るので常に出し、
 * 対策方法は報告書に出ないので隠す（値は残して送る）
 */
export function ContentSection<T extends EditorFields, TOut extends FieldValues>({
  form: { control },
  onUploadingChange,
}: SectionProps<T, TOut>) {
  const notFound = useWatch({ control, name: "notFound" as Path<T> });
  return (
    <FormSection title="内容" variant="marked">
      <MarkdownField
        control={control}
        name={"description" as Path<T>}
        label="説明"
        help={placeholderHelp("説明")}
        minRows={6}
        onUploadingChange={onUploadingChange}
      />
      <fieldset>
        <legend className="mb-2 flex items-center gap-1">
          <span className={labelTextClass}>再現手順</span>
          <HelpTooltip label={STEPS_HELP.label}>{STEPS_HELP.content}</HelpTooltip>
        </legend>
        <StepListField control={control} onUploadingChange={onUploadingChange} />
      </fieldset>
      <AnimatedSlot parentGap={4} side="top">
        {!notFound && (
          <MarkdownField
            control={control}
            name={"solutions" as Path<T>}
            label="対策方法"
            help={placeholderHelp("対策方法")}
            minRows={3}
            onUploadingChange={onUploadingChange}
          />
        )}
      </AnimatedSlot>
      <MarkdownField
        control={control}
        name={"otherRemarks" as Path<T>}
        label="補足"
        help={placeholderHelp("補足")}
        minRows={3}
        onUploadingChange={onUploadingChange}
      />
    </FormSection>
  );
}

export function ReferencesSection<T extends EditorFields, TOut extends FieldValues>({
  form: { control },
}: Pick<SectionProps<T, TOut>, "form">) {
  return (
    <FormSection title="参考文献" variant="marked">
      <div className="min-w-0">
        <ReferenceListField control={control} />
      </div>
    </FormSection>
  );
}
