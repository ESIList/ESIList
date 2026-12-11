import { fetchList } from '../content.js?v=daily-roulette-achievements-1';
import { getThumbnailFromId, getYoutubeIdFromUrl } from '../util.js';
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
} from '../roulette-state.mjs';
import { recordsApiUrl } from '../admin/config.js';
import { store } from '../main.js?v=daily-roulette-achievements-1';

import Spinner from '../components/Spinner.js';
import Btn from '../components/Btn.js';
import filterRegistry, { normalizeFilterId } from '../components/List/Filters.js';

const STATS_STORAGE_KEY = 'roulette-stats';

function emptyStats() {
    return {
        sessionsStarted: 0,
        levelsAttempted: 0,
        levelsCompleted: 0,
        bestPercentage: 0,
        currentStreak: 0,
        bestStreak: 0,
    };
}

function normalizeStats(value) {
    const empty = emptyStats();
    if (!value || typeof value !== 'object') return null;
    for (const key of Object.keys(empty)) {
        if (!Number.isSafeInteger(value[key]) || value[key] < 0) return null;
    }
    if (
        value.bestPercentage > 100 ||
        value.levelsCompleted > value.levelsAttempted ||
        value.currentStreak > value.levelsCompleted ||
        value.bestStreak > value.levelsCompleted ||
        value.currentStreak > value.bestStreak
    ) return null;
    return Object.fromEntries(Object.keys(empty).map((key) => [key, value[key]]));
}

