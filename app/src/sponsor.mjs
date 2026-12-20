// Valid pays for every agent's ID on Robinhood Chain. A wallet of Valid (the sponsor) registers the
// agent's profile in the ERC-8004 registry, then moves the ID to the wallet that owns the agent, so the
// owner holds it like any other token. Only agents that were really used get one, at most 100 a day.
// Everything runs from the hourly job, one transaction after the other, so the sponsor's transactions
// never get in each other's way. Each step is written down before the next one, so a run that stops
// halfway is finished by the next run and never registers an agent twice.
import { encodeFunctionData, keccak256, parseAbi } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { agentIdIn, REGISTRY } from "./identity.mjs";
import { askChain, CHAIN_ID, readsChain, receiptOf } from "./pay.mjs";

const DAY_MS = 24 * 60 * 60_000;
const PER_DAY = 100;
const PER_RUN = 25;
const LOST_MS = 60 * 60_000; // A transaction not in a block after an hour was dropped, and is tried again.
const LOW_WEI = 5n * 10n ** 15n; // 0.005 ETH: hundreds of registrations at December 2026 fees.
const ABI = parseAbi(["function register(string agentURI) returns (uint256)", "function transferFrom(address from, address to, uint256 tokenId)"]);

// The sponsor's private key, as viem wants it. Wallets such as MetaMask export it without "0x", and a pasted
// secret can end in a new line, so both are accepted. Null when no key is set or it isn't one.
export const sponsorKey = (env) => {
  const key = (env.SPONSOR_KEY ?? "").trim().replace(/^0x/i, "");
  return /^[0-9a-f]{64}$/i.test(key) ? `0x${key}` : null;
};
// Off until the owner sets SPONSOR_KEY (wrangler secret put) and SERVER_URL, the address the profiles are served from.
export const sponsoring = (env) => Boolean(sponsorKey(env)) && /^https?:\/\/[^/]+$/.test(env.SERVER_URL ?? "") && readsChain(env);
export const profileUri = (env, name) => `${env.SERVER_URL}/agents/${name}.json`;

// Signs one transaction, to the registry unless "to" says otherwise. The chain is asked for the nonce and
// the fees, and the gas gets a fifth on top, because a registration costs a little more as the registry grows.
// The hash is known before it is sent, so it is written down first: an answer lost on the way can't make a second one.
export async function sign(env, account, data, to = REGISTRY) {
  const rpc = env.RPC_URL;
  const [nonce, gas, price] = await Promise.all([
    askChain(rpc, "eth_getTransactionCount", [account.address, "pending"]),
    askChain(rpc, "eth_estimateGas", [{ from: account.address, to, data }]),
    askChain(rpc, "eth_gasPrice", []),
  ]);
  const raw = await account.signTransaction({
    chainId: CHAIN_ID, type: "eip1559", to, data, nonce: Number(BigInt(nonce)),
    gas: (BigInt(gas) * 6n) / 5n, maxFeePerGas: BigInt(price) * 2n, maxPriorityFeePerGas: 0n,
  });
  return { raw, hash: keccak256(raw) };
}
// False when the node refused it. When the answer was lost on the way, the transaction may be on its way
// anyway, so it counts as sent: its receipt, or an hour without one, settles it.
export const broadcast = (env, { raw }) => askChain(env.RPC_URL, "eth_sendRawTransaction", [raw]).then(() => true, (error) => {
  if (error.refused) return false;
  console.error("no answer to a sponsor transaction", error.message);
  return true;
});

// Moves one started registration as far as it can go now. True when it failed and should wait for the next run,
// because a transaction that fails on chain still costs gas.
async function advance(env, account, row, now) {
  if (!row.agent_id) {
    const receipt = await receiptOf(row.register_tx, env.RPC_URL);
    if (!receipt) {
      if (row.started_at < now - LOST_MS) await env.DB.prepare("DELETE FROM sponsorships WHERE mailbox = ?").bind(row.mailbox).run();
      return;
    }
    const agentId = agentIdIn(receipt, { uri: profileUri(env, row.mailbox), wallet: account.address });
    if (!agentId) {
      // Failed on chain: nothing was made, so it can be tried again.
      console.error("sponsored registration failed", row.mailbox, row.register_tx);
      await env.DB.prepare("DELETE FROM sponsorships WHERE mailbox = ?").bind(row.mailbox).run();
      return true;
    }
    row.agent_id = agentId;
    await env.DB.prepare("UPDATE sponsorships SET agent_id = ? WHERE mailbox = ?").bind(agentId, row.mailbox).run();
  }
  if (!row.transfer_tx) {
    const tx = await sign(env, account, encodeFunctionData({ abi: ABI, functionName: "transferFrom", args: [account.address, row.wallet, BigInt(row.agent_id)] }));
    await env.DB.prepare("UPDATE sponsorships SET transfer_tx = ?, transfer_at = ? WHERE mailbox = ?").bind(tx.hash, now, row.mailbox).run();
    if (!(await broadcast(env, tx))) {
      await env.DB.prepare("UPDATE sponsorships SET transfer_tx = NULL WHERE mailbox = ?").bind(row.mailbox).run();
      return true;
    }
    Object.assign(row, { transfer_tx: tx.hash, transfer_at: now });
  }
  const moved = await receiptOf(row.transfer_tx, env.RPC_URL);
  if (!moved) {
    if (row.transfer_at < now - LOST_MS) await env.DB.prepare("UPDATE sponsorships SET transfer_tx = NULL WHERE mailbox = ?").bind(row.mailbox).run();
    return;
  }
  if (moved.status !== "0x1") {
    console.error("moving a sponsored ID failed", row.mailbox, row.transfer_tx);
    await env.DB.prepare("UPDATE sponsorships SET transfer_tx = NULL WHERE mailbox = ?").bind(row.mailbox).run();
    return true;
  }
  await env.DB.prepare("INSERT OR IGNORE INTO identities (mailbox, agent_id, tx, registered_at) VALUES (?, ?, ?, ?)").bind(row.mailbox, row.agent_id, row.register_tx, now).run();
  await env.DB.prepare("UPDATE sponsorships SET done_at = ? WHERE mailbox = ?").bind(now, row.mailbox).run();
}

