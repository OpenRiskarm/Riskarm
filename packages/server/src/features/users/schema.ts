import { positiveId } from "@riskarm/shared";
import { z } from "zod";

export const USER_NOT_FOUND = "ユーザーが見つかりません";

export const userIdParamSchema = z.object({ id: positiveId("ID") });

export const deleteUserResponseSchema = z.object({
  success: z.boolean(),
  id: z.number().int(),
});
export type DeleteUserResponse = z.infer<typeof deleteUserResponseSchema>;
