import { getDomain } from "tldts";
import { verifyMessage } from "viem";
import { accountOf, letGoOwner, startSession, walletOf } from "./account.mjs";
import { bytesToHex, claimMessage, hexToBytes, seal, verifyRequest } from "./crypto.mjs";
import { allowedName } from "./names.mjs";
import { checkDomain, CHECKS_PER_DAY, describe, noteArrival, payForYear, removeAddress, replyAddress, setAddress } from "./domains.mjs";
import { agentIdIn, holderOf, profileOf, REGISTRY } from "./identity.mjs";
import { ALLOWANCE, dailyCheck, freshHolding, holdersOn, settle, standing, TIERS } from "./holders.mjs";
import { memoryChanged, noteLog, sealHour, sealOf } from "./seal.mjs";
import { answerApproval, cleanApprovals, courierOf, getApproval, publicApproval, putApproval, removeCourier, startCourier, telegramUpdate } from "./approvals.mjs";
import { profileUri, sponsorIds, sponsoring } from "./sponsor.mjs";
import { CHAIN_ID, earned, offers, paidFor, readsChain, receiptOf, sells } from "./pay.mjs";
import { sendFromDomain } from "./provider.mjs";
import { DAILY_REPLIES, footer, MAX_REPLY, replySubject } from "./reply.mjs";
import { isAddress, provenSender } from "./sender.mjs";
import { cleanTries, isTryName, listTry, receiveTry, sampleTry, startTry, storedTry, TRIES_PER_DAY } from "./tries.mjs";

const KEY = /^[0-9a-f]{64}$/;
const BOX_KEY = /^[0-9a-f]{2432}$/;
const AUTH_KEY = /^[0-9a-f]{2688}$/;
const MAX_EMAIL_BYTES = 10 * 1024 * 1024;
const MAX_MESSAGES = 2_000;
const MAX_MAILBOX_BYTES = 300 * 1024 * 1024;
const DAILY_FROM_ONE_DOMAIN = 50; // So one sender cannot fill a mailbox.
const MAX_LOCKED_BYTES = 8 * 1024;
// What arrives already locked by the owner's device. These are also the names of the tables.
const LOCKED = {
  logins: { most: 200, full: "Vault is full", missing: "Login not found" },
  notes: { most: 500, full: "The memory is full. The owner can delete old notes on their Valid page", missing: "Note not found" },
  // The role and the ticked permissions, so the website and every computer of the owner see the same ones.
  settings: { most: 1, full: "An agent has one set of settings", missing: "No settings saved" },
};
const MAX_BODY_BYTES = 100 * 1024;
const MAX_HEADER = 500; // Longer senders and subjects are cut in the list. The email itself stays whole.
const DAY_MS = 24 * 60 * 60_000;
const PAGE = 50;
const NEW_MS = 7 * DAY_MS; // A week-old address is harder to make in bulk, so a new one may send less.
const NEW_DAILY_REPLIES = 5;
const REPLIES_PER_EMAIL = 5;
const PASS_MS = 30 * DAY_MS;
const CLAIMS_PER_DAY = 5;
const PAYMENT_CHECKS_PER_DAY = 100; // Each one asks the chain.
const TX = /^0x[0-9a-f]{64}$/;
const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const CLAIM_WINDOW_MS = 5 * 60_000;
const REQUEST_WINDOW_MS = 60_000;

const WALLET = /^0x[0-9a-fA-F]{40}$/;
const NOTE = /^[0-9a-f]{2,16384}$/;
const MAX_PREVIEW = 16_384;
const parse = (body) => { try { return JSON.parse(new TextDecoder().decode(body)) ?? {}; } catch { return {}; } };
const json = (body, status = 200) => Response.json(body, { status, headers: { "cache-control": "no-store" } });
const objectKey = (mailbox, id) => `${mailbox}/${id}`;

