import {
  AuthzTarget,
  authzCellKey,
  authzRoleLabel,
  endpointLabel,
  type FindingFlow,
} from "@riskarm/shared";
import { Link2 } from "lucide-react";
import type React from "react";
import { useState } from "react";
import { type Control, type UseFormSetValue, useFormState, useWatch } from "react-hook-form";
import { Link } from "react-router";
import { ApiError } from "../../../shared/api/client";
import { DeletedBadge } from "../../../shared/components/badge";
import { Button } from "../../../shared/components/button";
import { canEditFinding } from "../../../shared/components/finding-content/finding-overview";
import { fieldErrorClass, linkClass, metaTermClass } from "../../../shared/components/styles";
import { toast } from "../../../shared/components/toast";
import { domainPaths } from "../../../shared/domain-outlet";
import { useMountedRef } from "../../../shared/hooks/use-mounted-ref";
import { useAuth } from "../../auth/auth-context";
import type { Finding } from "../api";
import { type FindingLinks, linkedAuthzCells, rejectedTestItemIds } from "../finding-links";
import {
  emptyLocationRow,
  type FindingFormInput,
  fromLocationRows,
  toLocationRow,
} from "../schema";
import { useUpdateFindingLinksMutation } from "../use-findings";
import { FindingLinksDialog, TestItemTargetText } from "./finding-links-dialog";

interface FindingLinksSectionProps {
  domainId: number;
  links: FindingLinks;
  /** 認可のセルの表示に使う、エンドポイントとロールの表示名 */
  endpointName: (endpointId: number) => string;
  roleName: (roleId: number) => string;
  /** 紐づけを変えられない理由。ボタンを無効にして示す */
  editBlockedReason?: string;
  pending?: boolean;
  /** 保存する Finding のバージョン。「紐づけを編集」を押した時点の値を onApply に渡す */
  version?: number;
  /** 適用した紐づけと、編集を始めた時点のバージョン */
  onApply: (links: FindingLinks, version: number | undefined) => ApplyResult | Promise<ApplyResult>;
}

/** true ならダイアログを閉じる。rejectedTestItemIds なら開いたまま、その項目を削除済みとして示す */
type ApplyResult = boolean | { rejectedTestItemIds: readonly number[] };

/** 「紐づけを編集」を押した時点の内容。取り直しで links が変わっても、ダイアログはこの内容で開いたままにする */
interface EditingSnapshot {
  links: FindingLinks;
  version: number | undefined;
}

/** 紐づいている診断項目と認可のセルの一覧と、紐づけを編集するダイアログ */
export const FindingLinksSection: React.FC<FindingLinksSectionProps> = ({
  domainId,
  links,
  endpointName,
  roleName,
  editBlockedReason,
  pending = false,
  version,
  onApply,
}) => {
  const [editing, setEditing] = useState<EditingSnapshot | null>(null);
  const cells = linkedAuthzCells(links.locations);

  return (
    <div className="flex flex-col gap-3 text-sm">
      {links.testItems.length === 0 && cells.length === 0 ? (
        <p className="text-text-secondary">紐づいている診断項目・認可のセルはありません。</p>
      ) : (
        <dl className="flex flex-col gap-3">
          <div className="flex flex-col gap-1">
            <dt className={metaTermClass}>診断項目</dt>
            <dd>
              <LinkList
                items={links.testItems.map((item) => ({
                  key: String(item.id),
                  // 削除された項目は診断項目のタブに出ないので、リンクにしない
                  to: item.deleted ? undefined : `${domainPaths.tests(domainId)}?test=${item.id}`,
                  content: (
                    <>
                      {item.perspective.title} × <TestItemTargetText item={item} />
                    </>
                  ),
                }))}
              />
            </dd>
          </div>
          <div className="flex flex-col gap-1">
            <dt className={metaTermClass}>認可</dt>
            <dd>
              <LinkList
                items={cells.map((cell) => ({
                  key: authzCellKey(cell),
                  to: domainPaths.authzCell(domainId, cell),
                  content: (
                    <>
                      <span className="font-mono">{endpointName(cell.endpointId)}</span> ×{" "}
                      {authzRoleLabel({ name: roleName(cell.roleId), target: cell.target })}
                    </>
                  ),
                }))}
              />
            </dd>
          </div>
        </dl>
      )}
      <Button
        size="sm"
        variant="secondary"
        outline
        icon={Link2}
        className="self-start"
        disabledReason={editBlockedReason}
        onClick={() => setEditing({ links, version })}
      >
        紐づけを編集
      </Button>
      {editing && (
        <FindingLinksDialog
          domainId={domainId}
          initial={editing.links}
          pending={pending}
          onApply={async (next) => {
            const result = await onApply(next, editing.version);
            if (result === true) setEditing(null);
            return typeof result === "object" ? result.rejectedTestItemIds : undefined;
          }}
          onClose={() => setEditing(null)}
        />
      )}
    </div>
  );
};

export const LinkList: React.FC<{
  items: { key: string; to: string | undefined; content: React.ReactNode }[];
}> = ({ items }) =>
  items.length === 0 ? (
    <p className="text-text-secondary">-</p>
  ) : (
    <ul className="flex flex-col gap-1">
      {items.map((item) => (
        <li key={item.key} className="break-all">
          {item.to ? (
            <Link to={item.to} className={linkClass}>
              {item.content}
            </Link>
          ) : (
            <span className="inline-flex flex-wrap items-center gap-2 text-text-secondary">
              <span>{item.content}</span>
              <DeletedBadge />
            </span>
          )}
        </li>
      ))}
    </ul>
  );

