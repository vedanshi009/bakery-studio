import { test, expect } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";
import { localDate } from "../../src/lib/domain";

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

test("studio tabs reuse fresh orders and tasks across navigation and Back", async ({ page }) => {
  const email = process.env.E2E_OWNER_EMAIL;
  const password = process.env.E2E_OWNER_PASSWORD;
  test.skip(!email || !password, "Requires the isolated test owner.");
  await page.goto("/login");
  await page.getByLabel("Email").fill(email!);
  await page.getByLabel("Password").fill(password!);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("heading", { name: "Today", exact: true })).toBeVisible({ timeout: 30_000 });

  const reads: string[] = [];
  page.on("request", request => {
    const url = new URL(request.url());
    if (url.pathname === "/studio/data" || url.searchParams.has("_rsc") &&
        ["/studio", "/studio/orders", "/studio/tasks", "/studio/calendar"].includes(url.pathname))
      reads.push(url.pathname);
  });
  for (const name of ["Orders", "Calendar", "Tasks", "Today"]) {
    await page.locator("nav a").filter({ hasText: name }).click();
    await expect(page.getByRole("heading", { name, exact: true })).toBeVisible();
  }
  await page.goBack();
  await expect(page.getByRole("heading", { name: "Tasks", exact: true })).toBeVisible();
  await page.goForward();
  await expect(page.getByRole("heading", { name: "Today", exact: true })).toBeVisible();
  expect(reads).toEqual([]);

  const date = "2024-02-29";
  await page.goto("/studio/calendar?date=" + date);
  const selected = page.locator('[data-date][aria-pressed="true"]');
  await expect(selected).toHaveAttribute("data-date", date);
  await page.locator("nav a").filter({ hasText: "Calendar" }).click();
  await expect(selected).toHaveAttribute("data-date", localDate());
  await page.goBack();
  await expect(selected).toHaveAttribute("data-date", date);
  await page.reload();
  await expect(selected).toHaveAttribute("data-date", date);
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
  await page.getByLabel("Phone (optional)", { exact: true }).fill(phone);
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
  const mobileViewport = page.viewportSize()!;
  await page.setViewportSize({ width: 1440, height: 900 });
  await expect(page.getByLabel("Flavour").nth(1)).toHaveValue("Vanilla");
  await expect(page.getByLabel("Delivery charge (₹)")).toHaveValue("100");
  await page.setViewportSize(mobileViewport);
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
  await page.getByRole("button", { name: "Edit order", exact: true }).click();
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
  await expect(page).toHaveURL(orderUrl);
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(
    page.getByText("Unsaved local draft", { exact: true }),
  ).not.toBeVisible();
  await page.reload();
  await page.getByRole("button", { name: "Edit order", exact: true }).click();
  await expect(
    page.getByLabel("Cake 1, requirement 1 completed"),
  ).toBeChecked();
  await expect(page.getByLabel("Mark this cake prepared")).toHaveCount(0);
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
  await page.getByRole("button", { name: "Cancel order", exact: true }).click();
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

test("manual payment receipts, corrections and completed-order balances", async ({ page }) => {
  test.setTimeout(180_000);
  const hostedExpect = expect.configure({ timeout: 20_000 });
  const email = process.env.E2E_OWNER_EMAIL;
  const password = process.env.E2E_OWNER_PASSWORD;
  test.skip(!email || !password, "Requires the synthetic owner credentials.");
  if (!process.env.NEXT_PUBLIC_SUPABASE_URL || !process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY) {
    process.loadEnvFile(".env.local");
  }
  const client = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
    { auth: { persistSession: false, autoRefreshToken: false } },
  );
  const signedIn = await client.auth.signInWithPassword({ email: email!, password: password! });
  expect(signedIn.error?.code).toBeUndefined();
  try {
    const available = await client.rpc("list_payment_summaries");
    test.skip(["PGRST202", "PGRST205", "42P01"].includes(available.error?.code ?? ""), "Apply both payment migrations before hosted payment testing.");
    expect(available.error?.code).toBeUndefined();

    await page.goto("/login");
    await page.getByLabel("Email").fill(email!);
    await page.getByLabel("Password").fill(password!);
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page).toHaveURL(/\/studio$/, { timeout: 20_000 });
    await page.goto("/studio/orders/new");
    await page.getByRole("button", { name: "Add new customer" }).click();
    await page.getByLabel("Name", { exact: true }).fill(`Synthetic Payment E2E ${Date.now()}`);
    await page.getByLabel("Phone (optional)", { exact: true }).fill("0000000000");
    await page.getByLabel("Due date").fill(new Date(Date.now() + 3 * 86_400_000).toISOString().slice(0, 10));
    await page.getByRole("button", { name: "Delivery", exact: true }).click();
    await page.getByLabel("Flavour").fill("Chocolate");
    await page.getByLabel("Agreed cake price (₹)").fill("800");
    await page.getByRole("button", { name: "Confirm order" }).click();
    await hostedExpect(page).toHaveURL(/\/studio\/orders\/[a-f0-9-]+$/);
    const orderId = page.url().split("/").pop()!;
    const payments = page.getByRole("region", { name: "Payments" });
    await hostedExpect(payments.getByText("Unpaid", { exact: true })).toBeVisible();
    const expectation = payments.getByLabel("Payment expected on delivery");
    await expectation.click();
    await hostedExpect(payments.getByText("Payment expectation saved.")).toBeVisible();
    await hostedExpect(expectation).toBeChecked();
    await payments.getByRole("button", { name: "+ Record payment", exact: true }).click();
    await payments.getByLabel("Payment amount (₹)").fill("300");
    await payments.getByLabel("Payment method (optional)").selectOption("cash");
    // The server commits a receipt, but the browser never receives its response.
    const orderUrl = page.url();
    await page.route(orderUrl, async (route) => {
      if (route.request().method() === "POST") {
        await route.fetch();
        await route.abort();
      } else await route.continue();
    });
    const interrupted = page.waitForEvent("requestfailed", {
      predicate: (request) => request.method() === "POST" && request.url() === orderUrl,
    });
    await payments.getByRole("button", { name: "Record payment" }).click();
    await interrupted;
    await page.unroute(orderUrl);
    await hostedExpect.poll(async () => {
      const result = await client.from("order_payment_summary").select("paid_paise").eq("order_id", orderId).single();
      return result.data?.paid_paise;
    }).toBe(30000);
    const pendingCount = () => page.evaluate((id) => Object.keys(localStorage)
      .filter((key) => key.includes(`:payment:${id}:`)).length, orderId);
    expect(await pendingCount()).toBe(1);
    await page.reload();
    await hostedExpect(payments.getByText("Partially paid", { exact: true })).toBeVisible();
    await hostedExpect(payments.getByText("Pending payment confirmation")).not.toBeVisible();
    await hostedExpect.poll(pendingCount).toBe(0);
    await payments.locator(".payment-history summary").click();
    await hostedExpect(payments.getByRole("listitem")).toHaveCount(1);
    await hostedExpect(payments.getByRole("listitem").filter({ hasText: "₹300" })).toContainText("Cash");

    page.on("dialog", (dialog) => dialog.accept());
    await page.getByRole("button", { name: /Mark done/i }).click();
    await hostedExpect(page.getByText("Order completed", { exact: true })).toBeVisible();
    await hostedExpect(payments.getByText("Delivered · balance unpaid", { exact: false })).toBeVisible();

    await page.getByRole("button", { name: "Undo done", exact: true }).click();
    await hostedExpect(page.getByRole("button", { name: /Mark done/i })).toBeVisible();
    await page.getByRole("button", { name: /Mark done/i }).click();
    await hostedExpect(page.getByText("Order completed", { exact: true })).toBeVisible();
    await payments.getByRole("button", { name: "+ Record payment", exact: true }).click();
    await payments.getByRole("button", { name: "Use full balance (₹600)" }).click();
    await payments.getByLabel("Payment method (optional)").selectOption("upi");
    await payments.getByRole("button", { name: "Record payment" }).click();
    await hostedExpect(payments.getByText("Paid", { exact: true })).toBeVisible();
    await payments.getByRole("listitem").filter({ hasText: "₹600" }).getByRole("button", { name: "Correct receipt" }).click();
    await payments.getByLabel("Payment amount (₹)").fill("650");
    await payments.getByLabel("Correction reason").fill("Actual receipt amount");
    await payments.getByRole("button", { name: "Save correction" }).click();
    await hostedExpect(payments.getByText("Overpaid / credit", { exact: true })).toBeVisible();
    await hostedExpect(payments.getByRole("listitem").filter({ hasText: "₹600" })).toContainText("Superseded");

    await payments.getByRole("listitem").filter({ hasText: "₹300" }).getByRole("button", { name: "Correct receipt" }).click();
    await payments.getByLabel("Payment amount (₹)").fill("0");
    await payments.getByLabel("Correction reason").fill("Entered in error");
    await payments.getByRole("button", { name: "Save correction" }).click();
    await hostedExpect(payments.getByText("Voided", { exact: true })).toBeVisible();
    // Two separate requests from the same stale balance compete for the final receipt.
    const finalPayment = {
      order_id: orderId, amount_paise: 25000, expected_balance_paise: 25000,
      method: null, payment_date: localDate(), supersedes_id: null, correction_reason: null,
    };
    const attempts = [crypto.randomUUID(), crypto.randomUUID()].map((id) => ({ ...finalPayment, id }));
    const results = await Promise.all(attempts.map((payload) => client.rpc("record_payment", { payload })));
    expect(results.filter((result) => !result.error)).toHaveLength(1);
    expect(results.filter((result) => result.error?.code === "40001")).toHaveLength(1);
    const winner = attempts[results.findIndex((result) => !result.error)];
    const retry = await client.rpc("record_payment", { payload: winner });
    expect(retry.error?.code).toBeUndefined();
    expect(retry.data).toBe(winner.id);
    await page.reload();
    await payments.locator(".payment-history summary").click();
    await hostedExpect(payments.getByRole("listitem")).toHaveCount(5);
    await hostedExpect(payments.getByText("Paid", { exact: true })).toBeVisible();

    const persisted = await client.from("order_payment_summary").select("*").eq("order_id", orderId).single();
    expect(persisted.error?.code).toBeUndefined();
    expect(persisted.data).toMatchObject({ order_status: "completed", paid_paise: 90000, balance_paise: 0, credit_paise: 0, payment_status: "paid" });
    await page.goto("/studio/settings");
    await page.getByRole("button", { name: "Sign out" }).click();
    await hostedExpect(page).toHaveURL(/\/login$/);
  } finally {
    await client.auth.signOut({ scope: "local" });
  }
});
