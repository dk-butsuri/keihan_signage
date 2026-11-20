// クリスマス: 雪の夜。各列の先頭のカードと画面の下端に雪が積もり、カードの後ろでは細かい雪と、ぼけた暖色の灯りがゆらぐ。
// 見出しの空きには画面の上端から金の糸でガラスのオーナメントを吊るし、金の筆記体の札を添える。地とカードは深いもみの色（theme.css）。
window.signageSeason.define('christmas', ({ screen, back, front, motion, hidden }) => {
  const rand = (a, b) => a + Math.random() * (b - a);

  // ぼけた灯り: カードの後ろにだけ見える、金・赤・緑の大きな丸。ゆっくり明滅する
  const glow = document.createElement('canvas');
  glow.className = 'xmas-glow';
  back.append(glow);
  const glowContext = glow.getContext('2d');
  const LIGHTS = ['242,196,107', '242,196,107', '255,226,170', '217,71,75', '79,176,110'];
  let bulbs = [];
  function lights(t) {
    const { width: w, height: h } = glow;
    glowContext.clearRect(0, 0, w, h);
    glowContext.globalCompositeOperation = 'lighter';
    for (const b of bulbs) {
      const a = b.alpha * (.65 + .35 * Math.sin(t * b.speed + b.phase));
      const g = glowContext.createRadialGradient(b.x, b.y, 0, b.x, b.y, b.r);
      g.addColorStop(0, `rgba(${b.color},${a})`); g.addColorStop(.55, `rgba(${b.color},${a * .55})`); g.addColorStop(1, `rgba(${b.color},0)`);
      glowContext.fillStyle = g;
      glowContext.beginPath(); glowContext.arc(b.x, b.y, b.r, 0, 6.2832); glowContext.fill();
    }
    glowContext.globalCompositeOperation = 'source-over';
  }

  const canvas = document.createElement('canvas');
  canvas.className = 'xmas-snow';
  back.append(canvas);
  const context = canvas.getContext('2d');
  let flakes = [];
  function resize() {
    const w = screen.clientWidth, h = screen.clientHeight;
    canvas.width = w; canvas.height = h;
    glow.width = w; glow.height = h;
    bulbs = Array.from({ length: 34 }, (_, i) => ({ x: rand(0, w), y: rand(h * .12, h), r: rand(26, 80),
      color: LIGHTS[i % LIGHTS.length], alpha: rand(.10, .22), speed: rand(.25, .7), phase: rand(0, 6.28) }));
    flakes = Array.from({ length: 90 }, () => ({ x: rand(0, w), y: rand(0, h), r: rand(.8, 2.2),
      speed: rand(12, 34), alpha: rand(.2, .6), sway: rand(.3, .8), drift: rand(3, 10), phase: rand(0, 6.28) }));
  }
  function snow(dt, t) {
    const { width: w, height: h } = canvas;
    context.clearRect(0, 0, w, h);
    context.fillStyle = '#E9EEF5';
    for (const f of flakes) {
      f.y += f.speed * dt;
      if (f.y > h + f.r) { f.y = -f.r; f.x = rand(0, w); }
      context.globalAlpha = f.alpha;
      context.beginPath(); context.arc(f.x + Math.sin(t * f.sway + f.phase) * f.drift, f.y, f.r, 0, 6.2832); context.fill();
    }
  }

  // 積もった雪。カードの上辺に沿って、ふくらみと端のたれを少しだけ付ける（形は列ごとに固定）
  // 積もった雪: 真ん中ほど厚く両端は薄い、ゆるい起伏の山。下辺にところどころ小さなたれ
  function cap(width, seed) {
    let s = seed;
    const r = () => (s = (s * 9301 + 49297) % 233280) / 233280;
    const n = Math.max(3, Math.round(width / 70)), points = [];
    for (let i = 0; i <= n; i++) {
      const p = i / n, body = Math.pow(Math.sin(Math.PI * p), .6);
      points.push([-4 + (width + 8) * p, 2 - body * (6 + r() * 5)]);
    }
    let d = `M${points[0][0]} ${points[0][1] + 1}`;
    for (let i = 1; i < points.length; i++) {
      const [x0, y0] = points[i - 1], [x1, y1] = points[i];
      d += ` C${(x0 + (x1 - x0) * .4).toFixed(1)} ${y0.toFixed(1)} ${(x1 - (x1 - x0) * .4).toFixed(1)} ${y1.toFixed(1)} ${x1.toFixed(1)} ${y1.toFixed(1)}`;
    }
    d += ` L${(width + 4).toFixed(1)} 3`;
    for (const p of [.78 + r() * .1, .3 + r() * .15]) {
      const x = width * p, k = 3 + r() * 4;
      d += ` L${(x + 5).toFixed(1)} 3 C${(x + 3).toFixed(1)} 3 ${(x + 2.5).toFixed(1)} ${(3 + k).toFixed(1)} ${x.toFixed(1)} ${(3 + k).toFixed(1)}`
        + ` C${(x - 2.5).toFixed(1)} ${(3 + k).toFixed(1)} ${(x - 3).toFixed(1)} 3 ${(x - 5).toFixed(1)} 3`;
    }
    d += ' L-4 3Z';
    return `<defs><linearGradient id="xmas-cap-${seed}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#FFFFFF"/><stop offset=".7" stop-color="#E6ECF3"/><stop offset="1" stop-color="#B9C6D6"/></linearGradient></defs>`
      + `<path d="${d}" fill="url(#xmas-cap-${seed})"/>`;
  }
  const TARGETS = ['#normal-down-list > div:not(.empty)', '#normal-up-list > div:not(.empty)', '#normal-bus-list > div:not(.empty)', '#normal-delay-list > .operation-group'];
  const caps = TARGETS.map((_, i) => {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.classList.add('xmas-cap');
    svg.dataset.width = '';
    front.append(svg);
    return svg;
  });
  function place() {
    const origin = screen.getBoundingClientRect(), scale = origin.width / screen.clientWidth || 1;
    TARGETS.forEach((selector, i) => {
      const card = screen.querySelector(selector), svg = caps[i];
      const box = card && card.getBoundingClientRect();
      if (!box || !box.width || !box.height) { svg.style.display = 'none'; return; }
      const width = Math.round(box.width / scale);
      svg.style.display = '';
      svg.style.left = `${(box.left - origin.left) / scale - 4}px`;
      svg.style.top = `${(box.top - origin.top) / scale - 16}px`;
      if (svg.dataset.width !== String(width)) {
        svg.dataset.width = String(width);
        svg.setAttribute('width', width + 8); svg.setAttribute('height', 32);
        svg.setAttribute('viewBox', `-4 -16 ${width + 8} 32`);
        svg.innerHTML = cap(width, 17 + i * 31);
      }
    });
  }

  // 画面の下端の吹きだまり
  const drift = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  drift.classList.add('xmas-drift');
  front.append(drift);
  function heap() {
    const w = screen.clientWidth, h = screen.clientHeight, base = 30;
    let seed = 7;
    const r = () => (seed = (seed * 9301 + 49297) % 233280) / 233280;
    const n = Math.round(w / 140), points = [];
    for (let i = 0; i <= n; i++) points.push([w * i / n, base - (8 + r() * 16)]);
    let d = `M0 ${base + 4} L0 ${points[0][1]}`;
    for (let i = 1; i < points.length; i++) {
      const [x0, y0] = points[i - 1], [x1, y1] = points[i];
      d += ` C${(x0 + (x1 - x0) * .45).toFixed(1)} ${y0.toFixed(1)} ${(x1 - (x1 - x0) * .45).toFixed(1)} ${y1.toFixed(1)} ${x1.toFixed(1)} ${y1.toFixed(1)}`;
    }
    d += ` L${w} ${base + 4}Z`;
    drift.setAttribute('width', w); drift.setAttribute('height', base + 4); drift.setAttribute('viewBox', `0 0 ${w} ${base + 4}`);
    drift.style.top = `${h - base - 4}px`;
    drift.innerHTML = '<defs><linearGradient id="xmas-drift" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#FFFFFF"/><stop offset=".5" stop-color="#E3EAF2"/><stop offset="1" stop-color="#AEBBCB"/></linearGradient></defs>'
      + `<path d="${d}" fill="url(#xmas-drift)"/>`;
  }

  // オーナメント: 画面の上端から金の糸で吊るす。赤・金・緑のガラス玉と、小さな星
  const hang = document.createElement('div');
  hang.className = 'xmas-hang' + (motion ? ' is-moving' : '');
  const GLASS = {
    red: ['#FF8A8F', '#C8202C', '#5A070D'], gold: ['#FFF1C2', '#D9A63E', '#6E4A0E'],
    green: ['#9BE3B0', '#23854C', '#0A3A1E'], silver: ['#FFFFFF', '#B9C4D0', '#56616E']
  };
  function bauble(id, color, radius, string) {
    const [hi, mid, low] = GLASS[color], h = string + radius * 2 + 10;
    return `<svg width="${radius * 2 + 8}" height="${h}" viewBox="${-radius - 4} 0 ${radius * 2 + 8} ${h}">`
      + `<defs><radialGradient id="xmas-${id}" cx=".36" cy=".32" r=".75"><stop offset="0" stop-color="${hi}"/><stop offset=".45" stop-color="${mid}"/><stop offset="1" stop-color="${low}"/></radialGradient></defs>`
      + `<path d="M0 0V${string}" stroke="#C9A24A" stroke-width="1.2"/>`
      + `<path d="M-2.5 ${string + 2}q2.5-6 5 0" fill="none" stroke="#E6C77E" stroke-width="1.4"/>`
      + `<rect x="-5" y="${string + 2}" width="10" height="7" rx="1.5" fill="#D9B45E"/><path d="M-5 ${string + 4.5}h10M-5 ${string + 6.5}h10" stroke="#8C6A2A" stroke-width=".6"/>`
      + `<circle cy="${string + 8 + radius}" r="${radius}" fill="url(#xmas-${id})"/>`
      + `<path d="M${-radius * .62} ${string + 8 + radius * .7}a${radius * .9} ${radius * .9} 0 0 1 ${radius * .5} ${-radius * .45}" fill="none" stroke="rgba(255,255,255,.55)" stroke-width="${radius * .16}" stroke-linecap="round"/>`
      + `<circle cx="${radius * .38}" cy="${string + 8 + radius * 1.42}" r="${radius * .1}" fill="rgba(255,255,255,.35)"/>`
      + '</svg>';
  }
  function star(string) {
    const h = string + 40;
    const p = Array.from({ length: 10 }, (_, i) => { const a = -Math.PI / 2 + i * Math.PI / 5, r = i % 2 ? 7 : 17; return `${(Math.cos(a) * r).toFixed(1)} ${(string + 19 + Math.sin(a) * r).toFixed(1)}`; }).join(' L');
    return `<svg width="40" height="${h}" viewBox="-20 0 40 ${h}"><defs><linearGradient id="xmas-star" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#FFF1C2"/><stop offset=".5" stop-color="#E2B54E"/><stop offset="1" stop-color="#8C6420"/></linearGradient></defs>`
      + `<path d="M0 0V${string + 2}" stroke="#C9A24A" stroke-width="1.2"/><path d="M${p}Z" fill="url(#xmas-star)" stroke="#FFF1C2" stroke-width=".6" stroke-linejoin="round"/></svg>`;
  }
  const items = [bauble('a', 'red', 21, 54), star(84), bauble('b', 'gold', 17, 30), bauble('c', 'green', 23, 66), bauble('d', 'silver', 15, 44), bauble('e', 'red', 18, 22)];
  hang.innerHTML = items.map((svg, i) => `<div class="xmas-orn" style="--sway:${(4.2 + (i % 3) * .9).toFixed(1)}s;--delay:${(-i * 1.3).toFixed(1)}s">${svg}</div>`).join('')
    + '<div class="xmas-label"><b>Merry Christmas</b><span>DECEMBER 25</span></div>';
  front.append(hang);
  function placeHang() {
    const header = screen.querySelector('header'), name = screen.querySelector('#station-name');
    if (!header || !name) { hang.hidden = true; return; }
    hang.hidden = false;
    const origin = screen.getBoundingClientRect(), scale = origin.width / screen.clientWidth || 1;
    const range = document.createRange(); range.selectNodeContents(name);
    hang.style.left = `${(range.getBoundingClientRect().right - origin.left) / scale + 90}px`;
    hang.style.height = `${(header.getBoundingClientRect().bottom - origin.top) / scale - 14}px`;
  }

  function layout() { resize(); snow(0, 0); lights(0); heap(); place(); placeHang(); }
  const observer = new ResizeObserver(layout);
  observer.observe(screen);
  // 一覧は定期的に作り直されるので、先頭のカードの位置を見直す
  const timer = setInterval(() => { place(); placeHang(); }, 2000);
  layout();

  let frame = 0, last = 0, skip = false;
  function tick(now) {
    frame = requestAnimationFrame(tick);
    skip = !skip;
    if (skip || hidden()) { if (!skip) last = now; return; }
    const dt = Math.min(.1, (now - (last || now)) / 1000);
    last = now;
    snow(dt, now / 1000);
    lights(now / 1000);
  }
  if (motion) frame = requestAnimationFrame(tick);

  return () => { cancelAnimationFrame(frame); clearInterval(timer); observer.disconnect(); };
});
