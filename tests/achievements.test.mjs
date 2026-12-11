import test from 'node:test';
import assert from 'node:assert/strict';
import {
    applyAchievementPoints,
    calculatePlayerAchievements,
    validateAchievementData,
} from '../js/achievements.mjs';

const player = {
    user: 'Alice',
    total: 250,
    completed: [{ level: 'Example' }, { level: 'Other' }],
    verified: [{ level: 'Verified example' }],
    progressed: [],
};

const data = {
    achievements: [
        {
            id: 'completions',
            name: 'Two completions',
            description: 'Complete three levels.',
            icon: '🏆',
            points: 15,
            rule: { type: 'completed', threshold: 3 },
        },
        {
            id: 'top-player',
            name: 'Top player',
            description: 'Reach the top spot.',
            icon: '⭐',
            points: 30,
            rule: { type: 'rank', threshold: 1 },
        },
        {
            id: 'staff-choice',
            name: 'Staff choice',
            description: 'Granted by staff.',
            icon: '🎖️',
            points: 5,
            rule: null,
        },
    ],
    awards: [
        { player: 'ALICE', achievementId: 'top-player', granted: false },
        { player: 'Alice', achievementId: 'staff-choice', granted: true },
    ],
};

test('calculates automatic and manually overridden achievements without changing level points', () => {
    const result = calculatePlayerAchievements(data, player, 1);

    assert.deepEqual(result.achievements.map(({ id }) => id), ['completions', 'staff-choice']);
    assert.equal(result.totalPoints, 20);
    assert.equal(player.total, 250);
});

test('adds achievement points to ranking totals while using base ranks for automatic rules', () => {
    const players = [
        { ...player, user: 'Bob', total: 120, completed: [], verified: [] },
        { ...player, user: 'Alice', total: 100 },
    ];
    const catalog = {
        achievements: [
            {
                id: 'base-points',
                name: 'Base points',
                description: 'Reach 110 level points.',
                icon: '💎',
                points: 20,
                rule: { type: 'points', threshold: 110 },
            },
            {
                id: 'base-rank',
                name: 'Base rank',
                description: 'Reach first place before achievement points.',
                icon: '⭐',
                points: 40,
                rule: { type: 'rank', threshold: 1 },
            },
            {
                id: 'manual-award',
                name: 'Manual award',
                description: 'Granted by staff.',
                icon: '🏅',
                points: 100,
                rule: null,
            },
        ],
        awards: [{ player: 'Alice', achievementId: 'manual-award', granted: true }],
    };

    const ranked = applyAchievementPoints(players, catalog);

    assert.deepEqual(ranked.map(({ user }) => user), ['Alice', 'Bob']);
    assert.equal(ranked[0].levelPoints, 100);
    assert.equal(ranked[0].achievementPoints, 100);
    assert.equal(ranked[0].total, 200);
    assert.equal(ranked[0].baseRank, 2);
    assert.equal(ranked[1].achievementPoints, 60);
    assert.equal(ranked[1].total, 180);
});

test('restoring an automatic achievement override resumes rule-based eligibility', () => {
    const restored = {
        ...data,
        awards: data.awards.filter((award) => award.achievementId !== 'top-player'),
    };

    const result = calculatePlayerAchievements(restored, player, 1);
    assert.deepEqual(result.achievements.map(({ id }) => id), [
        'completions',
        'top-player',
        'staff-choice',
    ]);
    assert.equal(result.totalPoints, 50);
});

test('supports automatic rules for verified-level counts and leaderboard points', () => {
    const result = calculatePlayerAchievements({
        achievements: [
            {
                id: 'verified',
                name: 'Verified',
                description: 'Verify one level.',
                icon: '✅',
                points: 8,
                rule: { type: 'verified', threshold: 1 },
            },
            {
                id: 'points',
                name: 'Points milestone',
                description: 'Reach 250 leaderboard points.',
                icon: '💎',
                points: 12,
                rule: { type: 'points', threshold: 250 },
            },
        ],
        awards: [],
    }, player, 20);

    assert.deepEqual(result.achievements.map(({ id }) => id), ['verified', 'points']);
    assert.equal(result.totalPoints, 20);
});

