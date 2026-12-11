const textEncoder = new TextEncoder();
const passwordIterations = 100_000;
const sessionLifetimeSeconds = 60 * 60;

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

function encodeBase64Url(bytes) {
    let binary = '';
    for (const byte of bytes) binary += String.fromCharCode(byte);
    return btoa(binary).replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_');
}

function decodeBase64Url(value) {
    const base64 = value.replace(/-/g, '+').replace(/_/g, '/');
    return Uint8Array.from(atob(base64.padEnd(Math.ceil(base64.length / 4) * 4, '=')), (character) =>
        character.charCodeAt(0),
    );
}

async function getSigningKey(secret) {
    return crypto.subtle.importKey(
        'raw',
        textEncoder.encode(secret),
        { name: 'HMAC', hash: 'SHA-256' },
        false,
        ['sign', 'verify'],
    );
}

export async function createSession(env, claims) {
    const payload = encodeBase64Url(textEncoder.encode(JSON.stringify({
        ...claims,
        expiresAt: Math.floor(Date.now() / 1000) + sessionLifetimeSeconds,
    })));
    const key = await getSigningKey(env.SESSION_SECRET);
    const signature = new Uint8Array(await crypto.subtle.sign('HMAC', key, textEncoder.encode(payload)));
    return `${payload}.${encodeBase64Url(signature)}`;
}

export async function readSession(request, env) {
    const authorization = request.headers.get('Authorization') || '';
    const token = authorization.startsWith('Bearer ') ? authorization.slice(7) : '';
    const [payload, signature, extra] = token.split('.');
    if (!payload || !signature || extra || !env.SESSION_SECRET || env.SESSION_SECRET.length < 32) return null;

    try {
        const key = await getSigningKey(env.SESSION_SECRET);
        const valid = await crypto.subtle.verify(
            'HMAC',
            key,
            decodeBase64Url(signature),
            textEncoder.encode(payload),
        );
        if (!valid) return null;
        const session = JSON.parse(new TextDecoder().decode(decodeBase64Url(payload)));
        return Number.isInteger(session.expiresAt) && session.expiresAt > Math.floor(Date.now() / 1000)
            ? session
            : null;
    } catch {
        return null;
    }
}

function randomToken() {
    return encodeBase64Url(crypto.getRandomValues(new Uint8Array(32)));
}

