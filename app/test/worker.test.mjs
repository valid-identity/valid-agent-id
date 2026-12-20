// The real Worker on an empty database in memory. Most of these are attacks that worked once.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { decodeFunctionData, encodeAbiParameters, keccak256, parseAbi, parseTransaction, recoverTransactionAddress, toEventSelector } from "viem";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { claimMessage, hexToBytes, keysFromSignature, newRecoveryCode, open, signRequest } from "../src/crypto.mjs";
import { agentIdIn, REGISTRY } from "../src/identity.mjs";
import { allowedName } from "../src/names.mjs";
import { payerIn, USDG } from "../src/pay.mjs";
import { provenSender } from "../src/sender.mjs";
import worker from "../src/worker.mjs";

const bytes = (text) => new TextEncoder().encode(text);

function world(vars = {}) {
  const db = new DatabaseSync(":memory:");
  db.exec(readFileSync(new URL("../schema.sql", import.meta.url), "utf8"));
  const prepare = (sql, args = []) => ({
    bind: (...next) => prepare(sql, next),
    run: async () => ({ meta: { changes: Number(db.prepare(sql).run(...args).changes) } }),
    first: async () => db.prepare(sql).get(...args) ?? null,
    all: async () => ({ results: db.prepare(sql).all(...args) }),
  });
  const files = new Map();
  const sent = [];
  const env = {
    MAIL_DOMAIN: "mail.test", SERVER_SECRET: "test", DAILY_REPLIES_TOTAL: 90, CLAIMS_PER_DAY: 1000, DB: { prepare },
    MAIL: { put: async (k, v) => files.set(k, v), get: async (k) => (files.has(k) ? { body: files.get(k) } : null), delete: async (k) => { [k].flat().forEach((key) => files.delete(key)); } },
    EMAIL: { send: async (mail) => sent.push(mail) }, ...vars,
  };
  const request = (path, options) => worker.fetch(new Request(`http://x${path}`, options), env);

  async function claim(name, { ip = "203.0.113.5", old = false, account = privateKeyToAccount(generatePrivateKey()), extra = {} } = {}) {
    const keys = keysFromSignature(await account.signMessage({ message: "x" }), newRecoveryCode());
    const body = { name, boxKey: keys.boxKey, authKey: keys.authKey, issuedAt: Date.now() };
    const signature = await account.signMessage({ message: claimMessage({ domain: env.MAIL_DOMAIN, ...body }) });
    const text = JSON.stringify({ ...body, wallet: account.address, signature, ...extra });
    const response = await request("/claim", { method: "POST", body: text, headers: { "cf-connecting-ip": ip, "content-length": String(text.length) } });
    const { status } = response;
    const answer = await response.json();
    if (old) db.prepare("UPDATE mailboxes SET created_at = 0 WHERE name = ?").run(name);
    const call = async (method, path, value) => {
      const part = value && bytes(JSON.stringify(value));
      const time = Date.now();
      return request(path, { method, body: part, headers: { "x-mailbox": name, "x-time": String(time), "x-signature": signRequest(keys.authSecret, method, path, time, part), ...(part && { "content-length": String(part.length) }) } });
    };
    const inbox = async () => (await (await call("GET", "/messages")).json()).messages.map((row) => ({ id: row.id, ...JSON.parse(new TextDecoder().decode(open(hexToBytes(row.preview), keys.boxSecret, `${row.id}/preview`))) }));
    const reply = async (mail, change = {}) => (await call("PUT", `/replies/${crypto.randomUUID()}`, { email: mail.id, ...mail.reply, subject: "s", text: "t", ...change })).status;
    return { status, answer, name, call, inbox, reply };
  }
  async function receive(to, headers, { dmarc = "pass", from = "me@evil.example", forwardedBy } = {}) {
    const lines = [...(dmarc ? [["Authentication-Results", `mx.cloudflare.net; spf=pass; dmarc=${dmarc}`]] : []), ...Object.entries({ From: from, Subject: "Hi", ...headers })];
    const raw = bytes(`${lines.map(([k, v]) => `${k}: ${v}`).join("\r\n")}\r\n\r\nx`);
    let refused = null;
    await worker.email({ to: `${to}@${env.MAIL_DOMAIN}`, from: forwardedBy ?? from, headers: new Headers(lines), raw, rawSize: raw.length, setReject: (why) => { refused = why; } }, env);
    return refused;
  }
  // A pack the wallet paid for, without the chain.
  const packFor = (account, agents = 1) => db.prepare("INSERT INTO payments (tx, wallet, kind, agents, paid_at) VALUES (?, ?, 'agent', ?, 0)").run(`0x${crypto.randomUUID()}`, account.address.toLowerCase(), agents);
  return { env, db, sent, claim, receive, request, packFor };
}

test("a reply only goes to the proven sender, never to a Reply-To", async () => {
  const { claim, receive, sent } = world();
  const nova = await claim("nova", { old: true });
  await receive("nova", { "Reply-To": "victim@bank.example" });
  const [mail] = await nova.inbox();
  assert.equal(mail.reply.to, "me@evil.example");
  assert.equal(await nova.reply(mail), 201);
  assert.equal(await nova.reply(mail, { to: "victim@bank.example" }), 403);
  assert.equal(await nova.reply(mail, { email: crypto.randomUUID() }), 403);
  assert.equal(await nova.reply(mail, { until: mail.reply.until + 1 }), 403);
  assert.equal(await (await claim("other")).reply(mail), 403);
  assert.deepEqual(sent.map((m) => m.to), ["me@evil.example"]);
});

test("only the check that Cloudflare put on top proves a sender", () => {
  const from = (...lines) => provenSender(bytes(`${lines.join("\r\n")}\r\n\r\nFrom: body@evil.example`));
  const good = "Authentication-Results: mx.cloudflare.net; spf=pass; dkim=pass; dmarc=pass";
  assert.equal(from(good, 'From: "Bank, Inc" <a@bank.example>'), "a@bank.example");
  assert.equal(from("Authentication-Results: mx.cloudflare.net;\r\n spf=pass;\r\n dmarc=pass header.from=bank.example", "From: a@bank.example"), "a@bank.example");
  for (const lines of [
    ["From: a@bank.example"],
    ["Authentication-Results: mx.cloudflare.net; dmarc=fail", good, "From: a@bank.example"],
    ["Authentication-Results: mx.evil.example; dmarc=pass", good, "From: a@bank.example"],
    ['Authentication-Results: mx.cloudflare.net; spf=pass smtp.mailfrom="x; dmarc=pass; y"@evil.example; dmarc=none', "From: a@bank.example"],
    ["Authentication-Results: mx.cloudflare.net; spf=fail (x; dmarc=pass )", "From: a@bank.example"],
    ["Authentication-Results: mx.cloudflare.net; dmarc=pass; dmarc=fail", "From: a@bank.example"],
    [good, "From: a@bank.example, b@evil.example"],
    [good, "From: a@bank.example", "From: b@evil.example"],
    [good, "From: nobody"],
    [good],
  ]) assert.equal(from(...lines), null, lines.join(" | "));
});

test("limits: new addresses 5 a day and a third together, others 20, and 5 for one email", async () => {
  const { claim, receive, sent } = world();
  const honest = await claim("honest", { old: true });
  const write = async (box, emails) => { for (let i = 0; i < emails; i += 1) await receive(box.name, {}); return box.inbox(); };
  let spam = 0;
  for (let i = 0; i < 8; i += 1) {
    const box = await claim(`fresh-${i}`);
    for (const mail of await write(box, 2)) for (let j = 0; j < 5; j += 1) if ((await box.reply(mail)) === 201) spam += 1;
  }
  assert.equal(spam, 30);
  const mails = await write(honest, 5);
  const results = [];
  for (const mail of mails) for (let i = 0; i < 6; i += 1) results.push(await honest.reply(mail));
  assert.deepEqual(results.slice(0, 6), [201, 201, 201, 201, 201, 429]);
  assert.equal(results.filter((s) => s === 201).length, 20);
  assert.equal(sent.length, 50);
});

test("a pass ends after 30 days", async (t) => {
  const { claim, receive } = world();
  const nova = await claim("nova", { old: true });
  await receive("nova", {});
  const [mail] = await nova.inbox();
  t.mock.timers.enable({ apis: ["Date"], now: Date.now() + 31 * 24 * 60 * 60_000 });
  assert.equal(await nova.reply(mail), 403);
});

test("one sender cannot fill a mailbox", async () => {
  const { claim, receive, db } = world();
  const nova = await claim("nova");
  for (let i = 0; i < 50; i += 1) assert.equal(await receive("nova", {}, { from: `x${i}@s${i}.evil.example` }), null);
  assert.match(await receive("nova", {}, { from: "new@t.evil.example" }), /Too many/);
  assert.equal(await receive("nova", {}, { from: "ana@cafe.test.com" }), null);
  db.prepare("UPDATE messages SET size = 10000000").run();
  assert.match(await receive("nova", {}, { from: "ana@cafe.test.com" }), /full/);
  assert.match(await receive("nobody", {}), /not found/);
  assert.ok(!JSON.stringify(db.prepare("SELECT * FROM messages").all()).includes("evil"));
  assert.equal(nova.status, 201);
});

test("names that look official are refused", () => {
  for (const name of ["admin", "administrator", "mailer-daemon", "sysadmin", "ssladmin", "valid", "val1d", "vaiid", "valid-support", "support-team", "adm1n", "dmarc", "xn--pypal-4ve", "postmaster", "w3bmaster", "no-reply", "a", "-ab", "UPPER"]) assert.ok(!allowedName(name), name);
  for (const name of ["nova", "budi-agent", "max-42", "helper-bot", "infobot", "r2d2"]) assert.ok(allowedName(name), name);
});

test("one connection only claims a few addresses a day, without its IP being kept", async () => {
  const { claim, db } = world({ CLAIMS_PER_DAY: undefined });
  const from = async (ip, names) => { const all = []; for (const name of names) all.push((await claim(name, { ip })).status); return all; };
  assert.deepEqual(await from("203.0.113.5", ["aaa", "bbb", "ccc", "ddd", "eee", "fff"]), [201, 201, 201, 201, 201, 429]);
  assert.deepEqual(await from("203.0.113.6", ["ggg"]), [201]);
  for (let i = 0; i < 5; i += 1) await claim(`six-${i}`, { ip: `2001:db8:1:2::${i + 1}` });
  assert.deepEqual([(await claim("six-x", { ip: "2001:db8:1:2:9:9:9:9" })).status, (await claim("six-y", { ip: "2001:db8:1:3::1" })).status], [429, 201]);
  assert.ok(!JSON.stringify(db.prepare("SELECT * FROM claims").all()).includes("203.0"));
});

