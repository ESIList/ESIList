ALTER TABLE accounts RENAME COLUMN email TO username;
ALTER TABLE accounts DROP COLUMN email_verified_at;

CREATE UNIQUE INDEX accounts_username_case_insensitive
    ON accounts(username COLLATE NOCASE);
