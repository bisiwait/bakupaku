# Googleマップの公開ページから、低評価レビュー付きのコインパーキング候補を集める。
# 例外条件のキーワードがある地点だけを残す。地雷でない駐車場は保存しない。
# role や data 属性を先に使い、クラス名は見つからないときだけ使う。
# 投稿者の氏名・ID・プロフィール画像は保存しない。
# 既存の data/scraped-gmaps-parkings.json は消さず、新しい地点だけ足す。

from __future__ import annotations

import json
import os
import random
import re
import sys
import time
from datetime import datetime, timedelta, timezone
import urllib.request
import uuid
from pathlib import Path
from urllib.parse import quote, unquote

from playwright.sync_api import Locator, sync_playwright

SEARCH_QUERIES = [
    # 追加エリア。都道府県庁所在地、空港、観光地、競技場の周辺。
    "羽田空港 駐車場 コインパーキング",
    "成田空港 駐車場 コインパーキング",
    "関西空港 駐車場 コインパーキング",
    "中部国際空港 駐車場 コインパーキング",
    "福岡空港 駐車場 コインパーキング",
    "新千歳空港 駐車場 コインパーキング",
    "伊丹空港 駐車場 コインパーキング",
    "仙台空港 駐車場 コインパーキング",
    "那覇空港 駐車場 コインパーキング",
    "鹿児島空港 駐車場 コインパーキング",
    "京都駅 八条口 駐車場 コインパーキング",
    "大阪駅 梅田 駐車場 コインパーキング",
    "三宮駅 駐車場 コインパーキング",
    "広島駅 南口 駐車場 コインパーキング",
    "岡山駅 東口 駐車場 コインパーキング",
    "金沢駅 兼六園口 駐車場",
    "熊本駅 駐車場 コインパーキング",
    "鹿児島中央駅 駐車場 コインパーキング",
    "長崎駅 駐車場 コインパーキング",
    "大分駅 駐車場 コインパーキング",
    "宮崎駅 駐車場 コインパーキング",
    "松山駅 駐車場 コインパーキング",
    "高松駅 駐車場 コインパーキング",
    "高知駅 駐車場 コインパーキング",
    "徳島駅 駐車場 コインパーキング",
    "和歌山駅 駐車場 コインパーキング",
    "新潟駅 駐車場 コインパーキング",
    "長野駅 駐車場 コインパーキング",
    "松本駅 駐車場 コインパーキング",
    "富山駅 駐車場 コインパーキング",
    "福井駅 駐車場 コインパーキング",
    "甲府駅 駐車場 コインパーキング",
    "静岡駅 北口 駐車場 コインパーキング",
    "浜松駅 駐車場 コインパーキング",
    "千葉駅 東口 駐車場 コインパーキング",
    "船橋駅 駐車場 コインパーキング",
    "川崎駅 駐車場 コインパーキング",
    "横浜駅 西口 駐車場 コインパーキング",
    "町田駅 駐車場 コインパーキング",
    "立川駅 北口 駐車場 コインパーキング",
    "八王子駅 駐車場 コインパーキング",
    "吉祥寺駅 駐車場 コインパーキング",
    "池袋駅 東口 駐車場 コインパーキング",
    "上野駅 公園口 駐車場 コインパーキング",
    "秋葉原駅 駐車場 コインパーキング",
    "銀座 駐車場 コインパーキング",
    "お台場 台場 駐車場 コインパーキング",
    "豊洲 駐車場 コインパーキング",
    "錦糸町駅 駐車場 コインパーキング",
    "浅草駅 駐車場 コインパーキング",
    "押上 スカイツリー 駐車場 コインパーキング",
    "舞浜駅 駐車場 コインパーキング",
    "柏駅 駐車場 コインパーキング",
    "宇都宮駅 駐車場 コインパーキング",
    "水戸駅 駐車場 コインパーキング",
    "高崎駅 駐車場 コインパーキング",
    "前橋駅 駐車場 コインパーキング",
    "郡山駅 駐車場 コインパーキング",
    "福島駅 駐車場 コインパーキング",
    "盛岡駅 駐車場 コインパーキング",
    "秋田駅 駐車場 コインパーキング",
    "山形駅 駐車場 コインパーキング",
    "青森駅 駐車場 コインパーキング",
    "函館駅 駐車場 コインパーキング",
    "旭川駅 駐車場 コインパーキング",
    "釧路駅 駐車場 コインパーキング",
    "那覇 おもろまち 駐車場 コインパーキング",
    "北谷 美浜 コインパーキング",
    "金沢 兼六園 駐車場 コインパーキング",
    "高山 古い町並 駐車場",
    "倉敷美観地区 駐車場 コインパーキング",
    "姫路城 駐車場 コインパーキング",
    "会津若松 鶴ヶ城 駐車場",
    "松島 駐車場 コインパーキング",
    "草津温泉 駐車場 コインパーキング",
    "熱海駅 駐車場 コインパーキング",
    "江の島 駐車場 コインパーキング",
    "横浜中華街 駐車場 コインパーキング",
    "みなとみらい 駐車場 コインパーキング",
    "京都 河原町 駐車場 コインパーキング",
    "京都 金閣寺 駐車場 コインパーキング",
    "京都 伏見稲荷 駐車場 コインパーキング",
    "大阪 心斎橋 駐車場 コインパーキング",
    "大阪 天王寺 駐車場 コインパーキング",
    "大阪城 駐車場 コインパーキング",
    "神戸 南京町 駐車場 コインパーキング",
    "名古屋 栄 駐車場 コインパーキング",
    "札幌駅 南口 駐車場 コインパーキング",
    "福岡 天神 駐車場 コインパーキング",
    "別府温泉 駐車場 コインパーキング",
    "由布院 駐車場 コインパーキング",
    "白浜 駐車場 コインパーキング",
    "奈良 近鉄奈良駅 駐車場",
    "宇治 平等院 駐車場",
    "函館 ベイエリア 駐車場",
    "小樽 堺町 駐車場",
    "広島 平和記念公園 駐車場",
    "長崎 グラバー園 駐車場",
    "熊本城 駐車場 コインパーキング",
    "鹿児島 天文館 駐車場",
    "宮崎 青島 駐車場",
    "高知 はりまや橋 駐車場",
    "松本城 駐車場 コインパーキング",
    "善光寺 長野 駐車場",
    "通天閣 新世界 駐車場",
    "東京ドーム 後楽 駐車場",
    "国立競技場 千駄ヶ谷 駐車場",
    "味の素スタジアム 調布 駐車場",
    "ベルーナドーム 所沢 駐車場",
    "楽天モバイルパーク宮城 駐車場",
    "マツダスタジアム 駐車場 コインパーキング",
    "札幌ドーム 駐車場",
    "エスコンフィールド北海道 駐車場",
    "ノエビアスタジアム神戸 駐車場",
    "パナソニックスタジアム吹田 駐車場",
    "ヤンマースタジアム長居 駐車場",
    # 1. イベント・スタジアム周辺
    "横浜スタジアム 関内 駐車場",
    "神宮球場 外苑前 駐車場",
    "京セラドーム大阪 大正 駐車場",
    "阪神甲子園球場 駐車場 コインパーキング",
    "バンテリンドーム ナゴヤ 駐車場",
    "みずほPayPayドーム福岡 唐人町 駐車場",
    "日産スタジアム 新横浜 駐車場",
    "幕張メッセ 海浜幕張 駐車場",
    "さいたまスーパーアリーナ さいたま新都心 駐車場",
    # 2. 観光地
    "鎌倉 小町通り 駐車場 コインパーキング",
    "箱根湯本 駐車場 コインパーキング",
    "日光東照宮 駐車場 コインパーキング",
    "京都 嵐山 渡月橋 駐車場",
    "京都 清水寺 五条 駐車場",
    "奈良公園 春日大社 駐車場",
    "神戸 北野異人館 駐車場",
    "伊勢神宮 内宮 駐車場",
    "宮島口 駐車場 コインパーキング",
    "沖縄 那覇 国際通り コインパーキング",
    # 3. 新幹線ターミナル駅周辺
    "東京駅 八重洲 駐車場 コインパーキング",
    "品川駅 港南口 駐車場 コインパーキング",
    "新大阪駅 西口 駐車場 コインパーキング",
    "新横浜駅 篠原口 駐車場",
    "名古屋駅 太閤通口 駐車場 コインパーキング",
    "博多駅 筑紫口 駐車場 コインパーキング",
    "仙台駅 東口 駐車場 コインパーキング",
    "大宮駅 西口 駐車場 コインパーキング",
    # 4. 繁華街・駅前
    "新宿 歌舞伎町 駐車場 コインパーキング",
    "六本木 駐車場 コインパーキング",
    "渋谷 宇田川町 駐車場 コインパーキング",
    "大阪 梅田 お初天神 駐車場",
    "大阪 難波 道頓堀 駐車場",
    "福岡 中洲 コインパーキング",
    "札幌 すすきの 駐車場 コインパーキング",
]

