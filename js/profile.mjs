export function getPlayerOwnedLevels(player) {
    const seen = new Set();
    return [...(Array.isArray(player?.verified) ? player.verified : []),
        ...(Array.isArray(player?.completed) ? player.completed : [])]
        .filter((level) => {
            if (!level || typeof level.level !== 'string') return false;
            const name = level.level.trim().toLocaleLowerCase();
            if (!name || seen.has(name)) return false;
            seen.add(name);
            return true;
        })
        .sort((left, right) => left.rank - right.rank);
}
