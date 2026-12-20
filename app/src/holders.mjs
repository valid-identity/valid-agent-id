// How many agents a wallet may use, and what happens when it has more. Everyone has one free agent and
// every pack adds to it. Holders of $VALID get agents without paying: 1M for 2, 5M for 5, 10M for 10, and
// from 5M also answering from an own domain. The balance is read from Robinhood Chain once a day.
// A wallet that drops below its tier gets a day to fix it. Then its newest extra agents are stopped:
// the AI app can't use them, but email still arrives and logins and memory are kept. The first agent is
// never stopped. Everything is back on as soon as the balance is enough again, or a pack is bought.
import { askChain, FREE_AGENTS, readsChain } from "./pay.mjs";

const HOUR_MS = 60 * 60_000;
export const GRACE_MS = 24 * HOUR_MS;
const RECHECK_MS = 23 * HOUR_MS; // Once a day, give or take the hour between two runs.
const FRESH_MS = 60_000; // A claim reads the balance again only when the last read is older than this.
const WALLETS_PER_RUN = 200; // Each one is a question to the chain.
const DECIMALS = 18n; // Tokens made on the launchpads of Robinhood Chain use 18.
export const TIERS = [
  { hold: 10_000_000, agents: 10, domain: true },
  { hold: 5_000_000, agents: 5, domain: true },
  { hold: 1_000_000, agents: 2, domain: false },
];
const NO_TIER = { hold: 0, agents: 0, domain: false };

// Off until the token exists. Then the owner sets VALID_TOKEN to its address.
export const holdersOn = (env) => /^0x[0-9a-fA-F]{40}$/.test(env.VALID_TOKEN ?? "") && readsChain(env);
export const tierOf = (balance) => TIERS.find(({ hold }) => balance >= BigInt(hold) * 10n ** DECIMALS) ?? NO_TIER;

// "?1" is the wallet.
export const ALLOWANCE = `MAX(${FREE_AGENTS}, COALESCE((SELECT agents FROM holdings WHERE wallet = ?1), 0)) + COALESCE((SELECT SUM(agents) FROM payments WHERE wallet = ?1 AND kind = 'agent'), 0)`;

export async function balanceOf(env, wallet) {
  const data = `0x70a08231${wallet.slice(2).toLowerCase().padStart(64, "0")}`;
  return BigInt(await askChain(env.RPC_URL, "eth_call", [{ to: env.VALID_TOKEN, data }, "latest"]));
}

// Reads the balance and keeps only the tier it gives. A chain that does not answer changes nothing,
// so nobody loses an agent because of it.
export async function readHolding(env, wallet, now = Date.now()) {
  if (!holdersOn(env)) return null;
  const balance = await balanceOf(env, wallet).catch(() => null);
  if (balance === null) return null;
  const tier = tierOf(balance);
  await env.DB.prepare(
    `INSERT INTO holdings (wallet, agents, domain, checked_at) VALUES (?1, ?2, ?3, ?4)
     ON CONFLICT (wallet) DO UPDATE SET agents = ?2, domain = ?3, checked_at = ?4`,
  ).bind(wallet, tier.agents, tier.domain ? 1 : 0, now).run();
  return tier;
}

// A claim over the allowance reads the balance first, so a new holder does not wait for the daily run.
// "mayAsk" says whether this connection may still ask the chain today.
export async function freshHolding(env, wallet, mayAsk, now = Date.now()) {
  if (!holdersOn(env)) return null;
  const row = await env.DB.prepare("SELECT checked_at FROM holdings WHERE wallet = ?").bind(wallet).first();
  return (row?.checked_at ?? 0) < now - FRESH_MS && (await mayAsk()) ? readHolding(env, wallet, now) : null;
}

// Puts the wallet's agents in line with its allowance: the oldest ones up to the allowance are on.
// The rest stay on during the grace day, then they are stopped.
export async function settle(env, wallet, now = Date.now()) {
  const { allowance } = await env.DB.prepare(`SELECT ${ALLOWANCE} AS allowance`).bind(wallet).first();
  const { results } = await env.DB.prepare("SELECT name FROM mailboxes WHERE wallet = ? ORDER BY created_at, name").bind(wallet).all();
  const extra = results.slice(allowance).map(({ name }) => name);
  await env.DB.prepare("UPDATE mailboxes SET stopped_at = NULL WHERE wallet = ? AND stopped_at IS NOT NULL AND name NOT IN (SELECT value FROM json_each(?))").bind(wallet, JSON.stringify(extra)).run();
  if (!extra.length) {
    await env.DB.prepare("UPDATE holdings SET short_since = NULL WHERE wallet = ?").bind(wallet).run();
    return;
  }
  const { since } = await env.DB.prepare("INSERT INTO holdings (wallet, short_since) VALUES (?1, ?2) ON CONFLICT (wallet) DO UPDATE SET short_since = COALESCE(short_since, ?2) RETURNING short_since AS since").bind(wallet, now).first();
  if (now - since < GRACE_MS) return;
  await env.DB.prepare("UPDATE mailboxes SET stopped_at = ?2 WHERE wallet = ?1 AND stopped_at IS NULL AND name IN (SELECT value FROM json_each(?3))").bind(wallet, now, JSON.stringify(extra)).run();
}

// Every hour. Wallets that only have their agents because of $VALID are read once a day; a wallet that
// is short is read every hour, so it is stopped soon after the grace day and back on soon after a top-up.
export async function dailyCheck(env, now = Date.now()) {
  if (!holdersOn(env)) return;
  const { results } = await env.DB.prepare(
    `SELECT m.wallet FROM mailboxes m LEFT JOIN holdings h ON h.wallet = m.wallet
     WHERE m.wallet <> '' AND (COALESCE(h.checked_at, 0) < ?2 OR h.short_since IS NOT NULL)
     GROUP BY m.wallet
     HAVING COUNT(*) > ?1 + COALESCE((SELECT SUM(agents) FROM payments p WHERE p.wallet = m.wallet AND kind = 'agent'), 0)
     ORDER BY MAX(COALESCE(h.checked_at, 0)) LIMIT ?3`,
  ).bind(FREE_AGENTS, now - RECHECK_MS, WALLETS_PER_RUN).all();
  for (const { wallet } of results) {
    if (await readHolding(env, wallet, now)) await settle(env, wallet, now);
  }
}

// For the owner's pages. Only set while something is wrong.
export async function standing(env, wallet) {
  const row = await env.DB.prepare("SELECT short_since AS since FROM holdings WHERE wallet = ?").bind(wallet).first();
  return row?.since ? { shortSince: row.since, stopsAt: row.since + GRACE_MS } : null;
}