// An ID still on its way to an agent that was let go stays with Valid: there is no wallet to give it to.
const open = (env) => env.DB.prepare("SELECT s.*, m.wallet FROM sponsorships s JOIN mailboxes m ON m.name = s.mailbox WHERE done_at IS NULL AND m.wallet <> ''").all();

// Every hour, with a short wait for Robinhood Chain to put the new transactions in a block.
export async function sponsorIds(env, now = Date.now(), wait = (ms) => new Promise((done) => setTimeout(done, ms))) {
  if (!sponsoring(env)) return;
  const account = privateKeyToAccount(sponsorKey(env));
  const { started } = await env.DB.prepare("SELECT COUNT(*) AS started FROM sponsorships WHERE started_at > ?").bind(now - DAY_MS).first();
  // Used at least once, on, and with no ID yet: the owner may also have registered one from their own wallet.
  const { results: due } = await env.DB.prepare(
    `SELECT name FROM mailboxes WHERE active_day > 0 AND stopped_at IS NULL AND no_id = 0
       AND name NOT IN (SELECT mailbox FROM identities) AND name NOT IN (SELECT mailbox FROM sponsorships)
     ORDER BY created_at LIMIT ?`,
  ).bind(Math.max(0, Math.min(PER_RUN, PER_DAY - started))).all();
  for (const { name } of due) {
    const tx = await sign(env, account, encodeFunctionData({ abi: ABI, functionName: "register", args: [profileUri(env, name)] })).catch((error) => console.error("sponsored registration not signed", error.message));
    if (!tx) break;
    await env.DB.prepare("INSERT INTO sponsorships (mailbox, register_tx, started_at) VALUES (?, ?, ?)").bind(name, tx.hash, now).run();
    if (!(await broadcast(env, tx))) {
      console.error("sponsored registration refused", name); // Most likely the wallet ran out of ETH.
      await env.DB.prepare("DELETE FROM sponsorships WHERE mailbox = ?").bind(name).run();
      break;
    }
  }
  const later = new Set();
  for (let round = 0; round < 3; round += 1) {
    const rows = (await open(env)).results.filter(({ mailbox }) => !later.has(mailbox));
    if (!rows.length) break;
    if (round) await wait(3_000);
    for (const row of rows) {
      const failed = await advance(env, account, row, now).catch((error) => console.error("sponsored ID waits", row.mailbox, error.message));
      if (failed) later.add(row.mailbox);
    }
  }
  await warnWhenLow(env, account, now);
}

// Once a day at most, while the sponsor has little ETH left. ALERT_TO is an address the owner
// confirmed in Cloudflare Email Routing.
async function warnWhenLow(env, account, now) {
  const balance = BigInt(await askChain(env.RPC_URL, "eth_getBalance", [account.address, "latest"]).catch(() => "0x0"));
  if (balance >= BigInt(env.SPONSOR_LOW_WEI ?? LOW_WEI)) return;
  console.error("sponsor wallet is low", account.address, balance.toString());
  if (!env.ALERT_TO) return;
  const sent = await env.DB.prepare("INSERT INTO alerts (kind, sent_at) VALUES ('sponsor-low', ?1) ON CONFLICT (kind) DO UPDATE SET sent_at = ?1 WHERE sent_at < ?2").bind(now, now - DAY_MS).run();
  if (!sent.meta.changes) return;
  const eth = Number(balance) / 1e18;
  await env.EMAIL.send({
    to: env.ALERT_TO, from: `valid@${env.MAIL_DOMAIN}`, subject: "Valid: the ID wallet is running low",
    text: `The wallet that pays for agent IDs on Robinhood Chain has ${eth.toFixed(5)} ETH left: ${account.address}\nNew IDs stop when it runs out. Agents keep working.`,
  }).catch((error) => console.error("low balance email not sent", error.message));
}
