import type React from "react";
import { useId } from "react";
import { SectionContent, SectionHeading } from "./section-heading";
import { sectionTitleClass } from "./styles";

/**
 * 長いフォームの節。上の線と見出しで区切り、入力中の節には左端に帯を付ける。
 * variant="marked" は Finding・テンプレートの編集・作成画面の意匠で、
 * 上の線の代わりに見出しの前の accent-band の四角と、見出しの右に伸びる線で区切る。
 *
 * @example
 * <FormSection title="リスク評価" variant="marked">
 *   <CheckboxField … />
 *   <RiskMatrixField control={control} />
 * </FormSection>
 */
export const FormSection: React.FC<{
  title: string;
  children: React.ReactNode;
  variant?: "plain" | "marked";
}> = ({ title, children, variant = "plain" }) => {
  const headingId = useId();
  const marked = variant === "marked";
  return (
    <section
      aria-labelledby={headingId}
      // 節は押せないので、ホバーでは帯を出さない
      data-no-hover-bar
      className={`selection-bar-start focus-within:selection-bar-on flex min-w-0 flex-col gap-4 pl-4 ${
        marked ? "" : "border-t border-border pt-4"
      }`}
    >
      {marked ? (
        <MarkedHeading id={headingId}>{title}</MarkedHeading>
      ) : (
        <SectionHeading id={headingId} className={sectionTitleClass}>
          {title}
        </SectionHeading>
      )}
      <SectionContent>{children}</SectionContent>
    </section>
  );
};

/**
 * variant="marked" の見出しの行。見出しの前に accent-band の四角、右に行の端まで伸びる線を置く。
 * Finding・テンプレートの編集・作成画面の aside の見出しにも使う。className は行に付く
 */
export const MarkedHeading: React.FC<{
  id?: string;
  children: React.ReactNode;
  className?: string;
}> = ({ id, children, className = "" }) => (
  <div className={`flex items-center gap-3 ${className}`}>
    <span className="size-3 shrink-0 bg-accent-band" aria-hidden="true" />
    <SectionHeading id={id} className={sectionTitleClass}>
      {children}
    </SectionHeading>
    <span className="h-px flex-1 bg-border-strong" aria-hidden="true" />
  </div>
);

/**
 * 保存の行。保存する範囲の下端に置き、ボタンは右寄せで primary を右端に置く。
 * status（useSaveResultStatus の element など）は左端に置く。
 * 既定ではページの下端に貼り付き、下の内容が透けないよう背景を塗る。
 * パネルの中など、範囲が短い場所では sticky={false} にする
 */
export const FormFooter: React.FC<{
  children: React.ReactNode;
  status?: React.ReactNode;
  sticky?: boolean;
}> = ({ children, status, sticky = true }) => (
  <div
    // ページのスクロールでフォーカスした欄がこの行に隠れないよう、index.css が下端に余白を取る
    data-form-footer={sticky || undefined}
    className={`flex flex-wrap items-center justify-end gap-3 ${
      sticky ? "sticky bottom-0 z-10 border-t border-border bg-surface py-3" : ""
    }`}
  >
    {status && <div className="mr-auto">{status}</div>}
    {children}
  </div>
);
