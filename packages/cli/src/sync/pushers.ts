import {
  assignFindingSchema,
  assignReviewerSchema,
  attributeInputSchema,
  createDomainSchema,
  createFindingSchema,
  createPerspectiveSchema,
  createTemplateSchema,
  credentialInputSchema,
  endpointInputSchema,
  findingStatusValues,
  flowInputSchema,
  roleSchema,
  scanRunInputSchema,
  splitEndpointSchema,
  updateDomainSchema,
  updateEndpointSchema,
  updateFindingSchema,
  updateFlowSchema,
  updatePerspectiveSchema,
  updateReportConfigSchema,
  updateScanRunSchema,
  updateTemplateSchema,
  updateTestItemSchema,
  upsertCellSchema,
} from "@riskarm/shared";
import type { z } from "zod";

/** サーバーへ送る要求。version は送る直前に、その時点のバージョンを本文に加える */
export interface PlannedRequest {
  method: "POST" | "PUT" | "PATCH" | "DELETE";
  path: string;
  body?: Record<string, unknown>;
  /** 本文に加えるバージョン。record は対象のバージョン、reportConfig はドメインの報告書の設定のバージョン */
  version?: "record" | "reportConfig";
  /**
   * 作成の要求だけが持つ、作成の後に続けて送る要求。作成の応答（id など）から作る。
   * 値の検証は作成の要求を作るときに済ませる
   */
  after?: (created: Record<string, unknown>) => PlannedRequest[];
}

export interface UpdateTarget {
  /** key を持つ種類（認可のセル）は undefined */
  id?: number;
  /** key を持つ種類の、ファイル名から読んだ key の値 */
  key?: Record<string, unknown>;
  /** ファイルの全項目 */
  fields: Record<string, unknown>;
  /** 取得した内容の全項目 */
  base: Record<string, unknown>;
  /** 取得した内容から変わった項目 */
  changed: readonly string[];
}

/** 検証の失敗。送信の前に、ファイルごとにすべて示す */
export class ValidationError extends Error {}

/** 種類ごとの、ファイルの変更をサーバーへの要求にする方法 */
export interface Pusher {
  /** 変わった項目を送る要求。項目ごとに API が分かれる種類は複数になる */
  update(target: UpdateTarget): PlannedRequest[];
  /** 新規のファイルを作成する要求。応答の id が作成した ID になる */
  create(record: {
    domainId?: number;
    key?: Record<string, unknown>;
    fields: Record<string, unknown>;
  }): PlannedRequest;
  /** 削除する要求 */
  remove(id: number | undefined): PlannedRequest;
}

const pick = (fields: Record<string, unknown>, keys: readonly string[]) =>
  Object.fromEntries(keys.filter((key) => key in fields).map((key) => [key, fields[key]]));

/** API と同じスキーマで検証する。失敗は項目ごとの文面にする */
function validate(schema: z.ZodType, body: Record<string, unknown>): Record<string, unknown> {
  // version は送る直前に加えるので、検証には仮の値を使う
  const result = schema.safeParse({ ...body, version: 1 });
  if (!result.success) {
    throw new ValidationError(
      result.error.issues
        .map((issue) => `${issue.path.join(".") || "(全体)"}: ${issue.message}`)
        .join("; "),
    );
  }
  return body;
}

/** 内容の更新とは別の API で送る項目 */
const FINDING_WORKFLOW_FIELDS = ["status", "assignedUserId", "reviewerUserId"];

/** 進捗は 1 段ずつ進める API なので、段の数だけ要求にする */
function progressRequests(id: number | undefined, from: unknown, to: unknown): PlannedRequest[] {
  const [fromIndex, toIndex] = [from, to].map((status) =>
    findingStatusValues.indexOf(status as (typeof findingStatusValues)[number]),
  ) as [number, number];
  if (toIndex === -1) {
    throw new ValidationError(`status: ${findingStatusValues.join("、")} のいずれかにしてください`);
  }
  const action = toIndex > fromIndex ? "next" : "prev";
  return Array.from({ length: Math.abs(toIndex - fromIndex) }, () => ({
    method: "PUT" as const,
    path: `/api/findings/${id}/progress`,
    body: { action },
    version: "record" as const,
  }));
}

