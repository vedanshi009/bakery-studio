import { test, expect } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";

test("mobile login is readable and private pages redirect without a session", async ({
  page,
}) => {
  await page.goto("/studio/orders/new");
  await expect(page).toHaveURL(/\/login$/);
  await expect(
    page.getByRole("heading", { name: "Welcome back" }),
  ).toBeVisible();
  await expect(page.getByLabel("Email")).toBeVisible();
  await expect(page.getByLabel("Password")).toBeVisible();
  await expect(page.getByRole("button", { name: "Sign in" })).toBeVisible();
  const width = await page.evaluate(() => ({
    content: document.documentElement.scrollWidth,
    viewport: window.innerWidth,
  }));
  expect(width.content).toBeLessThanOrEqual(width.viewport);
});

test("PWA manifest and worker are served without exposing owner data", async ({
  request,
}) => {
  const manifest = await request.get("/manifest.webmanifest");
  expect(manifest.ok()).toBeTruthy();
  const data = await manifest.json();
  expect(data.start_url).toBe("/studio");
  expect(data.display).toBe("standalone");
  for (const icon of data.icons)
    expect((await request.get(icon.src)).ok()).toBeTruthy();
  const worker = await request.get("/sw.js");
  expect(worker.ok()).toBeTruthy();
  expect(await worker.text()).toContain("showNotification");
  const push = await request.post("/api/push", {
    headers: { Origin: "http://127.0.0.1:3100" },
    data: { action: "test", endpoint: "https://fcm.googleapis.com/example" },
  });
  expect(push.status()).toBe(401);
});

test("Chrome activates the notification service worker with browser permission", async ({
  page,
  context,
}) => {
  const origin = "http://127.0.0.1:3100";
  await context.grantPermissions(["notifications"], { origin });
  await page.goto("/login");
  await page.evaluate(async () => {
    await navigator.serviceWorker.register("/sw.js");
  });
  await expect
    .poll(async () =>
      page.evaluate(async () => {
        const registration = await navigator.serviceWorker.ready;
        return {
          permission: Notification.permission,
          active: registration.active?.state,
          scope: registration.scope,
        };
      }),
    )
    .toEqual({
      permission: "granted",
      active: "activated",
      scope: `${origin}/`,
    });
});

