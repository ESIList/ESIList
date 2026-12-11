import test from 'node:test';
import assert from 'node:assert/strict';
import {
    createRouletteShareValue,
    drawRouletteLevels,
    drawRouletteTarget,
    drawRouletteTargets,
    hasCompletedDailyChallenge,
    normalizeRouletteSession,
    parseRouletteShareValue,
    recordRouletteAbandonment,
    updateRouletteStats,
} from '../js/roulette-state.mjs';

const levels = Array.from({ length: 8 }, (_, index) => ({
    id: String(index + 1),
    rank: index + 1,
    name: `Level ${index + 1}`,
    video: '',
}));

test('draws one level for a quick spin and five repeatable levels for a daily challenge', () => {
    const dailyA = drawRouletteLevels(levels, 'daily', '2026-12-01');
    const dailyB = drawRouletteLevels(levels, 'daily', '2026-12-01');
    const extendedList = Array.from({ length: 150 }, (_, index) => ({ id: index }));

    assert.equal(drawRouletteLevels(levels, 'single').length, 1);
    assert.equal(dailyA.length, 5);
    assert.deepEqual(dailyA, dailyB);
    assert.notDeepEqual(levels.slice(0, dailyA.length), dailyA);
    assert.equal(drawRouletteLevels(levels, 'practice').length, levels.length);
    assert.equal(drawRouletteLevels(extendedList, 'practice').length, 100);
    assert.equal(levels[0].id, '1');
});

test('draws a random single-draw target and validates it through saved and shared sessions', () => {
    assert.equal(drawRouletteTarget(() => 0), 1);
    assert.equal(drawRouletteTarget(() => 0.999999), 100);
    assert.throws(() => drawRouletteTarget(() => 1), RangeError);

    const session = {
        mode: 'single',
        target: 73,
        levels: levels.slice(0, 1),
        progression: [73],
    };
    const normalized = normalizeRouletteSession(session);
    assert.equal(normalized.target, 73);
    assert.equal(normalizeRouletteSession({ ...session, progression: [72] }), null);

    const shared = parseRouletteShareValue(createRouletteShareValue(session));
    assert.equal(shared.target, 73);
    assert.deepEqual(shared.progression, [73]);
    assert.equal(parseRouletteShareValue(JSON.stringify({
        version: 1,
        mode: 'single',
        target: 73,
        ids: ['1'],
        progression: [72],
    })), null);
});

test('draws repeatable per-level daily targets and keeps them in saved and shared sessions', () => {
    const targets = drawRouletteTargets(levels.slice(0, 5), '2026-12-11|1|150||true|true|false');
    assert.deepEqual(targets, drawRouletteTargets(levels.slice(0, 5), '2026-12-11|1|150||true|true|false'));
    assert.equal(targets.length, 5);
    assert.ok(targets.every((target) => Number.isInteger(target) && target >= 1 && target <= 100));

    const session = {
        mode: 'daily',
        challengeDate: '2026-12-11',
        targets,
        levels: levels.slice(0, 5),
        progression: [targets[0]],
    };
    assert.deepEqual(normalizeRouletteSession(session).targets, targets);
    assert.deepEqual(parseRouletteShareValue(createRouletteShareValue(session)).targets, targets);
    assert.equal(normalizeRouletteSession({ ...session, targets: [0, ...targets.slice(1)] }), null);
    assert.equal(normalizeRouletteSession({
        ...session,
        progression: [targets[0] - 1],
    }), null);
    assert.equal(hasCompletedDailyChallenge(targets, [...targets.slice(0, -1), targets[4] - 1], 5), false);
    assert.equal(hasCompletedDailyChallenge(targets, targets, 5), true);
    assert.equal(normalizeRouletteSession({ ...session, challengeDate: '2026-99-99' }), null);
});

test('shares the selected level order and validates imported session progress', () => {
    const session = {
        mode: 'daily',
        settings: { selectedFilter: 'ship' },
        levels: levels.slice(0, 3),
        progression: [24, 58],
        givenUp: true,
        showRemaining: true,
    };
    const payload = createRouletteShareValue(session);

    assert.deepEqual(parseRouletteShareValue(payload), {
        mode: 'daily',
        target: null,
        targets: [],
        challengeDate: null,
        settings: {
            useMainList: true,
            useExtendedList: true,
            customRange: false,
            selectedFilter: 'ship',
            minRank: 1,
            maxRank: 150,
        },
        ids: ['1', '2', '3'],
        progression: [24, 58],
        givenUp: true,
        showRemaining: true,
    });
    const url = new URL('https://example.test/roulette');
    url.searchParams.set('roulette', payload);
    assert.deepEqual(parseRouletteShareValue(url.searchParams.get('roulette')), parseRouletteShareValue(payload));
    assert.equal(parseRouletteShareValue('{invalid'), null);
    assert.equal(parseRouletteShareValue(JSON.stringify({
        version: 1,
        mode: 'practice',
        settings: null,
        ids: ['1', '1'],
        progression: [],
    })), null);
    assert.equal(parseRouletteShareValue(JSON.stringify({
        version: 1,
        mode: 'practice',
        settings: null,
        ids: ['1'],
        progression: [],
    })).settings.minRank, 1);
    assert.equal(normalizeRouletteSession({
        levels: levels.slice(0, 2),
        progression: [80, 60],
    }), null);
    assert.deepEqual(normalizeRouletteSession({
        mode: 'daily',
        levels: levels.slice(0, 2),
        progression: [100, 42],
    }).progression, [100, 42]);
});

test('tracks perfect streaks and resets the current streak on a failed or abandoned level', () => {
    const initial = {
        sessionsStarted: 1,
        levelsAttempted: 0,
        levelsCompleted: 0,
        bestPercentage: 0,
        currentStreak: 0,
        bestStreak: 0,
    };
    const onePerfect = updateRouletteStats(initial, 100);
    const twoPerfect = updateRouletteStats(onePerfect, 100);
    const missed = updateRouletteStats(twoPerfect, 89);
    const abandoned = recordRouletteAbandonment(twoPerfect);

    assert.equal(twoPerfect.bestStreak, 2);
    assert.equal(twoPerfect.levelsCompleted, 2);
    assert.equal(missed.currentStreak, 0);
    assert.equal(missed.bestPercentage, 100);
    assert.equal(abandoned.currentStreak, 0);
    assert.equal(abandoned.levelsAttempted, 3);
    assert.equal(initial.levelsAttempted, 0);
});
