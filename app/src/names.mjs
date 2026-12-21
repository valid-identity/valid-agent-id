import reserved from "./reserved-names.json" with { type: "json" };

const NAME = /^[a-z0-9](?:[a-z0-9-]{1,28})[a-z0-9]$/;
const LOOKS_LIKE = { 0: "o", 1: "l", i: "l", 3: "e", 4: "a", 5: "s", 7: "t" };
const plain = (name) => name.replace(/[013457i-]/g, (c) => LOOKS_LIKE[c] ?? "");
const exact = new Set(reserved.exact.map(plain));
const anywhere = reserved.anywhere.map(plain);

// Refuses names that could pass for the service itself, or that other systems treat as official
// for a domain (whoever reads administrator@ can get a certificate for it), also when they only look like it.
export const allowedName = (name) =>
  typeof name === "string" && NAME.test(name) && !name.startsWith("xn--") && !name.startsWith("try-") && !exact.has(plain(name)) && !anywhere.some((word) => plain(name).includes(word));
