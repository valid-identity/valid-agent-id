// Delivers a simulated incoming email through Wrangler's local email endpoint.
// Usage: send-test-email.mjs <to> <subject> <text>. FILES="a.pdf,b.csv" attaches files.
import { readFileSync } from "node:fs";
import { basename } from "node:path";

const [to = "budi-agent@mail.test", subject = "Your invoice", ...words] = process.argv.slice(2);
const text = words.join(" ") || "Hi, your invoice of $12.40 is due on 20 December.";
const from = process.env.FROM ?? "billing@example.com";
const query = new URLSearchParams({ from, to });
const files = (process.env.FILES ?? "").split(",").filter(Boolean);
const boundary = `part-${crypto.randomUUID()}`;
const plain = ["Content-Type: text/plain; charset=utf-8", "", text];
const body = files.length
  ? [`Content-Type: multipart/mixed; boundary="${boundary}"`, "", `--${boundary}`, ...plain,
    ...files.flatMap((file) => [`--${boundary}`, "Content-Type: application/octet-stream", `Content-Disposition: attachment; filename="${basename(file)}"`, "Content-Transfer-Encoding: base64", "", readFileSync(file).toString("base64").replace(/.{76}/g, "$&\r\n")]),
    `--${boundary}--`]
  : plain;
const response = await fetch(`${process.env.SERVER ?? "http://localhost:8799"}/cdn-cgi/local/email?${query}`, {
  method: "POST",
  // In real life Cloudflare adds the first line, after checking the sender.
  body: [`Authentication-Results: mx.cloudflare.net; spf=pass; dkim=pass; dmarc=${process.env.DMARC ?? "pass"}`, `From: "${process.env.FROM_NAME ?? "Example Billing"}" <${from}>`, `To: ${process.env.TO_HEADER ?? to}`, ...(process.env.REPLY_TO ? [`Reply-To: ${process.env.REPLY_TO}`] : []), `Subject: ${subject}`, `Message-ID: <${crypto.randomUUID()}@example.com>`, `Date: ${new Date().toUTCString()}`, "MIME-Version: 1.0", ...body].join("\r\n"),
});
console.log(response.status, await response.text());
