/**
 * Setup.js
 * 初期セットアップ（シート作成・フォーム作成・トリガー設定）とメニュー。
 * setup() は何度実行しても安全（既にあるものは作り直さない）。
 */

/** スプレッドシートを開いたときにメニューを追加（シンプルトリガー） */
function onOpen() {
  SpreadsheetApp.getUi()
    .createMenu('⛽ 燃費記録')
    .addItem('① 初期セットアップ', 'setup')
    .addSeparator()
    .addItem('再計算・グラフ更新', 'rebuildAll')
    .addItem('整備チェック（今すぐ実行）', 'checkMaintenance')
    .addItem('フォームの整備項目を同期', 'syncFormChoices')
    .addItem('フォームのURLを表示', 'showFormUrl')
    .addSeparator()
    .addItem('（開発用）デモデータを投入', 'insertDemoData')
    .addToUi();
}

/** 初期セットアップ */
function setup() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  ss.setSpreadsheetTimeZone('Asia/Tokyo');

  ensureSettingsSheet_(ss);
  ensureMaintenanceSheet_(ss);

  const form = getOrCreateForm_(ss);
  syncFormChoices();
  installTriggers_(ss);

  refresh_({ notify: false });
  arrangeSheets_(ss);

  notify_(
    'セットアップが完了しました。\n\n' +
      '■ 給油フォーム（スマホのホーム画面に追加すると便利）\n' + form.getPublishedUrl() + '\n\n' +
      '■ 次にやること\n「整備管理」シートの「前回実施日」「前回実施距離」を入力してください。'
  );
}

/** フォームを取得。無ければ作成してこのスプレッドシートに回答を送るよう設定 */
function getOrCreateForm_(ss) {
  const props = PropertiesService.getScriptProperties();
  const id = props.getProperty(APP.PROP_FORM_ID);
  if (id) {
    try {
      return FormApp.openById(id);
    } catch (e) {
      console.log('保存されたフォームが開けないため作り直します: ' + e);
    }
  }

  const form = FormApp.create('給油記録（' + APP.VEHICLE_NAME + '）');
  form.setDescription('給油のたびに入力してください。燃費は満タン給油どうしの間で計算されます。');

  const positive = (help) =>
    FormApp.createTextValidation().setHelpText(help).requireNumberGreaterThan(0).build();

  form.addDateItem().setTitle(APP.Q.DATE).setRequired(true);
  form.addTextItem()
    .setTitle(APP.Q.ODO)
    .setHelpText('メーターの総走行距離（トリップではなくODO）')
    .setRequired(true)
    .setValidation(positive('数値で入力してください（例: 85230）'));
  form.addTextItem()
    .setTitle(APP.Q.LITERS)
    .setHelpText('レシートの給油量（例: 28.45）')
    .setRequired(true)
    .setValidation(positive('数値で入力してください（例: 28.45）'));
  form.addTextItem()
    .setTitle(APP.Q.PRICE)
    .setHelpText('支払った金額（例: 4850）')
    .setRequired(true)
    .setValidation(positive('数値で入力してください（例: 4850）'));
  form.addMultipleChoiceItem()
    .setTitle(APP.Q.FULL)
    .setHelpText('満タンにした場合のみ燃費を計算します')
    .setChoiceValues([APP.FULL_YES, APP.FULL_NO])
    .setRequired(true);
  form.addCheckboxItem()
    .setTitle(APP.Q.MAINT)
    .setHelpText('この給油のタイミングで実施した整備があればチェック（次回目安が自動更新されます）')
    .setChoiceValues(['（整備項目は自動で同期されます）']);
  form.addParagraphTextItem().setTitle(APP.Q.MEMO);

  form.setDestination(FormApp.DestinationType.SPREADSHEET, ss.getId());
  props.setProperty(APP.PROP_FORM_ID, form.getId());

  // 回答シートを分かりやすい名前に変更（名前を変えてもフォームとの連携は維持される）
  SpreadsheetApp.flush();
  const responseSheet = getResponseSheet_(ss);
  if (responseSheet && !ss.getSheetByName(APP.SHEETS.RESPONSES)) {
    responseSheet.setName(APP.SHEETS.RESPONSES);
  }
  return form;
}

/** 整備管理シートの項目名を、フォームのチェックボックスの選択肢に反映する */
function syncFormChoices() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const id = PropertiesService.getScriptProperties().getProperty(APP.PROP_FORM_ID);
  if (!id) {
    notify_('フォームがまだありません。先に「初期セットアップ」を実行してください。');
    return;
  }
  const names = getMaintenanceNames_(ss);
  const item = FormApp.openById(id)
    .getItems(FormApp.ItemType.CHECKBOX)
    .filter((it) => it.getTitle() === APP.Q.MAINT)[0];
  if (!item || names.length === 0) return;
  item.asCheckboxItem().setChoiceValues(names);
}

function showFormUrl() {
  const id = PropertiesService.getScriptProperties().getProperty(APP.PROP_FORM_ID);
  if (!id) {
    notify_('フォームがまだありません。先に「初期セットアップ」を実行してください。');
    return;
  }
  const form = FormApp.openById(id);
  notify_('■ 回答用URL（スマホ用）\n' + form.getPublishedUrl() + '\n\n■ 編集用URL\n' + form.getEditUrl());
}

/** トリガーを（重複しないよう作り直して）設定 */
function installTriggers_(ss) {
  const handlers = ['onFormSubmitHandler', 'checkMaintenance'];
  ScriptApp.getProjectTriggers()
    .filter((t) => handlers.indexOf(t.getHandlerFunction()) >= 0)
    .forEach((t) => ScriptApp.deleteTrigger(t));

  ScriptApp.newTrigger('onFormSubmitHandler').forSpreadsheet(ss).onFormSubmit().create();
  ScriptApp.newTrigger('checkMaintenance').timeBased().everyDays(1).atHour(APP.DAILY_CHECK_HOUR).create();
}

/** 設定シートを（無ければ）作成 */
function ensureSettingsSheet_(ss) {
  let sh = ss.getSheetByName(APP.SHEETS.SETTINGS);
  if (sh) return sh;
  sh = ss.insertSheet(APP.SHEETS.SETTINGS);
  const rows = [['項目', '値', '説明']].concat(SETTINGS_DEF.map((d) => [d.label, d.def, d.note]));
  sh.getRange(1, 1, rows.length, 3).setValues(rows);
  sh.getRange(1, 1, 1, 3).setFontWeight('bold').setBackground('#cfe2f3');
  sh.getRange(2, 2, rows.length - 1, 1).setBackground('#fff2cc'); // 編集する列を黄色に
  sh.setColumnWidth(1, 200);
  sh.setColumnWidth(2, 220);
  sh.setColumnWidth(3, 480);
  return sh;
}

/** シートの並び順を整え、空の初期シートを削除 */
function arrangeSheets_(ss) {
  const order = [APP.SHEETS.DASHBOARD, APP.SHEETS.FUEL, APP.SHEETS.MONTHLY, APP.SHEETS.MAINT, APP.SHEETS.SETTINGS, APP.SHEETS.RESPONSES];
  order.forEach((name, i) => {
    const sh = ss.getSheetByName(name);
    if (!sh) return;
    ss.setActiveSheet(sh);
    ss.moveActiveSheet(i + 1);
  });
  ['シート1', 'Sheet1'].forEach((name) => {
    const sh = ss.getSheetByName(name);
    if (sh && sh.getLastRow() === 0 && ss.getSheets().length > 1) ss.deleteSheet(sh);
  });
  ss.setActiveSheet(ss.getSheetByName(APP.SHEETS.DASHBOARD));
}
