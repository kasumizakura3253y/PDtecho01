// 手帳の紙面（見出し・書き込み欄）の形と描き方
const SHEET_W = 1180;
// デザインは「藤と扇」。藤色と紺、明朝体
// P・D・C・A は、扇の面ごとの藤色の濃淡
const PDCA = {
  P: '#33367a',
  D: '#4a4390',
  C: '#665aa8',
  A: '#8172b8',
};
const COLORS = {
  paper: '#faf9fd', white: '#ffffff', ink: '#2a2858', sub: '#6b6992', accent: '#4a4390',
  line: '#cbc8e2', rule: '#e2e0f0', weekend: '#efedf8', head: '#e6e3f4', half: '#9a91c6',
  empty: '#e4e1f1', faint: '#dddaee', red: '#a8505a',
};
const FONT = '-apple-system, "Hiragino Sans", "Yu Gothic UI", sans-serif';  // 手入力した文字用
const MINCHO = '"Hiragino Mincho ProN", "Yu Mincho", serif';  // 紙面の見出し用
const MONTH_NAMES = ['睦月', '如月', '弥生', '卯月', '皐月', '水無月', '文月', '葉月', '長月', '神無月', '霜月', '師走'];

const box = (x, y, w, h) => ({ x, y, w, h });
const inside = (r, x, y) => x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h;

// ---- 描画の部品 ----

function text(ctx, value, x, y, size = 14, color = COLORS.ink, align = 'left', bold = false) {
  ctx.font = `${bold ? 'bold ' : ''}${size}px ${MINCHO}`;
  ctx.fillStyle = color;
  ctx.textAlign = align;
  ctx.textBaseline = 'top';
  ctx.fillText(value, x, y);
}

// 文字の見た目の中央を (指定した高さ) にそろえて書く
function textMiddle(ctx, value, x, middle, size, color, align = 'left', bold = false) {
  ctx.font = `${bold ? 'bold ' : ''}${size}px ${MINCHO}`;
  ctx.fillStyle = color;
  ctx.textAlign = align;
  ctx.textBaseline = 'alphabetic';
  const m = ctx.measureText(value);
  ctx.fillText(value, x, middle + (m.actualBoundingBoxAscent - m.actualBoundingBoxDescent) / 2);
}

// 角の丸い四角。radius は [左上, 右上, 右下, 左下] でも指定できる
function path(ctx, r, radius) {
  const [a, b, c, d] = Array.isArray(radius) ? radius : [radius, radius, radius, radius];
  const right = r.x + r.w;
  const bottom = r.y + r.h;
  ctx.beginPath();
  ctx.moveTo(r.x + a, r.y);
  ctx.arcTo(right, r.y, right, bottom, b);
  ctx.arcTo(right, bottom, r.x, bottom, c);
  ctx.arcTo(r.x, bottom, r.x, r.y, d);
  ctx.arcTo(r.x, r.y, right, r.y, a);
  ctx.closePath();
}

function fill(ctx, r, color, radius = 0) {
  ctx.fillStyle = color;
  path(ctx, r, radius);
  ctx.fill();
}

function frame(ctx, r, color = COLORS.line, radius = 0, width = 1) {
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  path(ctx, r, radius);
  ctx.stroke();
}

function line(ctx, x1, y1, x2, y2, color = COLORS.line, width = 1) {
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.stroke();
}

function dot(ctx, x, y, radius, color) {
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.arc(x, y, radius, 0, Math.PI * 2);
  ctx.fill();
}

function shape(ctx, points, fillColor, strokeColor, width = 1) {
  ctx.beginPath();
  points.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
  ctx.closePath();
  if (fillColor) { ctx.fillStyle = fillColor; ctx.fill(); }
  if (strokeColor) { ctx.strokeStyle = strokeColor; ctx.lineWidth = width; ctx.stroke(); }
}

// 四隅を斜めに落とした短冊の形
const tanzaku = (r, c) => [
  [r.x + c, r.y], [r.x + r.w - c, r.y], [r.x + r.w, r.y + c], [r.x + r.w, r.y + r.h - c],
  [r.x + r.w - c, r.y + r.h], [r.x + c, r.y + r.h], [r.x, r.y + r.h - c], [r.x, r.y + c],
];
const rhombus = (x, y, size) => [[x, y - size], [x + size, y], [x, y + size], [x - size, y]];

