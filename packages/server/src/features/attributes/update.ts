import {
  ATTRIBUTE_NAME_DUPLICATED,
  ATTRIBUTE_NOT_FOUND,
  type AttributeResponse,
  updateAttributeSchema,
  VERSION_CONFLICT,
} from "@riskarm/shared";
import { and, eq } from "drizzle-orm";
import { createFactory } from "hono/factory";
import type { AppEnv } from "../../app";
import { attributes } from "../../db/schema";
import { isConstraintError } from "../../shared/db-errors";
import { isVersionConflict, nextVersion, versionMatches } from "../../shared/optional-version";
import { zValidator } from "../../shared/validator";
import { attributeIdParamSchema } from "./schema";

const factory = createFactory<AppEnv>();

export const updateAttributeHandler = factory.createHandlers(
  zValidator("param", attributeIdParamSchema),
  zValidator("json", updateAttributeSchema),
  async (c) => {
    const { id } = c.req.valid("param");
    const { version, ...input } = c.req.valid("json");
    const db = c.get("db");
    let updated: AttributeResponse | undefined;
    try {
      [updated] = await db
        .update(attributes)
        .set({
          ...input,
          version: nextVersion(attributes.version),
          updatedAt: new Date().toISOString(),
        })
        .where(and(eq(attributes.id, id), versionMatches(attributes.version, version)))
        .returning();
    } catch (err) {
      if (isConstraintError(err, "unique")) {
        return c.json({ error: ATTRIBUTE_NAME_DUPLICATED }, 409);
      }
      throw err;
    }
    if (!updated) {
      if (await isVersionConflict(db, attributes, eq(attributes.id, id), version)) {
        return c.json(VERSION_CONFLICT, 409);
      }
      return c.json({ error: ATTRIBUTE_NOT_FOUND }, 404);
    }
    return c.json<AttributeResponse>(updated, 200);
  },
);