# 0=月曜。当日分だけ巡回し、同じ日に全エリアへアクセスしない。
# ISO週の偶数をA、奇数をBとして2週交互。第2弾: 首都圏・観光地多め（2026-11）。
ROTATION_WEEK_A: tuple[tuple[str, ...], ...] = (
    (
        "恵比寿駅 駐車場 コインパーキング",
        "目黒駅 駐車場 コインパーキング",
        "五反田 駐車場 コインパーキング",
        "大崎駅 駐車場 コインパーキング",
        "田町駅 駐車場 コインパーキング",
        "浜松町駅 駐車場 コインパーキング",
        "大手町 駐車場 コインパーキング",
        "日本橋 駐車場 コインパーキング",
    ),
    (
        "浅草 雷門 駐車場 コインパーキング",
        "上野公園 駐車場 コインパーキング",
        "隅田川 厩橋 駐車場 コインパーキング",
        "豊洲市場 駐車場 コインパーキング",
        "竹芝 客船ターミナル 駐車場",
        "鎌倉 長谷 駐車場 コインパーキング",
        "鎌倉 小町通り 駐車場 コインパーキング",
        "江ノ島駅 駐車場 コインパーキング",
    ),
    (
        "北千住駅 駐車場 コインパーキング",
        "赤羽駅 駐車場 コインパーキング",
        "王子駅 駐車場 コインパーキング",
        "大宮駅 東口 駐車場 コインパーキング",
        "大宮駅 西口 駐車場 コインパーキング",
        "さいたま新都心 駐車場 コインパーキング",
        "川越 駐車場 コインパーキング",
        "所沢駅 駐車場 コインパーキング",
    ),
    (
        "京都 祇園 コインパーキング",
        "京都 清水寺 五条 駐車場",
        "京都 嵐山 渡月橋 駐車場",
        "京都 伏見稲荷 駐車場 コインパーキング",
        "京都 金閣寺 駐車場 コインパーキング",
        "奈良公園 東大寺 駐車場",
        "奈良 若草山 駐車場 コインパーキング",
        "大阪 難波 道頓堀 駐車場",
    ),
    (
        "横浜駅 西口 駐車場 コインパーキング",
        "横浜中華街 駐車場 コインパーキング",
        "元町 中華街 駐車場 コインパーキング",
        "みなとみらい 駐車場 コインパーキング",
        "川崎駅 駐車場 コインパーキング",
        "武蔵小杉 駐車場 コインパーキング",
        "二子玉川 駐車場 コインパーキング",
        "町田駅 駐車場 コインパーキング",
    ),
    (
        "高尾山 駐車場 コインパーキング",
        "高尾山口駅 駐車場 コインパーキング",
        "富士急ハイランド 駐車場",
        "山中湖 駐車場 コインパーキング",
        "軽井沢 プリンスショッピング 駐車場",
        "熱海駅 駐車場 コインパーキング",
        "伊豆 修善寺 駐車場 コインパーキング",
        "下田 駐車場 コインパーキング",
    ),
    (
        "博多駅 筑紫口 駐車場 コインパーキング",
        "福岡 天神 駐車場 コインパーキング",
        "太宰府天満宮 駐車場",
        "由布院 駐車場 コインパーキング",
        "別府温泉 駐車場 コインパーキング",
        "熊本城 駐車場 コインパーキング",
        "阿蘇 草千里 駐車場",
        "長崎 平和公園 駐車場",
    ),
)

