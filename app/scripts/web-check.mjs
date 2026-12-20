// The website, end to end, with a test wallet: sign in, name an agent, tick permissions, save the Valid code,
// then read an email that arrived, change the permissions, sign out and open the agent again with the code.
// Needs the local server and website running: SERVER=http://localhost:8899 SITE=http://localhost:4460 node scripts/web-check.mjs
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { chromium } from "playwright-core";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";

const SERVER = process.env.SERVER ?? "http://localhost:8899";
const SITE = process.env.SITE ?? "http://localhost:4460";
const SHOTS = process.env.SHOTS ?? "web-check-shots";
const DOMAIN = process.env.DOMAIN ?? "mail.test";
mkdirSync(SHOTS, { recursive: true });
const pass = (what) => console.log(`PASS ${what}`);

const account = privateKeyToAccount(generatePrivateKey());
const name = `nova-${Date.now().toString(36).slice(-5)}`;
const errors = [];
const chrome = await chromium.launch({ channel: "chrome", headless: true });
// WIDTH=375 runs the same steps at phone size.
const context = await chrome.newContext({ viewport: { width: Number(process.env.WIDTH ?? 1280), height: 900 } });
await context.exposeFunction("testAddress", () => account.address);
await context.exposeFunction("testSign", (hex) => account.signMessage({ message: { raw: hex } }));
await context.addInitScript(() => {
  // Connected until the check disconnects Valid in the wallet, the way a person does in MetaMask.
  let connected = true;
  const listeners = [];
  window.testDisconnect = () => { connected = false; listeners.forEach((listener) => listener([])); };
  const provider = { on: (event, listener) => event === "accountsChanged" && listeners.push(listener), removeListener: () => {}, request: async ({ method, params }) => {
    if (method === "eth_accounts") return connected ? [await window.testAddress()] : [];
    if (method === "eth_requestAccounts") { connected = true; return [await window.testAddress()]; }
    if (method === "personal_sign") return window.testSign(params[0]);
    throw Object.assign(new Error("not in this test"), { code: 4200 });
  } };
  addEventListener("eip6963:requestProvider", () => dispatchEvent(new CustomEvent("eip6963:announceProvider", { detail: { info: { uuid: "1", name: "Test Wallet", icon: "data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg'/>" }, provider } })));
});
const tab = await context.newPage();
tab.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
tab.on("pageerror", (e) => errors.push(e.message));
const shot = (file) => tab.screenshot({ path: `${SHOTS}/${file}.png`, fullPage: true });
// Every group folds open; the test opens them all, then reads each switch by name.
const open = () => tab.locator(".access details").evaluateAll((all) => all.forEach((d) => { d.open = true }));
const box = (label) => tab.locator(".access").getByRole("switch", { name: label });

async function sendEmail(to, subject, text) {
  const raw = ["Authentication-Results: mx.cloudflare.net; spf=pass; dkim=pass; dmarc=pass", "From: \"Example Billing\" <billing@example.com>", `To: ${to}`, `Subject: ${subject}`, `Message-ID: <${crypto.randomUUID()}@example.com>`, `Date: ${new Date().toUTCString()}`, "MIME-Version: 1.0", "Content-Type: text/plain; charset=utf-8", "", text].join("\r\n");
  const answer = await fetch(`${SERVER}/cdn-cgi/local/email?${new URLSearchParams({ from: "billing@example.com", to })}`, { method: "POST", body: raw });
  assert.equal(answer.ok, true, await answer.text());
}

