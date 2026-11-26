function setBadge(el, state, text) {
  el.className = `badge ${state}`;
  el.textContent = text;
}

async function refresh() {
  const status = await chrome.runtime.sendMessage({ action: 'get_status' });
  document.getElementById('ext-id').textContent = status.extensionId || chrome.runtime.id;
  document.getElementById('attached-count').textContent = String((status.attachedTabIds || []).length);
  document.getElementById('owned-count').textContent = String((status.ownedTabIds || []).length);
  document.getElementById('last-error').textContent = status.lastError || 'OK';

  const nativeBadge = document.getElementById('native-badge');
  if (status.nativeConnected) {
    setBadge(nativeBadge, 'ok', 'Conectado');
  } else {
    setBadge(nativeBadge, 'err', 'Desconectado');
  }

  const pipeBadge = document.getElementById('pipe-badge');
  if (status.pipeConnected) {
    setBadge(pipeBadge, 'ok', 'Activo');
  } else {
    setBadge(pipeBadge, 'warn', 'En espera');
  }
}

document.getElementById('btn-reconnect').addEventListener('click', async () => {
  await chrome.runtime.sendMessage({ action: 'reconnect' });
  setTimeout(refresh, 300);
});

document.getElementById('btn-detach').addEventListener('click', async () => {
  await chrome.runtime.sendMessage({ action: 'detach_all' });
  refresh();
});

refresh();