# A週と重ならない首都圏・観光の別セット。
ROTATION_WEEK_B: tuple[tuple[str, ...], ...] = (
    (
        "池袋駅 東口 駐車場 コインパーキング",
        "新大久保 駐車場 コインパーキング",
        "大塚駅 駐車場 コインパーキング",
        "巣鴨 駐車場 コインパーキング",
        "板橋駅 駐車場 コインパーキング",
        "練馬駅 駐車場 コインパーキング",
        "荻窪駅 駐車場 コインパーキング",
        "吉祥寺駅 駐車場 コインパーキング",
    ),
    (
        "銀座 駐車場 コインパーキング",
        "秋葉原駅 駐車場 コインパーキング",
        "上野駅 公園口 駐車場 コインパーキング",
        "押上 スカイツリー 駐車場 コインパーキング",
        "東京タワー 駐車場 コインパーキング",
        "六本木 駐車場 コインパーキング",
        "六本木ヒルズ 駐車場",
        "麻布十番 駐車場 コインパーキング",
    ),
    (
        "舞浜駅 駐車場 コインパーキング",
        "浦安駅 駐車場 コインパーキング",
        "東京ディズニーシー 駐車場",
        "幕張メッセ 海浜幕張 駐車場",
        "海浜幕張 駐車場 コインパーキング",
        "千葉駅 東口 駐車場 コインパーキング",
        "船橋駅 駐車場 コインパーキング",
        "柏駅 駐車場 コインパーキング",
    ),
    (
        "名古屋 栄 駐車場 コインパーキング",
        "名古屋駅 太閤通口 駐車場 コインパーキング",
        "バンテリンドーム ナゴヤ 駐車場",
        "熱田神宮 駐車場 コインパーキング",
        "犬山城 駐車場 コインパーキング",
        "白川郷 駐車場 コインパーキング",
        "下呂温泉 駐車場 コインパーキング",
        "金沢 21世紀美術館 駐車場",
    ),
    (
        "大阪 心斎橋 駐車場 コインパーキング",
        "大阪 天王寺 駐車場 コインパーキング",
        "大阪城 駐車場 コインパーキング",
        "大阪 梅田 お初天神 駐車場",
        "新大阪駅 西口 駐車場 コインパーキング",
        "三宮駅 駐車場 コインパーキング",
        "神戸 南京町 駐車場 コインパーキング",
        "明石駅 駐車場 コインパーキング",
    ),
    (
        "仙台駅 東口 駐車場 コインパーキング",
        "松島 駐車場 コインパーキング",
        "銀山温泉 駐車場 コインパーキング",
        "会津若松 鶴ヶ城 駐車場",
        "角館 武家屋敷 駐車場",
        "弘前城 駐車場 コインパーキング",
        "札幌 すすきの 駐車場 コインパーキング",
        "小樽 堺町 駐車場",
    ),
    (
        "広島 平和記念公園 駐車場",
        "広島駅 南口 駐車場 コインパーキング",
        "宮島 厳島神社 駐車場",
        "岡山 後楽園 駐車場",
        "出雲大社 駐車場 コインパーキング",
        "道後温泉 駐車場 コインパーキング",
        "松山城 駐車場 コインパーキング",
        "高知 桂浜 駐車場",
    ),
)

# 1日16エリア。地点詳細はエリアあたり12件まで。待ちは短くせず、Maps へ連続しすぎない。
MAX_PLACES_PER_AREA = 12
_EXTRA_WEEK_A: tuple[tuple[str, ...], ...] = (
    (
        "新橋駅 駐車場 コインパーキング",
        "有楽町 駐車場 コインパーキング",
        "神田駅 駐車場 コインパーキング",
        "代々木 駐車場 コインパーキング",
        "原宿 駐車場 コインパーキング",
        "新宿 新南口 駐車場 コインパーキング",
        "高田馬場 駐車場 コインパーキング",
        "早稲田 駐車場 コインパーキング",
    ),
    (
        "箱根湯本 駐車場 コインパーキング",
        "河口湖駅 駐車場 コインパーキング",
        "日光東照宮 駐車場 コインパーキング",
        "秩父 駐車場 コインパーキング",
        "川越 小江戸 駐車場 コインパーキング",
        "横浜 赤レンガ倉庫 駐車場",
        "横浜 山下公園 駐車場",
        "三崎港 駐車場 コインパーキング",
    ),
    (
        "浦和駅 駐車場 コインパーキング",
        "川口駅 駐車場 コインパーキング",
        "越谷駅 駐車場 コインパーキング",
        "南越谷 駐車場 コインパーキング",
        "志木駅 駐車場 コインパーキング",
        "熊谷駅 駐車場 コインパーキング",
        "戸田公園駅 駐車場 コインパーキング",
        "蕨駅 駐車場 コインパーキング",
    ),
    (
        "通天閣 新世界 駐車場",
        "ユニバーサルスタジオジャパン 駐車場",
        "神戸 神戸ハーバーランド 駐車場",
        "有馬温泉 駐車場 コインパーキング",
        "姫路城 駐車場 コインパーキング",
        "倉敷美観地区 駐車場 コインパーキング",
        "宮島口 駐車場 コインパーキング",
        "宇治 平等院 駐車場",
    ),
    (
        "藤沢駅 駐車場 コインパーキング",
        "茅ヶ崎駅 駐車場 コインパーキング",
        "大船駅 駐車場 コインパーキング",
        "厚木駅 駐車場 コインパーキング",
        "海老名駅 駐車場 コインパーキング",
        "溝の口 駐車場 コインパーキング",
        "たまプラーザ 駐車場 コインパーキング",
        "登戸 駐車場 コインパーキング",
    ),
    (
        "鴨川シーワールド 駐車場",
        "香取神宮 駐車場 コインパーキング",
        "成田山 新勝寺 駐車場",
        "琵琶湖 浜大津 駐車場 コインパーキング",
        "金沢 兼六園 駐車場 コインパーキング",
        "高山 古い町並 駐車場",
        "草津温泉 駐車場 コインパーキング",
        "富士山 五合目 駐車場 コインパーキング",
    ),
    (
        "沖縄 那覇 国際通り コインパーキング",
        "美ら海水族館 駐車場",
        "首里城 駐車場 コインパーキング",
        "北谷 美浜 コインパーキング",
        "石垣島 川平湾 駐車場",
        "宮古島 与那覇前浜 駐車場",
        "指宿 砂むし温泉 駐車場",
        "青の洞窟 沖縄 駐車場",
    ),
)
_EXTRA_WEEK_B: tuple[tuple[str, ...], ...] = (
    (
        "三鷹駅 駐車場 コインパーキング",
        "立川駅 北口 駐車場 コインパーキング",
        "八王子駅 駐車場 コインパーキング",
        "国立駅 駐車場 コインパーキング",
        "国分寺駅 駐車場 コインパーキング",
        "府中駅 駐車場 コインパーキング",
        "調布駅 駐車場 コインパーキング",
        "国立競技場 千駄ヶ谷 駐車場",
    ),
    (
        "赤坂 駐車場 コインパーキング",
        "表参道 駐車場 コインパーキング",
        "代官山 駐車場 コインパーキング",
        "中目黒 駐車場 コインパーキング",
        "自由が丘 駐車場 コインパーキング",
        "中野駅 駐車場 コインパーキング",
        "高円寺 駐車場 コインパーキング",
        "下北沢 駐車場 コインパーキング",
    ),
    (
        "津田沼駅 駐車場 コインパーキング",
        "成田空港 駐車場 コインパーキング",
        "木更津アウトレット 駐車場",
        "鋸山 ロープウェー 駐車場",
        "お台場 台場 駐車場 コインパーキング",
        "豊洲 駐車場 コインパーキング",
        "羽田空港 駐車場 コインパーキング",
        "品川駅 港南口 駐車場 コインパーキング",
    ),
    (
        "富山 環水公園 駐車場",
        "長野 善光寺 駐車場",
        "松本城 駐車場 コインパーキング",
        "伊勢神宮 内宮 駐車場",
        "志摩スペイン村 駐車場",
        "中部国際空港 駐車場 コインパーキング",
        "上高地 駐車場 コインパーキング",
        "名古屋港 ガーデンふ頭 駐車場",
    ),
    (
        "西宮駅 駐車場 コインパーキング",
        "尼崎駅 駐車場 コインパーキング",
        "枚方市駅 駐車場 コインパーキング",
        "高槻駅 駐車場 コインパーキング",
        "和歌山駅 駐車場 コインパーキング",
        "白浜 駐車場 コインパーキング",
        "淡路島 駐車場 コインパーキング",
        "京橋駅 大阪 駐車場",
    ),
    (
        "富良野 ファーム富田 駐車場",
        "旭山動物園 駐車場",
        "洞爺湖 駐車場 コインパーキング",
        "登別温泉 駐車場",
        "函館 ベイエリア 駐車場",
        "函館山 駐車場 コインパーキング",
        "新千歳空港 駐車場 コインパーキング",
        "札幌駅 南口 駐車場 コインパーキング",
    ),
    (
        "徳島 阿波踊り会館 駐車場",
        "高松 栗林公園 駐車場",
        "直島 駐車場 コインパーキング",
        "鳥取砂丘 駐車場 コインパーキング",
        "尾道 駐車場 コインパーキング",
        "竹原 たけはら 駐車場",
        "松江城 駐車場 コインパーキング",
        "石見銀山 駐車場",
    ),
)
ROTATION_WEEK_A = tuple(day + extra for day, extra in zip(ROTATION_WEEK_A, _EXTRA_WEEK_A))
ROTATION_WEEK_B = tuple(day + extra for day, extra in zip(ROTATION_WEEK_B, _EXTRA_WEEK_B))

