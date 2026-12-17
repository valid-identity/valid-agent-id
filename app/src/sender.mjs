import { addressParser } from "postal-mime";

const ADDRESS = /^[!#-'*+\-./0-9=?A-Z^-~]{1,64}@[a-z0-9.-]{1,190}\.[a-z0-9-]{2,63}$/i;
const HEADER_BYTES = 256 * 1024;
export const isAddress = (text) => typeof text === "string" && ADDRESS.test(text);

// The one address that is proven to have sent this email, or nothing. Cloudflare checks the
// sender before the email gets here and puts its result on top. Any later result in the email
// may have been written by the sender, so only the first one counts.
export function provenSender(raw) {
  const top = new TextDecoder("latin1").decode(raw.subarray(0, HEADER_BYTES)).split(/\r?\n\r?\n/, 1)[0];
  const lines = top.replace(/\r?\n[ \t]+/g, " ").split(/\r?\n/);
  const values = (name) => lines.filter((line) => line.toLowerCase().startsWith(`${name}:`)).map((line) => line.slice(name.length + 1).trim());

  const [checker, ...results] = (values("authentication-results")[0] ?? "").replace(/"[^"]*"|\([^()]*\)/g, " ").split(";").map((part) => part.trim().toLowerCase());
  const dmarc = results.filter((part) => /^dmarc\s*=/.test(part));
  if (checker !== "mx.cloudflare.net" || dmarc.length !== 1 || !/^dmarc\s*=\s*pass(\s|$)/.test(dmarc[0])) return null;

  const from = values("from");
  const people = from.length === 1 ? addressParser(from[0]) : [];
  return people.length === 1 && isAddress(people[0].address) ? people[0].address : null;
}
