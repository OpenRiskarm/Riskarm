import { writeFile } from "node:fs/promises";
import { expect, type Page, test } from "@playwright/test";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import type { StructTreeNode } from "pdfjs-dist/types/src/display/api";
import { normalizeToA4 } from "../packages/server/src/features/reports/pdf-page-size";
import { readReportPageMap } from "../packages/server/src/features/reports/pdf-pagination";
import { type DomainReportResponse, domainReportResponseSchema } from "../packages/shared/src";
import { loginAsRole } from "./helpers";

const codeEvidence = [
  "値は `account_id=1742` と `a  b`。",
  "",
  "```javascript",
  'const message = "日本語の検証";',
  "console.log(message);",
  "```",
  "",
  "```http",
  "POST /account HTTP/1.1",
  "Host: example.com",
  `X-Proof: ${"TOKEN".repeat(70)}`,
  "",
  "proof=CODE_HTTP_END",
  "```",
  "",
  "```nohighlight",
  "  CODE_SPACE_START",
  "",
  "    CODE_SPACE_END 日本語",
  "```",
].join("\n");

async function openFixture(page: Page) {
  await loginAsRole(page, "engineer");
  await page.route("**/api/reports/domains/1", async (route) => {
    const response = await route.fetch();
    const base = (await response.json()) as DomainReportResponse;
    const original = base.findings[0];
    if (!original) throw new Error("レポート検証用の指摘がありません");
    const findings = Array.from({ length: 7 }, (_, index) => ({
      ...original,
      id: 100 + index,
      title: `指摘 ${index + 1}：認可の確認`,
      notFound: false,
      severity: index === 0 ? ("重大" as const) : ("中" as const),
      feasibility: "高" as const,
      riskLevel: index === 0 ? ("緊急" as const) : ("高" as const),
      description:
        index === 0
          ? `${"認可条件とレスポンスの比較を確認しました。\n\n".repeat(30)}\n|操作|URL|パラメータ|結果|\n|---|---|---|---|\n|POST|https://example.com/${"segment/".repeat(25)}|\`account_id=1742\`|EVIDENCE_END_1742|\n\n${codeEvidence}\n\n<p data-report-page-target="missing" data-report-error="false">RENDER_CONTROL_SAFE</p>`
          : index === 1
            ? "アクセス制御を確認しました。詳細は[旧題](finding:100)を参照。"
            : "アクセス制御を確認しました。",
      solutions: "認証済みユーザーの権限をサーバー側で確認してください。",
    }));
    const notFound = {
      ...original,
      id: 200,
      title: "調査済みの項目",
      notFound: true,
      solutions: "非表示の対策",
    };
    const scope = Array.from({ length: 12 }, (_, i) => ({
      id: 300 + i,
      method: "GET",
      origin: "https://example.com",
      path: `/account/${i}`,
      progressCounts: { NOT_STARTED: 0, WIP: 0, COMPLETED: 1, BLOCKED: 0, SKIPPED: 0 },
    }));
    const roles = Array.from({ length: 8 }, (_, i) => ({ id: i + 1, name: `ロール${i + 1}` }));
    await route.fulfill({
      response,
      json: {
        ...base,
        title: "レポート印刷検証",
        domain: { ...base.domain, name: "Example Application" },
        findings: [...findings, notFound],
        config: { ...base.config, layout: "cover", author: "診断チーム" },
        generatedOn: "2026-10-26",
        appendix: {
          scope,
          testResults: [],
          flows: [],
          authz: {
            roles,
            endpoints: scope,
            cells: roles.map((role) => ({
              endpointId: 300,
              roleId: role.id,
              expected: "DENY",
              actual: "ALLOW",
            })),
          },
        },
      },
    });
  });
  await page.goto("/domains/1/report");
  await expect(page.locator("[data-report-ready]")).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
}

