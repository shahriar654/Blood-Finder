const locations = {
  Dhaka: ['Dhanmondi', 'Mirpur', 'Uttara', 'Mohammadpur', 'Gulshan'],
  Chattogram: ['Panchlaish', 'Kotwali', 'Halishahar', 'Pahartali'],
  Rajshahi: ['Boalia', 'Motihar', 'Rajpara', 'Shah Makhdum'],
  Khulna: ['Sonadanga', 'Khalishpur', 'Daulatpur', 'Khan Jahan Ali'],
  Sylhet: ['Kotwali', 'Beanibazar', 'Golapganj', 'Jalalabad'],
  Rangpur: ['Rangpur Sadar', 'Mithapukur', 'Badarganj'],
  Barishal: ['Barishal Sadar', 'Babuganj', 'Bakerganj']
};
const groups = ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'];
const receives = {
  'O-': ['O-'],
  'O+': ['O-', 'O+'],
  'A-': ['O-', 'A-'],
  'A+': ['O-', 'O+', 'A-', 'A+'],
  'B-': ['O-', 'B-'],
  'B+': ['O-', 'O+', 'B-', 'B+'],
  'AB-': ['O-', 'A-', 'B-', 'AB-'],
  'AB+': groups
};
const gives = Object.fromEntries(groups.map(group => [group, groups.filter(recipient => receives[recipient].includes(group))]));
const searchForm = document.querySelector('#search-form');
const results = document.querySelector('#results');
const resultSummary = document.querySelector('#result-summary');
const LAST_FILTERS_KEY = 'bloodlink-last-donor-search-v1';
const LAST_RESULTS_KEY = 'bloodlink-last-donor-results-v1';

async function readApiJson(response) {
  const body = await response.text();
  let data;
  try { data = body ? JSON.parse(body) : {}; }
  catch {
    if (response.status === 404) throw new Error('The donor API route was not found (HTTP 404). In Vercel, set the project Root Directory to the repository root (not the public folder), then redeploy a commit that includes api/donors.js.');
    throw new Error(`The donor API returned a non-JSON response (HTTP ${response.status}). Check the Vercel deployment and function logs.`);
  }
  if (!response.ok) throw new Error(data.message || `The donor request failed (HTTP ${response.status}).`);
  return data;
}

function fill(select, items, placeholder) {
  select.innerHTML = `<option value="">${placeholder}</option>${items.map(item => `<option value="${item}">${item}</option>`).join('')}`;
}

document.querySelectorAll('.group-select, #bloodGroup').forEach(select => fill(select, groups, 'Select blood group'));
document.querySelectorAll('.district-select, #district').forEach(select => fill(select, Object.keys(locations), 'Select district'));

function fillSubdistricts(districtSelect, subdistrictSelect, placeholder) {
  const available = locations[districtSelect.value] || [];
  fill(subdistrictSelect, available, placeholder);
  subdistrictSelect.disabled = !available.length;
}

const searchDistrict = document.querySelector('#district');
const searchSubdistrict = document.querySelector('#subdistrict');
searchDistrict.addEventListener('change', () => fillSubdistricts(searchDistrict, searchSubdistrict, 'Any subdistrict'));

const donorForm = document.querySelector('#donor-form');
const donorDistrict = donorForm.querySelector('.district-select');
const donorSubdistrict = donorForm.querySelector('.subdistrict-select');
donorDistrict.addEventListener('change', () => fillSubdistricts(donorDistrict, donorSubdistrict, 'Select subdistrict'));

function currentFilters() {
  return {
    bloodGroup: searchForm.elements.bloodGroup.value || '',
    district: searchForm.elements.district.value || '',
    subdistrict: searchForm.elements.subdistrict.value || ''
  };
}

function filtersKey(filters) {
  return JSON.stringify({
    bloodGroup: filters.bloodGroup || '',
    district: filters.district || '',
    subdistrict: filters.subdistrict || ''
  });
}

