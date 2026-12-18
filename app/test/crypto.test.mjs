import assert from "node:assert/strict";
import test from "node:test";
import { totp } from "../connector/totp.mjs";
import { claimMessage, keysFromSignature, lock, newRecoveryCode, open, seal, signRequest, unlock, verifyRequest } from "../src/crypto.mjs";

const code = newRecoveryCode();
const owner = keysFromSignature("0x" + "11".repeat(65), code);
const stranger = keysFromSignature("0x" + "22".repeat(65), code);
const secret = new TextEncoder().encode("invoice 12.40");

test("the same wallet signature and recovery code open what was sealed, however the code is typed", () => {
  const again = keysFromSignature("0x" + "11".repeat(65), code.toUpperCase().replaceAll("-", " "));
  assert.deepEqual(open(seal(secret, owner.boxKey, "a"), again.boxSecret, "a"), secret);
});
test("another mailbox cannot open it", () => {
  assert.throws(() => open(seal(secret, owner.boxKey, "a"), stranger.boxSecret, "a"));
});
test("the wallet signature alone opens nothing", () => {
  const other = keysFromSignature("0x" + "11".repeat(65), newRecoveryCode());
  assert.throws(() => open(seal(secret, owner.boxKey, "a"), other.boxSecret, "a"));
  assert.notEqual(other.authKey, owner.authKey);
  for (const wrong of ["", "abc", code.slice(1), code.replace(/^./, "!")]) assert.throws(() => keysFromSignature("0x" + "11".repeat(65), wrong), /recovery code/);
  assert.match(code, /^([a-z0-9]{5}-){5}[a-z0-9]{5}$/);
});
test("the seal has a post-quantum and a classic part, and both are needed", () => {
  const sealed = seal(secret, owner.boxKey, "a");
  assert.equal(owner.boxKey.length / 2, 1184 + 32); // ML-KEM-768 and X25519 public keys
  assert.equal(sealed.length, 1088 + 32 + 24 + secret.length + 16);
  for (const place of [0, 1087, 1088, 1119]) {
    const changed = sealed.slice();
    changed[place] ^= 1;
    assert.throws(() => open(changed, owner.boxSecret, "a"), undefined, String(place));
  }
  assert.ok(claimMessage({ domain: "d", name: "n", ...owner, issuedAt: 1 }).length < 250, "the wallet window must stay readable");
});
test("a blob moved to another message or changed by one bit is refused", () => {
  const sealed = seal(secret, owner.boxKey, "a");
  assert.throws(() => open(sealed, owner.boxSecret, "b"));
  sealed[sealed.length - 1] ^= 1;
  assert.throws(() => open(sealed, owner.boxSecret, "a"));
});
test("a request signature only works for its own key, path and time", () => {
  const signature = signRequest(owner.authSecret, "GET", "/messages", 1000);
  assert.ok(verifyRequest(owner.authKey, signature, "GET", "/messages", 1000));
  assert.ok(!verifyRequest(stranger.authKey, signature, "GET", "/messages", 1000));
  assert.ok(!verifyRequest(owner.authKey, signature, "GET", "/messages/x", 1000));
  assert.ok(!verifyRequest(owner.authKey, signature, "GET", "/messages", 1001));
  assert.ok(!verifyRequest(owner.authKey, "zz", "GET", "/messages", 1000));
});
test("a request needs both the post-quantum and the classic signature", () => {
  const signature = signRequest(owner.authSecret, "GET", "/messages", 1000);
  assert.equal(owner.authKey.length / 2, 1312 + 32); // ML-DSA-44 and Ed25519 public keys
  assert.equal(signature.length / 2, 2420 + 64);
  const other = signRequest(stranger.authSecret, "GET", "/messages", 1000);
  const half = 2420 * 2;
  assert.ok(!verifyRequest(owner.authKey, signature.slice(0, half) + other.slice(half), "GET", "/messages", 1000));
  assert.ok(!verifyRequest(owner.authKey, other.slice(0, half) + signature.slice(half), "GET", "/messages", 1000));
});
test("a signed request cannot carry a different body", () => {
  const signature = signRequest(owner.authSecret, "PUT", "/logins/x", 1000, secret);
  assert.ok(verifyRequest(owner.authKey, signature, "PUT", "/logins/x", 1000, secret));
  assert.ok(!verifyRequest(owner.authKey, signature, "PUT", "/logins/x", 1000, new Uint8Array([1])));
  assert.ok(!verifyRequest(owner.authKey, signature, "PUT", "/logins/x", 1000));
});
test("a vault entry opens only with its own key and place", () => {
  const locked = lock(secret, owner.vaultSecret, "a");
  assert.deepEqual(unlock(locked, owner.vaultSecret, "a"), secret);
  assert.throws(() => unlock(locked, stranger.vaultSecret, "a"));
  assert.throws(() => unlock(locked, owner.vaultSecret, "b"));
});
test("2FA codes match the official RFC 6238 examples", () => {
  const key = "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ";
  for (const [seconds, code] of [[59, "94287082"], [1111111109, "07081804"], [1111111111, "14050471"], [1234567890, "89005924"], [2000000000, "69279037"], [20000000000, "65353130"]]) {
    assert.equal(totp(key, seconds * 1000, 8).code, code);
  }
  assert.throws(() => totp("not a key!"));
});
