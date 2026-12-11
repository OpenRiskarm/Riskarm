import { Hono } from "hono";
import type { AppEnv } from "../../app";
import { adminRequired, authRequired } from "../../middleware/auth";
import { authzMatrixHandler } from "../authz/matrix";
import { createRoleHandler, listRolesHandler, reorderRolesHandler } from "../authz/roles";
import { createCredentialHandler } from "../credentials/create";
import { listCredentialsHandler } from "../credentials/list";
import { createEndpointHandler } from "../endpoints/create";
import { importEndpointsHandler } from "../endpoints/import";
import { endpointOptionsHandler, listEndpointsHandler } from "../endpoints/list";
import { createFindingHandler } from "../findings/create";
import { findingOptionsHandler, listDomainFindingsHandler } from "../findings/list-by-domain";
import { createFlowHandler } from "../flows/create";
import { listFlowsHandler } from "../flows/list";
import { createScanRunHandler } from "../scan-runs/create";
import { listScanRunsHandler } from "../scan-runs/list";
import { bulkUpdateTestItemsHandler } from "../test-items/bulk-update";
import { expandTestItemsHandler } from "../test-items/expand";
import { listDomainTestItemsHandler } from "../test-items/list";
import { testMatrixHandler } from "../test-items/matrix";
import { bulkCreateDomainHandler } from "./bulk-create";
import { bulkDeleteDomainsHandler, bulkRestoreDomainsHandler } from "./bulk-delete";
import { createDomainHandler } from "./create";
import { deleteDomainHandler } from "./delete";
import { getDomainHandler } from "./get";
import { domainOptionsHandler, listDomainsHandler } from "./list";
import { getReportConfigHandler, updateReportConfigHandler } from "./report-config";
import { restoreDomainHandler } from "./restore";
import { getDomainRevisionHandler, listDomainRevisionsHandler } from "./revisions";
import { updateDomainHandler } from "./update";

export const domains = new Hono<AppEnv>();

domains.use("/*", authRequired);

domains.get("/", ...listDomainsHandler);
domains.get("/options", ...domainOptionsHandler);
domains.post("/bulk", adminRequired, ...bulkCreateDomainHandler);
domains.post("/bulk/delete", adminRequired, ...bulkDeleteDomainsHandler);
domains.post("/bulk/restore", adminRequired, ...bulkRestoreDomainsHandler);
domains.get("/:id", ...getDomainHandler);
domains.post("/", ...createDomainHandler);
domains.put("/:id", ...updateDomainHandler);
domains.delete("/:id", adminRequired, ...deleteDomainHandler);
domains.put("/:id/restore", adminRequired, ...restoreDomainHandler);
domains.get("/:id/report-config", ...getReportConfigHandler);
domains.put("/:id/report-config", ...updateReportConfigHandler);
domains.get("/:id/revisions", ...listDomainRevisionsHandler);
domains.get("/:id/revisions/:version", ...getDomainRevisionHandler);

domains.get("/:domainId/endpoints", ...listEndpointsHandler);
domains.get("/:domainId/endpoints/options", ...endpointOptionsHandler);
domains.post("/:domainId/endpoints", ...createEndpointHandler);
domains.post("/:domainId/endpoints/import", ...importEndpointsHandler);

domains.get("/:domainId/test-items", ...listDomainTestItemsHandler);
domains.get("/:domainId/test-items/matrix", ...testMatrixHandler);
domains.post("/:domainId/test-items/expand", ...expandTestItemsHandler);
domains.put("/:domainId/test-items/bulk", ...bulkUpdateTestItemsHandler);

domains.get("/:domainId/authz", ...authzMatrixHandler);
domains.get("/:domainId/authz/roles", ...listRolesHandler);
domains.post("/:domainId/authz/roles", ...createRoleHandler);
domains.put("/:domainId/authz/roles/order", ...reorderRolesHandler);

domains.get("/:domainId/credentials", ...listCredentialsHandler);
domains.post("/:domainId/credentials", ...createCredentialHandler);

domains.get("/:domainId/flows", ...listFlowsHandler);
domains.post("/:domainId/flows", ...createFlowHandler);

domains.get("/:domainId/scan-runs", ...listScanRunsHandler);
domains.post("/:domainId/scan-runs", ...createScanRunHandler);

domains.get("/:domainId/findings", ...listDomainFindingsHandler);
domains.get("/:domainId/findings/options", ...findingOptionsHandler);

domains.post("/:domainId/findings", ...createFindingHandler);
