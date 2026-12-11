import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../worker/index.mjs';
import { createSession } from '../worker/account-auth.mjs';

class MemoryD1 {
    constructor() {
        this.accounts = new Map([['account-id', {
            id: 'account-id',
            username: 'player_one',
            session_version: 0,
        }]]);
        this.playerLinks = [{
            account_id: 'account-id',
            player_name: 'Cauri',
            status: 'approved',
        }];
        this.submissions = new Map();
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
                if (sql.startsWith('select id, username, session_version from accounts where id')) {
                    return db.accounts.get(this.values[0]) || null;
                }
                if (sql.startsWith('select player_name from player_links')) {
                    return db.playerLinks.find((link) =>
                        link.account_id === this.values[0] && link.status === 'approved',
                    ) || null;
                }
                if (sql.startsWith('select count(*) as count from record_submissions')) {
                    return {
                        count: [...db.submissions.values()].filter((item) =>
                            item.account_id === this.values[0] &&
                            this.values.slice(1).includes(item.status),
                        ).length,
                    };
                }
                if (sql.startsWith('select id from record_submissions')) {
                    return [...db.submissions.values()].find((item) =>
                        item.account_id === this.values[0] &&
                        item.level_path === this.values[1] &&
                        item.record_json === this.values[2] &&
                        this.values.slice(3).includes(item.status),
                    ) || null;
                }
                if (sql.startsWith('select id, player_name as playername, level_path as levelpath, record_json as recordjson')) {
                    const item = db.submissions.get(this.values[0]);
                    return item ? {
                        id: item.id,
                        playerName: item.player_name,
                        levelPath: item.level_path,
                        recordJson: item.record_json,
                    } : null;
                }
                return null;
            },
            async all() {
                const sql = query.replace(/\s+/g, ' ').toLowerCase();
                if (sql.includes('from record_submissions join accounts')) {
                    return {
                        results: [...db.submissions.values()]
                            .filter((item) => this.values.includes(item.status))
                            .map((item) => ({
                                id: item.id,
                                playerName: item.player_name,
                                levelPath: item.level_path,
                                recordJson: item.record_json,
                                status: item.status,
                                createdAt: item.created_at,
                                reviewedAt: item.reviewed_at,
                                username: db.accounts.get(item.account_id).username,
                            })),
                    };
                }
                if (sql.includes('from record_submissions where account_id')) {
                    return {
                        results: [...db.submissions.values()]
                            .filter((item) => item.account_id === this.values[0])
                            .map((item) => ({
                                id: item.id,
                                playerName: item.player_name,
                                levelPath: item.level_path,
                                recordJson: item.record_json,
                                status: item.status,
                                createdAt: item.created_at,
                                reviewedAt: item.reviewed_at,
                            })),
                    };
                }
                return { results: [] };
            },
            async run() {
                const sql = query.replace(/\s+/g, ' ').toLowerCase();
                if (sql.startsWith('insert into record_submissions')) {
                    const [id, account_id, player_name, level_path, record_json, status, created_at] = this.values;
                    db.submissions.set(id, {
                        id,
                        account_id,
                        player_name,
                        level_path,
                        record_json,
                        status,
                        created_at,
                        reviewed_at: null,
                    });
                    return { meta: { changes: 1 } };
                }
                if (sql.startsWith('update record_submissions set status = ?')) {
                    const [status, timestamp, id, ...conditions] = this.values;
                    const item = db.submissions.get(id);
                    if (!item) return { meta: { changes: 0 } };
                    const canUpdate = sql.includes('reviewed_at < ?')
                        ? item.status === conditions[0] ||
                            (item.status === conditions[1] && item.reviewed_at < conditions[2])
                        : item.status === conditions[0];
                    if (!canUpdate) return { meta: { changes: 0 } };
                    item.status = status;
                    item.reviewed_at = timestamp;
                    return { meta: { changes: 1 } };
                }
                if (sql.startsWith('update record_submissions set status = ?, reviewed_at = null')) {
                    const [status, id, expectedStatus] = this.values;
                    const item = db.submissions.get(id);
                    if (!item || item.status !== expectedStatus) return { meta: { changes: 0 } };
                    item.status = status;
                    item.reviewed_at = null;
                    return { meta: { changes: 1 } };
                }
                return { meta: { changes: 0 } };
            },
        };
    }
}

