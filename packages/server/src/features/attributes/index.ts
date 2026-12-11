import { Hono } from "hono";
import type { AppEnv } from "../../app";
import { adminRequired, authRequired } from "../../middleware/auth";
import { createAttributeHandler } from "./create";
import { bulkDeleteAttributesHandler, deleteAttributeHandler } from "./delete";
import { listAttributesHandler } from "./list";
import { updateAttributeHandler } from "./update";
import { attributeUsageHandler } from "./usage";

export const attributes = new Hono<AppEnv>();

attributes.use("/*", authRequired);

attributes.get("/", ...listAttributesHandler);
attributes.get("/usage", adminRequired, ...attributeUsageHandler);
attributes.post("/", adminRequired, ...createAttributeHandler);
attributes.post("/bulk/delete", adminRequired, ...bulkDeleteAttributesHandler);
attributes.put("/:id", adminRequired, ...updateAttributeHandler);
attributes.delete("/:id", adminRequired, ...deleteAttributeHandler);
