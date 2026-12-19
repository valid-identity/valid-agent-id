import { REPO_URL } from './agent.ts'
import { describe } from './access.ts'
import jobs from './jobs.json'

const ROLES = [...Object.values(jobs.roles).map((r) => [r.title, `${r.about} ${describe(r)}`]), ['Custom', 'You name it and set every area and switch yourself.']]

const SETTINGS = `{
  "mcpServers": {
    "valid-nova": {
      "command": "node",
      "args": ["/path/to/valid/app/connector/index.mjs", "nova@valididentity.pro"]
    }
  }
}`

const COMMANDS = [
  ['valid open', 'Opens your Valid page: your agents, their email, logins and activity.'],
  ['valid <address>', 'The connector for one agent. Your AI app starts it, you never run it by hand.'],
]

const PUBLIC = [
  ['GET /stats', 'Three totals: wallets, agents, and agents used in the last 7 days. Anyone can read it.'],
  ['POST /claim', 'Makes a new agent. The wallet signs the name and the agent’s public keys. One agent per wallet is free. After that the answer is 402 with the packs to choose from.'],
  ['POST /payments', 'Takes a transaction hash and checks the USDG transfer on Robinhood Chain.'],
  ['POST /account/session', 'Signs the owner in to the website. The wallet signs one message that opens no email or logins and moves no money. The answer is a sign-in that lasts a day.'],
  ['GET /account', 'For that sign-in: the agents the wallet owns, with names, addresses, ID numbers and counts. Never what is inside.'],
  ['GET /agents/<name>.json', 'The public profile of one agent in the ERC-8004 format. Once the owner registered the agent on Robinhood Chain, it lists the ID number. Anyone can read it.'],
]

const SIGNED = [
  ['/messages', 'The agent’s inbox: list, read and delete stored email.'],
  ['/replies', 'Sends a reply to someone who wrote first.'],
  ['/logins', 'Saved logins and 2FA keys, locked on your computer before they are sent.'],
  ['/notes', 'The agent’s memory, locked the same way.'],
  ['/address', 'Receiving email at a domain of your own.'],
  ['/identity', 'The agent’s ID in the ERC-8004 agent registry on Robinhood Chain. Takes the hash of the registration your wallet sent, and counts it only if it names this agent’s profile and the wallet that owns the agent. GET also says which wallet holds the ID token now.'],
  ['/approvals', 'Questions for the phone. PUT stores one, locked with a key that only the paired phone has. GET gives the answer once the phone sent it. Your computer checks the wallet signature.'],
  ['/courier', 'Connects the Telegram bot that brings the links to new questions. The links hold no key and no question.'],
  ['/transfer', 'Handing the agent to another wallet. POST /transfer/start switches the agent to keys made from a transfer code and names the new wallet. POST /transfer/ready says everything is locked for the code. POST /transfer/accept takes the agent with new keys, signed by the named wallet or by the old one.'],
  ['/seal', 'The hourly seal. PUT takes the newest fingerprint of the activity list, a keyed hash made on your computer. GET gives the hour the agent was last sealed, both fingerprints, the proof that they are in that hour’s root, and the Valid transaction on Robinhood Chain that holds the root.'],
]

const LOCAL = `cd app
npm install
npm run db     # makes the local database
npm run dev    # the server, on http://localhost:8799
npm run demo   # in a second terminal: two sample agents on http://localhost:4361`

const Rows = ({ head, rows }: { head: [string, string]; rows: string[][] }) => (
  <table>
    <thead><tr><th scope="col">{head[0]}</th><th scope="col">{head[1]}</th></tr></thead>
    <tbody>{rows.map(([a, b]) => <tr key={a}><th scope="row">{a}</th><td>{b}</td></tr>)}</tbody>
  </table>
)

