import { validatePackData } from '../js/packs.mjs';
import {
    createSession,
    getAuthenticatedAccount,
    handleAccountRoute,
    readSession,
} from './account-auth.mjs';

const textEncoder = new TextEncoder();
const maxFileSize = 180_000;

function isValidChangelogDate(value) {
    const match = /^(\d{2})-(\d{2})-(\d{4})$/.exec(value);
    if (!match) return false;
    const [, day, month, year] = match.map(Number);
    const date = new Date(Date.UTC(year, month - 1, day));
    return date.getUTCFullYear() === year &&
        date.getUTCMonth() === month - 1 &&
        date.getUTCDate() === day;
}

function isValidProfileLink(link) {
    if (!link || Array.isArray(link) || typeof link !== 'object' ||
        typeof link.label !== 'string' || !link.label.trim() || link.label.length > 30 ||
        typeof link.url !== 'string' || link.url.length > 300 || !/^https:\/\/[^\s]+$/i.test(link.url)) {
        return false;
    }
    try {
        const url = new URL(link.url);
        return url.protocol === 'https:' && Boolean(url.hostname) && !url.username && !url.password;
    } catch {
        return false;
    }
}

function isValidRecordDate(value) {
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
    if (!match) return false;
    const [, year, month, day] = match.map(Number);
    const date = new Date(Date.UTC(year, month - 1, day));
    return date.getUTCFullYear() === year &&
        date.getUTCMonth() === month - 1 &&
        date.getUTCDate() === day;
}

function decodeGithubJson(content) {
    return JSON.parse(new TextDecoder().decode(
        Uint8Array.from(atob(content.replace(/\n/g, '')), (character) => character.charCodeAt(0)),
    ));
}

function isValidRecordLink(value) {
    if (!value || value === 'No video') return true;
    if (typeof value !== 'string' || value.length > 500) return false;
    try {
        const url = new URL(value);
        return url.protocol === 'https:' && Boolean(url.hostname) &&
            !url.username && !url.password;
    } catch {
        return false;
    }
}

function recordMatches(existing, playerName, record) {
    return existing && !Array.isArray(existing) && typeof existing === 'object' &&
        typeof existing.user === 'string' &&
        existing.user.toLocaleLowerCase() === playerName.toLocaleLowerCase() &&
        existing.date === record.date &&
        Number(existing.percent) === record.percent &&
        (existing.link || 'No video') === record.link &&
        (existing.hz ?? null) === (record.hz ?? null) &&
        (existing.phrase || '') === (record.phrase || '') &&
        Boolean(existing.mobile) === Boolean(record.mobile);
}

function isValidAchievementData(value) {
    if (!value || Array.isArray(value) || typeof value !== 'object' ||
        !Array.isArray(value.achievements) || value.achievements.length > 500 ||
        !Array.isArray(value.awards) || value.awards.length > 10_000) {
        return false;
    }

    const ids = new Set();
    for (const achievement of value.achievements) {
        if (!achievement || Array.isArray(achievement) || typeof achievement !== 'object' ||
            typeof achievement.id !== 'string' || !/^[a-z0-9][a-z0-9-]{0,59}$/.test(achievement.id) ||
            ids.has(achievement.id) ||
            typeof achievement.name !== 'string' || !achievement.name.trim() || achievement.name.length > 100 ||
            typeof achievement.description !== 'string' || !achievement.description.trim() ||
            achievement.description.length > 500 ||
            typeof achievement.icon !== 'string' || !achievement.icon.trim() || achievement.icon.length > 16 ||
            (achievement.secret !== undefined && typeof achievement.secret !== 'boolean') ||
            !Number.isSafeInteger(achievement.points) || achievement.points < 0 || achievement.points > 100_000) {
            return false;
        }
        ids.add(achievement.id);

        const hasRules = Object.prototype.hasOwnProperty.call(achievement, 'rules');
        const hasLegacyRule = Object.prototype.hasOwnProperty.call(achievement, 'rule');
        if (hasRules === hasLegacyRule) return false;

        const rules = hasRules ? achievement.rules : achievement.rule === null ? [] : [achievement.rule];
        if (!Array.isArray(rules) || rules.some((rule) => {
            if (!rule || Array.isArray(rule) || typeof rule !== 'object') return true;
            if (rule.type === 'completed_levels') {
                return !Array.isArray(rule.levels) || rule.levels.length === 0 || rule.levels.length > 300 ||
                    rule.levels.some((level) => typeof level !== 'string' || !level.trim() || level.length > 100) ||
                    new Set(rule.levels.map((level) => level.trim().toLowerCase())).size !== rule.levels.length;
            }
            if (rule.type === 'completed_packs') {
                return !Array.isArray(rule.packs) || rule.packs.length === 0 || rule.packs.length > 100 ||
                    rule.packs.some((pack) => typeof pack !== 'string' || !/^[a-z0-9][a-z0-9_-]{0,59}$/.test(pack)) ||
                    new Set(rule.packs).size !== rule.packs.length;
            }
            if (rule.type === 'completed_top') {
                return !Number.isSafeInteger(rule.threshold) || rule.threshold < 1 || rule.threshold > 300 ||
                    !Number.isSafeInteger(rule.top) || rule.top < 1 || rule.top > 300 ||
                    rule.threshold > rule.top;
            }
            if (rule.type === 'completed_all_top') {
                return !Number.isSafeInteger(rule.threshold) || rule.threshold < 1 || rule.threshold > 300;
            }
            return !['completed', 'verified', 'points', 'rank', 'daily_challenges'].includes(rule.type) ||
                !Number.isSafeInteger(rule.threshold) ||
                rule.threshold < 1 ||
                rule.threshold > (rule.type === 'rank' ? 300 : 1_000_000);
        })) {
            return false;
        }
    }

    const awardKeys = new Set();
    for (const award of value.awards) {
        if (!award || Array.isArray(award) || typeof award !== 'object' ||
            typeof award.player !== 'string' || !award.player.trim() || award.player.length > 100 ||
            !ids.has(award.achievementId) || typeof award.granted !== 'boolean') {
            return false;
        }
        const key = `${award.player.trim().toLowerCase()}:${award.achievementId}`;
        if (awardKeys.has(key)) return false;
        awardKeys.add(key);
    }

    return true;
}

function jsonResponse(body, status, corsHeaders) {
    return new Response(JSON.stringify(body), {
        status,
        headers: {
            ...corsHeaders,
            'Cache-Control': 'no-store',
            'Content-Type': 'application/json; charset=utf-8',
        },
    });
}

