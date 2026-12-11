import { describe, expect, it } from "vitest";
import {
  findMissingSecrets,
  MissingConfigurationError,
  REQUIRED_SECRETS,
  requireSecret,
} from "./env";

describe("env", () => {
  const complete = {
    JWT_SECRET: "a".repeat(32),
    ATTACHMENT_SIGNING_KEY: "b".repeat(32),
  };

  describe("findMissingSecrets", () => {
    it("returns an empty list when every required secret is present", () => {
      expect(findMissingSecrets(complete)).toEqual([]);
    });

    it("names every missing secret rather than failing on the first one", () => {
      expect(findMissingSecrets({})).toEqual([...REQUIRED_SECRETS]);
    });

    it("treats empty and whitespace-only values as missing", () => {
      expect(findMissingSecrets({ ...complete, JWT_SECRET: "" })).toEqual(["JWT_SECRET"]);
      expect(findMissingSecrets({ ...complete, JWT_SECRET: "   " })).toEqual(["JWT_SECRET"]);
    });

    it("treats an undefined env object as everything missing", () => {
      expect(findMissingSecrets(undefined)).toEqual([...REQUIRED_SECRETS]);
    });
  });

  describe("requireSecret", () => {
    it("returns the configured value", () => {
      expect(requireSecret(complete, "JWT_SECRET")).toBe(complete.JWT_SECRET);
    });

    it("throws a named error identifying the missing variable", () => {
      expect(() => requireSecret({}, "JWT_SECRET")).toThrow(MissingConfigurationError);
      // エラーメッセージに変数名が含まれること（握りつぶさず原因を示す）
      expect(() => requireSecret({}, "JWT_SECRET")).toThrow(/JWT_SECRET/);
    });

    it("points the reader at how to fix it", () => {
      try {
        requireSecret({}, "ATTACHMENT_SIGNING_KEY");
        expect.unreachable("should have thrown");
      } catch (err) {
        expect(err).toBeInstanceOf(MissingConfigurationError);
        expect((err as MissingConfigurationError).missing).toBe("ATTACHMENT_SIGNING_KEY");
        expect((err as Error).message).toContain(".env");
      }
    });
  });
});
