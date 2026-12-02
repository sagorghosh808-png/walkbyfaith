// WALK BY FAITH payment server (Supabase Edge Function "api", deployed with --no-verify-jwt).
// Routes (POST unless noted):
//   /api/checkout          start a gift: Stripe Checkout, PayPal order/subscription, or a pending manual gift
//   /api/paypal-return     donor came back from PayPal: capture the order / confirm the subscription
//   /api/stripe-webhook    Stripe events (payment done, monthly renewals, cancellations)
//   /api/paypal-webhook    PayPal events (monthly renewals, cancellations)
//   /api/admin/secrets     admin: save secret keys      (GET: which ones are set)
//   /api/admin/cancel      admin: stop a monthly gift at Stripe / PayPal
//   /api/admin/test        admin: check the Stripe key and the active PayPal account
import { createClient } from 'npm:@supabase/supabase-js@2'

const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } })
const SITE = (Deno.env.get('SITE_URL') || 'https://walkbyfaith.online').replace(/\/$/, '')
const ALLOWED = [SITE, 'http://localhost:3100', 'http://127.0.0.1:3100', ...(Deno.env.get('EXTRA_ORIGINS') || '').split(',').filter(Boolean)]

const cors = (req: Request) => {
  const o = req.headers.get('origin') || ''
  return {
    'Access-Control-Allow-Origin': ALLOWED.includes(o) || /^http:\/\/192\.168\.\d+\.\d+:3100$/.test(o) ? o : SITE,
    'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    Vary: 'Origin',
  }
}
class HttpError extends Error { constructor(public status: number, msg: string) { super(msg) } }
const fail = (status: number, msg: string): never => { throw new HttpError(status, msg) }

// ---------- helpers ----------
async function getSecret(key: string) {
  const { data } = await db.from('secrets').select('value').eq('key', key).maybeSingle()
  return data?.value as string | undefined
}
async function setSecret(key: string, value: string) {
  if (!value) await db.from('secrets').delete().eq('key', key)
  else await db.from('secrets').upsert({ key, value, updated_at: new Date().toISOString() })
}
async function settings() {
  const { data } = await db.from('settings').select('data').eq('id', 1).single()
  return (data?.data || {}) as any
}
async function profileName(id: number) {
  const { data } = await db.from('profiles').select('data').eq('id', id).maybeSingle()
  return (data?.data?.name as string) || `Profile ${id}`
}
function siteBase(origin: string | null) {
  return origin && (ALLOWED.includes(origin) || /^http:\/\/192\.168\.\d+\.\d+:3100$/.test(origin)) ? origin : SITE
}

// ---------- Stripe (REST, form-encoded) ----------
function form(obj: Record<string, unknown>, prefix = '', out = new URLSearchParams()) {
  for (const [k, v] of Object.entries(obj)) {
    if (v === undefined || v === null) continue
    const key = prefix ? `${prefix}[${k}]` : k
    if (typeof v === 'object') form(v as Record<string, unknown>, key, out)
    else out.append(key, String(v))
  }
  return out
}
async function stripe(path: string, body?: Record<string, unknown>, method = body ? 'POST' : 'GET') {
  const key = await getSecret('stripe_secret_key')
  if (!key) fail(400, 'Stripe secret key is not set in Admin > Payment settings.')
  const r = await fetch('https://api.stripe.com/v1/' + path, {
    method, headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/x-www-form-urlencoded' },
    body: body ? form(body) : undefined,
  })
  const j = await r.json()
  if (!r.ok) fail(502, 'Stripe: ' + (j.error?.message || r.status))
  return j
}
async function hmacHex(secret: string, msg: string) {
  const k = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  return [...new Uint8Array(await crypto.subtle.sign('HMAC', k, new TextEncoder().encode(msg)))].map((b) => b.toString(16).padStart(2, '0')).join('')
}
function safeEq(a: string, b: string) {
  if (a.length !== b.length) return false
  let d = 0; for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i)
  return d === 0
}

