import { Search } from "lucide-react";
import type React from "react";
import { compactFieldClass } from "./styles";

/** 一覧の上に置く、虫眼鏡のアイコン付きの検索欄 */
export const SearchField: React.FC<
  Omit<React.ComponentProps<"input">, "type" | "onChange" | "className"> & {
    label: string;
    onValueChange: (value: string) => void;
  }
> = ({ label, onValueChange, ...props }) => (
  <div className="relative">
    <Search
      className="pointer-events-none absolute top-1/2 left-2 size-4 -translate-y-1/2 text-text-secondary"
      aria-hidden="true"
    />
    <input
      type="search"
      aria-label={label}
      className={`${compactFieldClass} w-full pl-8`}
      onChange={(event) => onValueChange(event.target.value)}
      {...props}
    />
  </div>
);
