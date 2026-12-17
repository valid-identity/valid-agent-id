import { hmac } from "@noble/hashes/hmac.js";
import { sha1 } from "@noble/hashes/legacy.js";

const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
const PERIOD = 30;

function fromBase32(text) {
  const clean = text.toUpperCase().replace(/[\s-]/g, "").replace(/=+$/, "");
  if (!clean || [...clean].some((letter) => !ALPHABET.includes(letter))) throw new Error("The 2FA key is not valid");
  const bytes = [];
  let bits = 0;
  let value = 0;
  for (const letter of clean) {
    value = (value << 5) | ALPHABET.indexOf(letter);
    bits += 5;
    if (bits >= 8) {
      bits -= 8;
      bytes.push((value >> bits) & 0xff);
      value &= (1 << bits) - 1;
    }
  }
  return new Uint8Array(bytes);
}

// RFC 6238 with the settings authenticator apps use by default: SHA-1, 30 seconds.
export function totp(key, now = Date.now(), digits = 6) {
  const seconds = Math.floor(now / 1000);
  const counter = new DataView(new ArrayBuffer(8));
  counter.setBigUint64(0, BigInt(Math.floor(seconds / PERIOD)));
  const hash = hmac(sha1, fromBase32(key), new Uint8Array(counter.buffer));
  const number = new DataView(hash.buffer, hash.byteOffset).getUint32(hash[19] & 15) & 0x7fffffff;
  return { code: String(number % 10 ** digits).padStart(digits, "0"), secondsLeft: PERIOD - (seconds % PERIOD) };
}
