//
// BlackWire bridge endpoints — the web side of the in-game companion mod.
//
// Public (called by the ARK servers themselves, so no browser session):
//   POST /api/bridge/ping    connectivity probe, records the last 50 hits
//   POST /api/bridge/event   game events (join/leave/death/kill/chat/tame)
//
// Admin-only (mounted behind the session gate in worker.js):
//   GET  /api/bridge/log         recent pings
//   GET  /api/bridge/events      recent events
//   GET  /api/bridge/leaderboard rolled-up per-player totals
//
// Auth for the public routes is a shared secret in the X-BW-Key header,
// enforced once BRIDGE_KEY is set as a Worker secret. Until then requests
// are accepted and flagged unauthenticated, which is what the first
// connectivity test needs.
//
// KV WRITE BUDGET: the free tier allows 1,000 writes/day and the status
// poller already uses some. Events are therefore buffered into a single
// rolling key per UTC day rather than one write per event, and the
// leaderboard is recomputed on read instead of on write.

const PING_KEY = "bridge:pings";
const EVENT_PREFIX = "bridge:events:";
const TOTALS_KEY = "bridge:totals";
const MAX_PINGS = 50;
const MAX_EVENTS_PER_DAY = 500;
const MAX_BODY = 8192;

const ALLOWED_EVENTS = new Set([
  // original seven
  "server_start",
  "player_join",
  "player_leave",
  "player_death",
  "player_kill",
  "chat",
  "tame",
  // 2026-09-25: the companion mod binds 15 ARK delegates and emits these.
  // Anything not listed here is silently dropped by handleBridgeEvent.
  "player_spawn",   // OnStartNewPlayer
  "char_spawn",     // OnShooterCharacterSpawned
  "whisper",        // OnServerDirectMessage
  "notify",         // OnServerNotification
  "tribe_create",   // OnAddNewTribe
  "tribe_remove",   // OnRemoveTribe
  "tribe_leave",    // OnRemovePlayerFromTribe
  "cryo",           // OnPostCryoDino
  "uncryo",         // OnPostUnCryoDino
  "cryo_try",       // OnTryCryoDino  (includes failures + reason)
  "note",           // OnExplorerNoteUnlocked
  "dino_upload",    // OnDinoUploaded
  "dino_download",  // OnDinoDownloaded
  "world_save",     // OnSerializeForSaveFile — heartbeat, no payload
]);

// The mod names some fields differently from the canonical shape stored
// below, and sends extras with no canonical home (teamId, loc, noteIndex,
// start/ok flags...). Alias the obvious ones and keep the rest under `data`
// rather than throwing them away.
const FIELD_ALIASES = {
  message: "text",
  reason: "text",
  from: "player",
  dino: "target",
  tamed: "target",
  playerDataId: "playerId",
};

const CANONICAL_FIELDS = new Set([
  "type", "event", "at", "server", "map",
  "playerId", "player", "tribe", "target", "text",
]);

function normaliseFields(e) {
  const out = {};
  const extra = {};
  for (const [k, v] of Object.entries(e)) {
    const key = FIELD_ALIASES[k] || k;
    if (CANONICAL_FIELDS.has(key)) {
      if (out[key] === undefined) out[key] = v;
    } else {
      extra[k] = String(v).slice(0, 120);
    }
  }
  return { out, extra };
}

// ---------------------------------------------------------------- Discord
// Relays a readable line per event to a Discord channel webhook. No-ops
// unless DISCORD_WEBHOOK_URL is set as a Worker secret, so this is safe to
// deploy before the webhook exists.
//
// Player names and chat text are attacker-controlled, so mentions are
// disabled outright and markdown/@ are neutralised before sending.
const DISCORD_TYPES = new Set([
  "chat", "player_join", "player_leave", "player_death", "player_kill",
  "tame", "tribe_create", "server_start",
]);