test("it refuses to run with the public test secret on a real domain, and refuses huge requests", async () => {
  const { env, request } = world();
  assert.equal((await request("/claim", { method: "POST", body: "x".repeat(200_000), headers: { "content-length": "200000" } })).status, 413);
  await assert.rejects(worker.fetch(new Request("http://x/messages"), { ...env, MAIL_DOMAIN: "real.example", SERVER_SECRET: "local-test-only" }), /SERVER_SECRET/);
  await assert.rejects(worker.fetch(new Request("http://x/messages"), { ...env, SERVER_SECRET: "" }), /SERVER_SECRET/);
});

// A real USDG transfer on Robinhood Chain, read from the public node on 2026-12-16.
const transfer = JSON.parse(readFileSync(new URL("./files/usdg-transfer.json", import.meta.url), "utf8"));
const [, sender, receiver] = transfer.logs.find(({ address, topics }) => address === USDG && topics[0].startsWith("0xddf252ad")).topics.map((topic) => `0x${topic.slice(-40)}`);

test("a real transfer counts for the wallet that paid, and nothing that only looks like one", () => {
  const deal = { payTo: receiver, price: "51.637551" };
  assert.equal(payerIn(transfer, deal), sender);
  assert.equal(payerIn(transfer, { ...deal, payTo: `0x${receiver.slice(2).toUpperCase()}` }), sender);
  const change = (part) => ({ ...transfer, logs: transfer.logs.map((log) => ({ ...log, ...part })) });
  for (const [why, receipt, terms] of [
    ["not in a block", null], ["failed", { ...transfer, status: "0x0" }], ["another token", change({ address: `0x${"1".repeat(40)}` })],
    ["someone else got it", transfer, { payTo: sender }], ["too little", transfer, { price: "51.637552" }], ["too much", transfer, { price: "5" }], ["one unit short", change({ data: "0x4c4b3f" }), { price: "5" }],
  ]) assert.equal(payerIn(receipt, { ...deal, ...terms }), null, why);
  assert.equal(payerIn(change({ data: "0x4c4b40" }), { ...deal, price: "5" }), sender); // Exactly 5 USDG.
});

test("one agent per wallet is free, and each pack adds its agents", async (t) => {
  const account = privateKeyToAccount(generatePrivateKey());
  const topic = (address) => `0x${address.slice(2).toLowerCase().padStart(64, "0")}`;
  const paidBy = (from, usdg) => ({ ...transfer, logs: transfer.logs.map((log) => ({ ...log, topics: [log.topics[0], topic(from), topic(receiver)], data: `0x${(usdg * 1e6).toString(16)}` })) });
  let receipt = null;
  let asked = 0;
  t.mock.method(globalThis, "fetch", async () => { asked += 1; if (receipt === "down") throw new Error("down"); return Response.json({ result: receipt }); });
  const { claim, request, db } = world({ PAY_TO: receiver, RPC_URL: "http://chain" });
  const pay = async (tx) => { const text = JSON.stringify({ tx }); const r = await request("/payments", { method: "POST", body: text, headers: { "cf-connecting-ip": "203.0.113.5", "content-length": String(text.length) } }); return [r.status, (await r.json()).paid]; };
  const tx = (n) => `0x${String(n).repeat(64)}`;
  const deal = { to: receiver, token: USDG, chain: 4663 };

  assert.equal((await claim("ali", { account })).status, 201);
  const second = await claim("siti", { account });
  assert.deepEqual([second.status, second.answer.packs, second.answer.hold], [402, [{ agents: 1, price: "3", ...deal }, { agents: 5, price: "10", ...deal }, { agents: 10, price: "15", ...deal }], undefined]);
  assert.equal((await claim("ali", { account })).status, 409); // Told before paying that the name is gone.

  assert.deepEqual(await pay(tx(1)), [202, false]);
  receipt = "down";
  assert.deepEqual(await pay(tx(1)), [503, undefined]);
  receipt = paidBy(`0x${"9".repeat(40)}`, 3);
  assert.deepEqual(await pay(tx(2)), [200, true]); // Someone else's payment helps only them.
  assert.equal((await claim("siti", { account })).status, 402);
  receipt = paidBy(account.address, 4);
  assert.deepEqual(await pay(tx(3)), [400, undefined]); // No pack costs 4 USDG.
  receipt = paidBy(account.address, 3);
  assert.deepEqual([await pay(tx(1)), await pay(tx(1))], [[200, true], [200, true]]);
  const both = await Promise.all([claim("siti", { account }), claim("dewi", { account })]);
  assert.deepEqual(both.map(({ status }) => status).sort(), [201, 402]);

  // A pack of 5 is five more, counted once however often it is reported.
  receipt = paidBy(account.address, 10);
  assert.deepEqual([await pay(tx(4)), await pay(tx(4))], [[200, true], [200, true]]);
  const five = await Promise.all(["budi", "eka", "fajar", "gita", "hana", "indah"].map((name) => claim(name, { account })));
  assert.deepEqual(five.map(({ status }) => status).sort(), [201, 201, 201, 201, 201, 402]);
  assert.deepEqual(db.prepare("SELECT kind, agents FROM payments WHERE wallet = ? ORDER BY agents").all(account.address.toLowerCase()).map((row) => ({ ...row })), [{ kind: "agent", agents: 1 }, { kind: "agent", agents: 5 }]);
  assert.deepEqual([await pay("0x12"), await pay(`${tx(1)}0`)], [[400, undefined], [400, undefined]]);
  const before = asked;
  for (let i = 0; i < 110; i += 1) { receipt = null; await pay(`0x${i.toString(16).padStart(64, "0")}`); }
  assert.ok(asked - before <= 100);
});

test("nobody is asked to pay while no wallet is set to receive it", async () => {
  const account = privateKeyToAccount(generatePrivateKey());
  const { claim, request } = world();
  await claim("ali", { account });
  const second = await claim("siti", { account });
  assert.deepEqual([second.status, second.answer.packs], [403, undefined]);
  assert.equal((await request("/payments", { method: "POST", body: JSON.stringify({ tx: `0x${"1".repeat(64)}` }), headers: { "content-length": "78" } })).status, 404);
});

// A world with a fake Amazon, fake domain records and a fake chain. Everything else is the real Worker.
function domainWorld(t) {
  const w = world({ PAY_TO: receiver, RPC_URL: "http://chain", DOMAIN_PRICE: "12", SES_KEY_ID: "key", SES_SECRET: "secret", SES_REGION: "eu-west-1" });
  const net = { records: {}, signed: new Set(), identities: new Set(), sent: [], receipts: {}, down: false };
  t.mock.method(globalThis, "fetch", async (input, init) => {
    const request = new Request(input, init);
    const url = new URL(request.url);
    if (net.down) throw new Error("down");
    if (url.hostname === "cloudflare-dns.com") {
      const found = net.records[url.searchParams.get("name")];
      return Response.json(found ? { Status: 0, Answer: found.map((value) => ({ type: 16, data: `"${value}"` })) } : { Status: 3 });
    }
    if (url.hostname === "chain") return Response.json({ result: net.receipts[(await request.json()).params[0]] ?? null });
    assert.equal(url.host, "email.eu-west-1.amazonaws.com");
    assert.match(request.headers.get("authorization"), /^AWS4-HMAC-SHA256 Credential=key\/\d{8}\/eu-west-1\/ses\/aws4_request/);
    const domain = url.pathname.split("/")[4];
    if (url.pathname.endsWith("/outbound-emails")) { net.sent.push(await request.json()); return Response.json({ MessageId: "1" }); }
    if (request.method === "POST") {
      const { EmailIdentity } = await request.json();
      if (net.identities.has(EmailIdentity)) return Response.json({}, { status: 400, headers: { "x-amzn-errortype": "AlreadyExistsException" } });
      net.identities.add(EmailIdentity);
      return Response.json({ DkimAttributes: { Tokens: ["t1", "t2", "t3"] } });
    }
    if (request.method === "DELETE") { net.identities.delete(domain); return Response.json({}); }
    return Response.json({ VerifiedForSendingStatus: net.signed.has(domain), DkimAttributes: { Tokens: ["t1", "t2", "t3"] } });
  });
  const topic = (address) => `0x${address.slice(2).toLowerCase().padStart(64, "0")}`;
  let n = 0;
  const pays = async (account, amount) => {
    const tx = `0x${String(++n).padStart(64, "0")}`;
    net.receipts[tx] = { ...transfer, logs: transfer.logs.map((log) => ({ ...log, topics: [log.topics[0], topic(account.address), topic(receiver)], data: `0x${(amount * 1e6).toString(16)}` })) };
    const text = JSON.stringify({ tx });
    return (await w.request("/payments", { method: "POST", body: text, headers: { "content-length": String(text.length) } })).status;
  };
  const ask = async (agent, method, path, value) => { const r = await agent.call(method, `/address${path}`, value ?? (method === "GET" || method === "DELETE" ? undefined : {})); return { status: r.status, ...(await r.json()) }; };
  // Puts the records where the page says they belong.
  const addRecords = (own) => { const [proof] = own.records; net.records[proof.name] = [proof.value]; net.signed.add(own.domain); };
  return { ...w, net, pays, ask, addRecords };
}
const wallet = () => privateKeyToAccount(generatePrivateKey());

