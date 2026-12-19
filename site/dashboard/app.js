// Copied from app by "npm run card". Change it there.
import { toAgent } from "../src/agent.ts";
import { cardReady, drawCard } from "../src/drawCard.ts";

const app = document.querySelector("#app");
const led = getComputedStyle(document.documentElement).getPropertyValue("--led").trim();

// The address from the terminal carries a pass for this page. It is taken out of the address bar at once.
const [given, demo] = location.hash.slice(1).split(":");
const pass = given || sessionStorage.getItem("pass");
if (pass) sessionStorage.setItem("pass", pass);
// Shows that the owner signed. Only in this variable, because the browser writes its storage to disk, where other
// programs can read it. The demo has no real wallet, so its address brings one along.
let session = demo ?? sessionStorage.getItem("demo") ?? "";
if (demo) sessionStorage.setItem("demo", demo);
history.replaceState(null, "", location.pathname);
addEventListener("hashchange", () => location.reload()); // A new pass, opened in a tab that was still here.

let current = sessionStorage.getItem("agent") ?? ""; // The address of the agent on screen.
const look = (address) => { current = address; sessionStorage.setItem("agent", address); };
const shown = (name) => name[0].toUpperCase() + name.slice(1);

async function api(path, body) {
  const response = await fetch(`/api/${path}`, { method: body ? "POST" : "GET", headers: { "x-valid": pass ?? "", "x-agent": current, "x-session": session, ...(body && { "content-type": "application/json" }) }, body: body && JSON.stringify(body) }).catch(() => null);
  if (!response) throw new Error("This page lost its connection. Run “valid open” again in the terminal.");
  if (response.status === 403) throw new Error("This page has expired. Run “valid open” again in the terminal.");
  if (response.headers.get("content-type") === "application/octet-stream") return response.blob();
  const result = await response.json().catch(() => ({}));
  if (result.stopped) throw new Error(stoppedText(current ? shown(current.split("@")[0]) : "This agent"));
  if (!response.ok) throw Object.assign(new Error(result.error ?? "That did not work. Try again"), { hold: result.hold });
  if (result.session) session = result.session;
  return result;
}

// Everything is put on the page as text, never as HTML: emails are written by strangers.
function el(tag, props = {}, ...children) {
  const [name, ...classes] = tag.split(".");
  const node = document.createElement(name);
  if (classes.length) node.className = classes.join(" ");
  for (const [key, value] of Object.entries(props)) {
    if (value === undefined || value === false) continue;
    if (key.startsWith("on")) node.addEventListener(key.slice(2), value);
    else if (key in node && key !== "list" && key !== "role") node[key] = value;
    else node.setAttribute(key, value);
  }
  node.append(...children.flat().filter((c) => c !== undefined && c !== null && c !== false));
  return node;
}

// What the owner reads when the server stopped an agent, or is about to.
const stoppedText = (name) => `${name} is stopped. Your wallet has more agents than its $VALID or packs allow. Email still arrives, logins and memory are kept. Buy a pack or add $VALID and ${name} is back on.`;
const shortText = (stopsAt) => `Your wallet holds less $VALID than your agents need. On ${new Intl.DateTimeFormat("en-US", { dateStyle: "long", timeStyle: "short" }).format(new Date(stopsAt))}, your newest extra agents stop until you add $VALID or buy a pack.`;
const count = (n) => `${n} ${n === 1 ? "agent" : "agents"}`;
// 1M for 2 agents, 5M for 5, 10M for 10
const holdLine = (hold) => `Or hold $VALID: ${hold.map(({ hold: amount, agents }, i) => `${amount / 1e6}M for ${i ? agents : count(agents)}`).join(", ")}.`;
const brand = () => el("p.brand", {}, el("img", { src: "/logos/valid.png", alt: "", width: 34, height: 34 }), "Valid");

// A button that cannot be pressed twice and says what went wrong next to it.
function button(label, task, kind = "btn", full) {
  const problem = el("span.problem", { role: "alert" });
  const node = el(`button.${kind}`, { type: "button", "aria-label": full, onclick: async () => {
    node.disabled = true; problem.textContent = "";
    try { await task(); } catch (error) { problem.textContent = error.message; } finally { node.disabled = false; }
  } }, label);
  return [node, problem];
}

const day = new Intl.DateTimeFormat("en-US", { weekday: "long", day: "numeric", month: "long" });
const clock = new Intl.DateTimeFormat("en-US", { hour: "numeric", minute: "2-digit" });
const when = (time) => (new Date(time).toDateString() === new Date().toDateString() ? clock.format(new Date(time)) : new Intl.DateTimeFormat("en-US", { day: "numeric", month: "short" }).format(new Date(time)));

// ---------- A new agent, one step at a time: wallet, name, access, recovery code

const wallets = new Map();
addEventListener("eip6963:announceProvider", ({ detail }) => { wallets.set(detail.info.uuid, detail); document.dispatchEvent(new Event("wallets")); });

const CUSTOM = "Custom role";
const titleOf = (all, role) => (typeof role === "string" ? all.roles.find(({ id }) => id === role)?.title : role?.title) ?? "Read only";
const NONE = { access: {}, delete: false, orders: false };
const tableOf = (all, role) => (typeof role === "string" ? all.roles.find(({ id }) => id === role) : role) ?? NONE;
const canChange = (all, role) => { const t = tableOf(all, role); return ["email", "logins", "websites"].some((id) => t.access?.[id] === "write") || Boolean(t.delete); };
const LEVEL_NAMES = { off: "Off", read: "Read", write: "Read & write" };

// The ready-made roles, and under them what each part is allowed: off, read, or read and write. Changing the table makes it a custom role.
function rolePicker(all, role, onchange) {
  const node = el("div.roles");
  function draw(focus) {
    const custom = typeof role !== "string";
    const have = tableOf(all, role);
    const level = (id) => have.access?.[id] ?? "off";
    const choose = (next, back) => { role = next; draw(back); onchange(role); };
    const change = (patch, back) => {
      const access = Object.fromEntries(all.areas.map(({ id }) => [id, level(id)]));
      const next = { title: custom ? role.title : CUSTOM, access: { ...access, ...patch.access }, delete: patch.delete ?? Boolean(have.delete), orders: patch.orders ?? Boolean(have.orders) };
      if (next.access.websites !== "write") next.orders = false;
      choose(next, back);
    };
    const name = el("input", { id: "role", maxLength: 24, autocomplete: "off", value: custom ? role.title : "", onchange: () => { role = { ...role, title: name.value.trim() || CUSTOM }; onchange(role); } });
    const pick = ({ id, title, about }) => el("label", {},
      el("input", { type: "radio", name: "role", id: `role-${id}`, checked: custom ? id === "custom" : id === role, onchange: () => choose(id === "custom" ? { title: CUSTOM, access: Object.fromEntries(all.areas.map((a) => [a.id, level(a.id)])), delete: Boolean(have.delete), orders: Boolean(have.orders) } : id, `role-${id}`) }), el("b", {}, title), el("span", {}, about));
    const area = ({ id, title, read, write }) => el("fieldset.area", {}, el("legend", {}, title),
      el("div.levels", {}, all.levels.map((l) => el("label", {},
        el("input", { type: "radio", name: `access-${id}`, id: `access-${id}-${l}`, checked: level(id) === l, onchange: () => change({ access: { [id]: l } }, `access-${id}-${l}`) }), LEVEL_NAMES[l]))),
      el("small", {}, { off: "Not allowed.", read, write: `${read} ${write}` }[level(id)]));
    const websitesWrite = level("websites") === "write";
    const flip = ({ id, title, about }) => el("label", {},
      el("input", { type: "checkbox", id: `switch-${id}`, checked: id === "orders" ? websitesWrite && Boolean(have.orders) : Boolean(have[id]), disabled: id === "orders" && !websitesWrite, onchange: ({ target }) => change({ [id]: target.checked }, `switch-${id}`) }),
      el("b", {}, title), el("span", {}, about));
    node.replaceChildren(...[
      el("fieldset.jobs", {}, el("legend", {}, "Role"), all.roles.map(pick), pick({ id: "custom", title: "Custom", about: "You name the role and set what is allowed." })),
      custom && el("label", { htmlFor: "role" }, "Role name"), custom && name,
      el("div.access", {}, el("h3", {}, "Access"), all.areas.map(area), el("fieldset.jobs.can", {}, el("legend", {}, "Also"), all.switches.map(flip))),
    ].filter(Boolean));
    if (focus) node.querySelector(`#${focus}`).focus();
  }
  draw();
  return node;
}

