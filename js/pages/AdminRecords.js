import { recordsApiUrl } from '../admin/config.js';
import filterRegistry, { normalizeFilterId } from '../components/List/Filters.js';
import { fetchAchievements, fetchLeaderboard, fetchList, fetchPacks, fetchPlayerProfiles, fetchRuns } from '../content.js?v=daily-roulette-achievements-1';
import { validateAchievementData, normalizeAchievementPlayer, calculatePlayerAchievements, achievementRuleTypes, getAchievementRules } from '../achievements.mjs?v=daily-roulette-achievements-1';
import { normalizePackValue, validatePackData } from '../packs.mjs';
import { getPlayerOwnedLevels } from '../profile.mjs';
import { store } from '../main.js?v=daily-roulette-achievements-1';

const levelNamePattern = /^[A-Za-z0-9][A-Za-z0-9 _'-]{0,99}$/;
const achievementRuleDescriptions = {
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

function emptyLevel(name = '') {
    return {
        id: '',
        name,
        subtitle: '-',
        author: '',
        verifier: '',
        aredl: '',
        verificationDate: '',
        verification: '',
        percentToQualify: '100',
        positionHistory: [],
        records: [],
        packs: [],
    };
}

function emptyRun(name = '') {
    return {
        id: '',
        name,
        author: '',
        expectedplacement: '',
        verifier: '',
        verification: '',
        percentToQualify: '0',
        records: [],
    };
}

function formatHistoryDate(date = new Date()) {
    return [
        String(date.getDate()).padStart(2, '0'),
        String(date.getMonth() + 1).padStart(2, '0'),
        date.getFullYear(),
    ].join('-');
}

function withPositionChange(level, oldPosition, newPosition, reason, date) {
    const positionHistory = Array.isArray(level.positionHistory) ? [...level.positionHistory] : [];
    positionHistory.push({
        date,
        change: oldPosition - newPosition,
        position: newPosition,
        reason,
    });
    return { ...level, positionHistory };
}

function levelFileContent(level) {
    const { path, rank, unavailable, ...data } = level;
    return JSON.stringify(data, null, 4);
}

function emptyAchievement() {
    return {
        id: '',
        name: '',
        description: '',
        icon: '🏆',
        points: '10',
        secret: false,
        rules: [],
    };
}

function emptyAchievementData() {
    return { achievements: [], awards: [] };
}

function emptyPack() {
    return {
        id: '',
        name: '',
        description: '',
        color: '#5087FF',
    };
}

export default {
    template: `
        <main class="page-admin-records">
            <section class="admin-records-content">
                <div class="admin-records-heading">
                    <div>
                        <p class="admin-records-eyebrow">{{ $t('Admin Panel') }}</p>
                        <h1>{{ $t('Record manager') }}</h1>
                    </div>
                    <button v-if="authorized" class="admin-records-button admin-records-button-secondary" type="button" @click="logout">
                        {{ $t('Sign out') }}
                    </button>
                </div>

                <p v-if="!recordsApiUrl" class="admin-records-message" role="alert">
                    {{ $t('Configure the Worker URL in js/admin/config.js before using this page.') }}
                </p>

                <form v-if="!authorized" class="admin-records-login" @submit.prevent="login">
                    <p>{{ $t('Sign in to edit level files and records.') }}</p>
                    <label>
                        {{ $t('Username') }}
                        <input v-model.trim="username" autocomplete="username" required :disabled="busy || !recordsApiUrl">
                    </label>
                    <label>
                        {{ $t('Password') }}
                        <input v-model="password" type="password" autocomplete="current-password" required :disabled="busy || !recordsApiUrl">
                    </label>
                    <button class="admin-records-button" type="submit" :disabled="busy || !recordsApiUrl">
                        {{ $t('Sign in') }}
                    </button>
                </form>

                <section v-else class="admin-records-editor">
                    <p class="admin-records-hint">{{ $t('Changes are committed directly to the repository.') }}</p>
                    <div class="admin-records-categories">
                        <section
                            v-for="group in categoryGroups"
                            :key="group.id"
                            class="admin-records-category-section"
                        >
                            <h2>{{ $t(group.label) }}</h2>
                            <div class="admin-records-category-list" role="group" :aria-label="$t(group.label)">
                                <button
                                    v-for="category in group.categories"
                                    :key="category.id"
                                    class="admin-records-category"
                                    :class="{ active: selectedCategory === category.id }"
                                    type="button"
                                    :aria-pressed="selectedCategory === category.id"
                                    @click="selectCategory(category.id)"
                                    :disabled="busy"
                                >{{ $t(category.label) }}</button>
                            </div>
                        </section>
                    </div>
                    <section v-if="selectedCategory === 'changelog'" class="admin-records-changelog-manager">
                        <form class="admin-records-changelog-form" @submit.prevent="addChangelogEntry">
                            <label>
                                {{ $t('Date') }}
                                <input v-model="changelogDraft.date" type="date" required :disabled="busy">
                            </label>
                            <label class="admin-records-field-wide">
                                {{ $t('Changelog message') }}
                                <textarea v-model.trim="changelogDraft.message" rows="3" maxlength="4000" required :disabled="busy"></textarea>
                            </label>
                            <label class="admin-records-featured">
                                <input v-model="changelogDraft.featured" type="checkbox" :disabled="busy">
                                {{ $t('Featured update') }}
                            </label>
                            <button class="admin-records-button admin-records-button-secondary" type="submit" :disabled="busy">
                                {{ $t('Publish changelog entry') }}
                            </button>
                        </form>

                        <section class="admin-records-changelog-list">
                            <h2>{{ $t('Changelog entries') }} ({{ changelogEntries.length }})</h2>
                            <p v-if="!changelogEntries.length" class="admin-records-hint">{{ $t('No changelog entries yet.') }}</p>
                            <article v-for="(entry, index) in changelogEntries" :key="entry.date + '-' + index" class="admin-records-changelog-entry">
                                <div class="admin-records-changelog-body">
                                    <strong>{{ entry.date }}</strong>
                                    <span v-if="entry.featured" class="admin-records-changelog-featured">{{ $t('Featured update') }}</span>
                                    <template v-if="editingChangelogIndex === index">
                                        <textarea
                                            v-model="editingChangelogText"
                                            rows="5"
                                            maxlength="4000"
                                            :disabled="busy"
                                        ></textarea>
                                        <label class="admin-records-changelog-edit-featured">
                                            <input v-model="editingChangelogFeatured" type="checkbox" :disabled="busy">
                                            {{ $t('Featured update') }}
                                        </label>
                                    </template>
                                    <p v-else>{{ entry.message.replace(/<br\\s*\\/?\\s*>/gi, ' ') }}</p>
                                </div>
                                <div class="admin-records-changelog-actions">
                                    <template v-if="editingChangelogIndex === index">
                                        <button class="admin-records-button" type="button" @click="saveChangelogEdit(index)" :disabled="busy">
                                            {{ $t('Save changelog') }}
                                        </button>
                                        <button class="admin-records-button admin-records-button-secondary" type="button" @click="cancelChangelogEdit" :disabled="busy">
                                            {{ $t('Cancel') }}
                                        </button>
                                    </template>
                                    <template v-else>
                                        <button class="admin-records-button admin-records-button-secondary" type="button" @click="startChangelogEdit(index)" :disabled="busy">
                                            {{ $t('Edit changelog') }}
                                        </button>
                                        <button class="admin-records-button admin-records-button-danger" type="button" @click="deleteChangelogEntry(index)" :disabled="busy">
                                            {{ $t('Delete changelog') }}
                                        </button>
                                    </template>
                                </div>
                            </article>
                        </section>
                    </section>
                    <section v-else-if="selectedCategory === 'site-settings'" class="admin-records-site-settings">
                        <form class="admin-records-site-settings-form" @submit.prevent="saveSiteSettings">
                            <h2>{{ $t('Site settings') }}</h2>
                            <label>
                                {{ $t('Version label') }}
                                <input
                                    v-model.trim="siteVersionDraft"
                                    maxlength="80"
                                    required
                                    :disabled="busy || !siteSettingsLoaded"
                                >
                            </label>
                            <button class="admin-records-button" type="submit" :disabled="busy || !siteSettingsLoaded">
                                {{ $t('Save version') }}
                            </button>
                        </form>
                        <section class="admin-records-site-settings-action">
                            <div>
                                <h2>{{ $t('Leaderboard history') }}</h2>
                                <p>{{ $t('Recalculate today’s leaderboard snapshot using current levels and achievement points.') }}</p>
                            </div>
                            <button
                                class="admin-records-button admin-records-button-secondary"
                                type="button"
                                @click="requestLeaderboardSnapshot"
                                :disabled="busy"
                            >
                                {{ $t('Refresh leaderboard graph') }}
                            </button>
                        </section>
                    </section>
                    <section v-else-if="selectedCategory === 'account-links'" class="admin-records-site-settings">
                        <h2>{{ $t('Player link requests') }}</h2>
                        <p class="admin-records-hint">{{ $t('Review requests to link user accounts with leaderboard players.') }}</p>
                        <p v-if="!pendingPlayerLinks.length && playerLinksLoaded" class="admin-records-hint">
                            {{ $t('There are no pending player-link requests.') }}
                        </p>
                        <article v-for="request in pendingPlayerLinks" :key="request.id" class="admin-player-link-request">
                            <div>
                                <strong>{{ request.playerName }}</strong>
                                <span>{{ request.username }}</span>
                            </div>
                            <div>
                                <button
                                    class="admin-records-button"
                                    type="button"
                                    :disabled="busy"
                                    @click="resolvePlayerLink(request, 'approve')"
                                >{{ $t('Approve') }}</button>
                                <button
                                    class="admin-records-button admin-records-button-danger"
                                    type="button"
                                    :disabled="busy"
                                    @click="resolvePlayerLink(request, 'reject')"
                                >{{ $t('Reject') }}</button>
                            </div>
                        </article>
                    </section>
                    <section v-else-if="selectedCategory === 'record-submissions'" class="admin-records-site-settings">
                        <h2>{{ $t('Record submissions') }}</h2>
                        <p class="admin-records-hint">{{ $t('Review player-submitted records. Approval adds the record to the existing level file.') }}</p>
                        <p v-if="!recordSubmissions.length && recordSubmissionsLoaded" class="admin-records-hint">
                            {{ $t('There are no record submissions awaiting review.') }}
                        </p>
                        <article v-for="submission in recordSubmissions" :key="submission.id" class="admin-player-link-request admin-record-submission-request">
                            <div>
                                <strong>{{ submission.playerName }} · {{ submission.levelPath }}</strong>
                                <span>{{ submission.username }} · {{ submission.record.date }} · {{ submission.record.percent }}%</span>
                                <span v-if="submission.record.hz">{{ submission.record.hz }} Hz</span>
                                <span v-if="submission.record.phrase">{{ submission.record.phrase }}</span>
                                <span v-if="submission.record.mobile">{{ $t('Played on mobile') }}</span>
                                <a v-if="submission.record.link && submission.record.link !== 'No video'" :href="submission.record.link" target="_blank" rel="noopener noreferrer">{{ $t('Watch submitted video') }}</a>
                                <span v-else>{{ $t('No video') }}</span>
                                <small>{{ $t(submission.status) }}</small>
                            </div>
                            <div>
                                <button
                                    class="admin-records-button"
                                    type="button"
                                    :disabled="busy || !canReviewRecordSubmission(submission)"
                                    @click="resolveRecordSubmission(submission, 'approve')"
                                >{{ $t('Approve') }}</button>
                                <button
                                    class="admin-records-button admin-records-button-danger"
                                    type="button"
                                    :disabled="busy || submission.status !== 'pending'"
                                    @click="resolveRecordSubmission(submission, 'reject')"
                                >{{ $t('Reject') }}</button>
                            </div>
                        </article>
                    </section>
                    <section v-else-if="selectedCategory === 'account-recovery'" class="admin-records-site-settings">
                        <h2>{{ $t('Account recovery') }}</h2>
                        <p class="admin-records-hint">{{ $t('Verify the requester through a trusted channel before issuing a reset link.') }}</p>
                        <form class="admin-records-site-settings-form" @submit.prevent="createAccountRecoveryLink">
                            <label>
                                {{ $t('Account username') }}
                                <input v-model.trim="recoveryUsername" type="text" autocomplete="username" minlength="3" maxlength="24" required :disabled="busy">
                            </label>
                            <button class="admin-records-button" type="submit" :disabled="busy">
                                {{ $t('Generate reset link') }}
                            </button>
                        </form>
                        <label v-if="recoveryLink" class="admin-records-search">
                            {{ $t('One-time password reset link') }}
                            <input type="text" :value="recoveryLink" readonly @focus="$event.target.select()">
                        </label>
                        <p v-if="recoveryLink" class="admin-records-hint">
                            {{ $t('This link expires in one hour. Share it privately with the verified user.') }}
                        </p>
                    </section>
                    <section v-else-if="selectedCategory === 'player-profiles'" class="admin-records-site-settings">
                        <div class="admin-player-profiles-layout">
                        <form class="admin-player-profile-form" @submit.prevent="savePlayerProfile">
                            <h2>{{ $t('Player profiles') }}</h2>
                            <p class="admin-records-hint">{{ $t('Customize a player profile appearance and featured content.') }}</p>
                            <label>
                                {{ $t('Player') }}
                                <select
                                    v-model="playerProfileDraft.user"
                                    required
                                    :disabled="busy || !playerProfilesLoaded"
                                    @change="selectPlayerProfile"
                                >
                                    <option value="" disabled>{{ $t('Select a player') }}</option>
                                    <option v-for="player in knownPlayers" :key="player" :value="player">{{ player }}</option>
                                </select>
                            </label>
                            <label class="admin-records-featured">
                                <input v-model="playerProfileColorEnabled" type="checkbox" :disabled="busy || !playerProfileDraft.user">
                                {{ $t('Use custom profile color') }}
                            </label>
                            <label>
                                {{ $t('Profile color') }}
                                <input v-model="playerProfileDraft.color" type="color" :disabled="busy || !playerProfileColorEnabled">
                            </label>
                            <label>
                                {{ $t('Profile title') }}
                                <input v-model="playerProfileDraft.title" type="text" maxlength="40" :disabled="busy || !playerProfileDraft.user">
                            </label>
                            <label>
                                {{ $t('Profile bio') }}
                                <textarea v-model="playerProfileDraft.bio" maxlength="280" rows="3" :disabled="busy || !playerProfileDraft.user"></textarea>
                            </label>
                            <label>
                                {{ $t('Profile theme') }}
                                <select v-model="playerProfileDraft.theme" :disabled="busy || !playerProfileDraft.user">
                                    <option value="classic">{{ $t('Classic') }}</option>
                                    <option value="aurora">{{ $t('Aurora') }}</option>
                                    <option value="sunset">{{ $t('Sunset') }}</option>
                                    <option value="forest">{{ $t('Forest') }}</option>
                                    <option value="midnight">{{ $t('Midnight') }}</option>
                                </select>
                            </label>
                            <label class="admin-player-profile-file">
                                {{ $t('Profile logo') }}
                                <input
                                    type="file"
                                    accept="image/png,image/jpeg,image/webp"
                                    :disabled="busy || !playerProfileDraft.user"
                                    @change="selectPlayerLogo"
                                >
                            </label>
                            <label class="admin-player-profile-file">
                                {{ $t('Profile banner') }}
                                <input
                                    type="file"
                                    accept="image/png,image/jpeg,image/webp"
                                    :disabled="busy || !playerProfileDraft.user"
                                    @change="selectPlayerBanner"
                                >
                            </label>
                            <p class="admin-records-hint">{{ $t('Use a PNG, JPEG, or WebP image up to 512 KB.') }}</p>
                            <div v-if="playerLogoPreview" class="admin-player-profile-preview">
                                <img :src="playerLogoPreview" alt="">
                                <button
                                    class="admin-records-button admin-records-button-secondary"
                                    type="button"
                                    @click="clearPlayerLogo"
                                    :disabled="busy"
                                >{{ $t('Remove logo') }}</button>
                            </div>
                            <div v-if="playerBannerPreview" class="admin-player-profile-banner-preview">
                                <img :src="playerBannerPreview" alt="">
                                <button
                                    class="admin-records-button admin-records-button-secondary"
                                    type="button"
                                    @click="clearPlayerBanner"
                                    :disabled="busy"
                                >{{ $t('Remove banner') }}</button>
                            </div>
                            <label>
                                {{ $t('Profile links') }}
                                <textarea v-model="playerProfileDraft.linksText" rows="4" :disabled="busy || !playerProfileDraft.user" :placeholder="$t('One per line: label | https://example.com')"></textarea>
                            </label>
                            <p class="admin-records-hint">{{ $t('Add up to five HTTPS links, one per line.') }}</p>
                            <label>
                                {{ $t('Featured achievements') }}
                                <select v-model="playerProfileDraft.featuredAchievements" multiple size="4" :disabled="busy || !playerProfileDraft.user">
                                    <option v-if="!profileAchievements.length" disabled>{{ $t('No earned achievements available.') }}</option>
                                    <option v-for="achievement in profileAchievements" :key="achievement.id" :value="achievement.id">{{ achievement.icon }} {{ achievement.name }}</option>
                                </select>
                            </label>
                            <p class="admin-records-hint">{{ $t('Only unlocked achievements and completed or verified levels can be featured.') }}</p>
                            <label>
                                {{ $t('Featured levels') }}
                                <select v-model="playerProfileDraft.featuredLevels" multiple size="5" :disabled="busy || !playerProfileDraft.user">
                                    <option v-if="!profileEligibleLevels.length" disabled>{{ $t('No completed or verified levels available.') }}</option>
                                    <option v-for="level in profileEligibleLevels" :key="level.name" :value="level.name">#{{ level.rank }} {{ level.name }}</option>
                                </select>
                            </label>
                            <p class="admin-records-hint">{{ $t('Select up to three achievements and levels.') }}</p>
                            <fieldset class="admin-player-profile-sections">
                                <legend>{{ $t('Profile sections') }}</legend>
                                <div v-for="(section, index) in orderedPlayerProfileSections" :key="section.id" class="admin-player-profile-section">
                                    <label class="admin-records-featured">
                                        <input v-model="playerProfileDraft.visibleSections[section.id]" type="checkbox" :disabled="busy || !playerProfileDraft.user">
                                        {{ $t(section.label) }}
                                    </label>
                                    <div>
                                        <button class="admin-records-button admin-records-button-secondary" type="button" :aria-label="$t('Move section up')" :disabled="busy || index === 0" @click="movePlayerProfileSection(index, -1)">↑</button>
                                        <button class="admin-records-button admin-records-button-secondary" type="button" :aria-label="$t('Move section down')" :disabled="busy || index === orderedPlayerProfileSections.length - 1" @click="movePlayerProfileSection(index, 1)">↓</button>
                                    </div>
                                </div>
                            </fieldset>
                            <button class="admin-records-button" type="submit" :disabled="busy || playerLogoReading || playerBannerReading || !playerProfilesLoaded || !playerProfileDraft.user">
                                {{ $t('Save player profile') }}
                            </button>
                        </form>
                        <aside class="admin-player-profile-live-preview" aria-labelledby="admin-player-profile-preview-heading">
                            <div class="admin-player-profile-preview-heading">
                                <div>
                                    <h2 id="admin-player-profile-preview-heading">{{ $t('Live profile preview') }}</h2>
                                    <p>{{ $t('Preview updates as you edit the profile.') }}</p>
                                </div>
                                <span>{{ $t('Preview') }}</span>
                            </div>
                            <p class="admin-records-hint">{{ $t('Profile statistics are examples; appearance and selected sections are live.') }}</p>
                            <p v-if="!playerProfileDraft.user" class="admin-player-profile-preview-empty">
                                {{ $t('Select a player to preview their profile.') }}
                            </p>
                            <div v-else class="admin-player-profile-preview-window">
                                <button class="mobile-board-button" type="button" disabled>← {{ $t('All players') }}</button>
                                <section
                                    class="player-profile-card admin-player-profile-preview-card"
                                    :class="[playerProfilePreviewThemeClass, { 'has-profile-banner': playerBannerPreview }]"
                                    :style="playerProfilePreviewStyle"
                                >
                                    <div class="player-identity">
                                        <img v-if="playerLogoPreview" class="player-profile-logo" :src="playerLogoPreview" alt="">
                                        <div v-else class="admin-player-profile-preview-avatar" aria-hidden="true">{{ playerProfileDraft.user.slice(0, 1).toUpperCase() }}</div>
                                        <div class="player-identity-details">
                                            <h1>{{ playerProfileDraft.user }}</h1>
                                            <p v-if="playerProfileDraft.title.trim()" class="player-profile-title">{{ playerProfileDraft.title }}</p>
                                            <span class="player-rank-badge">#1 {{ $t('Rank') }}</span>
                                            <p v-if="playerProfileDraft.bio.trim()" class="player-profile-bio">{{ playerProfileDraft.bio }}</p>
                                            <nav v-if="playerProfilePreviewLinks.length" class="player-profile-links" :aria-label="$t('Profile links')">
                                                <span v-for="(link, index) in playerProfilePreviewLinks" :key="index">{{ link.label }}</span>
                                            </nav>
                                        </div>
                                    </div>
                                    <div class="player-total-card">
                                        <span>{{ $t('Total points') }}</span>
                                        <strong>1,234.567</strong>
                                    </div>
                                </section>
                                <section
                                    v-if="playerProfilePreviewAchievements.length || playerProfilePreviewLevels.length"
                                    class="player-profile-featured"
                                >
                                    <h3>{{ $t('Featured') }}</h3>
                                    <div v-if="playerProfilePreviewAchievements.length" class="player-profile-featured-achievements">
                                        <span v-for="achievement in playerProfilePreviewAchievements" :key="achievement.id">
                                            {{ achievement.icon }} {{ achievement.name }}
                                        </span>
                                    </div>
                                    <div v-if="playerProfilePreviewLevels.length" class="player-profile-featured-levels">
                                        <span v-for="level in playerProfilePreviewLevels" :key="level.name">#{{ level.rank }} {{ level.name }}</span>
                                    </div>
                                </section>
                                <template v-for="section in visiblePlayerProfileSections" :key="section.id">
                                    <div v-if="section.id === 'summary'" class="player-summary-grid">
                                        <section class="player-summary-stat">
                                            <span>{{ $t('Levels completed') }}</span>
                                            <strong>67</strong>
                                            <p>{{ $t('Preview') }}</p>
                                        </section>
                                        <section class="player-summary-stat">
                                            <span>{{ $t('Achievement points') }}</span>
                                            <strong>150</strong>
                                            <p>{{ $t('Preview') }}</p>
                                        </section>
                                    </div>
                                    <div v-else-if="section.id === 'graph'" class="graph-container admin-player-profile-preview-graph" role="img" :aria-label="$t('Points graph preview')">
                                        <span v-for="(height, index) in [24, 43, 35, 58, 49, 73, 64, 88, 78]" :key="index" :style="{ height: height + '%' }"></span>
                                    </div>
                                    <details v-else-if="section.id === 'achievements'" class="player-profile-disclosure" open>
                                        <summary class="player-disclosure-summary"><h2>{{ $t('Achievements') }}</h2></summary>
                                        <div class="player-disclosure-content admin-player-profile-preview-items">
                                            <span v-for="achievement in playerProfilePreviewAchievements" :key="achievement.id">
                                                {{ achievement.icon }} {{ achievement.name }}
                                            </span>
                                            <p v-if="!playerProfilePreviewAchievements.length" class="player-detail-empty">{{ $t('Achievements will appear here.') }}</p>
                                        </div>
                                    </details>
                                    <details v-else-if="section.id === 'packs'" class="player-profile-disclosure" open>
                                        <summary class="player-disclosure-summary"><h2>{{ $t('Pack progress') }}</h2></summary>
                                        <div class="admin-player-profile-preview-pack">
                                            <span>{{ $t('Sample pack') }}</span>
                                            <strong>8/10 {{ $t('levels completed') }}</strong>
                                        </div>
                                    </details>
                                    <details v-else-if="section.id === 'levels'" class="player-profile-disclosure" open>
                                        <summary class="player-disclosure-summary"><h2>{{ $t('Level browser') }}</h2></summary>
                                        <div class="admin-player-profile-preview-items">
                                            <span v-for="level in playerProfilePreviewLevels" :key="level.name">#{{ level.rank }} {{ level.name }}</span>
                                            <span v-if="!playerProfilePreviewLevels.length">#1 {{ $t('Sample level') }}</span>
                                        </div>
                                    </details>
                                </template>
                            </div>
                        </aside>
                        </div>
                    </section>
                    <section v-else-if="selectedCategory === 'packs'" class="admin-records-packs">
                        <div class="admin-pack-layout">
                            <section class="admin-pack-catalog">
                                <div class="admin-pack-section-heading">
                                    <div>
                                        <h2>{{ $t('Packs') }}</h2>
                                        <p>{{ $t('Packs organize levels and can be used as achievement requirements.') }}</p>
                                    </div>
                                    <span>{{ packData.packs.length }}</span>
                                </div>
                                <p v-if="!packData.packs.length" class="admin-records-hint">{{ $t('No packs have been created yet.') }}</p>
                                <article v-for="pack in packData.packs" :key="pack.id" class="admin-pack-card">
                                    <div class="admin-pack-card-heading">
                                        <span class="admin-records-pack-swatch" :style="{ backgroundColor: pack.color }" aria-hidden="true"></span>
                                        <div>
                                            <h3>{{ pack.name }}</h3>
                                            <small>{{ packLevelEntries(pack).length }} {{ $t('levels') }}</small>
                                        </div>
                                        <div class="admin-pack-actions">
                                            <button class="admin-records-button admin-records-button-secondary" type="button" @click="editPack(pack)" :disabled="busy">{{ $t('Edit') }}</button>
                                            <button class="admin-records-button admin-records-button-danger" type="button" @click="deletePack(pack)" :disabled="busy">{{ $t('Delete') }}</button>
                                        </div>
                                    </div>
                                    <p>{{ pack.description }}</p>
                                    <details class="admin-pack-levels">
                                        <summary>{{ $t('View pack levels') }} ({{ packLevelEntries(pack).length }})</summary>
                                        <ol>
                                            <li v-for="level in packLevelEntries(pack)" :key="level.path">
                                                <button type="button" @click="editPackLevel(level)" :disabled="busy">
                                                    <span>#{{ level.rank }}</span>{{ level.name }}
                                                </button>
                                            </li>
                                            <li v-if="!packLevelEntries(pack).length" class="admin-pack-empty">{{ $t('No levels assigned yet.') }}</li>
                                        </ol>
                                    </details>
                                </article>
                            </section>

                            <form class="admin-pack-editor" @submit.prevent="savePack">
                                <h2>{{ $t(packEditingId ? 'Edit pack' : 'Create pack') }}</h2>
                                <label>
                                    {{ $t('Pack ID') }}
                                    <input v-model.trim="packDraft.id" maxlength="60" pattern="[a-z0-9][a-z0-9_-]*" required :disabled="busy || Boolean(packEditingId)">
                                </label>
                                <label>
                                    {{ $t('Pack name') }}
                                    <input v-model.trim="packDraft.name" maxlength="100" required :disabled="busy">
                                </label>
                                <label>
                                    {{ $t('Description') }}
                                    <textarea v-model.trim="packDraft.description" maxlength="500" rows="3" required :disabled="busy"></textarea>
                                </label>
                                <label class="admin-pack-color-field">
                                    {{ $t('Pack color') }}
                                    <input v-model="packDraft.color" type="color" :disabled="busy">
                                </label>
                                <section class="admin-pack-level-selection">
                                    <div class="admin-pack-section-heading">
                                        <div>
                                            <h3>{{ $t('Pack levels') }}</h3>
                                            <p>{{ $t('Select the levels that belong to this pack.') }}</p>
                                        </div>
                                        <span>{{ selectedPackLevelPaths.length }} {{ $t('selected') }}</span>
                                    </div>
                                    <label>
                                        {{ $t('Search levels') }}
                                        <input v-model.trim="membershipSearch" type="search" :disabled="busy">
                                    </label>
                                    <div class="admin-pack-level-picker" role="group" :aria-label="$t('Pack levels')">
                                        <label v-for="level in packMembershipLevels" :key="level.path" class="admin-pack-level-option">
                                            <input v-model="selectedPackLevelPaths" type="checkbox" :value="level.path" :disabled="busy || level.unavailable">
                                            <span class="admin-pack-level-rank">#{{ level.rank }}</span>
                                            <span>{{ level.name }}</span>
                                        </label>
                                        <p v-if="!packMembershipLevels.length" class="admin-records-hint">{{ $t('No levels match this search.') }}</p>
                                    </div>
                                </section>
                                <div class="admin-pack-editor-actions">
                                    <button class="admin-records-button" type="submit" :disabled="busy || !packDataLoaded">{{ $t(packEditingId ? 'Save pack' : 'Create pack') }}</button>
                                    <button v-if="packEditingId" class="admin-records-button admin-records-button-secondary" type="button" @click="cancelPackEdit" :disabled="busy">{{ $t('Cancel') }}</button>
                                </div>
                            </form>
                        </div>
                    </section>
                    <section v-else-if="selectedCategory === 'achievements'" class="admin-records-achievements">
                        <div class="admin-records-achievement-columns">
                            <section class="admin-records-achievement-panel">
                                <form class="admin-records-achievement-form" @submit.prevent="saveAchievement">
                                    <h2>{{ $t(achievementEditingId ? 'Edit achievement' : 'Create achievement') }}</h2>
                                    <label>
                                        {{ $t('Achievement ID') }}
                                        <input v-model.trim="achievementDraft.id" maxlength="60" pattern="[a-z0-9][a-z0-9-]*" required :disabled="busy || Boolean(achievementEditingId)">
                                    </label>
                                    <label>
                                        {{ $t('Achievement name') }}
                                        <input v-model.trim="achievementDraft.name" maxlength="100" required :disabled="busy">
                                    </label>
                                    <label>
                                        {{ $t('Description') }}
                                        <textarea v-model.trim="achievementDraft.description" maxlength="500" rows="3" required :disabled="busy"></textarea>
                                    </label>
                                    <div class="admin-records-achievement-inline-fields">
                                        <label>
                                            {{ $t('Icon (emoji)') }}
                                            <input v-model.trim="achievementDraft.icon" maxlength="16" required :disabled="busy">
                                        </label>
                                        <label>
                                            {{ $t('Achievement points') }}
                                            <input v-model.number="achievementDraft.points" type="number" min="0" max="100000" step="1" required :disabled="busy">
                                        </label>
                                    </div>
                                    <label class="admin-records-featured">
                                        <input v-model="achievementDraft.secret" type="checkbox" :disabled="busy">
                                        {{ $t('Secret achievement (shown as SECRET in the public catalog)') }}
                                    </label>
                                    <section class="admin-records-achievement-requirements">
                                        <div class="admin-records-section-heading">
                                            <h3>{{ $t('Achievement requirements') }}</h3>
                                            <button class="admin-records-button admin-records-button-secondary" type="button" @click="addAchievementRequirement" :disabled="busy">
                                                {{ $t('Add requirement') }}
                                            </button>
                                        </div>
                                        <p class="admin-records-hint">{{ $t('All requirements must be met. Leave empty for manual awards only.') }}</p>
                                        <div v-for="(requirement, index) in achievementDraft.rules" :key="index" class="admin-records-achievement-requirement" :class="{ 'admin-records-achievement-requirement-top': requirement.type === 'completed_top' }">
                                            <label>
                                                {{ $t('Requirement {number}', { number: index + 1 }) }}
                                                <select v-model="requirement.type" @change="normalizeAchievementRequirement(requirement)" :disabled="busy">
                                                    <option v-for="rule in achievementRuleTypes" :key="rule.id" :value="rule.id">{{ $t(rule.label) }}</option>
                                                </select>
                                            </label>
                                            <label v-if="requirement.type === 'completed_levels'" class="admin-records-achievement-levels">
                                                {{ $t('Select levels') }}
                                                <select v-model="requirement.levels" multiple size="6" required :disabled="busy">
                                                    <option v-for="level in levelEntries.filter((entry) => !entry.unavailable)" :key="level.path" :value="level.name">
                                                        #{{ level.rank }} — {{ level.name }}
                                                    </option>
                                                </select>
                                                <small>{{ $t('Every selected level is required.') }}</small>
                                            </label>
                                            <label v-else-if="requirement.type === 'completed_packs'" class="admin-records-achievement-levels">
                                                {{ $t('Select packs') }}
                                                <select v-model="requirement.packs" multiple size="5" required :disabled="busy || !packData.packs.length">
                                                    <option v-for="pack in packData.packs" :key="pack.id" :value="pack.id">
                                                        {{ pack.name }} · {{ packLevelEntries(pack).length }} {{ $t('levels') }}
                                                    </option>
                                                </select>
                                                <small>{{ $t('Every selected pack must be completed.') }}</small>
                                            </label>
                                            <template v-else-if="requirement.type !== 'completed_packs'">
                                                <label>
                                                    {{ $t(requirement.type === 'completed_top' ? 'Number of levels' : requirement.type === 'completed_all_top' ? 'Top rank limit' : 'Rule threshold') }}
                                                    <input
                                                        v-model.number="requirement.threshold"
                                                        type="number"
                                                        min="1"
                                                        :max="requirement.type === 'rank' ? 300 : requirement.type === 'completed_all_top' ? Math.min(levelEntries.length || 300, 300) : requirement.type === 'completed_top' ? requirement.top : 1000000"
                                                        step="1"
                                                        required
                                                        :disabled="busy"
                                                    >
                                                </label>
                                                <label v-if="requirement.type === 'completed_top'">
                                                    {{ $t('Top rank limit') }}
                                                    <input v-model.number="requirement.top" type="number" min="1" :max="Math.min(levelEntries.length || 300, 300)" step="1" required :disabled="busy">
                                                </label>
                                            </template>
                                            <button class="admin-records-button admin-records-button-danger" type="button" :aria-label="$t('Remove requirement {number}', { number: index + 1 })" @click="removeAchievementRequirement(index)" :disabled="busy">×</button>
                                        </div>
                                    </section>
                                    <div class="admin-records-achievement-actions">
                                        <button class="admin-records-button" type="submit" :disabled="busy">{{ $t(achievementEditingId ? 'Save achievement' : 'Create achievement') }}</button>
                                        <button v-if="achievementEditingId" class="admin-records-button admin-records-button-secondary" type="button" @click="cancelAchievementEdit" :disabled="busy">{{ $t('Cancel') }}</button>
                                    </div>
                                </form>

                                <div class="admin-records-achievement-list">
                                    <h2>{{ $t('Achievement catalog') }} ({{ achievementData.achievements.length }})</h2>
                                    <p v-if="!achievementData.achievements.length" class="admin-records-hint">{{ $t('No achievements have been created yet.') }}</p>
                                    <article v-for="achievement in achievementData.achievements" :key="achievement.id" class="admin-records-achievement-entry">
                                        <div>
                                            <strong>
                                                <template v-if="achievement.secret">{{ $t('SECRET') }}</template>
                                                <template v-else>{{ achievement.icon }} {{ achievement.name }}</template>
                                            </strong>
                                            <p>{{ achievement.description }}</p>
                                            <small>{{ achievement.id }} · {{ achievement.points }} {{ $t('Achievement points') }} · {{ achievementRequirementsDescription(achievement) }}</small>
                                        </div>
                                        <div class="admin-records-achievement-actions">
                                            <button class="admin-records-button admin-records-button-secondary" type="button" @click="editAchievement(achievement)" :disabled="busy">{{ $t('Edit') }}</button>
                                            <button class="admin-records-button admin-records-button-danger" type="button" @click="deleteAchievement(achievement)" :disabled="busy">{{ $t('Delete') }}</button>
                                        </div>
                                    </article>
                                </div>
                            </section>

                            <section class="admin-records-achievement-panel">
                                <h2>{{ $t('Manage player achievements') }}</h2>
                                <p class="admin-records-hint">{{ $t('Automatic achievements use base leaderboard points and rank before achievement points are added. Completed-level thresholds include verified levels. Admin overrides can grant, revoke, or restore rule-based eligibility.') }}</p>
                                <div class="admin-records-achievement-award-form">
                                    <label>
                                        {{ $t('Player') }}
                                        <input v-model.trim="achievementPlayerName" list="achievement-player-options" maxlength="100" :disabled="busy">
                                        <datalist id="achievement-player-options">
                                            <option v-for="player in achievementPlayers" :key="player.user" :value="player.user"></option>
                                        </datalist>
                                    </label>
                                    <label>
                                        {{ $t('Achievement') }}
                                        <select v-model="selectedAchievementId" :disabled="busy || !achievementData.achievements.length">
                                            <option value="">{{ $t('Select achievement') }}</option>
                                            <option v-for="achievement in achievementData.achievements" :key="achievement.id" :value="achievement.id">{{ achievement.icon }} {{ achievement.name }}</option>
                                        </select>
                                    </label>
                                    <div class="admin-records-achievement-actions">
                                        <button class="admin-records-button" type="button" @click="setPlayerAchievement(true)" :disabled="busy || !selectedAchievementId || !achievementPlayerName.trim() || selectedPlayerAchievementIsEarned">{{ $t('Grant achievement') }}</button>
                                        <button class="admin-records-button admin-records-button-danger" type="button" @click="setPlayerAchievement(false)" :disabled="busy || !selectedAchievementId || !achievementPlayerName.trim() || !selectedPlayerAchievementIsEarned">{{ $t('Revoke achievement') }}</button>
                                        <button class="admin-records-button admin-records-button-secondary" type="button" @click="setPlayerAchievement(null)" :disabled="busy || !selectedAchievementId || !achievementPlayerName.trim() || !selectedPlayerAchievementOverride">{{ $t('Restore default status') }}</button>
                                    </div>
                                </div>
                                <div v-if="selectedAchievementId && achievementPlayerName.trim()" class="admin-records-achievement-status">
                                    <h3>{{ $t('Current status for {player}', { player: achievementPlayerName }) }}</h3>
                                    <p>{{ selectedPlayerAchievementStatus }}</p>
                                </div>
                                <div v-if="playerAchievementResults.achievements.length" class="admin-records-achievement-earned">
                                    <h3>{{ $t('Earned achievements') }} · {{ playerAchievementResults.totalPoints }} {{ $t('Achievement points') }}</h3>
                                    <ul>
                                        <li v-for="achievement in playerAchievementResults.achievements" :key="achievement.id">{{ achievement.icon }} {{ achievement.name }} <span>+{{ achievement.points }}</span></li>
                                    </ul>
                                </div>
                            </section>
                        </div>
                    </section>
                    <div v-else class="admin-records-workspace">
                        <aside class="admin-records-sidebar">
                    <div class="admin-records-controls">
                        <form class="admin-records-create" @submit.prevent="createItem">
                            <label>
                                {{ $t('Level name') }}
                                <input v-model.trim="newLevelName" maxlength="100" :disabled="busy">
                            </label>
                            <label v-if="selectedCategory === 'records'">
                                {{ $t('New level position') }}
                                <input v-model.number="newLevelRank" type="number" min="1" :max="Math.min(levelEntries.length + 1, 300)" step="1" :disabled="busy">
                            </label>
                            <label v-else>
                                {{ $t('New verification position') }}
                                <input v-model.number="selectedRunPosition" type="number" min="1" :max="Math.min(runEntries.length + 1, 300)" step="1" :disabled="busy">
                            </label>
                            <button class="admin-records-button admin-records-button-secondary" type="submit" :disabled="busy">
                                {{ $t(selectedCategory === 'verifications' ? 'Add verification' : 'Add level') }}
                            </button>
                            <small>{{ $t(selectedCategory === 'verifications' ? 'Add verification or progress for a level not yet in the list.' : 'Add a level at the selected position in the list.') }}</small>
                        </form>
                    </div>

                    <section class="admin-records-level-list">
                        <label class="admin-records-search">
                            {{ $t('Search by name') }}
                            <input v-model.trim="searchQuery" type="search" :disabled="busy">
                        </label>
                        <h2>{{ $t(selectedCategory === 'verifications' ? 'Off-list verifications' : 'Levels in list') }} ({{ filteredItems.length }})</h2>
                        <p v-if="!filteredItems.length" class="admin-records-hint">{{ $t('No entries match this search.') }}</p>
                        <button
                            v-for="item in filteredItems"
                            :key="item.path"
                            class="admin-records-level-item"
                            :class="{ active: selectedName === item.path }"
                            :title="item.summary"
                            type="button"
                            @click="selectItem(item)"
                            :disabled="busy"
                        >
                            <span class="admin-records-level-rank">#{{ item.rank }}</span>
                            <span class="admin-records-level-name">{{ item.name }}</span>
                            <span class="admin-records-level-summary">{{ item.summary }}</span>
                        </button>
                    </section>
                        </aside>

                    <form v-if="selectedName" class="admin-records-form" @submit.prevent="saveLevel">
                        <section v-if="selectedCategory === 'records'" class="admin-records-placement">
                            <label v-if="!isNewLevel">
                                {{ $t('Position in list') }}
                                <input v-model.number="selectedLevelPosition" type="number" min="1" :max="levels.length" step="1" :disabled="busy">
                            </label>
                            <label v-if="!isNewLevel" class="admin-records-swap-position">
                                {{ $t('Swap with position') }}
                                <div>
                                    <input v-model.number="swapLevelPosition" type="number" min="1" :max="levels.length" step="1" :disabled="busy">
                                    <button class="admin-records-button admin-records-button-secondary" type="button" @click="swapLevel" :disabled="busy">
                                        {{ $t('Swap levels') }}
                                    </button>
                                </div>
                            </label>
                            <p v-else class="admin-records-hint">{{ $t('This level will be inserted at position {position}.', { position: newLevelRank }) }}</p>
                            <button
                                v-if="!isNewLevel"
                                class="admin-records-button admin-records-button-danger"
                                type="button"
                                @click="deleteLevel"
                                :disabled="busy"
                            >{{ $t('Delete level') }}</button>
                        </section>
                        <section v-if="selectedCategory === 'verifications'" class="admin-records-section">
                            <h2>{{ $t('Verification information') }}</h2>
                            <label v-if="!isNewLevel" class="admin-records-position">
                                {{ $t('Verification position') }}
                                <input v-model.number="selectedRunPosition" type="number" min="1" :max="runEntries.length" step="1" :disabled="busy">
                            </label>
                            <div class="admin-records-fields">
                                <label>
                                    {{ $t('Level name') }}
                                    <input v-model.trim="runForm.name" required :disabled="busy">
                                </label>
                                <label>
                                    {{ $t('Level ID') }}
                                    <input v-model.trim="runForm.id" type="number" min="1" step="1" required :disabled="busy">
                                </label>
                                <label>
                                    {{ $t('Creator') }}
                                    <input v-model.trim="runForm.author" :disabled="busy">
                                </label>
                                <label>
                                    {{ $t('Verifier') }}
                                    <input v-model.trim="runForm.verifier" :disabled="busy">
                                </label>
                                <label>
                                    {{ $t('Expected Placement') }}
                                    <input v-model.trim="runForm.expectedplacement" :disabled="busy">
                                </label>
                                <label>
                                    {{ $t('Qualification percentage') }}
                                    <input v-model="runForm.percentToQualify" type="number" min="0" max="100" step="any" :disabled="busy">
                                </label>
                                <label class="admin-records-field-wide">
                                    {{ $t('Verification video URL') }}
                                    <input v-model.trim="runForm.verification" type="url" :disabled="busy">
                                </label>
                            </div>
                        </section>
                        <section v-else class="admin-records-section">
                            <h2>{{ $t('Level information') }}</h2>
                            <div class="admin-records-fields">
                                <label>
                                    {{ $t('Level name') }}
                                    <input v-model.trim="levelForm.name" required :disabled="busy || !isNewLevel">
                                </label>
                                <label>
                                    {{ $t('Level ID') }}
                                    <input v-model.trim="levelForm.id" type="number" min="1" step="1" required :disabled="busy">
                                </label>
                                <label>
                                    {{ $t('Subtitle') }}
                                    <input v-model="levelForm.subtitle" :disabled="busy">
                                </label>
                                <label>
                                    {{ $t('Creator') }}
                                    <input v-model.trim="levelForm.author" :disabled="busy">
                                </label>
                                <label>
                                    {{ $t('Verifier') }}
                                    <input v-model.trim="levelForm.verifier" :disabled="busy">
                                </label>
                                <label>
                                    {{ $t('AREDL placement') }}
                                    <input v-model.trim="levelForm.aredl" :disabled="busy">
                                </label>
                                <label>
                                    {{ $t('Verification date') }}
                                    <input v-model="levelForm.verificationDate" type="date" :disabled="busy">
                                </label>
                                <label>
                                    {{ $t('Qualification percentage') }}
                                    <input v-model="levelForm.percentToQualify" type="number" min="0" max="100" step="any" required :disabled="busy">
                                </label>
                                <label class="admin-records-field-wide">
                                    {{ $t('Verification video URL') }}
                                    <input v-model.trim="levelForm.verification" type="url" :disabled="busy">
                                </label>
                                <label class="admin-records-field-wide">
                                    {{ $t('Search filters') }}
                                    <input v-model.trim="filterSearch" type="search" :disabled="busy">
                                </label>
                                <div class="admin-records-field-wide admin-records-filter-options" role="group" :aria-label="$t('Gameplay filters')">
                                    <p class="admin-records-filter-heading">{{ $t('Gameplay filters') }} ({{ selectedFilterIds.length }})</p>
                                    <label v-for="filter in visibleFilterOptions" :key="filter.id" class="admin-records-filter-option">
                                        <input v-model="selectedFilterIds" type="checkbox" :value="filter.id" :disabled="busy">
                                        <span>{{ $t(filter.name) }}</span>
                                    </label>
                                    <p v-if="!visibleFilterOptions.length" class="admin-records-hint">{{ $t('No filters match this search.') }}</p>
                                </div>
                            </div>
                        </section>

                        <section v-if="selectedCategory !== 'verifications'" class="admin-records-section">
                            <div class="admin-records-section-heading">
                                <h2>{{ $t('Position history') }}</h2>
                                <button class="admin-records-button admin-records-button-secondary" type="button" @click="addHistoryEntry" :disabled="busy">
                                    {{ $t('Add history entry') }}
                                </button>
                            </div>
                            <p class="admin-records-hint">{{ $t('History date format: DD-MM-YYYY.') }}</p>
                            <div v-for="(entry, index) in levelForm.positionHistory" :key="index" class="admin-records-history-entry">
                                <label>
                                    {{ $t('Date') }}
                                    <input v-model.trim="entry.date" placeholder="DD-MM-YYYY" :disabled="busy">
                                </label>
                                <label>
                                    {{ $t('Position') }}
                                    <input v-model="entry.position" type="number" min="1" step="1" :disabled="busy">
                                </label>
                                <label>
                                    {{ $t('Change') }}
                                    <input v-model="entry.change" type="number" step="1" :disabled="busy">
                                </label>
                                <label>
                                    {{ $t('Reason') }}
                                    <input v-model.trim="entry.reason" :disabled="busy">
                                </label>
                                <button
                                    class="admin-records-button admin-records-button-secondary"
                                    type="button"
                                    :aria-label="$t('Remove history entry')"
                                    @click="removeHistoryEntry(index)"
                                    :disabled="busy"
                                >×</button>
                            </div>
                        </section>

                        <section v-if="selectedCategory !== 'verifications'" class="admin-records-records">
                            <h2>{{ $t('Records') }} ({{ currentRecords.length }})</h2>
                            <ul v-if="currentRecords.length">
                                <li v-for="(record, index) in currentRecords" :key="index">
                                    <span>{{ record.user }} — {{ record.percent }}% — {{ record.date }}</span>
                                    <button
                                        class="admin-records-button admin-records-button-secondary"
                                        type="button"
                                        :aria-label="$t('Remove record')"
                                        @click="removeRecord(index)"
                                        :disabled="busy"
                                    >×</button>
                                </li>
                            </ul>
                            <div class="admin-records-record-form">
                                <label>
                                    {{ $t('Player') }}
                                    <input v-model.trim="recordDraft.user" :disabled="busy">
                                </label>
                                <label>
                                    {{ $t('Percentage') }}
                                    <input v-model="recordDraft.percent" type="number" min="0" max="100" step="any" :disabled="busy">
                                </label>
                                <label>
                                    {{ $t('Date') }}
                                    <input v-model="recordDraft.date" type="date" :disabled="busy">
                                </label>
                                <label>
                                    {{ $t('Video link') }}
                                    <input v-model.trim="recordDraft.link" type="text" :disabled="busy">
                                </label>
                                <label>
                                    {{ $t('Refresh rate (Hz)') }}
                                    <input v-model="recordDraft.hz" type="number" min="1" step="1" :disabled="busy">
                                </label>
                                <label>
                                    {{ $t('Phrase (optional)') }}
                                    <input v-model.trim="recordDraft.phrase" :disabled="busy">
                                </label>
                                <label class="admin-records-mobile">
                                    <input v-model="recordDraft.mobile" type="checkbox" :disabled="busy">
                                    {{ $t('Mobile record') }}
                                </label>
                                <button class="admin-records-button admin-records-button-secondary" type="button" @click="addRecord" :disabled="busy">
                                    {{ $t('Add record') }}
                                </button>
                            </div>
                        </section>
                        <div class="admin-records-actions">
                            <button
                                v-if="selectedCategory === 'verifications' && !isNewLevel"
                                class="admin-records-button admin-records-button-danger"
                                type="button"
                                @click="deleteRun"
                                :disabled="busy"
                            >{{ $t('Delete verification') }}</button>
                            <button class="admin-records-button" type="submit" :disabled="busy">
                                {{ busy ? $t('Loading...') : $t('Save changes') }}
                            </button>
                        </div>
                    </form>
                    <section v-else class="admin-records-empty">
                        <p>{{ $t('Choose an entry from the list or create a new one.') }}</p>
                    </section>
                    </div>
                </section>

                <p v-if="error" class="admin-records-message admin-records-error" role="alert">{{ error }}</p>
                <p v-if="success" class="admin-records-message admin-records-success" role="status">{{ success }}</p>
            </section>
        </main>
    `,
    data: () => ({
        recordsApiUrl: recordsApiUrl.replace(/\/$/, ''),
        token: store.account.role === 'admin' ? store.account.token : '',
        authorized: store.account.role === 'admin',
        username: '',
        password: '',
        categoryGroups: [
            {
                id: 'levels-records',
                label: 'Levels & records',
                categories: [
                    { id: 'verifications', label: 'Verifications' },
                    { id: 'records', label: 'Records' },
                    { id: 'record-submissions', label: 'Record submissions' },
                ],
            },
            {
                id: 'player-accounts',
                label: 'Player accounts',
                categories: [
                    { id: 'account-links', label: 'Player link requests' },
                    { id: 'account-recovery', label: 'Account recovery' },
                    { id: 'player-profiles', label: 'Player profiles' },
                ],
            },
            {
                id: 'progress-rewards',
                label: 'Progress & rewards',
                categories: [
                    { id: 'packs', label: 'Packs' },
                    { id: 'achievements', label: 'Achievements' },
                ],
            },
            {
                id: 'site',
                label: 'Site',
                categories: [
                    { id: 'changelog', label: 'Changelog' },
                    { id: 'site-settings', label: 'Site settings' },
                ],
            },
        ],
        selectedCategory: 'verifications',
        levels: [],
        levelEntries: [],
        runEntries: [],
        newLevelRank: 1,
        selectedLevelPosition: 1,
        swapLevelPosition: 1,
        selectedRunPosition: 1,
        searchQuery: '',
        selectedName: '',
        newLevelName: '',
        levelForm: emptyLevel(),
        filterOptions: filterRegistry,
        filterSearch: '',
        selectedFilterIds: [],
        customFilters: [],
        packData: { packs: [] },
        packDataLoaded: false,
        packDraft: emptyPack(),
        packEditingId: '',
        selectedPackLevelPaths: [],
        membershipSearch: '',
        runForm: emptyRun(),
        isNewLevel: false,
        busy: false,
        error: '',
        success: '',
        recordDraft: {
            user: '',
            percent: '',
            date: new Date().toISOString().slice(0, 10),
            link: '',
            hz: '',
            phrase: '',
            mobile: false,
        },
        changelogDraft: {
            date: new Date().toISOString().slice(0, 10),
            message: '',
            featured: false,
        },
        changelogEntries: [],
        changelogLoaded: false,
        editingChangelogIndex: null,
        editingChangelogText: '',
        editingChangelogFeatured: false,
        siteVersionDraft: store.version,
        siteSettingsLoaded: false,
        playerProfiles: { players: [] },
        playerProfilesLoaded: false,
        profileLeaderboard: [],
        pendingPlayerLinks: [],
        playerLinksLoaded: false,
        recordSubmissions: [],
        recordSubmissionsLoaded: false,
        recoveryUsername: '',
        recoveryLink: '',
        playerProfileDraft: {
            user: '',
            color: '#999999',
            title: '',
            bio: '',
            theme: 'classic',
            linksText: '',
            featuredAchievements: [],
            featuredLevels: [],
            visibleSections: { summary: true, graph: true, achievements: true, packs: true, levels: true },
            sectionOrder: ['summary', 'graph', 'achievements', 'packs', 'levels'],
        },
        playerProfileSections: [
            { id: 'summary', label: 'Statistics' },
            { id: 'graph', label: 'Points graph' },
            { id: 'achievements', label: 'Achievements' },
            { id: 'packs', label: 'Pack progress' },
            { id: 'levels', label: 'Level browser' },
        ],
        playerProfileColorEnabled: false,
        playerLogoUpload: null,
        playerLogoReading: false,
        removePlayerLogo: false,
        playerBannerUpload: null,
        playerBannerReading: false,
        removePlayerBanner: false,
        achievementRuleTypes,
        achievementData: emptyAchievementData(),
        achievementDataLoaded: false,
        achievementDraft: emptyAchievement(),
        achievementEditingId: '',
        achievementPlayerName: '',
        selectedAchievementId: '',
        achievementPlayers: [],
    }),
    computed: {
        categories() {
            return this.categoryGroups.flatMap((group) => group.categories);
        },
        categoryItems() {
            if (this.selectedCategory === 'verifications') {
                const listedLevels = new Set(this.levels.map((level) => level.toLocaleLowerCase()));
                return this.runEntries
                    .filter((run) => !listedLevels.has(run.path.toLocaleLowerCase()))
                    .map((run) => ({
                    path: run.path,
                    name: run.name,
                    rank: this.runEntries.findIndex((entry) => entry.path === run.path) + 1,
                    summary: run.expectedplacement || '',
                }));
            }

            return this.levelEntries
                .map((level) => {
                    const records = Array.isArray(level.records) ? level.records : [];
                    const completions = records.filter((record) => Number(record.percent) === 100).length;
                    const progress = records.filter((record) => Number(record.percent) < 100).length;
                    return {
                        path: level.path,
                        name: level.name,
                        rank: level.rank,
                        summary: this.$t('Level counts: {completions} completions · {progress} progress', {
                            completions,
                            progress,
                        }),
                    };
                });
        },
        filteredItems() {
            const search = this.searchQuery.toLocaleLowerCase();
            return this.categoryItems.filter((item) =>
                !search || `${item.name} ${item.path} ${item.rank}`.toLocaleLowerCase().includes(search),
            );
        },
        packMembershipLevels() {
            const search = this.membershipSearch.toLocaleLowerCase();
            return this.levelEntries.filter((level) =>
                !search || `${level.name} ${level.path} ${level.rank}`.toLocaleLowerCase().includes(search),
            );
        },
        visibleFilterOptions() {
            const search = this.filterSearch.toLocaleLowerCase();
            return this.filterOptions.filter((filter) =>
                !search || `${filter.name} ${filter.id}`.toLocaleLowerCase().includes(search),
            );
        },
        knownPlayers() {
            const names = new Map();
            for (const level of this.levelEntries) {
                if (level.verifier) names.set(level.verifier.toLocaleLowerCase(), level.verifier);
                for (const record of Array.isArray(level.records) ? level.records : []) {
                    if (record.user) names.set(record.user.toLocaleLowerCase(), record.user);
                }
            }
            return [...names.values()].sort((left, right) => left.localeCompare(right));
        },
        selectedPlayerProfile() {
            const name = this.playerProfileDraft.user.toLocaleLowerCase();
            return this.playerProfiles.players.find((player) => player.user.toLocaleLowerCase() === name) || null;
        },
        selectedPlayerLeaderboardEntry() {
            const name = this.playerProfileDraft.user.toLocaleLowerCase();
            return this.profileLeaderboard.find((player) => player.user.toLocaleLowerCase() === name) || null;
        },
        profileAchievements() {
            return this.selectedPlayerLeaderboardEntry?.achievements || [];
        },
        profileEligibleLevels() {
            return getPlayerOwnedLevels(this.selectedPlayerLeaderboardEntry)
                .map(({ level: name, rank }) => ({ name, rank }));
        },
        playerLogoPreview() {
            if (this.playerLogoUpload) return this.playerLogoUpload.dataUrl;
            if (this.removePlayerLogo) return '';
            return this.selectedPlayerProfile?.logo || '';
        },
        playerBannerPreview() {
            if (this.playerBannerUpload) return this.playerBannerUpload.dataUrl;
            if (this.removePlayerBanner) return '';
            return this.selectedPlayerProfile?.banner || '';
        },
        playerProfilePreviewLinks() {
            return this.playerProfileDraft.linksText
                .split(/\r?\n/)
                .map((line) => {
                    const separator = line.indexOf('|');
                    return separator > 0
                        ? { label: line.slice(0, separator).trim(), url: line.slice(separator + 1).trim() }
                        : null;
                })
                .filter((link) => link?.label && link.url);
        },
        playerProfilePreviewAchievements() {
            return this.playerProfileDraft.featuredAchievements
                .map((id) => this.profileAchievements.find((achievement) => achievement.id === id))
                .filter(Boolean);
        },
        playerProfilePreviewLevels() {
            return this.playerProfileDraft.featuredLevels
                .map((name) => this.profileEligibleLevels.find((level) =>
                    level.name.toLocaleLowerCase() === name.toLocaleLowerCase(),
                ))
                .filter(Boolean);
        },
        visiblePlayerProfileSections() {
            return this.orderedPlayerProfileSections.filter(({ id }) =>
                this.playerProfileDraft.visibleSections[id],
            );
        },
        playerProfilePreviewThemeClass() {
            const theme = this.playerProfileDraft.theme;
            return theme && theme !== 'classic' ? `player-profile-theme-${theme}` : '';
        },
        playerProfilePreviewStyle() {
            return {
                '--profile-accent': this.playerProfileColorEnabled
                    ? this.playerProfileDraft.color
                    : 'var(--color-primary)',
                '--profile-cover': this.playerBannerPreview
                    ? `url("${this.playerBannerPreview}")`
                    : 'none',
            };
        },
        currentRecords() {
            return this.selectedCategory === 'verifications'
                ? this.runForm.records
                : this.levelForm.records;
        },
        selectedAchievementPlayer() {
            const name = normalizeAchievementPlayer(this.achievementPlayerName);
            return this.achievementPlayers.find((player) =>
                normalizeAchievementPlayer(player.user) === name,
            ) || null;
        },
        selectedPlayerAchievementOverride() {
            return this.achievementData.awards.some((award) =>
                normalizeAchievementPlayer(award.player) === normalizeAchievementPlayer(this.achievementPlayerName) &&
                award.achievementId === this.selectedAchievementId,
            );
        },
        selectedPlayerAchievementIsEarned() {
            const override = this.achievementData.awards.find((award) =>
                normalizeAchievementPlayer(award.player) === normalizeAchievementPlayer(this.achievementPlayerName) &&
                award.achievementId === this.selectedAchievementId,
            );
            return override
                ? override.granted
                : this.playerAchievementResults.achievements.some((item) => item.id === this.selectedAchievementId);
        },
        orderedPlayerProfileSections() {
            const sections = new Map(this.playerProfileSections.map((section) => [section.id, section]));
            return this.playerProfileDraft.sectionOrder.map((id) => sections.get(id)).filter(Boolean);
        },
        playerAchievementResults() {
            if (!this.selectedAchievementPlayer) return { achievements: [], totalPoints: 0 };
            const rank = this.selectedAchievementPlayer.baseRank;
            return calculatePlayerAchievements(
                this.achievementData,
                this.selectedAchievementPlayer,
                rank,
                this.levelEntries.length,
            );
        },
        selectedPlayerAchievementStatus() {
            const achievement = this.achievementData.achievements.find((item) => item.id === this.selectedAchievementId);
            if (!achievement) return this.$t('Select an achievement to view its status.');
            const override = this.achievementData.awards.find((award) =>
                normalizeAchievementPlayer(award.player) === normalizeAchievementPlayer(this.achievementPlayerName) &&
                award.achievementId === achievement.id,
            );
            const earned = this.playerAchievementResults.achievements.some((item) => item.id === achievement.id);
            if (override) return override.granted ? this.$t('Granted by an admin.') : this.$t('Revoked by an admin.');
            if (earned) return this.$t('Earned automatically.');
            return getAchievementRules(achievement).length
                ? this.$t('Not earned yet.')
                : this.$t('Not granted.');
        },
    },
    async mounted() {
        try {
            const [levels, runs] = await Promise.all([fetchList(), fetchRuns()]);
            if (!levels || !runs) throw new Error('Failed to load level catalogs');
            this.levelEntries = levels.map(([level, missingPath], index) => level
                ? { ...level, path: level.path || missingPath, rank: index + 1 }
                : {
                    path: missingPath,
                    name: missingPath,
                    records: [],
                    positionHistory: [],
                    unavailable: true,
                    rank: index + 1,
                });
            this.levels = this.levelEntries.map((level) => level.path);
            this.newLevelRank = this.levelEntries.length + 1;
            this.runEntries = runs.map(([run, missingPath]) => run
                ? { ...run, path: run.path || missingPath }
                : {
                    path: missingPath,
                    name: missingPath,
                    expectedplacement: '',
                    records: [],
                    unavailable: true,
                });
            const missingLevels = this.levelEntries.filter((level) => level.unavailable);
            const missingRuns = this.runEntries.filter((run) => run.unavailable);
            const loadErrors = [];
            if (missingLevels.length) {
                loadErrors.push(this.$t('Some level files could not be loaded: {levels}', {
                    levels: missingLevels.map(({ path }) => path).join(', '),
                }));
            }
            if (missingRuns.length) {
                loadErrors.push(this.$t('Some verification files could not be loaded: {runs}', {
                    runs: missingRuns.map(({ path }) => path).join(', '),
                }));
            }
            this.error = loadErrors.join(' ');
            const packs = await fetchPacks();
            if (packs) {
                this.packData = packs;
                this.packDataLoaded = true;
            } else {
                this.error = this.$t('Could not load pack data.');
            }
        } catch {
            this.error = this.$t('The level and verification lists could not be loaded.');
        }
    },
    methods: {
        async request(path, options = {}) {
            const headers = new Headers(options.headers || {});
            if (this.token) headers.set('Authorization', `Bearer ${this.token}`);
            if (options.body) headers.set('Content-Type', 'application/json');

            let response;
            try {
                response = await fetch(`${this.recordsApiUrl}${path}`, { ...options, headers });
            } catch {
                throw new Error(this.$t('Unable to contact the records service.'));
            }

            const result = await response.json().catch(() => ({}));
            if (response.status === 401 && path !== '/api/login') {
                this.logout();
                throw new Error(this.$t('Your session has expired. Sign in again.'));
            }
            if (!response.ok) {
                throw new Error(result.error || this.$t('Unable to contact the records service.'));
            }
            return result;
        },
        async login() {
            this.busy = true;
            this.error = '';
            this.success = '';
            try {
                const result = await this.request('/api/login', {
                    method: 'POST',
                    body: JSON.stringify({ username: this.username, password: this.password }),
                });
                store.account.setSession(result.token, 'admin');
                this.token = store.account.token;
                this.authorized = true;
                this.password = '';
                if (this.categoryItems.length) {
                    await this.selectItem(this.categoryItems[0]);
                }
            } catch (error) {
                this.error = error.message === 'Invalid credentials'
                    ? this.$t('Invalid username or password.')
                    : error.message;
            } finally {
                this.busy = false;
            }
        },
        async selectCategory(category) {
            if (!this.categories.some((item) => item.id === category)) return;
            this.cancelChangelogEdit();
            this.selectedCategory = category;
            this.selectedName = '';
            this.levelForm = emptyLevel();
            this.runForm = emptyRun();
            this.isNewLevel = false;
            this.cancelPackEdit();
            this.searchQuery = '';
            this.error = '';
            this.success = '';
            if (category !== 'account-recovery') this.recoveryLink = '';
            if (category === 'changelog') await this.loadChangelog();
            if (category === 'site-settings') await this.loadSiteSettings();
            if (category === 'account-links') await this.loadPlayerLinks();
            if (category === 'record-submissions') await this.loadRecordSubmissions();
            if (category === 'player-profiles') await this.loadPlayerProfiles();
            if (category === 'packs') await this.loadPacks();
            if (category === 'achievements') await this.loadAchievements();
        },
        async selectItem(item) {
            this.selectedName = item.path;
            const entry = this.levelEntries.find((level) => level.path === item.path);
            this.selectedLevelPosition = entry?.rank || 1;
            this.swapLevelPosition = entry?.rank || 1;
            const runIndex = this.runEntries.findIndex((run) => run.path === item.path);
            this.selectedRunPosition = runIndex >= 0 ? runIndex + 1 : this.runEntries.length + 1;
            await this.loadSelected();
        },
        async loadSiteSettings() {
            this.busy = true;
            this.error = '';
            this.success = '';
            try {
                const response = await fetch('/data/_site_config.json', { cache: 'no-store' });
                if (!response.ok) throw new Error(`HTTP ${response.status}`);
                const config = await response.json();
                if (typeof config.version !== 'string' || !config.version.trim()) {
                    throw new Error('The site version is missing or invalid.');
                }
                this.siteVersionDraft = config.version.trim();
                this.siteSettingsLoaded = true;
            } catch (error) {
                this.siteSettingsLoaded = false;
                this.error = this.$t('Could not load site settings.');
                console.error('Failed to load site settings.', error);
            } finally {
                this.busy = false;
            }
        },
        async loadPlayerLinks() {
            this.busy = true;
            this.playerLinksLoaded = false;
            try {
                const result = await this.request('/api/admin/player-links');
                this.pendingPlayerLinks = result.requests;
                this.playerLinksLoaded = true;
            } catch (error) {
                this.error = error.message;
            } finally {
                this.busy = false;
            }
        },
        async loadRecordSubmissions() {
            this.busy = true;
            this.recordSubmissionsLoaded = false;
            try {
                const result = await this.request('/api/admin/record-submissions');
                this.recordSubmissions = result.submissions;
                this.recordSubmissionsLoaded = true;
            } catch (error) {
                this.error = error.message;
            } finally {
                this.busy = false;
            }
        },
        canReviewRecordSubmission(submission) {
            if (submission.status === 'pending') return true;
            if (submission.status !== 'processing' || !submission.reviewedAt) return false;
            return Date.now() - new Date(submission.reviewedAt).getTime() >= 5 * 60 * 1000;
        },
        async resolveRecordSubmission(submission, action) {
            this.busy = true;
            this.error = '';
            this.success = '';
            try {
                await this.request(`/api/admin/record-submissions/${encodeURIComponent(submission.id)}`, {
                    method: 'POST',
                    body: JSON.stringify({ action }),
                });
                this.recordSubmissions = this.recordSubmissions.filter((item) => item.id !== submission.id);
                this.success = this.$t(action === 'approve' ? 'Record submission approved.' : 'Record submission rejected.');
            } catch (error) {
                this.error = error.message;
                if (/already being reviewed|no longer pending/i.test(error.message)) {
                    await this.loadRecordSubmissions();
                }
            } finally {
                this.busy = false;
            }
        },
        async resolvePlayerLink(request, action) {
            if (action === 'approve' && !this.knownPlayers.some((player) =>
                player.toLocaleLowerCase() === request.playerName.toLocaleLowerCase(),
            )) {
                this.error = this.$t('The requested name is not in the leaderboard.');
                this.success = '';
                return;
            }
            this.busy = true;
            this.error = '';
            this.success = '';
            try {
                await this.request(`/api/admin/player-links/${encodeURIComponent(request.id)}`, {
                    method: 'POST',
                    body: JSON.stringify({ action }),
                });
                this.pendingPlayerLinks = this.pendingPlayerLinks.filter((item) => item.id !== request.id);
                this.success = this.$t(action === 'approve' ? 'Player link approved.' : 'Player-link request rejected.');
            } catch (error) {
                this.error = error.message;
            } finally {
                this.busy = false;
            }
        },
        async createAccountRecoveryLink() {
            this.busy = true;
            this.error = '';
            this.success = '';
            this.recoveryLink = '';
            try {
                const result = await this.request('/api/admin/account-recovery', {
                    method: 'POST',
                    body: JSON.stringify({ username: this.recoveryUsername }),
                });
                this.recoveryLink = result.link;
                this.success = this.$t('Reset link generated. Verify the user before sharing it.');
            } catch (error) {
                this.error = error.message;
            } finally {
                this.busy = false;
            }
        },
        selectPlayerProfile() {
            const profile = this.playerProfiles.players.find(
                (player) => player.user.toLocaleLowerCase() === this.playerProfileDraft.user.toLocaleLowerCase(),
            );
            this.playerProfileDraft.color = profile?.color || '#999999';
            this.playerProfileDraft.title = profile?.title || '';
            this.playerProfileDraft.bio = profile?.bio || '';
            this.playerProfileDraft.theme = profile?.theme || 'classic';
            this.playerProfileDraft.linksText = (profile?.links || [])
                .map((link) => `${link.label} | ${link.url}`)
                .join('\n');
            const earnedAchievementIds = new Set(this.profileAchievements.map(({ id }) => id));
            const earnedLevelKeys = new Set(this.profileEligibleLevels.map(({ name }) => name.toLocaleLowerCase()));
            this.playerProfileDraft.featuredAchievements = (profile?.featuredAchievements || [])
                .filter((id) => earnedAchievementIds.has(id));
            this.playerProfileDraft.featuredLevels = (profile?.featuredLevels || [])
                .filter((name) => earnedLevelKeys.has(name.toLocaleLowerCase()));
            const sectionIds = this.playerProfileSections.map(({ id }) => id);
            this.playerProfileDraft.sectionOrder = profile?.sections
                ? profile.sections.filter((id) => sectionIds.includes(id))
                    .concat(sectionIds.filter((id) => !profile.sections.includes(id)))
                : sectionIds;
            this.playerProfileDraft.visibleSections = Object.fromEntries(sectionIds.map((id) => [
                id,
                profile?.hiddenSections
                    ? !profile.hiddenSections.includes(id)
                    : profile?.sections ? profile.sections.includes(id) : true,
            ]));
            this.playerProfileColorEnabled = Boolean(profile?.color);
            this.playerLogoUpload = null;
            this.playerLogoReading = false;
            this.removePlayerLogo = false;
            this.playerBannerUpload = null;
            this.playerBannerReading = false;
            this.removePlayerBanner = false;
        },
        async loadPlayerProfiles() {
            this.busy = true;
            this.error = '';
            try {
                const [profiles, leaderboardResult] = await Promise.all([
                    fetchPlayerProfiles(),
                    fetchLeaderboard(),
                ]);
                if (!profiles) throw new Error(this.$t('Could not load player profiles.'));
                this.playerProfiles = profiles;
                if (!leaderboardResult) throw new Error(this.$t('Could not load player profile data.'));
                [this.profileLeaderboard] = leaderboardResult;
                this.playerProfilesLoaded = true;
                if (this.playerProfileDraft.user) this.selectPlayerProfile();
            } catch (error) {
                this.playerProfilesLoaded = false;
                this.error = error.message || this.$t('Could not load player profiles.');
            } finally {
                this.busy = false;
            }
        },
        playerLogoPath(user, extension, version, imageType = 'logo') {
            const slug = user.toLocaleLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 70) || 'player';
            let hash = 2166136261;
            for (let index = 0; index < user.length; index += 1) {
                hash = Math.imul(hash ^ user.charCodeAt(index), 16777619) >>> 0;
            }
            const directory = imageType === 'banner' ? 'player-banners' : 'player-logos';
            return `assets/${directory}/${slug}-${hash.toString(36)}-${version}.${extension}`;
        },
        selectPlayerLogo(event) {
            this.readPlayerProfileImage(event, 'logo');
        },
        clearPlayerLogo() {
            this.playerLogoUpload = null;
            this.removePlayerLogo = Boolean(this.selectedPlayerProfile?.logo);
            this.error = '';
        },
        selectPlayerBanner(event) {
            this.readPlayerProfileImage(event, 'banner');
        },
        readPlayerProfileImage(event, imageType) {
            const file = event.target.files?.[0];
            if (imageType === 'banner') {
                this.playerBannerUpload = null;
                this.removePlayerBanner = false;
            } else {
                this.playerLogoUpload = null;
                this.removePlayerLogo = false;
            }
            if (!file) return;

            const extensions = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp' };
            const extension = extensions[file.type];
            if (!extension || file.size > 512 * 1024) {
                event.target.value = '';
                this.error = this.$t('Use a PNG, JPEG, or WebP image up to 512 KB.');
                this.success = '';
                return;
            }

            const selectedUser = this.playerProfileDraft.user;
            const setReading = (reading) => {
                if (imageType === 'banner') this.playerBannerReading = reading;
                else this.playerLogoReading = reading;
            };
            setReading(true);
            const reader = new FileReader();
            reader.onload = () => {
                setReading(false);
                if (this.playerProfileDraft.user !== selectedUser) return;
                const dataUrl = String(reader.result || '');
                const content = dataUrl.split(',')[1];
                if (!content) {
                    this.error = this.$t('Could not read the selected image.');
                    this.success = '';
                    return;
                }
                const upload = {
                    path: this.playerLogoPath(selectedUser, extension, Date.now().toString(36), imageType),
                    content,
                    dataUrl,
                };
                if (imageType === 'banner') this.playerBannerUpload = upload;
                else this.playerLogoUpload = upload;
                this.error = '';
            };
            reader.onerror = () => {
                setReading(false);
                this.error = this.$t('Could not read the selected image.');
                this.success = '';
            };
            reader.readAsDataURL(file);
        },
        clearPlayerBanner() {
            this.playerBannerUpload = null;
            this.removePlayerBanner = Boolean(this.selectedPlayerProfile?.banner);
            this.error = '';
        },
        movePlayerProfileSection(index, offset) {
            const target = index + offset;
            if (target < 0 || target >= this.playerProfileDraft.sectionOrder.length) return;
            const [section] = this.playerProfileDraft.sectionOrder.splice(index, 1);
            this.playerProfileDraft.sectionOrder.splice(target, 0, section);
        },
        isValidProfileUrl(value) {
            if (!/^https:\/\/[^\s]+$/i.test(value)) return false;
            try {
                const url = new URL(value);
                return url.protocol === 'https:' && Boolean(url.hostname) && !url.username && !url.password;
            } catch {
                return false;
            }
        },
        async savePlayerProfile() {
            const user = this.playerProfileDraft.user.trim();
            if (!this.knownPlayers.some((player) => player.toLocaleLowerCase() === user.toLocaleLowerCase())) {
                this.error = this.$t('Select a valid player.');
                this.success = '';
                return;
            }
            if (this.playerProfileColorEnabled && !/^#[0-9a-fA-F]{6}$/.test(this.playerProfileDraft.color)) {
                this.error = this.$t('Choose a valid profile color.');
                this.success = '';
                return;
            }
            if (this.playerProfileDraft.featuredAchievements.length > 3 ||
                this.playerProfileDraft.featuredLevels.length > 3) {
                this.error = this.$t('Select up to three achievements and levels.');
                this.success = '';
                return;
            }
            const earnedAchievementIds = new Set(this.profileAchievements.map(({ id }) => id));
            const earnedLevelKeys = new Set(this.profileEligibleLevels.map(({ name }) => name.toLocaleLowerCase()));
            if (this.playerProfileDraft.featuredAchievements.some((id) => !earnedAchievementIds.has(id)) ||
                this.playerProfileDraft.featuredLevels.some((name) => !earnedLevelKeys.has(name.toLocaleLowerCase()))) {
                this.error = this.$t('You can only feature achievements earned and levels completed or verified by this player.');
                this.success = '';
                return;
            }
            const links = this.playerProfileDraft.linksText.split(/\r?\n/)
                .map((line) => line.trim())
                .filter(Boolean)
                .map((line) => {
                    const separator = line.indexOf('|');
                    return separator < 0 ? null : {
                        label: line.slice(0, separator).trim(),
                        url: line.slice(separator + 1).trim(),
                    };
                });
            if (links.length > 5 || links.some((link) =>
                !link || !link.label || link.label.length > 30 ||
                link.url.length > 300 || !this.isValidProfileUrl(link.url),
            )) {
                this.error = this.$t('Enter up to five valid HTTPS links using label | URL.');
                this.success = '';
                return;
            }

            const currentProfile = this.selectedPlayerProfile;
            const profile = {
                user,
                ...(this.playerProfileColorEnabled ? { color: this.playerProfileDraft.color } : {}),
                ...(this.playerProfileDraft.title.trim() ? { title: this.playerProfileDraft.title.trim() } : {}),
                ...(this.playerProfileDraft.bio.trim() ? { bio: this.playerProfileDraft.bio.trim() } : {}),
                ...(this.playerProfileDraft.theme !== 'classic' ? { theme: this.playerProfileDraft.theme } : {}),
                ...(links.length ? { links } : {}),
                sections: this.playerProfileDraft.sectionOrder,
                hiddenSections: this.playerProfileSections
                    .filter(({ id }) => !this.playerProfileDraft.visibleSections[id])
                    .map(({ id }) => id),
                ...(this.playerProfileDraft.featuredAchievements.length
                    ? { featuredAchievements: this.playerProfileDraft.featuredAchievements }
                    : {}),
                ...(this.playerProfileDraft.featuredLevels.length
                    ? { featuredLevels: this.playerProfileDraft.featuredLevels }
                    : {}),
            };
            if (this.playerLogoUpload) profile.logo = `/${this.playerLogoUpload.path}`;
            else if (!this.removePlayerLogo && currentProfile?.logo) profile.logo = currentProfile.logo;
            if (this.playerBannerUpload) profile.banner = `/${this.playerBannerUpload.path}`;
            else if (!this.removePlayerBanner && currentProfile?.banner) profile.banner = currentProfile.banner;

            const players = this.playerProfiles.players
                .filter((item) => item.user.toLocaleLowerCase() !== user.toLocaleLowerCase())
                .concat(profile)
                .sort((left, right) => left.user.localeCompare(right.user));
            const files = [{
                path: 'data/_players.json',
                content: JSON.stringify({ players }, null, 4),
            }];
            if (this.playerLogoUpload) {
                files.push({
                    path: this.playerLogoUpload.path,
                    content: this.playerLogoUpload.content,
                    encoding: 'base64',
                });
            }
            if (this.playerBannerUpload) {
                files.push({
                    path: this.playerBannerUpload.path,
                    content: this.playerBannerUpload.content,
                    encoding: 'base64',
                });
            }

            const oldLogoPath = currentProfile?.logo?.replace(/^\//, '');
            const newLogoPath = profile.logo?.replace(/^\//, '');
            const oldBannerPath = currentProfile?.banner?.replace(/^\//, '');
            const newBannerPath = profile.banner?.replace(/^\//, '');
            const deletePaths = [oldLogoPath, oldBannerPath]
                .filter((path, index) => path && path !== (index === 0 ? newLogoPath : newBannerPath));
            this.busy = true;
            this.error = '';
            this.success = '';
            try {
                await this.request('/api/files', {
                    method: 'POST',
                    body: JSON.stringify({ files, deletePaths }),
                });
                this.playerProfiles = { players };
                this.playerProfilesLoaded = true;
                this.playerLogoUpload = null;
                this.removePlayerLogo = false;
                this.playerBannerUpload = null;
                this.removePlayerBanner = false;
                this.success = this.$t('Player profile saved.');
            } catch (error) {
                this.error = error.message;
            } finally {
                this.busy = false;
            }
        },
        async loadPacks() {
            this.busy = true;
            this.error = '';
            try {
                const packs = await fetchPacks();
                if (!packs) throw new Error(this.$t('Could not load pack data.'));
                this.packData = packs;
                this.packDataLoaded = true;
            } catch (error) {
                this.packDataLoaded = false;
                this.error = error.message || this.$t('Could not load pack data.');
            } finally {
                this.busy = false;
            }
        },
        async savePackLevelAssignments(pack) {
            const selectedPaths = new Set(this.selectedPackLevelPaths);
            const files = [];
            const updatedEntries = this.levelEntries.map((level) => {
                const existingPacks = Array.isArray(level.packs) ? level.packs : [];
                const shouldBeAssigned = selectedPaths.has(level.path);
                const updatedPacks = existingPacks.filter((id) =>
                    normalizePackValue(id) !== normalizePackValue(pack.id),
                );
                if (shouldBeAssigned) updatedPacks.push(pack.id);
                if (JSON.stringify(existingPacks) === JSON.stringify(updatedPacks)) return level;
                const updated = { ...level, packs: updatedPacks };
                files.push({
                    path: `data/${level.path}.json`,
                    content: levelFileContent(updated),
                });
                return updated;
            });
            if (!files.length) return;

            files.unshift({
                path: 'data/_list.json',
                content: JSON.stringify(this.levels, null, 4),
            });
            await this.request('/api/files', {
                method: 'POST',
                body: JSON.stringify({
                    files,
                    expectedList: this.levels,
                }),
            });
            this.levelEntries = updatedEntries;
        },
        async savePack() {
            this.busy = true;
            this.error = '';
            this.success = '';
            try {
                const id = this.packDraft.id.trim();
                const pack = {
                    id,
                    name: this.packDraft.name.trim(),
                    description: this.packDraft.description.trim(),
                    color: this.packDraft.color,
                };
                if (!/^[a-z0-9][a-z0-9_-]{0,59}$/.test(id)) {
                    throw new Error(this.$t('Use a lowercase pack ID with letters, numbers, underscores, or hyphens.'));
                }
                if (this.packData.packs.some((item) => item.id === id && item.id !== this.packEditingId)) {
                    throw new Error(this.$t('Pack IDs must be unique.'));
                }
                if (this.packData.packs.some((item) =>
                    item.name.trim().toLowerCase() === pack.name.toLowerCase() && item.id !== this.packEditingId,
                )) {
                    throw new Error(this.$t('Pack names must be unique.'));
                }
                if (!pack.name || pack.name.length > 100 || !pack.description || pack.description.length > 500 ||
                    !/^#[0-9a-f]{6}$/i.test(pack.color)) {
                    throw new Error(this.$t('Complete the pack fields with valid values.'));
                }
                if (this.levelEntries.some((level) => level.unavailable)) {
                    throw new Error(this.$t('Cannot save pack assignments while some level files are unavailable.'));
                }
                const packs = this.packEditingId
                    ? this.packData.packs.map((item) => item.id === this.packEditingId ? pack : item)
                    : [...this.packData.packs, pack];
                await this.savePackData({ ...this.packData, packs });
                this.packEditingId = id;
                await this.savePackLevelAssignments(pack);
                this.cancelPackEdit();
                this.success = this.$t('Pack changes saved.');
            } catch (error) {
                this.error = error.message;
                this.success = '';
            } finally {
                this.busy = false;
            }
        },
        async savePackData(updated) {
            if (!this.packDataLoaded) throw new Error(this.$t('Could not load pack data.'));
            if (!validatePackData(updated)) throw new Error(this.$t('Pack data is invalid.'));
            await this.request('/api/files', {
                method: 'POST',
                body: JSON.stringify({
                    files: [{
                        path: 'data/_packs.json',
                        content: JSON.stringify(updated, null, 4),
                    }],
                    expectedPacks: this.packData,
                }),
            });
            this.packData = updated;
            this.success = this.$t('Pack changes saved.');
        },
        editPack(pack) {
            this.packDraft = { ...pack };
            this.packEditingId = pack.id;
            this.selectedPackLevelPaths = this.packLevelEntries(pack).map(({ path }) => path);
            this.membershipSearch = '';
            this.error = '';
            this.success = '';
        },
        cancelPackEdit() {
            this.packDraft = emptyPack();
            this.packEditingId = '';
            this.selectedPackLevelPaths = [];
            this.membershipSearch = '';
        },
        packLevelEntries(pack) {
            return this.levelEntries.filter((level) =>
                Array.isArray(level.packs) && level.packs.some((id) =>
                    normalizePackValue(id) === normalizePackValue(pack.id),
                ),
            );
        },
        packUsage(pack) {
            return this.packLevelEntries(pack).length;
        },
        async editPackLevel(level) {
            await this.selectCategory('records');
            await this.selectItem(level);
        },
        async deletePack(pack) {
            if (this.levelEntries.some((level) => level.unavailable)) {
                this.error = this.$t('Cannot delete a pack while some level files are unavailable.');
                this.success = '';
                return;
            }
            if (this.packUsage(pack) > 0) {
                this.error = this.$t('Remove this pack from all assigned levels before deleting it.');
                this.success = '';
                return;
            }
            if (!window.confirm(this.$t('Delete pack {name}?', { name: pack.name }))) return;
            this.busy = true;
            this.error = '';
            this.success = '';
            try {
                if (!this.achievementDataLoaded) {
                    const achievements = await fetchAchievements();
                    if (!achievements) throw new Error(this.$t('Could not load achievements.'));
                    this.achievementData = achievements;
                    this.achievementDataLoaded = true;
                }
                const packIsRequired = this.achievementData.achievements.some((achievement) =>
                    getAchievementRules(achievement).some((rule) =>
                        rule.type === 'completed_packs' && rule.packs.includes(pack.id),
                    ),
                );
                if (packIsRequired) {
                    throw new Error(this.$t('Remove this pack from achievement requirements before deleting it.'));
                }
                await this.savePackData({
                    ...this.packData,
                    packs: this.packData.packs.filter((item) => item.id !== pack.id),
                });
                if (this.packEditingId === pack.id) this.cancelPackEdit();
            } catch (error) {
                this.error = error.message;
                this.success = '';
            } finally {
                this.busy = false;
            }
        },
        async saveSiteSettings() {
            const version = this.siteVersionDraft.trim();
            if (!version || version.length > 80) {
                this.error = this.$t('Enter a site version of up to 80 characters.');
                this.success = '';
                return;
            }

            this.busy = true;
            this.error = '';
            this.success = '';
            try {
                await this.request('/api/files', {
                    method: 'POST',
                    body: JSON.stringify({
                        files: [{
                            path: 'data/_site_config.json',
                            content: JSON.stringify({ version }, null, 4),
                        }],
                    }),
                });
                store.version = version;
                this.siteVersionDraft = version;
                this.success = this.$t('Site version saved.');
            } catch (error) {
                this.error = error.message;
            } finally {
                this.busy = false;
            }
        },
        async requestLeaderboardSnapshot() {
            this.busy = true;
            this.error = '';
            this.success = '';
            try {
                await this.request('/api/leaderboard-snapshots', { method: 'POST' });
                this.success = this.$t('Snapshot update queued. Reload the leaderboard after the workflow finishes.');
            } catch (error) {
                this.error = error.message;
            } finally {
                this.busy = false;
            }
        },
        async loadAchievements() {
            this.busy = true;
            this.error = '';
            try {
                const response = await fetch('/data/_achievements.json', { cache: 'no-store' });
                if (!response.ok) throw new Error(this.$t('Could not load achievements.'));
                const data = await response.json();
                if (!validateAchievementData(data)) throw new Error(this.$t('Achievement data is invalid.'));
                const leaderboardResult = await fetchLeaderboard(
                    this.levelEntries.map((level) => [level.unavailable ? null : level, level.unavailable ? level.path : null]),
                    data,
                );
                this.achievementData = data;
                this.achievementDataLoaded = true;
                this.achievementPlayers = leaderboardResult[0];
                if (!this.selectedAchievementId && data.achievements.length) {
                    this.selectedAchievementId = data.achievements[0].id;
                }
            } catch (error) {
                this.achievementDataLoaded = false;
                this.error = error.message || this.$t('Could not load achievements.');
            } finally {
                this.busy = false;
            }
        },
        async saveAchievementData(updated) {
            if (!this.achievementDataLoaded) throw new Error(this.$t('Could not load achievements.'));
            if (!validateAchievementData(updated)) throw new Error(this.$t('Achievement data is invalid.'));
            await this.request('/api/files', {
                method: 'POST',
                body: JSON.stringify({
                    files: [{
                        path: 'data/_achievements.json',
                        content: JSON.stringify(updated, null, 4),
                    }],
                    expectedAchievements: this.achievementData,
                }),
            });
            this.achievementData = updated;
            this.success = this.$t('Achievement changes saved.');
        },
        async saveAchievement() {
            this.busy = true;
            this.error = '';
            this.success = '';
            try {
                const id = this.achievementDraft.id.trim();
                const name = this.achievementDraft.name.trim();
                const description = this.achievementDraft.description.trim();
                const icon = this.achievementDraft.icon.trim();
                const points = Number(this.achievementDraft.points);
                if (!/^[a-z0-9][a-z0-9-]{0,59}$/.test(id)) {
                    throw new Error(this.$t('Use a lowercase achievement ID with letters, numbers, or hyphens.'));
                }
                if (this.achievementData.achievements.some((item) =>
                    item.id === id && item.id !== this.achievementEditingId,
                )) {
                    throw new Error(this.$t('Achievement IDs must be unique.'));
                }
                if (!name || name.length > 100 || !description || description.length > 500 ||
                    !icon || icon.length > 16 || !Number.isSafeInteger(points) || points < 0 || points > 100_000) {
                    throw new Error(this.$t('Complete the achievement fields with valid values.'));
                }
                const rules = this.achievementDraft.rules.map((requirement) => {
                    if (requirement.type === 'completed_levels') {
                        return { type: requirement.type, levels: [...requirement.levels] };
                    }
                    if (requirement.type === 'completed_packs') {
                        return { type: requirement.type, packs: [...requirement.packs] };
                    }
                    if (requirement.type === 'completed_top') {
                        return {
                            type: requirement.type,
                            threshold: Number(requirement.threshold),
                            top: Number(requirement.top),
                        };
                    }
                    return { type: requirement.type, threshold: Number(requirement.threshold) };
                });
                for (const rule of rules) {
                    const validRuleType = this.achievementRuleTypes.some(({ id: type }) => type === rule.type);
                    const validThreshold = Number.isSafeInteger(rule.threshold) && rule.threshold >= 1 &&
                        rule.threshold <= (rule.type === 'rank' || rule.type === 'completed_all_top'
                            ? 300
                            : rule.type === 'completed_top'
                                ? rule.top
                                : 1_000_000);
                    const validTop = rule.type !== 'completed_top' ||
                        (Number.isSafeInteger(rule.top) && rule.top >= 1 && rule.top <= 300);
                    const validLevels = rule.type !== 'completed_levels' ||
                        (Array.isArray(rule.levels) && rule.levels.length > 0 &&
                            rule.levels.every((level) => this.levelEntries.some((entry) =>
                                !entry.unavailable &&
                                normalizeAchievementPlayer(entry.name) === normalizeAchievementPlayer(level),
                            )));
                    const validPacks = rule.type !== 'completed_packs' ||
                        (Array.isArray(rule.packs) && rule.packs.length > 0 &&
                            rule.packs.every((packId) => this.packData.packs.some((pack) => pack.id === packId)));
                    if (!validRuleType ||
                        (!['completed_levels', 'completed_packs'].includes(rule.type) && !validThreshold) ||
                        !validTop || !validLevels || !validPacks) {
                        throw new Error(this.$t('Complete the achievement fields with valid values.'));
                    }
                }
                const achievement = {
                    id,
                    name,
                    description,
                    icon,
                    points,
                    ...(this.achievementDraft.secret ? { secret: true } : {}),
                    rules,
                };
                const previous = this.achievementEditingId;
                const achievements = previous
                    ? this.achievementData.achievements.map((item) => item.id === previous ? achievement : item)
                    : [...this.achievementData.achievements, achievement];
                const updated = { ...this.achievementData, achievements };
                await this.saveAchievementData(updated);
                this.achievementDraft = emptyAchievement();
                this.achievementEditingId = '';
                this.selectedAchievementId = id;
            } catch (error) {
                this.error = error.message;
                this.success = '';
            } finally {
                this.busy = false;
            }
        },
        editAchievement(achievement) {
            this.achievementEditingId = achievement.id;
            this.achievementDraft = {
                id: achievement.id,
                name: achievement.name,
                description: achievement.description,
                icon: achievement.icon,
                points: String(achievement.points),
                secret: Boolean(achievement.secret),
                rules: getAchievementRules(achievement).map((rule) => ({
                    ...rule,
                    ...(Array.isArray(rule.levels) ? { levels: [...rule.levels] } : {}),
                    ...(Array.isArray(rule.packs) ? { packs: [...rule.packs] } : {}),
                })),
            };
            this.error = '';
            this.success = '';
        },
        cancelAchievementEdit() {
            this.achievementEditingId = '';
            this.achievementDraft = emptyAchievement();
        },
        addAchievementRequirement() {
            this.achievementDraft.rules.push({
                type: this.achievementRuleTypes[0].id,
                threshold: 1,
                top: 10,
                levels: [],
                packs: [],
            });
        },
        normalizeAchievementRequirement(requirement) {
            if (requirement.type === 'completed_levels') {
                requirement.levels = Array.isArray(requirement.levels) ? requirement.levels : [];
                delete requirement.threshold;
                delete requirement.top;
                delete requirement.packs;
            } else if (requirement.type === 'completed_packs') {
                requirement.packs = Array.isArray(requirement.packs) ? requirement.packs : [];
                delete requirement.threshold;
                delete requirement.top;
                delete requirement.levels;
            } else if (requirement.type === 'completed_top') {
                requirement.threshold = Number(requirement.threshold) || 1;
                requirement.top = Number(requirement.top) || 10;
                delete requirement.levels;
                delete requirement.packs;
            } else {
                requirement.threshold = Number(requirement.threshold) || 1;
                delete requirement.top;
                delete requirement.levels;
                delete requirement.packs;
            }
        },
        removeAchievementRequirement(index) {
            this.achievementDraft.rules.splice(index, 1);
        },
        achievementRequirementsDescription(achievement) {
            const rules = getAchievementRules(achievement);
            if (!rules.length) return this.$t('Manual award only');
            return rules.map((rule) => {
                const values = {
                    threshold: rule.threshold,
                    top: rule.top,
                    levels: (rule.levels || []).join(', '),
                    packs: (rule.packs || []).map((id) =>
                        this.packData.packs.find((pack) => pack.id === id)?.name || id,
                    ).join(', '),
                };
                return this.$t(achievementRuleDescriptions[rule.type] || 'Automatic', values);
            }).join(` ${this.$t('and')} `);
        },
        async deleteAchievement(achievement) {
            if (!window.confirm(this.$t('Delete achievement {name}? Existing awards for it will also be removed.', {
                name: achievement.name,
            }))) return;
            this.busy = true;
            this.error = '';
            this.success = '';
            try {
                const updated = {
                    achievements: this.achievementData.achievements.filter((item) => item.id !== achievement.id),
                    awards: this.achievementData.awards.filter((award) => award.achievementId !== achievement.id),
                };
                await this.saveAchievementData(updated);
                if (this.achievementEditingId === achievement.id) this.cancelAchievementEdit();
                if (this.selectedAchievementId === achievement.id) {
                    this.selectedAchievementId = updated.achievements[0]?.id || '';
                }
            } catch (error) {
                this.error = error.message;
                this.success = '';
            } finally {
                this.busy = false;
            }
        },
        async setPlayerAchievement(granted) {
            const player = this.achievementPlayerName.trim();
            const achievementId = this.selectedAchievementId;
            if (!player || !achievementId) return;
            const knownPlayer = this.selectedAchievementPlayer;
            const canonicalName = knownPlayer?.user || player;
            const playerKey = normalizeAchievementPlayer(canonicalName);
            const existingIndex = this.achievementData.awards.findIndex((award) =>
                normalizeAchievementPlayer(award.player) === playerKey &&
                award.achievementId === achievementId,
            );
            const awards = [...this.achievementData.awards];
            if (granted === null) {
                if (existingIndex >= 0) awards.splice(existingIndex, 1);
            } else {
                const override = { player: canonicalName, achievementId, granted };
                if (existingIndex >= 0) awards.splice(existingIndex, 1, override);
                else awards.push(override);
            }

            this.busy = true;
            this.error = '';
            this.success = '';
            try {
                await this.saveAchievementData({ ...this.achievementData, awards });
            } catch (error) {
                this.error = error.message;
                this.success = '';
            } finally {
                this.busy = false;
            }
        },
        async loadSelected() {
            if (!this.selectedName) return;
            this.busy = true;
            this.error = '';
            this.success = '';
            this.isNewLevel = false;
            try {
                const path = this.selectedCategory === 'verifications'
                    ? `/data/runs/${encodeURIComponent(this.selectedName)}.json`
                    : `/data/${encodeURIComponent(this.selectedName)}.json`;
                const response = await fetch(path, { cache: 'no-store' });
                if (!response.ok) throw new Error(String(response.status));
                const level = await response.json();
                if (this.selectedCategory === 'verifications') {
                    this.runForm = {
                        ...emptyRun(level.name || this.selectedName),
                        id: level.id == null ? '' : String(level.id),
                        author: level.author || '',
                        expectedplacement: level.expectedplacement || '',
                        verifier: level.verifier || '',
                        verification: level.verification || '',
                        percentToQualify: String(level.percentToQualify ?? '0'),
                        records: Array.isArray(level.records) ? level.records.map((record) => ({ ...record })) : [],
                    };
                } else {
                    const filters = Array.isArray(level.filters) ? level.filters : [];
                    const knownFilterIds = new Set(this.filterOptions.map(({ id }) => id));
                    this.levelForm = {
                        ...emptyLevel(level.name || this.selectedName),
                        id: level.id == null ? '' : String(level.id),
                        subtitle: level.subtitle ?? '-',
                        author: level.author || '',
                        verifier: level.verifier || '',
                        aredl: level.aredl || '',
                        verificationDate: level.verificationDate || '',
                        verification: level.verification || '',
                        percentToQualify: String(level.percentToQualify ?? '100'),
                        packs: Array.isArray(level.packs) ? [...level.packs] : [],
                        positionHistory: Array.isArray(level.positionHistory)
                            ? level.positionHistory.map((entry) => ({
                                date: entry.date || '',
                                change: entry.change == null ? '' : String(entry.change),
                                position: entry.position == null ? '' : String(entry.position),
                                reason: entry.reason || '',
                            }))
                            : [],
                        records: Array.isArray(level.records) ? level.records.map((record) => ({ ...record })) : [],
                    };
                    this.selectedFilterIds = filters
                        .map(normalizeFilterId)
                        .filter((filter) => knownFilterIds.has(filter));
                    this.customFilters = filters
                        .filter((filter) => !knownFilterIds.has(normalizeFilterId(filter)))
                        .map(String)
                        .map((filter) => filter.trim())
                        .filter(Boolean);
                    this.filterSearch = '';
                }
            } catch {
                this.error = this.$t('Error: {message}', { message: this.selectedName });
                this.selectedName = '';
                this.levelForm = emptyLevel();
                this.runForm = emptyRun();
                this.selectedFilterIds = [];
                this.customFilters = [];
                this.filterSearch = '';
            } finally {
                this.busy = false;
            }
        },
        createItem() {
            if (this.selectedCategory === 'verifications') {
                this.createRun();
            } else {
                this.createLevel();
            }
        },
        createLevel() {
            const name = this.newLevelName.trim();
            if (!levelNamePattern.test(name)) {
                this.error = this.$t('Enter a level file name using letters, numbers, spaces, apostrophes, underscores or hyphens.');
                this.success = '';
                return;
            }
            const existing = this.levelEntries.find((level) =>
                level.path.toLocaleLowerCase() === name.toLocaleLowerCase(),
            );
            if (existing) {
                this.selectedName = existing.path;
                this.selectedLevelPosition = existing.rank;
                this.loadSelected();
                return;
            }
            if (!Number.isInteger(this.newLevelRank) ||
                this.newLevelRank < 1 ||
                this.newLevelRank > Math.min(this.levelEntries.length + 1, 300)) {
                this.error = this.$t('Enter a valid position in the top.');
                this.success = '';
                return;
            }
            this.error = '';
            this.success = '';
            this.isNewLevel = true;
            this.selectedName = name;
            this.selectedLevelPosition = this.newLevelRank;
            this.levelForm = emptyLevel(name);
            this.selectedFilterIds = [];
            this.customFilters = [];
            this.filterSearch = '';
            this.runForm = emptyRun();
        },
        createRun() {
            const name = this.newLevelName.trim();
            if (!levelNamePattern.test(name)) {
                this.error = this.$t('Enter a level file name using letters, numbers, spaces, apostrophes, underscores or hyphens.');
                this.success = '';
                return;
            }
            if (this.levels.some((level) => level.toLocaleLowerCase() === name.toLocaleLowerCase())) {
                this.error = this.$t('Listed levels must be edited in Admin Panel.');
                this.success = '';
                return;
            }
            const existing = this.runEntries.find((run) =>
                run.path.toLocaleLowerCase() === name.toLocaleLowerCase(),
            );
            if (existing) {
                this.selectedName = existing.path;
                this.loadSelected();
                return;
            }
            this.error = '';
            this.success = '';
            this.isNewLevel = true;
            this.selectedName = name;
            this.selectedRunPosition = this.runEntries.length + 1;
            this.runForm = emptyRun(name);
            this.levelForm = emptyLevel();
            this.selectedFilterIds = [];
            this.customFilters = [];
            this.filterSearch = '';
        },
        addRecord() {
            try {
                if (!this.recordDraft.user.trim()) {
                    throw new Error(this.$t('Enter a player name.'));
                }
                if (!this.recordDraft.date || Number.isNaN(Date.parse(this.recordDraft.date))) {
                    throw new Error(this.$t('Enter a valid record date.'));
                }
                if (this.recordDraft.percent === '') {
                    throw new Error(this.$t('Enter a percentage between 0 and 100.'));
                }
                const percent = Number(this.recordDraft.percent);
                if (!Number.isFinite(percent) || percent < 0 || percent > 100) {
                    throw new Error(this.$t('Enter a percentage between 0 and 100.'));
                }

                const record = {
                    user: this.recordDraft.user,
                    date: this.recordDraft.date,
                    link: this.recordDraft.link || 'No video',
                    percent,
                };
                if (this.recordDraft.hz) record.hz = Number(this.recordDraft.hz);
                if (this.recordDraft.phrase) record.phrase = this.recordDraft.phrase;
                if (this.recordDraft.mobile) record.mobile = true;
                this.currentRecords.push(record);
                this.recordDraft = {
                    user: '',
                    percent: '',
                    date: new Date().toISOString().slice(0, 10),
                    link: '',
                    hz: '',
                    phrase: '',
                    mobile: false,
                };
                this.error = '';
            } catch (error) {
                this.error = error.message;
            }
        },
        removeRecord(index) {
            this.currentRecords.splice(index, 1);
        },
        addHistoryEntry() {
            this.levelForm.positionHistory.push({
                date: '',
                change: '',
                position: '',
                reason: '',
            });
        },
                removeHistoryEntry(index) {
                    this.levelForm.positionHistory.splice(index, 1);
                },
        async swapLevel() {
    if (this.selectedCategory !== 'records' || this.isNewLevel || !this.selectedName) return;
    const currentPosition = this.levels.indexOf(this.selectedName) + 1;
    const otherPosition = this.swapLevelPosition;
    if (!currentPosition || !Number.isInteger(otherPosition) ||
        otherPosition < 1 || otherPosition > this.levels.length) {
        this.error = this.$t('Enter a valid position in the top.');
        this.success = '';
        return;
    }
    if (currentPosition === otherPosition) return;

    this.busy = true;
    this.error = '';
    this.success = '';
    try {
        const oldLevels = [...this.levels];
        const otherName = oldLevels[otherPosition - 1];
        const updatedLevels = [...oldLevels];
        [updatedLevels[currentPosition - 1], updatedLevels[otherPosition - 1]] =
            [updatedLevels[otherPosition - 1], updatedLevels[currentPosition - 1]];

        const entriesByPath = new Map(this.levelEntries.map((entry) => [entry.path, entry]));
        const selectedLevel = entriesByPath.get(this.selectedName);
        const otherLevel = entriesByPath.get(otherName);
        if (!selectedLevel || selectedLevel.unavailable || !otherLevel || otherLevel.unavailable) {
            throw new Error(this.$t('Cannot update position history because a level file could not be loaded. Reload the page and try again.'));
        }

        const today = formatHistoryDate();
        
        // --- LÓGICA EXACTA DE POSICIÓN ---
        const minPosition = Math.min(currentPosition, otherPosition);
        // Si la posición de destino del nivel seleccionado es menor, él es el que sube; si no, es el otro.
        const nivelArriba = (otherPosition < currentPosition) ? this.selectedName : otherName;
        
        const swapMsg = `${this.selectedName} and ${otherName} have been swapped, with now ${nivelArriba} sitting above at #${minPosition}`;
        // ---------------------------------

        const updatedSelected = withPositionChange(
            selectedLevel,
            currentPosition,
            otherPosition,
            swapMsg,
            today,
        );
        const updatedOther = withPositionChange(
            otherLevel,
            otherPosition,
            currentPosition,
            swapMsg,
            today,
        );
        const files = [
            {
                path: `data/${this.selectedName}.json`,
                content: levelFileContent(updatedSelected),
            },
            {
                path: `data/${otherName}.json`,
                content: levelFileContent(updatedOther),
            },
            {
                path: 'data/_list.json',
                content: JSON.stringify(updatedLevels, null, 4),
            },
        ];

        await this.request('/api/files', {
            method: 'POST',
            body: JSON.stringify({ files, expectedList: oldLevels }),
        });

        entriesByPath.set(this.selectedName, updatedSelected);
        entriesByPath.set(otherName, updatedOther);
        this.levels = updatedLevels;
        this.levelEntries = updatedLevels.map((path, index) => ({
            ...entriesByPath.get(path),
            rank: index + 1,
        }));
        this.selectedLevelPosition = otherPosition;
        this.swapLevelPosition = currentPosition;
        this.levelForm.positionHistory = updatedSelected.positionHistory.map((entry) => ({ ...entry }));
        
        this.success = swapMsg;
    } catch (error) {
        this.error = error.message;
    } finally {
        this.busy = false;
    }
},
        async saveLevel() {
            if (this.selectedCategory === 'verifications') {
                await this.saveRun();
                return;
            }
            this.busy = true;
            this.error = '';
            this.success = '';
            try {
                const id = Number(this.levelForm.id);
                const percentToQualify = Number(this.levelForm.percentToQualify);
                if (!Number.isSafeInteger(id) || id < 1) {
                    throw new Error(this.$t('Enter a valid numeric level ID.'));
                }
                if (!Number.isFinite(percentToQualify) || percentToQualify < 0 || percentToQualify > 100) {
                    throw new Error(this.$t('Enter a percentage between 0 and 100.'));
                }

                const positionHistory = this.levelForm.positionHistory.map((entry) => ({
                    date: entry.date.trim(),
                    change: entry.change === '' ? null : Number(entry.change),
                    position: Number(entry.position),
                    reason: entry.reason.trim(),
                }));
                if (this.isNewLevel) {
                    positionHistory.push({
                        date: formatHistoryDate(),
                        change: null,
                        position: this.newLevelRank,
                        reason: 'Added to the List',
                    });
                }
                const level = {
                    id,
                    name: this.levelForm.name.trim(),
                    subtitle: this.levelForm.subtitle.trim() || '-',
                    author: this.levelForm.author.trim(),
                    verifier: this.levelForm.verifier.trim(),
                    aredl: this.levelForm.aredl.trim(),
                    verificationDate: this.levelForm.verificationDate,
                    packs: Array.isArray(this.levelForm.packs) ? [...this.levelForm.packs] : [],
                    filters: [
                        ...this.filterOptions
                            .filter(({ id }) => this.selectedFilterIds.includes(id))
                            .map(({ id }) => id),
                        ...this.customFilters.filter((filter, index, customFilters) =>
                            !this.filterOptions.some(({ id }) => id === normalizeFilterId(filter)) &&
                            customFilters.findIndex((candidate) =>
                                normalizeFilterId(candidate) === normalizeFilterId(filter),
                            ) === index,
                        ),
                    ],
                    verification: this.levelForm.verification.trim(),
                    percentToQualify: String(percentToQualify),
                    positionHistory,
                    records: this.levelForm.records,
                };
                if (!level.name) throw new Error(this.$t('Enter a level name.'));
                for (const entry of level.positionHistory) {
                    if (!/^\d{2}-\d{2}-\d{4}$/.test(entry.date) ||
                        !Number.isInteger(entry.position) || entry.position < 1 ||
                        (entry.change !== null && !Number.isInteger(entry.change)) ||
                        !entry.reason) {
                        throw new Error(this.$t('Complete each history entry with a date, position and reason.'));
                    }
                }

                const oldLevels = [...this.levels];
                const updatedLevels = [...oldLevels];
                if (this.isNewLevel) {
                    if (!Number.isInteger(this.newLevelRank) ||
                        this.newLevelRank < 1 || this.newLevelRank > updatedLevels.length + 1) {
                        throw new Error(this.$t('Enter a valid position in the top.'));
                    }
                    updatedLevels.splice(this.newLevelRank - 1, 0, this.selectedName);
                } else {
                    const oldPosition = updatedLevels.indexOf(this.selectedName) + 1;
                    if (!oldPosition || !Number.isInteger(this.selectedLevelPosition) ||
                        this.selectedLevelPosition < 1 || this.selectedLevelPosition > updatedLevels.length) {
                        throw new Error(this.$t('Enter a valid position in the top.'));
                    }
                    updatedLevels.splice(oldPosition - 1, 1);
                    updatedLevels.splice(this.selectedLevelPosition - 1, 0, this.selectedName);
                }

                const orderChanged = this.isNewLevel ||
                    oldLevels.some((path, index) => updatedLevels[index] !== path);
                const today = formatHistoryDate();
                const entriesByPath = new Map(this.levelEntries.map((entry) => [entry.path, entry]));
                const files = [{
                    path: `data/${this.selectedName}.json`,
                    content: JSON.stringify(level, null, 4),
                }];
                const changedLevels = updatedLevels.flatMap((path, index) => {
                    const oldPosition = oldLevels.indexOf(path) + 1;
                    const newPosition = index + 1;
                    return oldPosition && oldPosition !== newPosition
                        ? [{ path, oldPosition, newPosition }]
                        : [];
                });
                for (const changed of changedLevels) {
                    if (changed.path === this.selectedName) {
                        level.positionHistory = withPositionChange(
                            level,
                            changed.oldPosition,
                            changed.newPosition,
                            `Placed ${level.name} at #${changed.newPosition}`,
                            today,
                        ).positionHistory;
                        files[0].content = JSON.stringify(level, null, 4);
                        continue;
                    }
                    const existing = entriesByPath.get(changed.path);
                    if (!existing || existing.unavailable) {
                        throw new Error(this.$t('Cannot update position history because a level file could not be loaded. Reload the page and try again.'));
                    }
                    const updated = withPositionChange(
                        existing,
                        changed.oldPosition,
                        changed.newPosition,
                        this.isNewLevel
                            ? `Placed ${this.selectedName} at #${this.newLevelRank}`
                            : `Moved ${this.selectedName} to #${this.selectedLevelPosition}`,
                        today,
                    );
                    entriesByPath.set(changed.path, updated);
                    files.push({
                        path: `data/${changed.path}.json`,
                        content: levelFileContent(updated),
                    });
                }
                if (orderChanged) {
                    files.push({
                        path: 'data/_list.json',
                        content: JSON.stringify(updatedLevels, null, 4),
                    });
                }

                await this.request('/api/files', {
                    method: 'POST',
                    body: JSON.stringify({
                        files,
                        expectedList: orderChanged ? oldLevels : undefined,
                    }),
                });
                this.levels = updatedLevels;
                entriesByPath.set(this.selectedName, { ...level, path: this.selectedName });
                this.levelEntries = updatedLevels.map((path, index) => ({
                    ...entriesByPath.get(path),
                    rank: index + 1,
                }));
                this.newLevelRank = this.levelEntries.length + 1;
                this.selectedLevelPosition = updatedLevels.indexOf(this.selectedName) + 1;
                this.levelForm.positionHistory = level.positionHistory.map((entry) => ({ ...entry }));
                this.isNewLevel = false;
                this.success = this.$t('Changes saved successfully.');
            } catch (error) {
                this.error = error.message;
            } finally {
                this.busy = false;
            }
        },
        async deleteLevel() {
            if (this.selectedCategory !== 'records' || this.isNewLevel || !this.selectedName) return;
            const name = this.selectedName;
            if (!window.confirm(this.$t('Delete level {name}? This action cannot be undone.', { name }))) return;

            this.busy = true;
            this.error = '';
            this.success = '';
            try {
                const oldLevels = [...this.levels];
                const oldPosition = oldLevels.indexOf(name) + 1;
                if (!oldPosition) throw new Error(this.$t('The level is not in the current list.'));
                const updatedLevels = oldLevels.filter((path) => path !== name);
                const today = formatHistoryDate();
                const entriesByPath = new Map(this.levelEntries.map((entry) => [entry.path, entry]));
                const files = [{
                    path: 'data/_list.json',
                    content: JSON.stringify(updatedLevels, null, 4),
                }];

                for (const [index, path] of updatedLevels.entries()) {
                    const previousPosition = oldLevels.indexOf(path) + 1;
                    const newPosition = index + 1;
                    if (previousPosition === newPosition) continue;
                    const existing = entriesByPath.get(path);
                    if (!existing || existing.unavailable) {
                        throw new Error(this.$t('Cannot update position history because a level file could not be loaded. Reload the page and try again.'));
                    }
                    const updated = withPositionChange(
                        existing,
                        previousPosition,
                        newPosition,
                        `Removed ${name} from #${oldPosition}`,
                        today,
                    );
                    entriesByPath.set(path, updated);
                    files.push({
                        path: `data/${path}.json`,
                        content: levelFileContent(updated),
                    });
                }

                await this.request('/api/files', {
                    method: 'POST',
                    body: JSON.stringify({
                        files,
                        deletePaths: [`data/${name}.json`],
                        expectedList: oldLevels,
                    }),
                });

                this.levels = updatedLevels;
                this.levelEntries = updatedLevels.map((path, index) => ({
                    ...entriesByPath.get(path),
                    rank: index + 1,
                }));
                this.newLevelRank = Math.min(oldPosition, updatedLevels.length + 1);
                this.selectedName = '';
                this.levelForm = emptyLevel();
                this.isNewLevel = false;
                this.success = this.$t('Level deleted and position histories updated.');
            } catch (error) {
                this.error = error.message;
            } finally {
                this.busy = false;
            }
        },
        async deleteRun() {
            if (this.selectedCategory !== 'verifications' || this.isNewLevel || !this.selectedName) return;
            const name = this.selectedName;
            if (!window.confirm(this.$t('Delete verification for {name}? This action cannot be undone.', { name }))) return;

            this.busy = true;
            this.error = '';
            this.success = '';
            try {
                const oldRuns = this.runEntries.map(({ path }) => path);
                if (!oldRuns.includes(name)) {
                    throw new Error(this.$t('The verification is not in the current list.'));
                }
                const updatedRuns = oldRuns.filter((path) => path !== name);
                await this.request('/api/files', {
                    method: 'POST',
                    body: JSON.stringify({
                        files: [{
                            path: 'data/runs/_runs.json',
                            content: JSON.stringify(updatedRuns, null, 4),
                        }],
                        deletePaths: [`data/runs/${name}.json`],
                        expectedRuns: oldRuns,
                    }),
                });

                this.runEntries = this.runEntries.filter((run) => run.path !== name);
                this.selectedName = '';
                this.runForm = emptyRun();
                this.isNewLevel = false;
                this.success = this.$t('Verification deleted.');
            } catch (error) {
                this.error = error.message;
            } finally {
                this.busy = false;
            }
        },
        async saveRun() {
            this.busy = true;
            this.error = '';
            this.success = '';
            try {
                const id = Number(this.runForm.id);
                if (!Number.isSafeInteger(id) || id < 1) {
                    throw new Error(this.$t('Enter a valid numeric level ID.'));
                }
                const percentToQualify = Number(this.runForm.percentToQualify);
                if (!Number.isFinite(percentToQualify) || percentToQualify < 0 || percentToQualify > 100) {
                    throw new Error(this.$t('Enter a percentage between 0 and 100.'));
                }
                const run = {
                    id,
                    name: this.runForm.name.trim(),
                    author: this.runForm.author.trim(),
                    expectedplacement: this.runForm.expectedplacement.trim(),
                    verifier: this.runForm.verifier.trim(),
                    verification: this.runForm.verification.trim(),
                    percentToQualify: String(percentToQualify),
                    records: this.runForm.records,
                };
                if (!run.name) throw new Error(this.$t('Enter a level name.'));

                const oldRuns = this.runEntries.map(({ path }) => path);
                const updatedRuns = [...oldRuns];
                if (this.isNewLevel) {
                    if (!Number.isInteger(this.selectedRunPosition) ||
                        this.selectedRunPosition < 1 || this.selectedRunPosition > Math.min(updatedRuns.length + 1, 300)) {
                        throw new Error(this.$t('Enter a valid verification position.'));
                    }
                    updatedRuns.splice(this.selectedRunPosition - 1, 0, this.selectedName);
                } else {
                    const oldPosition = updatedRuns.indexOf(this.selectedName) + 1;
                    if (!oldPosition || !Number.isInteger(this.selectedRunPosition) ||
                        this.selectedRunPosition < 1 || this.selectedRunPosition > updatedRuns.length) {
                        throw new Error(this.$t('Enter a valid verification position.'));
                    }
                    updatedRuns.splice(oldPosition - 1, 1);
                    updatedRuns.splice(this.selectedRunPosition - 1, 0, this.selectedName);
                }
                const orderChanged = this.isNewLevel || oldRuns.some((path, index) => path !== updatedRuns[index]);
                const files = [{
                    path: `data/runs/${this.selectedName}.json`,
                    content: JSON.stringify(run, null, 4),
                }];
                if (orderChanged) {
                    files.push({
                        path: 'data/runs/_runs.json',
                        content: JSON.stringify(updatedRuns, null, 4),
                    });
                }
                await this.request('/api/files', {
                    method: 'POST',
                    body: JSON.stringify({
                        files,
                        expectedRuns: orderChanged ? oldRuns : undefined,
                    }),
                });
                const entriesByPath = new Map(this.runEntries.map((entry) => [entry.path, entry]));
                entriesByPath.set(this.selectedName, { ...run, path: this.selectedName });
                this.runEntries = updatedRuns.map((path) => entriesByPath.get(path));
                this.selectedRunPosition = updatedRuns.indexOf(this.selectedName) + 1;
                this.isNewLevel = false;
                this.success = this.$t('Changes saved successfully.');
            } catch (error) {
                this.error = error.message;
            } finally {
                this.busy = false;
            }
        },
        async addChangelogEntry() {
            this.cancelChangelogEdit();
            this.busy = true;
            this.error = '';
            this.success = '';
            try {
                const message = this.changelogDraft.message.trim();
                if (!message) throw new Error(this.$t('Enter a changelog message.'));
                const [year, month, day] = this.changelogDraft.date.split('-');
                const entry = {
                    date: `${day}-${month}-${year}`,
                    message: message.split(/\r?\n/).map((line) => `• ${line.trim()}`).join('<br>'),
                    featured: this.changelogDraft.featured,
                };
                if (!this.changelogLoaded) await this.loadChangelog();
                if (!this.changelogLoaded) throw new Error(this.error || this.$t('Could not load existing changelog entries.'));
                const entries = [...this.changelogEntries];
                await this.request('/api/files', {
                    method: 'POST',
                    body: JSON.stringify({
                        files: [{
                            path: 'data/_changelog.json',
                            content: JSON.stringify([entry, ...entries], null, 4),
                        }],
                        expectedChangelog: entries,
                    }),
                });
                this.changelogEntries = [entry, ...entries];
                this.changelogDraft = {
                    date: new Date().toISOString().slice(0, 10),
                    message: '',
                    featured: false,
                };
                this.success = this.$t('Changelog entry published.');
            } catch (error) {
                this.error = error.message;
            } finally {
                this.busy = false;
            }
        },
        async loadChangelog() {
            try {
                const response = await fetch('/data/_changelog.json', { cache: 'no-store' });
                if (!response.ok) throw new Error(this.$t('Could not load existing changelog entries.'));
                const entries = await response.json();
                if (!Array.isArray(entries)) throw new Error(this.$t('The changelog data is invalid.'));
                this.changelogEntries = entries;
                this.changelogLoaded = true;
            } catch (error) {
                this.error = error.message;
            }
        },
        async deleteChangelogEntry(index) {
            const entry = this.changelogEntries[index];
            if (!entry) return;
            if (!window.confirm(this.$t('Delete changelog entry from {date}? This action cannot be undone.', {
                date: entry.date,
            }))) return;

            this.cancelChangelogEdit();
            this.busy = true;
            this.error = '';
            this.success = '';
            try {
                const existing = [...this.changelogEntries];
                const updated = existing.filter((_, entryIndex) => entryIndex !== index);
                await this.request('/api/files', {
                    method: 'POST',
                    body: JSON.stringify({
                        files: [{
                            path: 'data/_changelog.json',
                            content: JSON.stringify(updated, null, 4),
                        }],
                        expectedChangelog: existing,
                    }),
                });
                this.changelogEntries = updated;
                this.success = this.$t('Changelog entry deleted.');
            } catch (error) {
                this.error = error.message;
            } finally {
                this.busy = false;
            }
        },
        startChangelogEdit(index) {
            const entry = this.changelogEntries[index];
            if (!entry) return;
            this.editingChangelogIndex = index;
            this.editingChangelogText = entry.message.replace(/<br\s*\/?\s*>/gi, '\n');
            this.editingChangelogFeatured = Boolean(entry.featured);
            this.error = '';
            this.success = '';
        },
        cancelChangelogEdit() {
            this.editingChangelogIndex = null;
            this.editingChangelogText = '';
            this.editingChangelogFeatured = false;
        },
        async saveChangelogEdit(index) {
            const entry = this.changelogEntries[index];
            if (!entry) return;
            this.busy = true;
            this.error = '';
            this.success = '';
            try {
                const message = this.editingChangelogText
                    .trim()
                    .split(/\r?\n/)
                    .map((line) => line.trim())
                    .join('<br>');
                if (!message) throw new Error(this.$t('Enter a changelog message.'));

                const existing = [...this.changelogEntries];
                const updated = existing.map((item, itemIndex) =>
                    itemIndex === index
                        ? { ...item, message, featured: this.editingChangelogFeatured }
                        : item,
                );
                await this.request('/api/files', {
                    method: 'POST',
                    body: JSON.stringify({
                        files: [{
                            path: 'data/_changelog.json',
                            content: JSON.stringify(updated, null, 4),
                        }],
                        expectedChangelog: existing,
                    }),
                });
                this.changelogEntries = updated;
                this.cancelChangelogEdit();
                this.success = this.$t('Changelog entry updated.');
            } catch (error) {
                this.error = error.message;
            } finally {
                this.busy = false;
            }
        },
        logout() {
            store.account.signOut();
            this.token = '';
            this.authorized = false;
            this.password = '';
            this.selectedName = '';
            this.levelForm = emptyLevel();
            this.runForm = emptyRun();
            this.isNewLevel = false;
            this.success = '';
        },
    },
};
