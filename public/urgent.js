const groups = ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'];
const form = document.querySelector('#request-form');
const feed = document.querySelector('#request-feed');
const message = document.querySelector('#request-message');
const requestGroup = document.querySelector('#request-group');

requestGroup.innerHTML = '<option value="">Select blood group</option>' + groups.map(group => `<option value="${group}">${group}</option>`).join('');

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, char => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  })[char]);
}

function age(date) {
  const minutes = Math.floor((Date.now() - new Date(date)) / 60000);
  if (!Number.isFinite(minutes)) return 'Recently';
  return minutes < 2 ? 'Just now'
    : minutes < 60 ? `${minutes} minutes ago`
      : minutes < 1440 ? `${Math.floor(minutes / 60)} hours ago`
        : `${Math.floor(minutes / 1440)} days ago`;
}

function card(request) {
  const text = `Urgent blood needed: ${request.bloodGroup} at ${request.hospital}, ${request.patientArea}. Contact: ${request.contact}`;
  const whatsapp = `https://wa.me/?text=${encodeURIComponent(text)}`;
  const facebook = `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(location.href)}`;
  return `<article class="request-card"><span class="blood-tag">${escapeHtml(request.bloodGroup)}</span><h3>${escapeHtml(request.hospital)}</h3><p>● ${escapeHtml(request.patientArea)}</p><p>Posted ${escapeHtml(age(request.createdAt))}</p><p class="request-contact">Contact: ${escapeHtml(request.contact)}</p><div class="share-row"><a class="share whatsapp" target="_blank" rel="noopener" href="${whatsapp}">Share to WhatsApp</a><a class="share facebook" target="_blank" rel="noopener" href="${facebook}">Share to Facebook</a></div></article>`;
}

async function loadRequests() {
  try {
    const response = await fetch('/api/requests');
    const requests = await response.json().catch(() => null);
    if (!response.ok || !Array.isArray(requests)) throw new Error('The urgent-needs feed is unavailable.');
    feed.innerHTML = requests.length
      ? requests.map(card).join('')
      : '<div class="empty-feed">No urgent needs have been posted yet. Your request can be the first.</div>';
  } catch {
    feed.innerHTML = '<div class="empty-feed">The urgent-needs feed is unavailable until the requests table is set up.</div>';
  }
}

form.addEventListener('submit', async event => {
  event.preventDefault();
  const button = form.querySelector('button');
  button.disabled = true;
  button.textContent = 'Verifying and posting...';
  try {
    const payload = Object.fromEntries(new FormData(form));
    payload.turnstileToken = await window.BloodlinkTurnstile.getToken('#turnstile-request', 'urgent_request');
    await window.BloodlinkTurnstile.withTimeout(async signal => {
      const response = await fetch('/api/requests', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        signal
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.message || `Unable to post the request (HTTP ${response.status}).`);
    }, 25000, 'The server took too long to reply. Check the urgent-needs feed before retrying, as the request may already have been posted.');
    message.className = 'form-message success';
    message.textContent = 'Your urgent request is now visible to the community.';
    form.reset();
    loadRequests();
  } catch (error) {
    message.className = 'form-message error';
    message.textContent = error.message || 'Unable to post the request.';
  } finally {
    window.BloodlinkTurnstile.reset('#turnstile-request');
    button.disabled = false;
    button.innerHTML = 'Post to urgent needs <span>→</span>';
  }
});

loadRequests();
setInterval(loadRequests, 30000);
