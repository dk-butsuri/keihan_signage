/* 番組ページ（docs/program-plan.md 7章）。
   「その時刻に何が出るか」は評価せず、/api/program/at に聞く。ここで計算するのは描く位置と、操作の結果（ブロックの作成・削り）だけ */
(() => {
'use strict';
const $ = id => document.getElementById(id);
const HOUR_PX = 26, DAY_COUNT = 7, SNAP = 5, DAY_NAMES = '月火水木金土日';
const UNDO_LIMIT = 50, SAVE_DELAY = 800, HOVER_DELAY = 150;
const FIXED_COLORS = { transit: '#3E7CC4', clock: '#6B6B72' };
const OTHER_COLORS = ['#3DBE6E', '#C98A2E', '#9B6BD6', '#D0566C'];
const DECOR_COLORS = ['#3DBE6E', '#FFB020', '#FF5B2E', '#9B6BD6', '#D0566C', '#C98A2E', '#3E7CC4'];
const MONTH_STARTS = [0, 31, 59, 90, 120, 151, 181, 212, 243, 273, 304, 334];
const MONTH_LENGTHS = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

let token = localStorage.getItem('admin_token') || '';
const S = {
  published: null, draft: null, screens: {}, decorations: [],
  tab: 'usual', selected: null, undo: [], hover: null,
  saveTimer: null, saving: null, savePending: false, saveError: '',
};

function h(tag, attrs, ...children) {
  const el = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs || {})) {
    if (value == null) continue;
    if (key.startsWith('aria-')) { el.setAttribute(key, String(value)); continue; }
    if (value === false) continue;
    if (key === 'class') el.className = value;
    else if (key === 'style') el.style.cssText = value;
    else if (key.startsWith('on')) el.addEventListener(key.slice(2), value);
    else el.setAttribute(key, value === true ? '' : value);
  }
  for (const child of children.flat()) if (child != null && child !== false) el.append(child);
  return el;
}
const clone = value => JSON.parse(JSON.stringify(value));
function canon(value) {
  if (Array.isArray(value)) return '[' + value.map(canon).join(',') + ']';
  if (value && typeof value === 'object') return '{' + Object.keys(value).sort().map(k => JSON.stringify(k) + ':' + canon(value[k])).join(',') + '}';
  return JSON.stringify(value);
}
const pad = n => String(n).padStart(2, '0');
const fmt = minutes => `${pad(Math.floor(minutes / 60))}:${pad(minutes % 60)}`;
const parse = text => Number(text.slice(0, 2)) * 60 + Number(text.slice(3));
const snap = minutes => Math.round(minutes / SNAP) * SNAP;
const clamp = (value, low, high) => Math.min(high, Math.max(low, value));

/* 画面の色・サムネイル */
function screenIds() {
  const ids = Object.entries(S.screens).filter(([, m]) => m.selectable && !m.item).map(([id]) => id);
  const rank = id => (id === 'transit' ? 0 : id === 'clock' ? 1 : 2);
  return ids.sort((a, b) => rank(a) - rank(b) || (a < b ? -1 : 1));
}
function colorOf(id) {
  if (FIXED_COLORS[id]) return FIXED_COLORS[id];
  const others = Object.keys(S.screens).filter(k => !FIXED_COLORS[k]).sort();
  return OTHER_COLORS[Math.max(0, others.indexOf(id)) % OTHER_COLORS.length];
}
function inkOn(color) {
  const n = parseInt(color.slice(1), 16), r = n >> 16, g = (n >> 8) & 255, b = n & 255;
  return (r * 299 + g * 587 + b * 114) / 1000 > 140 ? '#0B0B0C' : '#F1F1EE';
}
const labelOf = id => S.screens[id]?.label || id;
function thumbOf(id) {
  const thumb = S.screens[id]?.thumb;
  return thumb ? `/transit/screens/${id}/${thumb}` : '';
}
const bgImage = url => (url ? `background-image:url(${url})` : '');
const showNames = show => show.map(e => labelOf(e.screen)).join(' ⇄ ');