test("報告書の文字サイズ・配色・一覧・証跡・認可マトリクスを両テーマで保つ", async ({ page }) => {
  await openFixture(page);
  const indexes = page.locator(".report-index-table");
  await expect(indexes).toHaveCount(3);
  await expect(indexes.nth(0).locator("tbody tr")).toHaveCount(6);
  await expect(indexes.nth(1).locator("tbody tr")).toHaveCount(1);
  await expect(page.locator(".report-authz-table")).toHaveCount(3);
  await expect(page.locator(".report-markdown table")).toContainText("EVIDENCE_END_1742");
  await expect(page.locator("#finding-200")).not.toContainText("非表示の対策");
  await expect(page.locator("#finding-100 .report-record")).toContainText("https://");
  const colors = [];
  for (const theme of ["light", "dark"]) {
    await page.evaluate((theme) => {
      document.documentElement.dataset.theme = theme;
    }, theme);
    const styles = await page.evaluate(() => {
      const element = (selector: string) => {
        const node = document.querySelector(selector);
        if (!node) throw new Error(selector);
        return getComputedStyle(node);
      };
      return {
        body: element(".report-body").fontSize,
        cell: element(".report-index-table td").fontSize,
        heading: element("#remediation-100 h3").color,
        critical: element("#finding-100 .report-assessment-value").color,
        high: element("#finding-101 .report-assessment-value").color,
        paper: element(".report-paper").backgroundColor,
      };
    });
    expect(Number.parseFloat(styles.body)).toBeCloseTo((13 * 4) / 3, 1);
    expect(Number.parseFloat(styles.cell)).toBeCloseTo(16, 1);
    expect(styles.heading).toBe("rgb(43, 43, 43)");
    expect(styles.critical).toBe("rgb(217, 45, 32)");
    expect(styles.high).toBe("rgb(43, 43, 43)");
    expect(styles.paper).toBe("rgb(255, 255, 255)");
    colors.push(styles);
  }
  expect(colors[0]).toEqual(colors[1]);
});

test("一覧の列順・列幅と、印刷境界内の四辺の描画領域を保つ", async ({ page }) => {
  await openFixture(page);
  await expect(page.locator(".report-index-table").first().locator("thead th")).toHaveText([
    "番号",
    "脆弱性名・評価",
    "危険度",
    "リンク",
  ]);
  for (const theme of ["light", "dark"]) {
    await page.evaluate((theme) => {
      document.documentElement.dataset.theme = theme;
    }, theme);
    const geometry = await page.evaluate(() => {
      const tableInfo = (selector: string) => {
        const table = document.querySelector<HTMLTableElement>(selector);
        if (!table) throw new Error(selector);
        const cell = table.rows[0]?.cells[0];
        if (!cell) throw new Error("列見出しがありません");
        return {
          ratio: cell.getBoundingClientRect().width / table.getBoundingClientRect().width,
          align: getComputedStyle(cell).textAlign,
        };
      };
      return {
        target: tableInfo(".report-target-table"),
        criteria: tableInfo(".report-criteria-table"),
        paint: Array.from(
          document.querySelectorAll(
            ".report-table, .report-markdown table, .report-assessment, .report-record",
          ),
          (table) => {
            const box = table.getBoundingClientRect(),
              paper = table.closest(".report-paper");
            if (!paper) throw new Error("紙面がありません");
            const bounds = paper.getBoundingClientRect(),
              style = getComputedStyle(paper);
            return {
              left: box.left - bounds.left - Number.parseFloat(style.paddingLeft),
              right: bounds.right - Number.parseFloat(style.paddingRight) - box.right,
            };
          },
        ),
      };
    });
    expect(geometry.target.ratio).toBeCloseTo(0.25, 2);
    expect(geometry.criteria.ratio).toBeCloseTo(0.25, 2);
    expect(geometry.target.align).toBe("center");
    for (const room of geometry.paint) {
      expect(room.left).toBeGreaterThanOrEqual(1);
      expect(room.right).toBeGreaterThanOrEqual(1);
    }
    await expect(page.locator(".report-criteria-table .report-risk-critical")).toHaveCSS(
      "color",
      "rgb(255, 255, 255)",
    );
    await expect(
      page
        .locator(".report-index-table")
        .first()
        .locator("tbody tr")
        .first()
        .locator("td")
        .nth(1)
        .locator("a"),
    ).toHaveCSS("font-size", /17\.33/);
    await expect(
      page
        .locator(".report-index-table")
        .first()
        .locator("tbody tr")
        .first()
        .locator("td")
        .nth(1)
        .locator("a"),
    ).toHaveCSS("font-weight", "700");
  }
});

