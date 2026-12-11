import { describe, expect, it } from "vitest";
import { canProgress, getNextStatus } from "./finding-workflow";

describe("finding-workflow", () => {
  describe("getNextStatus", () => {
    it("advances status forwards with next action", () => {
      expect(getNextStatus("NOT_STARTED", "next")).toBe("WIP");
      expect(getNextStatus("WIP", "next")).toBe("COMPLETED");
      expect(getNextStatus("COMPLETED", "next")).toBe("REVIEWED");
      expect(getNextStatus("REVIEWED", "next")).toBeNull();
    });

    it("reverts status backwards with prev action", () => {
      expect(getNextStatus("NOT_STARTED", "prev")).toBeNull();
      expect(getNextStatus("WIP", "prev")).toBe("NOT_STARTED");
      expect(getNextStatus("COMPLETED", "prev")).toBe("WIP");
      expect(getNextStatus("REVIEWED", "prev")).toBe("COMPLETED");
    });
  });

  describe("canProgress", () => {
    const assignee = { id: 1, isAdmin: false };
    const reviewer = { id: 2, isAdmin: false };
    const otherMember = { id: 3, isAdmin: false };
    const admin = { id: 99, isAdmin: true };

    const finding = { assignedUserId: 1, reviewerUserId: 2 };

    it("allows admin to progress or revert any valid transition", () => {
      expect(canProgress("NOT_STARTED", "next", admin, finding)).toBe(true);
      expect(canProgress("WIP", "next", admin, finding)).toBe(true);
      expect(canProgress("COMPLETED", "next", admin, finding)).toBe(true);
      expect(canProgress("REVIEWED", "next", admin, finding)).toBe(false);

      expect(canProgress("NOT_STARTED", "prev", admin, finding)).toBe(false);
      expect(canProgress("WIP", "prev", admin, finding)).toBe(true);
      expect(canProgress("COMPLETED", "prev", admin, finding)).toBe(true);
      expect(canProgress("REVIEWED", "prev", admin, finding)).toBe(true);
    });

    it("enforces assignee permissions", () => {
      expect(canProgress("NOT_STARTED", "next", assignee, finding)).toBe(true);
      expect(canProgress("WIP", "next", assignee, finding)).toBe(true);
      // COMPLETED -> REVIEWED はレビュアーだけが行える
      expect(canProgress("COMPLETED", "next", assignee, finding)).toBe(false);

      expect(canProgress("WIP", "prev", assignee, finding)).toBe(true);
      expect(canProgress("COMPLETED", "prev", assignee, finding)).toBe(true);
      expect(canProgress("REVIEWED", "prev", assignee, finding)).toBe(true);
    });

    it("enforces reviewer permissions", () => {
      expect(canProgress("NOT_STARTED", "next", reviewer, finding)).toBe(false);
      expect(canProgress("WIP", "next", reviewer, finding)).toBe(false);
      expect(canProgress("COMPLETED", "next", reviewer, finding)).toBe(true);

      // レビュアーの差し戻しは REVIEWED -> COMPLETED だけ
      expect(canProgress("REVIEWED", "prev", reviewer, finding)).toBe(true);
      // COMPLETED -> WIP / WIP -> NOT_STARTED は担当者領域なので不可
      expect(canProgress("COMPLETED", "prev", reviewer, finding)).toBe(false);
      expect(canProgress("WIP", "prev", reviewer, finding)).toBe(false);
    });

    it("handles null assignees safely without false matches", () => {
      const unassignedFinding = { assignedUserId: null, reviewerUserId: null };
      const zeroIdUser = { id: 0, isAdmin: false };
      expect(canProgress("NOT_STARTED", "next", zeroIdUser, unassignedFinding)).toBe(false);
      expect(canProgress("WIP", "prev", zeroIdUser, unassignedFinding)).toBe(false);
    });

    it("denies access to unrelated members", () => {
      expect(canProgress("NOT_STARTED", "next", otherMember, finding)).toBe(false);
      expect(canProgress("WIP", "next", otherMember, finding)).toBe(false);
      expect(canProgress("COMPLETED", "next", otherMember, finding)).toBe(false);
      expect(canProgress("REVIEWED", "prev", otherMember, finding)).toBe(false);
    });
  });
});
