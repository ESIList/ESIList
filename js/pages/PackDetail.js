import { fetchList, fetchPacks } from "../content.js?v=daily-roulette-achievements-1";
import Spinner from "../components/Spinner.js";
import { getLevelRoute } from "../route-paths.mjs";

export default {
    components: { Spinner },
    template: `
        <main v-if="loading" class="page-packs">
            <Spinner />
        </main>
        <main v-else class="page-packs">
            <router-link to="/packs" class="packs-back-link">← {{ $t('All packs') }}</router-link>
            <p v-if="error" class="error" role="alert">{{ error }}</p>
            <section v-else-if="pack" class="pack-detail" :style="{ '--pack-accent': pack.color }">
                <div class="pack-detail-header">
                    <div>
                        <p class="packs-eyebrow">{{ $t('Pack') }}</p>
                        <h1>{{ pack.name }}</h1>
                        <p>{{ pack.description }}</p>
                    </div>
                    <div class="pack-detail-count">
                        <strong>{{ packLevels.length }}</strong>
                        <span>{{ $t('levels') }}</span>
                    </div>
                </div>
                <p class="pack-detail-note">{{ $t('Complete every level in this pack to meet achievement requirements. The achievement awards its configured points.') }}</p>
                <section class="pack-levels-section">
                    <div class="pack-levels-heading">
                        <h2>{{ $t('Levels in this pack') }}</h2>
                        <span>{{ packLevels.length }}</span>
                    </div>
                    <ol v-if="packLevels.length">
                        <li v-for="level in packLevels" :key="level.path">
                            <button type="button" class="pack-level-row" @click="selectLevel(level)">
                                <span class="pack-level-rank">#{{ level.rank }}</span>
                                <span class="pack-level-main">
                                    <strong>{{ level.name }}</strong>
                                    <small>{{ $t('by') }} {{ level.author || $t('Unknown author') }}</small>
                                </span>
                                <span class="pack-level-arrow" aria-hidden="true">→</span>
                            </button>
                        </li>
                    </ol>
                    <p v-else class="packs-empty">{{ $t('No levels are assigned to this pack yet.') }}</p>
                </section>
            </section>
            <p v-else class="packs-empty">{{ $t('Pack not found.') }}</p>
        </main>
    `,
    data: () => ({
        loading: true,
        list: [],
        packs: [],
        pack: null,
        packLevels: [],
        error: '',
    }),
    watch: {
        '$route.params.packId': {
            immediate: true,
            handler() {
                this.loadPack();
            },
        },
    },
    methods: {
        async loadPack() {
            this.loading = true;
            this.error = '';
            try {
                const [list, packData] = await Promise.all([fetchList(), fetchPacks()]);
                if (!list || !packData) throw new Error(this.$t('Pack data could not be loaded.'));
                const packId = String(this.$route.params.packId).toLowerCase();
                this.list = list;
                this.packs = packData.packs;
                this.pack = this.packs.find((item) => item.id.toLowerCase() === packId) || null;
                this.packLevels = this.pack
                    ? list
                        .map(([level], rank) => level ? { ...level, rank: rank + 1 } : null)
                        .filter((level) =>
                            level && Array.isArray(level.packs) && level.packs.includes(this.pack.id),
                        )
                    : [];
            } catch (error) {
                this.error = error.message || this.$t('Pack data could not be loaded.');
                this.pack = null;
                this.packLevels = [];
            } finally {
                this.loading = false;
            }
        },
        selectLevel(level) {
            this.$router.push(getLevelRoute(level, this.list));
        },
    },
};
