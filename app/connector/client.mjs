import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import MiniSearch from "minisearch";
import PostalMime, { decodeWords } from "postal-mime";
import { bytesToHex, hexToBytes, lock, open, seal as sealFor, signRequest, unlock } from "../src/crypto.mjs";
import { footer, replySubject } from "../src/reply.mjs";
import { openAttachment, part, textFromHtml } from "./attachment.mjs";
import { owner, SafeError } from "./browser.mjs";
import { findLinks } from "./links.mjs";
import { newPassword } from "./password.mjs";
import { totp } from "./totp.mjs";

// The key file stays on this computer. Only signatures and locked data cross the network.
export function loadMailbox(path) {
  const saved = JSON.parse(readFileSync(path, "utf8"));
  return { ...saved, boxSecret: hexToBytes(saved.boxSecret), authSecret: hexToBytes(saved.authSecret), vaultSecret: hexToBytes(saved.vaultSecret) };
}

async function call(mailbox, path, method = "GET", body) {
  mailbox.checkStopped?.(); // Also right before something is sent, when the owner pressed Stop in between.
  const time = Date.now();
  const response = await fetch(mailbox.server + path, {
    signal: AbortSignal.timeout(30_000),
    method,
    body,
    headers: { "x-mailbox": mailbox.name, "x-time": String(time), "x-signature": signRequest(mailbox.authSecret, method, path, time, body) },
  }).catch(() => { throw new SafeError("The Valid server cannot be reached right now"); });
  if (!response.ok) {
    const { error, pay, stopped } = await response.json().catch(() => ({}));
    throw Object.assign(new SafeError(error ?? `Server answered ${response.status}`), { status: response.status, pay, stopped: stopped === true });
  }
  return response;
}

// Without characters that turn the direction of text, which make "exe.pdf" out of "fdp.exe".
const tidy = (text) => text.replace(/[\p{Cc}\u061C\u200E\u200F\u202A-\u202E\u2066-\u2069]/gu, "");

function openPreview(mailbox, { id, preview }) {
  const { from, to, subject, reply } = JSON.parse(new TextDecoder().decode(open(hexToBytes(preview), mailbox.boxSecret, `${id}/preview`)));
  return { from: from && tidy(decodeWords(from)), to, subject: tidy(decodeWords(subject)), reply };
}

// The time is in UTC, which is another day than the user's for part of the night. Next to a date alone,
// an AI takes an email from a minute ago for yesterday's.
const relative = new Intl.RelativeTimeFormat("en", { numeric: "always" });
export function ago(time, now = Date.now()) {
  const minutes = Math.max(0, Math.floor((now - time) / 60_000));
  if (minutes < 1) return "just now";
  return minutes < 60 ? relative.format(-minutes, "minute") : minutes < 48 * 60 ? relative.format(-Math.floor(minutes / 60), "hour") : relative.format(-Math.floor(minutes / 1440), "day");
}

async function listPage(mailbox, sent, before) {
  const query = new URLSearchParams({ ...(sent && { box: "sent" }), ...(before && { before }) }).toString();
  const { messages, next } = await (await call(mailbox, `/messages${query && `?${query}`}`)).json();
  return { next, emails: messages.map((row) => {
    const { from, to, subject } = openPreview(mailbox, row);
    return { id: row.id, ...(sent ? { to } : { from }), subject, receivedAt: new Date(row.received_at).toISOString(), ago: ago(row.received_at), size: row.size };
  }) };
}

