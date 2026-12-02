// WALK BY FAITH: shared data. Profiles, settings, gifts and traffic live in
// Supabase; payments go through the "api" Edge Function (Stripe / PayPal).
// Pages load supabase-js first, then this file, then call loadSite().

const SB_URL = 'https://bqzjckcqudtcpgplxgtw.supabase.co'
const SB_KEY = 'sb_publishable_R4nmDX2yVzjsM7APlZsaiQ_0m2Ugfpd' // public key, safe in the browser
const sb = window.supabase.createClient(SB_URL, SB_KEY)

const PROFILES = [
  { id: 1, name: 'Profile 1', tag: 'Hope & Prayer', img: 'assets/img/sacred-heart.jpg', look: 'dawn', pal: 'rose',
    verse: '“For we walk by faith, not by sight.” 2 Corinthians 5:7',
    about: 'Daily prayers and gentle words for anyone who needs a little hope today.', goal: 2000 },
  { id: 2, name: 'Profile 2', tag: 'Light in the Night', img: 'assets/img/holy-bible.jpg', look: 'dawn', pal: 'plum',
    verse: '“Your word is a lamp to my feet.” Psalm 119:105',
    about: 'Evening verses and quiet videos that bring peace before sleep.', goal: 1500 },
  { id: 3, name: 'Profile 3', tag: 'The Good Shepherd', img: 'assets/img/cross-sunrise.jpg', look: 'dawn', pal: 'forest',
    verse: '“The Lord is my shepherd; I shall not want.” Psalm 23:1',
    about: 'Stories of care and guidance, shared with families around the world.', goal: 3000 },
  { id: 4, name: 'Profile 4', tag: 'Harvest of Hope', img: 'assets/img/archangel.jpg', look: 'dawn', pal: 'ocean',
    verse: '“Whoever sows generously will also reap generously.” 2 Corinthians 9:6',
    about: 'Encouragement about giving, gratitude and growing in kindness.', goal: 1200 },
  { id: 5, name: 'Profile 5', tag: 'Wings of Faith', img: 'assets/img/trumpet-angel.jpg', look: 'dawn',
    verse: '“They will soar on wings like eagles.” Isaiah 40:31',
    about: 'Uplifting messages for hard days: strength, courage and new beginnings.', goal: 2500 },
]
const PROFILE_KEYS = ['name', 'headline', 'tag', 'about', 'verse', 'goal', 'showGoal', 'goalFrom']

// Payment gateways. Stripe Checkout covers cards, Apple Pay and Google Pay.
const GATEWAYS = [
  { key: 'stripe', label: 'Card / Apple Pay / Google Pay', icon: '💳' },
  { key: 'paypal', label: 'PayPal', icon: '🅿️' },
  { key: 'binance', label: 'Binance Pay', icon: '🪙' },
  { key: 'bank', label: 'Bank transfer', icon: '🏦' },
  { key: 'other', label: 'Other', icon: '➕' },
]
const AUTO = ['stripe', 'paypal'] // money is confirmed automatically; the rest wait as "pending"
const MAX_PAYPAL_ACCOUNTS = 20
const DEFAULT_SETTINGS = {
  stripe: { on: false, publishableKey: '' },
  paypal: { on: false, brandName: '', activeId: '', accounts: [] },
  binance: { on: false, payId: '', wallet: '', network: 'USDT (TRC20)' },
  bank: { on: false, holder: '', bankName: '', account: '', iban: '', swift: '' },
  other: { on: false, name: '', details: '' },
}
let SETTINGS = structuredClone(DEFAULT_SETTINGS)

function mergeSettings(s) {
  const out = {}
  for (const k in DEFAULT_SETTINGS) out[k] = { ...DEFAULT_SETTINGS[k], ...((s || {})[k] || {}) }
  return out
}
const getSettings = () => structuredClone(SETTINGS)
const gatewayLabel = (g, s) => (g.key === 'other' ? s.other.name || 'Other' : g.label)
function enabledGateways() {
  const s = SETTINGS
  return GATEWAYS.filter((g) => s[g.key].on && (g.key !== 'other' || s.other.name)).map((g) => ({ ...g, label: gatewayLabel(g, s) }))
}

