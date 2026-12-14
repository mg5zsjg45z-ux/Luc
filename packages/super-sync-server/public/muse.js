// "Integração com o Muse" section of the account settings: create or revoke the
// read-only token the Muse assistant uses. Loaded before app.js.

const museEl = (id) => document.getElementById(id);

async function museRequest(method, token) {
  const res = await fetch('/api/muse/' + (method === 'GET' ? 'status' : 'token'), {
    method,
    headers: { Authorization: `Bearer ${token}` },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'Algo deu errado. Tente de novo.');
  return data;
}

function initMuseSettings(token, showMessage) {
  const render = (status) => {
    museEl('muse-status').textContent = status.enabled
      ? 'Ligada. O Luc envia o resumo de tarefas ao servidor.'
      : 'Desligada.';
    museEl('muse-create-btn').textContent = status.enabled
      ? 'Gerar novo token'
      : 'Gerar token';
    museEl('muse-revoke-btn').classList.toggle('hidden', !status.enabled);
  };
  const refresh = async () => {
    try {
      render(await museRequest('GET', token));
    } catch (err) {
      museEl('muse-status').textContent = err.message;
    }
  };

  museEl('muse-create-btn').onclick = async () => {
    try {
      const data = await museRequest('POST', token);
      museEl('muse-token').textContent = data.token;
      museEl('muse-token-box').classList.remove('hidden');
      showMessage('Token gerado. O anterior, se existia, parou de funcionar.', 'success');
      await refresh();
    } catch (err) {
      showMessage(err.message, 'error');
    }
  };
  museEl('muse-copy-btn').onclick = async () => {
    try {
      await navigator.clipboard.writeText(museEl('muse-token').textContent);
      showMessage('Token copiado.', 'success');
    } catch {
      showMessage('Não deu para copiar. Selecione o token e copie à mão.', 'error');
    }
  };
  museEl('muse-revoke-btn').onclick = async () => {
    try {
      await museRequest('DELETE', token);
      museEl('muse-token').textContent = '';
      museEl('muse-token-box').classList.add('hidden');
      showMessage('Integração desligada. O token foi revogado.', 'success');
      await refresh();
    } catch (err) {
      showMessage(err.message, 'error');
    }
  };

  museEl('muse-status').textContent = 'Carregando...';
  return refresh();
}
