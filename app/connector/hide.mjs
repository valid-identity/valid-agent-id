const MIN_SECRET = 4; // Hiding shorter texts would blank out half the page.

// The same password as pages and files write it: escaped, in an address, or as base64.
export function spellings(secret) {
  const quoted = (s) => JSON.stringify(s).slice(1, -1);
  const doubled = (s) => s.replaceAll("'", "''");
  const forms = new Set();
  for (const s of [secret, secret.replace(/\s+/g, " ").trim()]) {
    for (const form of [s, quoted(s), quoted(quoted(s)), doubled(s), doubled(quoted(s)), encodeURIComponent(s), encodeURI(s), new URLSearchParams({ a: s }).toString().slice(2), Buffer.from(s).toString("base64").replace(/=+$/, ""), Buffer.from(s).toString("base64url")]) if (form.length >= MIN_SECRET) forms.add(form);
  }
  return [...forms].sort((a, b) => b.length - a.length);
}

// "codes" are 2FA keys and codes, which pages like to show in groups.
export function hideSecrets(text, passwords, codes) {
  for (const form of [...new Set(passwords.flatMap(spellings))].sort((a, b) => b.length - a.length)) text = text.replaceAll(form, "[hidden]");
  for (const code of codes) {
    const signs = code.replace(/[^a-z0-9]/gi, "");
    if (signs.length >= MIN_SECRET) text = text.replace(new RegExp([...signs].join("[\\s-]*"), "gi"), "[hidden]");
  }
  return text;
}
