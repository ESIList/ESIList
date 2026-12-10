CREATE TABLE accounts (
    id TEXT PRIMARY KEY,
    email TEXT NOT NULL UNIQUE,
    password_hash TEXT NOT NULL,
    email_verified_at TEXT,
    session_version INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL
);

CREATE TABLE account_tokens (
    token_hash TEXT PRIMARY KEY,
    account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
    purpose TEXT NOT NULL CHECK (purpose IN ('verify', 'reset')),
    expires_at TEXT NOT NULL
);

CREATE INDEX account_tokens_expiry ON account_tokens(expires_at);

CREATE TABLE player_links (
    id TEXT PRIMARY KEY,
    account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
    player_name TEXT NOT NULL,
    player_key TEXT NOT NULL,
    status TEXT NOT NULL CHECK (status IN ('pending', 'approved', 'rejected')),
    created_at TEXT NOT NULL
);

CREATE UNIQUE INDEX player_links_account_active
    ON player_links(account_id) WHERE status IN ('pending', 'approved');
CREATE UNIQUE INDEX player_links_player_approved
    ON player_links(player_key) WHERE status = 'approved';
CREATE INDEX player_links_status_created ON player_links(status, created_at);
