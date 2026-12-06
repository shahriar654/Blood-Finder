const groups = ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'];
const locations = { Dhaka: ['Dhanmondi', 'Mirpur', 'Uttara', 'Mohammadpur', 'Gulshan'], Chattogram: ['Panchlaish', 'Kotwali', 'Halishahar', 'Pahartali'], Rajshahi: ['Boalia', 'Motihar', 'Rajpara', 'Shah Makhdum'], Khulna: ['Sonadanga', 'Khalishpur', 'Daulatpur', 'Khan Jahan Ali'], Sylhet: ['Kotwali', 'Beanibazar', 'Golapganj', 'Jalalabad'], Rangpur: ['Rangpur Sadar', 'Mithapukur', 'Badarganj'], Barishal: ['Barishal Sadar', 'Babuganj', 'Bakerganj'] };
const group = document.querySelector('#registration-group');
const district = document.querySelector('#registration-district');
const subdistrict = document.querySelector('#registration-subdistrict');
const form = document.querySelector('#registration-form');
const message = document.querySelector('#registration-message');
function fill(select, items, placeholder) { select.innerHTML = `<option value="">${placeholder}</option>` + items.map(item => `<option value="${item}">${item}</option>`).join(''); }
async function readApiJson(response) {
  const body = await response.text();
  let data;
  try { data = body ? JSON.parse(body) : {}; }
  catch {
    if (response.status === 404) throw new Error('The donor API route was not found (HTTP 404). In Vercel, set the project Root Directory to the repository root (not the public folder), then redeploy a commit that includes api/donors.js.');
    throw new Error(`The donor API returned a non-JSON response (HTTP ${response.status}). Check the Vercel deployment and function logs.`);
  }
  if (!response.ok) throw new Error(data.message || `Registration failed (HTTP ${response.status}).`);
  return data;
}
function showShareInvite() {
  if (document.querySelector('#donor-share-invite')) return;
  const registrationUrl = new URL('register.html', window.location.href).href;
  const banglaMessage = 'আমি BloodLink-এ রক্তদাতা হিসেবে নিবন্ধন করেছি। জরুরি সময়ে মানুষের পাশে দাঁড়াতে আপনিও রক্তদাতা হিসেবে যুক্ত হন।';
  const whatsappUrl = `https://wa.me/?text=${encodeURIComponent(`${banglaMessage}\n${registrationUrl}`)}`;
  const facebookUrl = `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(registrationUrl)}`;
  const invite = document.createElement('section');
  invite.id = 'donor-share-invite';
  invite.innerHTML = `<style>#donor-share-invite{margin-top:18px;background:#fff4f2;border:1px solid #f0d7d3;border-radius:9px;padding:17px;color:#5b4143}#donor-share-invite h3{font-family:'Playfair Display',serif;font-size:20px;margin:0 0 6px}#donor-share-invite p{font-size:12px;line-height:1.55;margin:0 0 12px}.invite-actions{display:flex;gap:8px;flex-wrap:wrap}.invite-actions a{border-radius:6px;padding:9px 11px;text-decoration:none;font-size:12px;font-weight:700}.invite-whatsapp{color:#237748;background:#e2f5e8}.invite-messenger{color:#315d9d;background:#e9f0fc}</style><h3>Invite 3 more friends</h3><p>Grow the blood donor network by inviting your friends in one tap.</p><div class="invite-actions"><a class="invite-whatsapp" target="_blank" rel="noopener" href="${whatsappUrl}">Share on WhatsApp</a><a class="invite-messenger" target="_blank" rel="noopener" href="${facebookUrl}">Share on Messenger</a></div>`;
  form.after(invite);
}
fill(group, groups, 'Select blood group');
fill(district, Object.keys(locations), 'Select district');
fill(subdistrict, [], 'Select district first');
district.addEventListener('change', () => { const areas = locations[district.value] || []; fill(subdistrict, areas, 'Select area / subdistrict'); subdistrict.disabled = !areas.length; });
form.addEventListener('submit', async event => {
  event.preventDefault();
  const button = form.querySelector('button');
  button.disabled = true; button.textContent = 'Verifying and saving...';
  try {
    const payload = Object.fromEntries(new FormData(form));
    payload.turnstileToken = await window.BloodlinkTurnstile.getToken('#turnstile-registration', 'donor_registration');
    await window.BloodlinkTurnstile.withTimeout(async signal => {
      const response = await fetch('/api/donors', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload), signal });
      await readApiJson(response);
    }, 25000, 'The server took too long to reply. Check the donor directory before retrying, as your registration may already have succeeded.');
    message.className = 'form-message success';
    message.textContent = 'You’re listed. Searchers can see your phone number and contact you directly.';
    form.reset(); fill(subdistrict, [], 'Select district first'); subdistrict.disabled = true;
    showShareInvite();
  } catch (error) {
    message.className = 'form-message error';
    message.textContent = error.message || 'Something went wrong. Please try again.';
  } finally {
    window.BloodlinkTurnstile.reset('#turnstile-registration');
    button.disabled = false;
    button.innerHTML = 'Add me to the directory <span>→</span>';
  }
});

const urgentLink = document.createElement('a');
urgentLink.href = 'urgent.html';
urgentLink.textContent = 'Urgent needs';
document.querySelector('.nav nav').append(urgentLink);
