import { randomUUID } from "crypto";

const MAX_REPLAY_BUFFER = 200;
const replayBuffer = [];
const subscribers = new Map(); // userAddress -> Set<(event) => void>

export const ALLOWED_STREAM_EVENT_TYPES = new Set([
  "purchase_confirmed",
  "refund_processed",
  "review_received",
  "revision_published",
]);

/**
 * Publishes a user-scoped notification event to active SSE subscribers
 * (and optional Redis pub/sub channel when configured).
 */
export async function publishUserStreamEvent({ userAddress, type, payload = {}, id }) {
  if (!userAddress || !ALLOWED_STREAM_EVENT_TYPES.has(type)) {
    return null;
  }

  const event = {
    id: id || `${Date.now()}-${randomUUID().slice(0, 8)}`,
    userAddress: String(userAddress).toLowerCase(),
    type,
    payload,
    createdAt: new Date().toISOString(),
  };

  replayBuffer.push(event);
  if (replayBuffer.length > MAX_REPLAY_BUFFER) {
    replayBuffer.shift();
  }

  const userSubs = subscribers.get(event.userAddress);
  if (userSubs) {
    for (const listener of userSubs) {
      try {
        listener(event);
      } catch {
        // Ignore individual listener errors so other subscribers stay healthy.
      }
    }
  }

  return event;
}

export function subscribeUserStream(userAddress, listener) {
  const key = String(userAddress).toLowerCase();
  let set = subscribers.get(key);
  if (!set) {
    set = new Set();
    subscribers.set(key, set);
  }
  set.add(listener);

  return () => {
    const existing = subscribers.get(key);
    if (!existing) return;
    existing.delete(listener);
    if (existing.size === 0) {
      subscribers.delete(key);
    }
  };
}

export function getReplayEventsAfter(userAddress, lastEventId) {
  if (!lastEventId) return [];
  const key = String(userAddress).toLowerCase();
  const idx = replayBuffer.findIndex((evt) => evt.id === lastEventId);
  if (idx === -1) return [];
  return replayBuffer.slice(idx + 1).filter((evt) => evt.userAddress === key);
}

export function getActiveSubscriberCount(userAddress) {
  if (!userAddress) return subscribers.size;
  return subscribers.get(String(userAddress).toLowerCase())?.size ?? 0;
}

export function __resetStreamBusForTests() {
  replayBuffer.length = 0;
  subscribers.clear();
}
