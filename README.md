# gh-pr-link-copier

GitHub の PR ページでショートカットを押すと、diffstat 付きの Markdown リンクをクリップボードにコピーする Chrome 拡張機能。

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
- diffstat は PR の `.diff` を直接カウントするため、UI の表示と一致する

## Arc での注意

Arc は拡張機能の `chrome.commands` ショートカットを自前のキー処理層で握るため、そのままでは発火しないことがある。本拡張は content script 側でも `keydown` を直接捕捉しているため通常はそのまま動くが、`chrome://extensions/shortcuts` でショートカットを「グローバル」に設定すると `chrome.commands` 経路も有効になる。

## 仕組み

- `background.js`: `chrome.commands` の受信と、`patch-diff.githubusercontent.com` へリダイレクトされる `.diff` の Cookie 付き fetch (ページの CSP を回避するため background で実行)
- `content.js`: `keydown` 捕捉、PR タイトル取得 (DOM → `document.title` フォールバック)、diff 行カウント、クリップボード書き込み (`navigator.clipboard` → `execCommand` フォールバック)、トースト表示

## 制約

- 数万行規模の巨大 PR では GitHub が `.diff` の生成を打ち切ることがあり、取得に失敗する場合がある
