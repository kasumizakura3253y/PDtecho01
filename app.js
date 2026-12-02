const OLD_STORE_KEY = 'pdca-techo';
const BACKUP_KEY = 'pdca-techo-last-backup';
const ERASER_RADIUS = 10; // 画面上の大きさ

const $ = (selector) => document.querySelector(selector);
const canvas = $('#paper');
const ctx = canvas.getContext('2d');
const stage = $('#stage');

let db = null;
const pages = new Map(); // 記録があるページ
let view = 'month';
let monthId = monthKey(new Date());
let weekId = mondayKey(new Date());
let layout = null;

const pen = { tool: 'pen', color: '#1d2b38', width: 2 };
const camera = { scale: 1, x: 0, y: 0, fit: 1 };
let undoStack = [];
let redoStack = [];

function showAlert(message) {
  $('#alert').textContent = message;
  $('#alert').hidden = false;
}

// ---- 保存（IndexedDB：iPadの中のデータ置き場） ----

function openDb() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('pdca-techo', 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore('pages');
      request.result.createObjectStore('meta');
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function transaction(stores, mode, work) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(stores, mode);
    const result = work(tx);
    tx.oncomplete = () => resolve(result);
    tx.onabort = () => reject(tx.error);
  });
}

// 前の配置で保存した週の手書きを、一度だけ新しい配置へ移す。
// 移し替えと「移した印」は同時に保存されるので、途中で失敗すれば元のまま残る
function upgradeSheet() {
  return transaction(['pages', 'meta'], 'readwrite', (tx) => {
    const meta = tx.objectStore('meta');
    meta.get('sheet').onsuccess = (found) => {
      if (found.target.result === SHEET_VERSION) return;
      tx.objectStore('pages').openCursor().onsuccess = (e) => {
        const cursor = e.target.result;
        if (!cursor) return;
        if (cursor.key.startsWith('w:')) cursor.update(upgradeWeekPage(parsePage(cursor.value)));
        cursor.continue();
      };
      meta.put(SHEET_VERSION, 'sheet');
    };
  });
}

async function loadAll() {
  db = await openDb();
  await upgradeSheet();
  const found = await transaction(['pages', 'meta'], 'readonly', (tx) => ({
    keys: tx.objectStore('pages').getAllKeys(),
    values: tx.objectStore('pages').getAll(),
    migrated: tx.objectStore('meta').get('migrated'),
  }));
  found.keys.result.forEach((key, i) => pages.set(key, parsePage(found.values.result[i])));
  if (!found.migrated.result) await migrate();
}

// 前の版の記録を引き継ぐ。元のデータは消さずに残す
async function migrate() {
  const saved = localStorage.getItem(OLD_STORE_KEY);
  const old = saved ? parseBackup(saved) : {};
  const added = Object.entries(old).filter(([key]) => !pages.has(key));
  await transaction(['pages', 'meta'], 'readwrite', (tx) => {
    for (const [key, page] of added) tx.objectStore('pages').put(page, key);
    tx.objectStore('meta').put(true, 'migrated');
  });
  for (const [key, page] of added) pages.set(key, page);
}

const pageId = () => (view === 'month' ? `m:${monthId}` : `w:${weekId}`);
const readPage = (key) => pages.get(key) || emptyPage();

function changePage(change) {
  const key = pageId();
  const page = readPage(key);
  change(page);
  const blank = isBlankPage(page);
  if (blank) pages.delete(key);
  else pages.set(key, page);
  if (db) {
    transaction(['pages'], 'readwrite', (tx) => {
      if (blank) tx.objectStore('pages').delete(key);
      else tx.objectStore('pages').put(page, key);
    }).catch(() => showAlert('保存できませんでした。iPadの空き容量を確認し、バックアップを書き出してください。'));
  }
  updateStatus();
  requestDraw();
}

// ---- 紙面の表示と拡大縮小 ----

let drawQueued = false;

function requestDraw() {
  if (drawQueued) return;
  drawQueued = true;
  requestAnimationFrame(() => { drawQueued = false; draw(); });
}

