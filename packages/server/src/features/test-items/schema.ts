import {
  type AssigneeFilter,
  type listUserTestItemsQuerySchema,
  positiveId,
} from "@riskarm/shared";
import { z } from "zod";

export const TEST_ITEM_NOT_FOUND = "診断項目が見つかりません";
export const ASSIGNEE_NOT_FOUND = "担当者が見つかりません";

export const testItemIdParamSchema = z.object({ id: positiveId("ID") });
export const domainTestItemParamSchema = z.object({ domainId: positiveId("domainId") });

type UserTestItemsQuery = z.infer<typeof listUserTestItemsQuerySchema>;
type TextFilterKey = "domain" | "endpoint" | "perspective";

/** ドメインの診断項目のタブは文字の検索を受け付けない */
export type TestItemListQuery = Omit<UserTestItemsQuery, TextFilterKey> &
  Partial<Pick<UserTestItemsQuery, TextFilterKey>> & {
    assignee?: string;
    assigneeUserId?: AssigneeFilter;
  };
