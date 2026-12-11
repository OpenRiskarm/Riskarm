import {
  ATTRIBUTE_NAME_DUPLICATED,
  type AttributeResponse,
  attributeInputSchema,
} from "@riskarm/shared";
import { createFactory } from "hono/factory";
import type { AppEnv } from "../../app";
import { attributes } from "../../db/schema";
import { isConstraintError } from "../../shared/db-errors";
import { zValidator } from "../../shared/validator";

const factory = createFactory<AppEnv>();

export const createAttributeHandler = factory.createHandlers(
  zValidator("json", attributeInputSchema),
  async (c) => {
    try {
      const [created] = await c
        .get("db")
        .insert(attributes)
        .values(c.req.valid("json"))
        .returning();
      return c.json<AttributeResponse>(created, 201);
    } catch (err) {
      if (isConstraintError(err, "unique")) {
        return c.json({ error: ATTRIBUTE_NAME_DUPLICATED }, 409);
      }
      throw err;
    }
  },
);
