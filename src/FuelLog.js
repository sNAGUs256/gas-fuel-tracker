/**
 * FuelLog.js
 * フォーム回答 → 燃費記録・月別集計シートへの反映（メイン処理）。
 *
 * 方針：回答が来るたびに「フォーム回答」シート全体から計算し直す。
 *   → 回答を手で修正・削除しても、次の再計算で必ず正しい状態に戻る（冪等）。
 */

/** フォーム送信時に呼ばれる（インストール型トリガー） */
function onFormSubmitHandler(e) {
  refresh_({ notify: true });
}

/** メニュー「再計算・グラフ更新」 */
function rebuildAll() {
  refresh_({ notify: false });
  notify_('再計算とグラフ更新が完了しました。');
}

/**
 * 全シートを再計算する中心の関数。
 * @param {{notify: boolean}} opts notify=true なら整備時期のメール通知も行う
 * @return {Object[]} 通知した整備項目
 */
function refresh_(opts) {
  const lock = LockService.getScriptLock();
  lock.waitLock(30 * 1000); // 同時に複数回答が来ても順番に処理する
  try {
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const today = new Date();
    const records = calcFuelRecords(readEntries_(ss));
    const monthly = summarizeMonthly(records);
    const totals = summarizeTotals(records);

    writeFuelSheet_(ss, records);
    writeMonthlySheet_(ss, monthly);
    const notified = updateMaintenance_(ss, records, today, opts.notify);
    updateDashboard_(ss, records, monthly, totals, today);
    return notified;
  } finally {
    lock.releaseLock();
  }
}

/** フォームとつながっている回答シートを探す */
function getResponseSheet_(ss) {
  const named = ss.getSheetByName(APP.SHEETS.RESPONSES);
  if (named) return named;
  const formId = PropertiesService.getScriptProperties().getProperty(APP.PROP_FORM_ID);
  if (!formId) return null;
  const sheets = ss.getSheets();
  for (let i = 0; i < sheets.length; i++) {
    const url = sheets[i].getFormUrl();
    if (!url) continue;
    try {
      if (FormApp.openByUrl(url).getId() === formId) return sheets[i];
    } catch (err) {
      // 削除済みフォームなどは無視
    }
  }
  return null;
}

/**
 * フォーム回答シートを読み、計算用のオブジェクト配列にする。
 * 列の位置ではなく「見出し名」で探すので、列が増減しても壊れにくい。
 */
function readEntries_(ss) {
  const sh = getResponseSheet_(ss);
  if (!sh || sh.getLastRow() < 2) return [];

  const values = sh.getDataRange().getValues();
  const header = values[0].map((h) => String(h).trim());
  const col = (title) => header.indexOf(title);
  const c = {
    date: col(APP.Q.DATE),
    odo: col(APP.Q.ODO),
    liters: col(APP.Q.LITERS),
    price: col(APP.Q.PRICE),
    full: col(APP.Q.FULL),
    maint: col(APP.Q.MAINT),
    memo: col(APP.Q.MEMO),
  };
  ['date', 'odo', 'liters'].forEach((k) => {
    if (c[k] < 0) {
      throw new Error('「' + sh.getName() + '」に必要な列が見つかりません: ' + APP.Q[k.toUpperCase()]);
    }
  });

  return values.slice(1).map((row) => ({
    date: toDate_(row[c.date]),
    odo: toNumber(row[c.odo]),
    liters: toNumber(row[c.liters]),
    price: c.price >= 0 ? toNumber(row[c.price]) : NaN,
    // 列が無い（古いデータ）場合は満タン扱い
    full: c.full < 0 ? true : String(row[c.full]).indexOf('はい') === 0,
    maintenance: c.maint >= 0 ? splitChoices(row[c.maint]) : [],
    memo: c.memo >= 0 ? String(row[c.memo]) : '',
  }));
}

/** 燃費記録シートの列（ダッシュボードのグラフがこの列番号を参照する） */
const FUEL_COLUMNS = {
  header: ['給油日', 'オドメーター(km)', '区間距離(km)', '給油量(L)', '金額(円)', '単価(円/L)', '満タン', '燃費(km/L)', '燃料費(円/km)', '実施した整備', 'メモ'],
  formats: ['yyyy/mm/dd', '#,##0', '#,##0', '0.00', '#,##0', '0.0', '@', '0.00', '0.0', '@', '@'],
  DATE_COL: 1,
  KMPL_COL: 8,
};

function writeFuelSheet_(ss, records) {
  const sh = getOrCreateSheet_(ss, APP.SHEETS.FUEL);
  const rows = records.map((r) => [
    r.date,
    r.odo,
    blank_(r.segmentKm),
    r.liters,
    blank_(r.price),
    blank_(r.unitPrice),
    r.full ? '○' : '継ぎ足し',
    blank_(r.kmPerL),
    blank_(r.costPerKm),
    r.maintenance.join(', '),
    r.memo,
  ]);
  writeTable_(sh, FUEL_COLUMNS.header, rows, FUEL_COLUMNS.formats);
}

const MONTHLY_COLUMNS = {
  header: ['月', '給油回数', '給油量(L)', '金額(円)', '走行距離(km)', '平均燃費(km/L)'],
  formats: ['@', '0', '0.00', '#,##0', '#,##0', '0.00'],
  MONTH_COL: 1,
  PRICE_COL: 4,
};

function writeMonthlySheet_(ss, monthly) {
  const sh = getOrCreateSheet_(ss, APP.SHEETS.MONTHLY);
  const rows = monthly.map((m) => [m.month, m.count, m.liters, m.price, m.distance, blank_(m.kmPerL)]);
  writeTable_(sh, MONTHLY_COLUMNS.header, rows, MONTHLY_COLUMNS.formats);
}
