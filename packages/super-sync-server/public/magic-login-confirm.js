// Magic link login confirmation script
// Reads magic link token from data attribute, verifies it via POST,
// stores the resulting JWT in sessionStorage, and redirects to main page.
//
// This two-step flow (GET renders page, POST verifies token) prevents
// email client link prefetchers from consuming the single-use magic link token.
(function () {
  var token = document.body.dataset.token;
  var loginBtn = document.getElementById('login-btn');
  var errorEl = document.getElementById('error');
  var successEl = document.getElementById('success');

  if (!token || !loginBtn) {
    return;
  }

  function finish(jwt) {
    successEl.style.display = 'block';
    loginBtn.style.display = 'none';
    sessionStorage.setItem('loginToken', jwt);
    // Keeps a new device's sign-in request (`/?r=…`), set by the server.
    window.location.href = document.body.dataset.loginPage || '/';
  }

  // Accounts with two-factor login: the link alone is not enough, ask for the code.
  function askCode(ticket) {
    var form = document.getElementById('twofactor-form');
    var input = document.getElementById('twofactor-code');
    if (!form || !input) {
      throw new Error('Esta conta usa verificação em duas etapas.');
    }
    document.getElementById('login-intro').style.display = 'none';
    loginBtn.style.display = 'none';
    form.style.display = 'block';
    input.focus();
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      errorEl.style.display = 'none';
      fetch('/api/login/2fa', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ticket: ticket, code: input.value }),
      })
        .then(function (res) {
          return res.json().then(function (data) {
            return { ok: res.ok, data: data };
          });
        })
        .then(function (result) {
          if (result.ok && result.data.token) {
            form.style.display = 'none';
            finish(result.data.token);
          } else {
            throw new Error(result.data.error || 'Código errado.');
          }
        })
        .catch(function (err) {
          errorEl.textContent = err.message || 'Algo deu errado. Tente de novo.';
          errorEl.style.display = 'block';
          input.select();
        });
    });
  }

  loginBtn.addEventListener('click', function () {
    loginBtn.disabled = true;
    loginBtn.textContent = 'Logging in...';
    errorEl.style.display = 'none';

    fetch('/api/login/magic-link/verify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token: token }),
    })
      .then(function (res) {
        return res.json().then(function (data) {
          return { ok: res.ok, data: data };
        });
      })
      .then(function (result) {
        if (result.ok && result.data.requires2fa) {
          askCode(result.data.ticket);
        } else if (result.ok && result.data.token) {
          finish(result.data.token);
        } else {
          throw new Error(result.data.error || 'Login failed');
        }
      })
      .catch(function (err) {
        errorEl.textContent = err.message || 'An error occurred. Please try again.';
        errorEl.style.display = 'block';
        loginBtn.disabled = false;
        loginBtn.textContent = 'Log In';
      });
  });
})();
