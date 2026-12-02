// 画面に依存しない計算（日付・祝日・データの確認）をまとめたファイル
const DAY_NAMES = ['月', '火', '水', '木', '金', '土', '日'];

// 日付を "2026-11-23" の形にする（端末の時刻を基準にする）
function toKey(date) {
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${m}-${d}`;
}

function fromKey(key) {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y, m - 1, d);
}

function addDays(date, n) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + n);
}

// その日を含む週の月曜日
function mondayKey(date) {
  return toKey(addDays(date, -((date.getDay() + 6) % 7)));
}

function shiftWeek(key, n) {
  return toKey(addDays(fromKey(key), n * 7));
}

const monthKey = (date) => toKey(date).slice(0, 7);

function shiftMonth(key, n) {
  const [y, m] = key.split('-').map(Number);
  return monthKey(new Date(y, m - 1 + n, 1));
}

// 1年の何週目か（月曜始まりの国際的な数え方）
function weekNumber(key) {
  const thursday = addDays(fromKey(key), 3);
  const first = new Date(thursday.getFullYear(), 0, 1);
  return Math.floor(Math.round((thursday - first) / 86400000) / 7) + 1;
}

// ---- 日本の祝日 ----
// 2022年以降の法律にもとづいて計算する（通信は不要）。法律が変わったら直す必要がある。

const holidayCache = {};

function holidaysOf(year) {
  if (year < 2022) return {};
  if (holidayCache[year]) return holidayCache[year];
  const list = {};
  const add = (m, d, name) => { list[toKey(new Date(year, m - 1, d))] = name; };
  // m月の第n月曜日
  const monday = (m, n) => 1 + ((8 - new Date(year, m - 1, 1).getDay()) % 7) + (n - 1) * 7;
  // 春分・秋分の日（天文計算による近似式。2099年まで）
  const equinox = (base) => Math.floor(base + 0.242194 * (year - 1980) - Math.floor((year - 1980) / 4));

  add(1, 1, '元日');
  add(1, monday(1, 2), '成人の日');
  add(2, 11, '建国記念の日');
  add(2, 23, '天皇誕生日');
  add(3, equinox(20.8431), '春分の日');
  add(4, 29, '昭和の日');
  add(5, 3, '憲法記念日');
  add(5, 4, 'みどりの日');
  add(5, 5, 'こどもの日');
  add(7, monday(7, 3), '海の日');
  add(8, 11, '山の日');
  add(9, monday(9, 3), '敬老の日');
  add(9, equinox(23.2488), '秋分の日');
  add(10, monday(10, 2), 'スポーツの日');
  add(11, 3, '文化の日');
  add(11, 23, '勤労感謝の日');

  const national = Object.keys(list);
  // 祝日が日曜のときは、次の祝日でない日が振替休日
  for (const key of national) {
    if (fromKey(key).getDay() !== 0) continue;
    let next = addDays(fromKey(key), 1);
    while (list[toKey(next)]) next = addDays(next, 1);
    list[toKey(next)] = '振替休日';
  }
  // 祝日にはさまれた日は国民の休日
  for (const key of national) {
    const between = addDays(fromKey(key), 1);
    if (!list[toKey(between)] && between.getDay() !== 0 && national.includes(toKey(addDays(between, 1)))) {
      list[toKey(between)] = '国民の休日';
    }
  }
  holidayCache[year] = list;
  return list;
}

const holidayName = (key) => holidaysOf(Number(key.slice(0, 4)))[key] || '';

// ---- データ ----
// ページは "w:月曜の日付"（週）か "m:年-月"（月）で区別する

const TODO_COUNT = 16;

const emptyPage = () => ({ strokes: [], stars: 0, done: Array(TODO_COUNT).fill(false), legacy: null });

const isBlankPage = (page) =>
  page.strokes.length === 0 && page.stars === 0 && !page.done.includes(true) && !page.legacy;

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const asText = (v) => (typeof v === 'string' ? v : '');
const broken = () => new Error('データが壊れています');

// 前の版（キーボード入力）の1週間分を確認する
function parseLegacyWeek(w) {
  if (!isObject(w) || !Array.isArray(w.tasks) || !Array.isArray(w.memos)) throw broken();
  return {
    goal: asText(w.goal),
    tasks: w.tasks.map((t) => {
      if (!isObject(t) || !Array.isArray(t.days)) throw broken();
      return { name: asText(t.name), done: t.done === true, days: DAY_NAMES.map((_, d) => t.days[d] === true) };
    }),
    memos: DAY_NAMES.map((_, d) => asText(w.memos[d])),
    good: asText(w.good),
    bad: asText(w.bad),
    reason: asText(w.reason),
    action: asText(w.action),
  };
}

function validPageKey(key) {
  if (/^m:\d{4}-(0[1-9]|1[0-2])$/.test(key)) return true;
  const week = /^w:(\d{4}-\d{2}-\d{2})$/.exec(key);
  return week !== null && mondayKey(fromKey(week[1])) === week[1];
}

function parsePage(raw) {
  if (!isObject(raw) || !Array.isArray(raw.strokes)) throw broken();
  const strokes = raw.strokes.map((s) => {
    if (!isObject(s) || !/^#[0-9a-f]{6}$/i.test(s.c) || !Number.isFinite(s.w) || !Array.isArray(s.p) ||
        s.p.length < 2 || s.p.length % 2 !== 0 || !s.p.every(Number.isFinite)) throw broken();
    return { c: s.c, w: s.w, p: s.p.slice() };
  });
  const legacy = raw.legacy ? parseLegacyWeek(raw.legacy) : null;
  return {
    strokes,
    stars: Number.isInteger(raw.stars) && raw.stars >= 0 && raw.stars <= 5 ? raw.stars : 0,
    done: Array.from({ length: TODO_COUNT }, (_, i) => Array.isArray(raw.done) && raw.done[i] === true),
    legacy,
  };
}

// ---- 週のページの配置を変えたときの、手書きの移し替え ----
// SHEET_VERSION 1：横幅1180の配置。2：右にメモ欄がある配置
const SHEET_VERSION = 2;

// 線の形は変えず、書かれていた欄が移動した分だけ、線をまるごと動かす
function moveStroke(s) {
  const xs = s.p.filter((_, i) => i % 2 === 0);
  const ys = s.p.filter((_, i) => i % 2 === 1);
  const middle = (list) => (list.reduce((a, b) => Math.min(a, b)) + list.reduce((a, b) => Math.max(a, b))) / 2;
  const x = middle(xs);
  const y = middle(ys);
  let dx = 0;
  let dy = 0;
  if (y >= 910) {
    // 下の段：To-Doの左の区画、右の区画、Check・Action・アドバイス
    dx = x >= 595 ? 250 : x >= 300 ? 125 : 0;
    dy = 48;
  } else if (y >= 119) {
    // 曜日の列。8時以降は、上の3行を広げた分だけ下がる
    const oldWidth = 1126 / 7;
    const day = Math.max(0, Math.min(6, Math.floor((x - 44) / oldWidth)));
    dx = day === 0 ? -18 : -34 + day * (1160 / 7 - oldWidth);
    dy = y >= 214 ? 48 : 0;
  }
  const round = (v) => Math.round(v * 10) / 10;
  return { c: s.c, w: s.w, p: s.p.map((v, i) => round(v + (i % 2 ? dy : dx))) };
}

const upgradeWeekPage = (page) => ({ ...page, strokes: page.strokes.map(moveStroke) });

// 前の版の記録を、週のページに変換する
function pageFromLegacy(week) {
  const page = emptyPage();
  page.legacy = week;
  week.tasks.slice(0, TODO_COUNT).forEach((t, i) => { page.done[i] = t.done; });
  return page;
}

// バックアップファイルを読み込む（前の版のファイルにも対応）。戻り値は { ページ名: ページ }
function parseBackup(json) {
  const raw = JSON.parse(json);
  if (!isObject(raw) || raw.app !== 'pdca-techo') throw new Error('PDCA手帳のデータではありません');
  const pages = {};
  if (raw.version === 1 && isObject(raw.weeks)) {
    for (const [date, week] of Object.entries(raw.weeks)) {
      if (!validPageKey(`w:${date}`)) throw broken();
      pages[`w:${date}`] = pageFromLegacy(parseLegacyWeek(week));
    }
  } else if ((raw.version === 2 || raw.version === 3) && isObject(raw.pages)) {
    // version 2 は前の配置で書き出したファイルなので、週の手書きを移し替える
    for (const [key, page] of Object.entries(raw.pages)) {
      if (!validPageKey(key)) throw broken();
      const parsed = parsePage(page);
      pages[key] = raw.version === 2 && key.startsWith('w:') ? upgradeWeekPage(parsed) : parsed;
    }
  } else {
    throw new Error('対応していない形式です');
  }
  return pages;
}
