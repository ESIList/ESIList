import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../worker/index.mjs';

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

test('stores player logos as binary Git blobs and rejects SVG content', async () => {
    const token = await getAdminToken();
    const pngBytes = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    const pngContent = btoa(String.fromCharCode(...pngBytes));
    const profileContent = JSON.stringify({
        players: [{
            user: 'Player',
            color: '#123456',
            logo: '/assets/player-logos/player-1a-version.png',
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
        ]), env);
        assert.equal(response.status, 200);

        const blobRequest = githubRequests.find(({ url }) => url.pathname.endsWith('/git/blobs'));
        assert.deepEqual(blobRequest.body, { content: pngContent, encoding: 'base64' });
        const treeRequest = githubRequests.find(({ url }) => url.pathname.endsWith('/git/trees'));
        const logoEntry = treeRequest.body.tree.find(({ path }) => path.endsWith('.png'));
        assert.equal(logoEntry.sha, 'logo-blob');
        assert.equal(Object.hasOwn(logoEntry, 'content'), false);

        const invalidResponse = await worker.fetch(saveRequest(token, [{
            path: 'assets/player-logos/player-1a-version.png',
            content: btoa('<svg xmlns="http://www.w3.org/2000/svg"></svg>'),
            encoding: 'base64',
        }]), env);
        assert.equal(invalidResponse.status, 400);
        assert.match((await invalidResponse.json()).error, /valid PNG, JPEG, or WebP/);
    } finally {
        globalThis.fetch = originalFetch;
    }
});
