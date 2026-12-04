(() => {
  const widgets = new Map();
  let siteKeyPromise;
  let scriptPromise;

  async function getSiteKey() {
    if (!siteKeyPromise) {
      siteKeyPromise = fetch('/api/config', { headers: { Accept: 'application/json' } })
        .then(async response => {
          const config = await response.json().catch(() => ({}));
          if (!response.ok) throw new Error(config.message || 'Could not load the human-verification settings.');
          if (!config.turnstileSiteKey) {
            throw new Error('Human verification is not configured yet. Add TURNSTILE_SITE_KEY and TURNSTILE_SECRET_KEY in Vercel, then reload this page.');
          }
          return config.turnstileSiteKey;
        });
    }
    return siteKeyPromise;
  }

  function loadTurnstile() {
    if (window.turnstile) return Promise.resolve();
    if (!scriptPromise) {
      scriptPromise = new Promise((resolve, reject) => {
        const script = document.createElement('script');
        script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
        script.async = true;
        script.defer = true;
        script.onload = () => {
          if (!window.turnstile) return reject(new Error('The human-verification service did not load. Please try again.'));
          window.turnstile.ready(resolve);
        };
        script.onerror = () => reject(new Error('Could not load the human-verification service. Check your connection and try again.'));
        document.head.appendChild(script);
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
    const [sitekey] = await Promise.all([getSiteKey(), loadTurnstile()]);
    const state = { id: null, pending: null };
    state.id = window.turnstile.render(containerSelector, {
      sitekey,
      action,
      execution: 'execute',
      appearance: 'execute',
      callback(token) {
        if (!state.pending) return;
        const pending = state.pending;
        state.pending = null;
        clearTimeout(pending.timer);
        pending.resolve(token);
      },
      'error-callback'() {
        failPending(state, new Error('Human verification failed to load. Please try again.'));
      },
      'expired-callback'() {
        failPending(state, new Error('The security check expired. Please try again.'));
      },
      'timeout-callback'() {
        failPending(state, new Error('The security check timed out. Please try again.'));
      }
    });
    widgets.set(containerSelector, state);
    return state;
  }

  async function getToken(containerSelector, action) {
    const state = await getWidget(containerSelector, action);
    if (state.pending) throw new Error('A security check is already running. Please wait.');
    return new Promise((resolve, reject) => {
      const pending = {
        resolve,
        reject,
        timer: setTimeout(() => {
          failPending(state, new Error('The security check took too long. Please try again.'));
          window.turnstile.reset(state.id);
        }, 30000)
      };
      state.pending = pending;
      try {
        window.turnstile.execute(state.id);
      } catch {
        failPending(state, new Error('Could not start the security check. Please try again.'));
      }
    });
  }

  function reset(containerSelector) {
    const state = widgets.get(containerSelector);
    if (!state || !window.turnstile) return;
    failPending(state, new Error('Security check reset.'));
    window.turnstile.reset(state.id);
  }

  window.BloodlinkTurnstile = { getToken, reset };
})();
