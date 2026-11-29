/**
 * Dev.js
 * 動作確認・スクリーンショット撮影用のデモデータ投入。
 * ⚠ 本番データの入ったスプレッドシートでは実行しないこと（テスト用コピーで使う）。
 */

function insertDemoData() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sh = getResponseSheet_(ss);
  if (!sh) {
    notify_('先に「初期セットアップ」を実行してください。');
    return;
  }
  try {
    const ui = SpreadsheetApp.getUi();
    const ans = ui.alert('デモデータを「' + sh.getName() + '」に追加します。よろしいですか？', ui.ButtonSet.OK_CANCEL);
    if (ans !== ui.Button.OK) return;
  } catch (e) {
    // エディタから実行した場合は確認なしで続行
  }

  const header = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0].map(String);
  const idx = (t) => header.indexOf(t);

  // 再現性のある疑似乱数（毎回同じデモデータになる）
  let seed = 42;
  const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);

  const rows = [];
  let odo = 85000;
  let lastOil = odo;
  let deficit = 0; // 継ぎ足しで入れきれなかった分（次の満タン時に入る）
  const date = new Date();
  date.setMonth(date.getMonth() - 10);
  for (let i = 0; i < 24; i++) {
    const km = Math.round(330 + rand() * 120);
    odo += km;
    date.setDate(date.getDate() + 10 + Math.floor(rand() * 6));
    const full = i % 7 !== 3; // ときどき継ぎ足し
    const kmPerL = 13 + rand() * 3.5 - (date.getMonth() <= 1 || date.getMonth() === 11 ? 1.2 : 0); // 冬は少し悪化
    const used = km / kmPerL;
    const liters = full ? Math.round((used + deficit) * 100) / 100 : 10;
    deficit = full ? 0 : deficit + used - 10;
    const unit = 168 + Math.round(rand() * 12);
    const maint = odo - lastOil >= 5000 ? 'エンジンオイル' : '';
    if (maint) lastOil = odo;

    const row = new Array(header.length).fill('');
    row[0] = new Date();
    row[idx(APP.Q.DATE)] = new Date(date);
    row[idx(APP.Q.ODO)] = odo;
    row[idx(APP.Q.LITERS)] = liters;
    row[idx(APP.Q.PRICE)] = Math.round(liters * unit);
    row[idx(APP.Q.FULL)] = full ? APP.FULL_YES : APP.FULL_NO;
    if (idx(APP.Q.MAINT) >= 0) row[idx(APP.Q.MAINT)] = maint;
    rows.push(row);
  }
  sh.getRange(sh.getLastRow() + 1, 1, rows.length, header.length).setValues(rows);
  rebuildAll();
}
