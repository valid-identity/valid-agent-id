// Steps the owner chose not to be asked about again: signing in to a site, one step on a site (such as
// "Post comment" on github.com), or a reply to one sender. Each one works a limited number of times a day,
// then the window comes back. The owner removes them on their page. Kept in the locked settings, so no
// program on this computer can add one, and every step taken this way goes into the sealed activity log.
// Never trusted, whatever the list says: new accounts, deleting, ordering and paying, other sites, questions
// a site asks itself, sign-ins on a page other than the saved one, and saving a login.
import { PAYS } from "./words.mjs";

export const DAILY = 20;
export const MAX_TRUSTED = 100;
const DELETES = /\b(?:delete|remove|erase|destroy|close\s+(?:my\s+|your\s+|the\s+)?account|deactivate|unsubscribe|hapus|tutup\s+akun)\b/i;
// Steps that move money or hand out access. They ask every time too.
const MONEY_OR_ACCESS = /\b(?:pay|buy|purchase|order|checkout|subscribe|upgrade|transfer|withdraw|send\s+money|authori[sz]e|approve|grant|connect\s+app|bayar|beli|pesan|tarik|setujui|izinkan)\b/i;

export const KINDS = ["site", "step", "sender"];
const clean = (text, max) => String(text ?? "").trim().slice(0, max);

// One entry from what the owner said yes to. Null when that kind of step may never be trusted.
export function entryOf(kind, { site, label, address } = {}) {
  if (kind === "site" && clean(site, 253)) return { kind, site: clean(site, 253).toLowerCase() };
  if (kind === "step" && clean(site, 253) && clean(label, 120) && mayTrustStep(label)) return { kind, site: clean(site, 253).toLowerCase(), label: clean(label, 120) };
  if (kind === "sender" && /^[^\s@]+@[^\s@]+$/.test(clean(address, 320))) return { kind, address: clean(address, 320).toLowerCase() };
  return null;
}

export const mayTrustStep = (label) => ![PAYS, DELETES, MONEY_OR_ACCESS].some((words) => words.test(label));
export const keyOf = (entry) => [entry.kind, entry.site ?? entry.address, entry.label ?? ""].join("|");

// What a list holds, in the shape that the page shows. "use" counts today's steps per entry.
export function listOf(trusted = [], use = {}, now = Date.now()) {
  const day = dayOf(now);
  return trusted.map((entry) => ({ ...entry, key: keyOf(entry), usedToday: use.day === day ? use.used?.[keyOf(entry)] ?? 0 : 0, daily: DAILY }));
}

export const dayOf = (now) => { const d = new Date(now); return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`; };

// Whether this step may go ahead without a window, given the list and today's use. Returns the entry used, so the
// caller can count it and write it to the log, or null to ask as usual.
export function match(trusted = [], use = {}, wanted, now = Date.now()) {
  const want = entryOf(wanted.kind, wanted);
  if (!want) return null;
  const key = keyOf(want);
  const entry = trusted.find((one) => keyOf(one) === key);
  if (!entry) return null;
  const used = use.day === dayOf(now) ? use.used?.[key] ?? 0 : 0;
  return used < DAILY ? entry : null;
}

// Today's use after one more step with this entry. Older days are dropped.
export function used(use = {}, entry, now = Date.now()) {
  const day = dayOf(now);
  const before = use.day === day ? use.used ?? {} : {};
  const key = keyOf(entry);
  return { day, used: { ...before, [key]: (before[key] ?? 0) + 1 } };
}

// The list with one more entry, or the same list when it is already there or full.
export function added(trusted = [], entry) {
  if (!entry || trusted.some((one) => keyOf(one) === keyOf(entry)) || trusted.length >= MAX_TRUSTED) return trusted;
  return [...trusted, { ...entry, added: Date.now() }];
}
export const removed = (trusted = [], key) => trusted.filter((one) => keyOf(one) !== key);

// The words for one entry, in the windows, on the page and in the activity log.
export const describe = ({ kind, site, label, address }) => ({ site: `signing in to ${site}`, step: `"${label}" on ${site}`, sender: `replies to ${address}` })[kind];