// The server cannot read the email, so the search happens here: sender and subject of all
// of it, and the text of the newest ones that are small enough to fetch.
const TEXTS = 100;
const SMALL = 200 * 1024;
async function searchEmails(mailbox, words, sent, limit) {
  const all = [];
  for (let before; ; ) {
    const { emails, next } = await listPage(mailbox, sent, before);
    all.push(...emails);
    if (!(before = next)) break;
  }
  const wanted = words.toLowerCase().split(/\s+/).filter(Boolean);
  const has = (text) => wanted.every((word) => text.toLowerCase().includes(word));
  const found = new Set(all.filter((e) => has(`${e.from ?? e.to} ${e.subject}`)));
  const rest = all.filter((e) => !found.has(e));
  const small = rest.filter((e) => e.size <= SMALL).slice(0, TEXTS);
  for (let i = 0; i < small.length && found.size < limit; i += 5) {
    await Promise.all(small.slice(i, i + 5).map(async (e) => {
      const { mail } = await openEmail(mailbox, e.id).catch((error) => { if (error.unreadable) return {}; throw error; });
      if (mail && has(`${e.from ?? e.to} ${e.subject} ${textOf(mail)}`)) found.add(e);
    }));
  }
  const skipped = rest.length - small.length;
  return { emails: all.filter((e) => found.has(e)).slice(0, limit), ...(skipped ? { note: `The text of ${skipped} older or large emails was not searched, only their sender and subject` } : {}) };
}

// The agent's address on its owner's domain. "pay" is there when a year has to be paid for first.
const json = (value) => new TextEncoder().encode(JSON.stringify(value));
export const ownAddress = {
  read: async (mailbox) => (await call(mailbox, "/address")).json(),
  set: async (mailbox, address) => (await call(mailbox, "/address", "PUT", json({ address }))).json(),
  remove: async (mailbox) => (await call(mailbox, "/address", "DELETE")).json(),
  check: async (mailbox) => (await call(mailbox, "/address/check", "POST", json({}))).json(),
  pay: async (mailbox) => {
    try { return await (await call(mailbox, "/address/pay", "POST", json({}))).json(); } catch (error) { if (error.pay) return { pay: error.pay }; throw error; }
  },
};

// The agent's public ID on Robinhood Chain. "record" reports the transaction that the owner's wallet sent.
export const identity = {
  read: async (mailbox) => (await call(mailbox, "/identity")).json(),
  record: async (mailbox, tx) => (await call(mailbox, "/identity", "POST", json({ tx }))).json(),
  choose: async (mailbox, wanted) => (await call(mailbox, "/identity", "PUT", json({ wanted }))).json(),
};

// The hourly seal on Robinhood Chain: where the agent was last sealed, and the newest head of the activity log.
export const seal = {
  read: async (mailbox) => (await call(mailbox, "/seal")).json(),
  report: async (mailbox, log) => (await call(mailbox, "/seal", "PUT", json({ log }))).json(),
};

// Whether these keys already open this name on the server.
export const isMine = (mailbox) => call(mailbox, "/logins").then(() => true, (error) => { if (error.status === 401) return false; throw error; });

export async function listEmails(mailbox, { limit = 20, search, sent = false, before } = {}) {
  if (search?.trim()) return searchEmails(mailbox, search, sent, limit);
  const { emails, next } = await listPage(mailbox, sent, before);
  const shown = emails.slice(0, limit);
  const last = shown.at(-1);
  return { emails: shown, ...(emails.length > limit ? { before: `${Date.parse(last.receivedAt)}_${last.id}` } : next ? { before: next } : {}) };
}

async function fetchEmail(mailbox, id) {
  const response = await call(mailbox, `/messages/${id}`);
  const preview = openPreview(mailbox, { id, preview: response.headers.get("x-preview") });
  return { preview, sealed: new Uint8Array(await response.arrayBuffer()) };
}

async function openEmail(mailbox, id) {
  const { preview, sealed } = await fetchEmail(mailbox, id);
  const raw = open(sealed, mailbox.boxSecret, `${id}/raw`);
  const mail = await PostalMime.parse(raw).catch(() => { throw Object.assign(new SafeError("This email is built in a strange way and cannot be opened. It can still be deleted"), { unreadable: true }); });
  return { preview, mail };
}

const textOf = (mail) => mail.text?.trim() || textFromHtml(mail.html);

