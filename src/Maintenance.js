/**
 * Maintenance.js
 * 整備管理シートの更新と、整備時期のメール通知。
 *
 * 整備管理シートの列：
 *   A 項目 / B 交換距離(km) / C 交換期間(月) / D 前回実施日 / E 前回実施距離(km)   ← 手入力
 *   F 次回目安距離 / G 次回目安日 / H 残り距離 / I 残り日数 / J 状態 / K 最終通知日 ← 自動
 *   L 備考                                                                        ← 手入力
 */

const MAINT_HEADER = ['項目', '交換距離(km)', '交換期間(月)', '前回実施日', '前回実施距離(km)', '次回目安距離(km)', '次回目安日', '残り距離(km)', '残り日数', '状態', '最終通知日', '備考'];
const MAINT_INPUT_COLS = 5; // A〜E が入力列

/** 状態ごとのセル背景色（キーは Calc.js の STATUS の値） */
function statusColor_(status) {
  const colors = { '期限超過': '#f4cccc', 'まもなく': '#fff2cc', 'OK': '#d9ead3', '未登録': '#efefef' };
  return colors[status] || null;
}

/** 毎日のトリガー／メニューから呼ばれる整備チェック */
function checkMaintenance(e) {
  const notified = refresh_({ notify: true });
  if (!e) {
    // 手動実行のときだけ結果を表示（トリガー実行時はダイアログを出せない）
    notify_(
      notified.length
        ? notified.length + '件の整備通知メールを送信しました：\n' + notified.map((i) => '・' + i.name).join('\n')
        : '通知対象の整備項目はありませんでした（または再通知間隔内です）。'
    );
  }
}

/** 整備管理シートを（無ければ初期値つきで）作成 */
function ensureMaintenanceSheet_(ss) {
  let sh = ss.getSheetByName(APP.SHEETS.MAINT);
  if (sh) return sh;
  sh = ss.insertSheet(APP.SHEETS.MAINT);
  sh.getRange(1, 1, 1, MAINT_HEADER.length).setValues([MAINT_HEADER]).setFontWeight('bold');
  sh.getRange(1, 1, 1, MAINT_INPUT_COLS).setBackground('#cfe2f3'); // 入力列＝青
  sh.getRange(1, MAINT_INPUT_COLS + 1, 1, 6).setBackground('#d9d9d9'); // 自動列＝灰
  sh.getRange(1, 12).setBackground('#cfe2f3');
  sh.setFrozenRows(1);
  sh.setFrozenColumns(1);

  const rows = DEFAULT_MAINTENANCE.map((m) => [m[0], m[1], m[2], '', '', '', '', '', '', '', '', m[3]]);
  sh.getRange(2, 1, rows.length, MAINT_HEADER.length).setValues(rows);

  const n = 200; // 項目を追加しても書式が効くよう多めに
  sh.getRange(2, 2, n, 1).setNumberFormat('#,##0');
  sh.getRange(2, 4, n, 1).setNumberFormat('yyyy/mm/dd');
  sh.getRange(2, 5, n, 2).setNumberFormat('#,##0');
  sh.getRange(2, 7, n, 1).setNumberFormat('yyyy/mm/dd');
  sh.getRange(2, 8, n, 2).setNumberFormat('#,##0');
  sh.getRange(2, 11, n, 1).setNumberFormat('yyyy/mm/dd');
  // 前回実施日には日付以外を入れられないようにする
  sh.getRange(2, 4, n, 1).setDataValidation(
    SpreadsheetApp.newDataValidation().requireDate().setAllowInvalid(false).build()
  );
  sh.getRange(1, 4).setNote('最後に実施した日。フォームで「今回実施した整備」にチェックすると自動更新されます');
  sh.getRange(1, 5).setNote('最後に実施したときのオドメーター。フォームのチェックで自動更新されます');
  sh.autoResizeColumns(1, MAINT_HEADER.length);
  return sh;
}

/** 整備管理シートの項目名一覧（フォームの選択肢に使う） */
function getMaintenanceNames_(ss) {
  const sh = ss.getSheetByName(APP.SHEETS.MAINT);
  if (!sh || sh.getLastRow() < 2) return [];
  return sh
    .getRange(2, 1, sh.getLastRow() - 1, 1)
    .getValues()
    .map((r) => String(r[0]).trim())
    .filter((s) => s !== '');
}

/**
 * 整備管理シートを再計算し、必要ならメール通知する。
 * @return {Object[]} 通知した項目
 */
