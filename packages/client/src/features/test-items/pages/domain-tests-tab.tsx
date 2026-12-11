import type React from "react";
import { useState } from "react";
import { ActionIcons } from "../../../shared/components/action-icons";
import { Button } from "../../../shared/components/button";
import { useDomainOutlet } from "../../../shared/domain-outlet";
import { TestExpandDialog } from "../components/test-expand-dialog";
import { TestItemTable } from "../components/test-item-table";

/** ドメイン詳細の「診断項目」タブ。診断項目の一覧と、作成・一括変更 */
export const DomainTestsTab: React.FC = () => {
  const { domain } = useDomainOutlet();
  const [expanding, setExpanding] = useState(false);
  // 削除済みドメインはサーバーが作成・更新を受け付けないので、一覧を見せるだけにする
  const readOnly = domain.deleted;

  return (
    <>
      <TestItemTable
        domainId={domain.id}
        readOnly={readOnly}
        createAction={
          !readOnly && (
            <Button
              variant="primary"
              size="sm"
              icon={ActionIcons.create}
              onClick={() => setExpanding(true)}
            >
              診断項目を作成
            </Button>
          )
        }
      />
      {expanding && (
        <TestExpandDialog
          domainId={domain.id}
          domainUrl={domain.url}
          domainAttributeIds={domain.attributeIds}
          onClose={() => setExpanding(false)}
        />
      )}
    </>
  );
};
