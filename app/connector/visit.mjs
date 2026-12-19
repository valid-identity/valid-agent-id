// One website that the AI can read and work in.
//
// The AI is not trusted: text on a page may talk it into something. So it can only press and
// fill what is on the page, it cannot leave the site, and from its first step on, whatever
// the page sends that could change something waits until the user has allowed it.
// A site where it opens a new account ("fresh") is not trusted either. A page can pass on what
// is typed without submitting anything, so there the user sees every text before it is typed.
//
// Known limit: a site that changes things on a plain GET request. Only the words on the link
// or button can give that away.
import { readFile, stat } from "node:fs/promises";
import { openAttachment } from "./attachment.mjs";
import { SafeError, typeInto } from "./browser.mjs";
import { guardContext } from "./guard.mjs";
import { hideSecrets } from "./hide.mjs";
import known from "./known-hosts.json" with { type: "json" };
import { aboutTerms, agrees, PAYS, RISKY, RISKY_LINK } from "./words.mjs";

const ACT_MS = 10_000;
const SAVE_MS = 900; // Pages that save while you type wait about this long first.
const SETTLE_MS = 3_000;
const REPLY_MS = 5_000; // How long the site gets to answer before the AI reads the page.
const CALM_MS = 300;
const IDLE_MS = 30 * 60_000;
const MAX_TEXT = 30_000;
const MAX_LABEL = 200;
const LOOK_MS = 5_000; // For a look into the page. A page that hangs must not hang the connector.
const FILE_MS = 30_000;
const MAX_QUESTIONS = 4; // For one step of the AI. A page that asks more than this is refused.
const MAX_PAGES = 5;
const MAX_FILE_BYTES = 10 * 1024 * 1024;
const REF = /^(?:f\d+)?e\d+$/;
const SECRET = 'input[type="password"], input[autocomplete*="password"], input[name*="passw" i], input[id*="passw" i]';
const USER_ONLY = 'input[type="file"], input[autocomplete^="cc-"], input[name*="cardnumber" i], input[name*="cvc" i], input[name*="cvv" i]';

const on = (list) => (url) => list.some((entry) => {
  const [host, ...path] = entry.split("/");
  return (url.hostname === host || url.hostname.endsWith(`.${host}`)) && url.pathname.startsWith(`/${path.join("/")}`);
});
// These only count visitors. Asking the user about each of them would teach them to click Allow.
const isTracker = on(known.trackers);
const isPuzzle = on(known.puzzles);
const HEARTBEAT = /^\s*$|^\W*(?:(?:type|event|op|action)\W+)?(?:ping|pong|heartbeat)\W*$/i;
const SOCKET_IO = /[?&]EIO=\d/; // Its heartbeats are a bare 2 or 3.