function applyCamera() {
  const r = window.devicePixelRatio || 1;
  ctx.setTransform(r * camera.scale, 0, 0, r * camera.scale, r * camera.x, r * camera.y);
}

function draw() {
  if (!layout || stage.hidden) return;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  applyCamera();
  fill(ctx, box(0, 0, layout.width, layout.height), COLORS.paper);
  const page = readPage(pageId());
  if (layout.type === 'month') drawMonth(ctx, layout, page);
  else drawWeek(ctx, layout, page, readPage(`w:${shiftWeek(weekId, -1)}`));
  page.strokes.forEach((s) => drawStroke(ctx, s));
  if (action?.type === 'draw') drawStroke(ctx, action.stroke);
}

// 紙が画面の外に行きすぎないようにする
function clampCamera() {
  camera.scale = Math.min(camera.fit * 6, Math.max(camera.fit, camera.scale));
  const w = layout.width * camera.scale;
  const h = layout.height * camera.scale;
  const { clientWidth: vw, clientHeight: vh } = stage;
  camera.x = w <= vw ? (vw - w) / 2 : Math.min(0, Math.max(vw - w, camera.x));
  camera.y = h <= vh ? 0 : Math.min(0, Math.max(vh - h, camera.y));
  $('#zoomlevel').textContent = `${Math.round((camera.scale / camera.fit) * 100)}%`;
}

// 元のサイズ：月間は全体、週間は横幅を画面に合わせる
function resetZoom() {
  const wide = stage.clientWidth / layout.width;
  camera.fit = layout.type === 'month' ? Math.min(wide, stage.clientHeight / layout.height) : wide;
  camera.scale = camera.fit;
  camera.x = 0;
  camera.y = 0;
  clampCamera();
  requestDraw();
}

// 画面上の点 (sx, sy) を動かさずに拡大縮小する
function zoomAt(sx, sy, scale) {
  const before = camera.scale;
  camera.scale = Math.min(camera.fit * 6, Math.max(camera.fit, scale));
  camera.x = sx - ((sx - camera.x) / before) * camera.scale;
  camera.y = sy - ((sy - camera.y) / before) * camera.scale;
  clampCamera();
  requestDraw();
}

function resize() {
  if (!layout || stage.hidden) return;
  const r = window.devicePixelRatio || 1;
  canvas.width = Math.round(stage.clientWidth * r);
  canvas.height = Math.round(stage.clientHeight * r);
  resetZoom();
}

// ---- ペン・指の操作 ----

let action = null;          // ペン（またはマウス）の操作中の内容
const fingers = new Map();  // 画面に触れている指
let gesture = null;
let lastPenTime = -Infinity;

const position = (e) => {
  const r = canvas.getBoundingClientRect();
  return [e.clientX - r.left, e.clientY - r.top];
};
const toSheet = ([sx, sy]) => [(sx - camera.x) / camera.scale, (sy - camera.y) / camera.scale];
const round = (v) => Math.round(v * 10) / 10;

// タップで反応する場所（星・完了の□・日付）
function tapTarget(x, y, byFinger, byPen = false) {
  const star = layout.stars.findIndex((r) => inside(r, x, y));
  if (star >= 0) {
    return () => changePage((p) => { p.stars = p.stars === star + 1 ? 0 : star + 1; });
  }
  if (layout.type === 'week') {
    const i = layout.checks.findIndex((r) => inside(r, x, y));
    if (i >= 0) return () => changePage((p) => { p.done[i] = !p.done[i]; });
    return null;
  }
  // 指ならマス全体、マウスは日付の数字の部分で週を開く。ペンは書くだけで移動しない
  if (byPen) return null;
  const day = layout.days.find((d) =>
    inside(byFinger ? d.cell : box(d.cell.x, d.cell.y, 34, 28), x, y));
  return day ? () => go({ view: 'week', weekId: mondayKey(day.date) }) : null;
}

