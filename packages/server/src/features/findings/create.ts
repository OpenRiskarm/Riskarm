import {
  calculateRiskLevel,
  createFindingSchema,
  FINDING_FLOW_NOT_FOUND,
  FINDING_FLOWS_MAX,
  FINDING_FLOWS_TOO_MANY,
  FINDING_LOCATIONS_MAX,
  FINDING_LOCATIONS_TOO_MANY,
  FINDING_TEST_ITEM_NOT_FOUND,
  type FindingResponse,
} from "@riskarm/shared";
import { sql } from "drizzle-orm";
import { createFactory } from "hono/factory";
import type { AppEnv } from "../../app";
import { findings } from "../../db/schema";
import { authenticatedUser } from "../../middleware/auth";
import { stripAttachmentSignaturesInRecord } from "../../shared/attachment-signing";
import { runBatch } from "../../shared/batch";
import { actorName, notify } from "../../shared/notifications";
import { zValidator } from "../../shared/validator";
import { splitEndpointsOfOtherLocations } from "../authz/query";
import { DOMAIN_NOT_FOUND, findActiveDomain } from "../domains/query";
import { checkFlowsToLink, insertFindingFlows, withTestItemFlows } from "./flow-links";
import { findLocationRefs, insertFindingLocations, toFindingLocations } from "./locations";
import { domainFindingParamSchema } from "./schema";
import {
  checkTestItemsToLink,
  insertFindingTestItems,
  linksDeletedDuringSave,
  loadTestItemsOfFinding,
  withTestItemLocations,
} from "./test-item-links";

const factory = createFactory<AppEnv>();

export const createFindingHandler = factory.createHandlers(
  zValidator("param", domainFindingParamSchema),
  zValidator("json", createFindingSchema),
  async (c) => {
    const db = c.get("db");
    const currentUser = authenticatedUser(c);
    const { domainId } = c.req.valid("param");
    // 署名付きURLがそのまま保存されると期限切れで画像が壊れるため、素のURLへ戻す
    const data = stripAttachmentSignaturesInRecord(c.req.valid("json"));

    const targetDomain = await findActiveDomain(db, domainId);
    if (!targetDomain) {
      return c.json({ error: DOMAIN_NOT_FOUND }, 404);
    }

    const testItemCheck = await checkTestItemsToLink(db, domainId, data.testItemIds);
    if ("missingIds" in testItemCheck) {
      return c.json(
        { error: FINDING_TEST_ITEM_NOT_FOUND, testItemIds: testItemCheck.missingIds },
        400,
      );
    }
    // 発生箇所を省略したときだけ、紐づける診断項目のエンドポイントを加える。
    // 指定した発生箇所はそのまま保存する（画面は診断項目を選んだときに加えている）
    const locations = data.locations ?? withTestItemLocations([], testItemCheck.newlyLinked);
    if (locations.length > FINDING_LOCATIONS_MAX) {
      return c.json({ error: FINDING_LOCATIONS_TOO_MANY }, 400);
    }
    // 遷移フローも同じく、省略したときだけ紐づける診断項目の遷移フローにする
    const flowIds = data.flowIds ?? withTestItemFlows([], testItemCheck.newlyLinked);
    if (flowIds.length > FINDING_FLOWS_MAX) {
      return c.json({ error: FINDING_FLOWS_TOO_MANY }, 400);
    }

    const [locationRefs, flowCheck] = await Promise.all([
      findLocationRefs(db, domainId, locations),
      checkFlowsToLink(db, domainId, flowIds),
    ]);
    if ("error" in locationRefs) {
      return c.json({ error: locationRefs.error }, 400);
    }
    if ("missingIds" in flowCheck) {
      return c.json({ error: FINDING_FLOW_NOT_FOUND, flowIds: flowCheck.missingIds }, 400);
    }

    const riskLevel = calculateRiskLevel(data.severity, data.feasibility);
    const now = new Date().toISOString();

    const insertFinding = db
      .insert(findings)
      .values({
        title: data.title,
        domainId,
        assignedUserId: currentUser.id,
        reviewerUserId: null,
        status: "NOT_STARTED",
        notFound: data.notFound,
        severity: data.severity,
        feasibility: data.feasibility,
        riskLevel,
        severityReason: data.severityReason,
        feasibilityReason: data.feasibilityReason,
        description: data.description,
        reproductionSteps: data.reproductionSteps,
        solutions: data.solutions,
        otherRemarks: data.otherRemarks,
        references: data.references,
        version: 1,
        createdAt: now,
        updatedAt: now,
        deleted: false,
      })
      .returning();

    // 同じ batch（トランザクション）の中なので、直前に入れた Finding が id の最大値になる。
    // last_insert_rowid() は INSERT…SELECT の途中で発生箇所の行の id に変わるため使わない
    const newFindingId = sql`(SELECT max(${findings.id}) FROM ${findings})`;
    let newFinding: typeof findings.$inferSelect;
    try {
      [[newFinding]] = await runBatch(db, [
        insertFinding,
        ...(locations.length > 0
          ? [
              insertFindingLocations(db, newFindingId, locations),
              splitEndpointsOfOtherLocations(
                db,
                sql`finding_locations.finding_id = ${newFindingId}`,
              ),
            ]
          : []),
        ...(data.testItemIds.length > 0
          ? [insertFindingTestItems(db, newFindingId, data.testItemIds)]
          : []),
        ...(flowIds.length > 0 ? [insertFindingFlows(db, newFindingId, flowIds)] : []),
      ]);
    } catch (error) {
      return c.json(
        await linksDeletedDuringSave(db, error, {
          domainId,
          testItemIds: data.testItemIds,
          flowIds,
        }),
        400,
      );
    }
    notify(c, {
      kind: "finding.created",
      actor: actorName(c),
      finding: { id: newFinding.id, title: newFinding.title },
    });

    const response: FindingResponse = {
      ...newFinding,
      locations: toFindingLocations(locations, locationRefs, targetDomain.url),
      testItems: data.testItemIds.length > 0 ? await loadTestItemsOfFinding(db, newFinding.id) : [],
      flows: flowCheck.flows,
      domain: {
        id: targetDomain.id,
        name: targetDomain.name,
        deleted: false,
      },
      assignedUser: {
        id: currentUser.id,
        username: currentUser.username,
        isAdmin: currentUser.isAdmin,
      },
      reviewerUser: null,
    };

    return c.json<FindingResponse>(response, 201);
  },
);
