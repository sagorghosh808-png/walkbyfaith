// WALK BY FAITH: shared data and the demo donation store.
// Concept only: gifts are saved in this browser (localStorage), no real payment.

const PROFILES = [
  { id: 1, name: 'Profile 1', tag: 'Hope & Prayer', img: 'assets/img/royal-grace.jpg', look: 'dawn', pal: 'rose',
    verse: '“For we walk by faith, not by sight.” 2 Corinthians 5:7',
    about: 'Daily prayers and gentle words for anyone who needs a little hope today.', goal: 2000 },
  { id: 2, name: 'Profile 2', tag: 'Light in the Night', img: 'assets/img/midnight-light.jpg', look: 'dawn', pal: 'plum',
    verse: '“Your word is a lamp to my feet.” Psalm 119:105',
    about: 'Evening verses and quiet videos that bring peace before sleep.', goal: 1500 },
  { id: 3, name: 'Profile 3', tag: 'The Good Shepherd', img: 'assets/img/good-shepherd.jpg', look: 'dawn', pal: 'forest',
    verse: '“The Lord is my shepherd; I shall not want.” Psalm 23:1',
    about: 'Stories of care and guidance, shared with families around the world.', goal: 3000 },
  { id: 4, name: 'Profile 4', tag: 'Harvest of Hope', img: 'assets/img/hope-harvest.jpg', look: 'dawn', pal: 'ocean',
    verse: '“Whoever sows generously will also reap generously.” 2 Corinthians 9:6',
    about: 'Encouragement about giving, gratitude and growing in kindness.', goal: 1200 },
  { id: 5, name: 'Profile 5', tag: 'Wings of Faith', img: 'assets/img/golden-wings.jpg', look: 'dawn',
    verse: '“They will soar on wings like eagles.” Isaiah 40:31',
    about: 'Uplifting messages for hard days: strength, courage and new beginnings.', goal: 2500 },
]
// Admin edits to profile text (name, headline, tag, about, verse, goal) override the defaults above.
const PROFILE_STORE = 'wbf-profiles'
const PROFILE_KEYS = ['name', 'headline', 'tag', 'about', 'verse', 'goal', 'showGoal', 'goalFrom']
try {
  const saved = JSON.parse(localStorage.getItem(PROFILE_STORE) || '{}')
  for (const p of PROFILES) if (saved[p.id]) for (const k of PROFILE_KEYS) if (k in saved[p.id]) p[k] = saved[p.id][k]
} catch (e) {}
function saveProfile(id, data) {
  const saved = JSON.parse(localStorage.getItem(PROFILE_STORE) || '{}')
  saved[id] = { ...(saved[id] || {}), ...data }; localStorage.setItem(PROFILE_STORE, JSON.stringify(saved))
  Object.assign(PROFILES.find((p) => p.id === id), data)
}

const STORE = 'wbf-gifts'
// Money counted toward a profile's goal: only gifts since the last goal reset.
const goalSum = (p, gifts) => gifts.filter((g) => g.profile === p.id && g.at >= (p.goalFrom || 0)).reduce((s, g) => s + g.amount, 0)
const SEED = [
  [1, 'Maria G.', 50, 'PayPal', 'Praying for you all!'], [2, 'Anonymous', 25, 'Card', ''],
  [4, 'John P.', 100, 'PayPal', 'God bless this work'], [3, 'Grace L.', 10, 'Card', ''],
  [5, 'David K.', 35, 'PayPal', 'Keep going!'], [1, 'Ruth A.', 20, 'Card', 'Amen'],
  [3, 'Samuel T.', 75, 'PayPal', ''], [2, 'Esther M.', 15, 'Card', 'Thank you'],
]

function getGifts() {
  const saved = localStorage.getItem(STORE)
  if (saved) return withGeo(JSON.parse(saved))
  const now = Date.now()
  const seeded = SEED.map(([profile, name, amount, method, message], i) => ({
    id: 1001 + i, profile, name, amount, method, message, at: now - (SEED.length - i) * 5.3 * 3600e3,
  }))
  const geo = withGeo(seeded)
  localStorage.setItem(STORE, JSON.stringify(geo))
  return geo
}

function addGift(gift) {
  const gifts = getGifts()
  const id = Math.max(1000, ...gifts.map((g) => g.id)) + 1
  const manual = MANUAL.includes(gift.method) || !GATEWAYS.some((g) => g.label === gift.method)
  gifts.push({ status: manual ? 'pending' : 'completed', ...gift, id, at: Date.now() })
  localStorage.setItem(STORE, JSON.stringify(gifts))
  return id
}

const money = (n) => '$' + Number(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const ago = (t) => {
  const m = Math.round((Date.now() - t) / 60000)
  if (m < 1) return 'just now'
  if (m < 60) return m + ' min ago'
  const h = Math.round(m / 60)
  return h < 24 ? h + ' h ago' : Math.round(h / 24) + ' d ago'
}
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))