ROTATION_WEEKS = (ROTATION_WEEK_A, ROTATION_WEEK_B)
ROTATION_WEEK_LABELS = ("A", "B")
WEEKDAY_LABELS = ("月", "火", "水", "木", "金", "土", "日")

ROOT = Path(__file__).resolve().parents[1]
OUTPUT_DIR = ROOT / "data"
OUTPUT_FILE = OUTPUT_DIR / "scraped-gmaps-parkings.json"
SEEN_FILE = OUTPUT_DIR / "scraped-gmaps-seen.json"
RUNS_FILE = OUTPUT_DIR / "scrape-runs.json"
ROTATION_FILE = OUTPUT_DIR / "scrape-rotation.json"
ROTATION_SRC_FILE = ROOT / "src" / "lib" / "scrape-rotation.json"
JST = timezone(timedelta(hours=9))

# ---------------------------------------------------------------------------
# 看板画像を、自前の Supabase Storage（parking-signs バケット）へ実体保存する。
# Google 側の画像URLは期限切れや削除で消えるため、取得できた時点でコピーして恒久URLに差し替える。
# URL / キー / ライブラリのどれかが無いときは警告だけ出し、元のURLのまま続ける。
# ---------------------------------------------------------------------------
try:
    import requests
except ImportError:  # 無くても巡回自体は動かす。
    requests = None  # type: ignore[assignment]

SIGN_BUCKET = "parking-signs"
IMAGE_EXTENSIONS = {
    "image/jpeg": "jpg",
    "image/jpg": "jpg",
    "image/png": "png",
    "image/webp": "webp",
    "image/gif": "gif",
}
MAX_IMAGE_BYTES = 5 * 1024 * 1024
IMAGE_USER_AGENT = (
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
    "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36"
)


def load_env_file() -> None:
    """ルートの .env.local を優先し、無ければ .env を読む。すでにある環境変数は上書きしない。"""
    try:
        from dotenv import load_dotenv
    except ImportError:
        return
    for name in (".env.local", ".env"):
        path = ROOT / name
        if path.exists():
            load_dotenv(path)
            return


def init_supabase():
    """Supabase クライアントを作る。使えないときは理由を警告して None を返す。"""
    load_env_file()
    url = (os.environ.get("NEXT_PUBLIC_SUPABASE_URL") or "").strip()
    key = (os.environ.get("SUPABASE_SERVICE_ROLE_KEY") or "").strip()
    if not url or not key:
        print(
            "警告: NEXT_PUBLIC_SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY が未設定です。"
            "看板画像は Supabase に保存せず、元のURLのまま残します。",
            flush=True,
        )
        return None
    if requests is None:
        print("警告: requests が入っていないため、看板画像は元のURLのまま残します。(pip install requests)", flush=True)
        return None
    try:
        from supabase import create_client
    except ImportError:
        print("警告: supabase が入っていないため、看板画像は元のURLのまま残します。(pip install supabase)", flush=True)
        return None
    try:
        return create_client(url, key)
    except Exception as error:
        print(f"警告: Supabase クライアントを初期化できませんでした: {error}", flush=True)
        return None


supabase = init_supabase()
_sign_bucket_ready = False
_uploaded_images: dict[str, str] = {}


def image_extension(content_type: str | None) -> tuple[str, str] | None:
    """Content-Type から (拡張子, 正規化した Content-Type) を返す。画像でなければ None。"""
    normalized = (content_type or "").split(";")[0].strip().lower()
    extension = IMAGE_EXTENSIONS.get(normalized)
    if extension is None:
        return None
    return extension, ("image/jpeg" if normalized == "image/jpg" else normalized)


