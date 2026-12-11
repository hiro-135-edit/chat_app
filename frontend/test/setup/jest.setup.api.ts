// 現在のJest設定でAPIテスト前に読み込むファイルです。文字列変換など不足する機能を補います。
import { TextDecoder as UtilTextDecoder, TextEncoder as UtilTextEncoder } from 'util'
import { MessageChannel } from 'worker_threads'

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const g = globalThis as any

// Node.jsの文字列変換機能を、テスト環境に存在しない場合だけ追加します。
if (!g.TextEncoder) g.TextEncoder = UtilTextEncoder
if (!g.TextDecoder) g.TextDecoder = UtilTextDecoder

// undici が MessagePort を要求する環境があるので補完
// 通信ライブラリが必要とするMessagePort（処理間の通信口）の型を、MessageChannelから補います。
if (!g.MessagePort) g.MessagePort = new MessageChannel().port1.constructor
