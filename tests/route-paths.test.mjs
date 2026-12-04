import test from 'node:test';
import assert from 'node:assert/strict';
import {
    findLevelIndexBySlug,
    getLevelRoute,
    getPlayerRoute,
    slugifyRoutePart,
} from '../js/route-paths.mjs';

test('creates readable level routes and resolves them without regard to case', () => {
    const catalog = [
        [{ id: 1, name: 'NOMAD' }, null],
        [{ id: 2, name: 'DARK ODYSSEY' }, null],
    ];

    assert.equal(getLevelRoute(catalog[0][0], catalog), '/nomad');
    assert.equal(getLevelRoute(catalog[1][0], catalog), '/dark-odyssey');
    assert.equal(findLevelIndexBySlug(catalog, 'DARK-ODYSSEY'), 1);
});

test('adds stable ID suffixes when level names normalize to the same slug', () => {
    const catalog = [
        [{ id: 10, name: 'A/B' }, null],
        [{ id: 11, name: 'A B' }, null],
    ];

    assert.equal(getLevelRoute(catalog[0][0], catalog), '/a-b-10');
    assert.equal(getLevelRoute(catalog[1][0], catalog), '/a-b-11');
    assert.equal(findLevelIndexBySlug(catalog, 'a-b-11'), 1);
});

test('builds level routes from leaderboard summaries', () => {
    const catalog = [
        { id: 21, level: 'Árbol Azul' },
        { id: 22, level: 'Dark Odyssey' },
    ];

    assert.equal(getLevelRoute(catalog[0], catalog), '/arbol-azul');
    assert.equal(findLevelIndexBySlug(catalog, 'dark-odyssey'), 1);
});

test('suffixes names that conflict with static routes and resolves old top-prefixed links', () => {
    const catalog = [
        [{ id: '123', name: 'Runs' }, null],
        [{ id: '456', name: 'NOMAD' }, null],
        [{ id: '789', name: 'Achievements' }, null],
        [{ id: '321', name: 'Packs' }, null],
        [{ id: '654', name: 'Tags' }, null],
    ];

    assert.equal(getLevelRoute(catalog[0][0], catalog), '/runs-123');
    assert.equal(findLevelIndexBySlug(catalog, 'runs-123'), 0);
    assert.equal(getLevelRoute(catalog[2][0], catalog), '/achievements-789');
    assert.equal(findLevelIndexBySlug(catalog, 'achievements-789'), 2);
    assert.equal(getLevelRoute(catalog[3][0], catalog), '/packs-321');
    assert.equal(findLevelIndexBySlug(catalog, 'packs-321'), 3);
    assert.equal(getLevelRoute(catalog[4][0], catalog), '/tags');
    assert.equal(findLevelIndexBySlug(catalog, 'top-nomad'), 1);
});

test('encodes player names safely and slugifies accented route labels', () => {
    assert.equal(getPlayerRoute('Alice Smith'), '/player/Alice%20Smith');
    assert.equal(getPlayerRoute(''), '/leaderboard');
    assert.equal(slugifyRoutePart('Árbol / Azul'), 'arbol-azul');
});