test('grants daily roulette achievements at the configured completion count', () => {
    const catalog = {
        achievements: [{
            id: 'daily-roulette-five',
            name: 'Daily regular',
            description: 'Complete five daily roulette challenges.',
            icon: '🎯',
            points: 20,
            rules: [{ type: 'daily_challenges', threshold: 5 }],
        }],
        awards: [],
    };

    assert.equal(validateAchievementData(catalog), true);
    assert.deepEqual(calculatePlayerAchievements(catalog, {
        ...player,
        dailyChallengeCompletions: 4,
    }, 1).achievements, []);
    assert.deepEqual(
        calculatePlayerAchievements(catalog, {
            ...player,
            dailyChallengeCompletions: 5,
        }, 1).achievements.map(({ id }) => id),
        ['daily-roulette-five'],
    );
    assert.equal(validateAchievementData({
        ...catalog,
        achievements: [{
            ...catalog.achievements[0],
            rules: [{ type: 'daily_challenges', threshold: 0 }],
        }],
    }), false);
});

test('secret achievements keep their real details when earned but require a boolean flag', () => {
    const secretAchievement = {
        id: 'secret-find',
        name: 'Hidden discovery',
        description: 'Find the hidden room.',
        icon: '🔎',
        points: 25,
        secret: true,
        rule: { type: 'completed', threshold: 1 },
    };
    const catalog = { achievements: [secretAchievement], awards: [] };

    assert.equal(validateAchievementData(catalog), true);
    assert.deepEqual(
        calculatePlayerAchievements(catalog, player, 1).achievements.map(({ name, icon, points }) =>
            ({ name, icon, points })),
        [{ name: 'Hidden discovery', icon: '🔎', points: 25 }],
    );
    assert.equal(validateAchievementData({
        achievements: [{ ...secretAchievement, secret: 'true' }],
        awards: [],
    }), false);
});

test('requires every automatic requirement before granting an achievement', () => {
    const catalog = {
        achievements: [{
            id: 'multi-requirement',
            name: 'Multi requirement',
            description: 'Complete levels and verify one.',
            icon: '🏆',
            points: 10,
            rules: [
                { type: 'completed', threshold: 3 },
                { type: 'verified', threshold: 2 },
            ],
        }],
        awards: [],
    };

    assert.deepEqual(calculatePlayerAchievements(catalog, player, 1).achievements, []);

    catalog.achievements[0].rules[1].threshold = 1;
    assert.deepEqual(
        calculatePlayerAchievements(catalog, player, 1).achievements.map(({ id }) => id),
        ['multi-requirement'],
    );
});

test('supports selected levels and top-N completion requirements', () => {
    const catalog = {
        achievements: [
            {
                id: 'selected-levels',
                name: 'Selected levels',
                description: 'Complete selected levels.',
                icon: '🏆',
                points: 10,
                rules: [{ type: 'completed_levels', levels: ['first level', 'SECOND LEVEL'] }],
            },
            {
                id: 'top-count',
                name: 'Top count',
                description: 'Complete two levels in the top three.',
                icon: '⭐',
                points: 10,
                rules: [{ type: 'completed_top', threshold: 2, top: 3 }],
            },
            {
                id: 'all-top',
                name: 'All top',
                description: 'Complete all levels in the top three.',
                icon: '💎',
                points: 10,
                rules: [{ type: 'completed_all_top', threshold: 3 }],
            },
        ],
        awards: [],
    };
    const topPlayer = {
        ...player,
        completed: [
            { level: 'First Level', rank: 1 },
            { level: 'Fourth Level', rank: 4 },
        ],
        verified: [{ level: 'Second Level', rank: 2 }],
    };

    assert.deepEqual(
        calculatePlayerAchievements(catalog, topPlayer, 1, 4).achievements.map(({ id }) => id),
        ['selected-levels', 'top-count'],
    );

    topPlayer.completed.push({ level: 'Third Level', rank: 3 });
    assert.deepEqual(
        calculatePlayerAchievements(catalog, topPlayer, 1, 4).achievements.map(({ id }) => id),
        ['selected-levels', 'top-count', 'all-top'],
    );
});

