import { updateSettingsSchema } from "@riskarm/shared";
import { createFactory } from "hono/factory";
import type { AppEnv } from "../../app";
import { settings } from "../../db/schema";
import { zValidator } from "../../shared/validator";

const factory = createFactory<AppEnv>();

export const updateSettingsHandler = factory.createHandlers(
  zValidator("json", updateSettingsSchema),
  async (c) => {
    const db = c.get("db");
    const data = c.req.valid("json");

    const [updated] = await db
      .insert(settings)
      .values({ id: 1, ...data })
      .onConflictDoUpdate({ target: settings.id, set: data })
      .returning();

    return c.json(updated, 200);
  },
);