/* 通信 */
async function api(method, url, body) {
  const headers = { Authorization: `Bearer ${token}` };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const res = await fetch(url, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  if (res.status === 401) { showLocked(); throw new Error('ログインし直してください'); }
  if (!res.ok) {
    let detail = res.status;
    try { detail = (await res.json()).detail || detail; } catch { /* 本文が JSON でない */ }
    throw new Error(typeof detail === 'string' ? detail : JSON.stringify(detail));
  }
  return res.json();
}

/* 下書きの編集（元に戻す・保存） */
function table() {
  if (S.tab !== 'usual') {
    const period = S.draft.periods.find(p => p.id === S.tab);
    if (period) return period;
    S.tab = 'usual';
  }
  return S.draft.usual;
}
const blocks = () => table().blocks;
const isDirty = () => canon(S.draft) !== canon(S.published);

function commit(change) {
  S.undo.push(clone(S.draft));
  if (S.undo.length > UNDO_LIMIT) S.undo.shift();
  change(S.draft);
  afterChange();
}
function afterChange() {
  if (S.selected && !blocks().some(b => b.id === S.selected)) S.selected = null;
  renderAll();
  scheduleSave();
}
function undo() {
  if (!S.undo.length) return;
  S.draft = S.undo.pop();
  afterChange();
}

function scheduleSave() {
  clearTimeout(S.saveTimer);
  S.savePending = true;
  S.saveTimer = setTimeout(flushSave, SAVE_DELAY);
}
async function flushSave() {
  clearTimeout(S.saveTimer);
  if (S.saving) { await S.saving; }
  if (!S.savePending) return;
  S.savePending = false;
  const sent = clone(S.draft);
  S.saving = (async () => {
    try {
      await api('PUT', '/api/program/draft', sent);
      S.saveError = '';
    } catch (error) {
      S.saveError = `下書きを保存できません: ${error.message}`;
    }
  })();
  await S.saving;
  S.saving = null;
  renderBar();
  if (S.savePending) await flushSave();
}

// 下書きの保存が済むまで待つ（サーバーの下書きに聞くので、0.8秒の待ちを飛ばさずに済ませる）
async function settle() {
  for (let i = 0; i < 40 && (S.savePending || S.saving); i++) await new Promise(r => setTimeout(r, 100));
}

/* 上の帯 */
function diffCount() {
  const a = S.published, b = S.draft;
  let count = 0;
  const byId = list => Object.fromEntries(list.map(x => [x.id, x]));
  const compareBlocks = (x, y) => {
    const xs = byId(x), ys = byId(y);
    for (const id of new Set([...Object.keys(xs), ...Object.keys(ys)])) if (canon(xs[id]) !== canon(ys[id])) count++;
  };
  compareBlocks(a.usual.blocks, b.usual.blocks);
  if (canon(a.usual.background) !== canon(b.usual.background)) count++;
  const pa = byId(a.periods), pb = byId(b.periods);
  for (const id of new Set([...Object.keys(pa), ...Object.keys(pb)])) {
    if (!pa[id] || !pb[id]) { count++; continue; }
    if (pa[id].name !== pb[id].name || pa[id].from !== pb[id].from || pa[id].to !== pb[id].to) count++;
    compareBlocks(pa[id].blocks, pb[id].blocks);
  }
  const da = byId(a.decorations.items), db = byId(b.decorations.items);
  for (const id of new Set([...Object.keys(da), ...Object.keys(db)])) if (canon(da[id]) !== canon(db[id])) count++;
  if (a.decorations.override !== b.decorations.override) count++;
  return count;
}
function renderBar() {
  const dirty = isDirty();
  const chip = $('chip');
  chip.textContent = dirty ? '未公開の変更あり' : '公開と同じ';
  chip.classList.toggle('dirty', dirty);
  const msg = $('msg');
  msg.textContent = S.saveError || (S.savePending || S.saving ? '保存中…' : '');
  msg.className = 'msg' + (S.saveError ? ' err' : ' ok');
  $('undo').disabled = !S.undo.length;
  $('discard').disabled = !dirty;
  $('publish').disabled = !dirty;
}

/* 窓 */
function dialog(build) {
  return new Promise(resolve => {
    const dlg = h('dialog');
    const close = value => { dlg.close(); dlg.remove(); resolve(value); };
    build(dlg, close);
    dlg.addEventListener('cancel', () => { dlg.remove(); resolve(null); });
    document.body.append(dlg);
    dlg.showModal();
  });
}
const confirmDialog = (title, lines, okText, danger) => dialog((dlg, close) => {
  dlg.append(h('h3', {}, title), ...lines.map(line => h('p', { class: 'note', style: 'color:var(--sub);font-size:14px' }, line)),
    h('div', { class: 'btns' },
      h('button', { class: 'btn', type: 'button', onclick: () => close(false) }, 'やめる'),
      h('button', { class: 'btn ' + (danger ? 'danger' : 'primary'), type: 'button', 'data-ok': true, onclick: () => close(true) }, okText)));
});

let menuEl = null;
function closeMenu() { menuEl?.remove(); menuEl = null; }
function openMenu(x, y, items) {
  closeMenu();
  menuEl = h('div', { class: 'menu', role: 'menu' }, items.map(item =>
    h('button', { type: 'button', role: 'menuitem', 'data-id': item.id || false, onclick: () => { closeMenu(); item.run(); } },
      item.thumb != null ? h('span', { class: 't', style: bgImage(item.thumb) + ';border-bottom:3px solid ' + item.color }) : null, item.label)));
  document.body.append(menuEl);
  const box = menuEl.getBoundingClientRect();
  menuEl.style.left = clamp(x, 4, innerWidth - box.width - 4) + 'px';
  menuEl.style.top = clamp(y, 4, innerHeight - box.height - 4) + 'px';
  setTimeout(() => document.addEventListener('pointerdown', outside, true));
  function outside(event) {
    if (menuEl && !menuEl.contains(event.target)) { closeMenu(); }
    document.removeEventListener('pointerdown', outside, true);
  }
}
const screenItems = pick => screenIds().map(id => ({ id, label: labelOf(id), thumb: thumbOf(id), color: colorOf(id), run: () => pick(id) }));

/* 日付 */
const fmtDate = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const parseDate = text => new Date(Number(text.slice(0, 4)), Number(text.slice(5, 7)) - 1, Number(text.slice(8, 10)));
const isFull = text => text.length === 10;
// 期間の実体（今年を基準に、今日を含むか、これから来る次の1回）
function periodSpan(period) {
  const today = new Date(); today.setHours(0, 0, 0, 0);
  if (isFull(period.from)) return [parseDate(period.from), parseDate(period.to)];
  const spans = [];
  for (const year of [today.getFullYear() - 1, today.getFullYear(), today.getFullYear() + 1]) {
    const start = new Date(year, Number(period.from.slice(0, 2)) - 1, Number(period.from.slice(3)));
    const wrap = period.from > period.to;
    const end = new Date(wrap ? year + 1 : year, Number(period.to.slice(0, 2)) - 1, Number(period.to.slice(3)));
    spans.push([start, end]);
  }
  return spans.find(([, end]) => end >= today) || spans[spans.length - 1];
}
function todayInPeriod(period) {
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const [start, end] = periodSpan(period);
  return start <= today && today <= end;
}
// 表の列（曜日 1〜7）に対応する、プレビューで評価する日付。無ければ null
function dateForDay(day) {
  const today = new Date(); today.setHours(0, 0, 0, 0);
  let from = today, to = null;
  if (S.tab !== 'usual') {
    const [start, end] = periodSpan(S.draft.periods.find(p => p.id === S.tab));
    from = today >= start && today <= end ? today : start; to = end;
  }
  for (let i = 0; i < 7; i++) {
    const d = new Date(from); d.setDate(d.getDate() + i);
    if (to && d > to) return null;
    if ((d.getDay() + 6) % 7 + 1 === day) return d;
  }
  return null;
}
const dateLabel = d => `${d.getMonth() + 1}/${d.getDate()}（${DAY_NAMES[(d.getDay() + 6) % 7]}）`;
const monthDay = text => `${Number(text.slice(-5, -3))}/${Number(text.slice(-2))}`;

/* タブ */
function periodTabLabel(p) {
  return `${p.name} ${isFull(p.from) ? '' : '毎年 '}${monthDay(p.from)}〜${monthDay(p.to)}`;
}
function sortedPeriods() {
  const year = new Date().getFullYear();
  const key = p => (isFull(p.from) ? p.from : `${year}-${p.from}`);
  return [...S.draft.periods].sort((a, b) => (key(a) < key(b) ? -1 : key(a) > key(b) ? 1 : 0));
}
function renderTabs() {
  const box = $('tabs');
  box.replaceChildren();
  const tab = (id, text, extra) => h('div', { class: 'tab', role: 'tab', tabindex: 0, 'aria-selected': S.tab === id, 'data-tab': id,
    onclick: () => selectTab(id), onkeydown: e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); selectTab(id); } } }, text, extra);
  box.append(tab('usual', 'いつもの1週間'));
  for (const p of sortedPeriods()) {
    const more = S.tab === p.id ? h('span', { class: 'more', role: 'button', 'aria-label': '期間の操作', title: '期間の操作', 'data-more': true,
      onclick: e => { e.stopPropagation(); const r = e.currentTarget.getBoundingClientRect(); openMenu(r.left, r.bottom + 4, [
        { id: 'edit', label: '名前と期間を変える', run: () => editPeriod(p.id) },
        { id: 'remove', label: 'この期間を消す', run: () => removePeriod(p.id) }]); } }, '…') : null;
    box.append(tab(p.id, periodTabLabel(p), more));
  }
  box.append(h('button', { class: 'btn small', type: 'button', id: 'add-period', 'aria-label': '期間を足す', onclick: () => editPeriod(null) }, '＋'));
}
function selectTab(id) {
  if (S.tab === id) return;
  S.tab = id; S.selected = null; S.hover = null;
  renderAll();
}
const newId = (prefix, digits) => {
  const used = new Set([...S.draft.usual.blocks.map(b => b.id), ...S.draft.periods.flatMap(p => [p.id, ...p.blocks.map(b => b.id)])]);
  let id;
  do { id = prefix + [...crypto.getRandomValues(new Uint8Array(digits / 2))].map(n => pad(n.toString(16))).join(''); } while (used.has(id));
  return id;
};
async function editPeriod(id) {
  const current = id ? S.draft.periods.find(p => p.id === id) : null;
  const year = new Date().getFullYear();
  const start = current ? (isFull(current.from) ? current.from : `${year}-${current.from}`) : fmtDate(new Date());
  const end = current ? (isFull(current.to) ? current.to : `${year}-${current.to}`) : fmtDate(new Date());
  const result = await dialog((dlg, close) => {
    const name = h('input', { type: 'text', id: 'p-name', maxlength: 20, value: current?.name || '', 'aria-label': '名前' });
    const from = h('input', { type: 'date', id: 'p-from', value: start, 'aria-label': '開始日' });
    const to = h('input', { type: 'date', id: 'p-to', value: end, 'aria-label': '終了日' });
    const yearly = h('input', { type: 'checkbox', id: 'p-yearly', checked: current ? !isFull(current.from) : false });
    const error = h('div', { class: 'errtext', role: 'alert' });
    const submit = () => {
      const text = name.value.trim();
      if (!text || text.length > 20) { error.textContent = '名前は1〜20文字にしてください'; return; }
      if (!from.value || !to.value) { error.textContent = '開始日と終了日を入れてください'; return; }
      if (!yearly.checked && from.value > to.value) { error.textContent = '終了日は開始日以降にしてください'; return; }
      close(yearly.checked ? { name: text, from: from.value.slice(5), to: to.value.slice(5) } : { name: text, from: from.value, to: to.value });
    };
    dlg.append(h('h3', {}, current ? '名前と期間を変える' : '期間を作る'),
      h('div', { class: 'row' }, h('label', { for: 'p-name' }, '名前'), name),
      h('div', { class: 'row' }, h('label', { for: 'p-from' }, '開始日'), from),
      h('div', { class: 'row' }, h('label', { for: 'p-to' }, '終了日'), to),
      h('div', { class: 'row' }, h('label', { for: 'p-yearly' }, '毎年'), yearly, h('span', { class: 'note', style: 'margin:0' }, '毎年くりかえす')),
      error,
      h('div', { class: 'btns' },
        h('button', { class: 'btn', type: 'button', onclick: () => close(null) }, 'やめる'),
        h('button', { class: 'btn primary', type: 'button', id: 'p-ok', onclick: submit }, current ? '変える' : '作る')));
    name.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); submit(); } });
    setTimeout(() => name.focus());
  });
  if (!result) return;
  if (current) {
    commit(d => Object.assign(d.periods.find(p => p.id === id), result));
  } else {
    const period = { id: newId('p-', 6), ...result, blocks: [] };
    commit(d => d.periods.push(period));
    selectTab(period.id);
  }
}
async function removePeriod(id) {
  const period = S.draft.periods.find(p => p.id === id);
  const ok = await confirmDialog('この期間を消しますか', [`「${period.name}」のブロックもすべて消えます（「元に戻す」で戻せます）`], '消す', true);
  if (!ok) return;
  S.tab = 'usual';
  commit(d => { d.periods = d.periods.filter(p => p.id !== id); });
}

