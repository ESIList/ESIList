import { fetchAchievements, fetchLeaderboard, fetchPlayerHistory } from '../content.js';
import { localize } from '../util.js';
import { calculatePlayerAchievements } from '../achievements.mjs';
import Spinner from '../components/Spinner.js';
import tags from "../components/List/Tags.js";
import filterRegistry, { resolveFilter } from "../components/List/Filters.js";
import { store } from '../main.js';
import { getLevelRoute, getPlayerRoute } from '../route-paths.mjs';


let chart = null;
let globalChart = null;

function normalizeLeaderboardFilter(value) {
    return String(value).trim().toLowerCase();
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
        loadError: false,
        activePlayerSection: 'main',
        activeTagId: '',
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
                        <tr v-if="hasHistoryData">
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
                        <section class="player-profile-card">
                            <div class="player-avatar" aria-hidden="true">{{ entry.user.slice(0, 2).toUpperCase() }}</div>
                            <div class="player-identity">
                                <p class="leaderboard-eyebrow">{{ $t('Player profile') }}</p>
                                <h1>{{ entry.user }}</h1>
                                <span class="player-rank-badge">#{{ selected + 1 }} {{ $t('Rank') }}</span>
                            </div>
                            <div class="player-total-card">
                                <span>{{ $t('Total points') }}</span>
                                <strong>{{ localize(entry.total) }}</strong>
                                <small>{{ $t('Level points') }}: {{ localize(entry.levelPoints) }}</small>
                            </div>
                        </section>

                        <div class="player-stat-grid">
                            <div>
                                <span>{{ $t('Verified levels') }}</span>
                                <strong>{{ entry.verified.length }}</strong>
                            </div>
                            <div>
                                <span>{{ $t('Completed levels') }}</span>
                                <strong>{{ entry.completed.length }}</strong>
                            </div>
                            <div>
                                <span>{{ $t('Progress entries') }}</span>
                                <strong>{{ entry.progressed.length }}</strong>
                            </div>
                            <div>
                                <span>{{ $t('Achievement points') }}</span>
                                <strong>{{ localize(entry.achievementPoints) }}</strong>
                            </div>
                        </div>

                        <section class="player-achievements" aria-labelledby="player-achievements-heading">
                            <div class="player-achievements-heading">
                                <h2 id="player-achievements-heading">{{ $t('Achievements') }}</h2>
                            </div>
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
                        </section>

                        <div class="graph-container" v-if="entry.total > 0 && pointsOverTime.length > 0">
                            <canvas id="pointsChart"></canvas>
                        </div>
                        <section class="player-detail-navigation">
                            <div class="player-detail-heading">
                                <div>
                                    <p class="leaderboard-eyebrow">{{ $t('Level browser') }}</p>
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
                                    <button type="button" v-if="tagButtons.length" :class="{ active: activeBrowserGroup === 'tags' }" @click="setBrowserGroup('tags')">{{ $t('Tags') }}</button>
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

                                <div v-else-if="activeBrowserGroup === 'tags' && tagButtons.length" class="player-detail-filter-grid">
                                        <button
                                            v-for="tag in tagButtons"
                                            :key="tag.id"
                                            type="button"
                                            :class="{ active: activePlayerSection === 'tag' && activeTagId === tag.id }"
                                            @click="setTagSection(tag.id)"
                                        >
                                            {{ $t(tag.name) }}
                                            <small>{{ tag.count }}</small>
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

        entryAchievements() {
            return calculatePlayerAchievements(
                this.achievementData,
                this.entry,
                this.entry?.baseRank,
                this.totalLevelCount,
            );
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

        tagButtons() {
            if (!Array.isArray(this.allLevels)) return [];
            const counts = new Map();
            this.allLevels.forEach((level) => {
                if (!Array.isArray(level.tags)) return;
                level.tags.forEach((raw) => {
                    const id = String(raw).trim();
                    if (!id) return;
                    const key = id.toLowerCase();
                    if (!counts.has(key)) counts.set(key, { id: key, name: id, count: 0 });
                    counts.get(key).count++;
                });
            });
            const registered = tags
                .filter((tag) => counts.has(String(tag.id).toLowerCase()))
                .map((tag) => ({ ...counts.get(String(tag.id).toLowerCase()), id: String(tag.id).toLowerCase(), name: tag.name }));
            const registeredIds = new Set(registered.map((tag) => tag.id));
            const extras = [...counts.values()].filter((tag) => !registeredIds.has(tag.id))
                .sort((a, b) => a.name.localeCompare(b.name));
            return [...registered, ...extras];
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
            if (this.activePlayerSection === 'tag') {
                const tag = this.tagButtons.find((item) => item.id === this.activeTagId);
                return tag ? this.$t(tag.name) : this.$t('Tags');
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
            if (this.activePlayerSection === 'tag') {
                return this.allLevels
                    .filter((level) => Array.isArray(level.tags) && level.tags.some((raw) =>
                        String(raw).trim().toLowerCase() === this.activeTagId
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
            this.activeTagId = '';
            this.activeFilterId = '';
            this.activeBrowserGroup = 'recommendations';
        },
        showingGlobalGraph(newVal) {
            if (newVal) {
                this.$nextTick(this.renderGlobalChart);
            } else {
                this.$nextTick(this.renderChart);
            }
        },

        selected() {
            if (!this.showingGlobalGraph) {
                this.$nextTick(this.renderChart);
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
            const achievements = await fetchAchievements();
            if (!achievements) throw new Error('Achievement data could not be loaded.');
            const [leaderboard, err, allLevels, totalLevelCount] = await fetchLeaderboard(undefined, achievements);
            this.achievementData = achievements;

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
            return this.playerColors[playerName] || '#999999';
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
            this.activeTagId = '';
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
            this.activeTagId = '';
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
            } else if (group === 'tags' && this.activePlayerSection !== 'tag') {
                this.activePlayerSection = 'tag';
                this.activeTagId = this.tagButtons.length ? this.tagButtons[0].id : '';
            }
        },

        setFilterSection(filterId) {
            this.activePlayerSection = 'filter';
            this.activeFilterId = filterId;
            this.activeTagId = '';
        },

        setTagSection(tagId) {
            this.activePlayerSection = 'tag';
            this.activeTagId = tagId;
            this.activeFilterId = '';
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