// 見出し付きの短冊形の記入欄
function panel(ctx, r, title, ruled = 0) {
  shape(ctx, tanzaku(r, 10), COLORS.white, COLORS.accent, 1.2);
  shape(ctx, tanzaku(box(r.x + 3, r.y + 3, r.w - 6, r.h - 6), 8), null, COLORS.line, 0.8);
  ctx.font = `bold 14px ${MINCHO}`;
  const width = ctx.measureText(title).width + 36;
  shape(ctx, [[r.x + 8, r.y + 3], [r.x + 8 + width, r.y + 3], [r.x + width - 2, r.y + 13],
    [r.x + 8 + width, r.y + 23], [r.x + 8, r.y + 23]], COLORS.accent);
  textMiddle(ctx, title, r.x + 20, r.y + 13, 14, COLORS.white, 'left', true);
  if (ruled) {
    for (let y = r.y + 24 + ruled; y < r.y + r.h - 4; y += ruled) {
      line(ctx, r.x + 12, y, r.x + r.w - 12, y, COLORS.rule);
      shape(ctx, rhombus(r.x + 12, y, 2.5), COLORS.line);
    }
  }
}

// PDCA の扇。記入した面が染まり、4つそろうと下に「一周」と出る
function fan(ctx, r, state, month) {
  const tall = r.h > 80;
  const cx = r.x + r.w / 2;
  const cy = r.y + r.h - (tall ? 22 : 15);
  const outer = tall ? 74 : 48;
  const inner = outer * 0.52;
  const keys = ['P', 'D', 'C', 'A'];
  keys.forEach((k, i) => {
    const from = Math.PI + (i * Math.PI) / 4;
    const to = from + Math.PI / 4;
    ctx.beginPath();
    ctx.arc(cx, cy, outer, from + 0.015, to - 0.015);
    ctx.arc(cx, cy, inner, to - 0.015, from + 0.015, true);
    ctx.closePath();
    ctx.fillStyle = state[k] ? PDCA[k] : COLORS.empty;
    ctx.fill();
    const mid = from + Math.PI / 8;
    const at = (outer + inner) / 2;
    textMiddle(ctx, k, cx + Math.cos(mid) * at, cy + Math.sin(mid) * at, tall ? 13 : 10,
      state[k] ? COLORS.white : COLORS.accent, 'center', true);
  });
  textMiddle(ctx, MONTH_NAMES[month - 1], cx, cy - (tall ? 8 : 5), tall ? 17 : 11, COLORS.accent, 'center', true);
  // 扇の要（下の点）の場所に、一周できたら文字を出す
  if (keys.every((k) => state[k])) {
    textMiddle(ctx, '◆ 一周 ◆', cx, cy + (tall ? 15 : 12), tall ? 13 : 10, COLORS.accent, 'center', true);
  } else dot(ctx, cx, cy + (tall ? 12 : 9), 2.5, COLORS.accent);
}

// 前の版でキーボード入力した文字を、欄の中に折り返して表示する
function wrapped(ctx, value, r, size = 13) {
  if (!value) return;
  ctx.font = `${size}px ${FONT}`;
  const lines = [];
  for (const paragraph of value.split('\n')) {
    let current = '';
    for (const ch of paragraph) {
      if (current && ctx.measureText(current + ch).width > r.w) {
        lines.push(current);
        current = ch;
      } else current += ch;
    }
    lines.push(current);
  }
  const max = Math.max(1, Math.floor(r.h / (size + 4)));
  if (lines.length > max) lines[max - 1] = `${lines[max - 1].slice(0, -1)}…`;
  lines.slice(0, max).forEach((l, i) => text(ctx, l, r.x, r.y + i * (size + 4), size, COLORS.sub));
}

const starBoxes = (x, y) => [0, 1, 2, 3, 4].map((i) => box(x + i * 30, y, 30, 24));

function stars(ctx, boxes, value) {
  boxes.forEach((r, i) => textMiddle(ctx, i < value ? '★' : '☆', r.x + r.w / 2, r.y + 13, 19, COLORS.accent, 'center'));
}

function drawStroke(ctx, s) {
  const p = s.p;
  ctx.strokeStyle = s.c;
  ctx.fillStyle = s.c;
  ctx.lineWidth = s.w;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  if (p.length === 2) {
    ctx.arc(p[0], p[1], s.w / 2, 0, Math.PI * 2);
    ctx.fill();
    return;
  }
  ctx.moveTo(p[0], p[1]);
  for (let i = 2; i < p.length; i += 2) ctx.lineTo(p[i], p[i + 1]);
  ctx.stroke();
}

