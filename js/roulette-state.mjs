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

export function drawRouletteTargets(mode, count, seed = '') {
    if (!rouletteModes.includes(mode)) throw new RangeError('Unknown roulette mode.');
    const limit = mode === 'single' ? 1 : mode === 'daily' ? 5 : 100;
    if (!Number.isInteger(count) || count < 0 || count > limit) {
        throw new RangeError(`Target count must be between 0 and ${limit}.`);
    }
    if (mode !== 'daily') return Array(count).fill(null);

    const random = seededRandom(`${seed}|targets`);
    return Array.from({ length: count }, () => Math.floor(random() * 100) + 1);
}

function normalizeProgression(progression, levelCount, mode, targets) {
    if (!Array.isArray(progression) || progression.length > levelCount) return null;
    let previous = 0;
    for (const [index, value] of progression.entries()) {
        if (
            !Number.isInteger(value) ||
            value < 1 ||
            value > 100 ||
            (mode === 'practice' && value <= previous) ||
            (mode === 'daily' && value < targets[index])
        ) {
            return null;
        }
        previous = value;
    }
    return [...progression];
}

function normalizeTargets(targets, levelCount, mode) {
    if (targets === undefined) {
        return Array.from({ length: levelCount }, () => mode === 'daily' ? 1 : null);
    }
    if (!Array.isArray(targets) || targets.length !== levelCount) return null;

    if (mode === 'daily') {
        return targets.every((target) =>
            Number.isInteger(target) && target >= 1 && target <= 100
        ) ? [...targets] : null;
    }
    return targets.every((target) => target === null)
        ? [...targets]
        : null;
}

export function normalizeRouletteSession(session) {
    if (!session || typeof session !== 'object' || !Array.isArray(session.levels)) return null;
    const mode = session.mode === undefined
        ? 'practice'
        : rouletteModes.includes(session.mode) ? session.mode : null;
    const levelLimit = mode === 'single' ? 1 : mode === 'daily' ? 5 : 100;
    if (!mode || session.levels.length > levelLimit) return null;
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

    const targets = normalizeTargets(session.targets, levels.length, mode);
    if (!targets) return null;
    const progression = normalizeProgression(session.progression, levels.length, mode, targets);
    if (!progression) return null;
    return {
        mode,
        settings: normalizeRouletteSettings(session.settings),
        levels,
        progression,
        targets,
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
        settings: normalized.settings,
        ids: normalized.levels.map((level) => level.id),
        progression: normalized.progression,
        targets: normalized.targets,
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
        payload.ids.length > (payload.mode === 'single' ? 1 : payload.mode === 'daily' ? 5 : 100)
    ) {
        return null;
    }

    const ids = payload.ids.map((id) =>
        typeof id === 'string' || typeof id === 'number' ? String(id) : ''
    );
    if (ids.some((id) => !id) || new Set(ids).size !== ids.length) return null;
    const targets = normalizeTargets(payload.targets, ids.length, payload.mode);
    if (!targets) return null;
    const progression = normalizeProgression(payload.progression, ids.length, payload.mode, targets);
    if (!progression) return null;

    return {
        mode: payload.mode,
        settings: normalizeRouletteSettings(payload.settings),
        ids,
        progression,
        targets,
        givenUp: payload.givenUp === true,
        showRemaining: payload.showRemaining === true,
    };
}