// Moves the wallet to Robinhood Chain, and adds the chain first when the wallet doesn't know it yet.
async function onRobinhood(provider, chain) {
  const chainId = `0x${chain.toString(16)}`;
  try {
    await provider.request({ method: "wallet_switchEthereumChain", params: [{ chainId }] });
  } catch (error) {
    if (error?.code === 4001) throw error;
    await provider.request({ method: "wallet_addEthereumChain", params: [{ chainId, chainName: "Robinhood Chain", nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 }, rpcUrls: ["https://rpc.mainnet.chain.robinhood.com"], blockExplorerUrls: ["https://robinhoodchain.blockscout.com"] }] });
  }
}
const word = (hex) => hex.padStart(64, "0");

// Sends USDG from the owner's wallet. The wallet shows the amount and the receiver, and the owner confirms there.
async function payFrom(provider, wallet, { price, to, token, chain }) {
  await onRobinhood(provider, chain);
  const data = `0xa9059cbb${word(to.slice(2).toLowerCase())}${word(Math.round(Number(price) * 1e6).toString(16))}`;
  return provider.request({ method: "eth_sendTransaction", params: [{ from: wallet, to: token, data }] });
}

// register(string) in the agent registry, with the address of the agent's profile as the text.
function registerCall(uri) {
  const text = [...new TextEncoder().encode(uri)].map((b) => b.toString(16).padStart(2, "0")).join("");
  return `0xf2c298be${word("20")}${word((text.length / 2).toString(16))}${text.padEnd(Math.ceil(text.length / 64) * 64, "0")}`;
}

// Wallet errors can be anything, so only what the owner can act on is shown.
async function askWallet(provider, method, params) {
  try { return await provider.request({ method, params }); } catch (error) { throw new Error(error?.code === 4001 ? "You canceled it in the wallet" : "The wallet did not answer. Open it and try again"); }
}
// Sends the payment and waits until the chain has it and the server counted it.
async function pay(provider, wallet, terms, say) {
  say(`Confirm ${terms.price} USDG in your wallet.`);
  const tx = await payFrom(provider, wallet, terms).catch((error) => { throw new Error(error?.code === 4001 ? "You canceled the payment. Nothing was paid" : "The wallet could not send the payment. Check that it has enough USDG, and a little ETH for the network fee"); });
  say("Waiting for Robinhood Chain to confirm your payment.");
  for (let body = { tx }, tries = 0; tries < 30; body = {}, tries += 1) {
    if ((await api("setup/paid", body)).paid) return;
    await new Promise((next) => setTimeout(next, 2_000));
  }
  throw new Error("The payment is not confirmed yet. It is not lost: wait a minute, then press the button again");
}
const signWith = (provider, wallet, message) => askWallet(provider, "personal_sign", [`0x${[...new TextEncoder().encode(message)].map((b) => b.toString(16).padStart(2, "0")).join("")}`, wallet]);

// Every time the page opens. Other programs on this computer could open it too, but they can't sign.
function locked(state) {
  const note = el("p.status", { role: "status" });
  app.replaceChildren(el("main.code", {}, brand(), el("h1", { tabIndex: -1 }, "Unlock with your wallet."),
    el("p.lead", {}, "Your agents are locked on this computer. Sign with the wallet that owns them. It's free and moves no money."),
    walletButtons("Unlock", async (provider) => {
      try {
        note.textContent = "Sign the message in your wallet.";
        const [wallet] = await askWallet(provider, "eth_requestAccounts");
        await api("unlock", { signature: await signWith(provider, wallet, state.unlock) });
        await begin();
      } finally { note.textContent = ""; }
    }), note,
    el("div", {}, el("button.line", { type: "button", onclick: () => setup(state) }, "Add an agent with another wallet"))));
  app.querySelector("h1").focus();
}