/* ブロックの操作（重なりは別のブロックの重なった部分を削る） */
function place(list, nb) {
  const at = list.findIndex(b => b.id === nb.id);
  if (at >= 0) list.splice(at, 1);
  for (const o of [...list]) {
    if (o.day !== nb.day || o.to <= nb.from || o.from >= nb.to) continue;
    if (o.from < nb.from && o.to > nb.to) {
      list.push({ ...clone(o), id: newIdIn(list), from: nb.to });
      o.to = nb.from;
    } else if (o.from < nb.from) o.to = nb.from;
    else if (o.to > nb.to) o.from = nb.to;
    else list.splice(list.indexOf(o), 1);
  }
  list.push(nb);
}
function newIdIn(list) {
  const taken = new Set(list.map(b => b.id));
  let id;
  do { id = newId('b-', 6); } while (taken.has(id));
  return id;
}
// ブロックは分で持ち、保存のときに文字へ直す
function fromWire(b) { return { ...b, from: parse(b.from), to: parse(b.to) }; }
function toWire(b) { return { ...b, from: fmt(b.from), to: fmt(b.to) }; }
function withMinutes(list, fn) {
  const work = list.map(fromWire);
  fn(work);
  list.splice(0, list.length, ...work.map(toWire));
}
function placeWire(list, nb) { withMinutes(list, work => place(work, nb)); }
const newBlock = (day, from, to, show) => ({ id: newId('b-', 6), day, from, to, show });
function appendScreen(show, id) {
  if (show.length >= 6) return show;
  const next = clone(show);
  if (next.length === 1) next[0].seconds = 18;
  next.push({ screen: id, seconds: 7 });
  return next;
}

/* 週の表 */
const yOf = minutes => minutes / 60 * HOUR_PX;
function bandsFor(show) {
  const total = show.reduce((sum, e) => sum + (e.seconds || 1), 0);
  return h('div', { class: 'bands' }, show.map(e => h('div', { style: `flex:${(e.seconds || 1) / total} 1 0;background:${colorOf(e.screen)}` })));
}
function inkFor(show) { return show.length === 1 ? inkOn(colorOf(show[0].screen)) : '#F1F1EE'; }
function blockTitle(b) { return `${b.from}〜${b.to} ${showNames(b.show)}`; }

