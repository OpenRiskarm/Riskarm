import { expect, type Locator, type Page, test } from "@playwright/test";
import { callApi, loginAsRole, openDomainTab } from "./helpers";

/** 画面の操作が途中で失敗しても、作成した遷移フローとエンドポイントを残さないよう API で削除する */
async function cleanUp(page: Page, name: string, endpointId: number) {
  const flows = await callApi<{ id: number; name: string }[]>(page, "GET", "/api/domains/1/flows");
  for (const flow of flows.filter((f) => f.name === name)) {
    await callApi(page, "DELETE", `/api/flows/${flow.id}`);
  }
  await callApi(page, "DELETE", `/api/endpoints/${endpointId}`);
}

test("遷移フローを追加し、ステップの並べ替えとエンドポイント・ロールの選択を保存する", async ({
  page,
}) => {
  // 他のテストや前回の実行と重ならない名前にする。最後に削除する
  const name = `購入 ${Date.now()}`;
  await loginAsRole(page, "admin");
  await page.goto("/domains/1");
  const endpoint = await callApi<{ id: number; label: string }>(
    page,
    "POST",
    "/api/domains/1/endpoints",
    { method: "POST", path: `/e2e/flow/${Date.now()}` },
  );

  try {
    await openDomainTab(page, "遷移フロー");
    await page.getByRole("button", { name: "遷移フローを追加", exact: true }).click();
    const addPanel = page.getByRole("complementary", { name: "遷移フローの追加" });
    await addPanel.getByRole("textbox", { name: "名前" }).fill(name);
    await addPanel.getByRole("textbox", { name: "ステップ 1" }).fill("カートに入れる");
    await addPanel.getByRole("button", { name: "ステップを追加", exact: true }).click();
    await addPanel.getByRole("textbox", { name: "ステップ 2" }).fill("注文を確定する");
    await addPanel.getByRole("button", { name: "ステップ 2 エンドポイント" }).click();
    await page.getByRole("combobox", { name: "検索", exact: true }).fill(endpoint.label);
    await page.getByRole("option", { name: endpoint.label }).click();
    await addPanel.getByRole("button", { name: "ステップ 2 ロール" }).click();
    await page.getByRole("option", { name: "一般利用者" }).click();
    // 選んだ欄ごと先頭へ移る
    await addPanel.getByRole("button", { name: "ステップ 2 を上へ移動" }).click();
    await addPanel.getByRole("button", { name: "遷移フローを追加", exact: true }).click();

    const panel = page.getByRole("complementary", { name, exact: true });
    await expect(panel).toBeVisible();
    await expect(
      page.getByRole("table", { name: "遷移フロー一覧" }).getByRole("link", { name }),
    ).toBeVisible();

    await page.reload();
    await expect(panel.getByRole("textbox", { name: "ステップ 1" })).toHaveText("注文を確定する");
    await expect(panel.getByRole("textbox", { name: "ステップ 2" })).toHaveText("カートに入れる");
    await expect(
      panel.getByRole("button", { name: `ステップ 1 エンドポイント ${endpoint.label}` }),
    ).toBeVisible();
    await expect(panel.getByRole("button", { name: "ステップ 1 ロール 一般利用者" })).toBeVisible();
    await expect(panel.getByRole("button", { name: "ステップ 2 ロール なし" })).toBeVisible();
  } finally {
    await cleanUp(page, name, endpoint.id);
  }
});

