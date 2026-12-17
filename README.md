# Valid

An ID for your AI agent: an email address, logins and 2FA codes that are separate from yours.

![A Valid card for an agent named Nova](site/public/share.png)

Your agent signs up, signs in and answers email without touching your accounts. You own the ID with your wallet, choose what the agent can do, and approve every sign-in in a separate window that websites can't touch.

**Status:** not open to the public yet. Everything below runs on your own computer with test data.

## What's in here

| Folder | What it is |
| --- | --- |
| `site/` | The website, built with Vite, React and three.js |
| `app/connector/` | The program your AI app starts over MCP, and your Valid page |
| `app/src/` | The mail server, a Cloudflare Worker with D1 and R2 |

The dashboard on the website shows the same page as the program, filled with sample data. `npm run card` in `app/` copies the shared files, so change them in `app/connector/`, not in `site/dashboard/`.

## Run it

You need Node 22 or newer and Google Chrome.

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

The demo prints the address of the page.

## What gets locked

- Stored email is encrypted with ML-KEM-768 and X25519. The server sees an email for a moment when it arrives, then locks it.
- Logins and 2FA keys are encrypted on your computer before they are sent.
- The keys come from a wallet signature plus a recovery code. Lose both the code and the computer, and nobody can open that agent's email again.

The server can see the agent's name, the wallet address, and when an email arrived and how big it is. The encryption code is in `app/src/crypto.mjs`. It uses the [noble](https://paulmillr.com/noble/) libraries and has not been audited by an outside firm.

## Tests

```bash
npm test              # in site/ and in app/
npm run check         # in app/, needs "npm run dev" in another terminal
npm run check:page    # in app/, clicks through the whole page in Chrome
```

## License

MIT, see [LICENSE](LICENSE).
