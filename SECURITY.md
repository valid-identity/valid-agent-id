# Security

## Report a problem

Please don't open a public issue for a security problem. Use **Report a vulnerability** in the Security tab of this repository. Only the maintainers can read it.

Tell us what an attacker could do, the steps to repeat it, and the commit you tested. Please use your own test agents, not someone else's.

## What matters most

- Someone other than the owner reads stored email, logins, 2FA keys or notes.
- A password or 2FA key reaches the AI, a log, or a site other than the one it was saved for.
- An agent changes something on a site, sends a reply or signs in without the approval it needs.
- A website or an email gets around the owner's limits for an agent.
- An AI app, or another program on the owner's computer, gets an agent's keys or opens the Valid page without the owner's wallet.

## Known limits

- The server sees an email for a moment when it arrives, then locks it. Regular email delivery works that way.
- The AI app reads the emails, notes and web pages it opens for you.
- Malware on your computer can still win. The keys are stored locked with your wallet and only open inside the Valid program, so reading files or the Keychain isn't enough. But malware that replaces Valid's own files, starts a fake Valid, or sees your screen and presses your buttons can do what you can do. The program isn't signed yet, so your computer can't tell a changed copy from the real one.
- While Valid is unlocked, any program of yours can talk to your agent the way an AI app does. It gets the same tools and the same windows that ask you first, and never a password.
- An agent's role is stored locked, so a program can't write a new one. It can put back an older copy of that file, and the older role then counts after the next restart.
- The code has not been audited by an outside firm, and Valid is not open to the public yet.

The [security page](https://valididentity.pro/security/) explains what is locked and what we can see.
