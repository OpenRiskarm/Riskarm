import {
  calculateRiskLevel,
  type Feasibility,
  type PerspectiveTarget,
  type Reference,
  type Severity,
} from "@riskarm/shared";

/** WSTG は wstg.owasp.org へ移り、旧 URL はトップへ転送されるため新しいパスを使う */
export const WSTG_BASE_URL = "https://wstg.owasp.org/latest/4-Web_Application_Security_Testing";

/** 発行元は利用者が参考文献に書くのと同じく明示する */
export const reference = (title: string, url: string, publisher: string): Reference => ({
  title,
  url,
  publisher,
});

export const wstg = (id: string, path: string) =>
  reference(`OWASP WSTG ${id}`, `${WSTG_BASE_URL}/${path}`, "OWASP");

export const cwe = (id: number) =>
  reference(`CWE-${id}`, `https://cwe.mitre.org/data/definitions/${id}.html`, "MITRE CWE");

export const lines = (...rows: string[]) => rows.join("\n");

/** 初期の属性の名前。属性の行は migration 0009 で入れる。名前の誤りを型で検出する */
export type AttributeName =
  | "AWS"
  | "CDN・リバースプロキシ"
  | "クラウドストレージ"
  | "GraphQL"
  | "LLM"
  | "XML"
  | "ファイルアップロード"
  | "利用者へのサブドメインの提供";

/** 対策方法（solutions）は持たない。紐付く診断観点の対策方法から作る */
export type SeedTemplate = {
  /** 開発用の seed で使う id。本番の DB には題名で照合して入れる */
  id: number;
  title: string;
  description: string;
  severity: Severity;
  feasibility: Feasibility;
  severityReason: string;
  feasibilityReason: string;
  reproductionSteps: string[];
  otherRemarks: string;
  references: Reference[];
};

/** K は共有テンプレートのキー */
export type SeedPerspective<K extends string = string> = {
  /**
   * 明示する。本番の DB は題名で照合するが、開発用の seed と既存の診断項目は id で参照する。
   * 既存の id と題名の対応は変えない（新規は空いている大きい id を使う）
   */
  id: number;
  title: string;
  description: string;
  procedure: string;
  remediation: string;
  /** 省略するとエンドポイントを対象にする */
  target?: PerspectiveTarget;
  appliesToMethods: string[];
  /** 前提となる技術の属性。省略した診断観点は共通になり、どのドメインにも該当する */
  attributes?: AttributeName[];
  references: Reference[];
  /**
   * 「脆弱性あり」から Finding を作成するときのテンプレート。
   * 複数の診断観点で共有するものはキー、この診断観点だけのものはその場で定義する
   */
  template?: K | SeedTemplate;
};

/** 診断観点の既定のテンプレート（共有はキー、専用はその場の定義） */
export function resolveSeedTemplate<K extends string>(
  shared: Record<K, SeedTemplate>,
  template: K | SeedTemplate | undefined,
) {
  return typeof template === "string" ? shared[template] : template;
}

/** 診断観点の対策方法は言語・構成ごとの選択肢を並べているため、Finding では対象に当てはまるものだけを残させる */
const SOLUTIONS_TODO =
  "!!TODO!! 診断対象の言語・フレームワーク・構成に当てはまる対策だけを残し、当てはまらない項目とこの行を削除する。";

/** 紐付く診断観点どうしで同じ値にする項目と、食い違ったときの例外に載せる名前 */
const SHARED_FIELD_LABELS = { remediation: "対策方法", category: "分類" } as const;

/**
 * 共有テンプレート（キーで参照）と、診断観点が専用に持つテンプレートを集める。
 * テンプレートの対策方法と分類は、紐付く診断観点と同じ値にする（二重に書かない）。属性は紐付く診断観点の属性の和にする。
 * 紐付く診断観点がない、対策方法や分類が食い違う、id や題名が重なる（本番は題名で照合する）ときは例外を投げる。
 */
export function buildSeedTemplates<K extends string>(
  shared: Record<K, SeedTemplate>,
  perspectives: {
    title: string;
    remediation: string;
    category: string;
    attributes?: readonly string[];
    template?: K | SeedTemplate;
  }[],
) {
  type Linked = (typeof perspectives)[number];
  const sameValue = (key: string, linked: Linked[], field: keyof typeof SHARED_FIELD_LABELS) => {
    const values = [...new Set(linked.map((p) => p[field]))];
    if (values.length !== 1) {
      throw new Error(
        `テンプレート ${key} に紐付く診断観点の${SHARED_FIELD_LABELS[field]}が ${values.length} 通りあります（1 通りにしてください）: ${linked.map((p) => p.title).join("、")}`,
      );
    }
    return values[0];
  };
  const fromLinked = (key: string, template: SeedTemplate, linked: Linked[]) => ({
    template,
    solutions: sameValue(key, linked, "remediation"),
    category: sameValue(key, linked, "category"),
    attributes: [...new Set(linked.flatMap((p) => p.attributes ?? []))],
  });
  const sharedTemplates = (Object.entries(shared) as [K, SeedTemplate][]).map(([key, template]) =>
    fromLinked(
      key,
      template,
      perspectives.filter((p) => p.template === key),
    ),
  );
  const ownTemplates = perspectives.flatMap((p) =>
    typeof p.template === "object" ? [fromLinked(p.template.title, p.template, [p])] : [],
  );
  const all = [...sharedTemplates, ...ownTemplates];
  for (const field of ["id", "title"] as const) {
    const values = all.map(({ template }) => template[field]);
    const duplicated = values.filter((value, index) => values.indexOf(value) !== index);
    if (duplicated.length > 0) {
      throw new Error(`テンプレートの ${field} が重なっています: ${duplicated.join("、")}`);
    }
  }
  return all.map(({ template, solutions, category, attributes }) => ({
    ...template,
    category,
    attributes,
    solutions: `${SOLUTIONS_TODO}\n\n${solutions}`,
    riskLevel: calculateRiskLevel(template.severity, template.feasibility),
    reproductionSteps: JSON.stringify(template.reproductionSteps),
    references: JSON.stringify(template.references),
  }));
}

/**
 * 診断観点とテンプレートの集合。分類は categories の順、分類ごとの診断観点は byCategory で渡し、分類の抜けを型で検出する。
 * 表示順は「分類の順 × 1000 + 分類内の位置 × 10」（後から間に挿入できるよう間隔を空ける）
 */
export function buildSeedLibrary<C extends string, K extends string>(
  categories: readonly C[],
  byCategory: Record<C, SeedPerspective<K>[]>,
  shared: Record<K, SeedTemplate>,
) {
  const perspectives = categories.flatMap((category, categoryIndex) =>
    byCategory[category].map((perspective, index) => ({
      ...perspective,
      category,
      attributes: perspective.attributes ?? [],
      defaultTemplateId: resolveSeedTemplate(shared, perspective.template)?.id ?? null,
      sortOrder: (categoryIndex + 1) * 1000 + (index + 1) * 10,
    })),
  );
  return { perspectives, templates: buildSeedTemplates(shared, perspectives) };
}

export type SeedLibrary = ReturnType<typeof buildSeedLibrary>;