// 線がどの欄に書かれたかは、線の中心の位置で判断する
function strokeCenter(s) {
  let x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity;
  for (let i = 0; i < s.p.length; i += 2) {
    x1 = Math.min(x1, s.p[i]); x2 = Math.max(x2, s.p[i]);
    y1 = Math.min(y1, s.p[i + 1]); y2 = Math.max(y2, s.p[i + 1]);
  }
  return [(x1 + x2) / 2, (y1 + y2) / 2];
}

const inkIn = (page, r) => page.strokes.some((s) => inside(r, ...strokeCenter(s)));

// ---- 月間ページ ----

function monthLayout(key) {
  const [year, month] = key.split('-').map(Number);
  const first = new Date(year, month - 1, 1);
  const offset = (first.getDay() + 6) % 7;
  const count = new Date(year, month, 0).getDate();
  const rows = Math.ceil((offset + count) / 7);
  const grid = { x: 10, y: 104, w: 1160, h: 450 };
  const cw = grid.w / 7;
  const ch = grid.h / rows;
  const days = Array.from({ length: count }, (_, i) => {
    const n = offset + i;
    const date = new Date(year, month - 1, i + 1);
    return {
      day: i + 1, date, key: toKey(date),
      cell: box(grid.x + (n % 7) * cw, grid.y + Math.floor(n / 7) * ch, cw, ch),
    };
  });
  return {
    type: 'month', year, month, rows, grid, cw, ch, days,
    width: SHEET_W, height: 740,
    goal: box(240, 10, 930, 62),
    review: box(10, 564, 1160, 166),
    stars: starBoxes(1010, 564),
  };
}

function drawMonth(ctx, layout, page) {
  const { grid, cw, ch } = layout;
  const reviewed = inkIn(page, layout.review);
  fan(ctx, box(10, 6, 150, 66), {
    P: inkIn(page, layout.goal),
    D: inkIn(page, box(grid.x, grid.y, grid.w, grid.h)),
    C: reviewed || page.stars > 0,
    A: reviewed,
  }, layout.month);
  textMiddle(ctx, String(layout.year), 198, 40, 16, COLORS.sub, 'center', true);
  panel(ctx, layout.goal, '今月の目標');

  DAY_NAMES.forEach((name, i) => {
    const x = grid.x + i * cw + 2;
    line(ctx, x + 4, 101, x + cw - 8, 101, COLORS.accent, 2);
    textMiddle(ctx, name, x + cw / 2 - 2, 88, 13, i === 6 ? COLORS.red : COLORS.accent, 'center', true);
  });
  for (let i = 0; i < layout.rows * 7; i++) {
    const r = box(grid.x + (i % 7) * cw + 2, grid.y + Math.floor(i / 7) * ch + 2, cw - 4, ch - 4);
    const used = layout.days.some((d) => inside(r, d.cell.x + cw / 2, d.cell.y + ch / 2));
    if (used) shape(ctx, tanzaku(r, 9), i % 7 >= 5 ? COLORS.weekend : COLORS.white, COLORS.line);
    else shape(ctx, rhombus(r.x + r.w / 2, r.y + r.h / 2, 7), null, COLORS.faint);
  }
  const today = toKey(new Date());
  for (const d of layout.days) {
    const holiday = holidayName(d.key);
    const red = d.date.getDay() === 0 || holiday;
    if (d.key === today) fill(ctx, box(d.cell.x + 6, d.cell.y + 7, 26, 22), COLORS.accent, 4);
    const color = d.key === today ? COLORS.white : red ? COLORS.red : COLORS.ink;
    textMiddle(ctx, String(d.day), d.cell.x + 19, d.cell.y + 18, 16, color, 'center', true);
    if (holiday) textMiddle(ctx, holiday, d.cell.x + 38, d.cell.y + 18, 11, COLORS.red);
  }

  panel(ctx, layout.review, 'Check（振り返り）& Action（次に向けて）', 28);
  stars(ctx, layout.stars, page.stars);
}

// ---- 週間ページ ----

