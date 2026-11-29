/**
 * Dashboard.js
 * ダッシュボードシート（集計値＋グラフ）の作成。
 * グラフは毎回作り直すので、データが増えても範囲が自動で追従する。
 */

function updateDashboard_(ss, records, monthly, totals, today) {
  const sh = getOrCreateSheet_(ss, APP.SHEETS.DASHBOARD);
  sh.getCharts().forEach((c) => sh.removeChart(c));
  sh.clear();

  sh.getRange('A1').setValue('⛽ ' + APP.VEHICLE_NAME + ' 燃費ダッシュボード').setFontSize(14).setFontWeight('bold');
  sh.getRange('A2').setValue('最終更新：' + Utilities.formatDate(today, Session.getScriptTimeZone(), 'yyyy/MM/dd HH:mm')).setFontColor('#666666');

  const currentOdo = estimateCurrentOdo(records, today);
  const summary = [
    ['平均燃費(km/L)', blank_(totals.avgKmPerL), '0.00'],
    ['直近の燃費(km/L)', blank_(totals.latestKmPerL), '0.00'],
    ['最高燃費(km/L)', blank_(totals.bestKmPerL), '0.00'],
    ['最低燃費(km/L)', blank_(totals.worstKmPerL), '0.00'],
    ['給油回数', totals.count, '0'],
    ['累計給油量(L)', totals.liters, '#,##0.0'],
    ['累計金額(円)', totals.price, '#,##0'],
    ['平均単価(円/L)', blank_(totals.avgUnitPrice), '0.0'],
    ['記録期間の走行距離(km)', totals.distance, '#,##0'],
    ['推定現在距離(km)', blank_(currentOdo), '#,##0'],
  ];
  const range = sh.getRange(4, 1, summary.length, 2);
  range.setValues(summary.map((r) => [r[0], r[1]]));
  sh.getRange(4, 2, summary.length, 1).setNumberFormats(summary.map((r) => [r[2]]));
  sh.getRange(4, 1, summary.length, 1).setBackground('#f3f3f3');
  range.setBorder(true, true, true, true, true, true, '#cccccc', SpreadsheetApp.BorderStyle.SOLID);
  sh.setColumnWidth(1, 180);
  sh.setColumnWidth(2, 110);

  if (records.length === 0) {
    sh.getRange('D4').setValue('まだ給油記録がありません。フォームから最初の給油を入力してください。');
    return;
  }

  // 燃費の推移（折れ線）：燃費記録シートの「給油日」と「燃費」列を参照
  const fuel = ss.getSheetByName(APP.SHEETS.FUEL);
  const n = records.length + 1; // 見出し行を含む
  const lineChart = sh
    .newChart()
    .setChartType(Charts.ChartType.LINE)
    .addRange(fuel.getRange(1, FUEL_COLUMNS.DATE_COL, n, 1))
    .addRange(fuel.getRange(1, FUEL_COLUMNS.KMPL_COL, n, 1))
    .setMergeStrategy(Charts.ChartMergeStrategy.MERGE_COLUMNS)
    .setNumHeaders(1)
    .setPosition(4, 4, 0, 0)
    .setOption('title', '燃費の推移 (km/L)')
    .setOption('legend', { position: 'none' })
    .setOption('interpolateNulls', true) // 継ぎ足し給油（燃費なし）の行は線でつなぐ
    .setOption('pointSize', 6)
    .setOption('width', 720)
    .setOption('height', 320)
    .build();
  sh.insertChart(lineChart);

  // 月別の燃料費（縦棒）
  const mon = ss.getSheetByName(APP.SHEETS.MONTHLY);
  const m = monthly.length + 1;
  const columnChart = sh
    .newChart()
    .setChartType(Charts.ChartType.COLUMN)
    .addRange(mon.getRange(1, MONTHLY_COLUMNS.MONTH_COL, m, 1))
    .addRange(mon.getRange(1, MONTHLY_COLUMNS.PRICE_COL, m, 1))
    .setMergeStrategy(Charts.ChartMergeStrategy.MERGE_COLUMNS)
    .setNumHeaders(1)
    .setPosition(21, 4, 0, 0)
    .setOption('title', '月別の燃料費 (円)')
    .setOption('legend', { position: 'none' })
    .setOption('width', 720)
    .setOption('height', 300)
    .build();
  sh.insertChart(columnChart);
}
