// クリスマス: 赤いニットのセーター。画面の地を編み目で描き、上下の縁に雪の結晶ともみの木の編み込み、
// 上の縁の真ん中に MERRY CHRISTMAS を編み込む。カード（フェルトとステッチ）と運行情報のリースは theme.css。
// 編み目は一度描くだけで動かさない。
window.signageSeason.define('christmas-knit', ({ screen, back }) => {
  const W = 9, H = 8;
  const RED = ['#7B1C24', '#932631', '#5C1219'], GREEN = ['#1F4A33', '#2C6145', '#123224'], CREAM = ['#F1E3CA', '#FFF6E6', '#C9B79A'];
  const GLYPHS = {
    M: ['10001', '11011', '10101', '10001', '10001'], E: ['1111', '1000', '1110', '1000', '1111'],
    R: ['1110', '1001', '1110', '1010', '1001'], Y: ['10001', '01010', '00100', '00100', '00100'],
    C: ['0111', '1000', '1000', '1000', '0111'], H: ['1001', '1001', '1111', '1001', '1001'],
    I: ['111', '010', '010', '010', '111'], S: ['0111', '1000', '0110', '0001', '1110'],
    T: ['11111', '00100', '00100', '00100', '00100'], A: ['0110', '1001', '1111', '1001', '1001'], ' ': ['00', '00', '00', '00', '00']
  };
  const FLAKE = ['10101', '01110', '11011', '01110', '10101'], TREE = ['00100', '01110', '11111', '00100', '00100'];

  const canvas = document.createElement('canvas');
  canvas.className = 'xmas-knit';
  back.append(canvas);

  // 色の表（行 × 列）。既定は赤、上の縁と下の縁だけ緑の地に生成りの模様
  function chart(cols, rows) {
    const grid = Array.from({ length: rows }, () => Array(cols).fill(RED));
    const paint = (row, col, pattern, color) => pattern.forEach((line, y) => [...line].forEach((bit, x) => {
      if (bit === '1' && grid[row + y] && col + x >= 0 && col + x < cols) grid[row + y][col + x] = color;
    }));
    const band = (top, height) => { for (let y = top; y < top + height; y++) grid[y].fill(GREEN); };
    const edge = row => grid[row].forEach((_, x) => { if (x % 2 === 0) grid[row][x] = CREAM; });
    // 上の縁: 生成りの点の列・模様5段・点の列
    band(0, 7); edge(0); edge(6);
    const text = [...'MERRY CHRISTMAS'], width = text.reduce((sum, ch) => sum + GLYPHS[ch][0].length + 1, -1);
    const start = Math.round((cols - width) / 2);
    let x = start;
    for (const ch of text) { paint(1, x, GLYPHS[ch], CREAM); x += GLYPHS[ch][0].length + 1; }
    for (let col = 2, i = 0; col < cols; col += 8, i++) {
      if (col + 5 > start - 4 && col < start + width + 4) continue;
      paint(1, col, i % 2 ? TREE : FLAKE, i % 2 ? CREAM : CREAM);
      if (i % 2) grid[3][col + 2] = RED;
    }
    // 下の縁: 点の列・小さな菱形の列・点の列
    const bottom = rows - 5;
    band(bottom, 5); edge(bottom); edge(rows - 1);
    for (let col = 1; col < cols; col += 6) paint(bottom + 1, col, ['010', '101', '010'], col % 12 === 1 ? CREAM : RED);
    return grid;
  }

  function stitch(c, x, y, tone) {
    // 1目はV字の2本の足。左右の足を少し傾けた楕円で描き、上を明るく下を暗くする
    for (const side of [-1, 1]) {
      const cx = x + W / 2 + side * W * .21, cy = y + H * .55;
      const g = c.createLinearGradient(cx, cy - H * .6, cx, cy + H * .6);
      g.addColorStop(0, tone[1]); g.addColorStop(.55, tone[0]); g.addColorStop(1, tone[2]);
      c.fillStyle = g;
      c.beginPath(); c.ellipse(cx, cy, W * .24, H * .66, side * .5, 0, 6.2832); c.fill();
    }
  }

  function knit() {
    const w = screen.clientWidth, h = screen.clientHeight;
    canvas.width = w; canvas.height = h;
    const c = canvas.getContext('2d');
    c.fillStyle = '#4A0E14'; c.fillRect(0, 0, w, h);
    const cols = Math.ceil(w / W), rows = Math.ceil(h / H), grid = chart(cols, rows);
    for (let row = 0; row < rows; row++) for (let col = 0; col < cols; col++) stitch(c, col * W, row * H - 1, grid[row][col]);
  }

  const observer = new ResizeObserver(knit);
  observer.observe(screen);
  knit();
  return () => observer.disconnect();
});
