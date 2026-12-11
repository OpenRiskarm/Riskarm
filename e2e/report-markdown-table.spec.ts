import { expect, test } from "@playwright/test";
import { callApi, createDomain, loginAsRole } from "./helpers";

const longUrl = `https://example.com/${"long-path".repeat(30)}`;
const markdownFor = (url: string) =>
  [
    "表の前の説明。",
    "",
    "| 項目 | 結果 | 件数 |",
    "| --- | :---: | ---: |",
    "| **確認対象** | `a\\|b` | 12 |",
    `| ${url} | 確認済み<br>追加確認 | 3 |`,
    "",
    "表の後の説明。",
  ].join("\n");

for (const theme of ["light", "dark"]) {
  for (const layout of ["short", "long"] as const) {
    test(`報告書の証跡を紙面内で読む (${theme}, ${layout})`, async ({ page }, testInfo) => {
      await loginAsRole(page, "engineer");
      const domain = await createDomain(page, "Markdown 表");
      const url = layout === "long" ? longUrl : "https://example.com/check";
      const markdown = markdownFor(url);
      const finding = await callApi<{ id: number }>(
        page,
        "POST",
        `/api/domains/${domain.id}/findings`,
        { title: "表の表示確認", description: markdown, reproductionSteps: [markdown] },
      );
      for (const path of [`/findings/${finding.id}/report`, `/domains/${domain.id}/report`]) {
        await page.goto(path);
        await expect(page.locator("[data-report-ready]")).toBeVisible();
        await page.evaluate(
          (value) => document.documentElement.setAttribute("data-theme", value),
          theme,
        );
        await page.evaluate(() => document.fonts.ready);
        const content = page.locator(".report-markdown table");
        await expect(content).toHaveCount(2);
        for (const media of ["screen", "print"] as const) {
          await page.emulateMedia({ media });
          for (const group of await content.all()) {
            await expect(group.locator("strong")).toHaveText("確認対象");
            await expect(group.locator("code")).toHaveText("a|b");
            await expect(group).toContainText(url);
            await expect(group.getByRole("row")).toHaveCount(3);
            for (const [index, align] of ["left", "center", "right"].entries()) {
              await expect(group.locator("th").nth(index)).toHaveCSS(
                "text-align",
                new RegExp(`^(?:-webkit-)?${align}$`),
              );
              await expect(group.locator("tbody tr").first().locator("td").nth(index)).toHaveCSS(
                "text-align",
                new RegExp(`^(?:-webkit-)?${align}$`),
              );
            }
            await expect(group.locator("tbody tr").first()).toHaveCSS("break-inside", "avoid");
            const framed = group.locator("th,td");
            for (const element of await framed.all()) {
              expect(
                await element.evaluate((el) =>
                  Number.parseFloat(getComputedStyle(el).borderTopWidth),
                ),
              ).toBeGreaterThan(0);
              expect(
                await element.evaluate((el) => Number.parseFloat(getComputedStyle(el).paddingLeft)),
              ).toBeGreaterThan(0);
              expect(await element.evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(
                true,
              );
            }
            expect(
              await group.evaluate(
                (el) =>
                  el.getBoundingClientRect().width <=
                  (el.parentElement?.getBoundingClientRect().width ?? 0) + 1,
              ),
            ).toBe(true);
          }
        }
        await page.emulateMedia({ media: "screen" });
        await testInfo.attach(path.includes("findings") ? "finding-evidence" : "domain-evidence", {
          body: await content.first().screenshot(),
          contentType: "image/png",
        });
        if (theme === "light") {
          const [download] = await Promise.all([
            page.waitForEvent("download"),
            page.getByRole("button", { name: "Markdown（zip）" }).click(),
          ]);
          await testInfo.attach("markdown-export", {
            path: await download.path(),
            contentType: "application/zip",
          });
        }
      }
    });
  }
}
