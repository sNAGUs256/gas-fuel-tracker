/**
 * Utils.js
 * シート操作などの小さな共通処理。
 */

/** シートを取得。無ければ作成する */
function getOrCreateSheet_(ss, name) {
  return ss.getSheetByName(name) || ss.insertSheet(name);
}

/**
 * 表を丸ごと書き直す（見出し＋データ）。
 * @param {GoogleAppsScript.Spreadsheet.Sheet} sh
 * @param {string[]} header
 * @param {Array[]} rows
 * @param {string[]=} formats 列ごとの表示形式（例: '#,##0'）。'@' は文字列扱い
 */
function writeTable_(sh, header, rows, formats) {
  sh.clearContents();
  const width = header.length;
  sh.getRange(1, 1, 1, width)
    .setValues([header])
    .setFontWeight('bold')
    .setBackground('#cfe2f3');
  sh.setFrozenRows(1);

  const height = Math.max(rows.length, 1);
  if (formats) {
    // 値を入れる前に表示形式を設定（'@' の列が日付に自動変換されるのを防ぐ）
    sh.getRange(2, 1, height, width).setNumberFormats(
      Array.from({ length: height }, () => formats)
    );
  }
  if (rows.length) {
    sh.getRange(2, 1, rows.length, width).setValues(rows);
  }
}

/** null / undefined / NaN を空欄に */
function blank_(v) {
  if (v === null || v === undefined) return '';
  if (typeof v === 'number' && isNaN(v)) return '';
  return v;
}

/** セルの値を Date に（日付でなければ null） */
function toDate_(v) {
  if (v instanceof Date) return isNaN(v.getTime()) ? null : v;
  if (v === '' || v === null || v === undefined) return null;
  const d = new Date(String(v).replace(/-/g, '/'));
  return isNaN(d.getTime()) ? null : d;
}

function formatDate_(d) {
  return d ? Utilities.formatDate(d, Session.getScriptTimeZone(), 'yyyy/MM/dd') : '-';
}

/**
 * ダイアログで知らせる。スクリプトエディタから実行したとき等 UI が使えない場合はログに出す。
 */
function notify_(message) {
  try {
    SpreadsheetApp.getUi().alert(message);
  } catch (e) {
    console.log(message);
  }
}

/** 「設定」シートを読み込んで {email, notifyKm, ...} を返す */
function readSettings_(ss) {
  const sh = ss.getSheetByName(APP.SHEETS.SETTINGS);
  const map = {};
  if (sh && sh.getLastRow() >= 2) {
    sh.getRange(2, 1, sh.getLastRow() - 1, 2)
      .getValues()
      .forEach((row) => {
        map[String(row[0]).trim()] = row[1];
      });
  }
  const s = {};
  SETTINGS_DEF.forEach((d) => {
    const v = map[d.label];
    s[d.key] = v === '' || v === null || v === undefined ? d.def : v;
  });
  s.notifyKm = toNumber(s.notifyKm);
  s.notifyDays = toNumber(s.notifyDays);
  s.renotifyDays = toNumber(s.renotifyDays);
  s.email = String(s.email || '').trim();
  return s;
}