function constantTimeEqual(left, right) {
    const leftBytes = textEncoder.encode(left);
    const rightBytes = textEncoder.encode(right);
    let difference = leftBytes.length ^ rightBytes.length;
    for (let index = 0; index < Math.max(leftBytes.length, rightBytes.length); index += 1) {
        difference |= (leftBytes[index] || 0) ^ (rightBytes[index] || 0);
    }
    return difference === 0;
}

function getCorsHeaders(request, env) {
    const origin = request.headers.get('Origin');
    const isLocalOrigin = env.ALLOW_LOCAL_HTTP_ORIGIN === 'true' &&
        /^http:\/\/(127\.0\.0\.1|localhost):8765$/.test(origin || '');
    const isAllowedOrigin = origin === env.ADMIN_ALLOWED_ORIGIN || isLocalOrigin;
    if (!origin || !isAllowedOrigin ||
        (!origin.startsWith('https://') && !isLocalOrigin)) return null;
    return {
        'Access-Control-Allow-Origin': origin,
        'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
        'Access-Control-Allow-Headers': 'Authorization, Content-Type',
        'Access-Control-Max-Age': '600',
        Vary: 'Origin',
    };
}

function parseAllowedFile(file) {
    if (!file || typeof file.path !== 'string' || typeof file.content !== 'string') {
        throw new Error('Each file must include a path and string content.');
    }
    const isPlayerImage = /^assets\/player-(logos|banners)\/[a-z0-9][a-z0-9-]{0,99}\.(png|jpg|webp)$/.test(file.path);
    if (isPlayerImage) {
        if (file.encoding !== 'base64' || file.content.length > 700_000 ||
            file.content.length % 4 !== 0 || !/^[A-Za-z0-9+/]*={0,2}$/.test(file.content)) {
            throw new Error('Player profile images must be valid base64 images no larger than 512 KB.');
        }
        let bytes;
        try {
            bytes = Uint8Array.from(atob(file.content), (character) => character.charCodeAt(0));
        } catch {
            throw new Error('Player profile image data is invalid.');
        }
        if (!bytes.length || bytes.length > 512 * 1024) {
            throw new Error('Player profile images must be no larger than 512 KB.');
        }
        const extension = file.path.slice(file.path.lastIndexOf('.') + 1);
        const isPng = extension === 'png' &&
            bytes.length >= 8 &&
            bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47 &&
            bytes[4] === 0x0d && bytes[5] === 0x0a && bytes[6] === 0x1a && bytes[7] === 0x0a;
        const isJpeg = extension === 'jpg' &&
            bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
        const isWebp = extension === 'webp' &&
            bytes.length >= 12 &&
            String.fromCharCode(...bytes.slice(0, 4)) === 'RIFF' &&
            String.fromCharCode(...bytes.slice(8, 12)) === 'WEBP';
        if (!isPng && !isJpeg && !isWebp) {
            throw new Error('Player profile images must be valid PNG, JPEG, or WebP images.');
        }
        return file;
    }

    if (file.encoding !== undefined) {
        throw new Error('Only player profile images can use base64 encoding.');
    }
    const isList = file.path === 'data/_list.json';
    const isRunsList = file.path === 'data/runs/_runs.json';
    const isChangelog = file.path === 'data/_changelog.json';
    const isSiteConfig = file.path === 'data/_site_config.json';
    const isAchievements = file.path === 'data/_achievements.json';
    const isPacks = file.path === 'data/_packs.json';
    const isPlayerProfiles = file.path === 'data/_players.json';
    const isLevel = /^data\/[A-Za-z0-9][A-Za-z0-9 _'-]{0,99}\.json$/.test(file.path);
    const isRun = /^data\/runs\/[A-Za-z0-9][A-Za-z0-9 _'-]{0,99}\.json$/.test(file.path);
    if (!isList && !isRunsList && !isChangelog && !isSiteConfig && !isAchievements &&
        !isPacks && !isPlayerProfiles && !isLevel && !isRun) {
        throw new Error('Only level, verification, changelog, site settings, achievement, pack, player, and index JSON files can be changed.');
    }
    if (textEncoder.encode(file.content).length > maxFileSize) throw new Error('A JSON file exceeds the 180 KB limit.');

    let parsed;
    try {
        parsed = JSON.parse(file.content);
    } catch {
        throw new Error(`${file.path} does not contain valid JSON.`);
    }

    if (isList || isRunsList) {
        if (!Array.isArray(parsed) || parsed.length > 300 ||
            !parsed.every((name) => typeof name === 'string' && /^[A-Za-z0-9][A-Za-z0-9 _'-]{0,99}$/.test(name)) ||
            new Set(parsed).size !== parsed.length) {
            throw new Error('The level list must contain unique, valid level names.');
        }
    } else if (isChangelog) {
        if (!Array.isArray(parsed) || parsed.length > 200 ||
            !parsed.every((entry) => entry && typeof entry === 'object' && !Array.isArray(entry) &&
                typeof entry.date === 'string' && isValidChangelogDate(entry.date) &&
                typeof entry.message === 'string' && entry.message.trim().length > 0 &&
                entry.message.length <= 4_000 &&
                (entry.featured === undefined || typeof entry.featured === 'boolean'))) {
            throw new Error('The changelog must contain up to 200 valid dated entries.');
        }
    } else if (isSiteConfig) {
        if (!parsed || Array.isArray(parsed) || typeof parsed !== 'object' ||
            typeof parsed.version !== 'string' || !parsed.version.trim() || parsed.version.length > 80) {
            throw new Error('Site settings must include a version string of up to 80 characters.');
        }
    } else if (isAchievements) {
        if (!isValidAchievementData(parsed)) {
            throw new Error('Achievement data must contain valid definitions and player awards.');
        }
    } else if (isPacks) {
        if (!validatePackData(parsed)) {
            throw new Error('Pack data must contain valid pack definitions.');
        }
    } else if (isPlayerProfiles) {
        if (!parsed || Array.isArray(parsed) || typeof parsed !== 'object' ||
            !Array.isArray(parsed.players) || parsed.players.length > 500) {
            throw new Error('Player profiles must contain up to 500 valid players.');
        }
        const names = new Set();
        for (const player of parsed.players) {
            const sectionIds = ['summary', 'graph', 'achievements', 'packs', 'levels'];
            if (!player || Array.isArray(player) || typeof player !== 'object' ||
                typeof player.user !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9 _'-]{0,99}$/.test(player.user) ||
                names.has(player.user.trim().toLowerCase()) ||
                (player.color !== undefined && !/^#[0-9a-fA-F]{6}$/.test(player.color)) ||
                (player.logo !== undefined &&
                    (typeof player.logo !== 'string' ||
                        !/^\/assets\/player-logos\/[a-z0-9][a-z0-9-]{0,99}\.(png|jpg|webp)$/.test(player.logo))) ||
                (player.banner !== undefined &&
                    (typeof player.banner !== 'string' ||
                        !/^\/assets\/player-banners\/[a-z0-9][a-z0-9-]{0,99}\.(png|jpg|webp)$/.test(player.banner))) ||
                (player.title !== undefined && (typeof player.title !== 'string' || player.title.length > 40)) ||
                (player.bio !== undefined && (typeof player.bio !== 'string' || player.bio.length > 280)) ||
                (player.theme !== undefined && !['aurora', 'sunset', 'forest', 'midnight'].includes(player.theme)) ||
                (player.links !== undefined &&
                    (!Array.isArray(player.links) || player.links.length > 5 ||
                        player.links.some((link) => !isValidProfileLink(link)))) ||
                (player.sections !== undefined &&
                    (!Array.isArray(player.sections) || player.sections.length > sectionIds.length ||
                        player.sections.some((section) => !sectionIds.includes(section)) ||
                        new Set(player.sections).size !== player.sections.length)) ||
                (player.hiddenSections !== undefined &&
                    (!Array.isArray(player.hiddenSections) || player.hiddenSections.length > sectionIds.length ||
                        player.hiddenSections.some((section) => !sectionIds.includes(section)) ||
                        new Set(player.hiddenSections).size !== player.hiddenSections.length)) ||
                ['featuredAchievements', 'featuredLevels'].some((key) =>
                    player[key] !== undefined &&
                    (!Array.isArray(player[key]) || player[key].length > 3 ||
                        player[key].some((value) => typeof value !== 'string' ||
                            (key === 'featuredAchievements'
                                ? !/^[a-z0-9][a-z0-9-]{0,59}$/.test(value)
                                : !/^[A-Za-z0-9][A-Za-z0-9 _'-]{0,99}$/.test(value))) ||
                        new Set(player[key]).size !== player[key].length))) {
                throw new Error('Player profiles contain invalid or duplicate player customization data.');
            }
            names.add(player.user.trim().toLowerCase());
        }
    } else {
        if (!parsed || Array.isArray(parsed) || typeof parsed !== 'object' ||
            typeof parsed.name !== 'string' || !Array.isArray(parsed.records) ||
            (isRun && !Number.isSafeInteger(parsed.id))) {
            throw new Error(`${file.path} must be a level or verification object with a name and records array.`);
        }
        if (!isRun && parsed.packs !== undefined &&
            (!Array.isArray(parsed.packs) || parsed.packs.length > 100 ||
                parsed.packs.some((pack) => typeof pack !== 'string' || !/^[a-z0-9][a-z0-9_-]{0,59}$/.test(pack)) ||
                new Set(parsed.packs).size !== parsed.packs.length)) {
            throw new Error(`${file.path} must contain a valid list of pack IDs.`);
        }
    }

    return file;
}

async function githubRequest(url, env, options = {}) {
    const response = await fetch(url, {
        ...options,
        headers: {
            Accept: 'application/vnd.github+json',
            Authorization: `Bearer ${env.GITHUB_TOKEN}`,
            'X-GitHub-Api-Version': '2022-11-28',
            'User-Agent': 'ESIList-record-manager',
            ...(options.headers || {}),
        },
    });
    const body = await response.json().catch(() => ({}));
    if (!response.ok) {
        const error = new Error(body.message || `GitHub returned ${response.status}.`);
        error.status = response.status;
        throw error;
    }
    return body;
}

async function saveFiles(files, deletePaths, expectedIndexes, expectedChangelog, expectedAchievements, expectedPacks, env, expectedPlayerProfiles = null, expectedFiles = null) {
    if (!env.GITHUB_TOKEN) throw new Error('The records service is missing its GitHub token.');
    const [owner, repository] = (env.GITHUB_REPOSITORY || '').split('/');
    if (!owner || !repository || !env.GITHUB_BRANCH) throw new Error('The GitHub repository is not configured.');

    const api = `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repository)}`;
    const branch = encodeURIComponent(env.GITHUB_BRANCH);
    const reference = await githubRequest(`${api}/git/ref/heads/${branch}`, env);
    const currentCommit = reference.object.sha;
    const currentTree = await githubRequest(`${api}/git/commits/${currentCommit}`, env);
    const listFiles = files.filter(({ path }) =>
        path === 'data/_list.json' || path === 'data/runs/_runs.json',
    );
    for (const levelList of listFiles) {
        const listPath = levelList.path;
        const latestListResponse = await githubRequest(
            `${api}/contents/${listPath}?ref=${branch}`,
            env,
        );
        const latestList = JSON.parse(new TextDecoder().decode(
            Uint8Array.from(atob(latestListResponse.content.replace(/\n/g, '')), (character) => character.charCodeAt(0)),
        ));
        const submittedList = JSON.parse(levelList.content);
        const expectedIndex = expectedIndexes[listPath];
        if (expectedIndex) {
            if (latestList.length !== expectedIndex.length ||
                latestList.some((name, index) => name !== expectedIndex[index])) {
                const error = new Error(`The ${listPath} index changed while it was being edited.`);
                error.status = 422;
                throw error;
            }
            levelList.content = JSON.stringify(submittedList, null, 4);
        } else {
            const removedNames = new Set(deletePaths
                .filter((path) => listPath === (path.startsWith('data/runs/')
                    ? 'data/runs/_runs.json'
                    : 'data/_list.json'))
                .map((path) => path.slice(listPath === 'data/runs/_runs.json'
                    ? 'data/runs/'.length
                    : 'data/'.length, -'.json'.length)));
            const mergedList = [
                ...submittedList,
                ...latestList.filter((name) =>
                    !submittedList.includes(name) && !removedNames.has(name),
                ),
            ];
            levelList.content = JSON.stringify(mergedList, null, 4);
        }
    }
    if (expectedChangelog) {
        const latestChangelogResponse = await githubRequest(
            `${api}/contents/data/_changelog.json?ref=${branch}`,
            env,
        );
        const latestChangelog = JSON.parse(new TextDecoder().decode(
            Uint8Array.from(atob(latestChangelogResponse.content.replace(/\n/g, '')), (character) => character.charCodeAt(0)),
        ));
        if (JSON.stringify(latestChangelog) !== JSON.stringify(expectedChangelog)) {
            const error = new Error('The changelog changed while it was being edited.');
            error.status = 422;
            throw error;
        }
    }
    if (expectedAchievements) {
        const latestAchievementsResponse = await githubRequest(
            `${api}/contents/data/_achievements.json?ref=${branch}`,
            env,
        );
        const latestAchievements = JSON.parse(new TextDecoder().decode(
            Uint8Array.from(atob(latestAchievementsResponse.content.replace(/\n/g, '')), (character) => character.charCodeAt(0)),
        ));
        if (JSON.stringify(latestAchievements) !== JSON.stringify(expectedAchievements)) {
            const error = new Error('The achievement data changed while it was being edited.');
            error.status = 422;
            throw error;
        }
    }
    if (expectedPacks) {
        const latestPacksResponse = await githubRequest(
            `${api}/contents/data/_packs.json?ref=${branch}`,
            env,
        );
        const latestPacks = JSON.parse(new TextDecoder().decode(
            Uint8Array.from(atob(latestPacksResponse.content.replace(/\n/g, '')), (character) => character.charCodeAt(0)),
        ));
        if (JSON.stringify(latestPacks) !== JSON.stringify(expectedPacks)) {
            const error = new Error('The pack data changed while it was being edited.');
            error.status = 422;
            throw error;
        }
    }
    if (expectedPlayerProfiles) {
        const latestProfilesResponse = await githubRequest(
            `${api}/contents/data/_players.json?ref=${branch}`,
            env,
        );
        const latestProfiles = JSON.parse(new TextDecoder().decode(
            Uint8Array.from(atob(latestProfilesResponse.content.replace(/\n/g, '')), (character) => character.charCodeAt(0)),
        ));
        if (JSON.stringify(latestProfiles) !== JSON.stringify(expectedPlayerProfiles)) {
            const error = new Error('Player profiles changed while being edited.');
            error.status = 422;
            throw error;
        }
    }
    if (expectedFiles) {
        for (const [path, expectedFile] of Object.entries(expectedFiles)) {
            const latestFileResponse = await githubRequest(`${api}/contents/${path}?ref=${branch}`, env);
            const latestFile = decodeGithubJson(latestFileResponse.content);
            if (JSON.stringify(latestFile) !== JSON.stringify(expectedFile)) {
                const error = new Error(`${path} changed while the record was being reviewed.`);
                error.status = 422;
                throw error;
            }
        }
    }
    const fileEntries = await Promise.all(files.map(async ({ path, content, encoding }) => {
        const entry = { path, mode: '100644', type: 'blob' };
        if (encoding === 'base64') {
            const blob = await githubRequest(`${api}/git/blobs`, env, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ content, encoding }),
            });
            return { ...entry, sha: blob.sha };
        }
        return { ...entry, content };
    }));
    const treeEntries = [
        ...fileEntries,
        ...deletePaths.map((path) => ({
            path,
            mode: '100644',
            type: 'blob',
            sha: null,
        })),
    ];
    const tree = await githubRequest(`${api}/git/trees`, env, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
            base_tree: currentTree.tree.sha,
            tree: treeEntries,
        }),
    });
    const commitMessage = deletePaths.length &&
        /^assets\/player-(logos|banners)\//.test(deletePaths[0])
        ? 'Update ESIList player profile'
        : deletePaths.length
            ? deletePaths[0].startsWith('data/runs/')
                ? 'Remove ESIList verification'
                : 'Remove ESIList level'
            : files.some(({ path }) => path === 'data/runs/_runs.json')
                ? 'Update ESIList verification runs'
                : files.some(({ path }) => path === 'data/_list.json')
                    ? 'Update ESIList levels'
                    : `Update ${files[0].path}`;
    const commit = await githubRequest(`${api}/git/commits`, env, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
            message: commitMessage,
            tree: tree.sha,
            parents: [currentCommit],
        }),
    });
    await githubRequest(`${api}/git/refs/heads/${branch}`, env, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sha: commit.sha, force: false }),
    });
    return commit.sha;
}

