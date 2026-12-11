import { store } from "../main.js?v=daily-roulette-achievements-1";
import { embed } from "../util.js";
import { fetchEditors, fetchRuns } from "../content.js?v=daily-roulette-achievements-1";

import Spinner from "../components/Spinner.js";
import LevelAuthors from "../components/List/LevelAuthors.js";
import { getPlayerRoute } from "../route-paths.mjs";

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
                <table class="list" v-if="runs">
                    <tr v-for="([level, err], i) in runs">
                        <td class="rank">
                            <p v-if="i + 1 <= 75" class="type-label-lg">#{{ i + 1 }}</p>
                            <p v-else class="type-label-lg">{{ $t('Legacy') }}</p>
                        </td>
                        <td class="level" :class="{ 'active': selected == i, 'error': !level }">
                            <button @click="selectRun(i)">
                                <span class="type-label-lg">{{ level?.name || $t('Error ({error}.json)', { error: err }) }}</span>
                            </button>
                        </td>
                    </tr>
                </table>
            </div>

            <div class="level-container">
                <button class="mobile-back-button" type="button" @click="backToRuns">
                    <span aria-hidden="true">←</span> {{ $t('Back to verifications') }}
                </button>
                <div class="level" v-if="level">
                    <h1 class="level-title">
                        {{ level.name }}
                    </h1>
                    <p
                        v-if="level.subtitle && level.subtitle !== '-'"
                        class="level-subtitle"
                    >
                        – “{{ level.subtitle }}”
                    </p>
                    <LevelAuthors
                        :author="level.author"
                        :verifier="level.verifier"
                    ></LevelAuthors>

                    <iframe class="video" id="videoframe" :src="video" frameborder="0"></iframe>

                    <ul class="stats">
                        <li>
                            <div class="type-title-sm">{{ $t('Expected Placement') }}</div>
                            <p>{{ level.expectedplacement || $t('N/A') }}</p>
                        </li>
                        <li>
                            <div class="type-title-sm">{{ $t('ID') }}</div>
                            <p>{{ level.id }}</p>
                        </li>
                    </ul>

                    <hr class="section-separator" />

                    <h2>{{ $t('Records') }}</h2>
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
                                <img
                                    v-if="record.mobile"
                                    :src="\`/assets/phone-landscape\${store.dark ? '-dark' : ''}.svg\`"
                                    :alt="$t('Mobile')"
                                >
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

                <div v-else class="level" style="height: 100%; justify-content: center; align-items: center;">
                    <p>(ノಠ益ಠ)ノ彡┻━┻</p>
                </div>
            </div>

            <div class="meta-container">
                <div class="meta">
                    <div class="errors" v-show="errors.length > 0">
                        <p class="error" v-for="error of errors">{{ typeof error === 'string' ? $t(error) : $t(error.message, error.values) }}</p>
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
                                <img
                                    :src="\`/assets/\${roleIconMap[editor.role]}\${store.dark ? '-dark' : ''}.svg\`"
                                    :alt="editor.role"
                                >
                                <a
                                    v-if="editor.link"
                                    class="type-label-lg link"
                                    target="_blank"
                                    :href="editor.link"
                                >
                                    {{ editor.name }}
                                </a>
                                <p v-else>{{ editor.name }}</p>
                            </li>
                        </ol>
                    </template>

                    <h3>{{ $t('Submission Requirements') }}</h3>
                    <p>{{ $t('Achieved the record without using hacks (FPS bypass allowed up to 360fps).') }}</p>
                    <p>{{ $t('Ensure the record is from the correct level ID.') }}</p>
                    <p>{{ $t('Must have source audio or clicks/taps — edited audio doesn’t count.') }}</p>
                    <p>{{ $t('Must show a previous attempt or death animation unless first attempt.') }}</p>
                    <p>{{ $t('Completion must include hitting the endwall to validate.') }}</p>
                    <p>{{ $t('No secret or bug routes.') }}</p>
                    <p>{{ $t('No easy modes — only unmodified levels qualify.') }}</p>
                    <p>{{ $t('Legacy levels only accept new records for 24 hours after delisting.') }}</p>
                </div>
            </div>
        </main>
    `,
    data: () => ({
        runs: [],
        editors: [],
        loading: true,
        selected: 0,
        mobileDetailsOpen: false,
        errors: [],
        roleIconMap,
        store
    }),
    computed: {
        level() {
            return this.runs[this.selected]?.[0] ?? null;
        },
        video() {
            if (!this.level) return "";
            if (!this.level.showcase) {
                return embed(this.level.verification);
            }
            return embed(
                this.toggledShowcase
                    ? this.level.showcase
                    : this.level.verification
            );
        },
    },
    async mounted() {
        this.runs = await fetchRuns();
        this.editors = await fetchEditors();

        if (!this.runs) {
            this.errors = ["Failed to load runs. Retry later or contact list staff."];
        } else {
            this.errors.push(
                ...this.runs
                    .filter(([_, err]) => err)
                    .map(([_, err]) => ({
                        message: "Failed to load run. ({error}.json)",
                        values: { error: err },
                    }))
            );
            if (!this.editors) {
                this.errors.push("Failed to load list editors.");
            }
        }

        this.loading = false;
    },
    methods: {
        getPlayerRoute,
        embed,
        selectRun(index) {
            this.selected = index;
            if (window.matchMedia("(max-width: 900px), (pointer: coarse)").matches) {
                this.mobileDetailsOpen = true;
                window.scrollTo({ top: 0, behavior: "smooth" });
            }
        },
        backToRuns() {
            this.mobileDetailsOpen = false;
            window.scrollTo({ top: 0, behavior: "smooth" });
        },
    },
};