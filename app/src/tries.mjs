// The inbox on /try/ that needs no wallet. The visitor's browser makes the key and keeps it, and the server only gets
// the public half. Emails are locked exactly like those of an agent, so whoever asks for one gets the locked bytes.
// The address is random, works for an hour, and can't send. It is no agent, so the public numbers don't count it.
import { bytesToHex, seal } from "./crypto.mjs";

const HOUR_MS = 60 * 60_000;
const MAX_OPEN = 1_000; // Everyone together, so a crowd can't fill the database.
const MAX_EMAILS = 5;
const MAX_BYTES = 256 * 1024;
const BOX_KEY = /^[0-9a-f]{2432}$/;
const LETTERS = "abcdefghjkmnpqrstuvwxyz023456789";
const NAME = /^try-[a-z0-9]{10}$/;
export const TRIES_PER_DAY = 20;
export const isTryName = (name) => NAME.test(name);

const newName = () => `try-${[...crypto.getRandomValues(new Uint8Array(10))].map((byte) => LETTERS[byte % 32]).join("")}`;
const current = (env, name) => env.DB.prepare("SELECT name, box_key, made_at FROM tries WHERE name = ? AND made_at > ?").bind(name, Date.now() - HOUR_MS).first();

// Runs every hour and before each new inbox.
export async function cleanTries(env) {
  const old = Date.now() - HOUR_MS;
  await env.DB.prepare("DELETE FROM try_emails WHERE inbox IN (SELECT name FROM tries WHERE made_at <= ?)").bind(old).run();
  await env.DB.prepare("DELETE FROM tries WHERE made_at <= ?").bind(old).run();
}

export async function startTry(env, input) {
  const boxKey = input?.boxKey;
  if (typeof boxKey !== "string" || !BOX_KEY.test(boxKey)) return [400, { error: "Invalid request" }];
  try { seal(new Uint8Array(1), boxKey, "test"); } catch { return [400, { error: "Invalid request" }]; }
  await cleanTries(env);
  const name = newName();
  const now = Date.now();
  const made = await env.DB.prepare(
    "INSERT INTO tries (name, box_key, made_at) SELECT ?1, ?2, ?3 WHERE (SELECT COUNT(*) FROM tries) < ?4 AND NOT EXISTS (SELECT 1 FROM mailboxes WHERE name = ?1)",
  ).bind(name, boxKey, now, MAX_OPEN).run();
  if (!made.meta.changes) return [503, { error: "Too many people are trying this right now. Try again in a few minutes" }];
  return [201, { name, address: `${name}@${env.MAIL_DOMAIN}`, until: now + HOUR_MS }];
}

export async function listTry(env, name) {
  const inbox = await current(env, name);
  if (!inbox) return [404, { error: "This inbox is gone. It worked for an hour" }];
  const { results } = await env.DB.prepare("SELECT id, received_at, size FROM try_emails WHERE inbox = ? ORDER BY received_at DESC, id").bind(name).all();
  return [200, { until: inbox.made_at + HOUR_MS, emails: results }];
}

// The stored bytes as they are. Null when there is nothing.
export async function storedTry(env, name, id) {
  if (!(await current(env, name))) return null;
  const row = await env.DB.prepare("SELECT sealed FROM try_emails WHERE inbox = ? AND id = ?").bind(name, id).first();
  return row && new Uint8Array(row.sealed);
}

// Locks and stores one email. Returns why not, or null.
export async function receiveTry(env, name, raw) {
  const inbox = await current(env, name);
  if (!inbox) return "Address not found";
  if (raw.length > MAX_BYTES) return "This trial inbox takes emails up to 256 KB";
  const id = crypto.randomUUID();
  const stored = await env.DB.prepare("INSERT INTO try_emails (id, inbox, received_at, size, sealed) SELECT ?1, ?2, ?3, ?4, ?5 WHERE (SELECT COUNT(*) FROM try_emails WHERE inbox = ?2) < ?6")
    .bind(id, name, Date.now(), raw.length, seal(raw, inbox.box_key, `${id}/raw`), MAX_EMAILS).run();
  return stored.meta.changes ? null : `This trial inbox holds ${MAX_EMAILS} emails`;
}

// For visitors without an email app at hand. Only the delivery is skipped: it is locked and stored like any other.
export async function sampleTry(env, name) {
  const raw = [
    `From: Valid sample <sample@${env.MAIL_DOMAIN}>`, `To: ${name}@${env.MAIL_DOMAIN}`, "Subject: Your table for Friday",
    `Date: ${new Date().toUTCString()}`, "MIME-Version: 1.0", "Content-Type: text/plain; charset=utf-8", "",
    "Hi, your table for two is booked for Friday at 7:30 PM. Your booking code is 4821.", "", "This is a sample email from the Valid website.",
  ].join("\r\n");
  const refused = await receiveTry(env, name, new TextEncoder().encode(raw));
  return refused ? [refused === "Address not found" ? 404 : 409, { error: refused }] : [201, { ok: true }];
}