try {
  // 1. Sign in. A new wallet goes on to name its first agent.
  await tab.goto(`${SITE}/start/`);
  await tab.getByRole("button", { name: "Sign in with wallet" }).click();
  await tab.getByRole("dialog").getByRole("button", { name: /Test Wallet/ }).click();
  await tab.getByRole("heading", { name: "Name your agent." }).waitFor();
  pass("Sign in opens the wallet and a new wallet goes on to name its first agent");

  // 2. Name.
  await tab.getByLabel("Agent name").fill(name);
  await tab.getByText(`${name}@${DOMAIN}`).first().waitFor();
  await tab.getByRole("button", { name: "Continue" }).click();

  // 3. Permissions: a role ticks boxes, changing one makes it custom, unticking a box unticks what needs it.
  await tab.getByRole("heading", { name: /What can/ }).waitFor();
  await tab.getByLabel("Role", { exact: true }).selectOption("researcher");
  await open();
  assert.deepEqual([await box(/Read email/).isChecked(), await box(/Reply to email/).isChecked(), await box(/Delete email/).isChecked()], [true, false, false]);
  await box(/Reply to email/).check();
  assert.equal(await tab.getByLabel("Role", { exact: true }).inputValue(), "custom");
  assert.equal(await box(/Place orders/).isDisabled(), true);
  await box(/Read websites/).uncheck();
  assert.equal(await box(/Fill in forms/).isDisabled(), true);
  await tab.getByLabel("Role name").fill("Mail helper");
  await shot("1-permissions");
  pass("permissions are switched on like an API token, and a switch needs the one above it");
  await tab.getByRole("button", { name: "Continue" }).click();

  // 4. Two signatures, then the Valid code.
  await tab.getByRole("button", { name: /^Sign and create/ }).click();
  await tab.getByRole("heading", { name: "Save your Valid code." }).waitFor({ timeout: 30_000 });
  const code = (await tab.locator(".secret").innerText()).trim();
  assert.match(code, /^[a-z0-9]{5}(-[a-z0-9]{5}){5}$/);
  await shot("2-recovery-code");
  await tab.getByLabel(/Saved it/).fill("wrong");
  await tab.getByRole("button", { name: /^Open/ }).click();
  await tab.getByText("That isn’t the end of the code").waitFor();
  await tab.getByLabel(/Saved it/).fill(code.slice(-5));
  await tab.getByRole("button", { name: /^Open/ }).click();
  // The saved code leads to the list of agents, and the new agent opens without asking for the code again,
  // also after a reload of the tab.
  await tab.getByRole("heading", { name: "Your agents" }).waitFor();
  assert.equal(new URL(tab.url()).pathname, "/account/");
  await tab.reload();
  await tab.getByText("No email yet").waitFor();
  assert.equal(await tab.getByLabel("Valid code").count(), 0);
  pass("two signatures claim the name for keys made in the tab, the code must be saved, then the agent opens from the list without it");

  // 5. Email arrives and is read on the website.
  await tab.getByText("No email yet").waitFor();
  await sendEmail(`${name}@${DOMAIN}`, "Your invoice", "Hi, your invoice of $12.40 is due on 20 December.");
  await tab.getByRole("tab", { name: "Logins" }).click();
  await tab.getByText("No logins yet").waitFor();
  await tab.getByRole("tab", { name: "Email" }).click();
  await tab.getByRole("button", { name: /Your invoice/ }).click();
  await tab.getByText("your invoice of $12.40 is due on 20 December").waitFor();
  await shot("3-email-opened");
  pass("an email sent to the agent opens on the website, unlocked in the tab");

  // 6. The permissions chosen at the start are kept on the server, locked, and can be changed here.
  await tab.getByRole("button", { name: "Back to the list" }).click();
  await tab.getByRole("tab", { name: "Permissions" }).click();
  await tab.getByLabel("Role name").waitFor();
  await open();
  assert.equal(await tab.getByLabel("Role name").inputValue(), "Mail helper");
  assert.deepEqual([await box(/Reply to email/).isChecked(), await box(/Read websites/).isChecked()], [true, false]);
  await box(/Delete email/).check();
  await tab.getByRole("button", { name: "Save permissions" }).click();
  await tab.getByText("Saved.").waitFor();
  await tab.getByRole("tab", { name: "Memory" }).click();
  await tab.getByText("No notes yet").waitFor();
  await tab.getByRole("tab", { name: "Permissions" }).click();
  await tab.getByLabel("Role name").waitFor();
  await open();
  assert.equal(await box(/Delete email/).isChecked(), true);
  await shot("4-permissions-saved");
  pass("the role is stored locked on the server and changes from the website");

  // 7. Sign out, sign in again: this browser knows the agent, so the wallet alone opens it. After "forget this
  // browser" it asks for the code once: a wrong code opens nothing and the right one opens the email.
  await tab.getByRole("button", { name: "Sign out", exact: true }).click();
  await tab.getByRole("button", { name: "Sign in with wallet" }).click();
  await tab.getByRole("dialog").getByRole("button", { name: /Test Wallet/ }).click();
  await tab.getByRole("heading", { name: "Your agents" }).waitFor();
  await tab.getByText(`${name}@${DOMAIN}`).waitFor();
  await shot("5-account");
  await tab.getByText("This browser knows").waitFor();
  assert.equal(await tab.getByLabel("Valid code").count(), 0);
  await shot("5-known-browser");
  await tab.locator("form.unlock").getByRole("button", { name: `Open ${name}` }).click(); // The wallet from signing in signs again.
  await tab.getByRole("button", { name: /Your invoice/ }).waitFor();
  pass("signing in again on the same browser, the wallet alone opens the agent");

  await tab.getByRole("button", { name: "Sign out and forget this browser" }).click();
  await tab.getByRole("button", { name: "Sign in with wallet" }).click();
  await tab.getByRole("dialog").getByRole("button", { name: /Test Wallet/ }).click();
  await tab.getByLabel("Valid code").fill("aaaaa-bbbbb-ccccc-ddddd-eeeee-fffff");
  await shot("5-unlock");
  await tab.locator("form.unlock").getByRole("button", { name: `Open ${name}` }).click();
  await tab.getByText(/don’t open/).waitFor();
  await tab.getByLabel("Valid code").fill(code);
  await tab.locator("form.unlock").getByRole("button", { name: `Open ${name}` }).click();
  await tab.getByRole("button", { name: /Your invoice/ }).waitFor();
  await shot("6-reopened");
  pass("on a forgotten browser, a wrong code opens nothing and the right one opens the email");

  // 8. Disconnecting Valid in the wallet signs out and forgets this browser: signing in again, the agent asks for
  // the Valid code once more.
  await tab.evaluate(() => window.testDisconnect());
  await tab.getByText("You disconnected Valid in your wallet").waitFor();
  assert.equal(new URL(tab.url()).pathname, "/start/");
  await tab.getByRole("button", { name: "Sign in with wallet" }).click();
  await tab.getByRole("dialog").getByRole("button", { name: /Test Wallet/ }).click();
  await tab.getByRole("heading", { name: "Your agents" }).waitFor();
  await tab.getByLabel("Valid code").waitFor();
  pass("disconnecting the wallet signs out, and opening the agent again needs the Valid code");

  // 9. Opened with the code, this browser keeps the code too, and the wallet shows it again. Then the owner lets the
  // agent go: the name has to be typed, and afterwards the wallet has the place back for a new agent.
  await tab.getByLabel("Valid code").fill(code);
  await tab.locator("form.unlock").getByRole("button", { name: `Open ${name}` }).click();
  await tab.getByRole("button", { name: /Your invoice/ }).waitFor();
  await tab.getByRole("button", { name: "Show Valid code" }).click();
  await tab.locator(".care .secret").waitFor();
  assert.equal((await tab.locator(".care .secret").innerText()).trim(), code);
  await shot("7-code-shown");
  await tab.getByRole("button", { name: "Hide the code" }).click();
  pass("a browser that opened the agent with the code shows that code again after a wallet signature");

  await tab.getByRole("button", { name: `Let go of ${name}` }).click();
  const letGo = tab.locator("form.let-go").getByRole("button", { name: `Let go of ${name}` });
  assert.equal(await letGo.isDisabled(), true);
  await tab.getByLabel(`Type ${name} to confirm`).fill(name);
  await shot("8-let-go");
  await letGo.click();
  await tab.getByText(`${name} was let go.`).waitFor();
  await tab.getByText("No agents on this wallet yet.").waitFor();
  await tab.getByRole("button", { name: "+ Add an agent" }).waitFor();
  await shot("9-let-go-done");
  pass("letting the agent go needs the name typed and a wallet signature, and frees the place for a new agent");

  // The wrong Valid code above is refused by the server on purpose, and the browser notes that refusal once.
  const refused = errors.filter((e) => /status of 401/.test(e));
  assert.equal(refused.length, 1);
  assert.deepEqual(errors.filter((e) => !refused.includes(e)), []);
  pass("no errors in the page");
} catch (error) {
  await shot("failed").catch(() => {});
  console.error(errors);
  throw error;
} finally {
  await chrome.close();
}
