export default [
    { path: '/', component: () => import('./pages/List.js') },
    { path: '/compare', component: () => import('./pages/Comparator.js') },
    { path: '/runs', component: () => import('./pages/Runs.js') },
    { path: '/leaderboard', component: () => import('./pages/Leaderboard.js') },
    { path: '/player/:playerName', component: () => import('./pages/Leaderboard.js') },
    { path: '/achievements', component: () => import('./pages/Achievements.js') },
    { path: '/roulette', component: () => import('./pages/Roulette.js') },
    { path: '/changelog', component: () => import('./pages/Changelog.js') },
    { path: '/packs', component: () => import('./pages/Packs.js') },
    { path: '/packs/:packId', component: () => import('./pages/PackDetail.js') },
    { path: '/records', component: () => import('./pages/AdminRecords.js') },
    { path: '/:levelSlug', name: 'level', component: () => import('./pages/List.js') },
];
