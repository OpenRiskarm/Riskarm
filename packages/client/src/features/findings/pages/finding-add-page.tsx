import { AuthzTarget, type TestItemDetailResponse } from "@riskarm/shared";
import { parseAsInteger, parseAsStringLiteral, useQueryStates } from "nuqs";
import type React from "react";
import { useRef } from "react";
import { useParams } from "react-router";
import { ApiError } from "../../../shared/api/client";
import { ErrorState } from "../../../shared/components/error-state";
import { templateToFormValues } from "../../../shared/components/finding-content/template-fields";
import { PageHeader } from "../../../shared/components/page-header";
import { PageSkeleton } from "../../../shared/components/skeleton";
import { warningBoxClass } from "../../../shared/components/styles";
import { toast } from "../../../shared/components/toast";
import { domainBreadcrumbs, domainPaths } from "../../../shared/domain-outlet";
import { useSubmitForm } from "../../../shared/hooks/use-submit-form";
import { useAuth } from "../../auth/auth-context";
import { useDomainQuery } from "../../domains/use-domains";
import { useTemplateQuery } from "../../templates/use-templates";
import { useTestItemQuery } from "../../test-items/use-test-items";
import {
  FindingForm,
  type FindingFormHandle,
  type FindingFormProps,
} from "../components/finding-form";
import { NewFindingMetaFields } from "../components/finding-meta-fields";
import {
  REJECTED_AFTER_LEAVING,
  rejectedTestItemIds,
  selectTestItems,
  toLinkedTestItem,
} from "../finding-links";
import { roleChoiceValue, toLocationRow } from "../schema";
import { useCreateFindingMutation } from "../use-findings";

const PREFILL_PARSERS = {
  templateId: parseAsInteger,
  testItemId: parseAsInteger,
  endpointId: parseAsInteger,
  roleId: parseAsInteger,
  /** 他の利用者のデータのセルから開いたときだけ OTHER */
  target: parseAsStringLiteral([AuthzTarget.OTHER]),
};

const isNotFound = (error: unknown) => error instanceof ApiError && error.status === 404;

type Prefill = {
  [K in Exclude<keyof typeof PREFILL_PARSERS, "target">]: number | null;
} & { target: typeof AuthzTarget.OTHER | null };

/** キャンセルで戻る作成元の画面。診断項目・認可のセルから開いたときはその画面、ほかはドメインの Finding 一覧 */
function originPath(domainId: number, prefill: Prefill) {
  if (prefill.testItemId !== null) {
    return `${domainPaths.tests(domainId)}?test=${prefill.testItemId}`;
  }
  if (prefill.endpointId !== null) {
    return prefill.roleId === null
      ? domainPaths.authz(domainId)
      : domainPaths.authzCell(domainId, {
          endpointId: prefill.endpointId,
          roleId: prefill.roleId,
          target: prefill.target ?? AuthzTarget.OWN,
        });
  }
  return domainPaths.findings(domainId);
}

/** 診断項目から作成するときの初期値。紐づけのダイアログでその項目を選んだときと同じ紐づけにする */
function testItemDefaults(item: TestItemDetailResponse): FindingFormProps["defaults"] {
  const empty = { testItems: [], locations: [], flowIds: [] };
  const { testItems, locations, flowIds } = selectTestItems(
    empty,
    [toLinkedTestItem(item)],
    [],
    empty,
  );
  return {
    testItems,
    flowIds,
    // 空のときは、フォームの空の発生箇所の行を残す
    ...(locations.length > 0 && { locations: locations.map(toLocationRow) }),
  };
}

