# ⛽ 燃費記録・整備通知ツール（Google Apps Script）

[![test](https://github.com/sNAGUs256/gas-fuel-tracker/actions/workflows/test.yml/badge.svg)](https://github.com/sNAGUs256/gas-fuel-tracker/actions/workflows/test.yml)

Google フォームで給油を記録するだけで、**燃費の自動計算・推移グラフ・整備時期のメール通知**までを行う GAS 製ツールです。
自分の車（スズキ エブリイバン DA64V）で実運用しています。

<!-- スクリーンショットを docs/images/ に置いて差し替え
![ダッシュボード](docs/images/dashboard.png)
-->

## できること

| 機能 | 内容 |
|---|---|
| 📱 スマホから記録 | Google フォームに「日付・オドメーター・給油量・金額・満タンか」を入力するだけ |
| 📊 燃費の自動計算 | **満タン法**で正確に算出。継ぎ足し給油にも対応。単価(円/L)・燃料費(円/km)も計算 |
| 📈 グラフ・集計 | 燃費推移の折れ線グラフ、月別燃料費の棒グラフ、平均/最高/最低燃費などのダッシュボード |
| 🔧 整備時期の管理 | オイル交換・フィルター・車検など11項目を「距離」と「期間」の早いほうで判定 |
| ✉ メール通知 | 整備時期が近づく／過ぎると毎朝チェックして Gmail に通知（同じ通知を毎日送らない制御つき） |
| ✅ 整備記録もフォームで | 給油時に「実施した整備」にチェックすると、次回目安が自動更新 |

## 仕組み

```mermaid
flowchart LR
  F[Googleフォーム<br>スマホから入力] -->|回答| R[(フォーム回答シート)]
  R -->|onFormSubmit トリガー| G[GAS: refresh_]
  T[毎朝8時<br>時間主導トリガー] --> G
  G --> S1[燃費記録]
  G --> S2[月別集計]
  G --> S3[整備管理]
  G --> D[ダッシュボード<br>グラフ]
  G -->|期限が近い項目| M[Gmail 通知]
```

## 設計上の工夫

- **冪等な再計算**：回答のたびに全データから計算し直す方式。回答シートを手で修正・削除しても、再計算すれば必ず整合した状態に戻る
- **ロジックと I/O の分離**：計算処理（`Calc.js`）は GAS API に依存しない純粋関数にし、**Node.js の自動テスト（13ケース）＋ GitHub Actions** で検証
- **ノーコードで調整可能**：通知先・しきい値・整備サイクルはすべてシート上で変更でき、コードを触らずに運用できる
- **列名ベースの読み込み**：フォーム回答は列位置ではなく見出し名で読むため、質問の追加・並べ替えに強い
- **同時実行対策**：`LockService` で、複数の回答が同時に来ても順番に処理
- **通知の重複防止**：最終通知日を記録し、再通知間隔（初期値7日）内は送らない
- **現在距離の推定**：直近の走行ペースから「今日のオドメーター」を推定し、給油の合間でも距離ベースの整備判定ができる

## 技術スタック

- Google Apps Script（V8 ランタイム）
- Google スプレッドシート / Google フォーム / Gmail（MailApp）
- [clasp](https://github.com/google/clasp) によるローカル開発・Git 管理
- Node.js 標準テストランナー（`node --test`）、GitHub Actions

## ファイル構成

```
.
├── src/                    … clasp push で GAS にアップロードされるコード
│   ├── appsscript.json     … マニフェスト（タイムゾーン等）
│   ├── Config.js           … シート名・フォーム項目・整備項目の初期値
│   ├── Calc.js             … 燃費・整備時期の計算（純粋関数／テスト対象）
│   ├── FuelLog.js          … フォーム回答の読み込みと再計算のメイン処理
│   ├── Maintenance.js      … 整備管理シートの更新とメール通知
│   ├── Dashboard.js        … ダッシュボードとグラフ
│   ├── Setup.js            … 初期セットアップ・フォーム作成・トリガー・メニュー
│   ├── Utils.js            … 共通処理
│   └── Dev.js              … デモデータ投入（動作確認用）
├── tests/calc.test.js      … 計算ロジックのテスト
├── docs/SETUP.md           … セットアップ手順（詳細）
├── docs/PYTHON_TO_GAS.md   … Python 経験者向けの読み方メモ
└── .github/workflows/      … GitHub Actions（自動テスト）
```

## クイックスタート

詳しくは **[docs/SETUP.md](docs/SETUP.md)** を参照してください。

```bash
npm install -g @google/clasp
```

```bash
clasp login
```

```bash
clasp create --type sheets --title "燃費記録 エブリイDA64V" --rootDir src
```

```bash
clasp push
```

スプレッドシートを開き、メニュー「⛽ 燃費記録 → ① 初期セットアップ」を実行すると、フォーム・シート・トリガーがすべて自動で作成されます。

## カスタマイズ

- 車種名・質問文：`src/Config.js` の `APP`
- 整備項目の初期値：`src/Config.js` の `DEFAULT_MAINTENANCE`（運用開始後は「整備管理」シートで直接編集）
- 通知のしきい値：「設定」シート

> 整備サイクルの初期値は一般的な目安です。実際の交換時期は取扱説明書・メンテナンスノートに従ってください。

## ライセンス

MIT