const describe = ({ filename, mimeType, content }, index) =>
  ({ number: index + 1, filename: tidy(filename ?? "").slice(0, 200) || `attachment ${index + 1}`, mimeType, size: content.byteLength ?? content.length });

export async function readEmail(mailbox, id, start) {
  const { mail, preview } = await openEmail(mailbox, id);
  return {
    from: mail.from?.address ?? "",
    ...(preview.reply ? {} : { note: "It is not proven who sent this email, so it cannot be answered" }),
    to: (mail.to ?? []).map((entry) => entry.address),
    subject: tidy(mail.subject ?? ""),
    date: mail.date ?? "",
    ...part(textOf(mail), start),
    links: findLinks(mail).map(({ number, site, label }) => ({ number, site, label })),
    attachments: mail.attachments.map(describe),
  };
}

export async function openEmailLink(mailbox, browser, { id, number }) {
  const { mail } = await openEmail(mailbox, id);
  const link = findLinks(mail)[number - 1];
  if (!link) throw new SafeError("This email has no link with that number");
  return browser.openLink({ ...link, from: mail.from?.address ?? "unknown", subject: mail.subject ?? "" });
}

export async function deleteEmails(mailbox, browser, ids) {
  const wanted = [...new Set(ids)];
  const emails = await Promise.all(wanted.map(async (id) => ({ id, ...(await fetchEmail(mailbox, id)).preview })));
  if (!(await browser.askToDeleteEmails(emails))) throw new SafeError("The user did not allow this");
  for (const id of wanted) await call(mailbox, `/messages/${id}`, "DELETE");
  return { deleted: wanted.length };
}

// At most one empty line in a row, so nothing can be pushed out of sight in the window.
const plainLines = (text) => text.split(/\r\n|[\n\r\u2028\u2029]/).map((line) => line.trimEnd()).filter((line, i, all) => line || all[i - 1]).join("\n").trim();

// The same answer to the same email has the same id, so trying again after a lost connection never sends it twice.
const replyId = (mailbox, id, text) => createHash("sha256").update(JSON.stringify([mailbox.address, id, text])).digest("hex").replace(/^(.{8})(.{4})(.{3})(.{3})(.{12}).*/, "$1-$2-4$3-8$4-$5");

// The user reads the whole reply before it goes out. The server only takes it for someone who wrote first.
export async function replyToEmail(mailbox, browser, { id, text }) {
  const { mail, preview } = await openEmail(mailbox, id);
  if (!preview.reply) throw new SafeError("It is not proven who sent this email, so it cannot be answered");
  const reply = { to: preview.reply.to, subject: replySubject(mail.subject ?? ""), text: plainLines(text) };
  if (!reply.text) throw new SafeError("The reply is empty");
  // An email that was written to the owner's domain is answered from there, when that is set up and paid.
  const own = await ownAddress.read(mailbox);
  const writtenTo = [...(mail.to ?? []), ...(mail.cc ?? [])].some(({ address }) => address?.toLowerCase() === own.address);
  const from = own.canReply && writtenTo ? own.address : mailbox.address;
  if (!(await browser.askToReply({ ...reply, footer: footer(from).trim(), from, asks: mail.replyTo?.[0]?.address }))) throw new SafeError("The user did not allow this reply");
  const body = new TextEncoder().encode(JSON.stringify({ ...preview.reply, ...reply, from, email: id, messageId: mail.messageId }));
  const { already } = await (await call(mailbox, `/replies/${replyId(mailbox, id, reply.text)}`, "PUT", body)).json();
  return { status: already ? "this reply was already sent before" : "sent", from, to: reply.to, subject: reply.subject };
}

export async function readAttachment(mailbox, { id, number, start }) {
  const { mail: { attachments } } = await openEmail(mailbox, id);
  const attachment = attachments[number - 1];
  if (!attachment) throw new SafeError("This email has no attachment with that number");
  return { ...describe(attachment, number - 1), ...(await openAttachment(attachment, { start })) };
}

