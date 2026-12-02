// Rotating wireframe globe with glowing donor countries (no map data needed)
(() => {
  const LL = { US:[38,-97],CA:[56,-106],MX:[23,-102],BR:[-14,-51],GB:[54,-2],IE:[53,-8],DE:[51,10],FR:[46,2],IT:[42,12],ES:[40,-4],NL:[52,5],NO:[61,8],SE:[60,18],PL:[52,19],RO:[46,25],
    NG:[9,8],GH:[8,-1],KE:[0,38],ZA:[-30,25],UG:[1,32],PH:[13,122],IN:[21,78],BD:[24,90],PK:[30,69],ID:[-2,118],KR:[36,128],JP:[36,138],SG:[1,104],AE:[24,54],AU:[-25,133],NZ:[-41,174],JM:[18,-77],TT:[10,-61] }
  const cv = document.getElementById('globe'); if (!cv) return
  const c = cv.getContext('2d'), W = cv.width, R = W * 0.38, cx = W / 2, cy = W / 2, rad = Math.PI / 180
  const tilt = -18 * rad
  // dotted "surface" points (fibonacci sphere)
  const dots = []; for (let i = 0; i < 1400; i++) { const y = 1 - (i / 1399) * 2, r = Math.sqrt(1 - y * y), t = i * 2.39996; dots.push([Math.asin(y) / rad, Math.atan2(Math.sin(t) * r, Math.cos(t) * r) / rad]) }
  const proj = (lat, lon, rot) => {
    const la = lat * rad, lo = (lon + rot) * rad
    let x = Math.cos(la) * Math.sin(lo), y = Math.sin(la), z = Math.cos(la) * Math.cos(lo)
    const y2 = y * Math.cos(tilt) - z * Math.sin(tilt), z2 = y * Math.sin(tilt) + z * Math.cos(tilt)
    return [cx + x * R, cy - y2 * R, z2]
  }
  let rot = 0
  function draw() {
    c.clearRect(0, 0, W, W)
    const g = c.createRadialGradient(cx - R * .3, cy - R * .3, R * .1, cx, cy, R * 1.05)
    g.addColorStop(0, 'rgba(60,70,85,.55)'); g.addColorStop(1, 'rgba(5,7,10,.9)')
    c.fillStyle = g; c.beginPath(); c.arc(cx, cy, R, 0, 7); c.fill()
    c.strokeStyle = 'rgba(255,255,255,.35)'; c.lineWidth = 1.5; c.stroke()
    c.strokeStyle = 'rgba(255,255,255,.12)'; c.setLineDash([4, 8]); c.beginPath(); c.arc(cx, cy, R * 1.12, 0, 7); c.stroke(); c.setLineDash([])
    // graticule
    c.lineWidth = 1
    const line = (pts) => { c.beginPath(); let on = false; for (const [la, lo] of pts) { const [x, y, z] = proj(la, lo, rot); if (z > 0) { on ? c.lineTo(x, y) : c.moveTo(x, y); on = true } else on = false } c.stroke() }
    c.strokeStyle = 'rgba(255,255,255,.18)'
    for (let lo = -180; lo < 180; lo += 20) line(Array.from({ length: 61 }, (_, i) => [-90 + i * 3, lo]))
    for (let la = -60; la <= 60; la += 20) line(Array.from({ length: 121 }, (_, i) => [la, -180 + i * 3]))
    for (const [la, lo] of dots) { const [x, y, z] = proj(la, lo, rot); if (z > 0) { c.fillStyle = `rgba(255,255,255,${.08 + z * .3})`; c.fillRect(x, y, 2, 2) } }
    // donors
    const geo = (window.GEO || []).filter((d) => LL[d.k]), max = geo.length ? geo[0].sum : 1, t = Date.now() / 600
    const hub = proj(24, 90, rot)
    for (const d of geo) {
      const [x, y, z] = proj(...LL[d.k], rot); if (z <= 0) continue
      const s = 4 + 10 * (d.sum / max)
      if (hub[2] > 0) { c.strokeStyle = 'rgba(255,166,61,.45)'; c.beginPath(); c.moveTo(x, y); c.quadraticCurveTo((x + hub[0]) / 2, Math.min(y, hub[1]) - 60, hub[0], hub[1]); c.stroke() }
      c.fillStyle = 'rgba(255,166,61,.25)'; c.beginPath(); c.arc(x, y, s + 6 + 4 * Math.sin(t + x), 0, 7); c.fill()
      c.fillStyle = '#ffa63d'; c.shadowColor = '#ffa63d'; c.shadowBlur = 18; c.beginPath(); c.arc(x, y, s / 2, 0, 7); c.fill(); c.shadowBlur = 0
      c.fillStyle = '#fff'; c.font = '600 20px Rajdhani, sans-serif'; c.fillText(d.k + ' ' + money(d.sum), x + s, y - s)
    }
    rot += 0.15; requestAnimationFrame(draw)
  }
  draw()
})()
