# pr-lens

GitHub の PR ページを「レンズ越しに」見る Chrome 拡張機能。docs / test / Unity アセットなど無視したいパスを設定すると、diffstat からの除外表示・Viewed の自動チェックを行い、ショートカットで diffstat 付きの Markdown リンクをコピーできる。

```
[+99 -99] [feat: hogeを変更](https://github.com/owner/repo/pull/123)
```

## インストール

1. このリポジトリを clone する
2. `chrome://extensions` (Arc も同じ URL) を開き、デベロッパーモードを ON にする
3. 「パッケージ化されていない拡張機能を読み込む」で clone したディレクトリを指定する

## 使い方

PR ページ (どのタブでも可) で `⌘+Shift+L` (Windows/Linux: `Ctrl+Shift+L`) を押すと、コピー結果が右下にトースト表示される。

- private リポジトリにも対応 (ブラウザのセッション Cookie で diff を取得)
- diffstat は PR の `.diff` を直接カウントする (無視パスを設定していなければ UI の表示と一致する)

## 無視するディレクトリ

無視するパスは、Surfingkeys と同様に **設定ファイルの URL** をオプションページ (`chrome://extensions` → 詳細 → 拡張機能のオプション) で指定して読み込む。dotfiles に置いた JSON を `file://` で指すか、raw URL を指定する。5 分ごと・起動時に再読み込みされ、オプションページの「保存して再読み込み」で即時反映できる。

```json
{ "ignorePatterns": ["docs/", "**/test/", "*.md"] }
```

- 照合は gitignore 準拠: `docs/` はどの階層の docs も対象、`/docs/` はルート直下のみ、`*.md` は全階層の .md
- `file://` を使う場合は拡張の詳細で「ファイルの URL へのアクセスを許可する」を ON にする
- 未設定時のデフォルトは `docs/`, `test/`, `tests/`

- 先頭一致。`**/test/` で任意階層、`*.md` のようなワイルドカードも可
- 一致したファイルは diffstat のカウントから除外される
- Files changed タブでは一致したファイルの Viewed が自動でチェックされる (手動で外した分は再チェックしない)
- PR ページ上の diffstat (`+X −Y`) は除外後の値に書き換えられ、ホバーすると元の値と除外分が表示される

## Arc での注意

Arc は拡張機能の `chrome.commands` ショートカットを自前のキー処理層で握るため、そのままでは発火しないことがある。本拡張は content script 側でも `keydown` を直接捕捉しているため通常はそのまま動くが、`chrome://extensions/shortcuts` でショートカットを「グローバル」に設定すると `chrome.commands` 経路も有効になる。

## 仕組み

- `background.js`: `chrome.commands` の受信と、`patch-diff.githubusercontent.com` へリダイレクトされる `.diff` の Cookie 付き fetch (ページの CSP を回避するため background で実行)、設定ファイル URL の定期取り込み (`chrome.alarms`)
- `ignore.js`: 除外パターンの読み込み (`chrome.storage.local`) と glob 照合
- `content.js`: `keydown` 捕捉、PR タイトル取得 (DOM → `document.title` フォールバック)、diff 行カウント、クリップボード書き込み (`navigator.clipboard` → `execCommand` フォールバック)、トースト表示

## 制約

- 数万行規模の巨大 PR では GitHub が `.diff` の生成を打ち切ることがあり、取得に失敗する場合がある
