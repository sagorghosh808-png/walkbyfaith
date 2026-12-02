// Admin › Payment settings. Public settings (on/off, PayPal client IDs, bank
// details) are saved in the settings table. Secret keys go to the payment
// server, which keeps them in a table nobody else can read: this page only
// ever shows their last 4 characters.
;(function () {
  const box = document.getElementById('settings-body')
  let st, secrets = {}
  const HOOK = `${SB_URL}/functions/v1/api`

  const field = (label, path, opts = {}) => {
    const [k, ...rest] = path.split('.')
    let v = st[k]; for (const r of rest) v = v?.[r]
    const input = opts.select
      ? `<select class="inset" data-f="${path}">${opts.select.map((o) => `<option${o === v ? ' selected' : ''}>${o}</option>`).join('')}</select>`
      : `<input class="inset" ${opts.type ? `type="${opts.type}"` : ''} data-f="${path}" value="${esc(v || '')}" placeholder="${opts.ph || ''}">`
    return `<label class="${opts.wide ? 'wide' : ''}">${label}${input}</label>`
  }
  // A secret box: empty means "keep what is saved".
  const secret = (label, key, ph) => `<label>${label}
      <span class="secret"><input class="inset" type="password" autocomplete="off" data-s="${key}" placeholder="${secrets[key] ? 'Saved ' + secrets[key] + ' · type to replace' : ph}"><button type="button" class="gel sm eye">👁</button></span></label>`
  const toggle = (key) => `<label class="toggle"><input type="checkbox" data-on="${key}"${st[key].on ? ' checked' : ''}><span></span></label>`
  const block = (icon, title, key, body, note) => `<div class="gw">
      <div class="gw-top"><span class="gw-ico">${icon}</span><b>${title}</b>${key ? toggle(key) : ''}</div>
      ${note ? `<p class="hint gw-note">${note}</p>` : ''}${body || ''}</div>`
  const copy = (text) => `<code class="copy" title="Click to copy">${text}</code>`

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
          ${secret('Secret', `paypal:${a.id}:secret`, 'E…')}
          ${field('Webhook ID (for monthly renewals)', `paypal.accounts.${i}.webhookId`, { ph: 'e.g. 8PT597110X687430LKGECATA' })}
        </div></div>`).join('') +
      (list.length < MAX_PAYPAL_ACCOUNTS
        ? `<button type="button" class="gel" id="addpp">+ Add PayPal account (${list.length}/${MAX_PAYPAL_ACCOUNTS})</button>`
        : `<p class="hint">Maximum of ${MAX_PAYPAL_ACCOUNTS} accounts reached.</p>`)
  }

  function draw() {
    box.innerHTML = `
      ${block('💳', 'Stripe · Card, Apple Pay, Google Pay', 'stripe', `<div class="fields">
          ${secret('Secret key', 'stripe_secret_key', 'sk_live_… or sk_test_…')}
          ${secret('Webhook signing secret', 'stripe_webhook_secret', 'whsec_…')}</div>
        <p class="hint gw-note">Stripe → Developers → Webhooks → <b>Add endpoint</b>. URL: ${copy(HOOK + '/stripe-webhook')}<br>
          Events: <b>checkout.session.completed</b>, <b>checkout.session.expired</b>, <b>invoice.paid</b>, <b>customer.subscription.deleted</b>. Then paste its signing secret above.</p>`,
        '⭐ Main gateway, shown first. Donors pay on Stripe’s secure page; Apple Pay / Google Pay appear there automatically.')}

      ${block('🅿️', 'PayPal', 'paypal', `
        <div class="fields">${field('Name shown at the top of PayPal checkout', 'paypal.brandName', { ph: 'WALK BY FAITH', wide: true })}</div>
        <h4 class="sub-h">PayPal accounts</h4>
        <p class="hint">Save up to ${MAX_PAYPAL_ACCOUNTS} accounts. Only the one switched on (●) receives new donations. Get Client ID + Secret at developer.paypal.com → Apps &amp; Credentials (Live tab for real money).<br>
          For monthly renewals add a webhook there with URL ${copy(HOOK + '/paypal-webhook')} and events <b>Payment sale completed</b> and <b>Billing subscription cancelled</b>, then paste its Webhook ID.</p>
        <div id="pplist">${paypalAccounts()}</div>`)}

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
        'No automatic check: donors see these details, and the gift stays <b>pending</b> until you mark it completed.')}

      ${block('➕', 'Other payment gateway', 'other', `<div class="fields">
          ${field('Gateway name', 'other.name', { ph: 'e.g. Wise, Skrill, Payoneer' })}
          ${field('Account or receiving details', 'other.details', { ph: 'Email, account ID or instructions' })}</div>`)}

      <p class="warn">🔐 Secret keys are stored on the server and never shown again (only the last 4 characters). Leave a secret box empty to keep the saved one.</p>
      <div class="save-row">
        <span class="lcd" id="testout"></span>
        <button type="button" class="gel" id="testgw">🔌 Test connection</button>
        <span class="lcd" id="saved" style="visibility:hidden">SAVED ✓</span>
        <button type="button" class="gel gold" id="savegw">Save settings</button>
      </div>`
  }

  // Read every field on screen back into st; return secrets that were typed.
  function collect() {
    box.querySelectorAll('[data-on]').forEach((c) => (st[c.dataset.on].on = c.checked))
    box.querySelectorAll('[data-f]').forEach((f) => {
      const parts = f.dataset.f.split('.'); let o = st
      for (let i = 0; i < parts.length - 1; i++) o = o[parts[i]]
      o[parts.at(-1)] = f.value.trim()
    })
    const r = box.querySelector('input[name=activepp]:checked'); if (r) st.paypal.activeId = r.value
    const typed = {}
    box.querySelectorAll('[data-s]').forEach((i) => { if (i.value.trim()) typed[i.dataset.s] = i.value.trim() })
    return typed
  }

  function check(typed) {
    const bad = []
    const has = (k) => typed[k] || secrets[k]
    if (st.stripe.on && !has('stripe_secret_key')) bad.push('Stripe needs its secret key.')
    if (typed.stripe_secret_key && !/^(sk|rk)_(test|live)_/.test(typed.stripe_secret_key)) bad.push('Stripe secret key must start with sk_test_ or sk_live_.')
    if (typed.stripe_webhook_secret && !/^whsec_/.test(typed.stripe_webhook_secret)) bad.push('Webhook secret must start with whsec_.')
    if (st.paypal.on) {
      const a = st.paypal.accounts.find((x) => x.id === st.paypal.activeId)
      if (!a) bad.push('Turn on one PayPal account (●), or switch PayPal off.')
      else if (!a.clientId || !has(`paypal:${a.id}:secret`)) bad.push(`${a.label}: needs Client ID and Secret.`)
    }
    if (st.other.on && !st.other.name) bad.push('Give the other gateway a name.')
    return bad
  }

  async function loadSecrets() { try { secrets = await api('admin/secrets') } catch (e) { secrets = {}; console.warn(e) } }

  box.addEventListener('click', async (e) => {
    const t = e.target
    if (t.closest('.eye')) {
      const b = t.closest('.eye'), i = b.previousElementSibling
      i.type = i.type === 'password' ? 'text' : 'password'; b.textContent = i.type === 'password' ? '👁' : '🙈'
    } else if (t.classList.contains('copy')) {
      navigator.clipboard && navigator.clipboard.writeText(t.textContent); t.classList.add('ok'); setTimeout(() => t.classList.remove('ok'), 900)
    } else if (t.id === 'addpp') {
      collect()
      const used = new Set(st.paypal.accounts.map((a) => a.label)); let n = st.paypal.accounts.length + 1
      while (used.has('PayPal ' + n)) n++
      const id = 'pp' + Date.now()
      st.paypal.accounts.push({ id, label: 'PayPal ' + n, mode: 'live', email: '', clientId: '', webhookId: '' })
      if (!st.paypal.activeId) st.paypal.activeId = id
      draw()
    } else if (t.dataset.del) {
      collect()
      const a = st.paypal.accounts.find((x) => x.id === t.dataset.del)
      if (!confirm(`Remove "${a.label}"? Its secret is deleted when you save.`)) return
      st.paypal.accounts = st.paypal.accounts.filter((x) => x.id !== a.id)
      st._removed = [...(st._removed || []), a.id]
      if (st.paypal.activeId === a.id) st.paypal.activeId = ''
      draw()
    } else if (t.id === 'savegw') {
      const typed = collect()
      const bad = check(typed)
      if (bad.length) return alert(bad.join(' • '))
      t.disabled = true
      try {
        const removed = st._removed || []; delete st._removed
        for (const id of removed) typed[`paypal:${id}:secret`] = ''
        if (Object.keys(typed).length) secrets = await api('admin/secrets', { set: typed })
        await saveSettings(st)
        st = getSettings(); draw()
        $('saved').style.visibility = 'visible'; setTimeout(() => $('saved') && ($('saved').style.visibility = 'hidden'), 1800)
      } catch (err) { alert('Not saved: ' + err.message) }
      t.disabled = false
    } else if (t.id === 'testgw') {
      $('testout').textContent = 'testing…'
      try {
        const r = await api('admin/test', {})
        $('testout').textContent = `Stripe: ${r.stripe} · PayPal: ${r.paypal}`
      } catch (err) { $('testout').textContent = err.message }
    }
  })
  box.addEventListener('change', (e) => {
    if (e.target.name === 'activepp') { collect(); draw() }
  })
  window.addEventListener('wbf-ready', async () => { st = getSettings(); await loadSecrets(); draw() })
})()