// ---------- PayPal ----------
async function paypalAccount(id?: string) {
  const s = await settings()
  const acc = (s.paypal?.accounts || []).find((a: any) => a.id === (id || s.paypal?.activeId))
  if (!acc) fail(400, 'No active PayPal account.')
  const secret = await getSecret(`paypal:${acc.id}:secret`)
  if (!acc.clientId || !secret) fail(400, `PayPal account "${acc.label}" needs a Client ID and Secret.`)
  return { ...acc, secret, brand: s.paypal?.brandName || 'WALK BY FAITH', base: acc.mode === 'live' ? 'https://api-m.paypal.com' : 'https://api-m.sandbox.paypal.com' }
}
async function paypal(acc: any, path: string, body?: unknown, method = body ? 'POST' : 'GET') {
  const t = await fetch(acc.base + '/v1/oauth2/token', {
    method: 'POST', body: 'grant_type=client_credentials',
    headers: { Authorization: 'Basic ' + btoa(`${acc.clientId}:${acc.secret}`), 'Content-Type': 'application/x-www-form-urlencoded' },
  })
  const tj = await t.json()
  if (!t.ok) fail(502, 'PayPal login failed: ' + (tj.error_description || t.status))
  const r = await fetch(acc.base + path, {
    method, headers: { Authorization: `Bearer ${tj.access_token}`, 'Content-Type': 'application/json', Prefer: 'return=representation' },
    body: body ? JSON.stringify(body) : undefined,
  })
  const j = r.status === 204 ? {} : await r.json()
  if (!r.ok) fail(502, 'PayPal: ' + (j.details?.[0]?.description || j.message || r.status))
  return j
}
async function paypalPlan(acc: any, amount: string) {
  let product = await getSecret(`paypal:${acc.id}:product`)
  if (!product) {
    product = (await paypal(acc, '/v1/catalogs/products', { name: 'Walk by Faith donations', type: 'SERVICE', category: 'CHARITY' })).id
    await setSecret(`paypal:${acc.id}:product`, product!)
  }
  const key = `paypal:${acc.id}:plan:${amount}`
  let plan = await getSecret(key)
  if (!plan) {
    plan = (await paypal(acc, '/v1/billing/plans', {
      product_id: product, name: `Monthly gift $${amount}`, status: 'ACTIVE',
      billing_cycles: [{ frequency: { interval_unit: 'MONTH', interval_count: 1 }, tenure_type: 'REGULAR', sequence: 1, total_cycles: 0,
        pricing_scheme: { fixed_price: { value: amount, currency_code: 'USD' } } }],
      payment_preferences: { auto_bill_outstanding: true, payment_failure_threshold: 1 },
    })).id
    await setSecret(key, plan!)
  }
  return plan
}

