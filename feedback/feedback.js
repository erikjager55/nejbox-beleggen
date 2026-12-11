/*
 * Feedbackmodule investeringspagina Nèjbox.
 * Zichtbaar met ?feedback in de adresbalk (de keuze wordt in deze browser onthouden).
 * Na het juiste wachtwoord wordt een GitHub-toegangssleutel ontsleuteld (AES-GCM, PBKDF2),
 * waarmee de feedback als GitHub-issue wordt aangemaakt. Een GitHub Action laat Claude
 * de feedback in index.html verwerken en zet de wijziging direct live.
 */
(function () {
  'use strict';
  var REPO = 'erikjager55/nejbox-beleggen';
  var API = 'https://api.github.com/repos/' + REPO;
  var CONFIG_URL = 'feedback/config.json';
  var KEY_FLAG = 'nejbox-feedback-on';
  var KEY_TOKEN = 'nejbox-feedback-token';

  var params = new URLSearchParams(location.search);
  if (params.has('feedback')) { try { localStorage.setItem(KEY_FLAG, '1'); } catch (e) {} }
  if (params.has('geenfeedback')) { try { localStorage.removeItem(KEY_FLAG); } catch (e) {} return; }
  var on = false; try { on = localStorage.getItem(KEY_FLAG) === '1'; } catch (e) {}
  if (!on) return;

  /* ---------- crypto ---------- */
  function b64ToBytes(s) { var b = atob(s), u = new Uint8Array(b.length); for (var i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); return u; }
  async function decryptToken(cfg, password) {
    var enc = new TextEncoder();
    var base = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveKey']);
    var key = await crypto.subtle.deriveKey(
      { name: 'PBKDF2', salt: b64ToBytes(cfg.salt), iterations: cfg.iterations, hash: 'SHA-256' },
      base, { name: 'AES-GCM', length: 256 }, false, ['decrypt']);
    var plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b64ToBytes(cfg.iv) }, key, b64ToBytes(cfg.data));
    return new TextDecoder().decode(plain);
  }

  /* ---------- github ---------- */
  function gh(token, path, opts) {
    opts = opts || {};
    return fetch(API + path, {
      method: opts.method || 'GET',
      headers: { 'Authorization': 'Bearer ' + token, 'Accept': 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' },
      body: opts.body ? JSON.stringify(opts.body) : undefined,
      cache: 'no-store'
    }).then(function (r) {
      if (!r.ok) throw new Error('GitHub antwoordde met ' + r.status);
      return r.status === 204 ? null : r.json();
    });
  }

  /* ---------- ui ---------- */
  var css = '' +
    '#fbk-btn{position:fixed;right:20px;bottom:20px;z-index:2147483000;display:flex;align-items:center;gap:8px;height:48px;padding:0 20px;border:none;border-radius:24px;background:#132842;color:#fff;font:700 15px Heebo,Arial,sans-serif;box-shadow:0 6px 20px rgba(19,40,66,.3);cursor:pointer}' +
    '#fbk-btn:hover{background:#37A3DC}' +
    '#fbk-panel{position:fixed;right:20px;bottom:80px;z-index:2147483001;width:min(400px,calc(100vw - 40px));max-height:calc(100vh - 110px);overflow:auto;background:#fff;color:#132842;border-radius:8px;box-shadow:0 12px 40px rgba(19,40,66,.3);font:15px/1.5 Heebo,Arial,sans-serif;display:none}' +
    '#fbk-panel.open{display:block}' +
    '#fbk-panel header{display:flex;justify-content:space-between;align-items:center;padding:14px 18px;background:#132842;color:#fff;border-radius:8px 8px 0 0}' +
    '#fbk-panel header b{font-size:16px}#fbk-panel header button{background:none;border:none;color:#fff;font-size:22px;cursor:pointer;line-height:1}' +
    '#fbk-panel .fbk-body{padding:18px}' +
    '#fbk-panel label{display:block;font-weight:700;margin:0 0 6px}' +
    '#fbk-panel input,#fbk-panel textarea{width:100%;box-sizing:border-box;border:1px solid #B4BCC4;border-radius:4px;padding:10px 12px;font:inherit;color:#132842}' +
    '#fbk-panel textarea{min-height:140px;resize:vertical}' +
    '#fbk-panel .fbk-quote{margin:0 0 12px;padding:8px 12px;border-left:3px solid #37A3DC;background:#F5F7F9;font-size:14px;color:#41505C;white-space:pre-wrap}' +
    '#fbk-panel .fbk-go{margin-top:12px;width:100%;height:46px;border:none;border-radius:4px;background:#37A3DC;color:#fff;font:700 15px Heebo,Arial,sans-serif;cursor:pointer}' +
    '#fbk-panel .fbk-go:disabled{opacity:.5;cursor:default}' +
    '#fbk-panel .fbk-link{background:none;border:none;padding:0;margin-top:12px;color:#2A8CC2;text-decoration:underline;font:inherit;font-size:14px;cursor:pointer}' +
    '#fbk-panel .fbk-hint{font-size:13px;color:#5F6B76;margin:8px 0 0}' +
    '#fbk-panel .fbk-err{color:#B3261E;font-size:14px;margin:8px 0 0}' +
    '#fbk-panel .fbk-item{border-top:1px solid #E2E2E2;padding:10px 0;font-size:14px}' +
    '#fbk-panel .fbk-item:first-child{border-top:none}' +
    '#fbk-panel .fbk-st{display:inline-block;font-size:12px;font-weight:700;padding:1px 8px;border-radius:10px;margin-bottom:4px}' +
    '#fbk-panel .st-busy{background:#FFF3D6;color:#8A5A00}#fbk-panel .st-done{background:#DDF3E4;color:#1E6B3A}#fbk-panel .st-fail{background:#FBE0DE;color:#B3261E}';
  var style = document.createElement('style'); style.textContent = css; document.head.appendChild(style);

  var btn = document.createElement('button');
  btn.id = 'fbk-btn'; btn.type = 'button'; btn.textContent = '✎ Feedback geven';
  var panel = document.createElement('div'); panel.id = 'fbk-panel';
  panel.setAttribute('role', 'dialog'); panel.setAttribute('aria-label', 'Feedback op deze pagina');
  document.body.appendChild(btn); document.body.appendChild(panel);

  var token = null; try { token = sessionStorage.getItem(KEY_TOKEN); } catch (e) {}
  var selected = '';
  var pollTimer = null;

  function esc(s) { return String(s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function shell(inner) {
    panel.innerHTML = '<header><b>Feedback op deze pagina</b><button type="button" aria-label="Sluiten" data-close>&times;</button></header><div class="fbk-body">' + inner + '</div>';
    panel.querySelector('[data-close]').onclick = function () { panel.classList.remove('open'); };
  }

  function viewLogin(err) {
    shell('<form id="fbk-login"><label for="fbk-pw">Wachtwoord</label><input id="fbk-pw" type="password" autocomplete="current-password" required>' +
      (err ? '<p class="fbk-err">' + esc(err) + '</p>' : '') +
      '<button class="fbk-go" type="submit">Inloggen</button></form>');
    var f = panel.querySelector('#fbk-login'), pw = panel.querySelector('#fbk-pw');
    setTimeout(function () { pw.focus(); }, 30);
    f.onsubmit = async function (ev) {
      ev.preventDefault();
      f.querySelector('button').disabled = true;
      try {
        var cfg = await fetch(CONFIG_URL + '?t=' + Date.now(), { cache: 'no-store' }).then(function (r) { if (!r.ok) throw new Error('nocfg'); return r.json(); });
        if (!cfg.data) throw new Error('nocfg');
        token = await decryptToken(cfg, pw.value);
        try { sessionStorage.setItem(KEY_TOKEN, token); } catch (e) {}
        viewForm();
      } catch (e) {
        viewLogin(e.message === 'nocfg' ? 'De feedbackfunctie is nog niet geactiveerd.' : 'Dit wachtwoord klopt niet.');
      }
    };
  }

  function viewForm(msg) {
    shell((selected ? '<p class="fbk-hint" style="margin:0 0 4px">Over deze tekst:</p><div class="fbk-quote">' + esc(selected) + '</div>' : '') +
      '<form id="fbk-form"><label for="fbk-txt">Wat wilt u aangepast zien?</label>' +
      '<textarea id="fbk-txt" required placeholder="Bijvoorbeeld: vervang in de kop &lsquo;gunstig rendement&rsquo; door &lsquo;stabiel rendement&rsquo;."></textarea>' +
      '<p class="fbk-hint">Tip: selecteer eerst een stuk tekst op de pagina en klik dan op &lsquo;Feedback geven&rsquo;; die tekst wordt dan meegestuurd. De wijziging staat na enkele minuten live.</p>' +
      (msg ? '<p class="fbk-err">' + esc(msg) + '</p>' : '') +
      '<button class="fbk-go" type="submit">Versturen en doorvoeren</button></form>' +
      '<button type="button" class="fbk-link" data-hist>Mijn eerdere feedback en status bekijken</button><br>' +
      '<button type="button" class="fbk-link" data-undo>Laatste wijziging terugdraaien</button>');
    panel.querySelector('[data-hist]').onclick = viewHistory;
    panel.querySelector('[data-undo]').onclick = function () { send('', true); };
    var f = panel.querySelector('#fbk-form');
    setTimeout(function () { panel.querySelector('#fbk-txt').focus(); }, 30);
    f.onsubmit = function (ev) { ev.preventDefault(); send(panel.querySelector('#fbk-txt').value.trim(), false); };
  }

  async function send(text, undo) {
    if (!undo && !text) return;
    if (undo && !confirm('Weet u zeker dat u de laatst doorgevoerde wijziging wilt terugdraaien?')) return;
    var b = panel.querySelector('.fbk-go'); if (b) b.disabled = true;
    var title = undo ? '[Terugdraaien] Laatste wijziging' : '[Feedback] ' + text.replace(/\s+/g, ' ').slice(0, 70);
    var body = undo ? 'Verzoek om de laatst doorgevoerde feedbackwijziging terug te draaien.' :
      (selected ? '**Geselecteerde tekst op de pagina:**\n\n> ' + selected.replace(/\n/g, '\n> ') + '\n\n' : '') +
      '**Feedback:**\n\n' + text + '\n\n<sub>Verstuurd via de feedbackknop op ' + location.href.split('?')[0] + '</sub>';
    try {
      var issue = await gh(token, '/issues', { method: 'POST', body: { title: title, body: body } });
      selected = '';
      viewStatus(issue.number);
    } catch (e) {
      if (/401|403/.test(e.message)) { token = null; try { sessionStorage.removeItem(KEY_TOKEN); } catch (x) {} viewLogin('Uw sessie is verlopen. Log opnieuw in.'); }
      else viewForm('Versturen is niet gelukt (' + e.message + '). Probeer het opnieuw.');
    }
  }

  function statusOf(issue, comments) {
    var last = comments.length ? comments[comments.length - 1].body.replace(/\s*<sub>[\s\S]*?<\/sub>\s*/g, '').trim() : '';
    if (/^✅/.test(last)) return { cls: 'st-done', label: 'Doorgevoerd', text: last.replace(/^✅\s*/, '') };
    if (/^⚠/.test(last)) return { cls: 'st-fail', label: 'Niet gelukt', text: last.replace(/^⚠️?\s*/, '') };
    return { cls: 'st-busy', label: 'Wordt verwerkt', text: 'Claude past de pagina aan. Dit duurt meestal 2 tot 5 minuten.' };
  }

  async function viewStatus(num) {
    clearTimeout(pollTimer);
    try {
      var issue = await gh(token, '/issues/' + num);
      var comments = await gh(token, '/issues/' + num + '/comments?per_page=100');
      var st = statusOf(issue, comments);
      shell('<span class="fbk-st ' + st.cls + '">' + st.label + '</span><p style="margin:6px 0 0;white-space:pre-wrap">' + esc(st.text) + '</p>' +
        (st.cls === 'st-done' ? '<button class="fbk-go" type="button" data-reload>Pagina vernieuwen</button><p class="fbk-hint">Ziet u de wijziging nog niet? Wacht een halve minuut en vernieuw nogmaals.</p>' : '') +
        '<button type="button" class="fbk-link" data-new>Nieuwe feedback geven</button>');
      var r = panel.querySelector('[data-reload]'); if (r) r.onclick = function () { location.reload(); };
      panel.querySelector('[data-new]').onclick = function () { clearTimeout(pollTimer); viewForm(); };
      if (st.cls === 'st-busy') pollTimer = setTimeout(function () { viewStatus(num); }, 10000);
    } catch (e) {
      pollTimer = setTimeout(function () { viewStatus(num); }, 15000);
    }
  }

  async function viewHistory() {
    shell('<p>Laden&hellip;</p>');
    try {
      var list = await gh(token, '/issues?state=all&per_page=15&sort=created&direction=desc');
      list = list.filter(function (i) { return !i.pull_request && /^\[(Feedback|Terugdraaien)\]/.test(i.title); });
      var html = '';
      for (var i = 0; i < list.length; i++) {
        var it = list[i];
        var comments = it.comments ? await gh(token, '/issues/' + it.number + '/comments?per_page=100') : [];
        var st = statusOf(it, comments);
        html += '<div class="fbk-item"><span class="fbk-st ' + st.cls + '">' + st.label + '</span> <small>' + new Date(it.created_at).toLocaleString('nl-NL') + '</small><br>' + esc(it.title.replace(/^\[[^\]]+\]\s*/, '')) + '</div>';
      }
      shell((html || '<p>Nog geen feedback verstuurd.</p>') + '<button type="button" class="fbk-link" data-new>Terug</button>');
      panel.querySelector('[data-new]').onclick = function () { viewForm(); };
    } catch (e) { viewForm('Ophalen is niet gelukt.'); }
  }

  btn.addEventListener('mousedown', function () {
    var s = window.getSelection ? String(window.getSelection()).trim() : '';
    if (s) selected = s.slice(0, 1000);
  });
  btn.onclick = function () {
    if (panel.classList.contains('open')) { panel.classList.remove('open'); return; }
    panel.classList.add('open');
    if (token) viewForm(); else viewLogin();
  };
})();
