(() => {
  const root = document.getElementById('atlas-clock');
  const stage = root.querySelector('.clock-stage');
  const canvas = root.querySelector('.clock-map');
  const ctx = canvas.getContext('2d');
  const overlay = root.querySelector('.clock-overlay');
  const dateText = root.querySelector('.clock-date');
  const timeText = root.querySelector('.clock-time');
  const secondsText = root.querySelector('.clock-seconds');
  const status = root.querySelector('[role="status"]');
  const opsBox = root.querySelector('.ops'), weatherBox = root.querySelector('.wx'), infoSelect = root.querySelector('[data-info]');
  /* 発車案内つきの画面（バス・電車）。時計は脇役なので小さく、地図は右に寄せる。 */
  const boardKind = root.dataset.board || null, boardList = root.querySelector('[data-board=list]');

  const SPEC = {
    W: 1920, H: 1080,
    bg: [11, 11, 12], ink: [241, 241, 238],
    exaggerate: 2.2,
    hud: { start: 0.15, scramble: 0.7, color: '#7C7C82', font: '"IBM Plex Mono", ui-monospace, monospace' },
    lock: { start: 0.05, slide: 0.5, snap: 0.36, size: [170, 26], lineOut: [0.85, 0.6], out: [1.7, 0.5] },
    /* 読み込んだ直後に一度だけ、学校から広がる波で地図を立ち上げる。 */
    reveal: { start: 0.7, speed: 820, ring: 0.5, rise: 0.5, swell: 0.75, bump: 13, bumpDur: 0.26, settle: 1 },
    /* そのあとは20秒ごとに、学校と駅から交互に波を出す。地図は消さず、通った所の線が光るだけ。 */
    pulse: { every: 20, speed: 560, ring: 0.3, minuteRing: 0.5, bump: 8, bumpDur: 0.3, gain: 0.55 },
    hot: [[0.06, 0.9, 1.5], [0.16, 0.42, 1.2], [0.38, 0.16, 1]],
    dots: { ahead: 0.16, behind: 0.32, alpha: 0.85 },
    rings: { radii: [250, 500, 750, 1000], alpha: 0.3, dash: [3, 6], bearing: 2.75 },
    terrain: { alpha: 0.085, every: 2, gain: 0.3 },
    contour: { every: 5, step: 15, alpha: 0.17, gain: 0.55 },
    roads: { alpha: [0.42, 0.2, 0.09], lag: [-0.2, 0.08, 0.08], gain: [1, 0.7, 0.4] },
    buildings: { alpha: 0.26, campusAlpha: 0.95, lead: 0.16, reach: { school: 620, station: 380 }, edge: 0.35, gain: 0.8 },
    campus: { alpha: 0.85, dash: [10, 7] },
    rail: { drawStart: 2.4, drawDur: 0.9, color: [150, 150, 148], width: 1.5 },
    colors: { '特急': '#FF3B30', '快速急行': '#C445D6', '準急': '#2F7BFF', '普通': '#B8B8BC' },
    trains: {
      every: 8, from: 3.6, tail: 1.3,
      order: ['特急', '普通', '準急', '快速急行', '普通', '準急'],
      speed: { '特急': 300, '快速急行': 270, '準急': 220, '普通': 180 }
    },
    callout: { school: 2.0, station: 3.0, rise: 150, run: 34, nameSize: 24, dataSize: 13, hideLeft: [980, 1140] },
    arrival: { ring: 5.5 },
    clock: { start: 2.3, fade: 0.6, stagger: 0.045, backing: [560, 548, 1040, 0.4] },
    camera: {
      focal: 1500,
      open: { yaw: -1.1, pitch: 80, dist: 1150, anchor: [960, 560] },
      sweep: 2.5, settle: 5,
      anchor: [1300, 590],
      /* 揺れの始まり（phase）は、開いた直後に学校が手前・駅が奥で両方とも画面に入る位置に合わせてある。 */
      yaw: { from: -0.3, period: 300 },
      pitch: { mid: 45, swing: 9, period: 97, phase: 3.1416 },
      dist: { mid: 1780, swing: 440, period: 131, phase: 0.82 },
      focus: { mid: 0.42, swing: 0.34, period: 173, phase: 3.665, side: 130, sidePeriod: 61 }
    },
    /* 交通情報の画面へ切り替えるときの後半。起動イントロ「測量」（demo-intro-atlas.js）の「到着」「寄る」と同じ動きで、
       準急が香里園に止まり、真上へ回り込んで、線路が交通情報の画面の見出しの下線に重なる。秒は後半を始めてから。 */
    outro: {
      fade: 0.6, trains: 0.5,
      train: { kind: '準急', speed: 700, stopsAt: 1.2, brakeDur: 1.2, fadeIn: 0.3, perSpeed: 0.34, max: 420 },
      pulse: { dur: 0.75, radius: 40 },
      camera: { start: 1.45, dur: 1.6, ease: [0.5, 0, 0.25, 1], pxPerMeter: 1.55 },
      rail: [38, 38, 42], hold: 0.15
    }
  };
  const OUTRO_END = SPEC.outro.camera.start + SPEC.outro.camera.dur + SPEC.outro.hold;

  /* 案内の面の右端（board の left + width）。地図の中心・暗くする帯・地点名の出る範囲をこれに合わせる。 */
  const boardRight = boardKind === 'train' ? 96 + 940 : 96 + 780;
  if (boardKind) SPEC.callout.hideLeft = [boardRight + 20, boardRight + 160];

  /* 画面の縦横比に合わせて、描く範囲（SPEC.W × SPEC.H）を広げる。交通情報の画面（index.html）と同じく、
     16:8〜16:10 のあいだは画面いっぱいに使い、それより外は近いほうの比率のまま縮めて中央に置く。
     1920×1080 より増えた分は、横は右（地図の側）へ、縦は上下に半分ずつ足し、文字は縦の中央に寄せる。 */
  const BASE = { W: 1920, H: 1080, anchor: SPEC.camera.anchor.slice(), open: SPEC.camera.open.anchor.slice(), backing: SPEC.clock.backing.slice() };
  function layout() {
    const aspect = Math.min(16 / 8, Math.max(16 / 10, stage.clientWidth / Math.max(1, stage.clientHeight)));
    const W = Math.max(BASE.W, Math.round(BASE.H * aspect)), H = Math.max(BASE.H, Math.round(BASE.W / aspect));
    if (W === SPEC.W && H === SPEC.H && overlay.style.width === W + 'px') return false;
    const dx = W - BASE.W, dy = (H - BASE.H) / 2;
    SPEC.W = W; SPEC.H = H;
    canvas.width = W; canvas.height = H;
    for (const element of [canvas, overlay]) { element.style.width = W + 'px'; element.style.height = H + 'px'; }
    overlay.style.setProperty('--dy', dy + 'px');
    SPEC.camera.anchor = boardKind ? [Math.round((boardRight + 40 + W) / 2), 600 + dy] : [BASE.anchor[0] + dx, BASE.anchor[1] + dy];
    SPEC.camera.open.anchor = [W / 2, BASE.open[1] + dy];
    SPEC.clock.backing = [BASE.backing[0], BASE.backing[1] + dy, BASE.backing[2], BASE.backing[3]];
    return true;
  }

  let world = null, ready = false, raf = 0, startedAt = 0, frozen = false, scale = 1;
  let offset = 0, shownSecond = -1, clockOn = false, slow = 0, skip = false;
  /* outro: 後半を流しているあいだの状態（始めた時刻 t0・下線の位置 geo）。bend: そのコマの進み具合。 */
  let outro = null, bend = null;

  const { TAU, clamp01, lerp, prog, outCubic, inOutCubic, smooth, bezier, hex, rgb, mix, angleLerp, scrambled, aim, loadMap, loadFonts, showFailure, prepare, createRenderer } = AtlasCore;
  const outroEase = bezier(SPEC.outro.camera.ease);

  /* 波: 出どころからの距離と、波が通ってからの秒数（age）で、線の熱と地形の盛り上がりを決める。
     hide が立っているあいだ（最初の立ち上げ）だけ、波がまだ来ていない所を描かない。 */
  const wave = { key: 'at', reach: 0, speed: 1, active: false, hide: false, gain: 1, ring: 0, bump: 0, bumpDur: 1 };
  function setWave(t, now) {
    const R = SPEC.reveal, P = SPEC.pulse;
    const revealReach = (t - R.start) * R.speed, revealing = revealReach < world.far.at + R.speed * R.settle;
    if (revealing) {
      Object.assign(wave, { key: 'at', reach: revealReach, speed: R.speed, active: true, hide: true, gain: 1, ring: R.ring, bump: R.bump, bumpDur: R.bumpDur });
      return;
    }
    const seconds = now / 1000, index = Math.floor(seconds / P.every), phase = seconds - index * P.every;
    const key = index % 3 === 1 ? 'at2' : 'at', reach = phase * P.speed;
    const revealEnd = R.start + world.far.at / R.speed + R.settle;
    wave.hide = false;
    wave.active = phase < t - revealEnd && reach < world.far[key] + P.speed * 0.5;
    if (!wave.active) return;
    Object.assign(wave, { key, reach, speed: P.speed, gain: P.gain, ring: index % 3 === 0 ? P.minuteRing : P.ring, bump: P.bump, bumpDur: P.bumpDur });
  }

  /* カメラ: 地面の点 target を画面の anchor に置き、yaw で向きを、pitch で見下ろす角度（90°で真上）を決める。
     止まらない。向きは一定の速さで回り、角度・距離・見る場所はそれぞれ違う周期でゆっくり揺れる。 */
  const cam = { cy: 1, sy: 0, cp: 1, sp: 0, dist: 1, f: 1, ax: 0, ay: 0, tx: 0, ty: 0, tz: 0, yaw: 0, pitch: 0 };
  const atlas = createRenderer({ ctx, SPEC, cam, wave, reveal: SPEC.reveal });
  const { near, project, offscreen, drawLines, drawBuildings, drawDots, drawWaveRing, drawStreak, liftZ, projectAt, railProject, strokeRing, ringFont, ringLabelBack, drawLeader, drawArrivalPulse, nameFont, dataFont, drawHud, drawLock } = atlas;
  const swing = (o, t) => o.mid + o.swing * Math.sin(TAU * t / o.period + o.phase);
  function setCamera(t) {
    const C = SPEC.camera, O = C.open, A = world.school, S = world.station;
    const sweep = outCubic(prog(t, SPEC.reveal.start, C.sweep)), settle = smooth(prog(t, 0, C.settle));
    /* 向きの基準は「学校から駅を見る向き」。 */
    const yaw = Math.atan2(A.x - S.x, S.y - A.y) + C.yaw.from + TAU * t / C.yaw.period + (1 - sweep) * (O.yaw - C.yaw.from);
    const pitch = lerp(O.pitch, swing(C.pitch, t), sweep) * Math.PI / 180;
    const dist = Math.exp(lerp(Math.log(O.dist), Math.log(swing(C.dist, t)), sweep));
    const along = swing(C.focus, t) * settle, side = C.focus.side * Math.sin(TAU * t / C.focus.sidePeriod) * settle;
    const dx = S.x - A.x, dy = S.y - A.y, length = Math.hypot(dx, dy);
    const fx = A.x + dx * along - dy / length * side, fy = A.y + dy * along + dx / length * side;
    /* 波の盛り上がりは拾わない。拾うと、波が通るたびに画面全体が上下に揺れる。 */
    cam.tx = fx; cam.ty = fy; cam.tz = liftZ(world.heightAt(fx, fy), wave.key === 'at' ? Math.hypot(fx - A.x, fy - A.y) : Math.hypot(fx - S.x, fy - S.y), true);
    aim(cam, yaw, pitch, dist, C.focal);
    cam.ax = lerp(O.anchor[0], C.anchor[0], settle); cam.ay = lerp(O.anchor[1], C.anchor[1], settle);
  }
  /* 後半: いまの視点から、香里園の真上で線路が横一直線に見える視点へ移す。1 m が pxPerMeter 画素になる高さで、
     駅を見出しの下線の左端に置く。 */
  function blendCamera(k) {
    if (k <= 0) return;
    const S = world.station, g = outro.geo;
    const yaw = angleLerp(cam.yaw, world.rail.heading, k), pitch = lerp(cam.pitch, Math.PI / 2, k);
    cam.dist = Math.exp(lerp(Math.log(cam.dist), Math.log(SPEC.camera.focal / SPEC.outro.camera.pxPerMeter), k));
    cam.tx = lerp(cam.tx, S.x, k); cam.ty = lerp(cam.ty, S.y, k); cam.tz = lerp(cam.tz, S.z, k);
    cam.ax = lerp(cam.ax, g.ruleLeft, k); cam.ay = lerp(cam.ay, g.ruleY, k);
    aim(cam, yaw, pitch);
  }
  /* 距離の輪: 学校からの距離を残す。 */
  function drawRanges(t) {
    const R = SPEC.rings, S = SPEC.reveal;
    ringFont();
    for (const ring of world.rings) {
      const age = t - S.start - ring.r / S.speed;
      if (age <= 0) continue;
      const dist = wave.key === 'at' ? ring.r : 1e9;
      const p = strokeRing(ring, dist, R.alpha * (.45 + .55 * (1 - smooth(clamp01(age / 1.2)))));
      if (!p) continue;
      const text = ringLabelBack(p, ring, age);
      smoothText(text, p[0] + 9, p[1], SPEC.hud.color, smooth(clamp01(age / .25)));
    }
  }

  /* 後半の寄りの終わりには、駅から先の弧長をそのまま見出しの下線の上に伸ばした形へ移す。 */
  function railScreen(s) {
    const p = railProject(s);
    if (!bend || bend.straight <= 0) return [p[0], p[1], p[2]];
    const g = outro.geo, tx = g.ruleLeft + (s - world.rail.home) * SPEC.outro.camera.pxPerMeter;
    return [lerp(p[0], tx, bend.straight), lerp(p[1], g.ruleY, bend.straight), p[2]];
  }
  const streakPath = (sHead, sTail) => atlas.streakPath(railScreen, sHead, sTail);
  function drawRail(t) {
    const L = SPEC.rail, R = world.rail, drawn = inOutCubic(prog(t, L.drawStart, L.drawDur));
    if (drawn <= 0) return;
    const k = bend ? bend.k : 0, g = outro?.geo, color = k > 0 ? mix(L.color, SPEC.outro.rail, k) : L.color;
    ctx.save();
    if (k > 0) {
      /* 下線の両端より外は、寄るにつれて切り落とす。 */
      const left = lerp(-200, g.ruleLeft, k), right = lerp(SPEC.W + 200, g.ruleRight, k);
      ctx.beginPath(); ctx.rect(left, 0, right - left, SPEC.H); ctx.clip();
      if (bend.straight >= 1) {
        ctx.fillStyle = rgb(color); ctx.fillRect(left, g.ruleY - g.width / 2, right - left, g.width);
        ctx.restore(); return;
      }
    }
    const end = R.length * drawn, path = new Path2D();
    let pen = false;
    for (let s = 0; s <= end; s += 8) {
      const p = railScreen(s);
      if (p[2] < near || offscreen(p[0], p[1])) { pen = false; continue; }
      if (pen) path.lineTo(p[0], p[1]); else { path.moveTo(p[0], p[1]); pen = true; }
    }
    ctx.lineWidth = k > 0 ? lerp(L.width, g.width, k) : L.width; ctx.strokeStyle = rgb(color); ctx.stroke(path);
    if (drawn < 1) drawStreak(streakPath(end, Math.max(0, end - 300)), SPEC.ink, Math.sin(Math.PI * drawn));
    ctx.restore();
  }
  /* 列車の光は飾り。実際の列車の位置ではない。時計の時刻だけで決めて、読み込み直しても同じ流れが続くようにする。 */
  const KINDS = SPEC.trains.order.map(kind => ({ kind, color: hex(SPEC.colors[kind]), speed: SPEC.trains.speed[kind] }));
  function drawTrains(t, now) {
    const T = SPEC.trains, R = world.rail, fade = smooth(prog(t, T.from, 1.2)) * (bend ? 1 - smooth(prog(bend.u, 0, SPEC.outro.trains)) : 1);
    if (fade <= 0) return;
    const seconds = now / 1000, latest = Math.floor(seconds / T.every);
    for (let index = latest; index > latest - 4; index--) {
      const train = KINDS[((index % KINDS.length) + KINDS.length) % KINDS.length], dir = index % 2 ? -1 : 1;
      const run = (seconds - index * T.every) * train.speed, tail = train.speed * T.tail;
      if (run > R.length + tail) continue;
      const s = dir > 0 ? run : R.length - run, sTail = s - dir * tail;
      const edge = smooth(clamp01(run / 200)) * smooth(clamp01((R.length + tail - run) / 200));
      const head = railScreen(s);
      if (head[2] < near || offscreen(head[0], head[1])) continue;
      drawStreak(streakPath(s, sTail), train.color, fade * edge);
    }
  }

  /* 後半の準急。香里園の手前から減速して止まり、寄るあいだに消える（起動イントロ「測量」と同じ）。 */
  const STOPPER = hex(SPEC.colors[SPEC.outro.train.kind]);
  function drawStopper() {
    if (!bend) return;
    const T = SPEC.outro.train, R = world.rail, u = bend.u;
    const brakeFrom = T.stopsAt - T.brakeDur, brakeS = R.home - T.speed * T.brakeDur / 2, a = T.speed / T.brakeDur;
    const du = Math.max(0, Math.min(T.brakeDur, u - brakeFrom));
    const s = u < brakeFrom ? brakeS - T.speed * (brakeFrom - u) : brakeS + T.speed * du - a * du * du / 2;
    const v = u < brakeFrom ? T.speed : Math.max(0, T.speed - a * du);
    const settle = u >= T.stopsAt ? smooth(prog(u, T.stopsAt, .5)) : 0;
    const fade = smooth(prog(u, 0, T.fadeIn)) * (1 - smooth(prog(bend.k, .45, .5))) * (1 - smooth(prog(bend.k, 0, .3)));
    if (fade <= 0 || railScreen(s)[2] < near) return;
    drawStreak(streakPath(s, s - Math.min(T.max, v * T.perSpeed)), STOPPER, fade * (1 - .2 * settle));
  }

  /* 地図と一緒に動く文字。canvas の fillText は文字を整数の画素にそろえて描くので、少しずつ動かすと
     線は滑らかなのに文字だけ1画素ずつ跳ねて見える。文字は一度だけ小さな canvas に描いておき、
     drawImage で小数の位置に置く（画像は画素のあいだも補間して描かれる）。 */
  const sprites = new Map();
  function smoothText(text, x, y, color, alpha) {
    if (alpha <= 0 || !text) return;
    const key = ctx.font + '|' + ctx.textBaseline + '|' + color + '|' + text;
    let sprite = sprites.get(key);
    if (!sprite) {
      if (sprites.size > 300) sprites.clear();
      const font = ctx.font, baseline = ctx.textBaseline, m = ctx.measureText(text), pad = 3;
      const ascent = Math.ceil(m.actualBoundingBoxAscent), descent = Math.ceil(m.actualBoundingBoxDescent);
      const image = document.createElement('canvas');
      image.width = Math.ceil(m.width) + pad * 2; image.height = ascent + descent + pad * 2;
      const c = image.getContext('2d');
      c.font = font; c.textBaseline = baseline; c.fillStyle = color; c.fillText(text, pad, pad + ascent);
      sprite = { image, dx: pad, dy: pad + ascent };
      sprites.set(key, sprite);
    }
    const before = ctx.globalAlpha;
    ctx.globalAlpha = before * alpha;
    ctx.drawImage(sprite.image, x - sprite.dx, y - sprite.dy);
    ctx.globalAlpha = before;
  }
  /* 引き出し線つきの名前。時計の文字の後ろに回ったら消す。 */
  function callout(point, t, start, name, data) {
    const C = SPEC.callout;
    const p = project(point.x, point.y, point.z + 4), x = p[0], y = p[1];
    if (p[2] < near || y < 40 || y > SPEC.H + 100) return;
    /* 右上の座標表示に重なる所でも消す。 */
    const corner = smooth(prog(x, 1430, 120)) * (1 - smooth(prog(y - C.rise, 70, 70)));
    const a = smooth(prog(t, start, .35)) * smooth(prog(x, C.hideLeft[0], C.hideLeft[1] - C.hideLeft[0])) * (1 - smooth(prog(x, SPEC.W - 330, 200))) * (1 - corner);
    if (a <= 0) return;
    const grow = outCubic(prog(t, start, .45)), ty = y - C.rise * grow, tx = x + C.run * grow;
    drawLeader(x, y, tx, ty, a);
    nameFont();
    smoothText(name, tx + 8, ty + 8, rgb(SPEC.ink), a * smooth(prog(t, start + .15, .3)));
    dataFont();
    smoothText(scrambled(data, t, start + .2, .5), tx + 8, ty + 16, SPEC.hud.color, a);
  }
  function drawStation(t) {
    const shown = smooth(prog(t, SPEC.callout.station, .3)) * (bend ? 1 - smooth(prog(bend.k, .15, .55)) : 1);
    if (shown <= 0) return;
    const p = projectAt(world.station);
    if (p[2] < near) return;
    let fill = SPEC.bg;
    if (bend) {
      /* 準急が止まったら、駅の輪を準急の色に灯して波紋を1つ出す。 */
      const T = SPEC.outro.train, P = SPEC.outro.pulse, arrived = prog(bend.u, T.stopsAt, P.dur);
      drawArrivalPulse(p, STOPPER, shown, arrived, P.radius);
      fill = mix(SPEC.bg, STOPPER, smooth(prog(bend.u, T.stopsAt - .1, .3)) * .55);
    }
    ctx.fillStyle = rgb(fill, shown); ctx.strokeStyle = rgb(SPEC.ink, shown); ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.arc(p[0], p[1], SPEC.arrival.ring, 0, TAU); ctx.fill(); ctx.stroke();
  }

  function outroAt(t) {
    if (!outro) return null;
    const O = SPEC.outro, u = Math.max(0, t - outro.t0), k = outroEase(prog(u, O.camera.start, O.camera.dur));
    return { u, k, ui: smooth(prog(u, 0, O.fade)), straight: smooth(prog(k, .35, .6)), map: 1 - smooth(prog(k, .2, .55)) };
  }
  function draw(t, now) {
    ctx.clearRect(0, 0, SPEC.W, SPEC.H);
    bend = outroAt(t);
    setWave(t, now); setCamera(t);
    if (bend) blendCamera(bend.k);
    const R = SPEC.roads, S = SPEC.reveal, map = bend ? bend.map : 1;
    if (map > 0) {
      /* 後半では、寄るにつれて地図をまとめて薄くする。 */
      ctx.globalAlpha = map;
      drawLines('terrain', null, SPEC.ink, SPEC.terrain.alpha, 1, 0, SPEC.terrain.gain);
      drawLines('contour', null, SPEC.ink, SPEC.contour.alpha, 1, 0, SPEC.contour.gain);
      drawLines('water', null, [150, 170, 190], .35, 1, 0, .5);
      for (const cls of [2, 1, 0]) drawLines('road', line => line.cls === cls, SPEC.ink, R.alpha[cls], cls ? 1 : 1.4, R.lag[cls], R.gain[cls]);
      drawLines('track', null, SPEC.ink, .18 * (1 - smooth(prog(t, SPEC.rail.drawStart, .4))), 1, R.lag[0], .8);
      drawRanges(t);
      drawBuildings();
      ctx.setLineDash(SPEC.campus.dash);
      drawLines('ground', null, SPEC.ink, .45, 1, 0, 0);
      drawLines('campus', null, SPEC.ink, SPEC.campus.alpha * smooth(prog(t, S.start + .1, .4)), 1.2, 0, 0);
      ctx.setLineDash([]);
      drawDots();
      drawWaveRing();
      ctx.globalAlpha = 1;
    }
    drawRail(t);
    drawTrains(t, now);
    drawStopper();
    drawStation(t);
    /* 後半の始めに、時計・案内の文字と、その後ろを暗くする帯を消す。 */
    const shown = smooth(prog(t, SPEC.clock.start, SPEC.clock.fade)) * (bend ? 1 - bend.ui : 1);
    if (shown > 0 && boardKind) {
      /* 発車案内の面は、左から右へ薄れる帯で地図を沈める。 */
      const edge = boardRight + 220, g = ctx.createLinearGradient(0, 0, edge, 0);
      g.addColorStop(0, rgb(SPEC.bg, .94 * shown)); g.addColorStop((boardRight + 20) / edge, rgb(SPEC.bg, .86 * shown)); g.addColorStop(1, rgb(SPEC.bg, 0));
      ctx.fillStyle = g; ctx.fillRect(0, 0, edge, SPEC.H);
    } else if (shown > 0) {
      /* 時計の後ろだけを暗くする。 */
      const [cx, cy, radius, squash] = SPEC.clock.backing;
      ctx.save(); ctx.translate(cx, cy); ctx.scale(1, squash);
      const g = ctx.createRadialGradient(0, 0, 0, 0, 0, radius);
      g.addColorStop(0, rgb(SPEC.bg, .93 * shown)); g.addColorStop(.62, rgb(SPEC.bg, .7 * shown)); g.addColorStop(1, rgb(SPEC.bg, 0));
      ctx.fillStyle = g; ctx.fillRect(-radius, -radius, radius * 2, radius * 2); ctx.restore();
    }
    ctx.globalAlpha = bend ? 1 - smooth(prog(bend.k, 0, .3)) : 1;
    if (ctx.globalAlpha > 0) {
      callout(world.school, t, SPEC.callout.school, world.school.name,
        `${world.map.school.lat.toFixed(4)} N  ${world.map.school.lon.toFixed(4)} E  ${Math.round(world.map.school.z)} m`);
      callout(world.station, t, SPEC.callout.station, world.station.name,
        `${world.map.station.lat.toFixed(4)} N  ${world.map.station.lon.toFixed(4)} E  ${world.km.toFixed(2)} km`);
    }
    ctx.globalAlpha = bend ? 1 - smooth(prog(bend.k, 0, .35)) : 1;
    if (ctx.globalAlpha > 0) { drawHud(t); drawLock(t); }
    ctx.globalAlpha = 1;
    return shown;
  }

  /* 時計。1秒ごとに書き換え、変わった桁だけ下からせり上げる。 */
  const timeFormat = new Intl.DateTimeFormat('ja-JP', { timeZone: 'Asia/Tokyo', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' });
  const dateFormat = new Intl.DateTimeFormat('ja-JP', { timeZone: 'Asia/Tokyo', year: 'numeric', month: '2-digit', day: '2-digit', weekday: 'short' });
  function setDigits(element, text, animate) {
    if (element.childElementCount !== text.length) {
      element.replaceChildren(...Array.from(text, character => {
        const span = document.createElement('span');
        span.className = character === ':' ? 'clock-separator' : 'clock-digit';
        return span;
      }));
    }
    Array.from(text).forEach((character, index) => {
      const span = element.children[index];
      if (span.textContent === character) return;
      span.textContent = character;
      if (animate) span.animate([
        { opacity: 0, clipPath: 'inset(100% 0 0 0)', transform: 'translateY(.07em)' },
        { opacity: 1, clipPath: 'inset(-10% 0 -10% 0)', transform: 'translateY(0)' }
      ], { duration: 420, easing: 'cubic-bezier(.16,1,.3,1)' });
    });
  }
  function showTime(now) {
    const second = Math.floor(now / 1000);
    if (second === shownSecond) return;
    const first = shownSecond < 0; shownSecond = second;
    const date = new Date(second * 1000), time = timeFormat.format(date), parts = dateFormat.formatToParts(date);
    const part = type => parts.find(p => p.type === type).value;
    setDigits(timeText, time.slice(0, 5), !first && clockOn);
    setDigits(secondsText, time.slice(5), false);
    dateText.textContent = `${part('year')}.${part('month')}.${part('day')} ${part('weekday')}`;
    showLines(second);
  }
  let lastNow = 0;
  function render(t, now) {
    lastNow = now;
    showTime(now);
    const shown = draw(t, now);
    overlay.style.opacity = String(shown);
    if (shown > 0 && !clockOn) {
      clockOn = true;
      [dateText, ...timeText.children, ...secondsText.children].forEach((element, index) => element.animate([
        { opacity: 0, transform: 'translateY(22px)' }, { opacity: 1, transform: 'translateY(0)' }
      ], { duration: 550, delay: index * SPEC.clock.stagger * 1000, easing: 'cubic-bezier(.16,1,.3,1)', fill: 'backwards' }));
    }
    stage.dataset.time = t.toFixed(2);
  }
  function tick(stamp) {
    raf = requestAnimationFrame(tick);
    /* 描くのに時間がかかる端末では、1コマおきに描く。 */
    skip = slow > 20 && !skip;
    if (skip) { showTime(Date.now() + offset); return; }
    const before = performance.now();
    let t = (stamp - startedAt) / 1000;
    if (outro && outro.t0 === null) outro.t0 = t;
    /* 後半を流し終えたら、下線だけの最後のコマで止める。 */
    if (outro && t >= outro.t0 + OUTRO_END) {
      t = outro.t0 + OUTRO_END; cancelAnimationFrame(raf);
      render(t, Date.now() + offset); outro.done = true; outro.resolve(); return;
    }
    render(t, Date.now() + offset);
    const cost = performance.now() - before;
    slow = cost > 13 ? Math.min(40, slow + 1) : Math.max(0, slow - 1);
  }
  function start() {
    cancelAnimationFrame(raf); frozen = false; clockOn = false; shownSecond = -1; outro = null; bend = null;
    startedAt = performance.now(); raf = requestAnimationFrame(tick);
  }

  /* 時刻合わせは時計の画面（clock/index.html）と同じ。届かなければ端末の時計のまま。 */
  function sampleOnce() {
    const t0 = performance.now();
    return fetch('/api/time', { cache: 'no-store', signal: AbortSignal.timeout(10000) })
      .then(response => { if (!response.ok) throw new Error('HTTP ' + response.status); return response.json(); })
      .then(data => { const rtt = performance.now() - t0; return { offset: data.ts * 1000 + rtt / 2 - Date.now(), rtt }; });
  }
  async function syncTime() {
    let best = null;
    for (let i = 0; i < 8; i++) {
      try { const sample = await sampleOnce(); if (!best || sample.rtt < best.rtt) best = sample; } catch (error) { if (!best && i >= 1) break; }
    }
    if (best && !frozen) offset = best.offset;
  }

  /* 運行情報と気象警報。1分ごとに取り直し、10分取れなければ古い内容は出さない。 */
  const INFO = { every: boardKind ? 30000 : 60000, stale: 600000, pageSize: 3, pageSeconds: 4 };
  const SAMPLE_WEATHER = {
    enabled: true, available: true, as_of: '07:30', area_count: 7, all_label: '7市すべて', unit: '市',
    warnings: [{ name: '暴風警報', level: 3, tone: 'l3', cities: ['寝屋川市', '枚方市', '交野市', '守口市', '門真市', '四條畷市', '大東市'] }],
    previews: [{ kind: 'soon', when: '昼過ぎから', name: '大雨警報', cities: ['寝屋川市', '枚方市'] }]
  };
  const CALM_WEATHER = { enabled: true, available: true, warnings: [], previews: [] };
  const info = { ops: null, opsAt: 0, weather: null, weatherAt: 0, board: null, boardAt: 0, timer: 0, run: 0, rows: [], page: -1 };
  const span = (className, text) => { const node = document.createElement('span'); if (className) node.className = className; node.textContent = text; return node; };
  const hhmm = new Intl.DateTimeFormat('ja-JP', { timeZone: 'Asia/Tokyo', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  function renderOps(groups) {
    opsBox.hidden = !groups || !groups.length;
    if (opsBox.hidden) return;
    const list = opsBox.querySelector('.ops-groups'), lines = opsBox.querySelector('.ops-lines'), perGroup = [];
    list.replaceChildren(span('ops-title', '運行情報'), ...groups.map(group => {
      const warning = ['×', '△', '！'].includes(group.mark), normal = ['○', '〇'].includes(group.mark);
      const item = span('ops-group' + (warning ? ' is-warning' : normal ? '' : ' is-unknown'), '');
      item.append(span('ops-mark', warning ? group.mark : ''), span('', group.name));
      if (!normal) item.append(span(warning ? 'ops-status' : '', group.status));
      if (warning && group.lines.length) perGroup.push(group.lines.map(line => [line.ticker_name || line.name, line.status, line.announced_time]));
      return item;
    }));
    /* 路線が多いときに1社だけで行を使い切らないよう、各社のいちばん重い路線から順に取る。 */
    const rows = [];
    for (let i = 0; perGroup.some(group => i < group.length); i++) perGroup.forEach(group => { if (i < group.length) rows.push(group[i]); });
    lines.hidden = !rows.length;
    info.rows = rows; info.page = -1;
    showLines(shownSecond);
  }
  /* 路線は3行ずつ、4秒ごとに次へ送る。どの組が出るかは時刻で決める。 */
  function showLines(second) {
    const rows = info.rows, pages = Math.ceil(rows.length / INFO.pageSize);
    if (!pages) return;
    const page = Math.floor(Math.max(0, second) / INFO.pageSeconds) % pages;
    if (page === info.page) return;
    const lines = opsBox.querySelector('.ops-lines'), first = info.page < 0; info.page = page;
    const cells = rows.slice(page * INFO.pageSize, (page + 1) * INFO.pageSize)
      .flatMap(([name, state, time]) => [span('', name), span('', state), span('', time ? hhmm.format(new Date(time)) + ' 発表' : '')]);
    lines.replaceChildren(...cells);
    /* 切り替わったことが分かるように、1行ずつ左から引き直す。 */
    if (!first) cells.forEach((cell, index) => cell.animate([
      { opacity: 0, clipPath: 'inset(0 100% 0 0)', transform: 'translateX(-14px)' },
      { opacity: 1, clipPath: 'inset(-20% 0 -20% 0)', transform: 'translateX(0)' }
    ], { duration: 520, delay: Math.floor(index / 3) * 110, easing: 'cubic-bezier(.16,1,.3,1)', fill: 'backwards' }));
    if (pages < 2) return;
    const foot = document.createElement('div'), bar = document.createElement('i'), fill = document.createElement('i');
    foot.className = 'ops-foot'; bar.className = 'ops-bar'; bar.append(fill);
    foot.append(bar, span('ops-page', `${page + 1} / ${pages}`)); lines.append(foot);
    const total = INFO.pageSeconds * 1000;
    fill.animate([{ transform: 'scaleX(0)' }, { transform: 'scaleX(1)' }],
      { duration: total, delay: -(Math.max(0, second) % INFO.pageSeconds) * 1000, easing: 'linear', fill: 'both' });
  }

  /* 発車案内。サイネージの交通情報の画面（index.html）と同じ言葉づかいで、1行に1本ずつ。 */
  const KIND_BADGES = {
    '普通': ['普通', '#222222', '#FFFFFF', '#A1A1A6'], '臨時列車': ['臨時', '#708090', '#FFFFFF'], '臨時': ['臨時', '#708090', '#FFFFFF'],
    '区間急行': ['区急', '#008800', '#FFFFFF'], '準急': ['準急', '#006EFF', '#FFFFFF'], '通勤準急': ['通準', '#006EFF', '#FFFFFF'],
    '急行': ['急行', '#FF8C00', '#FFFFFF'], '通勤急行': ['通急', '#FF8C00', '#FFFFFF'], '深夜急行': ['深急', '#FF8C00', '#FFFFFF'],
    '快速急行': ['快急', '#800080', '#FFFFFF'], '通勤快急': ['通快', '#800080', '#FFFFFF'], '特急': ['特急', '#FF0000', '#FFFFFF'],
    'ライナー': ['ライナー', '#FFFFFF', '#FF0000', '#FF0000'], '快速特急 洛楽': ['洛楽', '#FF8383', '#FFFFFF'], '快速特急': ['洛楽', '#FF8383', '#FFFFFF']
  };
  const node = (tag, className, text) => { const element = document.createElement(tag); if (className) element.className = className; if (text != null) element.textContent = text; return element; };
  const withUnit = (className, text, unit) => { const element = node('span', className, text); if (unit) element.append(node('small', '', unit)); return element; };
  const note = parts => { const element = node('span', 'board-note'); parts.filter(Boolean).forEach((part, index) => { if (index) element.append(node('i', '', '·')); element.append(typeof part === 'string' ? part : part); }); return element; };
  const late = text => node('span', 'is-late', text);
  /* 日本語でないエラー（例外の文字列など）はそのまま出さない。 */
  const readable = (error, fallback) => error && /[ぁ-んァ-ヶ一-龠]/.test(error) ? error : fallback;
  function remaining(minutes, word) {
    const box = node('span', 'board-left');
    if (word) box.append(node('em', '', word));
    else box.append(node('small', '', 'あと'), node('b', '', String(minutes)), node('small', '', '分'));
    return box;
  }
  function busRow(bus) {
    const row = node('div', 'board-row');
    const time = /(\d{1,2}:[0-5]\d)/.exec(bus.arrival_time || ''), destination = (bus.destination || '').replace(/^京阪香里園(?:行)?$/, '香里園').replace(/行$/, '');
    row.append(time ? withUnit('board-time', time[1].padStart(5, '0'), '発') : node('span', 'board-time is-pending', '—'));
    const dest = node('span', 'board-dest'), name = node('b', '', destination); name.append(node('small', '', '行'));
    const delayed = bus.delay_minutes > 0;
    dest.append(name, note([
      bus.delay_minutes !== 0 && bus.scheduled_time && `定刻 ${bus.scheduled_time}`,
      bus.delay_minutes !== 0 && (bus.delay_text ? (delayed ? late(bus.delay_text) : bus.delay_text) : bus.scheduled_time && '遅れ情報なし'),
      bus.terminal_arrival_time && `終点 ${bus.terminal_arrival_time}着${bus.terminal_arrival_is_estimated ? '（推定）' : ''}`
    ]));
    const match = /^(?:あと|約)?(?:(\d+)時間)?(?:(\d+)分)?後?(?:に到着)?$/.exec(bus.status || '');
    const minutes = match && (match[1] || match[2]) ? Number(match[1] || 0) * 60 + Number(match[2] || 0) : null;
    row.append(dest, bus.stop_arrival_is_scheduled ? remaining(null, '定刻') : minutes !== null ? remaining(minutes) : remaining(null, (bus.status || '—').replace(/に?到着$/, '') || '—'));
    row.setAttribute('aria-label', `${time ? time[1] + '発' : '時刻不明'} ${destination}行き ${bus.status || ''}`);
    return row;
  }
  function trainDelay(train) {
    if (train.delay >= 120 || train.status === '遅れ2時間以上') return '2時間以上遅れ';
    return train.delay ? `${train.delay}分遅れ` : '';
  }
  function trainRow(train) {
    const row = node('div', 'board-row'), style = KIND_BADGES[train.kind] || KIND_BADGES["普通"];
    const kind = node('span', 'board-kind', style[0]);
    kind.style.background = style[1]; kind.style.color = style[2]; if (style[3]) kind.style.border = `2px solid ${style[3]}`;
    const delay = trainDelay(train), unsure = train.estimate_unreliable || !Number.isFinite(train.minutes_remaining);
    const dest = node('span', 'board-dest'), name = node('b', '', train.destination || ''); name.append(node('small', '', '行'));
    const stopped = Number.isFinite(train.stopped_minutes) ? `${train.stopped_minutes}分停止` : '';
    /* 到着予測が立たないときは、遅れを右の大きな欄に出す。 */
    dest.append(name, note([
      !unsure && delay && late(delay), stopped && late(stopped),
      train.estimate_unreliable ? (train.position_text || train.position || '').replace(/（[^）]*）$/, '')
        : train.sub_station_time && `${train.sub_station_name} ${train.sub_station_time}${train.sub_station_verb || ''}`
    ]));
    let left;
    if (train.is_this_station) left = remaining(null, '停車中');
    else if (unsure) { left = remaining(null, delay || '—'); if (delay) left.firstChild.className = 'is-late'; }
    else if (train.minutes_remaining <= 0) left = remaining(null, 'まもなく');
    else left = remaining(train.minutes_remaining);
    row.append(kind, withUnit('board-time', train.time || '—', ''), dest, left);
    row.setAttribute('aria-label', `${train.kind} ${train.time}発 ${train.destination}行き ${delay}`);
    return row;
  }
  function boardColumn(title, sub, rows, empty) {
    const column = node('div', 'board-col'), list = node('div', 'board-rows');
    if (title) { const head = node('div', 'board-col-head', title); if (sub) head.append(node('span', '', sub)); column.append(head); }
    if (rows.length) list.append(...rows); else list.append(node('div', 'board-empty', empty));
    column.append(list);
    return column;
  }
  function renderBoard(data) {
    if (!boardList) return;
    if (!data) {
      boardList.replaceChildren(boardColumn('', '', [], boardKind === 'bus' ? 'バスの情報を取得できていません' : '列車の情報を取得できていません'));
    } else if (boardKind === 'bus') {
      const name = root.querySelector('[data-board=name]'), stop = data.buses?.find(bus => bus.stop_name)?.stop_name;
      if (stop && name.firstChild.textContent !== stop) name.firstChild.textContent = stop;
      boardList.replaceChildren(boardColumn('', '', (data.buses || []).slice(0, 8).map(busRow), data.error ? readable(data.error, 'バスの情報を取得できていません') : 'いまはバスの情報がありません'));
    } else {
      const name = root.querySelector('[data-board=name]');
      if (data.station_name && name.firstChild.textContent !== data.station_name) name.firstChild.textContent = data.station_name;
      const empty = data.error ? readable(data.error, '列車の情報を取得できていません') : '表示できる列車がありません';
      const pick = list => (list || []).filter(train => !train.is_this_station).slice(0, 6).map(trainRow);
      boardList.replaceChildren(boardColumn('大阪方面', '淀屋橋・中之島', data.error ? [] : pick(data.down_trains), empty),
        boardColumn('京都方面', '出町柳・三条', data.error ? [] : pick(data.up_trains), empty));
    }
    /* 入りきらない行は、途中で切れて見えないように丸ごと隠す。 */
    const limit = boardList.clientHeight;
    boardList.querySelectorAll('.board-row').forEach(row => { row.hidden = row.offsetTop - boardList.offsetTop + row.offsetHeight > limit; });
  }
  function showInfo() {
    const now = Date.now();
    renderOps(now - info.opsAt <= INFO.stale ? info.ops : null);
    if (window.renderWeather) window.renderWeather(weatherBox, now - info.weatherAt <= INFO.stale ? info.weather : null);
    /* 案内の行数は、警報と運行情報の高さが決まってから合わせる。 */
    if (boardKind) renderBoard(now - info.boardAt <= INFO.stale ? info.board : null);
    root.querySelectorAll('.clock-info').forEach(box => box.classList.remove('is-waiting'));
  }
  const getJson = url => fetch(url, { cache: 'no-store', signal: AbortSignal.timeout(15000) }).then(response => { if (!response.ok) throw new Error('HTTP ' + response.status); return response.json(); });
  async function loadInfo() {
    const run = ++info.run, sample = infoSelect.value === 'sample';
    clearTimeout(info.timer);
    const catalog = base.slice(0, base.lastIndexOf('/')), key = boardKind === 'bus' ? 'buses' : 'trains';
    let requests;
    if (infoSelect.value === 'live') {
      requests = [getJson('/transit/api/delays'), getJson('/transit/api/weather'), boardKind ? getJson('/transit/api/' + key) : null];
    } else {
      /* 想定の日は、デモの記録（荒天の日・平常の日）から取る。 */
      const scene = getJson(catalog + (sample ? '/severe-weather/data' : '/normal/data'));
      requests = [scene.then(data => data.delays), Promise.resolve(sample ? SAMPLE_WEATHER : CALM_WEATHER), boardKind ? scene.then(data => data[key]) : null];
    }
    const [ops, weather, board] = await Promise.allSettled(requests.map(request => request || Promise.resolve(null)));
    if (run !== info.run) return;
    if (board.status === 'fulfilled' && board.value) { info.board = board.value; info.boardAt = Date.now(); }
    if (ops.status === 'fulfilled' && ops.value && ops.value.groups) { info.ops = ops.value.groups; info.opsAt = Date.now(); }
    if (weather.status === 'fulfilled' && weather.value) { info.weather = weather.value; info.weatherAt = Date.now(); }
    /* 描画で例外が出ても次の取得は予約する（予約が後ろにあると、1回の例外で更新が止まったままになる）。 */
    try { showInfo(); } finally { info.timer = setTimeout(loadInfo, INFO.every); }
  }
  infoSelect.addEventListener('change', () => { info.ops = info.weather = info.board = null; info.opsAt = info.weatherAt = info.boardAt = 0; loadInfo(); });

  /* 下線の位置は、端末が裏で読み込んだ交通情報の画面で測ったもの（端末の画面の座標）。この canvas の座標に直す。
     届かないときは 1920×1080 の交通情報の画面の値を使う。 */
  function outroGeo(rule) {
    if (!rule || !(rule.right > rule.left) || !Number.isFinite(rule.y)) return { ruleLeft: 56, ruleRight: SPEC.W - 56, ruleY: 172.5, width: 1 };
    const box = stage.getBoundingClientRect();
    const x0 = box.left + (stage.clientWidth - SPEC.W * scale) / 2, y0 = box.top + (stage.clientHeight - SPEC.H * scale) / 2;
    return { ruleLeft: (rule.left - x0) / scale, ruleRight: (rule.right - x0) / scale, ruleY: (rule.y - y0) / scale, width: (rule.scale || scale) / scale };
  }
  function playOutro(rule) {
    if (outro) return outro.promise;
    let resolve; const promise = new Promise(done => { resolve = done; });
    outro = { t0: null, geo: outroGeo(rule), done: false, resolve, promise };
    return promise;
  }
  window.addEventListener('message', event => {
    if (window.parent === window || event.source !== window.parent || event.origin !== location.origin || event.data?.type !== 'signage:refresh') return;
    if (infoSelect.value === 'live') loadInfo();
  });
  /* 端末（display.html）から、交通情報の画面へ切り替える合図が来たら後半を流し、終わったら知らせる。 */
  window.addEventListener('message', event => {
    if (window.parent === window || event.source !== window.parent || event.origin !== location.origin || event.data?.type !== 'signage:outro') return;
    const reply = state => window.parent.postMessage({ type: 'signage:outro', state }, location.origin);
    if (!ready || frozen || document.hidden) { reply('unavailable'); return; }
    playOutro(event.data.rule).then(() => reply('done'));
  });

  /* 端末（display.html）が ?enter=hold で読み込んだときは、最初のコマまで描いて ready を送り、signage:enter まで立ち上げを始めない。
     登場できない状態（ページが裏・motion=off）なら、待たずに始めて skipped を送る。親が無いとき（デモ・単独）は今までどおり。 */
  const holdParams = new URLSearchParams(location.search);
  const hold = holdParams.get('enter') === 'hold' && window.parent !== window;
  let held = false, enterEarly = false;
  const tell = state => { if (hold) window.parent.postMessage({ type: 'signage:screen', state }, location.origin); };
  function enter() {
    held = false; start(); tell('entering');
    setTimeout(() => tell('entered'), (SPEC.clock.start + SPEC.clock.fade) * 1000);
  }
  window.addEventListener('message', event => {
    if (!hold || event.source !== window.parent || event.origin !== location.origin || event.data?.type !== 'signage:enter') return;
    if (held) enter(); else enterEarly = true;
  });
  function begin() {
    if (!hold) { start(); return; }
    if (document.hidden || holdParams.get('motion') === 'off') { start(); tell('skipped'); return; }
    if (enterEarly) { enter(); return; }
    held = true; render(0, Date.now() + offset); tell('ready');
  }

  const resize = () => {
    const changed = layout();
    /* 案内の面の高さが変わったら、入りきる行数を数え直す。止めて描いている（renderAt）ときは描き直す。 */
    if (changed && boardKind && info.boardAt) renderBoard(Date.now() - info.boardAt <= INFO.stale ? info.board : null);
    if (changed && frozen && ready) render(Number(stage.dataset.time) || 0, lastNow);
    scale = Math.min(stage.clientWidth / SPEC.W, stage.clientHeight / SPEC.H);
    const x = (stage.clientWidth - SPEC.W * scale) / 2, y = (stage.clientHeight - SPEC.H * scale) / 2;
    const transform = `translate(${x}px,${y}px) scale(${scale})`;
    canvas.style.transform = transform; overlay.style.transform = transform;
  };
  new ResizeObserver(resize).observe(stage);
  root.querySelectorAll('[data-action]').forEach(button => button.addEventListener('click', () => {
    if (!ready) return;
    if (button.dataset.action === 'restart') start();
    /* デモ: 交通情報の画面へ切り替えるときの後半を流し、少し置いてから立ち上げに戻る。 */
    if (button.dataset.action === 'outro' && !outro) playOutro(null).then(() => setTimeout(() => { if (outro?.done) start(); }, 1500));
    if (button.dataset.action === 'fullscreen') (document.fullscreenElement ? document.exitFullscreen() : stage.requestFullscreen()).catch(() => {});
  }));
  root.clock = {
    /* 確認用: 読み込んでからの秒数と時刻（ミリ秒）を指定して1コマだけ描く。 */
    renderAt(t, now) { if (!ready) return; cancelAnimationFrame(raf); frozen = true; offset = 0; shownSecond = -1; render(t, now); },
    /* 確認用: 後半を始めてから u 秒のコマを描く（rule は端末の画面の座標の下線。省くと 1920×1080 の値）。 */
    renderOutroAt(u, t, now, rule) { if (!ready) return; outro = { t0: t - u, geo: outroGeo(rule), done: false, resolve() {}, promise: null }; this.renderAt(t, now); },
    outro: rule => playOutro(rule), get outroEnd() { return OUTRO_END; },
    start, get ready() { return ready; }, get camera() { return { ...cam }; },
    showInfo(ops, weather, board) { clearTimeout(info.timer); info.run++; info.ops = ops; info.weather = weather; info.board = board || null; info.opsAt = info.weatherAt = info.boardAt = Date.now(); showInfo(); }
  };

  const base = location.pathname.replace(/\/$/, '');
  const mapReady = loadMap(base).then(map => { world = atlas.world = prepare(map, SPEC, { fromStation: true }); });
  const fontsReady = loadFonts([
    ['300 320px "Zen Kaku Gothic New"', '0123456789:'],
    ['400 36px "Zen Kaku Gothic New"', '同志社香里園月火水木金土日'],
    ['400 18px "Noto Sans JP"', '京阪本線列車遅延運転見合わせ発表'],
    ['500 18px "Noto Sans JP"', '列車遅延運転見合わせ部分運休']
  ]);
  Promise.all([fontsReady, mapReady]).then(() => {
    ready = true; resize();
    root.querySelectorAll('button').forEach(button => button.disabled = false);
    status.textContent = '';
    begin(); syncTime(); setInterval(syncTime, 5 * 60 * 1000);
    const weatherScript = document.createElement('script');
    weatherScript.src = base + '/weather.js'; weatherScript.onload = weatherScript.onerror = loadInfo;
    document.body.append(weatherScript);
  }).catch(error => {
    showFailure(status, error);
  });
})();
