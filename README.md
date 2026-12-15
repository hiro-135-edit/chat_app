# ツナガル

## 1. 概要
![ツナガル](assets/tsunagaru.png)
- デモURL（本番環境）：[chatroomblog.com](https://chatroomblog.com/)
- テストアカウント：
  - email: guest1@example.com
  - password: password1234

## 2. 開発背景（なぜ作ったのか）
私は色んな人と話すことが好きで、人と人が気軽につながり、楽しめるコンテンツを作りたいと考えていました。しかし、既存のサービスにはシンプルで使いやすいが、UIが古風（例：4chan）、モダンだが機能が多すぎて初心者には使いづらいもの（例：X、Discord）です。そこで私は、シンプルさとモダンさの中間にあるアプリを作りたいと考え、その構想から生まれたのが「ツナガル」 です。

## 3. 使用技術
### フロントエンド
- React 19.2.3
- Next.js 15.5.9
- TypeScript 5.9.3

#### 認証
- NextAuth 4.24.13

#### UI / デザイン
- Mantine 8.3.12
- Tailwind CSS 3.4.19
- Headless UI 2.2.9
- Tabler Icons 3.36.1
- Framer Motion 12.23.26
- Lucide React 1.89.0

#### コード品質
- ESLint 9.39.2
- Prettier

#### テスト
- Jest 30.2.0
- React Testing Library 16.3.2

### バックエンド
- Ruby 3.3.10
- Rails 7.2.3
- PostgreSQL 15（ローカルDocker） / pg 1.5.9

#### 認証
- Devise 4.9.4
- JWT（devise-jwt 0.12.1）
- OAuth（Google・X）
- Action Mailer / Active Job（ローカル受信はMailpit）

#### コード品質
- rubocop 1.81.7

#### テスト
- rspec-rails 8.0.2

### インフラ
-  AWS(Route53 / ALB / VPC / ECR / ECS Fargate / RDS PostgreSQL / S3) / Nginx / Vercel

#### CI / CD: GitHub Actions

#### 環境構築: Docker / Docker Compose

## 4. 機能一覧
- ユーザー登録 / ログイン / ログアウト / 削除 /　パスワード変更
- Google・Xでのログイン
- 新規登録・アドレス変更・アカウント削除のメール確認、ログイン成功時のメール通知（第10節）
- ルーム作成 / 一覧 / 削除
- メッセージ投稿 / 一覧 / 編集 / 削除
- メールアドレス・名前の変更機能 

### 閲覧・投稿の権限
- 未ログインでも、ルーム一覧・ルーム詳細・メッセージ一覧を閲覧できます。ルームのURLを直接開く場合や、別タブで開く場合も同様です。
- 未ログイン時のチャット画面には、入力欄の代わりにログイン案内を表示します。
- ルーム作成、メッセージの投稿・編集・削除、アカウント設定はログインが必要です。書き込みAPIでもログインを確認するため、画面を経由しない未ログインのリクエストは拒否します。
- Next.jsからRailsへの共有トークンによるアクセス制限と、編集・削除時の所有者確認は維持しています。

変更時の検証（2026-12-10）：`frontend/` で `npm run test:coverage -- --ci`（198件成功、行86.47%・分岐81.25%）、`npx --no-install tsc --noEmit --incremental false`、`npm run lint`、`npm run build` が成功しました。テストでは未ログインでのルーム・本文の閲覧、通常クリック・中央クリック、投稿・編集・削除APIの401応答、編集中にログインが切れた場合の操作制限、ログイン済みの投稿・編集・削除を確認しています。

## 5. ER図
![ER図](assets/ER図.png)

## 6. インフラ構成図
![インフラ構成図](assets/インフラ構成図.jpg)