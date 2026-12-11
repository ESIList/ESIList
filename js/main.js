import routes from './routes.js?v=daily-roulette-achievements-1';
import { translate } from './i18n.js?v=daily-roulette-achievements-1';

const themes = [
    { id: 'violet', name: 'Violet', hue: 270, shade: 20 },
    { id: 'ocean', name: 'Ocean', hue: 198, shade: 5 },
    { id: 'forest', name: 'Forest', hue: 132, shade: 5 },
    { id: 'sunset', name: 'Sunset', hue: 20, shade: 5 },
    { id: 'rose', name: 'Rose', hue: 338, shade: 5 },
    { id: 'amber', name: 'Amber', hue: 38, shade: 5 },
    { id: 'arctic', name: 'Arctic', hue: 183, shade: 5 },
    { id: 'midnight', name: 'Midnight', hue: 236, shade: 96 },
    { id: 'graphite', name: 'Graphite', hue: 210, shade: 94 },
    { id: 'custom', name: 'Custom' },
];

const keepTheme = localStorage.getItem('keep-theme') === 'true';
const savedTheme = localStorage.getItem('theme');
const legacyDark = JSON.parse(localStorage.getItem('dark') || 'false');
const randomThemes = themes.filter(({ id }) => id !== 'custom');
const randomTheme = randomThemes[Math.floor(Math.random() * randomThemes.length)].id;
const initialTheme = keepTheme && themes.some(({ id }) => id === savedTheme)
    ? savedTheme
    : keepTheme && legacyDark
        ? 'midnight'
        : randomTheme;
const initialThemePreset = themes.find(({ id }) => id === initialTheme);
const initialLanguage = localStorage.getItem('language') === 'es' ? 'es' : 'en';

document.body.dataset.theme = initialTheme;
document.documentElement.lang = initialLanguage;

function getSessionClaims(token) {
    try {
        const [payload] = token.split('.');
        const base64 = payload.replace(/-/g, '+').replace(/_/g, '/');
        const claims = JSON.parse(atob(base64.padEnd(Math.ceil(base64.length / 4) * 4, '=')));
        return claims.expiresAt > Math.floor(Date.now() / 1000) ? claims : null;
    } catch {
        return null;
    }
}

const account = Vue.reactive({
    token: '',
    role: '',
    claims: null,
    initialize() {
        const adminToken = sessionStorage.getItem('records-admin-token') || '';
        const userToken = sessionStorage.getItem('account-token') || '';
        const token = adminToken || userToken;
        const claims = token ? getSessionClaims(token) : null;
        if (!claims || (claims.role !== 'admin' && claims.role !== 'user')) {
            sessionStorage.removeItem('records-admin-token');
            sessionStorage.removeItem('account-token');
            return;
        }
        this.token = token;
        this.role = claims.role;
        this.claims = claims;
    },
    setSession(token, role) {
        const claims = getSessionClaims(token);
        if (!claims || claims.role !== role) throw new Error('The session returned by the service is invalid.');
        sessionStorage.removeItem('records-admin-token');
        sessionStorage.removeItem('account-token');
        sessionStorage.setItem(role === 'admin' ? 'records-admin-token' : 'account-token', token);
        this.token = token;
        this.role = role;
        this.claims = claims;
    },
    signOut() {
        sessionStorage.removeItem('records-admin-token');
        sessionStorage.removeItem('account-token');
        this.token = '';
        this.role = '';
        this.claims = null;
    },
});
account.initialize();

function boundedNumber(value, fallback, min, max) {
    const number = Number(value);
    return Number.isFinite(number) ? Math.min(max, Math.max(min, number)) : fallback;
}

function applyCustomTheme(hue, shade) {
    const backgroundLightness = 98 - shade * 0.84;
    const isDark = backgroundLightness < 50;
    const foreground = isDark ? '#f5f3fa' : '#1c1722';
    const surfaceLightness = Math.min(98, backgroundLightness + (isDark ? 6 : -5));
    const hoverLightness = Math.min(98, backgroundLightness + (isDark ? 11 : -10));
    const accentLightness = isDark ? 66 : 40;
    const color = (lightness, saturation = 28) => `hsl(${hue} ${saturation}% ${lightness}%)`;
    const variables = {
        '--custom-background': color(backgroundLightness),
        '--custom-on-background': foreground,
        '--custom-background-hover': color(hoverLightness),
        '--custom-on-background-hover': foreground,
        '--custom-primary': color(accentLightness, 70),
        '--custom-primary-disabled': color(32, 45),
        '--custom-on-primary': isDark ? '#17151c' : '#ffffff',
        '--custom-scrollbar-thumb': color(isDark ? 48 : 68, 16),
        '--custom-scrollbar-track': color(surfaceLightness),
        '--custom-surface': color(surfaceLightness),
        '--custom-on-surface': foreground,
        '--custom-surface-hover': color(hoverLightness),
        '--custom-on-surface-hover': foreground,
        '--custom-hue': hue,
        '--custom-accent': color(accentLightness, 70),
    };

    for (const [name, value] of Object.entries(variables)) {
        document.body.style.setProperty(name, value);
    }

    document.body.dataset.themeDark = String(isDark);
    return isDark;
}

