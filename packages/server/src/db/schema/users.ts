import { relations } from "drizzle-orm";
import { integer, sqliteTable, text } from "drizzle-orm/sqlite-core";
import { findings } from "./findings";

export const users = sqliteTable("users", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  username: text("username").notNull().unique(),
  passwordHash: text("password_hash").notNull(),
  isAdmin: integer("is_admin", { mode: "boolean" }).notNull().default(false),
});

export const usersRelations = relations(users, ({ many }) => ({
  assignedFindings: many(findings, { relationName: "assignedUser" }),
  reviewerFindings: many(findings, { relationName: "reviewerUser" }),
}));

export type User = typeof users.$inferSelect;
