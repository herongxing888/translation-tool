/** Run an async operation while periodically pinging a no-op chrome API to keep
 *  the Service Worker from being terminated mid-operation.
 */
export async function withKeepAlive<T>(op: () => Promise<T>, intervalMs = 20_000): Promise<T> {
  let stopResolve: () => void;
  const stopSignal = new Promise<void>((r) => { stopResolve = r; });

  const pinger = (async () => {
    // eslint-disable-next-line no-constant-condition
    while (true) {
      // Race between the interval and stop signal
      let timedOut = false;
      await Promise.race([
        new Promise<void>((r) => setTimeout(() => { timedOut = true; r(); }, intervalMs)),
        stopSignal,
      ]);
      if (!timedOut) break; // stopSignal fired — exit loop
      try { await chrome.runtime.getPlatformInfo(); } catch { /* ignore */ }
    }
  })();

  try {
    return await op();
  } finally {
    stopResolve!();
    await pinger.catch(() => {});
  }
}