test("遷移フローの診断項目を作成し、マトリクスで結果を入れる", async ({ page }) => {
  const suffix = Date.now();
  const flowName = `退会 ${suffix}`;
  const perspectiveTitle = `手順飛ばし ${suffix}`;
  await loginAsRole(page, "admin");
  await page.goto("/domains/1");
  const flow = await callApi<{ id: number }>(page, "POST", "/api/domains/1/flows", {
    name: flowName,
  });
  // ほかのドメインやテストの選択肢に出ないよう、このドメイン固有の診断観点にする
  const perspective = await callApi<{ id: number }>(page, "POST", "/api/perspectives", {
    title: perspectiveTitle,
    target: "FLOW",
    domainId: 1,
  });

  try {
    await openDomainTab(page, "診断項目");
    await page.getByRole("button", { name: "診断項目を作成" }).click();
    const dialog = page.getByRole("dialog", { name: "診断項目の作成" });
    await dialog.getByRole("tab", { name: "遷移フロー" }).click();
    const flowTab = dialog.getByRole("tabpanel", { name: "遷移フロー" });
    await flowTab.getByRole("checkbox", { name: flowName }).check();
    await flowTab.getByRole("searchbox", { name: "診断観点を検索" }).fill(perspectiveTitle);
    await flowTab.getByRole("checkbox", { name: new RegExp(`^${perspectiveTitle}`) }).check();
    await dialog.getByRole("button", { name: "1件を作成" }).click();
    await expect(dialog.getByText("1件を作成しました。")).toBeVisible();
    await dialog.getByRole("button", { name: "閉じる" }).click();
    // 遷移フローの項目はエンドポイントの項目の後に並ぶので、対象の検索欄で指定する
    await page.getByRole("combobox", { name: "対象で検索" }).selectOption({ label: flowName });
    await expect(
      page
        .getByRole("table", { name: "診断項目一覧" })
        .getByRole("cell", { name: flowName, exact: true }),
    ).toBeVisible();

    await openDomainTab(page, "概要");
    const cell = page
      .getByRole("grid", { name: "遷移フローの診断項目マトリクス" })
      .getByRole("gridcell", { name: `${perspectiveTitle} ${flowName}: 結果 未判定、進捗 未着手` });
    await cell.focus();
    const saved = page.waitForResponse(
      (res) => res.request().method() === "PATCH" && res.url().includes("/api/test-items/"),
    );
    await page.keyboard.press("4");
    expect((await saved).ok()).toBe(true);
    await page.reload();
    await expect(
      page.getByRole("gridcell", {
        name: new RegExp(`^${perspectiveTitle} ${flowName}: 結果 脆弱性あり`),
      }),
    ).toBeVisible();

    // パネルから遷移フローのステップを開ける
    await page
      .getByRole("gridcell", { name: new RegExp(`^${perspectiveTitle} ${flowName}:`) })
      .click();
    const panel = page.getByRole("complementary", { name: perspectiveTitle });
    await expect(panel.getByRole("link", { name: flowName })).toHaveAttribute(
      "href",
      `/domains/1/flows?flow=${flow.id}`,
    );
  } finally {
    // 削除済みの遷移フローの項目は一覧に出ないので、項目を先に削除する
    const items = await callApi<{ items: { id: number }[] }>(
      page,
      "GET",
      `/api/domains/1/test-items?flowId=${flow.id}`,
    );
    for (const item of items.items) await callApi(page, "DELETE", `/api/test-items/${item.id}`);
    await callApi(page, "DELETE", `/api/flows/${flow.id}`);
    await callApi(page, "DELETE", `/api/perspectives/${perspective.id}`);
  }
});

test("遷移フローの診断項目から Finding を作り、遷移フローの紐づけが詳細に表示される", async ({
  page,
}) => {
  const suffix = Date.now();
  const flowName = `パスワード再設定 ${suffix}`;
  const perspectiveTitle = `リプレイ ${suffix}`;
  await loginAsRole(page, "admin");
  await page.goto("/domains/1");
  const flow = await callApi<{ id: number }>(page, "POST", "/api/domains/1/flows", {
    name: flowName,
  });
  const perspective = await callApi<{ id: number }>(page, "POST", "/api/perspectives", {
    title: perspectiveTitle,
    target: "FLOW",
    domainId: 1,
  });
  let findingId: number | undefined;

  try {
    await callApi(page, "POST", "/api/domains/1/test-items/expand", {
      flowIds: [flow.id],
      perspectiveIds: [perspective.id],
    });
    const {
      items: [item],
    } = await callApi<{ items: { id: number }[] }>(
      page,
      "GET",
      `/api/domains/1/test-items?flowId=${flow.id}`,
    );

    // 「脆弱性あり」から作る画面。診断項目とその遷移フローを紐づけた状態で開く
    await page.goto(`/domains/1/findings/add?testItemId=${item.id}`);
    await expect(page.getByRole("button", { name: `${flowName} を削除` })).toBeVisible();
    await expect(
      page.getByRole("link", { name: `${perspectiveTitle} × ${flowName}` }),
    ).toBeVisible();
    await page.getByRole("textbox", { name: "タイトル", exact: true }).fill(perspectiveTitle);
    await page.getByRole("button", { name: "Findingを作成" }).click();
    await expect(page).toHaveURL(/\/findings\/\d+$/);
    findingId = Number(page.url().split("/").at(-1));

    await expect(page.getByRole("link", { name: flowName, exact: true })).toHaveAttribute(
      "href",
      `/domains/1/flows?flow=${flow.id}`,
    );
    await expect(
      page.getByRole("link", { name: `${perspectiveTitle} × ${flowName}` }),
    ).toHaveAttribute("href", `/domains/1/tests?test=${item.id}`);
  } finally {
    if (findingId) await callApi(page, "DELETE", `/api/findings/${findingId}`);
    const items = await callApi<{ items: { id: number }[] }>(
      page,
      "GET",
      `/api/domains/1/test-items?flowId=${flow.id}`,
    );
    for (const item of items.items) await callApi(page, "DELETE", `/api/test-items/${item.id}`);
    await callApi(page, "DELETE", `/api/flows/${flow.id}`);
    await callApi(page, "DELETE", `/api/perspectives/${perspective.id}`);
  }
});

