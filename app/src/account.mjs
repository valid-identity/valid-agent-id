// The owner's account on the website: which agents a wallet has, and how far each one is.
// Signing in only proves the wallet. Nothing here can open email, logins or notes: those keys
// are made from a different signature, on the owner's own computer.
import { verifyMessage } from "viem";
import { ALLOWANCE, holdersOn, standing } from "./holders.mjs";

const SESSION_MS = 24 * 60 * 60_000;
const SIGN_WINDOW_MS = 5 * 60_000;
const WALLET = /^0x[0-9a-f]{40}$/;

export const accountMessage = ({ domain, wallet, issuedAt }) =>
  `Sign in to Valid with ${wallet}\n\nThis shows your agents on ${domain}. It opens no email or logins, and moves no money.\nTime: ${issuedAt}`;

// Letting an agent go deletes everything it holds and frees its place on the wallet. The name stays taken for good,
// so nobody else can get the email meant for it, like a password reset.
export const letGoMessage = ({ domain, name, issuedAt }) =>
  `Let go of ${name}@${domain} for good\n\nThe email, logins and memory of ${name} are deleted and can't come back. Nobody gets the name again. This moves no money.\nTime: ${issuedAt}`;

// The wallet that owns the agent signed exactly this, a few minutes ago. Answers that wallet, or why not.
export async function letGoOwner({ name, issuedAt, signature }, env) {
  if (typeof name !== "string" || !/^[a-z0-9-]{3,30}$/.test(name) || typeof signature !== "string") return { status: 400, body: { error: "Invalid request" } };
  if (!Number.isInteger(issuedAt) || Math.abs(Date.now() - issuedAt) > SIGN_WINDOW_MS) return { status: 400, body: { error: "Signature expired" } };
  const row = await env.DB.prepare("SELECT wallet FROM mailboxes WHERE name = ?").bind(name).first();
  if (!row?.wallet) return { status: 404, body: { error: "No such agent" } };
  const message = letGoMessage({ domain: env.MAIL_DOMAIN, name, issuedAt });
  if (!(await verifyMessage({ address: row.wallet, message, signature }).catch(() => false))) return { status: 401, body: { error: "Only the wallet that owns this agent can let it go" } };
  return { wallet: row.wallet };
}

// "tag" is the server's keyed hash. A session is the wallet, when it ends, and the tag of both,
// so the server keeps nothing for it and a changed wallet or time no longer matches.
export async function startSession({ wallet, issuedAt, signature }, env, tag) {
  const owner = String(wallet ?? "").toLowerCase();
  if (!WALLET.test(owner) || typeof signature !== "string") return { status: 400, body: { error: "Invalid request" } };
  if (!Number.isInteger(issuedAt) || Math.abs(Date.now() - issuedAt) > SIGN_WINDOW_MS) return { status: 400, body: { error: "Signature expired" } };
  const message = accountMessage({ domain: env.MAIL_DOMAIN, wallet: owner, issuedAt });
  if (!(await verifyMessage({ address: owner, message, signature }).catch(() => false))) return { status: 401, body: { error: "Wallet signature does not match" } };
  const until = Date.now() + SESSION_MS;
  return { status: 200, body: { token: `${owner}.${until}.${await tag(env, "session", owner, until)}`, until } };
}

// Compared in full every time, so the answer time says nothing about how much of a tag was right.
const same = (a, b) => a.length === b.length && [...a].reduce((diff, c, i) => diff | (c.charCodeAt(0) ^ b.charCodeAt(i)), 0) === 0;

export async function walletOf(header, env, tag) {
  const [owner, until, mac = ""] = (header ?? "").replace(/^Bearer /, "").split(".");
  if (!WALLET.test(owner ?? "") || !(Number(until) > Date.now())) return null;
  return same(mac, await tag(env, "session", owner, Number(until))) ? owner : null;
}

// Only what the server knows anyway: names, dates and counts, never what is inside.
export async function accountOf(wallet, env) {
  const { results } = await env.DB.prepare(
    `SELECT name, created_at AS since, active_day AS activeDay, agent_id AS agentId, stopped_at IS NOT NULL AS stopped,
       (SELECT COUNT(*) FROM messages WHERE mailbox = name AND sent = 0) AS emails,
       (SELECT COUNT(*) FROM logins WHERE mailbox = name) AS logins,
       (SELECT COUNT(*) FROM notes WHERE mailbox = name) AS notes
     FROM mailboxes LEFT JOIN identities ON mailbox = name WHERE wallet = ? ORDER BY created_at, name`,
  ).bind(wallet).all();
  const { allowance } = await env.DB.prepare(`SELECT ${ALLOWANCE} AS allowance`).bind(wallet).first();
  // The $VALID part shows only once the token exists.
  const holding = holdersOn(env) ? await env.DB.prepare("SELECT agents, domain = 1 AS domain, checked_at AS checkedAt FROM holdings WHERE wallet = ? AND checked_at IS NOT NULL").bind(wallet).first() : null;
  return {
    wallet,
    agents: results.map((agent) => ({ ...agent, stopped: Boolean(agent.stopped), address: `${agent.name}@${env.MAIL_DOMAIN}` })),
    allowance,
    ...(holdersOn(env) && { holding: holding ? { ...holding, domain: Boolean(holding.domain) } : null }),
    short: await standing(env, wallet),
  };
}
