import {
  canProgress,
  FINDING_STATUS_LABELS,
  type FindingStatus,
  findingStatusValues,
  getNextStatus,
  type ProgressAction,
  type ProgressRole,
  progressRoles,
} from "@riskarm/shared";
import { ArrowRight, Undo2 } from "lucide-react";
import type React from "react";
import { useEffect, useState } from "react";
import { ApiError } from "../../../shared/api/client";
import { Button } from "../../../shared/components/button";
import { ComboboxField, type ComboboxOption } from "../../../shared/components/combobox-field";
import { FindingRiskTerms } from "../../../shared/components/finding-content/finding-overview";
import { FieldWithSaveStatus, useSaveStatus } from "../../../shared/components/save-status";
import {
  labelClass,
  labelTextClass,
  metaListClass,
  warningBoxClass,
} from "../../../shared/components/styles";
import { animateChildren } from "../../../shared/utils/animate-children";
import { useAuth } from "../../auth/auth-context";
import { useUserOptionsQuery } from "../../users/use-users";
import type { Finding } from "../api";
import {
  useAssignFindingMutation,
  useAssignReviewerMutation,
  useProgressFindingMutation,
} from "../use-findings";

/** 次の段階へ進めるボタンの文言。行き先の段階ごとに、進めた結果を書く */
const NEXT_ACTION_LABELS: Record<Exclude<FindingStatus, "NOT_STARTED">, string> = {
  WIP: "診断を開始",
  COMPLETED: "レビューを依頼",
  REVIEWED: "レビューを完了",
};

const ROLE_LABELS: Record<ProgressRole, string> = { assignee: "担当者", reviewer: "レビュアー" };

/** 進捗を動かせない人に示す理由。動かせる役割を挙げ、その役割が全員未割当なら未割当を示す */
function progressBlockedReason(
  finding: Pick<Finding, "status" | "assignedUserId" | "reviewerUserId">,
  action: ProgressAction,
): string {
  const roles = progressRoles(finding.status, action);
  const userIdOf: Record<ProgressRole, number | null> = {
    assignee: finding.assignedUserId,
    reviewer: finding.reviewerUserId,
  };
  if (roles.length > 0 && roles.every((role) => userIdOf[role] === null)) {
    return `${roles.map((role) => ROLE_LABELS[role]).join("・")}が未割当です`;
  }
  const who = [...roles.map((role) => ROLE_LABELS[role]), "管理者"].join("・");
  return `${who}が${action === "next" ? "進められます" : "戻せます"}`;
}

const UNASSIGNED = "";

interface FindingMetaFieldsProps {
  finding: Finding;
  /**
   * 保存ボタンのあるフォームの横（編集画面）に置く。即時保存の案内を出し、進捗のボタンを secondary にし
   * （primary は保存だけ）、保存済みの危険度を隠す（編集中の値はフォームが示す）
   */
  inForm?: boolean;
  /** 進捗を動かせない画面側の理由（フォームに未保存の変更がある、など） */
  progressDisabledReason?: string;
  /** 進捗・担当者・レビュアーの変更で送るバージョン。省略すると finding.version */
  getVersion?: () => number;
  /** 進捗・担当者・レビュアーの変更を保存できた。sentVersion は送ったバージョン */
  onUpdated?: (updated: Finding, sentVersion: number) => void;
  /**
   * 渡すと、進捗・担当者・レビュアーの変更の競合（409）を通知せずにこれを呼ぶ。
   * 返した Promise が終わるまで保存中として扱う（押したボタンは処理中の表示のままフォーカスを残す）
   */
  onConflict?: () => Promise<void> | void;
  /** 画面側の処理中（削除・フォームの保存など）。変更を受け付けない */
  disabled?: boolean;
  /** 進捗・担当者・レビュアーの保存中かどうかが変わった */
  onBusyChange?: (busy: boolean) => void;
}

/**
 * Finding の進捗・担当者・レビュアー・危険度。詳細画面・一覧のパネル・編集画面の横に置く。
 * 担当者・レビュアーは選んだ時点で保存する。変更できるのは権限のある人だけで、ほかの人には名前を示す
 */
