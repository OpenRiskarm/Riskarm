import { describe, expect, it } from "vitest";
import { bulkRestoreMeta } from "./bulk-undo";

describe("bulkRestoreMeta", () => {
  const { successMessage } = bulkRestoreMeta("ドメイン", "restore");

  it("指定したすべての行を復元したときは、件数だけを示す", () => {
    expect(successMessage({ restoredIds: [1, 2] }, [1, 2])).not.toContain("件中");
  });

  it("一部だけを復元したときは、指定した件数と復元した件数を示す", () => {
    expect(successMessage({ restoredIds: [1] }, [1, 2])).toContain("2件中1件");
  });
});
