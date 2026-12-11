import { FlaskConical } from "lucide-react";
import type React from "react";
import { useState } from "react";
import { ActionIcons } from "../../shared/components/action-icons";
import { Button } from "../../shared/components/button";
import { useConfirm } from "../../shared/components/confirm-dialog";
import { metaListClass, metaTermClass, warningBoxClass } from "../../shared/components/styles";
import { toast } from "../../shared/components/toast";
import { resetDemo } from "./demo-server";

/** デモであることと、データの保存先を示す帯。初期化のボタンを置く */
export const DemoNotice: React.FC<{ className?: string }> = ({ className = "" }) => {
  const confirm = useConfirm();
  const [pending, setPending] = useState(false);

  const handleReset = async () => {
    const confirmed = await confirm({
      title: "デモのデータを初期化してもよろしいですか？",
      body: "作成したデータと変更した設定をすべて削除し、最初の状態に戻します。ログイン画面に戻ります。",
      confirmLabel: "初期化",
      danger: true,
    });
    if (!confirmed) return;
    setPending(true);
    try {
      await resetDemo();
    } catch (error) {
      console.error("デモのデータを初期化できませんでした", error);
      toast.error("デモのデータを初期化できませんでした", {
        description: error instanceof Error ? error.message : String(error),
      });
      setPending(false);
    }
  };

  return (
    <section aria-label="デモ" className={`@container shrink-0 print:hidden ${className}`}>
      <div
        className={`${warningBoxClass} flex flex-col items-start gap-2 text-sm leading-relaxed text-warning-text @lg:flex-row @lg:items-center @lg:gap-3`}
      >
        <p className="flex items-start gap-2">
          <FlaskConical className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          <span>これはデモです。データはこのブラウザの中だけに保存されます。</span>
        </p>
        <Button
          size="sm"
          variant="secondary"
          icon={ActionIcons.delete}
          pending={pending}
          onClick={handleReset}
        >
          デモのデータを初期化
        </Button>
      </div>
    </section>
  );
};

const SAMPLE_USERS = ["admin", "engineer", "reviewer"];
const SAMPLE_PASSWORD = "Password123!";

/** ログイン画面に表示するサンプルのユーザー（packages/server/seed.sql） */
export const DemoSampleUsers: React.FC = () => (
  <section aria-labelledby="demo-sample-users" className="mt-6">
    <h2 id="demo-sample-users" className="mb-2 text-sm font-medium text-text-primary">
      サンプルのユーザー
    </h2>
    <dl className={metaListClass}>
      <dt className={metaTermClass}>ユーザー名</dt>
      <dd className="text-text-primary">
        {SAMPLE_USERS.map((name, i) => (
          <span key={name}>
            {i > 0 && "、"}
            <code>{name}</code>
            {i === 0 && "（管理者）"}
          </span>
        ))}
      </dd>
      <dt className={metaTermClass}>パスワード</dt>
      <dd className="text-text-primary">
        <code>{SAMPLE_PASSWORD}</code>
      </dd>
    </dl>
  </section>
);
