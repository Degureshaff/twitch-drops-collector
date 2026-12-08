const CLIENT_ID = process.env.TWITCH_CLIENT_ID;
const CLIENT_SECRET = process.env.TWITCH_CLIENT_SECRET;

let cachedToken = null;
let tokenExpiresAt = 0;

function isConfigured() {
  return Boolean(CLIENT_ID && CLIENT_SECRET);
}

async function getAppToken() {
  if (!isConfigured()) {
    throw new Error("Render environment is missing TWITCH_CLIENT_ID or TWITCH_CLIENT_SECRET");
  }
  if (cachedToken && Date.now() < tokenExpiresAt - 60000) return cachedToken;

  const body = new URLSearchParams({
    client_id: CLIENT_ID,
    client_secret: CLIENT_SECRET,
    grant_type: "client_credentials"
  });
  const response = await fetch("https://id.twitch.tv/oauth2/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || !data.access_token) {
    throw new Error("Twitch app authentication failed: " + (data.message || response.status));
  }

  cachedToken = data.access_token;
  tokenExpiresAt = Date.now() + Number(data.expires_in || 0) * 1000;
  return cachedToken;
}

async function helix(path) {
  let token = await getAppToken();
  let response = await fetch("https://api.twitch.tv/helix" + path, {
    headers: {
      "Client-Id": CLIENT_ID,
      Authorization: "Bearer " + token
    }
  });

  if (response.status === 401) {
    cachedToken = null;
    token = await getAppToken();
    response = await fetch("https://api.twitch.tv/helix" + path, {
      headers: {
        "Client-Id": CLIENT_ID,
        Authorization: "Bearer " + token
      }
    });
  }

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error("Twitch Helix returned " + response.status + ": " + (data.message || response.statusText));
  }
  return data;
}

function normalize(value) {
  return (value || "").toLocaleLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
}

async function resolveCategory(query) {
  const params = new URLSearchParams({ query, first: "10" });
  const result = await helix("/search/categories?" + params.toString());
  const categories = Array.isArray(result.data) ? result.data : [];
  const wanted = normalize(query);

  const ranked = categories.map(category => {
    const actual = normalize(category.name);
    let score = 0;
    if (actual === wanted) score = 100;
    else if (actual.startsWith(wanted) || wanted.startsWith(actual)) score = 75;
    else if (actual.includes(wanted) || wanted.includes(actual)) score = 60;
    return { category, score };
  }).sort((a, b) => b.score - a.score);

  if (!ranked.length || ranked[0].score < 55) {
    throw new Error("Twitch category was not matched confidently. Enter the exact game/category name.");
  }
  return ranked[0].category;
}

async function getLiveStreams(gameId, excludedLogins = []) {
  const excluded = new Set(excludedLogins.map(value => String(value).toLowerCase()));
  let cursor = "";
  const found = [];

  for (let page = 0; page < 5; page++) {
    const params = new URLSearchParams({ game_id: String(gameId), first: "100", type: "live" });
    if (cursor) params.set("after", cursor);
    const result = await helix("/streams?" + params.toString());
    const streams = Array.isArray(result.data) ? result.data : [];

    for (const stream of streams) {
      const tags = Array.isArray(stream.tags) ? stream.tags : [];
      const dropsTagged = tags.some(tag => normalize(tag).replace(/\s/g, "") === "dropsenabled");
      const login = (stream.user_login || "").toLowerCase();
      if (stream.type === "live" && dropsTagged && login && !excluded.has(login)) {
        found.push({
          id: stream.id,
          userId: stream.user_id,
          login: stream.user_login,
          name: stream.user_name,
          gameId: stream.game_id,
          gameName: stream.game_name,
          title: stream.title,
          language: stream.language,
          viewers: stream.viewer_count,
          startedAt: stream.started_at,
          url: "https://www.twitch.tv/" + stream.user_login,
          tags
        });
      }
    }

    if (found.length || !result.pagination?.cursor) break;
    cursor = result.pagination.cursor;
  }

  found.sort((a, b) => (b.viewers || 0) - (a.viewers || 0));
  return found;
}

async function getLiveStream(login) {
  const params = new URLSearchParams({ user_login: login, type: "live", first: "1" });
  const result = await helix("/streams?" + params.toString());
  const stream = (result.data || [])[0];
  return stream || null;
}

module.exports = { isConfigured, resolveCategory, getLiveStreams, getLiveStream };