// Load profile text and payment settings from the database.
async function loadSite() {
  const [p, s] = await Promise.all([sb.from('profiles').select('id, data'), sb.from('settings').select('data').eq('id', 1).maybeSingle()])
  for (const row of p.data || []) {
    const prof = PROFILES.find((x) => x.id === row.id)
    if (prof) for (const k of PROFILE_KEYS) if (k in row.data) prof[k] = row.data[k]
  }
  SETTINGS = mergeSettings(s.data && s.data.data)
}
async function saveProfile(id, data) {
  const prof = PROFILES.find((p) => p.id === id)
  const cur = {}; for (const k of PROFILE_KEYS) if (prof[k] !== undefined) cur[k] = prof[k]
  const next = { ...cur, ...data }
  const { error } = await sb.from('profiles').upsert({ id, data: next, updated_at: new Date().toISOString() })
  if (error) throw error
  Object.assign(prof, data)
}
async function saveSettings(s) {
  const { error } = await sb.from('settings').update({ data: s, updated_at: new Date().toISOString() }).eq('id', 1)
  if (error) throw error
  SETTINGS = mergeSettings(s)
}

// Call the payment server.
async function api(route, body, method = body ? 'POST' : 'GET') {
  const { data } = await sb.auth.getSession()
  const r = await fetch(`${SB_URL}/functions/v1/api/${route}`, {
    method, body: body ? JSON.stringify(body) : undefined,
    headers: { 'Content-Type': 'application/json', apikey: SB_KEY, Authorization: 'Bearer ' + (data.session ? data.session.access_token : SB_KEY) },
  })
  const j = await r.json().catch(() => ({}))
  if (!r.ok) throw new Error(j.error || 'Server error ' + r.status)
  return j
}

// Traffic: one row per page view (random id per browser, no personal data).
function logVisit(page, profile) {
  let v = localStorage.getItem('wbf-visitor')
  if (!v) { v = (crypto.randomUUID ? crypto.randomUUID() : String(Math.random()).slice(2)); localStorage.setItem('wbf-visitor', v) }
  sb.rpc('log_visit', { p_page: page, p_profile: profile || null, p_source: guessSource(), p_country: guessCountry(), p_visitor: v }).then(() => {})
}

const money = (n) => '$' + Number(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const ago = (t) => {
  const m = Math.round((Date.now() - new Date(t).getTime()) / 60000)
  if (m < 1) return 'just now'
  if (m < 60) return m + ' min ago'
  const h = Math.round(m / 60)
  return h < 24 ? h + ' h ago' : Math.round(h / 24) + ' d ago'
}
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))

// Where gifts come from: the donor's country and the link that brought them.
const COUNTRIES = {
  US: 'United States', CA: 'Canada', MX: 'Mexico', BR: 'Brazil', GB: 'United Kingdom', IE: 'Ireland', DE: 'Germany',
  FR: 'France', IT: 'Italy', ES: 'Spain', NL: 'Netherlands', NO: 'Norway', SE: 'Sweden', PL: 'Poland', RO: 'Romania',
  NG: 'Nigeria', GH: 'Ghana', KE: 'Kenya', ZA: 'South Africa', UG: 'Uganda', PH: 'Philippines', IN: 'India',
  BD: 'Bangladesh', PK: 'Pakistan', ID: 'Indonesia', KR: 'South Korea', JP: 'Japan', SG: 'Singapore', AE: 'United Arab Emirates',
  AU: 'Australia', NZ: 'New Zealand', JM: 'Jamaica', TT: 'Trinidad and Tobago', ZZ: 'Other',
}
const flag = (c) => (c && c !== 'ZZ' ? String.fromCodePoint(...[...c].map((x) => 127397 + x.charCodeAt(0))) : '🌍')
const countryName = (c) => COUNTRIES[c] || 'Unknown'
function guessCountry() {
  const tag = (navigator.languages || [navigator.language]).find((l) => /-[A-Z]{2}$/i.test(l))
  const c = tag ? tag.slice(-2).toUpperCase() : ''
  return COUNTRIES[c] ? c : 'ZZ'
}
const SOURCES = { facebook: 'Facebook', youtube: 'YouTube', instagram: 'Instagram', whatsapp: 'WhatsApp', google: 'Google', tiktok: 'TikTok', direct: 'Direct link' }
function guessSource() {
  const q = (new URLSearchParams(location.search).get('src') || '').toLowerCase()
  if (SOURCES[q]) return q
  const r = document.referrer.toLowerCase()
  for (const k of ['facebook', 'youtube', 'instagram', 'whatsapp', 'google', 'tiktok']) if (r.includes(k) || (k === 'facebook' && r.includes('fb.'))) return k
  return 'direct'
}
const isDone = (g) => g.status === 'completed'
