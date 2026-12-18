// An address on a domain of the owner, such as admin@protela.com. Email to it is forwarded here by the
// owner's own provider, which is free and needs nothing from us. Answering from it needs proof, and is paid
// per domain and year, or included for wallets holding 5M $VALID. That part only exists while we can send from other domains.
import { getDomain } from "tldts";
import { payment, sellsDomains } from "./pay.mjs";
import { canSendFromDomains, domainSigned, forgetDomain, hasRecord, registerDomain } from "./provider.mjs";
import { isAddress } from "./sender.mjs";

const DAY_MS = 24 * 60 * 60_000;
const YEAR_MS = 365 * DAY_MS;
const RENEW_MS = 60 * DAY_MS; // Paying again is possible in the last two months, so nobody pays twice by accident.
const UNPROVEN_MS = 7 * DAY_MS;
const NEW_DOMAINS_PER_DAY = 5; // For one internet connection. Each one takes a place at Amazon.
export const CHECKS_PER_DAY = 200;

const PROOF = "_valid";
const refuse = (error, status = 400) => ({ status, body: { error } });
const paidUntil = async (env, domain, wallet) => (await env.DB.prepare("SELECT MAX(ends_at) AS until FROM payments WHERE used_for = ? AND wallet = ?").bind(domain, wallet).first())?.until ?? 0;

const ownRow = (env, mailbox) => env.DB.prepare(
  `SELECT address, o.domain, arrived_at, m.wallet, tokens, proof, proven_at FROM own_addresses o JOIN mailboxes m ON m.name = o.mailbox LEFT JOIN domains d ON d.domain = o.domain AND d.wallet = m.wallet WHERE o.mailbox = ?`,
).bind(mailbox).first();

export async function describe(env, mailbox) {
  const row = await ownRow(env, mailbox);
  const offer = canSendFromDomains(env) ? { offered: true, price: env.DOMAIN_PRICE } : { offered: false };
  if (!row) return offer;
  const { address, domain, wallet } = row;
  const until = await paidUntil(env, domain, wallet);
  const included = Boolean((await env.DB.prepare("SELECT domain FROM holdings WHERE wallet = ?").bind(wallet).first())?.domain);
  return {
    ...offer, address, domain, included,
    arrived: Boolean(row.arrived_at), proven: Boolean(row.proven_at), paidUntil: until,
    canReply: offer.offered && Boolean(row.proven_at) && (included || until > Date.now()),
    canPay: offer.offered && Boolean(row.proven_at) && !included && until < Date.now() + RENEW_MS,
    records: !row.tokens ? [] : [
      { type: "TXT", name: `${PROOF}.${domain}`, value: row.proof },
      ...JSON.parse(row.tokens).map((token) => ({ type: "CNAME", name: `${token}._domainkey.${domain}`, value: `${token}.dkim.amazonses.com` })),
    ],
  };
}

export async function setAddress(env, mailbox, input, { proofFor, takeTurn }) {
  const address = typeof input === "string" ? input.trim().toLowerCase() : "";
  const domain = address.split("@")[1];
  if (!isAddress(address) || !getDomain(domain)) return refuse("This is not an email address on your own domain");
  if (domain === env.MAIL_DOMAIN || domain.endsWith(`.${env.MAIL_DOMAIN}`)) return refuse("Choose an address on a domain of your own");
  const { wallet } = await env.DB.prepare("SELECT wallet FROM mailboxes WHERE name = ?").bind(mailbox).first();
  if (await env.DB.prepare("SELECT 1 FROM own_addresses JOIN mailboxes ON name = mailbox WHERE address = ? AND wallet = ? AND mailbox <> ?").bind(address, wallet, mailbox).first()) return refuse("Another agent of yours already has this address", 409);

  if (canSendFromDomains(env) && !(await env.DB.prepare("SELECT 1 FROM domains WHERE domain = ? AND wallet = ?").bind(domain, wallet).first())) {
    if (!(await takeTurn("domain", Number(env.DOMAINS_PER_DAY ?? NEW_DOMAINS_PER_DAY)))) return refuse("Too many new domains from this connection today. Try again tomorrow", 429);
    await dropUnproven(env);
    const tokens = await registerDomain(env, domain).catch((error) => { console.error("domain not registered", error.message, error.code); });
    if (!tokens) return refuse("This domain could not be set up right now. Try again in a minute", 503);
    await env.DB.prepare("INSERT OR IGNORE INTO domains (domain, wallet, tokens, proof, added_at) VALUES (?, ?, ?, ?, ?)").bind(domain, wallet, JSON.stringify(tokens), await proofFor(domain, wallet), Date.now()).run();
  }
  await env.DB.prepare("INSERT INTO own_addresses (mailbox, address, domain) VALUES (?1, ?2, ?3) ON CONFLICT (mailbox) DO UPDATE SET address = ?2, domain = ?3, arrived_at = NULL WHERE address <> ?2").bind(mailbox, address, domain).run();
  return { status: 200, body: await describe(env, mailbox) };
}

