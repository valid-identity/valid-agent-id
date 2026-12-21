// The trial inbox of /try/ on the real Worker, with an empty database in memory.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { boxKeyOf, open } from "../src/crypto.mjs";
import { allowedName } from "../src/names.mjs";
import worker from "../src/worker.mjs";

const HOUR = 60 * 60_000;

function world() {
  const db = new DatabaseSync(":memory:");
  db.exec(readFileSync(new URL("../schema.sql", import.meta.url), "utf8"));
  const prepare = (sql, args = []) => ({
    bind: (...next) => prepare(sql, next),
    run: async () => ({ meta: { changes: Number(db.prepare(sql).run(...args).changes) } }),
    first: async () => db.prepare(sql).get(...args) ?? null,
    all: async () => ({ results: db.prepare(sql).all(...args) }),
  });
  const env = { MAIL_DOMAIN: "mail.test", SERVER_SECRET: "test", DB: { prepare }, MAIL: { put: async () => assert.fail("a trial email went to the agents' storage") } };
  const request = (path, method = "GET", body, ip = "203.0.113.5") => {
    const text = body && JSON.stringify(body);
    return worker.fetch(new Request(`http://x${path}`, { method, body: text, headers: { "cf-connecting-ip": ip, ...(text && { "content-length": String(text.length) }) } }), env);
  };
  const start = async (ip) => {
    const secret = crypto.getRandomValues(new Uint8Array(32));
    const answer = await request("/try", "POST", { boxKey: boxKeyOf(secret) }, ip);
    return { secret, status: answer.status, ...(await answer.json()) };
  };
  const send = async (to, text = "The code is swordfish") => {
    const raw = new TextEncoder().encode(`From: a@example.com\r\nSubject: Secret plan\r\n\r\n${text}`);
    let refused = null;
    await worker.email({ to, from: "a@example.com", headers: new Headers({ from: "a@example.com" }), raw, rawSize: raw.length, setReject: (why) => { refused = why; } }, env);
    return refused;
  };
  const list = async (name) => (await (await request(`/try/${name}`)).json()).emails;
  return { db, env, request, start, send, list };
}

test("an email to a trial inbox is stored locked, and only the visitor's key opens it", async () => {
  const { db, request, start, send, list } = world();
  const mine = await start();
  assert.equal(mine.status, 201);
  assert.match(mine.address, /^try-[a-z0-9]{10}@mail\.test$/);
  assert.equal(await send(mine.address), null);
  const [row] = await list(mine.name);
  const stored = new Uint8Array(await (await request(`/try/${mine.name}/${row.id}`)).arrayBuffer());
  assert.match(new TextDecoder().decode(open(stored, mine.secret, `${row.id}/raw`)), /The code is swordfish/);
  assert.throws(() => open(stored, crypto.getRandomValues(new Uint8Array(32)), `${row.id}/raw`));
  for (const table of ["tries", "try_emails"]) {
    for (const kept of db.prepare(`SELECT * FROM ${table}`).all()) {
      const all = Object.values(kept).map((v) => (v instanceof Uint8Array ? Buffer.from(v).toString("latin1") : String(v))).join(" ");
      assert.doesNotMatch(all, /swordfish|Secret plan|example\.com/);
    }
  }
});

test("the sample email takes the same way, and an inbox holds five emails", async () => {
  const { request, start, send, list } = world();
  const mine = await start();
  assert.equal((await request(`/try/${mine.name}/sample`, "POST")).status, 201);
  for (let i = 0; i < 4; i += 1) assert.equal(await send(mine.address), null);
  assert.match(await send(mine.address), /holds 5/);
  assert.equal((await request(`/try/${mine.name}/sample`, "POST")).status, 409);
  assert.equal((await list(mine.name)).length, 5);
});

test("after an hour the inbox stops, and the hourly run deletes everything in it", async (t) => {
  const { db, env, request, start, send } = world();
  const mine = await start();
  await send(mine.address);
  t.mock.timers.enable({ apis: ["Date"], now: Date.now() + HOUR + 1 });
  assert.equal((await request(`/try/${mine.name}`)).status, 404);
  assert.equal(await send(mine.address), "Address not found");
  const jobs = [];
  t.mock.method(console, "error", () => {}); // The other hourly jobs have no chain here.
  await worker.scheduled({ scheduledTime: Date.now() }, env, { waitUntil: (job) => jobs.push(job) });
  await Promise.all(jobs);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM tries").get().n + db.prepare("SELECT COUNT(*) AS n FROM try_emails").get().n, 0);
});

test("limits: 20 inboxes a day per connection, small emails, a working key, and no agent takes such a name", async () => {
  const { request, start, send } = world();
  const first = await start();
  for (let i = 0; i < 19; i += 1) assert.equal((await start()).status, 201);
  assert.equal((await start()).status, 429);
  assert.equal((await start("198.51.100.9")).status, 201);
  assert.match(await send(first.address, "x".repeat(300 * 1024)), /256 KB/);
  assert.equal(await send("try-0000000000@mail.test"), "Address not found");
  assert.equal((await request("/try", "POST", { boxKey: "00" }, "198.51.100.9")).status, 400);
  assert.equal((await request("/try/nova")).status, 404);
  assert.equal(allowedName("try-abcdefghjk"), false);
  assert.equal(allowedName("tryout"), true);
});

test("the public numbers don't count trial inboxes", async () => {
  const { request, start, send } = world();
  await send((await start()).address);
  const { agents, emails } = await (await request("/stats")).json();
  assert.deepEqual([agents, emails], [0, 0]);
});