function distanceToSegment(x, y, x1, y1, x2, y2) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const length = dx * dx + dy * dy;
  const t = length ? Math.max(0, Math.min(1, ((x - x1) * dx + (y - y1) * dy) / length)) : 0;
  return Math.hypot(x - x1 - t * dx, y - y1 - t * dy);
}

// 消しゴム：触れた線を1本まるごと消す
function eraseAt(x, y) {
  const radius = ERASER_RADIUS / camera.scale;
  const hit = (s) => {
    const p = s.p;
    if (p.length === 2) return Math.hypot(x - p[0], y - p[1]) <= radius;
    for (let i = 0; i + 3 < p.length; i += 2) {
      if (distanceToSegment(x, y, p[i], p[i + 1], p[i + 2], p[i + 3]) <= radius + s.w / 2) return true;
    }
    return false;
  };
  const targets = readPage(pageId()).strokes.filter(hit);
  if (targets.length === 0) return;
  action.erased.push(...targets);
  changePage((page) => { page.strokes = page.strokes.filter((s) => !targets.includes(s)); });
}

function startPen(e) {
  fingers.clear();
  gesture = null;
  const [x, y] = toSheet(position(e));
  const tap = tapTarget(x, y, false, e.pointerType === 'pen');
  if (tap) {
    tap();
    return;
  }
  if (!inside(box(0, 0, layout.width, layout.height), x, y)) return;
  canvas.setPointerCapture(e.pointerId);
  if (pen.tool === 'eraser') {
    action = { type: 'erase', id: e.pointerId, erased: [] };
    eraseAt(x, y);
  } else {
    action = { type: 'draw', id: e.pointerId, stroke: { c: pen.color, w: pen.width, p: [round(x), round(y)] } };
    requestDraw();
  }
}

function movePen(e) {
  const events = e.getCoalescedEvents ? e.getCoalescedEvents() : [];
  for (const point of events.length ? events : [e]) {
    const [x, y] = toSheet(position(point));
    if (action.type === 'erase') {
      eraseAt(x, y);
      continue;
    }
    const p = action.stroke.p;
    const segment = [p[p.length - 2], p[p.length - 1], round(x), round(y)];
    p.push(segment[2], segment[3]);
    // 書き心地のため、増えた部分だけをすぐに描く
    applyCamera();
    drawStroke(ctx, { c: action.stroke.c, w: action.stroke.w, p: segment });
  }
}

function endPen() {
  const finished = action;
  action = null;
  if (!finished) return;
  if (finished.type === 'draw') {
    changePage((page) => page.strokes.push(finished.stroke));
    remember({ added: [finished.stroke], removed: [] });
  } else if (finished.erased.length) {
    remember({ added: [], removed: finished.erased });
  }
}

function startGesture() {
  const points = [...fingers.values()];
  if (points.length === 0) {
    gesture = null;
    return;
  }
  const [a, b] = points;
  gesture = b
    ? { center: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], distance: Math.hypot(a[0] - b[0], a[1] - b[1]) }
    : { center: a.slice(), distance: 0 };
}

let tapStart = null;

canvas.addEventListener('pointerdown', (e) => {
  e.preventDefault();
  if (e.pointerType === 'touch') {
    // ペンで書いている間と直後は、手のひらが触れても反応しない
    if (action || performance.now() - lastPenTime < 400) return;
    canvas.setPointerCapture(e.pointerId);
    fingers.set(e.pointerId, position(e));
    tapStart = fingers.size === 1 ? { id: e.pointerId, at: position(e), time: performance.now() } : null;
    startGesture();
  } else if (e.button === 0 && !action) {
    startPen(e);
  }
});

canvas.addEventListener('pointermove', (e) => {
  if (action && e.pointerId === action.id) {
    if (e.pointerType === 'pen') lastPenTime = performance.now();
    movePen(e);
    return;
  }
  if (!fingers.has(e.pointerId)) return;
  fingers.set(e.pointerId, position(e));
  const before = gesture;
  startGesture();
  camera.x += gesture.center[0] - before.center[0];
  camera.y += gesture.center[1] - before.center[1];
  if (before.distance > 0 && gesture.distance > 0) {
    zoomAt(...gesture.center, camera.scale * (gesture.distance / before.distance));
  } else {
    clampCamera();
    requestDraw();
  }
});

