import { expect, test } from "@playwright/test";

test("the public replay is keyboard operable, resettable and isolated from tenant data", async ({
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  const requests: string[] = [];
  page.on("request", (request) => {
    const path = new URL(request.url()).pathname;
    if (path.startsWith("/v1/") || path.startsWith("/api/auth"))
      requests.push(path);
  });
  await page.goto("/demo");
  const trigger = page.getByRole("button", { name: "Trigger failure" });
  await trigger.focus();
  await expect(trigger).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.getByText(/3 errors · 1 incident/)).toBeVisible();
  await page.getByRole("button", { name: "Investigate" }).click();
  await expect(page.getByText(/Simulated AI/)).toBeVisible();
  await page.getByRole("link", { name: "E1", exact: true }).click();
  await expect(page.locator("li:target")).toContainText(
    "Database connection is not configured.",
  );
  await page.getByRole("button", { name: "Test broken configuration" }).click();
  await expect(
    page.getByText(/Failed · Expected 200, received 503/),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "Check corrected configuration" })
    .click();
  await expect(
    page.getByText(/Passed · Expected 200, received 200/),
  ).toBeVisible();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
  expect(requests).toEqual([
    "/v1/demo",
    "/v1/demo/check/known-failure",
    "/v1/demo/check/recovery-check",
  ]);
  await page.getByRole("button", { name: "Reset demo" }).click();
  await expect(trigger).toBeEnabled();
  await expect(page.getByText(/Simulated AI/)).toHaveCount(0);
  for (const [scenario, data] of [
    ["other", undefined],
    ["recovery-check", { message: "custom input" }],
  ] as const) {
    const response = await page.request.post("/v1/demo/check/" + scenario, {
      data,
    });
    expect(response.status()).toBe(400);
  }
});