// Domains that nobody proved would otherwise fill up our places at Amazon.
async function dropUnproven(env) {
  const old = Date.now() - UNPROVEN_MS;
  const { results } = await env.DB.prepare("SELECT domain FROM domains GROUP BY domain HAVING MAX(added_at) < ? AND COUNT(proven_at) = 0 AND domain NOT IN (SELECT used_for FROM payments WHERE used_for IS NOT NULL) LIMIT 5").bind(old).all();
  for (const { domain } of results) {
    if (!(await forgetDomain(env, domain).then(() => true, () => false))) continue;
    await env.DB.prepare("DELETE FROM own_addresses WHERE domain = ?").bind(domain).run();
    await env.DB.prepare("DELETE FROM domains WHERE domain = ?").bind(domain).run();
  }
}

// Amazon only says that somebody set up the domain for us. The proof says which wallet did.
export async function checkDomain(env, mailbox) {
  const row = await ownRow(env, mailbox);
  if (!row?.tokens || !canSendFromDomains(env)) return refuse("There is nothing to check for this address", 404);
  const { domain, wallet } = row;
  const name = `${PROOF}.${domain}`;
  let mine, signed;
  try { [mine, signed] = await Promise.all([hasRecord(env, domain, name, row.proof), domainSigned(env, domain)]); } catch { return refuse("The records could not be looked up right now. Try again in a minute", 503); }
  if (mine && signed) {
    const other = await env.DB.prepare("SELECT wallet, proof FROM domains WHERE domain = ? AND wallet <> ? AND proven_at IS NOT NULL").bind(domain, wallet).first();
    if (other && (await hasRecord(env, domain, name, other.proof).catch(() => true))) return refuse(`Another wallet uses this domain. Remove its old ${PROOF} record first`, 409);
    if (other) await env.DB.prepare("UPDATE domains SET proven_at = NULL WHERE domain = ? AND wallet = ?").bind(domain, other.wallet).run();
  }
  // Also takes the proof back when the records are gone, for a domain that has a new owner.
  await env.DB.prepare("UPDATE domains SET proven_at = ? WHERE domain = ? AND wallet = ?").bind(mine && signed ? (row.proven_at ?? Date.now()) : null, domain, wallet).run();
  return { status: 200, body: { ...(await describe(env, mailbox)), found: { proof: mine, signing: signed } } };
}

// Uses one payment of this wallet for one more year, or says what to pay. Paying comes after the proof,
// so nobody pays for a domain that does not work.
export async function payForYear(env, mailbox) {
  const row = await ownRow(env, mailbox);
  if (!row?.proven_at || !canSendFromDomains(env)) return refuse("Add the records and check them first", 409);
  const { domain, wallet } = row;
  const now = Date.now();
  if ((await paidUntil(env, domain, wallet)) >= now + RENEW_MS) return refuse("This domain is already paid. You can pay for the next year in its last two months", 409);
  const used = await env.DB.prepare(
    `UPDATE payments SET used_for = ?1, ends_at = MAX(?3, COALESCE((SELECT MAX(ends_at) FROM payments WHERE used_for = ?1 AND wallet = ?2), 0)) + ?4
     WHERE tx = (SELECT tx FROM payments WHERE wallet = ?2 AND kind = 'domain' AND used_for IS NULL LIMIT 1)`,
  ).bind(domain, wallet, now, YEAR_MS).run();
  if (used.meta.changes) return { status: 200, body: await describe(env, mailbox) };
  if (!sellsDomains(env)) return refuse("Paying is not open yet", 403);
  return { status: 402, body: { error: "A year has to be paid for", pay: { ...payment(env, env.DOMAIN_PRICE), from: wallet } } };
}

export async function removeAddress(env, mailbox) {
  await env.DB.prepare("DELETE FROM own_addresses WHERE mailbox = ?").bind(mailbox).run();
  return { status: 200, body: {} };
}

// Which address an answer goes out from, or null when it may not be that one.
export async function replyAddress(env, mailbox, wanted) {
  const usual = `${mailbox}@${env.MAIL_DOMAIN}`;
  if (wanted === undefined || wanted === usual) return { from: usual };
  const own = await describe(env, mailbox);
  return own.canReply && own.address === wanted ? { from: wanted, own: true } : null;
}

// Email that was forwarded still says who it was written to.
export async function noteArrival(env, mailbox, recipients) {
  await env.DB.prepare("UPDATE own_addresses SET arrived_at = ?1 WHERE mailbox = ?2 AND arrived_at IS NULL AND instr(?3, address) > 0").bind(Date.now(), mailbox, recipients.toLowerCase().slice(0, 5_000)).run();
}
