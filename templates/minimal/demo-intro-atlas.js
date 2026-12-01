(() => {
  const root = document.getElementById('atlas-intro');
  const stage = root.querySelector('.intro-stage');
  const canvas = root.querySelector('.intro-map');
  const ctx = canvas.getContext('2d');
  const titleLayer = root.querySelector('.intro-title');
  const groupText = root.querySelector('.intro-group');
  const slider = root.querySelector('input');
  const playButton = root.querySelector('[data-action="play"]');
  const status = root.querySelector('[role="status"]');
  const timeOutput = root.querySelector('[data-time]');
  const frameOutput = root.querySelector('[data-frame]');
  const phaseOutput = root.querySelector('[data-phase]');

  const FPS = 60;
  const SPEC = {
    W: 1920, H: 1080, DURATION: 10.4, POSTER: 5.0,
    bg: [11, 11, 12], ink: [241, 241, 238],
    exaggerate: 2.2,
    hud: { start: 0.15, scramble: 0.7, color: '#7C7C82', font: '"IBM Plex Mono", ui-monospace, monospace' },
    lock: { start: 0.05, slide: 0.5, snap: 0.36, size: [170, 26], lineOut: [0.85, 0.6], out: [1.7, 0.5] },
    scan: { start: 0.7, speed: 820, ring: 0.5, rise: 0.5, swell: 0.75, bump: 13, bumpDur: 0.26, settle: 1 },
    hot: [[0.06, 0.9, 1.5], [0.16, 0.42, 1.2], [0.38, 0.16, 1]],
    dots: { ahead: 0.16, behind: 0.32, alpha: 0.85 },
    rings: { radii: [250, 500, 750, 1000], alpha: 0.36, dash: [3, 6], bearing: 2.75 },
    terrain: { alpha: 0.085, every: 2, gain: 0.3 },
    contour: { every: 5, step: 15, alpha: 0.17, gain: 0.55 },
    roads: { alpha: [0.42, 0.2, 0.09], lag: [-0.2, 0.08, 0.08], gain: [1, 0.7, 0.4] },
    buildings: { alpha: 0.26, campusAlpha: 0.95, lead: 0.16, reach: { school: 620, station: 380 }, edge: 0.35, gain: 0.8 },
    campus: { alpha: 0.85, dash: [10, 7] },
    rail: { drawStart: 3.45, drawDur: 0.85, bright: [214, 214, 210], rest: [130, 130, 128], final: [38, 38, 42] },
    colors: { '特急': '#FF3B30', '快速急行': '#C445D6', '準急': '#2F7BFF', '普通': '#B8B8BC' },
    trail: { perSpeed: 0.34, max: 420 },
    trains: [
      { kind: '特急', dir: 1, t0: 3.9, speed: 1400 },
      { kind: '普通', dir: -1, t0: 4.05, speed: 520 },
      { kind: '準急', dir: 1, speed: 700, stopsAt: 5.6, brakeDur: 1.2 }
    ],
    callout: { school: 2.0, station: 3.0, rise: 150, run: 34, nameSize: 24, dataSize: 13 },
    measure: { start: 4.15, dur: 0.7 },
    arrival: { pulseDur: 0.75, pulseRadius: 40, ring: 5.5 },
    group: { start: 2.25, dur: 0.8, spacingFrom: 0.6, spacingTo: 0.24 },
    title: { lines: ['京阪電車・京阪バス', '発車時刻リアルタイムサイネージ設置プロジェクト'], start: 2.45, stagger: 0.024, charDur: 0.55, rise: 22, outStart: 5.5, outDur: 0.45, outLift: 8 },
    camera: {
      focal: 1500,
      open: { yaw: -1.3, pitch: 80, dist: 1150, anchor: [960, 560], focus: 0 },
      orbit: { yaw: -0.42, pitch: 40, dist: 1900, anchor: [1200, 560], focus: 0.56 },
      sweep: 2.5, drift: 0.2,
      start: 5.85, dur: 1.6, ease: [0.5, 0, 0.25, 1], pxPerMeter: 1.55
    },
    clock: { start: 6.85, digitStagger: 0.027 },
    assembly: { start: 7.25, columnGap: 0.38, rowStart: 0.18, rowGap: 0.05, cardDur: 0.48, cardEase: 'cubic-bezier(.65,0,.2,1)' }
  };
  const BEATS = [['座標', 0], ['地形', 0.7], ['街', 1.4], ['表題', 2.25], ['路線', 3.45], ['到着', 4.9], ['寄る', 5.85], ['組み上げ', 7.2]];
  const LAST = Math.round(SPEC.DURATION * FPS) - 1, DURATION = (LAST + 1) / FPS;
  const POSTER_FRAME = Math.round(SPEC.POSTER * FPS), CAMERA_FRAME = Math.round(BEATS[6][1] * FPS);

  let frame = POSTER_FRAME, playing = false, ready = false, firstPlay = true, raf = 0, epoch = 0;
  let boardFrame = null, doc = null, geo = null, animations = [], stationName = null, header = null, world = null;
  const chars = [];

  const { clamp01, lerp, prog, outCubic, inOutCubic, smooth, bezier, hex, rgb, mix, angleLerp, scrambled, aim, loadMap, loadFonts, showFailure, prepare, createRenderer } = AtlasCore;
  const cameraEase = bezier(SPEC.camera.ease);

  SPEC.trains.forEach(train => { train.color = hex(SPEC.colors[train.kind]); });
  function placeTrains() {
    const R = world.rail;
    for (const train of SPEC.trains) {
      if (train.stopsAt == null) continue;
      train.brakeFrom = train.stopsAt - train.brakeDur;
      train.brakeS = R.home - train.speed * train.brakeDur / 2;
      train.t0 = train.brakeFrom - train.brakeS / train.speed;
    }
  }
  function trainAt(train, t) {
    if (t < train.t0) return null;
    const R = world.rail;
    if (train.stopsAt != null) {
      if (t <= train.brakeFrom) return { s: train.brakeS - train.speed * (train.brakeFrom - t), v: train.speed };
      const u = Math.min(train.brakeDur, t - train.brakeFrom), a = train.speed / train.brakeDur;
      return { s: train.brakeS + train.speed * u - a * u * u / 2, v: Math.max(0, train.speed - a * u), stopped: t >= train.stopsAt };
    }
    const run = train.speed * (t - train.t0);
    const s = train.dir > 0 ? run : R.length - run;
    if (s < -SPEC.trail.max || s > R.length + SPEC.trail.max) return null;
    return { s, v: train.speed };
  }

  /* 波: 学校から外へ広がる。波が通ってからの秒数（age）で、線の熱・地形の盛り上がり・建物の伸びを決める。 */
  const wave = { key: 'at', reach: 0, speed: 1, active: true, hide: true, gain: 1, ring: SPEC.scan.ring, bump: SPEC.scan.bump, bumpDur: SPEC.scan.bumpDur };
  function setWave(t) {
    const S = SPEC.scan;
    wave.speed = S.speed; wave.reach = (t - S.start) * S.speed;
    wave.active = wave.reach < world.far.at + S.speed * S.settle;
  }

  /* カメラ: 地面の点 target を画面の anchor に置き、yaw で向きを、pitch で見下ろす角度（90°で真上）を決める。 */
  const cam = { cy: 1, sy: 0, cp: 1, sp: 0, dist: 1, f: 1, ax: 0, ay: 0, tx: 0, ty: 0, tz: 0 };
  const atlas = createRenderer({ ctx, SPEC, cam, wave, reveal: SPEC.scan });
  const { near, project, drawLines, drawBuildings, drawDots, drawWaveRing, drawStreak, liftZ, projectAt, railProject, strokeRing, ringFont, ringLabelBack, drawLeader, drawArrivalPulse, nameFont, dataFont, drawHud, drawLock } = atlas;
  function setCamera(t) {
    const C = SPEC.camera, O = C.open, B = C.orbit, R = world.rail;
    /* はじめは学校の真上近く。波を追って引きながら寝かせ、あとはゆっくり流す。 */
    const intro = C.drift * prog(t, 0, C.start) + (1 - C.drift) * outCubic(prog(t, SPEC.scan.start, C.sweep));
    const k = cameraEase(prog(t, C.start, C.dur));
    const finalYaw = R.heading;
    const yaw = angleLerp(finalYaw + lerp(O.yaw, B.yaw, intro), finalYaw, k);
    const pitch = lerp(lerp(O.pitch, B.pitch, intro), 90, k) * Math.PI / 180;
    const finalDist = C.focal / C.pxPerMeter;
    const dist = Math.exp(lerp(lerp(Math.log(O.dist), Math.log(B.dist), intro), Math.log(finalDist), k));
    /* 構図（どこを画面のどこに置くか）だけは全体を通してゆっくり移す。 */
    const frame = smooth(prog(t, 0, C.start));
    const A = world.school, S = world.station, focusMix = lerp(O.focus, B.focus, frame);
    const fx = lerp(A.x, S.x, focusMix), fy = lerp(A.y, S.y, focusMix);
    const fz = world.heightAt(fx, fy);
    cam.tx = lerp(fx, S.x, k); cam.ty = lerp(fy, S.y, k);
    /* 波の盛り上がりは拾わない。拾うと、波が通る瞬間に画面全体が上下に揺れる。 */
    cam.tz = lerp(liftZ(fz, Math.hypot(fx - A.x, fy - A.y), true), S.z, k);
    aim(cam, yaw, pitch, dist, C.focal);
    cam.ax = lerp(lerp(O.anchor[0], B.anchor[0], frame), geo.ruleLeft, k);
    cam.ay = lerp(lerp(O.anchor[1], B.anchor[1], frame), geo.ruleY, k);
    return k;
  }
  /* 距離の輪: 波が通ったあとに、学校からの距離を残す。 */
  function drawRanges(fade) {
    const R = SPEC.rings;
    if (fade <= 0) return;
    ringFont();
    for (const ring of world.rings) {
      const age = (wave.reach - ring.r) / wave.speed;
      if (age <= 0) continue;
      const p = strokeRing(ring, ring.r, R.alpha * fade * (.45 + .55 * (1 - smooth(clamp01(age / 1.2)))));
      if (!p) continue;
      const text = ringLabelBack(p, ring, age, fade);
      ctx.fillStyle = rgb(hex(SPEC.hud.color), fade * smooth(clamp01(age / .25))); ctx.fillText(text, p[0] + 9, p[1]);
    }
  }

  /* 線路は寄りの後半で、駅から先の弧長をそのまま見出しの下線の上に伸ばした形へ移す。 */
  function railScreen(s, k, straight) {
    const p = railProject(s);
    const sx = p[0], sy = p[1];
    if (straight <= 0) return [sx, sy, p[2]];
    const tx = geo.ruleLeft + (s - world.rail.home) * SPEC.camera.pxPerMeter, ty = geo.ruleY;
    return [lerp(sx, tx, straight), lerp(sy, ty, straight), p[2]];
  }
  function drawRail(t, k) {
    const L = SPEC.rail, R = world.rail;
    const drawn = inOutCubic(prog(t, L.drawStart, L.drawDur));
    if (drawn <= 0) return;
    const straight = smooth(prog(k, .35, .6));
    const settled = smooth(prog(t, L.drawStart + L.drawDur * .7, .6));
    const color = mix(mix(L.bright, L.rest, settled), L.final, k);
    const left = lerp(-200, geo.ruleLeft, k), right = lerp(SPEC.W + 200, geo.ruleRight, k);
    ctx.save();
    ctx.beginPath(); ctx.rect(left, 0, right - left, SPEC.H); ctx.clip();
    if (straight >= 1) {
      ctx.fillStyle = rgb(color); ctx.fillRect(left, geo.ruleY - .5, right - left, 1);
    } else {
      const end = R.length * drawn, path = new Path2D();
      let pen = false;
      for (let s = 0; s <= end; s += 6) {
        const p = railScreen(s, k, straight);
        if (p[2] < near) { pen = false; continue; }
        if (pen) path.lineTo(p[0], p[1]); else { path.moveTo(p[0], p[1]); pen = true; }
      }
      ctx.lineWidth = lerp(1.6, 1, k); ctx.strokeStyle = rgb(color); ctx.stroke(path);
      if (drawn < 1) {
        drawStreak(streakPath(end, Math.max(0, end - 300), k, straight), [241, 241, 238], Math.sin(Math.PI * drawn));
      }
    }
    ctx.restore();
  }
  const streakPath = (sHead, sTail, k, straight) => atlas.streakPath(s => railScreen(s, k, straight), sHead, sTail);
  function drawTrains(t, k) {
    const fade = 1 - smooth(prog(k, .45, .5)), straight = smooth(prog(k, .35, .6));
    if (fade <= 0) return;
    for (const train of SPEC.trains) {
      const state = trainAt(train, t);
      if (!state) continue;
      const settle = state.stopped ? smooth(prog(t, train.stopsAt, .5)) : 0;
      const held = train.stopsAt != null ? 1 - smooth(prog(k, 0, .3)) : 1;
      const length = Math.min(SPEC.trail.max, state.v * SPEC.trail.perSpeed);
      if (railScreen(state.s, k, straight)[2] < near) continue;
      drawStreak(streakPath(state.s, state.s - train.dir * length, k, straight), train.color, fade * held * (1 - .2 * settle));
    }
  }

  function callout(point, t, start, name, data, fade, nameOnCanvas = true) {
    const C = SPEC.callout, a = fade * smooth(prog(t, start, .35));
    const p = project(point.x, point.y, point.z + 4);
    const grow = outCubic(prog(t, start, .45));
    const x = p[0], y = p[1], ty = y - C.rise * grow, tx = x + C.run * grow;
    if (a <= 0) return { x: tx + 8, y: ty + 8 };
    drawLeader(x, y, tx, ty, a);
    if (nameOnCanvas) {
      nameFont();
      ctx.fillStyle = rgb(SPEC.ink, a * smooth(prog(t, start + .15, .3))); ctx.fillText(name, tx + 8, ty + 8);
    }
    dataFont();
    ctx.fillStyle = rgb(hex(SPEC.hud.color), a);
    ctx.fillText(scrambled(data, t, start + .2, .5), tx + 8, ty + 16);
    return { x: tx + 8, y: ty + 8 };
  }
  function drawMeasure(t, fade) {
    const M = SPEC.measure, p = outCubic(prog(t, M.start, M.dur));
    const a = fade * (1 - smooth(prog(t, 5.3, .5)));
    if (p <= 0 || a <= 0) return;
    const A = world.school, B = world.station, path = new Path2D();
    for (let i = 0; i <= 40 * p; i++) {
      const u = i / 40, x = lerp(A.x, B.x, u), y = lerp(A.y, B.y, u);
      const q = project(x, y, world.heightAt(x, y) + 3);
      if (i === 0) path.moveTo(q[0], q[1]); else path.lineTo(q[0], q[1]);
    }
    ctx.setLineDash([4, 6]); ctx.lineWidth = 1; ctx.strokeStyle = rgb(SPEC.ink, a * .55); ctx.stroke(path); ctx.setLineDash([]);
  }
  function drawArrival(t, fade) {
    const stopper = SPEC.trains.find(train => train.stopsAt != null);
    if (fade <= 0) return;
    const p = projectAt(world.station);
    const arrived = prog(t, stopper.stopsAt, SPEC.arrival.pulseDur);
    drawArrivalPulse(p, stopper.color, fade, arrived, SPEC.arrival.pulseRadius);
    const lit = smooth(prog(t, stopper.stopsAt - .1, .3)), shown = smooth(prog(t, SPEC.callout.station, .3));
    if (shown <= 0) return;
    ctx.fillStyle = rgb(mix(SPEC.bg, stopper.color, lit * .55), fade * shown);
    ctx.strokeStyle = rgb(SPEC.ink, fade * shown); ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.arc(p[0], p[1], SPEC.arrival.ring, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
  }

  function draw(t) {
    ctx.clearRect(0, 0, SPEC.W, SPEC.H);
    setWave(t);
    const k = setCamera(t), S = SPEC.scan;
    const mapFade = 1 - smooth(prog(k, .2, .55));
    if (mapFade > 0) {
      const R = SPEC.roads;
      drawLines('terrain', null, SPEC.ink, SPEC.terrain.alpha * mapFade, 1, 0, SPEC.terrain.gain);
      drawLines('contour', null, SPEC.ink, SPEC.contour.alpha * mapFade, 1, 0, SPEC.contour.gain);
      drawLines('water', null, [150, 170, 190], .35 * mapFade, 1, 0, .5);
      for (const cls of [2, 1, 0]) drawLines('road', line => line.cls === cls, SPEC.ink, R.alpha[cls] * mapFade, cls ? 1 : 1.4, R.lag[cls], R.gain[cls]);
      drawLines('track', null, SPEC.ink, .18 * mapFade * (1 - smooth(prog(t, SPEC.rail.drawStart, .4))), 1, R.lag[0], .8);
      drawRanges(mapFade * (1 - smooth(prog(k, 0, .2))));
      drawBuildings(mapFade);
      ctx.setLineDash(SPEC.campus.dash);
      drawLines('ground', null, SPEC.ink, .45 * mapFade, 1, 0, 0);
      drawLines('campus', null, SPEC.ink, SPEC.campus.alpha * mapFade * smooth(prog(t, S.start + .1, .4)), 1.2, 0, 0);
      ctx.setLineDash([]);
      drawDots(mapFade);
      drawWaveRing(mapFade);
    }
    const titleA = titleVisibility(t);
    if (titleA > 0) {
      /* 表題の後ろだけを暗くする。下の校舎までは掛けない。 */
      ctx.save(); ctx.translate(640, 448); ctx.scale(1, .24);
      const g = ctx.createRadialGradient(0, 0, 0, 0, 0, 920);
      g.addColorStop(0, rgb(SPEC.bg, .9 * titleA)); g.addColorStop(.6, rgb(SPEC.bg, .62 * titleA)); g.addColorStop(1, rgb(SPEC.bg, 0));
      ctx.fillStyle = g; ctx.fillRect(-920, -920, 1840, 1840); ctx.restore();
    }
    drawMeasure(t, mapFade);
    drawRail(t, k);
    drawTrains(t, k);
    const calloutFade = 1 - smooth(prog(k, 0, .3));
    callout(world.school, t, SPEC.callout.school, world.school.name,
      `${world.map.school.lat.toFixed(4)} N  ${world.map.school.lon.toFixed(4)} E  ${Math.round(world.map.school.z)} m`, calloutFade);
    const label = callout(world.station, t, SPEC.callout.station, world.station.name,
      `${world.map.station.lat.toFixed(4)} N  ${world.map.station.lon.toFixed(4)} E  ${world.km.toFixed(2)} km`, calloutFade, false);
    drawArrival(t, 1 - smooth(prog(k, .15, .55)));
    drawHud(t, 1 - smooth(prog(k, 0, .35)));
    drawLock(t, SPEC.scan.start - .04);
    return { k, label };
  }
  function titleVisibility(t) {
    const T = SPEC.title;
    return smooth(prog(t, SPEC.group.start, .6)) * (1 - smooth(prog(t, T.outStart, T.outDur)));
  }

  /* 表題は左から1文字ずつ。 */
  SPEC.title.lines.forEach((text, index) => {
    const line = root.querySelector(index ? '.intro-line2' : '.intro-line1');
    for (const c of text) {
      const span = document.createElement('span');
      span.className = 'intro-ch'; span.textContent = c; line.append(span);
      chars.push({ span, at: SPEC.title.start + (index ? .18 : 0) + (line.children.length - 1) * SPEC.title.stagger });
    }
  });

  /* 駅名と下線の着地先は、案内画面（iframe）の実物の位置を測って使う。 */
  function measureBoard() {
    const screen = doc.getElementById('screen');
    const origin = screen.getBoundingClientRect();
    const scale = origin.width / parseFloat(doc.defaultView.getComputedStyle(screen).width) || 1;
    const local = element => {
      const previous = element.style.transform; element.style.transform = 'none';
      const r = element.getBoundingClientRect(); element.style.transform = previous;
      return { x: (r.left - origin.left) / scale, y: (r.top - origin.top) / scale, w: r.width / scale, h: r.height / scale };
    };
    const head = local(header), name = local(stationName);
    geo = {
      ruleY: head.y + head.h - 0.5, ruleLeft: head.x, ruleRight: head.x + head.w,
      name, nameScale: SPEC.callout.nameSize / parseFloat(doc.defaultView.getComputedStyle(stationName).fontSize)
    };
  }

  /* 案内画面の組み上げ。止めた Web Animations に時刻を流し込む。 */
  function motion(element, frames, start, duration, easing = 'cubic-bezier(.22,.8,.18,1)') {
    if (!element || element.closest('[hidden]')) return;
    const animation = element.animate(frames, { delay: start * 1000, duration: duration * 1000, easing, fill: 'both' });
    animation.pause(); animations.push(animation);
  }
  const lift = (el, start, duration = .38, y = 9) => motion(el, [
    { opacity: 0, clipPath: 'inset(100% 0 0 0)', transform: `translateY(${y}px)` },
    { opacity: 1, clipPath: 'inset(0 0 0 0)', transform: 'translateY(0)' }
  ], start, duration, 'cubic-bezier(.16,1,.3,1)');
  const sweep = (el, start, duration = .4, x = -4) => motion(el, [
    { opacity: 0, clipPath: 'inset(0 100% 0 0)', transform: `translateX(${x}px)` },
    { opacity: 1, clipPath: 'inset(0 0 0 0)', transform: 'translateX(0)' }
  ], start, duration);
  function edgeColor(card) {
    const kind = card.querySelector('.train-kind');
    if (!kind) return [241, 241, 238];
    const c = doc.defaultView.getComputedStyle(kind).backgroundColor.match(/[\d.]+/g).slice(0, 3).map(Number);
    const luminance = .2126 * c[0] + .7152 * c[1] + .0722 * c[2];
    return luminance < 40 ? hex(SPEC.colors['普通']) : mix(c, [255, 255, 255], .28);
  }
  function buildAssembly() {
    const A = SPEC.assembly;
    header.style.borderBottomColor = 'transparent';
    doc.querySelectorAll('#clock-time > span,#clock-seconds > span')
      .forEach((digit, index) => lift(digit, SPEC.clock.start + index * SPEC.clock.digitStagger));
    motion(doc.getElementById('clock-date'), [{ opacity: 0, transform: 'translateY(3px)' }, { opacity: 1, transform: 'translateY(0)' }], SPEC.clock.start + .2, .3);
    ['normal-down', 'normal-up', 'normal-buses', 'normal-delays'].map(id => doc.getElementById(id)).forEach((column, index) => {
      const begin = A.start + index * A.columnGap, heading = column.firstElementChild;
      motion(heading, [{ clipPath: 'inset(0 100% 0 0)' }, { clipPath: 'inset(0 0 0 0)' }], begin, .5, 'cubic-bezier(.65,0,.25,1)');
      [...heading.children].forEach(child => sweep(child, begin, .38));
      const list = column.querySelector('.delay-list,[id$="-list"]');
      [...list.children].forEach((card, rowIndex) => {
        const row = begin + A.rowStart + rowIndex * A.rowGap, color = edgeColor(card), width = card.offsetWidth;
        motion(card, [
          { opacity: 0, clipPath: 'inset(0 100% 0 0)' },
          { opacity: 1, offset: .12 },
          { opacity: 1, clipPath: 'inset(0 0 0 0)' }
        ], row, A.cardDur, A.cardEase);
        if (doc.defaultView.getComputedStyle(card).position === 'static') card.style.position = 'relative';
        const edge = doc.createElement('span');
        edge.setAttribute('aria-hidden', 'true');
        edge.className = 'demo-intro-edge';
        edge.style.cssText = `position:absolute;left:-3px;top:0;bottom:0;width:3px;pointer-events:none;background:${rgb(color)};box-shadow:0 0 22px 3px ${rgb(color, .55)},0 0 4px 0 ${rgb(color)}`;
        card.append(edge);
        motion(edge, [
          { transform: 'translateX(0)', opacity: 0 },
          { opacity: 1, offset: .1 },
          { opacity: 1, offset: .8 },
          { transform: `translateX(${width + 3}px)`, opacity: 0 }
        ], row, A.cardDur, A.cardEase);
        const kind = card.querySelector('.train-kind');
        if (kind) {
          motion(kind, [{ filter: 'brightness(2.4) saturate(1.15)' }, { filter: 'brightness(1) saturate(1)' }], row + .1, .8, 'cubic-bezier(.2,.6,.2,1)');
          [...kind.children].forEach(child => motion(child, [{ opacity: 0 }, { opacity: 1 }], row + .22, .35));
          motion(card.querySelector('.departure-content'), [{ opacity: 0, transform: 'translateX(-8px)' }, { opacity: 1, transform: 'translateX(0)' }], row + .2, .45);
        }
      });
    });
  }
  function destroyAssembly() {
    animations.forEach(animation => animation.cancel());
    animations = [];
  }

  function phaseAt(t) {
    let name = BEATS[0][0];
    for (const [label, at] of BEATS) if (t >= at) name = label;
    return name;
  }
  function render(f) {
    frame = Math.max(0, Math.min(LAST, Math.round(f)));
    const t = frame / FPS, G = SPEC.group, T = SPEC.title;
    const { k, label } = draw(t);
    const outP = prog(t, T.outStart, T.outDur), outA = 1 - smooth(outP);
    titleLayer.style.transform = `scale(${scale}) translateY(${-T.outLift * outCubic(outP)}px)`;
    const g = outCubic(prog(t, G.start, G.dur));
    groupText.style.opacity = String(g * outA);
    groupText.style.letterSpacing = `${lerp(G.spacingFrom, G.spacingTo, g)}em`;
    for (const c of chars) {
      const p = outCubic(prog(t, c.at, T.charDur));
      c.span.style.opacity = String(Math.min(1, p * 1.6) * outA);
      c.span.style.transform = `translateY(${(1 - p) * T.rise}px)`;
    }

    /* 駅名は案内画面の実物（#station-name）。寄る前は香里園の引き出し線の先に縮めて置く。 */
    const n = geo.name, s0 = geo.nameScale, C = SPEC.callout;
    const shown = smooth(prog(t, C.station + .15, .3));
    stationName.style.transformOrigin = '0 0';
    {
      const from = label;
      const x0 = from.x - n.x, y0 = from.y - C.nameSize * .88 - (n.h * s0 - C.nameSize) / 2 - n.y;
      stationName.style.transform = `translate(${lerp(x0, 0, k)}px,${lerp(y0, 0, k)}px) scale(${lerp(s0, 1, k)})`;
      stationName.style.opacity = String(Math.max(shown, k));
    }

    for (const animation of animations) animation.currentTime = t * 1000;
    slider.value = String(frame);
    timeOutput.value = `${t.toFixed(2)} / ${DURATION.toFixed(2)} 秒`;
    frameOutput.value = `${frame} / ${LAST} F · ${FPS} fps`;
    stage.dataset.frame = String(frame);
    phaseOutput.textContent = frame === LAST ? '完成' : phaseAt(t);
  }

  function pause(message = '停止中') {
    playing = false; cancelAnimationFrame(raf); playButton.textContent = '再生'; playButton.setAttribute('aria-pressed', 'false'); status.textContent = message;
  }
  function tick(now) {
    if (!playing) return;
    const next = Math.floor((now - epoch) * FPS / 1000);
    if (next > LAST) { render(LAST); pause('再生終了'); return; }
    if (next !== frame) render(next);
    raf = requestAnimationFrame(tick);
  }
  function play(fromStart = false) {
    if (!ready) return;
    if (fromStart || firstPlay || frame === LAST) render(0);
    firstPlay = false; playing = true; cancelAnimationFrame(raf); epoch = performance.now() - frame * 1000 / FPS;
    playButton.textContent = '一時停止'; playButton.setAttribute('aria-pressed', 'true'); status.textContent = '再生中'; raf = requestAnimationFrame(tick);
  }
  root.querySelectorAll('[data-action]').forEach(button => button.addEventListener('click', () => {
    const action = button.dataset.action;
    if (action === 'play') { if (playing) pause(); else play(); }
    if (action === 'restart') play(true);
    if (action === 'transition') { pause(); firstPlay = false; render(CAMERA_FRAME); play(); }
    if (action === 'previous' || action === 'next') { pause(); firstPlay = false; render(frame + (action === 'previous' ? -1 : 1)); }
  }));
  slider.addEventListener('input', () => { pause(); firstPlay = false; render(Number(slider.value)); });
  document.addEventListener('visibilitychange', () => { if (document.hidden && playing) pause(); });
  window.addEventListener('pagehide', event => { pause(); if (!event.persisted) destroyAssembly(); });
  root.intro = {
    seek(f) { if (ready) { pause(); firstPlay = false; render(f); } }, play, pause,
    get frame() { return frame; }, get playing() { return playing; }, get ready() { return ready; }
  };

  let scale = 1;
  const resize = () => {
    scale = stage.clientWidth / SPEC.W;
    const transform = `scale(${scale})`;
    canvas.style.transform = transform;
    if (boardFrame) boardFrame.style.transform = transform;
    if (ready) render(frame); else titleLayer.style.transform = transform;
  };
  new ResizeObserver(resize).observe(stage);

  const base = location.pathname.replace(/\/$/, '');
  function loadBoard() {
    return new Promise((resolve, reject) => {
      boardFrame = document.createElement('iframe'); boardFrame.className = 'intro-board';
      boardFrame.title = '組み上がる発車案内'; boardFrame.setAttribute('aria-hidden', 'true'); boardFrame.inert = true;
      let observer, settled = false;
      const timer = setTimeout(() => finish(new Error('案内画面を読み込めませんでした')), 15000);
      function finish(error) {
        if (settled) return; settled = true; clearTimeout(timer); observer?.disconnect();
        if (error) reject(error); else resolve();
      }
      boardFrame.addEventListener('load', () => {
        doc = boardFrame.contentDocument;
        if (!doc?.getElementById('normal-up-list')) { finish(new Error('案内画面を読み込めませんでした')); return; }
        const style = doc.createElement('style'); style.textContent = '#demo-dock,#demo-controls{display:none!important}'; doc.head.append(style);
        let preparing = false;
        const check = async () => {
          if (preparing || !doc.querySelector('#normal-up-list .train-kind')) return;
          preparing = true; observer?.disconnect();
          try {
            await doc.fonts.ready;
            if (settled) return;
            boardFrame.contentWindow.scaleScreen();
            await new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)));
            if (settled) return;
            header = doc.querySelector('#screen header'); stationName = doc.getElementById('station-name');
            measureBoard(); buildAssembly();
            boardFrame.style.visibility = 'visible'; finish(null);
          } catch (error) { finish(new Error('組み上げ演出を準備できませんでした')); }
        };
        observer = new MutationObserver(check); observer.observe(doc.body, { childList: true, subtree: true }); check();
      }, { once: true });
      boardFrame.addEventListener('error', () => finish(new Error('案内画面を読み込めませんでした')), { once: true });
      boardFrame.src = base.slice(0, base.lastIndexOf('/')) + '/normal';
      stage.prepend(boardFrame); resize();
    });
  }
  const mapReady = loadMap(base).then(map => { world = atlas.world = prepare(map, SPEC); placeTrains(); });
  const fontsReady = loadFonts([
    ['300 66px "Zen Kaku Gothic New"', SPEC.title.lines[1]],
    ['400 36px "Zen Kaku Gothic New"', SPEC.title.lines[0] + '同志社香里園'],
    ['500 20px "Zen Kaku Gothic New"', '探究1A-1班']
  ]);
  Promise.all([fontsReady, mapReady, loadBoard()]).then(() => {
    ready = true; resize(); slider.max = String(LAST);
    root.querySelectorAll('button,input').forEach(el => el.disabled = false);
    status.textContent = 'プレビュー停止中';
  }).catch(error => {
    showFailure(status, error);
    const retry = document.createElement('button'); retry.type = 'button'; retry.textContent = '再読み込み';
    retry.addEventListener('click', () => location.reload()); status.after(retry);
  });
})();