// ---------- routes ----------
async function checkout(req: Request) {
  const b = await req.json()
  const s = await settings()
  const profile = Number(b.profile), amount = Math.round(Number(b.amount) * 100) / 100
  if (!(profile >= 1 && profile <= 50)) fail(400, 'Unknown profile.')
  if (!(amount >= 1 && amount <= 10000)) fail(400, 'Amount must be between $1 and $10,000.')
  const method = String(b.method), monthly = !!b.monthly
  const label: Record<string, string> = { stripe: 'Card (Stripe)', paypal: 'PayPal', binance: 'Binance Pay', bank: 'Bank transfer', other: s.other?.name || 'Other' }
  if (!label[method] || !s[method]?.on) fail(400, 'This payment method is not available.')
  if (monthly && !['stripe', 'paypal'].includes(method)) fail(400, 'Monthly giving works with card or PayPal.')

  const row = {
    profile, amount, method: label[method], monthly,
    name: String(b.name || 'Anonymous').slice(0, 40) || 'Anonymous',
    message: String(b.message || '').slice(0, 200),
    country: /^[A-Z]{2}$/.test(b.country) ? b.country : 'ZZ',
    source: String(b.source || 'direct').slice(0, 20),
    provider: method === 'stripe' || method === 'paypal' ? method : 'manual',
  }
  const { data: gift, error } = await db.from('gifts').insert(row).select('id, token').single()
  if (error) fail(500, error.message)

  const base = siteBase(req.headers.get('origin'))
  const back = `${base}/profile.html?id=${profile}`
  const pname = await profileName(profile)

  if (method === 'stripe') {
    const price = { currency: 'usd', unit_amount: Math.round(amount * 100), product_data: { name: `${monthly ? 'Monthly gift' : 'Gift'} to ${pname}` },
      ...(monthly ? { recurring: { interval: 'month' } } : {}) }
    const sess = await stripe('checkout/sessions', {
      mode: monthly ? 'subscription' : 'payment',
      line_items: { 0: { price_data: price, quantity: 1 } },
      success_url: `${back}&done=${gift.token}`, cancel_url: `${back}&cancelled=1`,
      client_reference_id: String(gift.id), metadata: { gift_id: gift.id },
      ...(monthly ? { subscription_data: { metadata: { gift_id: gift.id } } } : { submit_type: 'donate', payment_intent_data: { metadata: { gift_id: gift.id } } }),
    })
    await db.from('gifts').update({ provider_ref: sess.id }).eq('id', gift.id)
    return { redirect: sess.url }
  }
  if (method === 'paypal') {
    const acc = await paypalAccount()
    const ret = `${back}&gift=${gift.token}`, cancel = `${back}&cancelled=1`
    if (monthly) {
      const sub = await paypal(acc, '/v1/billing/subscriptions', {
        plan_id: await paypalPlan(acc, amount.toFixed(2)), custom_id: String(gift.id),
        application_context: { brand_name: acc.brand, user_action: 'SUBSCRIBE_NOW', shipping_preference: 'NO_SHIPPING', return_url: ret, cancel_url: cancel },
      })
      await db.from('gifts').update({ subscription_id: sub.id, paypal_account: acc.id }).eq('id', gift.id)
      return { redirect: sub.links.find((l: any) => l.rel === 'approve').href }
    }
    const order = await paypal(acc, '/v2/checkout/orders', {
      intent: 'CAPTURE',
      purchase_units: [{ custom_id: String(gift.id), description: `Gift to ${pname}`, amount: { currency_code: 'USD', value: amount.toFixed(2) } }],
      payment_source: { paypal: { experience_context: { brand_name: acc.brand, user_action: 'PAY_NOW', shipping_preference: 'NO_SHIPPING', return_url: ret, cancel_url: cancel } } },
    })
    await db.from('gifts').update({ provider_ref: order.id, paypal_account: acc.id }).eq('id', gift.id)
    return { redirect: order.links.find((l: any) => l.rel === 'payer-action').href }
  }
  return { token: gift.token, pending: true }
}

async function paypalReturn(req: Request) {
  const b = await req.json()
  const { data: g } = await db.from('gifts').select('*').eq('token', String(b.gift)).maybeSingle()
  if (!g || g.provider !== 'paypal') fail(404, 'Gift not found.')
  if (g.status === 'completed') return { token: g.token, status: 'completed' }
  const acc = await paypalAccount(g.paypal_account)
  if (g.monthly) {
    if (b.subscription && b.subscription !== g.subscription_id) fail(400, 'Subscription does not match.')
    const sub = await paypal(acc, `/v1/billing/subscriptions/${g.subscription_id}`)
    if (['ACTIVE', 'APPROVED'].includes(sub.status)) await db.from('gifts').update({ status: 'completed' }).eq('id', g.id)
    return { token: g.token, status: ['ACTIVE', 'APPROVED'].includes(sub.status) ? 'completed' : 'pending' }
  }
  if (b.order && b.order !== g.provider_ref) fail(400, 'Order does not match.')
  const cap = await paypal(acc, `/v2/checkout/orders/${g.provider_ref}/capture`, {})
  const ok = cap.status === 'COMPLETED'
  await db.from('gifts').update({ status: ok ? 'completed' : 'failed' }).eq('id', g.id)
  return { token: g.token, status: ok ? 'completed' : 'failed' }
}