export const FindingMetaFields: React.FC<FindingMetaFieldsProps> = ({
  finding,
  inForm = false,
  progressDisabledReason,
  getVersion = () => finding.version,
  onUpdated,
  onConflict,
  disabled = false,
  onBusyChange,
}) => {
  const { user } = useAuth();
  const { data: users = [] } = useUserOptionsQuery();
  const conflictHandled = onConflict !== undefined;
  const progressMutation = useProgressFindingMutation(finding.id, { conflictHandled });
  const assignMutation = useAssignFindingMutation(finding.id, { conflictHandled });
  const reviewerMutation = useAssignReviewerMutation(finding.id, { conflictHandled });
  const assigneeStatus = useSaveStatus();
  const reviewerStatus = useSaveStatus();

  // 競合を画面側が処理している間。進捗のボタンで起きたなら、そのボタンを処理中のままにする
  const [resolvingConflict, setResolvingConflict] = useState<{ progress?: ProgressAction } | null>(
    null,
  );
  const saving =
    resolvingConflict !== null ||
    progressMutation.isPending ||
    assignMutation.isPending ||
    reviewerMutation.isPending;
  const busy = disabled || saving;
  useEffect(() => onBusyChange?.(saving), [onBusyChange, saving]);
  const pendingProgress = progressMutation.isPending
    ? progressMutation.variables?.action
    : resolvingConflict?.progress;

  const actor = { id: user?.id ?? 0, isAdmin: !!user?.isAdmin };
  const editable = !finding.deleted;
  const nextStatus = getNextStatus(finding.status, "next");
  const prevStatus = getNextStatus(finding.status, "prev");
  // 権限が無くても、押せないことと理由が分かるようボタンは出す
  const blockedReason = (action: ProgressAction) =>
    canProgress(finding.status, action, actor, finding)
      ? progressDisabledReason
      : progressBlockedReason(finding, action);
  const canChangeAssignee = editable && actor.isAdmin;
  // レビュアーは担当者も選べる（サーバーの assign-reviewer と同じ規則）
  const canChangeReviewer =
    editable &&
    (actor.isAdmin || (finding.assignedUserId !== null && finding.assignedUserId === actor.id));
  // レビューを依頼する段階でレビュアーがいなければ、誰もレビューできない
  const reviewerMissing =
    editable &&
    finding.reviewerUserId === null &&
    (finding.status === "WIP" || finding.status === "COMPLETED");

  const handleConflict = async (error: Error, progress?: ProgressAction) => {
    if (!(onConflict && error instanceof ApiError && error.status === 409)) return;
    setResolvingConflict({ progress });
    try {
      await onConflict();
    } finally {
      setResolvingConflict(null);
    }
  };

  const assign = (value: string) => {
    const assignedUserId = toUserId(value);
    if (assignedUserId === finding.assignedUserId) return;
    const version = getVersion();
    assignMutation.mutate(
      { assignedUserId, version },
      {
        onSuccess: (updated) => {
          assigneeStatus.markSaved();
          onUpdated?.(updated, version);
        },
        onError: (error) => handleConflict(error),
      },
    );
  };

  const assignReviewer = (value: string) => {
    const reviewerUserId = toUserId(value);
    if (reviewerUserId === finding.reviewerUserId) return;
    const version = getVersion();
    reviewerMutation.mutate(
      { reviewerUserId, version },
      {
        onSuccess: (updated) => {
          reviewerStatus.markSaved();
          onUpdated?.(updated, version);
        },
        onError: (error) => handleConflict(error),
      },
    );
  };

  const progress = (action: ProgressAction) => {
    const version = getVersion();
    progressMutation.mutate(
      { action, version },
      {
        onSuccess: (updated) => onUpdated?.(updated, version),
        onError: (error) => handleConflict(error, action),
      },
    );
  };

  // 詳細画面には保存ボタンが無いので示さない。何も変えられない人にも示さない
  const showsImmediateSave =
    inForm &&
    editable &&
    (canChangeAssignee ||
      canChangeReviewer ||
      canProgress(finding.status, "next", actor, finding) ||
      canProgress(finding.status, "prev", actor, finding));

  return (
    <div className="flex flex-col gap-6">
      {/* aside の見出しの補足なので、gap-6 から 16px 詰めて見出しとの間を 8px にする */}
      {showsImmediateSave && (
        <p className="-mt-4 text-xs text-text-secondary">変更はすぐに保存されます</p>
      )}
      <fieldset className="flex min-w-0 flex-col gap-3">
        <legend className={`mb-3 ${labelTextClass}`}>進捗</legend>
        {/* 別の Finding へ移ったときは作り直し、今の段階のマーカーを動かさない */}
        <ProgressSteps key={finding.id} status={finding.status} numbered={inForm} />
        {/*
          「レビュアーが未割当です」と操作のボタンの出入りを動かし、下の要素が押し下げられる理由と、戻すボタンの出入りで隣のボタンの位置が急に変わらないことを見せる。
          auto-animate が動かすのは直接の子と親の高さだけなので、動かす要素を 1 つの親にまとめる（入れ子にすると親の高さの行き先がずれる）。
          flex の列では高さを動かす間に子が縮むので grid にする。知らせとボタンの間は今までどおり 12px（gap-2 + 知らせの mb-1。消える知らせは absolute になるので余白が流れに影響しない）、何も無いときは隠して gap を空けない
        */}
        <div ref={animateChildren} className="grid gap-2 empty:hidden [&>p:not(:last-child)]:mb-1">
          {reviewerMissing && (
            <p className={`${warningBoxClass} text-sm text-warning-text`}>レビュアーが未割当です</p>
          )}
          {editable && nextStatus && nextStatus !== "NOT_STARTED" && (
            <Button
              variant={inForm ? "secondary" : "primary"}
              icon={ArrowRight}
              onClick={() => progress("next")}
              disabled={busy && pendingProgress !== "next"}
              disabledReason={blockedReason("next")}
              pending={pendingProgress === "next"}
            >
              {NEXT_ACTION_LABELS[nextStatus]}
            </Button>
          )}
          {editable && prevStatus && (
            <Button
              variant="secondary"
              size="sm"
              icon={Undo2}
              onClick={() => progress("prev")}
              disabled={busy && pendingProgress !== "prev"}
              disabledReason={blockedReason("prev")}
              pending={pendingProgress === "prev"}
            >
              {FINDING_STATUS_LABELS[prevStatus]}に戻す
            </Button>
          )}
        </div>
      </fieldset>

      <div className="flex flex-col gap-4">
        <UserField
          label="担当者"
          editable={canChangeAssignee}
          options={userOptions(users, finding.assignedUserId, finding.reviewerUserId)}
          value={finding.assignedUserId}
          name={finding.assignedUser?.username}
          onChange={assign}
          disabled={disabled}
          saving={saving}
          saveStatus={assigneeStatus.element}
        />
        <UserField
          label="レビュアー"
          editable={canChangeReviewer}
          options={userOptions(users, finding.reviewerUserId, finding.assignedUserId)}
          value={finding.reviewerUserId}
          name={finding.reviewerUser?.username}
          onChange={assignReviewer}
          disabled={disabled}
          saving={saving}
          saveStatus={reviewerStatus.element}
        />
      </div>

      {/* 編集画面では隣のフォームが編集中の値を示すので、保存済みの値を並べない */}
      {!inForm && (
        <dl className={metaListClass}>
          <FindingRiskTerms finding={finding} />
        </dl>
      )}
    </div>
  );
};