def ensure_sign_bucket() -> bool:
    """parking-signs バケットが無ければ公開バケットとして作る。"""
    global _sign_bucket_ready
    if _sign_bucket_ready:
        return True
    if supabase is None:
        return False
    try:
        supabase.storage.get_bucket(SIGN_BUCKET)
    except Exception:
        try:
            supabase.storage.create_bucket(
                SIGN_BUCKET,
                options={
                    "public": True,
                    "file_size_limit": MAX_IMAGE_BYTES,
                    "allowed_mime_types": sorted(set(IMAGE_EXTENSIONS)),
                },
            )
        except Exception as error:
            if "already exists" not in str(error).lower():
                print(f"  ! バケット {SIGN_BUCKET} を用意できませんでした: {error}", flush=True)
                return False
    _sign_bucket_ready = True
    return True


def upload_image_to_supabase(image_url: str, prefix: str = "sign") -> str:
    """画像を取得して Supabase Storage に保存し、恒久の公開URLを返す。

    失敗したときは理由をログに出して、元の image_url をそのまま返す（巡回は止めない）。
    """
    if supabase is None or requests is None:
        return image_url
    if image_url in _uploaded_images:
        return _uploaded_images[image_url]
    if not image_url.startswith("https://"):
        return image_url
    try:
        response = requests.get(image_url, headers={"User-Agent": IMAGE_USER_AGENT}, timeout=15)
        if response.status_code != 200:
            print(f"  ! 画像を取得できませんでした (HTTP {response.status_code}): {image_url[:80]}", flush=True)
            return image_url
        detected = image_extension(response.headers.get("Content-Type"))
        if detected is None:
            print(f"  ! 画像ではない応答のため保存しません: {response.headers.get('Content-Type')}", flush=True)
            return image_url
        extension, content_type = detected
        data = response.content
        if not data or len(data) > MAX_IMAGE_BYTES:
            print(f"  ! 画像のサイズが範囲外のため保存しません ({len(data):,} バイト)", flush=True)
            return image_url
        if not ensure_sign_bucket():
            return image_url
        path = f"scraped/{prefix}_{uuid.uuid4()}.{extension}"
        supabase.storage.from_(SIGN_BUCKET).upload(
            path=path,
            file=data,
            file_options={"content-type": content_type, "upsert": "true"},
        )
        public_url = str(supabase.storage.from_(SIGN_BUCKET).get_public_url(path)).rstrip("?")
        _uploaded_images[image_url] = public_url
        print(f"  画像を保存: {SIGN_BUCKET}/{path}", flush=True)
        return public_url
    except Exception as error:
        print(f"  ! 画像の保存に失敗しました。元のURLを残します: {error}", flush=True)
        return image_url


TRAP_KEYWORDS = [
    "上限",
    "特定日",
    "土日",
    "祝日",
    "特別日",
    "最大",
    "リセット",
    "24時",
    "高額",
    "ぼったくり",
    "罠",
    "万",
    "青天井",
    "看板",
    "1回限り",
    "１回限り",
]

LOW_RATING_PHRASES = ("1 つ星", "2 つ星", "星 1", "星 2", "1 star", "2 star", "2 stars")
ICON_CHARS = re.compile(r"[\ue000-\uf8ff]")
META_LINE = re.compile(
    r"^(もっと見る|続きを読む|翻訳|いいね|共有|報告|高評価|低評価|写真(?:\s*\d+枚)?|クチコミを書く)$"
    r"|クチコミ$"
    r"|件のクチコミ"
    r"|ローカルガイド"
    r"|(?:数|[0-9０-９]+)\s*(?:秒|分|時間|日|週間|か月|ヶ月|年)前$"
    r"|^(昨日|今日|編集済み)$"
)
STAR_VALUE = re.compile(r"([1-5])\s*(?:つ星|stars?|星)", re.IGNORECASE)
PLACE_KEY = re.compile(r"/maps/place/([^/?#]+)")


def extract_coords(url: str) -> tuple[float, float] | tuple[None, None]:
    match_3d4d = re.search(r"!3d(-?\d+(?:\.\d+)?)!4d(-?\d+(?:\.\d+)?)", url)
    if match_3d4d:
        return float(match_3d4d.group(1)), float(match_3d4d.group(2))
    match_at = re.search(r"@(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)", url)
    if match_at:
        return float(match_at.group(1)), float(match_at.group(2))
    return None, None


def find_element_safe(parent, selectors: list[str]) -> Locator | None:
    for selector in selectors:
        try:
            found = parent.locator(selector)
            if found.count() > 0:
                return found.first
        except Exception:
            continue
    return None


def extract_high_res_photo_url(style_attr: str) -> str | None:
    if "/a/" in style_attr or "/a-/" in style_attr:
        return None
    matched = re.search(r'url\(\s*["\']?(https://[^"\')\s]+)', style_attr)
    if not matched:
        return None
    url = matched.group(1)
    if "googleusercontent.com" not in url and "ggpht.com" not in url:
        return None
    return re.sub(r"=w\d+(?:-h\d+)?.*", "=s1600", url)


def absolute_maps_url(href: str) -> str:
    if href.startswith("http"):
        return href
    if href.startswith("/"):
        return "https://www.google.co.jp" + href
    return href


def place_key(url: str) -> str:
    matched = PLACE_KEY.search(url)
    if matched:
        return unquote(matched.group(1))
    return url.split("?", 1)[0]


def in_japan(lat: float, lng: float) -> bool:
    return 24 <= lat <= 46 and 122 <= lng <= 154


def is_low_rating(label: str) -> bool:
    lowered = label.lower()
    if any(phrase.lower() in lowered for phrase in LOW_RATING_PHRASES):
        return True
    matched = STAR_VALUE.search(label)
    return bool(matched) and int(matched.group(1)) in (1, 2)


def has_trap_keyword(text: str) -> bool:
    folded = text.replace("２４", "24").replace("１回限り", "1回限り")
    return any(keyword in folded for keyword in TRAP_KEYWORDS)


def clean_review_text(raw: str) -> str:
    lines: list[str] = []
    for line in raw.splitlines():
        text = ICON_CHARS.sub("", line).strip()
        if not text or META_LINE.search(text):
            continue
        lines.append(text)
    if lines and len(lines[0]) <= 40 and not has_trap_keyword(lines[0]) and not re.search(r"[。！？]", lines[0]):
        lines = lines[1:]
    return "\n".join(lines).strip()