const initialHue = boundedNumber(
    initialTheme === 'custom' ? localStorage.getItem('custom-theme-hue') : initialThemePreset?.hue,
    270,
    0,
    360,
);
const initialShade = boundedNumber(
    initialTheme === 'custom' ? localStorage.getItem('custom-theme-shade') : initialThemePreset?.shade,
    20,
    0,
    100,
);
if (initialTheme === 'custom') applyCustomTheme(initialHue, initialShade);

export const store = Vue.reactive({
    themes,
    account,
    theme: initialTheme,
    keepTheme,
    language: initialLanguage,
    version: 'v2.0.0 (beta 2)',
    customHue: initialHue,
    customShade: initialShade,
    get dark() {
        return ['midnight', 'graphite'].includes(this.theme) ||
            (this.theme === 'custom' && 98 - this.customShade * 0.84 < 50);
    },
    setTheme(themeId) {
        const selectedTheme = themes.find(({ id }) => id === themeId);
        if (!selectedTheme) return;
        this.theme = themeId;
        document.body.dataset.theme = themeId;
        if (themeId === 'custom') {
            this.customShade = Math.max(0, Math.min(100, this.customShade));
            applyCustomTheme(this.customHue, this.customShade);
        } else {
            this.customHue = selectedTheme.hue;
            this.customShade = selectedTheme.shade;
            localStorage.setItem('custom-theme-hue', String(this.customHue));
            localStorage.setItem('custom-theme-shade', String(this.customShade));
            document.body.dataset.themeDark = String(this.dark);
        }
        if (this.keepTheme) {
            localStorage.setItem('theme', themeId);
        }
        localStorage.setItem('dark', JSON.stringify(this.dark));
    },
    toggleDark() {
        this.customShade = this.dark ? 5 : 96;
        this.setTheme('custom');
    },
    toggleKeepTheme() {
        this.keepTheme = !this.keepTheme;
        localStorage.setItem('keep-theme', String(this.keepTheme));
        if (this.keepTheme) {
            localStorage.setItem('theme', this.theme);
        } else {
            localStorage.removeItem('theme');
        }
    },
    setLanguage(language) {
        if (!['en', 'es'].includes(language)) return;
        this.language = language;
        document.documentElement.lang = language;
        localStorage.setItem('language', language);
    },
    async loadVersion() {
        try {
            const response = await fetch('/data/_site_config.json', { cache: 'no-store' });
            if (!response.ok) throw new Error(`HTTP ${response.status}`);
            const config = await response.json();
            if (typeof config.version !== 'string' || !config.version.trim()) {
                throw new Error('The site version is missing or invalid.');
            }
            this.version = config.version.trim();
        } catch (error) {
            console.error('Failed to load site version.', error);
        }
    },
    updateCustomTheme(property, value) {
        if (property === 'hue') {
            this.customHue = boundedNumber(value, this.customHue, 0, 360);
            localStorage.setItem('custom-theme-hue', String(this.customHue));
        } else if (property === 'shade') {
            this.customShade = boundedNumber(value, this.customShade, 0, 100);
            localStorage.setItem('custom-theme-shade', String(this.customShade));
        } else {
            return;
        }

        this.setTheme('custom');
    },

    // 🆕 holds the ID of a level selected from another page
    selectedLevelId: null,
});

const app = Vue.createApp({
    data: () => ({ store }),
});
app.config.globalProperties.$t = (message, values) =>
    translate(store.language, message, values);

const router = VueRouter.createRouter({
    history: VueRouter.createWebHistory(),
    routes,
});

router.beforeEach((to) => {
    if (to.path === '/' && to.query.reset) {
        return { path: '/account', query: to.query };
    }
    return true;
});

app.use(router);
app.mount('#app');
store.loadVersion();
