(() => {
  const widgets = new Map();
  const widgetPromises = new Map();
  let siteKeyPromise;
  let scriptPromise;

  function withTimeout(operation, timeoutMs, message) {
    return new Promise((resolve, reject) => {
      const controller = new AbortController();
      let settled = false;
      const timer = setTimeout(() => {
        if (settled) return;
        settled = true;
        controller.abort();
        reject(new Error(message));
      }, timeoutMs);

      Promise.resolve()
        .then(() => operation(controller.signal))
        .then(value => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          resolve(value);
        })
        .catch(error => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          reject(error);
        });
    });
  }

  async function getSiteKey() {
    if (!siteKeyPromise) {
      siteKeyPromise = withTimeout(async signal => {
        let response;
        try {
          response = await fetch('/api/config', { headers: { Accept: 'application/json' }, signal });
        } catch {
          throw new Error('Could not reach the verification settings. Check your connection and try again.');
        }
        const config = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(config.message || 'Could not load the human-verification settings.');
        if (!config.turnstileSiteKey) {
          throw new Error('Human verification is not configured yet. Set TURNSTILE_SITE_KEY and TURNSTILE_SECRET_KEY in your local .env file or deployment environment, then restart or redeploy and reload this page.');
        }
        return config.turnstileSiteKey;
      }, 10000, 'Loading verification settings took too long. Check your connection and try again.')
        .catch(error => {
          siteKeyPromise = null;
          throw error;
        });
    }
    return siteKeyPromise;
  }

  function waitUntilReady(timeoutMs = 5000) {
    return new Promise((resolve, reject) => {
      let settled = false;
      let registered = false;
      let lastError = '';
      let pollTimer;
      const finish = error => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        clearTimeout(pollTimer);
        if (error) reject(error);
        else resolve();
      };
      const timer = setTimeout(() => {
        const detail = lastError ? ` (${lastError})` : '';
        finish(new Error(`The verification service did not become ready${detail}. Check that Cloudflare Turnstile is reachable and try again.`));
      }, timeoutMs);
      const checkReady = () => {
        if (settled || registered) return;
        const api = window.turnstile;
        if (!api || typeof api.ready !== 'function') {
          pollTimer = setTimeout(checkReady, 50);
          return;
        }
        try {
          api.ready(() => finish());
          registered = true;
        } catch (error) {
          lastError = error?.message || 'Turnstile initialization failed';
          pollTimer = setTimeout(checkReady, 50);
        }
      };
      checkReady();
    });
  }

  function loadTurnstile() {
    if (window.turnstile && typeof window.turnstile.ready === 'function') return waitUntilReady();
    if (!scriptPromise) {
      scriptPromise = new Promise((resolve, reject) => {
        const script = document.createElement('script');
        let settled = false;
        const finish = error => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          if (error) {
            script.remove();
            reject(error);
          } else {
            resolve();
          }
        };
        const timer = setTimeout(() => finish(new Error('Loading the verification service took too long. Check your connection and try again.')), 12000);
        script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
        script.async = true;
        script.defer = true;
        script.onload = async () => {
          if (!window.turnstile) return finish(new Error('The verification service did not initialize. Please try again.'));
          try {
            await waitUntilReady();
            finish();
          } catch (error) {
            finish(error);
          }
        };
        script.onerror = () => finish(new Error('Could not load the verification service. Check your connection and try again.'));
        document.head.appendChild(script);
      }).catch(error => {
        scriptPromise = null;
        throw error;
      });
    }
    return scriptPromise;
  }

  function failPending(state, error) {
    if (!state.pending) return;
    const pending = state.pending;
    state.pending = null;
    clearTimeout(pending.timer);
    pending.reject(error);
  }

  async function getWidget(containerSelector, action) {
    if (widgets.has(containerSelector)) return widgets.get(containerSelector);
    if (!widgetPromises.has(containerSelector)) {
      const promise = (async () => {
        const [sitekey] = await Promise.all([getSiteKey(), loadTurnstile()]);
        const state = { id: null, pending: null };
        try {
          state.id = window.turnstile.render(containerSelector, {
            sitekey,
            action,
            execution: 'execute',
            appearance: 'execute',
            callback(token) {
              if (!state.pending) return;
              if (typeof token !== 'string' || !token) {
                failPending(state, new Error('The verification service returned no token. Please try again.'));
                return;
              }
              const pending = state.pending;
              state.pending = null;
              clearTimeout(pending.timer);
              pending.resolve(token);
            },
            'error-callback'() {
              failPending(state, new Error('Human verification could not complete. Check that this site hostname is allowed in your Cloudflare widget, then try again.'));
            },
            'expired-callback'() {
              failPending(state, new Error('The security check expired. Please try again.'));
            },
            'timeout-callback'() {
              failPending(state, new Error('The security check timed out. Please try again.'));
            },
            'unsupported-callback'() {
              failPending(state, new Error('This browser does not support the security check. Try an up-to-date browser.'));
            }
          });
          if (!state.id) throw new Error('Could not initialize human verification. Check the hostname configured for your Cloudflare widget.');
          widgets.set(containerSelector, state);
          return state;
        } catch (error) {
          if (state.id) {
            try { window.turnstile.remove(state.id); } catch { /* Safe to retry if cleanup is unavailable. */ }
          }
          throw error;
        }
      })();
      widgetPromises.set(containerSelector, promise);
      promise.finally(() => widgetPromises.delete(containerSelector)).catch(() => {});
    }
    return widgetPromises.get(containerSelector);
  }

  async function getToken(containerSelector, action) {
    const state = await getWidget(containerSelector, action);
    if (state.pending) throw new Error('A security check is already running. Please wait.');
    return new Promise((resolve, reject) => {
      const pending = {
        resolve,
        reject,
        timer: setTimeout(() => {
          failPending(state, new Error('Verification took too long. Check your connection or Cloudflare widget hostname, then try again.'));
          try { window.turnstile.reset(state.id); } catch { /* The next attempt can still rebuild the widget. */ }
        }, 25000)
      };
      state.pending = pending;
      try {
        window.turnstile.execute(state.id);
      } catch {
        failPending(state, new Error('Could not start human verification. Please try again.'));
      }
    });
  }

  function reset(containerSelector) {
    const state = widgets.get(containerSelector);
    if (!state || !window.turnstile) return;
    failPending(state, new Error('Security check reset.'));
    try { window.turnstile.reset(state.id); } catch { /* Ignore cleanup errors; do not trap the form. */ }
  }

  window.BloodlinkTurnstile = { getToken, reset, withTimeout };
})();
