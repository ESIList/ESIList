export const rouletteModes = ['practice', 'single', 'daily'];

const defaultSettings = {
    useMainList: true,
    useExtendedList: true,
    customRange: false,
    selectedFilter: '',
    minRank: 1,
    maxRank: 150,
};

export function updateRouletteStats(stats, percentage) {
    if (!Number.isInteger(percentage) || percentage < 1 || percentage > 100) {
        throw new RangeError('A roulette result must be between 1 and 100.');
    }

    const updated = {
        ...stats,
        levelsAttempted: stats.levelsAttempted + 1,
        bestPercentage: Math.max(stats.bestPercentage, percentage),
    };
    if (percentage === 100) {
        updated.levelsCompleted++;
        updated.currentStreak++;
        updated.bestStreak = Math.max(updated.bestStreak, updated.currentStreak);
    } else {
        updated.currentStreak = 0;
    }
    return updated;
}

export function recordRouletteAbandonment(stats) {
    return {
        ...stats,
        levelsAttempted: stats.levelsAttempted + 1,
        currentStreak: 0,
    };
}

function seededRandom(seed) {
    let hash = 2166136261;
    for (const character of String(seed)) {
        hash ^= character.charCodeAt(0);
        hash = Math.imul(hash, 16777619);
    }

    let state = hash >>> 0;
    return () => {
        state = (state + 0x6D2B79F5) >>> 0;
        let value = state;
        value = Math.imul(value ^ (value >>> 15), value | 1);
        value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
        return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
    };
}

function shuffleWithRandom(items, random) {
    const shuffled = [...items];
    for (let index = shuffled.length - 1; index > 0; index--) {
        const value = random();
        if (!Number.isFinite(value) || value < 0 || value >= 1) {
            throw new RangeError('The random source must return a number from 0 to less than 1.');
        }
        const target = Math.floor(value * (index + 1));
        [shuffled[index], shuffled[target]] = [shuffled[target], shuffled[index]];
    }
    return shuffled;
}

function normalizeRank(value, fallback) {
    if (value === '') return '';
    const rank = Number(value);
    return Number.isInteger(rank) && rank >= 1 && rank <= 150 ? rank : fallback;
}

export function normalizeRouletteSettings(settings = {}) {
    if (!settings || typeof settings !== 'object') settings = {};
    const minRank = normalizeRank(settings.minRank, defaultSettings.minRank);
    const maxRank = normalizeRank(settings.maxRank, defaultSettings.maxRank);
    if (minRank !== '' && maxRank !== '' && minRank > maxRank) {
        return { ...defaultSettings };
    }

    return {
        useMainList: typeof settings.useMainList === 'boolean'
            ? settings.useMainList
            : defaultSettings.useMainList,
        useExtendedList: typeof settings.useExtendedList === 'boolean'
            ? settings.useExtendedList
            : defaultSettings.useExtendedList,
        customRange: typeof settings.customRange === 'boolean'
            ? settings.customRange
            : defaultSettings.customRange,
        selectedFilter: typeof settings.selectedFilter === 'string'
            ? settings.selectedFilter
            : defaultSettings.selectedFilter,
        minRank,
        maxRank,
    };
}

export function drawRouletteLevels(levels, mode, seed = '', random = Math.random) {
    if (!Array.isArray(levels)) throw new TypeError('Levels must be an array.');
    if (!rouletteModes.includes(mode)) throw new RangeError('Unknown roulette mode.');

    const source = mode === 'daily' ? seededRandom(seed) : random;
    const limit = mode === 'single' ? 1 : mode === 'daily' ? 5 : 100;
    return shuffleWithRandom(levels, source).slice(0, limit);
}

export function drawRouletteTarget(random = Math.random) {
    const value = random();
    if (!Number.isFinite(value) || value < 0 || value >= 1) {
        throw new RangeError('The random source must return a number from 0 to less than 1.');
    }
    return Math.floor(value * 100) + 1;
}

export function drawRouletteTargets(levels, seed) {
    if (!Array.isArray(levels)) throw new TypeError('Levels must be an array.');
    const random = seededRandom(`${seed}|targets`);
    return levels.map(() => drawRouletteTarget(random));
}

export function hasCompletedDailyChallenge(targets, progression, levelCount) {
    return Array.isArray(targets) && targets.length === levelCount && levelCount > 0 &&
        Array.isArray(progression) && progression.length === levelCount &&
        progression.every((percentage, index) => percentage >= targets[index]);
}

