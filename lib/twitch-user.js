const store = require("./store");
const vault = require("./token-vault");

const CLIENT_ID = process.env.TWITCH_CLIENT_ID;
const GQL_URL = "https://gql.twitch.tv/gql";
const USER_AGENT = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36";
const CAMPAIGN_HASHES = [
  "c16bb890cc8ce7647a96ee69cd313d423a378a3dedadf630a1017cde18975feb",
  "5a4da2ab3d5b47c9f9ce864e727b2cb346af1e3ea8b897fe8f704a97ff017619",
  "d9cae7761dafab85908c85e6683cb4201b449e66ac3bb5e894f15ff12aeafaa7"
];
const INVENTORY_HASHES = [
  "8337eb8541b314040b0edde0c09c5c7a2783ba1960aa9edfbf3bac16d0fec404",
  "09acb7d3d7e605a92bdfdcc465f6aa481b71c234d8686a9ba38ea5ed51507592"
];

let pendingDevice = null;
let lastSyncPromise = null;
let refreshPromise = null;
const SYNC_INTERVAL_MS = Math.max(5 * 60 * 1000, Number(process.env.DROPS_SYNC_INTERVAL_MS || 15 * 60 * 1000));

function configured() {
  return Boolean(CLIENT_ID && process.env.TDA_TOKEN_ENCRYPTION_KEY);
}

async function fetchJson(url, options = {}) {
  const response = await fetch(url, options);
  const data = await response.json().catch(() => ({}));
  return { response, data };
}

async function startDeviceAuth() {
  if (!CLIENT_ID) throw new Error("Set TWITCH_CLIENT_ID in Render environment variables");
  if (!process.env.TDA_TOKEN_ENCRYPTION_KEY) throw new Error("Set TDA_TOKEN_ENCRYPTION_KEY in Render first");
  const body = new URLSearchParams({ client_id: CLIENT_ID, scopes: "" });
  const { response, data } = await fetchJson("https://id.twitch.tv/oauth2/device", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body
  });
  if (!response.ok || !data.device_code || !data.user_code) {
    throw new Error(data.message || "Twitch Device Authorization could not be started");
  }
  pendingDevice = {
    deviceCode: data.device_code,
    interval: Math.max(5, Number(data.interval || 5)),
    expiresAt: Date.now() + Number(data.expires_in || 600) * 1000,
    nextPollAt: 0
  };
  return {
    userCode: data.user_code,
    verificationUri: data.verification_uri || "https://www.twitch.tv/activate",
    expiresIn: Number(data.expires_in || 600),
    interval: pendingDevice.interval
  };
}

async function validateAndSave(tokens) {
  const validation = await fetch("https://id.twitch.tv/oauth2/validate", {
    headers: { Authorization: "OAuth " + tokens.access_token }
  });
  const validationData = await validation.json().catch(() => ({}));
  if (!validation.ok) throw new Error("Twitch did not validate the user access token");
  if (validationData.client_id && validationData.client_id !== CLIENT_ID) {
    throw new Error("Twitch token Client ID does not match TWITCH_CLIENT_ID on Render");
  }

  const profile = await fetchJson("https://api.twitch.tv/helix/users", {
    headers: {
      "Client-Id": CLIENT_ID,
      Authorization: "Bearer " + tokens.access_token
    }
  });
  const user = profile.data?.data?.[0];
  if (!profile.response.ok || !user) throw new Error(profile.data?.message || "Could not read Twitch profile");

  const saved = {
    access_token: tokens.access_token,
    refresh_token: tokens.refresh_token || null,
    expires_at: Date.now() + Number(tokens.expires_in || 0) * 1000,
    scope: Array.isArray(tokens.scope) ? tokens.scope : []
  };
  await store.setMeta("twitchUserAuthEncrypted", vault.encryptJson(saved));
  await store.setMeta("twitchLinkedAccount", {
    id: user.id,
    login: user.login,
    displayName: user.display_name,
    profileImageUrl: user.profile_image_url || null,
    connectedAt: new Date().toISOString()
  });
  return user;
}