function weekLayout(key) {
  const left = 10;
  const cw = (1170 - left) / 7;
  const start = fromKey(key);
  const days = DAY_NAMES.map((name, i) => {
    const date = addDays(start, i);
    return { name, date, key: toKey(date), x: left + i * cw };
  });
  // To-Do の4区画。左上から順に番号を振る
  const quadrants = [
    { label: '重要度 高・緊急度 高', x: 425, y: 997 },
    { label: '重要度 高・緊急度 低', x: 10, y: 997 },
    { label: '重要度 低・緊急度 高', x: 425, y: 1163 },
    { label: '重要度 低・緊急度 低', x: 10, y: 1163 },
  ].map((q) => ({ ...q, w: 415, h: 166 }));
  const rows = quadrants.flatMap((q) => [0, 1, 2, 3].map((i) => box(q.x, q.y + 22 + i * 36, q.w, 36)));
  return {
    type: 'week', key, days, left, cw, quadrants, rows,
    // 週のページは、右側のメモの分だけ横に広い。配置を変えるときは logic.js の移し替えも直す
    width: 1679, height: 1340,
    previous: box(770, 10, 899, 100),
    goal: box(230, 10, 530, 100),
    allDay: box(left, 148, cw * 7, 120),   // 8時より上の3行
    time: box(left, 268, cw * 7, 16 * 42),
    memo: box(1180, 120, 489, 824),        // 幅は曜日3列分、高さは曜日の列と同じ
    todo: box(10, 973, 830, 356),
    checks: rows.map((r) => box(r.x + 6, r.y + 5, 28, 28)),
    check: box(850, 973, 819, 126),
    action: box(850, 1109, 819, 140),
    advice: box(850, 1259, 819, 70),
    stars: starBoxes(1509, 973),
  };
}

// その行に何か書かれているか（手書き、または前の版の文字）
function usedRows(layout, page) {
  return layout.rows.map((r, i) =>
    page.done[i] || Boolean(page.legacy && page.legacy.tasks[i]) ||
    inkIn(page, box(r.x + 38, r.y, r.w - 38, r.h)));
}

function achievement(layout, page) {
  const used = usedRows(layout, page);
  const total = used.filter(Boolean).length;
  if (total === 0) return null;
  const done = used.filter((u, i) => u && page.done[i]).length;
  return { done, total, percent: Math.round((done / total) * 100) };
}

// P・D・C・A それぞれが記入されているか
function progress(layout, page) {
  const old = page.legacy;
  const has = (value) => Boolean(value && value.trim());
  const todo = usedRows(layout, page).some(Boolean);
  return {
    P: (inkIn(page, layout.goal) || has(old?.goal)) && todo,
    D: inkIn(page, layout.time) || page.done.includes(true) ||   // 8時より上とメモは判定に含めない
       Boolean(old && (old.memos.some(has) || old.tasks.some((t) => t.done || t.days.includes(true)))),
    C: inkIn(page, layout.check) || page.stars > 0 || Boolean(old && [old.good, old.bad, old.reason].some(has)),
    A: inkIn(page, layout.action) || has(old?.action),
  };
}

// 曜日ごとの列。上は番号付きの3行、下は時間
function drawDay(ctx, layout, d, i) {
  const { cw, time, allDay } = layout;
  const holiday = holidayName(d.key);
  const red = i === 6 || holiday;
  const today = d.key === toKey(new Date());
  const bottom = time.y + time.h + 4;
  shape(ctx, tanzaku(box(d.x + 4, 152, cw - 8, bottom - 152), 9), i >= 5 ? COLORS.weekend : COLORS.white, COLORS.line);
  shape(ctx, tanzaku(box(d.x + 4, 120, cw - 8, 29), 9), today ? COLORS.accent : COLORS.head, COLORS.accent);
  const color = today ? COLORS.white : red ? COLORS.red : COLORS.ink;
  textMiddle(ctx, String(d.date.getDate()), d.x + 15, 135, 20, color, 'left', true);
  textMiddle(ctx, d.name, d.x + cw - 17, 135, 14, color, 'right');
  if (holiday) textMiddle(ctx, holiday, d.x + 42, 135, 9, color);

  for (let n = 0; n < 3; n++) {
    const y = allDay.y + 10 + n * 32;
    textMiddle(ctx, String(n + 1), d.x + 15, y + 17, 11, COLORS.half, 'center', true);
    for (let px = d.x + 26; px < d.x + cw - 10; px += 6) dot(ctx, px, y + 29, 0.9, COLORS.half);
  }

  // 1時間ごとの線と、その高さの中央にそろえた数字。30分は小さなひし形
  for (let h = 8; h <= 23; h++) {
    const y = time.y + (h - 8) * 42;
    const numberX = d.x + 14;
    const end = d.x + cw - 12;
    textMiddle(ctx, String(h), numberX, y, 12, COLORS.sub, 'center', true);
    line(ctx, d.x + 24, y, end, y, COLORS.line, 1.5);
    shape(ctx, rhombus(end, y, 3.5), PDCA.A);
    shape(ctx, rhombus(numberX, y + 21, 3), null, COLORS.half);
  }
}

