import {
  calculateRiskLevel,
  Feasibility,
  feasibilityValues,
  type RiskLevel,
  riskLevelValues,
  Severity,
  severityValues,
} from "@riskarm/shared";
import { ChevronsRight, X } from "lucide-react";
import type React from "react";
import { useId } from "react";
import { type Control, type FieldValues, type Path, useController } from "react-hook-form";
import { SelectField } from "../field";

// 選んだセルは塗りつぶして黒い文字にする（どの危険度の色の上でも AA を満たす）。
// ほかのセルは背景だけを薄め、文字はテーマの文字色にする。ホバーでは背景を少し濃くする
const cellColors: Record<RiskLevel, string> = {
  緊急: "bg-risk-critical/20 hover:bg-risk-critical/40 has-checked:bg-risk-critical",
  高: "bg-risk-high/20 hover:bg-risk-high/40 has-checked:bg-risk-high",
  中: "bg-risk-medium/20 hover:bg-risk-medium/40 has-checked:bg-risk-medium",
  低: "bg-risk-low/20 hover:bg-risk-low/40 has-checked:bg-risk-low",
  その他: "bg-risk-other/20 hover:bg-risk-other/40 has-checked:bg-risk-other",
};

interface RiskFields extends FieldValues {
  severity?: Severity;
  feasibility?: Feasibility;
}

/** 軸の名前と目盛り、選択欄のラベルに使う小さく字間の広いラベル */
const consoleLabelClass = "text-xs font-medium tracking-wider text-text-secondary";

// 既定のラベルの行は text-sm の行の高さで、text-xs の文字が下に寄る。block にして行を文字の高さに縮め、
// 読み取り表示の上端とラベルの文字の上端をそろえる
const selectLabelClass = `block ${consoleLabelClass}`;

// 選んだセルは内側の枠と太字、フォーカスは外側の ring で示し、2つを重ねない。
// 内側の枠はマトリクスに 1 つのマーカー（selectedCellMarkerClass）で描く。anchor positioning に対応しないブラウザではセルの outline で描く。
// 強制カラーモードでは ring（box-shadow）が消えるので、選択は border、フォーカスは外側の outline にする
const cellClass =
  "flex h-10 w-14 cursor-pointer items-center justify-center text-sm font-semibold text-text-primary transition-colors duration-fast has-checked:font-bold has-checked:text-black not-forced-colors:no-anchor:has-checked:outline-2 not-forced-colors:no-anchor:has-checked:-outline-offset-2 not-forced-colors:no-anchor:has-checked:outline-black has-focus-visible:ring-2 has-focus-visible:ring-focus has-focus-visible:ring-offset-2 has-focus-visible:ring-offset-surface forced-colors:has-checked:border-4 forced-colors:has-checked:border-[Highlight] forced-colors:has-focus-visible:outline-2 forced-colors:has-focus-visible:outline-offset-2";

// 選んだセルの内側の黒い枠。選んだセルまで動かし、どちらの軸がどちらへ動いたかを見せる。強制カラーモードではセルの border で示す
const selectedCellMarkerClass = "anchored-marker border-2 border-black forced-colors:hidden";

// 目盛りの色を変える遅延（ms）。塗る目盛りは下から、消す目盛りは上から順に変え、危険度が上がったか下がったかと幅を見せる。
// 遷移（duration-normal）と合わせて 300ms に収める
const gaugeStepDelayClasses = [
  "motion-safe:delay-0",
  "motion-safe:delay-25",
  "motion-safe:delay-50",
  "motion-safe:delay-75",
  "motion-safe:delay-100",
];

/** 選択欄の間に置く、被害度 × 実現度 » 危険度の式の記号。グリッドの 2 行目（選択欄の行）の中央に置く */
const OperatorIcon: React.FC<{ icon: typeof X }> = ({ icon: Icon }) => (
  <div className="row-start-2 flex items-center">
    <Icon className="size-4 text-text-secondary" aria-hidden="true" />
  </div>
);