async function pollDeviceAuth() {
  if (!pendingDevice) return { status: "no-pending-auth" };
  if (Date.now() > pendingDevice.expiresAt) {
    pendingDevice = null;
    return { status: "expired" };
  }
  if (Date.now() < pendingDevice.nextPollAt) {
    return { status: "pending", retryAfterMs: pendingDevice.nextPollAt - Date.now() };
  }

  pendingDevice.nextPollAt = Date.now() + pendingDevice.interval * 1000;
  const body = new URLSearchParams({
    client_id: CLIENT_ID,
    device_code: pendingDevice.deviceCode,
    grant_type: "urn:ietf:params:oauth:grant-type:device_code"
  });
  const { response, data } = await fetchJson("https://id.twitch.tv/oauth2/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body
  });

  if (!response.ok) {
    const reason = data.message || data.error || "";
    if (reason === "authorization_pending") return { status: "pending" };
    if (reason === "slow_down") {
      pendingDevice.interval += 5;
      pendingDevice.nextPollAt = Date.now() + pendingDevice.interval * 1000;
      return { status: "pending" };
    }
    if (reason === "expired_token") {
      pendingDevice = null;
      return { status: "expired" };
    }
    if (reason === "access_denied") {
      pendingDevice = null;
      return { status: "denied" };
    }
    throw new Error(data.message || "Twitch device authorization failed");
  }

  const user = await validateAndSave(data);
  pendingDevice = null;
  return { status: "connected", account: { id: user.id, login: user.login, displayName: user.display_name } };
}

async function disconnect() {
  await store.setMeta("twitchUserAuthEncrypted", null);
  await store.setMeta("twitchLinkedAccount", null);
  await store.setMeta("twitchDropsSnapshot", null);
  await store.setMeta("twitchDropsSyncError", null);
}

async function getStoredTokens() {
  const encrypted = await store.getMeta("twitchUserAuthEncrypted");
  if (!encrypted) return null;
  return vault.decryptJson(encrypted);
}

async function getUserAccessToken(forceRefresh = false) {
  if (refreshPromise) return refreshPromise;
  const tokens = await getStoredTokens();
  if (!tokens?.access_token) throw new Error("Link a Twitch account to the Render server first");
  if (!forceRefresh && tokens.expires_at > Date.now() + 60000) return tokens.access_token;
  if (!tokens.refresh_token) throw new Error("Twitch session expired. Reconnect the account in the manager.");

  refreshPromise = (async () => {
    const body = new URLSearchParams({
      client_id: CLIENT_ID,
      grant_type: "refresh_token",
      refresh_token: tokens.refresh_token
    });
    const { response, data } = await fetchJson("https://id.twitch.tv/oauth2/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body
    });
    if (!response.ok || !data.access_token) {
      throw new Error("Could not refresh Twitch user session; reconnect the account");
    }

    const next = {
      access_token: data.access_token,
      refresh_token: data.refresh_token || tokens.refresh_token,
      expires_at: Date.now() + Number(data.expires_in || 0) * 1000,
      scope: Array.isArray(data.scope) ? data.scope : tokens.scope || []
    };
    await store.setMeta("twitchUserAuthEncrypted", vault.encryptJson(next));
    return next.access_token;
  })();

  try {
    return await refreshPromise;
  } finally {
    refreshPromise = null;
  }
}

function unwrapGraphql(payload) {
  const item = Array.isArray(payload) ? payload[0] : payload;
  if (item?.errors?.length) {
    const joined = item.errors.map(error => error.message || "GraphQL error").join("; ");
    const error = new Error(joined);
    error.persistedQueryMissing = /PersistedQueryNotFound|PersistedQueryNotSupported/i.test(joined);
    throw error;
  }
  if (!item?.data?.currentUser) throw new Error("Twitch GraphQL did not return currentUser. The linked session may have expired.");
  return item.data.currentUser;
}

async function queryPersisted(operationName, hashes, variables, referer) {
  let accessToken = await getUserAccessToken();
  let lastError = null;

  for (const hash of hashes) {
    const requestBody = {
      operationName,
      variables,
      extensions: { persistedQuery: { version: 1, sha256Hash: hash } }
    };
    const headers = {
      "Content-Type": "application/json",
      "Client-Id": CLIENT_ID,
      Authorization: "OAuth " + accessToken,
      Origin: "https://www.twitch.tv",
      Referer: "https://www.twitch.tv/" + referer,
      "User-Agent": USER_AGENT
    };

    let response = await fetch(GQL_URL, {
      method: "POST",
      headers,
      body: JSON.stringify(requestBody)
    });
    if (response.status === 401) {
      accessToken = await getUserAccessToken(true);
      headers.Authorization = "OAuth " + accessToken;
      response = await fetch(GQL_URL, {
        method: "POST",
        headers,
        body: JSON.stringify(requestBody)
      });
    }

    const payload = await response.json().catch(() => ({}));
    if (!response.ok) {
      lastError = new Error("Twitch GraphQL HTTP " + response.status + ": " + (payload.message || response.statusText));
      if (response.status === 401) throw new Error("Twitch rejected the linked account. Reconnect it in the manager.");
      continue;
    }
    try {
      return unwrapGraphql(payload);
    } catch (error) {
      lastError = error;
      if (!error.persistedQueryMissing) throw error;
    }
  }
  throw lastError || new Error("No supported Twitch persisted query was accepted");
}