function isValidChallengeDate(value) {
    if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
    const date = new Date(`${value}T00:00:00.000Z`);
    return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function normalizeProgression(progression, levelCount, mode, target) {
    if (!Array.isArray(progression) || progression.length > levelCount) return null;
    let previous = 0;
    for (const value of progression) {
        if (
            !Number.isInteger(value) ||
            value < 1 ||
            value > 100 ||
            (mode === 'practice' && value <= previous) ||
            (mode === 'single' && target !== null && value < target)
        ) {
            return null;
        }
        previous = value;
    }
    return [...progression];
}

function normalizeTargets(targets, mode, levelCount) {
    if (targets === undefined && mode === 'daily') return [];
    if (mode !== 'daily') {
        return targets === undefined || targets === null ||
            (Array.isArray(targets) && targets.length === 0)
            ? []
            : null;
    }
    if (!Array.isArray(targets) ||
        (targets.length !== 0 && targets.length !== levelCount) ||
        targets.some((value) => !Number.isInteger(value) || value < 1 || value > 100)) {
        return null;
    }
    return [...targets];
}

export function normalizeRouletteSession(session) {
    if (!session || typeof session !== 'object' || !Array.isArray(session.levels)) return null;
    const mode = session.mode === undefined
        ? 'practice'
        : rouletteModes.includes(session.mode) ? session.mode : null;
    if (!mode || session.levels.length > 100) return null;
    const target = session.target === undefined ? null : session.target;
    if (
        target !== null &&
        (mode !== 'single' || !Number.isInteger(target) || target < 1 || target > 100)
    ) return null;
    const levels = [];
    for (const [index, level] of session.levels.entries()) {
        if (!level || (typeof level.id !== 'string' && typeof level.id !== 'number')) return null;
        const id = String(level.id);
        if (!id || typeof level.name !== 'string' || levels.some((item) => item.id === id)) return null;
        levels.push({
            id,
            rank: Number.isInteger(level.rank) && level.rank > 0 ? level.rank : index + 1,
            name: level.name,
            video: typeof level.video === 'string' ? level.video : '',
        });
    }

    const targets = normalizeTargets(session.targets, mode, levels.length);
    if (!targets) return null;
    const progression = normalizeProgression(session.progression, levels.length, mode, target);
    if (!progression ||
        (mode === 'daily' && targets.length &&
            progression.some((value, index) => value < targets[index]))) return null;
    const challengeDate = session.challengeDate === undefined ? null : session.challengeDate;
    if (challengeDate !== null &&
        (mode !== 'daily' || !isValidChallengeDate(challengeDate))) {
        return null;
    }
    return {
        mode,
        target,
        targets,
        challengeDate,
        settings: normalizeRouletteSettings(session.settings),
        levels,
        progression,
        givenUp: session.givenUp === true,
        showRemaining: session.showRemaining === true,
    };
}

export function createRouletteShareValue(session) {
    const normalized = normalizeRouletteSession(session);
    if (!normalized || normalized.levels.length === 0) {
        throw new TypeError('A valid roulette with at least one level is required.');
    }

    const value = JSON.stringify({
        version: 1,
        mode: normalized.mode,
        target: normalized.target,
        targets: normalized.targets,
        challengeDate: normalized.challengeDate,
        settings: normalized.settings,
        ids: normalized.levels.map((level) => level.id),
        progression: normalized.progression,
        givenUp: normalized.givenUp,
        showRemaining: normalized.showRemaining,
    });
    if (value.length > 16000) throw new RangeError('The share link is too large.');
    return value;
}

export function parseRouletteShareValue(value) {
    if (typeof value !== 'string' || value.length > 16000) return null;
    let payload;
    try {
        payload = JSON.parse(value);
    } catch {
        return null;
    }

    if (
        !payload ||
        payload.version !== 1 ||
        !rouletteModes.includes(payload.mode) ||
        !Array.isArray(payload.ids) ||
        payload.ids.length === 0 ||
        payload.ids.length > 100
    ) {
        return null;
    }

    const ids = payload.ids.map((id) =>
        typeof id === 'string' || typeof id === 'number' ? String(id) : ''
    );
    if (ids.some((id) => !id) || new Set(ids).size !== ids.length) return null;
    const target = payload.target === undefined ? null : payload.target;
    if (
        target !== null &&
        (payload.mode !== 'single' || !Number.isInteger(target) || target < 1 || target > 100)
    ) return null;
    const targets = normalizeTargets(payload.targets, payload.mode, ids.length);
    if (!targets) return null;
    const progression = normalizeProgression(payload.progression, ids.length, payload.mode, target);
    if (!progression ||
        (payload.mode === 'daily' && targets.length &&
            progression.some((value, index) => value < targets[index]))) return null;
    const challengeDate = payload.challengeDate === undefined ? null : payload.challengeDate;
    if (challengeDate !== null &&
        (payload.mode !== 'daily' || !isValidChallengeDate(challengeDate))) {
        return null;
    }

    return {
        mode: payload.mode,
        target,
        targets,
        challengeDate,
        settings: normalizeRouletteSettings(payload.settings),
        ids,
        progression,
        givenUp: payload.givenUp === true,
        showRemaining: payload.showRemaining === true,
    };
}