function renderGrid() {
  const cols = $('cols'), heads = $('heads'), hours = $('hours');
  const tbl = table();
  const isPeriod = S.tab !== 'usual';
  const today = (new Date().getDay() + 6) % 7 + 1;
  heads.replaceChildren(...[...DAY_NAMES].map((n, i) => h('span', { class: i + 1 === today ? 'today' : '' }, n)));
  hours.replaceChildren(...[0, 3, 6, 9, 12, 15, 18, 21, 24].map(hr => h('span', { style: `top:${hr * HOUR_PX}px` }, String(hr))));
  cols.replaceChildren();
  const bgShow = S.draft.usual.background;
  const bgColor = colorOf(bgShow[0].screen);
  for (let day = 1; day <= DAY_COUNT; day++) {
    const col = h('div', { class: 'col', 'data-day': day });
    if (isPeriod) {
      const under = h('div', { class: 'under' }, h('div', { class: 'ubg', style: `top:0;bottom:0;background:${bgColor};opacity:.3` }));
      for (const b of S.draft.usual.blocks.filter(x => x.day === day)) {
        under.append(h('div', { class: 'ublk', style: `top:${yOf(parse(b.from))}px;height:${yOf(parse(b.to)) - yOf(parse(b.from))}px;background:${colorOf(b.show[0].screen)}` }));
      }
      col.append(under);
    } else {
      col.append(h('div', { style: `position:absolute;inset:0;background:${bgColor};opacity:.3;pointer-events:none` }));
      let cursor = 0;
      const gaps = [];
      for (const b of tbl.blocks.filter(x => x.day === day).sort((x, y) => (x.from < y.from ? -1 : 1))) {
        gaps.push([cursor, parse(b.from)]);
        cursor = parse(b.to);
      }
      gaps.push([cursor, 1440]);
      for (const [lo, hi] of gaps) {
        if (yOf(hi) - yOf(lo) >= 36) col.append(h('div', { class: 'bglbl', style: `top:${yOf(lo)}px` }, showNames(bgShow)));
      }
    }
    cols.append(col);
  }
  const lines = h('div', { class: 'lines' });
  for (let hr = 1; hr < 24; hr++) lines.append(h('i', { class: hr % 6 === 0 ? 'six' : '', style: `top:${hr * HOUR_PX}px` }));
  cols.append(lines);
  for (const b of tbl.blocks) cols.children[b.day - 1].append(blockEl(b, isPeriod));
  if (!isPeriod || todayInPeriod(tbl)) {
    const now = new Date();
    cols.children[today - 1].append(h('div', { class: 'nowline', style: `top:${yOf(now.getHours() * 60 + now.getMinutes())}px` }));
  }
  renderLegend();
}
function blockEl(b, isPeriod) {
  const from = parse(b.from), to = parse(b.to);
  const height = yOf(to) - yOf(from);
  const el = h('div', { class: 'blk' + (isPeriod ? ' period' : '') + (S.selected === b.id ? ' sel' : ''), tabindex: 0, 'data-id': b.id, 'data-day': b.day,
    'data-from': b.from, 'data-to': b.to, title: blockTitle(b), style: `top:${yOf(from)}px;height:${height}px;color:${inkFor(b.show)}`,
    onkeydown: e => { if (e.key === 'Enter') { S.selected = b.id; renderAll(); } } }, bandsFor(b.show));
  if (height >= 36) el.append(h('div', { class: 'lbl' }, showNames(b.show)));
  el.addEventListener('pointermove', e => {
    if (drag) return;
    el.style.cursor = edgeZone(el, e.clientY) ? 'ns-resize' : 'grab';
  });
  return el;
}
function edgeZone(el, clientY) {
  const r = el.getBoundingClientRect();
  const edge = Math.min(8, r.height / 3);
  return clientY - r.top < edge ? 'start' : r.bottom - clientY < edge ? 'end' : null;
}
function renderLegend() {
  const box = $('legend');
  box.replaceChildren();
  if (S.tab === 'usual') {
    const bg = S.draft.usual.background;
    const first = bg[0].screen;
    box.append(h('span', {}, '塗っていない時間：'),
      h('button', { class: 'bgpick', type: 'button', id: 'bgpick', onclick: e => {
        const r = e.currentTarget.getBoundingClientRect();
        openMenu(r.left, r.bottom + 4, screenItems(id => commit(d => { d.usual.background = [{ screen: id }]; })));
      } }, h('span', { class: 't', style: 'width:64px;aspect-ratio:16/9;display:block;border-radius:3px;background-size:cover;background-position:center;' + bgImage(thumbOf(first)) }),
      showNames(bg), ' ▾'));
  } else {
    box.append(h('span', {}, h('span', { class: 'sw', style: 'background:#6B6B72;opacity:.35' }), 'いつもの1週間（透けて見える）'),
      h('span', {}, h('span', { class: 'sw', style: 'background:#6B6B72;border:2px solid var(--tx)' }), 'この期間だけ'));
  }
}

/* ポインタの操作（週の表） */
let drag = null;
const colsRect = () => $('cols').getBoundingClientRect();
function dayAt(x) {
  const r = colsRect();
  return clamp(Math.floor((x - r.left) / (r.width / DAY_COUNT)), 0, DAY_COUNT - 1) + 1;
}
const minuteAtRaw = y => clamp((y - colsRect().top) / HOUR_PX * 60, 0, 1440);
const minuteAt = y => snap(minuteAtRaw(y));
function blockAt(day, minute) {
  return blocks().find(b => b.day === day && parse(b.from) <= minute && minute < parse(b.to));
}
function tip(text, anchorTop, anchorLeft, anchorRight) {
  let el = $('cols').querySelector('.dragtip');
  if (!el) { el = h('div', { class: 'dragtip' }); $('cols').append(el); }
  el.textContent = text;
  const width = el.offsetWidth, total = $('cols').clientWidth;
  const left = anchorRight + 6 + width <= total ? anchorRight + 6 : Math.max(0, anchorLeft - width - 6);
  el.style.left = left + 'px';
  el.style.top = clamp(anchorTop, 0, 624 - 24) + 'px';
}
function clearOverlays() {
  for (const el of $('cols').querySelectorAll('.dragtip,.range,.ghostblk,.dropover')) el.remove();
  for (const el of $('cols').querySelectorAll('.moving')) el.classList.remove('moving');
}
const dayWidth = () => colsRect().width / DAY_COUNT;

$('cols').addEventListener('pointerdown', event => {
  if (event.button !== 0 || drag) return;
  closeMenu();
  const target = event.target.closest('.blk');
  if (target) {
    const b = blocks().find(x => x.id === target.dataset.id);
    const zone = edgeZone(target, event.clientY);
    drag = { kind: zone ? 'resize-' + zone : 'move', block: b, x0: event.clientX, y0: event.clientY, moved: false,
      grab: minuteAtRaw(event.clientY) - parse(b.from), len: parse(b.to) - parse(b.from), pointer: event.pointerId };
  } else {
    drag = { kind: 'range', x0: event.clientX, y0: event.clientY, day0: dayAt(event.clientX), m0: minuteAt(event.clientY), moved: false, pointer: event.pointerId };
  }
  event.preventDefault();
});

document.addEventListener('pointermove', event => {
  if (!drag) return;
  if (drag.palette) return paletteMove(event);
  if (drag.film) return;
  if (!drag.moved && Math.hypot(event.clientX - drag.x0, event.clientY - drag.y0) < 4) return;
  drag.moved = true;
  clearOverlays();
  const cols = $('cols');
  if (drag.kind === 'range') {
    const m1 = minuteAt(event.clientY), d1 = dayAt(event.clientX);
    const lo = Math.min(drag.m0, m1), hi = Math.max(drag.m0, m1, lo + SNAP);
    const dl = Math.min(drag.day0, d1), dh = Math.max(drag.day0, d1);
    drag.result = { days: [dl, dh], from: lo, to: Math.min(1440, hi) };
    for (let d = dl; d <= dh; d++) cols.append(h('div', { class: 'range', style: `left:${(d - 1) * dayWidth()}px;width:${dayWidth()}px;top:${yOf(lo)}px;height:${yOf(drag.result.to) - yOf(lo)}px` }));
    const label = `${dl === dh ? '' : `${DAY_NAMES[dl - 1]}〜${DAY_NAMES[dh - 1]} `}${fmt(lo)}〜${fmt(drag.result.to)}`;
    tip(label, yOf(lo), (dl - 1) * dayWidth(), dh * dayWidth());
    return;
  }
  const b = drag.block;
  let day = parseInt(b.day), from = parse(b.from), to = parse(b.to);
  if (drag.kind === 'resize-start') from = clamp(minuteAt(event.clientY), 0, to - SNAP);
  else if (drag.kind === 'resize-end') to = clamp(minuteAt(event.clientY), from + SNAP, 1440);
  else {
    const len = drag.len;
    from = clamp(snap(minuteAtRaw(event.clientY) - drag.grab), 0, 1440 - len);
    to = from + len;
    day = dayAt(event.clientX);
  }
  drag.result = { day, from, to };
  cols.querySelector(`.blk[data-id="${b.id}"]`)?.classList.add('moving');
  const ghost = h('div', { class: 'blk ghostblk' + (S.tab === 'usual' ? '' : ' period'), style: `left:${(day - 1) * dayWidth() + 2}px;width:${dayWidth() - 4}px;right:auto;top:${yOf(from)}px;height:${Math.max(3, yOf(to) - yOf(from))}px;color:${inkFor(b.show)}` }, bandsFor(b.show));
  cols.append(ghost);
  tip(`${fmt(from)}〜${fmt(to)}`, yOf(from), (day - 1) * dayWidth(), day * dayWidth());
});

