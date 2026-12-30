# TEEDA 成績分析ダッシュボード：第三者ライセンス

ライブラリ本体と以下の全文ライセンス・NOTICEを同梱しています。配布用ZIPの `files/vendor/` に全文、`files/licenses/` にこの案内があります。

アプリ本体のMITライセンスは、以下の第三者ライブラリのライセンスを置き換えるものではありません。各ライブラリには、それぞれの全文ライセンスとNOTICEが適用されます。

| Component | Version | License | Included notices |
| --- | --- | --- | --- |
| Apache ECharts | 6.1.0 | Apache-2.0; bundled BSD-3-Clause components listed below | `../vendor/echarts.LICENSE`, `../vendor/echarts.NOTICE` |
| d3-derived code in Apache ECharts | Included in ECharts 6.1.0 | BSD-3-Clause | `../vendor/echarts.LICENSE-d3` |
| ZRender (bundled in Apache ECharts) | 6.1.0 | BSD-3-Clause | `../vendor/zrender.LICENSE` |
| SheetJS Community Edition | 0.20.3 | Apache-2.0 | `../vendor/sheetjs.LICENSE` |
| ExcelJS (browser distribution) | 4.4.0 | MIT and bundled dependency notices | `../vendor/exceljs.LICENSE`, `../vendor/exceljs.BUNDLED-LICENSES.txt` |

Apache ECharts: Copyright 2017–2026 The Apache Software Foundation. The original distribution header, LICENSE and NOTICE are retained. [Release source](https://github.com/apache/echarts/tree/6.1.0).

d3-derived code: Copyright 2010–2016 Mike Bostock. ECharts の LICENSE が参照する d3 由来コードの BSD-3-Clause ライセンス全文を、ECharts 6.1.0 の [licenses/LICENSE-d3](https://github.com/apache/echarts/blob/6.1.0/licenses/LICENSE-d3) から変更せず `echarts.LICENSE-d3` として同梱しています。単独の d3 ライブラリを追加しているわけではありません。

ZRender: Copyright (c) 2017, Baidu Inc. ECharts 6.1.0 のブラウザバンドルに含まれる ZRender 6.1.0 には、ECharts の Apache-2.0 とは別に BSD-3-Clause が適用されます。[ZRender 6.1.0 の LICENSE](https://github.com/ecomfe/zrender/blob/6.1.0/LICENSE) 全文を変更せず `zrender.LICENSE` として同梱しています。

SheetJS CE: Copyright SheetJS LLC and contributors. The original distribution header is retained. [Official standalone distribution](https://docs.sheetjs.com/docs/getting-started/installation/standalone/).

ExcelJS: Copyright Guyon Roche and contributors. The unmodified browser distribution writes the template formatting, validation and frozen panes. Its original notices are retained, and dependency license texts are included separately. [Release source](https://github.com/exceljs/exceljs/tree/v4.4.0).

ライブラリは同梱されており、実行時にCDNから取得しません。

ExcelJS 4.4.0 の公式 npm browser bundle とバイト一致を確認しています。内蔵 JSZip は **3.10.1**（ライセンス選択 MIT）、core-js は **3.33.0**（MIT）です。実行時の依存解決結果ではなく、配布バンドルのヘッダー・ソースマップ・ソース本文を確認しています。依存ライセンス全文は `exceljs.BUNDLED-LICENSES.txt` を参照してください。

ECharts 6.1.0 は Lines 系列の tooltip に関する既知修正を含みます（[Apache の告知](https://lists.apache.org/thread/1g6xk7gd9vg1c6zyqqt2lnko10zomc3o)、[修正](https://github.com/apache/echarts/pull/21608)）。本アプリがその発生条件に該当することは確認されていません。アプリでは tooltip を richText に固定しています。

補足のサーバー依存ライセンス一覧にある解決版は、ブラウザ同梱版の一覧ではありません。バンドルと照合できた Day.js は **1.11.10**、util は **0.10.4** です。実体で検証した版と補足資料を区別し、依存解決だけで同梱版を推測しません。

## 収録データ：全国学力・学習状況調査（令和8年度・中学校・全国版）

`../national-survey-2026.js` には、国立教育政策研究所「令和8年度 全国学力・学習状況調査 調査結果資料【全国版／中学校】」（https://www.nier.go.jp/26chousakekkahoukoku/factsheet/middle.html ）の公開Excel 3点（26m_402.xlsx、26m_424.xlsx、26pm_427.xlsx）を、2026年12月6日に取得し、内容を変えずにBase64で収録しています。各ファイルのサイズとSHA-256は使い方ガイドに記載し、配布用ZIPの作成時に照合しています。

- 出典：国立教育政策研究所「令和8年度 全国学力・学習状況調査 調査結果資料【全国版／中学校】」
- 利用条件：国立教育政策研究所の「著作権、リンクについて」（https://www.nier.go.jp/11_copyright/ ）により、文部科学省ウェブサイト利用規約（https://www.mext.go.jp/b_menu/1351168.htm ）に従います。出典を記載すれば複製・公衆送信・翻案ができ、商用利用もできます。数値データや簡単な表・グラフは著作権の対象ではなく、同規約の条件もかかりません。同規約は CC BY 4.0 と互換性があるとされています。
- 加工の表示：本アプリの全国値の表・グラフ・差は、上記の資料を読み取り、本アプリが加工して作成したものです。国や国立教育政策研究所が作成・確認した分析ではありません。

アプリ本体のMITライセンスは、この収録データには適用されません。

## 画面のデザイン

画面の配色とグラフの見せ方は、デジタル庁「[ダッシュボードデザインの実践ガイドブックとデザインテンプレート](https://www.digital.go.jp/resources/dashboard-guidebook)」を参考に、TEEDAの開発者が作成しました。

文字の大きさ、手順の表示、表の見せ方は、「[デジタル庁デザインシステムウェブサイト](https://design.digital.go.jp/dads/)」のコンテンツを参考に、TEEDAの開発者が加工して作成しました。
