import { zodResolver } from "@hookform/resolvers/zod";
import type React from "react";
import { useForm } from "react-hook-form";
import { ApiError } from "../../../shared/api/client";
import { ActionIcons } from "../../../shared/components/action-icons";
import { Button } from "../../../shared/components/button";
import { TextField } from "../../../shared/components/field";
import { FormFooter } from "../../../shared/components/form-section";
import { useSaveResultStatus } from "../../../shared/components/save-status";
import { useAuth } from "../../auth/auth-context";
import {
  type ChangePasswordFormData,
  type ChangePasswordFormInput,
  changePasswordFormSchema,
  NEW_PASSWORD_DESCRIPTION,
} from "../schema";
import { useChangePasswordMutation } from "../use-users";

export const ChangePasswordPage: React.FC = () => {
  const { user } = useAuth();
  const changeMutation = useChangePasswordMutation(user?.id ?? 0);

  const {
    register,
    handleSubmit,
    reset,
    setError,
    formState: { errors, isDirty },
  } = useForm<ChangePasswordFormInput, unknown, ChangePasswordFormData>({
    resolver: zodResolver(changePasswordFormSchema),
    defaultValues: { currentPassword: "", newPassword: "", confirmPassword: "" },
  });
  const saveResult = useSaveResultStatus(isDirty);

  const handleFormSubmit = (data: ChangePasswordFormData) =>
    changeMutation.mutate(
      { currentPassword: data.currentPassword, newPassword: data.newPassword },
      {
        onSuccess: () => {
          reset();
          saveResult.markSaved();
        },
        onError: (err) => {
          if (err instanceof ApiError && err.status === 403) {
            setError("currentPassword", { message: "現在のパスワードが正しくありません" });
          }
        },
      },
    );

  return (
    <form onSubmit={handleSubmit(handleFormSubmit)} className="flex max-w-3xl flex-col gap-4">
      <TextField
        label="現在のパスワード"
        required
        type="password"
        autoComplete="current-password"
        error={errors.currentPassword?.message}
        {...register("currentPassword")}
      />
      <TextField
        label="新しいパスワード"
        required
        type="password"
        autoComplete="new-password"
        description={NEW_PASSWORD_DESCRIPTION}
        error={errors.newPassword?.message}
        {...register("newPassword")}
      />
      <TextField
        label="新しいパスワード（確認）"
        required
        type="password"
        autoComplete="new-password"
        error={errors.confirmPassword?.message}
        {...register("confirmPassword")}
      />

      <FormFooter sticky={false} status={saveResult.element}>
        <Button
          type="submit"
          variant="primary"
          icon={ActionIcons.save}
          pending={changeMutation.isPending}
        >
          パスワードを変更
        </Button>
      </FormFooter>
    </form>
  );
};
