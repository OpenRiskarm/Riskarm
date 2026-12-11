import type React from "react";
import { useState } from "react";
import { fillColumnClass } from "../../../shared/components/styles";
import { useDomainOutlet } from "../../../shared/domain-outlet";
import { useAuth } from "../../auth/auth-context";
import { AuthzCellPanel, useAuthzCellPanel } from "../components/authz-cell-panel";
import { AuthzMatrix } from "../components/authz-matrix";
import { AddRoleDialog } from "../components/role-actions";

/** ドメイン詳細の「認可」タブ。エンドポイント × ロールの認可マトリクス */
export const DomainAuthzTab: React.FC = () => {
  const { domain } = useDomainOutlet();
  const { user } = useAuth();
  const isAdmin = user?.isAdmin ?? false;
  const panel = useAuthzCellPanel();
  const [addingRole, setAddingRole] = useState(false);
  // 削除済みドメインはサーバーが更新を受け付けないので、見せるだけにする
  const readOnly = domain.deleted;

  return (
    <div className={`gap-3 ${fillColumnClass}`}>
      <AuthzMatrix
        domainId={domain.id}
        readOnly={readOnly}
        isAdmin={isAdmin}
        selected={panel.key}
        onOpen={panel.open}
        onAddRole={() => setAddingRole(true)}
      />
      {panel.key !== null && (
        <AuthzCellPanel
          domainId={domain.id}
          cellKey={panel.key}
          readOnly={readOnly}
          onOpen={panel.open}
          onClose={panel.close}
        />
      )}
      {addingRole && <AddRoleDialog domainId={domain.id} onClose={() => setAddingRole(false)} />}
    </div>
  );
};
