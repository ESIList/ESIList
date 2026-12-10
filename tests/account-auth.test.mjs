import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../worker/index.mjs';
import { createSession } from '../worker/account-auth.mjs';

class MemoryD1 {
    constructor() {
        this.accounts = new Map();
        this.tokens = new Map();
        this.playerLinks = [];
    }

    prepare(query) {
        const db = this;
        return {
            values: [],
            bind(...values) {
                this.values = values;
                return this;
            },
            async first() {
                const sql = query.replace(/\s+/g, ' ').toLowerCase();
                if (sql.startsWith('select id, username, password_hash, session_version from accounts where username')) {
                    const account = [...db.accounts.values()].find((item) => item.username === this.values[0]);
                    return account ? { ...account } : null;
                }
                if (sql.startsWith('select id, username, session_version from accounts where id')) {
                    const account = db.accounts.get(this.values[0]);
                    return account ? { ...account } : null;
                }
                if (sql.startsWith('select id from accounts where username')) {
                    const account = [...db.accounts.values()].find((item) => item.username === this.values[0]);
                    return account ? { id: account.id } : null;
                }
                if (sql.startsWith('select account_id from account_tokens')) {
                    const token = db.tokens.get(this.values[0]);
                    return token && token.purpose === this.values[1] && token.expires_at > this.values[2]
                        ? { account_id: token.account_id }
                        : null;
                }
                if (sql.startsWith('select player_name from player_links')) {
                    return db.playerLinks.find((link) =>
                        link.account_id === this.values[0] && link.status === 'approved',
                    ) || null;
                }
                if (sql.startsWith('select player_name, status from player_links')) return null;
                return null;
            },
            async all() {
                return { results: [] };
            },
            async run() {
                const sql = query.replace(/\s+/g, ' ').toLowerCase();
                if (sql.startsWith('insert into accounts')) {
                    const [id, username, password_hash, created_at] = this.values;
                    if ([...db.accounts.values()].some((item) => item.username === username)) {
                        throw new Error('UNIQUE constraint failed: accounts.username');
                    }
                    db.accounts.set(id, {
                        id,
                        username,
                        password_hash,
                        session_version: 0,
                        created_at,
                    });

                    return { meta: { changes: 1 } };
                }
                if (sql.startsWith('delete from account_tokens where account_id = ? and purpose = ?')) {
                    for (const [hash, token] of db.tokens) {
                        if (token.account_id === this.values[0] && token.purpose === this.values[1]) {
                            db.tokens.delete(hash);
                        }
                    }
                    return { meta: { changes: 1 } };
                }
                if (sql.startsWith('insert into account_tokens')) {
                    const [token_hash, account_id, purpose, expires_at] = this.values;
                    db.tokens.set(token_hash, { token_hash, account_id, purpose, expires_at });
                    return { meta: { changes: 1 } };
                }
                if (sql.startsWith('delete from account_tokens where token_hash')) {
                    db.tokens.delete(this.values[0]);
                    return { meta: { changes: 1 } };
                }
                if (sql.startsWith('update accounts set password_hash')) {
                    const account = db.accounts.get(this.values[1]);
                    if (account) {
                        account.password_hash = this.values[0];
                        account.session_version += 1;
                    }
                    return { meta: { changes: account ? 1 : 0 } };
                }
                if (sql.startsWith('delete from account_tokens where account_id = ?')) {
                    for (const [hash, token] of db.tokens) {
                        if (token.account_id === this.values[0]) db.tokens.delete(hash);
                    }
                    return { meta: { changes: 1 } };
                }
                return { meta: { changes: 0 } };
            },
        };
    }
}

