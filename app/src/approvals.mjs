// Questions the owner can answer on their phone. The owner's computer locks each question with a key that only
// the owner's phone has (it came over in a QR code), and the server keeps it for a few minutes. A Telegram bot
// only carries a link to it. The answer is signed on the phone by the owner's wallet and checked on the computer,
// so neither the server nor Telegram can read a question or fake an answer.
export const APPROVAL_MS = 10 * 60_000;
export const HOURLY_APPROVALS = 30;
const CODE_MS = 30 * 60_000;
const ID = /^[0-9a-f]{32}$/;
const SEALED = /^[0-9a-f]{2,16384}$/;
const ANSWERS = ["allow", "deny"];

// The words the wallet signs. The computer builds the same text and checks the signature against the owner.
export const approvalMessage = ({ name, id, answer, hash }) =>
  `Valid: ${answer === "allow" ? "Allow" : "Deny"} what ${name} asked\n\nRequest: ${id}\nFingerprint: ${hash}\n\nThis answers one question of your agent. It opens nothing and moves no money.`;

const parse = (body) => { try { return JSON.parse(new TextDecoder().decode(body)) ?? {}; } catch { return {}; } };
const siteOf = (env) => (env.SITE_ORIGIN ?? "").split(",")[0];
export const courierOn = (env) => Boolean(env.TELEGRAM_BOT_TOKEN && env.TELEGRAM_BOT && siteOf(env));

async function telegram(env, method, body) {
  const response = await fetch(`https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/${method}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  if (!response.ok) throw new Error(`telegram ${response.status}`);
}

// From the owner's computer: one locked question. The link goes to the owner's Telegram, if they connected it.
export async function putApproval(env, mailbox, id, body, now = Date.now()) {
  const { sealed } = parse(body);
  if (!ID.test(id) || !SEALED.test(sealed ?? "")) return [400, { error: "Invalid request" }];
  const result = await env.DB.prepare(
    `INSERT INTO approvals (mailbox, id, sealed, created_at) SELECT ?1, ?2, ?3, ?4
     WHERE (SELECT COUNT(*) FROM approvals WHERE mailbox = ?1 AND created_at > ?5) < ?6 ON CONFLICT DO NOTHING`,
  ).bind(mailbox, id, sealed, now, now - 60 * 60_000, HOURLY_APPROVALS).run();
  if (!result.meta.changes) return [429, { error: "Too many questions for the phone this hour" }];
  const courier = await env.DB.prepare("SELECT chat_id FROM couriers WHERE mailbox = ? AND chat_id IS NOT NULL").bind(mailbox).first();
  if (courier && courierOn(env)) {
    const name = mailbox[0].toUpperCase() + mailbox.slice(1);
    await telegram(env, "sendMessage", { chat_id: courier.chat_id, text: `${name} is waiting for your answer on Valid. Open it in your wallet's browser:\n${siteOf(env)}/approve/#a=${mailbox}&r=${id}`, link_preview_options: { is_disabled: true } })
      .catch((error) => console.error("telegram failed", error.message));
  }
  return [201, { id, sent: Boolean(courier && courierOn(env)) }];
}

// For the owner's computer, which asks every few seconds while the question is open.
export async function getApproval(env, mailbox, id) {
  const row = ID.test(id) && await env.DB.prepare("SELECT answer, signature FROM approvals WHERE mailbox = ? AND id = ?").bind(mailbox, id).first();
  if (!row) return [404, { error: "Not found" }];
  return [200, row.answer ? { answer: row.answer, signature: row.signature } : {}];
}

// For the phone, without a sign-in: the question can only be opened with the key on the phone.
export async function publicApproval(env, name, id, now = Date.now()) {
  const row = ID.test(id) && await env.DB.prepare("SELECT sealed, created_at, answer FROM approvals WHERE mailbox = ? AND id = ?").bind(name, id).first();
  if (!row) return [404, { error: "This question is not here anymore" }];
  return [200, { sealed: row.sealed, until: row.created_at + APPROVAL_MS, answered: Boolean(row.answer), open: !row.answer && now < row.created_at + APPROVAL_MS }];
}

// The answer from the phone. The server can't check the signature against the owner (it doesn't know who
// may answer), so it only keeps the first answer. The owner's computer decides whether it counts.
export async function answerApproval(env, name, id, input, now = Date.now()) {
  const { answer, signature } = input ?? {};
  if (!ID.test(id) || !ANSWERS.includes(answer) || !/^0x[0-9a-f]{130}$/i.test(signature ?? "")) return [400, { error: "Invalid answer" }];
  const result = await env.DB.prepare("UPDATE approvals SET answer = ?, signature = ?, answered_at = ? WHERE mailbox = ? AND id = ? AND answer IS NULL AND created_at > ?")
    .bind(answer, signature, now, name, id, now - APPROVAL_MS).run();
  return result.meta.changes ? [200, { answer }] : [409, { error: "This question was already answered, or it is too late" }];
}

// Connecting Telegram: the owner opens the bot with a one-time code, and the bot learns where to write.
export async function startCourier(env, mailbox, now = Date.now()) {
  if (!courierOn(env)) return [200, { on: false }];
  const code = [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, "0")).join("");
  await env.DB.prepare("INSERT INTO couriers (mailbox, code, code_at) VALUES (?1, ?2, ?3) ON CONFLICT (mailbox) DO UPDATE SET code = ?2, code_at = ?3").bind(mailbox, code, now).run();
  return [200, { on: true, link: `https://t.me/${env.TELEGRAM_BOT}?start=${code}` }];
}
export async function courierOf(env, mailbox) {
  const row = await env.DB.prepare("SELECT chat_id FROM couriers WHERE mailbox = ?").bind(mailbox).first();
  return [200, { on: courierOn(env), connected: Boolean(row?.chat_id) }];
}
export async function removeCourier(env, mailbox) {
  await env.DB.prepare("DELETE FROM couriers WHERE mailbox = ?").bind(mailbox).run();
  return [200, { connected: false }];
}

// Telegram calls this for every message to the bot. Only "/start <code>" does something.
export async function telegramUpdate(env, request, now = Date.now()) {
  if (!courierOn(env) || request.headers.get("x-telegram-bot-api-secret-token") !== env.TELEGRAM_SECRET || !env.TELEGRAM_SECRET) return [403, {}];
  const update = await request.json().catch(() => ({}));
  const chat = update?.message?.chat?.id;
  const [, code] = /^\/start ([0-9a-f]{32})$/.exec(update?.message?.text ?? "") ?? [];
  if (!chat || !code) return [200, {}];
  const row = await env.DB.prepare("SELECT mailbox FROM couriers WHERE code = ? AND code_at > ?").bind(code, now - CODE_MS).first();
  if (!row) {
    await telegram(env, "sendMessage", { chat_id: chat, text: "This link is old. Open a new one on your Valid page." }).catch(() => {});
    return [200, {}];
  }
  await env.DB.prepare("UPDATE couriers SET chat_id = ?, code = NULL WHERE mailbox = ?").bind(String(chat), row.mailbox).run();
  await telegram(env, "sendMessage", { chat_id: chat, text: `Connected. When ${row.mailbox} asks you something on Valid, a link comes here. Open it in your wallet's browser to answer. The question itself never passes through Telegram.` }).catch(() => {});
  return [200, {}];
}

export const cleanApprovals = (env, time) => env.DB.prepare("DELETE FROM approvals WHERE created_at < ?").bind(time - 24 * 60 * 60_000).run();