// One button per wallet in this browser. Calls "task" with the chosen one.
function walletButtons(label, task, node = el("div.wallets")) {
  const draw = () => {
    const found = [...wallets.values()];
    if (!found.length && window.ethereum) found.push({ info: { name: "your wallet" }, provider: window.ethereum });
    node.replaceChildren(...(found.length ? found.map(({ info, provider }) => {
      const [button1, problem] = button(`${label} with ${info.name}`, () => task(provider));
      if (/^data:image\//.test(info.icon ?? "")) button1.prepend(el("img", { src: info.icon, alt: "", width: 22, height: 22 }));
      return el("div", {}, button1, problem);
    }) : [el("p", {}, "No wallet found in this browser. Open this page in the browser that has your wallet, for example MetaMask.")]));
  };
  document.addEventListener("wallets", draw);
  dispatchEvent(new Event("eip6963:requestProvider"));
  draw();
  return node;
}

// The title of a step, with the steps before and after it.
let names = [];
const step = (now, title) => [el("ol.steps", { "aria-label": "Steps" }, names.map((name, i) => el(i < now ? "li.done" : "li", { "aria-current": i === now && "step" }, name))), el("h1", { tabIndex: -1 }, title)];

function setup(all) {
  if (all.setup) return location.assign(all.setup); // On the website, the setup is a page of its own.
  const { domain, unlock, free, agents } = all;
  let role = all.roles[0].id;
  let owner; // The wallet, once it has signed.
  const canvas = el("canvas", { role: "img", "aria-label": "The card of your agent" });
  const note = el("p.status", { role: "status" });
  const view = el("div.view");
  const input = el("input", { id: "name", maxLength: 30, autocomplete: "off", spellcheck: false, placeholder: "nova", oninput: draw });
  const code = el("input", { id: "code", autocomplete: "off", spellcheck: false, placeholder: "xxxxx-xxxxx-xxxxx-xxxxx-xxxxx-xxxxx" });
  const handed = el("input", { id: "handed", autocomplete: "off", spellcheck: false, placeholder: "xxxxx-xxxxx-xxxxx-xxxxx-xxxxx-xxxxx" });
  const slug = () => input.value.toLowerCase().replace(/[^a-z0-9-]+/g, "-").replace(/^-+|-+$/g, "");
  const go = (...children) => { note.textContent = ""; view.replaceChildren(...children.flat()); view.querySelector("h1").focus(); scrollTo(0, 0); };

  function draw() {
    drawCard(canvas, { ...toAgent((input.value.trim() || "Nova").slice(0, 14)), email: `${slug() || "nova"}@${domain}`, job: titleOf(all, role) }, led, "not issued yet", "");
  }

  // 1. The wallet makes the keys and owns everything that follows. The same message twice shows that it always signs alike.
  async function signIn(provider) {
    note.textContent = "Choose the wallet that will own your agent.";
    const [wallet] = await askWallet(provider, "eth_requestAccounts");
    const sign = (message) => signWith(provider, wallet, message);
    note.textContent = "Sign the message in your wallet. This makes the keys that open your agent's email.";
    const signature = await sign(unlock);
    note.textContent = "Sign the same message once more. This checks that you can always get back in.";
    if ((await sign(unlock)) !== signature) throw new Error("This wallet signs the same message differently each time, so you could lose access later. Use another wallet");
    owner = { provider, wallet, sign, signature };
    naming();
  }

  // 2. The name, or a name that this wallet already has.
  function naming() {
    const named = () => { if (slug().length < 3) { input.focus(); throw new Error("The name needs at least 3 letters or numbers"); } };
    const next = button("Continue", async () => { named(); access(); });
    input.onkeydown = ({ key }) => { if (key === "Enter") next[0].click(); };
    go(step(1, "Name your agent."), el("p.lead", {}, "The name goes on your agent's card and in the email address."),
      el("label", { htmlFor: "name" }, "Agent name"), el("div.named", {}, input, el("span", {}, `@${domain}`)), el("div", {}, next),
      el("details", {}, el("summary", {}, "Bring back an agent you already have"),
        el("p.small", {}, "Type the agent's name above and enter the recovery code you saved."), el("label", { htmlFor: "code" }, "Recovery code"), code,
        button("Bring back", async () => {
          named();
          if (!code.value.trim()) { code.focus(); throw new Error("Enter the recovery code"); }
          access(code.value.trim());
        })),
      el("details", {}, el("summary", {}, "Receive an agent from another wallet"),
        el("p.small", {}, "Type the agent's name above and the transfer code the old owner gave you. The email, logins and memory come with it, and you get a recovery code of your own."),
        el("label", { htmlFor: "handed" }, "Transfer code"), handed,
        button("Receive", async () => {
          named();
          if (!handed.value.trim()) { handed.focus(); throw new Error("Enter the transfer code"); }
          const name = slug();
          note.textContent = "Opening the agent with the transfer code.";
          const { claim: message } = await api("receive/keys", { name, wallet: owner.wallet, signature: owner.signature, code: handed.value.trim() });
          note.textContent = `Sign once more to take ${name}@${domain} with your wallet.`;
          const signature = await owner.sign(message);
          note.textContent = `Locking everything of ${shown(name)} with your keys. This can take a minute.`;
          look((await api("receive/claim", { signature })).address);
          await showCode(shown(name));
        })));
    input.focus();
  }

  // 3. What the agent may do. Then one signature claims the address, or the recovery code opens the one that exists.
  function access(recovery) {
    const name = slug();
    const asking = el("div.pay", { hidden: true });
    // Resolves with the pack the owner picked, or nothing on Cancel.
    const askToPay = (packs, hold) => new Promise((done) => {
      const answer = (pack) => { asking.hidden = true; buttons.hidden = false; done(pack); };
      note.textContent = "";
      asking.replaceChildren(el("p", {}, "Your free agent is in use. Add agents with a pack, paid once in USDG on Robinhood Chain. A payment can't be undone."),
        hold?.length > 0 && el("p", {}, holdLine(hold)),
        el("div.files", {}, packs.map((pack) => el("button.btn", { type: "button", onclick: () => answer(pack) }, `${count(pack.agents)} for ${pack.price} USDG`)), el("button.line", { type: "button", onclick: () => answer(null) }, "Cancel")));
      asking.hidden = false; buttons.hidden = true;
      asking.querySelector("button").focus();
    });
    async function claim() {
      const { claim: message } = await api("setup/keys", { name, wallet: owner.wallet, signature: owner.signature, job: role, publicId: publicId.checked });
      note.textContent = `Sign once more to claim ${name}@${domain} for your wallet.`;
      const signature = await owner.sign(message);
      let result = await api("setup/claim", { signature }).catch((error) => { throw new Error(error.hold?.length ? `${error.message}. ${holdLine(error.hold)}` : error.message); });
      if (result.packs) {
        const pack = await askToPay(result.packs, result.hold);
        if (!pack) return;
        await pay(owner.provider, owner.wallet, pack, (text) => { note.textContent = text; });
        result = await api("setup/claim", { signature });
      }
      look(result.address);
      await showCode(shown(name));
    }
    const restore = async () => { look((await api("setup/keys", { name, wallet: owner.wallet, signature: owner.signature, code: recovery, job: role })).address); await begin(); };
    // Asked before the agent exists, so no hourly run can make the ID first.
    const publicId = el("input", { type: "checkbox", id: "public-id", checked: true });
    const idChoice = !recovery && el("fieldset.jobs.can", {}, el("legend", {}, "Public ID"),
      el("label", {}, publicId, el("b", {}, `Give ${shown(name)} a free ID on Robinhood Chain`),
        el("span", {}, `Valid makes it after ${shown(name)} is first used and moves it to your wallet. The name, the address and your wallet become public for good. You can change this until the ID is made.`)));
    const buttons = el("div.files.next", {}, button(`${recovery ? "Bring back" : "Create"} ${shown(name)}`, () => (recovery ? restore() : claim()).finally(() => { note.textContent = ""; })), el("button.line", { type: "button", onclick: naming }, "Back"));
    go(step(2, `Choose what ${shown(name)} can do.`), el("p.lead", {}, "Pick a role, or set the access yourself. You can change it anytime."),
      rolePicker(all, role, (next) => { role = next; draw(); }), idChoice, buttons, asking, note);
  }

  app.replaceChildren(el("main.setup", {}, el("div.card", {}, canvas), el("div", {}, brand(),
    (agents.length > 0 || all.locked > 0) && el("button.line.back", { type: "button", onclick: () => begin() }, "Back to your agents"), view)));
  go(step(0, "Sign in with your wallet."), el("p.lead", {}, `Your wallet owns your agents. Signing in is free and moves no money. ${free === 1 ? "Your first agent is free." : `Your first ${free} agents are free.`}`),
    walletButtons("Continue", (provider) => signIn(provider).finally(() => { note.textContent = ""; })), note);
  draw();
}

// 4. Right after the address is claimed. The code is also kept on this computer, locked, so closing this page loses nothing.
async function showCode(name) {
  const { code } = await api("code");
  const last = code.split("-").at(-1);
  const typed = el("input", { id: "typed", autocomplete: "off", spellcheck: false });
  app.replaceChildren(el("main.code", {}, brand(),
    step(3, "Save your recovery code."),
    el("p.lead", {}, `On a new computer, you need this code and your wallet to get ${name} back. Without the code, the email, logins and memory stay locked for good. We can't open them either.`),
    ...codeBox(code, name),
    el("label", { htmlFor: "typed" }, "Saved it? Type the last 5 characters of the code"), typed,
    button("Continue", async () => {
      if (typed.value.trim().toLowerCase() !== last) { typed.focus(); throw new Error("That is not the end of the code above"); }
      await begin();
    })));
  app.querySelector("h1").focus(); scrollTo(0, 0);
}
const codeBox = (code, name, kind = "recovery code", about = "You need this code and your wallet. Keep it private.") => [el("p.secret", {}, code), el("div.files", {},
  button("Copy", () => navigator.clipboard.writeText(code), "line"),
  button("Save as a file", async () => {
    const link = el("a", { href: URL.createObjectURL(new Blob([`Valid ${kind} for ${name}\n\n${code}\n\n${about}\n`])), download: `valid-${kind.replace(/ /g, "-")}-${name}.txt` });
    link.click(); setTimeout(() => URL.revokeObjectURL(link.href), 10_000);
  }, "line"))];

// ---------- The desk

const SAID = {
  list_emails: ["Looked through the inbox", "Searched the inbox for"], read_email: ["Read an email", "Read"], read_attachment: ["Opened a file", "Opened the file"],
  reply_email: ["Replied", "Replied to"], delete_emails: ["Deleted emails", "Deleted emails:"], list_logins: ["Looked at the saved logins", ""],
  add_login: ["Saved a login", "Saved the login"], sign_in: ["Signed in", "Signed in to"], sign_up: ["Started a new account", "Started a new account on"], delete_login: ["Deleted a login", "Deleted the login"],
  fill_password: ["Filled in a new password", "Filled in a new password on"], open_email_link: ["Opened a link from an email", "Opened a link from an email:"],
  read_page: ["Read a page", "Read"], click: ["Pressed something", "Pressed something, now on"], fill: ["Filled in a form", "Filled in a form on"], go_back: ["Went back", "Went back to"], close_site: ["Closed the site", ""], recall: ["Looked in memory", ""], remember: ["Saved a note to memory", ""],
  trusted: ["Went ahead without asking you", "Went ahead without asking you, from your trusted list:"],
};
const TRIED = {
  list_emails: "look through the inbox", read_email: "read an email", read_attachment: "open a file", reply_email: "reply to an email", delete_emails: "delete emails", list_logins: "see the saved logins", add_login: "save a login", sign_in: "sign in", sign_up: "open an account",
  delete_login: "delete a login", fill_password: "fill in a password", open_email_link: "open a link from an email", read_page: "read a page", click: "press something", fill: "fill in a form", go_back: "go back", close_site: "close the site", recall: "look in memory", remember: "save a note to memory",
};

// The "Today" line: what the agent did since midnight, from the log on this computer, and the questions open now.
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
function todayText({ arrived, read, replied, sites, accounts, notes, blocked, waiting }) {
  const parts = [
    arrived && (arrived >= 200 ? "200+ emails in" : `${plural(arrived, "email")} in`), read && `${plural(read, "email")} read`, replied && `${plural(replied, "reply", "replies")} sent`, sites && `signed in to ${plural(sites, "site")}`,
    accounts && plural(accounts, "new account"), notes && `${plural(notes, "note")} saved`, blocked && `${plural(blocked, "step")} stopped`,
  ].filter(Boolean);
  const day = parts.length ? `Today: ${parts.join(", ")}.` : "Today: nothing yet.";
  return waiting ? `${day} ${plural(waiting, "question")} waiting for you in a Valid window.` : day;
}

function desk(state, all) {
  const name = shown(state.name);
  const title = () => titleOf(all, state.job);
  const canvas = el("canvas", { role: "img", "aria-label": `The card of ${name}, ${state.address}` });
  const says = el("p.says", { role: "status" });
  const stop = el("div.stop");
  const notice = el("p.problem", { role: "status" });
  const todayLine = el("p.today");
  const drawToday = () => api("today").then((counts) => { todayLine.textContent = todayText(counts); }, () => {});
  const panel = el("div.panel", { id: "panel", role: "tabpanel", tabIndex: -1 });
  let logins = 0;
  let agentId = null; // The number in the agent registry on Robinhood Chain, once the owner registered.
  let timer;

  function drawState() {
    drawCard(canvas, { ...toAgent(name.slice(0, 14)), email: state.address, job: title() }, state.paused ? "#8d9bb5" : led, `${logins} ${logins === 1 ? "login" : "logins"}   owner: you`, state.paused ? "stopped" : agentId ? `ID ${agentId} · Robinhood Chain` : "", state.paused);
    says.textContent = state.paused ? `${name} is stopped, and can't read email, sign in or send anything.` : canChange(all, state.job) ? `${name} is working, and asks you before signing in, sending or changing anything.` : `${name} is working, read only, and asks you before signing in.`;
    others.querySelector("[aria-current] span").textContent = state.paused ? "Stopped" : title();
    stop.replaceChildren(...button(state.paused ? `Let ${name} work again` : `Stop ${name}`, async () => { state.paused = (await api("pause", { paused: !state.paused })).paused; drawState(); }));
  }

  // ----- Email
  async function emails(sheet, query = {}) {
    const rows = el("ul.rows");
    const more = el("div.more");
    const said = el("p.empty", { role: "status" });
    const search = el("input", { type: "search", id: "search", value: query.search ?? "", placeholder: "Sender, subject or text" });
    async function load(before) {
      const result = await api(`emails?${new URLSearchParams({ ...(query.search && { search: query.search }), ...(query.sent && { sent: "1" }), ...(before && { before }) })}`);
      rows.append(...result.emails.map((mail) => row(mail)));
      said.textContent = rows.children.length ? result.note ?? "" : query.search ? "Nothing found." : query.sent ? `${name} has not replied to anyone yet.` : `No email yet. Send one to ${state.address}.`;
      more.replaceChildren(...(result.before ? button("Show older email", () => load(result.before), "line") : []));
    }
    function row(mail) {
      const body = el("div.mail", { hidden: true });
      const head = el("button.row", { type: "button", "aria-expanded": "false", onclick: async () => {
        const open = body.hidden;
        body.hidden = !open; head.setAttribute("aria-expanded", String(open));
        if (open && !body.children.length) {
          body.replaceChildren(el("p", {}, "Opening."));
          await api(`email?id=${mail.id}`).then((full) => body.replaceChildren(...letter(full)), (error) => body.replaceChildren(el("p.problem", {}, error.message), remove()));
        }
      } }, el("span.who", {}, mail.from?.replace(/^"([^"]*)"/, "$1") ?? `To ${mail.to}`), el("span.what", {}, mail.subject || "No subject"), el("time", { dateTime: mail.receivedAt }, when(mail.receivedAt)));
      const remove = () => el("div", {}, button("Delete for good", async () => { await api("email/delete", { id: mail.id }); item.remove(); }, "line.danger"));
      const letter = (full) => [
        el("p.from", {}, `${full.from} to ${full.to.join(", ")}`),
        el("pre", {}, full.text || "This email has no text."),
        full.nextStart && el("p.from", {}, `This is the start of a long email. ${full.characters - full.nextStart} more characters are not shown here.`),
        full.attachments.length > 0 && el("ul.files", {}, full.attachments.map((a) => el("li", {}, button(`Save ${a.filename}`, async () => {
          const link = el("a", { href: URL.createObjectURL(await api(`attachment?id=${mail.id}&number=${a.number}`)), download: a.filename });
          link.click(); setTimeout(() => URL.revokeObjectURL(link.href), 10_000);
        }, "line")))),
        remove(),
      ].filter(Boolean);
      const item = el("li", {}, head, body);
      return item;
    }
    sheet.replaceChildren(
      el("div.bar", {},
        el("form", { role: "search", onsubmit: (event) => { event.preventDefault(); show(emails, { ...query, search: search.value.trim() }); } }, el("label", { htmlFor: "search" }, "Search"), search, el("button.line", {}, "Search")),
        el("div.switch", {}, [["Received", false], ["Replies", true]].map(([label, sent]) => el("button", { type: "button", "aria-pressed": String(Boolean(query.sent) === sent), onclick: () => show(emails, { sent }) }, label)))),
      rows, said, more);
    await load();
  }

  // ----- Logins
  async function accounts(sheet) {
    const list = await api("logins");
    logins = list.length; drawState();
    const field = (id, label, type = "text", extra = {}) => [el("label", { htmlFor: id }, label), el("input", { id, name: id, type, autocomplete: "off", required: true, ...extra })];
    const form = el("form.add", { onsubmit: (event) => event.preventDefault() },
      field("address", "Address of the sign-in page", "text", { placeholder: "https://" }), field("username", "Username or email"), field("password", "Password", "password"), field("twoFactorKey", "2FA setup key, if the site has one", "password", { required: false }),
      button("Save login", async () => { if (!form.reportValidity()) return; await api("logins/add", Object.fromEntries(new FormData(form))); await show(accounts); }));
    sheet.replaceChildren(
      el("ul.rows", {}, list.map((login) => el("li.login", {}, el("span.who", {}, login.site), el("span.what", {}, login.username), el("span", {}, login.has2fa ? "with 2FA" : ""),
        el("div", {}, button("Delete", async () => {
          if (!confirm(`Delete the login ${login.username} for ${login.site}? If the password is only saved here, you can lose the account.`)) return;
          await api("logins/delete", { id: login.id }); await show(accounts);
        }, "line.danger"))))),
      list.length ? "" : el("p.empty", {}, `${name} has no logins yet. Add one, or ask ${name} to open an account.`),
      el("details", { open: !list.length }, el("summary", {}, "Add a login"), el("p", {}, `The login is locked on this computer before it is stored. ${name} can use it after you allow it, and never sees the password.`), form));
  }

  // ----- Memory
  async function memory(sheet) {
    const { notes } = await api("notes");
    const typed = el("textarea", { id: "note", maxLength: 1000, rows: 3, required: true });
    const form = el("form.add", { onsubmit: (event) => event.preventDefault() },
      el("label", { htmlFor: "note" }, `What should ${name} remember?`), typed,
      button("Save note", async () => { if (!form.reportValidity()) return; await api("notes/add", { text: typed.value }); await show(memory); }));
    sheet.replaceChildren(
      el("ul.rows", {}, notes.map(({ id, text, savedBy, savedAt }) => el("li.note", {}, el("p", {}, text),
        el("span", {}, `${savedBy === "owner" ? "You" : name}, ${when(savedAt)}`),
        el("div", {}, button("Delete", async () => { await api("notes/delete", { id }); await show(memory); }, "line.danger"))))),
      notes.length ? "" : el("p.empty", {}, `${name} has not saved anything yet.`),
      el("details", { open: !notes.length }, el("summary", {}, "Add a note"), el("p", {}, `${name} keeps these notes in every chat and every AI app. They are locked on this computer before they are stored. Only you can delete them. Don't write passwords here, because the AI can read the notes.`), form));
  }

  // ----- Activity
  async function activity(sheet) {
    const draw = async () => {
      const list = await api("activity");
      const days = Map.groupBy(list, ({ time }) => day.format(new Date(time)));
      sheet.replaceChildren(...(list.length ? [...days].map(([name, entries]) => el("section", {}, el("h2", {}, name), el("ul.rows.log", {}, entries.map(({ time, tool, ok, about }) => el(ok ? "li" : "li.no", {},
        el("time", { dateTime: new Date(time).toISOString() }, clock.format(new Date(time))),
        el("span", {}, ok ? (about ? `${SAID[tool]?.[1] ?? tool} ${about}` : SAID[tool]?.[0] ?? tool) : `Tried to ${TRIED[tool] ?? tool}. ${about}`)))))) : [el("p.empty", {}, `${name} has not done anything yet.`)]));
    };
    await draw();
    timer = setInterval(() => { if (!document.hidden) draw().catch(() => {}); }, 4_000);
  }

  // ----- Steps the owner chose not to be asked about
  async function trusted(sheet) {
    const { trusted: list, daily } = await api("trusted");
    const kind = el("select", { id: "kind" }, el("option", { value: "site" }, "A site to sign in to"), el("option", { value: "sender" }, "A sender to reply to"));
    const input = el("input", { id: "what", autocomplete: "off", spellcheck: false, required: true, placeholder: "github.com" });
    kind.onchange = () => { input.placeholder = kind.value === "site" ? "github.com" : "ana@shop.example"; };
    const form = el("form.add", { onsubmit: (event) => event.preventDefault() },
      el("label", { htmlFor: "kind" }, "What to trust"), kind,
      el("label", { htmlFor: "what" }, "Site or email address"), input,
      button("Trust it", async () => {
        if (!form.reportValidity()) return;
        await api("trusted/add", kind.value === "site" ? { kind: "site", site: input.value.trim() } : { kind: "sender", address: input.value.trim() });
        await show(trusted);
      }));
    const words = ({ kind: k, site, label, address }) => ({ site: `Sign in to ${site}`, step: `“${label}” on ${site}`, sender: `Replies to ${address}` })[k];
    sheet.replaceChildren(
      el("p.text", {}, `${name} goes ahead without a Valid window for these, up to ${daily} times a day each. After that the window comes back. New accounts, deleting, paying, other sites and questions a site asks itself always ask you.`),
      el("ul.rows", {}, list.map((entry) => el("li.trusted", {}, el("span.who", {}, words(entry)), el("span", {}, `${entry.usedToday} of ${daily} today`),
        el("div", {}, button("Remove", async () => { await api("trusted/remove", { key: entry.key }); await show(trusted); }, "line.danger", `Remove ${words(entry)}`))))),
      list.length ? "" : el("p.empty", {}, `Nothing here yet. Tick “Don't ask again” in a Valid window, or add a site or a sender below.`),
      el("details", { open: !list.length }, el("summary", {}, "Add a site or a sender"), el("p", {}, `A single step on a site, such as posting a comment, is added from the window where ${name} asks for it.`), form));
  }

  // ----- An address on the owner's domain
  const date = new Intl.DateTimeFormat("en-US", { day: "numeric", month: "long", year: "numeric" });
  const copy = (text, what) => button("Copy", () => navigator.clipboard.writeText(text), "line", `Copy ${what}`);
  const mark = (good, yes, no) => el(good ? "b.good" : "b.open", {}, good ? yes : no);

  async function ownDomain(sheet, checked) {
    const own = checked ?? (await api("address"));
    if (!own.address) {
      const input = el("input", { id: "own", autocomplete: "off", spellcheck: false, placeholder: "admin@yourdomain.com" });
      const form = el("form.add.own", { onsubmit: (event) => event.preventDefault() },
        el("label", { htmlFor: "own" }, `The address ${name} should have`), input,
        button("Set it up", async () => show(ownDomain, await api("address/set", { address: input.value.trim() }))));
      return sheet.replaceChildren(
        el("h2", {}, "Use your own domain"),
        el("p.text", {}, `${name} can get email at your own address, such as admin@yourdomain.com. Receiving is free. ${own.offered ? own.included ? "Replying from it is included with the $VALID in your wallet." : `Replying from it costs ${own.price} USDG a year per domain, for all your agents on it.` : `${name} replies from ${state.address}.`}`),
        form,
        el("p.text", {}, `No domain? You don't need one. ${state.address} already works.`),
        el("p.text.buy", {}, el("img", { src: "/logos/cloudflare.svg", alt: "", width: 24, height: 24 }), el("a", { href: "https://domains.cloudflare.com/", target: "_blank", rel: "noopener noreferrer" }, "Buy a domain at Cloudflare")));
    }
    const say = el("p", { role: "status" });
    const paid = own.paidUntil > Date.now();
    const years = () => walletButtons(`Pay ${own.price} USDG`, async (provider) => {
      try {
        let result = await api("address/pay", {});
        if (result.pay) {
          const [wallet] = await askWallet(provider, "eth_requestAccounts");
          if (wallet.toLowerCase() !== result.pay.from) throw new Error(`Use the wallet that owns ${name}: ${result.pay.from.slice(0, 6)}…${result.pay.from.slice(-4)}`);
          await pay(provider, wallet, result.pay, (text) => { say.textContent = text; });
          result = await api("address/pay", {});
        }
        await show(ownDomain, result);
      } finally { say.textContent = ""; }
    });
    const missing = checked?.found && [!checked.found.proof && "the TXT record", !checked.found.signing && "the CNAME records"].filter(Boolean);
    sheet.replaceChildren(
      el("h2", {}, own.address),
      el("section.step", {}, el("h3", {}, "Receive ", mark(own.arrived, "Works", "Waiting for the first email")),
        el("p.text", {}, `Where you manage email for ${own.domain}, forward ${own.address} to:`),
        el("div.record", {}, el("code", {}, state.address), copy(state.address, "the address")),
        el("p.text", {}, `Cloudflare does this for free. Cloudflare first sends a link to confirm, which shows up in the Email tab here. If ${own.domain} already has email somewhere else, set up the forwarding there instead. Cloudflare would take over all of that email.`)),
      !own.offered ? el("p.text", {}, `${name} replies to these emails from ${state.address}.`)
        : !own.records.length ? el("section.step", {}, el("h3", {}, "Reply from this address"), el("div", {}, button("Set it up", async () => show(ownDomain, await api("address/set", { address: own.address })))))
        : el("section.step", {}, el("h3", {}, "Reply from this address ", mark(own.canReply, own.included ? "Included with your $VALID" : `Until ${date.format(new Date(own.paidUntil))}`, own.proven ? "Not paid yet" : "Records not found yet")),
        el("p.text", {}, `Add these records where you manage ${own.domain}. They show that the domain is yours and let us sign email from it.`),
        el("ul.records", {}, own.records.map(({ type, name: host, value }) => el("li", {}, el("b", {}, type), el("div", {}, el("div.record", {}, el("code", {}, host), copy(host, `the name of ${host}`)), el("div.record", {}, el("code", {}, value), copy(value, `the value of ${host}`)))))),
        missing?.length > 0 && el("p.problem", { role: "alert" }, `Not found yet: ${missing.join(" and ")}. New records can take an hour, sometimes up to three days.`),
        el("div", {}, button(own.proven ? "Check the records again" : "Check the records", async () => show(ownDomain, await api("address/check", {})), "line")),
        own.included && el("p.text", {}, "Replying from your own domain is included with the $VALID in your wallet. There is nothing to pay."),
        !own.included && own.canPay && el("p.text", {}, paid ? "This year ends soon. You can pay for one more." : `One year costs ${own.price} USDG on Robinhood Chain, for all your agents on ${own.domain}. A payment cannot be undone.`),
        !own.included && own.canPay && years(), say),
      el("div", {}, button("Stop using this address", async () => { await api("address/remove", {}); await show(ownDomain); }, "line.danger")));
  }

  // ----- Connect an AI app. The owner pastes one message, and the AI does the rest.
  async function connect(sheet) {
    const status = el("p", { role: "status" });
    const draw = () => status.replaceChildren(state.connectedAt ? el("b.good", {}, `${name} is connected. Last started ${when(state.connectedAt)}.`) : el("b.open", {}, `Not connected yet. This changes as soon as ${name} starts in your AI app.`));
    sheet.replaceChildren(
      el("h2", {}, `Connect ${name} to your AI app`),
      el("p.text", {}, "Copy this message and paste it into Claude Code, Codex, Cursor or another AI app that can add MCP servers. The AI does the rest."),
      el("pre.paste", {}, state.connect.message),
      el("div", {}, button("Copy the message", () => navigator.clipboard.writeText(state.connect.message))), status,
      el("details", {}, el("summary", {}, "Set it up by hand"),
        el("p.text", {}, "Paste this into the app's MCP settings, then restart the app. In the Claude app, open Settings, Developer, Edit Config."),
        el("pre.paste", {}, state.connect.settings), button("Copy the settings", () => navigator.clipboard.writeText(state.connect.settings), "line")));
    draw();
    timer = setInterval(async () => {
      const now = !document.hidden && (await api("state").catch(() => null))?.agents.find(({ address }) => address === state.address);
      if (now && now.connectedAt !== state.connectedAt) { state.connectedAt = now.connectedAt; draw(); }
    }, 2_000);
  }

  const tabs = [["Connect", connect], ["Email", emails], ["Logins", accounts], ["Memory", memory], ["Activity", activity], ["Trusted", trusted], ["Domain", ownDomain]];
  const bar = el("div.tabs", { role: "tablist", "aria-label": "What to see" }, tabs.map(([label, view]) => el("button", { type: "button", role: "tab", "aria-controls": "panel", onclick: () => show(view) }, label)));
  async function show(view, query) {
    clearInterval(timer);
    drawToday();
    [...bar.children].forEach((tab, i) => tab.setAttribute("aria-selected", String(tabs[i][1] === view)));
    const sheet = el("div"); // A slow view fills its own sheet, so it can never cover the one that was opened after it.
    panel.replaceChildren(sheet);
    await view(sheet, query).catch((error) => sheet.replaceChildren(el("p.problem", { role: "alert" }, error.message)));
  }

  const others = el("ul.agents", {}, all.agents.map((agent) => el("li", {}, el("button", { type: "button", "aria-current": agent.address === state.address && "true", onclick: () => { look(agent.address); begin(); } },
    el("b", {}, shown(agent.name)), el("span", {}, agent.paused ? "Stopped" : titleOf(all, agent.job))))),
    el("li", {}, el("button", { type: "button", onclick: () => setup(all) }, el("b", {}, "Add an agent"))),
    all.locked > 0 && el("li", {}, el("button", { type: "button", onclick: () => locked(all) }, el("b", {}, `Unlock ${all.locked} more`))));
  const saved = el("p", { role: "status" });
  const work = el("details", {}, el("summary", {}, "Change role and access"), rolePicker(all, state.job, async (job) => {
    try {
      state.job = (await api("job", { job })).job;
      all.agents.find(({ address }) => address === state.address).job = state.job;
      drawState();
      saved.textContent = `Saved. ${name} is now ${title()}. Anything you turned off stops right away. Anything new starts in your next chat.`;
    } catch (error) { saved.textContent = error.message; }
  }), saved);

  // ----- A public ID on Robinhood Chain. The owner's wallet registers it, and pays the network fee.
  const id = el("div");
  const pending = `registration-${state.address}`; // Sent from this tab, so a closed page does not ask the wallet twice.
  function drawId(known, refused) {
    agentId = known.agentId; drawState();
    notice.textContent = known.stopped ? stoppedText(name) : known.short ? shortText(known.short.stopsAt) : "";
    if (agentId) {
      sessionStorage.removeItem(pending);
      // The token can be sent on like any NFT. Valid keeps following the wallet that owns the agent.
      const moved = known.holder && known.holder !== known.wallet && el("p.problem", { role: "alert" },
        `The ID token is no longer in your wallet. It is now in ${known.holder.slice(0, 6)}…${known.holder.slice(-4)}. Moving the token alone doesn't move ${name}: the email, logins and memory still belong to your wallet. Whoever holds the token can change what the public ID says about ${name}.`);
      return id.replaceChildren(el("p", {}, `${name} has ID ${agentId} in the agent registry on Robinhood Chain.`), ...(moved ? [moved] : []),
        el("p", {}, el("a", { href: `https://robinhoodchain.blockscout.com/token/${known.registry}/instance/${agentId}`, target: "_blank", rel: "noopener noreferrer" }, "See it on Robinhood Chain")));
    }
    if (!known.open) return id.replaceChildren(el("p", {}, "Registering on Robinhood Chain isn't open yet."));
    if (known.sponsored) {
      if (known.started) return id.replaceChildren(el("p", { role: "status" }, `Valid is registering ${name}'s ID on Robinhood Chain now. It moves to your wallet within the hour.`));
      const choose = (wanted) => button(wanted ? "Make the free ID" : "Don't make an ID", async () => drawId(await api("identity/choice", { wanted })), "line");
      return id.replaceChildren(...(known.wanted
        ? [el("p", {}, `Valid gives ${name} a public ID number in the agent registry on Robinhood Chain (ERC-8004), free, after ${name} is first used. The ID then moves to your wallet. The name, the address and your wallet become public for good.`), el("div.choice", {}, choose(false))]
        : [el("p", {}, `${name} gets no public ID. Nothing about ${name} goes on Robinhood Chain.`), el("div.choice", {}, choose(true))]));
    }
    if (sessionStorage.getItem(pending)) return waitForId(known);
    const say = el("p", { role: "status" });
    id.replaceChildren(
      el("p", {}, `Give ${name} a public ID number in the agent registry on Robinhood Chain (ERC-8004). Anyone can then check that ${state.address} belongs to your wallet. The name, the address and your wallet become public for good.`),
      el("p", {}, "It takes one transaction from your wallet, with a small network fee in ETH. Nothing is paid to Valid."),
      walletButtons(`Register ${name}`, async (provider) => {
        const [wallet] = await askWallet(provider, "eth_requestAccounts");
        if (wallet.toLowerCase() !== known.wallet) throw new Error(`Use the wallet that owns ${name}: ${known.wallet.slice(0, 6)}…${known.wallet.slice(-4)}`);
        say.textContent = "Confirm the registration in your wallet.";
        const tx = await onRobinhood(provider, known.chain).then(() => provider.request({ method: "eth_sendTransaction", params: [{ from: wallet, to: known.registry, data: registerCall(known.uri) }] }))
          .catch((error) => { say.textContent = ""; throw new Error(error?.code === 4001 ? "You canceled it in the wallet. Nothing was sent" : "The wallet could not send it. Check that it has a little ETH on Robinhood Chain for the network fee"); });
        sessionStorage.setItem(pending, tx);
        await waitForId(known);
      }), say, ...(refused ? [el("p.problem", { role: "alert" }, refused)] : []));
  }
  // Until Robinhood Chain has the registration and the server counted it. Only a refusal forgets the
  // transaction: when the chain is slow it may still go through, and a second one would be a second ID.
  async function waitForId(known) {
    id.replaceChildren(el("p", { role: "status" }, "Waiting for Robinhood Chain to confirm the registration."));
    const later = "The registration is not lost: open this page again in a minute.";
    try {
      for (let tries = 0; tries < 30; tries += 1) {
        const now = await api("identity", { tx: sessionStorage.getItem(pending) });
        if (now.refused) { sessionStorage.removeItem(pending); return drawId(known, now.refused); }
        if (now.agentId) return drawId(now);
        await new Promise((next) => setTimeout(next, 2_000));
      }
      id.replaceChildren(el("p", {}, `Not confirmed yet. ${later}`));
    } catch (error) {
      id.replaceChildren(el("p.problem", { role: "alert" }, error.message), el("p", {}, later));
    }
  }
  // ----- The hourly seal: one Valid transaction a hour holds a fingerprint of every agent that changed.
  const sealed = el("div.seal");
  function drawSeal({ on, sealed: last }) {
    const what = `a fingerprint of what ${name} did and of the locked memory`;
    if (!last) return sealed.replaceChildren(el("h3", {}, "Hourly seal"), el("p", {}, on ? `Once an hour, Valid puts ${what} on Robinhood Chain. Nothing is sealed yet.` : "The hourly seal on Robinhood Chain isn't on yet."));
    sealed.replaceChildren(el("h3", {}, "Hourly seal"),
      el("p", {}, `Last sealed ${new Date(last.at).toLocaleString()}: ${what}, in one Valid transaction on Robinhood Chain. It shows that nothing was changed or left out later, and nothing of what it says.${last.confirmed ? "" : " Waiting for Robinhood Chain to confirm."}`),
      el("p", {}, el("a", { href: `https://robinhoodchain.blockscout.com/tx/${last.tx}`, target: "_blank", rel: "noopener noreferrer" }, "See the transaction")));
  }
  const chainId = el("details", {}, el("summary", {}, "ID on Robinhood Chain"), id, sealed);

  const recovery = el("details", { ontoggle: async () => {
    if (!recovery.open || recovery.children.length > 1) return;
    await api("code").then(({ code }) => recovery.append(el("p", {}, "With your wallet, this opens everything on a new computer. Keep it private."), ...codeBox(code, state.name)), (error) => recovery.append(el("p.problem", {}, error.message)));
  } }, el("summary", {}, "Show recovery code"));
  const typed = el("input", { id: "gone", autocomplete: "off", placeholder: state.address });
  app.replaceChildren(el("div.desk", {},
    el("aside", {}, brand(), others, el("div.card", {}, canvas), says, stop, work, chainId,
      recovery,
      onPhone(state),
      handOff(state),
      el("details", {}, el("summary", {}, "Remove from this computer"), el("p", {}, "The email, logins and memory stay stored and locked. Your wallet and the recovery code bring them back. Save the code first."),
        el("label", { htmlFor: "gone" }, "Type the address to remove it"), typed, button("Remove", async () => { await api("forget", { address: typed.value.trim() }); look(""); await begin(); }, "line")),
      // The website shows this page with sample agents, where nothing is locked.
      !all.setup && el("details", {}, el("summary", {}, "Lock Valid"), el("p", {}, "Your agents stop until you sign with your wallet again. Valid also locks when you restart the computer."), button("Lock now", async () => { await api("lock", {}); session = ""; await begin(); }, "line"))),
    el("main", {}, el("h1.hide", {}, `${name}, ${state.address}`), notice, todayLine, bar, panel)));
  drawState(); show(state.connectedAt ? emails : connect);
  api("logins").then((list) => { logins = list.length; drawState(); }, () => {});
  // Each view sets its own timer, which a new view clears, so the line keeps its own.
  const todayTimer = setInterval(() => { if (!document.contains(todayLine)) return clearInterval(todayTimer); if (!document.hidden) drawToday(); }, 30_000);
  api("identity").then(drawId, (error) => id.replaceChildren(el("p.problem", { role: "alert" }, error.message)));
  api("seal").then(drawSeal, () => {}); // The page works without it.
}

// ---------- Answering on the phone

// Pairing shows a QR code once. The Telegram bot only brings links; the question itself is locked for the phone.
function onPhone(state) {
  const name = shown(state.name);
  const part = el("div");
  const box = el("details", { ontoggle: () => { if (box.open) draw().catch((error) => part.replaceChildren(el("p.problem", { role: "alert" }, error.message))); } },
    el("summary", {}, "Answer on your phone"), part);
  async function draw(qr) {
    const { paired, courier } = await api("phone");
    const telegram = !courier.on
      ? el("p", {}, "The Telegram bot that brings the links isn't set up on this Valid server yet.")
      : courier.connected
        ? el("p", {}, "Telegram is connected: a link comes there when a question waits.")
        : el("div", {}, el("p", {}, "1. Connect Telegram. Links to new questions come there, never the questions themselves."),
          button("Connect Telegram", async () => { const { link } = await api("phone/courier", {}); window.open(link, "_blank", "noopener"); }, "line"),
          button("I pressed Start", () => draw(), "line"));
    const second = courier.on ? "2. " : "";
    const pairing = paired && !qr
      ? [el("p", {}, `This computer has a paired phone. When ${name} asks you something, open the link in your wallet app's browser, read it, and allow or deny with a signature. The window here stays open too: whichever answers first counts.`),
        button("Unpair the phone", async () => { await api("phone/remove", {}); await draw(); }, "line.danger")]
      : qr
        ? [el("p", {}, `${second}Scan this with the QR scanner in your wallet app, so it opens in the wallet's browser (in MetaMask: the scan icon). That browser keeps the key, so use it for every link.`),
          el("div.qr", { role: "img", "aria-label": "QR code that pairs your phone" }, new DOMParser().parseFromString(qr, "image/svg+xml").documentElement),
          button("Done", () => draw(), "line")]
        : [el("p", {}, `${second}Pair your phone. Answers count only when the wallet that owns ${name} signs them.`),
          button("Show the QR code", async () => draw((await api("phone/pair", {})).qr), "line")];
    part.replaceChildren(...[telegram, ...pairing].flat());
  }
  return box;
}

// ---------- Handing an agent to another wallet

// The old owner names the wallet. Everything is locked again for a new transfer code, which goes to the new owner.
function handOff(state) {
  const name = shown(state.name);
  const to = el("input", { id: "to", autocomplete: "off", spellcheck: false, placeholder: "0x…" });
  return el("details", {}, el("summary", {}, "Give to another wallet"),
    el("p", {}, `${name}, the email, logins and memory go to another wallet, for a teammate or a buyer. You get a transfer code to give them. ${name} stops working for you right away.`),
    el("label", { htmlFor: "to" }, "The new owner's wallet"), to,
    button("Hand over", async () => {
      if (!confirm(`Hand ${state.address} to ${to.value.trim()}? ${name} stops working for you now.`)) return;
      await api("transfer/start", { to: to.value.trim() });
      await begin();
    }, "line"));
}

// What the old owner sees until the agent is gone from this computer.
async function handedOver(state, all) {
  const name = shown(state.name);
  const { to, ready, agentId, registry, chain, from } = state.handover;
  const say = el("p", { role: "status" });
  const others = all.agents.filter(({ address }) => address !== state.address);
  const leave = el("div.files.next", {},
    others.length > 0 && el("button.line", { type: "button", onclick: () => { look(others[0].address); begin(); } }, "Your other agents"),
    button("Remove from this computer", async () => { await api("forget", { address: state.address }); look(""); await begin(); }, "line"));
  if (!ready) {
    return app.replaceChildren(el("main.code", {}, brand(), el("h1", { tabIndex: -1 }, `Handing ${name} over.`),
      el("p.lead", {}, `Everything of ${name} is being locked for a transfer code. If this stopped halfway, go on from here. Nothing is lost.`),
      el("div.files.next", {}, button("Go on", async () => { await api("transfer/start", {}); await begin(); }))));
  }
  const { code } = await api("transfer/code");
  const tokenPart = agentId === null ? [] : [
    el("h2", {}, "Move the ID token"),
    el("p", {}, `${name}'s ID on Robinhood Chain (number ${agentId}) is a token in your wallet. Move it to the new owner with one transaction. Only the network fee in ETH is paid.`),
    walletButtons(`Move ID ${agentId}`, async (provider) => {
      const [wallet] = await askWallet(provider, "eth_requestAccounts");
      if (wallet.toLowerCase() !== from) throw new Error(`Use the wallet that has the ID: ${from.slice(0, 6)}…${from.slice(-4)}`);
      say.textContent = "Confirm the move in your wallet.";
      const data = `0x23b872dd${word(from.slice(2))}${word(to.slice(2))}${word(BigInt(agentId).toString(16))}`; // transferFrom(from, to, id)
      const tx = await onRobinhood(provider, chain).then(() => provider.request({ method: "eth_sendTransaction", params: [{ from: wallet, to: registry, data }] }))
        .catch((error) => { say.textContent = ""; throw new Error(error?.code === 4001 ? "You canceled it in the wallet. Nothing was sent" : "The wallet could not send it. Check that it has a little ETH on Robinhood Chain for the network fee"); });
      say.replaceChildren("Sent. The token moves once Robinhood Chain confirms. ", el("a", { href: `https://robinhoodchain.blockscout.com/tx/${tx}`, target: "_blank", rel: "noopener noreferrer" }, "See the transaction"));
    }), say];
  app.replaceChildren(el("main.code", {}, brand(),
    el("h1", { tabIndex: -1 }, "Give this code to the new owner."),
    el("p.lead", {}, `${name} goes to ${to.slice(0, 6)}…${to.slice(-4)}. The new owner opens Valid, chooses “Receive an agent from another wallet”, and types ${state.address} and this code. Send it privately: with this code, that wallet can take ${name}.`),
    ...codeBox(code, state.name, "transfer code", `The new owner chooses "Receive an agent from another wallet" in Valid and types ${state.address} and this code. Keep it private.`),
    el("p", {}, "Changed your mind? Until they take it, you can take it back the same way, with this wallet and the code."),
    ...tokenPart,
    el("p", {}, `Once they have the code, remove ${name} from this computer. It can't work here anymore.`), leave));
  app.querySelector("h1").focus();
}

async function begin() {
  const state = await api("state");
  names = state.steps;
  const agent = state.agents.find(({ address }) => address === current) ?? state.agents[0];
  if (!agent) return state.locked ? locked(state) : setup(state);
  look(agent.address);
  if (agent.handover) return handedOver(agent, state);
  desk(agent, state);
}

cardReady().then(begin).catch((error) => app.replaceChildren(el("p.lost", { role: "alert" }, error.message)));