async function stripeWebhook(req: Request) {
  const body = await req.text()
  const secret = await getSecret('stripe_webhook_secret')
  if (!secret) fail(400, 'Webhook secret not set.')
  const sig = Object.fromEntries((req.headers.get('stripe-signature') || '').split(',').map((p) => p.split('=') as [string, string]))
  const parts = (req.headers.get('stripe-signature') || '').split(',').filter((p) => p.startsWith('v1=')).map((p) => p.slice(3))
  const expected = await hmacHex(secret!, `${sig.t}.${body}`)
  if (!sig.t || Math.abs(Date.now() / 1000 - Number(sig.t)) > 600 || !parts.some((p) => safeEq(p, expected))) fail(400, 'Bad signature.')
  const ev = JSON.parse(body), o = ev.data.object

  if (ev.type === 'checkout.session.completed' || ev.type === 'checkout.session.async_payment_succeeded') {
    const paid = o.payment_status === 'paid' || o.payment_status === 'no_payment_required'
    await db.from('gifts').update({ status: paid ? 'completed' : 'pending', subscription_id: o.subscription || null }).eq('provider_ref', o.id)
  } else if (ev.type === 'checkout.session.expired' || ev.type === 'checkout.session.async_payment_failed') {
    await db.from('gifts').update({ status: 'failed' }).eq('provider_ref', o.id).eq('status', 'pending')
  } else if (ev.type === 'invoice.paid' && o.billing_reason === 'subscription_cycle') {
    const subId = o.subscription || o.parent?.subscription_details?.subscription
    const { data: parent } = await db.from('gifts').select('*').eq('subscription_id', subId).is('parent_id', null).maybeSingle()
    if (parent) await db.from('gifts').upsert({
      profile: parent.profile, name: parent.name, amount: o.amount_paid / 100, method: parent.method, country: parent.country, source: parent.source,
      status: 'completed', monthly: true, parent_id: parent.id, provider: 'stripe', provider_ref: o.id, subscription_id: subId,
    }, { onConflict: 'provider_ref', ignoreDuplicates: true })
  } else if (ev.type === 'customer.subscription.deleted') {
    await db.from('gifts').update({ cancelled_at: new Date().toISOString() }).eq('subscription_id', o.id).is('parent_id', null).is('cancelled_at', null)
  }
  return { received: true }
}

async function paypalWebhook(req: Request) {
  const ev = await req.json()
  const s = await settings()
  const h = (k: string) => req.headers.get(k)
  let verified = false
  for (const a of (s.paypal?.accounts || []).filter((x: any) => x.webhookId)) {
    try {
      const acc = await paypalAccount(a.id)
      const v = await paypal(acc, '/v1/notifications/verify-webhook-signature', {
        auth_algo: h('paypal-auth-algo'), cert_url: h('paypal-cert-url'), transmission_id: h('paypal-transmission-id'),
        transmission_sig: h('paypal-transmission-sig'), transmission_time: h('paypal-transmission-time'), webhook_id: a.webhookId, webhook_event: ev,
      })
      if (v.verification_status === 'SUCCESS') { verified = true; break }
    } catch (_) { /* try the next account */ }
  }
  if (!verified) fail(400, 'Bad signature.')
  const o = ev.resource || {}
  if (ev.event_type === 'PAYMENT.SALE.COMPLETED' && o.billing_agreement_id) {
    const { data: parent } = await db.from('gifts').select('*').eq('subscription_id', o.billing_agreement_id).is('parent_id', null).maybeSingle()
    if (!parent) return { received: true }
    if (!parent.provider_ref) {
      // First month: it belongs to the gift the donor started.
      await db.from('gifts').update({ provider_ref: o.id, status: 'completed' }).eq('id', parent.id)
    } else if (parent.provider_ref !== o.id) {
      await db.from('gifts').upsert({
        profile: parent.profile, name: parent.name, amount: Number(o.amount?.total || parent.amount), method: parent.method, country: parent.country, source: parent.source,
        status: 'completed', monthly: true, parent_id: parent.id, provider: 'paypal', provider_ref: o.id, subscription_id: parent.subscription_id, paypal_account: parent.paypal_account,
      }, { onConflict: 'provider_ref', ignoreDuplicates: true })
    }
  } else if (['BILLING.SUBSCRIPTION.CANCELLED', 'BILLING.SUBSCRIPTION.EXPIRED', 'BILLING.SUBSCRIPTION.SUSPENDED'].includes(ev.event_type)) {
    await db.from('gifts').update({ cancelled_at: new Date().toISOString() }).eq('subscription_id', o.id).is('parent_id', null).is('cancelled_at', null)
  }
  return { received: true }
}

