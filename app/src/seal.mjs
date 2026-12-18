// The hourly seal on Robinhood Chain. For every agent that changed in the last hour, a leaf holds two
// fingerprints: the agent's activity log, as the owner's computer reports it (a keyed hash chain, so the
// server learns nothing from it), and the locked memory, which the server hashes itself. All leaves of the
// hour go into one Merkle tree, and Valid's wallet sends one transaction to itself with the root in it.
// So one transaction a hour covers every agent, the owner does nothing, and any agent's leaf can be
// shown to be in that transaction with a short proof. Hours where nothing changed send nothing.
import { bytesToHex } from "@noble/hashes/utils.js";
import { sha256 } from "@noble/hashes/sha2.js";
import { encodeAbiParameters, keccak256, toBytes } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { readsChain, receiptOf } from "./pay.mjs";
import { broadcast, sign } from "./sponsor.mjs";

const HOUR_MS = 60 * 60_000;
const LOST_MS = HOUR_MS; // A seal not in a block after an hour is sent again, with the same root.
const KEY = /^0x[0-9a-f]{64}$/i;
const HEAD = /^[0-9a-f]{64}$/;
const ZERO = `0x${"0".repeat(64)}`;
// The first four bytes of every seal, so anyone can tell Valid's seals from other transactions of the wallet.
export const MARK = keccak256(toBytes("valid-seal-v1")).slice(0, 10);

// Needs the same wallet as the IDs, but no server address.
export const sealing = (env) => KEY.test(env.SPONSOR_KEY ?? "") && readsChain(env);
export const hourOf = (time) => Math.floor(time / HOUR_MS);

export const leafOf = ({ mailbox, hour, log, memory }) =>
  keccak256(encodeAbiParameters([{ type: "string" }, { type: "uint64" }, { type: "bytes32" }, { type: "bytes32" }], [mailbox, BigInt(hour), log, memory]));
const pair = (a, b) => keccak256(a < b ? `${a}${b.slice(2)}` : `${b}${a.slice(2)}`);

// Leaves sorted, pairs sorted, a lone node goes up as it is. Returns the root and a proof for each leaf.
export function merkle(leaves) {
  let level = [...leaves].sort();
  const proofs = new Map(level.map((leaf) => [leaf, []]));
  const under = new Map(level.map((leaf) => [leaf, [leaf]]));
  while (level.length > 1) {
    const next = [];
    for (let i = 0; i < level.length; i += 2) {
      if (i + 1 === level.length) { next.push(level[i]); continue; }
      const [a, b] = [level[i], level[i + 1]];
      const parent = pair(a, b);
      for (const leaf of under.get(a)) proofs.get(leaf).push(b);
      for (const leaf of under.get(b)) proofs.get(leaf).push(a);
      under.set(parent, [...under.get(a), ...under.get(b)]);
      next.push(parent);
    }
    level = next;
  }
  return { root: level[0], proofs };
}
export const proves = (leaf, proof, root) => proof.reduce(pair, leaf) === root;

// The memory as it is stored now: which notes, when each changed, and a hash of what is locked in each.
async function memoryOf(env, mailbox) {
  const { results } = await env.DB.prepare("SELECT id, updated_at, sealed FROM notes WHERE mailbox = ? ORDER BY id").bind(mailbox).all();
  if (!results.length) return ZERO;
  const lines = results.map(({ id, updated_at: at, sealed }) => `${id}:${at}:${bytesToHex(sha256(new Uint8Array(sealed)))}`);
  return `0x${bytesToHex(sha256(new TextEncoder().encode(lines.join("\n"))))}`;
}

// The owner's computer reports the newest head of the activity log. Only the latest one is kept.
export async function noteLog(env, mailbox, head) {
  if (!HEAD.test(head ?? "")) return false;
  await env.DB.prepare("INSERT INTO seal_inputs (mailbox, log, changed) VALUES (?1, ?2, 1) ON CONFLICT (mailbox) DO UPDATE SET log = ?2, changed = 1 WHERE log <> ?2").bind(mailbox, `0x${head}`).run();
  return true;
}
// A note was saved or deleted.
export const memoryChanged = (env, mailbox) =>
  env.DB.prepare("INSERT INTO seal_inputs (mailbox, log, changed) VALUES (?, ?, 1) ON CONFLICT (mailbox) DO UPDATE SET changed = 1").bind(mailbox, ZERO).run();

