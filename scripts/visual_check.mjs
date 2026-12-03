// Visual and accessibility pass over the built app (run by the "visual" CI job).
//
// Serves `dist` with `vite preview`, answers every API and Supabase request
// with canned data, then visits the main pages in light and dark at desktop and
// phone width. For each it saves a screenshot, records console errors, and runs
// an axe-core scan (WCAG 2 A and AA). Results go to ./visual-report.
//
// The data is canned, so a page that looks empty here may simply have been given
// no rows; a page that crashes or has contrast problems is a real finding.
import { chromium } from "playwright";
import AxeBuilder from "@axe-core/playwright";
import { mkdirSync, writeFileSync } from "node:fs";

const BASE = process.env.BASE_URL || "http://127.0.0.1:4173";
const OUT = "visual-report";
mkdirSync(OUT, { recursive: true });

const PERMISSIONS = [
  "branches.view", "business.view", "categories.view", "customers.view", "inventory.adjust",
  "inventory.transfer", "inventory.view", "orders.view", "payments.view", "products.create",
  "products.view", "reports.view", "sales.view", "settings.view", "staff.view",
];

const PAGES = [
  { path: "/", name: "home" },
  { path: "/about", name: "about" },
  { path: "/business-register", name: "business-register" },
  { path: "/admin-login", name: "admin-login" },
  { path: "/superadmin-login", name: "superadmin-login" },
  { path: "/cashier-login", name: "cashier-login" },
  ...["dashboard", "businesses", "subscriptions", "plans", "users", "analytics", "support",
      "notifications", "audit-logs", "settings", "profile"].map((p) => ({
    path: "/superadmin/" + p, name: "superadmin-" + p, auth: true,
  })),
  ...["", "products", "inventory", "orders", "payments", "reports", "branches", "cashiers",
      "settings", "support", "subscription", "profile"].map((p) => ({
    path: "/admin" + (p ? "/" + p : ""), name: "admin-" + (p || "home"), auth: true,
  })),
  { path: "/cashier/pos", name: "cashier-pos", auth: true },
];

const VIEWPORTS = [
  { label: "desktop", width: 1366, height: 900 },
  { label: "phone", width: 390, height: 844 },
];
const THEMES = ["light", "dark"];

const ticket = { id: "t1", subject: "Printer offline", category: "technical", status: "open", messages: 1, last_message_at: new Date().toISOString(), business_name: "Green Valley Agrovet" };
const plan = { code: "free", name: "Free", price_monthly: "0.00", currency: "KES", trial_days: 14, is_active: true, subscribers: 2, sort_order: 0 };

function canned(url) {
  const path = new URL(url).pathname.replace(/^\/api/, "");
  if (path === "/superadmin/me") return { user: { full_name: "Platform Owner", email: "owner@myduka.co" }, admin: { is_active: true } };
  if (path === "/superadmin/plans") return { status: "success", plans: [plan] };
  if (path === "/superadmin/settings") return { status: "success", settings: { registrations_open: true, default_trial_days: 14, support_email: "help@myduka.co", support_phone: "" } };
  if (path === "/superadmin/notifications") return { status: "success", notifications: [{ id: "past_due", severity: "danger", title: "Subscriptions past due", count: 1, names: ["Duka A"], more: 0, link: "/superadmin/subscriptions" }] };
  if (path === "/superadmin/support/tickets") return { status: "success", tickets: [ticket], total: 1, page: 1, per_page: 20, counts: { open: 1, pending: 0, resolved: 0, closed: 0 } };
  if (path === "/businesses") return { businesses: [{ id: "b1", name: "Green Valley Agrovet", role: "owner", logo_url: "", permissions: PERMISSIONS }] };
  if (path.endsWith("/alerts")) return { status: "success", new_orders: { enabled: true }, low_stock: { enabled: true, count: 3 } };
  if (path.endsWith("/orders/summary")) return { summary: { pending: 2 } };
  if (path.endsWith("/support")) return { status: "success", tickets: [ticket], contact: { email: "help@myduka.co", phone: "" } };
  return { status: "success", items: [], total: 0 };
}

