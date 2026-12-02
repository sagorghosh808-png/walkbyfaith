// Admin › Payment settings: password lock, several PayPal accounts (one
// active), card / Apple Pay / Google Pay through PayPal, Stripe, Binance,
// bank transfer and one "other" gateway. Saved in this browser (demo).
;(function () {
  const PASS = 'wbf-settings-pass'
  const box = document.getElementById('settings-body')
  let unlocked = false
  let st = getSettings()

  const sha = async (t) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode('wbf:' + t)))]
    .map((b) => b.toString(16).padStart(2, '0')).join('')
  // crypto.subtle only exists on https or localhost; on a plain-http LAN
  // address a simple fallback hash keeps the demo working.
  const hash = async (t) => {
    if (window.crypto && crypto.subtle) return sha(t)
    let h = 5381; for (const c of 'wbf:' + t) h = ((h << 5) + h + c.charCodeAt(0)) | 0
    return 'x' + (h >>> 0).toString(16)
  }

  const field = (label, path, opts = {}) => {
    const [k, ...rest] = path.split('.')
    let v = st[k]; for (const r of rest) v = v?.[r]
    const input = opts.select
      ? `<select class="inset" data-f="${path}">${opts.select.map((o) => `<option${o === v ? ' selected' : ''}>${o}</option>`).join('')}</select>`
      : opts.secret
        ? `<span class="secret"><input class="inset" type="password" autocomplete="off" data-f="${path}" value="${esc(v || '')}" placeholder="${opts.ph || ''}"><button type="button" class="gel sm eye">👁</button></span>`
        : `<input class="inset" ${opts.type ? `type="${opts.type}"` : ''} data-f="${path}" value="${esc(v || '')}" placeholder="${opts.ph || ''}">`
    return `<label class="${opts.wide ? 'wide' : ''}">${label}${input}</label>`
  }
  const toggle = (key) => `<label class="toggle"><input type="checkbox" data-on="${key}"${st[key].on ? ' checked' : ''}><span></span></label>`
  const block = (icon, title, key, body, note) => `<div class="gw">
      <div class="gw-top"><span class="gw-ico">${icon}</span><b>${title}</b>${key ? toggle(key) : ''}</div>
      ${note ? `<p class="hint gw-note">${note}</p>` : ''}${body || ''}</div>`

  function paypalAccounts() {
    const list = st.paypal.accounts
    return list.map((a, i) => `<div class="acct ${a.id === st.paypal.activeId ? 'live' : ''}">
        <div class="acct-top">
          <label class="radio"><input type="radio" name="activepp" value="${a.id}"${a.id === st.paypal.activeId ? ' checked' : ''}><span></span></label>
          <b>${esc(a.label || 'Untitled account')}</b>
          <span class="badge ${a.mode}">${a.mode}</span>
          ${a.id === st.paypal.activeId ? '<span class="badge on">RECEIVING</span>' : ''}
          <button type="button" class="gel sm red" data-del="${a.id}">Remove</button>
        </div>
        <div class="fields">
          ${field('Name (only you see this)', `paypal.accounts.${i}.label`, { ph: 'e.g. Main PayPal' })}
          ${field('Mode', `paypal.accounts.${i}.mode`, { select: ['sandbox', 'live'] })}
          ${field('Receiving email', `paypal.accounts.${i}.email`, { type: 'email', ph: 'you@example.com' })}
          ${field('Client ID', `paypal.accounts.${i}.clientId`, { ph: 'AYx…' })}
          ${field('Secret', `paypal.accounts.${i}.secret`, { secret: true, ph: 'E…' })}
        </div></div>`).join('') +
      (list.length < MAX_PAYPAL_ACCOUNTS
        ? `<button type="button" class="gel" id="addpp">+ Add PayPal account (${list.length}/${MAX_PAYPAL_ACCOUNTS})</button>`
        : `<p class="hint">Maximum of ${MAX_PAYPAL_ACCOUNTS} accounts reached.</p>`)
  }

  function draw() {
    if (!unlocked) return drawLock()
    const pp = st.paypal.accounts.find((a) => a.id === st.paypal.activeId)
    const viaPP = pp ? `Runs on the active PayPal account (<b>${esc(pp.label)}</b>).` : '⚠️ Needs an active PayPal account above.'
    box.innerHTML = `
      ${block('S', 'Stripe', 'stripe', `<p class="hint gw-note">⭐ Main gateway: shown first on every donation page. Card, Apple Pay and Google Pay all work inside Stripe Checkout.</p><div class="fields">
          ${field('Publishable key', 'stripe.publishableKey', { ph: 'pk_test_…' })}
          ${field('Mode', 'stripe.mode', { select: ['test', 'live'] })}
          ${field('Secret key', 'stripe.secretKey', { secret: true, ph: 'sk_test_…' })}
          ${field('Webhook signing secret', 'stripe.webhookSecret', { secret: true, ph: 'whsec_…' })}</div>`)}

      ${block('🅿️', 'PayPal', 'paypal', `
        <div class="fields">${field('Name shown at the top of PayPal checkout', 'paypal.brandName', { ph: 'WORK BY FAITH', wide: true })}</div>
        <h4 class="sub-h">PayPal accounts</h4>
        <p class="hint">Save up to ${MAX_PAYPAL_ACCOUNTS} accounts. Only the one switched on (●) receives new donations. Live mode needs Live credentials.</p>
        <div id="pplist">${paypalAccounts()}</div>`)}

      ${block('💳', 'Credit or debit card', 'card', '', 'Card payments through PayPal (Advanced Card Payments). ' + viaPP)}

      <div class="gw"><div class="gw-top"><span class="gw-ico">⚡</span><b>Express checkout</b></div>
        <p class="hint gw-note">${viaPP} Apple Pay only shows on Safari / Apple devices, and both need the live site on HTTPS with a verified domain.</p>
        <div class="mini"><span>🍎 Apple Pay</span>${toggle('applepay')}</div>
        <div class="mini"><span>G Google Pay</span>${toggle('googlepay')}</div></div>

      ${block('🪙', 'Binance Pay', 'binance', `<div class="fields">
          ${field('Binance Pay ID', 'binance.payId', { ph: '123456789' })}
          ${field('Wallet address', 'binance.wallet', { ph: 'T…' })}
          ${field('Network', 'binance.network', { select: ['USDT (TRC20)', 'USDT (BEP20)', 'USDT (ERC20)', 'BTC', 'BNB (BEP20)'] })}</div>`,
        'No automatic check: the gift stays <b>pending</b> until you mark it completed in Gifts.')}

      ${block('🏦', 'Bank transfer', 'bank', `<div class="fields">
          ${field('Account holder name', 'bank.holder', { wide: true })}
          ${field('Bank name', 'bank.bankName')}
          ${field('Account number', 'bank.account')}
          ${field('IBAN', 'bank.iban')}
          ${field('SWIFT / BIC', 'bank.swift')}</div>`,
        'No automatic check: donors see these details, and the invoice stays <b>pending</b> until you mark it completed once the money arrives.')}

      ${block('➕', 'Other payment gateway', 'other', `<div class="fields">
          ${field('Gateway name', 'other.name', { ph: 'e.g. Wise, Skrill, Payoneer' })}
          ${field('Account or receiving details', 'other.details', { ph: 'Email, account ID or instructions' })}</div>`)}

      <p class="warn">⚠️ Secrets give full access to your accounts. Never share this screen. They are hidden here and never shown on donor pages.</p>
      <div class="save-row">
        <button type="button" class="gel" id="lockbtn">🔒 Lock</button>
        <button type="button" class="gel" id="chpass">Change password</button>
        <span class="lcd" id="saved" style="visibility:hidden">SAVED ✓</span>
        <button type="button" class="gel gold" id="savegw">Save settings</button>
      </div>`
  }

  function drawLock() {
    const has = !!localStorage.getItem(PASS)
    box.innerHTML = `<div class="lockbox">
      <div class="padlock">🔒</div>
      <h3 class="engrave-dark">${has ? 'Payment settings are locked' : 'Create a settings password'}</h3>
      <p class="hint">${has ? 'Enter the password to see and change payment details.' : 'Payment details are protected by their own password (at least 6 characters).'}</p>
      <input class="inset" type="password" id="pw1" placeholder="Password" autocomplete="off">
      ${has ? '' : '<input class="inset" type="password" id="pw2" placeholder="Repeat password" autocomplete="off">'}
      <button class="gel gold" id="unlock">${has ? 'Unlock' : 'Create password'}</button>
      <p class="err" id="pwerr"></p></div>`
  }

  // Read every field on screen back into st.
  function collect() {
    box.querySelectorAll('[data-on]').forEach((c) => (st[c.dataset.on].on = c.checked))
    box.querySelectorAll('[data-f]').forEach((f) => {
      const parts = f.dataset.f.split('.'); let o = st
      for (let i = 0; i < parts.length - 1; i++) o = o[parts[i]]
      o[parts.at(-1)] = f.value.trim()
    })
    const r = box.querySelector('input[name=activepp]:checked'); if (r) st.paypal.activeId = r.value
  }

  function check() {
    const bad = [], s = st.stripe
    if (st.paypal.on && !st.paypal.accounts.some((a) => a.id === st.paypal.activeId)) bad.push('Turn on one PayPal account (●), or switch PayPal off.')
    st.paypal.accounts.forEach((a) => { if (a.secret && !a.clientId) bad.push(`${a.label}: add the Client ID with the secret.`) })
    if ((st.card.on || st.applepay.on || st.googlepay.on) && !st.paypal.accounts.some((a) => a.id === st.paypal.activeId)) bad.push('Card / Apple Pay / Google Pay need an active PayPal account.')
    if (s.publishableKey && !/^pk_(test|live)_/.test(s.publishableKey)) bad.push('Stripe publishable key must start with pk_test_ or pk_live_.')
    if (s.secretKey && !/^(sk|rk)_(test|live)_/.test(s.secretKey)) bad.push('Stripe secret key must start with sk_test_ or sk_live_.')
    if (s.webhookSecret && !/^whsec_/.test(s.webhookSecret)) bad.push('Stripe webhook secret must start with whsec_.')
    if (s.publishableKey && s.secretKey && s.publishableKey.split('_')[1] !== s.secretKey.split('_')[1]) bad.push('Stripe keys must both be test, or both live.')
    if (st.other.on && !st.other.name) bad.push('Give the other gateway a name.')
    return bad
  }

  box.addEventListener('click', async (e) => {
    const t = e.target
    if (t.closest('.eye')) {
      const b = t.closest('.eye'), i = b.previousElementSibling
      i.type = i.type === 'password' ? 'text' : 'password'; b.textContent = i.type === 'password' ? '👁' : '🙈'
    } else if (t.id === 'unlock') {
      const p1 = $('pw1').value, saved = localStorage.getItem(PASS)
      if (!saved) {
        if (p1.length < 6) return ($('pwerr').textContent = 'At least 6 characters.')
        if (p1 !== $('pw2').value) return ($('pwerr').textContent = 'The two passwords don’t match.')
        localStorage.setItem(PASS, await hash(p1))
      } else if ((await hash(p1)) !== saved) return ($('pwerr').textContent = 'Wrong password.')
      unlocked = true; st = getSettings(); draw()
    } else if (t.id === 'addpp') {
      collect()
      const used = new Set(st.paypal.accounts.map((a) => a.label)); let n = st.paypal.accounts.length + 1
      while (used.has('PayPal ' + n)) n++
      const id = 'pp' + Date.now()
      st.paypal.accounts.push({ id, label: 'PayPal ' + n, mode: 'sandbox', email: '', clientId: '', secret: '' })
      if (!st.paypal.activeId) st.paypal.activeId = id
      draw()
    } else if (t.dataset.del) {
      collect()
      const a = st.paypal.accounts.find((x) => x.id === t.dataset.del)
      if (!confirm(`Remove "${a.label}"? Its Client ID and Secret are deleted when you save.`)) return
      st.paypal.accounts = st.paypal.accounts.filter((x) => x.id !== a.id)
      if (st.paypal.activeId === a.id) st.paypal.activeId = ''
      draw()
    } else if (t.id === 'savegw') {
      collect()
      const bad = check()
      if (bad.length) return alert(bad.join('\n'))
      saveSettings(st)
      $('saved').style.visibility = 'visible'; setTimeout(() => $('saved') && ($('saved').style.visibility = 'hidden'), 1800)
      if (typeof render === 'function') render()
    } else if (t.id === 'lockbtn') {
      unlocked = false; draw()
    } else if (t.id === 'chpass') {
      const cur = prompt('Current password'); if (cur === null) return
      if ((await hash(cur)) !== localStorage.getItem(PASS)) return alert('Wrong password.')
      const nw = prompt('New password (at least 6 characters)'); if (!nw || nw.length < 6) return alert('At least 6 characters.')
      if (prompt('Repeat new password') !== nw) return alert('The two passwords don’t match.')
      localStorage.setItem(PASS, await hash(nw)); alert('Password changed.')
    }
  })
  box.addEventListener('change', (e) => {
    if (e.target.name === 'activepp') { collect(); draw() }
  })
  box.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.id?.startsWith('pw')) $('unlock').click() })
  draw()
})()
