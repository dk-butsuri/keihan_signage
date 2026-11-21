// 節分: 玄関の焼杉の板壁。見出しの空きに、檜の枡に盛った福豆と、釘に掛けた赤鬼のお面を置き、筆の「鬼は外　福は内」を添える。
// お面は釘を支点にいつもかすかに揺れている。ときどき枡から豆がひと粒飛んでお面に当たり、お面が揺れて、豆は枡に戻る。
// ずっと見ている人への仕掛け: 数分に一度、お面がくるりと裏返ってお多福になり、札の「福は内」が金に変わる。しばらくして鬼に戻る。
window.signageSeason.define('setsubun', ({ screen, back, front, motion, hidden }) => {
  const THROW_FIRST = 10, THROW_EVERY = [25, 45];
  const FLIP_FIRST = 150, FLIP_EVERY = 270, FLIP_SECONDS = 10;
  const between = ([a, b]) => a + Math.random() * (b - a);
  function random(seed) {
    let s = seed >>> 0;
    return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
  }

  const wall = document.createElement('canvas');
  wall.className = 'sb-wall';
  back.append(wall);
  // 焼杉: 縦に張った板。焦げた表面の細かいひび（横向きの鱗のような割れ）と木目、板の継ぎ目
  function paint() {
    const w = screen.clientWidth, h = screen.clientHeight;
    wall.width = w; wall.height = h;
    const c = wall.getContext('2d'), r = random(203);
    for (let x = 0; x < w;) {
      const bw = 150 + r() * 70, tone = 18 + r() * 8;
      c.fillStyle = `rgb(${tone + 3},${tone + 1},${tone})`;
      c.fillRect(x, 0, bw, h);
      c.lineCap = 'round';
      for (let i = 0; i < 34; i++) {
        const gx = x + r() * bw, amp = 2 + r() * 7, period = 300 + r() * 500, phase = r() * 6.28;
        c.strokeStyle = `rgba(140,126,112,${.025 + r() * .05})`;
        c.lineWidth = .5 + r() * 1.1;
        c.beginPath();
        for (let y = -10; y <= h + 10; y += 20) {
          const px = gx + Math.sin(y / period * 6.28 + phase) * amp;
          y < 0 ? c.moveTo(px, y) : c.lineTo(px, y);
        }
        c.stroke();
      }
      for (let i = 0; i < bw * h / 260; i++) {
        const cx = x + r() * bw, cy = r() * h, len = 5 + r() * 14, tilt = (r() - .5) * 2.5;
        c.strokeStyle = `rgba(0,0,0,${.25 + r() * .3})`; c.lineWidth = .8 + r() * .8;
        c.beginPath(); c.moveTo(cx, cy); c.lineTo(cx + len, cy + tilt); c.stroke();
        c.strokeStyle = `rgba(255,236,214,${.02 + r() * .035})`; c.lineWidth = .7;
        c.beginPath(); c.moveTo(cx, cy - 1.4); c.lineTo(cx + len, cy + tilt - 1.4); c.stroke();
      }
      x += bw;
      c.fillStyle = 'rgba(0,0,0,.65)'; c.fillRect(x - 1.5, 0, 2.5, h);
      c.fillStyle = 'rgba(255,236,214,.045)'; c.fillRect(x + 1, 0, 1, h);
    }
    // 玄関の灯りが見出しのあたりにだけ落ちる
    const light = c.createRadialGradient(w * .32, -h * .05, 0, w * .32, -h * .05, h * .75);
    light.addColorStop(0, 'rgba(255,205,150,.07)'); light.addColorStop(1, 'rgba(255,205,150,0)');
    c.fillStyle = light; c.fillRect(0, 0, w, h);
    const shade = c.createRadialGradient(w / 2, h / 2, h * .45, w / 2, h / 2, w * .75);
    shade.addColorStop(0, 'rgba(0,0,0,0)'); shade.addColorStop(1, 'rgba(0,0,0,.5)');
    c.fillStyle = shade; c.fillRect(0, 0, w, h);
  }

  // 枡と福豆
  const r = random(23), beans = [];
  for (let i = 0; i < 64; i++) {
    const u = r(), v = r(), dome = (1 - ((u - .5) * 2) ** 2) * Math.pow(Math.max(0, 1 - ((v - .5) * 2) ** 2), .6);
    const lift = 15 * dome + r() * 2;
    beans.push({ x: -28 + u * 55 + v * 10, y: -.5 - v * 7 - lift, a: r() * 180, mark: r() < .45, key: v - lift / 40 });
  }
  beans.sort((a, b) => b.key - a.key);
  const top = beans.reduce((best, b, i) => (b.y < beans[best].y && Math.abs(b.x - 4) < 14 ? i : best), 0);
  const bean = (b, i) => `<g data-bean="${i}" transform="translate(${b.x.toFixed(1)} ${b.y.toFixed(1)}) rotate(${b.a.toFixed(0)})">`
    + '<ellipse rx="4.3" ry="3.7" fill="url(#sb-bean)" stroke="#8A6030" stroke-width=".35"/>'
    + (b.mark ? '<path d="M-1.6 -3.2 Q0 -3.9 1.6 -3.2" stroke="#6B4520" stroke-width=".9" fill="none" stroke-linecap="round"/>' : '')
    + '<ellipse cx="-1.4" cy="-1.3" rx="1.5" ry=".8" fill="#FFF6E0" opacity=".38"/></g>';
  const grain = (xs, y1, y2) => xs.map(x => `<path d="M${x} ${y1} Q${x + 1.2} ${(y1 + y2) / 2} ${x - .4} ${y2}"/>`).join('');

  const box = document.createElement('div');
  box.className = 'sb-box';
  box.innerHTML = '<svg class="sb-masu" width="110" height="96" viewBox="-40 -50 110 96">'
    + '<defs>'
    + '<radialGradient id="sb-bean" cx=".38" cy=".35" r=".75"><stop offset="0" stop-color="#F0D49A"/><stop offset=".6" stop-color="#D2A462"/><stop offset="1" stop-color="#A97A3E"/></radialGradient>'
    + '<linearGradient id="sb-hinoki" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#E9D4A6"/><stop offset=".5" stop-color="#DEC592"/><stop offset="1" stop-color="#D2B680"/></linearGradient>'
    + '<radialGradient id="sb-oni" cx=".4" cy=".35" r=".75"><stop offset="0" stop-color="#D9503F"/><stop offset=".65" stop-color="#A82A20"/><stop offset="1" stop-color="#6E1611"/></radialGradient>'
    + '<linearGradient id="sb-horn" x1="0" y1="1" x2="0" y2="0"><stop offset="0" stop-color="#C99A42"/><stop offset="1" stop-color="#F4E0A4"/></linearGradient>'
    + '<radialGradient id="sb-okame" cx=".42" cy=".38" r=".75"><stop offset="0" stop-color="#FCF5EA"/><stop offset=".7" stop-color="#EEDDC6"/><stop offset="1" stop-color="#D6BD9C"/></radialGradient>'
    + '<radialGradient id="sb-blush"><stop offset="0" stop-color="#E5605C" stop-opacity=".55"/><stop offset="1" stop-color="#E5605C" stop-opacity="0"/></radialGradient>'
    + '<filter id="sb-burn"><feGaussianBlur stdDeviation=".35"/></filter>'
    + '</defs>'
    + '<ellipse cx="4" cy="43" rx="44" ry="4" fill="#000" opacity=".5"/>'
    + '<path d="M-34 2 L30 2 L42 -8 L-22 -8Z" fill="#E6D3AA"/>'
    + '<path d="M-30.8 .4 L27.5 .4 L38.5 -6.6 L-19.6 -6.6Z" fill="#5E4428"/>'
    + '<ellipse cx="5" cy="-5" rx="33" ry="11" fill="#A27741"/>'
    + beans.map(bean).join('')
    + '<path d="M-34 2 L30 2 L27.5 .4 L-30.8 .4Z" fill="#EFDFBC"/><path d="M30 2 L42 -8 L38.5 -6.6 L27.5 .4Z" fill="#E2CDA0"/>'
    + '<rect x="-34" y="2" width="64" height="40" fill="url(#sb-hinoki)"/>'
    + '<g fill="none" stroke="#C3A26C" stroke-width=".6" opacity=".55">' + grain([-26, -17, -9, 6, 15, 24], 4, 40) + '</g>'
    + '<g fill="#CDB27F">' + [4, 14, 24, 34].map(y => `<rect x="-34" y="${y}" width="3.2" height="5"/>`).join('') + '</g>'
    + '<path d="M30 2 L42 -8 L42 32 L30 42Z" fill="#B4965F"/>'
    + '<g fill="none" stroke="#9A7C4A" stroke-width=".6" opacity=".6">' + grain([34, 38], -2, 34) + '</g>'
    + '<path d="M-34 2 H30 M30 2 V42" stroke="#F4E6C6" stroke-width=".7" opacity=".7"/>'
    + '<g filter="url(#sb-burn)"><circle cx="-2" cy="22" r="13.5" fill="none" stroke="#5B3518" stroke-width="1.5" opacity=".75"/>'
    + '<text class="sb-brand" x="-2" y="30.5" text-anchor="middle">福</text></g>'
    + '</svg>'
    + '<div class="sb-hang">'
    + '<svg viewBox="-42 -6 84 100"><path d="M-25 54 L0 0 L25 54" fill="none" stroke="#C9B48E" stroke-width=".9" opacity=".75"/>'
    + '<circle r="2.6" fill="#5C554E"/><circle cx="-.7" cy="-.8" r=".9" fill="#A79C90"/></svg>'
    + '<div class="sb-face">'
    // 赤鬼
    + '<svg viewBox="-42 -6 84 100">'
    + '<path d="M-17 41 Q-23 27 -21 13 Q-13 24 -8 38Z M17 41 Q23 27 21 13 Q13 24 8 38Z" fill="url(#sb-horn)"/>'
    + '<path d="M-19.5 30 Q-15.5 31 -12.5 29 M-20.6 22 Q-17.5 23 -15.6 21.6 M19.5 30 Q15.5 31 12.5 29 M20.6 22 Q17.5 23 15.6 21.6" stroke="#A97F35" stroke-width=".8" fill="none" opacity=".7"/>'
    + '<ellipse cx="-27.5" cy="59" rx="4.5" ry="7.5" fill="#8C2119"/><ellipse cx="27.5" cy="59" rx="4.5" ry="7.5" fill="#8C2119"/>'
    + '<path d="M0 31 C18 31 28 44 28 60 C28 78 17 89 0 89 C-17 89 -28 78 -28 60 C-28 44 -18 31 0 31Z" fill="url(#sb-oni)" stroke="#5A120E" stroke-width=".6"/>'
    + '<g fill="#1E1716">' + [[-20, 39, 7.5], [-10.5, 34, 7.5], [0, 32, 7.5], [10.5, 34, 7.5], [20, 39, 7.5], [-25, 46, 5], [25, 46, 5]].map(([x, y, s]) => `<circle cx="${x}" cy="${y}" r="${s}"/>`).join('') + '</g>'
    + '<path d="M-14 34 a4 4 0 0 1 5 -3 M-1 31 a4 4 0 0 1 5 -2 M12 34 a4 4 0 0 1 5 -2" stroke="#4E403C" stroke-width=".9" fill="none"/>'
    + '<path d="M-23 47 Q-14 42 -4 51 L-6 54 Q-14 48.5 -22 51Z M23 47 Q14 42 4 51 L6 54 Q14 48.5 22 51Z" fill="#1E1716"/>'
    + '<ellipse cx="-12.5" cy="57" rx="6" ry="4.6" fill="#F6E7B8" stroke="#3A1410" stroke-width=".8"/><ellipse cx="12.5" cy="57" rx="6" ry="4.6" fill="#F6E7B8" stroke="#3A1410" stroke-width=".8"/>'
    + '<circle cx="-14.4" cy="57.4" r="2.5" fill="#1A1212"/><circle cx="10.6" cy="57.4" r="2.5" fill="#1A1212"/>'
    + '<path d="M-6 67 Q0 60.5 6 67 Q7 72 0 72 Q-7 72 -6 67Z" fill="#9A231B"/><ellipse cx="-2.7" cy="69.6" rx="1.5" ry="1.1" fill="#4A0E0A"/><ellipse cx="2.7" cy="69.6" rx="1.5" ry="1.1" fill="#4A0E0A"/>'
    + '<path d="M-15 76 Q0 73 15 76 Q11 86 0 86 Q-11 86 -15 76Z" fill="#3B0E0B"/>'
    + '<path d="M-13 76.3 Q0 73.6 13 76.3 L12 78.6 Q0 76.4 -12 78.6Z M-10.5 84 L-8.5 77.5 L-6.5 84.6Z M10.5 84 L8.5 77.5 L6.5 84.6Z" fill="#F3EAD6"/>'
    + '<ellipse cx="-15" cy="67" rx="5" ry="2.4" transform="rotate(-30 -15 67)" fill="#FFFFFF" opacity=".16"/><ellipse cx="-4" cy="45.5" rx="5" ry="1.6" fill="#FFFFFF" opacity=".12"/>'
    + '</svg>'
    // お多福
    + '<svg viewBox="-42 -6 84 100">'
    + '<path d="M0 32 C20 32 30 46 30 62 C30 80 18 90 0 90 C-18 90 -30 80 -30 62 C-30 46 -20 32 0 32Z" fill="url(#sb-okame)" stroke="#B89A78" stroke-width=".6"/>'
    + '<path d="M-30.5 60 C-33 37 -16 27 0 29.5 C16 27 33 37 30.5 60 C27 47 18 40 4 38.5 L0 44 L-4 38.5 C-18 40 -27 47 -30.5 60Z" fill="#1E1716"/>'
    + '<ellipse cx="-11" cy="48.5" rx="4" ry="1.9" fill="#2A2020" opacity=".85"/><ellipse cx="11" cy="48.5" rx="4" ry="1.9" fill="#2A2020" opacity=".85"/>'
    + '<path d="M-17 60 Q-12 56 -7 60 M7 60 Q12 56 17 60" stroke="#2A2020" stroke-width="1.6" fill="none" stroke-linecap="round"/>'
    + '<circle cx="-17" cy="71" r="8.5" fill="url(#sb-blush)"/><circle cx="17" cy="71" r="8.5" fill="url(#sb-blush)"/>'
    + '<path d="M-1.6 68 Q0 70.5 1.6 68" stroke="#B08F78" stroke-width="1" fill="none" stroke-linecap="round"/>'
    + '<path d="M-3.6 79 Q0 77.4 3.6 79 Q0 82 -3.6 79Z" fill="#C3332C"/>'
    + '<ellipse cx="-14" cy="66" rx="5" ry="2.4" transform="rotate(-30 -14 66)" fill="#FFFFFF" opacity=".35"/>'
    + '</svg>'
    + '</div></div>'
    + '<svg class="sb-bean" viewBox="-5 -4.5 10 9"><ellipse rx="4.3" ry="3.7" fill="url(#sb-bean)" stroke="#8A6030" stroke-width=".35"/><ellipse cx="-1.4" cy="-1.3" rx="1.5" ry=".8" fill="#FFF6E0" opacity=".38"/></svg>'
    + '<div class="sb-label"><b><i>鬼は外</i><i>福は内</i></b><span class="sb-day"></span></div>';
  front.append(box);
  const masu = box.querySelector('.sb-masu'), hang = box.querySelector('.sb-hang'), flying = box.querySelector('.sb-bean');
  const seated = masu.querySelector(`[data-bean="${top}"]`);

  // 節分は立春の前日。2021〜2056年は西暦を4で割って1余る年だけ2月2日、ほかは2月3日
  const day = box.querySelector('.sb-day'), KAN = ['', '一', '二', '三', '四', '五', '六', '七', '八', '九'];
  function dayLabel() {
    const now = new Date(typeof displayTime === 'function' ? displayTime() : Date.now());
    const date = now.getFullYear() % 4 === 1 ? 2 : 3;
    const left = now.getMonth() === 1 ? date - now.getDate() : now.getMonth() === 0 ? date + 31 - now.getDate() : -1;
    const head = `二月${KAN[date]}日　節分`;
    day.textContent = left === 1 ? `${head}・あした` : left > 1 && left < 10 ? `${head}・あと${KAN[left]}日` : head;
  }
  dayLabel();

  function place() {
    const header = screen.querySelector('header'), name = screen.querySelector('#station-name');
    if (!header || !name) { box.hidden = true; return; }
    box.hidden = false;
    const origin = screen.getBoundingClientRect(), scale = origin.width / screen.clientWidth || 1;
    const h = header.getBoundingClientRect(), n = name.getBoundingClientRect();
    box.style.left = `${(n.right - origin.left) / scale + 80}px`;
    box.style.top = `${(h.top - origin.top) / scale + h.height / scale / 2 - box.offsetHeight / 2 - 8}px`;
  }
  let size = '';
  const observer = new ResizeObserver(() => {
    const now = `${screen.clientWidth}x${screen.clientHeight}`;
    if (now !== size) { size = now; paint(); }
    place();
  });
  observer.observe(screen);
  const timer = setInterval(() => { place(); dayLabel(); }, 5000);
  paint(); place();

  // 豆がお面に当たって戻る。位置は枡とお面の、箱の中での位置から求める（画面全体の縮小に左右されない）
  let shot = null, kick = -99;
  const nail = () => ({ x: hang.offsetLeft + 42, y: hang.offsetTop + 6 });
  // svg には offsetLeft が無いので、画面上の位置の差を縮尺で割って箱の中の位置にする
  const seat = () => {
    const b = beans[top], m = masu.getBoundingClientRect(), o = box.getBoundingClientRect(), k = o.width / box.offsetWidth || 1;
    return { x: (m.left - o.left) / k + b.x + 40, y: (m.top - o.top) / k + b.y + 50 };
  };
  function sway(s) {
    const k = s - kick;
    return 2.2 * Math.sin(s / 6.2 * 6.2832) + (k >= 0 && k < 6 ? -11 * Math.exp(-k / 1.1) * Math.sin(k / 1.25 * 6.2832) : 0);
  }
  function fly(s, dt) {
    if (!shot) {
      const n = nail(), a = sway(s) * Math.PI / 180, from = seat();
      // 当てるのは鼻の少し左。当たるまでの揺れは小さいので、投げたときの位置を狙う
      shot = { t: 0, from, hit: { x: n.x - 6 * Math.cos(a) - 62 * Math.sin(a), y: n.y + 62 * Math.cos(a) - 6 * Math.sin(a) } };
      seated.style.visibility = 'hidden'; flying.style.visibility = 'visible';
    }
    shot.t += dt;
    const out = .5, home = .7, t = shot.t;
    let p, a, b, arc;
    if (t < out) { p = t / out; a = shot.from; b = shot.hit; arc = 30; }
    else {
      if (kick < s - 6) kick = s - (t - out);
      p = Math.min(1, (t - out) / home); a = shot.hit; b = shot.from; arc = 22;
    }
    const x = a.x + (b.x - a.x) * p, y = a.y + (b.y - a.y) * p - arc * 4 * p * (1 - p);
    flying.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) rotate(${(t * 720).toFixed(0)}deg)`;
    if (t >= out + home) { seated.style.visibility = ''; flying.style.visibility = 'hidden'; shot = null; return true; }
  }

  let frame = 0, skip = false, last = 0, shown = 0, away = 0, next = THROW_FIRST, fuku = false;
  function reset() {
    shown = 0; next = THROW_FIRST; kick = -99; shot = null;
    seated.style.visibility = ''; flying.style.visibility = 'hidden';
    if (fuku) { fuku = false; box.classList.remove('is-fuku'); }
  }
  function tick(now) {
    frame = requestAnimationFrame(tick);
    skip = !skip;
    if (skip) return;
    const dt = Math.min(.1, (now - (last || now)) / 1000);
    last = now;
    // 時報などで少し隠れただけなら続きから、3秒より長く隠れたら最初から
    if (hidden()) { away += dt; if (away > 3 && shown) reset(); return; }
    away = 0; shown += dt;
    const s = shown, f = s - FLIP_FIRST, phase = ((f % FLIP_EVERY) + FLIP_EVERY) % FLIP_EVERY;
    const on = f >= 0 && phase < FLIP_SECONDS;
    if (on !== fuku && !shot) { fuku = on; box.classList.toggle('is-fuku', on); }
    // お多福には豆を投げない。裏返る前後も、動きが重ならないよう避ける
    const quiet = f >= -3 && (phase < FLIP_SECONDS + 3 || phase > FLIP_EVERY - 3);
    if (shot || (s >= next && !quiet)) {
      if (fly(s, dt)) next = s + between(THROW_EVERY);
    } else if (s >= next) next = s + 4;
    hang.style.rotate = `${sway(s).toFixed(2)}deg`;
  }
  if (motion) frame = requestAnimationFrame(tick);

  return () => { cancelAnimationFrame(frame); clearInterval(timer); observer.disconnect(); };
});
