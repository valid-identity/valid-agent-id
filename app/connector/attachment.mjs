import { Worker } from "node:worker_threads";
import { SafeError } from "./browser.mjs";

const MAX_TEXT = 50_000; // About 12,000 tokens per call. The AI can ask for the next part.
const MAX_IMAGE_BYTES = 3 * 1024 * 1024;
const PDF_MS = 15_000;

// Strangers write this HTML, so every step here reads it once and never starts over.
function withoutCode(html) {
  const open = /<(script|style)\b/gi;
  let kept = "";
  let from = 0;
  for (let found; (found = open.exec(html)); ) {
    kept += `${html.slice(from, found.index)} `;
    const close = new RegExp(`</${found[1]}[^<>]*>`, "gi");
    close.lastIndex = open.lastIndex;
    if (!close.test(html)) return kept;
    from = open.lastIndex = close.lastIndex;
  }
  return kept + html.slice(from);
}

export const textFromHtml = (html = "") =>
  withoutCode(html).replace(/<[^<>]*>/g, " ").replace(/\s+/g, " ").trim();

// The sender picks the file name and type, so the first bytes decide what a file really is.
function imageType(bytes) {
  const head = String.fromCharCode(...bytes.subarray(0, 12));
  if (head.startsWith("\x89PNG\r\n\x1a\n")) return "image/png";
  if (head.startsWith("\xff\xd8\xff")) return "image/jpeg";
  if (/^GIF8[79]a/.test(head)) return "image/gif";
  if (head.startsWith("RIFF") && head.endsWith("WEBP")) return "image/webp";
}

// PDF readers accept a few stray bytes before the header.
const isPdf = (bytes) => new TextDecoder("latin1").decode(bytes.subarray(0, 1024)).includes("%PDF-");

function readPdf(bytes, limit) {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL("./pdf-worker.mjs", import.meta.url), { workerData: bytes, resourceLimits: { maxOldGenerationSizeMb: 256 }, stdout: true, stderr: true });
    const finish = (settle, value) => { clearTimeout(timer); settle(value); worker.terminate(); };
    const fail = (text) => finish(reject, new SafeError(text));
    const timer = setTimeout(() => fail("This PDF took too long to open"), limit);
    worker.once("error", () => fail("This PDF could not be opened"));
    worker.once("exit", () => fail("This PDF could not be opened"));
    worker.once("message", ({ text, pages, error }) => {
      if (error) return fail(error === "password" ? "This PDF is locked with a password" : "This PDF could not be opened");
      if (!text.trim()) return fail("This PDF has no readable text. It may be a scan");
      finish(resolve, { text, pages });
    });
  });
}

function readText(bytes, mimeType) {
  if (bytes.includes(0)) return;
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    if (mimeType.startsWith("text/")) return new TextDecoder("windows-1252").decode(bytes);
  }
}

export function part(text, start = 0) {
  const end = start + MAX_TEXT;
  return { text: text.slice(start, end), characters: text.length, ...(end < text.length && { nextStart: end }) };
}

export async function openAttachment({ content, mimeType = "" }, { start = 0, pdfMs = PDF_MS, clean = (text) => text } = {}) {
  const bytes = typeof content === "string" ? new TextEncoder().encode(content) : new Uint8Array(content);
  if (!bytes.length) throw new SafeError("This file is empty");
  const image = imageType(bytes);
  if (image) {
    if (bytes.length > MAX_IMAGE_BYTES) throw new SafeError("This image is larger than 3 MB, too large to show");
    return { image: { mimeType: image, data: Buffer.from(bytes).toString("base64") } };
  }
  if (isPdf(bytes)) {
    const { text, pages } = await readPdf(bytes, pdfMs);
    return { pages, ...part(clean(text), start) };
  }
  const text = readText(bytes, mimeType);
  if (text === undefined) throw new SafeError("This file type cannot be opened yet. PDF, images, and text files such as CSV work");
  return part(clean(mimeType === "text/html" ? textFromHtml(text) : text), start);
}
