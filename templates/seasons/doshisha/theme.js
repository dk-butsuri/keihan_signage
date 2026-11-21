// 同志社創立記念日（1875年11月29日）: 昼の同志社香里の構内（青空、流れる雲、茶色のタイルの校舎）。見出しの空きに社旗（紫の地に白抜きの徽章）を立て、「同志社 創立○年」を添える。
// 雲はいつもゆっくり流れ、旗ははためいている。ときどき風が強まって、旗が大きくなびく。
// ずっと見ている人への仕掛け: 数分に一度、日付の行がしばらく「1875年11月29日　同志社英学校 開校」に入れ替わる。
window.signageSeason.define('doshisha', ({ screen, back, front, motion, hidden }) => {
  const GUST_FIRST = 12, GUST_EVERY = [20, 40], GUST_SECONDS = 4.5;
  const SAY_FIRST = 120, SAY_EVERY = 240, SAY_SECONDS = 9;
  const between = ([a, b]) => a + Math.random() * (b - a);
  function random(seed) {
    let s = seed >>> 0;
    return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
  }

  // 地: 昼の同志社香里。青空、ゆっくり流れる雲、茶色のタイル張りの校舎と木立、グラウンド
  const sky = document.createElement('canvas'), clouds = document.createElement('div'), campus = document.createElement('canvas');
  sky.className = 'ds-sky'; clouds.className = 'ds-clouds'; campus.className = 'ds-campus';
  back.append(sky, clouds, campus);
  let drifting = [];
  function cloud(r, cw, ch) {
    const c = document.createElement('canvas');
    c.width = cw; c.height = ch;
    const g = c.getContext('2d'), puffs = 16;
    for (let pass = 0; pass < 2; pass++) {
      for (let i = 0; i < puffs; i++) {
        const u = i / (puffs - 1), x = cw * (.12 + .76 * u) + (r() - .5) * cw * .05;
        const rad = ch * (.16 + .2 * Math.sin(Math.PI * u) + r() * .06), y = ch * .66 - rad * (.45 + r() * .1);
        const f = g.createRadialGradient(x - rad * .25, y - rad * .35, rad * .1, x, y, rad);
        if (pass) { f.addColorStop(0, 'rgba(255,255,255,1)'); f.addColorStop(.75, 'rgba(250,252,255,.95)'); f.addColorStop(1, 'rgba(250,252,255,0)'); }
        else { f.addColorStop(0, 'rgba(200,214,230,.9)'); f.addColorStop(1, 'rgba(200,214,230,0)'); }
        g.fillStyle = f; g.beginPath(); g.arc(x, y + (pass ? 0 : rad * .18), rad, 0, 6.2832); g.fill();
      }
    }
    return c;
  }
  function paint() {
    const w = screen.clientWidth, h = screen.clientHeight, horizon = h * .62;
    sky.width = w; sky.height = h; campus.width = w; campus.height = h;
    let c = sky.getContext('2d');
    const air = c.createLinearGradient(0, 0, 0, horizon);
    air.addColorStop(0, '#5FA2D6'); air.addColorStop(.6, '#9CCBEA'); air.addColorStop(1, '#D8ECF6');
    c.fillStyle = air; c.fillRect(0, 0, w, h);
    const sun = c.createRadialGradient(w * .08, -h * .05, 0, w * .08, -h * .05, h * .6);
    sun.addColorStop(0, 'rgba(255,250,230,.55)'); sun.addColorStop(1, 'rgba(255,250,230,0)');
    c.fillStyle = sun; c.fillRect(0, 0, w, h);

    // 雲: 高いところほど大きく速く。ブラウザの合成で動かすので、描き直さずに滑らかに流れる
    drifting.forEach(a => a.cancel()); drifting = []; clouds.textContent = '';
    const r = random(1951);
    for (let i = 0; i < 8; i++) {
      const depth = i / 7, cw = Math.round(420 - 220 * depth + r() * 80), ch = Math.round(cw * .42);
      const el = cloud(r, cw, ch);
      el.className = 'ds-cloud';
      el.style.top = `${Math.round(10 + depth * horizon * .5 + r() * 30)}px`;
      el.style.opacity = (.95 - depth * .3).toFixed(2);
      clouds.append(el);
      const speed = 9 - depth * 5, duration = (w + cw) / speed * 1000, start = r();
      if (motion) drifting.push(el.animate([{ transform: `translateX(${-cw}px)` }, { transform: `translateX(${w}px)` }], { duration, iterations: Infinity, delay: -start * duration }));
      else el.style.transform = `translateX(${(start * (w + cw) - cw).toFixed(0)}px)`;
    }

    c = campus.getContext('2d');
    const tone = (x, y, bw, bh, base, far) => {
      const f = c.createLinearGradient(x, 0, x + bw, 0);
      f.addColorStop(0, base[0]); f.addColorStop(1, base[1]);
      c.fillStyle = f; c.fillRect(x, y, bw, bh);
      // タイルの横目地
      c.fillStyle = far ? 'rgba(255,255,255,.04)' : 'rgba(60,36,24,.10)';
      for (let ty = y + 4; ty < y + bh; ty += 4) c.fillRect(x, ty, bw, 1);
    };
    const block = (x, floors, bw, far) => {
      const fh = far ? 24 : 34, bh = floors * fh + 16, y = horizon - bh;
      tone(x, y, bw, bh, far ? ['#CDB8A8', '#BCA697'] : ['#B98D74', '#9C7259'], far);
      c.fillStyle = far ? '#D8C6B8' : '#D9C2AE'; c.fillRect(x - 3, y - 6, bw + 6, 8);
      const ww = far ? 16 : 24, gap = far ? 10 : 14;
      for (let f = 0; f < floors; f++) {
        const wy = y + 14 + f * fh;
        for (let wx = x + 12; wx + ww < x + bw - 8; wx += ww + gap) {
          const glass = c.createLinearGradient(0, wy, 0, wy + fh * .55);
          glass.addColorStop(0, far ? '#B9D4E6' : '#A9CBE3'); glass.addColorStop(1, far ? '#8FB0C8' : '#5E84A2');
          c.fillStyle = '#EEE6DC'; c.fillRect(wx - 2, wy - 2, ww + 4, fh * .55 + 4);
          c.fillStyle = glass; c.fillRect(wx, wy, ww, fh * .55);
          c.fillStyle = 'rgba(255,255,255,.35)'; c.fillRect(wx, wy, ww * .45, 2);
        }
      }
      // 階段室のガラスの縦長窓
      if (!far) {
        const sx = x + bw * .62;
        c.fillStyle = '#E6DDD2'; c.fillRect(sx - 4, y - 18, 34, bh + 18);
        const g = c.createLinearGradient(sx, 0, sx + 26, 0);
        g.addColorStop(0, '#9EC2DC'); g.addColorStop(1, '#6E92AE');
        c.fillStyle = g; c.fillRect(sx, y - 12, 26, bh + 6);
      }
    };
    const rr = random(75);
    for (let x = -40; x < w; x += 260 + rr() * 120) block(x, 4 + Math.floor(rr() * 3), 200 + rr() * 90, true);
    c.fillStyle = 'rgba(214,234,246,.45)'; c.fillRect(0, 0, w, horizon);
    for (let x = -60; x < w; x += 420 + rr() * 160) block(x, 4 + Math.floor(rr() * 2), 300 + rr() * 120, false);
    // 木立
    for (let x = -20; x < w + 20; x += 40 + rr() * 90) {
      if (rr() < .25) continue;
      const tall = rr(), s = 18 + tall * 34, top = horizon - 20 - tall * 70;
      c.fillStyle = '#5A4636'; c.fillRect(x - 2, top + s * .6, 4, horizon - top - s * .6 + 4);
      for (let k = 0; k < 9; k++) {
        const px = x + (rr() - .5) * s * 1.3, py = top + rr() * s * 1.1, pr = s * (.28 + rr() * .3);
        const leaf = c.createRadialGradient(px - pr * .35, py - pr * .45, pr * .1, px, py, pr);
        leaf.addColorStop(0, '#86A86A'); leaf.addColorStop(.65, '#5B8048'); leaf.addColorStop(1, 'rgba(62,92,52,.9)');
        c.fillStyle = leaf; c.beginPath(); c.arc(px, py, pr, 0, 6.2832); c.fill();
      }
    }
    // 生け垣
    for (let x = -10; x < w + 10; x += 14) {
      const pr = 10 + rr() * 6, leaf = c.createRadialGradient(x - 3, horizon - 6, 1, x, horizon - 2, pr);
      leaf.addColorStop(0, '#7C9E60'); leaf.addColorStop(1, '#46693A');
      c.fillStyle = leaf; c.beginPath(); c.arc(x, horizon - 2, pr, Math.PI, 0); c.fill();
    }
    // 遠くほど空気で白む: 校舎と木立全体に薄く空の色をかける
    c.fillStyle = 'rgba(214,232,244,.22)'; c.fillRect(0, 0, w, horizon);
    // グラウンド
    c.fillStyle = '#5E8A45'; c.fillRect(0, horizon, w, 10);
    const field = c.createLinearGradient(0, horizon + 10, 0, h);
    field.addColorStop(0, '#D9C6A6'); field.addColorStop(1, '#C7AF8C');
    c.fillStyle = field; c.fillRect(0, horizon + 10, w, h - horizon - 10);
    for (let i = 0; i < w * (h - horizon) / 90; i++) {
      c.fillStyle = rr() < .5 ? 'rgba(255,255,255,.12)' : 'rgba(90,70,40,.10)';
      c.fillRect(rr() * w, horizon + 10 + rr() * (h - horizon), 1.5, 1.5);
    }
  }

  // 社旗。平らな旗を一度描いておき、縦に細く切って波の高さにずらして貼る
  const CW = 156, CH = 116, X0 = 13, Y0 = 12, W = 126, H = 84, dpr = Math.min(2, window.devicePixelRatio || 1);
  const flat = document.createElement('canvas');
  flat.width = W * dpr; flat.height = H * dpr;
  (() => {
    const c = flat.getContext('2d'), r = random(1893);
    c.scale(dpr, dpr);
    const g = c.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, '#6A0A6C'); g.addColorStop(1, '#58005A');
    c.fillStyle = g; c.fillRect(0, 0, W, H);
    for (let i = 0; i < 900; i++) {
      c.fillStyle = r() < .5 ? `rgba(255,255,255,${r() * .035})` : `rgba(0,0,0,${r() * .08})`;
      c.fillRect(r() * W, r() * H, 1, 1);
    }
    c.fillStyle = 'rgba(0,0,0,.22)'; c.fillRect(0, 0, 4, H);
    // 徽章（1893年制定）: 下向きの正三角形3つが、中心の1点で接する。上に1つ、下に2つ
    const s = 30, k = s * Math.sqrt(3) / 2, cx = W / 2 + 2, cy = H / 2;
    c.fillStyle = '#FAF7FC';
    for (const [ox, oy] of [[0, -k], [-s / 2, 0], [s / 2, 0]]) {
      const x = cx + ox, y = cy + oy;
      c.beginPath(); c.moveTo(x - s / 2, y); c.lineTo(x + s / 2, y); c.lineTo(x, y + k); c.closePath(); c.fill();
    }
  })();

  const box = document.createElement('div');
  box.className = 'ds-box';
  box.innerHTML = `<canvas class="ds-flag" width="${CW * dpr}" height="${CH * dpr}" style="width:${CW}px;height:${CH}px"></canvas>`
    + '<div class="ds-label"><b class="ds-years"></b><span><i class="ds-day is-on"></i><i>1875年11月29日　同志社英学校 開校</i></span></div>';
  front.append(box);
  const flag = box.querySelector('.ds-flag'), fc = flag.getContext('2d'), says = box.querySelectorAll('.ds-label i');
  fc.scale(dpr, dpr);

  function draw(t, amp) {
    fc.clearRect(0, 0, CW, CH);
    // 旗竿と竿頭の玉
    const pole = fc.createLinearGradient(X0 - 4, 0, X0, 0);
    pole.addColorStop(0, '#8E8796'); pole.addColorStop(.5, '#E8E4EC'); pole.addColorStop(1, '#6E6876');
    fc.fillStyle = pole; fc.fillRect(X0 - 4, 6, 3.4, CH - 6);
    const ball = fc.createRadialGradient(X0 - 3.6, 3, .5, X0 - 2.3, 4.5, 4);
    ball.addColorStop(0, '#FFFFFF'); ball.addColorStop(1, '#9C95A4');
    fc.fillStyle = ball; fc.beginPath(); fc.arc(X0 - 2.3, 4.5, 3.6, 0, 6.2832); fc.fill();
    const wave = x => amp * Math.pow(x / W, .9) * Math.sin(x * .052 - t);
    for (let x = 0; x < W; x++) {
      const dy = wave(x), slope = (wave(x + 1) - dy) * 2;
      fc.drawImage(flat, x * dpr, 0, dpr, H * dpr, X0 + x, Y0 + dy, 1.4, H);
      const light = Math.max(-1, Math.min(1, slope * 1.1));
      fc.fillStyle = light > 0 ? `rgba(255,236,255,${(light * .2).toFixed(3)})` : `rgba(0,0,0,${(-light * .3).toFixed(3)})`;
      fc.fillRect(X0 + x, Y0 + dy, 1.4, H);
    }
  }

  const years = box.querySelector('.ds-years'), day = box.querySelector('.ds-day');
  function dayLabel() {
    const now = new Date(typeof displayTime === 'function' ? displayTime() : Date.now());
    // 読み込み直後は画面の時計がまだ合っておらず1970年を返すので、合うまで待つ（でないと「創立95年」になる）
    if (now.getFullYear() < 2000) { setTimeout(dayLabel, 300); return; }
    const left = now.getMonth() === 10 ? 29 - now.getDate() : -1;
    years.textContent = `同志社 創立${now.getFullYear() - 1875}年`;
    day.textContent = left === 1 ? '11月29日・あした' : left > 1 ? `11月29日・あと${left}日` : '11月29日';
  }
  dayLabel();

  function place() {
    const header = screen.querySelector('header'), name = screen.querySelector('#station-name');
    if (!header || !name) { box.hidden = true; return; }
    box.hidden = false;
    const origin = screen.getBoundingClientRect(), scale = origin.width / screen.clientWidth || 1;
    const h = header.getBoundingClientRect(), n = name.getBoundingClientRect();
    box.style.left = `${(n.right - origin.left) / scale + 80}px`;
    box.style.top = `${(h.top - origin.top) / scale + h.height / scale / 2 - CH / 2 - 10}px`;
  }
  let size = '';
  const observer = new ResizeObserver(() => {
    const now = `${screen.clientWidth}x${screen.clientHeight}`;
    if (now !== size) { size = now; paint(); }
    place();
  });
  observer.observe(screen);
  const timer = setInterval(() => { place(); dayLabel(); }, 5000);
  const ready = setTimeout(() => box.classList.add('is-ready'), 2000);
  paint(); place(); draw(0, 4);

  let frame = 0, last = 0, shown = 0, away = 0, next = GUST_FIRST, gust = -99, saying = false, phase = 0;
  function tick(now) {
    frame = requestAnimationFrame(tick);
    const dt = Math.min(.1, (now - (last || now)) / 1000);
    last = now;
    // 時報などで少し隠れただけなら続きから、3秒より長く隠れたら最初から
    if (hidden()) { away += dt; if (away > 3 && shown) { shown = 0; next = GUST_FIRST; gust = -99; } return; }
    away = 0; shown += dt;
    const s = shown;
    if (s >= next) { gust = s; next = s + GUST_SECONDS + between(GUST_EVERY); }
    // 風の強まりは、ふくらんでから静まる山なり。波の速さも少し上げる
    const g = s - gust < GUST_SECONDS ? Math.sin(Math.PI * (s - gust) / GUST_SECONDS) : 0;
    phase += dt * (2.2 + 1.6 * g);
    draw(phase, 3.6 + 7 * g);
    const on = s >= SAY_FIRST && (s - SAY_FIRST) % SAY_EVERY < SAY_SECONDS;
    if (on !== saying) { saying = on; says[0].classList.toggle('is-on', !on); says[1].classList.toggle('is-on', on); }
  }
  if (motion) frame = requestAnimationFrame(tick);

  return () => { drifting.forEach(a => a.cancel()); cancelAnimationFrame(frame); clearInterval(timer); clearTimeout(ready); observer.disconnect(); };
});
