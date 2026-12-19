import assert from "node:assert/strict";
import { test } from "node:test";
import { arrivedToday, MAX_ARRIVED, today } from "../connector/today.mjs";

test("today counts only what happened since midnight here, each site once, and what was stopped", () => {
  const now = new Date(2026, 11, 18, 15, 0).getTime();
  const at = (hours, minutes = 0) => new Date(2026, 11, 18, hours, minutes).getTime();
  const entries = [
    { time: new Date(2026, 11, 17, 23, 59).getTime(), tool: "read_email", ok: true, about: "yesterday" },
    { time: at(0), tool: "read_email", ok: true, about: "a" },
    { time: at(9), tool: "read_email", ok: true, about: "b" },
    { time: at(9, 5), tool: "reply_email", ok: true, about: "ana@shop.example, \"Re: order\"" },
    { time: at(10), tool: "sign_in", ok: true, about: "github.com, mason" },
    { time: at(11), tool: "sign_in", ok: true, about: "github.com, mason" },
    { time: at(12), tool: "sign_in", ok: true, about: "vercel.com, mason" },
    { time: at(12, 30), tool: "sign_up", ok: true, about: "resend.com, mason" },
    { time: at(13), tool: "remember", ok: true, about: "" },
    { time: at(13, 30), tool: "reply_email", ok: false, about: "You said no" },
    { time: at(14), tool: "read_page", ok: true, about: "" },
    { time: at(16), tool: "remember", ok: true, about: "later than now" },
  ];
  assert.deepEqual(today(entries, now), { read: 2, replied: 1, sites: 2, accounts: 1, notes: 1, blocked: 1 });
  assert.deepEqual(today([], now), { read: 0, replied: 0, sites: 0, accounts: 0, notes: 0, blocked: 0 });
});

test("emails in counts since midnight across pages and stops at the first older one", async () => {
  const now = new Date(2026, 11, 18, 15, 0).getTime();
  const at = (day, hours) => ({ receivedAt: new Date(2026, 11, day, hours).toISOString() });
  const pages = { first: { emails: [at(18, 14), at(18, 9)], before: "p2" }, p2: { emails: [at(18, 1), at(17, 23), at(17, 8)], before: "p3" } };
  const asked = [];
  const list = async (before) => { asked.push(before ?? "first"); return pages[before ?? "first"]; };
  assert.equal(await arrivedToday(list, now), 3);
  assert.deepEqual(asked, ["first", "p2"]); // The third page is never fetched.
  assert.equal(await arrivedToday(async () => ({ emails: [] }), now), 0);
  const busy = async (before) => ({ emails: Array.from({ length: 50 }, () => at(18, 12)), before: `${Number(before ?? 0) + 1}` });
  assert.equal(await arrivedToday(busy, now), MAX_ARRIVED);
});