// Payment gateways: which ones donors can pick, set from Admin > Payment settings.
const GATEWAYS = [
  { key: 'stripe', label: 'Stripe', icon: 'S' },
  { key: 'paypal', label: 'PayPal', icon: '🅿️' },
  { key: 'card', label: 'Card', icon: '💳' },
  { key: 'applepay', label: 'Apple Pay', icon: '🍎' },
  { key: 'googlepay', label: 'Google Pay', icon: 'G' },
  { key: 'binance', label: 'Binance Pay', icon: '🪙' },
  { key: 'bank', label: 'Bank transfer', icon: '🏦' },
  { key: 'other', label: 'Other', icon: '➕' },
]
// Gateways where the money arrives outside the site: the gift waits as
// "pending" until the admin marks it completed.
const MANUAL = ['Bank transfer', 'Binance Pay']
const MAX_PAYPAL_ACCOUNTS = 20
const SETTINGS = 'wbf-settings'
const DEFAULT_SETTINGS = {
  paypal: { on: true, brandName: '', activeId: '', accounts: [] },
  card: { on: true },
  applepay: { on: false },
  googlepay: { on: false },
  stripe: { on: true, publishableKey: '', secretKey: '', webhookSecret: '', mode: 'test' },
  binance: { on: false, payId: '', wallet: '', network: 'USDT (TRC20)' },
  bank: { on: false, holder: '', bankName: '', account: '', iban: '', swift: '' },
  other: { on: false, name: '', details: '' },
}
function getSettings() {
  const s = JSON.parse(localStorage.getItem(SETTINGS) || '{}')
  const out = {}
  for (const k in DEFAULT_SETTINGS) out[k] = { ...DEFAULT_SETTINGS[k], ...(s[k] || {}) }
  // Settings saved before multi-account PayPal: turn the single one into account 1.
  if (s.paypal && s.paypal.clientId && !(s.paypal.accounts || []).length) {
    out.paypal.accounts = [{ id: 'pp1', label: 'PayPal 1', mode: s.paypal.mode || 'sandbox', email: '', clientId: s.paypal.clientId, secret: s.paypal.secret || '' }]
    out.paypal.activeId = 'pp1'
  }
  if (s.bank && s.bank.name && !s.bank.holder) out.bank.holder = s.bank.name
  return out
}
const saveSettings = (s) => localStorage.setItem(SETTINGS, JSON.stringify(s))
const gatewayLabel = (g, s) => (g.key === 'other' ? s.other.name || 'Other' : g.label)
function enabledGateways() {
  const s = getSettings()
  return GATEWAYS.filter((g) => s[g.key].on && (g.key !== 'other' || s.other.name))
    .map((g) => ({ ...g, label: gatewayLabel(g, s) }))
}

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
  return COUNTRIES[c] ? c : 'US'
}
const SOURCES = { facebook: 'Facebook', youtube: 'YouTube', instagram: 'Instagram', whatsapp: 'WhatsApp', google: 'Google', direct: 'Direct link' }
function guessSource() {
  const q = (new URLSearchParams(location.search).get('src') || '').toLowerCase()
  if (SOURCES[q]) return q
  const r = document.referrer.toLowerCase()
  for (const k of ['facebook', 'youtube', 'instagram', 'whatsapp', 'google']) if (r.includes(k) || (k === 'facebook' && r.includes('fb.'))) return k
  return 'direct'
}
// Old saved gifts (made before this feature) get a country and source too.
const SEED_GEO = [['US', 'facebook'], ['PH', 'facebook'], ['GB', 'youtube'], ['NG', 'facebook'], ['CA', 'direct'], ['US', 'youtube'], ['AU', 'facebook'], ['KE', 'whatsapp']]
function withGeo(gifts) {
  return gifts.map((g) => (g.status ? g : { ...g, status: 'completed' })).map((g, i) => (g.country ? g : { ...g, country: SEED_GEO[i % SEED_GEO.length][0], source: SEED_GEO[i % SEED_GEO.length][1] }))
}

function setGiftStatus(id, status) {
  const gifts = getGifts().map((g) => (g.id === id ? { ...g, status } : g))
  localStorage.setItem(STORE, JSON.stringify(gifts))
}
const isDone = (g) => g.status !== 'pending'
// Monthly gifts: months charged so far (demo: counted from the start date), next charge date, cancel.
const monthsPaid = (g) => { const s = new Date(g.at), e = g.cancelledAt ? new Date(g.cancelledAt) : new Date(); return Math.max(1, (e.getFullYear() - s.getFullYear()) * 12 + e.getMonth() - s.getMonth() + (e.getDate() >= s.getDate() ? 1 : 0)) }
const nextCharge = (g) => { const d = new Date(g.at); d.setMonth(d.getMonth() + monthsPaid(g)); return d }
function cancelMonthly(id) {
  const gifts = getGifts().map((g) => (g.id === id ? { ...g, cancelledAt: Date.now() } : g))
  localStorage.setItem(STORE, JSON.stringify(gifts))
}
