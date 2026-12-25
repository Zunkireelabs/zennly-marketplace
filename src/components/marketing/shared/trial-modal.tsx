/**
 * The "Book a demo" pop-up, opened by any [data-trial-open] link. Same fields, payload and mailto
 * fallback as the form on /businesses/demo, sent to /api/leads as a "demo" lead.
 * An HTML string because its script must run in pages rendered from strings.
 */
const option = ([value, label]: [string, string]) => `<option value="${value}">${label}</option>`;

function select(id: string, name: string, label: string, options: [string, string][], required = true): string {
  const optional = required ? "" : ' <span class="demo-form__optional">(optional)</span>';
  return `<div class="demo-form__field"><label for="${id}">${label}${optional}</label><select id="${id}" name="${name}"${required ? " required" : ""}><option value="" disabled selected>Select&hellip;</option>${options.map(option).join("")}</select></div>`;
}

function input(id: string, name: string, label: string, type: string, autocomplete: string, required = true): string {
  const optional = required ? "" : ' <span class="demo-form__optional">(optional)</span>';
  return `<div class="demo-form__field"><label for="${id}">${label}${optional}</label><input type="${type}" id="${id}" name="${name}" autocomplete="${autocomplete}"${required ? " required" : ""}></div>`;
}

const SCRIPT = `<script>
(function () {
  // Looked up on use, never kept: if React rebuilds the page (a browser extension edited it), this script does not run again.
  function byId(id) { return document.getElementById(id); }
  var lastFocus = null;

  function open() {
    var modal = byId('tf-modal'), form = byId('tf-form');
    lastFocus = document.activeElement;
    modal.classList.add('is-open'); modal.setAttribute('aria-hidden', 'false');
    document.documentElement.classList.add('tf-lock');
    if (window.__zennlyLenis) window.__zennlyLenis.stop();
    // On a phone, focusing a field opens the keyboard over the form.
    var touch = window.matchMedia('(max-width: 860px), (pointer: coarse)').matches;
    setTimeout(function () { (form.hidden || touch ? modal.querySelector('.tf-close') : form.querySelector('input')).focus(); }, 50);
  }
  function close() {
    var modal = byId('tf-modal');
    modal.classList.remove('is-open'); modal.setAttribute('aria-hidden', 'true');
    document.documentElement.classList.remove('tf-lock');
    if (window.__zennlyLenis) window.__zennlyLenis.start();
    if (lastFocus && lastFocus.focus) lastFocus.focus();
  }
  // Delegated, so buttons that come after this script in the page are covered too.
  document.addEventListener('click', function (e) {
    if (e.target.closest && e.target.closest('[data-trial-close]')) return close();
    var a = e.target.closest && e.target.closest('[data-trial-open]');
    if (!a) return;
    e.preventDefault();
    var scrim = document.getElementById('v2-nav-mobile-scrim'); if (scrim) scrim.click();
    open();
  });
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && byId('tf-modal').classList.contains('is-open')) close(); });
  if (location.hash === '#try-free' || location.hash === '#free-demo') open();

  document.addEventListener('submit', function (e) {
    var form = e.target;
    if (form.id !== 'tf-form') return;
    e.preventDefault();
    var btn = form.querySelector('.demo-form__submit'), btnText = btn.innerHTML;
    var f = form.elements;
    var lead = {
      form: 'demo',
      full_name: f.full_name.value.trim(),
      email: f.email.value.trim(),
      phone: f.phone.value.trim() || null,
      intake_source: 'Website',
      intake_account: window.location.pathname,
      custom_fields: {
        business_name: f.business_name.value.trim(),
        number_of_branches: f.number_of_branches.value,
        business_type: f.business_type.value,
        country: f.country.value.trim() || null,
        referral_source: f.referral_source.value || null,
        challenge: f.challenge.value.trim()
      }
    };
    btn.disabled = true; btn.textContent = 'Sending\\u2026';
    fetch('/api/leads', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(lead) })
      .then(function (r) {
        if (!r.ok) throw new Error('http-' + r.status);
        form.hidden = true; byId('tf-done').hidden = false; byId('tf-modal').querySelector('.tf-close').focus();
      })
      .catch(function () {
        btn.disabled = false; btn.innerHTML = btnText;
        var c = lead.custom_fields;
        var body = ['Name: ' + lead.full_name, 'Email: ' + lead.email, 'Phone: ' + (lead.phone || '-'), 'Business name: ' + c.business_name,
          'Business type: ' + c.business_type, 'Number of branches: ' + c.number_of_branches, 'Country: ' + (c.country || '-'),
          'How did you hear about us: ' + (c.referral_source || '-'), 'Biggest operational challenge: ' + c.challenge].join('\\n');
        window.location.href = 'mailto:info@zennly.io?subject=' + encodeURIComponent('Book a Demo - ' + c.business_name) + '&body=' + encodeURIComponent(body);
      });
  });
})();
</script>`;

export function trialModalHtml(): string {
  return `<div class="tf-modal" id="tf-modal" aria-hidden="true">
  <div class="tf-modal__backdrop" data-trial-close></div>
  <div class="demo-card tf-card" role="dialog" aria-modal="true" aria-labelledby="tf-title" data-lenis-prevent>
    <button type="button" class="tf-close" aria-label="Close" data-trial-close>&times;</button>
    <h2 class="demo-card__headline" id="tf-title">Book a demo</h2>
    <form class="demo-form tf-form" id="tf-form">
      <div class="demo-form__row">${input("tf-name", "full_name", "Full name", "text", "name")}${input("tf-business", "business_name", "Business name", "text", "organization")}</div>
      <div class="demo-form__row">${input("tf-email", "email", "Email address", "email", "email")}${input("tf-phone", "phone", "Phone", "tel", "tel", false)}</div>
      <div class="demo-form__row">${select("tf-branches", "number_of_branches", "Number of branches", [["1", "1"], ["2", "2"], ["3", "3"], ["4", "4"], ["5_plus", "5+"]])}${select("tf-business-type", "business_type", "Business type", [["spa_wellness", "Spa &amp; Wellness"], ["hair_nail_salon", "Hair &amp; Nail Salon"], ["tattoo_studio", "Tattoo Studio"], ["gym_fitness", "Gym / Fitness Studio"], ["physiotherapy", "Physiotherapy Clinic"], ["cleaning_service", "Cleaning Service"], ["other", "Other"]])}</div>
      <div class="demo-form__row">${input("tf-country", "country", "Country", "text", "country-name", false)}${select("tf-referral", "referral_source", "How did you hear about us?", [["google_search", "Google Search"], ["referral", "Referral from someone"], ["social_media", "Social Media"], ["business_directory", "Business Directory"], ["other", "Other"]], false)}</div>
      <div class="demo-form__field"><label for="tf-challenge">Biggest operational challenge right now</label><p class="demo-form__hint">This is how we configure your demo.</p><textarea id="tf-challenge" name="challenge" rows="3" required></textarea></div>
      <button type="submit" class="btn-primary demo-form__submit">Confirm my demo &rarr;</button>
    </form>
    <div class="tf-done" id="tf-done" role="status" hidden><div class="tf-done__tick" aria-hidden="true">&#10003;</div><h2 class="demo-card__headline">Your request is in.</h2><p class="demo-form__hint">Thanks. We&rsquo;ll reach out shortly to confirm a time for your demo.</p></div>
    <p class="demo-card__reassure">We don&rsquo;t share your information. Ever.</p>
  </div>
</div>
${SCRIPT}`;
}
