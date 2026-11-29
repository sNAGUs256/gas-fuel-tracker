/**
 * Calc.js
 * 燃費・整備時期の「計算ロジック」だけを集めたファイル。
 *
 * ここでは SpreadsheetApp などの GAS 専用 API を一切使わない（＝純粋関数）。
 * そのため Node.js からも読み込めて、`npm test` で自動テストできる。
 * シートの読み書きは FuelLog.js / Maintenance.js 側が担当する。
 */

const MS_PER_DAY = 24 * 60 * 60 * 1000;

/** 整備項目の状態ラベル */
const STATUS = {
  OK: 'OK',
  SOON: 'まもなく',
  OVERDUE: '期限超過',
  UNSET: '未登録',
};

/**
 * 文字列・数値を数値に変換する。全角数字や「1,234」「35.2L」なども許容。
 * 変換できない／空欄なら NaN を返す。
 * @param {*} v
 * @return {number}
 */
function toNumber(v) {
  if (typeof v === 'number') return v;
  if (v === null || v === undefined) return NaN;
  const s = String(v)
    .replace(/[０-９．]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0))
    .replace(/[,，\s円kmｋｍLℓ]/gi, '');
  if (s === '') return NaN;
  return Number(s);
}

/**
 * フォームのチェックボックス回答（"A, B, C"）を配列にする。
 * @param {*} v
 * @return {string[]}
 */
function splitChoices(v) {
  if (v === null || v === undefined || v === '') return [];
  return String(v)
    .split(',')
    .map((s) => s.trim())
    .filter((s) => s !== '');
}

/** 日付の時刻部分を切り捨てる（ローカルタイム基準） */
function startOfDay(d) {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate());
}

/** a → b の日数（b が未来ならプラス） */
function daysBetween(a, b) {
  return Math.round((startOfDay(b) - startOfDay(a)) / MS_PER_DAY);
}

/**
 * n ヶ月後の日付。1/31 の1ヶ月後は 2/28（または2/29）のように月末で丸める。
 * @param {Date} date
 * @param {number} n
 * @return {Date}
 */
function addMonths(date, n) {
  const first = new Date(date.getFullYear(), date.getMonth() + n, 1);
  const lastDay = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate();
  return new Date(first.getFullYear(), first.getMonth(), Math.min(date.getDate(), lastDay));
}

function isValidDate(d) {
  return d instanceof Date && !isNaN(d.getTime());
}

/**
 * 給油記録から燃費などを計算する（満タン法）。
 *
 * 満タン法：前回「満タン」にした時点から今回「満タン」にするまでの
 *   走行距離 ÷ その間に入れた燃料の合計
 * で燃費を出す。途中の継ぎ足し給油（満タンでない）は燃料量に合算する。
 *
 * @param {{date: Date, odo: number, liters: number, price: number, full: boolean}[]} entries
 * @return {Object[]} オドメーター順に並べ、計算列を追加したレコード
 */
function calcFuelRecords(entries) {
  const valid = entries.filter(
    (e) => e && isValidDate(e.date) && e.odo > 0 && e.liters > 0
  );
  const sorted = valid.slice().sort((a, b) => a.odo - b.odo || a.date - b.date);

  let lastFull = null; // 直近の満タン給油
  let fuelSinceFull = 0; // 直近の満タン以降に入れた燃料（今回分を含む）

  return sorted.map((e, i) => {
    const prev = i > 0 ? sorted[i - 1] : null;
    fuelSinceFull += e.liters;

    let kmPerL = null;
    let tripKm = null;
    let tripFuel = null;
    if (e.full) {
      if (lastFull) {
        tripKm = e.odo - lastFull.odo;
        tripFuel = fuelSinceFull;
        kmPerL = tripFuel > 0 ? tripKm / tripFuel : null;
      }
      lastFull = e;
      fuelSinceFull = 0;
    }

    const unitPrice = e.price > 0 ? e.price / e.liters : null;
    return Object.assign({}, e, {
      segmentKm: prev ? e.odo - prev.odo : null,
      unitPrice: unitPrice,
      kmPerL: kmPerL,
      tripKm: tripKm,
      tripFuel: tripFuel,
      costPerKm: kmPerL && unitPrice ? unitPrice / kmPerL : null,
    });
  });
}

/** "2026-11" 形式の月キー */
function monthKey(d) {
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0');
}

/**
 * 月別集計
 * @param {Object[]} records calcFuelRecords の結果
 * @return {{month: string, count: number, liters: number, price: number, distance: number, kmPerL: (number|null)}[]}
 */
function summarizeMonthly(records) {
  const map = {};
  records.forEach((r) => {
    const key = monthKey(r.date);
    const m =
      map[key] ||
      (map[key] = { month: key, count: 0, liters: 0, price: 0, distance: 0, tripKm: 0, tripFuel: 0 });
    m.count += 1;
    m.liters += r.liters;
    m.price += r.price > 0 ? r.price : 0;
    if (r.segmentKm) m.distance += r.segmentKm;
    if (r.kmPerL !== null) {
      m.tripKm += r.tripKm;
      m.tripFuel += r.tripFuel;
    }
  });
  return Object.keys(map)
    .sort()
    .map((k) => {
      const m = map[k];
      return {
        month: m.month,
        count: m.count,
        liters: m.liters,
        price: m.price,
        distance: m.distance,
        kmPerL: m.tripFuel > 0 ? m.tripKm / m.tripFuel : null,
      };
    });
}

/**
 * 全期間の集計（ダッシュボード用）
 * @param {Object[]} records
 */
