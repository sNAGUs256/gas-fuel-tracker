// 計算ロジック（src/Calc.js）のテスト。実行: npm test
const test = require('node:test');
const assert = require('node:assert/strict');
const C = require('../src/Calc.js');

const d = (y, m, day) => new Date(y, m - 1, day);
const entry = (date, odo, liters, full = true, price = liters * 170, maintenance = []) => ({
  date, odo, liters, price, full, maintenance, memo: '',
});

test('toNumber: 全角・カンマ・単位つきを数値に', () => {
  assert.equal(C.toNumber('８５，２３０'), 85230);
  assert.equal(C.toNumber('28.45L'), 28.45);
  assert.equal(C.toNumber('4,850円'), 4850);
  assert.ok(Number.isNaN(C.toNumber('')));
  assert.ok(Number.isNaN(C.toNumber('abc')));
});

test('splitChoices: チェックボックス回答を配列に', () => {
  assert.deepEqual(C.splitChoices('エンジンオイル, オイルフィルター'), ['エンジンオイル', 'オイルフィルター']);
  assert.deepEqual(C.splitChoices(''), []);
});

test('満タン法: 満タンどうしの距離 ÷ 給油量', () => {
  const r = C.calcFuelRecords([
    entry(d(2026, 1, 1), 1000, 20),
    entry(d(2026, 1, 15), 1400, 30),
    entry(d(2026, 2, 1), 1800, 25),
  ]);
  assert.equal(r[0].kmPerL, null); // 初回は計算できない
  assert.equal(r[1].kmPerL, 400 / 30);
  assert.equal(r[2].kmPerL, 400 / 25);
  assert.equal(r[1].segmentKm, 400);
});

test('満タン法: 継ぎ足し給油は次の満タンに合算', () => {
  const r = C.calcFuelRecords([
    entry(d(2026, 1, 1), 1000, 20),
    entry(d(2026, 1, 10), 1200, 10, false),
    entry(d(2026, 1, 20), 1500, 20),
  ]);
  assert.equal(r[1].kmPerL, null);
  assert.equal(r[2].kmPerL, 500 / 30);
  assert.equal(r[2].tripFuel, 30);
});

test('入力順がバラバラでもオドメーター順に並べる／不正な行は除外', () => {
  const r = C.calcFuelRecords([
    entry(d(2026, 1, 15), 1400, 30),
    entry(d(2026, 1, 1), 1000, 20),
    entry(null, 1200, 10),
    entry(d(2026, 1, 5), NaN, 10),
  ]);
  assert.equal(r.length, 2);
  assert.equal(r[0].odo, 1000);
  assert.equal(r[1].kmPerL, 400 / 30);
});

test('単価・円/km', () => {
  const r = C.calcFuelRecords([entry(d(2026, 1, 1), 1000, 20, true, 3400), entry(d(2026, 1, 10), 1300, 20, true, 3600)]);
  assert.equal(r[1].unitPrice, 180);
  assert.equal(r[1].costPerKm, 180 / 15);
});

test('月別集計', () => {
  const r = C.calcFuelRecords([
    entry(d(2026, 1, 1), 1000, 20, true, 3400),
    entry(d(2026, 1, 20), 1400, 25, true, 4250),
    entry(d(2026, 2, 5), 1800, 20, true, 3400),
  ]);
  const m = C.summarizeMonthly(r);
  assert.deepEqual(m.map((x) => x.month), ['2026-01', '2026-02']);
  assert.equal(m[0].count, 2);
  assert.equal(m[0].price, 7650);
  assert.equal(m[0].distance, 400);
  assert.equal(m[0].kmPerL, 400 / 25);
  assert.equal(m[1].kmPerL, 20);
});

test('全期間集計', () => {
  const r = C.calcFuelRecords([entry(d(2026, 1, 1), 1000, 20), entry(d(2026, 1, 10), 1300, 20), entry(d(2026, 1, 20), 1700, 20)]);
  const t = C.summarizeTotals(r);
  assert.equal(t.distance, 700);
  assert.equal(t.avgKmPerL, 700 / 40);
  assert.equal(t.bestKmPerL, 20);
  assert.equal(t.worstKmPerL, 15);
  assert.equal(t.latestKmPerL, 20);
  assert.equal(C.summarizeTotals([]).avgKmPerL, null);
});