async function hashToken(token) {
    const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', textEncoder.encode(token)));
    return [...digest].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

function encodeHex(bytes) {
    return [...bytes].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

function decodeHex(value) {
    return Uint8Array.from(value.match(/.{2}/g) || [], (byte) => Number.parseInt(byte, 16));
}

async function hashPassword(password, salt = crypto.getRandomValues(new Uint8Array(16))) {
    const key = await crypto.subtle.importKey('raw', textEncoder.encode(password), 'PBKDF2', false, ['deriveBits']);
    const digest = new Uint8Array(await crypto.subtle.deriveBits({
        name: 'PBKDF2',
        hash: 'SHA-256',
        salt,
        iterations: passwordIterations,
    }, key, 256));
    return `pbkdf2$${passwordIterations}$${encodeHex(salt)}$${encodeHex(digest)}`;
}

async function verifyPassword(password, storedHash) {
    const [algorithm, iterations, saltHex, digestHex, extra] = storedHash.split('$');
    if (algorithm !== 'pbkdf2' || Number(iterations) !== passwordIterations ||
        !/^[0-9a-f]{32}$/.test(saltHex) || !/^[0-9a-f]{64}$/.test(digestHex) || extra) {
        return false;
    }
    const actual = await hashPassword(password, decodeHex(saltHex));
    return constantTimeEqual(actual, storedHash);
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

function normalizeUsername(value) {
    const username = typeof value === 'string' ? value.trim() : '';
    return /^[a-z0-9_]{3,24}$/i.test(username) ? username.toLowerCase() : '';
}

function isValidPassword(password) {
    return typeof password === 'string' && password.length >= 12 && password.length <= 128;
}

async function readJson(request) {
    const raw = await request.text();
    if (textEncoder.encode(raw).length > 4_000) {
        throw new Error('Request exceeds the 4 KB limit.');
    }
    try {
        return JSON.parse(raw);
    } catch {
        throw new Error('Invalid request body.');
    }
}

async function rateLimitResponse(request, env, corsHeaders) {
    try {
        if (!env.LOGIN_LIMITER) throw new Error('The login rate limiter is not configured.');
        const ipAddress = request.headers.get('CF-Connecting-IP') || 'unknown';
        const result = await env.LOGIN_LIMITER.limit({ key: ipAddress });
        return result.success
            ? null
            : jsonResponse({ error: 'Too many attempts. Try again in a minute.' }, 429, corsHeaders);
    } catch (error) {
        return jsonResponse({ error: error.message }, 500, corsHeaders);
    }
}

function getAccountDatabase(env) {
    if (!env.ACCOUNT_DB) throw new Error('The account database is not configured.');
    return env.ACCOUNT_DB;
}

async function createPasswordResetToken(db, accountId) {
    const token = randomToken();
    const tokenHash = await hashToken(token);
    const expiresAt = new Date(Date.now() + 60 * 60 * 1000).toISOString();
    await db.prepare('DELETE FROM account_tokens WHERE account_id = ? AND purpose = ?')
        .bind(accountId, 'reset').run();
    await db.prepare('INSERT INTO account_tokens (token_hash, account_id, purpose, expires_at) VALUES (?, ?, ?, ?)')
        .bind(tokenHash, accountId, 'reset', expiresAt).run();
    return token;
}

async function requireUser(session, env) {
    if (!session || session.role !== 'user' || typeof session.sub !== 'string') return null;
    const db = getAccountDatabase(env);
    const account = await db.prepare(
        'SELECT id, username, session_version FROM accounts WHERE id = ?',
    ).bind(session.sub).first();
    if (!account || account.session_version !== session.sessionVersion) return null;
    return account;
}

export async function getAuthenticatedAccount(session, env) {
    return requireUser(session, env);
}

function normalizePlayerName(value) {
    return typeof value === 'string' && /^[A-Za-z0-9][A-Za-z0-9 _'-]{0,99}$/.test(value.trim())
        ? value.trim()
        : '';
}

export async function handleAccountRoute(request, url, env, corsHeaders, session) {
    const { pathname } = url;
    const isAccountRoute = pathname.startsWith('/api/account/');
    const isAdminLinkRoute = pathname === '/api/admin/player-links' ||
        pathname.startsWith('/api/admin/player-links/');
    const isAdminRecoveryRoute = pathname === '/api/admin/account-recovery';
    const isAdminRecordSubmissionRoute = pathname === '/api/admin/record-submissions' ||
        pathname.startsWith('/api/admin/record-submissions/');
    const isAdminRoute = isAdminLinkRoute || isAdminRecoveryRoute || isAdminRecordSubmissionRoute;
    if (!isAccountRoute && !isAdminRoute) return null;
    if (isAdminRoute && session?.role !== 'admin') {
        return jsonResponse({ error: 'Admin access required.' }, 403, corsHeaders);
    }
    if (pathname === '/api/account/profile' && request.method === 'POST') return null;
    if (pathname === '/api/account/record-submissions' && request.method === 'POST') return null;
    if (isAdminRecordSubmissionRoute && request.method === 'POST') return null;

    let db;
    try {
        db = getAccountDatabase(env);
    } catch (error) {
        return jsonResponse({ error: error.message }, 503, corsHeaders);
    }

    if (pathname === '/api/account/register' && request.method === 'POST') {
        const rateLimitError = await rateLimitResponse(request, env, corsHeaders);
        if (rateLimitError) return rateLimitError;
        let body;
        try {
            body = await readJson(request);
        } catch (error) {
            return jsonResponse({ error: error.message }, error.message.includes('4 KB') ? 413 : 400, corsHeaders);
        }
        const username = normalizeUsername(body.username);
        if (!username || !isValidPassword(body.password)) {
            return jsonResponse({ error: 'Enter a valid username and a password of at least 12 characters.' }, 400, corsHeaders);
        }
        const registrationMessage = 'If the username was available, the account is ready. You can now sign in.';
        const accountId = crypto.randomUUID();
        try {
            const passwordHash = await hashPassword(body.password);
            await db.prepare(
                'INSERT INTO accounts (id, username, password_hash, created_at) VALUES (?, ?, ?, ?)',
            ).bind(accountId, username, passwordHash, new Date().toISOString()).run();
        } catch (error) {
            if (/unique|constraint/i.test(error.message)) {
                return jsonResponse({ message: registrationMessage }, 202, corsHeaders);
            }
            await db.prepare('DELETE FROM accounts WHERE id = ?').bind(accountId).run();
            return jsonResponse({ error: error.message }, 503, corsHeaders);
        }
        return jsonResponse({ message: registrationMessage }, 202, corsHeaders);
    }

    if (pathname === '/api/account/login' && request.method === 'POST') {
        const rateLimitError = await rateLimitResponse(request, env, corsHeaders);
        if (rateLimitError) return rateLimitError;
        if (!env.SESSION_SECRET || env.SESSION_SECRET.length < 32) {
            return jsonResponse({ error: 'The session signing key is not configured correctly.' }, 500, corsHeaders);
        }
        let body;
        try {
            body = await readJson(request);
        } catch (error) {
            return jsonResponse({ error: error.message }, error.message.includes('4 KB') ? 413 : 400, corsHeaders);
        }
        const username = normalizeUsername(body.username);
        if (!username || typeof body.password !== 'string' || body.password.length > 128) {
            return jsonResponse({ error: 'Invalid username or password.' }, 401, corsHeaders);
        }
        const account = await db.prepare(
            'SELECT id, username, password_hash, session_version FROM accounts WHERE username = ?',
        ).bind(username).first();
        if (!account || !await verifyPassword(body.password, account.password_hash)) {
            return jsonResponse({ error: 'Invalid username or password.' }, 401, corsHeaders);
        }
        const token = await createSession(env, {
            role: 'user',
            sub: account.id,
            sessionVersion: account.session_version,
        });
        return jsonResponse({ token }, 200, corsHeaders);
    }

    if (isAdminRecoveryRoute && request.method === 'POST') {
        const rateLimitError = await rateLimitResponse(request, env, corsHeaders);
        if (rateLimitError) return rateLimitError;
        let body;
        try {
            body = await readJson(request);
        } catch (error) {
            return jsonResponse({ error: error.message }, 400, corsHeaders);
        }
        const username = normalizeUsername(body.username);
        if (!username) return jsonResponse({ error: 'Enter a valid username.' }, 400, corsHeaders);
        let resetLink;
        try {
            resetLink = new URL('/', env.ADMIN_ALLOWED_ORIGIN);
        } catch {
            return jsonResponse({ error: 'The website origin is not configured.' }, 503, corsHeaders);
        }
        const account = await db.prepare('SELECT id FROM accounts WHERE username = ?').bind(username).first();
        if (!account) return jsonResponse({ error: 'No account exists for this username.' }, 404, corsHeaders);
        const token = await createPasswordResetToken(db, account.id);
        resetLink.searchParams.set('reset', token);
        return jsonResponse({ link: resetLink.href }, 200, corsHeaders);
    }

    if (pathname === '/api/account/reset-password' && request.method === 'POST') {
        let body;
        try {
            body = await readJson(request);
        } catch (error) {
            return jsonResponse({ error: error.message }, 400, corsHeaders);
        }
        if (typeof body.token !== 'string' || body.token.length > 100 || !isValidPassword(body.password)) {
            return jsonResponse({ error: 'The reset link is invalid or the password is too short.' }, 400, corsHeaders);
        }
        const tokenHash = await hashToken(body.token);
        const token = await db.prepare(
            'SELECT account_id FROM account_tokens WHERE token_hash = ? AND purpose = ? AND expires_at > ?',
        ).bind(tokenHash, 'reset', new Date().toISOString()).first();
        if (!token) return jsonResponse({ error: 'The reset link is invalid or expired.' }, 400, corsHeaders);
        const passwordHash = await hashPassword(body.password);
        await db.prepare(
            'UPDATE accounts SET password_hash = ?, session_version = session_version + 1 WHERE id = ?',
        ).bind(passwordHash, token.account_id).run();
        await db.prepare('DELETE FROM account_tokens WHERE account_id = ?').bind(token.account_id).run();
        return jsonResponse({ message: 'Password updated. You can now sign in.' }, 200, corsHeaders);
    }

    if (pathname === '/api/account/me' && request.method === 'GET') {
        const account = await requireUser(session, env);
        if (!account) return jsonResponse({ error: 'Authentication required.' }, 401, corsHeaders);
        const link = await db.prepare(
            'SELECT player_name, status FROM player_links WHERE account_id = ? AND status IN (?, ?) ORDER BY created_at DESC LIMIT 1',
        ).bind(account.id, 'pending', 'approved').first();
        return jsonResponse({
            username: account.username,
            playerName: link?.status === 'approved' ? link.player_name : null,
            linkStatus: link?.status || 'none',
        }, 200, corsHeaders);
    }

    if (pathname === '/api/account/daily-challenges' && request.method === 'POST') {
        const account = await requireUser(session, env);
        if (!account) return jsonResponse({ error: 'Authentication required.' }, 401, corsHeaders);
        let body;
        try {
            body = await readJson(request);
        } catch (error) {
            return jsonResponse({ error: error.message }, error.message.includes('4 KB') ? 413 : 400, corsHeaders);
        }
        const challengeDate = body?.date;
        const today = new Date();
        const todayString = today.toISOString().slice(0, 10);
        const yesterday = new Date(today.getTime() - 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
        if (typeof challengeDate !== 'string' ||
            !/^\d{4}-\d{2}-\d{2}$/.test(challengeDate) ||
            ![todayString, yesterday].includes(challengeDate)) {
            return jsonResponse({ error: 'The daily challenge date is invalid or expired.' }, 400, corsHeaders);
        }
        const link = await db.prepare(
            'SELECT player_name FROM player_links WHERE account_id = ? AND status = ?',
        ).bind(account.id, 'approved').first();
        if (!link) return jsonResponse({ error: 'Your player link has not been approved.' }, 403, corsHeaders);
        const completedAt = new Date().toISOString();
        const inserted = await db.prepare(
            `INSERT OR IGNORE INTO daily_challenge_completions
                (account_id, player_name, challenge_date, completed_at)
             VALUES (?, ?, ?, ?)`,
        ).bind(account.id, link.player_name, challengeDate, completedAt).run();
        const count = await db.prepare(
            `SELECT COUNT(*) AS count FROM daily_challenge_completions
             WHERE player_name = ? COLLATE NOCASE`,
        ).bind(link.player_name).first();
        return jsonResponse({
            recorded: inserted.meta?.changes === 1,
            count: Number(count?.count || 0),
        }, 200, corsHeaders);
    }

    if (pathname === '/api/account/record-submissions' && request.method === 'GET') {
        const account = await requireUser(session, env);
        if (!account) return jsonResponse({ error: 'Authentication required.' }, 401, corsHeaders);
        const link = await db.prepare(
            'SELECT player_name FROM player_links WHERE account_id = ? AND status = ?',
        ).bind(account.id, 'approved').first();
        if (!link) return jsonResponse({ error: 'Your player link has not been approved.' }, 403, corsHeaders);
        const result = await db.prepare(
            `SELECT id, player_name AS playerName, level_path AS levelPath, record_json AS recordJson,
                status, created_at AS createdAt, reviewed_at AS reviewedAt
             FROM record_submissions WHERE account_id = ? ORDER BY created_at DESC LIMIT 50`,
        ).bind(account.id).all();
        return jsonResponse({
            submissions: (result.results || []).map((submission) => ({
                id: submission.id,
                playerName: submission.playerName,
                levelPath: submission.levelPath,
                record: JSON.parse(submission.recordJson),
                status: submission.status,
                createdAt: submission.createdAt,
                reviewedAt: submission.reviewedAt,
            })),
        }, 200, corsHeaders);
    }

    if (pathname === '/api/account/player-link' && request.method === 'POST') {
        const account = await requireUser(session, env);
        if (!account) return jsonResponse({ error: 'Authentication required.' }, 401, corsHeaders);
        let body;
        try {
            body = await readJson(request);
        } catch (error) {
            return jsonResponse({ error: error.message }, 400, corsHeaders);
        }
        const playerName = normalizePlayerName(body.playerName);
        if (!playerName) return jsonResponse({ error: 'Select a valid leaderboard player.' }, 400, corsHeaders);
        const existing = await db.prepare(
            'SELECT id FROM player_links WHERE account_id = ? AND status IN (?, ?)',
        ).bind(account.id, 'pending', 'approved').first();
        if (existing) return jsonResponse({ error: 'An active player-link request already exists.' }, 409, corsHeaders);
        try {
            await db.prepare(
                'INSERT INTO player_links (id, account_id, player_name, player_key, status, created_at) VALUES (?, ?, ?, ?, ?, ?)',
            ).bind(
                crypto.randomUUID(),
                account.id,
                playerName,
                playerName.toLocaleLowerCase(),
                'pending',
                new Date().toISOString(),
            ).run();
        } catch (error) {
            if (/unique|constraint/i.test(error.message)) {
                return jsonResponse({ error: 'This player already has an account or a pending request.' }, 409, corsHeaders);
            }
            return jsonResponse({ error: error.message }, 500, corsHeaders);
        }
        return jsonResponse({ message: 'Your request was sent for admin approval.' }, 201, corsHeaders);
    }

    if (isAdminLinkRoute) {
        if (session?.role !== 'admin') {
            return jsonResponse({ error: 'Admin access required.' }, 403, corsHeaders);
        }
        if (pathname === '/api/admin/player-links' && request.method === 'GET') {
            const result = await db.prepare(
                `SELECT player_links.id, player_links.player_name AS playerName, accounts.username,
                    player_links.created_at AS createdAt
                 FROM player_links JOIN accounts ON accounts.id = player_links.account_id
                 WHERE player_links.status = ? ORDER BY player_links.created_at`,
            ).bind('pending').all();
            return jsonResponse({ requests: result.results || [] }, 200, corsHeaders);
        }
        const match = /^\/api\/admin\/player-links\/([0-9a-f-]{36})$/.exec(pathname);
        if (match && request.method === 'POST') {
            let body;
            try {
                body = await readJson(request);
            } catch (error) {
                return jsonResponse({ error: error.message }, 400, corsHeaders);
            }
            if (!['approve', 'reject'].includes(body.action)) {
                return jsonResponse({ error: 'Choose approve or reject.' }, 400, corsHeaders);
            }
            try {
                const result = await db.prepare(
                    'UPDATE player_links SET status = ? WHERE id = ? AND status = ?',
                ).bind(body.action === 'approve' ? 'approved' : 'rejected', match[1], 'pending').run();
                if (!result.meta?.changes) return jsonResponse({ error: 'This request is no longer pending.' }, 409, corsHeaders);
            } catch (error) {
                if (/unique|constraint/i.test(error.message)) {
                    return jsonResponse({ error: 'This player is already linked to another account.' }, 409, corsHeaders);
                }
                return jsonResponse({ error: error.message }, 500, corsHeaders);
            }
            return jsonResponse({ message: body.action === 'approve' ? 'Player link approved.' : 'Request rejected.' }, 200, corsHeaders);
        }
    }

    if (isAdminRecordSubmissionRoute) {
        if (pathname === '/api/admin/record-submissions' && request.method === 'GET') {
            const result = await db.prepare(
                `SELECT record_submissions.id, record_submissions.player_name AS playerName,
                    record_submissions.level_path AS levelPath, record_submissions.record_json AS recordJson,
                    record_submissions.status, record_submissions.created_at AS createdAt,
                    record_submissions.reviewed_at AS reviewedAt, accounts.username
                 FROM record_submissions JOIN accounts ON accounts.id = record_submissions.account_id
                 WHERE record_submissions.status IN (?, ?) ORDER BY record_submissions.created_at`,
            ).bind('pending', 'processing').all();
            return jsonResponse({
                submissions: (result.results || []).map((submission) => ({
                    id: submission.id,
                    playerName: submission.playerName,
                    levelPath: submission.levelPath,
                    record: JSON.parse(submission.recordJson),
                    status: submission.status,
                    createdAt: submission.createdAt,
                    reviewedAt: submission.reviewedAt,
                    username: submission.username,
                })),
            }, 200, corsHeaders);
        }
    }

    return jsonResponse({ error: 'Not found.' }, 404, corsHeaders);
}
