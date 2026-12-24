export const EMAIL_RETRY_DELAYS_MS = Object.freeze([60_000, 300_000, 900_000]);

export const HEADER_FIELDS = Object.freeze(new Set([
  'to',
  'from',
  'cc',
  'bcc',
  'replyto',
  'reply_to',
  'reply-to',
  'subject',
  'name',
  'sender',
  'recipient',
  'inreplyto',
  'in_reply_to',
  'in-reply-to',
  'references',
]));

const HEADER_CONTROL_CHARS = /[\u0000-\u001f\u007f]/g;
const BODY_CONTROL_CHARS = /[\u0000-\u0008\u000b-\u001f\u007f]/g;

export function isValidRecipient(email) {
  return typeof email === 'string' && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
}

export function sanitizeEmailPayload(payload = {}) {
  return Object.fromEntries(Object.entries(payload || {}).map(([key, value]) => {
    if (typeof value !== 'string') return [key, value];
    const pattern = HEADER_FIELDS.has(key.toLowerCase())
      ? HEADER_CONTROL_CHARS
      : BODY_CONTROL_CHARS;
    return [key, value.replace(pattern, '').slice(0, 10_000)];
  }));
}

/** Small process-local queue for workers and local development. Production uses the Mongo outbox. */
export function createEmailQueue({
  send,
  now = () => Date.now(),
  dryRun = process.env.EMAIL_DRY_RUN === 'true',
  onDead = null,
} = {}) {
  const pending = [];
  return {
    enqueue(email, payload) {
      if (!isValidRecipient(email)) throw new Error('Invalid recipient email');
      const job = { email: email.trim(), payload: sanitizeEmailPayload(payload), attempts: 0, nextAttemptAt: now() };
      pending.push(job);
      return job;
    },
    async processNext() {
      const job = pending.find((candidate) => candidate.nextAttemptAt <= now());
      if (!job) return null;
      if (dryRun) { pending.splice(pending.indexOf(job), 1); return { ...job, dryRun: true }; }
      try {
        await send(job.email, job.payload);
        pending.splice(pending.indexOf(job), 1);
        return { ...job, delivered: true };
      } catch (error) {
        job.attempts += 1;
        // Use attempts - 1 so the first retry waits EMAIL_RETRY_DELAYS_MS[0] (60s),
        // the second EMAIL_RETRY_DELAYS_MS[1] (5m), and the third EMAIL_RETRY_DELAYS_MS[2] (15m).
        if (job.attempts > EMAIL_RETRY_DELAYS_MS.length) {
          pending.splice(pending.indexOf(job), 1);
          const dropped = { ...job, error, dropped: true };
          if (typeof onDead === 'function') {
            try { onDead(dropped); } catch { /* dead-letter handler must not throw */ }
          } else {
            // eslint-disable-next-line no-console
            console.error('[emailQueue] job dropped after all retries', { email: job.email, attempts: job.attempts, error: error?.message });
          }
          return dropped;
        if (job.attempts > EMAIL_RETRY_DELAYS_MS.length) {
          // The initial send plus one retry per configured delay has been exhausted.
          pending.splice(pending.indexOf(job), 1);
          return { ...job, error, dropped: true };
        }
        job.nextAttemptAt = now() + EMAIL_RETRY_DELAYS_MS[job.attempts - 1];
        return { ...job, error };
      }
    },
    size() { return pending.length; },
  };
}
