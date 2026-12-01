import { store } from "../main.js";
import { embed } from "../util.js";
import { score } from "../score.js";
import { fetchEditors, fetchList } from "../content.js";

import Spinner from "../components/Spinner.js";
import LevelAuthors from "../components/List/LevelAuthors.js";
import tags from "../components/List/Tags.js";
import filterRegistry, { normalizeFilterId, resolveFilter } from "../components/List/Filters.js";
import { findLevelIndexBySlug, getLevelRoute, getPlayerRoute } from "../route-paths.mjs";

const roleIconMap = {
    owner: "crown",
    admin: "user-gear",
    helper: "user-shield",
    dev: "code",
    trial: "user-lock",
};

export default {
    components: { Spinner, LevelAuthors },
    template: `
        <main v-if="loading">
            <Spinner></Spinner>
        </main>
        <main v-else class="page-list" :class="{ 'mobile-details-open': mobileDetailsOpen }">
            <div class="list-container">
                <div class="list-heading">
                    <div>
                        <p class="list-eyebrow">{{ $t('ESILIST RANKING') }}</p>
                        <h1>{{ $t('Levels') }}</h1>
                    </div>
                    <div class="list-heading-actions">
                        <span class="list-count">{{ filteredList.length }} / {{ list.length }}</span>
                    </div>
                </div>
                <p class="mobile-list-hint">{{ $t('Scroll the ranking and select a level to see its details.') }}</p>
                <div class="search-row">
                    <input
                        v-model="search"
                        class="level-search type-label-lg"
                        type="text"
                        :placeholder="$t('🔍 Search levels...')"
                    />
                    <div class="filter-wrapper">
                        <button
                            class="filter-button type-label-lg"
                            :class="{ active: activeFilterCount > 0 }"
                            @click.stop="showFilters = !showFilters"
                            :aria-label="$t('Filters')"
                            :title="$t('Filters')"
                        >
                            <span>⛃ {{ $t('Filter') }}</span>
                            <span v-if="activeFilterCount" class="filter-count">{{ activeFilterCount }}</span>
                        </button>

                        <div class="filter-panel" v-if="showFilters" @click.stop>
                            <div class="filter-panel-header">
                                <span class="type-title-sm">{{ $t('Filters') }}</span>
                                <button
                                    v-if="activeFilterCount"
                                    class="filter-clear"
                                    @click="clearFilters"
                                >{{ $t('Clear') }}</button>
                            </div>
                            <div class="filter-options" v-if="availableFilters.length">
                                <button
                                    v-for="f in availableFilters"
                                    :key="f.id"
                                    class="filter-chip"
                                    :class="{
                                        selected: isFilterSelected(f.id),
                                        excluded: isFilterExcluded(f.id),
                                        empty: f.count === 0
                                    }"
                                    @click="toggleFilter(f.id)"
                                    :title="isFilterExcluded(f.id) ? $t('Excluded: click to remove') : isFilterSelected(f.id) ? $t('Click again to exclude') : $t('Click to include')"
                                >
                                    {{ $t(f.name) }}
                                    <span class="filter-chip-count">{{ f.count }}</span>
                                </button>
                            </div>
                            <p v-else class="no-results">{{ $t('No filters available yet.') }}</p>
                        </div>
                    </div>
                </div>

                <table class="list" v-if="list">
                    <tr v-for="item in filteredList" :key="item.index">
                        <td class="rank">
                            <p v-if="item.index + 1 <= 150" class="type-label-lg">#{{ item.index + 1 }}</p>
                            <p v-else class="type-label-lg">{{ $t('Legacy') }}</p>
                        </td>
                        <td class="level" :class="{ 'active': selected == item.index, 'error': !item.level }">
                            <button @click="selectLevel(item.index)">
                                <span class="type-label-lg">{{ item.level?.name || $t('Error ({error}.json)', { error: item.err }) }}</span>
                                <span v-if="item.level" class="level-row-hint">{{ $t('View level details') }} <span aria-hidden="true">→</span></span>
                            </button>
                        </td>
                    </tr>
                </table>
                <p v-if="(search || activeFilterCount) && filteredList.length === 0" class="no-results">{{ $t('No levels found. Search by level name or by level placement (1, #1), or loosen the filters.') }}</p>
            </div>
            <div class="level-container">
                <button class="mobile-back-button" type="button" @click="backToList">
                    <span aria-hidden="true">←</span> {{ $t('Back to levels') }}
                </button>

                <div class="level" v-if="level">
                    <h1 class="level-title">
 
                        {{ level.name }}
                    </h1>
                    <p
                        v-if="level.subtitle"
                        class="level-subtitle"
                    >
                        – “{{ level.subtitle }}”
                    </p>
                    <LevelAuthors :author="level.author" :verifier="level.verifier"></LevelAuthors>

                    <div class="tags" v-if="level.tags && level.tags.length">
                        <button
                            v-for="tagName in level.tags"
                            :key="tagName"
                            class="tag clickable"
                            :style="tagStyle(tagName)"
                            @click="goToTag(tagName)"
                        >
                            {{ $t(getTagDisplayName(tagName)) }}
                        </button>
                    </div>

                    <iframe class="video" id="videoframe" :src="video" frameborder="0"></iframe>

                    <div class="level-filters" v-if="levelFilters.length">
                        <button
                            v-for="f in levelFilters"
                            :key="f.id"
                            class="filter-chip"
                            :class="{ selected: isFilterSelected(f.id), excluded: isFilterExcluded(f.id) }"
                            @click="toggleFilter(f.id)"
                            :title="$t('Click to include, click again to exclude')"
                        >
                            {{ $t(f.name) }}
                        </button>
                    </div>

                    <ul class="stats">
                        <li>
                            <div class="type-title-sm">{{ $t('Points when completed') }}</div>
                            <p>{{ score(selected + 1, 100, level.percentToQualify, list.length) }}</p>
                        </li>
                        <li v-if="qualificationPoints !== null">
                            <div class="type-title-sm">{{ $t('Points') }} ({{ qualificationPercent }}%)</div>
                            <p>{{ qualificationPoints }}</p>
                        </li>
                        <li>
                            <div class="type-title-sm">{{ $t('ID') }}</div>
                            <p>{{ level.id }}</p>
                        </li>
                        <li>
                            <div class="type-title-sm">{{ $t('AREDL Placement (on verification)') }}</div>
                            <p>{{ level.aredl }}</p>
                        </li>
                    </ul>
                    
                    <hr class="section-separator" />

                    <h2>{{ $t('Records') }}</h2>
                    <p v-if="selected + 1 <= 75"><strong>{{ level.percentToQualify }}%</strong> {{ $t('or better to qualify') }}</p>
                    <p v-else-if="selected + 1 <= 150"><strong>{{ Number(level.percentToQualify) > 0 ? level.percentToQualify : 100 }}%</strong> {{ $t('or better to qualify') }}</p>
                    <p v-else>{{ $t('This level does not accept new records.') }}</p>
                    <table class="records">
                        <tr v-for="record in level.records" class="record">
                            <td class="percent">
                                <div class="percent-wrapper">
                                    <p>{{ record.percent }}%</p>

                                    <router-link
                                        :to="getPlayerRoute(record.user)"
                                        class="profile-link"
                                    >
                                        <img
                                            src="/assets/profile.png"
                                            :alt="$t('Profile')"
                                            class="profile-icon"
                                        />
                                    </router-link>
                                </div>
                            </td>

                            
                            <td class="user">
                                <a target="_blank" class="type-label-lg">{{ record.user }}</a>

                                <span
                                    v-if="record.phrase"
                                    class="record-phrase"
                                >
                                    – “{{ record.phrase }}”
                                </span>
                            </td>

                            <td class="mobile">
                                <img v-if="record.mobile" :src="\`/assets/phone-landscape\${store.dark ? '-dark' : ''}.svg\`" :alt="$t('Mobile')">
                            </td>
                            <td class="hz">
                                <div class="hz-content">
                                    <a
                                        v-if="record.link && record.link !== 'No video'"
                                        :href="record.link"
                                        target="_blank"
                                        class="video-link"
                                        :aria-label="$t('Watch video')"
                                    >
                                        <img
                                            src="/assets/youtube.png"
                                            alt="YouTube"
                                            class="video-icon"
                                        />
                                    </a>

                                    <p>{{ record.hz }}Hz</p>
                                </div>
                            </td>

                        </tr>
                    </table>
                </div>

                <hr class="section-separator" />

                <h2 v-if="level.positionHistory && level.positionHistory.length">
                    {{ $t('Position History') }}
                </h2>

                <div class="position-history-cards type-label-lg" v-if="level.positionHistory && level.positionHistory.length">
                    
                    <!-- Column headers -->
                    <div class="history-card headers">
                        <div class="history-date">{{ $t('Date') }}</div>
                        <div class="history-change">{{ $t('Change') }}</div>
                        <div class="history-position">{{ $t('Position') }}</div>
                        <div class="history-reason">{{ $t('Reason') }}</div>
                    </div>

                    <!-- History entries -->
                    <div
                        v-for="entry in level.positionHistory.slice().reverse()"
                        :class="['history-card', {
                            'added': entry.change === null,
                            'up': entry.change > 0,
                            'down': entry.change < 0
                        }]"
                    >
                        <div class="history-date">{{ entry.date }}</div>
                        <div class="history-change">
                            <span v-if="entry.change === null">–</span>
                            <span v-else-if="entry.change > 0">🔼{{ entry.change }}</span>
                            <span v-else>🔽{{ Math.abs(entry.change) }}</span>
                        </div>
                        <div class="history-position">#{{ entry.position }}</div>
                        <div class="history-reason">{{ entry.reason }}</div>
                    </div>
                </div>


                <div v-else class="level" style="height: 100%; justify-content: center; align-items: center;">
                    <p>(ノಠ益ಠ)ノ彡┻━┻</p>
                </div>
            </div>

            <div class="meta-container">
                <div class="meta">
                    <div class="errors" v-show="errors.length > 0">
                        <p class="error" v-for="error of errors">{{ error }}</p>
                    </div>

                    <div class="og">
                        <p class="type-label-md">
                            {{ $t('Website layout made by') }}
                            <a href="https://tsl.pages.dev/" target="_blank">TheShittyList</a>
                        </p>
                    </div>

                    <template v-if="editors">
                        <h3>{{ $t('List Editors') }}</h3>
                        <ol class="editors">
                            <li v-for="editor in editors">
                                <img :src="\`/assets/\${roleIconMap[editor.role]}\${store.dark ? '-dark' : ''}.svg\`" :alt="editor.role">
                                <a v-if="editor.link" class="type-label-lg link" target="_blank" :href="editor.link">{{ editor.name }}</a>
                                <p v-else>{{ editor.name }}</p>
                            </li>
                        </ol>
                    </template>

                    <h3>{{ $t('Submission Requirements') }}</h3>
                    <p>{{ $t('Achieved the record without using hacks (FPS bypass is allowed).') }}</p>
                    <p>{{ $t('Record on the level listed on the site or unchanged SP copy.') }}</p>
                    <p>{{ $t('Video must include source audio or clicks/taps (no edited audio only).') }}</p>
                    <p>{{ $t("Show previous attempt and full death animation unless it's first attempt. Everyplay exempt.") }}</p>
                    <p>{{ $t('Show the endwall hit or record is invalidated.') }}</p>
                    <p>{{ $t('No secret or bug routes allowed.') }}</p>
                    <p>{{ $t('No easy modes – only unmodified level qualifies.') }}</p>
                    <p>{{ $t('Legacy levels are always accepted.') }}</p>
                </div>
            </div>
        </main>
    `,
    data: () => ({
        list: [],
        editors: [],
        loading: true,
        selected: 0,
        mobileDetailsOpen: false,
        errors: [],
        search: "",
        selectedFilters: [],
        excludedFilters: [],
        showFilters: false,
        roleIconMap,
        store,
    }),
    computed: {
        // All filters for the menu: registered ones first (in registry order),
        // then any filter found in level data that isn't registered, sorted A-Z.
        // `count` = how many levels have that filter.
        availableFilters() {
            const counts = new Map();
            const names = new Map();
            for (const [level] of this.list) {
                if (!level || !Array.isArray(level.filters)) continue;
                const seen = new Set();
                for (const raw of level.filters) {
                    const f = resolveFilter(raw);
                    if (seen.has(f.id)) continue;
                    seen.add(f.id);
                    counts.set(f.id, (counts.get(f.id) || 0) + 1);
                    names.set(f.id, f.name);
                }
            }

            const result = filterRegistry.map((f) => ({
                id: f.id,
                name: f.name,
                count: counts.get(f.id) || 0,
            }));

            const registeredIds = new Set(filterRegistry.map((f) => f.id));
            const extras = [...counts.keys()]
                .filter((id) => !registeredIds.has(id))
                .sort()
                .map((id) => ({ id, name: names.get(id), count: counts.get(id) }));

            return [...result, ...extras];
        },
        levelFilters() {
            if (!this.level || !Array.isArray(this.level.filters)) return [];
            const seen = new Set();
            return this.level.filters
                .map((raw) => resolveFilter(raw))
                .filter((f) => (seen.has(f.id) ? false : seen.add(f.id)));
        },
        activeFilterCount() {
            return this.selectedFilters.length + this.excludedFilters.length;
        },
        filteredList() {
            const all = this.list.map(([level, err], index) => ({ level, err, index }));
            const q = this.search.trim().toLowerCase().replace(/^#/, "");
            const included = this.selectedFilters;
            const excluded = this.excludedFilters;

            if (!q && included.length === 0 && excluded.length === 0) return all;

            const isNumber = /^\d+$/.test(q);

            return all.filter(({ level, err, index }) => {
                if (included.length || excluded.length) {
                    const ids = Array.isArray(level?.filters)
                        ? level.filters.map(normalizeFilterId)
                        : [];
                    // must have ALL included filters
                    if (!included.every((id) => ids.includes(id))) return false;
                    // must have NONE of the excluded filters
                    if (excluded.some((id) => ids.includes(id))) return false;
                }

                if (!q) return true;

                if (isNumber && index + 1 === Number(q)) return true;

                if (!level) return String(err).toLowerCase().includes(q);
                return [level.name, level.author, level.verifier].some(
                    (v) => v != null && String(v).toLowerCase().includes(q)
                );
            });
        },
        level() {
            return this.list[this.selected]?.[0] ?? null;
        },
        qualificationPercent() {
            const rank = this.selected + 1;
            if (rank > 150) return null;

            const threshold = Number(this.level.percentToQualify);
            return rank > 75 && threshold <= 0 ? 100 : threshold;
        },
        qualificationPoints() {
            if (this.qualificationPercent === null) return null;

            const rank = this.selected + 1;
            return this.score(
                rank,
                this.qualificationPercent,
                this.qualificationPercent,
                this.list.length,
            );
        },
        video() {
            if (!this.level) return "";
            if (!this.level.showcase) return embed(this.level.verification);
            return embed(this.toggledShowcase ? this.level.showcase : this.level.verification);
        },
    },
    async mounted() {
        document.addEventListener("click", this.closeFilters);

        this.list = await fetchList() || [];
        this.editors = await fetchEditors();

        this.loading = false;

        const levelSlug = this.$route.params.levelSlug;
        if (levelSlug) {
            this.syncLevelFromRoute(levelSlug);
        } else if (store.selectedLevelId) {
            const index = this.list.findIndex(([level]) => level?.id === store.selectedLevelId);
            if (index !== -1) {
                this.selected = index;
                this.mobileDetailsOpen = true;
                this.$router.replace(getLevelRoute(this.list[index][0], this.list));
            }
            store.selectedLevelId = null;
        }
    },
    watch: {
        '$route.path'() {
            const slug = this.$route.params.levelSlug;
            if (slug) {
                this.syncLevelFromRoute(slug);
            } else {
                this.selected = 0;
                this.mobileDetailsOpen = false;
            }
        },
    },
    beforeUnmount() {
        document.removeEventListener("click", this.closeFilters);
    },
    methods: {
        embed,
        score,
        getPlayerRoute,
        syncLevelFromRoute(slug) {
            const index = findLevelIndexBySlug(this.list, slug);
            if (index < 0) {
                this.$router.replace('/');
                return;
            }
            this.selected = index;
            this.mobileDetailsOpen = true;
            const canonicalPath = getLevelRoute(this.list[index][0], this.list);
            if (this.$route.path !== canonicalPath) this.$router.replace(canonicalPath);
        },
        selectLevel(index) {
            const level = this.list[index]?.[0];
            if (!level) return;
            this.selected = index;
            const path = getLevelRoute(level, this.list);
            if (this.$route.path !== path) this.$router.push(path);
            if (window.matchMedia("(max-width: 900px), (pointer: coarse)").matches) {
                this.mobileDetailsOpen = true;
                window.scrollTo({ top: 0, behavior: "smooth" });
            }
        },
        backToList() {
            this.mobileDetailsOpen = false;
            if (this.$route.name === 'level') this.$router.push('/');
            window.scrollTo({ top: 0, behavior: "smooth" });
        },
        // filter system methods
        isFilterSelected(id) {
            return this.selectedFilters.includes(id);
        },
        isFilterExcluded(id) {
            return this.excludedFilters.includes(id);
        },
        toggleFilter(id) {
            if (this.isFilterExcluded(id)) {
                // 3rd click: off
                this.excludedFilters = this.excludedFilters.filter((f) => f !== id);
            } else if (this.isFilterSelected(id)) {
                // 2nd click: include -> exclude
                this.selectedFilters = this.selectedFilters.filter((f) => f !== id);
                this.excludedFilters = [...this.excludedFilters, id];
            } else {
                // 1st click: include
                this.selectedFilters = [...this.selectedFilters, id];
            }
        },
        clearFilters() {
            this.selectedFilters = [];
            this.excludedFilters = [];
        },
        closeFilters() {
            this.showFilters = false;
        },
        // tag system methods
        getTag(tagName) {
            return tags.find(
                (t) =>
                    t.name.toLowerCase() === tagName.toLowerCase() ||
                    t.id.toLowerCase() === tagName.toLowerCase()
            );
        },
        tagStyle(tagName) {
            const tag = this.getTag(tagName);
            return tag
                ? { backgroundColor: tag.color }
                : { backgroundColor: "#888" };
        },
        getTagDisplayName(tagName) {
            const tag = this.getTag(tagName);
            return tag ? tag.name : tagName;
        },
        goToTag(tagName) {
            const tag = this.getTag(tagName);
            if (tag) {
                this.$router.push(`/tags/${tag.id}`);
            } else {
                console.warn(`Tag not found: ${tagName}`);
            }
        }
    },
};