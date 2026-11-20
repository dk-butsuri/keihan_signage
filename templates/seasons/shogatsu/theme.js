// 正月: 年賀状。生成りの和紙（繊維と、右上・左下の霞に散らした金砂子と切箔）に、墨の明朝の文字。駅名の横に朱の「賀正」の印、見出しの下線は紅白と金の水引。
// 地・文字色・書体は theme.css の変数で変える（見せてよいときだけ）。和紙は一度描くだけで動かさない。
window.signageSeason.define('shogatsu', ({ screen, back, front }) => {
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
    for (const [cx, cy, rx, ry, count] of [[w * .80, h * .03, w * .34, h * .11, 2600], [w * .16, h * .99, w * .36, h * .12, 2300]]) {
      for (let i = 0; i < count; i++) {
        const x = cx + gauss(r) * rx, y = cy + gauss(r) * ry, big = r();
        if (big > .988) {
          // 切箔: 不ぞろいな四角
          const s = 2 + r() * 4.5, a = r() * Math.PI;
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
    return twist(-2.6, '#C2352B', 0) + twist(0, '#C9A24A', 1) + twist(2.6, '#FFFDF8', 2) + `<path d="M0 3.9H${width}" stroke="rgba(120,95,60,.35)" stroke-width=".6"/>`;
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

  function layout() { paper(); place(); }
  const observer = new ResizeObserver(layout);
  observer.observe(screen);
  const timer = setInterval(place, 5000);
  layout();
  return () => { clearInterval(timer); observer.disconnect(); };
});