const session = {
  access_token: "visual-check-token", refresh_token: "visual-check-refresh", token_type: "bearer",
  expires_in: 36000, expires_at: Math.floor(Date.now() / 1000) + 36000,
  user: { id: "u1", aud: "authenticated", email: "owner@myduka.co", user_metadata: { full_name: "Platform Owner" }, app_metadata: {} },
};

const browser = await chromium.launch();
const results = [];

for (const theme of THEMES) {
  for (const vp of VIEWPORTS) {
    for (const auth of [false, true]) {
      const context = await browser.newContext({
        viewport: { width: vp.width, height: vp.height },
        colorScheme: theme,
        deviceScaleFactor: 1,
      });
      await context.addInitScript(
        ([signedIn, stored]) => {
          localStorage.setItem("mydukaBusinessId", "b1");
          if (signedIn) localStorage.setItem("sb-example-auth-token", JSON.stringify(stored));
        },
        [auth, session]
      );
      await context.route("**/example.supabase.co/**", (route) =>
        route.fulfill({ status: 200, contentType: "application/json", body: "{}" }));
      await context.route("**/api/**", (route) =>
        route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(canned(route.request().url())) }));

      for (const page of PAGES.filter((p) => Boolean(p.auth) === auth)) {
        const tab = await context.newPage();
        const errors = [];
        tab.on("console", (m) => m.type() === "error" && errors.push(m.text().slice(0, 200)));
        tab.on("pageerror", (e) => errors.push("PAGE ERROR: " + String(e).slice(0, 200)));
        const id = `${page.name}__${theme}__${vp.label}`;
        const entry = { id, path: page.path, theme, viewport: vp.label, finalUrl: "", errors, violations: [], overflow: false };
        try {
          await tab.goto(BASE + page.path, { waitUntil: "networkidle", timeout: 30000 });
          await tab.waitForTimeout(900);
          entry.finalUrl = new URL(tab.url()).pathname;
          entry.overflow = await tab.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
          await tab.screenshot({ path: `${OUT}/${id}.png`, fullPage: false });
          const axe = await new AxeBuilder({ page: tab }).withTags(["wcag2a", "wcag2aa"]).analyze();
          entry.violations = axe.violations.map((v) => ({
            id: v.id, impact: v.impact, help: v.help, count: v.nodes.length,
            sample: v.nodes.slice(0, 3).map((n) => n.target.join(" ")),
          }));
        } catch (error) {
          entry.errors.push("RUN ERROR: " + String(error).slice(0, 200));
        }
        results.push(entry);
        await tab.close();
      }
      await context.close();
    }
  }
}
await browser.close();

writeFileSync(`${OUT}/report.json`, JSON.stringify(results, null, 1));

const lines = ["# Visual check", "", `Pages: ${results.length}`, ""];
const redirected = results.filter((r) => r.finalUrl && r.finalUrl !== r.path && !(r.path === "/admin" && r.finalUrl === "/admin"));
lines.push("## Pages that ended on another URL", ...redirected.map((r) => `- ${r.id}: ${r.path} -> ${r.finalUrl}`), "");
lines.push("## Horizontal overflow", ...results.filter((r) => r.overflow).map((r) => `- ${r.id}`), "");
lines.push("## Console or page errors");
for (const r of results.filter((r) => r.errors.length)) lines.push(`- ${r.id}: ${[...new Set(r.errors)].slice(0, 3).join(" | ")}`);
lines.push("", "## Accessibility (axe, WCAG 2 A/AA)");
const byRule = {};
for (const r of results) for (const v of r.violations) {
  const k = `${v.id} (${v.impact})`;
  byRule[k] ||= { help: v.help, pages: new Set(), nodes: 0, sample: v.sample[0] };
  byRule[k].pages.add(r.id.split("__")[0]); byRule[k].nodes += v.count;
}
for (const [k, v] of Object.entries(byRule).sort((a, b) => b[1].nodes - a[1].nodes))
  lines.push(`- ${k}: ${v.help}. ${v.nodes} nodes on ${v.pages.size} pages, e.g. ${[...v.pages].slice(0, 4).join(", ")}; ${v.sample}`);
writeFileSync(`${OUT}/summary.md`, lines.join("\n"));
console.log(lines.join("\n"));