test("authenticated synthetic multi-cake workflow and draft recovery", async ({
  page,
}) => {
  test.setTimeout(90_000);
  const email = process.env.E2E_OWNER_EMAIL;
  const password = process.env.E2E_OWNER_PASSWORD;
  test.skip(
    !email || !password,
    "Requires an isolated synthetic Supabase project and test owner credentials.",
  );
  await page.goto("/login");
  await page.getByLabel("Email").fill(email!);
  await page.getByLabel("Password").fill(password!);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/studio$/, { timeout: 20_000 });
  await page.getByRole("link", { name: "New order" }).first().click();
  await page.getByRole("button", { name: "Add new customer" }).click();
  const stamp = Date.now();
  const customer = `Synthetic E2E ${stamp}`;
  const phone = `000${String(stamp).slice(-7)}`;
  await page.getByLabel("Name", { exact: true }).fill(customer);
  await page.getByLabel("Phone", { exact: true }).fill(phone);
  await page
    .getByLabel("Due date")
    .fill(new Date(Date.now() + 3 * 86_400_000).toISOString().slice(0, 10));
  await page.getByRole("button", { name: "Delivery", exact: true }).click();
  await page.getByLabel("Delivery address").fill("Synthetic address");
  await expect(page.getByLabel("Delivery charge (₹)")).toHaveValue("100");
  await page.getByRole("button", { name: "Pickup", exact: true }).click();
  await expect(page.getByLabel("Delivery charge (₹)")).not.toBeVisible();
  await page.getByRole("button", { name: "Delivery", exact: true }).click();
  await expect(page.getByLabel("Delivery charge (₹)")).toHaveValue("100");
  await page.getByLabel("Flavour").first().fill("Chocolate");
  await page.getByLabel("Agreed cake price (₹)").first().fill("800");
  await page.getByRole("button", { name: "Add requirement" }).first().click();
  await page.getByLabel("Requirement 1", { exact: true }).fill("Pink flowers");
  await page.getByRole("button", { name: "Add another cake" }).click();
  await page.getByLabel("Flavour").nth(1).fill("Vanilla");
  await page.reload();
  await expect(page.getByText("Unsaved draft found")).toBeVisible();
  await page.getByRole("button", { name: "Restore draft" }).click();
  await expect(page.getByLabel("Flavour").nth(1)).toHaveValue("Vanilla");
  await expect(page.getByLabel("Name", { exact: true })).toHaveValue(customer);
  await expect(page.getByLabel("Agreed cake price (₹)").first()).toHaveValue(
    "800",
  );
  await expect(page.getByLabel("Delivery charge (₹)")).toHaveValue("100");
  await page.getByRole("button", { name: "Confirm order" }).click();
  await expect(page).toHaveURL(/\/studio\/orders\/[a-f0-9-]+$/);
  await expect(page.getByRole("heading", { name: customer })).toBeVisible();
  await expect(
    page.getByText("Price pending", { exact: true }).first(),
  ).toBeVisible();
  const orderUrl = page.url();
  await page.getByRole("button", { name: "Change", exact: true }).click();
  const customerSearch = page.getByLabel("Find an existing customer");
  await customerSearch.fill(`Missing synthetic ${stamp}`);
  await expect(page.getByText("No matching customer.")).toBeVisible();
  await customerSearch.fill(customer.toLowerCase());
  const customerResult = page.getByRole("button", {
    name: new RegExp(customer),
  });
  await expect(customerResult).toHaveCount(1);
  await customerSearch.fill(`${phone.slice(0, 3)}-${phone.slice(3)}`);
  await expect(customerResult).toHaveCount(1);
  await customerResult.click();
  await expect(page.getByRole("heading", { name: customer })).toBeVisible();
  await page.getByLabel("Agreed cake price (₹)").nth(1).fill("650.25");
  await page.getByLabel("Delivery charge (₹)").fill("125.50");
  await expect(page.locator(".total-line")).toContainText("₹1,575.75");
  await page.getByLabel("Cake 1, requirement 1 completed").check();
  await page.getByLabel("Mark this cake prepared").first().check();
  await expect(page).toHaveURL(orderUrl);
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(
    page.getByText("Unsaved local draft", { exact: true }),
  ).not.toBeVisible();
  await page.reload();
  await expect(
    page.getByLabel("Cake 1, requirement 1 completed"),
  ).toBeChecked();
  await expect(page.getByLabel("Mark this cake prepared").first()).toBeChecked();
  await expect(page.getByLabel("Mark this cake prepared").nth(1)).not.toBeChecked();
  await expect(page).toHaveURL(orderUrl);
  await expect(page.getByLabel("Agreed cake price (₹)").first()).toHaveValue(
    "800",
  );
  await expect(page.getByLabel("Agreed cake price (₹)").nth(1)).toHaveValue(
    "650.25",
  );
  await expect(page.getByLabel("Delivery charge (₹)")).toHaveValue("125.5");
  await expect(page.locator(".total-line")).toContainText("₹1,575.75");
  await page
    .getByRole("navigation", { name: "Studio navigation" })
    .getByRole("link", { name: "Orders", exact: true })
    .click();
  await expect(page).toHaveURL(/\/studio\/orders$/);
  const orderSearch = page.getByLabel("Search orders");
  await orderSearch.fill(customer.toLowerCase());
  const matchingOrder = page.getByRole("link", { name: new RegExp(customer) });
  await expect(matchingOrder).toHaveCount(1);
  await orderSearch.fill(phone);
  await expect(matchingOrder).toHaveCount(1);
  await expect(matchingOrder).toContainText("₹1,575.75");
  await matchingOrder.click();
  await expect(page).toHaveURL(orderUrl);
  // Close the synthetic test order to avoid leaving a pending reminder.
  page.on("dialog", (dialog) => dialog.accept());
  await page.getByLabel("Overall fulfillment").selectOption("cancelled");
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(
    page.getByText("Order cancelled", { exact: true }),
  ).toBeVisible();
  await page
    .getByRole("navigation", { name: "Studio navigation" })
    .getByRole("link", { name: "Settings", exact: true })
    .click();
  // Sign-out must leave another independent owner session able to refresh.
  if (
    !process.env.NEXT_PUBLIC_SUPABASE_URL ||
    !process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY
  ) {
    process.loadEnvFile(".env.local");
  }
  const otherSession = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
    { auth: { persistSession: false, autoRefreshToken: false } },
  );
  const signedIn = await otherSession.auth.signInWithPassword({
    email: email!,
    password: password!,
  });
  expect(signedIn.error?.code).toBeUndefined();
  try {
    await page.getByRole("button", { name: "Sign out" }).click();
    await expect(page).toHaveURL(/\/login$/);
    await page.goto(orderUrl);
    await expect(page).toHaveURL(/\/login$/);
    const refreshed = await otherSession.auth.refreshSession();
    expect(refreshed.error?.code).toBeUndefined();
    expect(Boolean(refreshed.data.session)).toBe(true);
  } finally {
    await otherSession.auth.signOut({ scope: "local" });
  }
});