export const FindingAddPage: React.FC = () => {
  const { domainId } = useParams<{ domainId: string }>();
  const parsedDomainId = Number.parseInt(domainId || "", 10);

  const {
    data: domain,
    isLoading: isDomainLoading,
    error: domainError,
  } = useDomainQuery(parsedDomainId);
  const createMutation = useCreateFindingMutation(parsedDomainId);
  // 診断項目や認可マトリクスのセルから Finding を作成する場合。テンプレートと、
  // 診断項目の紐づけ（またはセルの発生箇所）を入れた状態で開く
  const [prefill] = useQueryStates(PREFILL_PARSERS);
  const templateQuery = useTemplateQuery(prefill.templateId ?? Number.NaN);
  const testItemQuery = useTestItemQuery(prefill.testItemId);
  // 作成元ごとに下書きを分け、普段の作成の下書きでテンプレートの値を上書きしない
  const draftKey =
    prefill.testItemId !== null
      ? `finding:new:${parsedDomainId}:test:${prefill.testItemId}`
      : prefill.endpointId !== null
        ? `finding:new:${parsedDomainId}:cell:${prefill.endpointId}:${prefill.roleId ?? ""}${
            prefill.target ? `:${prefill.target}` : ""
          }`
        : `finding:new:${parsedDomainId}`;
  const submitForm = useSubmitForm();
  const formRef = useRef<FindingFormHandle>(null);
  const { user } = useAuth();

  if (isDomainLoading || templateQuery.isLoading || testItemQuery.isLoading) {
    return <PageSkeleton aside />;
  }

  if (domainError || !domain) {
    return (
      <ErrorState
        error={domainError}
        notFoundMessage="対象ドメインが見つかりません。"
        back={{ to: "/domains", label: "ドメインに戻る" }}
      />
    );
  }

  // 作成元のテンプレートが削除済みでも、紐づけと発生箇所だけを入れて作成できるようにする
  const templateMissing = isNotFound(templateQuery.error);
  // 取り直しに失敗しても、取得済みのテンプレートがあればフォームを出す
  if (templateQuery.error && !templateQuery.data && !templateMissing) {
    return (
      <ErrorState
        title="テンプレートを取得できませんでした"
        error={templateQuery.error}
        onRetry={() => templateQuery.refetch()}
      />
    );
  }
  if (testItemQuery.error && !testItemQuery.data && !isNotFound(testItemQuery.error)) {
    return (
      <ErrorState
        title="診断項目を取得できませんでした"
        error={testItemQuery.error}
        onRetry={() => testItemQuery.refetch()}
      />
    );
  }

  // 削除された診断項目はサーバーが紐づけさせない（管理者には削除済みの項目も返る）
  const testItem = testItemQuery.data;
  const testItemMissing =
    prefill.testItemId !== null &&
    (!testItem ||
      testItem.deleted ||
      ((testItem.endpoint ?? testItem.flow)?.deleted ?? true) ||
      testItem.domainId !== domain.id);
  const linkedTestItem = testItemMissing ? undefined : testItem;
  const cellLocation = prefill.endpointId !== null && {
    endpointId: String(prefill.endpointId),
    roleId: roleChoiceValue(prefill.roleId, prefill.target ?? AuthzTarget.OWN),
    parameter: "",
  };
  const defaults: FindingFormProps["defaults"] = {
    ...(templateQuery.data && templateToFormValues(templateQuery.data)),
    ...(linkedTestItem && testItemDefaults(linkedTestItem)),
    ...(cellLocation && { locations: [cellLocation] }),
  };

  const handleSubmit: FindingFormProps["onSubmit"] = ({ version: _, ...formData }, submission) =>
    submitForm({
      submission,
      save: () => createMutation.mutateAsync(formData),
      destination: (created) => `/findings/${created.id}`,
      onError: (error, { mounted }) => {
        // ほかの失敗の通知とログは MutationCache が出す
        const rejected = rejectedTestItemIds(error);
        if (!rejected) return;
        if (mounted) formRef.current?.rejectTestItems(rejected);
        else toast.error(REJECTED_AFTER_LEAVING);
      },
    });

  return (
    <div>
      <PageHeader
        title="Findingの作成"
        breadcrumbs={domainBreadcrumbs(domain, "findings", { label: "Findingの作成" })}
      />

      {templateMissing && (
        <p role="status" className={`${warningBoxClass} mb-4 text-warning-text`}>
          テンプレートが見つからないため、テンプレートの内容は入れていません。
        </p>
      )}
      {testItemMissing && (
        <p role="status" className={`${warningBoxClass} mb-4 text-warning-text`}>
          作成元の診断項目が見つからないため、診断項目は紐づけていません。
        </p>
      )}
      <FindingForm
        // 別ドメインの登録画面へ移ったら入力も下書きも作り直す
        key={draftKey}
        domainId={domain.id}
        defaults={defaults}
        onSubmit={handleSubmit}
        isLoading={createMutation.isPending}
        submitLabel="Findingを作成"
        cancelTo={originPath(domain.id, prefill)}
        draftKey={draftKey}
        handleRef={formRef}
        aside={<NewFindingMetaFields assigneeName={user?.username} />}
      />
    </div>
  );
};