const finding: Pusher = {
  update({ id, fields, base, changed }) {
    const requests: PlannedRequest[] = [];
    const content = changed.filter((key) => !FINDING_WORKFLOW_FIELDS.includes(key));
    // 紐づけを変えて発生箇所や遷移フローを省略すると、サーバーが紐づけた項目のものを加える。
    // ファイルに書いたとおりになるよう、紐づけを変えたときは併せて送る
    if (content.includes("testItemIds")) {
      for (const key of ["locations", "flowIds"]) {
        if (!content.includes(key)) content.push(key);
      }
    }
    if (content.length > 0) {
      requests.push({
        method: "PUT",
        path: `/api/findings/${id}`,
        body: validate(updateFindingSchema, pick(fields, content)),
        version: "record",
      });
    }
    if (changed.includes("reviewerUserId")) {
      requests.push({
        method: "PUT",
        path: `/api/findings/${id}/assign-reviewer`,
        body: validate(assignReviewerSchema, pick(fields, ["reviewerUserId"])),
        version: "record",
      });
    }
    if (changed.includes("assignedUserId")) {
      requests.push({
        method: "PUT",
        path: `/api/findings/${id}/assign`,
        body: validate(assignFindingSchema, pick(fields, ["assignedUserId"])),
        version: "record",
      });
    }
    if (changed.includes("status")) {
      requests.push(...progressRequests(id, base.status, fields.status));
    }
    return requests;
  },
  create({ domainId, fields }) {
    const { status, assignedUserId, reviewerUserId, ...content } = fields;
    // 進捗、担当者、レビュアーは作成の API に無いので、作成の後にそれぞれの API で送る
    if (status !== undefined) progressRequests(undefined, findingStatusValues[0], status);
    const reviewer =
      reviewerUserId == null ? undefined : validate(assignReviewerSchema, { reviewerUserId });
    const assignee =
      assignedUserId === undefined ? undefined : validate(assignFindingSchema, { assignedUserId });
    return {
      method: "POST",
      path: `/api/domains/${domainId}/findings`,
      body: validate(createFindingSchema, content),
      after: (created) => [
        ...(reviewer
          ? [
              {
                method: "PUT" as const,
                path: `/api/findings/${created.id}/assign-reviewer`,
                body: reviewer,
                version: "record" as const,
              },
            ]
          : []),
        // 作成したユーザーが担当者になる。同じユーザーの指定は送らない（担当者の変更は管理者だけができる）
        ...(assignee && assignedUserId !== created.assignedUserId
          ? [
              {
                method: "PUT" as const,
                path: `/api/findings/${created.id}/assign`,
                body: assignee,
                version: "record" as const,
              },
            ]
          : []),
        ...(status === undefined
          ? []
          : progressRequests(created.id as number, created.status, status)),
      ],
    };
  },
  remove: (id) => ({ method: "DELETE", path: `/api/findings/${id}` }),
};

const template: Pusher = {
  update: ({ id, fields, changed }) => [
    {
      method: "PUT",
      path: `/api/templates/${id}`,
      body: validate(updateTemplateSchema, pick(fields, changed)),
      version: "record",
    },
  ],
  create: ({ fields }) => ({
    method: "POST",
    path: "/api/templates",
    body: validate(createTemplateSchema, fields),
  }),
  remove: (id) => ({ method: "DELETE", path: `/api/templates/${id}` }),
};

/** ドメインの項目のうち、報告書の設定の API で更新するもの。ファイルの項目名 → API の項目名 */
const REPORT_CONFIG_FIELDS = {
  reportLayout: "layout",
  reportAuthor: "author",
  reportSections: "sections",
} as const;
const reportConfigKeys = Object.keys(REPORT_CONFIG_FIELDS);

