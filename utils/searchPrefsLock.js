// Cross-worker locks for search state the app stores per user on the server. Tests that change it must take turns,
// even across spec files:
//   'prefs'        saved Person search settings (columns, sort, Card / Grid)
//   'quickHistory' last Person Quick Search text
//
// A lock is a named pipe (Windows) / local TCP port (elsewhere): only one process can listen on it, and the
// operating system frees it when a worker dies, so there is never a stale lock. It covers one machine only:
// two machines or CI jobs running as the same user at the same time still share the state.
// A test needing both must take 'quickHistory' first (a beforeEach does), so two tests cannot block each other.
const net = require('net');

const BASE_PORT = Number(process.env.PREFS_LOCK_PORT) || 47831;
const LOCKS = {
  prefs: { pipe: 'atlas-person-search-prefs', port: BASE_PORT },
  quickHistory: { pipe: 'atlas-person-quick-history', port: BASE_PORT + 1 },
};
const address = name => (process.platform === 'win32'
  ? { path: `\\\\.\\pipe\\${LOCKS[name].pipe}` }
  : { host: '127.0.0.1', port: LOCKS[name].port });

const tryListen = name => new Promise((resolve, reject) => {
  const server = net.createServer(socket => socket.destroy());
  server.once('error', e => (e.code === 'EADDRINUSE' ? resolve(null) : reject(e)));
  server.listen({ ...address(name), exclusive: true }, () => resolve(server));
});

/** Waits for the named lock and returns the function that releases it. */
async function acquireSearchLock(name) {
  for (;;) {
    const server = await tryListen(name);
    if (server) return () => new Promise(resolve => server.close(resolve));
    await new Promise(resolve => setTimeout(resolve, 200 + Math.random() * 300));
  }
}

module.exports = { acquireSearchLock };