function updateMaintenance_(ss, records, today, doNotify) {
  const sh = ensureMaintenanceSheet_(ss);
  const last = sh.getLastRow();
  if (last < 2) return [];

  const values = sh.getRange(2, 1, last - 1, MAINT_HEADER.length).getValues();
  let items = values
    .map((row, i) => ({
      rowIndex: i,
      name: String(row[0]).trim(),
      intervalKm: toNumber(row[1]),
      intervalMonths: toNumber(row[2]),
      lastDate: toDate_(row[3]),
      lastOdo: toNumber(row[4]),
      lastNotified: toDate_(row[10]),
    }))
    .filter((it) => it.name !== '');

  items = applyMaintenanceRecords(items, records); // フォームのチェックを反映
  const settings = readSettings_(ss);
  const currentOdo = estimateCurrentOdo(records, today);
  const threshold = { km: settings.notifyKm, days: settings.notifyDays };

  const toNotify = [];
  items.forEach((it) => {
    Object.assign(it, calcMaintenanceStatus(it, currentOdo, today, threshold));
    if (doNotify && shouldNotify(it.status, it.lastNotified, today, settings.renotifyDays)) {
      toNotify.push(it);
    }
  });

  if (toNotify.length) {
    sendMaintenanceMail_(ss, settings, toNotify, currentOdo);
    toNotify.forEach((it) => (it.lastNotified = today));
  }

  // D〜K 列を書き戻す（行ごと。空行はスキップされているので rowIndex で位置を合わせる）
  const out = values.map((row) => row.slice(3, 11));
  const colors = values.map(() => [null]);
  items.forEach((it) => {
    out[it.rowIndex] = [
      blank_(it.lastDate),
      blank_(it.lastOdo),
      blank_(it.nextOdo),
      blank_(it.nextDate),
      blank_(it.remainingKm),
      blank_(it.remainingDays),
      it.status,
      blank_(it.lastNotified),
    ];
    colors[it.rowIndex] = [statusColor_(it.status)];
  });
  sh.getRange(2, 4, out.length, 8).setValues(out);
  sh.getRange(2, 10, colors.length, 1).setBackgrounds(colors);
  return toNotify;
}

/** 整備通知メールを送る */
function sendMaintenanceMail_(ss, settings, items, currentOdo) {
  const to = settings.email || Session.getEffectiveUser().getEmail();
  const names = items.map((i) => i.name);
  const subject =
    '【整備通知】' + APP.VEHICLE_NAME + '：' + names.slice(0, 3).join('・') + (names.length > 3 ? ' ほか' : '');

  const odoText = currentOdo !== null ? currentOdo.toLocaleString() + ' km（推定）' : '不明';
  const describe = (i) => {
    const parts = [];
    if (i.remainingKm !== null) {
      parts.push(i.remainingKm > 0 ? 'あと ' + i.remainingKm.toLocaleString() + ' km' : Math.abs(i.remainingKm).toLocaleString() + ' km 超過');
    }
    if (i.remainingDays !== null) {
      parts.push(i.remainingDays > 0 ? 'あと ' + i.remainingDays + ' 日（' + formatDate_(i.nextDate) + '）' : Math.abs(i.remainingDays) + ' 日超過（' + formatDate_(i.nextDate) + '）');
    }
    return parts.join(' / ');
  };

  const textLines = items.map((i) => '■ ' + i.name + '［' + i.status + '］ ' + describe(i));
  const body = [
    APP.VEHICLE_NAME + ' の整備時期が近づいています。',
    '現在の走行距離：' + odoText,
    '',
    textLines.join('\n'),
    '',
    '実施したら、次回の給油フォームで「今回実施した整備」にチェックするか、',
    '整備管理シートの「前回実施日・前回実施距離」を更新してください。',
    ss.getUrl(),
  ].join('\n');

  const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const rowsHtml = items
    .map(
      (i) =>
        '<tr><td style="padding:6px;border:1px solid #ccc">' + esc(i.name) +
        '</td><td style="padding:6px;border:1px solid #ccc;background:' + (statusColor_(i.status) || '#fff') + '">' + esc(i.status) +
        '</td><td style="padding:6px;border:1px solid #ccc">' + esc(describe(i)) + '</td></tr>'
    )
    .join('');
  const htmlBody =
    '<p>' + esc(APP.VEHICLE_NAME) + ' の整備時期が近づいています。<br>現在の走行距離：' + esc(odoText) + '</p>' +
    '<table style="border-collapse:collapse"><tr><th style="padding:6px;border:1px solid #ccc">項目</th><th style="padding:6px;border:1px solid #ccc">状態</th><th style="padding:6px;border:1px solid #ccc">目安</th></tr>' +
    rowsHtml + '</table>' +
    '<p>実施したら、次回の給油フォームで「今回実施した整備」にチェックするか、整備管理シートを更新してください。</p>' +
    '<p><a href="' + ss.getUrl() + '">スプレッドシートを開く</a></p>';

  MailApp.sendEmail({ to: to, subject: subject, body: body, htmlBody: htmlBody, name: APP.TITLE });
}
