import List from './pages/List.js';
import Leaderboard from './pages/Leaderboard.js';
import Roulette from './pages/Roulette.js';
import Changelog from './pages/Changelog.js';
import Runs from './pages/Runs.js';
import Packs from './pages/Packs.js';
import PackDetail from './pages/PackDetail.js';
import Comparator from './pages/Comparator.js';
import Achievements from './pages/Achievements.js';
import AdminRecords from './pages/AdminRecords.js';

export default [
    { path: '/', component: List },
    { path: '/compare', component: Comparator },
    { path: '/runs', component: Runs },
    { path: '/leaderboard', component: Leaderboard },
    { path: '/player/:playerName', component: Leaderboard },
    { path: '/achievements', component: Achievements },
    { path: '/roulette', component: Roulette },
    { path: '/changelog', component: Changelog },
    { path: '/packs', component: Packs },
    { path: '/packs/:packId', component: PackDetail },
    { path: '/records', component: AdminRecords },
    { path: '/:levelSlug', name: 'level', component: List },
];