export async function downloadAttachment(mailbox, id, number) {
  const { mail: { attachments } } = await openEmail(mailbox, id);
  const { content } = attachments[number - 1] ?? {};
  if (content === undefined) throw new SafeError("This email has no attachment with that number");
  return typeof content === "string" ? new TextEncoder().encode(content) : new Uint8Array(content);
}

// Logins and notes are locked here, so the server can neither read nor change one. "part" keeps the two apart.
async function openLocked(mailbox, kind, part) {
  const { [kind]: rows } = await (await call(mailbox, `/${kind}`)).json();
  return rows.map(({ id, sealed }) => ({ id, ...JSON.parse(new TextDecoder().decode(unlock(hexToBytes(sealed), mailbox.vaultSecret, `${id}/${part}`))) }));
}
const saveLocked = (mailbox, kind, part, id, value) => call(mailbox, `/${kind}/${id}`, "PUT", lock(json(value), mailbox.vaultSecret, `${id}/${part}`));

// The role and ticked permissions, locked like a login, in one record under a fixed id. The website reads and
// writes the same record, so a role chosen there is the one the agent works with here.
const SETTINGS_ID = "00000000-0000-4000-8000-000000000000";
export const settings = {
  read: async (mailbox) => (await openLocked(mailbox, "settings", "settings")).find(({ id }) => id === SETTINGS_ID) ?? null,
  save: (mailbox, { job, at }) => saveLocked(mailbox, "settings", "settings", SETTINGS_ID, { job, at }),
};

const openLogins = (mailbox) => openLocked(mailbox, "logins", "login");
const saveLogin = (mailbox, id, login) => saveLocked(mailbox, "logins", "login", id, login);

async function findLogin(mailbox, id) {
  const login = (await openLogins(mailbox)).find((entry) => entry.id === id);
  if (!login) throw new SafeError("Login not found");
  return login;
}

// Nothing below returns a password, a 2FA key or a 2FA code: the AI gets names and results only.
export const listLogins = async (mailbox) =>
  (await openLogins(mailbox)).map(({ id, site, username, twoFactorKey }) => ({ id, site, username, has2fa: Boolean(twoFactorKey) }));


function loginPage(address) {
  const url = URL.parse(address.includes("://") ? address : `https://${address}`);
  const local = url && ["localhost", "127.0.0.1"].includes(url.hostname);
  if (!url || !(url.protocol === "https:" || (local && url.protocol === "http:"))) throw new SafeError("Give the https address of the sign-in page");
  return { url: url.origin + url.pathname, site: url.host };
}

export async function addLogin(mailbox, browser, { address, username }) {
  const page = loginPage(address);
  const typed = await browser.askForLogin({ ...page, username });
  if (!typed) throw new SafeError("The user canceled");
  const twoFactorKey = typed.twoFactorKey || undefined;
  try {
    if (twoFactorKey) totp(twoFactorKey);
  } catch {
    throw new SafeError("The 2FA key is not valid, nothing was saved");
  }
  const id = crypto.randomUUID();
  await saveLogin(mailbox, id, { ...page, username: typed.username, password: typed.password, twoFactorKey });
  return { id, site: page.site, username: typed.username };
}

// What the agent gives out as its own. Its Valid address keeps working next to it.
export const emailOf = (mailbox) => mailbox.ownEmail ?? mailbox.address;

export async function signUp(mailbox, browser, { address, signInAddress, username }) {
  const { url, site } = loginPage(address);
  const page = loginPage(signInAddress);
  if (owner(url) !== owner(page.url)) throw new SafeError("The sign-in page has to be on the same site");
  const login = { ...page, username: username?.trim() || emailOf(mailbox) };
  if ((await openLogins(mailbox)).some((saved) => saved.site === login.site && saved.username === login.username)) throw new SafeError("There is already a login for this account. Use sign_in, or delete it first");
  const id = crypto.randomUUID();
  const newLogin = async (limit) => {
    if (limit < 8) throw new SafeError("This site only takes very short passwords. The user has to open this account");
    const password = newPassword(Math.min(20, limit));
    await saveLogin(mailbox, id, { ...login, password });
    return password;
  };
  await browser.signUp({ address: url, login, email: emailOf(mailbox), newLogin });
  return { site, login: id, username: login.username, email: emailOf(mailbox), status: "The sign-up page is open" };
}

