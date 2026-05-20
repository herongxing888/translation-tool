type Level = 'debug' | 'info' | 'warn' | 'error';

const REDACT_KEYS = /^(apiKey|key|token|password|secret)$/i;

function redact(obj: unknown): unknown {
  if (!obj || typeof obj !== 'object') return obj;
  // Error has non-enumerable message/stack on prototype — Object.entries() misses them.
  // Preserve them explicitly so error logs are useful.
  if (obj instanceof Error) {
    return { name: obj.name, message: obj.message, stack: obj.stack };
  }
  if (Array.isArray(obj)) return obj.map(redact);
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj as Record<string, unknown>)) {
    out[k] = REDACT_KEYS.test(k) ? '[REDACTED]' : redact(v);
  }
  return out;
}

function log(level: Level, scope: string, ...args: unknown[]) {
  const cleaned = args.map(redact);
  // eslint-disable-next-line no-console
  console[level](`[TT:${scope}]`, ...cleaned);
}

export const logger = {
  debug: (scope: string, ...args: unknown[]) => log('debug', scope, ...args),
  info: (scope: string, ...args: unknown[]) => log('info', scope, ...args),
  warn: (scope: string, ...args: unknown[]) => log('warn', scope, ...args),
  error: (scope: string, ...args: unknown[]) => log('error', scope, ...args),
};
