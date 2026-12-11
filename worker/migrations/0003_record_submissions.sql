CREATE TABLE record_submissions (
    id TEXT PRIMARY KEY,
    account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
    player_name TEXT NOT NULL,
    level_path TEXT NOT NULL,
    record_json TEXT NOT NULL,
    status TEXT NOT NULL CHECK (status IN ('pending', 'processing', 'approved', 'rejected')),
    created_at TEXT NOT NULL,
    reviewed_at TEXT
);

CREATE INDEX record_submissions_account_created
    ON record_submissions(account_id, created_at DESC);
CREATE INDEX record_submissions_status_created
    ON record_submissions(status, created_at);
CREATE UNIQUE INDEX record_submissions_active_unique
    ON record_submissions(account_id, level_path, record_json)
    WHERE status IN ('pending', 'processing');