const toUserId = (value: string): number | null => (value === UNASSIGNED ? null : Number(value));

/**
 * 先頭に「未割当」を置き、もう一方の役割で選ばれている人は除く。
 * 今の値は残す（管理者は担当者をそのままレビュアーにでき、両方が同じ人のことがある）
 */
function userOptions(
  users: readonly { id: number; label: string }[],
  ownUserId: number | null,
  otherRoleUserId: number | null,
): ComboboxOption[] {
  return [
    { value: UNASSIGNED, label: "未割当" },
    ...users
      .filter((u) => u.id !== otherRoleUserId || u.id === ownUserId)
      .map((u) => ({ value: String(u.id), label: u.label })),
  ];
}

const UserField: React.FC<{
  label: string;
  editable: boolean;
  options: readonly ComboboxOption[];
  value: number | null;
  /** 変更できない人に見せる名前 */
  name: string | undefined;
  onChange: (value: string) => void;
  disabled: boolean;
  /** 進捗・担当者・レビュアーの保存中と、その競合の処理中。フォーカスを残したまま開けなくする */
  saving: boolean;
  saveStatus: React.ReactElement;
}> = ({ label, editable, options, value, name, onChange, disabled, saving, saveStatus }) =>
  editable ? (
    <FieldWithSaveStatus status={saveStatus}>
      <ComboboxField
        label={label}
        options={options}
        value={value === null ? UNASSIGNED : String(value)}
        onChange={onChange}
        disabled={disabled}
        aria-disabled={saving}
      />
    </FieldWithSaveStatus>
  ) : (
    <UserName label={label} name={name} />
  );

