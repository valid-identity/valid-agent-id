import assert from "node:assert/strict";
import { test } from "node:test";
import { findNotes } from "../connector/client.mjs";

const notes = [
  "The weekly report goes to Lina on Thursdays, in two short paragraphs.",
  "Prefers the train over flying.",
  "Orbit Hosting sends the invoice around the 5th.",
  "Laporan bulanan dikirim ke Budi.",
  "会議は毎週月曜日の朝にあります。",
  "Mom's birthday is May 3. She likes orchids.",
].map((text, id) => ({ id, text }));
const first = (search) => findNotes(notes, search)[0]?.id;

test("a question finds the right note, also with another ending, a typo or in another language", () => {
  for (const [search, id] of [["who gets the weekly report", 0], ["reports", 0], ["thurday", 0], ["LINA", 0], ["trains", 1], ["hosting invoices", 2], ["laporan", 3], ["会議", 4], ["birthday of my mom", 5], ["orchid", 5]]) assert.equal(first(search), id, search);
  assert.deepEqual(findNotes(notes, "zebra"), []);
  assert.deepEqual(findNotes([], "report"), []);
  assert.deepEqual(findNotes(notes, "?!"), []);
});

test("500 long notes are indexed and searched in a moment", () => {
  const many = Array.from({ length: 500 }, (_, id) => ({ id, text: `Note ${id} ${"the client prefers short answers about batteries ".repeat(20)}` }));
  many.push({ id: 500, text: notes[0].text });
  const start = performance.now();
  assert.equal(findNotes(many, "who gets the weekly report")[0].id, 500);
  assert.ok(performance.now() - start < 1_000);
});
