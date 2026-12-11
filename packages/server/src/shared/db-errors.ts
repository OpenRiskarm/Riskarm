const CONSTRAINT_MESSAGES = {
  unique: "UNIQUE constraint failed",
  foreignKey: "FOREIGN KEY constraint failed",
} as const;

/**
 * SQLite / D1 の制約違反かを判定する。
 * drizzle は元の例外を DrizzleQueryError の cause に包むため、cause を辿ってメッセージを見る。
 */
export function isConstraintError(err: unknown, kind: keyof typeof CONSTRAINT_MESSAGES): boolean {
  for (let current: unknown = err; current; current = (current as { cause?: unknown }).cause) {
    if (String(current).includes(CONSTRAINT_MESSAGES[kind])) return true;
    if (!(current instanceof Error)) return false;
  }
  return false;
}
