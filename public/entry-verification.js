(() => {
  const gate = document.querySelector('#verification-gate');
  if (!gate) return;

  const status = document.querySelector('#verification-status');
  const retryButton = document.querySelector('#verification-retry');
  const helper = window.BloodlinkTurnstile;
  const backgroundElements = Array.from(document.body.children).filter(element => element !== gate && element.tagName !== 'SCRIPT');
  backgroundElements.forEach(element => { element.inert = true; });
  const title = document.querySelector('#verification-title');
  if (title) title.tabIndex = -1;
  let checking = false;
  let unlocked = false;

  function showGate() {
    gate.hidden = false;
    if (title) title.focus();
  }

  function unlock() {
    unlocked = true;
    backgroundElements.forEach(element => { element.inert = false; });
    gate.remove();
    window.dispatchEvent(new Event('bloodlink:entry-verified'));
  }

  function getJson(url, options, timeoutMessage) {
    return helper.withTimeout(async signal => {
      let response;
      try {
        response = await fetch(url, { ...options, headers: { Accept: 'application/json', ...(options.headers || {}) }, signal });
      } catch {
        throw new Error('Could not reach the verification service. Check your connection and try again.');
      }
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.message || `Verification failed (HTTP ${response.status}).`);
      return data;
    }, 12000, timeoutMessage);
  }

  async function verifyEntry() {
    if (checking || unlocked) return;
    checking = true;
    retryButton.hidden = true;
    retryButton.disabled = true;
    status.textContent = 'Checking your verification session…';

    try {
      if (!helper) throw new Error('The human-verification script could not start. Reload the page or try again.');
      const session = await getJson('/api/verify', { method: 'GET', cache: 'no-store' }, 'Checking your session took too long. Please try again.');
      if (session.verified) {
        unlock();
        return;
      }

      showGate();
      status.textContent = 'Please complete the quick security check.';
      const token = await helper.getToken('#turnstile-entry', 'platform_entry');
      status.textContent = 'Confirming your check…';
      const result = await getJson('/api/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ turnstileToken: token })
      }, 'Confirming verification took too long. Please try again.');
      if (!result.verified) throw new Error('Your verification could not be confirmed. Please try again.');
      unlock();
    } catch (error) {
      showGate();
      status.textContent = error.message || 'Human verification could not complete. Please try again.';
      retryButton.hidden = false;
      retryButton.focus();
    } finally {
      if (helper) helper.reset('#turnstile-entry');
      checking = false;
      retryButton.disabled = false;
    }
  }

  retryButton.addEventListener('click', verifyEntry);
  verifyEntry();
})();
