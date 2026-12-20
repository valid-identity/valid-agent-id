<div align="center">

<img src=".github/hero-banner.png" width="100%" alt="The first AI agent ID with post-quantum encryption on Robinhood Chain. ML-KEM-768 + ML-DSA-44, ERC-8004 ID on Robinhood Chain, first agent free. Next to it, the Valid card of an agent named Nova." />

<br/>

[![Tests](https://img.shields.io/github/actions/workflow/status/valid-identity/valid-agent-id/test.yml?branch=main&style=for-the-badge&label=tests&labelColor=0b1014)](https://github.com/valid-identity/valid-agent-id/actions/workflows/test.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-121a20?style=for-the-badge&labelColor=0b1014)](LICENSE)
[![MCP](https://img.shields.io/badge/MCP-server-121a20?style=for-the-badge&labelColor=0b1014)](https://valididentity.pro/docs/#connect)
[![Encryption](https://img.shields.io/badge/ML--KEM--768-%2B%20X25519-121a20?style=for-the-badge&labelColor=0b1014)](#security-model)
[![Robinhood Chain](https://img.shields.io/badge/pays%20in-USDG%20on%20Robinhood%20Chain-121a20?style=for-the-badge&labelColor=0b1014)](#pricing)
[![X](https://img.shields.io/badge/X-@validforagents-121a20?style=for-the-badge&labelColor=0b1014)](https://x.com/validforagents)

**An ID for your AI agent: a separate email address, saved logins, 2FA codes and memory, owned by your wallet.**

[Website](https://valididentity.pro) · [Docs](https://valididentity.pro/docs/) · [Tools](https://valididentity.pro/tools/) · [Security](https://valididentity.pro/security/) · [FAQ](https://valididentity.pro/faq/)

</div>

---

> [!NOTE]
> Valid is open. Sign in with your wallet at [valididentity.pro](https://valididentity.pro/start/), or run `npx -y valid-agent-id open` on the computer with your AI app.

## Why Valid

An AI agent that works for you needs accounts that aren't yours. Sharing yours means handing over your inbox, your passwords and your 2FA codes to software you can't fully watch.

- **Separate from you.** The agent gets an address like `nova@valididentity.pro`, signs up and signs in with it, and never touches your accounts.
- **You approve every sign-in.** A separate window on your computer waits for your answer, and websites can't touch it. Sites, senders and single steps you trust can skip it, up to 20 times a day each.
- **No tool reveals a password.** The agent asks Valid to sign in. The password and 2FA code are filled in without the agent ever reading them.
- **Locked with your keys.** Email, logins and memory are encrypted with keys made from your wallet and a Valid code. The server holds neither.
- **Works where you already work.** Claude Code, Codex, Cursor and any app that can add an MCP server.

## How it works

1. **Wallet.** Sign in with the wallet that will own the agent. It costs nothing and moves no money.
2. **Name.** The agent gets an ID card and an email address.
3. **Access.** Pick a role (Assistant, Researcher, Support, Shopper or Builder), or set email, logins, websites and memory to off, read, or read and write, and switch deleting and orders on or off.
4. **Valid code.** Save it. With your wallet, it brings the agent back on a new computer.

Your Valid page then gives you one message to paste into your AI app. The app adds an entry like this:

```json
{
  "mcpServers": {
    "valid-nova": {
      "command": "node",
      "args": ["/path/to/valid/app/connector/index.mjs", "nova@valididentity.pro"]
    }
  }
}
```

Start a new chat and say: "Use Valid. Who are you, and is there any new email?" The agent gets up to [19 tools](https://valididentity.pro/tools/), depending on the role.

## Security model

| What | How it is protected |
| --- | --- |
| Stored email | Encrypted with ML-KEM-768 and X25519. The server sees an email for a moment when it arrives, then locks it. |
| Logins and 2FA keys | Encrypted on your computer before they are sent. |
| Memory | Encrypted the same way. Only the owner can delete a note. |
| Keys | Stored locked on your computer and opened by your wallet. Your AI app never holds them: a separate Valid program does the work. |
| Requests | Signed with ML-DSA-44 and Ed25519. The server checks both. |
| Recovery | The keys come from a wallet signature plus a Valid code. Lose both the code and the computer, and nobody can open that agent's data again. |
| Hand-over | Giving an agent to another wallet locks everything again for a transfer code on your computer, then with the new owner's keys on theirs. The server only lets the wallet you named take it. |

The server can see the agent's name, the wallet address, the last day the agent was used, how many logins and notes there are, and when an email arrived and how big it is. `GET /stats` shows three totals to everyone: wallets, agents, and agents used this week.

After an agent is first used, Valid registers an ID for the agent on Robinhood Chain and moves the ID to your wallet. From then on the name, the address and your wallet are public for good. You can say no when you make the agent, or later on your Valid page until the ID is made. They sit in the ERC-8004 agent registry, and `GET /agents/<name>.json` serves the profile the entry points at.

The encryption code is in [`app/src/crypto.mjs`](app/src/crypto.mjs) and uses the [noble](https://paulmillr.com/noble/) libraries. It has not been audited by an outside firm.

## Pricing

| | Price |
| --- | --- |
| First agent per wallet | Free |
| More agents | Packs paid once on Robinhood Chain: 1 agent for 3 USDG, 5 for 10 USDG, 10 for 15 USDG |
| Receiving email at your own domain | Free |
| Replying from your own domain | 12 USDG a year per domain, for all your agents on it (not available yet) |
| ID on Robinhood Chain | Free, paid by Valid. Made after the agent is first used, then moved to your wallet. You can turn it off until then |
| Hourly seal on Robinhood Chain | Free, paid by Valid. One transaction an hour covers every agent that changed |

## Token

`$VALID` on Robinhood Chain, launched on Pons: `0xe945d89526906e2a5282b2cddec212e7d1947f23`

Check it on [Blockscout](https://robinhoodchain.blockscout.com/token/0xe945d89526906e2a5282b2cddec212e7d1947f23),
[GeckoTerminal](https://www.geckoterminal.com/robinhood/tokens/0xe945d89526906e2a5282b2cddec212e7d1947f23), [DEX Screener](https://dexscreener.com/robinhood/0xe945d89526906e2a5282b2cddec212e7d1947f23) or [Pons](https://ponsfamily.com/launchpad/0xe945d89526906e2a5282b2cddec212e7d1947f23).
This is the only contract. The same address is on [valididentity.pro/token](https://valididentity.pro/token/) and in [@validforagents](https://x.com/validforagents)'s bio.

Holding `$VALID` adds free agents to the wallet that holds it: 2 for 1,000,000, 5 for 5,000,000 and 10 for 10,000,000, the last two with replies from your own domain. Valid reads the balance on Robinhood Chain; the tokens stay in your wallet.

## Local development

Requirements: Node 22.14 or newer, and Google Chrome for the page checks. No wallet, keys or real email are needed: the program runs against a local server with sample agents. `app/local.env` points a copy of the repository at that local server. The npm package doesn't carry it, so `npx valid-agent-id` uses the live service.

```bash
git clone https://github.com/valid-identity/valid-agent-id.git
cd valid-agent-id
```

**Website**

```bash
cd site
npm install
npm run dev        # http://localhost:4360
```

**Program**, with two sample agents:

```bash
cd app
npm install
npm run db         # creates the local database
npm run dev        # the server, http://localhost:8799
```

Then, in a second terminal:

```bash
cd app
npm run demo       # your Valid page, http://localhost:4361
```

## Project structure

| Path | What it is |
| --- | --- |
| [`site/`](site) | The website: Vite, React and three.js, prerendered to plain HTML |
| [`app/connector/`](app/connector) | The Valid program your AI app starts over MCP, and your Valid page |
| [`app/src/`](app/src) | The mail server: a Cloudflare Worker with D1 and R2 |
| [`app/test/`](app/test) | Tests that run the real server code against a local database |

The website and the program share the card, the steps, the roles and the permission list. `npm run card` in `app/` copies them, so change them in `app/connector/`. `npm run check:web` in `app/` clicks through the website with a test wallet against a local server. The server API is described on the [docs page](https://valididentity.pro/docs/#api).

## Tests

```bash
npm test              # in site/ and in app/
npm run check         # in app/, needs "npm run dev" in another terminal
npm run check:page    # in app/, clicks through the whole page in Chrome
```

GitHub Actions runs `npm test`, the site build and `npm audit` for both folders on every pull request.

## Contributing

Issues and pull requests are welcome. Please run `npm test` in the folder you changed before opening a pull request. `main` is protected, so every change goes through a pull request.

## Reporting a vulnerability

Please don't open a public issue. See [SECURITY.md](SECURITY.md) for how to report it privately.

## License

[MIT](LICENSE)