function safe(s) {
  return String(s || "").replace(/[@`*_~|\\]/g, "").slice(0, 160);
}

function discordLine(e) {
  const who = safe(e.player) || "someone";
  switch (e.type) {
    case "chat":          return `💬 **${who}**: ${safe(e.text)}`;
    case "player_join":   return `➡️ **${who}** joined`;
    case "player_leave":  return `⬅️ **${who}** left`;
    case "player_death":  return `💀 **${who}** died`;
    case "player_kill":   return `⚔️ **${who}** killed ${safe(e.target) || "someone"}`;
    case "tame":          return `🦖 **${who}** tamed ${safe(e.target) || "a dino"}`;
    case "tribe_create":  return `🏳️ **${who}** founded tribe ${safe(e.tribe)}`;
    case "server_start":  return `🟢 ${safe(e.server) || "A server"} came up`;
    default:              return null;
  }
}

async function relayToDiscord(env, events) {
  const url = env.DISCORD_WEBHOOK_URL;
  if (!url) return { sent: 0, reason: "no webhook configured" };
  const lines = events.filter((e) => DISCORD_TYPES.has(e.type)).map(discordLine).filter(Boolean);
  if (!lines.length) return { sent: 0, reason: "nothing relayable" };
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        content: lines.slice(0, 10).join("\n").slice(0, 1900),
        allowed_mentions: { parse: [] },
      }),
    });
    return { sent: res.ok ? lines.length : 0, status: res.status };
  } catch (err) {
    return { sent: 0, reason: String(err).slice(0, 120) };
  }
}

function json(data, status = 200, headers = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", ...headers },
  });
}

function timingSafeEqual(a, b) {
  if (typeof a !== "string" || typeof b !== "string") return false;
  if (a.length !== b.length) return false;
  let out = 0;
  for (let i = 0; i < a.length; i += 1) out |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return out === 0;
}

function checkKey(request, env) {
  const configured = env.BRIDGE_KEY || "";
  const supplied = request.headers.get("x-bw-key") || "";
  if (configured && !timingSafeEqual(supplied, configured)) return null;
  return { authed: Boolean(configured) && supplied === configured };
}

async function readBody(request) {
  let raw = "";
  try {
    raw = (await request.text()).slice(0, MAX_BODY);
  } catch {
    return null;
  }
  if (!raw) return null;
  const trimmed = raw.trim();
  if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
    try {
      return JSON.parse(trimmed);
    } catch {
      return { unparsed: trimmed.slice(0, 400) };
    }
  }
  // Pipe form: type=player_join|player=Sapper|playerId=77001
  // A Blueprint pin default cannot contain a double quote, so the mod sends
  // this instead of JSON and it is parsed here.
  const out = {};
  for (const part of trimmed.split("|")) {
    const eq = part.indexOf("=");
    if (eq < 1) continue;
    out[part.slice(0, eq).trim()] = part.slice(eq + 1).trim();
  }
  return Object.keys(out).length ? out : { unparsed: trimmed.slice(0, 400) };
}

function dayKey(d = new Date()) {
  return EVENT_PREFIX + d.toISOString().slice(0, 10);
}

export async function handleBridgePing(request, env) {
  if (request.method !== "POST") return json({ error: "POST only." }, 405);
  const key = checkKey(request, env);
  if (!key) return json({ error: "Bad key." }, 401);

  const body = await readBody(request);
  const cf = request.cf || {};
  const entry = {
    at: new Date().toISOString(),
    authed: key.authed,
    ip: request.headers.get("cf-connecting-ip") || null,
    country: cf.country || null,
    colo: cf.colo || null,
    asOrganization: cf.asOrganization || null,
    ua: (request.headers.get("user-agent") || "").slice(0, 160) || null,
    body,
  };

  if (env.STORE) {
    const prev = (await env.STORE.get(PING_KEY, "json")) || [];
    prev.unshift(entry);
    await env.STORE.put(PING_KEY, JSON.stringify(prev.slice(0, MAX_PINGS)));
  }
  // Echo back how many pings are stored and when the last non-probe one
  // arrived, so a test can be confirmed without signing in anywhere.
  let stored = 0;
  let lastFromGame = null;
  if (env.STORE) {
    const all = (await env.STORE.get(PING_KEY, "json")) || [];
    stored = all.length;
    const fromGame = all.find((e) => e && e.body && e.body.src === "BWC_Singleton");
    if (fromGame) lastFromGame = fromGame.at;
  }
  return json({ ok: true, authed: entry.authed, stored, lastFromGame });
}

// One rolling key per UTC day. The mod may batch several events into one
// POST via an "events" array; a single event may also be posted bare.
export async function handleBridgeEvent(request, env) {
  if (request.method !== "POST") return json({ error: "POST only." }, 405);
  const key = checkKey(request, env);
  if (!key) return json({ error: "Bad key." }, 401);

  const body = await readBody(request);
  if (!body) return json({ error: "Empty body." }, 400);

  const incoming = Array.isArray(body.events) ? body.events : [body];
  const now = new Date().toISOString();
  const clean = [];
  for (const raw of incoming.slice(0, 100)) {
    const { out: e, extra } = normaliseFields(raw);
    const type = String(e.type || e.event || "").slice(0, 32);
    if (!ALLOWED_EVENTS.has(type)) continue;
    clean.push({
      at: typeof e.at === "string" ? e.at.slice(0, 32) : now,
      type,
      server: String(e.server || body.server || "").slice(0, 64) || null,
      map: String(e.map || body.map || "").slice(0, 64) || null,
      playerId: String(e.playerId || "").slice(0, 64) || null,
      player: String(e.player || "").slice(0, 64) || null,
      tribe: String(e.tribe || "").slice(0, 64) || null,
      target: String(e.target || "").slice(0, 96) || null,
      text: String(e.text || "").slice(0, 300) || null,
      data: Object.keys(extra).length ? extra : null,
    });
  }
  if (!clean.length) return json({ ok: true, stored: 0, note: "no recognised events" });

  if (env.STORE) {
    const k = dayKey();
    const prev = (await env.STORE.get(k, "json")) || [];
    const merged = prev.concat(clean).slice(-MAX_EVENTS_PER_DAY);
    await env.STORE.put(k, JSON.stringify(merged), { expirationTtl: 60 * 60 * 24 * 30 });

    // running per-player totals, one extra write, cheap to read back
    const totals = (await env.STORE.get(TOTALS_KEY, "json")) || {};
    for (const e of clean) {
      if (!e.playerId) continue;
      const t = (totals[e.playerId] ||= { player: e.player, kills: 0, deaths: 0, tames: 0, joins: 0 });
      if (e.player) t.player = e.player;
      if (e.type === "player_kill") t.kills += 1;
      if (e.type === "player_death") t.deaths += 1;
      if (e.type === "tame") t.tames += 1;
      if (e.type === "player_join") t.joins += 1;
      t.lastSeen = e.at;
    }
    await env.STORE.put(TOTALS_KEY, JSON.stringify(totals));
  }

  // Fan out to Discord. No-ops until DISCORD_WEBHOOK_URL is set, and a
  // failure here must never fail the POST the game server is waiting on.
  const discord = await relayToDiscord(env, clean);
  // Echo the day's totals so a probe can confirm what the game sent without
  // needing an admin session.
  let dayTotal = 0;
  let lastFromGame = null;
  let lastEvent = null;
  const byType = {};
  const lastByType = {};
  if (env.STORE) {
    const all = (await env.STORE.get(dayKey(), "json")) || [];
    dayTotal = all.length;
    for (const e of all) {
      byType[e.type] = (byType[e.type] || 0) + 1;
      if (e.server !== "probe" && e.player !== "claude-probe") {
        lastFromGame = e.at;
        lastEvent = e;
        lastByType[e.type] = e;
      }
    }
  }
  return json({ ok: true, stored: clean.length, authed: key.authed, discord, dayTotal, byType, lastFromGame, lastEvent, lastByType });
}

export async function handleBridgeLog(env) {
  const pings = env.STORE ? (await env.STORE.get(PING_KEY, "json")) || [] : [];
  return json({ count: pings.length, keySet: Boolean(env.BRIDGE_KEY), pings });
}

export async function handleBridgeEvents(env, url) {
  const day = url.searchParams.get("day") || new Date().toISOString().slice(0, 10);
  const list = env.STORE ? (await env.STORE.get(EVENT_PREFIX + day, "json")) || [] : [];
  return json({ day, count: list.length, events: list.slice(-200).reverse() });
}

export async function handleBridgeLeaderboard(env, url) {
  const totals = env.STORE ? (await env.STORE.get(TOTALS_KEY, "json")) || {} : {};
  const sortBy = ["kills", "deaths", "tames", "joins"].includes(url.searchParams.get("by"))
    ? url.searchParams.get("by")
    : "kills";
  const rows = Object.entries(totals)
    .map(([playerId, v]) => ({ playerId, ...v }))
    .sort((a, b) => (b[sortBy] || 0) - (a[sortBy] || 0))
    .slice(0, 100);
  return json({ sortBy, count: rows.length, rows });
}
