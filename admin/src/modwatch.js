// BlackWire — automatic mod-update posts for the BlackWire Mods Discord.
//
// On every cron tick this looks at each published BlackWire mod's file
// list on CurseForge. When a NEW file has been approved (status 4), it
// posts one message in #mod-updates: the mod's group role + "Every mod
// update" ping, the version, and the patch notes written on CurseForge,
// then publishes it so following servers get it too.
//
// - Each release uploads two files (windows + windowsserver). They share
//   a version number, so one release = one post.
// - Nothing old is ever posted: the first time a mod is seen, its current
//   files are just remembered.
// - Posts through the BlackWire Mod Bot (env.MODBOT_TOKEN): the group
//   roles aren't mentionable, and only a bot with permission can ping them.
//
// To add a newly published mod: add a line to WATCHED below and redeploy.

const CHANNEL_ID = "1559267083093672058"; // #🔔・mod-updates on BlackWire Mods
const STATE_KEY = "modwatch:state";
const CF = "https://www.curseforge.com";
const UA = "BlackWireModWatch/1.0 (+https://blackwiregaming.com)";

const ROLES = {
  every: "1559267064424955916", // Update Pings ("Every mod update")
  "Building & Bases": "1568719297558089789",
  "Creatures & NPCs": "1568719300154490890",
  "Events & PvP": "1568719302071296041",
  "Server & Admin": "1568719304042610799",
  "Gear & HUD": "1568719305485455552",
};

