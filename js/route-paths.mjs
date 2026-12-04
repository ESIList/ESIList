export function slugifyRoutePart(value) {
    return String(value || '')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '');
}

function levelFromEntry(entry) {
    return Array.isArray(entry) ? entry[0] : entry;
}

function getBaseLevelSlug(level, index) {
    return slugifyRoutePart(level?.name ?? level?.level) || `level-${level?.id ?? index + 1}`;
}

const reservedLevelSlugs = new Set([
    'compare',
    'runs',
    'leaderboard',
    'achievements',
    'roulette',
    'changelog',
    'packs',
    'records',
]);

function getUniqueLevelSuffix(level) {
    return slugifyRoutePart(level?.id) || 'level';
}

export function getLevelSlug(level, catalog = []) {
    const base = getBaseLevelSlug(level);
    const collisions = catalog
        .map(levelFromEntry)
        .filter((candidate) => candidate && getBaseLevelSlug(candidate) === base);
    return collisions.length > 1 || reservedLevelSlugs.has(base)
        ? `${base}-${getUniqueLevelSuffix(level)}`
        : base;
}

export function getLevelRoute(level, catalog = []) {
    return `/${getLevelSlug(level, catalog)}`;
}

export function findLevelIndexBySlug(catalog, slug) {
    const requestedSlug = String(slug || '').toLowerCase();
    const index = catalog.findIndex((entry) => {
        const level = levelFromEntry(entry);
        return level && getLevelSlug(level, catalog) === requestedSlug;
    });
    if (index >= 0 || !requestedSlug.startsWith('top-')) return index;

    const legacySlug = requestedSlug.slice(4);
    return catalog.findIndex((entry) => {
        const level = levelFromEntry(entry);
        if (!level) return false;
        const base = getBaseLevelSlug(level);
        const collisions = catalog
            .map(levelFromEntry)
            .filter((candidate) => candidate && getBaseLevelSlug(candidate) === base);
        const oldSlug = collisions.length > 1 ? `${base}-${level.id}` : base;
        return oldSlug === legacySlug;
    });
}

export function getPlayerRoute(playerName) {
    const name = String(playerName || '').trim();
    return name ? `/player/${encodeURIComponent(name)}` : '/leaderboard';
}