// GraphQL apps read with POST too. Only a plain GraphQL query counts as reading.
function readsGraphql(request, url) {
  if (!/graphql/i.test(url.pathname)) return false;
  try {
    const list = [request.postDataJSON()].flat();
    return list.length > 0 && list.every((q) => /^\s*(query\b|\{|fragment\b)/.test(q?.query) && !/\b(mutation|subscription)\b/.test(q.query));
  } catch {
    return false;
  }
}

async function within(ms, task) {
  let timer;
  const late = new Promise((_, reject) => { timer = setTimeout(() => reject(new SafeError("The page does not respond. Try again, or close the site")), ms); });
  try { return await Promise.race([task, late]); } finally { clearTimeout(timer); }
}

// What a request is, apart from the time in it and ids made on the spot. So what a page sends by itself is known again.
const DAY = 24 * 60 * 60_000;
const isNow = (digits) => { const n = Number(digits); return [n, n * 1000].some((time) => Math.abs(time - Date.now()) < DAY); };
const trace = (...parts) => parts.join(" ").replace(/\b[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}\b/gi, "#").replace(/\d{10,16}/g, (digits) => (isNow(digits) ? "#" : digits));
const CHANGING = /trace|request-id|correlation|csrf|xsrf/;
const ownHeaders = (headers) => Object.entries(headers).filter(([name]) => /^(x-|next-|hx-|turbo-|soapaction|rsc)/.test(name) && !CHANGING.test(name)).map(([name, value]) => `${name}:${value}`).sort().join("\n");
const overrides = (headers) => ["x-http-method-override", "x-http-method", "x-method-override"].some((name) => headers[name]);

// Runs inside the page. Says what a click on this item would really hit.
function inspect(element, { SECRET, USER_ONLY }) {
  const RADIO = 'input[type="radio"], [role="radio"], [role="menuitemradio"]';
  const TICK = `input[type="checkbox"], [role="checkbox"], [role="switch"], [role="menuitemcheckbox"], ${RADIO}`;
  const CONTROLS = 'input:not([type="hidden"]):not([aria-hidden="true"]), button, select, textarea, [role="checkbox"], [role="switch"], [role="radio"]';
  const oneChoice = (a, b) => a === b || b.contains(a) || (a.matches(RADIO) && b.matches(RADIO) && a.name === b.name);
  // The label without the choices of a list inside it.
  const words = (label) => [...(label?.querySelectorAll("select") ?? [])].reduce((text, list) => text.replace(list.innerText, " "), label?.innerText ?? "");
  const named = (e) => (e.getAttribute("aria-labelledby") ?? "").split(/\s+/).map((id) => (id && document.getElementById(id)?.innerText) || "").join(" ").trim();
  const root = element.getRootNode();
  const hits = [...element.getClientRects(), element.getBoundingClientRect()].map((r) => root.elementFromPoint?.(r.x + r.width / 2, r.y + r.height / 2)).filter(Boolean);
  const direct = [element, ...hits].flatMap((e) => [e.closest(TICK), e.closest("label")?.control]).filter((e) => e?.matches(TICK));
  const inner = [...element.querySelectorAll(TICK)];
  const ticks = new Set([...direct, ...(inner.length === 1 ? inner : [])]);
  // Everything written next to a box, up to the next thing that can be pressed or filled.
  const around = (tick) => {
    let area = tick;
    while (area.parentElement && area.parentElement !== document.body && [...area.parentElement.querySelectorAll(CONTROLS)].every((e) => oneChoice(e, tick))) area = area.parentElement;
    const group = tick.closest('fieldset, [role="radiogroup"], [role="group"]');
    const title = group && [group.querySelector("legend")?.innerText, group.getAttribute("aria-label"), named(group)].filter(Boolean).join(" ");
    return [title, words(tick.closest("label") ?? tick.labels?.[0]), tick.getAttribute("aria-label"), named(tick), area.innerText].filter(Boolean).join(" ");
  };
  const isButton = element.matches('input[type="submit"], input[type="button"], input[type="reset"]');
  const isField = element.matches("input, select, textarea") && !isButton;
  const name = words(element.closest("label") ?? element.labels?.[0]) || named(element) || element.getAttribute("aria-label") || (isField ? "" : element.innerText) || (isButton ? element.value : "")
    || element.getAttribute("placeholder") || element.title || element.getAttribute("name") || (isField ? "a field without a name" : element.tagName.toLowerCase());
  return {
    name: name.trim().replace(/\s+/g, " "),
    link: Boolean(element.closest("a[href]")),
    list: element.tagName === "SELECT",
    frame: [element, ...hits].some((e) => /^(I?FRAME|OBJECT|EMBED)$/.test(e.tagName)),
    secret: element.matches(SECRET) || Boolean(window.__secretFields?.has(element)),
    userOnly: element.matches(USER_ONLY),
    maxLength: element.maxLength ?? -1,
    question: element.tagName === "SELECT" ? around(element).trim() : "",
    dialog: (element.closest('dialog, [role="dialog"], [role="alertdialog"], [aria-modal="true"]')?.innerText ?? "").slice(0, 20_000),
    ticks: [...ticks].map((tick) => ({ text: around(tick).trim(), direct: direct.includes(tick) })),
  };
}

// "login" is the account in use. For a fresh one, "newLogin" makes and stores its password.
export function createVisit({ context, login, address = login.url, newLogin, job = () => ({}), confirm, onEnd }) {
  const home = new URL(address);
  const fresh = Boolean(newLogin);
  const hosts = new Set([home.host]);
  const secrets = new Set();
  const usual = new Set(); // What the page sends by itself, seen before the AI did anything.
  const waiting = new Map(); // What the page asked for and has not received yet, with the time.
  // What the AI did since the user last said yes. It stays listed after a no, because a page can remember it.
  let typed = [];
  let pressed = new Set();
  let pages = [];
  const step = (label, more) => ({ label, began: Date.now(), answers: new Map(), questions: 0, ...more });
  const quiet = () => step("this page", { quiet: true }); // After a no: nothing goes out and nothing is asked until the next step.
  const opening = step("this page");
  let action; // The last step of the AI. It stays responsible for what the page sends until the next one.
  let blocked;
  let allowedOnce;
  let started = false;
  let queue = Promise.resolve();

  const inside = (address) => {
    const url = URL.parse(address);
    return Boolean(url) && url.protocol === home.protocol && [...hosts].some((h) => url.host === h || url.host.endsWith(`.${h.replace(/^www\./, "")}`) || url.host === h.replace(/^www\./, ""));
  };
  const page = () => pages.at(-1);
  const end = () => { clearTimeout(idle); context.close().catch(() => {}); onEnd(); };
  let idle;
  const stayOpen = () => { clearTimeout(idle); idle = setTimeout(end, IDLE_MS).unref(); };

  function ask(current, { detail, to } = {}) {
    if (current.quiet || current.refused) return Promise.resolve(false);
    if (job().readsOnly) { current.refused = true; return Promise.resolve(false); } // Nothing to ask: it may not do this at all.
    if ((current.questions += 1) > MAX_QUESTIONS) { current.refused = true; return Promise.resolve(false); }
    current.answer = confirm({
      site: to ?? (URL.parse(page()?.url() ?? "")?.host || login.site), label: current.label, detail, typed: [...typed], joins: fresh && !current.typing, elsewhere: Boolean(to), fresh,
      pressed: [...pressed].filter((label) => label !== current.label),
    }).then((yes) => {
      if (yes) { typed = []; pressed = new Set(); } else current.refused = true;
      return Boolean(yes);
    });
    return current.answer;
  }
  // One question per step and place it sends to. A question the site itself asks is always new.
  const permit = (current, to = "") => {
    if (!current.answers.has(to)) current.answers.set(to, ask(current, { to: to || undefined }));
    return current.answers.get(to);
  };

  context.on("request", (request) => { if (!["eventsource", "ping", "media"].includes(request.resourceType())) waiting.set(request, Date.now()); });
  for (const name of ["requestfinished", "requestfailed"]) context.on(name, (request) => waiting.delete(request));

  context.on("page", (opened) => {
    if (pages.length >= MAX_PAGES) { opened.close().catch(() => {}); return; }
    pages.push(opened);
    opened.on("close", () => { pages = pages.filter((p) => p !== opened); if (started && !pages.length) end(); });
    opened.on("download", (file) => { if (action) action.file = file; });
    opened.on("dialog", async (dialog) => {
      const current = action ?? opening;
      const answer = dialog.type() !== "confirm" || ask(current, { detail: dialog.message() });
      // The user just said yes to this very step, so what it then sends to this site needs no second window.
      if (dialog.type() === "confirm" && !current.answers.has("")) current.answers.set("", answer);
      const yes = await answer;
      await (yes && dialog.type() !== "prompt" ? dialog.accept() : dialog.dismiss()).catch(() => {});
    });
  });

  const isTop = (request) => { try { return !request.frame().parentFrame(); } catch { return true; } };
  // Sent by another site inside this page. The AI cannot press anything there.
  const byOther = (request) => {
    const origin = request.headers().origin;
    return !request.isNavigationRequest() && /^https?:/.test(origin ?? "") && !inside(origin);
  };

  async function check(route) {
    const request = route.request();
    const url = new URL(request.url());
    if (started && request.isNavigationRequest() && isTop(request) && !inside(url.href) && url.host !== allowedOnce) { blocked = url.host; return route.abort("aborted"); }
    const headers = request.headers();
    const reads = (["GET", "HEAD", "OPTIONS"].includes(request.method()) && !overrides(headers)) || readsGraphql(request, url);
    const own = inside(url.href);
    // A puzzle has to work while the user solves it. Any other site gets nothing without a yes, because this page can tell its frames what to do.
    if (reads || (!own && isPuzzle(url) && byOther(request))) return route.continue();
    const body = request.postDataBuffer();
    const same = trace(request.method(), url.href, ownHeaders(headers), body ? body.toString("latin1") : "");
    if (!action) { usual.add(same); return route.continue(); }
    if (usual.has(same)) return route.continue();
    // Pages never hear back from these, so dropping them breaks nothing.
    const ping = request.resourceType() === "ping";
    if (ping || (!own && isTracker(url))) {
      if (ping && own) action.dropped = true;
      return route.fulfill({ status: 204, headers: { "access-control-allow-origin": headers.origin ?? "*", "access-control-allow-credentials": "true" } });
    }
    return (await permit(action, own ? "" : url.host)) ? route.continue() : route.abort("aborted");
  }

  async function checkMessage(message, address) {
    const text = typeof message === "string" ? message : `bytes ${Buffer.from(message).toString("hex")}`;
    const same = trace("socket", address, text);
    if (!action) usual.add(same);
    return !action || usual.has(same) || HEARTBEAT.test(text) || (SOCKET_IO.test(address) && /^[23]$/.test(text))
      || permit(action, inside(address.replace(/^ws/, "http")) ? "" : new URL(address).host);
  }

  // Before the first page. Takes away the ways to send that cannot be held.
  async function prepare() {
    await context.route("**/*", (route) => check(route).catch(() => {}));
    await guardContext(context); // After the route above, because the last one added goes first.
    // A password is noted the moment it is used, so it stays hidden if the next page shows it.
    await context.exposeBinding("__noteSecret", (_, value) => { if (typeof value === "string" && value) secrets.add(value.slice(0, 1000)); });
    await context.addInitScript((SECRET) => {
      const note = () => { for (const field of document.querySelectorAll(SECRET)) if (field.value) window.__noteSecret(field.value); };
      for (const event of ["change", "submit", "click", "focusout"]) addEventListener(event, note, true);
      addEventListener("keydown", ({ key }) => { if (key === "Enter") note(); }, true);
    }, SECRET);
    await context.routeWebSocket(/.*/, (socket) => {
      const server = socket.connectToServer();
      let line = Promise.resolve();
      socket.onMessage((message) => { line = line.then(async () => { if (await checkMessage(message, socket.url())) server.send(message); }).catch(() => {}); });
    });
  }

  // Called once the sign-in is done, or the sign-up page is open.
  async function start(main = page()) {
    // A window that the site opened meanwhile was never approved, so it goes.
    await Promise.all(pages.filter((open) => open !== main).map((open) => open.close().catch(() => {})));
    if (!page()) throw new SafeError("The window is closed");
    const { host } = new URL(page().url());
    if (fresh && !inside(page().url())) throw new SafeError(`That address leads to another site, ${host}. If the user wants an account there, use that address`);
    hosts.add(host); // Where the user's own site took them after the sign-in counts as that site.
    started = true;
    stayOpen();
  }

  // Remembers what is in every password field, also after the page shows it as plain text.
  async function noteSecrets() {
    for (const open of pages) {
      for (const frame of open.frames()) {
        const values = await within(LOOK_MS, frame.locator("input").evaluateAll((all, SECRET) => {
          const known = (window.__secretFields ??= new WeakSet());
          return all.filter((e) => { if (e.matches(SECRET)) known.add(e); return known.has(e); }).map((e) => e.value);
        }, SECRET)).catch((error) => { if (error instanceof SafeError) throw error; return []; });
        for (const value of values) if (value) secrets.add(value);
      }
    }
  }
  const hide = (text) => hideSecrets(text, [login.password, ...secrets].filter(Boolean).flatMap((password) => [password, `${login.username}:${password}`]), [login.twoFactorKey, ...(login.codes ?? [])].filter(Boolean));

  async function read(begin = 0) {
    const url = new URL(page().url());
    if (!inside(url.href)) throw new SafeError(`The window is now on ${hide(url.host) || "another page"}, outside ${login.site}. The user can continue there, or you can go back`);
    const snapshot = await page().ariaSnapshot({ mode: "ai", timeout: ACT_MS });
    const title = await within(LOOK_MS, page().title());
    await noteSecrets();
    const text = hide(snapshot);
    const stop = begin + MAX_TEXT;
    return { address: hide(url.origin + url.pathname), title: hide(title), page: text.slice(begin, stop), ...(text.length > stop ? { nextStart: stop } : {}) };
  }

  // Until the site has answered everything this action asked for, and the user every question.
  async function settle(current) {
    await page().waitForTimeout(SAVE_MS);
    let seen;
    do {
      seen = current.answer;
      await seen;
      const limit = Date.now() + REPLY_MS;
      let calm = 0;
      while (calm < CALM_MS && Date.now() < limit && seen === current.answer) {
        await page().waitForTimeout(100);
        calm = [...waiting.values()].some((time) => time >= current.began) ? 0 : calm + 100;
      }
    } while (seen !== current.answer);
    await page().waitForLoadState("domcontentloaded", { timeout: SETTLE_MS }).catch(() => {});
  }

  async function openFile(file) {
    const path = await within(FILE_MS, file.path()).catch(async (error) => { file.cancel().catch(() => {}); throw error instanceof SafeError ? new SafeError("The download takes too long") : error; });
    if ((await stat(path)).size > MAX_FILE_BYTES) throw new SafeError("That file is too large to open");
    const opened = await openAttachment({ content: await readFile(path) }, { clean: hide });
    return { filename: hide(file.suggestedFilename()), ...opened };
  }

  // Starts the page afresh, so it cannot quietly send the same thing later. Going to the same address is
  // not enough: with a "#" in it the page would just stay.
  async function refuse(current) {
    action = quiet();
    await page().goto("about:blank", { timeout: ACT_MS }).catch(() => {});
    await page().goto(current.before, { waitUntil: "domcontentloaded", timeout: ACT_MS }).catch(() => {});
    throw new SafeError(job().readsOnly ? "You are only to read here, and this would send something to the site. Your owner can do it, or change your role" : "The user did not allow this step");
  }

  async function act(label, { asks = false, typing = false } = {}, task) {
    const current = step(label, { typing, before: page().url() });
    action = current;
    blocked = undefined;
    if (asks && !(await permit(current))) return refuse(current);
    // While a question is open the page stands still, so running out of time is normal then.
    await task().catch((error) => { if (!current.questions) throw error; });
    await settle(current);
    if (current.refused) return refuse(current);
    const notes = [];
    if (pages.length > 1 && /^(about|blob):/.test(page().url())) {
      await page().close();
      notes.push("The site opened a window that cannot be read. It was closed");
    }
    if (blocked) throw new SafeError(`That leads to ${hide(blocked)}, outside ${login.site}. You can only work on this site`);
    if (current.file) return { opened: await openFile(current.file) };
    const result = await read();
    if (current.dropped) notes.push("Something the page wanted to save in the background was not sent");
    return { ...result, ...(notes.length ? { note: notes.join(". ") } : {}) };
  }

  async function find(ref) {
    const gone = () => { throw new SafeError("That item is not on the page any more. Read the page again"); };
    if (!REF.test(ref) || !inside(page().url())) return gone();
    const locator = page().getByRef(ref);
    const handle = await locator.elementHandle({ timeout: 2_000 }).catch(gone);
    const frame = await handle.ownerFrame();
    await handle.scrollIntoViewIfNeeded({ timeout: 2_000 }).catch(() => {});
    const about = await within(LOOK_MS, handle.evaluate(inspect, { SECRET, USER_ONLY }));
    // A frame without an address of its own belongs to the page around it.
    let owner = frame;
    while (owner?.parentFrame() && /^about:/.test(owner.url())) owner = owner.parentFrame();
    if (about.frame || (owner?.parentFrame() && !inside(owner.url()))) throw new SafeError("That part of the page belongs to another site. The user has to do it");
    const label = about.name.length > MAX_LABEL ? `${about.name.slice(0, MAX_LABEL)}…` : about.name;
    return { locator, handle, ...about, label };
  }

  // One thing at a time, in the order asked.
  const inTurn = (task) => (...input) => {
    const result = queue.then(async () => {
      // A page that saves by itself may ask after the last step was already reported.
      await action?.answer;
      if (action?.refused && page()) await refuse(action);
      if (!page()) throw new SafeError("The window is closed. Sign in again");
      stayOpen();
      await noteSecrets();
      return task(...input);
    });
    queue = result.catch(() => {});
    return result.catch((error) => { throw error instanceof SafeError ? error : new SafeError("The page did not respond as expected. Read the page again"); });
  };

  return {
    prepare,
    start,
    end,
    read: inTurn(read),
    click: inTurn(async (ref) => {
      const { locator, label, name, link, ticks, dialog } = await find(ref);
      if (agrees(name, dialog) || ticks.some(({ text, direct }) => aboutTerms(text) || (direct && !text))) throw new SafeError("Agreeing to terms is for the user. Ask them to do it in the open window, then read the page again");
      if (job().neverPays && PAYS.test(name)) throw new SafeError("Ordering and paying is for your owner. Tell them the cart is ready in the open window");
      pressed.add(label);
      return act(label, { asks: !ticks.length && (RISKY.test(name) || (link && RISKY_LINK.test(name))) }, () => locator.click({ timeout: ACT_MS, noWaitAfter: true }));
    }),
    fill: inTurn(async (fields, submit) => {
      if (new Set(fields.map(({ ref }) => ref)).size < fields.length) throw new SafeError("Fill in each field only once");
      const items = [];
      for (const { ref, text } of fields) items.push({ ...(await find(ref)), text });
      if (items.some((item) => item.userOnly || item.secret)) throw new SafeError("Passwords, card details and files are for the user to enter, in the window that is open");
      if (items.some(({ question }) => aboutTerms(question))) throw new SafeError("Agreeing to terms is for the user. Ask them to do it in the open window, then read the page again");
      typed.push(...items.map(({ label, text }) => [label, text]));
      return act(items.map((item) => item.label).join(", "), { asks: fresh, typing: true }, async () => {
        for (const { locator, text, list } of items) {
          if (list) await locator.selectOption({ label: text }, { timeout: ACT_MS, noWaitAfter: true });
          else await locator.fill(text, { timeout: ACT_MS });
        }
        if (submit) await items.at(-1).locator.press("Enter", { timeout: ACT_MS, noWaitAfter: true });
      });
    }),
    // The password is stored before it is typed, so an account can never end up without one.
    fillPassword: inTurn(async (refs) => {
      if (!fresh) throw new SafeError("This is only for opening a new account. The user enters other passwords themselves");
      const items = [];
      for (const ref of refs) items.push(await find(ref));
      if (items.some((item) => !item.secret)) throw new SafeError("That is not a password field");
      const limits = items.map((item) => item.maxLength).filter((n) => n > 0);
      login.password ??= await newLogin(Math.min(...limits));
      if (limits.some((n) => n < login.password.length)) throw new SafeError("This field is too short for the new password");
      return act(items[0].label, { typing: true }, async () => {
        for (const { handle } of items) await typeInto(handle, login.password, new URL(page().url()).origin);
      });
    }),
    // Opens a link from an email. It may pass through a mail service first, but has to end on this site.
    // Allowing the link does not allow what the page behind it wants to send.
    openLink: inTurn(async (url, allowed) => {
      if (!(await allowed())) throw new SafeError("The user did not allow this link");
      const current = step("a link from an email", { before: page().url() });
      action = current;
      blocked = undefined;
      allowedOnce = new URL(url).host;
      try {
        await page().goto(url, { waitUntil: "domcontentloaded", timeout: ACT_MS }).catch(() => {});
        await settle(current);
      } finally {
        allowedOnce = undefined;
      }
      if (current.refused) return refuse(current);
      if (blocked || !inside(page().url())) {
        const where = blocked ?? new URL(page().url()).host;
        await page().goto(current.before, { waitUntil: "domcontentloaded", timeout: ACT_MS }).catch(() => {});
        throw new SafeError(`That link leads to ${where}, outside ${login.site}`);
      }
      return read();
    }),
    goBack: inTurn(() => act("Go back", {}, async () => {
      if (pages.length > 1) await page().close();
      else {
        const back = () => page().goBack({ waitUntil: "domcontentloaded", timeout: ACT_MS });
        await back();
        // Every "no" left an empty page and a copy of the same page behind.
        while (page().url() === "about:blank" && (await back())) await back();
      }
    })),
  };
}
