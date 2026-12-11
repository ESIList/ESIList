import { recordsApiUrl } from '../admin/config.js';
import { fetchLeaderboard, fetchList, fetchPlayerProfiles, fetchRuns } from '../content.js?v=daily-roulette-achievements-1';
import { getPlayerOwnedLevels } from '../profile.mjs';
import { store } from '../main.js?v=daily-roulette-achievements-1';

const profileSections = [
    { id: 'summary', label: 'Statistics' },
    { id: 'graph', label: 'Points graph' },
    { id: 'achievements', label: 'Achievements' },
    { id: 'packs', label: 'Pack progress' },
    { id: 'levels', label: 'Level browser' },
];

export default {
    template: `
        <main class="page-account" :class="{ 'page-account-auth': store.account.role !== 'user' }">
            <section class="account-content" :class="{ 'account-content-auth': store.account.role !== 'user' }">
                <section v-if="store.account.role !== 'user'" class="account-auth-layout">
                    <aside class="account-auth-welcome">
                        <p class="account-welcome-eyebrow">{{ $t('ESIList account') }}</p>
                        <h1>{{ $t('Find your place on the leaderboard.') }}</h1>
                        <p class="account-welcome-copy">{{ $t('Build your profile, highlight your achievements, and make your mark on ESIList.') }}</p>
                        <div class="account-welcome-art" aria-hidden="true">
                            <div class="account-art-orbit account-art-orbit-one"></div>
                            <div class="account-art-orbit account-art-orbit-two"></div>
                            <div class="account-art-card">
                                <span class="account-art-avatar">E</span>
                                <span class="account-art-lines"><i></i><i></i></span>
                                <span class="account-art-badge"></span>
                            </div>
                        </div>
                    </aside>

                    <section class="account-auth-card">
                        <form v-if="flow === 'login'" class="account-auth-form" @submit.prevent="login">
                            <h2>{{ $t('Sign in') }}</h2>
                            <label>{{ $t('Username') }}<input v-model.trim="username" type="text" autocomplete="username" minlength="3" maxlength="24" required :disabled="busy"></label>
                            <label>{{ $t('Password') }}<input v-model="password" type="password" autocomplete="current-password" required :disabled="busy"></label>
                            <button class="admin-records-button" type="submit" :disabled="busy">{{ $t('Sign in') }}</button>
                            <div class="account-auth-actions">
                                <button type="button" @click="flow = 'register'">{{ $t('Create an account') }}</button>
                                <button type="button" @click="flow = 'forgot'">{{ $t('Forgot password?') }}</button>
                            </div>
                            <router-link class="account-admin-link" to="/records">{{ $t('Admin sign in') }}</router-link>
                        </form>

                        <form v-else-if="flow === 'register'" class="account-auth-form" @submit.prevent="register">
                            <h2>{{ $t('Create an account') }}</h2>
                            <label>{{ $t('Username') }}<input v-model.trim="username" type="text" autocomplete="username" minlength="3" maxlength="24" required :disabled="busy"></label>
                            <label>{{ $t('Password') }}<input v-model="password" type="password" autocomplete="new-password" minlength="12" maxlength="128" required :disabled="busy"></label>
                            <p class="account-hint">{{ $t('Usernames must be 3-24 letters, numbers, or underscores.') }}</p>
                            <p class="account-hint">{{ $t('Use at least 12 characters. You can request profile access after signing in.') }}</p>
                            <button class="admin-records-button" type="submit" :disabled="busy">{{ $t('Register') }}</button>
                            <button class="account-text-button" type="button" @click="flow = 'login'">{{ $t('Back to sign in') }}</button>
                        </form>

                        <section v-else-if="flow === 'forgot'" class="account-auth-form">
                            <h2>{{ $t('Need help signing in?') }}</h2>
                            <p>{{ $t('Contact an administrator to request a one-time password reset link.') }}</p>
                            <button class="account-text-button" type="button" @click="flow = 'login'">{{ $t('Back to sign in') }}</button>
                        </section>

                        <form v-else-if="flow === 'reset'" class="account-auth-form" @submit.prevent="resetPassword">
                            <h2>{{ $t('Choose a new password') }}</h2>
                            <label>{{ $t('New password') }}<input v-model="password" type="password" autocomplete="new-password" minlength="12" maxlength="128" required :disabled="busy"></label>
                            <button class="admin-records-button" type="submit" :disabled="busy">{{ $t('Update password') }}</button>
                        </form>

                        <p v-if="error" class="admin-records-message admin-records-error" role="alert">{{ error }}</p>
                        <p v-if="success" class="admin-records-message admin-records-success" role="status">{{ success }}</p>
                    </section>
                </section>

                <section v-else-if="accountInfo" class="account-profile">
                    <div class="account-user-summary">
                        <div>
                            <h2>{{ accountInfo.username }}</h2>
                            <p v-if="accountInfo.linkStatus === 'pending'">{{ $t('Your player link request is awaiting admin approval.') }}</p>
                            <p v-else-if="accountInfo.linkStatus === 'none'">{{ $t('Choose your leaderboard name to request access to its profile.') }}</p>
                            <p v-else>{{ $t('Editing profile for {player}.', { player: accountInfo.playerName }) }}</p>
                        </div>
                        <router-link v-if="accountInfo.playerName" class="admin-records-button admin-records-button-secondary" :to="'/player/' + encodeURIComponent(accountInfo.playerName)">
                            {{ $t('View public profile') }}
                        </router-link>
                    </div>

                    <form v-if="accountInfo.linkStatus === 'none'" class="account-auth-form account-link-form" @submit.prevent="requestPlayerLink">
                        <label>{{ $t('Leaderboard player') }}
                            <select v-model="requestedPlayer" required :disabled="busy || !knownPlayers.length">
                                <option value="" disabled>{{ $t('Select a player') }}</option>
                                <option v-for="player in knownPlayers" :key="player" :value="player">{{ player }}</option>
                            </select>
                        </label>
                        <button class="admin-records-button" type="submit" :disabled="busy || !requestedPlayer">{{ $t('Request profile access') }}</button>
                    </form>

                    <section v-if="accountInfo.linkStatus === 'approved' && profileLoaded" class="account-editor-layout">
                        <aside class="account-profile-preview">
                            <h2>{{ $t('Live profile preview') }}</h2>
                            <div class="player-profile-card" :class="previewTheme" :style="previewStyle">
                                <div class="player-identity">
                                    <img v-if="logoPreview" class="player-profile-logo" :src="logoPreview" alt="">
                                    <div v-else class="account-preview-avatar" aria-hidden="true">{{ accountInfo.playerName.slice(0, 1).toUpperCase() }}</div>
                                    <div class="player-identity-details">
                                        <h1>{{ accountInfo.playerName }}</h1>
                                        <p v-if="draft.title.trim()" class="player-profile-title">{{ draft.title }}</p>
                                        <p v-if="draft.bio.trim()" class="player-profile-bio">{{ draft.bio }}</p>
                                    </div>
                                </div>
                                <nav v-if="previewLinks.length" class="player-profile-links" :aria-label="$t('Profile links')">
                                    <span v-for="link in previewLinks" :key="link.label">{{ link.label }}</span>
                                </nav>
                            </div>
                            <p class="account-hint">{{ $t('Profile statistics are examples; appearance and selected sections are live.') }}</p>
                        </aside>
                        <form class="admin-player-profile-form account-editor-form" @submit.prevent="saveProfile">
                            <h2 class="account-editor-wide">{{ $t('Customize your profile') }}</h2>
                            <label class="admin-records-featured">
                                <input v-model="colorEnabled" type="checkbox" :disabled="busy">
                                {{ $t('Use custom profile color') }}
                            </label>
                            <label>{{ $t('Profile color') }}<input v-model="draft.color" type="color" :disabled="busy || !colorEnabled"></label>
                            <label>{{ $t('Profile title') }}<input v-model="draft.title" maxlength="40" :disabled="busy"></label>
                            <label class="account-editor-wide">{{ $t('Profile bio') }}<textarea v-model="draft.bio" maxlength="280" rows="2" :disabled="busy"></textarea></label>
                            <label>{{ $t('Profile theme') }}
                                <select v-model="draft.theme" :disabled="busy">
                                    <option value="classic">{{ $t('Classic') }}</option>
                                    <option value="aurora">{{ $t('Aurora') }}</option>
                                    <option value="sunset">{{ $t('Sunset') }}</option>
                                    <option value="forest">{{ $t('Forest') }}</option>
                                    <option value="midnight">{{ $t('Midnight') }}</option>
                                </select>
                            </label>
                            <label class="admin-player-profile-file">{{ $t('Profile logo') }}
                                <input type="file" accept="image/png,image/jpeg,image/webp" :disabled="busy" @change="readImage($event, 'logo')">
                            </label>
                            <p class="account-image-preview" v-if="logoPreview">
                                <img :src="logoPreview" alt="">
                                <button class="admin-records-button admin-records-button-secondary" type="button" :disabled="busy" @click="removeImage('logo')">{{ $t('Remove logo') }}</button>
                            </p>
                            <label class="admin-player-profile-file">{{ $t('Profile banner') }}
                                <input type="file" accept="image/png,image/jpeg,image/webp" :disabled="busy" @change="readImage($event, 'banner')">
                            </label>
                            <p class="account-image-preview account-image-preview-banner" v-if="bannerPreview">
                                <img :src="bannerPreview" alt="">
                                <button class="admin-records-button admin-records-button-secondary" type="button" :disabled="busy" @click="removeImage('banner')">{{ $t('Remove banner') }}</button>
                            </p>
                            <p class="account-hint account-editor-wide">{{ $t('Use a PNG, JPEG, or WebP image up to 512 KB.') }}</p>
                            <label class="account-editor-wide">{{ $t('Profile links') }}<textarea v-model="draft.linksText" rows="3" :placeholder="$t('One per line: label | https://example.com')" :disabled="busy"></textarea></label>
                            <p class="account-hint account-editor-wide">{{ $t('Only unlocked achievements and completed or verified levels can be featured.') }}</p>
                            <label>{{ $t('Featured achievements') }}
                                <select v-model="draft.featuredAchievements" multiple size="5" :disabled="busy">
                                    <option v-if="!achievements.length" disabled>{{ $t('No earned achievements available.') }}</option>
                                    <option v-for="achievement in achievements" :key="achievement.id" :value="achievement.id">{{ achievement.icon }} {{ achievement.name }}</option>
                                </select>
                            </label>
                            <label>{{ $t('Featured levels') }}
                                <select v-model="draft.featuredLevels" multiple size="5" :disabled="busy">
                                    <option v-if="!levels.length" disabled>{{ $t('No completed or verified levels available.') }}</option>
                                    <option v-for="level in levels" :key="level.name" :value="level.name">#{{ level.rank }} {{ level.name }}</option>
                                </select>
                            </label>
                            <fieldset class="admin-player-profile-sections account-editor-wide">
                                <legend>{{ $t('Profile sections') }}</legend>
                                <div v-for="(section, index) in orderedSections" :key="section.id" class="admin-player-profile-section">
                                    <label class="admin-records-featured">
                                        <input v-model="draft.visibleSections[section.id]" type="checkbox" :disabled="busy">
                                        {{ $t(section.label) }}
                                    </label>
                                    <div>
                                        <button class="admin-records-button admin-records-button-secondary" type="button" :aria-label="$t('Move section up')" :disabled="busy || index === 0" @click="moveSection(index, -1)">↑</button>
                                        <button class="admin-records-button admin-records-button-secondary" type="button" :aria-label="$t('Move section down')" :disabled="busy || index === orderedSections.length - 1" @click="moveSection(index, 1)">↓</button>
                                    </div>
                                </div>
                            </fieldset>
                            <button class="admin-records-button" type="submit" :disabled="busy">{{ busy ? $t('Loading...') : $t('Save player profile') }}</button>
                        </form>

                    </section>

                    <section v-if="accountInfo.linkStatus === 'approved' && profileLoaded" class="account-record-submissions">
                        <div>
                            <h2>{{ $t('Submit a record') }}</h2>
                            <p class="account-hint">{{ $t('Submit a record for an existing level. An administrator will review it before it appears on the leaderboard.') }}</p>
                        </div>
                        <form class="account-record-form" @submit.prevent="submitRecord">
                            <label>{{ $t('Level') }}
                                <select v-model="recordDraft.levelPath" required :disabled="busy || !recordLevels.length">
                                    <option value="" disabled>{{ $t('Select a level') }}</option>
                                    <option v-for="level in recordLevels" :key="level.path" :value="level.path">#{{ level.rank }} {{ level.name }}</option>
                                </select>
                            </label>
                            <label>{{ $t('Date') }}<input v-model="recordDraft.date" type="date" required :disabled="busy"></label>
                            <label>{{ $t('Percent') }}<input v-model.number="recordDraft.percent" type="number" min="0" max="100" step="any" required :disabled="busy"></label>
                            <label>{{ $t('Video link (optional)') }}<input v-model.trim="recordDraft.link" type="url" maxlength="500" :disabled="busy"></label>
                            <label>{{ $t('Hz (optional)') }}<input v-model.number="recordDraft.hz" type="number" min="1" max="1000" step="1" :disabled="busy"></label>
                            <label>{{ $t('Phrase (optional)') }}<input v-model.trim="recordDraft.phrase" maxlength="100" :disabled="busy"></label>
                            <label class="admin-records-featured">
                                <input v-model="recordDraft.mobile" type="checkbox" :disabled="busy">
                                {{ $t('Played on mobile') }}
                            </label>
                            <button class="admin-records-button" type="submit" :disabled="busy || !recordLevels.length">{{ $t('Submit record for review') }}</button>
                        </form>

                        <div class="account-record-submission-list">
                            <h3>{{ $t('Your record submissions') }}</h3>
                            <p v-if="!recordSubmissions.length" class="account-hint">{{ $t('You have not submitted any records yet.') }}</p>
                            <article v-for="submission in recordSubmissions" :key="submission.id" class="account-record-submission">
                                <div>
                                    <strong>{{ recordLevelName(submission.levelPath) }}</strong>
                                    <span>{{ submission.record.date }} · {{ submission.record.percent }}%</span>
                                </div>
                                <span class="account-record-status" :class="'account-record-status-' + submission.status">{{ $t(submission.status) }}</span>
                            </article>
                        </div>
                    </section>

                    <p v-if="error" class="admin-records-message admin-records-error" role="alert">{{ error }}</p>
                    <p v-if="success" class="admin-records-message admin-records-success" role="status">{{ success }}</p>
                </section>
            </section>
        </main>
    `,
    data: () => ({
        store,
        recordsApiUrl: recordsApiUrl.replace(/\/$/, ''),
        flow: 'login',
        username: '',
        password: '',
        resetToken: '',
        accountInfo: null,
        requestedPlayer: '',
        knownPlayers: [],
        levels: [],
        recordLevels: [],
        recordSubmissions: [],
        recordDraft: {
            levelPath: '',
            date: new Date().toISOString().slice(0, 10),
            percent: 100,
            link: '',
            hz: '',
            phrase: '',
            mobile: false,
        },
        achievements: [],
        profile: null,
        profileLoaded: false,
        colorEnabled: false,
        logoUpload: null,
        bannerUpload: null,
        savedLogoPreview: '',
        savedBannerPreview: '',
        removeLogoFlag: false,
        removeBannerFlag: false,
        draft: {
            color: '#999999',
            title: '',
            bio: '',
            theme: 'classic',
            linksText: '',
            featuredAchievements: [],
            featuredLevels: [],
            visibleSections: { summary: true, graph: true, achievements: true, packs: true, levels: true },
            sectionOrder: profileSections.map(({ id }) => id),
        },
        busy: false,
        error: '',
        success: '',
    }),
    computed: {
        orderedSections() {
            const sections = new Map(profileSections.map((section) => [section.id, section]));
            return this.draft.sectionOrder.map((id) => sections.get(id)).filter(Boolean);
        },
        logoPreview() {
            if (this.logoUpload) return this.logoUpload.dataUrl;
            if (this.removeLogoFlag) return '';
            return this.savedLogoPreview || this.profile?.logo || '';
        },
        bannerPreview() {
            if (this.bannerUpload) return this.bannerUpload.dataUrl;
            if (this.removeBannerFlag) return '';
            return this.savedBannerPreview || this.profile?.banner || '';
        },
        previewTheme() {
            return this.draft.theme === 'classic' ? '' : `player-profile-theme-${this.draft.theme}`;
        },
        previewStyle() {
            return {
                '--profile-accent': this.colorEnabled ? this.draft.color : 'var(--color-primary)',
                '--profile-cover': this.bannerPreview ? `url("${this.bannerPreview}")` : 'none',
            };
        },
        previewLinks() {
            return this.draft.linksText.split(/\r?\n/).map((line) => {
                const separator = line.indexOf('|');
                return separator > 0
                    ? { label: line.slice(0, separator).trim(), url: line.slice(separator + 1).trim() }
                    : null;
            }).filter((link) => link?.label && link.url);
        },
    },
    async mounted() {
        if (this.$route.query.reset) {
            this.store.account.signOut();
            this.resetToken = String(this.$route.query.reset);
            this.flow = 'reset';
        } else if (this.store.account.role === 'user') {
            await this.loadAccount();
        }
    },
    methods: {
        async request(path, options = {}) {
            const headers = new Headers(options.headers || {});
            if (this.store.account.token) headers.set('Authorization', `Bearer ${this.store.account.token}`);
            if (options.body) headers.set('Content-Type', 'application/json');
            let response;
            try {
                response = await fetch(`${this.recordsApiUrl}${path}`, { ...options, headers });
            } catch {
                throw new Error(this.$t('Unable to contact the records service.'));
            }
            const result = await response.json().catch(() => ({}));
            if (!response.ok) throw new Error(this.$t(result.error || 'Unable to contact the records service.'));
            return result;
        },
        async submit(path, body) {
            return this.request(path, { method: 'POST', body: JSON.stringify(body) });
        },
        async login() {
            this.busy = true;
            this.error = '';
            this.success = '';
            try {
                const result = await this.submit('/api/account/login', { username: this.username, password: this.password });
                this.store.account.setSession(result.token, 'user');
                this.password = '';
                await this.loadAccount();
            } catch (error) {
                this.error = error.message;
            } finally {
                this.busy = false;
            }
        },
        async register() {
            this.busy = true;
            this.error = '';
            this.success = '';
            try {
                const result = await this.submit('/api/account/register', { username: this.username, password: this.password });
                this.password = '';
                this.success = result.message;
                this.flow = 'login';
            } catch (error) {
                this.error = error.message;
            } finally {
                this.busy = false;
            }
        },
        async resetPassword() {
            this.busy = true;
            this.error = '';
            this.success = '';
            try {
                const result = await this.submit('/api/account/reset-password', {
                    token: this.resetToken,
                    password: this.password,
                });
                this.password = '';
                this.resetToken = '';
                this.flow = 'login';
                this.success = result.message;
                await this.$router.replace({ path: '/account', query: {} });
            } catch (error) {
                this.error = error.message;
            } finally {
                this.busy = false;
            }
        },
        async loadAccount() {
            this.busy = true;
            this.error = '';
            try {
                this.accountInfo = await this.request('/api/account/me');
                if (this.accountInfo.linkStatus === 'none') await this.loadPlayerNames();
                if (this.accountInfo.linkStatus === 'approved') {
                    await this.loadProfile();
                    await this.loadRecordSubmissions();
                }
            } catch (error) {
                this.error = error.message;
                if (/session has expired|Authentication required/i.test(error.message)) this.store.account.signOut();
            } finally {
                this.busy = false;
            }
        },
        async loadPlayerNames() {
            const [levelsResult, runsResult] = await Promise.all([fetchList(), fetchRuns()]);
            const names = new Map();
            for (const [level] of [...(levelsResult || []), ...(runsResult || [])]) {
                if (!level) continue;
                if (level.verifier) names.set(level.verifier.toLocaleLowerCase(), level.verifier);
                for (const record of level.records || []) {
                    if (record.user) names.set(record.user.toLocaleLowerCase(), record.user);
                }
            }
            this.knownPlayers = [...names.values()].sort((left, right) => left.localeCompare(right));
        },
        async requestPlayerLink() {
            this.busy = true;
            this.error = '';
            this.success = '';
            try {
                const result = await this.submit('/api/account/player-link', { playerName: this.requestedPlayer });
                this.success = result.message;
                await this.loadAccount();
            } catch (error) {
                this.error = error.message;
            } finally {
                this.busy = false;
            }
        },
        async loadProfile() {
            const [profiles, leaderboardResult] = await Promise.all([
                fetchPlayerProfiles(),
                fetchLeaderboard(),
            ]);
            if (!profiles || !leaderboardResult) {
                throw new Error(this.$t('Could not load player profile data.'));
            }
            const [leaderboard, , levelSummaries] = leaderboardResult;
            this.recordLevels = levelSummaries
                .filter((level) => level.path)
                .map((level) => ({ path: level.path, name: level.level, rank: level.rank }));
            this.profile = profiles.players.find((item) =>
                item.user.toLocaleLowerCase() === this.accountInfo.playerName.toLocaleLowerCase(),
            ) || null;
            const player = leaderboard.find((entry) =>
                entry.user.toLocaleLowerCase() === this.accountInfo.playerName.toLocaleLowerCase(),
            );
            this.savedLogoPreview = '';
            this.savedBannerPreview = '';
            this.achievements = player?.achievements || [];
            this.levels = getPlayerOwnedLevels(player)
                .map(({ level: name, rank }) => ({ name, rank }));
            this.draft.color = this.profile?.color || '#999999';
            this.colorEnabled = Boolean(this.profile?.color);
            this.draft.title = this.profile?.title || '';
            this.draft.bio = this.profile?.bio || '';
            this.draft.theme = this.profile?.theme || 'classic';
            this.draft.linksText = (this.profile?.links || []).map((link) => `${link.label} | ${link.url}`).join('\n');
            const earnedAchievementIds = new Set(this.achievements.map(({ id }) => id));
            const earnedLevelKeys = new Set(this.levels.map(({ name }) => name.toLocaleLowerCase()));
            this.draft.featuredAchievements = (this.profile?.featuredAchievements || [])
                .filter((id) => earnedAchievementIds.has(id));
            this.draft.featuredLevels = (this.profile?.featuredLevels || [])
                .filter((name) => earnedLevelKeys.has(name.toLocaleLowerCase()));
            const sectionIds = profileSections.map(({ id }) => id);
            this.draft.sectionOrder = this.profile?.sections
                ? this.profile.sections.filter((id) => sectionIds.includes(id))
                    .concat(sectionIds.filter((id) => !this.profile.sections.includes(id)))
                : sectionIds;
            this.draft.visibleSections = Object.fromEntries(sectionIds.map((id) => [
                id,
                this.profile?.hiddenSections ? !this.profile.hiddenSections.includes(id)
                    : this.profile?.sections ? this.profile.sections.includes(id) : true,
            ]));
            this.profileLoaded = true;
        },
        async loadRecordSubmissions() {
            const result = await this.request('/api/account/record-submissions');
            this.recordSubmissions = result.submissions;
        },
        recordLevelName(path) {
            return this.recordLevels.find((level) => level.path === path)?.name || path;
        },
        readImage(event, kind) {
            const file = event.target.files?.[0];
            if (!file) return;
            if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type) || file.size > 512 * 1024) {
                this.error = this.$t('Use a PNG, JPEG, or WebP image up to 512 KB.');
                event.target.value = '';
                return;
            }
            const reader = new FileReader();
            reader.onload = () => {
                const dataUrl = String(reader.result);
                const upload = {
                    content: dataUrl.slice(dataUrl.indexOf(',') + 1),
                    dataUrl,
                    extension: file.type === 'image/jpeg' ? 'jpg' : file.type.slice('image/'.length),
                };
                if (kind === 'logo') {
                    this.logoUpload = upload;
                    this.removeLogoFlag = false;
                } else {
                    this.bannerUpload = upload;
                    this.removeBannerFlag = false;
                }
                this.error = '';
            };
            reader.onerror = () => {
                this.error = this.$t('Could not read the selected image.');
            };
            reader.readAsDataURL(file);
        },
        removeImage(kind) {
            if (kind === 'logo') {
                this.logoUpload = null;
                this.removeLogoFlag = Boolean(this.profile?.logo);
            } else {
                this.bannerUpload = null;
                this.removeBannerFlag = Boolean(this.profile?.banner);
            }
        },
        moveSection(index, offset) {
            const target = index + offset;
            if (target < 0 || target >= this.draft.sectionOrder.length) return;
            const [section] = this.draft.sectionOrder.splice(index, 1);
            this.draft.sectionOrder.splice(target, 0, section);
        },
        async saveProfile() {
            const links = this.draft.linksText.split(/\r?\n/)
                .map((line) => line.trim())
                .filter(Boolean)
                .map((line) => {
                    const separator = line.indexOf('|');
                    return separator > 0
                        ? { label: line.slice(0, separator).trim(), url: line.slice(separator + 1).trim() }
                        : null;
                });
            if (links.length > 5 || links.some((link) => !link || !link.label || !/^https:\/\//i.test(link.url))) {
                this.error = this.$t('Enter up to five valid HTTPS links using label | URL.');
                this.success = '';
                return;
            }
            if (this.draft.featuredAchievements.length > 3 || this.draft.featuredLevels.length > 3) {
                this.error = this.$t('Select up to three achievements and levels.');
                this.success = '';
                return;
            }
            const earnedAchievementIds = new Set(this.achievements.map(({ id }) => id));
            const earnedLevelKeys = new Set(this.levels.map(({ name }) => name.toLocaleLowerCase()));
            if (this.draft.featuredAchievements.some((id) => !earnedAchievementIds.has(id)) ||
                this.draft.featuredLevels.some((name) => !earnedLevelKeys.has(name.toLocaleLowerCase()))) {
                this.error = this.$t('You can only feature achievements earned and levels completed or verified by this player.');
                this.success = '';
                return;
            }
            this.busy = true;
            this.error = '';
            this.success = '';
            try {
                const result = await this.submit('/api/account/profile', {
                    profile: {
                        ...(this.colorEnabled ? { color: this.draft.color } : {}),
                        ...(this.draft.title.trim() ? { title: this.draft.title.trim() } : {}),
                        ...(this.draft.bio.trim() ? { bio: this.draft.bio.trim() } : {}),
                        ...(this.draft.theme !== 'classic' ? { theme: this.draft.theme } : {}),
                        ...(links.length ? { links } : {}),
                        sections: this.draft.sectionOrder,
                        hiddenSections: profileSections
                            .filter(({ id }) => !this.draft.visibleSections[id])
                            .map(({ id }) => id),
                        ...(this.draft.featuredAchievements.length
                            ? { featuredAchievements: this.draft.featuredAchievements } : {}),
                        ...(this.draft.featuredLevels.length ? { featuredLevels: this.draft.featuredLevels } : {}),
                    },
                    logoUpload: this.logoUpload
                        ? { content: this.logoUpload.content, extension: this.logoUpload.extension }
                        : null,
                    bannerUpload: this.bannerUpload
                        ? { content: this.bannerUpload.content, extension: this.bannerUpload.extension }
                        : null,
                    removeLogo: this.removeLogoFlag,
                    removeBanner: this.removeBannerFlag,
                });
                this.profile = result.profile;
                this.savedLogoPreview = this.logoUpload?.dataUrl || '';
                this.savedBannerPreview = this.bannerUpload?.dataUrl || '';
                this.logoUpload = null;
                this.bannerUpload = null;
                this.removeLogoFlag = false;
                this.removeBannerFlag = false;
                this.success = this.$t('Player profile saved.');
            } catch (error) {
                this.error = error.message;
            } finally {
                this.busy = false;
            }
        },
        async submitRecord() {
            this.busy = true;
            this.error = '';
            this.success = '';
            try {
                await this.submit('/api/account/record-submissions', {
                    levelPath: this.recordDraft.levelPath,
                    date: this.recordDraft.date,
                    percent: this.recordDraft.percent,
                    link: this.recordDraft.link,
                    ...(this.recordDraft.hz !== '' ? { hz: this.recordDraft.hz } : {}),
                    ...(this.recordDraft.phrase ? { phrase: this.recordDraft.phrase } : {}),
                    ...(this.recordDraft.mobile ? { mobile: true } : {}),
                });
                this.recordDraft.levelPath = '';
                this.recordDraft.date = new Date().toISOString().slice(0, 10);
                this.recordDraft.percent = 100;
                this.recordDraft.link = '';
                this.recordDraft.hz = '';
                this.recordDraft.phrase = '';
                this.recordDraft.mobile = false;
                await this.loadRecordSubmissions();
                this.success = this.$t('Record submitted for review.');
            } catch (error) {
                this.error = error.message;
            } finally {
                this.busy = false;
            }
        },
    },
};
