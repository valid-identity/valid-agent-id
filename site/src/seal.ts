// The same steps as seal/open in the product (app/src/crypto.mjs).
import { xchacha20poly1305 } from '@noble/ciphers/chacha.js'
import { x25519 } from '@noble/curves/ed25519.js'
import { hkdf } from '@noble/hashes/hkdf.js'
import { sha256 } from '@noble/hashes/sha2.js'
import { concatBytes, randomBytes, utf8ToBytes } from '@noble/hashes/utils.js'

const CONTEXT = utf8ToBytes('site-demo')
const sharedKey = (shared: Uint8Array, ephemeral: Uint8Array, recipient: Uint8Array) =>
  hkdf(sha256, shared, concatBytes(ephemeral, recipient), utf8ToBytes('agent-email/v1/seal'), 32)

export const newKey = () => x25519.utils.randomSecretKey()

export function seal(text: string, secretKey: Uint8Array) {
  const recipient = x25519.getPublicKey(secretKey)
  const secret = x25519.utils.randomSecretKey()
  const ephemeral = x25519.getPublicKey(secret)
  const nonce = randomBytes(24)
  const key = sharedKey(x25519.getSharedSecret(secret, recipient), ephemeral, recipient)
  return concatBytes(ephemeral, nonce, xchacha20poly1305(key, nonce, CONTEXT).encrypt(utf8ToBytes(text)))
}

// Returns null when the key does not fit.
export function open(sealed: Uint8Array, secretKey: Uint8Array) {
  const ephemeral = sealed.subarray(0, 32)
  const nonce = sealed.subarray(32, 56)
  const key = sharedKey(x25519.getSharedSecret(secretKey, ephemeral), ephemeral, x25519.getPublicKey(secretKey))
  try {
    return new TextDecoder().decode(xchacha20poly1305(key, nonce, CONTEXT).decrypt(sealed.subarray(56)))
  } catch {
    return null
  }
}
