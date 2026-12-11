CREATE TABLE daily_challenge_completions (
    account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
    player_name TEXT NOT NULL,
    challenge_date TEXT NOT NULL,
    completed_at TEXT NOT NULL,
    PRIMARY KEY (account_id, challenge_date)
);

CREATE UNIQUE INDEX daily_challenge_completions_player_date
    ON daily_challenge_completions(player_name COLLATE NOCASE, challenge_date);
CREATE INDEX daily_challenge_completions_player
    ON daily_challenge_completions(player_name COLLATE NOCASE);
