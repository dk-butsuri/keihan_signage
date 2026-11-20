// 正月: 見出しの下線を地平線に見立て、駅名と時計のあいだから初日の出が昇る。日の当たるところだけ下線が金に光る。
// カードは漆の黒に朱の細い縁（theme.css）。余白に新しい飾りは置かない。
window.signageSeason.define('shogatsu', ({ screen, back, front, motion, hidden }) => {
  const WIDTH = 760, RISE_SECONDS = 7, RISEN = 44;
  const sky = document.createElement('div');
  sky.className = 'ny-sky';
  sky.innerHTML = '<div class="ny-haze"></div><div class="ny-sun"></div>';
  back.append(sky);
  const sun = sky.querySelector('.ny-sun');
  const horizon = document.createElement('div');
  horizon.className = 'ny-horizon';
  front.append(horizon);

  // 日の見えている高さ（下線より上に出ている分）。0〜120
  function rise(height) { sun.style.bottom = `${height - 120}px`; }

  function place() {
    const header = screen.querySelector('header'), name = screen.querySelector('#station-name'), date = screen.querySelector('#clock-date');
    if (!header || !name || !date) { sky.hidden = horizon.hidden = true; return; }
    sky.hidden = horizon.hidden = false;
    const origin = screen.getBoundingClientRect(), scale = origin.width / screen.clientWidth || 1;
    const h = header.getBoundingClientRect(), n = name.getBoundingClientRect(), d = date.getBoundingClientRect();
    const left = (n.right - origin.left) / scale, right = (d.left - origin.left) / scale;
    const center = (left + right) / 2, line = (h.bottom - origin.top) / scale - 1;
    const height = Math.min(110, line - (h.top - origin.top) / scale + 10);
    Object.assign(sky.style, { left: `${center - WIDTH / 2}px`, width: `${WIDTH}px`, top: `${line - height}px`, height: `${height}px` });
    Object.assign(horizon.style, { left: `${center - WIDTH / 2}px`, width: `${WIDTH}px`, top: `${line}px` });
  }
  const observer = new ResizeObserver(place);
  observer.observe(screen);
  const timer = setInterval(place, 5000);
  place();
  rise(motion ? 0 : RISEN);

  // 見せてよくなってから、ゆっくり昇る（一度だけ）
  let frame = 0, started = 0;
  function tick(now) {
    frame = requestAnimationFrame(tick);
    if (hidden()) return;
    started = started || now;
    const p = Math.min(1, (now - started) / 1000 / RISE_SECONDS);
    rise(RISEN * (1 - Math.pow(1 - p, 3)));
    horizon.style.opacity = String(.25 + .75 * p);
    if (p >= 1) cancelAnimationFrame(frame);
  }
  if (motion) frame = requestAnimationFrame(tick);

  return () => { cancelAnimationFrame(frame); clearInterval(timer); observer.disconnect(); };
});
