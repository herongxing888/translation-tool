# Spike 3 — Service Worker Lifecycle + IndexedDB

Tested: <YYYY-MM-DD>

## Lifecycle observations
- Idle timeout before SW terminates: ~<seconds> (likely 30s per MV3 spec)
- After PUT → wait → GET: data persisted? [yes/no]
- After SW restart, IndexedDB connection: must re-open from scratch? [yes/no]
- chrome.storage.local survives SW restart? [yes/no — should be yes]

## Implications for Phase 2
- IndexedDB connection: lazy open per request, cached in module-scope `db` variable that may be lost — acceptable, re-opens are fast
- In-flight state (active translation batches): MUST NOT live in SW global vars; either persist to IndexedDB or live in content script
- Long-running tasks (YouTube rolling translation timer): MUST be driven from content script, not SW; SW only handles individual translate requests

## Boilerplate to lift into Phase 2
- The `openDB()` lazy-init pattern above
