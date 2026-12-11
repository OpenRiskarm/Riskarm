import type React from "react";
import { ActionIcons } from "../../../shared/components/action-icons";
import { ButtonLink } from "../../../shared/components/button";
import { domainPaths, useDomainOutlet } from "../../../shared/domain-outlet";
import { FindingTable, useFindingListParams } from "../components/finding-table";
import { useDomainFindingsQuery } from "../use-findings";

const HIDDEN_COLUMNS = ["domain"] as const;

export const DomainFindingsTab: React.FC = () => {
  const { domain } = useDomainOutlet();
  const findingList = useFindingListParams(HIDDEN_COLUMNS, true);
  const findingsQuery = useDomainFindingsQuery(domain.id, findingList.params);

  return (
    <FindingTable
      query={findingsQuery}
      list={findingList}
      hide={HIDDEN_COLUMNS}
      withLocations
      readOnly={domain.deleted}
      actions={
        !domain.deleted && (
          <ButtonLink
            to={domainPaths.findingAdd(domain.id)}
            variant="primary"
            icon={ActionIcons.create}
            size="sm"
          >
            Findingを作成
          </ButtonLink>
        )
      }
    />
  );
};