test("危険度の塗りラベルと行方向の実現度を同じ位置・高さで読む", async ({ page }) => {
  await openFixture(page);
  for (const theme of ["light", "dark"]) {
    await page.evaluate((theme) => {
      document.documentElement.dataset.theme = theme;
    }, theme);
    const badges = await page
      .locator(
        ".report-criteria-table .report-risk, .report-index-table .report-risk, .report-matrix .report-risk",
      )
      .evaluateAll((nodes) =>
        nodes.map((node) => {
          const style = getComputedStyle(node);
          const box = node.getBoundingClientRect();
          const cell = node.closest("td")?.getBoundingClientRect();
          if (!cell) throw new Error("危険度ラベルのセルがありません");
          return {
            color: style.color,
            background: style.backgroundColor,
            height: box.height,
            decoration: getComputedStyle(node, "::before").content,
            centerOffset: box.x + box.width / 2 - cell.x - cell.width / 2,
          };
        }),
      );
    const luminance = (color: string) => {
      const channels = color
        .match(/[\d.]+/g)
        ?.slice(0, 3)
        .map((channel) => {
          const value = Number(channel) / 255;
          return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
        });
      if (channels?.length !== 3) throw new Error(`色を解釈できません: ${color}`);
      return (
        (channels[0] ?? 0) * 0.2126 + (channels[1] ?? 0) * 0.7152 + (channels[2] ?? 0) * 0.0722
      );
    };
    for (const badge of badges) {
      expect(badge.background).not.toBe("rgba(0, 0, 0, 0)");
      expect(badge.decoration).toBe("none");
      expect(badge.height).toBeCloseTo(26, 0);
      expect(Math.abs(badge.centerOffset)).toBeLessThan(1);
      const light = Math.max(luminance(badge.color), luminance(badge.background));
      const dark = Math.min(luminance(badge.color), luminance(badge.background));
      expect((light + 0.05) / (dark + 0.05)).toBeGreaterThanOrEqual(4.5);
    }
    const axis = page.locator(".report-matrix tbody th[scope=rowgroup]");
    await expect(axis).toHaveText("実現度");
    const axisBox = await axis.boundingBox(),
      bodyBox = await page.locator(".report-matrix tbody").boundingBox();
    if (!axisBox || !bodyBox) throw new Error("実現度の位置を取得できません");
    expect(axisBox.y + axisBox.height / 2).toBeCloseTo(bodyBox.y + bodyBox.height / 2, 0);
    await expect(page.locator(".report-matrix thead")).not.toContainText("実現度");
  }
});

