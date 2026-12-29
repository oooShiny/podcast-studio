// Free-mode usage counts: starts the server with FREE_MODE and a stats token,
// creates a room, has two people join and record a short take, then checks
// /api/free-stats and that the counts are saved on shutdown.
// Run with: npm test
const { spawn } = require("child_process");
const os = require("os");
const net = require("net");
const fs = require("fs");
const path = require("path");
const WebSocket = require("ws");

const D = fs.mkdtempSync(path.join(os.tmpdir(), "podcast-studio-free-stats-"));
const TOKEN = "test-stats-token";
let B, WS, child;
let fails = 0;
const check = (name, ok, extra = "") => { if (!ok) fails++; console.log(`${ok ? "PASS" : "FAIL"} ${name} ${extra}`); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function freePort() {
  return new Promise((resolve) => {
    const srv = net.createServer().listen(0, "127.0.0.1", () => {
      const { port } = srv.address();
      srv.close(() => resolve(port));
    });
  });
}

async function startServer() {
  const port = await freePort();
  B = `http://127.0.0.1:${port}`;
  WS = `ws://127.0.0.1:${port}`;
  child = spawn(process.execPath, [path.join(__dirname, "..", "server.js")], {
    cwd: D,
    env: { PATH: process.env.PATH, PORT: String(port), DATA_DIR: D, FREE_MODE: "1", FREE_STATS_TOKEN: TOKEN, FREE_MAX_PARTICIPANTS: "2" },
    stdio: ["ignore", "ignore", "inherit"],
  });
  for (let i = 0; i < 50; i++) {
    try { if ((await fetch(B + "/api/health")).ok) return; } catch {}
    await sleep(100);
  }
  throw new Error("server did not start");
}

// Opens a socket, joins the room and resolves once the server has answered.
function joinRoom(room, token, username) {
  return new Promise((resolve) => {
    const ws = new WebSocket(WS);
    ws.on("open", () => ws.send(JSON.stringify({ type: "join", room, username, token })));
    ws.once("message", (d) => resolve({ ws, first: JSON.parse(d) }));
  });
}

const stats = (auth) => fetch(B + "/api/free-stats", auth ? { headers: { authorization: auth } } : {});

(async () => {
  await startServer();

  check("stats hidden without token", (await stats()).status === 404);
  check("stats hidden with wrong token", (await stats("Bearer nope")).status === 404);

  const created = await (await fetch(B + "/api/rooms", { method: "POST" })).json();
  const guestTok = (await (await fetch(B + "/api/rooms/join", {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ room: created.room }),
  })).json()).token;

  const host = await joinRoom(created.room, created.token, "Host");
  const guest = await joinRoom(created.room, guestTok, "Guest");
  const third = await joinRoom(created.room, guestTok, "Third"); // over FREE_MAX_PARTICIPANTS=2
  check("third person turned away", third.first.type === "join-error", JSON.stringify(third.first));
  third.ws.close();

  host.ws.send(JSON.stringify({ type: "recording-control", action: "start", sessionId: "take1" }));
  await sleep(1600);
  host.ws.send(JSON.stringify({ type: "recording-control", action: "stop", sessionId: "take1" }));
  await sleep(150);

  const r = await stats("Bearer " + TOKEN);
  check("stats with token", r.status === 200);
  const s = await r.json();
  const t = s.totals;
  check("room counted", t.roomsCreated === 1 && t.roomsUsed === 1, JSON.stringify(t));
  check("joins counted", t.joins === 2);
  check("full room counted", t.turnedAwayFull === 1);
  check("take counted", t.takes === 1 && t.recordedSeconds >= 1 && t.recordedSeconds <= 3, String(t.recordedSeconds));
  check("live view", s.live.roomsOpen === 1 && s.live.peopleConnected === 2 && s.live.takesInProgress === 0, JSON.stringify(s.live));
  const day = s.days[new Date().toISOString().slice(0, 10)];
  check("daily bucket", day && day.roomsCreated === 1 && day.takes === 1, JSON.stringify(day));
  check("nothing identifying", !JSON.stringify(s).includes(created.room) && !JSON.stringify(s).includes("Host"));

  // A take the host never stops is closed when the room empties.
  host.ws.send(JSON.stringify({ type: "recording-control", action: "start", sessionId: "take2" }));
  await sleep(1100);
  host.ws.close(); guest.ws.close();
  await sleep(200);
  const t2 = (await (await stats("Bearer " + TOKEN)).json()).totals;
  check("unstopped take closed when room empties", t2.takes === 2 && t2.recordedSeconds >= 2, JSON.stringify(t2));

  // Shutdown saves the counts and records each open room's peak head count.
  const exited = new Promise((res) => child.once("exit", res));
  child.kill("SIGINT");
  await exited;
  const saved = JSON.parse(fs.readFileSync(path.join(D, "free-stats.json"), "utf8"));
  check("saved on shutdown", saved.totals.roomsCreated === 1 && saved.totals.takes === 2, JSON.stringify(saved.totals));
  check("room peak recorded", saved.totals.peakParticipants["2"] === 1, JSON.stringify(saved.totals.peakParticipants));

  // A restart picks up where it left off.
  await startServer();
  const t3 = (await (await stats("Bearer " + TOKEN)).json()).totals;
  check("counts survive restart", t3.roomsCreated === 1 && t3.takes === 2);

  console.log(fails ? `${fails} FAILED` : "ALL PASS");
  child.kill();
  fs.rmSync(D, { recursive: true, force: true });
  process.exit(fails ? 1 : 0);
})().catch((e) => {
  console.error(e);
  if (child) child.kill();
  process.exit(1);
});