export default {
    async fetch(request, env) {
        const corsHeaders = getCorsHeaders(request, env);
        if (!corsHeaders) return jsonResponse({ error: 'Origin is not allowed.' }, 403, {});
        if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: corsHeaders });

        const url = new URL(request.url);
        if (url.pathname === '/api/daily-challenges' && request.method === 'GET') {
            try {
                const result = await env.ACCOUNT_DB.prepare(
                    `SELECT player_name AS playerName, COUNT(*) AS count
                     FROM daily_challenge_completions
                     GROUP BY player_name COLLATE NOCASE`,
                ).all();
                return jsonResponse({
                    completions: (result.results || []).map(({ playerName, count }) => ({
                        playerName,
                        count: Number(count),
                    })),
                }, 200, corsHeaders);
            } catch (error) {
                console.error('Failed to load daily challenge completions.', error);
                return jsonResponse({ error: 'Daily challenge data could not be loaded.' }, 503, corsHeaders);
            }
        }
        if (url.pathname === '/api/login' && request.method === 'POST') {
            if (!env.ADMIN_USERNAME || !env.ADMIN_PASSWORD || !env.SESSION_SECRET ||
                env.SESSION_SECRET.length < 32) {
                return jsonResponse({ error: 'The admin credentials are not configured correctly.' }, 500, corsHeaders);
            }
            if (!env.LOGIN_LIMITER) {
                return jsonResponse({ error: 'The login rate limiter is not configured.' }, 500, corsHeaders);
            }
            const ipAddress = request.headers.get('CF-Connecting-IP') || 'unknown';
            const rateLimit = await env.LOGIN_LIMITER.limit({ key: ipAddress });
            if (!rateLimit.success) {
                return jsonResponse({ error: 'Too many login attempts. Try again in a minute.' }, 429, corsHeaders);
            }
            if (Number(request.headers.get('Content-Length') || 0) > 4_000) {
                return jsonResponse({ error: 'Request exceeds the 4 KB limit.' }, 413, corsHeaders);
            }
            let credentials;
            try {
                credentials = await request.json();
            } catch {
                return jsonResponse({ error: 'Invalid request body.' }, 400, corsHeaders);
            }
            const validUser = constantTimeEqual(String(credentials.username || ''), env.ADMIN_USERNAME);
            const validPassword = constantTimeEqual(String(credentials.password || ''), env.ADMIN_PASSWORD);
            if (!validUser || !validPassword) {
                return jsonResponse({ error: 'Invalid credentials' }, 401, corsHeaders);
            }
            return jsonResponse({ token: await createSession(env, { role: 'admin' }) }, 200, corsHeaders);
        }

        const session = await readSession(request, env);
        const accountResponse = await handleAccountRoute(request, url, env, corsHeaders, session);
        if (accountResponse) return accountResponse;

        if (url.pathname === '/api/account/record-submissions' && request.method === 'POST') {
            if (session?.role !== 'user') {
                return jsonResponse({ error: 'Account access required.' }, 401, corsHeaders);
            }
            let account;
            try {
                account = await getAuthenticatedAccount(session, env);
            } catch (error) {
                return jsonResponse({ error: error.message }, 503, corsHeaders);
            }
            if (!account) return jsonResponse({ error: 'Your account session has expired.' }, 401, corsHeaders);

            if (Number(request.headers.get('Content-Length') || 0) > 4_000) {
                return jsonResponse({ error: 'Request exceeds the 4 KB limit.' }, 413, corsHeaders);
            }
            let body;
            try {
                const rawBody = await request.text();
                if (textEncoder.encode(rawBody).length > 4_000) {
                    return jsonResponse({ error: 'Request exceeds the 4 KB limit.' }, 413, corsHeaders);
                }
                body = JSON.parse(rawBody);
            } catch {
                return jsonResponse({ error: 'Invalid request body.' }, 400, corsHeaders);
            }
            if (!body || Array.isArray(body) || typeof body !== 'object' ||
                typeof body.levelPath !== 'string' ||
                !/^[A-Za-z0-9][A-Za-z0-9 _'-]{0,99}$/.test(body.levelPath) ||
                typeof body.date !== 'string' || !isValidRecordDate(body.date) ||
                typeof body.percent !== 'number' || !Number.isFinite(body.percent) ||
                body.percent < 0 || body.percent > 100 ||
                (body.link !== undefined && typeof body.link !== 'string') ||
                !isValidRecordLink(body.link?.trim() || 'No video') ||
                (body.hz !== undefined && body.hz !== null && body.hz !== '' &&
                    (!Number.isSafeInteger(body.hz) || body.hz < 1 || body.hz > 1000)) ||
                (body.phrase !== undefined &&
                    (typeof body.phrase !== 'string' || body.phrase.trim().length > 100)) ||
                (body.mobile !== undefined && typeof body.mobile !== 'boolean')) {
                return jsonResponse({ error: 'The record details are invalid.' }, 400, corsHeaders);
            }

            try {
                const link = await env.ACCOUNT_DB.prepare(
                    'SELECT player_name FROM player_links WHERE account_id = ? AND status = ?',
                ).bind(account.id, 'approved').first();
                if (!link) return jsonResponse({ error: 'Your player link has not been approved.' }, 403, corsHeaders);

                if (!env.GITHUB_TOKEN) throw new Error('The records service is missing its GitHub token.');
                const [owner, repository] = (env.GITHUB_REPOSITORY || '').split('/');
                if (!owner || !repository || !env.GITHUB_BRANCH) {
                    throw new Error('The GitHub repository is not configured.');
                }
                const api = `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repository)}`;
                const branch = encodeURIComponent(env.GITHUB_BRANCH);
                const listResponse = await githubRequest(`${api}/contents/data/_list.json?ref=${branch}`, env);
                const levelNames = decodeGithubJson(listResponse.content);
                if (!Array.isArray(levelNames) || !levelNames.includes(body.levelPath)) {
                    return jsonResponse({ error: 'Records can only be submitted for existing levels.' }, 400, corsHeaders);
                }
                const levelResponse = await githubRequest(
                    `${api}/contents/data/${encodeURIComponent(body.levelPath)}.json?ref=${branch}`,
                    env,
                );
                const level = decodeGithubJson(levelResponse.content);
                if (!level || typeof level.name !== 'string' || !Array.isArray(level.records)) {
                    throw new Error('The selected level data is invalid.');
                }

                const pending = await env.ACCOUNT_DB.prepare(
                    `SELECT COUNT(*) AS count FROM record_submissions
                     WHERE account_id = ? AND status IN (?, ?)`,
                ).bind(account.id, 'pending', 'processing').first();
                if (Number(pending?.count || 0) >= 10) {
                    return jsonResponse({ error: 'You already have 10 records awaiting review.' }, 409, corsHeaders);
                }

                const record = {
                    date: body.date,
                    link: body.link?.trim() || 'No video',
                    percent: body.percent,
                };
                if (body.hz !== undefined && body.hz !== null && body.hz !== '') record.hz = body.hz;
                if (body.phrase?.trim()) record.phrase = body.phrase.trim();
                if (body.mobile) record.mobile = true;
                if (level.records.some((existing) => recordMatches(existing, link.player_name, record))) {
                    return jsonResponse({ error: 'This record is already on the level.' }, 409, corsHeaders);
                }
                const duplicate = await env.ACCOUNT_DB.prepare(
                    `SELECT id FROM record_submissions
                     WHERE account_id = ? AND level_path = ? AND record_json = ? AND status IN (?, ?)`,
                ).bind(account.id, body.levelPath, JSON.stringify(record), 'pending', 'processing').first();
                if (duplicate) {
                    return jsonResponse({ error: 'This record is already awaiting review.' }, 409, corsHeaders);
                }

                const id = crypto.randomUUID();
                const createdAt = new Date().toISOString();
                try {
                    await env.ACCOUNT_DB.prepare(
                        `INSERT INTO record_submissions
                            (id, account_id, player_name, level_path, record_json, status, created_at, reviewed_at)
                         VALUES (?, ?, ?, ?, ?, ?, ?, NULL)`,
                    ).bind(
                        id,
                        account.id,
                        link.player_name,
                        body.levelPath,
                        JSON.stringify(record),
                        'pending',
                        createdAt,
                    ).run();
                } catch (error) {
                    if (/unique|constraint/i.test(error.message)) {
                        return jsonResponse({ error: 'This record is already awaiting review.' }, 409, corsHeaders);
                    }
                    throw error;
                }
                return jsonResponse({
                    submission: {
                        id,
                        playerName: link.player_name,
                        levelPath: body.levelPath,
                        record,
                        status: 'pending',
                        createdAt,
                    },
                }, 201, corsHeaders);
            } catch (error) {
                return jsonResponse({ error: error.message }, error.status ? 502 : 400, corsHeaders);
            }
        }

        const recordSubmissionMatch = /^\/api\/admin\/record-submissions\/([0-9a-f-]{36})$/.exec(url.pathname);
        if (recordSubmissionMatch && request.method === 'POST') {
            if (session?.role !== 'admin') {
                return jsonResponse({ error: 'Admin access required.' }, 403, corsHeaders);
            }
            let body;
            try {
                body = await request.json();
            } catch {
                return jsonResponse({ error: 'Invalid request body.' }, 400, corsHeaders);
            }
            if (!body || Array.isArray(body) || typeof body !== 'object' ||
                !['approve', 'reject'].includes(body.action)) {
                return jsonResponse({ error: 'Choose approve or reject.' }, 400, corsHeaders);
            }

            const db = env.ACCOUNT_DB;
            const submissionId = recordSubmissionMatch[1];
            const now = new Date().toISOString();
            if (body.action === 'reject') {
                const rejected = await db.prepare(
                    `UPDATE record_submissions SET status = ?, reviewed_at = ?
                     WHERE id = ? AND status = ?`,
                ).bind('rejected', now, submissionId, 'pending').run();
                if (rejected.meta?.changes !== 1) {
                    return jsonResponse({ error: 'This submission is no longer awaiting review.' }, 409, corsHeaders);
                }
                return jsonResponse({ status: 'rejected' }, 200, corsHeaders);
            }

            const retryBefore = new Date(Date.now() - 5 * 60 * 1000).toISOString();
            const claimed = await db.prepare(
                `UPDATE record_submissions SET status = ?, reviewed_at = ?
                 WHERE id = ? AND (status = ? OR (status = ? AND reviewed_at < ?))`,
            ).bind('processing', now, submissionId, 'pending', 'processing', retryBefore).run();
            if (claimed.meta?.changes !== 1) {
                return jsonResponse({ error: 'This submission is already being reviewed or is no longer pending.' }, 409, corsHeaders);
            }

            try {
                const submission = await db.prepare(
                    `SELECT id, player_name AS playerName, level_path AS levelPath, record_json AS recordJson
                     FROM record_submissions WHERE id = ?`,
                ).bind(submissionId).first();
                if (!submission) return jsonResponse({ error: 'Record submission not found.' }, 404, corsHeaders);

                const record = JSON.parse(submission.recordJson);
                if (!env.GITHUB_TOKEN) throw new Error('The records service is missing its GitHub token.');
                const [owner, repository] = (env.GITHUB_REPOSITORY || '').split('/');
                if (!owner || !repository || !env.GITHUB_BRANCH) {
                    throw new Error('The GitHub repository is not configured.');
                }
                const api = `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repository)}`;
                const branch = encodeURIComponent(env.GITHUB_BRANCH);
                const listResponse = await githubRequest(`${api}/contents/data/_list.json?ref=${branch}`, env);
                const levelNames = decodeGithubJson(listResponse.content);
                if (!Array.isArray(levelNames) || !levelNames.includes(submission.levelPath)) {
                    throw new Error('The level no longer exists in the list.');
                }
                const path = `data/${submission.levelPath}.json`;
                const levelResponse = await githubRequest(`${api}/contents/${path}?ref=${branch}`, env);
                const level = decodeGithubJson(levelResponse.content);
                if (!level || typeof level.name !== 'string' || !Array.isArray(level.records)) {
                    throw new Error('The selected level data is invalid.');
                }

                const approvedRecord = { user: submission.playerName, ...record };
                if (!level.records.some((existing) =>
                    recordMatches(existing, submission.playerName, record),
                )) {
                    const updatedLevel = { ...level, records: [...level.records, approvedRecord] };
                    const file = parseAllowedFile({ path, content: JSON.stringify(updatedLevel, null, 4) });
                    await saveFiles(
                        [file],
                        [],
                        {},
                        null,
                        null,
                        null,
                        env,
                        null,
                        { 'data/_list.json': levelNames, [path]: level },
                    );
                }

                await db.prepare(
                    `UPDATE record_submissions SET status = ?, reviewed_at = ?
                     WHERE id = ? AND status = ?`,
                ).bind('approved', new Date().toISOString(), submissionId, 'processing').run();
                return jsonResponse({ status: 'approved' }, 200, corsHeaders);
            } catch (error) {
                await db.prepare(
                    `UPDATE record_submissions SET status = ?, reviewed_at = NULL
                     WHERE id = ? AND status = ?`,
                ).bind('pending', submissionId, 'processing').run();
                const status = error.status === 422 ? 409 : error.status ? 502 : 400;
                return jsonResponse({
                    error: status === 409
                        ? 'The level changed while the record was being reviewed. Reload and retry.'
                        : error.message,
                }, status, corsHeaders);
            }
        }

        if (url.pathname === '/api/account/profile' && request.method === 'POST') {
            if (session?.role !== 'user') {
                return jsonResponse({ error: 'Account access required.' }, 401, corsHeaders);
            }
            let account;
            try {
                account = await getAuthenticatedAccount(session, env);
            } catch (error) {
                return jsonResponse({ error: error.message }, 503, corsHeaders);
            }
            if (!account) return jsonResponse({ error: 'Your account session has expired.' }, 401, corsHeaders);

            let rawBody;
            try {
                rawBody = await request.text();
            } catch {
                return jsonResponse({ error: 'Invalid request body.' }, 400, corsHeaders);
            }
            if (textEncoder.encode(rawBody).length > 2_000_000) {
                return jsonResponse({ error: 'Request exceeds the 2 MB limit.' }, 413, corsHeaders);
            }
            let body;
            try {
                body = JSON.parse(rawBody);
            } catch {
                return jsonResponse({ error: 'Invalid request body.' }, 400, corsHeaders);
            }
            if (!body || Array.isArray(body) || typeof body !== 'object' ||
                !body.profile || Array.isArray(body.profile) || typeof body.profile !== 'object') {
                return jsonResponse({ error: 'A valid profile is required.' }, 400, corsHeaders);
            }

            try {
                const link = await env.ACCOUNT_DB.prepare(
                    'SELECT player_name FROM player_links WHERE account_id = ? AND status = ?',
                ).bind(account.id, 'approved').first();
                if (!link) return jsonResponse({ error: 'Your player link has not been approved.' }, 403, corsHeaders);
                const playerName = link.player_name;
                if (body.profile.user !== undefined &&
                    String(body.profile.user).toLocaleLowerCase() !== playerName.toLocaleLowerCase()) {
                    return jsonResponse({ error: 'You can only edit your approved player profile.' }, 403, corsHeaders);
                }
                const profileKeys = new Set([
                    'user', 'color', 'logo', 'banner', 'title', 'bio', 'theme', 'links',
                    'sections', 'hiddenSections', 'featuredAchievements', 'featuredLevels',
                ]);
                if (Object.keys(body.profile).some((key) => !profileKeys.has(key)) ||
                    (body.removeLogo !== undefined && typeof body.removeLogo !== 'boolean') ||
                    (body.removeBanner !== undefined && typeof body.removeBanner !== 'boolean') ||
                    (body.removeLogo && body.logoUpload) || (body.removeBanner && body.bannerUpload)) {
                    return jsonResponse({ error: 'The profile update contains unsupported fields.' }, 400, corsHeaders);
                }
                if (!env.GITHUB_TOKEN) throw new Error('The records service is missing its GitHub token.');
                const [owner, repository] = (env.GITHUB_REPOSITORY || '').split('/');
                if (!owner || !repository || !env.GITHUB_BRANCH) {
                    throw new Error('The GitHub repository is not configured.');
                }
                const api = `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repository)}`;
                const branch = encodeURIComponent(env.GITHUB_BRANCH);
                const currentResponse = await githubRequest(
                    `${api}/contents/data/_players.json?ref=${branch}`,
                    env,
                );
                const currentProfiles = JSON.parse(new TextDecoder().decode(
                    Uint8Array.from(atob(currentResponse.content.replace(/\n/g, '')), (character) => character.charCodeAt(0)),
                ));
                if (!Array.isArray(currentProfiles.players)) {
                    throw new Error('The player profile file is invalid.');
                }
                parseAllowedFile({
                    path: 'data/_players.json',
                    content: JSON.stringify(currentProfiles),
                });
                const currentProfile = currentProfiles.players.find((item) =>
                    item.user.toLocaleLowerCase() === playerName.toLocaleLowerCase(),
                );
                const profile = { ...body.profile, user: playerName };
                delete profile.logo;
                delete profile.banner;
                const files = [];
                const deletePaths = [];
                const createImage = (upload, kind) => {
                    if (!upload) return null;
                    if (Array.isArray(upload) || typeof upload !== 'object' ||
                        !['png', 'jpg', 'webp'].includes(upload.extension) ||
                        typeof upload.content !== 'string') {
                        throw new Error('Profile images must be PNG, JPEG, or WebP.');
                    }
                    const slug = playerName.toLocaleLowerCase()
                        .replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60) || 'player';
                    const path = `assets/player-${kind}/${slug}-${crypto.randomUUID().slice(0, 12)}.${upload.extension}`;
                    const file = parseAllowedFile({ path, content: upload.content, encoding: 'base64' });
                    files.push(file);
                    return `/${path}`;
                };
                const logo = createImage(body.logoUpload, 'logos');
                const banner = createImage(body.bannerUpload, 'banners');
                if (logo) profile.logo = logo;
                else if (body.removeLogo) {
                    if (currentProfile?.logo) deletePaths.push(currentProfile.logo.replace(/^\//, ''));
                } else if (currentProfile?.logo) profile.logo = currentProfile.logo;
                if (banner) profile.banner = banner;
                else if (body.removeBanner) {
                    if (currentProfile?.banner) deletePaths.push(currentProfile.banner.replace(/^\//, ''));
                } else if (currentProfile?.banner) profile.banner = currentProfile.banner;
                if ((logo || body.removeLogo) && currentProfile?.logo && currentProfile.logo !== profile.logo) {
                    const oldPath = currentProfile.logo.replace(/^\//, '');
                    if (!deletePaths.includes(oldPath)) deletePaths.push(oldPath);
                }
                if ((banner || body.removeBanner) && currentProfile?.banner && currentProfile.banner !== profile.banner) {
                    const oldPath = currentProfile.banner.replace(/^\//, '');
                    if (!deletePaths.includes(oldPath)) deletePaths.push(oldPath);
                }
                const players = currentProfiles.players
                    .filter((item) => item.user.toLocaleLowerCase() !== playerName.toLocaleLowerCase())
                    .concat(profile)
                    .sort((left, right) => left.user.localeCompare(right.user));
                files.unshift({
                    path: 'data/_players.json',
                    content: JSON.stringify({ players }, null, 4),
                });
                parseAllowedFile(files[0]);
                const commit = await saveFiles(
                    files,
                    deletePaths,
                    {},
                    null,
                    null,
                    null,
                    env,
                    currentProfiles,
                );
                return jsonResponse({ commit, profile }, 200, corsHeaders);
            } catch (error) {
                const status = error.status === 422 ? 409 : error.status ? 502 : 400;
                return jsonResponse({
                    error: status === 409
                        ? 'Player profiles changed at the same time. Reload and try again.'
                        : error.message,
                }, status, corsHeaders);
            }
        }

        if (url.pathname === '/api/leaderboard-snapshots' && request.method === 'POST') {
            if (session?.role !== 'admin') {
                return jsonResponse({ error: 'Admin access required.' }, 403, corsHeaders);
            }
            try {
                if (!env.GITHUB_TOKEN) throw new Error('The records service is missing its GitHub token.');
                const [owner, repository] = (env.GITHUB_REPOSITORY || '').split('/');
                if (!owner || !repository) throw new Error('The GitHub repository is not configured.');

                await githubRequest(
                    `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repository)}/dispatches`,
                    env,
                    {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({ event_type: 'update-leaderboard-snapshots' }),
                    },
                );
                return jsonResponse({ message: 'Snapshot update queued.' }, 202, corsHeaders);
            } catch (error) {
                return jsonResponse({ error: error.message }, error.status ? 502 : 500, corsHeaders);
            }
        }

        if (url.pathname === '/api/files' && request.method === 'POST') {
            if (session?.role !== 'admin') {
                return jsonResponse({ error: 'Admin access required.' }, 403, corsHeaders);
            }
            let rawBody;
            let body;
            try {
                rawBody = await request.text();
            } catch {
                return jsonResponse({ error: 'Invalid request body.' }, 400, corsHeaders);
            }
            if (textEncoder.encode(rawBody).length > 8_000_000) {
                return jsonResponse({ error: 'Request exceeds the 8 MB limit.' }, 413, corsHeaders);
            }
            try {
                body = JSON.parse(rawBody);
            } catch {
                return jsonResponse({ error: 'Invalid request body.' }, 400, corsHeaders);
            }
            if (!body || typeof body !== 'object' || Array.isArray(body)) {
                return jsonResponse({ error: 'Invalid request body.' }, 400, corsHeaders);
            }
            const deletePaths = body.deletePaths || [];
            if (!Array.isArray(body.files) || body.files.length < 1 || body.files.length > 301 ||
                !Array.isArray(deletePaths) || deletePaths.length > 2) {
                return jsonResponse({ error: 'Send up to 301 files and at most two deletions.' }, 400, corsHeaders);
            }
            if (!deletePaths.every((path) =>
                typeof path === 'string' &&
                (/^assets\/player-(logos|banners)\/[a-z0-9][a-z0-9-]{0,99}\.(png|jpg|webp)$/.test(path) ||
                    /^data\/[A-Za-z0-9][A-Za-z0-9 _'-]{0,99}\.json$/.test(path) ||
                    /^data\/runs\/[A-Za-z0-9][A-Za-z0-9 _'-]{0,99}\.json$/.test(path)),
            )) {
                return jsonResponse({ error: 'Only level, verification, or player logo files can be deleted.' }, 400, corsHeaders);
            }
            if (body.expectedIndexes !== undefined &&
                (!body.expectedIndexes || typeof body.expectedIndexes !== 'object' ||
                    Array.isArray(body.expectedIndexes))) {
                return jsonResponse({ error: 'The expected index is invalid.' }, 400, corsHeaders);
            }
            const expectedIndexes = { ...(body.expectedIndexes || {}) };
            if (body.expectedList !== undefined) expectedIndexes['data/_list.json'] = body.expectedList;
            if (body.expectedRuns !== undefined) expectedIndexes['data/runs/_runs.json'] = body.expectedRuns;
            const validIndexPaths = new Set(['data/_list.json', 'data/runs/_runs.json']);
            if (Object.entries(expectedIndexes).some(([path, names]) =>
                    !validIndexPaths.has(path) || !Array.isArray(names) ||
                    names.length > 300 ||
                    !names.every((name) =>
                        typeof name === 'string' && /^[A-Za-z0-9][A-Za-z0-9 _'-]{0,99}$/.test(name),
                    ) ||
                    new Set(names).size !== names.length,
                )) {
                return jsonResponse({ error: 'The expected index is invalid.' }, 400, corsHeaders);
            }
            const expectedChangelog = body.expectedChangelog;
            if (expectedChangelog !== undefined && (!Array.isArray(expectedChangelog) ||
                expectedChangelog.length > 200 ||
                !expectedChangelog.every((entry) => entry && typeof entry === 'object' &&
                    !Array.isArray(entry) && typeof entry.date === 'string' &&
                    isValidChangelogDate(entry.date) &&
                    typeof entry.message === 'string' && entry.message.trim().length > 0 &&
                    entry.message.length <= 4_000 &&
                    (entry.featured === undefined || typeof entry.featured === 'boolean')))) {
                return jsonResponse({ error: 'The expected changelog is invalid.' }, 400, corsHeaders);
            }
            const expectedAchievements = body.expectedAchievements;
            if (expectedAchievements !== undefined && !isValidAchievementData(expectedAchievements)) {
                return jsonResponse({ error: 'The expected achievement data is invalid.' }, 400, corsHeaders);
            }
            const expectedPacks = body.expectedPacks;
            if (expectedPacks !== undefined && !validatePackData(expectedPacks)) {
                return jsonResponse({ error: 'The expected pack data is invalid.' }, 400, corsHeaders);
            }
            if (expectedChangelog && !body.files.some((file) => file.path === 'data/_changelog.json')) {
                return jsonResponse({ error: 'An expected changelog requires an updated changelog file.' }, 400, corsHeaders);
            }
            if (expectedAchievements && !body.files.some((file) => file.path === 'data/_achievements.json')) {
                return jsonResponse({ error: 'Expected achievement data requires an updated achievement file.' }, 400, corsHeaders);
            }
            if (expectedPacks && !body.files.some((file) => file.path === 'data/_packs.json')) {
                return jsonResponse({ error: 'Expected pack data requires an updated pack file.' }, 400, corsHeaders);
            }

            try {
                const files = body.files.map(parseAllowedFile);
                const paths = [...files.map(({ path }) => path), ...deletePaths];
                if (new Set(paths).size !== paths.length) {
                    return jsonResponse({ error: 'A file can only be included once.' }, 400, corsHeaders);
                }
                if (deletePaths.length) {
                    for (const path of deletePaths) {
                        if (/^assets\/player-(logos|banners)\//.test(path)) continue;
                        const runs = path.startsWith('data/runs/');
                        const indexPath = runs ? 'data/runs/_runs.json' : 'data/_list.json';
                        const indexFile = files.find((file) => file.path === indexPath);
                        const expectedIndex = expectedIndexes[indexPath];
                        if (!indexFile || !expectedIndex) {
                            return jsonResponse({ error: 'Deleting an entry requires its expected index and an updated index file.' }, 400, corsHeaders);
                        }
                        const name = path.slice(runs ? 'data/runs/'.length : 'data/'.length, -'.json'.length);
                        const submittedIndex = JSON.parse(indexFile.content);
                        if (!expectedIndex.includes(name) || submittedIndex.includes(name)) {
                            return jsonResponse({ error: 'The deleted entry must be removed from the updated index.' }, 400, corsHeaders);
                        }
                    }
                }
                for (const indexPath of Object.keys(expectedIndexes)) {
                    if (!files.some((file) => file.path === indexPath)) {
                        return jsonResponse({ error: 'An expected index requires an updated index file.' }, 400, corsHeaders);
                    }
                }
                const commit = await saveFiles(files, deletePaths, expectedIndexes, expectedChangelog, expectedAchievements, expectedPacks, env);
                return jsonResponse({ commit }, 200, corsHeaders);
            } catch (error) {
                const status = error.status === 422 ? 409 : error.status ? 502 : 400;
                return jsonResponse({ error: status === 409
                    ? 'The repository changed at the same time. Reload the page and try again.'
                    : error.message }, status, corsHeaders);
            }
        }

        return jsonResponse({ error: 'Not found.' }, 404, corsHeaders);
    },
};