async function queryCampaignDetailsBatch(campaigns, login) {
  const hash = "039277bf98f3130929262cc7c6efd9c141ca3749cb6dca442fc8ead9a53f77c1";
  const results = new Map();
  const chunks = [];
  for (let index = 0; index < campaigns.length; index += 10) {
    chunks.push(campaigns.slice(index, index + 10));
  }

  for (const chunk of chunks) {
    const operations = chunk.map(campaign => ({
      operationName: "DropCampaignDetails",
      variables: { channelLogin: login, dropID: campaign.id },
      extensions: { persistedQuery: { version: 1, sha256Hash: hash } }
    }));

    let accessToken = await getUserAccessToken();
    const headers = {
      "Content-Type": "application/json",
      "Client-Id": CLIENT_ID,
      Authorization: "OAuth " + accessToken,
      Origin: "https://www.twitch.tv",
      Referer: "https://www.twitch.tv/drops/campaigns",
      "User-Agent": USER_AGENT
    };

    let response = await fetch(GQL_URL, {
      method: "POST",
      headers,
      body: JSON.stringify(operations)
    });
    if (response.status === 401) {
      accessToken = await getUserAccessToken(true);
      headers.Authorization = "OAuth " + accessToken;
      response = await fetch(GQL_URL, {
        method: "POST",
        headers,
        body: JSON.stringify(operations)
      });
    }

    const payload = await response.json().catch(() => []);
    if (!response.ok) throw new Error("DropCampaignDetails returned HTTP " + response.status);
    const items = Array.isArray(payload) ? payload : [payload];
    for (let index = 0; index < chunk.length; index++) {
      const details = items[index]?.data?.user?.dropCampaign;
      if (details) results.set(String(chunk[index].id), details);
    }
  }
  return results;
}

