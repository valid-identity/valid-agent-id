// The owner's page with two ready-made agents, to look at and click through: npm run demo
// Needs the local server (npm run dev). Everything is made up, and it keeps to its own folder, so the
// agents and the Keychain of this computer are not touched.
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { fileURLToPath } from "node:url";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";

const home = fileURLToPath(new URL("../.wrangler/demo", import.meta.url));
process.env.VALID_HOME = `${home}/valid`;
delete process.env.VALID_KEYCHAIN;

const { bytesToHex, claimMessage, keysFromSignature, newRecoveryCode, unlockMessage } = await import("../src/crypto.mjs");
const { DOMAIN, SERVER } = await import("../src/place.mjs");
const { addLogin, listEmails, remember, replyToEmail } = await import("../connector/client.mjs");
const { createDesk, listAgents, lockedMailbox, saveMailbox, unlockMailbox } = await import("../connector/home.mjs");
const { startPage } = await import("../connector/page.mjs");

// A made-up wallet that owns nothing. It is kept, because the page only opens with its signature.
const keyFile = `${home}/wallet`;
if (!existsSync(keyFile)) { mkdirSync(home, { recursive: true }); writeFileSync(keyFile, generatePrivateKey(), { mode: 0o600 }); }
const wallet = privateKeyToAccount(readFileSync(keyFile, "utf8"));
const opening = await wallet.signMessage({ message: unlockMessage(DOMAIN) });

if (!listAgents().length) {
  const claim = async (name, job) => {
    const code = newRecoveryCode();
    const keys = keysFromSignature(opening, code);
    const asked = { name, boxKey: keys.boxKey, authKey: keys.authKey, issuedAt: Date.now() };
    const signature = await wallet.signMessage({ message: claimMessage({ domain: DOMAIN, ...asked }) });
    const response = await fetch(`${SERVER}/claim`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ ...asked, wallet: wallet.address, signature }) });
    const { address, error } = await response.json();
    if (!address) throw new Error(`${name}: ${error}`);
    saveMailbox({ server: SERVER, name, address, job, code, signature: opening, ...keys });
    const mailbox = lockedMailbox(address);
    unlockMailbox(mailbox, opening);
    return mailbox;
  };
  const post = (to, name, from, subject, text, files = "") => execFileSync(process.execPath, ["scripts/send-test-email.mjs", to, subject, text], { env: { ...process.env, SERVER, FROM_NAME: name, FROM: from, FILES: files } });
  const did = (mailbox, ...list) => { const desk = createDesk(mailbox); for (const [tool, about = "", ok = true] of list) desk.note({ tool, ok, about }); };

  const mason = await claim("mason", "researcher");
  post(mason.address, "Orbit Hosting", "billing@orbit-hosting.example.com", "Your December invoice", "Hi Mason, your invoice for December is attached. It is due December 20.", "test/files/invoice.pdf");
  post(mason.address, "Paper Weekly", "news@paperweekly.example.com", "Five new papers on battery storage", "This week: five new papers on battery storage, with short summaries.");
  post(mason.address, "Lina Hart", "lina@harbor.example.com", "Numbers for the report", "Hi Mason, the numbers you asked for: 1,240 visits in November and 1,515 in December.");
  await addLogin(mason, { askForLogin: async () => ({ username: mason.address, password: newRecoveryCode(), twoFactorKey: "JBSWY3DPEHPK3PXP" }) }, { address: "https://orbit-hosting.example.com/login" });
  await addLogin(mason, { askForLogin: async () => ({ username: "mason", password: newRecoveryCode() }) }, { address: "https://paperweekly.example.com/login" });
  await remember(mason, "The monthly report goes out on the first Monday, with visits and costs.", "owner");
  await remember(mason, "Orbit Hosting sends the invoice by email around the 5th. December was $61.75.");
  did(mason, ["list_emails"], ["read_email", "Your December invoice"], ["read_attachment", "invoice.pdf"], ["sign_in", "orbit-hosting.example.com"], ["read_page", "orbit-hosting.example.com"], ["click", "Your job is to read only, and this would change something", false], ["close_site"]);

  const emma = await claim("emma", "support");
  post(emma.address, "Amy Carter", "amy@cafe.example.com", "Table for six on Friday?", "Hello, do you have a table for six on Friday at 7 pm?");
  post(emma.address, "Tom Reed", "tom@reed.example.com", "Where is my order?", "Hi, I ordered on Monday and have not heard anything yet. Can you check?");
  const { emails } = await listEmails(emma, { search: "table" });
  await replyToEmail(emma, { askToReply: async () => true }, { id: emails[0].id, text: "Hi Amy, yes, we have a table for six on Friday at 7 pm. Shall I put it in your name?" });
  did(emma, ["list_emails"], ["read_email", "Table for six on Friday?"], ["reply_email", "amy@cafe.example.com"]);
}
const { url, signIn } = await startPage();
// The real address changes with every start, so this one always leads to it.
createServer((request, response) => response.writeHead(302, { location: `${url}:${signIn(opening)}` }).end()).listen(4361, "127.0.0.1");
console.log("Demo page: http://localhost:4361");
