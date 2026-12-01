/* 「測量」の地図の描き方（準備・カメラの投影・霧・線・建物・波の輪・測点・HUD・照準・光の尾）。
   起動イントロ（demo-intro-atlas.js）と時計（demo-clock-atlas.js）が共有する。見た目を変えると両方が変わる。 */
window.AtlasCore = (() => {
  const TAU = Math.PI * 2;
  const clamp01 = x => Math.max(0, Math.min(1, x));
  const lerp = (a, b, t) => a + (b - a) * t;
  const prog = (t, start, dur) => clamp01((t - start) / dur);
  const outCubic = x => 1 - Math.pow(1 - x, 3);
  const outBack = (x, s = 1.70158) => 1 + (s + 1) * Math.pow(x - 1, 3) + s * Math.pow(x - 1, 2);
  const inOutCubic = x => x < .5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
  const smooth = x => x * x * (3 - 2 * x);
  const hex = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
  const rgb = (c, a = 1) => `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},${a})`;
  const mix = (a, b, t) => a.map((v, i) => lerp(v, b[i], t));
  const angleLerp = (a, b, t) => a + Math.atan2(Math.sin(b - a), Math.cos(b - a)) * t;
  function bezier([x1, y1, x2, y2]) {
    const f = (u, a, b) => 3 * (1 - u) * (1 - u) * u * a + 3 * (1 - u) * u * u * b + u * u * u;
    return x => {
      if (x <= 0) return 0;
      if (x >= 1) return 1;
      let lo = 0, hi = 1;
      for (let i = 0; i < 24; i++) { const u = (lo + hi) / 2; if (f(u, x1, x2) < x) lo = u; else hi = u; }
      return f((lo + hi) / 2, y1, y2);
    };
  }

  function railPoint(rail, s) {
    s = Math.max(0, Math.min(rail.s[rail.n - 1], s));
    let i = 1; while (i < rail.n - 1 && rail.s[i] < s) i++;
    const u = (s - rail.s[i - 1]) / (rail.s[i] - rail.s[i - 1] || 1), p = rail.xyz;
    return [lerp(p[i * 3 - 3], p[i * 3], u), lerp(p[i * 3 - 2], p[i * 3 + 1], u), lerp(p[i * 3 - 1], p[i * 3 + 2], u)];
  }

  function scrambled(text, t, start, dur) {
    const p = prog(t, start, dur);
    if (p >= 1) return text;
    const shown = Math.floor(text.length * p);
    let s = text.slice(0, shown);
    for (let i = shown; i < text.length; i++) {
      const c = text[i];
      s += /[0-9]/.test(c) ? String((Math.floor(t * 30) * 7 + i * 3) % 10) : c;
    }
    return s;
  }
  const dms = (value, pos, neg) => {
    const v = Math.abs(value), d = Math.floor(v), m = Math.floor((v - d) * 60), s = ((v - d) * 60 - m) * 60;
    return `${value >= 0 ? pos : neg} ${d}°${String(m).padStart(2, '0')}′${s.toFixed(1).padStart(4, '0')}″`;
  };

  function aim(cam, yaw, pitch, dist = cam.dist, f = cam.f) {
    cam.dist = dist; cam.f = f;
    cam.cy = Math.cos(yaw); cam.sy = Math.sin(yaw); cam.cp = Math.cos(pitch); cam.sp = Math.sin(pitch);
    cam.yaw = yaw; cam.pitch = pitch;
  }
  const loadMap = base => fetch(base + '/map.json').then(response => {
    if (!response.ok) throw new Error('地図を読み込めませんでした');
    return response.json();
  });
  /* Google Fonts に届かない環境でも代替フォントで動かす。待つのは4秒まで。 */
  const loadFonts = faces => Promise.race([
    Promise.all([...faces, ['300 14px "IBM Plex Mono"', 'NE0123456789.°′″ ALTPITCHDGkm']].map(([font, text]) => document.fonts.load(font, text))),
    new Promise(resolve => setTimeout(resolve, 4000))
  ]).then(() => document.fonts.ready);
  function showFailure(status, error) {
    status.textContent = error.message + '。再読み込みしてください。'; status.setAttribute('role', 'alert');
  }

  /* 地図は描く前に一度だけ平らな配列にしておく。毎フレーム投影するのは座標だけ。
     fromStation を立てると、駅からの距離（at2）も持つ。時計は波の出どころが学校と駅の2つあるため。
     建物を薄くする距離の基準は、立てたときだけ線路に載せ直した駅の位置になる（イントロは地図の駅の位置のまま）。 */
  function prepare(map, SPEC, { fromStation = false } = {}) {
    const X = SPEC.exaggerate, T = map.terrain;
    const heightAt = (x, y) => {
      const fx = clamp01((x - T.x0) / (T.step * (T.nx - 1))) * (T.nx - 1), fy = clamp01((y - T.y0) / (T.step * (T.ny - 1))) * (T.ny - 1);
      const i = Math.min(T.nx - 2, Math.floor(fx)), j = Math.min(T.ny - 2, Math.floor(fy)), u = fx - i, v = fy - j;
      const h = (a, b) => T.h[b * T.nx + a];
      return X * lerp(lerp(h(i, j), h(i + 1, j), u), lerp(h(i, j + 1), h(i + 1, j + 1), u), v);
    };
    const school = map.school;
    const m = map.rail.main, n = m.length / 2;
    const rail = { xyz: new Float32Array(n * 3), s: new Float32Array(n), n };
    for (let i = 0; i < n; i++) {
      rail.xyz[i * 3] = m[i * 2]; rail.xyz[i * 3 + 1] = m[i * 2 + 1]; rail.xyz[i * 3 + 2] = heightAt(m[i * 2], m[i * 2 + 1]) + 2;
      if (i) rail.s[i] = rail.s[i - 1] + Math.hypot(m[i * 2] - m[i * 2 - 2], m[i * 2 + 1] - m[i * 2 - 1]);
    }
    let home = 0, best = Infinity;
    for (let i = 0; i < n - 1; i++) {
      const ax = m[i * 2], ay = m[i * 2 + 1], dx = m[i * 2 + 2] - ax, dy = m[i * 2 + 3] - ay;
      const u = clamp01(((map.station.x - ax) * dx + (map.station.y - ay) * dy) / (dx * dx + dy * dy));
      const d = Math.hypot(ax + dx * u - map.station.x, ay + dy * u - map.station.y);
      if (d < best) { best = d; home = rail.s[i] + u * Math.hypot(dx, dy); }
    }
    rail.home = home; rail.length = rail.s[n - 1];
    const back = railPoint(rail, home - 120), ahead = railPoint(rail, home + 120);
    rail.heading = Math.atan2(ahead[1] - back[1], ahead[0] - back[0]);
    const homePoint = railPoint(rail, home);
    const station = { ...map.station, x: homePoint[0], y: homePoint[1], z: homePoint[2] };

    const distance = (x, y) => Math.hypot(x - school.x, y - school.y);
    const toStation = (x, y) => Math.hypot(x - station.x, y - station.y);
    const dimBase = fromStation ? station : map.station;
    const dimDistance = (x, y) => Math.hypot(x - dimBase.x, y - dimBase.y);
    const layers = {}, far = { at: 0, at2: 0 };
    const polyline = (flat, lift, layer, extra = {}) => {
      const count = flat.length / 2, xyz = new Float32Array(count * 3), at = new Float32Array(count), at2 = fromStation ? new Float32Array(count) : null;
      for (let i = 0; i < count; i++) {
        const x = flat[i * 2], y = flat[i * 2 + 1];
        xyz[i * 3] = x; xyz[i * 3 + 1] = y; xyz[i * 3 + 2] = heightAt(x, y) + lift;
        at[i] = distance(x, y); far.at = Math.max(far.at, at[i]);
        if (at2) { at2[i] = toStation(x, y); far.at2 = Math.max(far.at2, at2[i]); }
      }
      (layers[layer] || (layers[layer] = [])).push(at2 ? { xyz, at, at2, ...extra } : { xyz, at, ...extra });
    };
    const every = SPEC.terrain.every;
    for (let j = 0; j < T.ny; j += every) {
      const row = []; for (let i = 0; i < T.nx; i++) row.push(T.x0 + i * T.step, T.y0 + j * T.step);
      polyline(row, 0, 'terrain');
    }
    for (let i = 0; i < T.nx; i += every) {
      const column = []; for (let j = 0; j < T.ny; j++) column.push(T.x0 + i * T.step, T.y0 + j * T.step);
      polyline(column, 0, 'terrain');
    }
    /* 等高線。標高の格子を細かく取り直して、升目ごとに線分を拾う。 */
    {
      const C = SPEC.contour, cs = C.step, cnx = Math.floor((T.nx - 1) * T.step / cs), cny = Math.floor((T.ny - 1) * T.step / cs);
      const g = new Float32Array((cnx + 1) * (cny + 1));
      let low = Infinity, high = -Infinity;
      for (let j = 0; j <= cny; j++) for (let i = 0; i <= cnx; i++) {
        const v = heightAt(T.x0 + i * cs, T.y0 + j * cs); g[j * (cnx + 1) + i] = v; low = Math.min(low, v); high = Math.max(high, v);
      }
      const gap = C.every * X;
      for (let level = Math.ceil(low / gap) * gap; level < high; level += gap) {
        for (let j = 0; j < cny; j++) for (let i = 0; i < cnx; i++) {
          const a = g[j * (cnx + 1) + i], b = g[j * (cnx + 1) + i + 1], c = g[(j + 1) * (cnx + 1) + i + 1], d = g[(j + 1) * (cnx + 1) + i];
          const code = (a > level ? 1 : 0) | (b > level ? 2 : 0) | (c > level ? 4 : 0) | (d > level ? 8 : 0);
          if (code === 0 || code === 15) continue;
          const x = T.x0 + i * cs, y = T.y0 + j * cs, u = (p, q) => (level - p) / (q - p);
          const top = () => [x + cs * u(a, b), y], right = () => [x + cs, y + cs * u(b, c)];
          const bottom = () => [x + cs * u(d, c), y + cs], left = () => [x, y + cs * u(a, d)];
          const seg = (p, q) => polyline([...p(), ...q()], 0.3, 'contour');
          switch (code) {
            case 1: case 14: seg(left, top); break;
            case 2: case 13: seg(top, right); break;
            case 3: case 12: seg(left, right); break;
            case 4: case 11: seg(right, bottom); break;
            case 6: case 9: seg(top, bottom); break;
            case 7: case 8: seg(left, bottom); break;
            case 5: seg(left, top); seg(right, bottom); break;
            case 10: seg(top, right); seg(left, bottom); break;
          }
        }
      }
    }
    const count = T.nx * T.ny, nodes = { xyz: new Float32Array(count * 3), at: new Float32Array(count), at2: fromStation ? new Float32Array(count) : null };
    for (let j = 0, k = 0; j < T.ny; j++) for (let i = 0; i < T.nx; i++, k++) {
      const x = T.x0 + i * T.step, y = T.y0 + j * T.step;
      nodes.xyz[k * 3] = x; nodes.xyz[k * 3 + 1] = y; nodes.xyz[k * 3 + 2] = X * T.h[k];
      nodes.at[k] = distance(x, y);
      if (nodes.at2) nodes.at2[k] = toStation(x, y);
    }
    const rings = SPEC.rings.radii.map(r => {
      const steps = 120, xyz = new Float32Array((steps + 1) * 3);
      for (let i = 0; i <= steps; i++) {
        const th = i / steps * TAU, x = school.x + Math.cos(th) * r, y = school.y + Math.sin(th) * r;
        xyz[i * 3] = x; xyz[i * 3 + 1] = y; xyz[i * 3 + 2] = heightAt(x, y) + 1;
      }
      const lx = school.x + Math.cos(SPEC.rings.bearing) * r, ly = school.y + Math.sin(SPEC.rings.bearing) * r;
      return { r, xyz, label: [lx, ly, heightAt(lx, ly) + 1] };
    });
    map.water.forEach(flat => polyline(flat, 0.5, 'water'));
    map.roads.forEach(road => polyline(road.p, 0.6, 'road', { cls: road.c }));
    map.grounds.forEach(flat => polyline(flat, 0.8, 'ground'));
    map.rail.others.forEach(flat => polyline(flat, 1.5, 'track'));
    polyline([...map.campus, map.campus[0], map.campus[1]], 1, 'campus');

    const buildings = map.buildings.map(b => {
      const points = b.p.length / 2, xy = new Float32Array(b.p);
      let cx = 0, cy = 0; for (let i = 0; i < points; i++) { cx += xy[i * 2]; cy += xy[i * 2 + 1]; }
      cx /= points; cy /= points;
      /* 建物があるのは学校と駅のまわりの円の中だけなので、円の縁に向かって薄くして境目を見せない。 */
      const R = SPEC.buildings.reach, inner = Math.max(1 - distance(cx, cy) / R.school, 1 - dimDistance(cx, cy) / R.station);
      const dim = b.c ? 0 : Math.round((1 - smooth(clamp01(inner / SPEC.buildings.edge))) * 4);
      const building = { xy, n: points, z: b.z * X, h: b.h, campus: !!b.c, at: distance(cx, cy), dim };
      if (fromStation) building.at2 = toStation(cx, cy);
      return building;
    });
    buildings.sort((a, b) => a.at - b.at);
    return {
      map, layers, buildings, rail, heightAt, nodes, rings, far, floor: X * Math.min(...T.h),
      school: { ...school, z: heightAt(school.x, school.y) }, station,
      km: Math.hypot(school.x - map.station.x, school.y - map.station.y) / 1000
    };
  }

  /* 描く道具。状態（ctx・SPEC・cam・wave）は呼ぶ側のものを渡す。world は prepare の結果を呼ぶ側が
     返り値の world に入れる。liftZ は波のモデルが画面ごとに違うので呼ぶ側が持つ。
     wave は { key, reach, speed, active, hide, gain, ring } を持つ。hide が立つあいだ、波がまだ来ていない所は描かない。 */
  function createRenderer({ ctx, SPEC, cam, wave, reveal }) {
    const core = { world: null };
    const near = 40;
    const out = [0, 0, 0];
    const HOT = SPEC.hot, HOT_MAX = HOT[HOT.length - 1][0];
    const hotLevel = age => { for (let i = 0; i < HOT.length; i++) if (age < HOT[i][0]) return i; return -1; };
    const BUCKETS = 6;
    const fogBucket = depth => Math.max(0, Math.min(BUCKETS - 1, Math.floor((depth / cam.dist - 0.55) * 3.2)));
    const fogAlpha = bucket => 1 - bucket / BUCKETS * 0.82;
    const offscreen = (x, y) => x < -300 || x > SPEC.W + 300 || y < -300 || y > SPEC.H + 300;

    function liftZ(z, dist, steady = false) {
      if (!wave.active) return z;
      const world = core.world, age = (wave.reach - dist) / wave.speed;
      if (!wave.hide) return !steady && age > 0 && age < wave.bumpDur ? z + wave.bump * Math.sin(Math.PI * age / wave.bumpDur) : z;
      if (age <= 0) return world.floor;
      let v = age >= reveal.swell ? z : world.floor + (z - world.floor) * outBack(age / reveal.swell, 1.2);
      if (!steady && age < wave.bumpDur) v += wave.bump * Math.sin(Math.PI * age / wave.bumpDur);
      return v;
    }
    function project(x, y, z) {
      const dx = x - cam.tx, dy = y - cam.ty, dz = z - cam.tz;
      const rx = cam.cy * dx + cam.sy * dy, ry = -cam.sy * dx + cam.cy * dy;
      const depth = ry * cam.cp - dz * cam.sp + cam.dist;
      const up = ry * cam.sp + dz * cam.cp;
      out[0] = cam.ax + cam.f * rx / depth; out[1] = cam.ay - cam.f * up / depth; out[2] = depth;
      return out;
    }
    const projectAt = point => project(point.x, point.y, point.z);
    function railProject(s) {
      const q = railPoint(core.world.rail, s);
      return project(q[0], q[1], q[2]);
    }
    function strokeHot(hot, gain) {
      gain *= wave.gain;
      if (!hot || gain <= 0) return;
      ctx.globalCompositeOperation = 'lighter';
      ctx.lineWidth = 5; ctx.strokeStyle = rgb(SPEC.ink, .1 * gain); ctx.stroke(hot[0]);
      HOT.forEach(([, alpha, width], i) => { ctx.lineWidth = width; ctx.strokeStyle = rgb(SPEC.ink, alpha * gain); ctx.stroke(hot[i]); });
      ctx.globalCompositeOperation = 'source-over';
    }
    function strokeBuckets(paths, color, alpha, width = 1) {
      ctx.lineWidth = width;
      for (let b = 0; b < BUCKETS; b++) {
        if (!paths[b]) continue;
        ctx.strokeStyle = rgb(color, alpha * fogAlpha(b));
        ctx.stroke(paths[b]);
      }
    }
    function drawLines(layer, filter, color, alpha, width = 1, lag = 0, gain = 1) {
      const world = core.world;
      if (alpha <= 0.002 || !world.layers[layer]) return;
      const active = wave.active, hide = active && wave.hide, key = wave.key;
      const paths = [], hot = active && gain > 0 ? HOT.map(() => new Path2D()) : null;
      const reach = wave.reach - (hide ? lag : 0) * wave.speed, inv = 1 / wave.speed;
      let pen = false, path = null, lx = 0, ly = 0;
      const put = (x, y, z, dist, age) => {
        const p = project(x, y, active ? liftZ(z, dist) : z);
        if (p[2] < near || offscreen(p[0], p[1])) { pen = false; return; }
        if (!pen) {
          path = paths[fogBucket(p[2])] || (paths[fogBucket(p[2])] = new Path2D());
          path.moveTo(p[0], p[1]); pen = true;
        } else {
          path.lineTo(p[0], p[1]);
          if (hot && age >= 0 && age < HOT_MAX) { const h = hot[hotLevel(age)]; h.moveTo(lx, ly); h.lineTo(p[0], p[1]); }
        }
        lx = p[0]; ly = p[1];
      };
      for (const line of world.layers[layer]) {
        if (filter && !filter(line)) continue;
        const xyz = line.xyz, d = line[key], n = d.length;
        let before = 0; pen = false;
        for (let i = 0; i < n; i++) {
          const age = active ? (reach - d[i]) * inv : 9;
          if (!hide) { put(xyz[i * 3], xyz[i * 3 + 1], xyz[i * 3 + 2], d[i], age); continue; }
          /* 波の縁をまたぐ線分は、縁のところで切る。 */
          if (i && (age < 0) !== (before < 0)) {
            const u = before / (before - age), j = i * 3;
            put(lerp(xyz[j - 3], xyz[j], u), lerp(xyz[j - 2], xyz[j + 1], u), lerp(xyz[j - 1], xyz[j + 2], u), lerp(d[i - 1], d[i], u), 0);
          }
          if (age < 0) pen = false; else put(xyz[i * 3], xyz[i * 3 + 1], xyz[i * 3 + 2], d[i], age);
          before = age;
        }
      }
      strokeBuckets(paths, color, alpha, width);
      strokeHot(hot, gain);
    }
    function drawBuildings(fade = 1) {
      const world = core.world;
      const B = SPEC.buildings, active = wave.active, hide = active && wave.hide;
      const reach = wave.reach - (hide ? B.lead : 0) * wave.speed;
      if (fade <= 0 || (hide && reach <= 0)) return;
      const paths = [], campus = new Path2D(), roofs = new Path2D(), hot = active ? HOT.map(() => new Path2D()) : null;
      const top = new Float32Array(64), bottom = new Float32Array(64);
      for (const b of world.buildings) {
        const dist = b[wave.key], age = active ? (reach - dist) / wave.speed : 9;
        if (hide && age < 0) break;
        const rise = !hide || age >= reveal.rise ? 1 : outBack(age / reveal.rise);
        const z0 = active ? liftZ(b.z, dist) : b.z, zTop = z0 + b.h * rise, n = Math.min(b.n, 32);
        let visible = true, depth = 0;
        for (let i = 0; i < n; i++) {
          const x = b.xy[i * 2], y = b.xy[i * 2 + 1];
          let p = project(x, y, zTop); if (p[2] < near || offscreen(p[0], p[1])) { visible = false; break; }
          top[i * 2] = p[0]; top[i * 2 + 1] = p[1]; depth = p[2];
          p = project(x, y, z0); bottom[i * 2] = p[0]; bottom[i * 2 + 1] = p[1];
        }
        if (!visible) continue;
        const bucket = Math.min(BUCKETS - 1, fogBucket(depth) + b.dim);
        const path = b.campus ? campus : (paths[bucket] || (paths[bucket] = new Path2D()));
        const outline = target => {
          target.moveTo(top[0], top[1]);
          for (let i = 1; i < n; i++) target.lineTo(top[i * 2], top[i * 2 + 1]);
          target.closePath();
        };
        outline(path);
        if (b.campus) outline(roofs);
        if (hot && age >= 0 && age < HOT_MAX && b.dim < 3) outline(hot[hotLevel(age)]);
        for (let i = 0; i < n; i++) { path.moveTo(top[i * 2], top[i * 2 + 1]); path.lineTo(bottom[i * 2], bottom[i * 2 + 1]); }
        if (b.campus) {
          path.moveTo(bottom[0], bottom[1]);
          for (let i = 1; i < n; i++) path.lineTo(bottom[i * 2], bottom[i * 2 + 1]);
          path.closePath();
        }
      }
      strokeBuckets(paths, SPEC.ink, B.alpha * fade);
      strokeHot(hot, B.gain * fade);
      /* 校舎だけは屋根を薄く塗って、後ろの線から浮かせる。 */
      ctx.fillStyle = rgb(SPEC.bg, .55 * fade); ctx.fill(roofs);
      ctx.fillStyle = rgb(SPEC.ink, .07 * fade); ctx.fill(roofs);
      ctx.lineWidth = 1.2; ctx.strokeStyle = rgb(SPEC.ink, B.campusAlpha * fade); ctx.stroke(campus);
    }
    function drawWaveRing(fade = 1) {
      const world = core.world, r = wave.reach;
      if (!wave.active || r <= 0 || fade <= 0) return;
      const a = wave.ring * (1 - smooth(prog(r, wave.hide ? 900 : 500, wave.hide ? 900 : 1400))) * fade;
      if (a <= 0) return;
      const c = wave.key === 'at' ? world.school : world.station, path = new Path2D();
      let pen = false;
      for (let i = 0; i <= 160; i++) {
        const th = i / 160 * TAU, x = c.x + Math.cos(th) * r, y = c.y + Math.sin(th) * r;
        const p = project(x, y, wave.hide ? world.floor + 1 : world.heightAt(x, y) + 1);
        if (p[2] < near) { pen = false; continue; }
        if (pen) path.lineTo(p[0], p[1]); else { path.moveTo(p[0], p[1]); pen = true; }
      }
      ctx.globalCompositeOperation = 'lighter';
      ctx.lineWidth = 9; ctx.strokeStyle = rgb(SPEC.ink, a * .1); ctx.stroke(path);
      ctx.lineWidth = 1.4; ctx.strokeStyle = rgb(SPEC.ink, a); ctx.stroke(path);
      ctx.globalCompositeOperation = 'source-over';
    }
    /* 測点: 波の少し先に標高の格子点が灯る。 */
    function drawDots(fade = 1) {
      const D = SPEC.dots;
      if (!wave.active || fade <= 0) return;
      const N = core.world.nodes, at = N[wave.key], levels = [new Path2D(), new Path2D(), new Path2D()];
      const lo = wave.reach - D.behind * wave.speed, hi = wave.reach + D.ahead * wave.speed;
      for (let i = 0, n = at.length; i < n; i++) {
        const d = at[i];
        if (d < lo || d > hi) continue;
        const age = (wave.reach - d) / wave.speed;
        const a = age < 0 ? 1 + age / D.ahead : 1 - age / D.behind;
        const p = project(N.xyz[i * 3], N.xyz[i * 3 + 1], liftZ(N.xyz[i * 3 + 2], d));
        if (p[2] < near || offscreen(p[0], p[1])) continue;
        const size = a > .66 ? 2.4 : 1.6;
        levels[a > .66 ? 2 : a > .33 ? 1 : 0].rect(p[0] - size / 2, p[1] - size / 2, size, size);
      }
      ctx.globalCompositeOperation = 'lighter';
      [.22, .5, 1].forEach((a, i) => { ctx.fillStyle = rgb(SPEC.ink, a * D.alpha * wave.gain * fade); ctx.fill(levels[i]); });
      ctx.globalCompositeOperation = 'source-over';
    }
    /* 光の尾は線路の上をなぞる。頭と尻尾を直線で結ぶと、曲がった線路から外れる。 */
    function streakPath(screenOf, sHead, sTail) {
      const steps = Math.max(1, Math.ceil(Math.abs(sHead - sTail) / 14)), points = [];
      for (let i = 0; i <= steps; i++) {
        const p = screenOf(lerp(sTail, sHead, i / steps));
        if (p[2] >= near) points.push(p[0], p[1]);
      }
      return points;
    }
    function drawStreak(points, color, alpha) {
      const n = points.length / 2;
      if (alpha <= 0 || !n) return;
      const x = points[n * 2 - 2], y = points[n * 2 - 1];
      ctx.globalCompositeOperation = 'lighter';
      for (let i = 1; i < n; i++) {
        const a = alpha * (i - .5) / (n - 1);
        ctx.beginPath(); ctx.moveTo(points[i * 2 - 2], points[i * 2 - 1]); ctx.lineTo(points[i * 2], points[i * 2 + 1]);
        ctx.lineWidth = 3; ctx.strokeStyle = rgb(color, a); ctx.stroke();
        ctx.lineWidth = 14; ctx.strokeStyle = rgb(color, a * .2); ctx.stroke();
      }
      const halo = ctx.createRadialGradient(x, y, 0, x, y, 34);
      halo.addColorStop(0, rgb(color, alpha * .75)); halo.addColorStop(.35, rgb(color, alpha * .22)); halo.addColorStop(1, rgb(color, 0));
      ctx.fillStyle = halo; ctx.fillRect(x - 34, y - 34, 68, 68);
      const dot = ctx.createRadialGradient(x, y, 0, x, y, 4.5);
      dot.addColorStop(0, rgb([255, 255, 255], alpha)); dot.addColorStop(1, rgb([255, 255, 255], 0));
      ctx.fillStyle = dot; ctx.fillRect(x - 5, y - 5, 10, 10);
      ctx.globalCompositeOperation = 'source-over';
    }
    /* 距離の輪の1本。dist は波の盛り上がりを測る距離（その輪が波の出どころから何m先か）。
       ラベルを置く画面の点を返す（画面の外なら null）。 */
    function strokeRing(ring, dist, alpha) {
      const path = new Path2D(), n = ring.xyz.length / 3;
      let pen = false;
      for (let i = 0; i < n; i++) {
        const p = project(ring.xyz[i * 3], ring.xyz[i * 3 + 1], liftZ(ring.xyz[i * 3 + 2], dist));
        if (p[2] < near || offscreen(p[0], p[1])) { pen = false; continue; }
        if (pen) path.lineTo(p[0], p[1]); else { path.moveTo(p[0], p[1]); pen = true; }
      }
      ctx.setLineDash(SPEC.rings.dash); ctx.lineWidth = 1; ctx.strokeStyle = rgb(SPEC.ink, alpha); ctx.stroke(path); ctx.setLineDash([]);
      const p = project(ring.label[0], ring.label[1], liftZ(ring.label[2], dist));
      return p[2] < near || offscreen(p[0], p[1]) ? null : p;
    }
    function ringFont() { ctx.font = `300 11px ${SPEC.hud.font}`; ctx.textAlign = 'left'; ctx.textBaseline = 'middle'; }
    /* 輪のラベルの下地を敷いて、そこに書く文字（数字が回って止まる）を返す。 */
    function ringLabelBack(p, ring, age, fade = 1) {
      const text = scrambled(`${ring.r} m`, age, 0, .35), w = ctx.measureText(text).width;
      ctx.fillStyle = rgb(SPEC.bg, .85 * fade); ctx.fillRect(p[0] + 5, p[1] - 8, w + 8, 16);
      return text;
    }
    /* 地点名の引き出し線。(x, y) が地点、(tx, ty) が折れた先。 */
    function drawLeader(x, y, tx, ty, a) {
      ctx.strokeStyle = rgb(SPEC.ink, a * .7); ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x, ty); ctx.lineTo(tx, ty); ctx.stroke();
      ctx.fillStyle = rgb(SPEC.ink, a); ctx.beginPath(); ctx.arc(x, y, 2.5, 0, TAU); ctx.fill();
      ctx.textAlign = 'left';
    }
    /* 準急が駅に止まった瞬間に出す波紋。arrived は止まってからの進み具合（0〜1）。 */
    function drawArrivalPulse(p, color, alpha, arrived, radius) {
      if (arrived <= 0 || arrived >= 1) return;
      ctx.strokeStyle = rgb(color, (1 - arrived) * .9 * alpha); ctx.lineWidth = lerp(2.5, .5, arrived);
      ctx.beginPath(); ctx.arc(p[0], p[1], lerp(SPEC.arrival.ring, radius, outCubic(arrived)), 0, TAU); ctx.stroke();
    }
    function nameFont() { ctx.font = `400 ${SPEC.callout.nameSize}px "Zen Kaku Gothic New", "Noto Sans JP", sans-serif`; ctx.textBaseline = 'alphabetic'; }
    function dataFont() { ctx.font = `300 ${SPEC.callout.dataSize}px ${SPEC.hud.font}`; ctx.textBaseline = 'top'; }
    function drawHud(t, fade = 1) {
      const H = SPEC.hud, a = smooth(prog(t, H.start, .4)) * fade;
      if (a <= 0) return;
      const O = core.world.map.origin;
      const lat = O.lat + cam.ty / 110574, lon = O.lon + cam.tx / (Math.cos(O.lat * Math.PI / 180) * 111320);
      ctx.font = `300 14px ${H.font}`; ctx.textBaseline = 'alphabetic';
      ctx.fillStyle = rgb(hex(H.color), a);
      ctx.textAlign = 'right';
      ctx.fillText(scrambled(`${dms(lat, 'N', 'S')}   ${dms(lon, 'E', 'W')}`, t, H.start, H.scramble), SPEC.W - 64, 72);
      const heading = ((90 - cam.yaw * 180 / Math.PI) % 360 + 360) % 360;
      const altitude = cam.dist * cam.sp + cam.tz / SPEC.exaggerate;
      ctx.fillText(scrambled(`ALT ${String(Math.round(altitude)).padStart(4, '0')} m   PITCH ${(cam.pitch * 180 / Math.PI).toFixed(1).padStart(4, '0')}°   HDG ${heading.toFixed(1).padStart(5, '0')}°`, t, H.start + .2, H.scramble),
        SPEC.W - 64, SPEC.H - 64);
      ctx.textAlign = 'left';
      ctx.fillText('NEYAGAWA, OSAKA   ×' + SPEC.exaggerate.toFixed(1) + ' VERTICAL', 64, SPEC.H - 64);
      ctx.font = `300 11px ${H.font}`; ctx.fillStyle = rgb(hex(H.color), a * .7);
      ctx.fillText('© OpenStreetMap contributors · 国土地理院 · 線路を走る光はイメージで、実際の列車の位置ではありません', 64, SPEC.H - 40);
    }
    /* 照準: 画面の端から2本の細線が滑ってきて学校の上で交わり、枠が締まってから波が出る。
       flashAt を渡すと、その時刻から一瞬だけ照準の上に光が走る。 */
    function drawLock(t, flashAt = null) {
      const world = core.world;
      const L = SPEC.lock, gone = smooth(prog(t, L.out[0], L.out[1]));
      if (t < L.start || gone >= 1) return;
      const A = world.school, p = project(A.x, A.y, liftZ(A.z, 0)), x = p[0], y = p[1];
      const slide = outCubic(prog(t, L.start, L.slide));
      const lines = smooth(prog(t, L.start, .12)) * (1 - smooth(prog(t, L.lineOut[0], L.lineOut[1])));
      if (lines > 0) {
        const hy = lerp(0, y, slide), vx = lerp(SPEC.W, x, slide), gap = 34, at = world.map.school;
        ctx.strokeStyle = rgb(SPEC.ink, .42 * lines); ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(0, hy); ctx.lineTo(vx - gap, hy); ctx.moveTo(vx + gap, hy); ctx.lineTo(SPEC.W, hy);
        ctx.moveTo(vx, 0); ctx.lineTo(vx, hy - gap); ctx.moveTo(vx, hy + gap); ctx.lineTo(vx, SPEC.H); ctx.stroke();
        ctx.font = `300 13px ${SPEC.hud.font}`; ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
        ctx.fillStyle = rgb(hex(SPEC.hud.color), lines);
        ctx.fillText(`N ${(at.lat + (1 - slide) * .0312).toFixed(4)}°`, 64, hy - 10);
        ctx.fillText(`E ${(at.lon + (1 - slide) * .0447).toFixed(4)}°`, vx + 12, 132);
      }
      const snapAt = L.start + L.slide - .12, snap = outCubic(prog(t, snapAt, L.snap));
      if (snap <= 0) return;
      const half = lerp(L.size[0], L.size[1], snap) / 2, arm = lerp(30, 7, snap), a = smooth(prog(t, snapAt, .12)) * (1 - gone);
      ctx.strokeStyle = rgb(SPEC.ink, .9 * a); ctx.lineWidth = 1.2;
      ctx.beginPath();
      for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
        ctx.moveTo(x + sx * half, y + sy * (half - arm)); ctx.lineTo(x + sx * half, y + sy * half); ctx.lineTo(x + sx * (half - arm), y + sy * half);
      }
      ctx.stroke();
      const flash = flashAt == null ? 0 : prog(t, flashAt, .4);
      if (flash > 0 && flash < 1) {
        ctx.globalCompositeOperation = 'lighter';
        const halo = ctx.createRadialGradient(x, y, 0, x, y, 90);
        halo.addColorStop(0, rgb(SPEC.ink, .5 * (1 - flash))); halo.addColorStop(.3, rgb(SPEC.ink, .12 * (1 - flash))); halo.addColorStop(1, rgb(SPEC.ink, 0));
        ctx.fillStyle = halo; ctx.fillRect(x - 90, y - 90, 180, 180);
        ctx.globalCompositeOperation = 'source-over';
      }
    }

    return Object.assign(core, {
      near, HOT, HOT_MAX, hotLevel, BUCKETS, fogBucket, fogAlpha, offscreen, liftZ, project, projectAt, railProject,
      strokeHot, strokeBuckets, drawLines, drawBuildings, drawWaveRing, drawDots, streakPath, drawStreak,
      strokeRing, ringFont, ringLabelBack, drawLeader, drawArrivalPulse, nameFont, dataFont, drawHud, drawLock
    });
  }

  return {
    TAU, clamp01, lerp, prog, outCubic, outBack, inOutCubic, smooth, bezier, hex, rgb, mix, angleLerp,
    railPoint, scrambled, dms, aim, loadMap, loadFonts, showFailure, prepare, createRenderer
  };
})();
