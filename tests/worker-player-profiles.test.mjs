import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../worker/index.mjs';
import { createSession } from '../worker/account-auth.mjs';

const origin = 'https://esi-list.test';
const env = {
    ADMIN_ALLOWED_ORIGIN: origin,
    ADMIN_USERNAME: 'admin',
    ADMIN_PASSWORD: 'password',
    SESSION_SECRET: 'test-secret-with-at-least-thirty-two-characters',
    LOGIN_LIMITER: { limit: async () => ({ success: true }) },
    GITHUB_REPOSITORY: 'ESIList/ESIList',
    GITHUB_BRANCH: 'main',
    GITHUB_TOKEN: 'test-token',
};

async function getAdminToken() {
    const response = await worker.fetch(new Request('https://worker.test/api/login', {
        method: 'POST',
        headers: { Origin: origin, 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: env.ADMIN_USERNAME, password: env.ADMIN_PASSWORD }),
    }), env);
    assert.equal(response.status, 200);
    return (await response.json()).token;
}

function saveRequest(token, files) {
    return new Request('https://worker.test/api/files', {
        method: 'POST',
        headers: {
            Origin: origin,
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json',
        },
        body: JSON.stringify({ files }),
    });
}

test('stores profile images as binary Git blobs and validates customization data', async () => {
    const token = await getAdminToken();
    const pngBytes = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    const pngContent = btoa(String.fromCharCode(...pngBytes));
    const profileContent = JSON.stringify({
        players: [{
            user: 'Player',
            color: '#123456',
            logo: '/assets/player-logos/player-1a-version.png',
            banner: '/assets/player-banners/player-1a-banner.png',
            title: 'The Climber',
            bio: 'A short profile bio.',
            theme: 'aurora',
            links: [{ label: 'Site', url: 'https://example.com' }],
            sections: ['summary', 'graph', 'achievements', 'packs', 'levels'],
            hiddenSections: ['packs'],
            featuredAchievements: ['first-clear'],
            featuredLevels: ['Example Level'],
        }],
    });
    const originalFetch = globalThis.fetch;
    const githubRequests = [];
    globalThis.fetch = async (input, options = {}) => {
        const url = new URL(input);
        const body = options.body ? JSON.parse(options.body) : null;
        githubRequests.push({ url, options, body });
        if (url.pathname.endsWith('/git/ref/heads/main')) {
            return Response.json({ object: { sha: 'current-commit' } });
        }
        if (url.pathname.endsWith('/git/commits/current-commit')) {
            return Response.json({ tree: { sha: 'current-tree' } });
        }
        if (url.pathname.endsWith('/git/blobs')) {
            return Response.json({ sha: 'logo-blob' });
        }
        if (url.pathname.endsWith('/git/trees')) {
            return Response.json({ sha: 'updated-tree' });
        }
        if (url.pathname.endsWith('/git/commits')) {
            return Response.json({ sha: 'updated-commit' });
        }
        if (url.pathname.endsWith('/git/refs/heads/main')) {
            return Response.json({ object: { sha: 'updated-commit' } });
        }
        throw new Error(`Unexpected GitHub request: ${url.pathname}`);
    };

    try {
        const response = await worker.fetch(saveRequest(token, [
            { path: 'data/_players.json', content: profileContent },
            {
                path: 'assets/player-logos/player-1a-version.png',
                content: pngContent,
                encoding: 'base64',
            },
            {
                path: 'assets/player-banners/player-1a-banner.png',
                content: pngContent,
                encoding: 'base64',
            },
        ]), env);
        assert.equal(response.status, 200);

        const blobRequests = githubRequests.filter(({ url }) => url.pathname.endsWith('/git/blobs'));
        assert.equal(blobRequests.length, 2);
        assert.ok(blobRequests.every(({ body }) =>
            body.content === pngContent && body.encoding === 'base64',
        ));
        const treeRequest = githubRequests.find(({ url }) => url.pathname.endsWith('/git/trees'));
        const logoEntry = treeRequest.body.tree.find(({ path }) => path.includes('/player-logos/'));
        assert.equal(logoEntry.sha, 'logo-blob');
        assert.equal(Object.hasOwn(logoEntry, 'content'), false);
        const bannerEntry = treeRequest.body.tree.find(({ path }) => path.includes('/player-banners/'));
        assert.equal(bannerEntry.sha, 'logo-blob');
        assert.equal(Object.hasOwn(bannerEntry, 'content'), false);

        const invalidResponse = await worker.fetch(saveRequest(token, [{
            path: 'assets/player-logos/player-1a-version.png',
            content: btoa('<svg xmlns="http://www.w3.org/2000/svg"></svg>'),
            encoding: 'base64',
        }]), env);
        assert.equal(invalidResponse.status, 400);
        assert.match((await invalidResponse.json()).error, /valid PNG, JPEG, or WebP/);

        const invalidProfileResponse = await worker.fetch(saveRequest(token, [{
            path: 'data/_players.json',
            content: JSON.stringify({
                players: [{ user: 'Player', links: [{ label: 'Bad link', url: 'javascript:alert(1)' }] }],
            }),
        }]), env);
        assert.equal(invalidProfileResponse.status, 400);
        assert.match((await invalidProfileResponse.json()).error, /customization data/);
    } finally {
        globalThis.fetch = originalFetch;
    }
});