test("an own domain: free to receive, and to answer from it only with proof and payment", async (t) => {
  const { claim, receive, sent, net, pays, ask, addRecords } = domainWorld(t);
  const account = wallet();
  const ali = await claim("ali", { account, old: true });
  for (const address of ["nope", "a@localhost", "x@mail.test", "x@sub.mail.test", "a@com", "Ali <a@protela.com>", ""]) assert.equal((await ask(ali, "PUT", "", { address })).status, 400, address);
  const own = await ask(ali, "PUT", "", { address: " Admin@Protela.com " });
  assert.deepEqual([own.address, own.arrived, own.proven, own.canReply], ["admin@protela.com", false, false, false]);
  assert.deepEqual(own.records.map(({ type, name }) => `${type} ${name}`), ["TXT _valid.protela.com", ...["t1", "t2", "t3"].map((x) => `CNAME ${x}._domainkey.protela.com`)]);

  // Forwarding works at once, without proof or payment.
  assert.equal(await receive("ali", { To: "admin@protela.com" }, { from: "ana@shop.example", forwardedBy: "srs0=x@protela.com" }), null);
  assert.equal((await ask(ali, "GET", "")).arrived, true);
  const [mail] = await ali.inbox();
  const from = { from: "admin@protela.com" };
  assert.equal(await ali.reply(mail, from), 409);
  assert.equal((await ask(ali, "POST", "/pay")).status, 409); // Nobody pays before it works.

  assert.deepEqual((await ask(ali, "POST", "/check")).found, { proof: false, signing: false });
  net.signed.add("protela.com"); // Somebody set the domain up for us, but not this wallet.
  assert.equal((await ask(ali, "POST", "/check")).proven, false);
  addRecords(own);
  assert.equal((await ask(ali, "POST", "/check")).proven, true);
  assert.equal(await ali.reply(mail, from), 409);
  const bill = await ask(ali, "POST", "/pay");
  assert.deepEqual([bill.status, bill.pay.price, bill.pay.from], [402, "12", account.address.toLowerCase()]);

  assert.equal(await pays(account, 3), 200); // That buys an agent, not a year.
  assert.equal((await ask(ali, "POST", "/pay")).status, 402);
  assert.equal(await pays(wallet(), 12), 200); // Someone else's.
  assert.equal((await ask(ali, "POST", "/pay")).status, 402);
  assert.equal(await pays(account, 12), 200);
  const done = await ask(ali, "POST", "/pay");
  assert.equal(done.canReply, true);
  assert.ok(Math.abs(done.paidUntil - Date.now() - 365 * 24 * 3600_000) < 10_000);
  assert.equal((await ask(ali, "POST", "/pay")).status, 409); // Not twice by accident.

  assert.equal(await ali.reply(mail, from), 201);
  assert.equal(await ali.reply(mail), 201); // The usual address still works.
  assert.deepEqual([net.sent.length, net.sent[0].FromEmailAddress, net.sent[0].Destination.ToAddresses], [1, "admin@protela.com", ["ana@shop.example"]]);
  assert.match(net.sent[0].Content.Simple.Body.Text.Data, /Written by an AI agent\. admin@protela\.com/);
  assert.deepEqual(sent.map((m) => m.from), ["ali@mail.test"]);
  for (const other of ["ceo@protela.com", "admin@protela.com.evil.example", "siti@mail.test", "", null]) assert.equal(await ali.reply(mail, { from: other }), 409, String(other));

  // Another agent of the same wallet is covered by the same payment. One of another wallet is not.
  const siti = await claim("siti", { account });
  assert.equal((await ask(siti, "PUT", "", { address: "admin@protela.com" })).status, 409);
  assert.equal((await ask(siti, "PUT", "", { address: "siti@protela.com" })).canReply, true);
  const thief = await claim("thief");
  assert.deepEqual([(await ask(thief, "PUT", "", { address: "admin@protela.com" })).canReply, (await ask(thief, "POST", "/check")).proven], [false, false]);
  await receive("thief", {});
  assert.equal(await thief.reply((await thief.inbox())[0], from), 409);
  assert.equal((await ask(thief, "POST", "/pay")).status, 409);
});

test("a domain with a new owner goes to the new owner, and the old one can no longer answer from it", async (t) => {
  const { claim, receive, pays, net, ask, addRecords } = domainWorld(t);
  const [before, after] = [wallet(), wallet()];
  const old = await claim("old", { account: before, old: true });
  const mine = await ask(old, "PUT", "", { address: "hi@protela.com" });
  addRecords(mine);
  await ask(old, "POST", "/check");
  await pays(before, 12);
  assert.equal((await ask(old, "POST", "/pay")).canReply, true);
  const next = await claim("next", { account: after });
  const theirs = await ask(next, "PUT", "", { address: "hi@protela.com" });
  const name = "_valid.protela.com";
  assert.notEqual(theirs.records[0].value, mine.records[0].value);
  net.records[name] = [mine.records[0].value, theirs.records[0].value];
  assert.equal((await ask(next, "POST", "/check")).status, 409); // Both records there, so the first one keeps it.
  net.records[name] = [theirs.records[0].value];
  assert.equal((await ask(next, "POST", "/check")).proven, true);
  await receive("old", {});
  assert.equal(await old.reply((await old.inbox())[0], { from: "hi@protela.com" }), 409);
  assert.equal((await ask(next, "GET", "")).canReply, false); // Pays for itself.
});

test("a paid year ends, can be renewed only near its end, and the rest keeps working", async (t) => {
  const { claim, receive, pays, ask, addRecords } = domainWorld(t);
  const account = wallet();
  const ali = await claim("ali", { account, old: true });
  addRecords(await ask(ali, "PUT", "", { address: "admin@protela.com" }));
  await ask(ali, "POST", "/check");
  await pays(account, 12);
  const { paidUntil } = await ask(ali, "POST", "/pay");
  const day = 24 * 3600_000;
  t.mock.timers.enable({ apis: ["Date"], now: paidUntil - 30 * day });
  await pays(account, 12);
  assert.equal((await ask(ali, "POST", "/pay")).paidUntil, paidUntil + 365 * day); // No day is lost.
  t.mock.timers.setTime(paidUntil + 366 * day);
  await receive("ali", { To: "admin@protela.com" });
  const [mail] = await ali.inbox();
  assert.deepEqual([await ali.reply(mail, { from: "admin@protela.com" }), await ali.reply(mail)], [409, 201]);
});

test("own domains: a stopped network, floods and forgotten domains do no harm", async (t) => {
  const { claim, ask, net, db } = domainWorld(t);
  const ali = await claim("ali");
  for (let i = 0; i < 5; i += 1) assert.equal((await ask(ali, "PUT", "", { address: `a@shop${i}.example` })).status, 200);
  assert.equal((await ask(ali, "PUT", "", { address: "a@shop9.example" })).status, 429);
  assert.equal(net.identities.size, 5);
  net.down = true;
  assert.equal((await ask(ali, "POST", "/check")).status, 503);
  net.down = false;
  db.prepare("UPDATE domains SET added_at = 0").run();
  db.prepare("DELETE FROM claims").run();
  assert.equal((await ask(ali, "PUT", "", { address: "a@new.example" })).status, 200);
  assert.deepEqual([...net.identities], ["new.example"]);
  assert.deepEqual([(await ask(ali, "DELETE", "")).status, (await ask(ali, "GET", "")).address, (await ask(ali, "POST", "/nope")).status], [200, undefined, 404]);
});

test("forwarded email is counted by who really wrote it", async () => {
  const { claim, receive } = world();
  await claim("ali");
  for (let i = 0; i < 60; i += 1) assert.equal(await receive("ali", {}, { from: `x@shop${i}.example`, forwardedBy: "srs0=a@protela.com" }), null);
  for (let i = 0; i < 50; i += 1) await receive("ali", {}, { dmarc: "fail", from: "x@evil.example", forwardedBy: "srs0=a@protela.com" });
  assert.match(await receive("ali", {}, { dmarc: "fail", from: "x@evil.example", forwardedBy: "srs0=a@protela.com" }), /Too many/);
});

test("the fake chain of the local tests sells nothing on a real domain", async () => {
  const { sells } = await import("../src/pay.mjs");
  const till = { PAY_TO: receiver, RPC_URL: "http://127.0.0.1:8798" };
  assert.deepEqual([sells({ ...till, MAIL_DOMAIN: "mail.test" }), sells({ ...till, MAIL_DOMAIN: "real.example" }), sells({ ...till, RPC_URL: "https://rpc.example", MAIL_DOMAIN: "real.example" }), sells({ MAIL_DOMAIN: "mail.test" })], [true, false, true, false]);
});

test("without Amazon an own domain still receives, and nothing is offered, checked or sold", async (t) => {
  const { env, claim, receive, sent, db } = world({ MAIL_DOMAIN: "real.example", PAY_TO: receiver, RPC_URL: "https://chain", DOMAIN_PRICE: "10" });
  t.mock.method(globalThis, "fetch", async () => { throw new Error("nothing may be asked outside"); });
  const account = wallet();
  const ali = await claim("ali", { account, old: true });
  const ask = async (method, path, value) => { const r = await ali.call(method, `/address${path}`, value); return { status: r.status, ...(await r.json()) }; };
  const own = await ask("PUT", "", { address: "admin@protela.com" });
  assert.deepEqual([own.status, own.offered, own.price, own.records, own.canReply, own.canPay], [200, false, undefined, [], false, false]);
  await receive("ali", { To: "Admin <admin@protela.com>" }, { from: "ana@shop.example", forwardedBy: "srs0=x@protela.com" });
  assert.equal((await ask("GET", "")).arrived, true);
  assert.deepEqual([(await ask("POST", "/check", {})).status, (await ask("POST", "/pay", {})).status], [404, 409]);
  const [mail] = await ali.inbox();
  assert.deepEqual([await ali.reply(mail, { from: "admin@protela.com" }), await ali.reply(mail)], [409, 201]);
  assert.deepEqual(sent.map((m) => m.from), ["ali@real.example"]);
  // Amazon is added later: the same address gets its records then, and nothing that came in is lost.
  Object.assign(env, { SES_KEY_ID: "key", SES_SECRET: "secret", SES_REGION: "eu-west-1" });
  t.mock.method(globalThis, "fetch", async () => Response.json({ DkimAttributes: { Tokens: ["t1", "t2", "t3"] } }));
  assert.deepEqual([(await ask("GET", "")).offered, (await ask("GET", "")).records], [true, []]);
  const later = await ask("PUT", "", { address: "admin@protela.com" });
  assert.deepEqual([later.records.length, later.arrived], [4, true]);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM domains").get().n, 1);
});

test("notes belong to one agent, and a full memory refuses new ones but keeps the old", async () => {
  const { db, claim } = world();
  const [nova, other] = [await claim("nova"), await claim("other")];
  const id = crypto.randomUUID();
  assert.equal((await nova.call("PUT", `/notes/${id}`, "locked")).status, 200);
  assert.deepEqual((await (await other.call("GET", "/notes")).json()).notes, []);
  assert.equal((await other.call("DELETE", `/notes/${id}`)).status, 404);
  assert.equal((await nova.call("PUT", `/notes/${crypto.randomUUID()}`, "x".repeat(9_000))).status, 413);
  assert.deepEqual((await (await nova.call("GET", "/logins")).json()).logins, []);
  for (let i = 1; i < 500; i += 1) db.prepare("INSERT INTO notes VALUES ('nova', ?, 0, x'00')").run(crypto.randomUUID());
  const full = await nova.call("PUT", `/notes/${crypto.randomUUID()}`, "one more");
  assert.equal(full.status, 409);
  assert.match((await full.json()).error, /memory is full/);
  assert.equal((await nova.call("DELETE", `/notes/${id}`)).status, 200);
  assert.equal((await nova.call("PUT", `/notes/${crypto.randomUUID()}`, "one more")).status, 200);
});