function summarizeTotals(records) {
  if (records.length === 0) {
    return { count: 0, liters: 0, price: 0, distance: 0, avgKmPerL: null, bestKmPerL: null, worstKmPerL: null, latestKmPerL: null, avgUnitPrice: null };
  }
  let liters = 0;
  let price = 0;
  let pricedLiters = 0;
  let tripKm = 0;
  let tripFuel = 0;
  const effs = [];
  records.forEach((r) => {
    liters += r.liters;
    if (r.price > 0) {
      price += r.price;
      pricedLiters += r.liters;
    }
    if (r.kmPerL !== null) {
      tripKm += r.tripKm;
      tripFuel += r.tripFuel;
      effs.push(r.kmPerL);
    }
  });
  return {
    count: records.length,
    liters: liters,
    price: price,
    distance: records[records.length - 1].odo - records[0].odo,
    avgKmPerL: tripFuel > 0 ? tripKm / tripFuel : null,
    bestKmPerL: effs.length ? Math.max.apply(null, effs) : null,
    worstKmPerL: effs.length ? Math.min.apply(null, effs) : null,
    latestKmPerL: effs.length ? effs[effs.length - 1] : null,
    avgUnitPrice: pricedLiters > 0 ? price / pricedLiters : null,
  };
}

/**
 * 「今日時点のオドメーター」を推定する。
 * 最後の給油から日数が経っている場合、最近の 1日あたり走行距離 × 経過日数 を足す。
 * @param {Object[]} records オドメーター順
 * @param {Date} today
 * @param {number=} lookbackDays 平均を取る期間（既定180日）
 * @return {number|null}
 */
function estimateCurrentOdo(records, today, lookbackDays) {
  if (!records.length) return null;
  const lookback = lookbackDays || 180;
  const last = records[records.length - 1];
  const since = daysBetween(last.date, today);
  if (since <= 0) return last.odo;

  const from = new Date(last.date.getTime() - lookback * MS_PER_DAY);
  const recent = records.filter((r) => r.date >= from);
  const first = recent[0];
  const span = daysBetween(first.date, last.date);
  if (span < 14) return last.odo; // データが少なすぎるときは推定しない

  const perDay = (last.odo - first.odo) / span;
  return Math.round(last.odo + perDay * since);
}

/**
 * フォームで「今回実施した整備」にチェックされた項目を、整備項目の前回実施に反映する。
 * 既に登録されている前回実施より新しい（距離が大きい）ものだけ反映。
 * @param {Object[]} items 整備項目 {name, lastDate, lastOdo, ...}
 * @param {Object[]} records 給油レコード {date, odo, maintenance: string[]}
 * @return {Object[]} 更新後の整備項目（新しいオブジェクト）
 */
function applyMaintenanceRecords(items, records) {
  return items.map((item) => {
    const updated = Object.assign({}, item);
    records.forEach((r) => {
      if (!r.maintenance || r.maintenance.indexOf(item.name) < 0) return;
      if (!isFinite(updated.lastOdo) || r.odo > updated.lastOdo) {
        updated.lastOdo = r.odo;
        updated.lastDate = r.date;
      }
    });
    return updated;
  });
}

/**
 * 整備項目の次回目安と状態を計算する。距離・期間の「早いほう」で判定。
 * @param {{intervalKm: number, intervalMonths: number, lastDate: Date, lastOdo: number}} item
 * @param {number|null} currentOdo 推定現在距離
 * @param {Date} today
 * @param {{km: number, days: number}} threshold 「まもなく」とみなす残り距離・日数
 */
function calcMaintenanceStatus(item, currentOdo, today, threshold) {
  const hasKm = item.intervalKm > 0 && isFinite(item.lastOdo);
  const hasDate = item.intervalMonths > 0 && isValidDate(item.lastDate);

  const nextOdo = hasKm ? item.lastOdo + item.intervalKm : null;
  const nextDate = hasDate ? addMonths(item.lastDate, item.intervalMonths) : null;
  const remainingKm = nextOdo !== null && currentOdo !== null ? nextOdo - currentOdo : null;
  const remainingDays = nextDate ? daysBetween(today, nextDate) : null;

  let status;
  if (nextOdo === null && nextDate === null) {
    status = STATUS.UNSET;
  } else if ((remainingKm !== null && remainingKm <= 0) || (remainingDays !== null && remainingDays <= 0)) {
    status = STATUS.OVERDUE;
  } else if (
    (remainingKm !== null && remainingKm <= threshold.km) ||
    (remainingDays !== null && remainingDays <= threshold.days)
  ) {
    status = STATUS.SOON;
  } else {
    status = STATUS.OK;
  }
  return { nextOdo, nextDate, remainingKm, remainingDays, status };
}

/**
 * メール通知すべきか。同じ項目を毎日送らないよう、再通知間隔を空ける。
 * @param {string} status
 * @param {Date|null} lastNotified
 * @param {Date} today
 * @param {number} renotifyDays
 */
function shouldNotify(status, lastNotified, today, renotifyDays) {
  if (status !== STATUS.SOON && status !== STATUS.OVERDUE) return false;
  if (!isValidDate(lastNotified)) return true;
  return daysBetween(lastNotified, today) >= renotifyDays;
}

// Node.js（テスト）から読み込むためのエクスポート。GAS では module が無いので無視される。
if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    STATUS,
    toNumber,
    splitChoices,
    daysBetween,
    addMonths,
    calcFuelRecords,
    summarizeMonthly,
    summarizeTotals,
    estimateCurrentOdo,
    applyMaintenanceRecords,
    calcMaintenanceStatus,
    shouldNotify,
  };
}
