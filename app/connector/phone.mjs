// Answering the agent's questions on the owner's phone. Pairing gives the phone a key in a QR code, once. Each
// question is locked with it, kept on the server for a few minutes, and announced by a Telegram link that holds
// no key. The phone signs the answer with the owner's wallet, and only an answer signed by that wallet counts here.
import { randomBytes } from "node:crypto";
import { verifyMessage } from "viem";
import { approvalMessage, APPROVAL_MS } from "../src/approvals.mjs";
import { bytesToHex, hexToBytes } from "../src/crypto.mjs";
import { SITE } from "../src/place.mjs";

const POLL_MS = 2_000;
export const newPhoneKey = () => bytesToHex(randomBytes(32));
export const pairLink = (key, name) => `${SITE}/approve/#k=${key}&a=${name}`;

const aesKey = (hex) => crypto.subtle.importKey("raw", hexToBytes(hex), "AES-GCM", false, ["encrypt", "decrypt"]);
export async function lockFor(keyHex, text) {
  const iv = randomBytes(12);
  const sealed = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, await aesKey(keyHex), new TextEncoder().encode(text)));
  return bytesToHex(new Uint8Array([...iv, ...sealed]));
}
export async function openWith(keyHex, hex) {
  const bytes = hexToBytes(hex);
  return new TextDecoder().decode(await crypto.subtle.decrypt({ name: "AES-GCM", iv: bytes.slice(0, 12) }, await aesKey(keyHex), bytes.slice(12)));
}
export const hashOf = async (text) => bytesToHex(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text))));

// One question on the phone. "answer" ends with "allow", "deny", or null when there is none that counts
// (too late, stopped, or signed by another wallet). The window on the computer stays open all the while.
export function askPhone({ name, key, wallet, put, get }, title, text) {
  const id = bytesToHex(randomBytes(16));
  let stopped = false;
  const answer = (async () => {
    const plain = JSON.stringify({ name, title, text, at: Date.now() });
    await put(id, await lockFor(key, plain));
    const hash = await hashOf(plain);
    for (const until = Date.now() + APPROVAL_MS; !stopped && Date.now() < until; ) {
      await new Promise((next) => setTimeout(next, POLL_MS));
      if (stopped) break;
      const got = await get(id).catch(() => ({}));
      if (!got.answer) continue;
      const signed = await verifyMessage({ address: wallet, message: approvalMessage({ name, id, answer: got.answer, hash }), signature: got.signature }).catch(() => false);
      return signed ? got.answer : null;
    }
    return null;
  })().catch(() => null);
  return { id, answer, stop: () => { stopped = true; } };
}