// 読み取り表示の値の文字・左の帯・目盛りの色。暗い面（readout-surface）の上で AA を満たす
const readoutColors: Record<RiskLevel, { text: string; band: string; fill: string }> = {
  緊急: { text: "text-risk-critical", band: "border-l-risk-critical", fill: "bg-risk-critical" },
  高: { text: "text-risk-high", band: "border-l-risk-high", fill: "bg-risk-high" },
  中: { text: "text-risk-medium", band: "border-l-risk-medium", fill: "bg-risk-medium" },
  低: { text: "text-risk-low", band: "border-l-risk-low", fill: "bg-risk-low" },
  その他: { text: "text-risk-other", band: "border-l-risk-other", fill: "bg-risk-other" },
};

const riskLevelValuesAscending = [...riskLevelValues].reverse();

/**
 * 危険度の読み取り表示。暗い面に小さなラベルと大きな値を置き、ラベルの右の目盛りは緊急を 5、その他を 1 として段階を示す。
 * マトリクスの radio の名前に危険度を含めるので、変化を読み上げる status にはしない
 */
const RiskReadout: React.FC<{ level: RiskLevel }> = ({ level }) => {
  const colors = readoutColors[level];
  const rank = riskLevelValues.indexOf(level);
  return (
    <dl
      className={`dot-grid row-span-2 flex w-28 flex-col justify-between border border-l-4 border-readout-border bg-readout-surface px-3 py-2 ${colors.band}`}
    >
      <dt className="flex items-center justify-between text-xs font-medium tracking-wider text-readout-text">
        危険度
        <span className="flex gap-0.5" aria-hidden="true">
          {riskLevelValuesAscending.map((step, fromBottom) => {
            const filled = riskLevelValues.indexOf(step) >= rank;
            const delay =
              gaugeStepDelayClasses[
                filled ? fromBottom : gaugeStepDelayClasses.length - 1 - fromBottom
              ];
            return (
              <span
                key={step}
                className={`h-2.5 w-1 motion-safe:transition-colors motion-safe:duration-normal ${delay} ${filled ? colors.fill : "bg-readout-muted"}`}
              />
            );
          })}
        </span>
      </dt>
      <dd className={`text-2xl leading-none font-bold ${colors.text}`}>{level}</dd>
    </dl>
  );
};

/**
 * 被害度（横）× 実現度（縦）のマトリクスと、その右に横 1 行の [被害度] × [実現度] » [危険度]。
 * マトリクスのセルを選ぶとフォームの severity と feasibility をまとめて設定し、選択欄は同じ値を 1 つずつ変える。
 * 20 個から1つを選ぶのでマトリクスは radio にする（Tab で1回止まり、矢印キーで移動する）。軸の向きは報告書の表と同じ。
 * 幅が足りなければ（プレビューのパネルを開いた編集画面など）行をマトリクスの下へ送る
 *
 * @example
 * <RiskMatrixField control={form.control} />
 */