test("an agent has one locked settings record, which only it can read", async () => {
  const { claim } = world();
  const [nova, other] = [await claim("nova"), await claim("other")];
  const id = "00000000-0000-4000-8000-000000000000";
  assert.equal((await nova.call("PUT", `/settings/${id}`, "locked role")).status, 200);
  assert.equal((await nova.call("PUT", `/settings/${crypto.randomUUID()}`, "a second one")).status, 409);
  assert.equal((await nova.call("PUT", `/settings/${id}`, "changed role")).status, 200);
  assert.equal((await (await nova.call("GET", "/settings")).json()).settings.length, 1);
  assert.deepEqual((await (await other.call("GET", "/settings")).json()).settings, []);
  assert.equal((await other.call("DELETE", `/settings/${id}`)).status, 404);
});

test("the website may call the agent API from the owner's browser, and still needs the agent's signature", async () => {
  const site = "https://site.test";
  const { claim, request } = world({ SITE_ORIGIN: site });
  const nova = await claim("nova");
  const asked = (origin) => request("/messages", { method: "OPTIONS", headers: { origin, "access-control-request-method": "GET" } });
  const ok = await asked(site);
  assert.equal(ok.status, 204);
  assert.equal(ok.headers.get("access-control-allow-origin"), site);
  assert.match(ok.headers.get("access-control-allow-headers"), /x-signature/);
  const evil = await asked("https://evil.example");
  assert.deepEqual([evil.status, evil.headers.get("access-control-allow-origin")], [403, null]);
  // Without the agent's keys the website gets nothing, only a refusal it can read.
  const unsigned = await request("/messages", { headers: { origin: site, "x-mailbox": "nova", "x-time": String(Date.now()), "x-signature": "00" } });
  assert.deepEqual([unsigned.status, unsigned.headers.get("access-control-allow-origin")], [401, site]);
  // Another site's page can't read answers in the browser, and the agent's own calls work as before.
  assert.equal((await request("/messages", { headers: { origin: "https://evil.example" } })).headers.get("access-control-allow-origin"), null);
  assert.equal((await nova.call("GET", "/messages")).status, 200);
  // The account page keeps its own, narrower headers.
  assert.equal((await request("/account", { method: "OPTIONS", headers: { origin: site } })).headers.get("access-control-allow-headers"), "authorization, content-type");
});

test("the public numbers count wallets, agents and who was used this week, and name nobody", async () => {
  const { db, claim, request, packFor } = world();
  const stats = async () => (await request("/stats")).json();
  const pick = ({ wallets, agents, activeThisWeek }) => ({ wallets, agents, activeThisWeek });
  const { days, ...empty } = await stats();
  assert.deepEqual(empty, { wallets: 0, agents: 0, activeThisWeek: 0, withEmail: 0, emails: 0, withLogins: 0, logins: 0, withMemory: 0, notes: 0, chainIds: 0, seals: 0, payments: 0, earnedUsdg: 0 });
  assert.equal(days.list.length, 30);
  assert.equal(days.list.at(-1).date, new Date().toISOString().slice(0, 10));
  const account = privateKeyToAccount(generatePrivateKey());
  packFor(account);
  const nova = await claim("nova", { account });
  await claim("emma", { account });
  const mason = await claim("mason");
  assert.deepEqual(pick(await stats()), { wallets: 2, agents: 3, activeThisWeek: 0 }); // Made, but not used yet.
  for (const agent of [nova, nova, mason]) await agent.call("GET", "/notes");
  assert.deepEqual(pick(await stats()), { wallets: 2, agents: 3, activeThisWeek: 2 });
  db.exec("UPDATE mailboxes SET active_day = active_day - 7 WHERE name = 'mason'");
  assert.deepEqual(pick(await stats()), { wallets: 2, agents: 3, activeThisWeek: 1 });
  const time = Date.now();
  assert.equal((await request("/notes", { headers: { "x-mailbox": "mason", "x-time": String(time), "x-signature": "00" } })).status, 401);
  assert.deepEqual((await stats()).activeThisWeek, 1); // A stranger cannot raise the number.
});

test("the public numbers add up what agents hold and what was paid, as totals only", async () => {
  const { db, claim, request } = world();
  const stats = async () => (await request("/stats")).json();
  await claim("nova");
  await claim("emma");
  db.exec(`INSERT INTO messages (id, mailbox, received_at, size, preview, sent, sender) VALUES ('m1', 'nova', 1, 10, 'x', 0, ''), ('m2', 'nova', 2, 10, 'x', 0, ''), ('m3', 'emma', 3, 10, 'x', 1, '')`);
  db.exec(`INSERT INTO payments (tx, wallet, kind, agents, paid_at) VALUES ('0x1', 'w', 'agent', 5, 1), ('0x2', 'w', 'agent', 1, 1), ('0x3', 'w', 'agent', 1, 1)`);
  const now = await stats();
  assert.deepEqual([now.withEmail, now.emails], [1, 2]); // A reply that was sent is not an email that arrived.
  assert.deepEqual([now.payments, now.earnedUsdg], [3, 16]); // 10 for five agents, 3 and 3 for one each.
  assert.equal(JSON.stringify(now).includes("nova"), false);
  // Day by day: both agents were made today, emma long ago is counted before the 30 days.
  assert.deepEqual([now.days.agentsBefore, now.days.list.at(-1).agents], [0, 2]);
  db.exec("UPDATE mailboxes SET created_at = 1000 WHERE name = 'emma'");
  db.exec(`UPDATE messages SET received_at = ${Date.now()} WHERE id IN ('m1', 'm2')`);
  const later = await stats();
  assert.deepEqual([later.days.agentsBefore, later.days.list.at(-1).agents, later.days.list.at(-1).emails], [1, 1, 2]);
});

// A real entry in the ERC-8004 agent registry on Robinhood Chain: Stockpit, agent 26989, read from the public node on 2026-12-18.
const registered = JSON.parse(readFileSync(new URL("./files/erc8004-register.json", import.meta.url), "utf8"));
const stockpit = { uri: "https://stockpit.pro/agent-registration.json", wallet: "0x857E51fc0d2028A193ea041bca06D21563c5920f" };
const REGISTERED = toEventSelector("Registered(uint256,string,address)");

test("a real registration gives its number, and nothing that only looks like one does", () => {
  assert.equal(agentIdIn(registered, stockpit), "26989");
  assert.equal(agentIdIn(registered, { ...stockpit, wallet: stockpit.wallet.toLowerCase() }), "26989");
  const change = (part) => ({ ...registered, logs: registered.logs.map((log) => ({ ...log, ...part })) });
  for (const [why, receipt, terms] of [
    ["not in a block", null], ["failed", { ...registered, status: "0x0" }], ["another contract", change({ address: `0x${"1".repeat(40)}` })],
    ["another wallet", registered, { wallet: `0x${"9".repeat(40)}` }], ["another profile", registered, { uri: "https://stockpit.pro/other.json" }], ["broken text", change({ data: "0x12" })],
  ]) assert.equal(agentIdIn(receipt, { ...stockpit, ...terms }), null, why);
});

test("the owner's wallet registers an agent once, and the profile names the number", async (t) => {
  const account = wallet();
  let receipt = null;
  let asked = 0;
  t.mock.method(globalThis, "fetch", async (input, init) => {
    if (JSON.parse(init.body).method !== "eth_getTransactionReceipt") throw new Error("not this test"); // Who holds the token: see the test of a moved ID.
    asked += 1;
    if (receipt === "down") throw new Error("down");
    return Response.json({ result: receipt });
  });
  const { claim, request, packFor } = world({ RPC_URL: "http://chain" });
  packFor(account);
  const nova = await claim("nova", { account });
  const other = await claim("other", { account });
  const ask = async (agent, method, value) => { const r = await agent.call(method, "/identity", value); return { status: r.status, ...(await r.json()) }; };
  const profile = async (name) => { const r = await request(`/agents/${name}.json`); return { status: r.status, ...(await r.json()) }; };

  const before = await ask(nova, "GET");
  assert.deepEqual(before, { status: 200, uri: "http://x/agents/nova.json", wallet: account.address.toLowerCase(), registry: REGISTRY, chain: 4663, agentId: null, holder: null, sponsored: false, wanted: true, started: false, open: true, stopped: false, short: null });
  assert.deepEqual([(await profile("nova")).services[0].endpoint, (await profile("nova")).registrations], ["nova@mail.test", []]);
  assert.equal((await profile("nobody")).status, 404);

  // Stockpit's real receipt, as if a wallet had registered a profile here.
  const topic = (address) => `0x${address.slice(2).toLowerCase().padStart(64, "0")}`;
  const madeBy = (from, uri = before.uri) => ({ ...registered, logs: registered.logs.map((log) => (log.topics[0] === REGISTERED ? { ...log, topics: [log.topics[0], log.topics[1], topic(from)], data: encodeAbiParameters([{ type: "string" }], [uri]) } : log)) });
  const tx = (n) => `0x${String(n).repeat(64)}`;
  assert.equal((await ask(nova, "POST", { tx: "0x12" })).status, 400);
  assert.deepEqual([(await ask(nova, "POST", { tx: tx(1) })).status, asked], [202, 1]); // Not in a block yet.
  receipt = "down";
  assert.equal((await ask(nova, "POST", { tx: tx(1) })).status, 503);
  receipt = madeBy(wallet().address);
  assert.match((await ask(nova, "POST", { tx: tx(2) })).error, /did not register nova from the wallet that owns it/);
  receipt = madeBy(account.address);
  assert.equal((await ask(other, "POST", { tx: tx(3) })).status, 400); // Same wallet, but the profile of nova.
  const done = await ask(nova, "POST", { tx: tx(3) });
  assert.deepEqual([done.status, done.agentId], [200, "26989"]);
  assert.deepEqual((await profile("nova")).registrations, [{ agentId: 26989, agentRegistry: `eip155:4663:${REGISTRY}` }]);
  assert.deepEqual([(await ask(other, "GET")).agentId, (await profile("other")).registrations], [null, []]);

  // Registered once. Another transaction is not even looked up.
  receipt = "down";
  const calls = asked;
  assert.deepEqual([(await ask(nova, "POST", { tx: tx(4) })).agentId, (await ask(nova, "GET")).agentId, asked], ["26989", "26989", calls]);
});

test("without a chain to read, nothing is registered and nothing is asked", async (t) => {
  t.mock.method(globalThis, "fetch", async () => { throw new Error("nothing may be asked outside"); });
  for (const vars of [{}, { MAIL_DOMAIN: "real.example", RPC_URL: "http://127.0.0.1:8798" }]) {
    const nova = await world(vars).claim("nova");
    const answer = await nova.call("GET", "/identity");
    assert.equal((await answer.json()).open, false);
    assert.equal((await nova.call("POST", "/identity", { tx: `0x${"1".repeat(64)}` })).status, 404);
  }
});