document.addEventListener('pointerup', async event => {
  if (!drag) return;
  const d = drag;
  if (d.palette) return paletteDrop(event);
  if (d.film) return;
  drag = null;
  clearOverlays();
  if (d.kind === 'range') {
    if (!d.moved) { if (S.selected) { S.selected = null; renderAll(); } return; }
    const { days, from, to } = d.result;
    openMenu(event.clientX, event.clientY, screenItems(id => {
      let created = null;
      commit(draft => {
        const list = (S.tab === 'usual' ? draft.usual : draft.periods.find(p => p.id === S.tab)).blocks;
        for (let day = days[0]; day <= days[1]; day++) {
          const nb = { id: newIdIn(list), day, from, to, show: [{ screen: id }] };
          placeWire(list, { ...nb });
          created = created || nb.id;
        }
        if (days[0] === days[1]) S.selected = created;
      });
    }));
    return;
  }
  if (!d.moved) { S.selected = d.block.id; renderAll(); return; }
  const r = d.result;
  commit(draft => {
    const list = (S.tab === 'usual' ? draft.usual : draft.periods.find(p => p.id === S.tab)).blocks;
    const current = list.find(b => b.id === d.block.id);
    placeWire(list, { ...clone(current), day: r.day, from: r.from, to: r.to });
  });
});
document.addEventListener('pointercancel', () => {
  if (!drag) return;
  const d = drag; drag = null; clearOverlays();
  d.cleanup?.();
});
document.addEventListener('keydown', event => {
  if (event.key === 'Escape') { if (drag) { const d = drag; drag = null; clearOverlays(); d.cleanup?.(); } closeMenu(); closePop(); return; }
  const typing = /^(INPUT|SELECT|TEXTAREA)$/.test(event.target.tagName) || event.target.closest?.('dialog');
  if (typing) return;
  if (event.key === 'Delete' && S.selected) { event.preventDefault(); removeSelected(); }
  else if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'z') { event.preventDefault(); undo(); }
});
function removeSelected() {
  const id = S.selected;
  S.selected = null;
  commit(d => {
    const list = (S.tab === 'usual' ? d.usual : d.periods.find(p => p.id === S.tab)).blocks;
    list.splice(list.findIndex(b => b.id === id), 1);
  });
}

/* 画面の並びからのドラッグ */
function renderPalette() {
  const box = $('palette-list');
  box.replaceChildren(...screenIds().map(id => h('div', { class: 'pal', 'data-screen': id, style: `--c:${colorOf(id)}`, onpointerdown: e => startPalette(e, id) },
    h('div', { class: 'thumb', style: bgImage(thumbOf(id)) }), h('div', { class: 'name' }, labelOf(id)))));
}
function startPalette(event, id) {
  if (event.button !== 0 || drag) return;
  event.preventDefault();
  closeMenu();
  const ghost = h('div', { class: 'ghost', style: bgImage(thumbOf(id)) });
  drag = { palette: true, id, x0: event.clientX, y0: event.clientY, moved: false, ghost, cleanup: () => ghost.remove() };
}
function hitFilm(event) {
  return document.elementsFromPoint(event.clientX, event.clientY).find(el => el.classList?.contains('film') && el.dataset.editable) || null;
}
function overGrid(event) {
  const r = colsRect();
  return event.clientX >= r.left && event.clientX < r.right && event.clientY >= r.top && event.clientY < r.bottom;
}
function paletteMove(event) {
  const d = drag;
  if (!d.moved && Math.hypot(event.clientX - d.x0, event.clientY - d.y0) < 4) return;
  if (!d.moved) { d.moved = true; document.body.append(d.ghost); }
  d.ghost.style.left = event.clientX + 12 + 'px';
  d.ghost.style.top = event.clientY + 12 + 'px';
  clearOverlays();
  for (const f of document.querySelectorAll('.film.drop')) f.classList.remove('drop');
  hitFilm(event)?.classList.add('drop');
  if (!overGrid(event)) return;
  const day = dayAt(event.clientX), m = minuteAtRaw(event.clientY);
  const b = blockAt(day, m);
  if (!b) return;
  const left = event.clientX < colsRect().left + (day - 1) * dayWidth() + dayWidth() / 2;
  // ブロックの兄弟として、ブロックと同じ位置・大きさに重ねる。長いブロックは、見えている部分の中央に文字を置く
  const fromPx = yOf(parse(b.from)), toPx = yOf(parse(b.to)), top = colsRect().top;
  const visTop = Math.max(top + fromPx, 0), visBottom = Math.min(top + toPx, innerHeight);
  const center = visBottom > visTop ? (visTop + visBottom) / 2 - top - fromPx : (toPx - fromPx) / 2;
  const half = (on, ...lines) => h('div', { class: 'half' + (on ? ' on' : '') }, h('span', { style: `top:${center}px` }, lines[0], h('br'), lines[1]));
  $('cols').append(h('div', { class: 'dropover', style: `left:${(day - 1) * dayWidth() + 2}px;width:${dayWidth() - 4}px;top:${fromPx}px;height:${toPx - fromPx}px` },
    half(left, '置き換', 'える'), half(!left, '交互に', '足す')));
}
function paletteDrop(event) {
  const d = drag;
  drag = null;
  clearOverlays();
  d.ghost.remove();
  for (const f of document.querySelectorAll('.film.drop')) f.classList.remove('drop');
  if (!d.moved) return;
  const film = hitFilm(event);
  if (film && S.selected) {
    const id = S.selected;
    commit(draft => {
      const b = tableOf(draft).blocks.find(x => x.id === id);
      b.show = appendScreen(b.show, d.id);
    });
    return;
  }
  if (!overGrid(event)) return;
  const day = dayAt(event.clientX), m = minuteAtRaw(event.clientY);
  const hit = blockAt(day, m);
  if (hit) {
    const replace = event.clientX < colsRect().left + (day - 1) * dayWidth() + dayWidth() / 2;
    commit(draft => {
      const b = tableOf(draft).blocks.find(x => x.id === hit.id);
      b.show = replace ? [{ screen: d.id }] : appendScreen(b.show, d.id);
    });
    S.selected = hit.id;
    renderSide();
    renderGrid();
    return;
  }
  const from = Math.floor(m / SNAP) * SNAP;
  const next = blocks().filter(b => b.day === day && parse(b.from) > from).map(b => parse(b.from));
  const to = Math.min(from + 60, 1440, ...next);
  if (to - from < SNAP) return;
  const nb = newBlock(day, from, to, [{ screen: d.id }]);
  commit(draft => { placeWire(tableOf(draft).blocks, { ...nb }); });
  S.selected = nb.id;
  renderAll();
}
const tableOf = draft => (S.tab === 'usual' ? draft.usual : draft.periods.find(p => p.id === S.tab));

