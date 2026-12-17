import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { openAttachment } from "../connector/attachment.mjs";
import { ago } from "../connector/client.mjs";

const file = (name) => new Uint8Array(readFileSync(new URL(`files/${name}`, import.meta.url)));
const open = (content, options, mimeType = "application/octet-stream") => openAttachment({ content, mimeType }, options);
const bytes = (text) => new TextEncoder().encode(text);

test("a PDF gives its text, whatever type the sender claims", async () => {
  for (const type of ["application/octet-stream", "image/png", "text/plain"]) {
    const { text, pages } = await open(file("invoice.pdf"), {}, type);
    assert.equal(pages, 1);
    assert.match(text, /Total due\s+\$61\.75/);
  }
});
test("a scan, a locked PDF and a damaged PDF each say why they cannot be read", async () => {
  await assert.rejects(open(file("scan.pdf")), /may be a scan/);
  await assert.rejects(open(file("locked.pdf")), /locked with a password/);
  await assert.rejects(open(bytes("%PDF-1.7 nothing here")), /could not be opened/);
});
test("a PDF that takes too long is stopped", async () => {
  await assert.rejects(open(file("invoice.pdf"), { pdfMs: 1 }), /too long/);
});
test("a picture comes back unchanged with its real type", async () => {
  const { image } = await open(file("sign.png"), {}, "text/plain");
  assert.equal(image.mimeType, "image/png");
  assert.deepEqual(new Uint8Array(Buffer.from(image.data, "base64")), file("sign.png"));
  await assert.rejects(open(new Uint8Array([...file("sign.png"), ...new Uint8Array(3 * 1024 * 1024)])), /larger than 3 MB/);
});
test("text files open, and HTML loses its scripts", async () => {
  assert.match((await open(file("costs.csv"))).text, /Domain,13\.25/);
  assert.equal((await open(new Uint8Array([0x63, 0x61, 0x66, 0xe9]), {}, "text/plain")).text, "café");
  assert.equal((await open(bytes("<p>Hi</p><script>bad()</script>"), {}, "text/html")).text, "Hi");
});
test("a long file comes in parts that join up without gaps", async () => {
  const long = Array.from({ length: 20_000 }, (_, i) => i).join(" ");
  let text = "";
  for (let start = 0; start !== undefined;) {
    const next = await open(bytes(long), { start });
    text += next.text;
    start = next.nextStart;
  }
  assert.equal(text, long);
});
test("other files and empty files are refused", async () => {
  await assert.rejects(open(new Uint8Array([0x50, 0x4b, 3, 4, 0, 0])), /cannot be opened yet/);
  await assert.rejects(open(new Uint8Array()), /empty/);
});

test("an email says how long ago it came, whatever the date is where the user lives", () => {
  const now = Date.UTC(2026, 11, 16, 17, 3); // Already 17 December in Jakarta.
  const minute = 60_000;
  assert.deepEqual([-5, 0, 1, 59, 60, 47 * 60, 48 * 60].map((m) => ago(now - m * minute, now)), ["just now", "just now", "1 minute ago", "59 minutes ago", "1 hour ago", "47 hours ago", "2 days ago"]);
});
