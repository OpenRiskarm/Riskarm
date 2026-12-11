import { zodResolver } from "@hookform/resolvers/zod";
import { LogIn } from "lucide-react";
import type React from "react";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { createPath, type Location, useLocation, useNavigate } from "react-router";
import { z } from "zod";
import { Button } from "../../shared/components/button";
import { TextField } from "../../shared/components/field";
import { errorBoxClass } from "../../shared/components/styles";
import { toast } from "../../shared/components/toast";
import { useDocumentTitle } from "../../shared/hooks/use-document-title";
import { animateChildren } from "../../shared/utils/animate-children";
import { DemoNotice, DemoSampleUsers } from "../demo/demo-notice";
import { IS_DEMO } from "../demo/is-demo";
import { useAuth } from "./auth-context";

const loginSchema = z.object({
  username: z.string().min(1, "ユーザー名を入力してください"),
  password: z.string().min(1, "パスワードを入力してください"),
});

type LoginFormData = z.infer<typeof loginSchema>;

export const LoginPage: React.FC = () => {
  const { login } = useAuth();
  const navigate = useNavigate();
  // セッションが切れて移ってきたときの元の画面（ProtectedRoute が渡す）。明示的なログアウトのときは無い
  const from = (useLocation().state as { from?: Location } | null)?.from;
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useDocumentTitle("ログイン");

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<LoginFormData>({
    resolver: zodResolver(loginSchema),
    defaultValues: {
      username: "",
      password: "",
    },
  });

  const onSubmit = async (data: LoginFormData) => {
    setErrorMsg(null);
    try {
      await login(data);
      toast.success("ログインしました");
      // ログイン画面を履歴に残さず、戻る操作でログイン画面へ戻らないようにする
      navigate(from ? createPath(from) : "/domains", { replace: true });
    } catch (err) {
      const message = err instanceof Error ? err.message : "ログインに失敗しました";
      // 画面内の role="alert" で伝えるので、トーストは重ねない
      console.error("ログインに失敗しました", err);
      setErrorMsg(message);
    }
  };

  return (
    <main className="bg-surface flex items-center justify-center min-h-screen p-4">
      <div className="w-full max-w-sm">
        {/* パスワードを変えてログインできなくなったときも、ここから初期化できる */}
        {IS_DEMO && <DemoNotice className="mb-6" />}
        <h1 className="text-2xl font-bold text-text-primary text-center mb-6">ログイン</h1>

        <form onSubmit={handleSubmit(onSubmit)} className="flex flex-col gap-4">
          <TextField
            label="ユーザー名"
            required
            type="text"
            autoComplete="username"
            error={errors.username?.message}
            {...register("username")}
          />

          <TextField
            label="パスワード"
            required
            type="password"
            autoComplete="current-password"
            error={errors.password?.message}
            {...register("password")}
          />

          <div className="pt-4">
            <Button
              type="submit"
              variant="primary"
              className="w-full"
              icon={LogIn}
              pending={isSubmitting}
            >
              ログイン
            </Button>
          </div>
        </form>

        {/* エラーの表示は高さを伸び縮みさせて出し入れする */}
        <div ref={animateChildren} className="flex flex-col">
          {errorMsg && (
            <div role="alert" className={`${errorBoxClass} mt-4 text-sm`}>
              <strong className="font-bold">エラー: </strong>
              <span>{errorMsg}</span>
            </div>
          )}
        </div>
        {IS_DEMO && <DemoSampleUsers />}
      </div>
    </main>
  );
};