function readSessionValue(key) {
  try {
    return sessionStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeSessionValue(key, value) {
  try {
    sessionStorage.setItem(key, value);
  } catch {
    // Search still works when browser storage is unavailable or full.
  }
}

function parseSessionValue(key) {
  try {
    return JSON.parse(readSessionValue(key) || 'null');
  } catch {
    return null;
  }
}

function restoreLastSearch() {
  const filters = parseSessionValue(LAST_FILTERS_KEY);
  if (!filters || typeof filters !== 'object') return;

  const bloodGroup = searchForm.elements.bloodGroup;
  if (groups.includes(filters.bloodGroup)) bloodGroup.value = filters.bloodGroup;

  if (Object.hasOwn(locations, filters.district)) {
    searchDistrict.value = filters.district;
    fillSubdistricts(searchDistrict, searchSubdistrict, 'Any subdistrict');
    if ((locations[filters.district] || []).includes(filters.subdistrict)) {
      searchSubdistrict.value = filters.subdistrict;
    }
  }
}

function dateText(value) {
  return value
    ? `Last donated ${new Date(`${value}T00:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}`
    : 'Donation date not listed';
}

function eligibility(value) {
  if (!value) return 'Donation date needed';
  const nextEligible = new Date(`${value}T00:00:00`);
  nextEligible.setDate(nextEligible.getDate() + 90);
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  if (today >= nextEligible) return 'Eligible now';
  const days = Math.ceil((nextEligible - today) / 86400000);
  return `Available in ${days} day${days === 1 ? '' : 's'}`;
}

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, char => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  })[char]);
}

function contactMarkup(donor) {
  if (!donor.phone) {
    return '<div class="donor-contact"><p class="contact-private">Phone number not listed.</p></div>';
  }
  const raw = String(donor.phone);
  const digits = raw.replace(/\D/g, '');
  const tel = `${raw.trim().startsWith('+') ? '+' : ''}${digits}`;
  const whatsapp = digits.startsWith('0') ? `880${digits.slice(1)}` : digits;
  return `<div class="donor-contact"><p class="donor-phone"><strong>Phone / WhatsApp</strong><br><a href="tel:${tel}">${escapeHtml(raw)}</a></p><div class="contact-actions"><a class="contact-action" href="tel:${tel}">Call donor</a>${whatsapp ? `<a class="contact-action whatsapp-action" href="https://wa.me/${encodeURIComponent(whatsapp)}" target="_blank" rel="noopener">WhatsApp</a>` : ''}</div></div>`;
}

function render(donors, suffix = '') {
  resultSummary.textContent = donors.length
    ? `${donors.length} available donor${donors.length === 1 ? '' : 's'} found${suffix}`
    : `No available donors found${suffix}`;
  results.innerHTML = donors.length
    ? donors.map(donor => `<article class="donor-card"><span class="blood-tag">${escapeHtml(donor.bloodGroup)}</span><h3>${escapeHtml(donor.name)}</h3><p class="location">${escapeHtml(donor.district)} · ${escapeHtml(donor.subdistrict)}</p><div class="donor-bottom"><span>${dateText(donor.lastDonation)}</span><span class="availability">${eligibility(donor.lastDonation)}</span></div>${contactMarkup(donor)}</article>`).join('')
    : '<div class="empty">No donor matches these filters yet. Try a nearby district or another blood group.</div>';
}

async function loadDonors() {
  const filters = currentFilters();
  const matchingCache = parseSessionValue(LAST_RESULTS_KEY);
  const hasMatchingCache = matchingCache
    && Array.isArray(matchingCache.donors)
    && filtersKey(matchingCache.filters || {}) === filtersKey(filters);

  if (hasMatchingCache) {
    render(matchingCache.donors, ' · Checking for updates…');
  } else {
    resultSummary.textContent = 'Loading available donors…';
    results.innerHTML = '<div class="empty">Loading donor details…</div>';
  }

  const query = new URLSearchParams(filters);
  try {
    const response = await fetch(`/api/donors?${query}`);
    const data = await readApiJson(response);
    if (!Array.isArray(data)) throw new Error(data.message || 'The donor service returned an unexpected response.');

    render(data);
    writeSessionValue(LAST_RESULTS_KEY, JSON.stringify({ filters, donors: data }));
  } catch (error) {
    if (hasMatchingCache) {
      render(matchingCache.donors, ' · Showing saved results; latest refresh failed.');
      return;
    }
    resultSummary.textContent = 'Donor search could not be refreshed';
    results.innerHTML = `<div class="empty search-error" role="alert"><p>${escapeHtml(error.message || 'Unable to load donor details.')}</p><button class="search-button" id="retry-search" type="button">Try again</button></div>`;
    document.querySelector('#retry-search').addEventListener('click', loadDonors);
  }
}

searchForm.addEventListener('submit', event => {
  event.preventDefault();
  writeSessionValue(LAST_FILTERS_KEY, JSON.stringify(currentFilters()));
  loadDonors();
});
restoreLastSearch();

function pills(items) {
  return items.map(item => `<span class="type-pill">${item}</span>`).join('');
}

function updateCompatibility() {
  const group = document.querySelector('#compatibility-group').value || 'A+';
  const note = group === 'O-'
    ? '<p><strong>Emergency note:</strong> O− red cells can be used for all ABO/Rh types when appropriate.</p>'
    : group === 'O+'
      ? '<p><strong>O+ note:</strong> O+ red cells can be given to A+, B+, AB+, and O+.</p>'
      : '';
  document.querySelector('#compatibility-result').innerHTML = `<p><strong>${group} red cells may be given to:</strong><br>${pills(gives[group])}</p><p><strong>${group} can receive red cells from:</strong><br>${pills(receives[group])}</p>${note}<p style="font-size:11px">For red cells only. Hospitals perform formal typing and cross-matching before transfusion.</p>`;
}

document.querySelector('#compatibility-group').addEventListener('change', updateCompatibility);
document.querySelectorAll('.helper-tab').forEach(tab => tab.addEventListener('click', () => {
  document.querySelectorAll('.helper-tab').forEach(item => item.classList.toggle('active', item === tab));
  document.querySelectorAll('.helper-panel').forEach(panel => panel.classList.toggle('active', panel.id === tab.dataset.panel));
}));

donorForm.addEventListener('submit', async event => {
  event.preventDefault();
  const message = document.querySelector('#form-message');
  const button = donorForm.querySelector('button');
  button.disabled = true;
  button.textContent = 'Verifying and saving...';
  try {
    const payload = Object.fromEntries(new FormData(donorForm));
    payload.turnstileToken = await window.BloodlinkTurnstile.getToken('#turnstile-donor', 'donor_registration');
    await window.BloodlinkTurnstile.withTimeout(async signal => {
      const response = await fetch('/api/donors', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        signal
      });
      await readApiJson(response);
    }, 25000, 'The server took too long to reply. Check the donor directory before retrying, as your registration may already have succeeded.');
    message.className = 'form-message success';
    message.textContent = 'You’re in the directory. Searchers can see your phone number and contact you directly.';
    donorForm.reset();
    donorSubdistrict.disabled = true;
    loadDonors();
  } catch (error) {
    message.className = 'form-message error';
    message.textContent = error.message || 'Something went wrong. Please try again.';
  } finally {
    window.BloodlinkTurnstile.reset('#turnstile-donor');
    button.disabled = false;
    button.innerHTML = 'Add me to the directory <span>→</span>';
  }
});

document.querySelector('#donate').remove();
document.querySelectorAll('a[href="#donate"]').forEach(link => { link.href = 'register.html'; });
const urgentLink = document.createElement('a');
urgentLink.href = 'urgent.html';
urgentLink.textContent = 'Urgent needs';
document.querySelector('.nav nav').append(urgentLink);
loadDonors();
updateCompatibility();