function numberOrNull(value) {
  if (value === null || value === undefined || value === "") return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function expandDrop(drop, progressDrop, kind) {
  const self = progressDrop?.self || drop.self || {};
  const required = numberOrNull(drop.requiredMinutesWatched ?? progressDrop?.requiredMinutesWatched);
  const current = numberOrNull(self.currentMinutesWatched ?? self.currentMinutes ?? self.minutesWatched);
  const edges = Array.isArray(drop.benefitEdges) ? drop.benefitEdges : [];
  const benefits = edges.map(edge => edge?.benefit).filter(Boolean);
  const entries = benefits.length ? benefits : [null];

  return entries.map((benefit, index) => ({
    id: String(drop.id || "drop") + ":" + String(benefit?.id || index),
    dropId: drop.id || null,
    benefitId: benefit?.id || null,
    name: benefit?.name || drop.name || "Twitch Drop",
    kind,
    imageUrl: benefit?.imageAssetURL || benefit?.imageURL || null,
    requiredMinutes: required,
    currentMinutes: current,
    remainingMinutes: required !== null && current !== null ? Math.max(0, required - current) : null,
    claimable: Boolean(self.isClaimable ?? self.canClaim ?? self.claimable ?? false),
    claimed: Boolean(self.isClaimed ?? self.claimed ?? false),
    dropInstanceId: self.dropInstanceID || self.dropInstanceId || null,
    startAt: drop.startAt || null,
    endAt: drop.endAt || null,
    entitlementLimit: edges[index]?.entitlementLimit ?? null
  }));
}

function normalizeCampaign(campaign, inventoryCampaign) {
  const progressCampaign = inventoryCampaign || null;
  const progressDrops = new Map(
    (progressCampaign?.timeBasedDrops || []).map(drop => [String(drop.id), drop])
  );

  const timeDrops = Array.isArray(campaign.timeBasedDrops)
    ? campaign.timeBasedDrops
    : (progressCampaign?.timeBasedDrops || []);
  const eventDrops = Array.isArray(campaign.eventBasedDrops) ? campaign.eventBasedDrops : [];
  const manualDrops = Array.isArray(campaign.manualTriggerBasedDrops) ? campaign.manualTriggerBasedDrops : [];

  const rewards = [
    ...timeDrops.flatMap(drop => expandDrop(drop, progressDrops.get(String(drop.id)) || drop, "TIME_BASED")),
    ...eventDrops.flatMap(drop => expandDrop(drop, drop, "EVENT_BASED")),
    ...manualDrops.flatMap(drop => expandDrop(drop, drop, "MANUAL"))
  ];

  const linkStatus = campaign.self?.isAccountConnected;
  return {
    id: campaign.id,
    name: campaign.name || "Twitch Drops campaign",
    description: campaign.description || "",
    status: campaign.status || "UNKNOWN",
    startAt: campaign.startAt || null,
    endAt: campaign.endAt || null,
    imageUrl: campaign.imageURL || campaign.game?.boxArtURL || null,
    detailsUrl: campaign.detailsURL || null,
    game: {
      id: campaign.game?.id || null,
      name: campaign.game?.name || campaign.game?.displayName || "Unknown game",
      imageUrl: campaign.game?.boxArtURL || null
    },
    accountLinkUrl: campaign.accountLinkURL || null,
    eligible: typeof linkStatus === "boolean" ? linkStatus : null,
    inProgress: Boolean(progressCampaign),
    rewards
  };
}

async function fetchDropsSnapshot() {
  const [dashboardUser, inventoryUser, account] = await Promise.all([
    queryPersisted("ViewerDropsDashboard", CAMPAIGN_HASHES, { fetchRewardCampaigns: false }, "drops/campaigns"),
    queryPersisted("Inventory", INVENTORY_HASHES, { fetchRewardCampaigns: false }, "drops/inventory"),
    store.getMeta("twitchLinkedAccount")
  ]);

  const campaigns = Array.isArray(dashboardUser.dropCampaigns) ? dashboardUser.dropCampaigns : [];
  const inventory = inventoryUser.inventory || {};
  const progressCampaigns = Array.isArray(inventory.dropCampaignsInProgress) ? inventory.dropCampaignsInProgress : [];
  const progressMap = new Map(progressCampaigns.map(item => [String(item.id), item]));

  let detailsMap = new Map();
  let detailsError = null;
  try {
    const detailCandidates = campaigns.filter(campaign => ["ACTIVE", "UPCOMING", "TEST"].includes(String(campaign.status || "").toUpperCase()));
    detailsMap = await queryCampaignDetailsBatch(detailCandidates, account.login);
  } catch (error) {
    detailsError = error.message;
  }

  const normalized = campaigns.map(campaign =>
    normalizeCampaign(detailsMap.get(String(campaign.id)) || campaign, progressMap.get(String(campaign.id)))
  );
  const known = new Set(normalized.map(item => String(item.id)));

  for (const campaign of progressCampaigns) {
    if (!known.has(String(campaign.id))) normalized.push(normalizeCampaign(campaign, campaign));
  }

  const snapshot = {
    syncedAt: new Date().toISOString(),
    account: account ? { login: account.login, displayName: account.displayName } : null,
    campaignCount: normalized.length,
    inProgressCount: normalized.filter(item => item.inProgress).length,
    campaignDetailsError: detailsError,
    campaigns: normalized
  };
  await store.setMeta("twitchDropsSnapshot", snapshot);
  await store.setMeta("twitchDropsSyncError", null);
  return snapshot;
}

async function syncDrops(force = false) {
  if (lastSyncPromise) return lastSyncPromise;
  lastSyncPromise = (async () => {
    const account = await store.getMeta("twitchLinkedAccount");
    if (!account) throw new Error("Link your Twitch account to the Render server first");
    const previous = await store.getMeta("twitchDropsSnapshot");
    const lastSynced = previous?.syncedAt ? Date.parse(previous.syncedAt) : 0;
    if (!force && lastSynced && Date.now() - lastSynced < SYNC_INTERVAL_MS) return previous;

    try {
      return await fetchDropsSnapshot();
    } catch (error) {
      await store.setMeta("twitchDropsSyncError", { at: new Date().toISOString(), message: error.message });
      throw error;
    }
  })();
  try {
    return await lastSyncPromise;
  } finally {
    lastSyncPromise = null;
  }
}

async function syncDropsIfDue() {
  const account = await store.getMeta("twitchLinkedAccount");
  if (!account) return null;
  const previous = await store.getMeta("twitchDropsSnapshot");
  const lastSynced = previous?.syncedAt ? Date.parse(previous.syncedAt) : 0;
  if (lastSynced && Date.now() - lastSynced < SYNC_INTERVAL_MS) return previous;
  return syncDrops(true);
}

async function accountStatus() {
  const [account, error] = await Promise.all([
    store.getMeta("twitchLinkedAccount"),
    store.getMeta("twitchDropsSyncError")
  ]);
  return {
    connected: Boolean(account),
    account: account ? { login: account.login, displayName: account.displayName, connectedAt: account.connectedAt } : null,
    syncError: error || null
  };
}

async function dropsStatus() {
  const [snapshot, error, account] = await Promise.all([
    store.getMeta("twitchDropsSnapshot"),
    store.getMeta("twitchDropsSyncError"),
    accountStatus()
  ]);
  return { ...account, snapshot: snapshot || null, syncError: error || null };
}

module.exports = {
  configured, startDeviceAuth, pollDeviceAuth, disconnect,
  accountStatus, dropsStatus, syncDrops, syncDropsIfDue, SYNC_INTERVAL_MS
};
