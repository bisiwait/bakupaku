# バクパク（BAKUPAKU）

看板の「最大料金」の下にある例外条件を地図と料金計算で見る、初期のWebアプリです。

## 起動

```bash
npm install
npm run dev
```

http://localhost:3000 を開きます。Supabaseを未設定にすると、東京近郊の架空サンプルで動きます。

地図のタイル処理には `public/maplibre-gl-worker.mjs` を使います。MapLibreを上げたときは、`node_modules/maplibre-gl/dist/maplibre-gl-worker.mjs` を同じ場所へコピーし直してください。

## Supabase

1. `supabase/schema.sql` をSQL Editorで実行する
2. サンプル地点も入れる場合は `supabase/seed.sql` を続ける
3. `.env.example` を `.env.local` にコピーし、Project URLと anon key を入れる
4. 既存プロジェクトへ看板の引用列を足す場合は `supabase/quoted-text.sql` を実行する
5. 全国の架空サンプルを入れる場合は、service role key を `SUPABASE_SERVICE_ROLE_KEY` に入れ、`npm run seed:parkings` を実行する

環境変数があるときはサンプルを混ぜず、データベースの内容だけを表示します。未設定のときは、東京近郊と全国の架空サンプルを地図に出します。

## 主なルート

- `/` ランディングと地図、試算
- `/parking/[id]` 看板の転記と差額
- `/report` 表記メモの投稿
- `/legal` 免責
- `GET /api/parkings` 一覧と近傍検索
- `POST /api/parkings` 地点の追加
- `GET /api/parkings/[id]`
- `GET|POST /api/reports`
- `POST /api/simulate`
- `POST /api/parse-kanban` 看板画像のOCR。JSONの data URL / Base64、または multipart の `image`。`GEMINI_API_KEY` が無いときは注記テキストだけを分類する
- `/p/[id]` シェア用の個別ページ。OGP画像は `GET /api/og?id=`
- `npm run import:parkings -- data/raw-parkings.sample.json --dry-run` 外部JSONの分類確認。投入するときは `--dry-run` を外し、`data/raw-parkings.json` を読む

OGP画像の日本語には、OFLの Zen Kaku Gothic New Bold（`assets/ZenKakuGothicNew-Bold.ttf`）を使っています。
