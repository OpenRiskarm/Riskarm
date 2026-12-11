import type React from "react";
import { ActionIcons } from "../../../shared/components/action-icons";
import { ButtonLink } from "../../../shared/components/button";
import { PageHeader } from "../../../shared/components/page-header";
import { fillColumnClass } from "../../../shared/components/styles";
import { domainPaths } from "../../../shared/domain-outlet";
import { useDomainOptionsQuery } from "../../domains/use-domains";
import { FindingTable, useFindingListParams } from "../components/finding-table";
import { useFindingsQuery } from "../use-findings";

export const FindingListPage: React.FC = () => {
  const list = useFindingListParams();
  const { data: domains } = useDomainOptionsQuery();
  const query = useFindingsQuery(list.params);
  const domainId = list.params.filters?.domainId;
  // 作成できるのは選択肢にある（削除されていない）ドメインだけ
  const canCreateIn = domains?.some((d) => String(d.id) === domainId) ?? false;

  return (
    <div className={fillColumnClass}>
      <PageHeader title="Finding" />
      <FindingTable
        query={query}
        list={list}
        actions={
          // ドメインを候補から選んでいるときは、そのドメインに作成できる
          canCreateIn && (
            <ButtonLink
              to={domainPaths.findingAdd(Number(domainId))}
              variant="primary"
              icon={ActionIcons.create}
              size="sm"
            >
              Findingを作成
            </ButtonLink>
          )
        }
      />
    </div>
  );
};
