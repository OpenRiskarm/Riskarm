import { pageSizeOptions } from "@riskarm/shared";
import { ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight } from "lucide-react";
import type React from "react";
import type { PageSize } from "../hooks/use-list-params";
import { IconButton } from "./button";
import { SelectField } from "./field";
import { Skeleton } from "./skeleton";

interface PageProps {
  page: number;
  pageSize: PageSize;
  total: number;
}

const formatCount = (value: number) => value.toLocaleString("ja-JP");

function formatRange(page: number, pageSize: number, total: number): string {
  if (total === 0) return "0件";
  const from = Math.min((page - 1) * pageSize + 1, total);
  const to = Math.min(page * pageSize, total);
  return `${formatCount(from)}–${formatCount(to)}件 / ${formatCount(total)}件`;
}

/**
 * 表示中の範囲と全体の件数、表示件数の選択。
 * 読み込み中（total が undefined）も欄を置き、届いたときに後ろのキー操作の案内を動かさない
 */
export const PageSummary: React.FC<
  Omit<PageProps, "total"> & {
    total: number | undefined;
    onPageSizeChange: (pageSize: PageSize) => void;
  }
> = ({ page, pageSize, total, onPageSizeChange }) => {
  return (
    // biome-ignore lint/a11y/useSemanticElements: 件数の表示と表示件数の選択のまとまりなので fieldset にしない
    <div
      role="group"
      aria-label="件数"
      className="flex items-center gap-3 text-sm text-text-secondary"
    >
      {total === undefined ? (
        <Skeleton className="h-4 w-28" />
      ) : (
        <p className="tabular-nums">{formatRange(page, pageSize, total)}</p>
      )}
      <SelectField
        compact
        aria-label="表示件数"
        value={pageSize}
        onChange={(e) => onPageSizeChange(Number(e.target.value) as PageSize)}
      >
        {pageSizeOptions.map((size) => (
          <option key={size} value={size}>
            {size}件
          </option>
        ))}
      </SelectField>
    </div>
  );
};

export const PageNav: React.FC<PageProps & { onPageChange: (page: number) => void }> = ({
  page,
  pageSize,
  total,
  onPageChange,
}) => {
  const pageCount = Math.max(1, Math.ceil(total / pageSize));
  const isFirst = page <= 1;
  const isLast = page >= pageCount;

  return (
    <nav aria-label="ページ送り" className="flex items-center gap-1 text-sm text-text-secondary">
      {/* 端のページで disabled にすると、押したボタンからフォーカスが外れるので disabledReason で止める */}
      <IconButton
        icon={ChevronsLeft}
        label="最初のページ"
        disabledReason={isFirst ? "最初のページです" : undefined}
        onClick={() => onPageChange(1)}
      />
      <IconButton
        icon={ChevronLeft}
        label="前のページ"
        disabledReason={isFirst ? "最初のページです" : undefined}
        onClick={() => onPageChange(page - 1)}
      />
      <span className="px-2 tabular-nums">
        {formatCount(page)} / {formatCount(pageCount)}
      </span>
      <IconButton
        icon={ChevronRight}
        label="次のページ"
        disabledReason={isLast ? "最後のページです" : undefined}
        onClick={() => onPageChange(page + 1)}
      />
      <IconButton
        icon={ChevronsRight}
        label="最後のページ"
        disabledReason={isLast ? "最後のページです" : undefined}
        onClick={() => onPageChange(pageCount)}
      />
    </nav>
  );
};