test("報告書のプレビューに、付録の遷移フローの節と Finding の遷移フローが出る", async ({
  page,
}) => {
  const suffix = Date.now();
  const flowName = `注文の取消 ${suffix}`;
  const perspectiveTitle = `状態値の改ざん ${suffix}`;
  await loginAsRole(page, "admin");
  await page.goto("/domains/1");
  const endpoint = await callApi<{ id: number }>(page, "POST", "/api/domains/1/endpoints", {
    method: "POST",
    path: `/e2e/report-flow/${suffix}`,
  });
  const flow = await callApi<{ id: number }>(page, "POST", "/api/domains/1/flows", {
    name: flowName,
    steps: [
      { content: "注文を確定する", endpointId: endpoint.id },
      { content: "確認のメールを受信する" },
    ],
  });
  const perspective = await callApi<{ id: number }>(page, "POST", "/api/perspectives", {
    title: perspectiveTitle,
    target: "FLOW",
    domainId: 1,
  });
  let findingId: number | undefined;
  // 遷移フローは報告書の構成で含めるときだけ載る（既定は含めない）
  type ReportConfig = {
    layout: string;
    author: string | null;
    sections: { kind: string }[];
    version: number;
  };
  const original = await callApi<ReportConfig>(page, "GET", "/api/domains/1/report-config");
  const saveSections = async (sections: ReportConfig["sections"]) => {
    const { version } = await callApi<ReportConfig>(page, "GET", "/api/domains/1/report-config");
    await callApi(page, "PUT", "/api/domains/1/report-config", {
      layout: original.layout,
      author: original.author,
      sections,
      version,
    });
  };

  try {
    await saveSections(
      original.sections.map((section) =>
        section.kind === "appendix" ? { ...section, enabled: true, flows: true } : section,
      ),
    );
    await callApi(page, "POST", "/api/domains/1/test-items/expand", {
      flowIds: [flow.id],
      perspectiveIds: [perspective.id],
    });
    findingId = (
      await callApi<{ id: number }>(page, "POST", "/api/domains/1/findings", {
        title: `取消済みの注文の再開 ${suffix}`,
        flowIds: [flow.id],
      })
    ).id;

    await page.goto("/domains/1/report");
    await expect(page.locator("[data-report-ready]")).toBeVisible();
    const finding = page.locator(`#finding-${findingId}`);
    const sectionOf = (scope: Locator, heading: string) =>
      scope
        .locator(".report-section")
        .filter({ has: page.getByRole("heading", { name: heading, exact: true }) });
    await expect(sectionOf(finding, "遷移フロー").getByRole("listitem")).toHaveText([flowName]);

    const section = page
      .locator(".report-flow")
      .filter({ has: page.getByRole("heading", { name: flowName, exact: true }) });
    await expect(section.getByRole("listitem")).toHaveText([
      /POST.*\/e2e\/report-flow\/\d+.*注文を確定する/,
      "確認のメールを受信する",
    ]);
    await expect(
      section.getByRole("table", { name: flowName }).getByRole("row", { name: perspectiveTitle }),
    ).toBeVisible();
  } finally {
    if (findingId) await callApi(page, "DELETE", `/api/findings/${findingId}`);
    const items = await callApi<{ items: { id: number }[] }>(
      page,
      "GET",
      `/api/domains/1/test-items?flowId=${flow.id}`,
    );
    for (const item of items.items) await callApi(page, "DELETE", `/api/test-items/${item.id}`);
    await callApi(page, "DELETE", `/api/flows/${flow.id}`);
    await callApi(page, "DELETE", `/api/perspectives/${perspective.id}`);
    await callApi(page, "DELETE", `/api/endpoints/${endpoint.id}`);
    await saveSections(original.sections);
  }
});
