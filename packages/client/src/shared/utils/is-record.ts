/** JSON から読んだ値がオブジェクト（配列と null を除く）か */
export const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);
