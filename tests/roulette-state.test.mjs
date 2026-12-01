import test from 'node:test';
import assert from 'node:assert/strict';
import {
    createRouletteShareValue,
    drawRouletteLevels,
    drawRouletteTargets,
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

test('draws a single level or five repeatable daily levels with random targets', () => {
    const dailyA = drawRouletteLevels(levels, 'daily', '2026-12-01');
    const dailyB = drawRouletteLevels(levels, 'daily', '2026-12-01');
    const targetsA = drawRouletteTargets('daily', 5, '2026-12-01');
    const targetsB = drawRouletteTargets('daily', 5, '2026-12-01');
    const extendedList = Array.from({ length: 150 }, (_, index) => ({ id: index }));

    assert.equal(drawRouletteLevels(levels, 'single').length, 1);
    assert.equal(dailyA.length, 5);
    assert.deepEqual(dailyA, dailyB);
    assert.equal(targetsA.length, 5);
    assert.deepEqual(targetsA, targetsB);
    assert.ok(targetsA.every((target) => Number.isInteger(target) && target >= 1 && target <= 100));
    assert.notDeepEqual(levels.slice(0, dailyA.length), dailyA);
    assert.deepEqual(drawRouletteTargets('single', 1, '2026-12-01'), [null]);
    assert.throws(() => drawRouletteTargets('daily', 6, '2026-12-01'), RangeError);
    assert.throws(() => drawRouletteTargets('single', 2, '2026-12-01'), RangeError);
    assert.equal(drawRouletteLevels(levels, 'practice').length, levels.length);
    assert.equal(drawRouletteLevels(extendedList, 'practice').length, 100);
    assert.equal(levels[0].id, '1');
});

test('shares the selected level order and validates imported session progress', () => {
    const session = {
        mode: 'daily',
        settings: { selectedFilter: 'ship' },
        levels: levels.slice(0, 3),
        progression: [24, 58],
        targets: [20, 50, 80],
        givenUp: true,
        showRemaining: true,
    };
    const payload = createRouletteShareValue(session);

    assert.deepEqual(parseRouletteShareValue(payload), {
        mode: 'daily',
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
        targets: [20, 50, 80],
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
    assert.equal(normalizeRouletteSession({
        mode: 'daily',
        levels: levels.slice(0, 2),
        progression: [74],
        targets: [75, 40],
    }), null);
    assert.deepEqual(normalizeRouletteSession({
        mode: 'daily',
        levels: levels.slice(0, 2),
        progression: [75],
        targets: [75, 40],
    }).targets, [75, 40]);
    assert.equal(normalizeRouletteSession({
        mode: 'daily',
        levels: levels.slice(0, 6),
        progression: [],
        targets: Array(6).fill(1),
    }), null);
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
