// "Integração com o Muse" section of the account settings: create or revoke
// the read and write tokens the Muse assistant uses. They are separate on
// purpose: reading only reads; writing lets Muse queue create/edit/complete
// commands that take effect only once the app applies and confirms them.
// Loaded before app.js.

const museEl = (id) => document.getElementById(id);

async function museRequest(method, token, path, body) {
  const res = await fetch('/api/muse/' + path, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'Algo deu errado. Tente de novo.');
  return data;
}

function initMuseSettings(token, showMessage) {
  const scopes = [
    {
      scope: 'tasks:read',
      prefix: 'muse',
      enabled: (status) => status.enabled,
      onText: 'Leitura ligada. O Luc envia o resumo de tarefas ao servidor.',
      offText: 'Leitura desligada.',
      createLabel: 'Gerar token de leitura',
      recreateLabel: 'Gerar novo token de leitura',
      createdMessage:
        'Token de leitura gerado. O anterior, se existia, parou de funcionar.',
      revokedMessage: 'Token de leitura revogado. O Muse não lê mais suas tarefas.',
    },
    {
      scope: 'tasks:write',
      prefix: 'muse-write',
      enabled: (status) => status.write_enabled,
      onText:
        'Escrita ligada. O Muse pode criar, editar e concluir tarefas; cada ' +
        'mudança só vale depois que o app aplica e confirma.',
      offText: 'Escrita desligada.',
      createLabel: 'Gerar token de escrita',
      recreateLabel: 'Gerar novo token de escrita',
      createdMessage:
        'Token de escrita gerado. O anterior, se existia, parou de funcionar.',
      revokedMessage:
        'Token de escrita revogado. Comandos ainda pendentes foram cancelados.',
    },
  ];

  const render = (status) => {
    for (const cfg of scopes) {
      const on = cfg.enabled(status);
      museEl(cfg.prefix + '-status').textContent = on ? cfg.onText : cfg.offText;
      museEl(cfg.prefix + '-create-btn').textContent = on
        ? cfg.recreateLabel
        : cfg.createLabel;
      museEl(cfg.prefix + '-revoke-btn').classList.toggle('hidden', !on);
    }
  };
  const refresh = async () => {
    try {
      render(await museRequest('GET', token, 'status'));
    } catch (err) {
      museEl('muse-status').textContent = err.message;
      museEl('muse-write-status').textContent = '';
    }
  };

  for (const cfg of scopes) {
    museEl(cfg.prefix + '-create-btn').onclick = async () => {
      try {
        const data = await museRequest('POST', token, 'token', {
          scope: cfg.scope,
        });
        museEl(cfg.prefix + '-token').textContent = data.token;
        museEl(cfg.prefix + '-token-box').classList.remove('hidden');
        showMessage(cfg.createdMessage, 'success');
        await refresh();
      } catch (err) {
        showMessage(err.message, 'error');
      }
    };
    museEl(cfg.prefix + '-copy-btn').onclick = async () => {
      try {
        await navigator.clipboard.writeText(museEl(cfg.prefix + '-token').textContent);
        showMessage('Token copiado.', 'success');
      } catch {
        showMessage('Não deu para copiar. Selecione o token e copie à mão.', 'error');
      }
    };
    museEl(cfg.prefix + '-revoke-btn').onclick = async () => {
      try {
        await museRequest(
          'DELETE',
          token,
          'token?scope=' + encodeURIComponent(cfg.scope),
        );
        museEl(cfg.prefix + '-token').textContent = '';
        museEl(cfg.prefix + '-token-box').classList.add('hidden');
        showMessage(cfg.revokedMessage, 'success');
        await refresh();
      } catch (err) {
        showMessage(err.message, 'error');
      }
    };
  }

  museEl('muse-status').textContent = 'Carregando...';
  museEl('muse-write-status').textContent = 'Carregando...';
  return refresh();
}