test("the website account: a wallet signature shows that wallet's agents and counts, nothing else", async () => {
  const { accountMessage } = await import("../src/account.mjs");
  const site = "https://valididentity.pro";
  const { db, claim, request } = world({ SITE_ORIGIN: site });
  const owner = privateKeyToAccount(generatePrivateKey());
  const nova = await claim("nova", { account: owner });
  await claim("other");
  await nova.call("PUT", `/notes/${crypto.randomUUID()}`, "locked");
  db.prepare("INSERT INTO identities VALUES ('nova', '27014', '0x01', 0)").run();

  const signIn = async (account, change = {}) => {
    const issuedAt = Date.now();
    const signature = await account.signMessage({ message: accountMessage({ domain: "mail.test", wallet: account.address.toLowerCase(), issuedAt }) });
    const text = JSON.stringify({ wallet: account.address, issuedAt, signature, ...change });
    return request("/account/session", { method: "POST", body: text, headers: { origin: site, "content-length": String(text.length) } });
  };
  const view = (token, origin = site) => request("/account", { headers: { authorization: `Bearer ${token}`, origin } });

  const session = await signIn(owner);
  assert.equal(session.status, 200);
  assert.equal(session.headers.get("access-control-allow-origin"), site);
  const { token } = await session.json();
  const seen = await view(token);
  assert.equal(seen.status, 200);
  const body = await seen.json();
  assert.deepEqual(body.agents.map(({ name, address, agentId, notes, logins, emails }) => ({ name, address, agentId, notes, logins, emails })),
    [{ name: "nova", address: "nova@mail.test", agentId: "27014", notes: 1, logins: 0, emails: 0 }]);
  assert.equal(body.allowance, 1);
  assert.deepEqual([body.agents[0].stopped, body.short, "holding" in body], [false, null, false]); // Holder tiers show once the token exists.
  assert.ok(!JSON.stringify(body).includes("locked") && !("box_key" in body.agents[0])); // Counts only, never what is inside.

  // Another wallet sees only its own, and a changed or old token, signature or time counts for nothing.
  assert.deepEqual((await (await view((await (await signIn(privateKeyToAccount(generatePrivateKey()))).json()).token)).json()).agents, []);
  assert.equal((await view(token.replace(/^0x(.)/, (_, c) => `0x${c === "0" ? "1" : "0"}`))).status, 401); // Always a different wallet.
  const [wallet, , mac] = token.split(".");
  assert.equal((await view(`${wallet}.${Date.now() + 9e9}.${mac}`)).status, 401);
  assert.equal((await view(`${wallet}.${Date.now() - 1}.${mac}`)).status, 401);
  assert.equal((await signIn(owner, { signature: "0x00" })).status, 401);
  assert.equal((await signIn(owner, { issuedAt: Date.now() - 10 * 60_000 })).status, 400);

  // Only the website itself may read answers in a browser.
  assert.equal((await view(token, "https://evil.example")).headers.get("access-control-allow-origin"), null);
  assert.equal((await request("/account", { method: "OPTIONS", headers: { origin: "https://evil.example" } })).status, 403);
  assert.equal((await request("/account", { method: "OPTIONS", headers: { origin: site } })).status, 204);
});

test("letting an agent go needs a fresh signature from the wallet that owns it, deletes what it holds, and keeps the name", async () => {
  const { letGoMessage } = await import("../src/account.mjs");
  const site = "https://valididentity.pro";
  const { db, env, claim, receive, request } = world({ SITE_ORIGIN: site });
  const owner = privateKeyToAccount(generatePrivateKey());
  const nova = await claim("nova", { account: owner });
  assert.equal(nova.status, 201);
  await receive("nova", {});
  await nova.call("PUT", `/notes/${crypto.randomUUID()}`, "locked");
  db.prepare("INSERT INTO identities VALUES ('nova', '27014', '0x01', 0)").run();
  const [mail] = await nova.inbox();
  assert.ok(await env.MAIL.get(`nova/${mail.id}`));

  const letGo = async (account, { name = "nova", signed = name, issuedAt = Date.now() } = {}) => {
    const signature = await account.signMessage({ message: letGoMessage({ domain: "mail.test", name: signed, issuedAt }) });
    const text = JSON.stringify({ name, issuedAt, signature });
    return request("/account/let-go", { method: "POST", body: text, headers: { origin: site, "content-length": String(text.length) } });
  };
  // Another wallet, a signature for another name, or an old one changes nothing.
  assert.equal((await letGo(privateKeyToAccount(generatePrivateKey()))).status, 401);
  assert.equal((await letGo(owner, { signed: "other" })).status, 401);
  assert.equal((await letGo(owner, { issuedAt: Date.now() - 10 * 60_000 })).status, 400);
  assert.equal((await nova.call("GET", "/notes")).status, 200);

  const gone = await letGo(owner);
  assert.equal(gone.status, 200);
  assert.equal(gone.headers.get("access-control-allow-origin"), site);
  // Nothing opens it, no email arrives, and nothing it held is left. The public ID stays.
  assert.equal((await nova.call("GET", "/notes")).status, 401);
  assert.equal(await receive("nova", {}), "Address not found");
  assert.equal(await env.MAIL.get(`nova/${mail.id}`), null);
  assert.deepEqual(["messages", "notes"].map((t) => db.prepare(`SELECT COUNT(*) AS n FROM ${t} WHERE mailbox = 'nova'`).get().n), [0, 0]);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM identities").get().n, 1);
  assert.equal((await request("/agents/nova.json")).status, 410);
  assert.equal((await letGo(owner)).status, 404);

  // The place on the wallet is free again, but the name is never given out again.
  const again = await claim("nova", { account: owner });
  assert.equal(again.status, 409);
  assert.match(again.answer.error, /let go/);
  assert.equal((await claim("nova-two", { account: owner })).status, 201);
  const totals = await (await request("/stats")).json();
  assert.deepEqual([totals.agents, totals.wallets, totals.days.list.at(-1).agents], [1, 1, 1]);
});

test("the amount says what was bought, so a domain year that costs the same as a pack is not sold", async () => {
  const { paidFor, sellsDomains } = await import("../src/pay.mjs");
  const topic = (address) => `0x${address.slice(2).toLowerCase().padStart(64, "0")}`;
  const paying = (usdg) => ({ ...transfer, logs: transfer.logs.map((log) => ({ ...log, topics: [log.topics[0], topic(sender), topic(receiver)], data: `0x${(usdg * 1e6).toString(16)}` })) });
  const till = { PAY_TO: receiver, RPC_URL: "http://chain", MAIL_DOMAIN: "mail.test" };
  assert.deepEqual([sellsDomains({ ...till, DOMAIN_PRICE: "10" }), sellsDomains({ ...till, DOMAIN_PRICE: "10.000000" }), sellsDomains({ ...till, DOMAIN_PRICE: "12" }), sellsDomains(till)], [false, false, true, false]);
  assert.deepEqual(paidFor(paying(10), { ...till, DOMAIN_PRICE: "10" }), { kind: "agent", agents: 5, wallet: sender });
  assert.deepEqual(paidFor(paying(12), { ...till, DOMAIN_PRICE: "12" }), { kind: "domain", agents: 0, wallet: sender });
  assert.deepEqual([paidFor(paying(3), till).agents, paidFor(paying(15), till).agents, paidFor(paying(5), till)], [1, 10, null]);
});

test("$VALID holders get agents without paying, a day to fix a drop, and stopped agents still get email", async (t) => {
  const token = `0x${"7".repeat(40)}`;
  const million = 10n ** 24n; // 18 decimals.
  const account = wallet();
  const me = account.address.toLowerCase();
  const balances = new Map([[me, 5n * million]]);
  const net = { down: false, reads: 0, receipt: null };
  t.mock.method(globalThis, "fetch", async (input, init) => {
    const { method, params } = JSON.parse(init.body);
    if (method === "eth_getTransactionReceipt") return Response.json({ result: net.receipt });
    assert.deepEqual([method, params[0].to, params[1]], ["eth_call", token, "latest"]);
    net.reads += 1;
    if (net.down) throw new Error("down");
    return Response.json({ result: `0x${(balances.get(`0x${params[0].data.slice(-40)}`) ?? 0n).toString(16)}` });
  });
  const { env, claim, receive, request } = world({ PAY_TO: receiver, RPC_URL: "http://chain", VALID_TOKEN: token });
  const run = async (at) => { const waits = []; await worker.scheduled({ scheduledTime: at }, env, { waitUntil: (work) => waits.push(work) }); await Promise.all(waits); };
  const status = async (agent) => { const r = await agent.call("GET", "/notes"); return r.status === 403 ? (await r.json()).stopped && "stopped" : r.status; };
  const identity = async (agent) => (await agent.call("GET", "/identity")).json();

  // 5M is five agents. The balance is read once, when the free agent is used up.
  const agents = [];
  for (const name of ["ali", "budi", "citra", "dewi", "eka"]) { const made = await claim(name, { account }); assert.equal(made.status, 201, name); agents.push(made); }
  const [ali, budi, citra, dewi, eka] = agents;
  const sixth = await claim("fajar", { account });
  assert.deepEqual([sixth.status, sixth.answer.hold], [402, [{ hold: 10_000_000, agents: 10 }, { hold: 5_000_000, agents: 5 }, { hold: 1_000_000, agents: 2 }]]);
  assert.equal(net.reads, 1);

  // Not read again within the day.
  const day = 24 * 3600_000;
  let now = Date.now();
  await run(now + 3600_000);
  assert.equal(net.reads, 1);

  // Down to 1M, which is two agents: a day of warning, and everything still works.
  balances.set(me, million);
  now += day;
  await run(now);
  assert.equal(net.reads, 2);
  assert.deepEqual((await identity(eka)).short, { shortSince: now, stopsAt: now + day });
  assert.deepEqual(await Promise.all(agents.map(status)), [200, 200, 200, 200, 200]);
  await run(now + 3600_000); // Short wallets are read every hour.
  assert.deepEqual([net.reads, await status(eka)], [3, 200]);

  // A chain that does not answer stops nobody.
  net.down = true;
  await run(now + day);
  assert.deepEqual(await status(eka), 200);
  net.down = false;

  // After the day, the newest extra agents stop. The AI app can't use them, the owner's page sees why, and email still arrives.
  await run(now + day);
  assert.deepEqual(await Promise.all(agents.map(status)), [200, 200, "stopped", "stopped", "stopped"]);
  assert.deepEqual([(await identity(eka)).stopped, (await identity(ali)).stopped], [true, false]);
  assert.equal(await receive("eka", {}), null);
  assert.equal((await eka.call("PUT", `/notes/${crypto.randomUUID()}`, "x")).status, 403);

  // A pack turns the oldest stopped one back on at once.
  const topic = (address) => `0x${address.slice(2).toLowerCase().padStart(64, "0")}`;
  net.receipt = { ...transfer, logs: transfer.logs.map((log) => ({ ...log, topics: [log.topics[0], topic(me), topic(receiver)], data: `0x${(3e6).toString(16)}` })) };
  const text = JSON.stringify({ tx: `0x${"5".repeat(64)}` });
  assert.equal((await request("/payments", { method: "POST", body: text, headers: { "content-length": String(text.length) } })).status, 200);
  assert.deepEqual(await Promise.all(agents.map(status)), [200, 200, 200, "stopped", "stopped"]);

  // Back to 5M: all on within the hour, and the warning is gone.
  balances.set(me, 5n * million);
  await run(now + day + 3600_000);
  assert.deepEqual(await Promise.all(agents.map(status)), [200, 200, 200, 200, 200]);
  assert.equal((await identity(eka)).short, null);

  // Nothing at all: the pack and the free agent stay on, the first agent first.
  balances.set(me, 0n);
  now += 3 * day;
  await run(now);
  await run(now + day);
  assert.deepEqual(await Promise.all(agents.map(status)), [200, 200, "stopped", "stopped", "stopped"]);
  assert.deepEqual([await status(ali), await status(budi)], [200, 200]);
  assert.equal((await claim("gita", { account })).status, 402);
});

