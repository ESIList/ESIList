export function normalizePackValue(value) {
    return String(value || '').trim().toLowerCase();
}

export function validatePackData(data) {
    if (!data || Array.isArray(data) || typeof data !== 'object' ||
        !Array.isArray(data.packs) || data.packs.length > 100) {
        return false;
    }

    const ids = new Set();
    const names = new Set();
    for (const pack of data.packs) {
        const normalizedName = typeof pack?.name === 'string' ? pack.name.trim().toLowerCase() : '';
        if (!pack || Array.isArray(pack) || typeof pack !== 'object' ||
            typeof pack.id !== 'string' || !/^[a-z0-9][a-z0-9_-]{0,59}$/.test(pack.id) ||
            ids.has(pack.id) ||
            typeof pack.name !== 'string' || !pack.name.trim() || pack.name.length > 100 ||
            names.has(normalizedName) ||
            typeof pack.description !== 'string' || !pack.description.trim() || pack.description.length > 500 ||
            typeof pack.color !== 'string' || !/^#[0-9a-f]{6}$/i.test(pack.color) ||
            Object.prototype.hasOwnProperty.call(pack, 'bonusEnabled') ||
            Object.prototype.hasOwnProperty.call(pack, 'bonusPercent')) {
            return false;
        }
        ids.add(pack.id);
        names.add(normalizedName);
    }
    return true;
}

export function isLevelInPack(level, pack) {
    return Array.isArray(level?.packs) &&
        level.packs.some((id) => normalizePackValue(id) === normalizePackValue(pack.id));
}

export function getPlayerPackProgress(player, levels, packData) {
    const completed = new Set([
        ...(Array.isArray(player?.completed) ? player.completed : []),
        ...(Array.isArray(player?.verified) ? player.verified : []),
    ].map((event) => normalizePackValue(event.level)));

    return packData.packs.map((pack) => {
        const packLevels = levels.filter((level) => level && isLevelInPack(level, pack));
        const completedCount = packLevels.filter((level) =>
            completed.has(normalizePackValue(level.name)),
        ).length;

        return {
            ...pack,
            completed: completedCount,
            total: packLevels.length,
            earned: packLevels.length > 0 && completedCount === packLevels.length,
        };
    });
}

export function applyPackProgress(players, levels, packData) {
    if (!validatePackData(packData)) {
        throw new TypeError('Invalid pack data.');
    }

    return players.map((player) => {
        const packProgress = getPlayerPackProgress(player, levels, packData);
        return {
            ...player,
            packProgress,
            completedPacks: packProgress.filter((pack) => pack.earned).map(({ id }) => id),
        };
    });
}
