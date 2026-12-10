// Shared renderer for the group's company sites. Each site sets window.SITE before this script.
(function () {
  const S = window.SITE;
  const ICONS = {
    ship: '<path d="M3 17l2 4h14l2-4-9-3-9 3z"/><path d="M6 15V9h12v6"/><path d="M10 9V5h4v4"/>',
    anchor: '<circle cx="12" cy="5" r="2"/><path d="M12 7v14"/><path d="M5 13a7 7 0 0 0 14 0"/><path d="M8 11h8"/>',
    gear: '<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M4.9 19.1L7 17M17 7l2.1-2.1"/>',
    engine: '<rect x="4" y="8" width="13" height="9" rx="1"/><path d="M17 11h3v3h-3M7 8V5h6v3M2 11v3"/>',
    wrench: '<path d="M14.7 6.3a4 4 0 0 0-5.4 5.4L3 18l3 3 6.3-6.3a4 4 0 0 0 5.4-5.4l-2.5 2.5-2.5-.5-.5-2.5z"/>',
    box: '<path d="M3 7l9-4 9 4-9 4-9-4z"/><path d="M3 7v10l9 4 9-4V7"/><path d="M12 11v10"/>',
    globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/>',
    shield: '<path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6l8-3z"/><path d="M9 12l2 2 4-4"/>',
    doc: '<path d="M6 3h9l4 4v14H6z"/><path d="M15 3v4h4M9 12h7M9 16h7"/>',
    truck: '<path d="M2 7h11v9H2zM13 10h4l3 3v3h-7"/><circle cx="6" cy="18" r="2"/><circle cx="17" cy="18" r="2"/>',
    crane: '<path d="M6 21V4l12 3M6 7h12M18 7v6"/><path d="M16 13h4v3h-4zM3 21h8"/>',
    fire: '<path d="M12 3c1 4 5 5 5 10a5 5 0 0 1-10 0c0-3 2-4 2-6 2 1 3 2 3-4z"/>',
    radio: '<circle cx="12" cy="12" r="2"/><path d="M8.5 8.5a5 5 0 0 0 0 7M15.5 8.5a5 5 0 0 1 0 7M5.6 5.6a9 9 0 0 0 0 12.8M18.4 5.6a9 9 0 0 1 0 12.8"/>',
    filter: '<path d="M3 5h18l-7 8v6l-4 2v-8z"/>',
    pump: '<circle cx="10" cy="13" r="6"/><path d="M16 13h5M10 7V3h6"/><circle cx="10" cy="13" r="2"/>',
    bolt: '<path d="M13 2L4 14h7l-1 8 9-12h-7z"/>',
    paint: '<rect x="3" y="3" width="14" height="6" rx="1"/><path d="M17 6h3v6h-8v3M12 15h0v6"/>',
    clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
    users: '<circle cx="9" cy="8" r="3"/><path d="M3 20a6 6 0 0 1 12 0M16 4a3 3 0 0 1 0 6M21 20a6 6 0 0 0-4-5.6"/>'
  };
  const icon = (n) => `<div class="ic"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${ICONS[n] || ICONS.box}</svg></div>`;
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  const SHIP = `<svg class="ship" viewBox="0 0 600 220" fill="none" aria-hidden="true">
    <path d="M20 150 L70 200 H520 L585 150 Z" fill="${S.hullColor || '#1d2f4f'}" stroke="var(--accent)" stroke-width="2"/>
    <rect x="70" y="150" width="460" height="10" fill="var(--accent)" opacity=".85"/>
    <text x="300" y="185" text-anchor="middle" font-family="Inter, sans-serif" font-weight="900" font-size="22" letter-spacing="6" fill="#fff">${esc(S.hullText || '')}</text>
    <rect x="380" y="92" width="120" height="58" fill="#e9edf3"/><rect x="400" y="60" width="80" height="34" fill="#e9edf3"/>
    <g fill="#1d2f4f">${[0, 1, 2, 3, 4].map((i) => `<rect x="${388 + i * 22}" y="104" width="14" height="10" rx="2"/>`).join('')}${[0, 1, 2].map((i) => `<rect x="${410 + i * 22}" y="70" width="14" height="10" rx="2"/>`).join('')}</g>
    <rect x="440" y="30" width="8" height="32" fill="#c9ccd1"/>
    ${S.deck === 'crane' ? '<path d="M120 150 V70 L300 96 M120 80 H290 M290 96 V130" stroke="var(--accent)" stroke-width="5"/><circle cx="200" cy="130" r="22" stroke="#e9edf3" stroke-width="6"/>' : (S.deck === 'cargo' ? [0, 1, 2, 3, 4, 5].map((i) => `<rect x="${100 + i * 44}" y="${118 - (i % 2) * 18}" width="40" height="${32 + (i % 2) * 18}" fill="${['#c0392b', '#2e86c1', '#e8a33d', '#1e8449', '#7d3c98', '#d35400'][i]}" opacity=".9"/>`).join('') : '')}
  </svg>`;
  const WAVES = `<svg class="waves" viewBox="0 0 1440 140" preserveAspectRatio="none" aria-hidden="true"><path d="M0 70 C240 30 480 110 720 70 C960 30 1200 110 1440 70 V140 H0Z" fill="var(--accent)" opacity=".08"/><path d="M0 95 C240 60 480 130 720 95 C960 60 1200 130 1440 95 V140 H0Z" fill="var(--accent)" opacity=".12"/></svg>`;

  function section(sec, i) {
    let body = '';
    if (sec.type === 'cards') body = `<div class="grid">${sec.items.map((it) => `<div class="card">${icon(it.icon)}<h3>${esc(it.t)}</h3><p>${esc(it.d)}</p></div>`).join('')}</div>`;
    if (sec.type === 'steps') body = `<div class="steps">${sec.items.map((it) => `<div class="step"><h3>${esc(it.t)}</h3><p>${esc(it.d)}</p></div>`).join('')}</div>`;
    if (sec.type === 'chips') body = `<div class="chips">${sec.items.map((t) => `<span>${esc(t)}</span>`).join('')}</div>${sec.note ? `<p class="sub" style="margin-top:20px">${esc(sec.note)}</p>` : ''}`;
    if (sec.type === 'case') body = `<div class="case"><div><span class="badge">${esc(sec.badge)}</span><h3 style="font-size:26px;margin:14px 0 6px">${esc(sec.name)}</h3>${sec.price ? `<div class="price">${esc(sec.price)}</div>` : ''}<ul>${sec.items.map((t) => `<li>${esc(t)}</li>`).join('')}</ul></div><div>${S.photos?.case ? `<img class="case-photo" src="${S.photos.case}" alt="${esc(sec.name)}" loading="lazy">` : SHIP}</div></div>`;
    return `<section class="block${i % 2 ? ' alt' : ''}" id="${sec.id}"><div class="wrap"><div class="kicker">${esc(sec.kicker)}</div><h2>${esc(sec.title)}</h2>${sec.sub ? `<p class="sub">${esc(sec.sub)}</p>` : ''}${body}</div></section>`;
  }

  function render(lang) {
    const L = S.langs[lang];
    document.documentElement.lang = lang;
    document.title = L.metaTitle;
    const navLinks = L.sections.filter((s) => s.nav).map((s) => `<a href="#${s.id}">${esc(s.nav)}</a>`).join('') + `<a href="#contact">${esc(L.contact.nav)}</a>`;
    document.getElementById('root').innerHTML = `
      <div class="draft">${esc(L.draft)}</div>
      <header class="top"><div class="wrap">
        <a class="logo" href="#"><img src="${S.logo}" alt="">${esc(S.name)}</a>
        <nav class="menu">${navLinks}</nav>
        <div class="langs">${Object.keys(S.langs).map((k) => `<button type="button" data-l="${k}" class="${k === lang ? 'on' : ''}">${k.toUpperCase()}</button>`).join('')}</div>
        <a class="btn" href="#contact">${esc(L.hero.cta1)}</a>
      </div></header>
      <section class="hero${S.photos?.hero ? ' photo' : ''}"${S.photos?.hero ? ` style="--hero:url('${S.photos.hero}')"` : ''}><div class="wrap">
        <div class="kicker">${esc(L.hero.kicker)}</div>
        <h1>${esc(L.hero.title)}</h1>
        <p class="lead">${esc(L.hero.lead)}</p>
        <div class="actions"><a class="btn" href="#contact">${esc(L.hero.cta1)}</a><a class="btn ghost" href="#${L.sections[0].id}">${esc(L.hero.cta2)}</a></div>
        <div class="stats">${L.hero.stats.map(([b, s]) => `<div><b>${esc(b)}</b><span>${esc(s)}</span></div>`).join('')}</div>
      </div>${S.photos?.video ? `<video class="hero-video" src="${S.photos.video}" poster="${S.photos.hero || ''}" autoplay muted loop playsinline></video>` : ''}${S.photos?.hero ? '' : SHIP + WAVES}</section>
      ${S.photos?.gallery ? `<section class="gallery"><div class="wrap">${S.photos.gallery.map((src) => `<img src="${src}" alt="" loading="lazy">`).join('')}</div></section>` : ''}
      ${L.sections.map(section).join('')}
      <section class="block" id="contact"><div class="wrap">
        <div class="kicker">${esc(L.contact.kicker)}</div><h2>${esc(L.contact.title)}</h2><p class="sub">${esc(L.contact.sub)}</p>
        <div class="contact">
          <dl>${L.contact.items.map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join('')}</dl>
          <form class="req">
            <label>${esc(L.form.name)}<input name="name" required autocomplete="name"></label>
            <label>${esc(L.form.contact)}<input name="contact" required></label>
            ${L.form.topics ? `<label>${esc(L.form.topic)}<select name="topic">${L.form.topics.map((t) => `<option>${esc(t)}</option>`).join('')}</select></label>` : ''}
            <label>${esc(L.form.msg)}<textarea name="msg" required></textarea></label>
            <label class="agree"><input type="checkbox" required><span>${esc(L.form.agree)} <a href="#policy" data-policy>${esc(L.form.policy)}</a></span></label>
            <button class="btn" type="submit">${esc(L.form.send)}</button>
            <div class="ok" hidden>${esc(L.form.ok)}</div>
          </form>
        </div>
      </div></section>
      <footer class="bottom"><div class="wrap">
        <div><b>${esc(L.footer.legal)}</b>${L.footer.req.map((r) => `${esc(r)}<br>`).join('')}</div>
        <div><b>${esc(L.footer.docs)}</b><a href="#policy" data-policy>${esc(L.form.policy)}</a><br><a href="${esc(S.sister.href)}">${esc(L.footer.sister)}</a></div>
        <div><b>${esc(L.footer.group)}</b>${esc(L.footer.groupText)}<br>© ${new Date().getFullYear()} ${esc(S.name)}</div>
      </div></footer>
      ${localStorage.getItem('cookie-ok') ? '' : `<div class="cookie"><span>${esc(L.cookie)}</span><button class="btn" type="button" id="cookie-ok">✕</button></div>`}
      <dialog class="policy" id="policy"><h2>${esc(L.policy.title)}</h2>${L.policy.body.map((p) => `<p>${esc(p)}</p>`).join('')}<button class="btn" type="button" id="policy-close">OK</button></dialog>`;
    document.querySelectorAll('.langs button').forEach((b) => { b.onclick = () => { localStorage.setItem('lang', b.dataset.l); render(b.dataset.l); }; });
    document.querySelectorAll('[data-policy]').forEach((a) => { a.onclick = (e) => { e.preventDefault(); document.getElementById('policy').showModal(); }; });
    document.getElementById('policy-close').onclick = () => document.getElementById('policy').close();
    const ck = document.getElementById('cookie-ok');
    if (ck) ck.onclick = () => { localStorage.setItem('cookie-ok', '1'); ck.parentElement.remove(); };
    const form = document.querySelector('form.req');
    form.onsubmit = (e) => { e.preventDefault(); form.querySelector('.ok').hidden = false; form.reset(); };
  }

  document.documentElement.style.setProperty('--accent', S.accent);
  if (S.accentInk) document.documentElement.style.setProperty('--accent-ink', S.accentInk);
  const saved = localStorage.getItem('lang');
  render(S.langs[saved] ? saved : 'ru');
})();