const domain: Pusher = {
  update({ id, fields, changed }) {
    // 期間の null は API が「変更しない」として扱うので、送っても変わらない
    const emptyDates = ["startDate", "endDate"].filter(
      (key) => changed.includes(key) && fields[key] === null,
    );
    if (emptyDates.length > 0) {
      throw new ValidationError(`${emptyDates.join("、")}: 日付を YYYY-MM-DD で書いてください`);
    }
    const requests: PlannedRequest[] = [];
    const basic = changed.filter((key) => !reportConfigKeys.includes(key));
    if (basic.length > 0) {
      requests.push({
        method: "PUT",
        path: `/api/domains/${id}`,
        body: validate(updateDomainSchema, pick(fields, basic)),
        version: "record",
      });
    }
    if (changed.some((key) => reportConfigKeys.includes(key))) {
      // 報告書の設定は 3 項目をまとめて置き換える API なので、変わっていない項目も送る
      const body = Object.fromEntries(
        Object.entries(REPORT_CONFIG_FIELDS).map(([key, name]) => [name, fields[key]]),
      );
      requests.push({
        method: "PUT",
        path: `/api/domains/${id}/report-config`,
        body: validate(updateReportConfigSchema, body),
        version: "reportConfig",
      });
    }
    return requests;
  },
  create({ fields }) {
    const report = reportConfigKeys.filter((key) => key in fields);
    if (report.length > 0) {
      throw new ValidationError(
        `新規のドメインには ${report.join("、")} を書けません。作成した後に編集してください`,
      );
    }
    return { method: "POST", path: "/api/domains", body: validate(createDomainSchema, fields) };
  },
  remove: (id) => ({ method: "DELETE", path: `/api/domains/${id}` }),
};

/** 作成と削除の要求を、パスだけが違う種類でそろえる */
const createIn =
  (collection: string, schema: z.ZodType): Pusher["create"] =>
  ({ domainId, fields }) => ({
    method: "POST",
    path: `/api/domains/${domainId}/${collection}`,
    body: validate(schema, fields),
  });
const removeAt =
  (resource: string): Pusher["remove"] =>
  (id) => ({ method: "DELETE", path: `/api/${resource}/${id}` });

/** 作成の後は変えられない項目を変えていたら、検証の失敗にする（更新のスキーマに無く、送っても無視される） */
function rejectChanges(changed: readonly string[], immutable: readonly string[]): void {
  const rejected = changed.filter((key) => immutable.includes(key));
  if (rejected.length > 0) {
    throw new ValidationError(`${rejected.join("、")} は作成の後に変更できません`);
  }
}

/** OWN と OTHER に分ける、または分割を解除する要求 */
const splitRequest = (id: unknown, split: unknown): PlannedRequest => ({
  method: "PUT",
  path: `/api/authz/endpoints/${id}/split`,
  body: validate(splitEndpointSchema, { split }),
});

const endpoint: Pusher = {
  update({ id, fields, changed }) {
    const requests: PlannedRequest[] = [];
    // 分割は先に送る。解除できないとき（OTHER の発生箇所を持つ Finding がある）は、他の項目も送らない
    if (changed.includes("authzSplit")) requests.push(splitRequest(id, fields.authzSplit));
    const content = changed.filter((key) => key !== "authzSplit");
    if (content.length > 0) {
      requests.push({
        method: "PUT",
        path: `/api/endpoints/${id}`,
        body: validate(updateEndpointSchema, pick(fields, content)),
        version: "record",
      });
    }
    return requests;
  },
  create({ domainId, fields: { authzSplit, ...fields } }) {
    if (authzSplit !== undefined) splitRequest(undefined, authzSplit);
    return {
      method: "POST",
      path: `/api/domains/${domainId}/endpoints`,
      body: validate(endpointInputSchema, fields),
      after: (created) => (authzSplit === true ? [splitRequest(created.id, true)] : []),
    };
  },
  remove: removeAt("endpoints"),
};

// フロー、認証情報、スキャン記録の更新は全体を置き換える API なので、変わっていない項目も送る
const flow: Pusher = {
  update: ({ id, fields }) => [
    {
      method: "PUT",
      path: `/api/flows/${id}`,
      body: validate(updateFlowSchema, fields),
      version: "record",
    },
  ],
  create: createIn("flows", flowInputSchema),
  remove: removeAt("flows"),
};

const credential: Pusher = {
  update: ({ id, fields }) => [
    {
      method: "PUT",
      path: `/api/credentials/${id}`,
      body: validate(credentialInputSchema, fields),
      version: "record",
    },
  ],
  create: createIn("credentials", credentialInputSchema),
  remove: removeAt("credentials"),
};

