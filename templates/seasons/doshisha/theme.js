// 同志社創立記念日（1875年11月29日）: 同志社の紫と白。見出しの空きに社旗（紫の地に白抜きの徽章）を立て、「同志社 創立○年」を添える。
// 地は布のように、ゆっくり大きく波打っている。旗もいつもはためいていて、ときどき風が強まって大きくなびく。
// ずっと見ている人への仕掛け: 数分に一度、日付の行がしばらく「1875年11月29日　同志社英学校 開校」に入れ替わる。
window.signageSeason.define('doshisha', ({ screen, back, front, motion, hidden }) => {
  const GUST_FIRST = 12, GUST_EVERY = [20, 40], GUST_SECONDS = 4.5;
  const SAY_FIRST = 120, SAY_EVERY = 240, SAY_SECONDS = 9;
  const between = ([a, b]) => a + Math.random() * (b - a);
  function random(seed) {
    let s = seed >>> 0;
    return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
  }

  // 地: 紫を沈めた暗色に、綾織りのごく細い斜めの筋。旗のあたりだけ紫がにじむ
  const ground = document.createElement('canvas');
  ground.className = 'ds-ground';
  back.append(ground);
  // シルクの布地: 縦にそろったひだの高さを関数で決め、その傾きに光を当てて照り（つや）を計算する。
  // 向きのばらばらな波を重ねると水面のように見えて布に見えなかったので、ひだは一方向にそろえ、長さ方向で太さを変え、谷を鋭くしている。
  // 画面の1/4の解像度で描いて引き伸ばす（シルクは表面が滑らかなので粗く描いても見た目が変わらず、負荷が小さい）。
  // WebGL が使えない端末では、下の静止した地だけを出す
  const silk = document.createElement('canvas');
  silk.className = 'ds-silk';
  const gl = silk.getContext('webgl', { antialias: false, premultipliedAlpha: false });
  let sheen = null, silk_t = 0;
  if (gl) {
    const compile = (type, source) => { const sh = gl.createShader(type); gl.shaderSource(sh, source); gl.compileShader(sh); return sh; };
    const program = gl.createProgram();
    gl.attachShader(program, compile(gl.VERTEX_SHADER, 'attribute vec2 p;void main(){gl_Position=vec4(p,0.,1.);}'));
    gl.attachShader(program, compile(gl.FRAGMENT_SHADER, `precision mediump float;
uniform vec2 res;uniform float t;
// ひだ: ほぼ縦にそろった山と谷。ひだごとに長さ方向で太さが変わり、ゆるく曲がる。波は竿側から先へゆっくり流れる
float h(vec2 q){
  float u=q.x+.28*q.y+.22*sin(q.y*.55+t*.07)+.12*sin(q.y*1.3-t*.11);
  float s=0.;
  s+=.55*(.55+.45*sin(q.y*.42+t*.09))*sin(u*1.5-t*.26);
  s+=.30*(.5+.5*sin(q.y*.71+1.3-t*.13))*sin(u*2.6+1.1-t*.34);
  s+=.16*(.5+.5*sin(q.y*1.1+2.7+t*.17))*sin(u*4.3+2.2-t*.45);
  // 谷を細く鋭く、山を丸く（布が寄って折れる形）
  return s-.25*abs(sin(u*1.5-t*.26+.4));
}
void main(){
  vec2 uv=gl_FragCoord.xy/res;
  vec2 q=vec2(uv.x*res.x/res.y,uv.y)*4.0;
  float e=.008,c=h(q);
  vec2 g=vec2(h(q+vec2(e,0.))-c,h(q+vec2(0.,e))-c)/e;
  vec3 n=normalize(vec3(-g*.9,1.));
  vec3 l=normalize(vec3(-.55,.55,.62)),hv=normalize(l+vec3(0.,0.,1.));
  float d=clamp(dot(n,l)*.5+.5,0.,1.),sp=max(dot(n,hv),0.);
  vec3 base=mix(vec3(.035,0.,.05),vec3(.34,.05,.43),d*d);
  vec3 col=base+vec3(.85,.62,1.)*(pow(sp,9.)*.14+pow(sp,52.)*.70)+vec3(1.,.92,1.)*pow(sp,200.)*.30;
  gl_FragColor=vec4(col*.82,1.);
}`));
    gl.linkProgram(program);
    if (gl.getProgramParameter(program, gl.LINK_STATUS)) {
      gl.useProgram(program);
      gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
      const at = gl.getAttribLocation(program, 'p');
      gl.enableVertexAttribArray(at); gl.vertexAttribPointer(at, 2, gl.FLOAT, false, 0, 0);
      const res = gl.getUniformLocation(program, 'res'), time = gl.getUniformLocation(program, 't');
      sheen = t => { gl.viewport(0, 0, silk.width, silk.height); gl.uniform2f(res, silk.width, silk.height); gl.uniform1f(time, t); gl.drawArrays(gl.TRIANGLES, 0, 3); };
    }
  }
  if (sheen) back.append(silk);
  // 織り目: ごく細い斜めの筋を、照りの上に薄く重ねる
  const weave = document.createElement('div');
  weave.className = 'ds-weave';
  back.append(weave);
  function paint() {
    const w = screen.clientWidth, h = screen.clientHeight;
    ground.width = w; ground.height = h;
    silk.width = Math.ceil(w / 4); silk.height = Math.ceil(h / 4);
    if (sheen) sheen(silk_t);
    const c = ground.getContext('2d'), r = random(1875);
    c.fillStyle = '#120B16'; c.fillRect(0, 0, w, h);
    c.lineWidth = 1;
    for (let x = -h; x < w; x += 4) {
      c.strokeStyle = `rgba(200,170,230,${.012 + r() * .018})`;
      c.beginPath(); c.moveTo(x, 0); c.lineTo(x + h, h); c.stroke();
    }
    const glow = c.createRadialGradient(w * .3, h * .02, 0, w * .3, h * .02, h * .8);
    glow.addColorStop(0, 'rgba(120,40,160,.20)'); glow.addColorStop(1, 'rgba(120,40,160,0)');
    c.fillStyle = glow; c.fillRect(0, 0, w, h);
    const shade = c.createRadialGradient(w / 2, h / 2, h * .45, w / 2, h / 2, w * .75);
    shade.addColorStop(0, 'rgba(0,0,0,0)'); shade.addColorStop(1, 'rgba(0,0,0,.5)');
    c.fillStyle = shade; c.fillRect(0, 0, w, h);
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
      fc.fillStyle = light > 0 ? `rgba(240,215,255,${(light * .34).toFixed(3)})` : `rgba(0,0,0,${(-light * .3).toFixed(3)})`;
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
    if (sheen) { silk_t += dt; sheen(silk_t); }
    const on = s >= SAY_FIRST && (s - SAY_FIRST) % SAY_EVERY < SAY_SECONDS;
    if (on !== saying) { saying = on; says[0].classList.toggle('is-on', !on); says[1].classList.toggle('is-on', on); }
  }
  if (motion) frame = requestAnimationFrame(tick);

  return () => { cancelAnimationFrame(frame); clearInterval(timer); clearTimeout(ready); observer.disconnect(); };
});