def accept_consent(page) -> None:
    for label in ("すべて同意", "すべて受け入れる", "同意する", "Accept all"):
        button = page.get_by_role("button", name=label)
        if button.count() == 0:
            continue
        try:
            button.first.click(timeout=3000)
            time.sleep(1.5)
            return
        except Exception:
            continue


def load_seen() -> set[str]:
    if not SEEN_FILE.exists():
        return set()
    try:
        loaded = json.loads(SEEN_FILE.read_text(encoding="utf-8"))
    except Exception:
        return set()
    return {str(item) for item in loaded} if isinstance(loaded, list) else set()


def remember(keys: set[str], *items: str) -> None:
    changed = False
    for item in items:
        if item and item not in keys:
            keys.add(item)
            changed = True
    if changed:
        SEEN_FILE.write_text(json.dumps(sorted(keys), ensure_ascii=False), encoding="utf-8")


def load_results() -> list[dict[str, object]]:
    if not OUTPUT_FILE.exists():
        return []
    try:
        loaded = json.loads(OUTPUT_FILE.read_text(encoding="utf-8"))
    except Exception:
        return []
    return loaded if isinstance(loaded, list) else []


def save_data(data: list[dict[str, object]]) -> None:
    OUTPUT_DIR.mkdir(parents=True, exist_ok=True)
    OUTPUT_FILE.write_text(json.dumps(data, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


def append_run(before: int, after: int, weekday: int, areas: int, all_areas: bool, week_set: str) -> None:
    runs: list[object] = []
    if RUNS_FILE.exists():
        try:
            loaded = json.loads(RUNS_FILE.read_text(encoding="utf-8"))
        except Exception:
            loaded = []
        if isinstance(loaded, list):
            runs = loaded
    runs.append(
        {
            "ran_at": datetime.now(JST).isoformat(timespec="seconds"),
            "weekday": WEEKDAY_LABELS[weekday],
            "areas": areas,
            "added": after - before,
            "total": after,
            "all_areas": all_areas,
            "week_set": week_set,
        }
    )
    OUTPUT_DIR.mkdir(parents=True, exist_ok=True)
    RUNS_FILE.write_text(json.dumps(runs, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


def write_rotation_file() -> None:
    OUTPUT_DIR.mkdir(parents=True, exist_ok=True)
    payload = {
        "week_labels": list(ROTATION_WEEK_LABELS),
        "weekdays": list(WEEKDAY_LABELS),
        "areas_per_day": 16,
        "weeks": {
            "A": [list(day) for day in ROTATION_WEEK_A],
            "B": [list(day) for day in ROTATION_WEEK_B],
        },
    }
    text = json.dumps(payload, ensure_ascii=False, indent=2) + "\n"
    ROTATION_FILE.write_text(text, encoding="utf-8")
    ROTATION_SRC_FILE.parent.mkdir(parents=True, exist_ok=True)
    ROTATION_SRC_FILE.write_text(text, encoding="utf-8")


def log_scrape(
    target_area: str,
    total_found: int,
    new_added: int,
    status: str = "success",
    error_message: str | None = None,
) -> None:
    """管理画面の巡回ステータス用に、Supabase の scrape_logs へ1行書く。

    URL と service role キーが環境変数にあるときだけ送る。失敗しても巡回は止めない。
    """
    base = (os.environ.get("NEXT_PUBLIC_SUPABASE_URL") or os.environ.get("SUPABASE_URL") or "").strip().rstrip("/")
    key = (os.environ.get("SUPABASE_SERVICE_ROLE_KEY") or "").strip()
    if not base or not key:
        return
    body = json.dumps(
        {
            "target_area": target_area[:200],
            "total_found": int(total_found),
            "new_added": int(new_added),
            "status": status,
            "error_message": (error_message or None) and error_message[:500],
        },
        ensure_ascii=False,
    ).encode("utf-8")
    request = urllib.request.Request(
        f"{base}/rest/v1/scrape_logs",
        data=body,
        method="POST",
        headers={
            "apikey": key,
            "Authorization": f"Bearer {key}",
            "Content-Type": "application/json",
            "Prefer": "return=minimal",
        },
    )
    try:
        with urllib.request.urlopen(request, timeout=15):
            pass
    except Exception as error:  # 記録に失敗しても巡回は続ける。
        print(f"巡回ログを書けませんでした: {error}", flush=True)


def use_headless(value: str | None = None) -> bool:
    raw = os.environ.get("HEADLESS_MODE") if value is None else value
    return (raw or "").strip().lower() == "true"


CHROMIUM_ARGS = [
    "--no-sandbox",
    "--disable-setuid-sandbox",
    "--disable-dev-shm-usage",
    "--disable-blink-features=AutomationControlled",
]


def rotation_week_index(now: datetime | None = None) -> int:
    current = now or datetime.now(JST)
    return current.isocalendar()[1] % 2


def select_queries(all_areas: bool, weekday: int, week_index: int | None = None) -> list[str]:
    if all_areas:
        chosen: list[str] = []
        seen: set[str] = set()
        extra = [item for week in ROTATION_WEEKS for day in week for item in day]
        for query in [*SEARCH_QUERIES, *extra]:
            if query in seen:
                continue
            seen.add(query)
            chosen.append(query)
        return chosen
    index = rotation_week_index() if week_index is None else week_index
    return list(ROTATION_WEEKS[index][weekday])


def scrape_gmaps(all_areas: bool = False) -> None:
    now = datetime.now(JST)
    weekday = now.weekday()
    week_index = rotation_week_index(now)
    week_set = ROTATION_WEEK_LABELS[week_index]
    day_queries = select_queries(False, weekday, week_index)
    queries = select_queries(True, weekday, week_index) if all_areas else day_queries
    write_rotation_file()
    print(
        f"本日の巡回対象: {WEEKDAY_LABELS[weekday]}曜日 / {week_set}週（{len(day_queries)}件のエリア）",
        flush=True,
    )
    if all_areas:
        print(f"全エリアを巡回します（{len(queries)}件）。", flush=True)
    OUTPUT_DIR.mkdir(parents=True, exist_ok=True)
    results = load_results()
    before = len(results)
    existing_keys = load_seen()
    existing_keys.update(place_key(str(item.get("gmaps_url", ""))) for item in results if item.get("gmaps_url"))
    print(f"既存データ: {len(results)}件", flush=True)

    with sync_playwright() as playwright:
        def open_browser():
            launched = playwright.chromium.launch(
                headless=use_headless(),
                args=CHROMIUM_ARGS,
            )
            fresh_context = launched.new_context(
                locale="ja-JP",
                viewport={"width": 1280, "height": 900},
                user_agent=(
                    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
                    "AppleWebKit/537.36 (KHTML, like Gecko) "
                    "Chrome/124.0.0.0 Safari/537.36"
                ),
            )
            return launched, fresh_context, fresh_context.new_page()

        browser, context, page = open_browser()
        total_queries = len(queries)

        try:
            for q_idx, query in enumerate(queries, 1):
                print("\n==========================================", flush=True)
                print(f"[{q_idx}/{total_queries}] エリア検索: {query}", flush=True)
                print("==========================================", flush=True)
                area_before = len(results)
                area_found = 0
                area_error = ""
                try:
                    page.goto(
                        f"https://www.google.co.jp/maps/search/{quote(query)}?hl=ja",
                        wait_until="domcontentloaded",
                        timeout=45_000,
                    )
                    page.wait_for_timeout(3000)
                    accept_consent(page)

                    feed = find_element_safe(page, ['div[role="feed"]', 'div[aria-label*="結果"]'])
                    if feed is not None:
                        for _ in range(6):
                            try:
                                feed.evaluate("el => el.scrollBy(0, 1200)")
                            except Exception:
                                break
                            time.sleep(1.2)

                    item_links = page.locator('a[href*="/maps/place/"]').all()
                    target_urls: list[str] = []
                    seen_urls: set[str] = set()
                    for link in item_links:
                        href = link.get_attribute("href")
                        if not href or "/maps/place/" not in href:
                            continue
                        url = absolute_maps_url(href)
                        key = place_key(url)
                        if key in seen_urls or key in existing_keys:
                            continue
                        seen_urls.add(key)
                        target_urls.append(url)
                    print(f"-> 候補パーキング数: {len(target_urls)} 件", flush=True)
                    area_found = len(target_urls)
                    if len(target_urls) > MAX_PLACES_PER_AREA:
                        print(f"-> 詳細は先着 {MAX_PLACES_PER_AREA} 件だけ開く", flush=True)
                        target_urls = target_urls[:MAX_PLACES_PER_AREA]

                    for target_url in target_urls:
                        try:
                            time.sleep(random.uniform(1.8, 3.0))
                            page.goto(target_url, wait_until="domcontentloaded", timeout=45_000)
                            page.wait_for_timeout(2000)
                            accept_consent(page)

                            current_key = place_key(page.url)
                            if current_key in existing_keys:
                                continue

                            title_elem = find_element_safe(page, ['h1[role="main"]', "h1.DUwDvf", "h1"])
                            name = title_elem.inner_text().strip() if title_elem else ""
                            if not name or name == "名称不明パーキング":
                                continue

                            lat, lng = extract_coords(page.url)
                            if lat is None or lng is None or not in_japan(lat, lng):
                                continue

                            addr_elem = find_element_safe(
                                page,
                                [
                                    'button[data-item-id*="address"]',
                                    'button[aria-label*="住所:"]',
                                    'button[aria-label*="住所"]',
                                ],
                            )
                            address = ""
                            if addr_elem is not None:
                                address = re.sub(r"^住所[:：]\s*", "", addr_elem.inner_text().strip().replace("\n", " "))

                            print(f"巡回: {name}", flush=True)

                            review_tab = find_element_safe(
                                page,
                                [
                                    'button[role="tab"][aria-label*="クチコミ"]',
                                    'button[role="tab"]:has-text("クチコミ")',
                                    'button[role="tab"][aria-label*="レビュー"]',
                                ],
                            )
                            if review_tab is not None:
                                review_tab.click()
                                page.wait_for_timeout(1500)

                            cards = page.locator("div[data-review-id]").all()
                            found_reviews: list[dict[str, object]] = []
                            seen_text: set[str] = set()
                            for card in cards:
                                try:
                                    card_text = card.inner_text()
                                except Exception:
                                    continue
                                rating_elem = find_element_safe(
                                    card,
                                    [
                                        'span[role="img"][aria-label*="星"]',
                                        'span[role="img"][aria-label*="star"]',
                                    ],
                                )
                                rating_str = rating_elem.get_attribute("aria-label") if rating_elem else ""
                                if not rating_str or not is_low_rating(rating_str):
                                    continue
                                if not has_trap_keyword(card_text):
                                    continue

                                more_btn = find_element_safe(
                                    card,
                                    [
                                        'button[aria-label*="もっと見る"]',
                                        'button[aria-label*="続きを読む"]',
                                        'button:has-text("もっと見る")',
                                        'button:has-text("続きを読む")',
                                    ],
                                )
                                if more_btn is not None:
                                    try:
                                        more_btn.click(timeout=800)
                                        time.sleep(0.3)
                                    except Exception:
                                        pass

                                body_elem = find_element_safe(
                                    card,
                                    ["[data-expandable-section]", ".MyEned", "div.wiI7pd"],
                                )
                                raw_body = ""
                                if body_elem is not None:
                                    try:
                                        raw_body = body_elem.inner_text().strip()
                                    except Exception:
                                        raw_body = ""
                                review_body = clean_review_text(raw_body or card_text)
                                if len(review_body) < 4 or not has_trap_keyword(review_body):
                                    continue
                                if review_body[:180] in seen_text:
                                    continue
                                seen_text.add(review_body[:180])

                                photo_urls: list[str] = []
                                for image in card.locator('[style*="background-image"]').all():
                                    style = image.get_attribute("style") or ""
                                    photo = extract_high_res_photo_url(style)
                                    if not photo:
                                        continue
                                    # 抽出した直後に自前の Storage へ保存し、恒久URLに差し替える。
                                    # 失敗したときは upload_image_to_supabase が元のURLを返す。
                                    stored = upload_image_to_supabase(photo, "sign")
                                    if stored not in photo_urls:
                                        photo_urls.append(stored)

                                found_reviews.append(
                                    {
                                        "rating": rating_str,
                                        "review_text": review_body[:1500],
                                        "photo_urls": photo_urls,
                                    }
                                )

                            remember(existing_keys, current_key, place_key(target_url))
                            if not found_reviews:
                                print("  - 有意な低評価レビューなし", flush=True)
                                continue

                            print(f"  トラップ示唆レビュー: {len(found_reviews)} 件検知", flush=True)
                            results.append(
                                {
                                    "name": name,
                                    "address": address,
                                    "lat": lat,
                                    "lng": lng,
                                    "gmaps_url": page.url,
                                    # 地点の代表画像。import-external-parkings.ts は photo_urls を優先し、無ければこれを使う。
                                    "photo_url": next(
                                        (url for review in found_reviews for url in review["photo_urls"]),  # type: ignore[union-attr]
                                        None,
                                    ),
                                    "low_reviews": found_reviews,
                                }
                            )
                            save_data(results)
                        except Exception:
                            continue
                except Exception as error:
                    print(f"エリア検索エラー ({query}): {error}", flush=True)
                    message = str(error)
                    area_error = message.strip().splitlines()[0][:300] if message.strip() else type(error).__name__
                    if "closed" in message or "detached" in message or "ERR_" in message:
                        try:
                            browser.close()
                        except Exception:
                            pass
                        browser, context, page = open_browser()
                        print("ブラウザを開き直しました。", flush=True)
                log_scrape(
                    query,
                    area_found,
                    len(results) - area_before,
                    "error" if area_error else "success",
                    area_error or None,
                )
                time.sleep(random.uniform(6.0, 10.0))
        finally:
            browser.close()

    save_data(results)
    append_run(before, len(results), weekday, len(day_queries), all_areas, week_set)
    print("\n==========================================", flush=True)
    print(f"全巡回完了: 合計 {len(results)} 件を {OUTPUT_FILE.relative_to(ROOT).as_posix()} に保存しました。", flush=True)
    print(f"この回の増加: {len(results) - before} 件", flush=True)
    print("==========================================", flush=True)


def self_check() -> None:
    lat, lng = extract_coords("https://www.google.com/maps/place/x/@35.10,139.20,17z/data=!3d35.71!4d139.79")
    if (lat, lng) != (35.71, 139.79):
        raise RuntimeError("!3d !4d の座標抽出に失敗しました。")
    photo = extract_high_res_photo_url('background-image: url("https://lh3.googleusercontent.com/p/abc=w100-h100-p-k-no")')
    if photo != "https://lh3.googleusercontent.com/p/abc=s1600":
        raise RuntimeError("写真URLの高解像度化に失敗しました。")
    if extract_high_res_photo_url('url("https://lh3.googleusercontent.com/a/xyz=w100-h100")') is not None:
        raise RuntimeError("プロフィール画像を除外できていません。")
    if is_low_rating("5 つ星") or not is_low_rating("2 つ星"):
        raise RuntimeError("星評価の判定に失敗しました。")
    cleaned = clean_review_text("山田太郎\n特別日は最大料金がありません。\n高評価")
    if "山田" in cleaned or "高評価" in cleaned or "特別日" not in cleaned:
        raise RuntimeError("投稿者名の除去に失敗しました。")
    if place_key("https://www.google.com/maps/place/%E6%B5%85%E8%8D%89/data=!3d1!4d2") != "浅草":
        raise RuntimeError("地点キーの正規化に失敗しました。")
    if not use_headless("true") or use_headless("TRUE") is not True:
        raise RuntimeError("HEADLESS_MODE=true でヘッドレスになりません。")
    if use_headless("") or use_headless("false"):
        raise RuntimeError("ローカル実行がヘッドレスになっています。")
    if len(ROTATION_WEEKS) != 2 or any(len(week) != 7 for week in ROTATION_WEEKS):
        raise RuntimeError("2週ローテーションの週数または曜日数が想定外です。")
    if any(len(day) != 16 for week in ROTATION_WEEKS for day in week):
        raise RuntimeError("曜日ごとの巡回エリア数が想定外です。")
    week_a = {query for day in ROTATION_WEEK_A for query in day}
    week_b = {query for day in ROTATION_WEEK_B for query in day}
    if week_a & week_b:
        raise RuntimeError("A週とB週で同じ検索語が重なっています。")
    if select_queries(False, 0, 0)[0] != "恵比寿駅 駐車場 コインパーキング" or len(select_queries(False, 6, 0)) != 16:
        raise RuntimeError("A週の曜日ローテーションの割り当てが想定外です。")
    if select_queries(False, 0, 1)[0] != "池袋駅 東口 駐車場 コインパーキング" or len(select_queries(False, 6, 1)) != 16:
        raise RuntimeError("B週の曜日ローテーションの割り当てが想定外です。")
    if rotation_week_index(datetime(2026, 10, 26, tzinfo=JST)) != 0:
        raise RuntimeError("2026-10-26 は A週になる必要があります。")
    if rotation_week_index(datetime(2026, 11, 2, tzinfo=JST)) != 1:
        raise RuntimeError("2026-11-02 は B週になる必要があります。")
    if len(select_queries(True, 0, 0)) < len(SEARCH_QUERIES):
        raise RuntimeError("全エリア巡回から既存の検索が漏れています。")
    if image_extension("image/png; charset=binary") != ("png", "image/png") or image_extension("image/jpg") != ("jpg", "image/jpeg"):
        raise RuntimeError("画像の拡張子の判定に失敗しました。")
    if image_extension("text/html") is not None or image_extension(None) is not None:
        raise RuntimeError("画像ではない応答を除外できていません。")
    saved_client = globals()["supabase"]
    globals()["supabase"] = None
    try:
        url = "https://lh3.googleusercontent.com/p/abc=s1600"
        if upload_image_to_supabase(url) != url:
            raise RuntimeError("Supabase が使えないときは、元のURLをそのまま返す必要があります。")
    finally:
        globals()["supabase"] = saved_client
    previous = os.environ.pop("HEADLESS_MODE", None)
    try:
        if use_headless(None):
            raise RuntimeError("未指定のときは画面ありで起動する必要があります。")
    finally:
        if previous is not None:
            os.environ["HEADLESS_MODE"] = previous


if __name__ == "__main__":
    self_check()
    if "--check" in sys.argv:
        write_rotation_file()
        print("抽出処理の確認は成功しました。")
    else:
        try:
            scrape_gmaps(all_areas="--all" in sys.argv)
        except Exception as fatal:
            # 巡回そのものが止まったときも、管理画面で気づけるように残す。
            log_scrape("(巡回全体)", 0, 0, "error", f"{type(fatal).__name__}: {fatal}")
            raise