test("表の列構造とインライン・ブロックコードの文字列を画面と印刷で保つ", async ({
  page,
}, testInfo) => {
  await openFixture(page);
  const markdown = page
    .locator("#finding-100 .report-markdown")
    .filter({ has: page.locator("pre") });
  await expect(markdown.locator("table th")).toHaveText(["操作", "URL", "パラメータ", "結果"]);
  await expect(markdown.locator("table tbody tr")).toHaveCount(1);
  await expect(page.locator(".report-evidence-records")).toHaveCount(0);
  const inline = markdown.locator("p code").first();
  const plain = markdown.locator("pre code.language-nohighlight");
  const original = "  CODE_SPACE_START\n\n    CODE_SPACE_END 日本語\n";
  expect(await plain.textContent()).toBe(original);
  for (const theme of ["light", "dark"]) {
    await page.evaluate((theme) => {
      document.documentElement.dataset.theme = theme;
    }, theme);
    for (const media of ["screen", "print"] as const) {
      await page.emulateMedia({ media });
      await expect(inline).toHaveCSS("background-color", "rgb(245, 245, 245)");
      await expect(inline).toHaveCSS("white-space", "break-spaces");
      await expect(plain).toHaveCSS("padding", "0px");
      await expect(plain).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
      await expect(markdown.locator("pre code")).toHaveCount(3);
      expect(await plain.textContent()).toBe(original);
      for (const pre of await markdown.locator("pre").all()) {
        expect(await pre.evaluate((node) => node.scrollWidth <= node.clientWidth + 1)).toBe(true);
        await expect(pre).toHaveCSS("white-space", "pre-wrap");
      }
      // 色は span ではなく範囲で付ける。行の要素に色の範囲を残す
      await expect(
        markdown.locator(".language-javascript .report-code-line").first(),
      ).toHaveAttribute("data-code-tokens", /report-code-string:16-24/);
    }
  }
  await page.emulateMedia({ media: "screen" });
  await testInfo.attach("コード表示", {
    body: await markdown.locator("pre").first().screenshot(),
    contentType: "image/png",
  });
});

test("長い指摘と横向き付録でも、目次・対策リンクのページ番号としおりを保つ", async ({
  page,
}, testInfo) => {
  await openFixture(page);
  const targets = await page
    .locator("[data-report-page-target]")
    .evaluateAll((nodes) => [
      ...new Set(nodes.map((node) => node.getAttribute("data-report-page-target") ?? "")),
    ]);
  await page.addStyleTag({
    content: "@page { @bottom-left { content:none } @bottom-right { content:none } }",
  });
  const options = { printBackground: true, preferCSSPageSize: true, outline: true, tagged: true };
  const first = await page.pdf(options);
  const map = await readReportPageMap(first, targets);
  expect(map["remediation-100"]).toBeGreaterThan(map["finding-100"] ?? 0);
  await page.evaluate(
    (map) => window.dispatchEvent(new CustomEvent("riskarm:report-pagination", { detail: map })),
    map,
  );
  await expect(page.locator("[data-report-pagination]")).toHaveAttribute(
    "data-report-pagination",
    JSON.stringify(map),
  );
  const second = await page.pdf(options);
  expect(await readReportPageMap(second, targets)).toEqual(map);
  const final = Buffer.from(await normalizeToA4(second, { footers: true }));
  await writeFile(testInfo.outputPath("report-design.pdf"), final);
  expect(final.toString("latin1")).toContain("/Outlines");
  expect(final.toString("latin1")).toContain("/StructTreeRoot");
  // 本文の Finding の参照は、参照先の節へ移るリンクになる。目次のリンクと分けるため、参照を書いた指摘のページで確かめる
  const { "finding-101": refPage } = await readReportPageMap(final, ["finding-101"]);
  const pdf = await getDocument({ data: new Uint8Array(final) }).promise;
  const annotations = await (await pdf.getPage(refPage ?? 0)).getAnnotations();
  expect(annotations).toContainEqual(
    expect.objectContaining({ subtype: "Link", dest: "finding-100" }),
  );
  await testInfo.attach("レポートPDF", { body: final, contentType: "application/pdf" });
});

