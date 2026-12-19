import { chromium } from "playwright-core";
import { getDomain } from "tldts";
import { jobOf } from "./jobs.mjs";
import { totp } from "./totp.mjs";
import { DAILY, describe, entryOf } from "./trusted.mjs";
import { createVisit } from "./visit.mjs";

const ANSWER_MS = 2 * 60_000;
const PHONE_MS = 10 * 60_000; // A question that also went to the phone waits as long as the phone may answer.
const PAGE_MS = 15_000;
const FIELDS = {
  username: 'input[autocomplete~="username"], input[type="email"], input[name*="user" i], input[name*="email" i], input[name*="login" i]',
  password: 'input[type="password"]',
  code: 'input[autocomplete="one-time-code"], input[name*="otp" i], input[name*="2fa" i]',
};

// The only errors whose text may reach the AI. Anything else could quote page or form content.
export class SafeError extends Error {}

// Who a web address belongs to. On shared hosting every customer counts as their own.
export const owner = (address) => { const { hostname, host } = new URL(address); return getDomain(hostname, { allowPrivateDomains: true }) ?? host; };

// Characters that take no space on screen can carry a message the user would never see, so say they are there.
const UNSEEN = /(?:[\p{Cf}\p{Cs}\p{Co}\u115f\u1160\u2800\u3164\uffa0\u{e0100}-\u{e01ef}]|[\ufe00-\ufe0e]|(?!\s)\p{Cc}|(?!\ufe0f)\p{DI}|\ufe0f(?=\ufe0f))+/gu;
const escape = (text) => String(text).replace(UNSEEN, (found) => ` [invisible characters: ${[...found].length}] `).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const short = (text, length = 150) => (text.length > length ? `${text.slice(0, length)}…` : text);
// The question as plain text, for the phone. The phone shows text only, never this page.
const plainOf = (html) => html.replace(/<(?:p|dt|li|label)\b[^>]*>/g, "\n").replace(/<[^>]+>/g, " ").replace(/&#(\d+);/g, (_, code) => String.fromCharCode(Number(code)))
  .replace(/[ \t]+/g, " ").replace(/ *\n[\s]*/g, "\n").trim();
const place = (address) => `<p class="place">${escape(address)}</p>`;
const promptPage = (title, body, yes) => `<!doctype html><html lang="en-US"><title>${escape(title)}</title>
<style>
  body { font: 16px/1.5 system-ui, sans-serif; max-width: 26rem; margin: 4rem auto; padding: 0 1rem; color: #1c1c1a; background: #fff }
  h1 { font-size: 1.375rem; line-height: 1.3 } label { display: block; margin: 1rem 0 }
  input { display: block; box-sizing: border-box; width: 100%; margin-top: .25rem; padding: .625rem; font: inherit; border: 1px solid #767670; border-radius: 6px }
  button { font: inherit; padding: .625rem 1.25rem; margin: 1rem .5rem 0 0; border: 1px solid #1c1c1a; border-radius: 6px; background: #fff; color: #1c1c1a }
  button[type=submit] { background: #1c1c1a; color: #fff } :focus-visible { outline: 3px solid #2f6fde; outline-offset: 2px }
  .trust { display: flex; gap: .625rem; align-items: flex-start; padding-top: 1rem; border-top: 1px solid #d8d8d2 } .trust input { width: auto; margin: .3rem 0 0; flex: none }
  dt { color: #5c5c57 } dd { margin: 0 0 .75rem; white-space: pre-wrap; overflow-wrap: anywhere } .long { overflow-wrap: anywhere } .place { font-weight: 600; overflow-wrap: anywhere }
</style>
<h1>${escape(title)}</h1><form>${body}<button type="submit">${escape(yes)}</button><button type="button" id="no">Cancel</button></form>
<script>
  const form = document.querySelector("form");
  form.onsubmit = (event) => { event.preventDefault(); answer(Object.fromEntries(new FormData(form))); };
  document.querySelector("#no").onclick = () => answer(null);
</script></html>`;

// Opens its own Chrome window. The AI can only reach the signed-in page, and only through the
// visit. It cannot see or press anything in the question windows.
// "job" gives the agent's job at that moment. "onPrompt" and "onOpen" let the local tests play the part of the user.
// "onWaiting" hears +1 when a question window opens and -1 when it is answered or closed.
// "trust" is the owner's list of steps that need no window: check(step) says yes and counts it, add(step) puts one on it.
// "phone" sends a yes-or-no question to the owner's phone too: phone(title, text) gives { answer, stop }.
export function createBrowser({ headless = false, name = "Your agent", job: jobId = () => undefined, onPrompt, onOpen, onWaiting, trust, phone } = {}) {
  const job = () => jobOf(jobId());
  let starting;
  let visit;
  const start = async () => {
    if (!(starting && (await starting.catch(() => null))?.isConnected())) starting = chromium.launch({ channel: "chrome", headless, handleSIGTERM: false, handleSIGINT: false, handleSIGHUP: false });
    return starting;
  };

  // Each prompt gets a separate context, so a website can never reach or answer one.
  // "yesOrNo" questions also go to the phone, when the owner paired one. Whichever answers first counts.
  async function ask(title, body, yes, { yesOrNo = false } = {}) {
    onWaiting?.(1);
    let context;
    let away;
    try {
      context = await (await start()).newContext();
      const page = await context.newPage();
      return await new Promise((resolve, reject) => {
        away = yesOrNo && phone ? phone(title, plainOf(body)) : null;
        const timer = setTimeout(() => resolve(null), away ? PHONE_MS : ANSWER_MS);
        page.on("close", () => resolve(null));
        away?.answer.then((said) => { if (!said) return; clearTimeout(timer); resolve(said === "allow" ? { phone: true } : null); });
        page.exposeFunction("answer", (value) => { clearTimeout(timer); resolve(value); })
          .then(() => page.setContent(promptPage(title, body, yes)))
          .then(() => onPrompt?.(page))
          .catch(reject);
      });
    } finally {
      away?.stop();
      onWaiting?.(-1);
      await context?.close().catch(() => {});
    }
  }

  // A step that may be trusted: on the list it goes ahead at once, otherwise the window offers to add it.
  async function askOrTrust(wanted, title, body, yes) {
    const entry = trust && wanted && entryOf(wanted.kind, wanted);
    if (entry && trust.check(entry)) return { trusted: true };
    const answer = await ask(title, entry ? `${body}<label class="trust"><input type="checkbox" name="trust"><span>Don't ask again for ${escape(describe(entry))}. Up to ${DAILY} times a day. You can undo this on your Valid page.</span></label>` : body, yes, { yesOrNo: true });
    if (entry && answer?.trust) trust.add(entry);
    return answer;
  }

  const askForLogin = ({ site, url, username = "" }) => ask(`Save your login for ${site}`, `
    <p>${escape(name)} will use it on this page:</p>${place(url)}
    <p>Type it here, not in the chat. The AI will not see the password or the 2FA key.</p>
    <label>Username or email<input name="username" required maxlength="200" autocomplete="off" value="${escape(username)}"></label>
    <label>Password<input name="password" type="password" required maxlength="1000" autocomplete="off"></label>
    <label>2FA setup key, if the site has one<input name="twoFactorKey" type="password" maxlength="200" autocomplete="off"></label>`, "Save login");

  const askToDelete = ({ site, username }) => ask(`Delete your login for ${site}?`, `
    <p>${escape(name)} wants to delete the saved login <strong>${escape(username)}</strong>. If the password is only saved here, you can lose the account.</p>`, "Delete", { yesOrNo: true });

  const askToDeleteEmails = (emails) => ask(`Delete ${emails.length === 1 ? "this email" : `these ${emails.length} emails`} for good?`, `
    <p>${escape(name)} wants to delete:</p><dl class="long">${emails.map(({ from, subject, to }) => `<dt>${escape(short(to ? `to ${to}` : from))}</dt><dd>${escape(short(subject || "no subject"))}</dd>`).join("")}</dl>`, "Delete", { yesOrNo: true });

  const askToReply = ({ to, subject, text, footer, from, asks }) => askOrTrust({ kind: "sender", address: to }, "Send this reply?", `
    <p>${escape(name)} wrote this reply. It goes out from <strong>${escape(from)}</strong> and can't be taken back.</p>
    <dl><dt>To</dt><dd>${escape(to)}</dd><dt>Subject</dt><dd>${escape(subject)}</dd><dt>Text</dt><dd class="long">${escape(`${text}\n\n${footer}`)}</dd></dl>
    ${!asks || asks.toLowerCase() === to.toLowerCase() ? "" : `<p>The email asks for answers at <strong>${escape(short(asks))}</strong>. Valid only answers the address it came from, so write there yourself if you need to.</p>`}`, "Send");

  // "movedFrom" is the saved sign-in page, when the AI says it is now at another address.
  async function signIn(login, movedFrom) {
    const allowed = await askOrTrust(movedFrom ? null : { kind: "site", site: login.site }, `Sign in to ${login.site}?`, `<p>${escape(name)} wants to sign in as <strong>${escape(login.username)}</strong> on this page:</p>${place(login.url)}
      ${movedFrom ? `<p>This is not the page you saved. Your password goes to the new page, so only allow it if you know that page. The saved one is:</p>${place(movedFrom)}` : ""}
      <p>After that, ${escape(name)} can read this site and move around in it. ${job().readsOnly ? "This role is read only, so nothing can be sent or changed." : "You are asked again before anything is sent or changed."} Close the window to end the visit.</p>`, "Allow");
    if (!allowed) throw new SafeError("The user did not allow this sign-in");
    return openVisit({ login }, (page) => fillLogin(page, login));
  }

  // "login" has no password yet. "newLogin" makes one and stores it, once the form asks for it.
  async function signUp({ address, login, email, newLogin }) {
    const site = new URL(address).host;
    const allowed = await ask(`Open a new account on ${site}?`, `
      <p>${escape(name)} wants to open a new account on this page:</p>${place(address)}
      <p>${escape(name)} signs up${login.username === email ? "" : ` as <strong>${escape(login.username)}</strong>`}, with the email address <strong>${escape(email)}</strong>.</p>
      <p>Later sign-ins happen on this page:</p>${place(login.url)}
      <p>The password is made on this computer and saved with your logins. The AI will not see it.</p>
      <p>You agree to the site's terms and solve any puzzle yourself, in the window that opens. You see everything ${escape(name)} fills in before it is typed.</p>`, "Allow", { yesOrNo: true });
    if (!allowed) throw new SafeError("The user did not allow this");
    return openVisit({ login: { ...login, site }, address, newLogin }, async (page) => {
      await page.goto(address, { waitUntil: "domcontentloaded", timeout: PAGE_MS });
      return "open";
    });
  }

  async function openVisit(options, enter) {
    visit?.end(); // One site at a time.
    // Service workers could send things the visit never sees.
    const context = await (await start()).newContext({ serviceWorkers: "block", acceptDownloads: true });
    const next = createVisit({ ...options, context, job, confirm, onEnd: () => { if (visit === next) visit = undefined; } });
    let page;
    let status;
    try {
      await next.prepare();
      page = await context.newPage();
      status = await enter(page);
      await next.start(page);
    } catch (error) {
      await context.close().catch(() => {}); // Closing the window also removes anything typed into it.
      throw error instanceof SafeError ? error : new SafeError("The page did not respond as expected");
    }
    visit = next;
    await page.bringToFront();
    onOpen?.(page);
    return status;
  }

  const openLink = ({ url, label, from, subject }) => current().openLink(url, () => ask("Open this link from an email?", `
    <p>The email says it is from <strong>${escape(short(from))}</strong>, with the subject <strong>${escape(short(subject))}</strong>. Anyone can write that, so check the address below.</p>
    <p>${label ? `The link says "${escape(label)}" and goes to:` : "It goes to:"}</p>${place(url)}`, "Open", { yesOrNo: true }));

  // Shows what the AI pressed and typed, so the user can judge the step itself.
  // A step can be trusted only on this site, on an account that is not new, and when the site itself asks nothing.
  const confirm = ({ site, label, detail, typed, pressed, joins, elsewhere, fresh }) => askOrTrust(detail || elsewhere || fresh || joins ? null : { kind: "step", site, label }, `Allow this on ${site}?`, `
    <p>${escape(name)} wants to use <strong>${escape(label)}</strong>. This can send or change something on the site.</p>
    ${joins ? "<p>If this opens the account, it also agrees to the terms of the site.</p>" : ""}
    ${detail ? `<p>The site asks: ${escape(detail)}</p>` : ""}
    ${pressed.length ? `<p>Before that, ${escape(name)} also pressed:</p><ul>${pressed.map((name) => `<li>${escape(name)}</li>`).join("")}</ul>` : ""}
    ${typed.length ? `<p>What ${escape(name)} filled in:</p><dl>${typed.map(([name, text]) => `<dt>${escape(name)}</dt><dd>${escape(text)}</dd>`).join("")}</dl>` : ""}`, "Allow");

  const current = () => {
    if (!visit) throw new SafeError("No site is open. Sign in first");
    return visit;
  };

  return {
    readsOnly: () => Boolean(job().readsOnly),
    askForLogin,
    askToDelete,
    askToDeleteEmails,
    askToReply,
    signIn,
    signUp,
    openLink: async (link) => openLink(link),
    fillPassword: async (refs) => current().fillPassword(refs),
    readPage: async (begin) => current().read(begin),
    click: async (ref) => current().click(ref),
    fill: async (fields, submit) => current().fill(fields, submit),
    goBack: async () => current().goBack(),
    closeSite: async () => { current().end(); return { status: "closed" }; },
    close: async () => (await starting?.catch(() => null))?.close(),
  };
}

const OTHER_SITE = "Stopped: this page belongs to, or sends to, a different site than the saved one";
const field = (page, kind) => page.locator(FIELDS[kind]).filter({ visible: true }).first();
const shows = (page, kind) => field(page, kind).isVisible();

// The site check and the typing happen in one step inside the page, so the page cannot
// move to another site in between.
export async function typeInto(input, value, origin) {
  const result = await input.evaluate((element, { value, origin }) => {
    const targets = element.form ? [element.form.getAttribute("action"), ...[...element.form.elements].map((b) => b.getAttribute("formaction"))] : [];
    if (location.origin !== origin || targets.some((t) => t && new URL(t, document.baseURI).origin !== origin)) return "other site";
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(element, value);
    for (const name of ["input", "change"]) element.dispatchEvent(new Event(name, { bubbles: true }));
    return "typed";
  }, { value, origin });
  if (result !== "typed") throw new SafeError(OTHER_SITE);
  return input;
}
const type = async (page, kind, value, origin) => typeInto(await field(page, kind).elementHandle({ timeout: PAGE_MS }), value, origin);

async function submit(page, input, kind) {
  await page.evaluate(() => { window.__beforeSubmit = true; });
  if (await input.evaluate((element) => Boolean(element.form))) await input.evaluate((element) => element.form.requestSubmit());
  else await input.press("Enter");
  const deadline = Date.now() + PAGE_MS;
  while (Date.now() < deadline) {
    const changed = await page.evaluate(() => !window.__beforeSubmit && document.readyState !== "loading").catch(() => false);
    if (changed || !(await shows(page, kind).catch(() => true))) return;
    await page.waitForTimeout(100);
  }
}

// The last check before the password leaves: a form that was changed at the last moment, or a site
// that passes it on with a redirect. What a page sends with its own code is left alone, because many
// sites have their sign-in done by a service on another address.
async function guardPassword(page, url) {
  const line = await page.context().newCDPSession(page);
  const guard = { leaked: false, stop: () => line.detach().catch(() => {}) };
  line.on("Fetch.requestPaused", ({ requestId, redirectedRequestId, resourceType, request }) => {
    const passesOn = !["GET", "HEAD"].includes(request.method) && (redirectedRequestId || resourceType === "Document") && owner(request.url) !== owner(url);
    if (passesOn) guard.leaked = true;
    line.send(...(passesOn ? ["Fetch.failRequest", { requestId, errorReason: "BlockedByClient" }] : ["Fetch.continueRequest", { requestId }])).catch(() => {});
  });
  await line.send("Fetch.enable", { patterns: [{ urlPattern: "*", requestStage: "Request" }] });
  return guard;
}

async function fillLogin(page, login) {
  const guard = await guardPassword(page, login.url);
  try {
    const status = await enterLogin(page, login).catch((error) => { if (!guard.leaked) throw error; });
    if (guard.leaked) throw new SafeError(OTHER_SITE);
    return status;
  } finally {
    await guard.stop();
  }
}

const CODE_MARGIN = 5; // Seconds
async function enterLogin(page, login) {
  const { url, username, password, twoFactorKey } = login;
  const { origin } = new URL(url);
  await page.goto(url, { waitUntil: "domcontentloaded", timeout: PAGE_MS });
  await page.locator(`${FIELDS.username}, ${FIELDS.password}`).filter({ visible: true }).first().waitFor({ timeout: PAGE_MS });
  if (await shows(page, "username")) {
    const input = await type(page, "username", username, origin);
    if (!(await shows(page, "password"))) await submit(page, input, "username");
  }
  const path = () => new URL(page.url()).pathname;
  let before = path();
  await submit(page, await type(page, "password", password, origin), "password");
  if (await shows(page, "code")) {
    if (!twoFactorKey) return "needs a code"; // Often one that the site sends by email, which the AI can read.
    before = path();
    // A code that changes while it is on its way is refused by strict sites, so then the next one is used.
    const { secondsLeft } = totp(twoFactorKey);
    if (secondsLeft <= CODE_MARGIN) await page.waitForTimeout(secondsLeft * 1000);
    const { code } = totp(twoFactorKey);
    login.codes = [...(login.codes ?? []), code];
    await submit(page, await type(page, "code", code, origin), "code");
  }
  // An account page may have a "new password" field, so a password field alone is not a failed login.
  const loginAgain = (await shows(page, "password")) && (path() === before || (await shows(page, "username")));
  if (loginAgain || (await shows(page, "code"))) throw new SafeError("The site did not accept this login");
  return "signed in";
}
