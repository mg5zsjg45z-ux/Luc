// Two-factor login (authenticator app).
//  - askTwoFactorCode(): second step of login, called by app.js when the server
//    answers `requires2fa` instead of a token.
//  - initTwoFactorSettings(): the "Verificação em duas etapas" section of the
//    account settings (turn on with QR code, recovery codes, turn off).
// Loaded before app.js.

const tfEl = (id) => document.getElementById(id);
const TF_API = '/api';

async function tfRequest(path, token, body) {
  const res = await fetch(`${TF_API}${path}`, {
    method: body === undefined ? 'GET' : 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'Algo deu errado. Tente de novo.');
  return data;
}

/**
 * Shows the code step of login.
 * @param {string} ticket short-lived ticket from the first step
 * @param {{ showToken: Function, showMessage: Function, logout: Function }} page
 */
function askTwoFactorCode(ticket, page) {
  tfEl('auth-forms').classList.add('hidden');
  tfEl('twofactor-login').classList.remove('hidden');
  const input = tfEl('twofactor-login-code');
  input.value = '';
  input.focus();

  const form = tfEl('twofactor-login-form');
  const done = () => tfEl('twofactor-login').classList.add('hidden');

  form.onsubmit = async (e) => {
    e.preventDefault();
    const submit = form.querySelector('button[type="submit"]');
    submit.disabled = true;
    try {
      const data = await tfRequest('/login/2fa', null, { ticket, code: input.value });
      done();
      page.showToken(data.token);
    } catch (err) {
      page.showMessage(err.message, 'error');
      input.select();
    } finally {
      submit.disabled = false;
    }
  };
  tfEl('twofactor-login-cancel').onclick = () => {
    done();
    page.logout();
  };
}

// --- Settings section ---

function initTwoFactorSettings(token, showMessage) {
  const panels = ['twofactor-off', 'twofactor-setup', 'twofactor-codes', 'twofactor-on'];
  const show = (id) =>
    panels.forEach((p) => tfEl(p).classList.toggle('hidden', p !== id));
  const actionForm = tfEl('twofactor-action-form');
  let pendingAction = null; // 'disable' | 'regen'

  const refresh = async () => {
    try {
      const status = await tfRequest('/2fa/status', token);
      actionForm.classList.add('hidden');
      if (status.enabled) {
        tfEl('twofactor-status').textContent = 'Ativada. O login pede o código do app.';
        tfEl('twofactor-codes-left').textContent =
          `Códigos de recuperação restantes: ${status.recoveryCodesLeft}`;
        show('twofactor-on');
      } else {
        tfEl('twofactor-status').textContent = 'Desativada.';
        show('twofactor-off');
      }
    } catch (err) {
      tfEl('twofactor-status').textContent = err.message;
    }
  };

  const showCodes = (codes) => {
    tfEl('twofactor-codes-list').textContent = codes.join('\n');
    tfEl('twofactor-status').textContent = 'Ativada.';
    show('twofactor-codes');
  };

  tfEl('twofactor-start-btn').onclick = async () => {
    try {
      const setup = await tfRequest('/2fa/setup', token, {});
      const qr = tfEl('twofactor-qr');
      qr.replaceChildren();
      if (setup.qrSvg) {
        // SVG made by our own server; parsed as DOM (no innerHTML).
        const doc = new DOMParser().parseFromString(setup.qrSvg, 'image/svg+xml');
        qr.appendChild(document.importNode(doc.documentElement, true));
      }
      tfEl('twofactor-secret').textContent = setup.secret.match(/.{1,4}/g).join(' ');
      tfEl('twofactor-enable-code').value = '';
      tfEl('twofactor-status').textContent = 'Quase lá: falta confirmar com um código.';
      show('twofactor-setup');
    } catch (err) {
      showMessage(err.message, 'error');
    }
  };

  tfEl('twofactor-enable-form').onsubmit = async (e) => {
    e.preventDefault();
    try {
      const data = await tfRequest('/2fa/enable', token, {
        code: tfEl('twofactor-enable-code').value,
      });
      tfEl('twofactor-qr').replaceChildren();
      tfEl('twofactor-secret').textContent = '';
      showCodes(data.recoveryCodes);
    } catch (err) {
      showMessage(err.message, 'error');
    }
  };

  tfEl('twofactor-codes-copy').onclick = async () => {
    try {
      await navigator.clipboard.writeText(tfEl('twofactor-codes-list').textContent);
      showMessage('Códigos copiados.', 'success');
    } catch {
      showMessage('Não deu para copiar. Selecione os códigos e copie à mão.', 'error');
    }
  };
  tfEl('twofactor-codes-done').onclick = () => {
    tfEl('twofactor-codes-list').textContent = '';
    refresh();
  };

  const askCode = (action, label) => {
    pendingAction = action;
    tfEl('twofactor-action-label').textContent = label;
    tfEl('twofactor-action-code').value = '';
    actionForm.classList.remove('hidden');
    tfEl('twofactor-action-code').focus();
  };
  tfEl('twofactor-disable-btn').onclick = () =>
    askCode('disable', 'Para desativar, digite o código atual do app');
  tfEl('twofactor-regen-btn').onclick = () =>
    askCode('regen', 'Para gerar novos códigos, digite o código atual do app');

  actionForm.onsubmit = async (e) => {
    e.preventDefault();
    const code = tfEl('twofactor-action-code').value;
    try {
      if (pendingAction === 'disable') {
        await tfRequest('/2fa/disable', token, { code });
        showMessage('Verificação em duas etapas desativada.', 'success');
        await refresh();
      } else {
        const data = await tfRequest('/2fa/recovery-codes', token, { code });
        showCodes(data.recoveryCodes);
      }
    } catch (err) {
      showMessage(err.message, 'error');
    }
  };

  tfEl('twofactor-status').textContent = 'Carregando...';
  return refresh();
}