// project = CurseForge project ID, channel = the mod's own Discord channel,
// banner = its banner on the website (same picture as its Discord channel).
export const WATCHED = [
  { project: 1790325, name: "BlackWire Admin Panel", slug: "blackwire-admin-panel", emoji: "🛡️", group: "Server & Admin", channel: "1559267086185005078", banner: "mod-admin" },
  { project: 1699363, name: "BlackWire PauseMenu", slug: "blackwire-community-mod", emoji: "🧭", group: "Server & Admin", channel: "1559267087711473785", banner: "mod-community" },
  { project: 1708126, name: "BlackWire Onboarding & Starter Kit", slug: "blackwire-onboarding-starter-kit", emoji: "🎒", group: "Server & Admin", channel: "1559267095244709888", banner: "mod-onboarding" },
  { project: 1727486, name: "BlackWire Shop/Trade", slug: "blackwire-shop-trade", emoji: "🪙", group: "Server & Admin", channel: "1559267089905094797", banner: "mod-shop" },
  // announceFirst: post its first release as soon as it goes public (it wasn't public yet when added).
  { project: 1797724, name: "BlackWire Spyglass", slug: null, emoji: "🔭", group: "Gear & HUD", channel: "1559267096301412403", banner: "mod-spyglass", announceFirst: true },
  // 13 Nov 2026: first releases approved on CurseForge 12-13 Nov. (Re-added 15 Nov: these four were lost when the 13 Nov 3:16 PM deploy went out without them.)
  { project: 1799961, name: "BlackWire Base Defense", slug: "blackwire-base-defense", emoji: "🛡️", group: "Building & Bases", channel: "1564114154376138929", banner: "mod-base-defense", announceFirst: true },
  { project: 1801261, name: "BlackWire Raid Command", slug: "blackwire-raid-command", emoji: "⚔️", group: "Events & PvP", channel: "1563260288915079188", banner: "mod-raid-command", announceFirst: true },
  { project: 1801275, name: "BlackWire Teleporter", slug: "blackwire-teleporter", emoji: "🌀", group: "Building & Bases", channel: "1559267100718006325", banner: "mod-teleporter", announceFirst: true },
  { project: 1801830, name: "BlackWire Rewards", slug: "blackwire-rewards", emoji: "🎁", group: "Server & Admin", channel: "1566210710340501538", banner: "mod-rewards", announceFirst: true },
  // 15 Nov 2026: published on CurseForge 14-15 Nov.
  { project: 1804064, name: "Survivor Board", slug: "survivor-board", emoji: "📌", group: "Events & PvP", channel: "1566886800453017641", banner: "mod-survivor-board", announceFirst: true },
  { project: 1806534, name: "BlackWire Base Shrink", slug: "blackwire-base-shrink", emoji: "🤏", group: "Building & Bases", channel: "1560348161057497159", banner: "mod-base-shrink", announceFirst: true },
  { project: 1806559, name: "BlackWire Combat Feed", slug: "blackwire-combat-feed", emoji: "🎯", group: "Events & PvP", channel: "1567670035583869008", banner: "mod-combat-feed", announceFirst: true },
  { project: 1806545, name: "BlackWire Dino Storage", slug: "blackwire-dino-storage", emoji: "🧊", group: "Creatures & NPCs", channel: "1559267088873427035", banner: "mod-dino-storage", announceFirst: true },
  { project: 1806556, name: "BlackWire Hall of Records", slug: "blackwire-hall-of-records", emoji: "🏆", group: "Events & PvP", channel: "1566886787446480996", banner: "mod-hall-of-records", announceFirst: true },
  { project: 1806564, name: "BlackWire Lifts", slug: "blackwire-lifts", emoji: "🛗", group: "Building & Bases", channel: "1563260280467759154", banner: "mod-lifts", announceFirst: true },
  { project: 1806548, name: "BlackWire Paint Roller", slug: "blackwire-paint-roller", emoji: "🖌️", group: "Building & Bases", channel: "1570197797385273528", banner: "mod-paint-roller", announceFirst: true },
  { project: 1806551, name: "BlackWire Spawn Manager", slug: "blackwire-spawn-manager", emoji: "🦖", group: "Creatures & NPCs", channel: "1559267091255787573", banner: "mod-spawn-manager", announceFirst: true },
  { project: 1806561, name: "BlackWire Squad HUD", slug: "blackwire-squad-hud", emoji: "🩺", group: "Gear & HUD", channel: "1567670083453460481", banner: "mod-squad-hud", announceFirst: true },
  // 6 Dec 2026: these eight were published after 15 Nov but never added here, so their updates were never posted.
  // No announceFirst: on first look their current versions are just remembered (no flood of old posts);
  // every update after that posts as normal.
  { project: 1816176, name: "BlackWire Structures", slug: "blackwire-structures", emoji: "🏗️", group: "Building & Bases", channel: "1559267099220647956", banner: "mod-structures" },
  { project: 1816194, name: "BlackWire Hunt", slug: "blackwire-hunt", emoji: "🎯", group: "Creatures & NPCs", channel: "1559267093600534694", banner: "mod-hunt" },
  { project: 1816187, name: "BlackWire Tame Jobs", slug: "blackwire-tame-jobs", emoji: "🐾", group: "Creatures & NPCs", channel: "1560752453937528883", banner: "mod-tame-jobs" },
  { project: 1816189, name: "BlackWire Template Hammer", slug: "blackwire-template-hammer", emoji: "🔨", group: "Building & Bases", channel: "1561582985503969312", banner: "mod-template-hammer" },
  { project: 1816219, name: "BlackWire Survival Pack", slug: "blackwire-survival-pack", emoji: "🎒", group: "Gear & HUD", channel: "1567670050620571768", banner: "mod-survival-pack" },
  { project: 1816222, name: "BlackWire Transfers", slug: "blackwire-transfers", emoji: "📦", group: "Server & Admin", channel: "1567670026859708456", banner: "mod-transfers" },
  { project: 1816245, name: "BlackWire NPC Tribes", slug: "blackwire-npc-tribes", emoji: "🏰", group: "Creatures & NPCs", channel: "1559641830721720361", banner: "mod-npc-tribes" },
  { project: 1816248, name: "BlackWire Potions", slug: "blackwire-potions", emoji: "⚗️", group: "Gear & HUD", channel: "1566487464724668576", banner: "mod-potions" },
  // 17 Dec 2026: new CurseForge projects (first upload, manual release) - post their first release when it goes public.
  { project: 1882907, name: "BlackWire Events", slug: "blackwire-events", emoji: "☄️", group: "Events & PvP", channel: "1559641846634774631", banner: "mod-events", announceFirst: true },
  { project: 1882923, name: "BlackWire Forgotten Tames", slug: "blackwire-forgotten-tames", emoji: "🦕", group: "Creatures & NPCs", channel: null, banner: "mod-forgotten-tames", announceFirst: true },
  // 24 Dec 2026: Spark was published but never added here, so its updates were never posted. No announceFirst:
  // on first look its current version is just remembered; every update after that posts as normal.
  { project: 1834183, name: "BlackWire Spark", slug: "blackwire-spark", emoji: "⚡", group: "Events & PvP", channel: "1585411764672139424", banner: "mod-spark" },
  // 27 Dec 2026: new CurseForge projects, published 27 Dec - post their first release.
  { project: 1906023, name: "BlackWire Essentials", slug: "blackwire-essentials", emoji: "🧰", group: "Server & Admin", channel: "1586422194450464808", banner: "mod-essentials", announceFirst: true },
  { project: 1906036, name: "BlackWire Drakelings", slug: "blackwire-drakelings", emoji: "🐉", group: "Creatures & NPCs", channel: "1586422246761570435", banner: "mod-drakelings", announceFirst: true },
];