// Every hour, after the IDs. Agents whose log or memory changed since their last leaf get a new one.
export async function sealHour(env, now = Date.now()) {
  if (!sealing(env)) return;
  const account = privateKeyToAccount(env.SPONSOR_KEY);
  await resend(env, account, now);
  const hour = hourOf(now);
  if (await env.DB.prepare("SELECT 1 FROM seals WHERE hour = ?").bind(hour).first()) return;
  const { results: changed } = await env.DB.prepare("SELECT mailbox AS name, log FROM seal_inputs WHERE changed = 1").all();
  if (!changed.length) return; // A quiet hour sends nothing.
  const leaves = [];
  for (const { name, log } of changed) {
    const memory = await memoryOf(env, name);
    const leaf = leafOf({ mailbox: name, hour, log, memory });
    leaves.push({ name, log, memory, leaf });
  }
  const { root } = merkle(leaves.map(({ leaf }) => leaf));
  const tx = await sign(env, account, `${MARK}${root.slice(2)}`, account.address).catch((error) => console.error("seal not signed", error.message));
  if (!tx) return;
  await env.DB.prepare("INSERT INTO seals (hour, root, tx, sent_at) VALUES (?, ?, ?, ?)").bind(hour, root, tx.hash, now).run();
  for (const { name, log, memory, leaf } of leaves) {
    await env.DB.prepare("INSERT INTO seal_leaves (hour, mailbox, log, memory, leaf) VALUES (?, ?, ?, ?, ?)").bind(hour, name, log, memory, leaf).run();
    // A new log head that came in while this ran keeps the agent marked for the next seal.
    await env.DB.prepare("UPDATE seal_inputs SET changed = 0 WHERE mailbox = ? AND log = ?").bind(name, log).run();
  }
  if (!(await broadcast(env, tx))) {
    console.error("seal refused", hour); // Most likely the wallet ran out of ETH. The next run sends it again.
    await env.DB.prepare("UPDATE seals SET sent_at = 0 WHERE hour = ?").bind(hour).run();
  }
}

// Seals that are not in a block yet. One that was refused, or is gone after an hour, is sent again.
async function resend(env, account, now) {
  const { results } = await env.DB.prepare("SELECT hour, root, tx, sent_at FROM seals WHERE mined_at IS NULL ORDER BY hour LIMIT 24").all();
  for (const seal of results) {
    const receipt = seal.sent_at ? await receiptOf(seal.tx, env.RPC_URL).catch(() => undefined) : null;
    if (receipt?.status === "0x1") { await env.DB.prepare("UPDATE seals SET mined_at = ? WHERE hour = ?").bind(now, seal.hour).run(); continue; }
    if (receipt === undefined || (receipt === null && seal.sent_at > now - LOST_MS)) continue;
    const tx = await sign(env, account, `${MARK}${seal.root.slice(2)}`, account.address).catch(() => null);
    if (!tx) return;
    await env.DB.prepare("UPDATE seals SET tx = ?, sent_at = ? WHERE hour = ?").bind(tx.hash, now, seal.hour).run();
    if (!(await broadcast(env, tx))) { await env.DB.prepare("UPDATE seals SET sent_at = 0 WHERE hour = ?").bind(seal.hour).run(); return; }
  }
}

// For the owner's page: the agent's newest leaf, the proof that it is in the root, and the transaction.
export async function sealOf(env, mailbox) {
  const mine = await env.DB.prepare(
    "SELECT l.hour, l.log, l.memory, l.leaf, s.root, s.tx, s.mined_at FROM seal_leaves l JOIN seals s ON s.hour = l.hour WHERE l.mailbox = ? ORDER BY l.hour DESC LIMIT 1",
  ).bind(mailbox).first();
  if (!mine) return { sealed: null, on: sealing(env) };
  const { results } = await env.DB.prepare("SELECT leaf FROM seal_leaves WHERE hour = ?").bind(mine.hour).all();
  const { proofs } = merkle(results.map(({ leaf }) => leaf));
  return {
    on: sealing(env),
    sealed: { hour: mine.hour, at: mine.hour * HOUR_MS, log: mine.log, memory: mine.memory, leaf: mine.leaf, root: mine.root, proof: proofs.get(mine.leaf), tx: mine.tx, confirmed: mine.mined_at !== null },
  };
}