test('accounts use unique usernames and admin-issued reset links invalidate old sessions', async () => {
    const origin = 'https://esi-list.test';
    const env = {
        ADMIN_ALLOWED_ORIGIN: origin,
        SESSION_SECRET: 'test-secret-with-at-least-thirty-two-characters',
        LOGIN_LIMITER: { limit: async () => ({ success: true }) },
        ACCOUNT_DB: new MemoryD1(),
    };
    const makeRequest = (path, method, body, token = '') => new Request(`https://worker.test${path}`, {
        method,
        headers: {
            Origin: origin,
            'Content-Type': 'application/json',
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });

    const invalidRegistration = await worker.fetch(makeRequest('/api/account/register', 'POST', {
        username: 'bad-name',
        password: 'a-secure-password-123',
    }), env);
    assert.equal(invalidRegistration.status, 400);

    const registration = await worker.fetch(makeRequest('/api/account/register', 'POST', {
        username: 'Player_One',
        password: 'a-secure-password-123',
    }), env);
    assert.equal(registration.status, 202);
    assert.equal((await registration.json()).message, 'If the username was available, the account is ready. You can now sign in.');
    assert.match(
        [...env.ACCOUNT_DB.accounts.values()][0].password_hash,
        /^pbkdf2\$100000\$[0-9a-f]{32}\$[0-9a-f]{64}$/,
    );

    const duplicateRegistration = await worker.fetch(makeRequest('/api/account/register', 'POST', {
        username: 'PLAYER_ONE',
        password: 'a-secure-password-123',
    }), env);
    assert.equal(duplicateRegistration.status, 202);
    assert.equal(env.ACCOUNT_DB.accounts.size, 1);

    const login = await worker.fetch(makeRequest('/api/account/login', 'POST', {
        username: 'PLAYER_ONE',
        password: 'a-secure-password-123',
    }), env);
    assert.equal(login.status, 200);
    const oldSession = (await login.json()).token;

    const accountInfo = await worker.fetch(makeRequest('/api/account/me', 'GET', undefined, oldSession), env);
    assert.equal(accountInfo.status, 200);
    assert.deepEqual(await accountInfo.json(), {
        username: 'player_one',
        playerName: null,
        linkStatus: 'none',
    });

    const deniedRecovery = await worker.fetch(makeRequest('/api/admin/account-recovery', 'POST', {
        username: 'player_one',
    }, oldSession), env);
    assert.equal(deniedRecovery.status, 403);

    const oldResetRequest = await worker.fetch(makeRequest('/api/account/request-password-reset', 'POST', {
        username: 'player_one',
    }), env);
    assert.equal(oldResetRequest.status, 404);

    const adminSession = await createSession(env, { role: 'admin' });
    const recovery = await worker.fetch(makeRequest('/api/admin/account-recovery', 'POST', {
        username: 'player_one',
    }, adminSession), env);
    assert.equal(recovery.status, 200);
    const recoveryLink = new URL((await recovery.json()).link);
    assert.equal(recoveryLink.origin, origin);
    const resetToken = recoveryLink.searchParams.get('reset');
    assert.ok(resetToken);

    const reset = await worker.fetch(makeRequest('/api/account/reset-password', 'POST', {
        token: resetToken,
        password: 'a-different-secure-password-456',
    }), env);
    assert.equal(reset.status, 200);

    const reusedReset = await worker.fetch(makeRequest('/api/account/reset-password', 'POST', {
        token: resetToken,
        password: 'another-secure-password-789',
    }), env);
    assert.equal(reusedReset.status, 400);

    const expiredSession = await worker.fetch(makeRequest('/api/account/me', 'GET', undefined, oldSession), env);
    assert.equal(expiredSession.status, 401);
    const newLogin = await worker.fetch(makeRequest('/api/account/login', 'POST', {
        username: 'player_one',
        password: 'a-different-secure-password-456',
    }), env);
    assert.equal(newLogin.status, 200);
});

test('approved users can update only their linked public profile', async () => {
    const origin = 'https://esi-list.test';
    const env = {
        ADMIN_ALLOWED_ORIGIN: origin,
        SESSION_SECRET: 'test-secret-with-at-least-thirty-two-characters',
        ACCOUNT_DB: new MemoryD1(),
        GITHUB_REPOSITORY: 'ESIList/ESIList',
        GITHUB_BRANCH: 'main',
        GITHUB_TOKEN: 'test-token',
    };
    env.ACCOUNT_DB.accounts.set('account-id', {
        id: 'account-id',
        username: 'player_one',
        session_version: 0,
    });
    env.ACCOUNT_DB.playerLinks.push({
        account_id: 'account-id',
        player_name: 'Cauri',
        status: 'approved',
    });
    const token = await createSession(env, {
        role: 'user',
        sub: 'account-id',
        sessionVersion: 0,
    });
    const profiles = {
        players: [
            { user: 'Cauri', title: 'Old title' },
            { user: 'Another', color: '#123456' },
        ],
    };
    const encodedProfiles = Buffer.from(JSON.stringify(profiles)).toString('base64');
    const originalFetch = globalThis.fetch;
    const githubRequests = [];
    globalThis.fetch = async (input, options = {}) => {
        const url = new URL(input);
        const body = options.body ? JSON.parse(options.body) : null;
        githubRequests.push({ url, options, body });
        if (url.pathname.endsWith('/contents/data/_players.json')) {
            return Response.json({ content: encodedProfiles });
        }
        if (url.pathname.endsWith('/git/ref/heads/main')) {
            return Response.json({ object: { sha: 'current-commit' } });
        }
        if (url.pathname.endsWith('/git/commits/current-commit')) {
            return Response.json({ tree: { sha: 'current-tree' } });
        }
        if (url.pathname.endsWith('/git/trees')) return Response.json({ sha: 'updated-tree' });
        if (url.pathname.endsWith('/git/commits')) return Response.json({ sha: 'updated-commit' });
        if (url.pathname.endsWith('/git/refs/heads/main')) {
            return Response.json({ object: { sha: 'updated-commit' } });
        }
        throw new Error(`Unexpected GitHub request: ${url.pathname}`);
    };
    const request = (profile) => new Request('https://worker.test/api/account/profile', {
        method: 'POST',
        headers: {
            Origin: origin,
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json',
        },
        body: JSON.stringify({ profile }),
    });

    try {
        const forbidden = await worker.fetch(request({ user: 'Another', title: 'No' }), env);
        assert.equal(forbidden.status, 403);
        assert.equal(githubRequests.length, 0);

        const response = await worker.fetch(request({ title: 'New title' }), env);
        const result = await response.json();
        assert.equal(response.status, 200, result.error);
        assert.equal(result.profile.user, 'Cauri');
        assert.equal(result.profile.title, 'New title');
        const tree = githubRequests.find(({ url }) => url.pathname.endsWith('/git/trees'));
        const profileFile = tree.body.tree.find(({ path }) => path === 'data/_players.json');
        assert.match(profileFile.content, /"user": "Another"/);
        assert.match(profileFile.content, /"title": "New title"/);
    } finally {
        globalThis.fetch = originalFetch;
    }
});
