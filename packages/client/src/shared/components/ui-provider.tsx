import { Tooltip } from "radix-ui";
import type React from "react";
import { ConfirmProvider } from "./confirm-dialog";

/** 共通部品が前提にする Provider。アプリとテストのルートに1つだけ置く */
export const UiProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <Tooltip.Provider delayDuration={300}>
    <ConfirmProvider>{children}</ConfirmProvider>
  </Tooltip.Provider>
);
