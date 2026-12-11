import { users } from "../db/schema";
import { hashPassword } from "../lib/crypto";
import type { TestUser } from "./create-test-app";
import type { TestDatabase } from "./test-db";

/** 一般ユーザーと管理者。多くのテストはこの 2 人で権限の違いを確かめる */
export const MEMBER = { id: 1, username: "member", isAdmin: false } satisfies TestUser;
export const ADMIN = { id: 2, username: "admin1", isAdmin: true } satisfies TestUser;

const TEST_PASSWORD = "password123";

// ハッシュの計算は遅いので、テストファイルごとに 1 回だけ計算する
let passwordHash: Promise<string> | undefined;

/** ユーザーを登録する。パスワードはすべて TEST_PASSWORD */
export async function seedUsers(
  db: TestDatabase,
  list: Omit<typeof users.$inferInsert, "passwordHash">[],
): Promise<void> {
  passwordHash ??= hashPassword(TEST_PASSWORD);
  const hash = await passwordHash;
  await db.insert(users).values(list.map((user) => ({ ...user, passwordHash: hash })));
}
