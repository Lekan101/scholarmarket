/**
 * Sliding-window in-memory rate limiter.
 *
 * Stores per-key request timestamps within the current window and prunes
 * entries older than windowMs on every call. Periodically sweeps expired
 * keys with an unref()'d timer so long-running processes do not leak memory
 * and the timer never keeps the Node.js event loop alive.
 */

export const SWEEP_INTERVAL_MS = 60_000;

const windows = new Map();
let sweepTimer = null;
let lastSweepAt = null;

function stopSweepTimer() {
  if (sweepTimer !== null) {
    clearInterval(sweepTimer);
    sweepTimer = null;
  }
}

function ensureSweepTimer() {
  if (sweepTimer !== null || typeof setInterval !== "function") return;
  sweepTimer = setInterval(() => {
    sweepExpiredWindows(Date.now());
  }, SWEEP_INTERVAL_MS);
  if (typeof sweepTimer.unref === "function") {
    sweepTimer.unref();
  }
}

/**
 * Remove expired timestamps from all tracked keys and delete any key whose
 * window is now empty.
 *
 * @param {number} [now]  Current timestamp (injectable for tests)
 * @returns {number}      Number of evicted keys
 */
export function sweepExpiredWindows(now = Date.now()) {
  let evicted = 0;

  for (const [key, entry] of windows) {
    const windowStart = now - entry.windowMs;
    const valid = entry.timestamps.filter((t) => t > windowStart);

    if (valid.length === 0) {
      windows.delete(key);
      evicted += 1;
    } else if (valid.length !== entry.timestamps.length) {
      entry.timestamps = valid;
    }
  }

  lastSweepAt = now;

  if (windows.size === 0) {
    stopSweepTimer();
  }

  return evicted;
}

/**
 * @param {string} key       Unique identifier for this client + route combination
 * @param {Object} options
 * @param {number} options.limit     Maximum requests allowed within windowMs
 * @param {number} options.windowMs  Window size in milliseconds
 * @param {number} [options.now]     Current timestamp (injectable for tests)
 * @returns {{ allowed: boolean, limit: number, remaining: number, resetAt: number, retryAfter?: number }}
 */
export function slidingWindowRateLimit(key, options = {}) {
  const {
    limit = 60,
    windowMs = 60_000,
    now = Date.now(),
  } = options;

  // Tests inject `now`; a wall-clock sweep timer would make their results
  // depend on real time. Stop it for injected clocks and only start it for
  // real-time callers.
  const hasInjectedNow = Object.prototype.hasOwnProperty.call(options, "now");
  if (hasInjectedNow) stopSweepTimer();

  if (lastSweepAt === null) {
    lastSweepAt = now;
  } else if (now - lastSweepAt >= SWEEP_INTERVAL_MS) {
    sweepExpiredWindows(now);
  }

  const windowStart = now - windowMs;

  const entry = windows.get(key);
  const timestamps = entry ? entry.timestamps : [];
  const valid = timestamps.filter((t) => t > windowStart).sort((a, b) => a - b);

  if (valid.length >= limit) {
    if (valid.length === 0) {
      windows.delete(key);
      if (windows.size === 0) {
        stopSweepTimer();
      }
    } else {
      windows.set(key, { timestamps: valid, windowMs });
    }
    // Next slot opens when the oldest timestamp in the window expires
    const resetAt = valid.length > 0 ? valid[0] + windowMs : now + windowMs;
    return {
      allowed: false,
      limit,
      remaining: 0,
      resetAt,
      retryAfter: Math.ceil((resetAt - now) / 1000),
    };
  }

  valid.push(now);
  valid.sort((a, b) => a - b);
  windows.set(key, { timestamps: valid, windowMs });
  if (!hasInjectedNow) ensureSweepTimer();

  return {
    allowed: true,
    limit,
    remaining: limit - valid.length,
    resetAt: now + windowMs,
  };
}

export function getSlidingWindowSize() {
  return windows.size;
}

export function resetSlidingWindows() {
  windows.clear();
  lastSweepAt = null;
  stopSweepTimer();
}
