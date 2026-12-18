// What things cost, and how the server sees that they were paid: a USDG transfer on Robinhood Chain.
export const FREE_AGENTS = 2;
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
  const prices = { agent: env.AGENT_PRICE, domain: env.DOMAIN_PRICE };
  for (const [kind, price] of Object.entries(prices)) {
    const wallet = payerIn(receipt, { payTo: env.PAY_TO, price });
    if (wallet) return { kind, wallet };
  }
  return null;
}

export async function receiptOf(tx, rpc) {
  const response = await fetch(rpc, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "eth_getTransactionReceipt", params: [tx] }),
    signal: AbortSignal.timeout(10_000),
  });
  const { result, error } = await response.json();
  if (!response.ok || error) throw new Error("The chain did not answer");
  return result;
}