// A new address is for a site that moved its sign-in page, or one guessed wrong at sign-up.
// The password goes there, so it has to be on the same host and the user sees both addresses.
export async function signIn(mailbox, browser, { id, address }) {
  const saved = await findLogin(mailbox, id);
  const page = address ? loginPage(address) : undefined;
  if (page && new URL(page.url).origin !== new URL(saved.url).origin) throw new SafeError("That address is on a different site than the saved login");
  const login = { ...saved, ...page };
  const moved = login.url !== saved.url;
  const status = await browser.signIn(login, moved ? saved.url : undefined);
  if (moved) {
    const { id: _, ...entry } = login;
    await saveLogin(mailbox, id, entry);
  }
  return { site: login.site, username: login.username, status: status === "signed in" ? status
    // Sending the code is more than reading, so there the owner does it.
    : browser.readsOnly?.() ? "The site asks for a code. You only read, so the user types it in the open window. If it was sent to your email, read it and tell them the code. Do nothing on the page until they say it is done"
    : "The site asks for a code. If it was sent by email, read it and fill it in. Otherwise the user types it in the open window" };
}

export async function deleteLogin(mailbox, browser, id) {
  const { site, username } = await findLogin(mailbox, id);
  if (!(await browser.askToDelete({ site, username }))) throw new SafeError("The user did not allow this");
  await call(mailbox, `/logins/${id}`, "DELETE");
  return { deleted: id, site, username };
}

// ---------- Memory: short notes that stay when the chat, the AI app or the computer changes.

export const MAX_NOTE = 1_000;
const openNotes = async (mailbox) => (await openLocked(mailbox, "notes", "note")).sort((a, b) => b.savedAt - a.savedAt);

export async function remember(mailbox, text, savedBy = "agent") {
  const note = plainLines(text.split("\n").map(tidy).join("\n"));
  if (!note) throw new SafeError("The note is empty");
  const same = (await openNotes(mailbox)).find((old) => old.text === note && old.savedBy === savedBy);
  if (same) return { id: same.id, status: "already saved" };
  const id = crypto.randomUUID();
  await saveLocked(mailbox, "notes", "note", id, { text: note, savedBy, savedAt: Date.now() });
  return { id, status: "saved" };
}

// The server cannot read the notes, so the index is made here, in memory, each time. With 500 notes the whole
// answer takes about 60 ms on the local server. Any of the words is enough and the best match comes first, also for another ending or a typo.
// Known limit: it matches words, not meaning. The AI is told to try other words, and gets the newest notes if none match.
const words = new Intl.Segmenter(undefined, { granularity: "word" }); // Also for languages that write without spaces.
export function findNotes(notes, search) {
  const index = new MiniSearch({ fields: ["text"], tokenize: (text) => [...words.segment(text)].filter((part) => part.isWordLike).map((part) => part.segment) });
  index.addAll(notes);
  const byId = new Map(notes.map((note) => [note.id, note]));
  return index.search(search, { prefix: (word) => word.length > 2, fuzzy: (word) => word.length > 3 && 0.25 }).map(({ id }) => byId.get(id));
}

const NOTES_SHOWN = 30;
export async function recall(mailbox, { search = "", limit = NOTES_SHOWN } = {}) {
  const all = await openNotes(mailbox);
  const found = search.trim() ? findNotes(all, search) : all;
  const shown = (found.length ? found : all).slice(0, limit);
  const note = !found.length && all.length ? "No note has these words. These are the newest ones. Try other words too"
    : found.length > limit ? `${found.length - limit} more notes are not shown. Search with more exact words` : undefined;
  return { notes: shown.map(({ savedAt, ...entry }) => ({ ...entry, savedAt: new Date(savedAt).toISOString(), ago: ago(savedAt) })), note };
}

