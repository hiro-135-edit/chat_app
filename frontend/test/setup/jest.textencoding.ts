// test/setup/jest.textencoding.ts
// 文字列とバイト列を変換するTextEncoder・TextDecoderを、Node.jsから補う準備ファイルです。
import { TextDecoder, TextEncoder } from 'node:util'

// 既にある実装は上書きせず、不足した場合だけ追加します。
if (!globalThis.TextEncoder) {
  globalThis.TextEncoder = TextEncoder
}

// 型の違いはTypeScriptに伝えて調整し、実行時にはNode.jsのTextDecoderをそのまま設定します。
if (!globalThis.TextDecoder) {
  globalThis.TextDecoder = TextDecoder as unknown as typeof globalThis.TextDecoder
}
