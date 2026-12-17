// Claims an address with a throwaway wallet made on the spot. Local test only: the
// wallet holds no money and is thrown away, only the mailbox keys are kept.
import { writeFileSync } from "node:fs";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { bytesToHex, claimMessage, keysFromSignature, newRecoveryCode, unlockMessage } from "../src/crypto.mjs";

const server = process.env.SERVER ?? "http://localhost:8799";
const domain = "mail.test";
const name = process.argv[2] ?? "budi-agent";
const account = privateKeyToAccount(generatePrivateKey());

const keys = keysFromSignature(await account.signMessage({ message: unlockMessage(domain) }), newRecoveryCode());
const claim = { name, boxKey: keys.boxKey, authKey: keys.authKey, issuedAt: Date.now() };
const signature = await account.signMessage({ message: claimMessage({ domain, ...claim }) });
const response = await fetch(`${server}/claim`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ ...claim, wallet: account.address, signature }) });
const result = await response.json();
if (!response.ok) throw new Error(result.error);

const file = process.env.MAILBOX_FILE ?? new URL("../mailbox.local.json", import.meta.url);
writeFileSync(file, JSON.stringify({ server, name, address: result.address, boxSecret: bytesToHex(keys.boxSecret), authSecret: bytesToHex(keys.authSecret), vaultSecret: bytesToHex(keys.vaultSecret) }, null, 2), { mode: 0o600 });
console.log(`Address ready: ${result.address}`);
