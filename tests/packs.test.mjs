import test from 'node:test';
import assert from 'node:assert/strict';
import {
    applyPackProgress,
    getPlayerPackProgress,
    validatePackData,
} from '../js/packs.mjs';

const packData = {
    packs: [{
        id: 'example-pack',
        name: 'Example Pack',
        description: 'Complete every included level.',
        color: '#123456',
    }],
};

const levels = [
    { name: 'First Level', rank: 1, packs: ['example-pack'] },
    { name: 'Second Level', rank: 2, packs: ['example-pack'] },
    { name: 'Outside Pack', rank: 3, packs: [] },
];

test('tracks pack completion from level membership without adding points', () => {
    const player = {
        user: 'Alice',
        total: 25,
        levelPoints: 25,
        completed: [{ level: 'First Level' }],
        verified: [],
    };

    const partial = applyPackProgress([player], levels, packData)[0];
    assert.equal(partial.total, 25);
    assert.equal(partial.packProgress[0].completed, 1);
    assert.equal(partial.packProgress[0].total, 2);
    assert.equal(partial.packProgress[0].earned, false);

    const complete = applyPackProgress([{
        ...player,
        verified: [{ level: 'Second Level' }],
    }], levels, packData)[0];
    assert.equal(complete.total, 25);
    assert.equal(complete.packProgress[0].earned, true);
    assert.deepEqual(complete.completedPacks, ['example-pack']);
});

test('does not mark an empty pack complete', () => {
    const progress = getPlayerPackProgress(
        { completed: [], verified: [] },
        levels,
        { packs: [{ ...packData.packs[0], id: 'empty-pack', name: 'Empty Pack' }] },
    );

    assert.equal(progress[0].total, 0);
    assert.equal(progress[0].earned, false);
});

test('validates unique pack definitions and rejects obsolete bonus fields', () => {
    assert.equal(validatePackData(packData), true);
    assert.equal(validatePackData({
        packs: [
            packData.packs[0],
            { ...packData.packs[0], name: 'Duplicate ID' },
        ],
    }), false);
    assert.equal(validatePackData({
        packs: [
            packData.packs[0],
            { ...packData.packs[0], id: 'another-pack' },
        ],
    }), false);
    assert.equal(validatePackData({
        packs: [{ ...packData.packs[0], bonusPercent: 50 }],
    }), false);
});