function release(e) {
  if (e.pointerType === 'pen') lastPenTime = performance.now();
  if (action && e.pointerId === action.id) {
    endPen();
    return;
  }
  if (!fingers.delete(e.pointerId)) return;
  startGesture();
  if (e.type === 'pointerup' && tapStart?.id === e.pointerId) {
    const at = position(e);
    if (performance.now() - tapStart.time < 350 && Math.hypot(at[0] - tapStart.at[0], at[1] - tapStart.at[1]) < 10) {
      tapTarget(...toSheet(at), true)?.();
    }
    tapStart = null;
  }
}

canvas.addEventListener('pointerup', release);
canvas.addEventListener('pointercancel', release);

// iPadの「スクリブル」やページ全体の拡大が、手書きのじゃまをしないようにする
for (const name of ['touchstart', 'touchmove']) {
  canvas.addEventListener(name, (e) => e.preventDefault(), { passive: false });
}
document.addEventListener('gesturestart', (e) => e.preventDefault());

// パソコン用：ホイールで移動、Ctrl+ホイールで拡大縮小
canvas.addEventListener('wheel', (e) => {
  e.preventDefault();
  if (e.ctrlKey) {
    zoomAt(...position(e), camera.scale * Math.exp(-e.deltaY / 300));
  } else {
    camera.x -= e.deltaX;
    camera.y -= e.deltaY;
    clampCamera();
    requestDraw();
  }
}, { passive: false });

// ---- 元に戻す・やり直し ----

function remember(step) {
  undoStack.push(step);
  redoStack = [];
  updateButtons();
}

function replay(from, to, reverse) {
  const step = from.pop();
  if (!step) return;
  const remove = reverse ? step.added : step.removed;
  const add = reverse ? step.removed : step.added;
  changePage((page) => { page.strokes = page.strokes.filter((s) => !remove.includes(s)).concat(add); });
  to.push(step);
  updateButtons();
}

function updateButtons() {
  $('#undo').disabled = undoStack.length === 0;
  $('#redo').disabled = redoStack.length === 0;
}

// ---- 画面の切り替え ----

function updateStatus() {
  if (view !== 'week') return;
  const page = readPage(pageId());
  const state = progress(layout, page);
  const rate = achievement(layout, page);
  const badges = Object.entries(state).map(([id, ok]) =>
    el('i', { textContent: ok ? `${id}✓` : id, className: ok ? 'filled' : '' }));
  const complete = Object.values(state).every(Boolean);
  $('#status').replaceChildren(...badges,
    el('span', { textContent: rate ? `達成率 ${rate.percent}%（${rate.done}/${rate.total}）` : '達成率 −' }),
    el('strong', { textContent: complete ? '★一周できた' : '' }));
}

function go(changes) {
  if (action) endPen();
  view = changes.view ?? view;
  monthId = changes.monthId ?? monthId;
  weekId = changes.weekId ?? weekId;
  fingers.clear();
  undoStack = [];
  redoStack = [];
  updateButtons();

  for (const b of document.querySelectorAll('#views button')) b.classList.toggle('active', b.dataset.view === view);
  const sheet = view === 'month' || view === 'week';
  stage.hidden = !sheet;
  $('#tools').hidden = !sheet;
  $('#list').hidden = sheet;
  $('#status').hidden = view !== 'week';
  if (sheet) {
    layout = view === 'month' ? monthLayout(monthId) : weekLayout(weekId);
    $('#title').textContent = view === 'month'
      ? `${layout.year}年${layout.month}月`
      : `${shortDate(layout.days[0].date)}〜${shortDate(layout.days[6].date)}`;
    updateStatus();
    resize();
  } else {
    layout = null;
    $('#list').replaceChildren(...(view === 'history' ? historyView() : backupView()));
  }
}

