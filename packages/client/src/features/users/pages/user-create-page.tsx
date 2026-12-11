import { zodResolver } from "@hookform/resolvers/zod";
import { type CreateUserInput, createUserSchema } from "@riskarm/shared";
import type React from "react";
import { useForm } from "react-hook-form";
import { useNavigate } from "react-router";
import { ApiError } from "../../../shared/api/client";
import { ActionIcons } from "../../../shared/components/action-icons";
import { Button } from "../../../shared/components/button";
import { CheckboxField, TextField } from "../../../shared/components/field";
import { FormCancelLink } from "../../../shared/components/form-cancel-link";
import { FormFooter } from "../../../shared/components/form-section";
import { PageHeader } from "../../../shared/components/page-header";
import { useLeaveConfirm } from "../../../shared/hooks/use-leave-confirm";
import type { CreateUserParams } from "../api";
import { NEW_PASSWORD_DESCRIPTION } from "../schema";
import { useCreateUserMutation } from "../use-users";

export const UserCreatePage: React.FC = () => {
  const navigate = useNavigate();
  const createMutation = useCreateUserMutation();

  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isDirty },
  } = useForm<CreateUserParams, unknown, CreateUserInput>({
    resolver: zodResolver(createUserSchema),
    defaultValues: {
      username: "",
      password: "",
      isAdmin: false,
    },
  });

  useLeaveConfirm(isDirty);

  const handleFormSubmit = (data: CreateUserInput) =>
    createMutation.mutate(data, {
      onSuccess: () => navigate("/users"),
      onError: (err) => {
        if (err instanceof ApiError && err.status === 409) {
          setError("username", { message: "このユーザー名は既に使用されています" });
        }
      },
    });

  return (
    <div className="max-w-3xl">
      <PageHeader
        title="ユーザーの追加"
        breadcrumbs={[{ label: "ユーザー", to: "/users" }, { label: "ユーザーの追加" }]}
      />

      <form onSubmit={handleSubmit(handleFormSubmit)} className="flex flex-col gap-4">
        <TextField
          label="ユーザー名"
          required
          autoComplete="off"
          error={errors.username?.message}
          {...register("username")}
        />

        <TextField
          label="パスワード"
          required
          type="password"
          autoComplete="new-password"
          description={NEW_PASSWORD_DESCRIPTION}
          error={errors.password?.message}
          {...register("password")}
        />

        <CheckboxField label="管理者" {...register("isAdmin")} />

        {/* パスワードの変更と同じ短いフォームなので、保存の行を画面の下端に固定しない */}
        <FormFooter sticky={false}>
          <FormCancelLink to="/users" unsaved={isDirty} pending={createMutation.isPending} />
          <Button
            type="submit"
            variant="primary"
            icon={ActionIcons.create}
            pending={createMutation.isPending}
          >
            ユーザーを追加
          </Button>
        </FormFooter>
      </form>
    </div>
  );
};