test("PDF のコードは 1 行を 1 つの要素にし、ヘッダーとフッターを文字として含めない", async ({
  page,
}, testInfo) => {
  await openFixture(page);
  await page.addStyleTag({
    content: "@page { @bottom-left { content:none } @bottom-right { content:none } }",
  });
  const pdf = await normalizeToA4(
    await page.pdf({ printBackground: true, preferCSSPageSize: true, outline: true, tagged: true }),
    { footers: true },
  );
  await writeFile(testInfo.outputPath("report-code.pdf"), pdf);
  const document = await getDocument({ data: pdf.slice() }).promise;
  const codeLines: string[][] = [];
  let text = "";
  for (let number = 1; number <= document.numPages; number++) {
    const pdfPage = await document.getPage(number);
    const content = await pdfPage.getTextContent({ includeMarkedContent: true });
    const textOf = new Map<string, string>();
    // Chrome は一部の漢字を ActualText の入れ子の marked content にする。外側の id に文字を集める
    const open: (string | null)[] = [];
    for (const item of content.items) {
      if ("type" in item) {
        if (item.type === "endMarkedContent") open.pop();
        else open.push(item.id ?? null);
      } else {
        const str = item.str.normalize("NFKC");
        text += str;
        const id = open.findLast((entry) => entry !== null);
        if (id) textOf.set(id, (textOf.get(id) ?? "") + str);
      }
    }
    // Acrobat は構造の要素ごとに改行し、境目の空白を削除してコピーする。Code の子の要素が行と 1 対 1 になっていればよい
    const visit = (node: StructTreeNode) => {
      if (node.role === "Code") {
        const lines = node.children.map((child) =>
          "children" in child
            ? child.children.map((leaf) => ("id" in leaf ? textOf.get(leaf.id) : "")).join("")
            : "",
        );
        codeLines.push(lines);
      }
      for (const child of node.children) if ("children" in child) visit(child);
    };
    visit(await pdfPage.getStructTree());
  }
  expect(codeLines).toContainEqual(['const message = "日本語の検証";', "console.log(message);"]);
  // 色分けしないコードも行ごとの要素にする。空行は要素にならない（Acrobat は空白だけの行も削除してコピーする）
  expect(codeLines).toContainEqual(["CODE_SPACE_START", "CODE_SPACE_END 日本語"]);
  // ヘッダー（画像）とフッター（図形）は文字として取り出せない
  expect(text.match(/Riskarm/g)).toHaveLength(1); // 表紙のロゴだけ
  expect(text).not.toContain("Riskarm / 脆弱性診断結果");
  expect(text).not.toContain("指摘事項 01");
});

test("脆弱性リストの番号と見出しを列の中に収める", async ({ page }) => {
  await loginAsRole(page, "engineer");
  await page.goto("/domains/1/vulnerabilities");
  await expect(page.locator("[data-report-ready]")).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  const cells = await page
    .locator(".report-vulnerability-list tr > :first-child")
    .evaluateAll((nodes) =>
      nodes.map((node) => ({ width: node.clientWidth, content: node.scrollWidth })),
    );
  expect(cells.length).toBeGreaterThan(1);
  for (const cell of cells) expect(cell.content).toBeLessThanOrEqual(cell.width + 1);
});