test('Worker accepts daily-challenge achievement rules during expected-data validation', async () => {
    const token = await getAdminToken();
    const achievements = {
        achievements: [{
            id: 'five-dailies',
            name: 'Daily regular',
            description: 'Complete five daily roulette challenges.',
            icon: '🎯',
            points: 10,
            rules: [{ type: 'daily_challenges', threshold: 5 }],
        }],
        awards: [],
    };
    const response = await worker.fetch(new Request('https://worker.test/api/files', {
        method: 'POST',
        headers: {
            Origin: origin,
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json',
        },
        body: JSON.stringify({
            files: [{ path: 'data/_achievements.json', content: '{}' }],
            expectedAchievements: achievements,
        }),
    }), env);

    assert.equal(response.status, 400);
    assert.equal((await response.json()).error, 'Achievement data must contain valid definitions and player awards.');
});

test('allows HTTP only for the explicitly configured loopback development origin', async () => {
    const localOrigin = 'http://127.0.0.1:8765';
    const localEnv = {
        ...env,
        ADMIN_ALLOWED_ORIGIN: localOrigin,
        ALLOW_LOCAL_HTTP_ORIGIN: 'true',
    };
    const request = (requestOrigin) => new Request('https://worker.test/api/login', {
        method: 'POST',
        headers: { Origin: requestOrigin, 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: env.ADMIN_USERNAME, password: env.ADMIN_PASSWORD }),
    });

    const localResponse = await worker.fetch(request(localOrigin), localEnv);
    assert.equal(localResponse.status, 200);
    assert.equal(localResponse.headers.get('Access-Control-Allow-Origin'), localOrigin);

    const localhostResponse = await worker.fetch(request('http://localhost:8765'), localEnv);
    assert.equal(localhostResponse.status, 200);

    const otherOriginResponse = await worker.fetch(request('http://example.com'), localEnv);
    assert.equal(otherOriginResponse.status, 403);

    const otherPortResponse = await worker.fetch(request('http://localhost:8766'), localEnv);
    assert.equal(otherPortResponse.status, 403);

    const disabledLocalResponse = await worker.fetch(request(localOrigin), {
        ...localEnv,
        ALLOW_LOCAL_HTTP_ORIGIN: undefined,
    });
    assert.equal(disabledLocalResponse.status, 403);
});

test('user sessions cannot call admin-only endpoints', async () => {
    const token = await createSession(env, {
        role: 'user',
        sub: 'account-id',
        sessionVersion: 0,
    });
    const request = (path, method = 'POST') => new Request(`https://worker.test${path}`, {
        method,
        headers: {
            Origin: origin,
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json',
        },
        body: method === 'POST' ? JSON.stringify({ files: [] }) : undefined,
    });

    const filesResponse = await worker.fetch(request('/api/files'), env);
    assert.equal(filesResponse.status, 403);
    const snapshotResponse = await worker.fetch(request('/api/leaderboard-snapshots'), env);
    assert.equal(snapshotResponse.status, 403);
    const playerRequestsResponse = await worker.fetch(request('/api/admin/player-links', 'GET'), env);
    assert.equal(playerRequestsResponse.status, 403);
});
