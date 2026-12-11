import { fetchAchievements, fetchLeaderboard, fetchPlayerHistory, fetchPlayerProfiles } from '../content.js?v=daily-roulette-achievements-1';
import { localize } from '../util.js';
import { calculatePlayerAchievements } from '../achievements.mjs?v=daily-roulette-achievements-1';
import Spinner from '../components/Spinner.js';
import filterRegistry, { resolveFilter } from "../components/List/Filters.js";
import { store } from '../main.js?v=daily-roulette-achievements-1';
import { getLevelRoute, getPlayerRoute } from '../route-paths.mjs';
import { getPlayerOwnedLevels } from '../profile.mjs';


let chart = null;
let globalChart = null;
let chartLibrariesPromise;

function loadScript(src) {
    return new Promise((resolve, reject) => {
        const script = document.createElement('script');
        script.src = src;
        script.onload = resolve;
        script.onerror = () => reject(new Error(`Failed to load ${src}.`));
        document.head.append(script);
    });
}

function loadChartLibraries() {
    if (!chartLibrariesPromise) {
        chartLibrariesPromise = loadScript('https://cdn.jsdelivr.net/npm/chart.js')
            .then(() => loadScript('https://cdn.jsdelivr.net/npm/chartjs-adapter-date-fns'));
    }
    return chartLibrariesPromise;
}

function normalizeLeaderboardFilter(value) {
    return String(value).trim().toLowerCase();
}

function leaderboardDateTimestamp(value) {
    if (typeof value !== 'string') return Number.NEGATIVE_INFINITY;
    const isoDate = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
    if (isoDate) return Date.UTC(Number(isoDate[1]), Number(isoDate[2]) - 1, Number(isoDate[3]));
    const legacyDate = /^(\d{2})-(\d{2})-(\d{4})$/.exec(value);
    if (legacyDate) return Date.UTC(Number(legacyDate[3]), Number(legacyDate[2]) - 1, Number(legacyDate[1]));
    return Number.NEGATIVE_INFINITY;
}