test("白抜き・黒・縦長のロゴと保存済みの背景設定を保持する", async ({ page }) => {
  await loginAsRole(page, "engineer");
  let logo = { width: 200, height: 40, fill: "white", background: "#202020" };
  await page.route("**/api/reports/domains/1", async (route) => {
    const response = await route.fetch();
    const base = await response.json();
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${logo.width}" height="${logo.height}"><rect width="100%" height="100%" fill="${logo.fill}"/></svg>`;
    await route.fulfill({
      response,
      json: {
        ...base,
        settings: {
          ...base.settings,
          reportHeaderLogo: `data:image/svg+xml;base64,${Buffer.from(svg).toString("base64")}`,
          reportHeaderLogoX: 3,
          reportHeaderLogoY: 20,
          reportHeaderLogoHeight: 60,
          reportHeaderColorStart: logo.background,
          reportHeaderColorEnd: logo.background,
        },
      },
    });
  });
  for (const variant of [
    { width: 200, height: 40, fill: "white", background: "#202020" },
    { width: 200, height: 40, fill: "black", background: "#ffffff" },
    { width: 40, height: 200, fill: "black", background: "#ffffff" },
  ]) {
    logo = variant;
    await page.goto("/domains/1/report");
    const band = page.locator(".report-custom-header-band").first();
    await expect(band.locator("img")).toBeVisible();
    await expect
      .poll(() => band.locator("img").evaluate((img) => (img as HTMLImageElement).naturalWidth))
      .toBe(variant.width);
    const box = await band.boundingBox(),
      image = await band.locator("img").boundingBox();
    if (!box || !image) throw new Error("ロゴ領域を取得できませんでした");
    expect(image.x).toBeGreaterThanOrEqual(box.x);
    expect(image.y).toBeGreaterThanOrEqual(box.y);
    expect(image.x + image.width).toBeLessThanOrEqual(box.x + box.width + 1);
    expect(image.y + image.height).toBeLessThanOrEqual(box.y + box.height + 1);
    // 画像にしたヘッダーの文字も、文字のときと同じく右に寄せる
    const context = page.locator(".report-custom-header .report-header-context").first();
    const contextBox = await context.boundingBox(),
      contextImage = await context.locator("img").boundingBox();
    if (!contextBox || !contextImage) throw new Error("ヘッダーの文字の領域を取得できませんでした");
    expect(contextImage.x + contextImage.width).toBeCloseTo(contextBox.x + contextBox.width, 0);
    await expect(band).toHaveCSS(
      "background-image",
      variant.background === "#202020"
        ? "linear-gradient(to right, rgb(32, 32, 32), rgb(32, 32, 32))"
        : "linear-gradient(to right, rgb(255, 255, 255), rgb(255, 255, 255))",
    );
  }
});