const scanRun: Pusher = {
  update: ({ id, fields }) => [
    {
      method: "PUT",
      path: `/api/scan-runs/${id}`,
      body: validate(updateScanRunSchema, fields),
      version: "record",
    },
  ],
  create: createIn("scan-runs", scanRunInputSchema),
  remove: removeAt("scan-runs"),
};

const testItem: Pusher = {
  update: ({ id, fields, changed }) => [
    {
      method: "PATCH",
      path: `/api/test-items/${id}`,
      body: validate(updateTestItemSchema, pick(fields, changed)),
      // 進捗・結果・担当は後の保存が有効。メモだけがバージョンを確かめる
      ...(changed.includes("note") && { version: "record" as const }),
    },
  ],
  create() {
    throw new ValidationError(
      "診断項目はファイルから作成できません。riskarm api POST /api/domains/<ドメインのID>/test-items/expand で作成してください（画面で作成したときは riskarm pull で取得します）",
    );
  },
  remove: removeAt("test-items"),
};

/** ロールの名前。並び順（sortOrder）はドメインのロールをまとめて並べ替える API で送るので、ここでは検証だけをする */
function roleName(fields: Record<string, unknown>): Record<string, unknown> {
  if ("sortOrder" in fields && !Number.isInteger(fields.sortOrder)) {
    throw new ValidationError("sortOrder: 整数で書いてください");
  }
  return validate(roleSchema, pick(fields, ["name"]));
}

const role: Pusher = {
  update: ({ id, fields, changed }) => {
    const body = roleName(fields);
    return changed.includes("name")
      ? [{ method: "PUT", path: `/api/authz/roles/${id}`, body, version: "record" }]
      : [];
  },
  create: ({ domainId, fields }) => ({
    method: "POST",
    path: `/api/domains/${domainId}/authz/roles`,
    body: roleName(fields),
  }),
  remove: removeAt("authz/roles"),
};

/** セルは対象（エンドポイント、ロール、自分か他の利用者のデータか）を指定して値を置く API で、作成と更新の区別が無い */
const upsertCell = (key: Record<string, unknown> | undefined, values: Record<string, unknown>) => {
  if (!key) {
    throw new ValidationError(
      "認可のセルのファイル名は <エンドポイントのID>-<ロールのID>-<OWN か OTHER>.md にしてください",
    );
  }
  return {
    method: "PUT" as const,
    path: "/api/authz/cells",
    body: validate(upsertCellSchema, { ...key, ...values }),
  };
};
const authzCell: Pusher = {
  // 未設定のセルのファイルは version の行が無く、0（行が無いこと）を送る（push.ts の planPush）
  update: ({ key, fields, changed }) => [
    { ...upsertCell(key, pick(fields, changed)), version: "record" },
  ],
  create: ({ key, fields }) => upsertCell(key, fields),
  remove() {
    throw new ValidationError(
      "認可のセルは削除できません。未設定に戻すには expected を null、actual を UNVERIFIED、メモを空にしてください",
    );
  },
};

const perspective: Pusher = {
  update({ id, fields, changed }) {
    rejectChanges(changed, ["target", "domainId"]);
    return [
      {
        method: "PUT",
        path: `/api/perspectives/${id}`,
        body: validate(updatePerspectiveSchema, pick(fields, changed)),
        version: "record",
      },
    ];
  },
  create: ({ fields }) => ({
    method: "POST",
    path: "/api/perspectives",
    body: validate(createPerspectiveSchema, fields),
  }),
  remove: removeAt("perspectives"),
};

const attribute: Pusher = {
  update: ({ id, fields }) => [
    {
      method: "PUT",
      path: `/api/attributes/${id}`,
      body: validate(attributeInputSchema, fields),
      version: "record",
    },
  ],
  create: ({ fields }) => ({
    method: "POST",
    path: "/api/attributes",
    body: validate(attributeInputSchema, fields),
  }),
  remove: removeAt("attributes"),
};

/** 種類の名前（Kind.name）で引く */
export const pushers: Record<string, Pusher> = {
  finding,
  template,
  domain,
  endpoint,
  flow,
  testItem,
  role,
  authzCell,
  credential,
  scanRun,
  perspective,
  attribute,
};
