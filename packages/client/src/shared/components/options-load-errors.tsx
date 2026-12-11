import type React from "react";
import { describeError } from "../api/query-client";
import { animateChildren } from "../utils/animate-children";
import { ActionIcons } from "./action-icons";
import { Button } from "./button";
import { fieldErrorClass } from "./styles";

interface OptionsSource {
  /** 取得する選択肢の名前（「エンドポイント」など） */
  label: string;
  query: { error: unknown; isFetching: boolean; refetch: () => unknown };
}

/**
 * 選択欄の選択肢の取得の失敗と再試行。保存済みの値は選択肢に残るので、入力は続けられる。
 * 知らせは高さを伸び縮みさせて出し入れする
 */
export const OptionsLoadErrors: React.FC<{ sources: readonly OptionsSource[] }> = ({ sources }) => (
  <div ref={animateChildren} className="flex flex-col">
    {sources.map(({ label, query }) =>
      query.error ? (
        <div
          key={label}
          role="alert"
          className={`${fieldErrorClass} mb-2 flex flex-wrap items-center gap-2`}
        >
          {label}を取得できません: {describeError(query.error)}
          <Button
            variant="secondary"
            outline
            size="sm"
            icon={ActionIcons.reload}
            pending={query.isFetching}
            onClick={() => query.refetch()}
          >
            再試行
          </Button>
        </div>
      ) : null,
    )}
  </div>
);
