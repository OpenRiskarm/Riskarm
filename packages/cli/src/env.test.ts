import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { ConfigError, readConnection } from "./env";

describe("接続先の設定", () => {
  const saved = { url: process.env.RISKARM_URL, token: process.env.RISKARM_TOKEN };
  afterEach(() => {
    for (const [key, value] of [
      ["RISKARM_URL", saved.url],
      ["RISKARM_TOKEN", saved.token],
    ] as const) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });

  it("指定したディレクトリの .env を読み、無ければ足りない設定を示す", async () => {
    delete process.env.RISKARM_URL;
    delete process.env.RISKARM_TOKEN;
    const dir = await mkdtemp(join(tmpdir(), "riskarm-env-"));
    try {
      expect(() => readConnection(dir)).toThrow(ConfigError);

      await writeFile(join(dir, ".env"), "RISKARM_URL=https://riskarm.test\nRISKARM_TOKEN=rk_x\n");
      expect(readConnection(dir)).toEqual({ baseUrl: "https://riskarm.test", token: "rk_x" });
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
