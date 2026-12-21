CREATE TABLE IF NOT EXISTS mailboxes (
  name TEXT PRIMARY KEY,
  wallet TEXT NOT NULL,
  box_key TEXT NOT NULL,
  auth_key TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  active_day INTEGER NOT NULL DEFAULT 0, -- The last day it was used, as days since 1970. Only for counting.
  stopped_at INTEGER, -- Set while the wallet has more agents than it may use. Email still arrives.
  no_id INTEGER NOT NULL DEFAULT 0, -- 1 when the owner does not want Valid to make a public ID on Robinhood Chain.
  -- While the agent is handed to another wallet: that wallet, since when, and the role, locked with the transfer code.
  transfer_to TEXT,
  transfer_at INTEGER,
  transfer_note TEXT,
  transfer_ready INTEGER NOT NULL DEFAULT 0 -- 1 once everything stored is locked for the transfer code.
);
CREATE INDEX IF NOT EXISTS mailboxes_by_wallet ON mailboxes (wallet);
-- One row per payment. The transaction is the key, so it counts once. "kind" is agent (a pack of "agents")
-- or domain (a year of answering from an own domain, which fills in used_for and ends_at once it is used).
CREATE TABLE IF NOT EXISTS payments (
  tx TEXT PRIMARY KEY,
  wallet TEXT NOT NULL,
  kind TEXT NOT NULL,
  agents INTEGER NOT NULL DEFAULT 0,
  paid_at INTEGER NOT NULL,
  used_for TEXT,
  ends_at INTEGER
);
CREATE INDEX IF NOT EXISTS payments_by_wallet ON payments (wallet);
-- What the wallet's $VALID gives, from the last time its balance was read: how many agents, and
-- whether answering from an own domain is included. short_since is set while it has more agents than that.
CREATE TABLE IF NOT EXISTS holdings (
  wallet TEXT PRIMARY KEY,
  agents INTEGER NOT NULL DEFAULT 0,
  domain INTEGER NOT NULL DEFAULT 0,
  checked_at INTEGER,
  short_since INTEGER
);
-- A domain that a wallet wants to use. proven_at is filled in while its records are there.
CREATE TABLE IF NOT EXISTS domains (
  domain TEXT NOT NULL,
  wallet TEXT NOT NULL,
  tokens TEXT NOT NULL,
  proof TEXT NOT NULL,
  added_at INTEGER NOT NULL,
  proven_at INTEGER,
  PRIMARY KEY (domain, wallet)
);
-- The address of an agent on such a domain. arrived_at is when the first email to it got here.
CREATE TABLE IF NOT EXISTS own_addresses (mailbox TEXT PRIMARY KEY REFERENCES mailboxes(name), address TEXT NOT NULL, domain TEXT NOT NULL, arrived_at INTEGER);
CREATE INDEX IF NOT EXISTS own_addresses_by_domain ON own_addresses (domain);
-- "preview" is the sealed sender and subject. "sender" is a tag that changes every day and only
-- counts emails from one domain. Nothing readable about a message is stored.
CREATE TABLE IF NOT EXISTS messages (
  id TEXT PRIMARY KEY,
  mailbox TEXT NOT NULL REFERENCES mailboxes(name),
  received_at INTEGER NOT NULL,
  size INTEGER NOT NULL,
  preview TEXT NOT NULL,
  sent INTEGER NOT NULL DEFAULT 0,
  sender TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS messages_by_mailbox ON messages (mailbox, received_at DESC);
-- "sealed" holds site, username, password and 2FA key, locked on the user's device.
CREATE TABLE IF NOT EXISTS logins (
  mailbox TEXT NOT NULL REFERENCES mailboxes(name),
  id TEXT NOT NULL,
  updated_at INTEGER NOT NULL,
  sealed BLOB NOT NULL,
  PRIMARY KEY (mailbox, id)
);
-- What the agent remembers. "sealed" holds the text, who saved it and when, locked like a login.
CREATE TABLE IF NOT EXISTS notes (
  mailbox TEXT NOT NULL REFERENCES mailboxes(name),
  id TEXT NOT NULL,
  updated_at INTEGER NOT NULL,
  sealed BLOB NOT NULL,
  PRIMARY KEY (mailbox, id)
);
-- The role and ticked permissions, locked like a login. One row per agent, so the website and the owner's computers agree.
CREATE TABLE IF NOT EXISTS settings (
  mailbox TEXT NOT NULL REFERENCES mailboxes(name),
  id TEXT NOT NULL,
  updated_at INTEGER NOT NULL,
  sealed BLOB NOT NULL,
  PRIMARY KEY (mailbox, id)
);
-- The agent's ID number in the ERC-8004 registry on Robinhood Chain, once the owner's wallet made one.
CREATE TABLE IF NOT EXISTS identities (
  mailbox TEXT PRIMARY KEY REFERENCES mailboxes(name),
  agent_id TEXT NOT NULL,
  tx TEXT NOT NULL,
  registered_at INTEGER NOT NULL
);
-- An ID that Valid's own wallet registers for an agent and then moves to the owner's wallet. Each step is
-- kept, so a stopped run is finished later and never registers twice. done_at is set once the owner holds it.
CREATE TABLE IF NOT EXISTS sponsorships (
  mailbox TEXT PRIMARY KEY REFERENCES mailboxes(name),
  register_tx TEXT NOT NULL,
  started_at INTEGER NOT NULL,
  agent_id TEXT,
  transfer_tx TEXT,
  transfer_at INTEGER,
  done_at INTEGER
);
-- The hourly seal (src/seal.mjs). seal_inputs holds the newest head of each agent's activity log, a keyed
-- hash made on the owner's computer, and whether the log or the memory changed since the last seal. seals has
-- one row per hour that had changes, with the Merkle root sent on Robinhood Chain. seal_leaves says which
-- agents are in it, with both fingerprints.
CREATE TABLE IF NOT EXISTS seal_inputs (mailbox TEXT PRIMARY KEY REFERENCES mailboxes(name), log TEXT NOT NULL, changed INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS seals (hour INTEGER PRIMARY KEY, root TEXT NOT NULL, tx TEXT NOT NULL, sent_at INTEGER NOT NULL, mined_at INTEGER);
CREATE TABLE IF NOT EXISTS seal_leaves (
  hour INTEGER NOT NULL REFERENCES seals(hour),
  mailbox TEXT NOT NULL REFERENCES mailboxes(name),
  log TEXT NOT NULL,
  memory TEXT NOT NULL,
  leaf TEXT NOT NULL,
  PRIMARY KEY (hour, mailbox)
);
CREATE INDEX IF NOT EXISTS seal_leaves_by_mailbox ON seal_leaves (mailbox, hour);
-- When a warning to the owner of Valid last went out, so it goes out once a day at most.
CREATE TABLE IF NOT EXISTS alerts (kind TEXT PRIMARY KEY, sent_at INTEGER NOT NULL);
-- One row per reply, to keep the daily limits. Not who it went to.
CREATE TABLE IF NOT EXISTS replies (
  mailbox TEXT NOT NULL REFERENCES mailboxes(name),
  id TEXT NOT NULL,
  sent_at INTEGER NOT NULL,
  email TEXT NOT NULL,
  PRIMARY KEY (mailbox, id)
);
CREATE INDEX IF NOT EXISTS replies_by_time ON replies (sent_at);
-- New addresses and reported payments per internet connection, kept for one day. "source" is a tag, not the IP address.
CREATE TABLE IF NOT EXISTS claims (source TEXT NOT NULL, claimed_at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS claims_by_source ON claims (source);
-- A question the owner can answer on their phone, locked with a key only the phone has. Kept a day at most.
CREATE TABLE IF NOT EXISTS approvals (
  mailbox TEXT NOT NULL REFERENCES mailboxes(name),
  id TEXT NOT NULL,
  sealed TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  answer TEXT,
  signature TEXT,
  answered_at INTEGER,
  PRIMARY KEY (mailbox, id)
);
-- Where the Telegram bot sends the links for one agent, once the owner connected it with a one-time code.
CREATE TABLE IF NOT EXISTS couriers (mailbox TEXT PRIMARY KEY REFERENCES mailboxes(name), chat_id TEXT, code TEXT, code_at INTEGER);
-- The inboxes of /try/ (src/tries.mjs): no wallet, one hour, then deleted. "sealed" is the whole email, locked for the
-- key in the visitor's browser. Nothing else about an email is stored than when it arrived and how big it is.
CREATE TABLE IF NOT EXISTS tries (name TEXT PRIMARY KEY, box_key TEXT NOT NULL, made_at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS tries_by_time ON tries (made_at);
CREATE TABLE IF NOT EXISTS try_emails (id TEXT PRIMARY KEY, inbox TEXT NOT NULL REFERENCES tries(name), received_at INTEGER NOT NULL, size INTEGER NOT NULL, sealed BLOB NOT NULL);
CREATE INDEX IF NOT EXISTS try_emails_by_inbox ON try_emails (inbox);