async function requireAdmin(req: Request) {
  const jwt = (req.headers.get('authorization') || '').replace(/^Bearer /, '')
  const { data } = await db.auth.getUser(jwt)
  const email = data?.user?.email
  if (!email) fail(401, 'Please log in.')
  const { data: a } = await db.from('admins').select('email').ilike('email', email!).maybeSingle()
  if (!a) fail(403, 'Not an admin.')
}
const SECRET_KEYS = /^(stripe_secret_key|stripe_webhook_secret|paypal:[\w-]{1,40}:secret)$/
async function adminSecrets(req: Request) {
  await requireAdmin(req)
  if (req.method === 'POST') {
    const b = await req.json()
    for (const [k, v] of Object.entries(b.set || {})) {
      if (!SECRET_KEYS.test(k)) fail(400, 'Unknown key ' + k)
      const val = String(v).trim()
      if (k === 'stripe_secret_key' && val && !/^(sk|rk)_(test|live)_/.test(val)) fail(400, 'Stripe secret key must start with sk_test_ or sk_live_.')
      if (k === 'stripe_webhook_secret' && val && !/^whsec_/.test(val)) fail(400, 'Webhook secret must start with whsec_.')
      await setSecret(k, val)
    }
  }
  const { data } = await db.from('secrets').select('key, value')
  const out: Record<string, string> = {}
  for (const r of data || []) if (SECRET_KEYS.test(r.key)) out[r.key] = '••••' + r.value.slice(-4)
  return out
}
async function adminCancel(req: Request) {
  await requireAdmin(req)
  const { giftId } = await req.json()
  const { data: g } = await db.from('gifts').select('*').eq('id', giftId).maybeSingle()
  if (!g || !g.monthly) fail(404, 'Monthly gift not found.')
  if (g.subscription_id && g.provider === 'stripe') await stripe(`subscriptions/${g.subscription_id}`, undefined, 'DELETE')
  if (g.subscription_id && g.provider === 'paypal') await paypal(await paypalAccount(g.paypal_account), `/v1/billing/subscriptions/${g.subscription_id}/cancel`, { reason: 'Cancelled by Walk by Faith admin' })
  await db.from('gifts').update({ cancelled_at: new Date().toISOString() }).eq('id', g.id)
  return { ok: true }
}
async function adminTest(req: Request) {
  await requireAdmin(req)
  const out: Record<string, string> = {}
  try { const bal = await stripe('balance'); out.stripe = `OK (${bal.livemode ? 'LIVE' : 'TEST'} mode)` } catch (e) { out.stripe = (e as Error).message }
  try { const acc = await paypalAccount(); await paypal(acc, '/v1/catalogs/products?page_size=1'); out.paypal = `OK (${acc.label}, ${acc.mode})` } catch (e) { out.paypal = (e as Error).message }
  return out
}

const ROUTES: Record<string, (r: Request) => Promise<unknown>> = {
  checkout, 'paypal-return': paypalReturn, 'stripe-webhook': stripeWebhook, 'paypal-webhook': paypalWebhook,
  'admin/secrets': adminSecrets, 'admin/cancel': adminCancel, 'admin/test': adminTest,
}

Deno.serve(async (req) => {
  const headers = { ...cors(req), 'Content-Type': 'application/json' }
  if (req.method === 'OPTIONS') return new Response('ok', { headers })
  const route = new URL(req.url).pathname.replace(/^.*?\/api\/?/, '').replace(/\/$/, '')
  const fn = ROUTES[route]
  if (!fn) return new Response(JSON.stringify({ error: 'Not found' }), { status: 404, headers })
  try {
    return new Response(JSON.stringify(await fn(req)), { headers })
  } catch (e) {
    const status = e instanceof HttpError ? e.status : 500
    if (status === 500) console.error(e)
    return new Response(JSON.stringify({ error: (e as Error).message }), { status, headers })
  }
})
