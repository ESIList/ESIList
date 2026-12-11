import { getAchievementRules } from '../achievements.mjs?v=daily-roulette-achievements-1';
import { fetchAchievements } from '../content.js?v=daily-roulette-achievements-1';
import Spinner from '../components/Spinner.js';

const ruleDescriptions = {
    completed: 'Complete at least {threshold} levels',
    verified: 'Verify at least {threshold} levels',
    points: 'Reach {threshold} level points',
    rank: 'Reach the top {threshold} in the base leaderboard',
    completed_levels: 'Complete selected levels: {levels}',
    completed_packs: 'Complete selected packs: {packs}',
    completed_top: 'Complete {threshold} levels within the top {top}',
    completed_all_top: 'Complete all levels in the top {threshold}',
    daily_challenges: 'Complete {threshold} daily roulette challenges',
};

export default {
    components: { Spinner },
    template: `
        <main v-if="loading" class="page-achievements">
            <Spinner />
        </main>
        <main v-else class="page-achievements">
            <div class="achievements-container">
                <div class="achievements-heading">
                    <p class="achievements-eyebrow">{{ $t('Achievement catalog') }}</p>
                    <h1>{{ $t('Achievements') }}</h1>
                    <p>{{ $t('Browse every achievement, its point value, and how it can be earned.') }}</p>
                </div>

                <p v-if="loadError" class="achievements-message" role="alert">
                    {{ $t('Could not load achievements.') }}
                </p>
                <template v-else>
                    <div class="achievements-toolbar">
                        <label for="achievement-search">{{ $t('Search achievements') }}</label>
                        <input
                            id="achievement-search"
                            v-model.trim="search"
                            type="search"
                            :placeholder="$t('Search by name or description')"
                        />
                        <p role="status">
                            {{ $t('Showing {count} of {total} achievements', {
                                count: filteredAchievements.length,
                                total: achievements.length,
                            }) }}
                        </p>
                    </div>

                    <p v-if="!achievements.length" class="achievements-message">
                        {{ $t('No achievements have been created yet.') }}
                    </p>
                    <p v-else-if="!filteredAchievements.length" class="achievements-message">
                        {{ $t('No achievements match your search.') }}
                    </p>
                    <section v-else class="achievement-catalog" :aria-label="$t('Achievement catalog')">
                        <article
                            v-for="achievement in filteredAchievements"
                            :key="achievement.id"
                            class="achievement-catalog-card"
                        >
                            <span v-if="!achievement.secret" class="achievement-catalog-icon" aria-hidden="true">{{ achievement.icon }}</span>
                            <div class="achievement-catalog-details">
                                <h2>{{ achievement.secret ? $t('SECRET') : achievement.name }}</h2>
                                <p v-if="!achievement.secret">{{ achievement.description }}</p>
                                <div class="achievement-catalog-meta">
                                    <strong>+{{ achievement.points }} {{ $t('Achievement points') }}</strong>
                                    <span v-if="!achievement.secret">{{ ruleDescription(achievement) }}</span>
                                </div>
                            </div>
                        </article>
                    </section>
                </template>
            </div>
        </main>
    `,
    data: () => ({
        achievements: [],
        loading: true,
        loadError: false,
        search: '',
    }),
    computed: {
        filteredAchievements() {
            const query = this.search.toLocaleLowerCase();
            return this.achievements.filter((achievement) => achievement.secret ||
                `${achievement.name} ${achievement.description}`.toLocaleLowerCase().includes(query));
        },
    },
    methods: {
        ruleDescription(achievement) {
            const rules = getAchievementRules(achievement);
            if (!rules.length) return this.$t('Manual award only');
            return rules.map((rule) => this.$t(ruleDescriptions[rule.type], {
                threshold: rule.threshold,
                top: rule.top,
                levels: (rule.levels || []).join(', '),
                packs: (rule.packs || []).join(', '),
            })).join(` ${this.$t('and')} `);
        },
    },
    async mounted() {
        const data = await fetchAchievements();
        if (data) {
            this.achievements = data.achievements;
        } else {
            this.loadError = true;
        }
        this.loading = false;
    },
};