/* この時刻の画面 */
let hoverTimer = null, atSeq = 0;
function setHover(value) {
  S.hover = value;
  clearTimeout(hoverTimer);
  hoverTimer = setTimeout(refreshAt, HOVER_DELAY);
}
$('cols').addEventListener('pointermove', event => {
  if (drag || S.selected) return;
  const day = dayAt(event.clientX), m = Math.min(1435, Math.floor(minuteAtRaw(event.clientY) / SNAP) * SNAP);
  if (S.hover && S.hover.day === day && S.hover.minute === m) return;
  setHover({ day, minute: m });
});
$('cols').addEventListener('pointerleave', () => { if (!drag && S.hover) setHover(null); });

async function refreshAt() {
  if (S.selected) return;
  const now = new Date();
  const day = S.hover ? S.hover.day : (now.getDay() + 6) % 7 + 1;
  const minute = S.hover ? S.hover.minute : now.getHours() * 60 + now.getMinutes();
  const date = dateForDay(day);
  const box = $('side');
  if (!date) {
    box.replaceChildren(h('div', { class: 'big' }), h('div', { class: 'inner' }, h('div', { class: 'small' }, `この期間に${DAY_NAMES[day - 1]}曜はありません`)));
    return;
  }
  const mine = ++atSeq;
  await settle();
  let result;
  try {
    result = await api('GET', `/api/program/at?at=${fmtDate(date)}T${fmt(minute)}&source=draft`);
  } catch { return; }
  if (mine !== atSeq || S.selected) return;
  const first = result.show[0];
  const sourceText = result.source.kind === 'period' ? `期間「${S.draft.periods.find(p => p.id === result.source.id)?.name || ''}」`
    : result.source.kind === 'usual' ? 'いつもの1週間' : '塗っていない時間';
  const show = result.show.map(e => ({ screen: e.screen, seconds: e.seconds }));
  box.replaceChildren(
    h('div', { class: 'big', 'data-thumb': first?.thumb || '', style: first?.thumb ? bgImage(first.thumb) : '' }),
    h('div', { class: 'inner' },
      h('div', { class: 'when', id: 'when' }, `${dateLabel(date)}${fmt(minute)}`),
      h('div', { class: 'rot', id: 'rot' }, show.length > 1 ? `交互に出す（1周 ${show.reduce((s, e) => s + e.seconds, 0)}秒）` : showNames(show)),
      show.length > 1 ? makeFilm(show, false) : null,
      h('div', { class: 'small', id: 'src' }, sourceText),
      transitNote(show)));
}
function transitNote(show) {
  const flags = show.map(e => !!S.screens[e.screen]?.transit);
  if (!flags.some(Boolean)) return h('div', { class: 'small', id: 'tnote' }, 'このあいだは、見合わせや警報でも交通情報に戻りません');
  if (flags.some(f => !f)) return h('div', { class: 'small', id: 'tnote' }, '見合わせ・警報・京阪の運行情報があるあいだと、毎時の時報の前後は、交通情報だけを出します');
  return null;
}

function renderSide() {
  if (!S.selected) { refreshAt(); return; }
  const b = blocks().find(x => x.id === S.selected);
  const from = parse(b.from), to = parse(b.to);
  const box = $('side');
  const day = h('select', { id: 'e-day', 'aria-label': '曜日', onchange: e => editBlock({ day: Number(e.target.value) }) },
    [...DAY_NAMES].map((n, i) => h('option', { value: i + 1, selected: b.day === i + 1 }, n + '曜')));
  const timeInput = (id, value, key, label) => h('input', { type: 'time', id, step: 300, value, 'aria-label': label, onchange: e => {
    let minutes = e.target.value ? parse(e.target.value) : null;
    if (minutes === 0 && key === 'to') minutes = 1440;
    if (minutes == null) { renderSide(); return; }
    editBlock({ [key]: minutes });
  } });
  box.replaceChildren(
    h('div', { class: 'inner' },
      h('div', { class: 'when' }, 'ブロックの編集'),
      h('div', { class: 'row' }, day),
      h('div', { class: 'row' }, timeInput('e-from', fmt(from), 'from', '始まり'), '〜', timeInput('e-to', fmt(to % 1440), 'to', '終わり')),
      to === 1440 ? h('div', { class: 'small', id: 'e-24' }, '終わりの 00:00 は 24:00（その日の終わり）') : null,
      h('div', { class: 'small' }, '区切りをドラッグして秒数を変える。画面の絵を落とすと最後に足す'),
      makeFilm(b.show, true),
      transitNote(b.show),
      h('div', { class: 'row' }, h('button', { class: 'btn danger', type: 'button', id: 'e-remove', onclick: removeSelected }, '消す'))));
}
function editBlock(change) {
  const id = S.selected;
  let error = '';
  const cur = blocks().find(x => x.id === id);
  const next = { ...fromWire(cur), ...change };
  if (next.from >= next.to || next.from % SNAP || next.to % SNAP) error = '時刻は5分刻みで、終わりを始まりより後にしてください';
  if (error) { S.saveError = error; renderBar(); renderSide(); return; }
  S.saveError = '';
  commit(draft => { placeWire(tableOf(draft).blocks, next); });
}

/* フィルム（出すものを横に並べる） */
function makeFilm(show, editable) {
  let cur = clone(show);
  const root = h('div', { class: 'film' + (editable ? '' : ' view'), 'data-editable': editable ? '1' : false, 'aria-label': '出すものの並び' });
  const total = () => cur.reduce((s, e) => s + (e.seconds || 0), 0);
  function draw() {
    root.replaceChildren();
    const sum = cur.length > 1 ? total() : 1;
    let acc = 0;
    cur.forEach((e, i) => {
      const share = cur.length > 1 ? e.seconds / sum : 1;
      const cell = h('div', { class: 'cell', 'data-i': i, style: `width:${share * 100}%;--c:${colorOf(e.screen)}` },
        h('div', { class: 'pic', title: labelOf(e.screen), style: bgImage(thumbOf(e.screen)),
          onpointerdown: editable && cur.length > 1 ? ev => startReorder(ev, i) : null }),
        cur.length > 1 ? h('div', { class: 'sec', 'data-sec': true }, `${e.seconds}秒`) : null,
        editable && cur.length > 1 ? h('button', { class: 'x', type: 'button', 'aria-label': `${labelOf(e.screen)}を外す`, onclick: () => remove(i) }, '×') : null);
      root.append(cell);
      acc += share;
      if (editable && i < cur.length - 1) root.append(h('div', { class: 'cut', 'data-cut': i, style: `left:${acc * 100}%`, onpointerdown: ev => startCut(ev, i) }));
    });
  }
  const save = next => {
    const id = S.selected;
    commit(draft => { tableOf(draft).blocks.find(x => x.id === id).show = next; });
  };
  function remove(i) {
    const next = cur.filter((_, k) => k !== i);
    if (next.length === 1) delete next[0].seconds;
    save(next);
  }
  function startCut(ev, i) {
    if (ev.button !== 0 || drag) return;
    ev.preventDefault(); ev.stopPropagation();
    const x0 = ev.clientX, a = cur[i].seconds, b = cur[i + 1].seconds, pxPerSecond = root.clientWidth / total();
    let moved = false;
    const state = { film: true, cleanup: () => stop() };
    drag = state;
    const move = e => {
      const delta = clamp(Math.round((e.clientX - x0) / pxPerSecond), 5 - a, b - 5);
      if (delta === 0 && !moved) return;
      moved = true;
      cur[i].seconds = a + delta; cur[i + 1].seconds = b - delta;
      draw();
    };
    const up = () => { stop(); if (moved) save(cur); };
    function stop() {
      document.removeEventListener('pointermove', move); document.removeEventListener('pointerup', up);
      document.removeEventListener('pointercancel', stop);
      if (drag === state) drag = null;
    }
    document.addEventListener('pointermove', move); document.addEventListener('pointerup', up); document.addEventListener('pointercancel', stop);
  }
  function startReorder(ev, i) {
    if (ev.button !== 0 || drag) return;
    ev.preventDefault();
    const x0 = ev.clientX;
    let moved = false, to = i;
    const state = { film: true, cleanup: () => stop() };
    drag = state;
    const move = e => {
      if (!moved && Math.abs(e.clientX - x0) < 5) return;
      moved = true;
      const r = root.getBoundingClientRect();
      let acc = 0, at = cur.length;
      const sum = total();
      for (let k = 0; k < cur.length; k++) {
        const mid = r.left + (acc + cur[k].seconds / 2) / sum * r.width;
        if (e.clientX < mid) { at = k; break; }
        acc += cur[k].seconds;
      }
      to = at;
      root.querySelector('.mark')?.remove();
      root.querySelector(`.cell[data-i="${i}"]`)?.classList.add('lift');
      let share = 0;
      for (let k = 0; k < at; k++) share += cur[k].seconds / sum;
      root.append(h('div', { class: 'mark', style: `left:${share * 100}%` }));
    };
    const up = () => {
      stop();
      if (!moved || to === i || to === i + 1) { draw(); return; }
      const next = clone(cur);
      const [item] = next.splice(i, 1);
      next.splice(to > i ? to - 1 : to, 0, item);
      save(next);
    };
    function stop() {
      document.removeEventListener('pointermove', move); document.removeEventListener('pointerup', up);
      document.removeEventListener('pointercancel', stop);
      if (drag === state) drag = null;
    }
    document.addEventListener('pointermove', move); document.addEventListener('pointerup', up); document.addEventListener('pointercancel', stop);
  }
  draw();
  return root;
}

