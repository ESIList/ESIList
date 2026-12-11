import test from 'node:test';
import assert from 'node:assert/strict';
import { getPlayerOwnedLevels } from '../js/profile.mjs';

test('returns only unique verified and completed levels in leaderboard order', () => {
    const player = {
        verified: [
            { level: 'NOMAD', rank: 1 },
            { level: 'MAYHEM', rank: 2 },
        ],
        completed: [
            { level: 'nomad', rank: 1 },
            { level: 'TARTARUS', rank: 3 },
        ],
        progressed: [{ level: 'ORDINARY', rank: 4 }],
    };

    assert.deepEqual(getPlayerOwnedLevels(player), [
        { level: 'NOMAD', rank: 1 },
        { level: 'MAYHEM', rank: 2 },
        { level: 'TARTARUS', rank: 3 },
    ]);
});

test('returns no owned levels for a missing leaderboard player', () => {
    assert.deepEqual(getPlayerOwnedLevels(null), []);
});
