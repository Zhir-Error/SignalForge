import { randomUUID } from "node:crypto";
import { chromium } from "@playwright/test";

// Keep these generated test users and incidents inside the local Compose stack.
const browser = await chromium.launch();
try {
  const page = await browser.newPage();
  page.setDefaultTimeout(30_000);
  const click = (name) =>
    page.getByRole("button", { name, exact: true }).click();
  await page.goto("http://localhost:3000/app");
  await click("New to SignalForge? Create an account");
  await page.getByLabel("Name").fill("Compose Smoke");
  await page
    .getByLabel("Email")
    .fill("compose-" + randomUUID() + "@example.test");
  await page.getByLabel("Password").fill(randomUUID());
  await click("Create account");
  await page.getByLabel("Organization name").fill("Compose Test");
  await page.getByLabel("Project name").fill("Checkout");
  await page
    .getByLabel("Project slug")
    .fill("checkout-" + randomUUID().slice(0, 8));
  await click("Create workspace");
  await page.getByText(/Workspace created\. Copy the initial key/).waitFor();
  console.log(
    "Signed in and created a workspace through the production web image.",
  );
  await click("Incidents");
  await click("Trigger synthetic failure");
  await page
    .getByRole("button", { name: /database connection failed/i })
    .first()
    .click();
  await click("Investigate with evidence");
  await page
    .getByText(/Evidence references:.*supports/)
    .first()
    .waitFor();
  console.log(
    "The worker correlated the event and saved a cited investigation.",
  );
  await click("Run recovery check");
  await page
    .getByText("Expected 200 CHECKOUT_READY; got 200 200 CHECKOUT_READY")
    .waitFor();
  console.log(
    "The restricted runner verified the sample checkout database query.",
  );
} finally {
  await browser.close();
}