test('requires every selected pack to be completed before awarding its achievement', () => {
    const catalog = {
        achievements: [{
            id: 'pack-completion',
            name: 'Pack completion',
            description: 'Complete both selected packs.',
            icon: '🏆',
            points: 15,
            rules: [{ type: 'completed_packs', packs: ['first-pack', 'second-pack'] }],
        }],
        awards: [],
    };
    const packPlayer = {
        ...player,
        packProgress: [
            { id: 'first-pack', earned: true },
            { id: 'second-pack', earned: false },
        ],
    };

    assert.deepEqual(calculatePlayerAchievements(catalog, packPlayer, 1).achievements, []);

    packPlayer.packProgress[1].earned = true;
    assert.deepEqual(
        calculatePlayerAchievements(catalog, packPlayer, 1).achievements.map(({ id }) => id),
        ['pack-completion'],
    );
});

test('validates definitions and unique per-player overrides', () => {
    assert.equal(validateAchievementData(data), true);
    assert.equal(validateAchievementData({
        achievements: [{
            id: 'multi-requirement',
            name: 'Multi requirement',
            description: 'Meet all requirements.',
            icon: '🏆',
            points: 10,
            rules: [
                { type: 'completed', threshold: 3 },
                { type: 'verified', threshold: 1 },
            ],
        }],
        awards: [],
    }), true);
    assert.equal(validateAchievementData({
        ...data,
        awards: [...data.awards, { player: 'alice', achievementId: 'staff-choice', granted: false }],
    }), false);
    assert.equal(validateAchievementData({
        ...data,
        achievements: data.achievements.map((achievement) =>
            achievement.id === 'top-player'
                ? { ...achievement, rule: { type: 'rank', threshold: 301 } }
                : achievement,
        ),
    }), false);
    assert.equal(validateAchievementData({
        achievements: [{
            ...data.achievements[0],
            rules: [{ type: 'unknown', threshold: 1 }],
        }],
        awards: [],
    }), false);
    assert.equal(validateAchievementData({
        achievements: [{
            id: 'invalid-top-count',
            name: 'Invalid top count',
            description: 'Require more than the top size.',
            icon: '🏆',
            points: 10,
            rules: [{ type: 'completed_top', threshold: 4, top: 3 }],
        }],
        awards: [],
    }), false);
    assert.equal(validateAchievementData({
        achievements: [{
            id: 'invalid-selected-levels',
            name: 'Invalid selected levels',
            description: 'Select levels only once.',
            icon: '🏆',
            points: 10,
            rules: [{ type: 'completed_levels', levels: ['MAYHEM', 'mayhem'] }],
        }],
        awards: [],
    }), false);
    assert.equal(validateAchievementData({
        achievements: [{
            id: 'pack-requirement',
            name: 'Pack requirement',
            description: 'Complete a selected pack.',
            icon: '🏆',
            points: 10,
            rules: [{ type: 'completed_packs', packs: ['example-pack'] }],
        }],
        awards: [],
    }), true);
    assert.equal(validateAchievementData({
        achievements: [{
            id: 'invalid-pack-requirement',
            name: 'Invalid pack requirement',
            description: 'Do not duplicate a pack.',
            icon: '🏆',
            points: 10,
            rules: [{ type: 'completed_packs', packs: ['example-pack', 'example-pack'] }],
        }],
        awards: [],
    }), false);
});
