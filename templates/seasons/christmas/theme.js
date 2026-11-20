// クリスマス: 雪の夜。奥に月と雪をかぶったもみの林の景色を描き、カード（すりガラス）の向こうにぼやけて見せる。各列の先頭のカードと画面の下端に雪が積もり、カードの後ろでは細かい雪が降る。
// 見出しの空きには画面の上端から金の糸でガラスのオーナメントを吊るし、金の筆記体の札を添える。地とカードは深いもみの色（theme.css）。
// ずっと見ている人への仕掛け: 雪は見せているあいだ少しずつ積もって厚くなり（時報で隠れると元に戻る）、
// 数分に一度、淡いそりの影がカードの奥（すりガラスの向こう）を横切って、先頭のトナカイの鼻だけが赤く光る。
// すりガラスのカードの角の霜も、雪と同じ速さで広がる。
window.signageSeason.define('christmas', ({ screen, back, front, motion, hidden }) => {
  const rand = (a, b) => a + Math.random() * (b - a);

  // 雪の夜の景色。すりガラスのカードの向こうに、ぼやけて続いて見える（一度描くだけ）
  const scene = document.createElement('canvas');
  scene.className = 'xmas-snow';
  back.append(scene);
  function landscape(w, h) {
    scene.width = w; scene.height = h;
    const c = scene.getContext('2d');
    let seed = 25;
    const r = () => (seed = (seed * 9301 + 49297) % 233280) / 233280;
    const sky = c.createLinearGradient(0, 0, 0, h);
    sky.addColorStop(0, '#0A1622'); sky.addColorStop(.55, '#0E2230'); sky.addColorStop(1, '#16303A');
    c.fillStyle = sky; c.fillRect(0, 0, w, h);
    // 月のにじみ（見出しの空き、札と時計のあいだ）
    const moon = c.createRadialGradient(w * .64, h * .07, 0, w * .64, h * .07, h * .45);
    moon.addColorStop(0, 'rgba(220,235,255,.28)'); moon.addColorStop(.25, 'rgba(180,205,235,.10)'); moon.addColorStop(1, 'rgba(180,205,235,0)');
    c.fillStyle = moon; c.fillRect(0, 0, w, h);
    c.fillStyle = 'rgba(240,246,255,.85)'; c.beginPath(); c.arc(w * .64, h * .07, 22, 0, 6.2832); c.fill();
    // もみの木の林。遠いほど小さく青白く、近いほど大きく暗い。枝の上に雪
    const rows = [
      { base: h * .60, size: [40, 70], gap: [22, 40], fill: '#22404A', snow: 'rgba(200,220,236,.32)' },
      { base: h * .78, size: [60, 105], gap: [40, 70], fill: '#173530', snow: 'rgba(210,228,242,.42)' },
      { base: h * .97, size: [90, 150], gap: [70, 130], fill: '#0E2420', snow: 'rgba(220,234,246,.5)' }
    ];
    for (const row of rows) {
      const ground = c.createLinearGradient(0, row.base - 10, 0, h);
      ground.addColorStop(0, row.snow); ground.addColorStop(1, 'rgba(120,145,170,.18)');
      for (let x = -40; x < w + 40; x += row.gap[0] + r() * (row.gap[1] - row.gap[0])) {
        const size = row.size[0] + r() * (row.size[1] - row.size[0]), y = row.base - r() * size * .15;
        for (let k = 0; k < 4; k++) {
          const top = y - size * (1 - k * .2), half = size * (.18 + k * .07), bottom = top + size * .42;
          c.fillStyle = row.fill;
          c.beginPath(); c.moveTo(x, top); c.lineTo(x + half, bottom); c.lineTo(x - half, bottom); c.closePath(); c.fill();
          c.fillStyle = row.snow;
          c.beginPath(); c.moveTo(x, top); c.lineTo(x + half * .55, top + size * .2); c.quadraticCurveTo(x, top + size * .14, x - half * .55, top + size * .2); c.closePath(); c.fill();
        }
      }
      c.fillStyle = ground;
      c.beginPath(); c.moveTo(0, row.base);
      for (let x = 0; x <= w; x += 60) c.lineTo(x, row.base + Math.sin(x / 140 + row.base) * 6);
      c.lineTo(w, h); c.lineTo(0, h); c.closePath(); c.fill();
    }
  }

  const canvas = document.createElement('canvas');
  canvas.className = 'xmas-snow';
  back.append(canvas);
  const context = canvas.getContext('2d');
  let flakes = [];
  function resize() {
    const w = screen.clientWidth, h = screen.clientHeight;
    canvas.width = w; canvas.height = h;
    landscape(w, h);
    flakes = Array.from({ length: 150 }, () => ({ x: rand(0, w), y: rand(0, h), r: rand(.8, 2.2),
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

  // そりの影。カードの後ろの層を、小さく淡く横切る
  const SLEIGH_FIRST = 60, SLEIGH_EVERY = 300, SLEIGH_SECONDS = 16;
  const deer = (x, y, nose) => `<g transform="translate(${x} ${y})">`
    + '<g stroke="#8A5A32" stroke-width="3.2" stroke-linecap="round"><path d="M11 4l13 9M7 5l7 13M-11 4l-14 8M-8 5l-5 13"/></g>'
    + '<ellipse rx="17" ry="7.5" fill="#A8703F"/><path d="M10-3l9-15 7 3-6 15z" fill="#A8703F"/>'
    + '<ellipse cx="27" cy="-18" rx="7.5" ry="4.6" transform="rotate(-14 27 -18)" fill="#A8703F"/>'
    + '<path d="M23-22l-3-10m3 10l4-9m-6 3l-5-2m9 1l4-2" stroke="#D9B77A" stroke-width="1.7" stroke-linecap="round" fill="none"/>'
    + '<circle cx="-18" cy="-3" r="2.6" fill="#F4EAD5"/>'
    + `<circle cx="34.5" cy="-18.5" r="2.4" fill="${nose}"/></g>`;
  const SLEIGH = '<svg viewBox="0 0 300 96" width="130" height="42">'
    + '<path d="M78 46L150 52M150 52L222 46" stroke="#C9A227" stroke-width="1.4" fill="none"/>'
    + deer(168, 56, '#3A2A1C') + deer(240, 50, '#FF3B30')
    + '<circle cx="30" cy="38" r="15" fill="#2E8B4E"/><path d="M22 27q8-9 16 0" stroke="#C9A227" stroke-width="2" fill="none"/>'
    + '<path d="M40 30q14-6 22 6l2 18h-26z" fill="#D8282F"/><rect x="38" y="48" width="27" height="5" fill="#F4EAD5"/>'
    + '<circle cx="58" cy="24" r="7" fill="#F3C9A8"/><path d="M52 26q7 12 14 0q-1 9-7 10q-6-1-7-10z" fill="#FFFFFF"/>'
    + '<path d="M50 21q8-17 18-3z" fill="#D8282F"/><rect x="49" y="19" width="19" height="4.5" rx="2" fill="#FFFFFF"/><circle cx="70" cy="17" r="3.2" fill="#FFFFFF"/>'
    + '<path d="M62 40l16 6" stroke="#D8282F" stroke-width="5" stroke-linecap="round"/><circle cx="79" cy="46" r="3" fill="#F4EAD5"/>'
    + '<path d="M8 44q0 26 24 26h46q18 0 20-22l-12 0q-2 10-10 10h-44q-10 0-12-14z" fill="#B81E26"/>'
    + '<path d="M10 46q2 22 22 22h46q15 0 18-18" stroke="#F2C14E" stroke-width="2" fill="none"/>'
    + '<path d="M30 70v10M72 70v10" stroke="#C9A227" stroke-width="2.5"/>'
    + '<path d="M6 82h82q14 0 18-12" stroke="#F2C14E" stroke-width="3.2" stroke-linecap="round" fill="none"/>'
    + '</svg>';
  const sleigh = document.createElement('div');
  sleigh.className = 'xmas-sleigh';
  sleigh.innerHTML = SLEIGH + '<i class="xmas-nose"></i>';
  back.append(sleigh);
  let route = null;
  function fly(s) {
    const n = Math.floor((s - SLEIGH_FIRST) / SLEIGH_EVERY), phase = (s - SLEIGH_FIRST - n * SLEIGH_EVERY) / SLEIGH_SECONDS;
    if (s < SLEIGH_FIRST || phase >= 1) { sleigh.style.visibility = 'hidden'; route = null; return; }
    const { clientWidth: w, clientHeight: h } = screen;
    route = route || { y: rand(h * .2, h * .85), lift: rand(30, 90) };
    const x = -160 + (w + 320) * phase, y = route.y - route.lift * Math.sin(Math.PI * phase) + Math.sin(s * 2.2) * 4;
    sleigh.style.visibility = 'visible';
    sleigh.style.transform = `translate(${x.toFixed(1)}px,${y.toFixed(1)}px) rotate(${(-Math.cos(Math.PI * phase) * 6).toFixed(2)}deg)`;
  }

  // 積もる雪。見せている時間が長いほど厚くなる（40分でいちばん厚く）。隠れたら最初から
  const GROW_SECONDS = 40 * 60;
  function grow(k) {
    const scale = (.6 + 1.5 * k).toFixed(3);
    for (const svg of caps) svg.style.scale = `1 ${scale}`;
    drift.style.scale = `1 ${(.7 + 1.1 * k).toFixed(3)}`;
    // カードの角の霜も同じ速さで広がる（theme.css の --xmas-frost）
    screen.style.setProperty('--xmas-frost', (.15 + .85 * k).toFixed(3));
  }

  function layout() { resize(); snow(0, 0); heap(); place(); placeHang(); }
  const observer = new ResizeObserver(layout);
  observer.observe(screen);
  // 一覧は定期的に作り直されるので、先頭のカードの位置を見直す
  const timer = setInterval(() => { place(); placeHang(); }, 2000);
  layout();

  let frame = 0, last = 0, skip = false, shown = 0, away = 0;
  function tick(now) {
    frame = requestAnimationFrame(tick);
    skip = !skip;
    if (skip) return;
    const dt = Math.min(.1, (now - (last || now)) / 1000);
    last = now;
    if (hidden()) {
      // 時報などで少し隠れただけなら続きから、3秒より長く隠れたら雪もそりも最初から
      away += dt;
      if (away > 3) shown = 0;
      return;
    }
    away = 0;
    shown += dt;
    snow(dt, now / 1000);
    grow(Math.min(1, shown / GROW_SECONDS));
    fly(shown);
  }
  grow(.27);
  if (motion) frame = requestAnimationFrame(tick);

  return () => { cancelAnimationFrame(frame); clearInterval(timer); observer.disconnect(); screen.style.removeProperty('--xmas-frost'); };
});
