# 日商簿記2級 CBT対策アプリ (`boki2-cbt-app`)

日商簿記2級ネット試験（CBT方式）に完全対応した、ブラウザだけで完結する学習・模擬試験Webアプリです。ビルド不要の静的Webアプリ（HTML / Vanilla CSS / Vanilla JS）として構成されており、GitHub Pagesでの公開やローカルでの直接起動にそのまま対応しています。

## 主な機能

### 1. CBT模擬試験モード（90分・100点満点・2回分収録）
- **本試験と同一の5大問・配点構成**
  - 第1問：商業簿記 仕訳問題（5問 × 4点 = 20点）
  - 第2問：商業簿記 個別論点（有価証券・固定資産 / 連結財務諸表：20点）
  - 第3問：商業簿記 財務諸表作成（損益計算書 / 貸借対照表：20点）
  - 第4問：工業簿記 仕訳（12点）＋ 総合・個別原価計算（16点）= 28点
  - 第5問：工業簿記 標準原価差異分析 / 直接原価計算・CVP分析（12点）
- **CBT本番UIの再現**
  - 90分カウントダウンタイマー（残り10分で警告表示・時間切れ自動採点）
  - 大問ナビゲーションタブ（回答進捗・見直しフラグ件数を表示）
  - 「あとで見直す」フラグ機能
  - 勘定科目プルダウン選択＋金額自動カンマ整形＋リアルタイム貸借一致チェック
  - 試験終了後の即時採点・合否判定（70点以上合格）・大問別スコア・全問解説レビュー

### 2. 分野別トレーニングモード（全27問）
- **商業簿記（15問）**：償却原価法、圧縮記帳、200%定率法期中売却、リース会計、税効果会計、外貨建取引、純資産（増資・配当・準備金積立上限）、クレジット売掛金、役務収益・契約負債、ソフトウェア、連結会計、銀行勘定調整表、棚卸減耗損・商品評価損、株主資本等変動計算書
- **工業簿記（12問）**：材料費・労務費の消費、製造間接費予定配賦・配賦差異、製品完成・販売、標準原価計算、単純総合原価計算（平均法・先入先出法・減損）、個別原価計算、部門別計算（直接配賦法）、差異分析、直接原価計算・CVP分析
- **苦手問題フィルター**：直近で誤答した問題だけを抽出して集中復習可能

### 3. 簿記試験向け内蔵ユーティリティ
- **フローティング簿記用電卓**：ドラッグ移動・テンキー入力・`M+` / `M-` / `MR` / `MC` / `GT` / `00` / `+/-` / 結果コピー対応
- **計算用紙メモパッド**：T勘定・ボックス図・シュラッター図のメモ用（ブラウザに自動保存）

### 4. 成績・弱点分析（LocalStorage自動保存）
- 分野別の習得問題数・通算正答率バー
- CBT模擬試験の受験履歴（日時・スコア・合否・所要時間・大問別内訳）

## ディレクトリ構成

```text
boki2-cbt-app/
├── streamlit_app.py            # Streamlit エントリーポイント（HTML/CSS/JS自動インライン配信）
├── requirements.txt            # Streamlit 依存パッケージ定義
├── .streamlit/
│   └── config.toml             # Streamlit テーマ・ツールバー設定
├── index.html                  # メインHTML（画面・フローティング電卓・計算メモ）
├── css/
│   └── style.css               # デザインシステム・レスポンシブスタイル
├── js/
│   ├── app.js                  # 試験エンジン・採点・UI制御
│   ├── calculator.js           # 簿記用フローティング電卓
│   ├── storage.js              # LocalStorage永続化管理（iframeフォールバック付き）
│   └── data/
│       ├── questions_shogyo.js # 商業簿記 分野別問題（15問）
│       ├── questions_kogyo.js  # 工業簿記 分野別問題（12問）
│       └── mock_exams.js       # CBT模擬試験フルセット（2回分・各100点）
├── scripts/
│   └── verify_data.mjs         # 全問題の貸借一致・配点整合性検証スクリプト
├── LICENSE
└── README.md
```

## 使い方

### Streamlit で起動する（ローカル）
```bash
git clone https://github.com/Wantarot/boki2-cbt-app.git
cd boki2-cbt-app
pip install -r requirements.txt
streamlit run streamlit_app.py
```

### Streamlit Community Cloud に取り込んで公開する
1. [Streamlit Community Cloud](https://share.streamlit.io/) に GitHub アカウントでログイン
2. **Create app** → **Yup, I have an app** を選択
3. 以下を指定して **Deploy!** をクリック：
   - **Repository**: `Wantarot/boki2-cbt-app`
   - **Branch**: `main`
   - **Main file path**: `streamlit_app.py`

### 静的HTMLとしてローカルで開く
`index.html` をそのままブラウザで開くことでも動作します。

```bash
python3 -m http.server 8000
```

### 問題データの整合性チェック（開発者向け）
収録された全仕訳問題の貸借一致・プルダウン科目整合性・模擬試験の配点合計100点を自動検証できます。

```bash
node scripts/verify_data.mjs
```

### GitHub Pages で公開する
GitHubリポジトリの **Settings → Pages → Build and deployment** で、Source に `Deploy from a branch`、Branch に `main` / `/ (root)` を選択して保存すると、数分でWeb公開されます。

## ライセンス

MIT License
