const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

// Anonymous usage counts for a FREE_MODE instance: running totals plus one
// bucket per UTC day. Only numbers are kept: no IPs, names, room IDs, user
// agents or chat. Every event adds to a counter and nothing else.
//
// Counts are saved to <DATA_DIR>/free-stats.json (put DATA_DIR on a volume to
// keep them across deploys) and read back at GET /api/free-stats with
// "Authorization: Bearer <FREE_STATS_TOKEN>". Without FREE_STATS_TOKEN the
// endpoint answers 404, like any unknown route.

const FREE_MODE = !!process.env.FREE_MODE;
const TOKEN = process.env.FREE_STATS_TOKEN || "";
const SAVE_INTERVAL_MS = 60 * 1000;
const KEEP_DAYS = 400;
const MAX_TAKE_MS = 24 * 60 * 60 * 1000; // same cap rooms.js puts on a take

const COUNTERS = [
  "roomsCreated",       // POST /api/rooms succeeded
  "roomsUsed",          // a room that at some point had 2+ people in it
  "joins",              // participants admitted to a room
  "takes",              // recordings started by a host
  "recordedSeconds",    // host start → stop, summed over takes
  "turnedAwayFull",     // join refused: room at FREE_MAX_PARTICIPANTS
  "turnedAwayCapacity", // create refused: FREE_MAX_ROOMS reached
  "turnedAwayRateLimit",// create refused: too many rooms from one address
];

let file = null;
let stats = null;
let dirty = false;
const openTakes = new Map(); // roomId -> startedAt (ms), in memory only

function emptyCounts() {
  const c = Object.fromEntries(COUNTERS.map((k) => [k, 0]));
  c.peakParticipants = {}; // "2" -> rooms whose most people at once was 2
  return c;
}

function today() {
  return new Date().toISOString().slice(0, 10);
}

function load() {
  try {
    const data = JSON.parse(fs.readFileSync(file, "utf8"));
    return {
      since: data.since || new Date().toISOString(),
      totals: { ...emptyCounts(), ...data.totals },
      days: data.days || {},
    };
  } catch (e) {
    if (e.code !== "ENOENT") console.warn(`[free-stats] could not read ${file}, starting fresh: ${e.message}`);
    return { since: new Date().toISOString(), totals: emptyCounts(), days: {} };
  }
}

function save() {
  if (!dirty || !file) return;
  const days = Object.keys(stats.days).sort();
  for (const d of days.slice(0, Math.max(0, days.length - KEEP_DAYS))) delete stats.days[d];
  const tmp = `${file}.tmp`;
  try {
    fs.writeFileSync(tmp, JSON.stringify(stats));
    fs.renameSync(tmp, file);
    dirty = false;
  } catch (e) {
    console.warn(`[free-stats] could not save: ${e.message}`);
  }
}

function bump(counter, amount = 1) {
  if (!stats) return;
  const day = (stats.days[today()] ||= emptyCounts());
  stats.totals[counter] += amount;
  day[counter] = (day[counter] || 0) + amount;
  dirty = true;
}

// Called once per room, when it is gone: idle expiry, or shutdown (rooms live
// in memory, so a restart ends them all).
function roomEnded(peak) {
  if (!stats) return;
  const key = String(peak);
  const day = (stats.days[today()] ||= emptyCounts());
  stats.totals.peakParticipants[key] = (stats.totals.peakParticipants[key] || 0) + 1;
  day.peakParticipants[key] = (day.peakParticipants[key] || 0) + 1;
  dirty = true;
}

function takeStarted(room) {
  if (!stats) return;
  takeEnded(room); // a second "start" without a "stop" closes the first take
  openTakes.set(room, Date.now());
  bump("takes");
}

// The host pressed stop, or the room emptied mid-take.
function takeEnded(room) {
  const startedAt = openTakes.get(room);
  if (startedAt === undefined) return;
  openTakes.delete(room);
  const ms = Math.min(Date.now() - startedAt, MAX_TAKE_MS);
  bump("recordedSeconds", Math.round(ms / 1000));
}

function tokenMatches(header) {
  const m = /^Bearer (.+)$/.exec(header || "");
  if (!TOKEN || !m) return false;
  const a = Buffer.from(m[1]);
  const b = Buffer.from(TOKEN);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

let live = () => ({});

function handleGetStats(req, res) {
  req.resume();
  if (!tokenMatches(req.headers.authorization)) {
    res.writeHead(404);
    res.end("Not found");
    return;
  }
  res.writeHead(200, { "Content-Type": "application/json", "Cache-Control": "no-store" });
  res.end(JSON.stringify({
    since: stats.since,
    totals: stats.totals,
    // Takes still running aren't in recordedSeconds until they stop.
    live: { ...live(), takesInProgress: openTakes.size },
    days: stats.days,
  }, null, 2));
}

let shutdownHooks = [];

function init(ctx, { live: liveFn, onShutdown }) {
  if (!FREE_MODE) return;
  live = liveFn;
  file = path.join(ctx.dataDir, "free-stats.json");
  stats = load();
  shutdownHooks.push(onShutdown);
  setInterval(save, SAVE_INTERVAL_MS).unref();

  // Fly stops a machine with SIGINT (SIGTERM elsewhere). Node running as PID 1
  // ignores both unless handled, so count what's open, save, then exit.
  const shutdown = (signal) => {
    console.log(`[free-stats] ${signal}: saving usage counts`);
    for (const room of [...openTakes.keys()]) takeEnded(room);
    for (const hook of shutdownHooks) hook();
    save();
    process.exit(0);
  };
  process.once("SIGINT", () => shutdown("SIGINT"));
  process.once("SIGTERM", () => shutdown("SIGTERM"));
}

module.exports = {
  init,
  handleGetStats,
  bump,
  roomEnded,
  takeStarted,
  takeEnded,
  save, // for tests
};
