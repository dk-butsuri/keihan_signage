// 正月: 年賀状。生成りの和紙（繊維と、右上・左下の霞に散らした金砂子と切箔）に、墨の明朝の文字。駅名の横に朱の「賀正」の印、見出しの下線は紅白と金の水引。
// 地・文字色・書体は theme.css の変数で変える（見せてよいときだけ）。和紙は一度描くだけで動かさない。
// ずっと見ている人への仕掛け: 数分に一度、右上の金砂子の一部が離れて見出しの空きに集まり、
// 富士山と初日の出、その年の西暦（「謹賀新年」を添える）を交互にかたどってから、元の場所へ散って戻る。
// 少し見ていると気付く動き: 切箔が1枚ずつきらっと光る、水引の上を金の光が通る。
window.signageSeason.define('shogatsu', ({ screen, back, front, motion, hidden }) => {
  const MID_EVERY = { leaf: [6, 12], shine: [18, 30] };
  const between = ([a, b]) => a + Math.random() * (b - a);
  let leaves = [];
  const canvas = document.createElement('canvas');
  canvas.className = 'ny-paper';
  back.append(canvas);

  // 描くたびに同じ紙になるよう、乱数は種から作る
  function random(seed) {
    let s = seed >>> 0;
    return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
  }
  const gauss = r => (r() + r() + r() - 1.5) / 1.5;

  function paper() {
    const w = screen.clientWidth, h = screen.clientHeight;
    canvas.width = w; canvas.height = h;
    const c = canvas.getContext('2d'), r = random(2027);
    leaves = [];
    c.fillStyle = '#F2ECDF'; c.fillRect(0, 0, w, h);
    // 紙のむら
    for (let i = 0; i < 40; i++) {
      const x = r() * w, y = r() * h, s = 80 + r() * 260, g = c.createRadialGradient(x, y, 0, x, y, s);
      const tone = r() < .5 ? '255,252,244' : '226,216,196';
      g.addColorStop(0, `rgba(${tone},.35)`); g.addColorStop(1, `rgba(${tone},0)`);
      c.fillStyle = g; c.fillRect(x - s, y - s, s * 2, s * 2);
    }
    // 繊維
    c.lineCap = 'round';
    for (let i = 0; i < 2600; i++) {
      const x = r() * w, y = r() * h, len = 6 + r() * 34, a = r() * Math.PI * 2, bend = (r() - .5) * 14;
      c.strokeStyle = r() < .6 ? `rgba(150,128,96,${.05 + r() * .09})` : `rgba(255,255,255,${.25 + r() * .3})`;
      c.lineWidth = .4 + r() * .8;
      c.beginPath(); c.moveTo(x, y);
      c.quadraticCurveTo(x + Math.cos(a) * len / 2 - Math.sin(a) * bend, y + Math.sin(a) * len / 2 + Math.cos(a) * bend, x + Math.cos(a) * len, y + Math.sin(a) * len);
      c.stroke();
    }
    // 金砂子: 霞の帯の中ほど濃く、外へ行くほどまばら
    const gold = (x, y, s) => {
      const g = c.createLinearGradient(x - s, y - s, x + s, y + s);
      g.addColorStop(0, '#B8892E'); g.addColorStop(.45, '#F3D88C'); g.addColorStop(.6, '#E2BC5C'); g.addColorStop(1, '#A87B26');
      return g;
    };
    for (const [cx, cy, rx, ry, count] of [[w * .80, h * .03, w * .34, h * .11, 2100], [w * .16, h * .99, w * .36, h * .12, 2300]]) {
      for (let i = 0; i < count; i++) {
        const x = cx + gauss(r) * rx, y = cy + gauss(r) * ry, big = r();
        if (big > .988) {
          // 切箔: 不ぞろいな四角
          const s = 2 + r() * 4.5, a = r() * Math.PI;
          if (y > 4 && y < h - 4 && x > 4 && x < w - 4) leaves.push({ x, y, s });
          c.fillStyle = gold(x, y, s); c.globalAlpha = .6 + r() * .3;
          c.beginPath();
          for (let k = 0; k < 4; k++) {
            const t = a + k * Math.PI / 2 + (r() - .5) * .5, d = s * (.7 + r() * .5);
            k ? c.lineTo(x + Math.cos(t) * d, y + Math.sin(t) * d) : c.moveTo(x + Math.cos(t) * d, y + Math.sin(t) * d);
          }
          c.closePath(); c.fill();
        } else {
          c.fillStyle = gold(x, y, 2); c.globalAlpha = .45 + r() * .5;
          c.beginPath(); c.arc(x, y, .4 + r() * r() * 1.8, 0, 6.2832); c.fill();
        }
      }
      // 野毛: 細い金の糸を少し
      c.strokeStyle = '#D9B45A'; c.lineWidth = .8;
      for (let i = 0; i < 14; i++) {
        const x = cx + gauss(r) * rx, y = cy + gauss(r) * ry, a = r() * Math.PI, len = 10 + r() * 26;
        c.globalAlpha = .55 + r() * .3;
        c.beginPath(); c.moveTo(x, y); c.quadraticCurveTo(x + len / 2, y + (r() - .5) * 10, x + Math.cos(a) * len, y + Math.sin(a) * len); c.stroke();
      }
      c.globalAlpha = 1;
    }
  }

  // 朱の印「賀正」（白文）。縁は少しかすれさせる
  const seal = document.createElement('div');
  seal.className = 'ny-seal';
  seal.innerHTML = '<svg viewBox="0 0 62 62" width="62" height="62">'
    + '<defs><filter id="ny-rough" x="-5%" y="-5%" width="110%" height="110%"><feTurbulence type="fractalNoise" baseFrequency=".9" numOctaves="2" seed="3"/>'
    + '<feDisplacementMap in="SourceGraphic" scale="2.6"/></filter></defs>'
    + '<g filter="url(#ny-rough)"><rect x="3" y="3" width="56" height="56" rx="3" fill="#C2352B"/>'
    + '<text x="31" y="28" text-anchor="middle">賀</text><text x="31" y="53" text-anchor="middle">正</text></g></svg>';
  front.append(seal);

  // 見出しの下線を、紅・金・白の3本の水引に置き換える（下線の上に重ねる）
  const cord = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  cord.classList.add('ny-cord');
  front.append(cord);
  function strands(width) {
    const twist = (y, color, phase) => {
      let d = `M0 ${y}`;
      for (let x = 0; x <= width; x += 6) d += ` L${x} ${(y + Math.sin(x / 6 + phase) * .45).toFixed(2)}`;
      return `<path d="${d}" fill="none" stroke="${color}" stroke-width="2" stroke-linecap="round"/>`
        + `<path d="M0 ${y}H${width}" fill="none" stroke="rgba(255,255,255,.35)" stroke-width=".6" stroke-dasharray="2 4" transform="translate(${phase * 2} ${-.6})"/>`;
    };
    const body = twist(-2.6, '#C2352B', 0) + twist(0, '#C9A24A', 1) + twist(2.6, '#FFFDF8', 2);
    return body + `<path d="M0 3.9H${width}" stroke="rgba(120,95,60,.35)" stroke-width=".6"/>`
      + `<defs><linearGradient id="ny-shine-g"><stop offset="0" stop-color="#E2A93A" stop-opacity="0"/><stop offset=".3" stop-color="#E9B54A" stop-opacity=".9"/><stop offset=".5" stop-color="#FFF0BE" stop-opacity="1"/><stop offset=".7" stop-color="#E9B54A" stop-opacity=".9"/><stop offset="1" stop-color="#E2A93A" stop-opacity="0"/></linearGradient>`
      + `<mask id="ny-cord-mask" maskUnits="userSpaceOnUse" x="0" y="-5" width="${width}" height="10"><g style="filter:brightness(0) invert(1)">${body}</g></mask></defs>`
      + `<rect class="ny-shine" x="-260" y="-5" width="150" height="10" fill="url(#ny-shine-g)" mask="url(#ny-cord-mask)"/>`;
  }
  function placeCord() {
    const header = screen.querySelector('header'), box = header && header.getBoundingClientRect();
    if (!box || !box.width) { cord.style.display = 'none'; return; }
    const origin = screen.getBoundingClientRect(), scale = origin.width / screen.clientWidth || 1, width = Math.round(box.width / scale);
    cord.style.display = '';
    cord.style.left = `${(box.left - origin.left) / scale}px`;
    cord.style.top = `${(box.bottom - origin.top) / scale - 6}px`;
    if (cord.dataset.width !== String(width)) {
      cord.dataset.width = String(width);
      cord.setAttribute('width', width); cord.setAttribute('height', 10); cord.setAttribute('viewBox', `0 -5 ${width} 10`);
      cord.innerHTML = strands(width);
    }
  }

  function place() {
    placeCord();
    const name = screen.querySelector('#station-name');
    const box = name && name.getBoundingClientRect();
    if (!box || !box.width) { seal.hidden = true; return; }
    seal.hidden = false;
    const origin = screen.getBoundingClientRect(), scale = origin.width / screen.clientWidth || 1;
    // 駅名の文字の右に寄せる（駅名の箱は文字より広いことがあるので、文字の幅を測る）
    const range = document.createRange(); range.selectNodeContents(name);
    const text = range.getBoundingClientRect();
    seal.style.left = `${(text.right - origin.left) / scale + 22}px`;
    seal.style.top = `${(text.top - origin.top) / scale + text.height / scale / 2 - 31}px`;
  }

  // かたどる形。200×140 の枠に描き、塗った所から点を拾う。西暦は画面の日付の年
  const year = () => new Date(typeof displayTime === 'function' ? displayTime() : Date.now()).getFullYear();
  const DREAMS = [
    // 富士山と初日の出
    { lines: ['M0 138L68 48Q76 40 86 42L114 42Q124 40 132 48L200 138', 'M56 64L72 76L86 64L100 78L114 64L128 76L144 64', 'M148 26A18 18 0 1 0 184 26A18 18 0 1 0 148 26'] },
    { text: () => String(year()), caption: '謹賀新年' }
  ];
  const COUNT = 520, FIRST = 40, EVERY = 180, GATHER = 3.5, HOLD = 6, SCATTER = 3.5;
  function points(dream) {
    const c = document.createElement('canvas'); c.width = 200; c.height = 140;
    const g = c.getContext('2d'); g.fillStyle = '#000';
    if (dream.text) {
      g.font = "800 92px 'Shippori Mincho', serif"; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillText(dream.text(), 100, 74, 196);
    } else {
      g.strokeStyle = '#000'; g.lineWidth = 5; g.lineJoin = g.lineCap = 'round';
      for (const d of dream.lines) g.stroke(new Path2D(d));
    }
    const data = g.getImageData(0, 0, 200, 140).data, list = [];
    for (let y = 1; y < 140; y += 3) for (let x = 1; x < 200; x += 3) if (data[(y * 200 + x) * 4 + 3] > 128) list.push([x, y]);
    const r = random(977);
    return Array.from({ length: COUNT }, (_, i) => { const [x, y] = list[Math.floor(i * list.length / COUNT)]; return [x + (r() - .5) * 2.4, y + (r() - .5) * 2.4]; })
      .sort(() => r() - .5);
  }
  const shapes = DREAMS.map(dream => dream.text ? null : points(dream));
  const dust = document.createElement('canvas');
  dust.className = 'ny-paper';
  front.append(dust);
  const caption = document.createElement('div');
  caption.className = 'ny-dream';
  front.append(caption);
  let home = [], spot = { x: 0, y: 0, scale: .8 };
  function homes() {
    const w = screen.clientWidth, h = screen.clientHeight, r = random(4242);
    dust.width = w; dust.height = h;
    home = Array.from({ length: COUNT }, () => [w * .80 + gauss(r) * w * .3, h * .03 + Math.abs(gauss(r)) * h * .09, .5 + r() * 1.3, r() * 6.28]);
    const name = screen.querySelector('#station-name'), date = screen.querySelector('#clock-date'), header = screen.querySelector('header');
    if (!name || !date || !header) return;
    const origin = screen.getBoundingClientRect(), scale = origin.width / screen.clientWidth || 1;
    const left = (seal.getBoundingClientRect().right - origin.left) / scale, right = (date.getBoundingClientRect().left - origin.left) / scale;
    const top = (header.getBoundingClientRect().top - origin.top) / scale;
    spot = { x: (left + right) / 2 - 100 * .8 - 40, y: Math.max(8, top - 30), scale: .8 };
    caption.style.left = `${spot.x + 200 * spot.scale + 22}px`;
    caption.style.top = `${spot.y + 10}px`;
  }
  const ease = t => t < .5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
  // 動く粒は、ふだんも右上の金砂子の一部として元の場所に置いておく（形をかたどるときは、その粒そのものが飛んで行って戻る）
  let resting = false;
  function dream(s) {
    const n = Math.floor((s - FIRST) / EVERY), t = s - FIRST - n * EVERY;
    const active = s >= FIRST && t <= GATHER + HOLD + SCATTER;
    caption.classList.toggle('is-shown', active && !!DREAMS[n % DREAMS.length].caption && t > GATHER * .8 && t < GATHER + HOLD);
    if (!active && resting) return;
    resting = !active;
    const c = dust.getContext('2d');
    c.clearRect(0, 0, dust.width, dust.height);
    let shape = null;
    if (active) {
      const dreamNow = DREAMS[n % DREAMS.length];
      shape = shapes[n % DREAMS.length] || (dreamNow.cached && dreamNow.cached.year === year() ? dreamNow.cached.points : (dreamNow.cached = { year: year(), points: points(dreamNow) }).points);
      caption.textContent = dreamNow.caption || '';
    }
    for (let i = 0; i < COUNT; i++) {
      const [hx, hy, size, phase] = home[i];
      let x = hx, y = hy, p = 0;
      if (shape) {
        // 1粒ずつ少しずらして動き出す
        const delay = (i % 40) / 40 * .9;
        p = t < GATHER + HOLD ? ease(Math.min(1, Math.max(0, (t - delay) / (GATHER - .9)))) : 1 - ease(Math.min(1, Math.max(0, (t - GATHER - HOLD - delay) / (SCATTER - .9))));
        const [sx, sy] = shape[i], tx = spot.x + sx * spot.scale, ty = spot.y + sy * spot.scale;
        x = hx + (tx - hx) * p + Math.sin(p * Math.PI) * 40 * Math.sin(phase);
        y = hy + (ty - hy) * p - Math.sin(p * Math.PI) * 30;
      }
      // 止まっているときは周りの金砂子と同じ見え方。飛んでいるあいだと形の中では少しきらめく
      c.globalAlpha = (.5 + .4 * Math.abs(Math.sin(phase * 3))) * (1 - .25 * p) + p * .25 * (.6 + .4 * Math.abs(Math.sin(s * 2 + phase)));
      c.fillStyle = i % 7 ? '#D9B45A' : '#F3D88C';
      c.beginPath(); c.arc(x, y, size, 0, 6.2832); c.fill();
    }
    c.globalAlpha = 1;
  }

  // 少し見ていると気付く動き（数秒〜数十秒に一度、1つだけ起きる）
  const glint = document.createElement('canvas');
  glint.className = 'ny-paper';
  front.append(glint);
  let leafIn = between(MID_EVERY.leaf) * .3, sparks = [], shineIn = between(MID_EVERY.shine) * .3, shineAt = -1;
  function mid(dt) {
    const g = glint.getContext('2d');
    if (glint.width !== dust.width) { glint.width = dust.width; glint.height = dust.height; }
    // 切箔が1枚ずつ、ときどききらっと光る
    {
      if ((leafIn -= dt) <= 0 && leaves.length) {
        leafIn = between(MID_EVERY.leaf);
        const leaf = leaves[Math.floor(Math.random() * leaves.length)];
        sparks.push({ ...leaf, life: 0, dur: 1.4, turn: Math.random() * .6 });
      }
      g.clearRect(0, 0, glint.width, glint.height);
      sparks = sparks.filter(s => (s.life += dt) < s.dur);
      for (const s of sparks) {
        const p = s.life / s.dur, k = Math.sin(Math.PI * p), size = (7 + s.s * 1.6) * k;
        g.save(); g.translate(s.x, s.y); g.rotate(s.turn + p * .5);
        const halo = g.createRadialGradient(0, 0, 0, 0, 0, size * 1.4);
        // 生成りの紙の上では白い光は見えないので、金の縁と金の暈で光らせる
        halo.addColorStop(0, `rgba(226,176,64,${(.55 * k).toFixed(3)})`); halo.addColorStop(1, 'rgba(226,176,64,0)');
        g.fillStyle = halo; g.beginPath(); g.arc(0, 0, size * 1.4, 0, 6.2832); g.fill();
        const spark = z => { g.beginPath(); g.moveTo(0, -z); g.quadraticCurveTo(z * .12, -z * .12, z, 0); g.quadraticCurveTo(z * .12, z * .12, 0, z);
          g.quadraticCurveTo(-z * .12, z * .12, -z, 0); g.quadraticCurveTo(-z * .12, -z * .12, 0, -z); g.fill(); };
        g.fillStyle = `rgba(196,140,38,${k.toFixed(3)})`; spark(size);
        g.fillStyle = `rgba(255,250,228,${k.toFixed(3)})`; spark(size * .8);
        g.restore();
      }
    }
    // 水引の上を金の光が通る
    {
      const rect = cord.querySelector('.ny-shine'), width = Number(cord.dataset.width) || 0;
      if (!rect || !width) return;
      if (shineAt < 0 && (shineIn -= dt) <= 0) shineAt = 0;
      if (shineAt >= 0) {
        shineAt += dt;
        const p = shineAt / 2.6, e = p < .5 ? 2 * p * p : 1 - Math.pow(-2 * p + 2, 2) / 2;
        rect.setAttribute('x', (-260 + (width + 280) * e).toFixed(1));
        if (p >= 1) { shineAt = -1; shineIn = between(MID_EVERY.shine); rect.setAttribute('x', -260); }
      }
    }
  }
  function layout() { paper(); place(); homes(); resting = false; dream(0); }
  const observer = new ResizeObserver(layout);
  observer.observe(screen);
  const timer = setInterval(place, 5000);
  layout();
  let frame = 0, last = 0, skip = false, shown = 0;
  function tick(now) {
    frame = requestAnimationFrame(tick);
    skip = !skip;
    if (skip) return;
    const dt = Math.min(.1, (now - (last || now)) / 1000);
    last = now;
    if (hidden()) return;
    shown += dt;
    dream(shown);
    mid(dt);
  }
  if (motion) frame = requestAnimationFrame(tick);
  return () => { cancelAnimationFrame(frame); clearInterval(timer); observer.disconnect(); };
});