/** 紐づけた遷移フロー。遷移フローのタブのパネルを開くリンクにする */
export const FindingFlowLinks: React.FC<{ domainId: number; flows: readonly FindingFlow[] }> = ({
  domainId,
  flows,
}) => (
  <div className="text-sm">
    <LinkList
      items={flows.map((flow) => ({
        key: String(flow.id),
        // 削除された遷移フローは一覧に出ないので、リンクにしない
        to: flow.deleted ? undefined : `${domainPaths.flows(domainId)}?flow=${flow.id}`,
        content: flow.name,
      }))}
    />
  </div>
);

/** 詳細画面とパネルの節。適用すると診断項目・発生箇所・遷移フローを1回の更新で保存する */
export const SavedFindingLinksSection: React.FC<{ finding: Finding }> = ({ finding }) => {
  const { user } = useAuth();
  const mutation = useUpdateFindingLinksMutation(finding.id);
  const mounted = useMountedRef();
  const locationOf = (endpointId: number) =>
    finding.locations.find((location) => location.endpointId === endpointId);
  const roleOf = (roleId: number) =>
    finding.locations.find((location) => location.role?.id === roleId)?.role;

  return (
    <FindingLinksSection
      domainId={finding.domainId}
      links={{
        testItems: finding.testItems,
        locations: finding.locations.map((location) => ({
          endpointId: location.endpointId,
          parameter: location.parameter,
          roleId: location.role?.id ?? null,
          target: location.role?.target ?? AuthzTarget.OWN,
        })),
        flowIds: finding.flows.map((flow) => flow.id),
      }}
      endpointName={(id) => {
        const location = locationOf(id);
        return location ? endpointLabel(location) : "";
      }}
      roleName={(id) => roleOf(id)?.name ?? ""}
      editBlockedReason={
        finding.deleted
          ? "削除されたFindingは変更できません"
          : canEditFinding(finding, user)
            ? undefined
            : "担当者・管理者が変更できます"
      }
      pending={mutation.isPending}
      version={finding.version}
      onApply={async ({ testItems, locations, flowIds }, version = finding.version) => {
        try {
          // 開いた後にほかの人が変えていれば競合（409）になり、取り直した内容を上書きしない
          await mutation.mutateAsync({
            testItemIds: testItems.map((item) => item.id),
            locations,
            flowIds,
            version,
          });
          return true;
        } catch (error) {
          // 紐づけられない項目はダイアログが示す。画面を離れた後なら通知で知らせる
          const rejected = rejectedTestItemIds(error);
          if (rejected) {
            if (!mounted.current) {
              toast.error("削除された診断項目が含まれるため紐づけは更新されていません");
            }
            return { rejectedTestItemIds: rejected };
          }
          // 競合したときは最新の内容を取り直すので、古い内容で選び直さないよう閉じる。
          // 通知とログは MutationCache が出す
          return error instanceof ApiError && error.status === 409;
        }
      }}
    />
  );
};

const REJECTED_TEST_ITEMS =
  "削除された診断項目は紐づけられません。「紐づけを編集」で外してください。";

const labelOf = (options: readonly { value: string; label: string }[], id: number) =>
  options.find((option) => option.value === String(id))?.label ?? "";

/**
 * 編集画面と作成画面の節。適用した紐づけはフォームの値（診断項目・発生箇所・遷移フロー）に入れ、保存はフォームで行う。
 * エンドポイントを選んでいない入力途中の行は残す
 */
export const FormFindingLinks: React.FC<{
  control: Control<FindingFormInput>;
  setValue: UseFormSetValue<FindingFormInput>;
  domainId: number;
  endpointOptions: readonly { value: string; label: string }[];
  roleOptions: readonly { value: string; label: string }[];
  /** 保存で紐づけられないと拒まれた診断項目 */
  rejectedTestItemIds: readonly number[];
}> = ({ control, setValue, domainId, endpointOptions, roleOptions, rejectedTestItemIds }) => {
  const [testItems = [], rows = [], flowIds = []] = useWatch({
    control,
    name: ["testItems", "locations", "flowIds"],
  });
  const { isSubmitted } = useFormState({ control });
  // 拒まれた項目を外せば、次の送信を待たずに消す
  const rejectedLinked = testItems.some((item) => rejectedTestItemIds.includes(item.id));
  return (
    <>
      <FindingLinksSection
        domainId={domainId}
        links={{ testItems, locations: fromLocationRows(rows), flowIds }}
        endpointName={(id) => labelOf(endpointOptions, id)}
        roleName={(id) => labelOf(roleOptions, id)}
        onApply={(next) => {
          const unfinished = rows.filter((row) => row.endpointId === "");
          const merged = [...next.locations.map(toLocationRow), ...unfinished];
          setValue("testItems", next.testItems, { shouldDirty: true });
          setValue("flowIds", next.flowIds, { shouldDirty: true, shouldValidate: isSubmitted });
          // 行の順が変わるので、送信の後なら誤りを検証し直して、前の行の位置に残さない
          setValue("locations", merged.length > 0 ? merged : [{ ...emptyLocationRow }], {
            shouldDirty: true,
            shouldValidate: isSubmitted,
          });
          return true;
        }}
      />
      {rejectedLinked && (
        <p role="alert" className={fieldErrorClass}>
          {REJECTED_TEST_ITEMS}
        </p>
      )}
    </>
  );
};
