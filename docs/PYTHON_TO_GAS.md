# Python 経験者向け：このコードを読むための JavaScript(GAS) メモ

GAS は JavaScript（V8）で動きます。このリポジトリで使っている書き方を Python と対応させました。

| JavaScript (GAS) | Python | 補足 |
|---|---|---|
| `const x = 1;` / `let y = 2;` | `x = 1` | `const` は再代入不可、`let` は再代入可。`var` は使わない |
| `function f(a, b) { return a + b; }` | `def f(a, b): return a + b` | |
| `(a) => a * 2` | `lambda a: a * 2` | アロー関数。複数行も書ける |
| `arr.map((x) => x * 2)` | `[x * 2 for x in arr]` | |
| `arr.filter((x) => x > 0)` | `[x for x in arr if x > 0]` | |
| `arr.forEach((x) => {...})` | `for x in arr: ...` | |
| `arr.indexOf(v) >= 0` | `v in arr` | |
| `obj.key` / `obj['key']` | `d['key']` | JS のオブジェクト ≒ Python の dict |
| `Object.assign({}, a, b)` | `{**a, **b}` | 浅いコピー＋マージ |
| `null` / `undefined` | `None` | JS は「空」が2種類ある |
| `===` / `!==` | `==` / `!=` | JS では `==` ではなく必ず `===` を使う |
| `'a' + 1` → `'a1'` | `'a' + str(1)` | JS は勝手に文字列化するので注意 |
| `NaN`（数値に変換できない） | `float('nan')` | `isNaN(x)` で判定 |
| `try { } catch (e) { } finally { }` | `try: / except: / finally:` | |
| `new Date(2026, 0, 31)` | `datetime(2026, 1, 31)` | **JS の月は 0 始まり**（0=1月） |

## GAS 特有のポイント

- **全ファイルが1つの空間を共有**：`Calc.js` で定義した関数は `FuelLog.js` から import なしで呼べます（Python のようなモジュール分割はない）
- **関数名の末尾 `_`**：`refresh_()` のように `_` で終わる関数は GAS のメニュー「実行」一覧に表示されない（＝内部用）。Python の `_private` の慣習に近い
- **トリガー**：「フォーム送信時」「毎日8時」などに関数を自動実行する仕組み。`installTriggers_()` で登録
- **シートの読み書きは `getValues()` / `setValues()` でまとめて**：1セルずつ読み書きすると非常に遅いので、2次元配列（Python の list of list）で一括処理するのが定石
- **`Calc.js` だけは Node.js でテスト可能**：GAS の API を使っていないため。`pytest` の代わりに Node 標準の `node --test` を使っています