function move(n) {
  go(view === 'month' ? { monthId: shiftMonth(monthId, n) } : { weekId: shiftWeek(weekId, n) });
}

// ---- 記録一覧・バックアップ ----

function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  Object.assign(node, props);
  node.append(...children.filter((c) => c !== null));
  return node;
}

const button = (label, onclick, className = '') =>
  el('button', { type: 'button', textContent: label, onclick, className });

const card = (title, ...children) =>
  el('section', { className: 'card' }, el('h2', { textContent: title }), ...children);

const shortDate = (date) => `${date.getMonth() + 1}/${date.getDate()}`;

function legacyText(week) {
  return [
    `目標：${week.goal}`,
    ...week.tasks.map((t) => `${t.done ? '✓' : '・'}${t.name}（実行：${DAY_NAMES.filter((_, i) => t.days[i]).join('') || 'なし'}）`),
    ...week.memos.map((m, i) => m && `${DAY_NAMES[i]}のメモ：${m}`),
    `できたこと：${week.good}`,
    `できなかったこと：${week.bad}`,
    `理由：${week.reason}`,
    `改善：${week.action}`,
  ].filter(Boolean).join('\n');
}

function historyView() {
  const keys = [...pages.keys()].filter((k) => k.startsWith('w:')).sort().reverse();
  if (keys.length === 0) return [card('記録一覧', el('p', { textContent: 'まだ週の記録がありません。' }))];
  let completed = 0;
  const items = keys.map((key) => {
    const date = key.slice(2);
    const week = weekLayout(date);
    const page = pages.get(key);
    const state = progress(week, page);
    const rate = achievement(week, page);
    const complete = Object.values(state).every(Boolean);
    if (complete) completed++;
    const row = button('', () => go({ view: 'week', weekId: date }), complete ? 'row complete' : 'row');
    row.append(
      el('strong', { textContent: `${week.days[0].date.getFullYear()}年 ${shortDate(week.days[0].date)}〜${shortDate(week.days[6].date)}` }),
      el('span', { className: 'badges' }, ...Object.entries(state).map(([id, ok]) =>
        el('i', { textContent: ok ? `${id}✓` : id, className: ok ? 'filled' : '' }))),
      el('span', { textContent: rate ? `達成率 ${rate.percent}%` : '達成率 −' }),
      el('span', { textContent: page.stars ? '★'.repeat(page.stars) : '' }),
      el('span', { textContent: complete ? '★一周できた' : '未完了' }));
    const old = page.legacy
      ? el('details', {}, el('summary', { textContent: '前の版で入力した文字を読む' }), el('pre', { textContent: legacyText(page.legacy) }))
      : null;
    return el('div', {}, row, old);
  });
  return [card('記録一覧',
    el('p', { textContent: `記録した ${keys.length} 週のうち、${completed} 週で一周できました。` }),
    ...items)];
}

function backupView() {
  let last = null;
  try { last = localStorage.getItem(BACKUP_KEY); } catch (e) { /* 表示できないだけ */ }
  const file = el('input', { type: 'file', accept: '.json,application/json', hidden: true });
  file.addEventListener('change', () => restore(file));
  return [
    card('書き出す',
      el('p', { textContent: 'すべての記録を1つのファイルにします。週に一度の書き出しがおすすめです。iPadでは、共有の画面で「"ファイル"に保存」を選んでください。' }),
      el('p', { textContent: `前回の書き出し：${last || 'まだありません'}` }),
      button('バックアップを書き出す', exportBackup, 'primary')),
    card('読み込んで復元する',
      el('p', { textContent: '書き出したファイルを読み込みます（前の版のファイルも使えます）。今の記録は、ファイルの内容にすべて置き換わります。' }),
      button('ファイルを選ぶ', () => file.click()),
      file),
  ];
}

const backupJson = () => JSON.stringify({ app: 'pdca-techo', version: 3, pages: Object.fromEntries(pages) });