test('approved players can submit records only for listed levels and admins can approve them', async () => {
    const origin = 'https://esi-list.test';
    const env = {
        ADMIN_ALLOWED_ORIGIN: origin,
        SESSION_SECRET: 'test-secret-with-at-least-thirty-two-characters',
        ACCOUNT_DB: new MemoryD1(),
        GITHUB_REPOSITORY: 'ESIList/ESIList',
        GITHUB_BRANCH: 'main',
        GITHUB_TOKEN: 'test-token',
    };
    const userToken = await createSession(env, {
        role: 'user',
        sub: 'account-id',
        sessionVersion: 0,
    });
    const adminToken = await createSession(env, { role: 'admin' });
    const level = { name: 'TEST LEVEL', records: [] };
    const githubRequests = [];
    const originalFetch = globalThis.fetch;
    globalThis.fetch = async (input, options = {}) => {
        const url = new URL(input);
        const body = options.body ? JSON.parse(options.body) : null;
        githubRequests.push({ url, options, body });
        if (url.pathname.endsWith('/contents/data/_list.json')) {
            return Response.json({ content: Buffer.from(JSON.stringify(['TEST LEVEL'])).toString('base64') });
        }
        if (url.pathname.endsWith('/contents/data/TEST%20LEVEL.json') ||
            url.pathname.endsWith('/contents/data/TEST LEVEL.json')) {
            return Response.json({ content: Buffer.from(JSON.stringify(level)).toString('base64') });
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
    const request = (path, method, body, token) => new Request(`https://worker.test${path}`, {
        method,
        headers: {
            Origin: origin,
            'Content-Type': 'application/json',
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });

    try {
        const forbiddenQueue = await worker.fetch(request(
            '/api/admin/record-submissions',
            'GET',
            undefined,
            userToken,
        ), env);
        assert.equal(forbiddenQueue.status, 403);

        const invalidLevel = await worker.fetch(request('/api/account/record-submissions', 'POST', {
            levelPath: 'NEW LEVEL',
            date: '2026-03-10',
            percent: 100,
        }, userToken), env);
        assert.equal(invalidLevel.status, 400);
        assert.equal(env.ACCOUNT_DB.submissions.size, 0);

        const created = await worker.fetch(request('/api/account/record-submissions', 'POST', {
            levelPath: 'TEST LEVEL',
            date: '2026-03-10',
            percent: 98.5,
            link: 'https://youtu.be/example',
            hz: 240,
            mobile: true,
        }, userToken), env);
        assert.equal(created.status, 201);
        const submission = (await created.json()).submission;
        assert.equal(submission.playerName, 'Cauri');
        assert.deepEqual(submission.record, {
            date: '2026-03-10',
            link: 'https://youtu.be/example',
            percent: 98.5,
            hz: 240,
            mobile: true,
        });
        const queue = await worker.fetch(request(
            '/api/admin/record-submissions',
            'GET',
            undefined,
            adminToken,
        ), env);
        assert.equal(queue.status, 200);
        assert.equal((await queue.json()).submissions[0].username, 'player_one');

        const duplicate = await worker.fetch(request('/api/account/record-submissions', 'POST', {
            levelPath: 'TEST LEVEL',
            date: '2026-03-10',
            percent: 98.5,
            link: 'https://youtu.be/example',
            hz: 240,
            mobile: true,
        }, userToken), env);
        assert.equal(duplicate.status, 409);

        const approval = await worker.fetch(request(
            `/api/admin/record-submissions/${submission.id}`,
            'POST',
            { action: 'approve' },
            adminToken,
        ), env);
        assert.equal(approval.status, 200, (await approval.clone().json()).error);
        const tree = githubRequests.find(({ url }) => url.pathname.endsWith('/git/trees'));
        const savedLevel = JSON.parse(tree.body.tree.find(({ path }) => path === 'data/TEST LEVEL.json').content);
        assert.deepEqual(savedLevel.records, [{
            user: 'Cauri',
            date: '2026-03-10',
            link: 'https://youtu.be/example',
            percent: 98.5,
            hz: 240,
            mobile: true,
        }]);
        assert.equal(env.ACCOUNT_DB.submissions.get(submission.id).status, 'approved');

        const userHistory = await worker.fetch(request('/api/account/record-submissions', 'GET', undefined, userToken), env);
        assert.equal(userHistory.status, 200);
        assert.equal((await userHistory.json()).submissions[0].status, 'approved');
    } finally {
        globalThis.fetch = originalFetch;
    }
});
