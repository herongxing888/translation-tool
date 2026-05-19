const out = document.getElementById('out');
async function call(action, extra={}) {
  const res = await chrome.runtime.sendMessage({ action, ...extra });
  out.textContent = `[${new Date().toLocaleTimeString()}] ${action} → ${JSON.stringify(res)}\nSW age: ${Date.now() - res.startedAt}ms`;
}
document.getElementById('put').onclick = () => call('put', { k: 'hello', v: Date.now() });
document.getElementById('get').onclick = () => call('get', { k: 'hello' });
document.getElementById('ping').onclick = () => call('ping');
