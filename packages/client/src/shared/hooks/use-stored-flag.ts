import { useEffect, useState } from "react";

/** localStorage に保存する開閉の状態（サイドバー、編集画面の右の列）。保存が無ければ defaultValue */
export function useStoredFlag(key: string, defaultValue: boolean) {
  const [value, setValue] = useState(() => {
    const stored = localStorage.getItem(key);
    return stored === "true" || stored === "false" ? stored === "true" : defaultValue;
  });
  useEffect(() => {
    localStorage.setItem(key, String(value));
  }, [key, value]);
  return [value, setValue] as const;
}
