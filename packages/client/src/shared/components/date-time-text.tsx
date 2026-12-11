import type React from "react";
import { formatDateTime } from "../utils/date";

/** 表のセルに置く日時。日付と時刻の間で折り返さない */
export const DateTimeText: React.FC<{ value?: string | null }> = ({ value }) => (
  <span className="tabular-nums whitespace-nowrap">{formatDateTime(value)}</span>
);
