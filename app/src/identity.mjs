// An agent's public ID on Robinhood Chain: an entry in the ERC-8004 agent registry that the owner's
// wallet makes, pointing at a small profile file on this server. Other apps read the same registry.
import { decodeAbiParameters, encodeFunctionData, parseAbi, toEventSelector } from "viem";
import { askChain, CHAIN_ID } from "./pay.mjs";

export const REGISTRY = "0x8004A169FB4a3325136EB29fA0ceB6D2e539a432";
const REGISTERED = toEventSelector("Registered(uint256,string,address)");

// The ID number, if this receipt registered exactly this profile for this wallet in that registry.
export function agentIdIn(receipt, { uri, wallet }) {
  if (receipt?.status !== "0x1") return null;
  const log = receipt.logs.find(({ address, topics }) =>
    address.toLowerCase() === REGISTRY.toLowerCase() && topics.length === 3 && topics[0] === REGISTERED && `0x${topics[2].slice(-40)}` === wallet.toLowerCase());
  try {
    return log && decodeAbiParameters([{ type: "string" }], log.data)[0] === uri ? BigInt(log.topics[1]).toString() : null;
  } catch {
    return null;
  }
}

// The wallet that holds the ID token now, or null when the chain does not say. Valid keeps following the
// wallet that owns the agent: moving the token alone moves nothing, so the owner page warns about it.
const OWNER_OF = parseAbi(["function ownerOf(uint256 tokenId) view returns (address)"]);
export async function holderOf(env, agentId) {
  try {
    const result = await askChain(env.RPC_URL, "eth_call", [{ to: REGISTRY, data: encodeFunctionData({ abi: OWNER_OF, functionName: "ownerOf", args: [BigInt(agentId)] }) }, "latest"]);
    return /^0x[0-9a-f]{64}$/i.test(result ?? "") ? `0x${result.slice(-40)}`.toLowerCase() : null;
  } catch {
    return null;
  }
}

// What the registry entry points at. Only what is public anyway: the name and the address.
export const profileOf = (name, agentId, env) => ({
  type: "https://eips.ethereum.org/EIPS/eip-8004#registration-v1",
  name,
  description: "An AI agent with a Valid ID. The email address, saved logins and memory are separate from the owner's, and the owner approves every sign-in.",
  image: `https://${env.MAIL_DOMAIN}/logos/valid.png`,
  services: [{ name: "email", endpoint: `${name}@${env.MAIL_DOMAIN}` }, { name: "web", endpoint: `https://${env.MAIL_DOMAIN}/` }],
  x402Support: false,
  active: true,
  registrations: agentId ? [{ agentId: Number(agentId), agentRegistry: `eip155:${CHAIN_ID}:${REGISTRY}` }] : [],
});