test("before the token exists, nothing is read from the chain and no tier is shown", async (t) => {
  t.mock.method(globalThis, "fetch", async () => { throw new Error("nothing may be asked outside"); });
  const { env, claim } = world({ PAY_TO: receiver, RPC_URL: "http://chain" });
  const account = wallet();
  await claim("ali", { account });
  const second = await claim("budi", { account });
  assert.deepEqual([second.status, "hold" in second.answer], [402, false]);
  const waits = [];
  await worker.scheduled({ scheduledTime: Date.now() + 9e9 }, env, { waitUntil: (work) => waits.push(work) });
  await Promise.all(waits);
});

test("5M $VALID includes answering from an own domain, without a paid year", async (t) => {
  const { claim, db, ask, addRecords, receive } = domainWorld(t);
  const account = wallet();
  const ali = await claim("ali", { account, old: true });
  const own = await ask(ali, "PUT", "", { address: "admin@protela.com" });
  addRecords(own);
  assert.deepEqual(await ask(ali, "POST", "/check").then(({ canReply, canPay, included }) => [canReply, canPay, included]), [false, true, false]);
  db.prepare("INSERT INTO holdings (wallet, agents, domain, checked_at) VALUES (?, 5, 1, ?)").run(account.address.toLowerCase(), Date.now());
  const held = await ask(ali, "GET", "");
  assert.deepEqual([held.canReply, held.canPay, held.included], [true, false, true]);
  await receive("ali", { To: "admin@protela.com" }, { from: "ana@shop.example", forwardedBy: "srs0=x@protela.com" });
  const [mail] = await ali.inbox();
  assert.equal(await ali.reply(mail, { from: "admin@protela.com" }), 201);
});

// A fake Robinhood Chain that signs nothing itself: it reads the sponsor's signed transactions and answers like the registry.
function sponsorChain(t) {
  const abi = parseAbi(["function register(string agentURI) returns (uint256)", "function transferFrom(address from, address to, uint256 tokenId)"]);
  const topic = (value) => `0x${BigInt(value).toString(16).padStart(64, "0")}`;
  const chain = { nonce: 0, receipts: new Map(), hold: false, balance: 10n ** 18n, failTransfer: false, nextId: 30000n, sent: [], owners: new Map() };
  t.mock.method(globalThis, "fetch", async (input, init) => {
    const { method, params } = JSON.parse(init.body);
    const ok = (result) => Response.json({ result });
    if (method === "eth_getTransactionCount") return ok(`0x${chain.nonce.toString(16)}`);
    if (method === "eth_estimateGas") return ok("0x40000");
    if (method === "eth_gasPrice") return ok("0x989680");
    if (method === "eth_getBalance") return ok(`0x${chain.balance.toString(16)}`);
    if (method === "eth_getTransactionReceipt") return ok(chain.hold ? null : chain.receipts.get(params[0]) ?? null);
    if (method === "eth_call") { // ownerOf(tokenId) on the registry, as an ERC-721 answers it.
      assert.deepEqual([params[0].to, params[0].data.slice(0, 10)], [REGISTRY, "0x6352211e"]);
      const holder = chain.owners.get(BigInt(`0x${params[0].data.slice(10)}`));
      return holder ? ok(`0x${holder.slice(2).padStart(64, "0")}`) : Response.json({ error: { code: 3, message: "execution reverted" } });
    }
    assert.equal(method, "eth_sendRawTransaction");
    if (chain.broke) return Response.json({ error: { code: -32000, message: "insufficient funds for gas" } });
    const tx = parseTransaction(params[0]);
    const from = (await recoverTransactionAddress({ serializedTransaction: params[0] })).toLowerCase();
    assert.deepEqual([tx.chainId, tx.to.toLowerCase(), tx.nonce], [4663, REGISTRY.toLowerCase(), chain.nonce]);
    chain.nonce += 1;
    const { functionName, args } = decodeFunctionData({ abi, data: tx.data });
    chain.sent.push({ functionName, args: args.map(String), from });
    let receipt;
    if (functionName === "register") {
      const id = chain.nextId++;
      chain.owners.set(id, from);
      receipt = { status: "0x1", logs: [{ address: REGISTRY, topics: [toEventSelector("Registered(uint256,string,address)"), topic(id), topic(from)], data: encodeAbiParameters([{ type: "string" }], [args[0]]) }] };
    } else {
      const ok = !chain.failTransfer && chain.owners.get(args[2]) === from && args[0].toLowerCase() === from;
      if (ok) chain.owners.set(args[2], args[1].toLowerCase());
      receipt = { status: ok ? "0x1" : "0x0", logs: [] };
    }
    const hash = keccak256(params[0]);
    chain.receipts.set(hash, receipt);
    if (chain.loseAnswer) { chain.loseAnswer = false; throw new Error("connection reset"); }
    return ok(hash);
  });
  return chain;
}

test("the sponsor key works as wallets export it: without 0x, or pasted with a new line", async () => {
  const { sponsorKey, sponsoring } = await import("../src/sponsor.mjs");
  const { sealing } = await import("../src/seal.mjs");
  const key = generatePrivateKey();
  const chain = { RPC_URL: "https://chain.example", SERVER_URL: "https://api.valid.test" };
  for (const pasted of [key, key.slice(2), `${key.slice(2)}\n`, ` ${key.toUpperCase().replace("0X", "0x")} `]) {
    const env = { ...chain, SPONSOR_KEY: pasted };
    assert.equal(sponsorKey(env).toLowerCase(), key.toLowerCase());
    assert.equal(privateKeyToAccount(sponsorKey(env)).address, privateKeyToAccount(key).address);
    assert.deepEqual([sponsoring(env), sealing(env)], [true, true]);
  }
  for (const bad of [undefined, "", "0x1234", "not a key", `${key}00`]) {
    const env = { ...chain, SPONSOR_KEY: bad };
    assert.deepEqual([sponsorKey(env), sponsoring(env), sealing(env)], [null, false, false]);
  }
});

test("the owner page learns who holds the ID token now, and a move under way never counts as moved away", async (t) => {
  const { sponsorIds } = await import("../src/sponsor.mjs");
  const chain = sponsorChain(t);
  const { env, claim } = world({ RPC_URL: "http://chain", SPONSOR_KEY: generatePrivateKey(), SERVER_URL: "https://api.valid.test" });
  const owner = wallet();
  const nova = await claim("nova", { account: owner });
  const identity = async () => (await nova.call("GET", "/identity")).json();
  await nova.call("GET", "/notes");
  chain.failTransfer = true; // Registered by Valid, not moved yet: no ID shown, so nothing to warn about.
  await sponsorIds(env, Date.now(), async () => {});
  assert.deepEqual([(await identity()).agentId, (await identity()).holder], [null, null]);
  chain.failTransfer = false;
  await sponsorIds(env, Date.now() + 26 * 3_600_000, async () => {});
  const { agentId, holder, wallet: owns } = await identity();
  assert.deepEqual([agentId !== null, holder, owns], [true, owner.address.toLowerCase(), owner.address.toLowerCase()]);
  const elsewhere = wallet().address.toLowerCase();
  chain.owners.set(BigInt(agentId), elsewhere); // The owner sold or sent the token.
  assert.deepEqual([(await identity()).holder, (await identity()).wallet], [elsewhere, owner.address.toLowerCase()]); // Valid still follows the owner's wallet.
  chain.owners.delete(BigInt(agentId)); // Burned, or the chain does not say.
  assert.equal((await identity()).holder, null);
});