/* 装飾の帯 */
const doyOf = text => {
  const month = Number(text.slice(0, 2)), day = Number(text.slice(3));
  return MONTH_STARTS[month - 1] + Math.min(day, MONTH_LENGTHS[month - 1]) - 1;
};
function mdOf(doy) {
  const n = ((doy % 365) + 365) % 365;
  let month = 11;
  while (MONTH_STARTS[month] > n) month--;
  return `${pad(month + 1)}-${pad(n - MONTH_STARTS[month] + 1)}`;
}
const decorLabel = id => S.decorations.find(x => x.id === id)?.label || id;
function decorColor(id) {
  const order = [...new Set([...S.decorations.map(x => x.id), ...S.draft.decorations.items.map(x => x.id)])].sort();
  return DECOR_COLORS[Math.max(0, order.indexOf(id)) % DECOR_COLORS.length];
}
function decorSegments(item) {
  const a = doyOf(item.from), b = doyOf(item.to);
  return a <= b ? [{ s: a, e: b, edge: 'both' }] : [{ s: a, e: 364, edge: 'l' }, { s: 0, e: b, edge: 'r' }];
}
function renderDecor() {
  const year = $('year');
  year.replaceChildren();
  const months = h('div', { class: 'months' });
  MONTH_STARTS.forEach((start, i) => months.append(h('span', { style: `left:${start / 365 * 100}%` }, `${i + 1}月`)));
  year.append(months);
  // 棒と名前の幅をまとめて見て、重ならない段に置く（最大4段）。名前は棒の右、入りきらなければ棒の左
  const W = year.clientWidth, dayPx = W / 365, LABEL_PX = 13, GAP = 4, ROW_H = 26, MAX_ROWS = 4;
  const rows = [];
  const order = [...S.draft.decorations.items].sort((x, y) => doyOf(x.from) - doyOf(y.from));
  const placed = order.map(item => {
    const segs = decorSegments(item).map(sg => ({ ...sg, x0: sg.s * dayPx, x1: (sg.e + 1) * dayPx }));
    const main = segs.reduce((x, y) => (y.e - y.s > x.e - x.s ? y : x));
    const w = decorLabel(item.id).length * LABEL_PX + 6;
    const right = main.x1 + GAP + w <= W;
    const label = right ? { x0: main.x1 + GAP, x1: main.x1 + GAP + w } : { x0: main.x0 - GAP - w, x1: main.x0 - GAP };
    const spans = [...segs.map(sg => [sg.x0, sg.x1]), [label.x0, label.x1]];
    let row = 0;
    while (row < MAX_ROWS - 1 && !spans.every(sp => !(rows[row] || []).some(o => sp[0] < o[1] + 2 && sp[1] > o[0] - 2))) row++;
    (rows[row] = rows[row] || []).push(...spans);
    return { item, segs, label, right, row };
  });
  const tracks = h('div', { class: 'tracks', style: `height:${Math.max(1, rows.length) * ROW_H + 8}px` });
  MONTH_STARTS.slice(1).forEach(start => tracks.append(h('div', { class: 'mline', style: `left:${start / 365 * 100}%` })));
  for (const p of placed) {
    const top = p.row * ROW_H + 4, name = decorLabel(p.item.id);
    for (const seg of p.segs) {
      tracks.append(h('div', { class: 'dbar' + (p.item.enabled ? '' : ' off'), 'data-id': p.item.id, 'data-edge': seg.edge, title: `${name} ${monthDay('-' + p.item.from)}〜${monthDay('-' + p.item.to)}`,
        style: `left:${seg.x0}px;width:${seg.x1 - seg.x0}px;top:${top}px;--c:${decorColor(p.item.id)}`,
        onpointerdown: e => startDecorDrag(e, p.item, seg) },
        seg.edge !== 'r' ? h('span', { class: 'h l' }) : null, seg.edge !== 'l' ? h('span', { class: 'h r' }) : null));
    }
    tracks.append(h('div', { class: 'dname' + (p.item.enabled ? '' : ' off'), style: `left:${p.label.x0}px;width:${p.label.x1 - p.label.x0}px;top:${top - 1}px;text-align:${p.right ? 'left' : 'right'}` }, name));
  }
  const today = new Date();
  const todayDoy = doyOf(`${pad(today.getMonth() + 1)}-${pad(today.getDate())}`);
  const todayX = (todayDoy + .5) * dayPx;
  const sinceMonth = todayX - MONTH_STARTS.filter(m => m <= todayDoy).pop() * dayPx;
  const lblLeft = sinceMonth < 40 || todayX + 6 + 26 > W;
  year.append(tracks, h('div', { class: 'todayline', style: `left:${todayX}px` }),
    h('div', { class: 'todaylbl', style: `left:${lblLeft ? todayX - 32 : todayX + 6}px` }, '今日'));
  const select = $('override');
  select.replaceChildren(h('option', { value: '' }, '番組どおり'), h('option', { value: 'off' }, '出さない'),
    ...S.decorations.map(x => h('option', { value: x.id }, x.label)));
  const cur = S.draft.decorations.override;
  if (cur && cur !== 'off' && !S.decorations.some(x => x.id === cur)) select.append(h('option', { value: cur }, cur));
  select.value = cur ?? '';
}
$('override').addEventListener('change', e => {
  const value = e.target.value || null;
  commit(d => { d.decorations.override = value; });
});