async function exportBackup() {
  if (!db) {
    alert('保存データを読み込めていないため、書き出せません。');
    return;
  }
  const name = `pdca-techo-${toKey(new Date())}.json`;
  const file = new File([backupJson()], name, { type: 'application/json' });
  if (navigator.maxTouchPoints > 0 && navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file] });
    } catch (e) {
      if (e.name !== 'AbortError') alert('書き出せませんでした。もう一度お試しください。');
      return;
    }
  } else {
    const url = URL.createObjectURL(file);
    el('a', { href: url, download: name }).click();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
  }
  try { localStorage.setItem(BACKUP_KEY, toKey(new Date())); } catch (e) { /* 日付が残らないだけ */ }
  go({});
}

async function restore(input) {
  const selected = input.files[0];
  input.value = '';
  if (!selected) return;
  let restored;
  try {
    restored = parseBackup(await selected.text());
  } catch (e) {
    alert('読み込めませんでした。PDCA手帳で書き出したファイルを選んでください。');
    return;
  }
  const entries = Object.entries(restored);
  if (!confirm(`${entries.length}ページ分の記録を読み込みます。今の記録は置き換わります。よろしいですか？`)) return;
  try {
    // 途中で失敗した場合は、元の記録がそのまま残る
    if (!db) db = await openDb();
    await transaction(['pages', 'meta'], 'readwrite', (tx) => {
      const store = tx.objectStore('pages');
      store.clear();
      for (const [key, page] of entries) store.put(page, key);
      tx.objectStore('meta').put(true, 'migrated');
      tx.objectStore('meta').put(SHEET_VERSION, 'sheet');
    });
  } catch (e) {
    alert('復元できませんでした。iPadの空き容量を確認してください。');
    return;
  }
  pages.clear();
  for (const [key, page] of entries) pages.set(key, page);
  $('#alert').hidden = true;
  alert('復元しました。');
  go({ view: 'history' });
}

// ---- 起動 ----

function choose(button, group) {
  for (const b of document.querySelectorAll(group)) b.classList.toggle('active', b === button);
}

for (const b of document.querySelectorAll('#views button')) b.onclick = () => go({ view: b.dataset.view });
for (const b of document.querySelectorAll('[data-tool]')) {
  b.onclick = () => { pen.tool = b.dataset.tool; choose(b, '[data-tool]'); };
}
for (const b of document.querySelectorAll('[data-color]')) {
  b.onclick = () => {
    pen.color = b.dataset.color;
    choose(b, '[data-color]');
    $('[data-tool="pen"]').click();
  };
}
for (const b of document.querySelectorAll('[data-width]')) {
  b.onclick = () => {
    pen.width = Number(b.dataset.width);
    choose(b, '[data-width]');
    $('[data-tool="pen"]').click();
  };
}
$('#undo').onclick = () => replay(undoStack, redoStack, true);
$('#redo').onclick = () => replay(redoStack, undoStack, false);
$('#zoomin').onclick = () => zoomAt(stage.clientWidth / 2, stage.clientHeight / 2, camera.scale * 1.4);
$('#zoomout').onclick = () => zoomAt(stage.clientWidth / 2, stage.clientHeight / 2, camera.scale / 1.4);
$('#zoomreset').onclick = resetZoom;
$('#prev').onclick = () => move(-1);
$('#next').onclick = () => move(1);
$('#today').onclick = () => go({ monthId: monthKey(new Date()), weekId: mondayKey(new Date()) });

new ResizeObserver(resize).observe(stage);

const ready = loadAll().catch(() => {
  // 読めないデータを上書きしないように、保存を止める
  db = null;
  showAlert('保存データを読み込めませんでした。今は書いても保存されません。アプリを開き直してください。');
}).then(() => go({}));

// iPadに記録が消されにくいように依頼する
navigator.storage?.persist?.();

// オフラインで起動できるようにする
if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  navigator.serviceWorker.register('sw.js').catch(() => {
    showAlert('オフライン用の準備に失敗しました。インターネットに接続して開き直してください。');
  });
}