// The local test value is public. With it, anyone could make passes to send email from here.
function secretOf(env) {
  if (!env.SERVER_SECRET || (env.SERVER_SECRET === "local-test-only" && env.MAIL_DOMAIN !== "mail.test")) throw new Error("SERVER_SECRET is not set");
  return env.SERVER_SECRET;
}
const macKey = (env) => crypto.subtle.importKey("raw", new TextEncoder().encode(secretOf(env)), { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"]);
const macText = (parts) => new TextEncoder().encode(JSON.stringify(parts));
const tag = async (env, ...parts) => bytesToHex(new Uint8Array(await crypto.subtle.sign("HMAC", await macKey(env), macText(parts))));
const dayOf = (time) => Math.floor(time / DAY_MS);
// With IPv6 one customer has a whole range, so the first half counts as one.
const network = (ip) => (ip.includes(":") ? new URL(`http://[${ip}]`).hostname.slice(1, -1).split("::")[0].split(":").slice(0, 4).join(":") : ip);

// Free things are limited per internet connection, because wallets are free to make.
async function takeTurn(request, env, kind, limit) {
  const now = Date.now();
  const source = await tag(env, kind, network(request.headers.get("cf-connecting-ip") ?? ""), dayOf(now));
  await env.DB.prepare("DELETE FROM claims WHERE claimed_at < ?").bind(now - DAY_MS).run();
  const turn = await env.DB.prepare("INSERT INTO claims (source, claimed_at) SELECT ?1, ?2 WHERE (SELECT COUNT(*) FROM claims WHERE source = ?1) < ?3").bind(source, now, limit).run();
  return turn.meta.changes > 0;
}

// An agent that was let go keeps its row, with no wallet, so the name is never given out again. See letGo.
const OWNED = "wallet <> ''";

// One free agent per wallet, more for $VALID holders, and every pack adds to that. See holders.mjs.
const ROOM = `(SELECT COUNT(*) FROM mailboxes WHERE wallet = ?1) < ${ALLOWANCE}`;
const STOPPED = "This agent is stopped: its wallet has more agents than its $VALID or packs allow. Email still arrives. The owner can buy a pack or add $VALID on their Valid page, and it is back on";

// Why this wallet cannot have this name now, or null.
async function refusal(name, wallet, request, env) {
  const taken = await env.DB.prepare("SELECT wallet FROM mailboxes WHERE name = ?").bind(name).first();
  if (taken) return json({ error: taken.wallet ? "This name is taken. If it is yours, use your Valid code" : "This name was let go, and is never given out again" }, 409);
  const room = async () => (await env.DB.prepare(`SELECT ${ROOM} AS room`).bind(wallet).first()).room;
  if (await room()) return null;
  if (await freshHolding(env, wallet, () => takeTurn(request, env, "holding", PAYMENT_CHECKS_PER_DAY))) {
    await settle(env, wallet);
    if (await room()) return null;
  }
  const hold = holdersOn(env) ? { hold: TIERS.map(({ hold, agents }) => ({ hold, agents })) } : {};
  if (!sells(env)) return json({ error: "This wallet has no place for another agent. More is not possible yet", ...hold }, 403);
  return json({ error: "One more agent has to be paid for", packs: offers(env), ...hold }, 402);
}

async function recordPayment(request, env) {
  const { tx } = (await request.json().catch(() => null)) ?? {};
  if (!TX.test(tx)) return json({ error: "Invalid request" }, 400);
  if (!sells(env)) return json({ error: "Not found" }, 404);
  if (await env.DB.prepare("SELECT 1 FROM payments WHERE tx = ?").bind(tx).first()) return json({ paid: true });
  if (!(await takeTurn(request, env, "payment", PAYMENT_CHECKS_PER_DAY))) return json({ error: "Too many payment checks from this connection today. Try again tomorrow" }, 429);
  const receipt = await receiptOf(tx, env.RPC_URL).catch(() => undefined);
  if (receipt === undefined) return json({ error: "Robinhood Chain does not answer right now. Your payment is safe, try again in a minute" }, 503);
  if (receipt === null) return json({ paid: false }, 202); // Not in a block yet.
  const paid = paidFor(receipt, env);
  if (!paid) return json({ error: "This is not a payment to Valid" }, 400);
  await env.DB.prepare("INSERT OR IGNORE INTO payments (tx, wallet, kind, agents, paid_at) VALUES (?, ?, ?, ?, ?)").bind(tx, paid.wallet, paid.kind, paid.agents, Date.now()).run();
  await settle(env, paid.wallet); // A stopped agent is back on right away.
  return json({ paid: true });
}

async function claim(request, env) {
  const body = await request.json().catch(() => null);
  const { name, wallet, boxKey, authKey, issuedAt, signature, publicId = true } = body ?? {};
  if (!allowedName(name)) return json({ error: "That name cannot be used" }, 400);
  if (!BOX_KEY.test(boxKey) || !AUTH_KEY.test(authKey) || typeof signature !== "string" || typeof publicId !== "boolean") return json({ error: "Invalid request" }, 400);
  if (!Number.isInteger(issuedAt) || Math.abs(Date.now() - issuedAt) > CLAIM_WINDOW_MS) return json({ error: "Signature expired" }, 400);

  const message = claimMessage({ domain: env.MAIL_DOMAIN, name, boxKey, authKey, issuedAt });
  const valid = await verifyMessage({ address: wallet, message, signature }).catch(() => false);
  if (!valid) return json({ error: "Wallet signature does not match" }, 401);

  // A key that does not work would lose every email, so it is tried here.
  try { seal(new Uint8Array(1), boxKey, "test"); } catch { return json({ error: "Invalid request" }, 400); }

  const payer = wallet.toLowerCase();
  const refused = await refusal(name, payer, request, env);
  if (refused) return refused;
  if (!(await takeTurn(request, env, "claim", Number(env.CLAIMS_PER_DAY ?? CLAIMS_PER_DAY)))) return json({ error: "Too many new addresses from this connection today. Try again tomorrow" }, 429);

  // Checked again in the same step, so two claims at once cannot share the last place.
  // Whether Valid may make a public ID is chosen here, so no hourly run can come before the choice.
  const result = await env.DB.prepare(`INSERT OR IGNORE INTO mailboxes (name, wallet, box_key, auth_key, created_at, no_id) SELECT ?2, ?1, ?3, ?4, ?5, ?6 WHERE ${ROOM}`)
    .bind(payer, name, boxKey, authKey, Date.now(), publicId ? 0 : 1)
    .run();
  if (!result.meta.changes) return (await refusal(name, payer, request, env)) ?? json({ error: "That did not work. Try again" }, 409);
  return json({ address: `${name}@${env.MAIL_DOMAIN}` }, 201);
}

async function authenticate(request, url, body, env) {
  const name = request.headers.get("x-mailbox") ?? "";
  const time = Number(request.headers.get("x-time"));
  const signature = request.headers.get("x-signature") ?? "";
  if (!name || name.length > 30 || !(Math.abs(Date.now() - time) <= REQUEST_WINDOW_MS)) return null;
  const mailbox = await env.DB.prepare("SELECT name, wallet, auth_key, active_day, stopped_at, transfer_to FROM mailboxes WHERE name = ?").bind(name).first();
  if (!mailbox?.wallet) return null; // Let go: nothing opens it any more.
  if (!verifyRequest(mailbox.auth_key, signature, request.method, url.pathname + url.search, time, body)) return null;
  const today = dayOf(Date.now());
  if (mailbox.active_day !== today) await env.DB.prepare("UPDATE mailboxes SET active_day = ? WHERE name = ?").bind(today, name).run();
  return { name: mailbox.name, stopped: mailbox.stopped_at !== null, handing: mailbox.transfer_to !== null };
}

// For everyone to see: only totals, never which wallet or agent. How many agents hold email, logins or memory, and
// how many of each there are, without anything that says whose they are or what is in them.
// Known limit: counts everything each time, keep the totals in a row of their own once there are many.
// The last 30 days, one row per day, oldest first: agents made, emails that arrived and payments. agentsBefore is how
// many agents there were when the 30 days began, so a chart can add up the total day by day.
const SHOWN_DAYS = 30;
async function perDay(env) {
  const first = dayOf(Date.now()) - SHOWN_DAYS + 1;
  const since = first * DAY_MS;
  const daily = (sql) => env.DB.prepare(sql).bind(DAY_MS, since).all().then((r) => new Map(r.results.map((row) => [row.day, row.n])));
  const [made, mail, paid, before] = await Promise.all([
    daily(`SELECT CAST(created_at / ?1 AS INTEGER) AS day, COUNT(*) AS n FROM mailboxes WHERE created_at >= ?2 AND ${OWNED} GROUP BY day`),
    daily("SELECT CAST(received_at / ?1 AS INTEGER) AS day, COUNT(*) AS n FROM messages WHERE sent = 0 AND received_at >= ?2 GROUP BY day"),
    daily("SELECT CAST(paid_at / ?1 AS INTEGER) AS day, COUNT(*) AS n FROM payments WHERE paid_at >= ?2 GROUP BY day"),
    env.DB.prepare(`SELECT COUNT(*) AS n FROM mailboxes WHERE created_at < ? AND ${OWNED}`).bind(since).first(),
  ]);
  const list = Array.from({ length: SHOWN_DAYS }, (_, i) => first + i).map((day) => ({
    date: new Date(day * DAY_MS).toISOString().slice(0, 10), agents: made.get(day) ?? 0, emails: mail.get(day) ?? 0, payments: paid.get(day) ?? 0,
  }));
  return { agentsBefore: before.n, list };
}

async function stats(env) {
  const week = dayOf(Date.now()) - 7;
  const [agents, mail, logins, notes, ids, seals, paid] = (await Promise.all([
    env.DB.prepare(`SELECT COUNT(DISTINCT wallet) AS wallets, COUNT(*) AS agents, COALESCE(SUM(active_day > ?), 0) AS activeThisWeek FROM mailboxes WHERE ${OWNED}`).bind(week),
    env.DB.prepare("SELECT COUNT(DISTINCT mailbox) AS agents, COUNT(*) AS items FROM messages WHERE sent = 0"),
    env.DB.prepare("SELECT COUNT(DISTINCT mailbox) AS agents, COUNT(*) AS items FROM logins"),
    env.DB.prepare("SELECT COUNT(DISTINCT mailbox) AS agents, COUNT(*) AS items FROM notes"),
    env.DB.prepare("SELECT COUNT(*) AS n FROM identities"),
    env.DB.prepare("SELECT COUNT(*) AS n FROM seals WHERE mined_at IS NOT NULL"),
    env.DB.prepare("SELECT kind, agents, COUNT(*) AS count FROM payments GROUP BY kind, agents"),
  ].map((query) => query.all()))).map((r) => r.results);
  const days = await perDay(env);
  const totals = {
    ...agents[0],
    withEmail: mail[0].agents, emails: mail[0].items,
    withLogins: logins[0].agents, logins: logins[0].items,
    withMemory: notes[0].agents, notes: notes[0].items,
    chainIds: ids[0].n, seals: seals[0].n,
    payments: paid.reduce((n, row) => n + row.count, 0), earnedUsdg: earned(paid, env),
    days,
  };
  return Response.json(totals, { headers: { "cache-control": "public, max-age=60", "access-control-allow-origin": "*" } });
}

async function listMessages(mailbox, query, env) {
  const [, time, id] = /^(\d{1,15})_([0-9a-f-]{36})$/.exec(query.get("before") ?? "") ?? [, Number.MAX_SAFE_INTEGER, ""];
  const { results } = await env.DB.prepare(
    `SELECT id, received_at, size, preview FROM messages
     WHERE mailbox = ?1 AND sent = ?2 AND (received_at < ?3 OR (received_at = ?3 AND id < ?4))
     ORDER BY received_at DESC, id DESC LIMIT ?5`,
  ).bind(mailbox, query.get("box") === "sent" ? 1 : 0, Number(time), id, PAGE).all();
  const last = results.at(-1);
  return json({ messages: results, ...(results.length === PAGE ? { next: `${last.received_at}_${last.id}` } : {}) });
}

// The mailbox name comes from the verified signature, so one user cannot reach another's mail.
async function readMessage(mailbox, id, env) {
  const row = await env.DB.prepare("SELECT preview FROM messages WHERE mailbox = ? AND id = ?").bind(mailbox, id).first();
  const object = row && (await env.MAIL.get(objectKey(mailbox, id)));
  if (!object) return json({ error: "Message not found" }, 404);
  return new Response(object.body, { headers: { "content-type": "application/octet-stream", "cache-control": "no-store", "x-preview": row.preview } });
}

async function deleteMessage(mailbox, id, env) {
  const result = await env.DB.prepare("DELETE FROM messages WHERE mailbox = ? AND id = ?").bind(mailbox, id).run();
  if (!result.meta.changes) return json({ error: "Message not found" }, 404);
  await env.MAIL.delete(objectKey(mailbox, id));
  return json({ id });
}

async function store(mailbox, id, raw, preview, { sent = false, sender = "" }, env) {
  await env.MAIL.put(objectKey(mailbox.name, id), seal(raw, mailbox.box_key, `${id}/raw`));
  await env.DB.prepare("INSERT INTO messages (id, mailbox, received_at, size, preview, sent, sender) VALUES (?, ?, ?, ?, ?, ?, ?)")
    .bind(id, mailbox.name, Date.now(), raw.length, bytesToHex(seal(new TextEncoder().encode(JSON.stringify(preview)), mailbox.box_key, `${id}/preview`)), sent ? 1 : 0, sender)
    .run();
}

// A pass to answer one email, made when it arrives and sealed into it. So an agent can only
// write to people who wrote first, and the server keeps no list of them.
async function sendReply(mailbox, id, body, env) {
  const { to, email, until, pass, subject, text, messageId, from: wanted } = (() => { try { return JSON.parse(new TextDecoder().decode(body)) ?? {}; } catch { return {}; } })();
  if (![pass, subject, text].every((part) => typeof part === "string") || !isAddress(to) || !UUID.test(email) || !Number.isInteger(until) || !KEY.test(pass) || !text.trim() || text.length > MAX_REPLY) return json({ error: "Invalid reply" }, 400);
  if (!(await crypto.subtle.verify("HMAC", await macKey(env), hexToBytes(pass), macText(["reply", mailbox, email, until, to])))) return json({ error: "You can only reply to someone who wrote to you" }, 403);
  const now = Date.now();
  if (now > until) return json({ error: "This email is too old to answer" }, 403);

  const sender = await replyAddress(env, mailbox, wanted);
  if (!sender) return json({ error: "This agent can't reply from that address right now. The owner can see why on their Valid page" }, 409);
  const { from } = sender;

  const total = Number(env.DAILY_REPLIES_TOTAL);
  const today = "sent_at > ?4";
  const taken = await env.DB.prepare(
    `INSERT INTO replies (mailbox, id, sent_at, email) SELECT ?1, ?2, ?3, ?5
     WHERE (SELECT COUNT(*) FROM replies WHERE mailbox = ?1 AND ${today}) < (SELECT CASE WHEN created_at > ?6 THEN ?7 ELSE ?8 END FROM mailboxes WHERE name = ?1)
       AND (SELECT COUNT(*) FROM replies WHERE mailbox = ?1 AND email = ?5) < ?9
       AND (SELECT COUNT(*) FROM replies WHERE ${today}) < ?10
       AND ((SELECT created_at FROM mailboxes WHERE name = ?1) <= ?6
         OR (SELECT COUNT(*) FROM replies JOIN mailboxes ON name = mailbox WHERE ${today} AND created_at > ?6) < ?11)
     ON CONFLICT DO NOTHING`,
  ).bind(mailbox, id, now, now - DAY_MS, email, now - NEW_MS, NEW_DAILY_REPLIES, DAILY_REPLIES, REPLIES_PER_EMAIL, total, Math.floor(total / 3)).run();
  if (!taken.meta.changes) {
    const again = await env.DB.prepare("SELECT 1 FROM replies WHERE mailbox = ? AND id = ?").bind(mailbox, id).first();
    return again ? json({ id, already: true }) : json({ error: "The limit for replies is reached. Try again tomorrow" }, 429);
  }

  const title = replySubject(subject);
  const full = text.trim() + footer(from);
  const thread = /^<[^\s<>]{1,900}>$/.test(messageId ?? "") ? { "In-Reply-To": messageId, References: messageId } : {};
  try {
    const mail = { to, from, subject: title, text: full, headers: thread };
    await (sender.own ? sendFromDomain(env, mail) : env.EMAIL.send(mail));
  } catch (error) {
    console.error("reply failed", error.code ?? error.name);
    await env.DB.prepare("DELETE FROM replies WHERE mailbox = ? AND id = ?").bind(mailbox, id).run();
    return json({ error: "The reply could not be sent" }, 502);
  }
  // It is sent. A problem with the copy must not look like a failed reply, or it is sent twice.
  try {
    const owner = await env.DB.prepare("SELECT name, box_key FROM mailboxes WHERE name = ?").bind(mailbox).first();
    const raw = [`From: ${from}`, `To: ${to}`, `Subject: ${title}`, `Date: ${new Date(now).toUTCString()}`, "MIME-Version: 1.0", "Content-Type: text/plain; charset=utf-8", "Content-Transfer-Encoding: 8bit", "", full].join("\r\n");
    await store(owner, id, new TextEncoder().encode(raw), { from, to, subject: title }, { sent: true }, env);
  } catch (error) {
    console.error("copy of reply not stored", error.name);
  }
  return json({ id }, 201);
}

// The owner's computer reports the newest head of the activity log, and reads where the agent was last sealed.
async function sealRoute(mailbox, request, body, env) {
  if (request.method === "GET") return json(await sealOf(env, mailbox));
  if (request.method !== "PUT") return json({ error: "Not found" }, 404);
  const { log } = (() => { try { return JSON.parse(new TextDecoder().decode(body)) ?? {}; } catch { return {}; } })();
  return (await noteLog(env, mailbox, log)) ? json({ ok: true }) : json({ error: "Invalid request" }, 400);
}

async function listLocked(kind, mailbox, env) {
  const { results } = await env.DB.prepare(`SELECT id, updated_at, sealed FROM ${kind} WHERE mailbox = ? ORDER BY updated_at DESC`).bind(mailbox).all();
  return json({ [kind]: results.map(({ sealed, ...row }) => ({ ...row, sealed: bytesToHex(new Uint8Array(sealed)) })) });
}

async function saveLocked(kind, mailbox, id, body, env) {
  if (!body.length || body.length > MAX_LOCKED_BYTES) return json({ error: "This is empty or too large" }, 413);
  const result = await env.DB.prepare(
    `INSERT INTO ${kind} (mailbox, id, updated_at, sealed)
     SELECT ?1, ?2, ?3, ?4 WHERE (SELECT COUNT(*) FROM ${kind} WHERE mailbox = ?1 AND id <> ?2) < ?5
     ON CONFLICT (mailbox, id) DO UPDATE SET updated_at = excluded.updated_at, sealed = excluded.sealed`,
  ).bind(mailbox, id, Date.now(), body, LOCKED[kind].most).run();
  if (!result.meta.changes) return json({ error: LOCKED[kind].full }, 409);
  if (kind === "notes") await memoryChanged(env, mailbox); // The hourly seal looks for this.
  return json({ id });
}

async function deleteLocked(kind, mailbox, id, env) {
  const result = await env.DB.prepare(`DELETE FROM ${kind} WHERE mailbox = ? AND id = ?`).bind(mailbox, id).run();
  if (!result.meta.changes) return json({ error: LOCKED[kind].missing }, 404);
  if (kind === "notes") await memoryChanged(env, mailbox); // The hourly seal looks for this.
  return json({ id });
}

// A stored email locked again by the owner's computer, when the agent changes keys. Only an email that is
// already here can be replaced, and only its sealed content and preview: when and from where it came stay.
// The body is the preview in hex, a line break, then the content, so the signature of the request covers both.
async function relockMessage(mailbox, id, body, env) {
  const end = body.subarray(0, MAX_PREVIEW + 1).indexOf(10);
  const preview = end > 0 ? new TextDecoder().decode(body.subarray(0, end)) : "";
  const sealed = body.subarray(end + 1);
  if (!sealed.length || !NOTE.test(preview)) return json({ error: "Invalid request" }, 400);
  const result = await env.DB.prepare("UPDATE messages SET preview = ? WHERE mailbox = ? AND id = ?").bind(preview, mailbox, id).run();
  if (!result.meta.changes) return json({ error: "Message not found" }, 404);
  await env.MAIL.put(objectKey(mailbox, id), sealed);
  return json({ id });
}

// Handing an agent to another wallet, in two steps. The owner's program switches the agent to keys made from a
// transfer code and names the wallet that may take it. The program of that wallet then takes it with keys of its
// own, signed by the wallet. Until then the old wallet can take it back the same way. Email that arrives in
// between is locked for the transfer code, so nothing is lost.
async function transfer(mailbox, action, request, body, env) {
  const row = await env.DB.prepare("SELECT wallet, transfer_to, transfer_at, transfer_note, transfer_ready FROM mailboxes WHERE name = ?").bind(mailbox).first();
  if (request.method === "GET" && !action) return json(row.transfer_to ? { to: row.transfer_to, since: row.transfer_at, note: row.transfer_note, ready: row.transfer_ready === 1 } : { to: null });
  if (request.method !== "POST") return json({ error: "Not found" }, 404);
  const input = parse(body);
  if (action === "start") {
    const { to, boxKey, authKey, note } = input;
    if (!WALLET.test(to ?? "") || !BOX_KEY.test(boxKey ?? "") || !AUTH_KEY.test(authKey ?? "") || !NOTE.test(note ?? "")) return json({ error: "Invalid request" }, 400);
    if (to.toLowerCase() === row.wallet) return json({ error: "That is the wallet that owns this agent now" }, 400);
    try { seal(new Uint8Array(1), boxKey, "test"); } catch { return json({ error: "Invalid request" }, 400); }
    if (await env.DB.prepare("SELECT 1 FROM own_addresses WHERE mailbox = ?").bind(mailbox).first()) return json({ error: "Remove the address on your own domain first. It belongs to your wallet" }, 409);
    const result = await env.DB.prepare("UPDATE mailboxes SET box_key = ?, auth_key = ?, transfer_to = ?, transfer_at = ?, transfer_note = ?, transfer_ready = 0 WHERE name = ? AND transfer_to IS NULL")
      .bind(boxKey, authKey, to.toLowerCase(), Date.now(), note, mailbox).run();
    return result.meta.changes ? json({ to: to.toLowerCase() }) : json({ error: "This agent is already being handed over" }, 409);
  }
  // Said by the old owner's program once it locked everything again. Before that nobody can take the agent,
  // because what is still locked with the old keys would be lost.
  if (action === "ready") {
    const result = await env.DB.prepare("UPDATE mailboxes SET transfer_ready = 1 WHERE name = ? AND transfer_to IS NOT NULL").bind(mailbox).run();
    return result.meta.changes ? json({ ready: true }) : json({ error: "This agent is not being handed over" }, 409);
  }
  if (action === "accept") {
    const { wallet, boxKey, authKey, issuedAt, signature } = input;
    if (!WALLET.test(wallet ?? "") || !BOX_KEY.test(boxKey ?? "") || !AUTH_KEY.test(authKey ?? "") || typeof signature !== "string") return json({ error: "Invalid request" }, 400);
    if (!Number.isInteger(issuedAt) || Math.abs(Date.now() - issuedAt) > CLAIM_WINDOW_MS) return json({ error: "Signature expired" }, 400);
    const message = claimMessage({ domain: env.MAIL_DOMAIN, name: mailbox, boxKey, authKey, issuedAt });
    if (!(await verifyMessage({ address: wallet, message, signature }).catch(() => false))) return json({ error: "Wallet signature does not match" }, 401);
    try { seal(new Uint8Array(1), boxKey, "test"); } catch { return json({ error: "Invalid request" }, 400); }
    const taker = wallet.toLowerCase();
    if (!row.transfer_to) return json({ error: "This agent is not being handed over" }, 409);
    if (row.transfer_ready !== 1) return json({ error: "The old owner's computer is still locking everything for the hand-over. Try again in a few minutes" }, 409);
    if (taker !== row.transfer_to && taker !== row.wallet) return json({ error: "This agent is being handed to another wallet" }, 403);
    // The new wallet needs room for one more agent. The old wallet taking it back always has room, and stays as it was.
    const result = await env.DB.prepare(
      `UPDATE mailboxes SET wallet = ?1, box_key = ?2, auth_key = ?3, transfer_to = NULL, transfer_at = NULL, transfer_note = NULL, stopped_at = CASE WHEN wallet = ?1 THEN stopped_at END
       WHERE name = ?4 AND transfer_to IS NOT NULL AND transfer_ready = 1 AND (wallet = ?1 OR (SELECT COUNT(*) FROM mailboxes WHERE wallet = ?1) < ${ALLOWANCE})`,
    ).bind(taker, boxKey, authKey, mailbox).run();
    if (!result.meta.changes) return json({ error: "This wallet has no room for another agent. Buy a pack on the Valid page first" }, 409);
    return json({ address: `${mailbox}@${env.MAIL_DOMAIN}`, wallet: taker });
  }
  return json({ error: "Not found" }, 404);
}

const registered = (name, env) => env.DB.prepare(
  `SELECT wallet, agent_id, stopped_at, no_id, EXISTS (SELECT 1 FROM sponsorships WHERE mailbox = name) AS started
   FROM mailboxes LEFT JOIN identities ON mailbox = name WHERE name = ?`,
).bind(name).first();

// The profile that an agent's entry in the registry points at. Public, like the address itself.
async function agentProfile(name, env) {
  const row = await registered(name, env);
  if (!row) return json({ error: "Not found" }, 404);
  if (!row.wallet) return json({ error: "This agent was let go by its owner" }, 410);
  return Response.json(profileOf(name, row.agent_id, env), { headers: { "cache-control": "public, max-age=300", "access-control-allow-origin": "*" } });
}

// What the owner's wallet registers, and the number it got. Only a registration of exactly this
// profile, by the wallet that owns the agent, counts. A second one changes nothing.
async function identity(mailbox, request, url, body, env) {
  const known = async () => {
    const row = await registered(mailbox, env);
    // "sponsored": Valid registers the ID itself after the agent is first used, and moves it to the owner,
    // unless "wanted" is false. "started": the registration is under way and can no longer be called off.
    // "holder": the wallet that has the ID token now, once there is one and the chain answers. A sponsored
    // ID counts only after it reached the owner, so a move under way never shows as moved away.
    const holder = row.agent_id && readsChain(env) ? await holderOf(env, row.agent_id) : null;
    return { uri: env.SERVER_URL ? profileUri(env, mailbox) : `${url.origin}/agents/${mailbox}.json`, sponsored: sponsoring(env), wanted: !row.no_id, started: Boolean(row.started), wallet: row.wallet, registry: REGISTRY, chain: CHAIN_ID, agentId: row.agent_id ?? null, holder, open: readsChain(env), stopped: row.stopped_at !== null, short: await standing(env, row.wallet) };
  };
  const now = await known();
  if (request.method === "PUT") {
    const { wanted } = (() => { try { return JSON.parse(new TextDecoder().decode(body)) ?? {}; } catch { return {}; } })();
    if (typeof wanted !== "boolean") return json({ error: "Invalid request" }, 400);
    if (now.agentId || now.started) return json({ error: "This ID is already on Robinhood Chain, and stays there for good" }, 409);
    await env.DB.prepare("UPDATE mailboxes SET no_id = ? WHERE name = ?").bind(wanted ? 0 : 1, mailbox).run();
    return json(await known());
  }
  if (request.method === "GET" || (request.method === "POST" && now.agentId)) return json(now);
  if (request.method !== "POST") return json({ error: "Not found" }, 404);
  const { tx } = (() => { try { return JSON.parse(new TextDecoder().decode(body)) ?? {}; } catch { return {}; } })();
  if (!TX.test(tx)) return json({ error: "Invalid request" }, 400);
  if (!now.open) return json({ error: "Not found" }, 404);
  if (!(await takeTurn(request, env, "identity", PAYMENT_CHECKS_PER_DAY))) return json({ error: "Too many checks from this connection today. Try again tomorrow" }, 429);
  const receipt = await receiptOf(tx, env.RPC_URL).catch(() => undefined);
  if (receipt === undefined) return json({ error: "Robinhood Chain does not answer right now. Try again in a minute" }, 503);
  if (receipt === null) return json(now, 202); // Not in a block yet.
  const agentId = agentIdIn(receipt, now);
  if (!agentId) return json({ error: `This transaction did not register ${mailbox} from the wallet that owns it` }, 400);
  await env.DB.prepare("INSERT OR IGNORE INTO identities (mailbox, agent_id, tx, registered_at) VALUES (?, ?, ?, ?)").bind(mailbox, agentId, tx, Date.now()).run();
  return json(await known());
}

const SESSIONS_PER_DAY = 50;
const LET_GO_PER_DAY = 20;

// The wallet lets the agent go: first the row loses the wallet and keys, so nothing opens it from that moment on,
// then everything stored for it is deleted. The ID on Robinhood Chain and the past seals stay, they are public anyway.
// False when the wallet no longer owns it.
async function letGo(name, wallet, env) {
  const taken = await env.DB.prepare(
    `UPDATE mailboxes SET wallet = '', box_key = '', auth_key = '', stopped_at = NULL, no_id = 1, transfer_to = NULL, transfer_at = NULL, transfer_note = NULL, transfer_ready = 0
     WHERE name = ? AND wallet = ?`,
  ).bind(name, wallet).run();
  if (!taken.meta.changes) return false;
  const { results } = await env.DB.prepare("SELECT id FROM messages WHERE mailbox = ?").bind(name).all();
  const keys = results.map(({ id }) => objectKey(name, id));
  for (let i = 0; i < keys.length; i += 1000) await env.MAIL.delete(keys.slice(i, i + 1000)); // R2 takes up to 1000 at once.
  for (const table of ["messages", "replies", ...Object.keys(LOCKED), "approvals", "couriers", "own_addresses", "seal_inputs"]) {
    await env.DB.prepare(`DELETE FROM ${table} WHERE mailbox = ?`).bind(name).run();
  }
  return true;
}

// The website's account page. Only the website's own address may read the answers in a browser.
async function account(request, url, env) {
  const origin = request.headers.get("origin");
  const allowed = (env.SITE_ORIGIN ?? "").split(",").includes(origin);
  const cors = allowed ? { "access-control-allow-origin": origin, "access-control-allow-headers": "authorization, content-type", "access-control-allow-methods": "GET, POST", vary: "origin" } : {};
  const answer = (body, status = 200) => Response.json(body, { status, headers: { "cache-control": "no-store", ...cors } });
  if (request.method === "OPTIONS") return new Response(null, { status: allowed ? 204 : 403, headers: cors });
  if (request.method === "POST" && url.pathname === "/account/session") {
    if (Number(request.headers.get("content-length")) > MAX_BODY_BYTES) return answer({ error: "Request is too large" }, 413);
    if (!(await takeTurn(request, env, "session", SESSIONS_PER_DAY))) return answer({ error: "Too many sign-ins from this connection today. Try again tomorrow" }, 429);
    const { status, body } = await startSession((await request.json().catch(() => null)) ?? {}, env, tag);
    return answer(body, status);
  }
  if (request.method === "POST" && url.pathname === "/account/let-go") {
    if (Number(request.headers.get("content-length")) > MAX_BODY_BYTES) return answer({ error: "Request is too large" }, 413);
    if (!(await takeTurn(request, env, "let-go", LET_GO_PER_DAY))) return answer({ error: "Too many tries from this connection today. Try again tomorrow" }, 429);
    const asked = (await request.json().catch(() => null)) ?? {};
    const owner = await letGoOwner(asked, env);
    if (!owner.wallet) return answer(owner.body, owner.status);
    return (await letGo(asked.name, owner.wallet, env)) ? answer({ name: asked.name }) : answer({ error: "This agent changed hands. Reload the page" }, 409);
  }
  if (request.method === "GET" && url.pathname === "/account") {
    const wallet = await walletOf(request.headers.get("authorization"), env, tag);
    return wallet ? answer(await accountOf(wallet, env)) : answer({ error: "Sign in again" }, 401);
  }
  return answer({ error: "Not found" }, 404);
}

const proofFor = (env) => async (domain, wallet) => `valid-${(await tag(env, "domain", domain, wallet)).slice(0, 32)}`;

// The agent's address on its owner's domain. Only the owner's page asks for these.
async function ownAddress(mailbox, action, body, request, env) {
  const turn = (kind, limit) => takeTurn(request, env, kind, limit);
  const input = () => { try { return JSON.parse(new TextDecoder().decode(body))?.address; } catch { return undefined; } };
  const todo = {
    "GET ": async () => ({ status: 200, body: await describe(env, mailbox) }),
    "PUT ": () => setAddress(env, mailbox, input(), { proofFor: proofFor(env), takeTurn: turn }),
    "DELETE ": () => removeAddress(env, mailbox),
    "POST check": async () => ((await turn("check", CHECKS_PER_DAY)) ? checkDomain(env, mailbox) : { status: 429, body: { error: "Too many checks from this connection today. Try again tomorrow" } }),
    "POST pay": () => payForYear(env, mailbox),
  }[`${request.method} ${action ?? ""}`];
  const answer = todo ? await todo() : { status: 404, body: { error: "Not found" } };
  return json(answer.body, answer.status);
}

// Every hour, in this order: the $VALID balances that agents depend on (holders.mjs), so a stopped agent gets
// no ID in the same run; the IDs Valid pays for (sponsor.mjs); then the seal of what changed (seal.mjs).
// One failing part does not hold up the others.
// The phone page reads a locked question and sends the signed answer, from the website.
async function phonePage(request, url, env) {
  const origin = request.headers.get("origin");
  const allowed = (env.SITE_ORIGIN ?? "").split(",").includes(origin);
  const cors = allowed ? { "access-control-allow-origin": origin, "access-control-allow-headers": "content-type", "access-control-allow-methods": "GET, POST", vary: "origin" } : {};
  const answer = ([status, body]) => Response.json(body, { status, headers: { "cache-control": "no-store", ...cors } });
  if (request.method === "OPTIONS") return new Response(null, { status: allowed ? 204 : 403, headers: cors });
  const [, , name, id, ...rest] = url.pathname.split("/");
  if (rest.length || !/^[a-z0-9-]{3,30}$/.test(name ?? "")) return answer([404, { error: "Not found" }]);
  if (request.method === "GET") return answer(await publicApproval(env, name, id));
  if (request.method !== "POST") return answer([404, { error: "Not found" }]);
  if (Number(request.headers.get("content-length")) > 2_000) return answer([413, { error: "Request is too large" }]);
  if (!(await takeTurn(request, env, "answer", 300))) return answer([429, { error: "Too many answers from this connection today" }]);
  return answer(await answerApproval(env, name, id, await request.json().catch(() => null)));
}

async function hourly(env, time) {
  for (const [part, run] of [["holder check", dailyCheck], ["sponsored IDs", sponsorIds], ["seal", sealHour], ["old phone questions", cleanApprovals], ["old trial inboxes", cleanTries]]) {
    await run(env, time).catch((error) => console.error(`${part} failed`, error.message));
  }
}

// The inbox on /try/. No signature: the address is random, and what comes back is locked for the visitor's key.
async function tryRoute(request, url, env) {
  const [, , name, part, ...rest] = url.pathname.split("/");
  const { method } = request;
  if (rest.length || (name !== undefined && !isTryName(name))) return json({ error: "Not found" }, 404);
  if (method === "POST" && name === undefined) {
    if (!(Number(request.headers.get("content-length") ?? NaN) <= MAX_BODY_BYTES)) return json({ error: "Request is too large" }, 413);
    if (!(await takeTurn(request, env, "try", TRIES_PER_DAY))) return json({ error: "Too many trial inboxes from this connection today. Try again tomorrow" }, 429);
    const [status, body] = await startTry(env, await request.json().catch(() => null));
    return json(body, status);
  }
  if (name && method === "POST" && part === "sample") { const [status, body] = await sampleTry(env, name); return json(body, status); }
  if (name && method === "GET" && part === undefined) { const [status, body] = await listTry(env, name); return json(body, status); }
  if (name && method === "GET" && UUID.test(part)) {
    const sealed = await storedTry(env, name, part);
    return sealed ? new Response(sealed, { headers: { "content-type": "application/octet-stream", "cache-control": "no-store" } }) : json({ error: "Not found" }, 404);
  }
  return json({ error: "Not found" }, 404);
}

async function route(request, env) {
  secretOf(env);
  const url = new URL(request.url);
  if (request.method === "GET" && url.pathname === "/stats") return stats(env);
  const profile = request.method === "GET" && /^\/agents\/([a-z0-9-]{3,30})\.json$/.exec(url.pathname);
  if (profile) return agentProfile(profile[1], env);
  if (url.pathname === "/account" || url.pathname.startsWith("/account/")) return account(request, url, env);
  if (url.pathname.startsWith("/approve/")) return phonePage(request, url, env);
  if (url.pathname === "/try" || url.pathname.startsWith("/try/")) return tryRoute(request, url, env);
  if (url.pathname === "/telegram" && request.method === "POST") { const [status, body] = await telegramUpdate(env, request); return json(body, status); }
  const open = request.method === "POST" && { "/claim": claim, "/payments": recordPayment }[url.pathname]; // Without an address of one's own.
  const [, kind, id, ...rest] = url.pathname.split("/");
  const own = (kind === "address" && !rest.length) || (["identity", "seal"].includes(kind) && id === undefined) || (kind === "transfer" && [undefined, "start", "ready", "accept"].includes(id) && !rest.length)
    || (kind === "approvals" && /^[0-9a-f]{32}$/.test(id ?? "") && !rest.length) || (kind === "courier" && [undefined, "start"].includes(id) && !rest.length);
  if (!open && !own && (!["messages", "replies", ...Object.keys(LOCKED)].includes(kind) || rest.length || (id !== undefined && !UUID.test(id)))) return json({ error: "Not found" }, 404);
  const length = request.headers.get("content-length");
  if (request.body && length === null) return json({ error: "Length is missing" }, 411);
  const relocking = kind === "messages" && request.method === "PUT";
  if (Number(length) > (relocking ? MAX_EMAIL_BYTES + 64 * 1024 : MAX_BODY_BYTES)) return json({ error: "Request is too large" }, 413);
  if (open) return open(request, env);

  const body = new Uint8Array(await request.arrayBuffer());
  const agent = await authenticate(request, url, body, env);
  if (!agent) return json({ error: "Not allowed" }, 401);
  const mailbox = agent.name;
  // The owner's page still sees why. Nothing else works until the wallet has room for it again.
  // A hand-over still works, so an agent of a full wallet can go to one with room. While it runs, nothing but the
  // owner's program has the transfer code, and it needs to read and lock again what is stored.
  const relock = agent.handing && ["messages", ...Object.keys(LOCKED)].includes(kind) && ["GET", "PUT"].includes(request.method);
  if (agent.stopped && !(kind === "identity" && request.method === "GET") && kind !== "transfer" && !relock) return json({ error: STOPPED, stopped: true }, 403);

  if (kind === "identity") return identity(mailbox, request, url, body, env);
  if (kind === "seal") return sealRoute(mailbox, request, body, env);
  if (kind === "transfer") return transfer(mailbox, id, request, body, env);
  if (kind === "approvals") { const [status, value] = await (request.method === "PUT" ? putApproval(env, mailbox, id, body) : request.method === "GET" ? getApproval(env, mailbox, id) : [404, { error: "Not found" }]); return json(value, status); }
  if (kind === "courier") { const [status, value] = await (request.method === "POST" && id === "start" ? startCourier(env, mailbox) : request.method === "GET" && !id ? courierOf(env, mailbox) : request.method === "DELETE" && !id ? removeCourier(env, mailbox) : [404, { error: "Not found" }]); return json(value, status); }
  if (own) return ownAddress(mailbox, id, body, request, env);
  if (kind === "messages" && request.method === "GET") return id ? readMessage(mailbox, id, env) : listMessages(mailbox, url.searchParams, env);
  if (kind === "messages" && request.method === "DELETE" && id) return deleteMessage(mailbox, id, env);
  if (relocking && id) return relockMessage(mailbox, id, body, env);
  if (kind === "replies" && request.method === "PUT" && id) return sendReply(mailbox, id, body, env);
  if (Object.hasOwn(LOCKED, kind)) {
    if (request.method === "GET" && !id) return listLocked(kind, mailbox, env);
    if (request.method === "PUT" && id) return saveLocked(kind, mailbox, id, body, env);
    if (request.method === "DELETE" && id) return deleteLocked(kind, mailbox, id, env);
  }
  return json({ error: "Not found" }, 404);
}

// The website talks to the same API as the owner's program, in the owner's browser. Every request about an agent is
// still signed with that agent's keys, which only the owner's tab or computer has, so this lets nobody else in.
// The account and phone pages answer with their own, narrower headers.
const SITE_CORS = { "access-control-allow-headers": "content-type, x-mailbox, x-time, x-signature", "access-control-allow-methods": "GET, POST, PUT, DELETE", "access-control-expose-headers": "x-preview", "access-control-max-age": "600", vary: "origin" };
const siteOrigin = (request, env) => { const origin = request.headers.get("origin"); return origin && (env.SITE_ORIGIN ?? "").split(",").includes(origin) ? origin : null; };
const ownHeaders = (path) => path === "/account" || path.startsWith("/account/") || path.startsWith("/approve/");

export default {
  async fetch(request, env) {
    const origin = siteOrigin(request, env);
    const path = new URL(request.url).pathname;
    if (ownHeaders(path)) return route(request, env);
    if (request.method === "OPTIONS") return new Response(null, { status: origin ? 204 : 403, headers: origin ? { ...SITE_CORS, "access-control-allow-origin": origin } : {} });
    const response = await route(request, env);
    if (!origin) return response;
    const shared = new Response(response.body, response);
    for (const [key, value] of Object.entries({ ...SITE_CORS, "access-control-allow-origin": origin })) shared.headers.set(key, value);
    return shared;
  },

  async scheduled(controller, env, ctx) {
    ctx.waitUntil(hourly(env, controller.scheduledTime));
  },

  async email(message, env) {
    if (message.rawSize > MAX_EMAIL_BYTES) return message.setReject("Message is too large");
    const [name, domain] = message.to.toLowerCase().split("@");
    const raw = new Uint8Array(await new Response(message.raw).arrayBuffer());
    if (domain === env.MAIL_DOMAIN && isTryName(name)) {
      const refused = await receiveTry(env, name, raw);
      return refused ? message.setReject(refused) : undefined;
    }
    // Only the proven sender can be answered. A Reply-To is free text, and could point at anyone.
    const to = provenSender(raw);
    const id = crypto.randomUUID();
    const now = Date.now();
    // Counted per day and per mailbox under a tag that says nothing without the server's secret.
    // Forwarded email all comes from the forwarder, so the proven sender is counted when there is one.
    const sentFrom = (to ?? message.from).toLowerCase().split("@").at(-1);
    const sender = await tag(env, "sender", name, getDomain(sentFrom) ?? sentFrom, dayOf(now));
    const mailbox = domain === env.MAIL_DOMAIN
      ? await env.DB.prepare(
        `SELECT name, box_key, COUNT(id) AS total, COALESCE(SUM(size), 0) AS bytes, COALESCE(SUM(sender = ?2), 0) AS same
         FROM mailboxes LEFT JOIN messages ON mailbox = name WHERE name = ?1 AND ${OWNED} GROUP BY name`,
      ).bind(name, sender).first()
      : null;
    if (!mailbox) return message.setReject("Address not found");
    if (mailbox.same >= DAILY_FROM_ONE_DOMAIN) return message.setReject("Too many messages from this sender today");
    if (mailbox.total >= MAX_MESSAGES || mailbox.bytes + message.rawSize > MAX_MAILBOX_BYTES) return message.setReject("Mailbox is full");

    const header = (key) => (message.headers.get(key) ?? "").slice(0, MAX_HEADER);
    const until = now + PASS_MS;
    const reply = to && to.toLowerCase() !== `${name}@${domain}` ? { to, until, pass: await tag(env, "reply", name, id, until, to) } : undefined;
    await store(mailbox, id, raw, { from: header("from") || message.from, subject: header("subject"), reply }, { sender }, env);
    await noteArrival(env, name, ["to", "cc"].map((key) => message.headers.get(key) ?? "").join(" "));
  },
};
