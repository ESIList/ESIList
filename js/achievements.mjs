export const achievementRuleTypes = [
    { id: 'completed', label: 'Completed levels' },
    { id: 'verified', label: 'Verified levels' },
    { id: 'points', label: 'Level points (before achievements)' },
    { id: 'rank', label: 'Base leaderboard rank (top N)' },
    { id: 'completed_levels', label: 'Complete selected levels' },
    { id: 'completed_packs', label: 'Complete selected packs' },
    { id: 'completed_top', label: 'Complete a number of levels in the top N' },
    { id: 'completed_all_top', label: 'Complete all levels in the top N' },
    { id: 'daily_challenges', label: 'Complete daily roulette challenges' },
];

export function getAchievementRules(achievement) {
    if (Array.isArray(achievement?.rules)) return achievement.rules;
    return achievement?.rule ? [achievement.rule] : [];
}

export function normalizeAchievementPlayer(name) {
    return String(name || '').trim().toLowerCase();
}

function meetsAchievementRule(rule, completedEvents, completedCount, verifiedCount, leaderboardPoints, rank, totalLevels, packProgress, dailyChallengeCompletions) {
    if (rule.type === 'completed') return completedCount >= rule.threshold;
    if (rule.type === 'verified') return verifiedCount >= rule.threshold;
    if (rule.type === 'points') return leaderboardPoints >= rule.threshold;
    if (rule.type === 'rank') return rank > 0 && rank <= rule.threshold;
    if (rule.type === 'completed_levels') {
        const completedNames = new Set(completedEvents.map((event) => normalizeAchievementPlayer(event.level)));
        return rule.levels.every((level) => completedNames.has(normalizeAchievementPlayer(level)));
    }
    if (rule.type === 'completed_packs') {
        return rule.packs.every((packId) =>
            packProgress.some((pack) => pack.id === packId && pack.earned),
        );
    }
    if (rule.type === 'completed_top') {
        const completedInTop = completedEvents.filter((event) => {
            const eventRank = Number(event.rank);
            return Number.isInteger(eventRank) && eventRank >= 1 && eventRank <= rule.top;
        }).length;
        return completedInTop >= rule.threshold;
    }
    if (rule.type === 'completed_all_top') {
        const requiredCount = Math.min(rule.threshold, totalLevels);
        const completedInTop = completedEvents.filter((event) => {
            const eventRank = Number(event.rank);
            return Number.isInteger(eventRank) && eventRank >= 1 && eventRank <= rule.threshold;
        }).length;
        return requiredCount > 0 && completedInTop >= requiredCount;
    }
    if (rule.type === 'daily_challenges') return dailyChallengeCompletions >= rule.threshold;
    return false;
}

export function calculatePlayerAchievements(data, player, rank, totalLevels = 0) {
    if (!data || !Array.isArray(data.achievements) || !Array.isArray(data.awards) || !player) {
        return { achievements: [], totalPoints: 0 };
    }

    const playerKey = normalizeAchievementPlayer(player.user);
    const completedEvents = [
        ...(Array.isArray(player.completed) ? player.completed : []),
        ...(Array.isArray(player.verified) ? player.verified : []),
    ];
    const completedCount = completedEvents.length;
    const verifiedCount = Array.isArray(player.verified) ? player.verified.length : 0;
    const packProgress = Array.isArray(player.packProgress) ? player.packProgress : [];
    const dailyChallengeCompletions = Number.isSafeInteger(player.dailyChallengeCompletions)
        ? player.dailyChallengeCompletions
        : 0;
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
                meetsAchievementRule(rule, completedEvents, completedCount, verifiedCount, leaderboardPoints, rank, totalLevels, packProgress, dailyChallengeCompletions),
            );
        const earned = override ? override.granted : automatic;
        return earned ? [{ ...achievement, source: override ? 'admin' : 'automatic' }] : [];
    });

    return {
        achievements,
        totalPoints: achievements.reduce((total, achievement) => total + achievement.points, 0),
    };
}

export function applyAchievementPoints(players, data, totalLevels = 0) {
    if (!validateAchievementData(data)) {
        throw new TypeError('Invalid achievement data.');
    }

    return players
        .map((player, index) => {
            const levelPoints = player.total;
            const result = calculatePlayerAchievements(data, player, index + 1, totalLevels);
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
                    new Set(rule.levels.map(normalizeAchievementPlayer)).size !== rule.levels.length;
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
