import { xchacha20poly1305 } from "@noble/ciphers/chacha.js";
import { ed25519 } from "@noble/curves/ed25519.js";
import { hkdf } from "@noble/hashes/hkdf.js";
import { sha256 } from "@noble/hashes/sha2.js";
import { shake256 } from "@noble/hashes/sha3.js";
import { bytesToHex, concatBytes, hexToBytes, randomBytes, utf8ToBytes } from "@noble/hashes/utils.js";
import { combineSigners, ecSigner, expandSeedXof, ml_kem768_x25519 as hybrid } from "@noble/post-quantum/hybrid.js";
import { ml_dsa44 } from "@noble/post-quantum/ml-dsa.js";

export { bytesToHex, hexToBytes };

// Requests carry two signatures, ML-DSA-44 (the NIST standard against quantum computers) and Ed25519. Both have to be right.
const signer = combineSigners(32, expandSeedXof(shake256), ml_dsa44, ecSigner(ed25519));

const derive = (secret, salt, info) => hkdf(sha256, secret, salt, utf8ToBytes(info), 32);

// The mailbox keys come from two things: a wallet signature and the Valid code. Both stay on
// the owner's device. The code is there because a wallet key can be worked out by a future quantum
// computer, and because a signature can be phished. Alone, neither of the two opens anything. The website and the
// owner's program ask for the same words, so both make the same keys.
export const unlockMessage = (domain) =>
  `Unlock my agent mailbox on ${domain}.\n\nThis signature opens your stored email and logins. Only sign it on ${domain} or on the page that the Valid program opened on your own computer. Never on any other website.`;

export const claimMessage = ({ domain, name, boxKey, authKey, issuedAt }) =>
  `Claim ${name}@${domain}\n\nMail key: ${bytesToHex(sha256(hexToBytes(boxKey)))}\nAccess key: ${bytesToHex(sha256(hexToBytes(authKey)))}\nTime: ${issuedAt}`;

// 150 random bits, as 30 characters in six groups.
const LETTERS = "abcdefghjkmnpqrstuvwxyz023456789";
const CODE_LENGTH = 30;
export const newRecoveryCode = () => [...randomBytes(CODE_LENGTH)].map((byte) => LETTERS[byte % 32]).join("").match(/.{1,5}/g).join("-");
const cleanCode = (code) => {
  const letters = String(code).toLowerCase().replace(/[\s-]/g, "");
  if (letters.length !== CODE_LENGTH || [...letters].some((letter) => !LETTERS.includes(letter))) throw new Error("This is not a Valid code");
  return letters;
};

export function keysFromSignature(signature, code) {
  const root = concatBytes(hexToBytes(signature.replace(/^0x/, "")), utf8ToBytes(cleanCode(code)));
  const boxSecret = derive(root, undefined, "valid/v2/box");
  const authSecret = derive(root, undefined, "valid/v2/auth");
  const vaultSecret = derive(root, undefined, "valid/v2/vault");
  return {
    boxSecret,
    authSecret,
    vaultSecret,
    boxKey: bytesToHex(hybrid.getPublicKey(boxSecret)),
    authKey: bytesToHex(signer.getPublicKey(authSecret)),
  };
}

// The public half that email is locked for, from the secret on the owner's computer.
export const boxKeyOf = (boxSecret) => bytesToHex(hybrid.getPublicKey(boxSecret));

// Keys for an agent on its way to another wallet, made from the transfer code alone. The old owner's computer
// locks everything for them, and the new owner's computer opens it with the same code. The code has the same
// 150 random bits as a Valid code, and goes from one person to the other, never through the server.
export function keysFromTransferCode(code) {
  const root = utf8ToBytes(`valid/v2/transfer/${cleanCode(code)}`);
  const boxSecret = derive(root, undefined, "valid/v2/transfer/box");
  const authSecret = derive(root, undefined, "valid/v2/transfer/auth");
  const vaultSecret = derive(root, undefined, "valid/v2/transfer/vault");
  return { boxSecret, authSecret, vaultSecret, boxKey: bytesToHex(hybrid.getPublicKey(boxSecret)), authKey: bytesToHex(signer.getPublicKey(authSecret)) };
}

// Locks the keys on the owner's computer. Made from the same wallet signature, which is never stored, so a
// program that finds the locked keys can't open them.
export const deviceKey = (signature) => derive(hexToBytes(signature.replace(/^0x/, "")), undefined, "valid/v2/device");

// Locks data so only the holder of the mailbox secret can open it. "context" ties
// the result to one message and one part, so stored blobs cannot be swapped around.
// The key is made with ML-KEM-768 (the NIST standard against quantum computers) and X25519
// together (X-Wing), so it holds as long as one of the two does.
const SHARED = hybrid.lengths.cipherText;
const sealKey = (shared) => derive(shared, undefined, "valid/v2/seal");

export function seal(data, boxKey, context) {
  const { cipherText, sharedSecret } = hybrid.encapsulate(hexToBytes(boxKey));
  const nonce = randomBytes(24);
  return concatBytes(cipherText, nonce, xchacha20poly1305(sealKey(sharedSecret), nonce, utf8ToBytes(context)).encrypt(data));
}

export function open(sealed, boxSecret, context) {
  const nonce = sealed.subarray(SHARED, SHARED + 24);
  const key = sealKey(hybrid.decapsulate(sealed.subarray(0, SHARED), boxSecret));
  return xchacha20poly1305(key, nonce, utf8ToBytes(context)).decrypt(sealed.subarray(SHARED + 24));
}

// Vault entries use a secret key that never leaves the device. Mail has to accept data
// from anyone, the vault must not: the server can neither read an entry nor forge one.
export function lock(data, vaultSecret, context) {
  const nonce = randomBytes(24);
  return concatBytes(nonce, xchacha20poly1305(vaultSecret, nonce, utf8ToBytes(context)).encrypt(data));
}

export const unlock = (locked, vaultSecret, context) =>
  xchacha20poly1305(vaultSecret, locked.subarray(0, 24), utf8ToBytes(context)).decrypt(locked.subarray(24));

const requestBytes = (method, path, time, body) =>
  utf8ToBytes(`valid/v2/request\n${method}\n${path}\n${time}\n${bytesToHex(sha256(body))}`);

const EMPTY = new Uint8Array();

export const signRequest = (authSecret, method, path, time, body = EMPTY) =>
  bytesToHex(signer.sign(requestBytes(method, path, time, body), authSecret));

export function verifyRequest(authKey, signature, method, path, time, body = EMPTY) {
  try {
    return signer.verify(hexToBytes(signature), requestBytes(method, path, time, body), hexToBytes(authKey));
  } catch {
    return false;
  }
}
