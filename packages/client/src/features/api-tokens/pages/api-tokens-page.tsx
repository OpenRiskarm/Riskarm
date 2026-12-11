import type React from "react";
import { ApiTokenManager } from "../components/api-token-manager";

/** 個人設定の「APIトークン」タブ。自分のトークンを扱う */
export const ApiTokensPage: React.FC = () => <ApiTokenManager owner="self" />;
