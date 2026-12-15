const Persist = require('./persist.js');
const Leaderboard = require('./leaderboard');

// Games in progress are saved at the start of every turn and restored after a restart (see persist.js).
// Off unless DATA_DIR is set; the Docker image sets it to /data.
let store = Persist.createStore(process.env.DATA_DIR);
const save = (room) => store && store.save(room);
const forget = (code) => store && store.remove(code);
// Finished games with at least two people, kept next to the saved games (in memory only without DATA_DIR).
let leaderboard = Leaderboard.createLeaderboard(store ? store.dir : null);

// Tests swap in a store of their own (persistence is off unless DATA_DIR is set).
const useStore = (s) => { store = s; };
// ...and a leaderboard of their own.
const useLeaderboard = (l) => { leaderboard = l; };

module.exports = {
  save, forget, useStore, useLeaderboard,
  get store() { return store; },
  get leaderboard() { return leaderboard; },
};
