// What things cost, and how the server sees that they were paid: a USDG transfer on Robinhood Chain.
export const FREE_AGENTS = 1;
// Packs of agents, paid once. Holders of $VALID get agents without paying, see holders.mjs.
export const PACKS = [{ agents: 1, price: "3" }, { agents: 5, price: "10" }, { agents: 10, price: "15" }];
export const CHAIN_ID = 4663;
export const USDG = "0x5fc5360d0400a0fd4f2af552add042d716f1d168";
const DECIMALS = 6;
const TRANSFER = "0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef";

export const inUnits = (price) => BigInt(Math.round(Number(price) * 10 ** DECIMALS));
const addressIn = (topic) => `0x${topic.slice(-40)}`.toLowerCase();

// On a real domain the chain is only asked over https, so the fake chain of the local tests can never
// count there, for a payment or an ID.
export const readsChain = (env) => Boolean(env.RPC_URL) && (env.MAIL_DOMAIN === "mail.test" || env.RPC_URL.startsWith("https://"));
// Nothing is sold without a wallet to receive it.
export const sells = (env) => Boolean(env.PAY_TO) && readsChain(env);
export const payment = (env, price) => ({ price, to: env.PAY_TO, token: USDG, chain: CHAIN_ID });
export const offers = (env) => PACKS.map(({ agents, price }) => ({ agents, ...payment(env, price) }));
// The amount is the only thing that says what a payment is for. A domain year that costs the same as a
// pack would be read as the pack, so domain years are not sold until one of the two prices changes.
export const sellsDomains = (env) => sells(env) && Boolean(env.DOMAIN_PRICE) && !PACKS.some(({ price }) => inUnits(price) === inUnits(env.DOMAIN_PRICE));

// The wallet that sent exactly the price to "payTo" in this transaction. Whoever reports the transaction
// gets nothing: the wallet that paid does. The amount says what it is for, so a stranger who reports
// it first cannot turn it into something else. That is why no two prices may be the same.
export function payerIn(receipt, { payTo, price }) {
  if (receipt?.status !== "0x1") return null;
  const paid = receipt.logs.find(({ address, topics, data }) =>
    address.toLowerCase() === USDG && topics.length === 3 && topics[0] === TRANSFER && addressIn(topics[2]) === payTo.toLowerCase() && BigInt(data) === inUnits(price));
  return paid ? addressIn(paid.topics[1]) : null;
}

export function paidFor(receipt, env) {
  const prices = [...PACKS.map(({ agents, price }) => ({ kind: "agent", agents, price })), ...(sellsDomains(env) ? [{ kind: "domain", agents: 0, price: env.DOMAIN_PRICE }] : [])];
  for (const { kind, agents, price } of prices) {
    const wallet = payerIn(receipt, { payTo: env.PAY_TO, price });
    if (wallet) return { kind, agents, wallet };
  }
  return null;
}

export async function askChain(rpc, method, params) {
  const response = await fetch(rpc, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
    signal: AbortSignal.timeout(10_000),
  });
  const { result, error } = await response.json();
  // "refused": the node answered and said no. Without it the request may still have gone through.
  if (!response.ok || error) throw Object.assign(new Error("The chain did not answer"), { refused: Boolean(error) });
  return result;
}
export const receiptOf = (tx, rpc) => askChain(rpc, "eth_getTransactionReceipt", [tx]);

// What all payments add up to, in USDG, from rows of (kind, agents, count). A pack pays its listed price; a domain
// year pays DOMAIN_PRICE, the one price the server has accepted for it so far.
export function earned(rows, env) {
  let units = 0n;
  for (const { kind, agents, count } of rows) {
    const price = kind === "domain" ? env.DOMAIN_PRICE : PACKS.find((p) => p.agents === agents)?.price;
    if (price) units += inUnits(price) * BigInt(count);
  }
  return Number(units) / 10 ** DECIMALS;
}
