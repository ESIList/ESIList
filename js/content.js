import { calculateLeaderboard } from './scoring.mjs';
import { applyAchievementPoints, validateAchievementData } from './achievements.mjs';
import { applyPackProgress, validatePackData } from './packs.mjs';

const dir = '/data';

export async function fetchList() {
    const listResult = await fetch(`${dir}/_list.json`);
    try {
        const list = await listResult.json();
        return await Promise.all(
            list.map(async (path, rank) => {
                const levelResult = await fetch(`${dir}/${path}.json`);
                try {
                    const level = await levelResult.json();
                    return [
                        {
                            ...level,
                            path,
                            records: level.records.sort(
                                (a, b) => b.percent - a.percent,
                            ),
                        },
                        null,
                    ];
                } catch {
                    console.error(`Failed to load level #${rank + 1} ${path}.`);
                    return [null, path];
                }
            }),
        );
    } catch {
        console.error(`Failed to load list.`);
        return null;
    }
}

export async function fetchRuns() {
    const runsResult = await fetch(`${dir}/runs/_runs.json`);
    try {
        const runs = await runsResult.json();
        return await Promise.all(
            runs.map(async (path, rank) => {
                const runResult = await fetch(`${dir}/runs/${path}.json`);
                try {
                    const run = await runResult.json();
                    return [
                        {
                            ...run,
                            path,
                            records: run.records?.sort((a, b) => b.percent - a.percent) || [],
                        },
                        null,
                    ];
                } catch {
                    console.error(`Failed to load run #${rank + 1} ${path}.`);
                    return [null, path];
                }
            }),
        );
    } catch {
        console.error(`Failed to load runs.`);
        return null;
    }
}

export async function fetchEditors() {
    try {
        const editorsResults = await fetch(`${dir}/_editors.json`);
        const editors = await editorsResults.json();
        return editors;
    } catch {
        return null;
    }
}

export async function fetchAchievements() {
    try {
        const response = await fetch(`${dir}/_achievements.json`, { cache: 'no-store' });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const achievements = await response.json();
        if (!validateAchievementData(achievements)) throw new Error('Invalid achievement data.');
        return achievements;
    } catch (error) {
        console.error('Failed to load achievements.', error);
        return null;
    }
}

export async function fetchPacks() {
    try {
        const response = await fetch(`${dir}/_packs.json`, { cache: 'no-store' });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const packData = await response.json();
        if (!validatePackData(packData)) throw new Error('Invalid pack data.');
        return packData;
    } catch (error) {
        console.error('Failed to load packs.', error);
        return null;
    }
}

export async function fetchPlayerProfiles() {
    try {
        const response = await fetch(`${dir}/_players.json`, { cache: 'no-store' });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const profiles = await response.json();
        if (!profiles || !Array.isArray(profiles.players) ||
            profiles.players.some((player) =>
                !player || typeof player.user !== 'string' ||
                (player.color !== undefined && !/^#[0-9a-fA-F]{6}$/.test(player.color)) ||
                (player.logo !== undefined &&
                    (typeof player.logo !== 'string' ||
                        !/^\/assets\/player-logos\/[a-z0-9][a-z0-9-]{0,99}\.(png|jpg|webp)$/.test(player.logo))),
            )) {
            throw new Error('Invalid player profile data.');
        }
        return profiles;
    } catch (error) {
        console.error('Failed to load player profiles.', error);
        return null;
    }
}

export async function fetchPlayerHistory(playerName) {
    try {
        const snapshotsResult = await fetch(`${dir}/_point_snapshots.json`);
        const snapshots = await snapshotsResult.json();
        
        return snapshots.snapshots
            .filter(s => s.players[playerName])
            .map(s => ({
                date: s.date,
                total: s.players[playerName].total
            }));
    } catch {
        return [];
    }
}

export async function fetchLeaderboard(levelList, achievementData, packData) {
    const list = levelList || await fetchList();
    const achievements = achievementData === undefined
        ? await fetchAchievements()
        : achievementData;
    const packs = packData === undefined ? await fetchPacks() : packData;
    if (!achievements) throw new Error('Achievement data could not be loaded.');
    if (!packs) throw new Error('Pack data could not be loaded.');

    const errs = [];
    const levels = list.map(([level, err], rank) => {
        if (err) {
            errs.push(err);
            return null;
        }
        return { ...level, rank: rank + 1 };
    });

    const withPackProgress = applyPackProgress(
        calculateLeaderboard(levels, list.length),
        levels,
        packs,
    );
    const res = applyAchievementPoints(withPackProgress, achievements, list.length);

    const allLevels = levels
        .filter(Boolean)
        .map((level) => ({
            id: level.id,
            level: level.name,
            rank: level.rank,
            link: level.verification || '#',
            packs: level.packs || [],
            filters: level.filters || [],
            score: 0,
            percentToQualify: level.percentToQualify,
            skills: level.skills || [],
            subtitle: level.subtitle || null,
            records: Array.isArray(level.records) ? level.records : [],
        }));

    return [res, errs, allLevels, list.length, packs];
}