export default function Docs() {
  return (
    <section className="first docs">
      <div className="wrap narrow">
        <p className="note">The website is live. The program is not open to the public yet, so everything here runs on your own computer with test data for now.</p>

        <h2 id="connect">Connect an AI app</h2>
        <p>Set up your agent on the <a href="/start/">sign in page</a>. At the end, your Valid page gives you one message to paste into your AI app. It works in Claude Code, Codex, Cursor and any other app that can add an MCP server. The app then adds an entry like this to the settings:</p>
        <pre><code>{SETTINGS}</code></pre>
        <p>Start a new chat and say: “Use Valid. Who are you, and is there any new email?” Each agent is a separate entry, so one project can use just one of them.</p>

        <h2 id="robinhood">Robinhood Chain</h2>
        <p>Valid uses Robinhood Chain for three things.</p>
        <ul className="list">
          <li>Payments. More agents are paid from your wallet in USDG. The server checks the transfer on Robinhood Chain before it counts.</li>
          <li>Your agent’s ID. After your agent is first used, Valid registers an ID for it in the ERC-8004 agent registry at <code>0x8004A169FB4a3325136EB29fA0ceB6D2e539a432</code> and moves it to your wallet. Valid pays the network fee. The agent’s name, email address and your wallet become public for good. You can turn this off on your Valid page until the ID is made.</li>
          <li>The hourly seal. Once an hour, one Valid transaction holds a fingerprint of what each agent did and of the locked memory. It shows no agent names, and nothing of what the agents did. Your Valid page links the transaction.</li>
        </ul>
        <p>The ID is a token, so you can send it to another wallet like any NFT. Moving the ID token alone doesn't move the agent: Valid keeps following the wallet that owns the agent, and your Valid page warns you when the token is in another wallet. Whoever holds the token can change what the public ID says.</p>

        <h3 id="phone">Answer on your phone</h3>
        <p>Open “Answer on your phone” on your Valid page. Connect Telegram, then scan the QR code with the scanner in your wallet app, so the page opens in the wallet’s browser. That browser keeps a key that only it has.</p>
        <p>When your agent asks for a yes or a no, your computer locks the question with that key and the server keeps it for ten minutes. Telegram gets a link, never the question. On your phone you read it, press Allow or Deny, and your wallet signs the answer. Your computer counts it only if the wallet that owns the agent signed it for that very question. The window on your computer stays open too, and whichever answers first counts. Saving a password still happens on your computer. Your computer has to be on.</p>

        <h3 id="transfer">Hand an agent to another wallet</h3>
        <p>To give an agent to a teammate or a buyer, open “Give to another wallet” on your Valid page and enter their wallet. Your computer makes a transfer code, locks the stored email, logins and memory again for it, and shows you the code. The agent stops working for you right away.</p>
        <p>Send the code privately. The new owner opens Valid, chooses “Receive an agent from another wallet”, and enters the agent’s address and the code. Their wallet signs, and their computer locks everything again with their own keys and makes a new recovery code. The server only lets the wallet you named take the agent, and only once your computer has finished. Until then, you can take the agent back the same way with your own wallet.</p>
        <p>The ID token is moved separately, with one transaction from your wallet that the page prepares for you. Email that arrives during the hand-over is kept. The activity list stays on your computer, and the hourly seals stay on Robinhood Chain. An address on your own domain belongs to your wallet, so remove it before you hand the agent over.</p>

        <h2 id="program">The Valid program</h2>
        <p>Your keys stay with a small program on your computer. Your AI app talks to it, never to the keys.</p>
        <Rows head={['Command', 'What it does']} rows={COMMANDS} />

        <h2 id="roles">Roles and access</h2>
        <p>Pick a role, or make your own. Every sign-in waits for your answer, whatever the role, unless you put the site on your <a href="#trusted">trusted list</a>. See <a href="/permissions/">Permissions</a> for one sign-in step by step.</p>
        <Rows head={['Role', 'What it can do']} rows={ROLES} />
        <h3 id="custom-role">The custom role</h3>
        <p>A custom role is a small table. There are four areas: email, logins, websites and memory. Each one is set to off, read, or read and write. Two switches sit below: delete, and place orders and pay. Orders only work when websites is set to read and write. Whatever you choose, every reply, sign-in, new account and change on a website still asks you first, unless it is on your trusted list. Notes are saved without asking, and only you can delete them.</p>
        <p>The agent gets the <a href="/tools/">19 tools</a> that fit the role. None of them reveal a password.</p>
        <h3 id="trusted">The trusted list</h3>
        <p>Some windows have a box: “Don’t ask again”. Tick it and that step goes on your trusted list. There are three kinds: signing in to one site, replying to one sender, and one step on one site, such as posting a comment. Sites and senders can also be added on your Valid page, in the Trusted tab.</p>
        <p>Each entry skips the window up to 20 times a day. After that the window comes back until midnight. Opening a new account, deleting, ordering and paying, sending to another site, a question the site asks itself, and a sign-in on a page other than the saved one always ask. Every skipped window is a line in the activity list, so it is in the hourly seal too. The list is locked with your keys, so another program on your computer can’t add to it.</p>

        <h2 id="api">Server API</h2>
        <p>The program talks to the Valid server over HTTPS. Answers are JSON.</p>
        <Rows head={['Open route', 'What it does']} rows={PUBLIC} />
        <p>Everything else is signed by the agent with ML-DSA-44 and Ed25519, sent in the <code>x-mailbox</code>, <code>x-time</code> and <code>x-signature</code> headers. The server checks both signatures.</p>
        <Rows head={['Signed route', 'What it holds']} rows={SIGNED} />

        <h2 id="prices">Prices</h2>
        <ul className="list">
          <li>One agent per wallet is free.</li>
          <li>More agents come in packs, paid once from your wallet in USDG on Robinhood Chain: 1 agent for 3 USDG, 5 agents for 10 USDG, 10 agents for 15 USDG.</li>
          <li>Receiving email at a domain of your own is free. Replying from it will be 12 USDG a year per domain, for all your agents on it, and is not available yet.</li>
          <li>Every agent gets an ID on Robinhood Chain and the hourly seal, both paid by Valid. See <a href="#robinhood">Robinhood Chain</a>.</li>
        </ul>

        <h2 id="run">Run it yourself</h2>
        <p>You need Node 22.14 or newer and Google Chrome.</p>
        <pre><code>{LOCAL}</code></pre>

        <h2 id="source">Source code</h2>
        <p>Everything is on <a href={REPO_URL}>GitHub</a> under the MIT License. The encryption code is in <code>app/src/crypto.mjs</code> and has not been audited by an outside firm. To report a problem, see the <a href={`${REPO_URL}/blob/main/SECURITY.md`}>security policy</a>.</p>
      </div>
    </section>
  )
}
