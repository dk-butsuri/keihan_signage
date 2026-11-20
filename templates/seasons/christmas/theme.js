// クリスマス: 画面の部品をそのまま使う。運行情報の○はリースに（theme.css）、各列の先頭のカードに雪が積もり、
// カードのすき間の奥でだけ細かい雪が降る。余白に新しい飾りは置かない。
window.signageSeason.define('christmas', ({ screen, back, front, motion, hidden }) => {
  const rand = (a, b) => a + Math.random() * (b - a);

  const canvas = document.createElement('canvas');
  canvas.className = 'xmas-snow';
  back.append(canvas);
  const context = canvas.getContext('2d');
  let flakes = [];
  function resize() {
    const w = screen.clientWidth, h = screen.clientHeight;
    canvas.width = w; canvas.height = h;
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

  function layout() { resize(); snow(0, 0); place(); }
  const observer = new ResizeObserver(layout);
  observer.observe(screen);
  // 一覧は定期的に作り直されるので、先頭のカードの位置を見直す
  const timer = setInterval(place, 2000);
  layout();

  let frame = 0, last = 0, skip = false;
  function tick(now) {
    frame = requestAnimationFrame(tick);
    skip = !skip;
    if (skip || hidden()) { if (!skip) last = now; return; }
    const dt = Math.min(.1, (now - (last || now)) / 1000);
    last = now;
    snow(dt, now / 1000);
  }
  if (motion) frame = requestAnimationFrame(tick);

  return () => { cancelAnimationFrame(frame); clearInterval(timer); observer.disconnect(); };
});