function drawWeek(ctx, layout, page, previous) {
  const { days, cw, allDay } = layout;
  const old = page.legacy;
  const first = days[0].date;
  fan(ctx, box(10, 10, 160, 100), progress(layout, page), first.getMonth() + 1);
  textMiddle(ctx, String(first.getFullYear()), 198, 42, 14, COLORS.sub, 'center');
  textMiddle(ctx, `第${weekNumber(layout.key)}週`, 198, 76, 14, COLORS.ink, 'center', true);
  panel(ctx, layout.goal, '今週の目標');

  // 前の週の Action を縮小して表示する
  const p = layout.previous;
  panel(ctx, p, '前の週のAction');
  const source = layout.action;
  const scale = 0.66;
  ctx.save();
  ctx.beginPath();
  ctx.rect(p.x, p.y + 24, p.w, p.h - 24);
  ctx.clip();
  if (previous.legacy) wrapped(ctx, previous.legacy.action, box(p.x + 10, p.y + 30, p.w - 20, p.h - 34));
  ctx.translate(p.x + (p.w - source.w * scale) / 2, p.y + 20 - 12 * scale);
  ctx.scale(scale, scale);
  ctx.translate(-source.x, -source.y);
  previous.strokes.filter((s) => inside(source, ...strokeCenter(s))).forEach((s) => drawStroke(ctx, s));
  ctx.restore();

  days.forEach((d, i) => drawDay(ctx, layout, d, i));
  panel(ctx, layout.memo, 'メモ', 28);

  if (old) {
    days.forEach((d, i) => {
      const lines = old.tasks.filter((t) => t.days[i]).map((t) => `✓${t.name}`);
      wrapped(ctx, [old.memos[i], ...lines].filter(Boolean).join('\n'),
        box(d.x + 26, allDay.y + 10, cw - 34, 100), 11);
    });
  }

  // To-Do
  panel(ctx, layout.todo, 'To-Doリスト　◇をタップで完了');
  for (const q of layout.quadrants) {
    frame(ctx, box(q.x + 8, q.y + 2, q.w - 14, q.h - 4), COLORS.line);
    textMiddle(ctx, q.label, q.x + 18, q.y + 13, 12, COLORS.accent, 'left', true);
  }
  layout.rows.forEach((r, i) => {
    const c = layout.checks[i];
    for (let px = r.x + 44; px < r.x + r.w - 12; px += 9) dot(ctx, px, r.y + r.h - 3, 0.9, COLORS.line);
    const cx = c.x + 17;
    const cy = c.y + 14;
    shape(ctx, rhombus(cx, cy, 12), page.done[i] ? COLORS.accent : COLORS.white, COLORS.accent, 1.5);
    if (page.done[i]) shape(ctx, rhombus(cx, cy, 5), COLORS.white);
    if (old?.tasks[i]) wrapped(ctx, old.tasks[i].name, box(r.x + 44, r.y + 12, r.w - 52, 18));
  });
  if (old && old.tasks.length > TODO_COUNT) {
    text(ctx, `ほか${old.tasks.length - TODO_COUNT}件（記録一覧で確認）`, 826, 979, 11, COLORS.sub, 'right');
  }

  panel(ctx, layout.check, 'Check（振り返り）', 25);
  stars(ctx, layout.stars, page.stars);
  panel(ctx, layout.action, 'Action（次に向けて）', 28);
  panel(ctx, layout.advice, 'アドバイス（自分へのひとこと）');

  if (old) {
    const body = (r) => box(r.x + 10, r.y + 29, r.w - 20, r.h - 33);
    wrapped(ctx, old.goal, body(layout.goal));
    wrapped(ctx, [
      old.good && `できたこと：${old.good}`,
      old.bad && `できなかったこと：${old.bad}`,
      old.reason && `理由：${old.reason}`,
    ].filter(Boolean).join('\n'), body(layout.check));
    wrapped(ctx, old.action, body(layout.action));
  }
}
