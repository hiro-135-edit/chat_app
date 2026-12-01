# 機密情報とGit履歴の調査（2026-12-01）

## 結果

ローカルから到達できる全Git参照の88コミット・663個の対象blobを調査しました。値はログ・この文書に掲載していません。暗号化済みファイル・バイナリ・2 MB超のblobは対象外であり、これは全種類の秘密情報を検出する保証ではありません。リモートで未取得の参照・fork・他者のclone・キャッシュは未検査です。

| 場所 | 履歴に存在する内容・候補 | コミット例 |
|---|---|---|
| `backend/.env.production` | AWSアクセスキーIDとsecretの設定、Google OAuth client secret、Rails/Django secretの設定 | `dd01e9f` / `6de33e8` |
| `db/.env.db` | DBパスワード設定 | `a1fd2d9` / `50bde95` / `6de33e8` |
| `nginx/certs/key.pem` | 開発用TLS秘密鍵 | `a1fd2d9` |
| `backend/config/database.yml` | 直接記述されたDBパスワード | `2d43320` |

AWSキーIDについてIAMの利用状況を読み取りましたが、対応するユーザー・有効状態を確認できませんでした。**無効化済みとは断定できません。** OAuth secret等も現用性・有効性を確認していません。現在のCLI認証情報そのものは読み出していません。

TLS証明書はmkcertの開発用証明書でした。公開証明書 `cert.pem` は秘密情報ではありませんが、秘密鍵は公開すべきではありません。ACMの本番証明書の秘密鍵を取得したものではありません。

## ローカルで対応したこと

追加の現用照合で、backendの旧Google Secret、開発DBパスワード、開発TLS鍵がGit履歴と一致しました。Vercel productionの照合、AWSキーの未確認事項、切替・失効手順は[CREDENTIAL_ROTATION.md](CREDENTIAL_ROTATION.md)にまとめています。交換・失効は未実施です。

- `db/.env.db` と `nginx/certs/key.pem` を **Git indexからだけ削除**しました。削除はstage済みですが、ローカルファイルは残っており開発環境から引き続き参照できます。
- `.gitignore` にネストした環境変数ファイル、秘密鍵、State、plan、`.terraform`、ローカル作業領域を追加しました。
- `db/.env.db.example` を追加しました。実パスワードは書いていません。
- `database.yml` の直接記述パスワードを環境変数へ移しました。ローカルのRails起動には `POSTGRES_PASSWORD` または `DATABASE_URL` を設定してください。
- `.dockerignore` で秘密ファイル・State・Git履歴がDocker build contextへ入らないようにしました。Git履歴・コミットは書き換えておらず、Pushもしていません。
- Terraformは秘密値を入力せず、SSM SecureStringのARNのみをECSタスク定義に使います。古いタスク定義に残る平文環境変数の扱いは移行後に別途確認します。

## 承認後に行う対策

1. 履歴に残ったAWSキー・OAuth secret・DB資格情報・署名secretが現用なら交換／失効します。AWS CLIやVercel・OAuth認証に影響するため対象と切替順序を提示してから実施します。
2. 開発用TLS秘密鍵を再生成し、ローカル設定だけに保存します。
3. 必要なら別のミラーcloneで `git filter-repo` による履歴清掃を計画します。削除対象パスと該当資格情報文字列の置換を確認し、force pushの影響・共同作業者の再cloneを説明して承認を得ます。
4. GitHub側のsecret scanningやキャッシュ・forkへの残存も確認します。履歴清掃だけで秘密値を安全に戻すことはできません。

履歴清掃、資格情報の交換、force pushは未実施です。調査スクリプト `python3 scripts/infra/audit_git_secrets.py` は検出した**パス・blob・種類だけ**を出力します。
