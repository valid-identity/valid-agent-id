// Clicks through the website from Sign in to the dashboard. Needs the site on :4360 (preview valid-site).
import assert from "node:assert/strict";
import { join } from "node:path";
import { chromium } from "playwright-core";

const SITE = process.env.SITE ?? "http://localhost:4360";
const chrome = await chromium.launch({ channel: "chrome", headless: true });
try {
  for (const [label, width, height] of [["big", 1280, 860], ["phone", 375, 812]]) {
    const context = await chrome.newContext({ viewport: { width, height } });
    const tab = await context.newPage();
    const errors = [];
    tab.on("pageerror", (e) => errors.push(e.message));
    tab.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
    const shot = async (name) => { if (process.env.SHOTS) { await tab.waitForTimeout(1_600); await tab.screenshot({ path: join(process.env.SHOTS, `${label}-${name}.png`) }); } };
    const at = async (path) => { await tab.waitForURL(SITE + path); assert.ok(await tab.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${path} is too wide on ${label}`); };

    await tab.goto(`${SITE}/dashboard/`); // Nobody is signed in yet.
    await at("/start/");
    await tab.goto(SITE);
    await tab.getByRole("link", { name: "Sign in" }).first().click();
    await at("/start/");
    await shot("wallet");
    await tab.getByRole("button", { name: "Sign in", exact: true }).click();
    await tab.getByLabel("Agent name").fill("Mason");
    await tab.getByRole("button", { name: "Continue" }).click();
    await tab.getByRole("checkbox", { name: /Place orders and pay/ }).uncheck();
    await tab.getByLabel("Role name").fill("Night reader");
    await shot("access");
    await tab.getByRole("button", { name: "Create Mason" }).click();
    await tab.getByText("Save your recovery code").waitFor();
    await shot("code");
    await tab.getByRole("button", { name: /Open the dashboard/ }).click();
    await at("/dashboard/");
    await tab.getByText("Connect Mason to your AI app").waitFor();
    const message = await tab.locator(".paste").first().innerText();
    assert.ok(message.includes("valid-mason") && message.includes("[the command for your computer]"), message);
    await shot("dashboard");
    await tab.getByRole("tab", { name: "Email" }).click();
    await tab.getByText("Your December invoice").click();
    await tab.getByText("It is due December 20.").waitFor();
    await tab.getByRole("tab", { name: "Logins" }).click();
    await tab.getByLabel("Address of the sign-in page").fill("https://hosting.example/login");
    await tab.getByLabel("Username or email").fill("mason");
    await tab.getByLabel("Password", { exact: true }).fill("not-kept-anywhere");
    await tab.getByRole("button", { name: "Save login" }).click();
    await tab.getByText("hosting.example").waitFor();
    assert.ok(!(await tab.evaluate(() => JSON.stringify({ ...sessionStorage, ...localStorage }))).includes("not-kept"));
    await tab.getByRole("tab", { name: "Memory" }).click();
    await tab.getByLabel("What should Mason remember?").fill("Reports are due on Fridays");
    await tab.getByRole("button", { name: "Save note" }).click();
    await tab.getByText("Reports are due on Fridays").waitFor();
    for (const name of ["Activity", "Domain"]) await tab.getByRole("tab", { name }).click();
    await tab.getByText("No domain? You don't need one").waitFor();
    await tab.getByText("ID on Robinhood Chain").click();
    await tab.getByText("Registering on Robinhood Chain isn't open yet.").waitFor();
    await tab.getByRole("button", { name: "Stop Mason" }).click();
    await tab.getByText("Mason is stopped").waitFor();
    await tab.reload(); // It is still there.
    await tab.getByText("Mason is stopped").waitFor();
    await tab.getByRole("link", { name: "Back to the website" }).click();
    await tab.getByRole("link", { name: "Dashboard" }).click();
    await at("/dashboard/");
    await tab.getByRole("button", { name: "Add an agent" }).click();
    await at("/start/");
    assert.deepEqual(errors, []);
    console.log(`PASS on ${label}: Sign in, four steps, dashboard with Connect, email, logins, memory and Stop`);
    await context.close();
  }
} finally { await chrome.close(); }