test("Valid registers the ID of a used agent, moves it to the owner's wallet, and never twice", async (t) => {
  const { sponsorIds } = await import("../src/sponsor.mjs");
  const chain = sponsorChain(t);
  const key = generatePrivateKey();
  const me = privateKeyToAccount(key).address.toLowerCase();
  const { env, claim, request, sent, db } = world({ RPC_URL: "http://chain", SPONSOR_KEY: key, SERVER_URL: "https://api.valid.test", ALERT_TO: "owner@valid.example" });
  const run = (at = Date.now()) => sponsorIds(env, at, async () => {});
  const owners = [wallet(), wallet(), wallet()];
  const [nova, emma, mason] = await Promise.all(["nova", "emma", "mason"].map((name, i) => claim(name, { account: owners[i] })));
  const identity = async (agent) => (await agent.call("GET", "/identity")).json();

  // Not used yet: nothing.
  await run();
  assert.equal(chain.sent.length, 0);
  assert.equal((await identity(nova)).sponsored, true);

  // Used once: registered by Valid, then moved to the owner.
  for (const agent of [nova, emma]) await agent.call("GET", "/notes");
  await run();
  assert.deepEqual(chain.sent.map(({ functionName, from }) => `${functionName} ${from === me}`), ["register true", "register true", "transferFrom true", "transferFrom true"]);
  assert.deepEqual(chain.sent.slice(0, 2).map(({ args }) => args[0]).sort(), ["https://api.valid.test/agents/emma.json", "https://api.valid.test/agents/nova.json"]);
  const novaId = (await identity(nova)).agentId;
  assert.equal(chain.owners.get(BigInt(novaId)), owners[0].address.toLowerCase());
  assert.equal((await identity(nova)).uri, "https://api.valid.test/agents/nova.json");
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM identities WHERE mailbox = 'mason'").get().n, 0); // Asking would count as using mason.
  assert.deepEqual((await (await request("/agents/nova.json")).json()).registrations, [{ agentId: Number(novaId), agentRegistry: `eip155:4663:${REGISTRY}` }]);
  await run();
  assert.equal(chain.sent.length, 4); // Never a second one.

  // A slow chain: the registration waits, and the next run finishes it instead of registering again.
  chain.hold = true;
  const dewi = await claim("dewi");
  await dewi.call("GET", "/notes");
  await run();
  await run();
  assert.deepEqual(chain.sent.slice(4).map(({ functionName }) => functionName), ["register"]);
  chain.hold = false;
  await run();
  assert.deepEqual([chain.sent.length, (await identity(dewi)).agentId !== null], [6, true]);

  // A move that fails on chain is tried again. The ID itself is not made twice.
  chain.failTransfer = true;
  const eka = await claim("eka");
  await eka.call("GET", "/notes");
  await run();
  assert.equal((await identity(eka)).agentId, null);
  chain.failTransfer = false;
  await run();
  assert.deepEqual(chain.sent.slice(6).map(({ functionName }) => functionName), ["register", "transferFrom", "transferFrom"]);
  assert.notEqual((await identity(eka)).agentId, null);

  // A registration that never reaches a block is given up after an hour, then made again.
  chain.hold = true;
  const fajar = await claim("fajar");
  await fajar.call("GET", "/notes");
  await run();
  await run(Date.now() + 2 * 3600_000);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM sponsorships WHERE mailbox = 'fajar'").get().n, 0);
  chain.hold = false;
  await run(Date.now() + 2 * 3600_000);
  assert.notEqual((await identity(fajar)).agentId, null);

  // A stopped agent waits. At most 100 a day.
  const gita = await claim("gita");
  await gita.call("GET", "/notes");
  db.prepare("UPDATE mailboxes SET stopped_at = 1 WHERE name = 'gita'").run();
  const sentBefore = chain.sent.length;
  await run();
  assert.equal(chain.sent.length, sentBefore);
  db.prepare("UPDATE mailboxes SET stopped_at = NULL WHERE name = 'gita'").run();
  const insert = db.prepare("INSERT INTO sponsorships (mailbox, register_tx, started_at, done_at) VALUES (?, '0x0', ?, ?)");
  const filler = db.prepare("INSERT INTO mailboxes (name, wallet, box_key, auth_key, created_at) VALUES (?, '0x1', '', '', 0)");
  for (let i = 0; i < 100; i += 1) { filler.run(`filler${i}`); insert.run(`filler${i}`, Date.now(), Date.now()); }
  await run();
  assert.equal(chain.sent.length, sentBefore);
  await run(Date.now() + 25 * 3600_000);
  assert.notEqual((await identity(gita)).agentId, null);

  // From here on a day later, past the 100 above.
  const later = Date.now() + 26 * 3600_000;
  // The node took a registration but the answer got lost: it still counts, and is not sent twice.
  chain.loseAnswer = true;
  const hana = await claim("hana");
  await hana.call("GET", "/notes");
  const before = chain.sent.length;
  await run(later);
  await run(later);
  assert.deepEqual(chain.sent.slice(before).map(({ functionName }) => functionName), ["register", "transferFrom"]);
  assert.notEqual((await identity(hana)).agentId, null);

  // Out of ETH: the node refuses, nothing is written down, and the next run tries again.
  chain.broke = true;
  const ina = await claim("ina");
  await ina.call("GET", "/notes");
  await run(later);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM sponsorships WHERE mailbox = 'ina'").get().n, 0);
  chain.broke = false;
  await run(later);
  assert.notEqual((await identity(ina)).agentId, null);

  // Running low: one email a day to the owner of Valid, and agents keep working.
  assert.equal(sent.length, 0);
  chain.balance = 10n ** 12n;
  await run();
  await run();
  assert.deepEqual(sent.map(({ to, subject }) => `${to} ${subject}`), ["owner@valid.example Valid: the ID wallet is running low"]);
  assert.match(sent[0].text, new RegExp(me, "i"));
});

test("without a sponsor key or server address, Valid registers nothing and the owner's own way stays", async (t) => {
  const chain = sponsorChain(t);
  const { env, claim } = world({ RPC_URL: "http://chain", SPONSOR_KEY: generatePrivateKey() });
  const nova = await claim("nova");
  await nova.call("GET", "/notes");
  const waits = [];
  await worker.scheduled({ scheduledTime: Date.now() }, env, { waitUntil: (work) => waits.push(work) });
  await Promise.all(waits);
  assert.deepEqual([chain.sent.length, (await (await nova.call("GET", "/identity")).json()).sponsored], [0, false]);
});

test("an owner can say no to the public ID: when making the agent, or later until it is on chain", async (t) => {
  const { sponsorIds } = await import("../src/sponsor.mjs");
  const chain = sponsorChain(t);
  const { env, claim } = world({ RPC_URL: "http://chain", SPONSOR_KEY: generatePrivateKey(), SERVER_URL: "https://api.valid.test" });
  const run = () => sponsorIds(env, Date.now(), async () => {});
  const identity = async (agent) => (await agent.call("GET", "/identity")).json();
  const choose = async (agent, wanted) => { const r = await agent.call("PUT", "/identity", { wanted }); return { status: r.status, ...(await r.json()) }; };

  assert.equal((await claim("odd", { extra: { publicId: "no" } })).status, 400);
  const quiet = await claim("quiet", { extra: { publicId: false } });
  const later = await claim("later");
  assert.deepEqual([(await identity(quiet)).wanted, (await identity(later)).wanted], [false, true]);
  assert.equal((await choose(later, false)).wanted, false);
  await run();
  assert.equal(chain.sent.length, 0); // Both used, neither wanted.

  // Changed back: made on the next run, and from then on it can't be called off.
  assert.equal((await choose(quiet, true)).wanted, true);
  chain.hold = true;
  await run();
  assert.deepEqual([(await identity(quiet)).started, (await choose(quiet, false)).status], [true, 409]);
  chain.hold = false;
  await run();
  assert.notEqual((await identity(quiet)).agentId, null);
  assert.equal((await choose(quiet, false)).status, 409);
  assert.equal((await choose(later, "x")).status, 400);
  assert.equal((await identity(later)).agentId, null);
});

test("the seal tree: every leaf proves into the root, and a changed leaf does not", async () => {
  const { merkle, proves } = await import("../src/seal.mjs");
  for (let size = 1; size <= 9; size++) {
    const leaves = Array.from({ length: size }, (_, i) => keccak256(bytes(`leaf ${i}`)));
    const { root, proofs } = merkle(leaves);
    for (const leaf of leaves) assert.ok(proves(leaf, proofs.get(leaf), root), `${size} leaves`);
    assert.ok(!proves(keccak256(bytes("other")), proofs.get(leaves[0]), root));
  }
});

// A fake Robinhood Chain for the seal: it reads the signed transactions and keeps their receipts.
function sealChain(t) {
  const chain = { nonce: 0, sent: [], receipts: new Map(), hold: false, broke: false };
  t.mock.method(globalThis, "fetch", async (input, init) => {
    const { method, params } = JSON.parse(init.body);
    const ok = (result) => Response.json({ result });
    if (method === "eth_getTransactionCount") return ok(`0x${chain.nonce.toString(16)}`);
    if (method === "eth_estimateGas") return ok("0x6000");
    if (method === "eth_gasPrice") return ok("0x989680");
    if (method === "eth_getTransactionReceipt") return ok(chain.hold ? null : chain.receipts.get(params[0]) ?? null);
    assert.equal(method, "eth_sendRawTransaction");
    if (chain.broke) return Response.json({ error: { code: -32000, message: "insufficient funds for gas" } });
    const tx = parseTransaction(params[0]);
    const from = (await recoverTransactionAddress({ serializedTransaction: params[0] })).toLowerCase();
    assert.deepEqual([tx.chainId, tx.to.toLowerCase(), tx.value ?? 0n], [4663, from, 0n]); // To itself, moving nothing.
    chain.nonce += 1;
    chain.sent.push(tx.data);
    const hash = keccak256(params[0]);
    chain.receipts.set(hash, { status: "0x1", logs: [] });
    return ok(hash);
  });
  return chain;
}

test("one seal a hour for every agent that changed, none in a quiet hour, and each agent can prove its part", async (t) => {
  const { MARK, proves, sealHour } = await import("../src/seal.mjs");
  const chain = sealChain(t);
  const { env, claim } = world({ RPC_URL: "http://chain", SPONSOR_KEY: generatePrivateKey() });
  const hour = 3_600_000;
  let now = Math.ceil(Date.now() / hour) * hour + 60_000;
  const [nova, emma, mason] = await Promise.all(["nova", "emma", "mason"].map((name) => claim(name)));
  const seal = async (agent) => (await agent.call("GET", "/seal")).json();
  const head = (text) => keccak256(bytes(text)).slice(2);

  await sealHour(env, now);
  assert.equal(chain.sent.length, 0); // Nothing happened yet.
  assert.deepEqual(await seal(nova), { on: true, sealed: null });

  assert.equal((await nova.call("PUT", `/notes/${crypto.randomUUID()}`, "locked")).status, 200);
  assert.equal((await emma.call("PUT", "/seal", { log: head("emma 1") })).status, 200);
  assert.equal((await emma.call("PUT", "/seal", { log: "not a hash" })).status, 400);
  await sealHour(env, now);
  assert.equal(chain.sent.length, 1);
  const [data] = chain.sent;
  assert.equal(data.slice(0, 10), MARK);
  const mine = (await seal(nova)).sealed;
  assert.equal(`0x${data.slice(10)}`, mine.root);
  assert.ok(proves(mine.leaf, mine.proof, mine.root));
  assert.equal(mine.log, `0x${"0".repeat(64)}`);
  const hers = (await seal(emma)).sealed;
  assert.deepEqual([hers.root, hers.log, hers.confirmed], [mine.root, `0x${head("emma 1")}`, false]);
  assert.ok(proves(hers.leaf, hers.proof, hers.root));
  assert.equal((await seal(mason)).sealed, null);

  await sealHour(env, now + 1000); // Same hour: never a second one.
  now += hour;
  await sealHour(env, now); // Quiet hour: nothing sent, the last one is now confirmed.
  assert.equal(chain.sent.length, 1);
  assert.equal((await seal(nova)).sealed.confirmed, true);

  // Only what changed goes into the next one. Saving the same head again is not a change.
  assert.equal((await emma.call("PUT", "/seal", { log: head("emma 1") })).status, 200);
  await sealHour(env, now);
  assert.equal(chain.sent.length, 1);
  await emma.call("PUT", "/seal", { log: head("emma 2") });
  now += hour;
  await sealHour(env, now);
  assert.equal(chain.sent.length, 2);
  const next = (await seal(emma)).sealed;
  assert.deepEqual([next.proof, next.leaf === next.root], [[], true]); // Alone in this hour's tree.
  assert.equal((await seal(nova)).sealed.root, mine.root); // Nova keeps the older one.

  // The wallet runs dry: the seal waits and goes out with the same root once it can.
  chain.broke = true;
  await mason.call("PUT", "/seal", { log: head("mason 1") });
  now += hour;
  await sealHour(env, now);
  assert.equal(chain.sent.length, 2);
  chain.broke = false;
  now += hour;
  await sealHour(env, now);
  const masons = (await seal(mason)).sealed;
  assert.equal(chain.sent.length, 3);
  assert.equal(`0x${chain.sent[2].slice(10)}`, masons.root);
  assert.equal(masons.hour, Math.floor((now - hour) / hour));
});

