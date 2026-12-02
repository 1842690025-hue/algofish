import { communityApiUrl } from './community-api.js';

const endpoint = '/api/visitor-fish';
const counts = new Map();
const listeners = new Set();
const registered = new Set();
const pendingRounds = new Map();
let pendingRead;

function updateCounts(payload) {
  let changed = false;
  for (const [shoal, count] of Object.entries(payload?.counts ?? {})) {
    if (!Number.isSafeInteger(count) || count <= (counts.get(shoal) ?? 0)) continue;
    counts.set(shoal, count);
    changed = true;
  }
  return changed;
}

function notify() {
  for (const listener of listeners) listener(counts);
}

async function send(options) {
  const response = await fetch(communityApiUrl(endpoint), { cache: 'no-store', credentials: 'omit', ...options });
  if (!response.ok) return null;
  return response.json();
}

export function registerVisitorFish(player) {
  const round = player?.opinionRound;
  if (!round || registered.has(round.id)) return Promise.resolve();
  if (!pendingRounds.has(round.id)) {
    const pending = send({
      method: 'PUT', keepalive: true,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        topicId: player.topicId, lane: player.lane, roundId: round.id, roundSecret: round.secret,
      }),
    }).then(payload => {
      if (!payload) return;
      registered.add(round.id);
      updateCounts(payload);
      notify();
    }).catch(() => {}).finally(() => pendingRounds.delete(round.id));
    pendingRounds.set(round.id, pending);
  }
  return pendingRounds.get(round.id);
}

export function hasRegisteredVisitorFish(player) {
  return registered.has(player?.opinionRound?.id);
}

export function refreshVisitorFish() {
  if (!pendingRead) {
    pendingRead = send().then(payload => {
      if (updateCounts(payload)) notify();
    }).catch(() => {}).finally(() => { pendingRead = undefined; });
  }
  return pendingRead;
}

export function onVisitorFishCounts(listener) {
  listeners.add(listener);
  listener(counts);
}