export default {
    components: { Spinner, Btn },
    template: `
        <main v-if="loading">
            <Spinner></Spinner>
        </main>
        <main v-else class="page-roulette" :class="{ 'roulette-playing': isPlaying }">
            <div class="sidebar">
                <p class="type-label-md" style="color: #aaa">
                    {{ $t('Shameless copy of the Extreme Demon Roulette by') }} <a href="https://matcool.github.io/extreme-demon-roulette/" target="_blank">matcool</a>.
                </p>
                <form class="options">
                    <div class="roulette-filters">
                        <label for="roulette-mode">{{ $t('Roulette mode') }}</label>
                        <select id="roulette-mode" v-model="mode" :disabled="isActive">
                            <option value="practice">{{ $t('Normal') }}</option>
                            <option value="single">{{ $t('Single draw') }}</option>
                            <option value="daily">{{ $t('Daily challenge') }}</option>
                        </select>
                        <p class="type-label-md">{{ modeDescription }}</p>
                        <p v-if="mode === 'daily'" class="type-label-md">
                            {{ $t('Daily challenge date (UTC): {date}', { date: challengeDate || dailyDate }) }}
                        </p>
                    </div>
                    <div class="check">
                        <input type="checkbox" id="main" value="Main List" v-model="useMainList" :disabled="customRange" @change="updateRankRange">
                        <label for="main">{{ $t('Main List') }}</label>
                    </div>
                    <div class="check">
                        <input type="checkbox" id="extended" value="Extended List" v-model="useExtendedList" :disabled="customRange" @change="updateRankRange">
                        <label for="extended">{{ $t('Extended List') }}</label>
                    </div>
                    <div class="check">
                        <input type="checkbox" id="custom-range" v-model="customRange" @change="onCustomRangeChange">
                        <label for="custom-range">{{ $t('Custom') }}</label>
                    </div>
                    <div class="roulette-filters">
                        <label for="roulette-filter">{{ $t('Gameplay filter') }}</label>
                        <select id="roulette-filter" v-model="selectedFilter">
                            <option value="">{{ $t('All filters') }}</option>
                            <option v-for="filter in filterOptions" :key="filter.id" :value="filter.id">{{ $t(filter.name) }}</option>
                        </select>

                        <div class="rank-range" v-if="customRange">
                            <label>{{ $t('Custom rank range') }}</label>
                            <input
                                v-model="minRank"
                                type="number"
                                min="1"
                                max="150"
                                step="1"
                                inputmode="numeric"
                                :aria-label="$t('Minimum rank')"
                                :placeholder="$t('From')"
                            >
                            <input
                                v-model="maxRank"
                                type="number"
                                min="1"
                                max="150"
                                step="1"
                                inputmode="numeric"
                                :aria-label="$t('Maximum rank')"
                                :placeholder="$t('To')"
                            >
                        </div>
                        <p class="type-label-md" v-if="customRange">{{ $t('Custom uses this range instead of Main/Extended.') }}</p>
                    </div>
                    <Btn @click.native.prevent="onStart">{{ levels.length === 0 ? $t('Start') : $t('Restart')}}</Btn>
                </form>
                <p class="type-label-md" style="color: #aaa">
                    {{ $t('The roulette saves automatically.') }}
                </p>
                <form class="save">
                    <p>{{ $t('Manual Load/Save') }}</p>
                    <div class="btns">
                        <Btn @click.native.prevent="onImport">{{ $t('Import') }}</Btn>
                        <Btn :disabled="levels.length === 0" @click.native.prevent="onExport">{{ $t('Export') }}</Btn>
                    </div>
                </form>
            </div>
            <section class="levels-container">
                <div class="levels">
                    <section class="roulette-stats" aria-labelledby="roulette-stats-title">
                        <div class="roulette-stats-heading">
                            <h2 id="roulette-stats-title">{{ $t('Roulette statistics') }}</h2>
                            <div class="roulette-stats-actions">
                                <Btn v-if="levels.length > 0 && mode === 'single'" @click.native.prevent="onShare">{{ $t('Copy share link') }}</Btn>
                                <Btn @click.native.prevent="clearStats">{{ $t('Reset statistics') }}</Btn>
                            </div>
                        </div>
                        <dl>
                            <div><dt>{{ $t('Sessions started') }}</dt><dd>{{ stats.sessionsStarted }}</dd></div>
                            <div><dt>{{ $t('Levels attempted') }}</dt><dd>{{ stats.levelsAttempted }}</dd></div>
                            <div><dt>{{ $t('Levels completed at 100%') }}</dt><dd>{{ stats.levelsCompleted }}</dd></div>
                            <div><dt>{{ $t('Best percentage') }}</dt><dd>{{ stats.bestPercentage }}%</dd></div>
                            <div><dt>{{ $t('Current perfect streak') }}</dt><dd>{{ stats.currentStreak }}</dd></div>
                            <div><dt>{{ $t('Best perfect streak') }}</dt><dd>{{ stats.bestStreak }}</dd></div>
                        </dl>
                    </section>
                    <template v-if="levels.length > 0">
                        <!-- Completed Levels -->
                        <div class="level" v-for="(level, i) in levels.slice(0, progression.length)" :key="level.id">
                            <a :href="level.video" class="video">
                                <img :src="getThumbnailFromId(getYoutubeIdFromUrl(level.video))" alt="">
                            </a>
                            <div class="meta">
                                <p>#{{ level.rank }}</p>
                                <h2>{{ level.name }}</h2>
                                <p v-if="mode === 'single' || (mode === 'daily' && targets.length)">{{ $t('Target: {percent}%', { percent: mode === 'single' ? target : targets[i] }) }}</p>
                                <p style="color: #00b54b; font-weight: 700">{{ progression[i] }}%</p>
                            </div>
                        </div>
                        <!-- Current Level -->
                        <div class="level" v-if="!hasCompleted">
                            <a :href="currentLevel.video" target="_blank" class="video">
                                <img :src="getThumbnailFromId(getYoutubeIdFromUrl(currentLevel.video))" alt="">
                            </a>
                            <div class="meta">
                                <p>#{{ currentLevel.rank }}</p>
                                <h2>{{ currentLevel.name }}</h2>
                                <p>{{ currentLevel.id }}</p>
                                <p v-if="mode === 'single' || mode === 'daily'">{{ $t('Target: {percent}%', { percent: mode === 'single' ? target : currentTarget }) }}</p>
                            </div>
                            <form class="actions" v-if="!givenUp">
                                <input type="number" v-model="percentage" :placeholder="placeholder" :min="minimumPercentage" max=100>
                                <Btn @click.native.prevent="onDone">{{ $t('Done') }}</Btn>
                                <Btn @click.native.prevent="onGiveUp" style="background-color: #e91e63;">{{ $t('Give Up') }}</Btn>
                            </form>
                        </div>
                        <!-- Results -->
                        <div v-if="givenUp || hasCompleted" class="results">
                            <h1>{{ $t('Results') }}</h1>
                            <p>{{ $t('Number of levels: {count}', { count: progression.length }) }}</p>
                            <p>{{ $t('Highest percent: {percent}%', { percent: highestPercentage }) }}</p>
                            <Btn v-if="mode === 'practice' && currentPercentage < 99 && !hasCompleted" @click.native.prevent="showRemainingLevels">{{ $t('Show remaining levels') }}</Btn>
                        </div>
                        <!-- Remaining Levels -->
                        <template v-if="mode === 'practice' && givenUp && showRemaining">
                            <div class="level" v-for="(level, i) in levels.slice(progression.length + 1, levels.length - currentPercentage + progression.length)" :key="level.id">
                                <a :href="level.video" target="_blank" class="video">
                                    <img :src="getThumbnailFromId(getYoutubeIdFromUrl(level.video))" alt="">
                                </a>
                                <div class="meta">
                                    <p>#{{ level.rank }}</p>
                                    <h2>{{ level.name }}</h2>
                                    <p style="color: #d50000; font-weight: 700">{{ currentPercentage + 2 + i }}%</p>
                                </div>
                            </div>
                        </template>
                    </template>
                </div>
            </section>
            <div class="toasts-container">
                <div class="toasts">
                    <div v-for="toast in toasts" class="toast">
                        <p>{{ toast }}</p>
                    </div>
                </div>
            </div>
        </main>
    `,
    data: () => ({
        loading: false,
        levels: [],
        progression: [], // list of percentages completed
        mode: 'practice',
        target: null,
        targets: [],
        challengeDate: null,
        percentage: undefined,
        givenUp: false,
        showRemaining: false,
        useMainList: true,
        useExtendedList: true,
        customRange: false,
        selectedFilter: '',
        minRank: 1,
        maxRank: 150,
        stats: emptyStats(),
        filterOptions: filterRegistry,
        toasts: [],
        fileInput: undefined,
    }),
    async mounted() {
        // Create File Input
        this.fileInput = document.createElement('input');
        this.fileInput.type = 'file';
        this.fileInput.multiple = false;
        this.fileInput.accept = '.json';
        this.fileInput.addEventListener('change', this.onImportUpload);

        const sharedRoulette = this.$route.query.roulette;
        this.restoreStats();
        if (sharedRoulette !== undefined) {
            this.loading = true;
            if (typeof sharedRoulette === 'string') {
                await this.restoreSharedRoulette(sharedRoulette);
            } else {
                this.showToast(this.$t('Invalid roulette share link.'));
            }
            this.loading = false;
        } else {
            this.restoreSavedRoulette();
        }
    },
    beforeUnmount() {
        this.fileInput?.removeEventListener('change', this.onImportUpload);
    },
    computed: {
        modeLabel() {
            const labels = {
                practice: 'Normal',
                single: 'Single draw',
                daily: 'Daily challenge',
            };
            return this.$t(labels[this.mode]);
        },
        modeDescription() {
            const descriptions = {
                practice: 'Normal mode draws up to 100 random matching levels, requiring a higher percentage on each level.',
                single: 'Single draw picks one random matching level and a random minimum target from 1% to 100%.',
                daily: 'Daily roulette draws the same levels and random percentage targets for everyone using the same filters each day.',
            };
            return this.$t(descriptions[this.mode]);
        },
        dailyDate() {
            return new Date().toISOString().slice(0, 10);
        },
        currentLevel() {
            return this.levels[this.progression.length];
        },
        currentPercentage() {
            return this.progression[this.progression.length - 1] || 0;
        },
        highestPercentage() {
            return this.progression.length ? Math.max(...this.progression) : 0;
        },
        placeholder() {
            return this.$t('At least {percent}%', { percent: this.minimumPercentage });
        },
        minimumPercentage() {
            if (this.mode === 'practice') return this.currentPercentage + 1;
            if (this.mode === 'single' && this.target !== null) return this.target;
            if (this.mode === 'daily' && this.targets.length) return this.currentTarget;
            return 1;
        },
        currentTarget() {
            return this.targets[this.progression.length] || 1;
        },
        hasCompleted() {
            if (this.levels.length === 0) return false;
            if (this.mode === 'daily' && this.targets.length) {
                return hasCompletedDailyChallenge(this.targets, this.progression, this.levels.length);
            }
            if (this.progression.length === this.levels.length) return true;
            return this.mode === 'practice' && this.currentPercentage >= 100;
        },
        isActive() {
            return (
                this.progression.length > 0 &&
                !this.givenUp &&
                !this.hasCompleted
            );
        },
        isPlaying() {
            return this.levels.length > 0 && !this.givenUp && !this.hasCompleted;
        },
    },
    methods: {
        getThumbnailFromId,
        getYoutubeIdFromUrl,
        restoreStats() {
            try {
                const savedStats = localStorage.getItem(STATS_STORAGE_KEY);
                if (!savedStats) return;
                const parsed = normalizeStats(JSON.parse(savedStats));
                if (!parsed) throw new Error('Stored roulette statistics are invalid.');
                this.stats = parsed;
            } catch (error) {
                console.error('Failed to restore roulette statistics.', error);
                this.showToast(this.$t('Saved roulette statistics could not be loaded.'));
            }
        },
        restoreSavedRoulette() {
            try {
                const savedRoulette = localStorage.getItem('roulette');
                if (!savedRoulette) return;
                const session = normalizeRouletteSession(JSON.parse(savedRoulette));
                if (!session) throw new Error('Stored roulette session is invalid.');
                this.applySession(session);
            } catch (error) {
                console.error('Failed to restore saved roulette.', error);
                this.showToast(this.$t('Saved roulette could not be loaded.'));
            }
        },
        applySettings(settings) {
            this.useMainList = settings.useMainList;
            this.useExtendedList = settings.useExtendedList;
            this.customRange = settings.customRange;
            this.selectedFilter = settings.selectedFilter;
            this.minRank = settings.minRank;
            this.maxRank = settings.maxRank;
        },
        applySession(session) {
            this.levels = session.levels;
            this.progression = session.progression;
            this.mode = session.mode;
            this.target = session.target;
            this.targets = session.targets;
            this.challengeDate = session.challengeDate;
            this.applySettings(session.settings);
            this.givenUp = session.givenUp;
            this.showRemaining = session.showRemaining;
            this.percentage = undefined;
        },
        async restoreSharedRoulette(value) {
            const shared = parseRouletteShareValue(value);
            if (!shared) {
                this.showToast(this.$t('Invalid roulette share link.'));
                return;
            }

            try {
                const fullList = await fetchList();
                if (!fullList) throw new Error('The level list could not be loaded.');
                const levelsById = new Map(
                    fullList
                        .filter(([level]) => level)
                        .map(([level], index) => [
                            String(level.id),
                            {
                                id: String(level.id),
                                rank: index + 1,
                                name: level.name,
                                video: level.verification || '',
                            },
                        ]),
                );
                const levels = shared.ids.map((id) => levelsById.get(id));
                if (levels.some((level) => !level)) {
                    this.showToast(this.$t('Some levels in this shared roulette are no longer available.'));
                    return;
                }

                const session = normalizeRouletteSession({
                    mode: shared.mode,
                    settings: shared.settings,
                    levels,
                    progression: shared.progression,
                    target: shared.target,
                    targets: shared.targets,
                    challengeDate: shared.challengeDate,
                    givenUp: shared.givenUp,
                    showRemaining: shared.showRemaining,
                });
                if (!session) throw new Error('Shared roulette data is invalid.');
                this.applySession(session);
                this.save();
            } catch (error) {
                console.error('Failed to load shared roulette.', error);
                this.showToast(this.$t('Shared roulette could not be loaded.'));
            }
        },
        getSettings() {
            return {
                useMainList: this.useMainList,
                useExtendedList: this.useExtendedList,
                customRange: this.customRange,
                selectedFilter: this.selectedFilter,
                minRank: this.minRank,
                maxRank: this.maxRank,
            };
        },
        updateRankRange() {
            if (this.customRange) return;

            if (this.useMainList && this.useExtendedList) {
                this.minRank = 1;
                this.maxRank = 150;
            } else if (this.useMainList) {
                this.minRank = 1;
                this.maxRank = 75;
            } else if (this.useExtendedList) {
                this.minRank = 76;
                this.maxRank = 150;
            } else {
                this.minRank = '';
                this.maxRank = '';
            }
        },
        onCustomRangeChange() {
            if (!this.customRange) {
                this.updateRankRange();
            }
        },
        async onStart() {
            if (this.isActive) {
                this.showToast(this.$t('Give up before starting a new roulette.'));
                return;
            }

            if (!this.customRange && !this.useMainList && !this.useExtendedList) {
                this.showToast(this.$t('Choose at least one list.'));
                return;
            }

            const minRank = this.minRank === '' ? 1 : Number(this.minRank);
            const maxRank = this.maxRank === '' ? 150 : Number(this.maxRank);
            if (
                !Number.isInteger(minRank) ||
                !Number.isInteger(maxRank) ||
                minRank < 1 ||
                maxRank > 150 ||
                minRank > maxRank
            ) {
                this.showToast(this.$t('Enter a valid rank range between 1 and 150.'));
                return;
            }

            this.loading = true;
            try {
                const fullList = await fetchList();
                if (!fullList || fullList.some(([_, err]) => err)) {
                    this.showToast(
                        this.$t("List is currently broken. Wait until it's fixed to start a roulette."),
                    );
                    return;
                }

                const list = fullList
                    .map(([level], index) => ({
                        rank: index + 1,
                        id: level.id,
                        name: level.name,
                        video: level.verification,
                        filters: Array.isArray(level.filters) ? level.filters : [],
                    }))
                    .filter((level) => {
                        const inSelectedList =
                            this.customRange ||
                            (level.rank <= 75 && this.useMainList) ||
                            (level.rank > 75 && level.rank <= 150 && this.useExtendedList);
                        if (!inSelectedList || level.rank < minRank || level.rank > maxRank) {
                            return false;
                        }
                        return !this.selectedFilter || level.filters.some(
                            (filter) => normalizeFilterId(filter) === this.selectedFilter,
                        );
                    })
                    .map(({ rank, id, name, video }) => ({ rank, id, name, video }));

                if (list.length === 0) {
                    this.showToast(this.$t('No levels match the selected options.'));
                    return;
                }

                const seed = [
                    this.dailyDate,
                    minRank,
                    maxRank,
                    this.selectedFilter,
                    this.useMainList,
                    this.useExtendedList,
                    this.customRange,
                ].join('|');
                this.levels = drawRouletteLevels(list, this.mode, seed);
                this.target = this.mode === 'single' ? drawRouletteTarget() : null;
                this.targets = this.mode === 'daily' ? drawRouletteTargets(this.levels, seed) : [];
                this.challengeDate = this.mode === 'daily' ? this.dailyDate : null;
                this.showRemaining = false;
                this.givenUp = false;
                this.progression = [];
                this.percentage = undefined;
                this.stats.sessionsStarted++;
                this.saveStats();
                this.save();
            } catch (error) {
                console.error('Failed to start roulette.', error);
                this.showToast(this.$t('Failed to start roulette.'));
            } finally {
                this.loading = false;
            }
        },
        save() {
            try {
                localStorage.setItem('roulette', JSON.stringify({
                    mode: this.mode,
                    levels: this.levels,
                    progression: this.progression,
                    target: this.target,
                    targets: this.targets,
                    challengeDate: this.challengeDate,
                    settings: this.getSettings(),
                    givenUp: this.givenUp,
                    showRemaining: this.showRemaining,
                }));
            } catch (error) {
                console.error('Failed to save roulette.', error);
                this.showToast(this.$t('Roulette could not be saved.'));
                return;
            }
            this.updateShareQuery();
        },
        updateShareQuery() {
            if (this.$route.query.roulette === undefined) return;
            try {
                const query = { ...this.$route.query };
                query.roulette = createRouletteShareValue({
                    mode: this.mode,
                    settings: this.getSettings(),
                    levels: this.levels,
                    progression: this.progression,
                    target: this.target,
                    targets: this.targets,
                    challengeDate: this.challengeDate,
                    givenUp: this.givenUp,
                    showRemaining: this.showRemaining,
                });
                this.$router.replace({ path: this.$route.path, query });
            } catch (error) {
                console.error('Failed to update roulette share URL.', error);
                this.showToast(this.$t('Roulette share URL could not be updated.'));
            }
        },
        saveStats() {
            try {
                localStorage.setItem(STATS_STORAGE_KEY, JSON.stringify(this.stats));
            } catch (error) {
                console.error('Failed to save roulette statistics.', error);
                this.showToast(this.$t('Roulette statistics could not be saved.'));
            }
        },
        recordAttempt(percentage) {
            this.stats = updateRouletteStats(this.stats, percentage);
            this.saveStats();
        },
        onDone() {
            if (this.percentage === undefined || this.percentage === '') return;
            const percentage = Number(this.percentage);
            if (
                !Number.isInteger(percentage) ||
                percentage < this.minimumPercentage ||
                percentage > 100
            ) {
                this.showToast(this.$t('Invalid percentage.'));
                return;
            }

            this.recordAttempt(percentage);
            this.progression.push(percentage);
            this.percentage = undefined;

            this.save();
            if (this.mode === 'daily' && this.hasCompleted) this.recordDailyChallengeCompletion();
        },
        async recordDailyChallengeCompletion() {
            if (!this.challengeDate || !hasCompletedDailyChallenge(this.targets, this.progression, this.levels.length)) {
                this.showToast(this.$t('This saved Daily challenge cannot be counted. Start a new challenge to earn a completion.'));
                return;
            }
            if (store.account.role !== 'user' || !store.account.token) {
                this.showToast(this.$t('Sign in and link your approved player profile to count this completion.'));
                return;
            }
            try {
                const response = await fetch(`${recordsApiUrl}/api/account/daily-challenges`, {
                    method: 'POST',
                    headers: {
                        Authorization: `Bearer ${store.account.token}`,
                        'Content-Type': 'application/json',
                    },
                    body: JSON.stringify({ date: this.challengeDate }),
                });
                const result = await response.json();
                if (!response.ok) {
                    if (response.status === 401 || response.status === 403) {
                        throw new Error(this.$t('Sign in and link your approved player profile to count this completion.'));
                    }
                    throw new Error(result.error || this.$t('Daily challenge completion could not be counted.'));
                }
                this.showToast(result.recorded
                    ? this.$t('Daily challenge completion counted toward achievements ({count}).', { count: result.count })
                    : this.$t('This daily challenge has already been counted.'));
            } catch (error) {
                console.error('Failed to record daily challenge completion.', error);
                this.showToast(error.message || this.$t('Daily challenge completion could not be counted.'));
            }
        },
        onGiveUp() {
            this.givenUp = true;
            this.stats = recordRouletteAbandonment(this.stats);
            this.saveStats();
            this.save();
        },
        showRemainingLevels() {
            this.showRemaining = true;
            this.save();
        },
        onImport() {
            if (
                this.isActive &&
                !window.confirm(this.$t('This will overwrite the currently running roulette. Continue?'))
            ) {
                return;
            }

            this.fileInput.showPicker();
        },
        async onImportUpload() {
            if (this.fileInput.files.length === 0) return;

            const file = this.fileInput.files[0];

            if (file.type !== 'application/json') {
                this.showToast(this.$t('Invalid file.'));
                return;
            }

            try {
                const session = normalizeRouletteSession(JSON.parse(await file.text()));
                if (!session || session.levels.length === 0) {
                    this.showToast(this.$t('Invalid file.'));
                    return;
                }

                this.applySession(session);
                this.save();
            } catch {
                this.showToast(this.$t('Invalid file.'));
                return;
            }
        },
        onExport() {
            const file = new Blob([JSON.stringify({
                mode: this.mode,
                levels: this.levels,
                progression: this.progression,
                target: this.target,
                targets: this.targets,
                challengeDate: this.challengeDate,
                settings: this.getSettings(),
                givenUp: this.givenUp,
                showRemaining: this.showRemaining,
            })], { type: 'application/json' });
            const a = document.createElement('a');
            a.href = URL.createObjectURL(file);
            a.download = 'tsl_roulette';
            a.click();
            URL.revokeObjectURL(a.href);
        },
        async onShare() {
            try {
                const shared = createRouletteShareValue({
                    mode: this.mode,
                    settings: this.getSettings(),
                    levels: this.levels,
                    progression: this.progression,
                    target: this.target,
                    targets: this.targets,
                    challengeDate: this.challengeDate,
                    givenUp: this.givenUp,
                    showRemaining: this.showRemaining,
                });
                const url = new URL(window.location.href);
                url.searchParams.set('roulette', shared);
                await navigator.clipboard.writeText(url.toString());
                this.showToast(this.$t('Share link copied.'));
            } catch (error) {
                console.error('Failed to copy roulette share link.', error);
                this.showToast(this.$t('Could not copy share link.'));
            }
        },
        clearStats() {
            if (!window.confirm(this.$t('Reset roulette statistics?'))) return;
            this.stats = emptyStats();
            this.saveStats();
        },
        showToast(msg) {
            this.toasts.push(msg);
            setTimeout(() => {
                this.toasts.shift();
            }, 3000);
        },
    },
};