test('addMonths: 月末を丸める', () => {
  assert.deepEqual(C.addMonths(d(2026, 1, 31), 1), d(2026, 2, 28));
  assert.deepEqual(C.addMonths(d(2028, 1, 31), 1), d(2028, 2, 29));
  assert.deepEqual(C.addMonths(d(2026, 11, 15), 6), d(2027, 5, 15));
});

test('現在距離の推定', () => {
  const r = C.calcFuelRecords([entry(d(2026, 1, 1), 1000, 20), entry(d(2026, 1, 31), 1600, 30)]); // 20km/日
  assert.equal(C.estimateCurrentOdo(r, d(2026, 1, 31)), 1600);
  assert.equal(C.estimateCurrentOdo(r, d(2026, 2, 10)), 1800);
  assert.equal(C.estimateCurrentOdo([], d(2026, 2, 10)), null);
});

test('整備ステータス', () => {
  const th = { km: 500, days: 14 };
  const today = d(2026, 6, 1);
  const base = { intervalKm: 5000, intervalMonths: 6, lastDate: d(2026, 1, 1), lastOdo: 10000 };

  const ok = C.calcMaintenanceStatus(base, 12000, today, th);
  assert.equal(ok.status, C.STATUS.OK);
  assert.equal(ok.nextOdo, 15000);
  assert.deepEqual(ok.nextDate, d(2026, 7, 1));
  assert.equal(ok.remainingDays, 30);

  assert.equal(C.calcMaintenanceStatus(base, 14600, today, th).status, C.STATUS.SOON); // 距離で
  assert.equal(C.calcMaintenanceStatus(base, 12000, d(2026, 6, 20), th).status, C.STATUS.SOON); // 日数で
  assert.equal(C.calcMaintenanceStatus(base, 15100, today, th).status, C.STATUS.OVERDUE);
  assert.equal(C.calcMaintenanceStatus(base, 12000, d(2026, 7, 2), th).status, C.STATUS.OVERDUE);

  const unset = { intervalKm: 5000, intervalMonths: 6, lastDate: null, lastOdo: NaN };
  assert.equal(C.calcMaintenanceStatus(unset, 12000, today, th).status, C.STATUS.UNSET);

  const kmOnly = { intervalKm: 5000, intervalMonths: NaN, lastDate: null, lastOdo: 10000 };
  const k = C.calcMaintenanceStatus(kmOnly, 12000, today, th);
  assert.equal(k.status, C.STATUS.OK);
  assert.equal(k.nextDate, null);
});

test('通知判定: 再通知間隔', () => {
  const today = d(2026, 6, 10);
  assert.equal(C.shouldNotify(C.STATUS.OK, null, today, 7), false);
  assert.equal(C.shouldNotify(C.STATUS.SOON, null, today, 7), true);
  assert.equal(C.shouldNotify(C.STATUS.SOON, d(2026, 6, 5), today, 7), false);
  assert.equal(C.shouldNotify(C.STATUS.OVERDUE, d(2026, 6, 3), today, 7), true);
});

test('フォームの「実施した整備」を前回実施に反映（新しいものだけ）', () => {
  const items = [
    { name: 'エンジンオイル', lastDate: d(2026, 1, 1), lastOdo: 10000 },
    { name: 'ワイパーゴム', lastDate: null, lastOdo: NaN },
  ];
  const records = [
    { date: d(2025, 12, 1), odo: 9000, maintenance: ['エンジンオイル'] }, // 古いので無視
    { date: d(2026, 3, 1), odo: 15000, maintenance: ['エンジンオイル', 'ワイパーゴム'] },
  ];
  const out = C.applyMaintenanceRecords(items, records);
  assert.equal(out[0].lastOdo, 15000);
  assert.deepEqual(out[0].lastDate, d(2026, 3, 1));
  assert.equal(out[1].lastOdo, 15000);
  assert.equal(items[0].lastOdo, 10000); // 元の配列は変更しない
});
