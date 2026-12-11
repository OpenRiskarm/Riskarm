import type React from "react";
import { ActionIcons } from "../../../shared/components/action-icons";
import { Button, ButtonLink } from "../../../shared/components/button";
import { useAuth } from "../../auth/auth-context";
import { useExportPerspectivesMutation } from "../use-perspectives";

/** 診断観点とテンプレートをまとめた JSON ファイルのエクスポートとインポート。管理者だけに表示する */
export const PerspectiveTransferActions: React.FC = () => {
  const { user } = useAuth();
  const exportMutation = useExportPerspectivesMutation();

  if (!user?.isAdmin) return null;
  return (
    <>
      <Button
        variant="secondary"
        size="sm"
        icon={ActionIcons.download}
        pending={exportMutation.isPending}
        onClick={() => exportMutation.mutate()}
      >
        エクスポート
      </Button>
      <ButtonLink to="/perspectives/import" variant="secondary" size="sm" icon={ActionIcons.import}>
        インポート
      </ButtonLink>
    </>
  );
};
