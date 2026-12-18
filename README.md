# Valid

An ID for your AI agent: an email address, saved logins, 2FA codes and memory that are separate from yours.

[Website](https://valididentity.pro) · [Docs](https://valididentity.pro/docs/) · [Security](https://valididentity.pro/security/) · [X](https://x.com/validforagents)

![A Valid card for an agent named Nova](site/public/share.png)

Your agent signs up, signs in and answers email without touching your accounts. You own the ID with your wallet, choose what the agent can do, and approve every sign-in in a separate window that websites can't touch.

> **Status:** the website is live. The program is not open to the public yet, so everything below runs on your own computer with test data.

## How it works

1. **Wallet.** Sign in with the wallet that will own the agent. It costs nothing and moves no money.
2. **Name.** The agent gets an ID card and an email address, like `nova@valididentity.pro`.
3. **Access.** Pick a role (Assistant, Researcher, Support or Shopper) or switch each ability on or off yourself.
4. **Recovery code.** Save it. With your wallet, it brings the agent back on a new computer.

Then paste one message into your AI app. Valid works with Claude Code, Codex, Cursor and any other app that can add an MCP server. The app adds an entry like this:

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

Start a new chat and say: "Use Valid. Who are you, and is there any new email?"

The agent gets up to [19 tools](https://valididentity.pro/tools/), depending on the role. None of them reveal a password.

## What gets locked

- Stored email is encrypted with ML-KEM-768 and X25519. The server sees an email for a moment when it arrives, then locks it.
- Logins and 2FA keys are encrypted on your computer before they are sent.
- Notes in the agent's memory are encrypted the same way. Only the owner can delete one.
- The keys are stored locked on your computer, and only your wallet opens them. Your AI app never holds them: a separate Valid program does the work. After a restart, you sign once to unlock it.
- Every request is signed with ML-DSA-44 and Ed25519. The server checks both.
- The keys come from a wallet signature plus a recovery code. Lose both the code and the computer, and nobody can open that agent's email, logins or notes again.

The server can see the agent's name, the wallet address, the last day the agent was used, how many logins and notes there are, and when an email arrived and how big it is. `/stats` on the server shows three totals to everyone: wallets, agents, and agents used this week.

## Prices

- Two agents per wallet are free.
- Each agent after that is 5 USDG, paid once from your wallet on Robinhood Chain.
- Receiving email at a domain of your own is free. Replying from it will be 10 USDG a year, and is not available yet.

## Run it

You need Node 22.14 or newer and Google Chrome.

The website:

```bash
cd site
npm install
npm run dev
```

It opens on http://localhost:4360.

The program, with two sample agents:

```bash
cd app
npm install
npm run db
npm run dev
```

Leave that running, then in a second terminal:

```bash
cd app
npm run demo
```

It opens on http://localhost:4361.

## What's in here

| Folder | What it is |
| --- | --- |
| `site/` | The website, built with Vite, React and three.js |
| `app/connector/` | The program your AI app starts over MCP, and your Valid page |
| `app/src/` | The mail server, a Cloudflare Worker with D1 and R2 |

The dashboard on the website shows the same page as the program, filled with sample data. `npm run card` in `app/` copies the shared files, so change them in `app/connector/`, not in `site/dashboard/`.

The server API (open routes, signed routes and their headers) is on the [docs page](https://valididentity.pro/docs/#api).

## Tests

```bash
npm test              # in site/ and in app/
npm run check         # in app/, needs "npm run dev" in another terminal
npm run check:page    # in app/, clicks through the whole page in Chrome
```

GitHub runs `npm test` for both folders on every pull request.

## Security

The encryption code is in `app/src/crypto.mjs`. It uses the [noble](https://paulmillr.com/noble/) libraries and has not been audited by an outside firm. Found a problem? See [SECURITY.md](SECURITY.md).

## License

MIT, see [LICENSE](LICENSE).