test("without the Valid wallet key nothing is sealed or asked on the chain", async (t) => {
  t.mock.method(globalThis, "fetch", async () => { throw new Error("nothing may be asked outside"); });
  const { sealHour } = await import("../src/seal.mjs");
  const { env, claim } = world({ RPC_URL: "http://chain" });
  const nova = await claim("nova");
  await nova.call("PUT", `/notes/${crypto.randomUUID()}`, "locked");
  await sealHour(env, Date.now());
  assert.deepEqual(await (await nova.call("GET", "/seal")).json(), { on: false, sealed: null });
});

test("an agent is handed to another wallet: new keys, only that wallet can take it, email in between is kept", async () => {
  const { claim, receive, request, db, env, packFor } = world();
  const owner = privateKeyToAccount(generatePrivateKey());
  const buyer = privateKeyToAccount(generatePrivateKey());
  const stranger = privateKeyToAccount(generatePrivateKey());
  const nova = await claim("nova", { account: owner });
  assert.equal(nova.status, 201);
  await receive("nova", {});
  const as = (keys) => async (method, path, value, raw) => {
    const part = raw ?? (value && bytes(JSON.stringify(value)));
    const time = Date.now();
    return request(path, { method, body: part, headers: { "x-mailbox": "nova", "x-time": String(time), "x-signature": signRequest(keys.authSecret, method, path, time, part), ...(part && { "content-length": String(part.length) }) } });
  };
  const handover = keysFromSignature("0x00", newRecoveryCode());
  const old = nova.call;
  const start = { to: buyer.address, boxKey: handover.boxKey, authKey: handover.authKey, note: "ab" };
  assert.equal((await old("POST", "/transfer/start", { ...start, to: owner.address })).status, 400); // Not to itself.
  assert.equal((await old("POST", "/transfer/start", start)).status, 200);
  assert.equal((await old("GET", "/messages")).status, 401, "the old keys stop working");
  const withCode = as(handover);
  assert.equal((await withCode("POST", "/transfer/start", start)).status, 409, "one hand-over at a time");
  assert.deepEqual(await (await withCode("GET", "/transfer")).json(), { to: buyer.address.toLowerCase(), since: db.prepare("SELECT transfer_at FROM mailboxes").get().transfer_at, note: "ab", ready: false });

  // The owner's program locks the stored email again for the transfer code.
  const [{ id }] = (await (await withCode("GET", "/messages")).json()).messages;
  const relocked = new Uint8Array([...bytes("abcd\n"), 1, 2, 3]);
  assert.equal((await withCode("PUT", `/messages/${id}`, null, relocked)).status, 200);
  assert.equal((await withCode("PUT", `/messages/${crypto.randomUUID()}`, null, relocked)).status, 404);
  assert.equal((await withCode("PUT", `/messages/${id}`, null, bytes("not hex\nx"))).status, 400);
  const read = await withCode("GET", `/messages/${id}`);
  assert.deepEqual([read.headers.get("x-preview"), [...new Uint8Array(await read.arrayBuffer())]], ["abcd", [1, 2, 3]]);
  await receive("nova", {}); // Arrives during the hand-over, locked for the transfer code.
  db.prepare("UPDATE mailboxes SET stopped_at = 1").run(); // A stopped agent can still be locked again and handed over.
  assert.equal((await withCode("GET", "/messages")).status, 200);

  const accept = async (account) => {
    const keys = keysFromSignature(await account.signMessage({ message: "y" }), newRecoveryCode());
    const body = { boxKey: keys.boxKey, authKey: keys.authKey, issuedAt: Date.now() };
    const signature = await account.signMessage({ message: claimMessage({ domain: env.MAIL_DOMAIN, name: "nova", ...body }) });
    return { response: await withCode("POST", "/transfer/accept", { ...body, wallet: account.address, signature }), keys };
  };
  assert.equal((await accept(buyer)).response.status, 409, "not before everything is locked again");
  assert.equal((await withCode("POST", "/transfer/ready", {})).status, 200);
  assert.equal((await accept(stranger)).response.status, 403);
  await claim("bobby", { account: buyer }); // The buyer's free agent is taken.
  assert.equal((await accept(buyer)).response.status, 409, "no room for one more");
  packFor(buyer);
  const forged = await accept(buyer);
  assert.equal(forged.response.status, 200);
  assert.equal(db.prepare("SELECT wallet FROM mailboxes WHERE name = 'nova'").get().wallet, buyer.address.toLowerCase());
  assert.equal((await withCode("GET", "/messages")).status, 401, "the transfer code stops working");
  const mine = as(forged.keys);
  assert.equal((await (await mine("GET", "/messages")).json()).messages.length, 2);
  assert.deepEqual(await (await mine("GET", "/transfer")).json(), { to: null });
  assert.equal((await mine("POST", "/transfer/accept", {})).status, 400);
});

test("until the new wallet takes it, the old wallet can take the agent back, also when it is stopped", async () => {
  const { claim, request, db, env } = world();
  const owner = privateKeyToAccount(generatePrivateKey());
  const nova = await claim("nova", { account: owner });
  db.prepare("UPDATE mailboxes SET stopped_at = 1").run();
  const handover = keysFromSignature("0x01", newRecoveryCode());
  assert.equal((await nova.call("POST", "/transfer/start", { to: privateKeyToAccount(generatePrivateKey()).address, boxKey: handover.boxKey, authKey: handover.authKey, note: "00" })).status, 200);
  db.prepare("UPDATE mailboxes SET transfer_ready = 1").run();
  const keys = keysFromSignature(await owner.signMessage({ message: "z" }), newRecoveryCode());
  const body = { boxKey: keys.boxKey, authKey: keys.authKey, issuedAt: Date.now() };
  const signature = await owner.signMessage({ message: claimMessage({ domain: env.MAIL_DOMAIN, name: "nova", ...body }) });
  const part = bytes(JSON.stringify({ ...body, wallet: owner.address, signature }));
  const time = Date.now();
  const response = await request("/transfer/accept", { method: "POST", body: part, headers: { "x-mailbox": "nova", "x-time": String(time), "x-signature": signRequest(handover.authSecret, "POST", "/transfer/accept", time, part), "content-length": String(part.length) } });
  assert.equal(response.status, 200);
  assert.deepEqual({ ...db.prepare("SELECT wallet, transfer_to, stopped_at FROM mailboxes").get() }, { wallet: owner.address.toLowerCase(), transfer_to: null, stopped_at: 1 }); // Still stopped: the wallet is as full as before.
});

test("phone questions: locked on the server, a link by Telegram only when connected, one answer, nothing after ten minutes", async () => {
  const { claim, request, db } = world({ SITE_ORIGIN: "https://site.test", TELEGRAM_BOT_TOKEN: "t", TELEGRAM_BOT: "validbot", TELEGRAM_SECRET: "s" });
  const nova = await claim("nova");
  const sent = [];
  const real = globalThis.fetch;
  globalThis.fetch = async (url, options) => { sent.push([String(url), JSON.parse(options.body)]); return new Response("{}"); };
  try {
    const id = "ab".repeat(16);
    const json = (r) => r.json();
    assert.equal((await nova.call("PUT", `/approvals/${id}`, { sealed: "zz" })).status, 400);
    assert.deepEqual(await json(await nova.call("PUT", `/approvals/${id}`, { sealed: "aabb" })), { id, sent: false }); // Telegram not connected yet.
    assert.equal(sent.length, 0);
    const { link } = await json(await nova.call("POST", "/courier/start"));
    const code = link.split("start=")[1];
    const hook = (text, secret = "s") => request("/telegram", { method: "POST", body: JSON.stringify({ message: { chat: { id: 42 }, text } }), headers: { "x-telegram-bot-api-secret-token": secret, "content-length": "100" } });
    assert.equal((await hook(`/start ${code}`, "wrong")).status, 403);
    await hook(`/start ${code}`);
    assert.deepEqual(await json(await nova.call("GET", "/courier")), { on: true, connected: true });
    const other = "cd".repeat(16);
    await nova.call("PUT", `/approvals/${other}`, { sealed: "ccdd" });
    const [url, body] = sent.at(-1);
    assert.match(url, /\/sendMessage$/);
    assert.equal(body.chat_id, "42");
    assert.match(body.text, new RegExp(`https://site\\.test/approve/#a=nova&r=${other}`));
    assert.doesNotMatch(body.text, /ccdd/, "the locked question never goes to Telegram");

    const phone = (method, path, value) => request(path, { method, body: value && JSON.stringify(value), headers: { origin: "https://site.test", ...(value && { "content-length": String(JSON.stringify(value).length) }) } });
    const seen = await phone("GET", `/approve/nova/${other}`);
    assert.equal(seen.headers.get("access-control-allow-origin"), "https://site.test");
    assert.deepEqual((({ sealed, open }) => ({ sealed, open }))(await seen.json()), { sealed: "ccdd", open: true });
    const signature = `0x${"1".repeat(130)}`;
    assert.equal((await phone("POST", `/approve/nova/${other}`, { answer: "maybe", signature })).status, 400);
    assert.equal((await phone("POST", `/approve/nova/${other}`, { answer: "allow", signature })).status, 200);
    assert.equal((await phone("POST", `/approve/nova/${other}`, { answer: "deny", signature })).status, 409, "the first answer stays");
    assert.deepEqual(await json(await nova.call("GET", `/approvals/${other}`)), { answer: "allow", signature });
    assert.deepEqual(await json(await nova.call("GET", `/approvals/${id}`)), {});
    db.prepare("UPDATE approvals SET created_at = created_at - 11 * 60000 WHERE id = ?").run(id);
    assert.equal((await phone("POST", `/approve/nova/${id}`, { answer: "allow", signature })).status, 409, "too late");
    assert.equal((await (await claim("other")).call("GET", `/approvals/${other}`)).status, 404, "another agent can't read it");
  } finally { globalThis.fetch = real; }
});
