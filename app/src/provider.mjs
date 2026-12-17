// Sends email from a domain of the owner, through Amazon SES, and looks at the domain's public records.
import { AwsClient } from "aws4fetch";

// Answering from own domains is on the roadmap: it is off until the Amazon keys are there.
// The page check turns on a pretend Amazon. Then nothing leaves this computer: names under .test are
// always proven, and the email goes to Wrangler's own outbox.
const local = (env) => env.MAIL_DOMAIN === "mail.test" && env.PRETEND_SES === "on";
export const canSendFromDomains = (env) => local(env) || Boolean(env.SES_KEY_ID && env.SES_SECRET && env.SES_REGION);

async function ses(env, method, path, body) {
  const client = new AwsClient({ accessKeyId: env.SES_KEY_ID, secretAccessKey: env.SES_SECRET, service: "ses", region: env.SES_REGION, retries: 0 }); // Trying again could send an email twice.
  const response = await client.fetch(`https://email.${env.SES_REGION}.amazonaws.com/v2/email/${path}`, { method, body: body && JSON.stringify(body), headers: body && { "content-type": "application/json" }, signal: AbortSignal.timeout(15_000) });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw Object.assign(new Error(`SES ${method} ${response.status}`), { status: response.status, code: response.headers.get("x-amzn-errortype")?.split(":")[0] });
  return result;
}

// The names that Amazon gives a domain. The owner puts them in its records, and Amazon then signs its email.
export async function registerDomain(env, domain) {
  if (local(env)) return ["one", "two", "three"];
  const made = await ses(env, "POST", "identities", { EmailIdentity: domain }).catch((error) => {
    if (error.code === "AlreadyExistsException") return ses(env, "GET", `identities/${domain}`);
    throw error;
  });
  return made.DkimAttributes.Tokens;
}
export const forgetDomain = async (env, domain) => { if (!local(env)) await ses(env, "DELETE", `identities/${domain}`).catch((error) => { if (error.status !== 404) throw error; }); };
export const domainSigned = async (env, domain) => (local(env) ? domain.endsWith(".test") : (await ses(env, "GET", `identities/${domain}`)).VerifiedForSendingStatus === true);

export async function textRecords(env, name) {
  const response = await fetch(`https://cloudflare-dns.com/dns-query?name=${encodeURIComponent(name)}&type=TXT`, { headers: { accept: "application/dns-json" }, signal: AbortSignal.timeout(10_000) });
  const { Status, Answer = [] } = await response.json();
  if (!response.ok || ![0, 3].includes(Status)) throw new Error("The domain's records could not be read"); // 3 means that the name does not exist.
  return Answer.filter(({ type }) => type === 16).map(({ data }) => data.replace(/^"|"$/g, "").replace(/" "/g, ""));
}
export const hasRecord = async (env, domain, name, value) => (local(env) ? domain.endsWith(".test") : (await textRecords(env, name)).includes(value));

export async function sendFromDomain(env, { to, from, subject, text, headers }) {
  if (local(env)) return env.EMAIL.send({ to, from: `sent-as-own-domain@${env.MAIL_DOMAIN}`, subject, text, headers: { ...headers, "X-From": from } });
  return ses(env, "POST", "outbound-emails", {
    FromEmailAddress: from,
    Destination: { ToAddresses: [to] },
    Content: { Simple: { Subject: { Data: subject, Charset: "UTF-8" }, Body: { Text: { Data: text, Charset: "UTF-8" } }, Headers: Object.entries(headers).map(([Name, Value]) => ({ Name, Value })) } },
  });
}
