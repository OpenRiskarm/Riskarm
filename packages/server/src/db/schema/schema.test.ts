import { getTableColumns } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import {
  authzCells,
  domainRoles,
  domains,
  domainsRelations,
  endpoints,
  findingLocations,
  findings,
  findingsRelations,
  findingTemplates,
  perspectives,
  settings,
  testItems,
  users,
  usersRelations,
} from "./index";

describe("D1 Database Schema", () => {
  describe("users table", () => {
    it("has expected columns and static defaults", () => {
      const cols = getTableColumns(users);
      expect(Object.keys(cols)).toHaveLength(4);
      expect(cols.id).toBeDefined();
      expect(cols.username).toBeDefined();
      expect(cols.passwordHash).toBeDefined();
      expect(cols.isAdmin).toBeDefined();
      expect(cols.isAdmin.default).toBe(false);
    });
  });

  describe("domains table", () => {
    it("has expected columns and static defaults", () => {
      const cols = getTableColumns(domains);
      expect(Object.keys(cols)).toHaveLength(16);
      expect(cols.id).toBeDefined();
      expect(cols.name).toBeDefined();
      expect(cols.description.default).toBe("");
      expect(cols.url.default).toBe("");
      expect(cols.startDate).toBeDefined();
      expect(cols.endDate).toBeDefined();
      expect(cols.surveyItems).toBeDefined();
      expect(cols.attributeIds).toBeDefined();
      expect(cols.createdAt).toBeDefined();
      expect(cols.deleted.default).toBe(false);
      expect(cols.deletedAt).toBeDefined();
      expect(cols.reportLayout.default).toBe("standard");
      expect(cols.reportAuthor.notNull).toBe(false);
      expect(cols.reportSections.notNull).toBe(false);
      expect(cols.reportConfigVersion.default).toBe(1);
      expect(cols.version.default).toBe(1);
    });
  });

  describe("findings table", () => {
    it("has expected columns including optimistic lock version, createdAt, and soft delete", () => {
      const cols = getTableColumns(findings);
      expect(Object.keys(cols)).toHaveLength(22);
      expect(cols.id).toBeDefined();
      expect(cols.title).toBeDefined();
      expect(cols.domainId).toBeDefined();
      expect(cols.assignedUserId).toBeDefined();
      expect(cols.reviewerUserId).toBeDefined();
      expect(cols.status.default).toBe("NOT_STARTED");
      expect(cols.notFound.default).toBe(false);
      expect(cols.severity.default).toBe("その他");
      expect(cols.feasibility.default).toBe("不可");
      expect(cols.riskLevel.default).toBe("その他");
      expect(cols.severityReason.default).toBe("");
      expect(cols.feasibilityReason.default).toBe("");
      expect(cols.description.default).toBe("");
      expect(cols.reproductionSteps).toBeDefined();
      expect(cols.solutions.default).toBe("");
      expect(cols.otherRemarks.default).toBe("");
      expect(cols.references).toBeDefined();
      expect(cols.version.default).toBe(1);
      expect(cols.createdAt).toBeDefined();
      expect(cols.updatedAt).toBeDefined();
      expect(cols.deleted.default).toBe(false);
      expect(cols.deletedAt).toBeDefined();
    });
  });

  describe("finding_templates table", () => {
    it("has expected 18 columns matching findings core attributes", () => {
      const cols = getTableColumns(findingTemplates);
      expect(Object.keys(cols)).toHaveLength(18);
      expect(cols.deleted.default).toBe(false);
      expect(cols.deletedAt).toBeDefined();
      expect(cols.id).toBeDefined();
      expect(cols.title).toBeDefined();
      expect(cols.severity.default).toBe("その他");
      expect(cols.feasibility.default).toBe("不可");
      expect(cols.riskLevel.default).toBe("その他");
      expect(cols.severityReason.default).toBe("");
      expect(cols.feasibilityReason.default).toBe("");
      expect(cols.description.default).toBe("");
      expect(cols.reproductionSteps).toBeDefined();
      expect(cols.solutions.default).toBe("");
      expect(cols.otherRemarks.default).toBe("");
      expect(cols.references).toBeDefined();
      expect(cols.notFound.default).toBe(false);
      expect(cols.category.default).toBe("");
      expect(cols.attributeIds).toBeDefined();
      expect(cols.version.default).toBe(1);
    });
  });

  describe("endpoints table", () => {
    it("has expected columns, optimistic lock version, and soft delete", () => {
      const cols = getTableColumns(endpoints);
      expect(Object.keys(cols)).toHaveLength(14);
      expect(cols.domainId).toBeDefined();
      expect(cols.origin.default).toBe("");
      expect(cols.method).toBeDefined();
      expect(cols.path).toBeDefined();
      expect(cols.description.default).toBe("");
      expect(cols.parameters.defaultFn?.()).toEqual([]);
      expect(cols.source.default).toBe("manual");
      expect(cols.assigneeUserId.notNull).toBe(false);
      expect(cols.version.default).toBe(1);
      expect(cols.deleted.default).toBe(false);
      expect(cols.deletedAt).toBeDefined();
      expect(cols.createdAt).toBeDefined();
      expect(cols.updatedAt).toBeDefined();
    });
  });

  describe("finding_locations table", () => {
    it("has expected columns", () => {
      const cols = getTableColumns(findingLocations);
      // insertFindingLocations の INSERT…SELECT はこの順に値を並べる
      expect(Object.keys(cols)).toEqual([
        "id",
        "findingId",
        "endpointId",
        "parameter",
        "sortOrder",
        "roleId",
        "target",
      ]);
      expect(cols.roleId.notNull).toBe(false);
      expect(cols.findingId.notNull).toBe(true);
      expect(cols.endpointId.notNull).toBe(true);
      expect(cols.parameter.default).toBe("");
      expect(cols.sortOrder.default).toBe(0);
    });
  });

  describe("perspectives table", () => {
    it("has expected columns and soft delete", () => {
      const cols = getTableColumns(perspectives);
      expect(Object.keys(cols)).toHaveLength(18);
      expect(cols.target.default).toBe("ENDPOINT");
      expect(cols.title).toBeDefined();
      expect(cols.domainId.notNull).toBe(false);
      expect(cols.category.default).toBe("");
      expect(cols.description.default).toBe("");
      expect(cols.procedure.default).toBe("");
      expect(cols.remediation.default).toBe("");
      expect(cols.references.defaultFn?.()).toEqual([]);
      expect(cols.appliesToMethods.defaultFn?.()).toEqual([]);
      expect(cols.attributeIds).toBeDefined();
      expect(cols.defaultTemplateId).toBeDefined();
      expect(cols.sortOrder.default).toBe(0);
      expect(cols.deleted.default).toBe(false);
      expect(cols.deletedAt).toBeDefined();
      expect(cols.createdAt).toBeDefined();
      expect(cols.updatedAt).toBeDefined();
    });
  });

  describe("test_items table", () => {
    it("has expected columns, note version, and soft delete", () => {
      const cols = getTableColumns(testItems);
      expect(Object.keys(cols)).toHaveLength(14);
      expect(cols.domainId.notNull).toBe(true);
      // エンドポイントと遷移フローのどちらか一方を持つ（CHECK 制約は 0018 の D1 のテストで確かめる）
      expect(cols.endpointId.notNull).toBe(false);
      expect(cols.flowId.notNull).toBe(false);
      expect(cols.perspectiveId.notNull).toBe(true);
      expect(cols.progress.default).toBe("NOT_STARTED");
      expect(cols.result.default).toBe("UNDETERMINED");
      expect(cols.assigneeUserId.notNull).toBe(false);
      expect(cols.note.default).toBe("");
      expect(cols.version.default).toBe(1);
      expect(cols.deleted.default).toBe(false);
      expect(cols.deletedAt).toBeDefined();
      expect(cols.createdAt).toBeDefined();
      expect(cols.updatedAt).toBeDefined();
    });
  });

  describe("domain_roles table", () => {
    it("has expected columns and soft delete", () => {
      const cols = getTableColumns(domainRoles);
      expect(Object.keys(cols)).toHaveLength(9);
      expect(cols.domainId.notNull).toBe(true);
      expect(cols.name.notNull).toBe(true);
      expect(cols.sortOrder.default).toBe(0);
      expect(cols.deleted.default).toBe(false);
      expect(cols.deletedAt).toBeDefined();
      expect(cols.createdAt).toBeDefined();
      expect(cols.updatedAt).toBeDefined();
    });
  });

  describe("authz_cells table", () => {
    it("has expected columns; expected is nullable and actual defaults to UNVERIFIED", () => {
      const cols = getTableColumns(authzCells);
      expect(Object.keys(cols)).toHaveLength(8);
      expect(cols.endpointId.notNull).toBe(true);
      expect(cols.roleId.notNull).toBe(true);
      expect(cols.target.default).toBe("OWN");
      expect(cols.expected.notNull).toBe(false);
      expect(cols.actual.default).toBe("UNVERIFIED");
      expect(cols.note.default).toBe("");
      expect(cols.updatedAt).toBeDefined();
    });
  });

  describe("settings table", () => {
    it("has expected columns and defaults", () => {
      const cols = getTableColumns(settings);
      expect(Object.keys(cols)).toHaveLength(11);
      expect(cols.id).toBeDefined();
      expect(cols.reportAuthor.default).toBe("");
      expect(cols.reportTitle.default).toBe("脆弱性診断結果_{{domain.name}}");
      expect(cols.notFoundPrefix.default).toBe("[未検出]");
      expect(cols.sessionTtlDays.default).toBe(7);
      expect(cols.reportHeaderLogo.notNull).toBe(false);
    });
  });

  describe("relations", () => {
    it("defines relations for users, domains, and findings with correct tables", () => {
      expect(usersRelations).toBeDefined();
      expect(domainsRelations).toBeDefined();
      expect(findingsRelations).toBeDefined();
      expect(usersRelations.table).toBe(users);
      expect(domainsRelations.table).toBe(domains);
      expect(findingsRelations.table).toBe(findings);
    });

    it("verifies default functions on domains, findings, and templates", () => {
      const dCols = getTableColumns(domains);
      const fCols = getTableColumns(findings);
      const tCols = getTableColumns(findingTemplates);

      expect(typeof dCols.startDate.defaultFn?.()).toBe("string");
      expect(typeof dCols.endDate.defaultFn?.()).toBe("string");
      expect(typeof dCols.createdAt.defaultFn?.()).toBe("string");
      // UI 都合の「空行1つ」を保存値に持ち込まない（CSV のインポートと同じ既定値）
      expect(dCols.surveyItems.defaultFn?.()).toEqual([]);

      expect(fCols.reproductionSteps.defaultFn?.()).toEqual([""]);
      expect(fCols.references.defaultFn?.()).toEqual([]);
      expect(typeof fCols.createdAt.defaultFn?.()).toBe("string");
      expect(typeof fCols.updatedAt.defaultFn?.()).toBe("string");
      expect(
        typeof (fCols.updatedAt as unknown as { onUpdateFn?: () => string }).onUpdateFn?.(),
      ).toBe("string");

      expect(tCols.reproductionSteps.defaultFn?.()).toEqual([""]);
      expect(tCols.references.defaultFn?.()).toEqual([]);
    });
  });
});
