// The owner's page: set up agents, see what each has and did, change its job, and stop it.
// It runs on the owner's computer, so there is no website to copy and no key leaves the machine.
import { randomBytes } from "node:crypto";
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { fileURLToPath } from "node:url";
import { bytesToHex, claimMessage, keysFromSignature, newRecoveryCode, unlockMessage } from "../src/crypto.mjs";
import { FREE_AGENTS } from "../src/pay.mjs";
import { DOMAIN, SERVER } from "../src/place.mjs";
import { connectFor } from "./connect.mjs";
import { SafeError } from "./browser.mjs";
import { addLogin, deleteEmails, deleteLogin, deleteNote, downloadAttachment, identity, isMine, listEmails, listLogins, MAX_NOTE, ownAddress, readEmail, recall, remember, seal } from "./client.mjs";
import { createDesk, forgetMailbox, listAgents, lockedMailbox, lockMailbox, saveMailbox, unfinishedPayment, unlockMailbox } from "./home.mjs";
import { arrivedToday, today } from "./today.mjs";
import { DAILY } from "./trusted.mjs";
import { AREAS, cleanJob, LEVELS, ROLES, STEPS, SWITCHES } from "./jobs.mjs";

const MAX_BODY = 64 * 1024;
const TYPES = { html: "text/html; charset=utf-8", js: "text/javascript; charset=utf-8", css: "text/css; charset=utf-8", svg: "image/svg+xml", png: "image/png", webp: "image/webp", woff2: "font/woff2" };
const FILES = new Set(["index.html", "app.js", "card.js", "card-face.webp", "agent.js", "style.css", "cloudflare.svg", "icon.png", "logo.png", "fonts/saira.woff2", "fonts/mona.woff2", "fonts/mono.woff2"]);
const HEADERS = {
  // Wallets put their own script into the page from outside, so this does not stop them.
  "content-security-policy": "default-src 'none'; script-src 'self'; style-src 'self'; font-src 'self'; img-src 'self' data:; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
  "x-content-type-options": "nosniff",
  "referrer-policy": "no-referrer",
  "cache-control": "no-store",
};

