# SlopShield

**低品質なプルリクエストに時間を奪われるのを止めよう。**

SlopShieldは、GitHubに届く全てのPRを自動でスコアリングするGitHub Appです。
メンテナーは質の高いPRから優先的にレビューでき、低品質なPRは自動でドラフトに変換されます。

> SlopShieldは「AIが書いたかどうか」を判定するツールではありません。AIを使っていても、質が高ければ高スコアになります。

---

## 使い方（3ステップ）

### 1. GitHub App をインストール

[GitHub Marketplace](https://github.com/apps/slopshield) から SlopShield をインストールします。

- 「Install」をクリック
- 対象のアカウント/Organization を選択
- 「All repositories」または特定のリポジトリを選択
- 「Install」をクリック

これだけで設定完了です。設定ファイルは不要で、すぐに動き始めます。

### 2. PR を作成する

インストールしたリポジトリで PR を作成すると、SlopShield が自動で分析を開始します。
通常 2〜5秒で完了します（CI とは別に動くので、CI が遅くなることはありません）。

### 3. 結果を確認する

PR に以下のようなコメントが投稿されます:

```
## SlopShield Quality Report

Score: 45/100 | Review | Complexity: simple (~10 min review)

### Analysis Breakdown
| Signal    | Result | Impact        |
|-----------|--------|---------------|
| Description | OK   | 206 chars     |
| Linked Issue | NG  | Not found     |
| Tests       | OK   | +10           |
| ...         |      |               |

### Security Findings (2)
| Severity | File           | Pattern          | Match                |
|----------|----------------|------------------|----------------------|
| CRITICAL | src/config.js  | hardcoded-secret | password = "abc123"  |
| HIGH     | src/utils.js   | eval-usage       | eval(                |

### Suggestions
- [ ] Link a related issue using 'Fixes #123'
- [ ] Remove hardcoded secrets -- use environment variables
```

---

## スコアの見方

| ティア | スコア | 意味 |
|--------|--------|------|
| Pass   | 85点以上 | 高品質。最低限のレビューで OK |
| Review | 40〜84点 | 普通。提案事項を確認してレビュー |
| Flag   | 20〜39点 | 品質に懸念あり。慎重にレビュー |
| Hold   | 20点未満 | 自動でドラフトに変換。大幅な改善が必要 |

---

## 何を分析するのか

### セキュリティパターン検出

PR に追加されたコードから、危険なパターンを自動検出します。

| 深刻度 | パターン | 例 |
|--------|----------|-----|
| 重大 | ハードコードされた秘密情報 | `password = "super_secret"` |
| 重大 | AWS アクセスキー | `AKIAIOSFODNN7EXAMPLE` |
| 重大 | 秘密鍵 | `-----BEGIN RSA PRIVATE KEY-----` |
| 高 | eval() の使用 | `eval(userInput)` |
| 高 | innerHTML への代入 | `el.innerHTML = data` |
| 高 | SQL 文字列結合 | `"SELECT * FROM " + req.params.id` |
| 中 | CORS ワイルドカード | `Access-Control-Allow-Origin: *` |
| 低 | ESLint 一括無効化 | `// eslint-disable` |

テストファイルや `process.env` の参照は自動で除外されます（偽陽性フィルタ）。

### 依存関係リスク検出

新しいパッケージが追加された場合、以下をチェックします:

- **タイポスクワッティング**: `lodahs`（`lodash` のタイポ）のような偽パッケージ
- **ダウンロード数が極端に少ない**: 週間100件未満
- **新しすぎるパッケージ**: 公開から30日未満
- **install スクリプト**: `postinstall` 等の自動実行スクリプトがある
- **バージョン未固定**: `*` や `latest` の使用

npm パッケージはレジストリ API で実際に検証します。

### 破壊的変更の検知

公開 API ファイル（`.d.ts`, `index.ts`, `main.ts`）で以下を検出します:

- エクスポートの削除
- 関数シグネチャの変更（必須パラメータの追加）
- PR 説明文に「breaking change」の記載がない場合は警告

### 差分の複雑度

全ての PR に複雑度レーティングが付きます:

| カテゴリ | レビュー推定時間 |
|----------|------------------|
| trivial（些細） | 約5分 |
| simple（単純） | 約10分 |
| moderate（中程度） | 約20分 |
| complex（複雑） | 約40分 |
| major（大規模） | 60分以上 |

### 静的分析

| チェック項目 | 内容 |
|-------------|------|
| PR 説明文 | 説明があるか、十分な長さか |
| Issue リンク | 関連 Issue が参照されているか |
| テスト | テストファイルの変更が含まれているか |
| コミットメッセージ | 具体的か（「Update file.ts」のような汎用メッセージでないか） |
| コードスタイル | リポジトリの既存スタイルと一致しているか |
| ボイラープレート | 自動生成コメントが残っていないか |

### コンテキスト分析（Pro）

LLM を使って、コントリビューターがコードベースを本当に理解しているかを評価します:

- コードベースへの理解度
- 実在する問題を解決しているか
- 存在しない API を参照していないか（ハルシネーション検出）
- 架空のバグを修正していないか

### 信頼スコア（Pro）

コントリビューターの履歴を追跡し、信頼レベルを構築します:

| レベル | 条件 | 扱い |
|--------|------|------|
| Level 0（未知） | 新規アカウント | フル分析 |
| Level 1（認知） | 質の高い Issue を報告済み | 通常分析 |
| Level 2（信頼） | 3回以上の PR マージ実績 | ドラフトゲート免除 |
| Level 3（コア） | リポジトリのコラボレーター | ドラフトゲート免除 |

---

## カスタマイズ

リポジトリのルートに `.slopshield.yml` を作成すると動作をカスタマイズできます。
**設定ファイルがなくても動作します**（デフォルト設定が適用されます）。

```yaml
version: 1

# 分析の有効/無効
analysis:
  static: true       # 静的分析（常に有効）
  context: true      # LLM コンテキスト分析（Pro のみ）
  trust: true        # 信頼スコア（Pro のみ）

# スコア閾値とアクション
actions:
  auto_approve_threshold: 85   # この点数以上で自動承認
  flag_threshold: 40            # この点数未満でフラグ
  hold_threshold: 20            # この点数未満でドラフト化
  gatekeeper_enabled: true      # 低品質 PR を自動でドラフトに変換
  gatekeeper_threshold: 60      # ゲートキーパーの閾値

# 除外設定
exclude:
  users: ["dependabot", "renovate"]   # これらのユーザーをスキップ
  paths: ["**/migrations/**"]          # これらのパスをスキップ
  labels: ["skip-slopshield"]          # このラベルが付いた PR をスキップ

# ルール
rules:
  require_linked_issue: false            # Issue リンクを必須にするか
  require_tests_for_code_changes: true   # コード変更時にテストを必須にするか
  max_files_changed: 50                  # 変更ファイル数の上限
  require_description_min_length: 50     # 説明文の最低文字数

# セキュリティ検出
security:
  enabled: true                          # セキュリティスキャンの有効/無効
  ignore_patterns: []                    # 無視するパターン（例: ["eslint-disable"]）

# 通知（Pro）
notifications:
  slack:
    webhook_url: "https://hooks.slack.com/services/..."
  discord:
    webhook_url: "https://discord.com/api/webhooks/..."
  notify_on: ["flag", "hold"]            # 通知を送るティア
```

---

## コマンド

SlopShield のコメントに返信する形で、以下のコマンドが使えます:

| コマンド | 権限 | 内容 |
|---------|------|------|
| `/slopshield approve` | メンテナー | 評価が正しいことを記録 |
| `/slopshield wrong [理由]` | メンテナー | 評価が間違っていることを報告（精度改善に反映） |
| `/slopshield rerun` | メンテナー | PR を再分析 |
| `/slopshield vouch @user` | メンテナー | ユーザーを信頼済みにする（Pro） |
| `/slopshield unvouch @user` | メンテナー | 信頼を取り消す（Pro） |

---

## 通知

Slack や Discord に低品質 PR や直接プッシュの通知を送ることができます。

`.slopshield.yml` に以下を追加:

```yaml
notifications:
  slack:
    webhook_url: "https://hooks.slack.com/services/YOUR/WEBHOOK/URL"
  notify_on: ["flag", "hold"]
```

**検出される通知:**
- Flag/Hold ティアの PR が作成された時
- main/master ブランチに PR を経由せず直接プッシュされた時

---

## 料金

| | Free | Pro（$9/月） |
|--|------|-------------|
| 静的分析 | OK | OK |
| セキュリティ検出 | OK | OK |
| 依存関係リスク検出 | OK | OK |
| 破壊的変更検知 | OK | OK |
| 複雑度分析 | OK | OK |
| コンテキスト分析（LLM） | | OK |
| 信頼スコア | | OK |
| フィードバック学習 | | OK |
| 月間 PR 数 | 50件 | 無制限 |
| Slack/Discord 通知 | | OK |

---

## よくある質問

**Q: AI で書いた PR はブロックされますか？**
A: いいえ。SlopShield は「誰が書いたか」ではなく「品質」を評価します。AI で書いた高品質な PR は高スコアになります。

**Q: CI が遅くなりますか？**
A: いいえ。SlopShield は Webhook として動作し、CI パイプラインとは独立しています。分析は通常 2〜5秒で完了します。

**Q: スコアを上書きできますか？**
A: はい。`/slopshield wrong [理由]` で間違った評価を報告できます。このフィードバックはリポジトリ固有の精度改善に反映されます。

**Q: セキュリティ検出の偽陽性が出たら？**
A: テストファイル、環境変数参照（`process.env`）、プレースホルダー値は自動で除外されます。特定のパターンを無視したい場合は `.slopshield.yml` の `security.ignore_patterns` で設定できます。

**Q: データは何を保存していますか？**
A: 分析結果（スコア、シグナル、提案）のみ保存します。ソースコードは一切保存しません。

---

## セルフホスティング

SlopShield はオープンソースで、自分のインフラにデプロイできます。
詳細は [SELF-HOST.md](SELF-HOST.md) を参照してください。

```bash
git clone https://github.com/slopshield/slopshield
cd slopshield
npm install
npx wrangler deploy
```

必要なインフラ:
- **Cloudflare Workers**（無料枠で十分）
- **Turso**（SQLite データベース、無料枠あり）
- **GitHub App**（自分で作成）
