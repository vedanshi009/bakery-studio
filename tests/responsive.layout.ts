import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { createElement, Fragment, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { chromium, type Browser, type Page } from "@playwright/test";
import postcss from "postcss";
import tailwind from "@tailwindcss/postcss";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { addDays, localDate, newCake, newOrder } from "../src/lib/domain";
import StudioLayout from "../src/app/studio/layout";
import TodayScreen from "../src/components/today-screen";
import OrdersScreen from "../src/components/orders-screen";
import CalendarScreen from "../src/components/calendar-screen";
import SettingsPage from "../src/app/studio/settings/page";
import OrderEditor from "../src/components/order-editor";
import PaymentPanel from "../src/components/payment-panel";

const customer = {
  id: crypto.randomUUID(),
  name: "Sample Riya Sharma",
  phone: "0000000000",
};
const today = localDate();
const order = {
  ...newOrder(),
  customer,
  due_date: today,
  status: "confirmed" as const,
  urgent: true,
  occasion: "Birthday celebration",
  fulfillment: "delivery" as const,
  delivery_fee_paise: 10000,
  delivery_address: "Sample delivery address",
  cakes: [
    {
      ...newCake(),
      flavour: "Chocolate truffle",
      weight_kg: 0.5,
      price_paise: 80000,
      inscription: "Happy birthday, Riya!",
      requirements: [
        {
          id: crypto.randomUUID(),
          label: "Pink flowers",
          type: "decoration" as const,
          done: false,
          note: "",
        },
        {
          id: crypto.randomUUID(),
          label: "Confirm exact inscription",
          type: "question" as const,
          done: true,
          note: "",
        },
      ],
    },
    { ...newCake(), flavour: "Vanilla", weight_kg: 1 },
  ],
};
const fixtures = [
  {
    ...order,
    id: crypto.randomUUID(),
    due_date: addDays(today, -1),
    customer: { ...customer, name: "Sample Aarav" },
  },
  order,
  {
    ...order,
    id: crypto.randomUUID(),
    due_date: addDays(today, 1),
    urgent: false,
    customer: { ...customer, name: "Sample Meera" },
  },
  {
    ...order,
    id: crypto.randomUUID(),
    due_date: addDays(today, 4),
    urgent: false,
  },
  {
    ...order,
    id: crypto.randomUUID(),
    due_date: null,
    requested_date: addDays(today, 5),
    status: "inquiry" as const,
    urgent: false,
  },
];
let fixturePath = "/studio";
const routes: Record<string, string> = {
  today: "/studio",
  orders: "/studio/orders",
  calendar: "/studio/calendar",
  editor: `/studio/orders/${order.id}`,
  newOrder: "/studio/orders/new",
  settings: "/studio/settings",
};

// Render the real workspace pages in an isolated test process with synthetic data.
// Test doubles stay inside this fixture process; deployed routes retain authorization.
vi.mock("@/lib/supabase", () => ({
  requireOwner: async () => ({
    user: { id: customer.id, email: "owner@example.invalid" },
    client: {
      auth: { getClaims: async () => ({ data: { claims: { session_id: "fixture" } } }) },
      from: () => {
        const query = {
          select: () => query,
          eq: () => query,
          order: async () => ({ data: [], error: null }),
        };
        return query;
      },
    },
  }),
}));
vi.mock("@/lib/orders", () => ({ listReminders: async () => [] }));
vi.mock("@/app/actions", () => ({
  saveOrder: vi.fn(), logout: vi.fn(), savePayment: vi.fn(), setCashOnDelivery: vi.fn(),
}));
vi.mock("@/app/order-status-actions", () => ({ changeOrderStatus: vi.fn() }));
vi.mock("next/navigation", () => ({
  usePathname: () => fixturePath,
  useRouter: () => ({ refresh: vi.fn(), replace: vi.fn() }),
}));
vi.mock("next/link", async () => {
  const { createElement } = await import("react");
  return {
    useLinkStatus: () => ({ pending: false }),
    default: (props: React.ComponentProps<"a">) => createElement("a", props),
  };
});

let browser: Browser;
let css: string;
let markup: Record<string, string>;

beforeAll(async () => {
  const stylesheet = resolve("src/app/globals.css");
  css = (
    await postcss([tailwind()]).process(readFileSync(stylesheet, "utf8"), {
      from: stylesheet,
    })
  ).css;
  const pages: Record<string, ReactNode> = {
    today: createElement(TodayScreen, { orders: fixtures, tasks: [], now: new Date() }),
    orders: createElement(OrdersScreen, { orders: fixtures }),
    calendar: createElement(CalendarScreen, { orders: fixtures, tasks: [], today }),
    editor: createElement(Fragment, null,
      createElement(OrderEditor, {
        initial: order,
        customers: [customer],
        ownerId: customer.id,
        isNew: false,
      }),
      createElement(PaymentPanel, {
        ownerId: customer.id,
        paymentRevision: 1,
        summary: {
          order_id: order.id, customer_id: customer.id, customer_name: customer.name,
          due_date: order.due_date, order_status: "confirmed", fulfillment: "delivery",
          cash_on_delivery: true, total_paise: null, paid_paise: 10000, balance_paise: null,
          credit_paise: null, outstanding_paise: null, payment_status: "price_pending",
          collection_status: "price_pending",
        },
        history: [{
          id: crypto.randomUUID(), order_id: order.id, amount_paise: 10000,
          method: "upi", payment_date: today, supersedes_id: null, correction_reason: null, expected_balance_paise: null,
          recorded_at: new Date().toISOString(), recorded_by: customer.id,
        }],
      }),
    ),
    newOrder: createElement(OrderEditor, {
      initial: newOrder(),
      customers: [customer],
      ownerId: customer.id,
      isNew: true,
    }),
    settings: await SettingsPage(),
  };
  markup = {};
  for (const [name, children] of Object.entries(pages)) {
    fixturePath = routes[name];
    markup[name] = renderToStaticMarkup(await StudioLayout({ children }));
  }
  browser = await chromium.launch({ channel: "chrome", headless: true });
});
afterAll(async () => {
  await browser?.close();
});

async function render(page: Page, name: string) {
  await page.setContent(
    `<!doctype html><html lang="en"><head><meta name="viewport" content="width=device-width, initial-scale=1"><style>${css}</style></head><body>${markup[name]}</body></html>`,
  );
}

describe("responsive owner workspace", () => {
  for (const width of [320, 390, 768, 1000, 1280, 1440]) {
    it(`keeps every owner screen usable at ${width}px`, async () => {
      const mobile = width < 600;
      const context = await browser.newContext({
        viewport: { width, height: 900 },
        isMobile: mobile,
        hasTouch: mobile,
      });
      const page = await context.newPage();
      try {
        for (const view of Object.keys(markup)) {
          await render(page, view);
          const dimensions = await page.evaluate(() => ({
            scroll: document.documentElement.scrollWidth,
            viewport: window.innerWidth,
          }));
          expect(
            dimensions.scroll,
            `${view} horizontal overflow`,
          ).toBeLessThanOrEqual(dimensions.viewport);
          expect(
            await page
              .getByRole("navigation", { name: "Studio navigation" })
              .getByRole("link")
              .count(),
          ).toBe(5);
          const nav = (await page.locator(".navigation").boundingBox())!;
          const activeLocator = page.locator(
            '.navigation a[aria-current="page"]',
          );
          const activeLink =
            (await activeLocator.count()) > 0
              ? await activeLocator.getAttribute("href")
              : null;
          expect(activeLink).toBe(
            view === "settings"
              ? null
              : view === "editor" || view === "newOrder"
                ? "/studio/orders"
                : routes[view],
          );
          const main = (await page.locator(".studio-main").boundingBox())!;
          if (width >= 1000)
            expect(nav.x + nav.width).toBeLessThanOrEqual(main.x);
          else expect(nav.y + nav.height).toBeCloseTo(900, 0);
          if (mobile) {
            const targets = await page
              .locator(
                ".nav-link, .primary, .secondary, .icon-button, .check-only, input:not([type=checkbox]), textarea, select",
              )
              .evaluateAll((elements) =>
                elements.filter(element => element.getBoundingClientRect().width > 0 && element.getBoundingClientRect().height > 0).map((element) => ({
                  width: element.getBoundingClientRect().width,
                  height: element.getBoundingClientRect().height,
                })),
              );
            expect(
              targets.every(
                (target) => target.width >= 44 && target.height >= 44,
              ),
              `${view} touch controls`,
            ).toBe(true);
          }

          if (view === "today") {
            const headings = await page
              .locator(".agenda-group h2")
              .allTextContents();
            expect(headings).toEqual([
              "Overdue",
              "Due today",
              "Tomorrow",
              "Upcoming",
              "Unread inquiries",
              "Your tasks",
            ]);
            expect(await page.locator(".order-card").count()).toBe(
              fixtures.length,
            );
            const columns = await page
              .locator(".agenda-column")
              .evaluateAll((elements) =>
                elements.map((e) => ({
                  x: e.getBoundingClientRect().x,
                  y: e.getBoundingClientRect().y,
                })),
              );
            if (width >= 1120)
              expect(columns[1].x).toBeGreaterThan(columns[0].x);
            else expect(columns[1].y).toBeGreaterThan(columns[0].y);
          }
          if (view === "orders") {
            expect(await page.getByLabel("Search orders").isVisible()).toBe(
              true,
            );
            expect(await page.getByRole("combobox").isVisible()).toBe(true);
            const cards = await page
              .locator(".order-grid .order-card")
              .evaluateAll((elements) =>
                elements.map((e) => e.getBoundingClientRect().x),
              );
            if (width >= 768) expect(cards[1]).toBeGreaterThan(cards[0]);
            else expect(cards[1]).toBe(cards[0]);
          }
          if (view === "editor" || view === "newOrder") {
            expect(await page.locator(".editor-form").count()).toBe(1);
            if (view === "editor") {
              expect(await page.getByRole("button", { name: /Mark done/i }).isVisible()).toBe(true);
              expect(await page.getByRole("button", { name: "Cancel order" }).isVisible()).toBe(true);
              expect(await page.getByRole("button", { name: "Edit order" }).isVisible()).toBe(true);
              expect(await page.getByLabel("Due date").isVisible()).toBe(false);
              expect(await page.getByLabel("Mark this cake prepared").count()).toBe(0);
              // Static rendering has no React event handlers; reveal the collapsed
              // sections for geometry checks, not as an interaction test.
              await page.evaluate(() => {
                document.querySelector("#saved-order-form")?.removeAttribute("hidden");
                document.querySelector(".payment-workspace form")?.removeAttribute("hidden");
                document.querySelector(".payment-history")?.setAttribute("open", "");
              });
            }
            expect(await page.getByLabel("Due date").isVisible()).toBe(true);
            expect(
              await page
                .getByRole("button", { name: /Add another cake/ })
                .isVisible(),
            ).toBe(true);
            expect(
              await page
                .getByRole("button", {
                  name: view === "editor" ? "Save changes" : "Confirm order",
                  exact: true,
                })
                .isVisible(),
            ).toBe(true);
            const details = (await page
              .locator(".cake-details")
              .first()
              .boundingBox())!;
            const prep = (await page
              .locator(".cake-preparation")
              .first()
              .boundingBox())!;
            if (width >= 1360) expect(prep.x).toBeGreaterThan(details.x);
            else expect(prep.y).toBeGreaterThan(details.y);
            const metadata = (await page
              .locator(".editor-details")
              .boundingBox())!;
            const cakes = (await page.locator(".editor-cakes").boundingBox())!;
            if (width >= 1120) expect(cakes.x).toBeGreaterThan(metadata.x);
            else expect(cakes.y).toBeGreaterThan(metadata.y);
            const footer = (await page.locator(".save-footer").boundingBox())!;
            expect(footer.y + footer.height).toBeLessThanOrEqual(
              width < 1000 ? nav.y + 1 : 900,
            );
            if (view === "editor") {
              expect(
                await page
                  .getByLabel("Cake 1, requirement 1 completed")
                  .count(),
              ).toBe(1);
              expect(
                await page.getByLabel("Delivery charge (₹)").inputValue(),
              ).toBe("100");
              const payments = page.getByRole("region", { name: "Payments" });
              expect(await payments.getByLabel("Payment amount (₹)").isVisible()).toBe(true);
              expect(await payments.getByLabel("Payment expected on delivery").isChecked()).toBe(true);
              expect(await payments.getByRole("button", { name: "Correct receipt" }).isVisible()).toBe(true);
            }
          }
          if (view === "settings") {
            expect(
              await page
                .getByRole("button", { name: "Enable notifications" })
                .isVisible(),
            ).toBe(true);
            expect(
              await page.getByRole("button", { name: "Sign out" }).isVisible(),
            ).toBe(true);
          }
          if (
            process.env.CAKEWALK_LAYOUT_SCREENSHOTS === "1" &&
            [390, 1440].includes(width)
          ) {
            await page.screenshot({
              path: `test-results/cakewalk-${width}-${view}.png`,
            });
          }
        }
      } finally {
        await context.close();
      }
    });
  }
});