const UserName: React.FC<{ label: string; name: string | undefined }> = ({ label, name }) => (
  <div>
    <span className={labelClass}>{label}</span>
    <span className="text-sm text-text-primary wrap-anywhere">{name ?? "未割当"}</span>
  </div>
);

/** 進捗の段階の番号（01–04）。編集・作成画面の段階の表示と、折りたたんだ帯で使う */
const stepNumber = (status: FindingStatus) =>
  String(findingStatusValues.indexOf(status) + 1).padStart(2, "0");

const stepNumberClass = "text-sm font-semibold tracking-wider tabular-nums";

// anchor positioning に対応しないブラウザでは、マーカーの代わりに今の段階の要素に帯と背景を付ける。
// 帯の描き方は selection-bar-bottom のクラス名で決まるので、このクラスは常に付けて selection-bar-on だけを切り替える
const currentStepFallbackClass =
  "selection-bar-bottom no-anchor:selection-bar-on no-anchor:bg-selected";

/**
 * 進捗の段階。今の段階だけに帯と背景を付ける（押せない表示）。
 * 帯と背景は 1 つのマーカーにまとめ、段階が変わると新しい段階まで横に動かして、進めたのか戻したのかを見せる。
 * 20rem の列では 4 等分すると長い名前どうしが接するので、名前の幅に余白を加えて分ける。
 * numbered は編集・作成画面の意匠で、名前の上に段階の番号を出す
 */
const ProgressSteps: React.FC<{ status: FindingStatus; numbered?: boolean }> = ({
  status: currentStatus,
  numbered = false,
}) => (
  <div className="relative isolate">
    <ol className="flex border-b border-border text-xs">
      {findingStatusValues.map((status) => {
        const current = status === currentStatus;
        return (
          <li
            key={status}
            aria-current={current ? "step" : undefined}
            // 押せない表示なので、ホバーの帯を出さない
            data-no-hover-bar={current ? "" : undefined}
            className={`flex grow flex-col items-center gap-0.5 px-2 py-1.5 whitespace-nowrap ${current ? `marker-anchor font-medium text-text-primary ${currentStepFallbackClass}` : "text-text-secondary"}`}
          >
            {/* 順序は ol が伝えるので、番号は読み上げない */}
            {numbered && (
              <span className={stepNumberClass} aria-hidden="true">
                {stepNumber(status)}
              </span>
            )}
            {FINDING_STATUS_LABELS[status]}
          </li>
        );
      })}
    </ol>
    <span
      className="anchored-marker -z-10 border-b-2 border-accent-strong bg-selected forced-colors:hidden"
      aria-hidden="true"
    />
  </div>
);

/** 折りたたんだ右の列の帯に出す今の段階。番号は横書き、名前は縦書き */
export const CollapsedProgressSummary: React.FC<{ status: FindingStatus }> = ({ status }) => (
  <p className="flex flex-col items-center gap-2 text-sm text-text-secondary">
    <span className="sr-only">進捗 </span>
    <span className={`${stepNumberClass} text-text-primary`} aria-hidden="true">
      {stepNumber(status)}
    </span>
    <span className="vertical-label">{FINDING_STATUS_LABELS[status]}</span>
  </p>
);

/** 作成画面の右の列。作成した直後の進捗・担当者・レビュアー（サーバーの作成と同じ値）を示す */
export const NewFindingMetaFields: React.FC<{ assigneeName: string | undefined }> = ({
  assigneeName,
}) => (
  <div className="flex flex-col gap-6">
    <fieldset className="flex min-w-0 flex-col gap-3">
      <legend className={`mb-3 ${labelTextClass}`}>進捗</legend>
      <ProgressSteps status="NOT_STARTED" numbered />
    </fieldset>
    <div className="flex flex-col gap-4">
      <UserName label="担当者" name={assigneeName} />
      <UserName label="レビュアー" name={undefined} />
    </div>
  </div>
);