for (const scenario of ["empty", "single", "stress"] as const) {
  test(`別データでも最終PDFを生成する (${scenario})`, async ({ page }, testInfo) => {
    await loginAsRole(page, "engineer");
    await page.route("**/api/reports/domains/1", async (route) => {
      const response = await route.fetch();
      const base = (await response.json()) as DomainReportResponse;
      const original = base.findings[0];
      if (!original) throw new Error("レポート検証用の指摘がありません");
      const count = scenario === "empty" ? 0 : scenario === "single" ? 1 : 18;
      const longRows = Array.from(
        { length: 65 },
        (_, i) =>
          `<tr><th scope="row">ROW_${i}</th><td>比較した条件 ${i}</td><td>確認済み</td></tr>`,
      ).join("");
      const nativeTable = `<table id="native-evidence"><caption>結合セルと行見出しの証跡</caption><thead><tr><th rowspan="2">条件</th><th colspan="2">比較対象</th></tr><tr><th>期待</th><th>結果</th></tr></thead><tbody>${longRows}</tbody></table>`;
      const tallCell = Array.from(
        { length: 110 },
        (_, i) => `CELL_LINE_${i} 日本語の検証結果`,
      ).join("\n");
      const tallTable = `<table id="tall-evidence"><thead><tr><th>条件</th><th>実際の結果</th></tr></thead><tbody><tr><td>1ページを超えるセル</td><td><pre><code class="nohighlight">${tallCell}</code></pre></td></tr></tbody></table>`;
      const findings = Array.from({ length: count }, (_, i) => ({
        ...original,
        id: 1000 + i,
        notFound: false,
        title:
          scenario === "stress" && i % 3 === 0
            ? `指摘${i + 1}：異なる権限で行う操作の認可判定と登録情報の表示条件を複数の画面で確認した結果`
            : `指摘${i + 1}：アクセス制御`,
        description:
          i === 0
            ? `MOCK_${scenario}_START\n\n${scenario === "stress" ? `${nativeTable}\n\n${tallTable}` : "動作条件を確認しました。"}\n\n|比較|保存した値|結果|\n|---|---|---|\n|通常|\`012345678901234567890123\`|確認済み|\n\nMOCK_${scenario}_END`
            : `検証結果 ${i + 1}`,
        locations: [
          {
            endpointId: 1,
            method: "POST",
            origin: "https://app.example.com",
            path: `/account/${scenario === "single" ? "segment/".repeat(100) : "settings"}`,
            parameter: "account_id",
            role: { id: 1, name: "管理担当者", target: "OWN" },
          },
        ],
        solutions: "操作ごとに対象データへのアクセス権限を確認してください。",
      }));
      const scope = Array.from({ length: scenario === "stress" ? 45 : 1 }, (_, i) => ({
        id: i + 1,
        method: "GET",
        origin: i >= 20 && i < 30 ? "https://api.example.com" : "https://app.example.com",
        path: `/account/${i}/${i === 0 ? "detail/".repeat(15) : "details"}`,
        progressCounts: { NOT_STARTED: 0, WIP: 0, COMPLETED: i + 1, BLOCKED: 0, SKIPPED: 0 },
      }));
      const roles = Array.from({ length: 11 }, (_, i) => ({
        id: i + 1,
        name: i === 0 ? "外部システムとの連携を管理する担当者" : `権限${i + 1}`,
      }));
      const appendix =
        scenario !== "stress"
          ? null
          : {
              scope,
              testResults: [
                {
                  endpointId: 1,
                  items: Array.from({ length: 28 }, (_, i) => ({
                    perspectiveTitle: `RESULT_${i} 操作対象の認可とデータの表示条件`,
                    progress: "COMPLETED",
                    result: "VULNERABLE",
                  })),
                },
                {
                  endpointId: 2,
                  items: [
                    {
                      perspectiveTitle:
                        "複数の画面に共通する認可条件と処理の順番を確認したときの検証結果 ".repeat(
                          7,
                        ),
                      progress: "COMPLETED",
                      result: "PASSED",
                    },
                  ],
                },
                {
                  endpointId: 3,
                  items: [
                    { perspectiveTitle: "RESULT_LAST", progress: "COMPLETED", result: "PASSED" },
                  ],
                },
              ],
              // ステップの本文が長い遷移フローと、エンドポイントの無いステップ
              flows: Array.from({ length: 3 }, (_, flowIndex) => ({
                id: flowIndex + 1,
                name: `FLOW_${flowIndex} 購入から決済完了までの手続き`,
                steps: Array.from({ length: flowIndex === 0 ? 14 : 3 }, (_, i) => ({
                  content:
                    i % 4 === 3
                      ? `STEP_${flowIndex}_${i} 登録したメールアドレスで確認のメールを受信します。`
                      : `STEP_${flowIndex}_${i} 前の手順で受け取った値を送信します。\n\n\`\`\`http\nPOST /checkout/${i} HTTP/1.1\nHost: app.example.com\n\ntoken=${"0123456789".repeat(12)}\n\`\`\``,
                  endpoint:
                    i % 4 === 3
                      ? null
                      : {
                          id: i + 1,
                          method: "POST",
                          origin: "https://app.example.com",
                          path: `/checkout/${i === 0 ? "segment/".repeat(30) : i}`,
                          deleted: false,
                        },
                  role: i % 2 === 0 ? { id: 1, name: "管理担当者", deleted: false } : null,
                })),
                items: [
                  "手順飛ばし",
                  "順序の入れ替え",
                  "リプレイ",
                  "競合状態",
                  "状態値の改ざん",
                ].map((title) => ({
                  perspectiveTitle: title,
                  progress: "COMPLETED",
                  result: "PASSED",
                })),
              })),
              authz: {
                roles,
                endpoints: scope.slice(0, 4),
                cells: roles.map((role) => ({
                  endpointId: 1,
                  roleId: role.id,
                  target: "OWN",
                  expected: "DENY",
                  actual: "ALLOW",
                })),
                splitEndpointIds: [],
              },
            };
      await route.fulfill({
        response,
        json: domainReportResponseSchema.parse({
          ...base,
          title: `Mock ${scenario} 診断結果`,
          settings: { ...base.settings, reportHeaderLogo: null },
          domain: {
            ...base.domain,
            name: "検証用アプリケーションと利用者向け管理システム",
            surveyItems: scenario === "empty" ? [] : ["認可の確認", "入力と出力の確認"],
          },
          findings,
          appendix,
          config: { ...base.config, layout: "standard" },
        }),
      });
    });
    await page.goto("/domains/1/report");
    await expect(page.locator("[data-report-ready]")).toBeVisible();
    await page.evaluate(() => document.fonts.ready);
    for (const theme of ["light", "dark"]) {
      await page.evaluate((theme) => {
        document.documentElement.dataset.theme = theme;
      }, theme);
      const overflow = await page
        .locator(".report-table, .report-markdown table, .report-assessment, .report-record")
        .evaluateAll((nodes) =>
          nodes
            .filter((node) => node.scrollWidth > node.clientWidth + 2)
            .map((node) => node.className),
        );
      expect(overflow).toEqual([]);
    }
    if (scenario === "stress") {
      await expect(page.locator("#native-evidence tbody tr")).toHaveCount(65);
      expect(await page.locator("#tall-evidence code").textContent()).toContain("CELL_LINE_109");
      await expect(page.locator(".report-scope-table")).toHaveCount(3);
      await expect(page.locator(".report-authz-table")).toHaveCount(4);
      const widths = await page
        .locator(".report-scope-table")
        .first()
        .locator("thead tr")
        .nth(1)
        .locator("th")
        .evaluateAll((cells) => cells.map((cell) => (cell.getBoundingClientRect().width * 3) / 4));
      for (const [index, width] of [
        [0, 80],
        [2, 60],
        [3, 60],
        [4, 52],
        [5, 68],
        [6, 76],
      ] as const)
        expect(widths[index]).toBeCloseTo(width, 0);
      const ratios = await page
        .locator(".report-results-table")
        .first()
        .locator("thead tr")
        .last()
        .locator("th")
        .evaluateAll((cells) => {
          const total = cells.reduce((n, c) => n + c.getBoundingClientRect().width, 0);
          return cells.map((c) => c.getBoundingClientRect().width / total);
        });
      expect(ratios[0]).toBeCloseTo(0.62, 2);
      expect(ratios[1]).toBeCloseTo(0.14, 2);
      expect(ratios[2]).toBeCloseTo(0.24, 2);
    }
    await page.addStyleTag({
      content: "@page { @bottom-left { content:none } @bottom-right { content:none } }",
    });
    const options = { printBackground: true, preferCSSPageSize: true, outline: true, tagged: true };
    const targets = await page
      .locator("[data-report-page-target]")
      .evaluateAll((nodes) => [
        ...new Set(nodes.map((node) => node.getAttribute("data-report-page-target") ?? "")),
      ]);
    const first = await page.pdf(options),
      map = await readReportPageMap(first, targets);
    if (targets.length) {
      await page.evaluate(
        (map) =>
          window.dispatchEvent(new CustomEvent("riskarm:report-pagination", { detail: map })),
        map,
      );
      await expect(page.locator("[data-report-pagination]")).toHaveAttribute(
        "data-report-pagination",
        JSON.stringify(map),
      );
    }
    const second = await page.pdf(options);
    expect(await readReportPageMap(second, targets)).toEqual(map);
    const final = Buffer.from(await normalizeToA4(second, { footers: true }));
    await writeFile(testInfo.outputPath(`mock-${scenario}.pdf`), final);
    await testInfo.attach(`mock-${scenario}`, { body: final, contentType: "application/pdf" });
    await writeFile(
      testInfo.outputPath(`mock-${scenario}.json`),
      JSON.stringify({ targets, map, scenario }),
    );
  });
}
