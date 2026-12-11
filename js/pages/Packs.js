import { fetchList, fetchPacks } from "../content.js?v=daily-roulette-achievements-1";
import Spinner from "../components/Spinner.js";

export default {
    components: { Spinner },
    template: `
        <main v-if="loading" class="page-packs">
            <Spinner />
        </main>
        <main v-else class="page-packs">
            <div class="packs-header">
                <div>
                    <p class="packs-eyebrow">{{ $t('Level collections') }}</p>
                    <h1>{{ $t('Packs') }}</h1>
                    <p>{{ $t('Complete packs to meet achievement requirements; points come from achievements.') }}</p>
                </div>
                <label class="packs-search">
                    <span>{{ $t('Search packs') }}</span>
                    <input v-model.trim="searchQuery" type="search" :placeholder="$t('Search by name')">
                </label>
            </div>
            <p v-if="error" class="error" role="alert">{{ error }}</p>
            <section v-else class="packs-grid" :aria-label="$t('Packs')">
                <router-link
                    v-for="pack in filteredPacks"
                    :key="pack.id"
                    :to="'/packs/' + pack.id"
                    class="pack-card"
                    :style="{ '--pack-accent': pack.color }"
                >
                    <div class="pack-card-topline">
                        <span class="pack-card-count">{{ packLevelCount(pack) }} {{ $t('levels') }}</span>
                        <span aria-hidden="true">↗</span>
                    </div>
                    <h2>{{ pack.name }}</h2>
                    <p>{{ pack.description }}</p>
                    <span class="pack-card-link">{{ $t('View levels') }} →</span>
                </router-link>
                <p v-if="!filteredPacks.length" class="packs-empty">{{ $t('No packs match this search.') }}</p>
            </section>
        </main>
    `,
    data: () => ({
        loading: true,
        list: [],
        packs: [],
        searchQuery: '',
        error: '',
    }),
    computed: {
        filteredPacks() {
            const search = this.searchQuery.toLowerCase();
            return this.packs.filter((pack) =>
                !search || `${pack.name} ${pack.id} ${pack.description}`.toLowerCase().includes(search),
            );
        },
    },
    async mounted() {
        try {
            const [list, packData] = await Promise.all([fetchList(), fetchPacks()]);
            if (!list || !packData) throw new Error(this.$t('Pack data could not be loaded.'));
            this.list = list;
            this.packs = packData.packs;
        } catch (error) {
            this.error = error.message || this.$t('Pack data could not be loaded.');
        } finally {
            this.loading = false;
        }
    },
    methods: {
        packLevelCount(pack) {
            return this.list.filter(([level]) =>
                Array.isArray(level?.packs) && level.packs.includes(pack.id),
            ).length;
        },
    },
};
