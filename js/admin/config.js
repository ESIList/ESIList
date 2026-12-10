const localHosts = ['localhost', '127.0.0.1'];
const isLocalServer = typeof location !== 'undefined' && localHosts.includes(location.hostname);

export const recordsApiUrl = isLocalServer
    ? 'http://127.0.0.1:8787'
    : 'https://esilist-record-admin.deliriosnocturnosteam.workers.dev';