async function cf(path) {
  const res = await fetch(`${CF}${path}`, { headers: { "User-Agent": UA, Accept: "application/json" } });
  if (!res.ok) throw new Error(`CurseForge ${res.status} for ${path}`);
  return res.json();
}

/** "blackwire-shoptrade-windows-2.zip" / "blackwire shoptrade-windows 1.zip" -> 2 / 1 */
export function versionOf(fileName) {
  const m = String(fileName || "").match(/[-\s](\d+)\.zip$/i);
  return m ? Number(m[1]) : null;
}

function decode(s) {
  return s
    .replace(/&#x27;|&#39;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&gt;/g, ">")
    .replace(/&lt;/g, "<")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&");
}

const SECTION_NAMES = {
  NEW: "🆕 New", ADDED: "🆕 New", ADD: "🆕 New",
  IMPROVED: "⬆️ Improved", CHANGED: "⬆️ Improved", CHANGES: "⬆️ Improved", UPDATED: "⬆️ Improved",
  FIXED: "🛠️ Fixed", FIXES: "🛠️ Fixed", BUGFIXES: "🛠️ Fixed",
  REMOVED: "🗑️ Removed",
};

/**
 * CurseForge changelog HTML -> { headline, sections: [{title, items}] }.
 * Understands "NEW / IMPROVED / FIXED" headings, and loose "- Fixed: ..."
 * lines in a flat list.
 */
export function parseChangelog(html) {
  const text = decode(
    String(html || "")
      .replace(/<br\s*\/?>/gi, "\n")
      .replace(/<\/(p|div|li|h\d)>/gi, "\n")
      .replace(/<li[^>]*>/gi, "\n- ")
      .replace(/<[^>]+>/g, ""),
  );
  const lines = text.split("\n").map((l) => l.trim()).filter(Boolean);

  let headline = null;
  const sections = [];
  let current = null;
  const section = (title) => {
    let s = sections.find((x) => x.title === title);
    if (!s) sections.push((s = { title, items: [] }));
    return s;
  };

  for (const line of lines) {
    const head = line.replace(/[:\s]+$/, "").toUpperCase().replace(/\s+/g, "");
    if (SECTION_NAMES[head]) {
      current = section(SECTION_NAMES[head]);
      continue;
    }
    if (/^[-•*]\s*/.test(line)) {
      let item = line.replace(/^[-•*]\s*/, "");
      let target = current;
      const fixed = item.match(/^fix(ed)?\s*:\s*/i);
      if (fixed && (!current || current.title !== "🛠️ Fixed")) {
        item = item.slice(fixed[0].length);
        item = item.charAt(0).toUpperCase() + item.slice(1);
        target = section("🛠️ Fixed");
      }
      (target || section("🆕 What's new")).items.push(item);
      continue;
    }
    if (!headline && !sections.length) headline = line;
    else (current || section("🆕 What's new")).items.push(line);
  }
  // Keep "What's new" first, "Fixed" last.
  const order = ["🆕 What's new", "🆕 New", "⬆️ Improved", "🗑️ Removed", "🛠️ Fixed"];
  sections.sort((a, b) => order.indexOf(a.title) - order.indexOf(b.title));
  return { headline, sections };
}

/** Embed description, kept under Discord's limit with a "more" line. */
export function renderNotes(parsed, moreUrl, maxLen = 3600) {
  const out = [];
  if (parsed.headline) out.push(`**${parsed.headline}**`);
  let used = out.join("\n").length;
  let dropped = 0;
  for (const s of parsed.sections) {
    if (!s.items.length) continue;
    const head = `\n**${s.title}**`;
    if (used + head.length > maxLen) { dropped += s.items.length; continue; }
    out.push(head);
    used += head.length;
    for (const item of s.items) {
      const line = `• ${item}`;
      if (used + line.length + 1 > maxLen) { dropped += 1; continue; }
      out.push(line);
      used += line.length + 1;
    }
  }
  if (dropped) out.push(`\n…and ${dropped} more on [CurseForge](${moreUrl}).`);
  return out.join("\n").trim();
}

async function discord(env, path, body) {
  const res = await fetch(`https://discord.com/api/v10${path}`, {
    method: "POST",
    headers: { Authorization: `Bot ${env.MODBOT_TOKEN}`, "Content-Type": "application/json", "User-Agent": "BlackWireModWatch (https://blackwiregaming.com, 1.0)" },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`Discord ${res.status}: ${text.slice(0, 200)}`);
  return text ? JSON.parse(text) : null;
}

export function buildPost(mod, release, notesHtml, { firstRelease = false } = {}) {
  // /projects/<id> redirects to the mod's page, so it works before we know the slug.
  const url = mod.slug ? `${CF}/ark-survival-ascended/mods/${mod.slug}` : `${CF}/projects/${mod.project}`;
  const parsed = parseChangelog(notesHtml);
  let description = renderNotes(parsed, url);
  if (!description) description = firstRelease ? "First release is out now!" : "A new version is out now.";
  description += `\n\n💬 Talk about it in <#1564320260449108059>`;
  const roles = [ROLES[mod.group], ROLES.every].filter(Boolean);
  return {
    content: `${roles.map((r) => `<@&${r}>`).join(" ")}`,
    allowed_mentions: { roles },
    embeds: [{
      title: `${mod.emoji} ${mod.name} ${firstRelease ? "is out" : "updated"}${release.version != null ? ` — Version ${release.version}` : ""}`,
      url,
      description,
      color: 0xd61f26,
      image: mod.banner ? { url: `https://blackwiregaming.com/assets/discord/mods/${mod.banner}.jpg?v=1` } : undefined,
      footer: { text: "Download or update on CurseForge • PC, Xbox & PlayStation" },
      timestamp: release.date,
    }],
  };
}

// 28 Dec 2026: #announcements on the BlackWire Mods Discord, and the role its posts ping.
const ANNOUNCE_ID = "1559267081588052130";
const ANNOUNCE_ROLE = "1559267065028677749";
const MODS_GUILD = "1557923199910547456";

export function buildNewModAnnouncement(mod, updatePostId) {
  const lines = [
    `<@&${ANNOUNCE_ROLE}>`,
    `\u{1F195} **New mod: ${mod.emoji} ${mod.name}** is out now on CurseForge. Free for PC, Xbox and PlayStation.`,
    "",
    `\u{1F4DD} What's in it: https://discord.com/channels/${MODS_GUILD}/${CHANNEL_ID}/${updatePostId}`,
  ];
  if (mod.channel) lines.push(`\u{1F4F8} Pictures and server settings: <#${mod.channel}>`);
  lines.push(`\u{1F4AC} Tell us what you think in <#1564320260449108059>`);
  return { content: lines.join("\n"), allowed_mentions: { roles: [ANNOUNCE_ROLE] } };
}

/** Approved files grouped into releases (one per version), newest first. */
async function releasesFor(mod) {
  const json = await cf(`/api/v1/mods/${mod.project}/files?pageIndex=0&pageSize=20&sort=dateCreated&sortDescending=true`);
  const groups = new Map();
  for (const f of json.data || []) {
    if (f.status !== 4) continue; // only approved files
    const version = versionOf(f.fileName);
    const key = version != null ? `v${version}` : `f${f.id}`;
    const g = groups.get(key) || { key, version, ids: [], date: f.dateCreated, clientFile: null };
    g.ids.push(f.id);
    if (!/server/i.test(f.fileName)) g.clientFile = f.id;
    if (f.dateCreated > g.date) g.date = f.dateCreated;
    groups.set(key, g);
  }
  return [...groups.values()].sort((a, b) => Math.max(...b.ids) - Math.max(...a.ids));
}

/**
 * Cron entry. Returns a short log line. `force` (array of project IDs)
 * posts the newest release of those mods even if it was already seen.
 */
export async function checkModUpdates(env, { force = [] } = {}) {
  if (!env.MODBOT_TOKEN || !env.STORE) return "modwatch: not configured";
  const state = (await env.STORE.get(STATE_KEY, "json")) || {};
  let changed = false;
  const log = [];

  for (const mod of WATCHED) {
    try {
      const releases = await releasesFor(mod);
      if (!releases.length) continue;
      const seen = state[mod.project];
      const forced = force.includes(mod.project);

      if (!seen && !forced && !mod.announceFirst) {
        // First look at this mod: remember what's there, post nothing.
        state[mod.project] = { keys: releases.map((r) => r.key).slice(0, 30) };
        changed = true;
        log.push(`${mod.name}: remembered ${releases.length} release(s)`);
        continue;
      }

      const known = new Set(seen ? seen.keys : []);
      const fresh = forced ? [releases[0]] : releases.filter((r) => !known.has(r.key));
      if (!fresh.length) continue;

      const release = fresh[0]; // newest; older unseen ones are folded into it
      const fileId = release.clientFile || release.ids[0];
      let notes = "";
      try {
        notes = (await cf(`/api/v1/mods/${mod.project}/files/${fileId}/change-log`)).changelogBody || "";
      } catch (err) {
        log.push(`${mod.name}: notes unavailable (${err.message})`);
      }
      const firstRelease = releases.length === 1;
      const msg = await discord(env, `/channels/${CHANNEL_ID}/messages`, buildPost(mod, release, notes, { firstRelease }));
      try {
        await discord(env, `/channels/${CHANNEL_ID}/messages/${msg.id}/crosspost`);
      } catch (err) {
        log.push(`${mod.name}: posted but not published (${err.message})`);
      }
      // 28 Dec 2026: a brand-new mod also gets a short post in #announcements.
      if (firstRelease) {
        try {
          await discord(env, `/channels/${ANNOUNCE_ID}/messages`, buildNewModAnnouncement(mod, msg.id));
        } catch (err) {
          log.push(`${mod.name}: announcement not posted (${err.message})`);
        }
      }

      const keys = new Set([...(seen ? seen.keys : []), ...releases.map((r) => r.key)]);
      state[mod.project] = { keys: [...keys].slice(-30), lastPosted: release.key, lastPostedAt: new Date().toISOString() };
      changed = true;
      log.push(`${mod.name}: posted ${release.key}`);
    } catch (err) {
      log.push(`${mod.name}: ${err.message}`);
    }
  }

  // Only write when something changed (KV free tier: 1,000 writes/day).
  if (changed) await env.STORE.put(STATE_KEY, JSON.stringify(state));
  return `modwatch: ${log.join("; ") || "nothing new"}`;
}
