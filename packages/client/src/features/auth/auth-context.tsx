import { useQueryClient } from "@tanstack/react-query";
import type React from "react";
import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { ADMIN_REQUIRED_EVENT, ApiError, getToken, removeToken } from "../../shared/api/client";
import { dismissAllBulkUndoToasts } from "../../shared/components/bulk-undo-toast";
import { clearAllFormDrafts, FormDraftScope } from "../../shared/hooks/use-form-draft";
import { checkAuthApi, loginApi, logoutApi, type User } from "./api";

interface AuthContextType {
  user: User | null;
  token: string | null;
  isLoading: boolean;
  /** 起動時のログインの確認が 401 以外で失敗した原因。トークンは残す */
  authError: unknown;
  /** ログインの確認をやり直す */
  retryAuth: () => void;
  /** ユーザーが自分でログアウトした。ログインの後に元の画面へ戻さない */
  loggedOut: boolean;
  login: (credentials: { username: string; password: string }) => Promise<void>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(null);
  const [token, setTokenState] = useState<string | null>(getToken());
  const [isLoading, setIsLoading] = useState(true);
  const [authError, setAuthError] = useState<unknown>(null);
  const [loggedOut, setLoggedOut] = useState(false);
  // 増やすとログインの確認をやり直す
  const [checkCount, setCheckCount] = useState(0);
  // 進行中のログインの確認の番号。確認の後にログインしたら番号を進め、遅れて届いた結果を捨てる
  const checkGeneration = useRef(0);
  const queryClient = useQueryClient();

  const clearSession = useCallback(() => {
    removeToken();
    dismissAllBulkUndoToasts();
    setUser(null);
    setTokenState(null);
    queryClient.clear();
  }, [queryClient]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: checkCount を増やすとログインの確認をやり直す
  useEffect(() => {
    const generation = ++checkGeneration.current;
    const stale = () => generation !== checkGeneration.current;
    async function initAuth() {
      const storedToken = getToken();
      if (!storedToken) {
        setIsLoading(false);
        return;
      }

      try {
        const { user: verifiedUser } = await checkAuthApi();
        if (stale()) return;
        setUser(verifiedUser);
        setTokenState(storedToken);
      } catch (error) {
        if (stale()) return;
        if (error instanceof ApiError && error.status === 401) {
          clearSession();
        } else {
          // 通信の失敗やサーバーの障害でログインし直させない。トークンを残し、再試行を示す
          console.error("ログインの確認に失敗しました", error);
          setAuthError(error);
        }
      } finally {
        if (!stale()) setIsLoading(false);
      }
    }

    initAuth();
    return () => {
      checkGeneration.current++;
    };
  }, [clearSession, checkCount]);

  useEffect(() => {
    window.addEventListener("riskarm:unauthorized", clearSession);
    return () => {
      window.removeEventListener("riskarm:unauthorized", clearSession);
    };
  }, [clearSession]);

  // 管理者権限を外された可能性があるので、ユーザーだけを取り直す。外されていれば AdminRoute が管理者用の画面から移動する。
  // isLoading は変えない（変えると ProtectedRoute が画面をスケルトンに置き換え、入力中の内容が消える）
  // 同じトークンで確認中なら新しい要求を出さない。ログインし直した後の 403 は改めて確認する
  const recheckTokenInFlight = useRef<string | null>(null);
  useEffect(() => {
    const recheckUser = () => {
      const tokenAtStart = getToken();
      if (tokenAtStart === null || recheckTokenInFlight.current === tokenAtStart) return;
      recheckTokenInFlight.current = tokenAtStart;
      checkAuthApi()
        .then(({ user: verifiedUser }) => {
          // 確認の間にログアウトやログインし直していたら、古い結果で上書きしない
          if (getToken() === tokenAtStart) setUser(verifiedUser);
        })
        .catch((error: unknown) => {
          // 401 は apiFetch の未認証イベントでログアウトの扱いになる
          console.error("管理者権限の確認に失敗しました", error);
        })
        .finally(() => {
          if (recheckTokenInFlight.current === tokenAtStart) recheckTokenInFlight.current = null;
        });
    };
    window.addEventListener(ADMIN_REQUIRED_EVENT, recheckUser);
    return () => {
      window.removeEventListener(ADMIN_REQUIRED_EVENT, recheckUser);
    };
  }, []);

  const retryAuth = useCallback(() => {
    setAuthError(null);
    setIsLoading(true);
    setCheckCount((count) => count + 1);
  }, []);

  const login = async (credentials: { username: string; password: string }) => {
    queryClient.clear();
    const data = await loginApi(credentials);
    checkGeneration.current++;
    setIsLoading(false);
    setAuthError(null);
    setLoggedOut(false);
    setUser(data.user);
    setTokenState(data.token);
  };

  const logout = async () => {
    // ログアウトの要求の 401 で未認証イベントが届いても、セッション切れとして扱わない
    setLoggedOut(true);
    try {
      await logoutApi();
    } finally {
      // 明示的なログアウトでは診断内容を端末に残さない（セッション切れでは消さない）
      clearAllFormDrafts();
      clearSession();
    }
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        token,
        isLoading,
        authError,
        retryAuth,
        loggedOut,
        login,
        logout,
      }}
    >
      <FormDraftScope.Provider value={user ? String(user.id) : undefined}>
        {children}
      </FormDraftScope.Provider>
    </AuthContext.Provider>
  );
};

export function useAuth(): AuthContextType {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error("useAuth must be used within an AuthProvider");
  }
  return context;
}