export function RiskMatrixField<T extends RiskFields, TOut extends FieldValues>({
  control,
}: {
  control: Control<T, unknown, TOut>;
}) {
  const name = useId();
  const severityField = useController({ control, name: "severity" as Path<T> });
  const feasibilityField = useController({ control, name: "feasibility" as Path<T> });
  const severity: Severity = severityField.field.value ?? Severity.OTHER;
  const feasibility: Feasibility = feasibilityField.field.value ?? Feasibility.IMPOSSIBLE;
  const select = (nextSeverity: Severity, nextFeasibility: Feasibility) => {
    severityField.field.onChange(nextSeverity);
    feasibilityField.field.onChange(nextFeasibility);
  };

  // radio は既定では矢印キーで DOM の前後へ移るので、上下は実現度、左右は被害度を動かす
  const handleKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    const step = ARROW_STEPS[event.key];
    const target = event.target as HTMLElement;
    const sIndex = Number(target.dataset.severityIndex);
    const fIndex = Number(target.dataset.feasibilityIndex);
    if (!step || Number.isNaN(sIndex) || Number.isNaN(fIndex)) return;
    event.preventDefault();
    const nextS = severityValues[sIndex + step.severity];
    const nextF = feasibilityValues[fIndex + step.feasibility];
    if (!nextS || !nextF) return;
    select(nextS, nextF);
    event.currentTarget
      .querySelector<HTMLInputElement>(
        `[data-severity-index="${sIndex + step.severity}"][data-feasibility-index="${fIndex + step.feasibility}"]`,
      )
      ?.focus();
  };

  return (
    <fieldset className="flex flex-wrap items-start gap-x-6 gap-y-4">
      <legend className="sr-only">被害度と実現度</legend>
      {/* フォーカスの ring（offset 2px + 太さ 2px）が端のセルで切れない余白を取る */}
      {/* biome-ignore lint/a11y/noStaticElementInteractions: 中の radio のキー操作をまとめて受ける */}
      <div className="corner-ticks relative p-2" onKeyDown={handleKeyDown}>
        <table className="border-separate border-spacing-1">
          <thead>
            <tr>
              <td colSpan={2} />
              <th
                scope="colgroup"
                colSpan={severityValues.length}
                className={`pb-1 ${consoleLabelClass}`}
              >
                被害度
              </th>
            </tr>
            <tr>
              <td colSpan={2} />
              {severityValues.map((s) => (
                <th key={s} scope="col" className={consoleLabelClass}>
                  {s}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {feasibilityValues.map((f, fIndex) => (
              <tr key={f}>
                {fIndex === 0 && (
                  <th
                    scope="rowgroup"
                    rowSpan={feasibilityValues.length}
                    className={`pr-1 align-middle ${consoleLabelClass}`}
                  >
                    <span className="vertical-label">実現度</span>
                  </th>
                )}
                <th scope="row" className={`pr-1 text-right ${consoleLabelClass}`}>
                  {f}
                </th>
                {severityValues.map((s, sIndex) => {
                  const level = calculateRiskLevel(s, f);
                  const checked = s === severity && f === feasibility;
                  return (
                    <td key={s} className="p-0">
                      <label
                        className={`${cellClass} ${cellColors[level]} ${checked ? "marker-anchor" : ""}`}
                      >
                        <input
                          type="radio"
                          name={name}
                          className="sr-only"
                          checked={checked}
                          data-severity-index={sIndex}
                          data-feasibility-index={fIndex}
                          aria-label={`被害度 ${s}・実現度 ${f}（危険度 ${level}）`}
                          onChange={() => select(s, f)}
                          onBlur={severityField.field.onBlur}
                        />
                        {level}
                      </label>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
        <span className={selectedCellMarkerClass} aria-hidden="true" />
      </div>
      {/*
        上端をマトリクスの容器の余白（p-2）にそろえる。行の中では折り返さず、幅が足りなければ行ごとマトリクスの下へ送る。
        選択欄の ラベル・欄・エラー を subgrid の 3 行に置き、記号は 2 行目の中央、読み取り表示は 1〜2 行目に広げて、
        エラーが出ても欄と読み取り表示の下端をそろえる
      */}
      <div className="grid grid-flow-col grid-rows-[auto_auto_auto] gap-x-2 pt-2">
        <SelectField
          label={<span className={selectLabelClass}>被害度</span>}
          className="row-span-3 grid w-24 grid-rows-subgrid"
          ref={severityField.field.ref}
          value={severity}
          onChange={(event) => severityField.field.onChange(event.target.value)}
          onBlur={severityField.field.onBlur}
          error={severityField.fieldState.error?.message}
        >
          {severityValues.map((s) => (
            <option key={s} value={s}>
              {s}
            </option>
          ))}
        </SelectField>
        <OperatorIcon icon={X} />
        <SelectField
          label={<span className={selectLabelClass}>実現度</span>}
          className="row-span-3 grid w-24 grid-rows-subgrid"
          ref={feasibilityField.field.ref}
          value={feasibility}
          onChange={(event) => feasibilityField.field.onChange(event.target.value)}
          onBlur={feasibilityField.field.onBlur}
          error={feasibilityField.fieldState.error?.message}
        >
          {feasibilityValues.map((f) => (
            <option key={f} value={f}>
              {f}
            </option>
          ))}
        </SelectField>
        <OperatorIcon icon={ChevronsRight} />
        <RiskReadout level={calculateRiskLevel(severity, feasibility)} />
      </div>
    </fieldset>
  );
}

const ARROW_STEPS: Record<string, { severity: number; feasibility: number }> = {
  ArrowUp: { severity: 0, feasibility: -1 },
  ArrowDown: { severity: 0, feasibility: 1 },
  ArrowLeft: { severity: -1, feasibility: 0 },
  ArrowRight: { severity: 1, feasibility: 0 },
};
