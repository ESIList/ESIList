export const achievementRuleTypes = [
    { id: 'completed', label: 'Completed levels' },
    { id: 'verified', label: 'Verified levels' },
    { id: 'points', label: 'Level points (before achievements)' },
    { id: 'rank', label: 'Base leaderboard rank (top N)' },
];

export function getAchievementRules(achievement) {
    if (Array.isArray(achievement?.rules)) return achievement.rules;
    return achievement?.rule ? [achievement.rule] : [];
}

export function normalizeAchievementPlayer(name) {
    return String(name || '').trim().toLowerCase();
}

function meetsAchievementRule(rule, completedCount, verifiedCount, leaderboardPoints, rank) {
    if (rule.type === 'completed') return completedCount >= rule.threshold;
    if (rule.type === 'verified') return verifiedCount >= rule.threshold;
    if (rule.type === 'points') return leaderboardPoints >= rule.threshold;
    if (rule.type === 'rank') return rank > 0 && rank <= rule.threshold;
    return false;
}

export function calculatePlayerAchievements(data, player, rank) {
    if (!data || !Array.isArray(data.achievements) || !Array.isArray(data.awards) || !player) {
        return { achievements: [], totalPoints: 0 };
    }

    const playerKey = normalizeAchievementPlayer(player.user);
    const completedCount = (Array.isArray(player.completed) ? player.completed.length : 0) +
        (Array.isArray(player.verified) ? player.verified.length : 0);
    const verifiedCount = Array.isArray(player.verified) ? player.verified.length : 0;
    const rawLeaderboardPoints = Number(player.levelPoints ?? player.total);
    const leaderboardPoints = Number.isFinite(rawLeaderboardPoints) ? rawLeaderboardPoints : 0;
    const achievements = data.achievements.flatMap((achievement) => {
        const override = data.awards.find((award) =>
            normalizeAchievementPlayer(award.player) === playerKey &&
            award.achievementId === achievement.id,
        );
        const rules = getAchievementRules(achievement);
        const automatic = rules.length > 0 &&
            rules.every((rule) =>
                meetsAchievementRule(rule, completedCount, verifiedCount, leaderboardPoints, rank),
            );
        const earned = override ? override.granted : automatic;
        return earned ? [{ ...achievement, source: override ? 'admin' : 'automatic' }] : [];
    });

    return {
        achievements,
        totalPoints: achievements.reduce((total, achievement) => total + achievement.points, 0),
    };
}

export function applyAchievementPoints(players, data) {
    if (!validateAchievementData(data)) {
        throw new TypeError('Invalid achievement data.');
    }

    return players
        .map((player, index) => {
            const levelPoints = player.total;
            const result = calculatePlayerAchievements(data, player, index + 1);
            return {
                ...player,
                baseRank: index + 1,
                levelPoints,
                achievementPoints: result.totalPoints,
                achievements: result.achievements,
                total: levelPoints + result.totalPoints,
            };
        })
        .sort((left, right) =>
            right.total - left.total ||
            right.levelPoints - left.levelPoints ||
            left.baseRank - right.baseRank,
        );
}

export function validateAchievementData(data) {
    if (!data || Array.isArray(data) || typeof data !== 'object' ||
        !Array.isArray(data.achievements) || !Array.isArray(data.awards)) {
        return false;
    }

    const ids = new Set();
    for (const achievement of data.achievements) {
        if (!achievement || Array.isArray(achievement) || typeof achievement !== 'object' ||
            typeof achievement.id !== 'string' || !/^[a-z0-9][a-z0-9-]{0,59}$/.test(achievement.id) ||
            ids.has(achievement.id) ||
            typeof achievement.name !== 'string' || !achievement.name.trim() || achievement.name.length > 100 ||
            typeof achievement.description !== 'string' || !achievement.description.trim() ||
            achievement.description.length > 500 ||
            typeof achievement.icon !== 'string' || !achievement.icon.trim() || achievement.icon.length > 16 ||
            !Number.isSafeInteger(achievement.points) || achievement.points < 0 || achievement.points > 100_000) {
            return false;
        }
        ids.add(achievement.id);

        const hasRules = Object.prototype.hasOwnProperty.call(achievement, 'rules');
        const hasLegacyRule = Object.prototype.hasOwnProperty.call(achievement, 'rule');
        if (hasRules === hasLegacyRule) return false;

        const rules = hasRules ? achievement.rules : achievement.rule === null ? [] : [achievement.rule];
        if (!Array.isArray(rules) || rules.some((rule) =>
            !rule || Array.isArray(rule) || typeof rule !== 'object' ||
            !['completed', 'verified', 'points', 'rank'].includes(rule.type) ||
            !Number.isSafeInteger(rule.threshold) ||
            rule.threshold < 1 ||
            rule.threshold > (rule.type === 'rank' ? 300 : 1_000_000),
        )) {
            return false;
        }
    }

    if (data.achievements.length > 500 || data.awards.length > 10_000) return false;
    const awardKeys = new Set();
    for (const award of data.awards) {
        if (!award || Array.isArray(award) || typeof award !== 'object' ||
            typeof award.player !== 'string' || !award.player.trim() || award.player.length > 100 ||
            !ids.has(award.achievementId) || typeof award.granted !== 'boolean') {
            return false;
        }
        const key = `${normalizeAchievementPlayer(award.player)}:${award.achievementId}`;
        if (awardKeys.has(key)) return false;
        awardKeys.add(key);
    }

    return true;
}