async function bodyOf(request) {
  const parts = [];
  let size = 0;
  for await (const part of request) {
    if ((size += part.length) > MAX_BODY) throw new SafeError("That is too much text");
    parts.push(part);
  }
  const body = size ? JSON.parse(Buffer.concat(parts).toString("utf8")) : {};
  return body && typeof body === "object" ? body : {};
}
// A site as the saved logins name it (the host, such as github.com), from that or a whole address.
const siteOf = (typed) => { const url = URL.parse(/^https?:\/\//i.test(typed) ? typed : `https://${typed}`); if (!url?.host.includes(".")) throw new SafeError("That is not a website"); return url.host.toLowerCase(); };
const text = (value, name, max = 1000) => { if (typeof value !== "string" || !value.trim() || value.length > max) throw new SafeError(`${name} is missing or too long`); return value.trim(); };

// All agents of this computer, locked until their owner signs. The page and the AI apps share these.
export const allAgents = () => new Map(listAgents().map((address) => [address, lockedMailbox(address)]));

export async function startPage({ mailboxes = allAgents(), onUnlock = () => {}, waitingFor = () => 0 } = {}) {
  // Who signed with their wallet, and which agents that opened for them. The pass below keeps websites out, but a
  // program on this computer could find it. So without a signature the page shows and does nothing for an agent.
  const sessions = new Map();
  const removed = new Map(); // An AI app can still hold on to one of these, and goes on when the owner brings it back.
  let pending; // The keys of an address that is not claimed yet.
  const pass = bytesToHex(randomBytes(32));
  const needed = (agent) => { if (!mailboxes.has(agent)) throw new SafeError("This agent is locked or no longer on this computer. Reload the page"); return mailboxes.get(agent); };
  const jobIn = (job) => { const clean = cleanJob(job); if (!clean) throw new SafeError("Give the role a name of up to 24 letters and numbers"); return clean; };
  // The owner is the one clicking here, so nothing has to be asked again.
  const owner = { askToDelete: async () => true, askToDeleteEmails: async () => true };

  // Opens every agent that this wallet owns here, and adds them to the session.
  function signIn(signature, known) {
    const mine = [...mailboxes.values()].filter((mailbox) => unlockMailbox(mailbox, signature));
    if (!mine.length) throw new SafeError("This wallet doesn't own an agent on this computer. Choose another wallet");
    const session = sessions.has(known) ? known : bytesToHex(randomBytes(32));
    const all = sessions.get(session) ?? new Set();
    for (const mailbox of mine) { all.add(mailbox.address); onUnlock(mailbox); }
    sessions.set(session, all);
    return session;
  }

  function keep(setup, session) {
    saveMailbox(setup);
    mailboxes.set(setup.address, Object.assign(removed.get(setup.address) ?? {}, lockedMailbox(setup.address)));
    pending = undefined;
    return { address: setup.address, session: signIn(setup.signature, session) };
  }

  async function post(path, body) {
    const response = await fetch(SERVER + path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), signal: AbortSignal.timeout(30_000) })
      .catch(() => { throw new SafeError("The Valid server cannot be reached right now"); });
    return { status: response.status, ...(await response.json().catch(() => ({ error: "The server did not answer" }))) };
  }

  // True once the server has counted the last payment, or when there is none.
  async function settlePayment() {
    const tx = unfinishedPayment.read();
    if (!tx) return true;
    const { paid, error, status } = await post("/payments", { tx });
    if (paid || status === 400) unfinishedPayment.done();
    if (error) throw new SafeError(error);
    return paid;
  }

  const about = (mailbox) => { const desk = createDesk(mailbox); return { name: mailbox.name, address: mailbox.address, job: desk.job(), paused: desk.paused(), connectedAt: desk.metAt(), connect: connectFor(mailbox) }; };

  const actions = {
    "GET state": (body, query, agent, session) => {
      const mine = [...mailboxes.values()].filter(({ address }) => sessions.get(session)?.has(address));
      return { domain: DOMAIN, unlock: unlockMessage(DOMAIN), steps: STEPS, roles: ROLES, areas: AREAS, switches: SWITCHES, levels: LEVELS, free: FREE_AGENTS, agents: mine.map(about), locked: mailboxes.size - mine.length };
    },
    "POST unlock": ({ signature }, query, agent, session) => ({ session: signIn(text(signature, "The signature"), session) }),
    "POST lock": () => { sessions.clear(); for (const mailbox of mailboxes.values()) lockMailbox(mailbox); return {}; },

    // The first signature and the recovery code make the keys. Both stay here. With a code, the owner is
    // back on a new computer. Without one it is a new address, with a new code.
    "POST setup/keys": async ({ name, wallet, signature, code, job, publicId = true }, query, agent, session) => {
      const back = typeof code === "string" && code.trim() !== "";
      const used = back ? code.trim() : newRecoveryCode();
      let keys;
      try { keys = keysFromSignature(text(signature, "The signature"), used); } catch { throw new SafeError("This is not a recovery code. It has 30 letters and numbers"); }
      const setup = { server: SERVER, name: text(name, "The name", 30).toLowerCase(), job: jobIn(job), code: used, signature, ...keys };
      setup.address = `${setup.name}@${DOMAIN}`;
      if (mailboxes.has(setup.address)) throw new SafeError(`${setup.address} is already on this computer`);
      if (back) {
        if (await isMine(setup)) return keep(setup, session);
        throw new SafeError("This name, wallet and recovery code do not belong together");
      }
      pending = { ...setup, wallet: text(wallet, "The wallet", 60), issuedAt: Date.now(), publicId: publicId !== false };
      return { claim: claimMessage({ domain: DOMAIN, ...pending }) };
    },
    // Answers with "packs" (and "hold", when $VALID tiers are on) when the free agent of this wallet is used up. Nothing is claimed then.
    "POST setup/claim": async ({ signature }, query, agent, session) => {
      if (!pending) throw new SafeError("Start again with the name");
      const { name, boxKey, authKey, issuedAt, wallet, publicId } = pending;
      await settlePayment();
      const { address, packs, hold, error } = await post("/claim", { name, boxKey, authKey, issuedAt, wallet, publicId, signature: text(signature, "The signature") });
      if (packs) return { packs, ...(hold && { hold }) };
      if (!address) throw Object.assign(new SafeError(error ?? "The server did not answer"), { hold });
      return keep({ ...pending, address }, session);
    },
    "POST setup/paid": async ({ tx }) => {
      if (tx !== undefined) unfinishedPayment.keep(text(tx, "The payment", 66));
      return { paid: await settlePayment() };
    },

    "GET address": (body, query, agent) => ownAddress.read(needed(agent)),
    "POST address/set": ({ address }, query, agent) => ownAddress.set(needed(agent), text(address, "The address", 260)),
    "POST address/check": (body, query, agent) => ownAddress.check(needed(agent)),
    "POST address/remove": (body, query, agent) => ownAddress.remove(needed(agent)),
    "POST address/pay": async (body, query, agent) => { const mailbox = needed(agent); await settlePayment(); return ownAddress.pay(mailbox); },
    "GET identity": (body, query, agent) => identity.read(needed(agent)),
    "GET seal": (body, query, agent) => seal.read(needed(agent)),
    "POST identity/choice": ({ wanted }, query, agent) => identity.choose(needed(agent), wanted === true),
    // "refused" means this transaction can never count. Any other problem passes, so it is asked again later.
    "POST identity": ({ tx }, query, agent) => identity.record(needed(agent), text(tx, "The transaction", 66)).catch((error) => { if (error.status === 400) return { refused: error.message }; throw error; }),

    "GET code": (body, query, agent) => ({ code: needed(agent).code }),

    "GET emails": (body, query, agent) => listEmails(needed(agent), { search: query.get("search") ?? "", sent: query.get("sent") === "1", before: query.get("before") ?? undefined, limit: 50 }),
    "GET email": (body, query, agent) => readEmail(needed(agent), text(query.get("id"), "The email")),
    "GET attachment": (body, query, agent) => downloadAttachment(needed(agent), text(query.get("id"), "The email"), Number(query.get("number"))),
    "POST email/delete": ({ id }, query, agent) => deleteEmails(needed(agent), owner, [text(id, "The email")]),
    "GET logins": (body, query, agent) => listLogins(needed(agent)),
    "POST logins/add": ({ address, username, password, twoFactorKey }, query, agent) =>
      addLogin(needed(agent), { askForLogin: async () => ({ username: text(username, "The username", 200), password: text(password, "The password"), twoFactorKey }) }, { address: text(address, "The address", 500) }),
    "POST logins/delete": ({ id }, query, agent) => deleteLogin(needed(agent), owner, text(id, "The login")),
    "GET notes": (body, query, agent) => recall(needed(agent), { limit: Infinity }),
    "POST notes/add": ({ text: note }, query, agent) => remember(needed(agent), text(note, "The note", MAX_NOTE), "owner"),
    "POST notes/delete": ({ id }, query, agent) => deleteNote(needed(agent), text(id, "The note")),
    "GET activity": (body, query, agent) => createDesk(needed(agent)).activity(),
    "GET trusted": (body, query, agent) => ({ trusted: createDesk(needed(agent)).trusted(), daily: DAILY }),
    // From the page only a site or a sender. A single step is added in the window where it is asked.
    "POST trusted/add": ({ kind, site, address }, query, agent) => {
      const wanted = kind === "site" ? { kind, site: siteOf(text(site, "The site", 500)) } : kind === "sender" ? { kind, address: text(address, "The address", 320) } : null;
      if (!wanted || !createDesk(needed(agent)).trust(wanted)) throw new SafeError(kind === "sender" ? "That is not an email address" : "That is not a website");
      return {};
    },
    "POST trusted/remove": ({ key }, query, agent) => { createDesk(needed(agent)).untrust(text(key, "The entry", 700)); return {}; },
    "GET today": async (body, query, agent) => {
      const mailbox = needed(agent);
      // The server only knows when an email came in, so this count costs it nothing to say. Without it the rest still shows.
      const arrived = await arrivedToday((before) => listEmails(mailbox, { before, limit: 50 })).catch(() => undefined);
      return { ...today(createDesk(mailbox).activity(Infinity)), ...(arrived === undefined ? {} : { arrived }), waiting: waitingFor(mailbox) };
    },
    "POST job": ({ job }, query, agent) => { const clean = jobIn(job); createDesk(needed(agent)).setJob(clean); return { job: clean }; },
    "POST pause": ({ paused }, query, agent) => { createDesk(needed(agent)).pause(paused === true); return { paused: paused === true }; },
    "POST forget": ({ address }, query, agent) => {
      if (needed(agent).address !== address) throw new SafeError("Type the full address to remove it");
      forgetMailbox(address);
      lockMailbox(mailboxes.get(address));
      removed.set(address, mailboxes.get(address));
      mailboxes.delete(address);
      return {};
    },
  };

  const server = createServer(async (request, response) => {
    const answer = (status, body, headers = {}) => response.writeHead(status, { ...HEADERS, ...headers }).end(body);
    const { port: own } = server.address();
    // Another website can send requests here, or point its own name at this computer. Neither knows the pass.
    if (![`localhost:${own}`, `127.0.0.1:${own}`].includes(request.headers.host)) return answer(403, "");
    const url = URL.parse(request.url, "http://localhost");
    if (!url) return answer(404, "");
    const name = url.pathname.slice(1) || "index.html";
    if (request.method === "GET" && FILES.has(name)) return answer(200, await readFile(fileURLToPath(new URL(`./page/${name}`, import.meta.url))), { "content-type": TYPES[name.split(".").pop()] });
    const action = name.startsWith("api/") && Object.hasOwn(actions, `${request.method} ${name.slice(4)}`) && actions[`${request.method} ${name.slice(4)}`];
    if (request.headers["x-valid"] !== pass || !action) return answer(action ? 403 : 404, "");
    try {
      const { "x-agent": agent, "x-session": session } = request.headers;
      const allowed = sessions.get(session)?.has(agent) ? agent : undefined;
      const result = await action(request.method === "POST" ? await bodyOf(request) : {}, url.searchParams, allowed, session);
      if (result instanceof Uint8Array) return answer(200, result, { "content-type": "application/octet-stream" });
      answer(200, JSON.stringify(result), { "content-type": TYPES.js.replace("text/javascript", "application/json") });
    } catch (error) {
      if (!(error instanceof SafeError)) console.error(error.message);
      // The server answers 403 to every request of a stopped agent. The page shows its own text for that.
      answer(400, JSON.stringify({ error: error instanceof SafeError ? error.message : "That did not work. Try again", ...(error.stopped && { stopped: true }), ...(error.hold && { hold: error.hold }) }), { "content-type": "application/json" });
    }
  });
  await new Promise((resolve, reject) => server.once("error", reject).listen(0, "127.0.0.1", resolve));
  const origin = `http://localhost:${server.address().port}`;
  return { origin, pass, url: `${origin}/#${pass}`, signIn, close: () => { server.closeAllConnections(); server.close(); } };
}