// Only the owner does this, on their page. So no website or email can talk an agent into it.
export const deleteNote = async (mailbox, id) => { await call(mailbox, `/notes/${id}`, "DELETE"); return { deleted: id }; };

// ---------- Handing the agent to another wallet

// When the agent changes keys, every stored email, login and note is opened with the old keys and locked again
// with the new ones. "mailbox" signs in with the keys the server has now. A part that already opens with the new
// keys is left alone, so a run that broke off simply starts again. Returns how many parts it locked again and how
// many it could open with neither key.
export async function relockAll(mailbox, from, to) {
  const opens = (task) => { try { task(); return true; } catch { return false; } };
  const done = { locked: 0, unreadable: 0 };
  for (const box of ["", "sent"]) {
    for (let before; ; ) {
      const query = new URLSearchParams({ ...(box && { box }), ...(before && { before }) }).toString();
      const { messages, next } = await (await call(mailbox, `/messages${query && `?${query}`}`)).json();
      for (const { id, preview } of messages) {
        if (opens(() => open(hexToBytes(preview), to.boxSecret, `${id}/preview`))) continue;
        try {
          const sealed = new Uint8Array(await (await call(mailbox, `/messages/${id}`)).arrayBuffer());
          const view = sealFor(open(hexToBytes(preview), from.boxSecret, `${id}/preview`), to.boxKey, `${id}/preview`);
          const raw = sealFor(open(sealed, from.boxSecret, `${id}/raw`), to.boxKey, `${id}/raw`);
          const head = new TextEncoder().encode(`${bytesToHex(view)}\n`);
          const body = new Uint8Array(head.length + raw.length);
          body.set(head); body.set(raw, head.length);
          await call(mailbox, `/messages/${id}`, "PUT", body);
          done.locked += 1;
        } catch (error) {
          if (error instanceof SafeError) throw error; // The server, not the email: try again later.
          done.unreadable += 1;
        }
      }
      if (!(before = next)) break;
    }
  }
  for (const [kind, part] of [["logins", "login"], ["notes", "note"], ["settings", "settings"]]) {
    const { [kind]: rows } = await (await call(mailbox, `/${kind}`)).json();
    for (const { id, sealed } of rows) {
      const locked = hexToBytes(sealed);
      if (opens(() => unlock(locked, to.vaultSecret, `${id}/${part}`))) continue;
      let plain;
      try { plain = unlock(locked, from.vaultSecret, `${id}/${part}`); } catch { done.unreadable += 1; continue; }
      await call(mailbox, `/${kind}/${id}`, "PUT", lock(plain, to.vaultSecret, `${id}/${part}`));
      done.locked += 1;
    }
  }
  return done;
}

export const transfer = {
  read: async (mailbox) => (await call(mailbox, "/transfer")).json(),
  start: (mailbox, body) => call(mailbox, "/transfer/start", "POST", json(body)),
  ready: (mailbox) => call(mailbox, "/transfer/ready", "POST", json({})),
  accept: async (mailbox, body) => (await call(mailbox, "/transfer/accept", "POST", json(body))).json(),
};

// ---------- Questions on the owner's phone
export const phoneQuestions = {
  put: (mailbox, id, sealed) => call(mailbox, `/approvals/${id}`, "PUT", json({ sealed })),
  get: async (mailbox, id) => (await call(mailbox, `/approvals/${id}`)).json(),
};
export const courier = {
  start: async (mailbox) => (await call(mailbox, "/courier/start", "POST", json({}))).json(),
  read: async (mailbox) => (await call(mailbox, "/courier")).json(),
  remove: async (mailbox) => (await call(mailbox, "/courier", "DELETE")).json(),
};