export default {
    components: { Spinner },
    data: () => ({
        store,
        leaderboard: [],
        loading: true,
        selected: 0,
        showingGlobalGraph: true,
        err: [],
        allLevels: [],
        totalLevelCount: 0,
        achievementData: null,
        playerProfiles: { players: [] },
        loadError: false,
        activePlayerSection: 'main',
        activeFilterId: '',
        activeBrowserGroup: 'recommendations',
        playerColors: {
            'Lolencio04': '#ff0000',
            'Ninjedu': '#580072',
            'itzniw': '#ffaa00',
            'ExoRK28': '#00ff51',
            'cauri': '#8ba9ef',
            'Raullm5555': '#eaff00'
        }
    }),
    template: `
        <main v-if="loading">
            <Spinner></Spinner>
        </main>
        <main v-else-if="loadError" class="page-leaderboard-container">
            <p class="error" role="alert">{{ $t('Leaderboard data could not be loaded. Please try again later.') }}</p>
        </main>
        <main v-else class="page-leaderboard-container">
            <div class="page-leaderboard" :class="{ 'player-selected': !showingGlobalGraph }">
                <section class="leaderboard-header">
                    <div class="leaderboard-header-copy">
                        <p class="leaderboard-eyebrow">{{ $t('Player leaderboard') }}</p>
                        <h1>{{ $t('Leaderboard') }}</h1>
                        <p>{{ $t('Track points, rankings, and player progress.') }}</p>
                    </div>
                    <div class="leaderboard-header-stats">
                        <div>
                            <span>{{ $t('Players') }}</span>
                            <strong>{{ leaderboard.length }}</strong>
                        </div>
                        <div>
                            <span>{{ $t('Total points') }}</span>
                            <strong>{{ localize(totalLeaderboardPoints) }}</strong>
                        </div>
                    </div>
                </section>

                <div class="error-container">
                    <p class="error" v-if="err.length > 0">
                        {{ $t('Leaderboard may be incorrect, as the following levels could not be loaded: {levels}', { levels: err.join(', ') }) }}
                    </p>
                </div>

                <div class="board-container">
                    <table class="board">
                        <!-- Global Graph Button (styled like a player row) -->
                        <tr v-if="hasHistoryData" class="global-graph-row">
                            <td class="rank"><p class="type-label-lg">📊</p></td>
                            <td class="total"><p class="type-label-lg">{{ $t('GRAPH') }}</p></td>
                            <td class="user" :class="{ 'active': showingGlobalGraph }">
                                <button @click="showGlobalGraph">
                                    <span class="type-label-lg">🌐 {{ $t('All Players Comparison') }}</span>
                                </button>
                            </td>
                        </tr>
                        
                        <tr v-if="hasHistoryData" class="board-separator">
                            <td colspan="3"><hr></td>
                        </tr>

                        <!-- Player Rows -->
                        <tr v-for="(ientry, i) in leaderboard" :key="ientry.user">
                            <td class="rank"><p class="type-label-lg" :class="{ 'top-rank': i < 3 }">#{{ i + 1 }}</p></td>
                            <td class="total"><p class="type-label-lg">{{ localize(ientry.total) }}</p></td>
                            <td class="user" :class="{ 'active': selected == i && !showingGlobalGraph }">
                                <button @click="selectPlayer(i)">
                                    <img
                                        v-if="getPlayerProfile(ientry.user)?.logo"
                                        class="leaderboard-player-logo"
                                        :src="getPlayerProfile(ientry.user).logo"
                                        :style="{ '--player-logo-border': getPlayerProfile(ientry.user)?.color || 'var(--color-primary)' }"
                                        alt=""
                                    >
                                    <span class="type-label-lg">{{ ientry.user }}</span>
                                </button>
                            </td>
                        </tr>
                    </table>
                </div>

                <!-- Right side: Either player stats OR global graph -->
                <div class="player-container">
                    <!-- Global Graph View -->
                    <div class="player" v-if="showingGlobalGraph">
                        <div class="global-overview-heading">
                            <div>
                                <p class="leaderboard-eyebrow">{{ $t('Season overview') }}</p>
                                <h2>🌐 {{ $t('All Players Comparison') }}</h2>
                            </div>
                            <p>{{ $t('Compare player points over time.') }}</p>
                        </div>
                        <div class="global-graph-container">
                            <canvas id="globalPointsChart"></canvas>
                        </div>
                    </div>

                    <!-- Individual Player View -->
                    <div class="player" v-else>
                        <button class="mobile-board-button" type="button" @click="showGlobalGraph">
                            ← {{ $t('All players') }}
                        </button>
                        <section
                            class="player-profile-card"
                            :class="[profileThemeClass(entry.user), { 'has-profile-banner': getPlayerProfile(entry.user)?.banner }]"
                            :style="profileCardStyle(entry.user)"
                        >
                            <div class="player-identity">
                                <img
                                    v-if="getPlayerProfile(entry.user)?.logo"
                                    class="player-profile-logo"
                                    :src="getPlayerProfile(entry.user).logo"
                                    alt=""
                                >
                                <div class="player-identity-details">
                                    <h1>{{ entry.user }}</h1>
                                    <p v-if="getPlayerProfile(entry.user)?.title" class="player-profile-title">{{ getPlayerProfile(entry.user).title }}</p>
                                    <span class="player-rank-badge">#{{ selected + 1 }} {{ $t('Rank') }}</span>
                                    <p v-if="getPlayerProfile(entry.user)?.bio" class="player-profile-bio">{{ getPlayerProfile(entry.user).bio }}</p>
                                    <nav v-if="getPlayerProfile(entry.user)?.links?.length" class="player-profile-links" :aria-label="$t('Profile links')">
                                        <a
                                            v-for="link in getPlayerProfile(entry.user).links"
                                            :key="link.url"
                                            :href="link.url"
                                            target="_blank"
                                            rel="noopener noreferrer"
                                        >{{ link.label }}</a>
                                    </nav>
                                </div>
                            </div>
                            <div class="player-total-card">
                                <span>{{ $t('Total points') }}</span>
                                <strong>{{ localize(entry.total) }}</strong>
                            </div>
                        </section>

                        <section
                            v-if="featuredAchievements(entry.user).length || featuredLevels(entry.user).length"
                            class="player-profile-featured"
                        >
                            <h2>{{ $t('Featured') }}</h2>
                            <div v-if="featuredAchievements(entry.user).length" class="player-profile-featured-achievements">
                                <span v-for="achievement in featuredAchievements(entry.user)" :key="achievement.id">
                                    {{ achievement.icon }} {{ achievement.name }}
                                </span>
                            </div>
                            <div v-if="featuredLevels(entry.user).length" class="player-profile-featured-levels">
                                <router-link
                                    v-for="level in featuredLevels(entry.user)"
                                    :key="level.level"
                                    :to="featuredLevelRoute(level)"
                                >#{{ level.rank }} {{ level.level }}</router-link>
                            </div>
                        </section>

                        <div
                            v-if="isProfileSectionVisible(entry.user, 'summary')"
                            class="player-summary-grid"
                            :style="profileSectionStyle(entry.user, 'summary')"
                        >
                            <section class="player-summary-stat">
                                <span>{{ $t('Levels completed') }}</span>
                                <strong>{{ completedLevelCount }}</strong>
                                <p>
                                    <span>{{ entry.verified.length }} {{ $t('Verified') }}</span>
                                    <span aria-hidden="true">·</span>
                                    <span>{{ entry.completed.length }} {{ $t('Completed') }}</span>
                                </p>
                            </section>
                            <section class="player-summary-stat">
                                <span>{{ $t('Achievement points') }}</span>
                                <strong>{{ localize(entry.achievementPoints) }}</strong>
                            </section>
                            <section v-if="latestRecord || hardestCompletedLevel" class="player-summary-highlights">
                                <article v-if="latestRecord">
                                    <span>{{ $t('Latest record') }}</span>
                                    <strong>{{ latestRecord.level }}</strong>
                                    <small>{{ formatLeaderboardDate(latestRecord.date) }}</small>
                                </article>
                                <article v-if="hardestCompletedLevel">
                                    <span>{{ $t('Hardest completed level') }}</span>
                                    <strong>#{{ hardestCompletedLevel.rank }} {{ hardestCompletedLevel.level }}</strong>
                                </article>
                            </section>
                        </div>

                        <div
                            class="graph-container"
                            v-if="isProfileSectionVisible(entry.user, 'graph') && entry.total > 0 && pointsOverTime.length > 0"
                            :style="profileSectionStyle(entry.user, 'graph')"
                        >
                            <canvas id="pointsChart"></canvas>
                        </div>

                        <details
                            v-if="isProfileSectionVisible(entry.user, 'achievements')"
                            class="player-profile-disclosure player-achievements"
                            :style="profileSectionStyle(entry.user, 'achievements')"
                        >
                            <summary class="player-disclosure-summary">
                                <h2 id="player-achievements-heading">{{ $t('Achievements') }}</h2>
                            </summary>
                            <div class="player-disclosure-content">
                                <div v-if="entryAchievements.achievements.length" class="player-achievement-grid">
                                    <article v-for="achievement in entryAchievements.achievements" :key="achievement.id" class="player-achievement-card">
                                        <span class="player-achievement-icon" aria-hidden="true">{{ achievement.icon }}</span>
                                        <div>
                                            <h3>{{ achievement.name }}</h3>
                                            <p>{{ achievement.description }}</p>
                                            <strong>+{{ localize(achievement.points) }} {{ $t('Achievement points') }}</strong>
                                        </div>
                                    </article>
                                </div>
                                <p v-else class="player-detail-empty">{{ $t('No achievements earned yet.') }}</p>
                            </div>
                        </details>

                        <details
                            v-if="isProfileSectionVisible(entry.user, 'packs') && activePackProgress.length"
                            class="player-profile-disclosure player-packs"
                            :style="profileSectionStyle(entry.user, 'packs')"
                        >
                            <summary class="player-disclosure-summary">
                                <h2 id="player-packs-heading">{{ $t('Pack progress') }}</h2>
                            </summary>
                            <div class="player-disclosure-content">
                                <div class="player-pack-grid">
                                    <article v-for="pack in activePackProgress" :key="pack.id" class="player-pack-card">
                                        <span class="player-pack-swatch" :style="{ backgroundColor: pack.color }" aria-hidden="true"></span>
                                        <div>
                                            <h3><router-link :to="'/packs/' + pack.id">{{ pack.name }}</router-link></h3>
                                            <p>{{ pack.completed }}/{{ pack.total }} {{ $t('levels completed') }}</p>
                                            <strong>{{ pack.earned ? $t('Completed') : $t('In progress') }}</strong>
                                        </div>
                                    </article>
                                </div>
                            </div>
                        </details>

                        <details
                            v-if="isProfileSectionVisible(entry.user, 'levels')"
                            class="player-profile-disclosure player-level-disclosure"
                            :style="profileSectionStyle(entry.user, 'levels')"
                        >
                            <summary class="player-disclosure-summary">
                                <h2>{{ $t('Level browser') }}</h2>
                            </summary>
                            <section class="player-detail-navigation">
                            <div class="player-detail-heading">
                                <div>
                                    <h2>{{ playerSectionTitle }}</h2>
                                </div>
                                <span v-if="playerSectionCount">{{ playerSectionCount }} {{ $t('levels') }}</span>
                            </div>

                            <div class="player-detail-groups">
                                <nav class="player-detail-tabs" aria-label="Level browser groups">
                                    <button type="button" :class="{ active: activeBrowserGroup === 'recommendations' }" @click="setBrowserGroup('recommendations')">{{ $t('Recommendations') }}</button>
                                    <button type="button" :class="{ active: activeBrowserGroup === 'position' }" @click="setBrowserGroup('position')">{{ $t('Position') }}</button>
                                    <button type="button" :class="{ active: activeBrowserGroup === 'status' }" @click="setBrowserGroup('status')">{{ $t('Record status') }}</button>
                                    <button type="button" :class="{ active: activeBrowserGroup === 'filters' }" @click="setBrowserGroup('filters')">{{ $t('Filters') }}</button>
                                </nav>

                                <div v-if="activeBrowserGroup === 'position'" class="player-detail-button-grid">
                                    <button type="button" :class="{ active: activePlayerSection === 'main' }" @click="setPlayerSection('main')">#1–75</button>
                                    <button type="button" :class="{ active: activePlayerSection === 'extended' }" @click="setPlayerSection('extended')">#76–150</button>
                                    <button type="button" :class="{ active: activePlayerSection === 'legacy' }" @click="setPlayerSection('legacy')">#151+</button>
                                </div>

                                <div v-else-if="activeBrowserGroup === 'status'" class="player-detail-button-grid">
                                    <button type="button" :class="{ active: activePlayerSection === 'verified' }" @click="setPlayerSection('verified')">{{ $t('Verified') }} <small>{{ entry.verified.length }}</small></button>
                                    <button type="button" :class="{ active: activePlayerSection === 'completed' }" @click="setPlayerSection('completed')">{{ $t('Completed') }} <small>{{ entry.completed.length }}</small></button>
                                    <button type="button" :class="{ active: activePlayerSection === 'progressed' }" @click="setPlayerSection('progressed')">{{ $t('Progressed') }} <small>{{ entry.progressed.length }}</small></button>
                                    <button type="button" :class="{ active: activePlayerSection === 'none' }" @click="setPlayerSection('none')">{{ $t('No Progress') }} <small>{{ noProgress.length }}</small></button>
                                </div>

                                <div v-else-if="activeBrowserGroup === 'filters' && filterProgress.length" class="player-detail-filter-grid">
                                        <button
                                            v-for="filter in filterProgress"
                                            :key="filter.id"
                                            type="button"
                                            :class="{ active: activePlayerSection === 'filter' && activeFilterId === filter.id }"
                                            @click="setFilterSection(filter.id)"
                                        >
                                            {{ $t(filter.name) }}
                                            <small>{{ filter.completed }}/{{ filter.total }}</small>
                                        </button>
                                </div>

                            </div>

                            <div v-if="activeBrowserGroup === 'recommendations'" class="player-recommendations-container">
                                <section class="player-recommendations">
                                    <p v-if="!masteredFilters.length" class="player-detail-empty">
                                        {{ $t('Complete more levels to discover your mastered skills.') }}
                                    </p>
                                    <div v-else-if="recommendedLevels.length" class="player-recommendation-list">
                                        <button
                                            v-for="level in recommendedLevels"
                                            :key="level.id"
                                            type="button"
                                            class="player-recommendation"
                                            @click="selectRecommendedLevel(level)"
                                        >
                                            <span class="player-recommendation-rank">#{{ level.rank }}</span>
                                            <span class="player-recommendation-content">
                                                <strong>{{ level.level }}</strong>
                                                <span class="player-recommendation-skills">
                                                    <span
                                                        v-for="skill in level.matchingSkills"
                                                        :key="skill.id"
                                                        class="player-recommendation-skill"
                                                    >
                                                        <span>{{ $t(skill.name) }}</span>
                                                        <strong>({{ skill.completed }}/{{ skill.total }})</strong>
                                                    </span>
                                                </span>
                                            </span>
                                        </button>
                                    </div>
                                    <p v-else class="player-detail-empty">
                                        {{ $t('No uncompleted levels match your mastered skills.') }}
                                    </p>
                                </section>
                            </div>

                            <div v-else-if="activePlayerLevels.length" class="player-detail-table">
                                <article
                                    v-for="level in activePlayerLevels"
                                    :key="level.level"
                                    :class="level.rowTone ? 'player-detail-row-' + level.rowTone : ''"
                                >
                                    <span class="rank">#{{ level.rank }}</span>
                                    <div class="level">
                                        <a class="type-label-lg" target="_blank" :href="level.link">{{ level.displayName || level.level }}</a>
                                        <p v-if="level.showSubtitle && getSubtitle(level.level)" class="level-subtitle">
                                            – “{{ getSubtitle(level.level) }}”
                                        </p>
                                    </div>
                                    <span v-if="level.score !== null" class="score">{{ level.scorePrefix || '+' }}{{ localize(level.score) }}</span>
                                </article>
                            </div>
                            <p v-else class="player-detail-empty">{{ $t('No levels in this section.') }}</p>
                            </section>
                        </details>
                    </div>
                </div>
            </div>
        </main>
    `,
    computed: {
        totalLeaderboardPoints() {
            return this.leaderboard.reduce((sum, entry) => sum + entry.total, 0);
        },

        entry() {
            return this.leaderboard[this.selected];
        },

        latestRecord() {
            if (!this.entry) return null;
            return [...this.entry.verified, ...this.entry.completed]
                .filter((record) => Number.isFinite(leaderboardDateTimestamp(record.date)))
                .sort((left, right) => leaderboardDateTimestamp(right.date) - leaderboardDateTimestamp(left.date))[0] || null;
        },

        hardestCompletedLevel() {
            if (!this.entry) return null;
            return [...this.entry.verified, ...this.entry.completed]
                .sort((left, right) => left.rank - right.rank)[0] || null;
        },

        completedLevelCount() {
            return this.entry.verified.length + this.entry.completed.length;
        },

        entryAchievements() {
            return calculatePlayerAchievements(
                this.achievementData,
                this.entry,
                this.entry?.baseRank,
                this.totalLevelCount,
            );
        },

        activePackProgress() {
            return (this.entry?.packProgress || []).filter((pack) => pack.total > 0);
        },

        pointsOverTime() {
            if (!this.entry) return [];

            if (this.entry.history && this.entry.history.length > 0) {
                return this.entry.history;
            }

            const events = [
                ...this.entry.verified,
                ...this.entry.completed,
            ]
            .filter(e => e.date)
            .sort((a, b) => new Date(a.date) - new Date(b.date));

            const groupedByDate = {};
            let cumulativeTotal = 0;

            events.forEach(e => {
                cumulativeTotal += e.score;
                groupedByDate[e.date] = cumulativeTotal;
            });

            const dates = Object.keys(groupedByDate).sort((a, b) => new Date(a) - new Date(b));
            return Object.entries(groupedByDate).map(([date, total]) => ({
                date,
                total
            }));
        },

        hasHistoryData() {
            return this.leaderboard.some(player => 
                player.history && player.history.length > 0
            );
        },

        noProgress() {
            if (!this.entry || !this.allLevels) return [];
            const attempted = new Set([
                ...this.entry.verified.map(l => l.level),
                ...this.entry.completed.map(l => l.level),
                ...this.entry.progressed.map(l => l.level),
            ]);
            return this.allLevels.filter(l => !attempted.has(l.level));
        },

        playerSectionTitle() {
            if (this.activeBrowserGroup === 'recommendations') return this.$t('Recommended levels');

            const titles = {
                main: 'Main list (#1–75)',
                extended: 'Extended list (#76–150)',
                legacy: 'Legacy list (#151+)',
                verified: 'Verified levels',
                completed: 'Completed levels',
                progressed: 'Progressed levels',
                none: 'No Progress',
            };
            if (this.activePlayerSection === 'filter') {
                const filter = this.filterProgress.find((item) => item.id === this.activeFilterId);
                return filter ? this.$t(filter.name) : this.$t('Gameplay filter');
            }
            return this.$t(titles[this.activePlayerSection] || 'Main list (#1–75)');
        },

        playerSectionCount() {
            return this.activeBrowserGroup === 'recommendations'
                ? this.recommendedLevels.length
                : this.activePlayerLevels.length;
        },

        activePlayerLevels() {
            if (!this.entry) return [];
            const verified = new Map(this.entry.verified.map((item) => [item.level, item]));
            const completed = new Map(this.entry.completed.map((item) => [item.level, item]));
            const progressed = new Map(this.entry.progressed.map((item) => [item.level, item]));
            const buildLevel = (level, statusOverride) => {
                const record = verified.get(level.level) || completed.get(level.level) || progressed.get(level.level);
                let status = statusOverride;
                if (!status) {
                    status = verified.has(level.level) ? 'verified'
                        : completed.has(level.level) ? 'completed'
                        : progressed.has(level.level) ? 'progressed'
                        : 'none';
                }
                const isCompleted = status === 'verified' || status === 'completed';
                const usesCompletionTone = ['main', 'extended', 'legacy', 'filter'].includes(this.activePlayerSection);
                return {
                    rank: level.rank,
                    level: level.level,
                    link: record?.link || level.link || '#',
                    score: record?.score ?? null,
                    completed: isCompleted,
                    showSubtitle: isCompleted,
                    rowTone: usesCompletionTone ? (isCompleted ? 'completed' : 'incomplete') : '',
                    displayName: progressed.has(level.level)
                        ? `${progressed.get(level.level).percent}% ${level.level}`
                        : level.level,
                };
            };

            if (this.activePlayerSection === 'main') {
                return this.allLevels.filter((level) => level.rank <= 75).map((level) => buildLevel(level));
            }
            if (this.activePlayerSection === 'extended') {
                return this.allLevels.filter((level) => level.rank >= 76 && level.rank <= 150).map((level) => buildLevel(level));
            }
            if (this.activePlayerSection === 'legacy') {
                return this.allLevels.filter((level) => level.rank >= 151).map((level) => buildLevel(level));
            }
            if (this.activePlayerSection === 'verified') {
                return this.entry.verified.map((item) => buildLevel({ level: item.level, rank: item.rank, link: item.link }, 'verified'));
            }
            if (this.activePlayerSection === 'completed') {
                return this.entry.completed.map((item) => buildLevel({ level: item.level, rank: item.rank, link: item.link }, 'completed'));
            }
            if (this.activePlayerSection === 'progressed') {
                return this.entry.progressed.map((item) => buildLevel({ level: item.level, rank: item.rank, link: item.link }, 'progressed'));
            }
            if (this.activePlayerSection === 'none') {
                return this.noProgress.map((level) => buildLevel(level, 'none'));
            }
            if (this.activePlayerSection === 'filter') {
                return this.allLevels
                    .filter((level) => Array.isArray(level.filters) && level.filters.some((raw) =>
                        normalizeLeaderboardFilter(raw) === this.activeFilterId
                    ))
                    .map((level) => buildLevel(level));
            }
            return [];
        },

        filterProgress() {
            if (!this.entry || !Array.isArray(this.allLevels)) return [];

            // Verified levels also count as completed.
            const done = new Set([
                ...this.entry.verified.map((l) => l.level),
                ...this.entry.completed.map((l) => l.level),
            ]);

            const stats = new Map();
            for (const lvl of this.allLevels) {
                if (!lvl || !Array.isArray(lvl.filters)) continue;
                const seen = new Set();
                for (const raw of lvl.filters) {
                    const f = resolveFilter(raw);
                    if (seen.has(f.id)) continue; // don't count a duplicate filter twice on one level
                    seen.add(f.id);
                    if (!stats.has(f.id)) {
                        stats.set(f.id, { id: f.id, name: f.name, completed: 0, total: 0 });
                    }
                    const s = stats.get(f.id);
                    s.total++;
                    if (done.has(lvl.level)) s.completed++;
                }
            }

            // registry order first, then any unregistered filter A-Z (same as list.js)
            const registeredIds = new Set(filterRegistry.map((f) => f.id));
            const ordered = filterRegistry.map((f) => stats.get(f.id)).filter(Boolean);
            const extras = [...stats.values()]
                .filter((s) => !registeredIds.has(s.id))
                .sort((a, b) => a.id.localeCompare(b.id));

            return [...ordered, ...extras];
        },

        masteredFilters() {
            return this.filterProgress.filter((filter) => filter.completed > filter.total / 2);
        },

        recommendedLevels() {
            if (!this.entry || this.masteredFilters.length === 0) return [];

            const masteredFilters = new Map(this.masteredFilters.map((filter) => [filter.id, filter]));
            const attempted = new Set([
                ...this.entry.verified,
                ...this.entry.completed,
                ...this.entry.progressed,
            ].map((level) => normalizeLeaderboardFilter(level.level)));

            return this.allLevels
                .filter((level) => !attempted.has(normalizeLeaderboardFilter(level.level)))
                .map((level) => {
                    const matchingSkills = [...new Set(
                        (Array.isArray(level.filters) ? level.filters : [])
                            .map((filter) => resolveFilter(filter).id)
                            .filter((filterId) => masteredFilters.has(filterId))
                    )].map((filterId) => masteredFilters.get(filterId));

                    return matchingSkills.length ? { ...level, matchingSkills } : null;
                })
                .filter(Boolean)
                .sort((a, b) =>
                    b.matchingSkills.length - a.matchingSkills.length || a.rank - b.rank
                )
                .slice(0, 10);
        },
    },

    watch: {
        selected() {
            this.activePlayerSection = 'main';
            this.activeFilterId = '';
            this.activeBrowserGroup = 'recommendations';
        },
        showingGlobalGraph(newVal) {
            this.$nextTick(() => {
                const playerContainer = document.querySelector('.page-leaderboard .player-container');
                if (playerContainer) playerContainer.scrollTop = 0;
                if (newVal) this.renderGlobalChart();
                else this.renderChart();
            });
        },

        selected() {
            if (!this.showingGlobalGraph) {
                this.$nextTick(() => {
                    const playerContainer = document.querySelector('.page-leaderboard .player-container');
                    if (playerContainer) playerContainer.scrollTop = 0;
                    this.renderChart();
                });
            }
        },

        'store.language'() {
            this.$nextTick(() => {
                if (this.showingGlobalGraph) {
                    this.renderGlobalChart();
                } else {
                    this.renderChart();
                }
            });
        },
        '$route.params.playerName'(playerName) {
            if (!this.loading) this.syncPlayerFromRoute(playerName);
        },
        '$route.query.player'(playerName) {
            if (this.loading || !playerName) return;
            const matchedName = this.syncPlayerFromRoute(playerName);
            this.$router.replace(matchedName ? getPlayerRoute(matchedName) : '/leaderboard');
        },
    },

    async mounted() {
        try {
            const [achievements, profiles] = await Promise.all([
                fetchAchievements(),
                fetchPlayerProfiles(),
                loadChartLibraries(),
            ]);
            if (!achievements) throw new Error('Achievement data could not be loaded.');
            if (!profiles) throw new Error('Player profile data could not be loaded.');
            const [leaderboard, err, allLevels, totalLevelCount] = await fetchLeaderboard(undefined, achievements);
            this.achievementData = achievements;
            this.playerProfiles = profiles;

            for (const entry of leaderboard) {
                entry.history = await fetchPlayerHistory(entry.user);
            }

            this.leaderboard = leaderboard;
            this.err = err;
            this.allLevels = allLevels;
            this.totalLevelCount = totalLevelCount;
            const playerFromRoute = this.$route.params.playerName || this.$route.query.player;
            const matchedName = this.syncPlayerFromRoute(playerFromRoute);
            if (this.$route.query.player) {
                this.$router.replace(matchedName ? getPlayerRoute(matchedName) : '/leaderboard');
            }

            console.log('allLevels sample:', this.allLevels[0]);
            console.log('entry sample:', this.leaderboard[0]);
            console.log('allLevels sample:', JSON.parse(JSON.stringify(this.allLevels[0])));
            console.log('entry sample:', JSON.parse(JSON.stringify(this.leaderboard[0])));

            this.$nextTick(() => {
                if (this.showingGlobalGraph) {
                    this.renderGlobalChart();
                } else {
                    this.renderChart();
                }
            });
        } catch (error) {
            console.error('Failed to load leaderboard data.', error);
            this.loadError = true;
        } finally {
            this.loading = false;
        }
    },

    methods: {
        localize,

        getPlayerColor(playerName) {
            return this.getPlayerProfile(playerName)?.color || this.playerColors[playerName] || '#999999';
        },

        getPlayerProfile(playerName) {
            const name = String(playerName || '').toLocaleLowerCase();
            return this.playerProfiles.players.find((profile) => profile.user.toLocaleLowerCase() === name) || null;
        },

        profileCardStyle(playerName) {
            const profile = this.getPlayerProfile(playerName);
            return {
                '--profile-accent': profile?.color || 'var(--color-primary)',
                '--profile-cover': profile?.banner ? `url("${profile.banner}")` : 'none',
            };
        },

        profileThemeClass(playerName) {
            const theme = this.getPlayerProfile(playerName)?.theme;
            return theme ? `player-profile-theme-${theme}` : '';
        },

        isProfileSectionVisible(playerName, sectionId) {
            const profile = this.getPlayerProfile(playerName);
            if (Array.isArray(profile?.hiddenSections)) return !profile.hiddenSections.includes(sectionId);
            return !profile?.sections || profile.sections.includes(sectionId);
        },

        profileSectionStyle(playerName, sectionId) {
            const sections = this.getPlayerProfile(playerName)?.sections ||
                ['summary', 'graph', 'achievements', 'packs', 'levels'];
            const index = sections.indexOf(sectionId);
            return { order: index < 0 ? 2 : index + 2 };
        },

        featuredAchievements(playerName) {
            const selectedIds = this.getPlayerProfile(playerName)?.featuredAchievements || [];
            return this.entryAchievements.achievements.filter((achievement) => selectedIds.includes(achievement.id));
        },

        featuredLevels(playerName) {
            const selectedLevels = this.getPlayerProfile(playerName)?.featuredLevels || [];
            const player = this.leaderboard.find((entry) =>
                entry.user.toLocaleLowerCase() === String(playerName).toLocaleLowerCase(),
            );
            const ownedLevels = new Set(getPlayerOwnedLevels(player)
                .map(({ level }) => level.toLocaleLowerCase()));
            return selectedLevels
                .map((name) => this.allLevels.find((level) =>
                    level.level.toLocaleLowerCase() === name.toLocaleLowerCase(),
                ))
                .filter((level) => level && ownedLevels.has(level.level.toLocaleLowerCase()));
        },

        featuredLevelRoute(level) {
            return getLevelRoute(level, this.allLevels);
        },

        formatLeaderboardDate(value) {
            const timestamp = leaderboardDateTimestamp(value);
            return Number.isFinite(timestamp) ? new Date(timestamp).toLocaleDateString(this.store.language) : value;
        },

        syncPlayerFromRoute(playerName) {
            if (!playerName) {
                this.showingGlobalGraph = true;
                return null;
            }

            const index = this.leaderboard.findIndex(
                entry => entry.user.toLowerCase() === String(playerName).toLowerCase()
            );
            if (index < 0) {
                this.showingGlobalGraph = true;
                if (this.$route.params.playerName) this.$router.replace('/leaderboard');
                return null;
            }

            this.selected = index;
            this.showingGlobalGraph = false;
            return this.leaderboard[index].user;
        },

        selectPlayer(index) {
            const player = this.leaderboard[index];
            if (!player) return;
            this.selected = index;
            this.showingGlobalGraph = false;
            this.activePlayerSection = 'main';
            this.activeFilterId = '';
            this.activeBrowserGroup = 'recommendations';
            const path = getPlayerRoute(player.user);
            if (this.$route.path !== path) this.$router.push(path);
            if (window.matchMedia("(max-width: 900px), (pointer: coarse)").matches) {
                window.scrollTo({ top: 0, behavior: "smooth" });
            }
        },

        setPlayerSection(section) {
            this.activePlayerSection = section;
            this.activeFilterId = '';
        },

        setBrowserGroup(group) {
            this.activeBrowserGroup = group;
            if (group === 'position' && !['main', 'extended', 'legacy'].includes(this.activePlayerSection)) {
                this.activePlayerSection = 'main';
            } else if (group === 'status' && !['verified', 'completed', 'progressed', 'none'].includes(this.activePlayerSection)) {
                this.activePlayerSection = 'verified';
            } else if (group === 'filters' && this.activePlayerSection !== 'filter') {
                this.activePlayerSection = 'filter';
                this.activeFilterId = this.filterProgress.length ? this.filterProgress[0].id : '';
            }
        },

        setFilterSection(filterId) {
            this.activePlayerSection = 'filter';
            this.activeFilterId = filterId;
        },

        selectRecommendedLevel(level) {
            this.$router.push(getLevelRoute(level, this.allLevels));
        },

        showGlobalGraph() {
            this.showingGlobalGraph = true;
            if (this.$route.path !== '/leaderboard') this.$router.push('/leaderboard');
        },

        cleanText(value) {
            if (typeof value !== 'string') return null;
            const text = value.trim();
            if (text === '' || text === '-') return null;
            return text;
        },

        getLevelData(levelName) {
            if (!levelName || !Array.isArray(this.allLevels)) return null;
            const name = String(levelName).toLowerCase();
            return this.allLevels.find(
                l => l && l.level && String(l.level).toLowerCase() === name
            ) || null;
        },

        getSubtitle(levelName) {
            const lvl = this.getLevelData(levelName);
            return this.cleanText(lvl?.subtitle);
        },

        getPhrase(levelName) {
            const lvl = this.getLevelData(levelName);
            if (!lvl || !Array.isArray(lvl.records) || !this.entry) return null;
            const user = String(this.entry.user).toLowerCase();
            const rec = lvl.records.find(
                r => r && r.user && String(r.user).toLowerCase() === user
            );
            return this.cleanText(rec?.phrase);
        },

        renderChart() {
            const canvas = document.getElementById('pointsChart');
            if (!canvas) return;
            
            if (!this.entry || this.entry.total === 0 || this.pointsOverTime.length === 0) {
                if (chart) {
                    chart.destroy();
                    chart = null;
                }
                return;
            }

            if (chart) chart.destroy();

            const chartData = this.pointsOverTime.map(p => ({
                x: new Date(p.date),
                y: p.total
            }));

            const playerColor = this.getPlayerColor(this.entry.user);

            chart = new Chart(canvas, {
                type: 'line',
                data: {
                    datasets: [
                        {
                            data: chartData,
                            borderColor: playerColor,
                            backgroundColor: playerColor + '20',
                            borderWidth: 2,
                            pointRadius: 3,
                            tension: 0.25
                        }
                    ]
                },
                options: {
                    responsive: true,
                    plugins: {
                        legend: { display: false },
                        tooltip: {
                            callbacks: {
                                title: function(context) {
                                    const date = new Date(context[0].parsed.x);
                                    return date.toLocaleDateString(document.documentElement.lang || 'en-US', {
                                        year: 'numeric',
                                        month: 'short',
                                        day: 'numeric'
                                    });
                                }
                            }
                        }
                    },
                    scales: {
                        x: {
                            type: 'time',
                            time: {
                                unit: 'month',
                                displayFormats: {
                                    month: 'MMM yyyy'
                                }
                            },
                            ticks: {
                                callback: function(value) {
                                    return new Date(value).toLocaleDateString(
                                        document.documentElement.lang || 'en-US',
                                        { year: 'numeric', month: 'short' }
                                    );
                                }
                            },
                            title: {
                                display: true,
                                text: this.$t('Date')
                            }
                        },
                        y: {
                            beginAtZero: true,
                            ticks: {
                                precision: 0
                            },
                            title: {
                                display: true,
                                text: this.$t('Points')
                            }
                        }
                    }
                }
            });
        },

        renderGlobalChart() {
            const canvas = document.getElementById('globalPointsChart');
            if (!canvas || !this.hasHistoryData) return;

            if (globalChart) {
                globalChart.destroy();
            }

            const pointsUnit = this.$t('pts');
            const datasets = this.leaderboard
                .filter(player => player.history && player.history.length > 0)
                .map(player => {
                    const playerColor = this.getPlayerColor(player.user);
                    return {
                        label: player.user,
                        data: player.history.map(h => ({
                            x: new Date(h.date),
                            y: h.total
                        })),
                        borderColor: playerColor,
                        backgroundColor: playerColor + '20',
                        borderWidth: 2,
                        pointRadius: 3,
                        tension: 0.25,
                        fill: false
                    };
                });

            globalChart = new Chart(canvas, {
                type: 'line',
                data: { datasets },
                options: {
                    responsive: true,
                    maintainAspectRatio: true,
                    interaction: {
                        mode: 'index',
                        intersect: false,
                    },
                    plugins: {
                        legend: {
                            display: true,
                            position: 'top',
                            labels: {
                                usePointStyle: true,
                                padding: 15
                            }
                        },
                        tooltip: {
                            callbacks: {
                                title: function(context) {
                                    const date = new Date(context[0].parsed.x);
                                    return date.toLocaleDateString(document.documentElement.lang || 'en-US', {
                                        year: 'numeric',
                                        month: 'short',
                                        day: 'numeric'
                                    });
                                },
                                label: function(context) {
                                    return `${context.dataset.label}: ${context.parsed.y.toFixed(3)} ${pointsUnit}`;
                                }
                            }
                        }
                    },
                    scales: {
                        x: {
                            type: 'time',
                            time: {
                                unit: 'month',
                                displayFormats: {
                                    month: 'MMM yyyy'
                                }
                            },
                            ticks: {
                                callback: function(value) {
                                    return new Date(value).toLocaleDateString(
                                        document.documentElement.lang || 'en-US',
                                        { year: 'numeric', month: 'short' }
                                    );
                                }
                            },
                            title: {
                                display: true,
                                text: this.$t('Date')
                            }
                        },
                        y: {
                            beginAtZero: true,
                            ticks: {
                                precision: 0
                            },
                            title: {
                                display: true,
                                text: this.$t('Points')
                            }
                        }
                    }
                }
            });
        },

    },
};