function startDecorDrag(event, item, seg) {
  if (event.button !== 0 || drag) return;
  event.preventDefault();
  closePop();
  const rect = event.currentTarget.getBoundingClientRect();
  const zone = (seg.edge !== 'r' && event.clientX - rect.left < 7) ? 'l' : (seg.edge !== 'l' && rect.right - event.clientX < 7) ? 'r' : 'm';
  const x0 = event.clientX, origin = { from: item.from, to: item.to };
  const from0 = doyOf(origin.from), to0 = doyOf(origin.to);
  const length = ((to0 - from0 + 365) % 365) + 1;
  const dayPx = $('year').clientWidth / 365;
  const live = () => S.draft.decorations.items.find(x => x.id === item.id);
  let moved = false, result = null;
  const state = { film: true, cleanup: () => { stop(); Object.assign(live(), origin); renderDecor(); } };
  drag = state;
  const move = e => {
    if (!moved && Math.abs(e.clientX - x0) < 4) return;
    moved = true;
    let delta = Math.round((e.clientX - x0) / dayPx);
    let f = from0, t = to0;
    if (zone === 'l') { delta = clamp(delta, -(365 - length), length - 1); f = from0 + delta; }
    else if (zone === 'r') { delta = clamp(delta, -(length - 1), 365 - length); t = to0 + delta; }
    else { f = from0 + delta; t = to0 + delta; }
    result = { from: mdOf(f), to: mdOf(t) };
    Object.assign(live(), result);
    renderDecor();
  };
  const up = () => {
    stop();
    Object.assign(live(), origin);
    if (!moved) { openPop(item.id, event.clientX, event.clientY); return; }
    commit(d => Object.assign(d.decorations.items.find(x => x.id === item.id), result));
  };
  const cancel = () => state.cleanup();
  function stop() {
    document.removeEventListener('pointermove', move); document.removeEventListener('pointerup', up);
    document.removeEventListener('pointercancel', cancel);
    if (drag === state) drag = null;
  }
  document.addEventListener('pointermove', move); document.addEventListener('pointerup', up); document.addEventListener('pointercancel', cancel);
}

let popEl = null;
function closePop() { popEl?.remove(); popEl = null; }
function openPop(id, x, y) {
  closePop();
  const item = S.draft.decorations.items.find(i => i.id === id);
  const monthSelect = (value, key) => h('select', { 'data-key': key + 'm', 'aria-label': key === 'from' ? '開始の月' : '終了の月', onchange: apply },
    Array.from({ length: 12 }, (_, i) => h('option', { value: i + 1, selected: Number(value.slice(0, 2)) === i + 1 }, `${i + 1}月`)));
  const daySelect = (value, key) => h('select', { 'data-key': key + 'd', 'aria-label': key === 'from' ? '開始の日' : '終了の日', onchange: apply },
    Array.from({ length: 31 }, (_, i) => h('option', { value: i + 1, selected: Number(value.slice(3)) === i + 1 }, `${i + 1}日`)));
  const enabled = h('input', { type: 'checkbox', id: 'dp-enabled', checked: item.enabled, onchange: apply });
  popEl = h('div', { class: 'decor-pop', role: 'dialog', 'aria-label': decorLabel(id) },
    h('div', { class: 'title' }, decorLabel(id)),
    h('div', { class: 'row' }, h('span', {}, '開始'), monthSelect(item.from, 'from'), daySelect(item.from, 'from')),
    h('div', { class: 'row' }, h('span', {}, '終了'), monthSelect(item.to, 'to'), daySelect(item.to, 'to')),
    h('div', { class: 'row' }, h('span', {}, '出す'), h('label', { class: 'switch' }, enabled, h('span'))),
    h('div', { class: 'errtext', id: 'dp-err', role: 'alert' }));
  const slot = $('decor-pop-slot');
  slot.append(popEl);
  popEl.style.marginLeft = clamp(x - slot.getBoundingClientRect().left - 135, 0, Math.max(0, slot.clientWidth - popEl.offsetWidth)) + 'px';
  setTimeout(() => document.addEventListener('pointerdown', outside, true));
  function outside(e) {
    if (popEl && !popEl.contains(e.target)) { closePop(); }
    if (!popEl) document.removeEventListener('pointerdown', outside, true);
  }
  function apply() {
    const val = key => `${pad(popEl.querySelector(`[data-key=${key}m]`).value)}-${pad(popEl.querySelector(`[data-key=${key}d]`).value)}`;
    const next = { from: val('from'), to: val('to'), enabled: enabled.checked };
    const valid = md => { const m = Number(md.slice(0, 2)), d = Number(md.slice(3)); return d <= (m === 2 ? 29 : MONTH_LENGTHS[m - 1]); };
    if (!valid(next.from) || !valid(next.to)) { $('dp-err').textContent = 'その日はありません'; return; }
    $('dp-err').textContent = '';
    commit(d => Object.assign(d.decorations.items.find(i => i.id === id), next));
  }
}

/* 全体 */
function renderAll() {
  renderBar();
  renderTabs();
  renderGrid();
  renderSide();
  renderDecor();
}

async function publish() {
  await flushSave();
  const count = diffCount();
  const ok = await confirmDialog('公開しますか', ['端末の表示が変わります。', `公開と下書きで違う所: ${count}件`], '公開する');
  if (!ok) return;
  await flushSave();
  try {
    const res = await api('POST', '/api/program/publish');
    S.published = res.published;
    S.saveError = '';
    $('msg').textContent = '';
  } catch (error) {
    S.saveError = `公開できません: ${error.message}`;
  }
  renderBar();
}
async function discard() {
  const ok = await confirmDialog('下書きを捨てますか', ['公開中の番組に戻します。'], '捨てる', true);
  if (!ok) return;
  clearTimeout(S.saveTimer); S.savePending = false;
  try {
    await api('DELETE', '/api/program/draft');
    S.draft = clone(S.published); S.undo = []; S.selected = null; S.saveError = '';
    if (S.tab !== 'usual' && !S.draft.periods.some(p => p.id === S.tab)) S.tab = 'usual';
    renderAll();
  } catch (error) {
    S.saveError = `下書きを捨てられません: ${error.message}`;
    renderBar();
  }
}
$('undo').onclick = undo;
$('publish').onclick = publish;
$('discard').onclick = discard;

function showLocked() {
  $('app').hidden = true;
  $('locked').hidden = false;
}
async function load() {
  const res = await fetch('/api/program', { cache: 'no-store' });
  if (!res.ok) throw new Error(res.status);
  const data = await res.json();
  S.published = data.published; S.draft = clone(data.draft); S.screens = data.screens; S.decorations = data.decorations;
  S.undo = [];
  $('locked').hidden = true;
  $('app').hidden = false;
  renderPalette();
  renderAll();
  setInterval(() => { if (!drag) renderGrid(); }, 60000);
}
(async () => {
  let ok = false;
  if (token) {
    const res = await fetch('/api/auth', { method: 'POST', headers: { Authorization: `Bearer ${token}` } }).catch(() => null);
    ok = !!res && res.status === 204;
  }
  if (!ok) { showLocked(); return; }
  try { await load(); } catch (error) { showLocked(); console.error(error); }
})();
window.addEventListener('resize', () => { if (!$('app').hidden && !drag) renderDecor(); });
})();
