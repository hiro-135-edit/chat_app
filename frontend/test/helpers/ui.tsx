// 画面テストで使う共通処理です。描画・疑似API応答・通信待ちの状態を簡単に作れます。
import { render } from '@testing-library/react';
import { MantineProvider } from '@mantine/core';
import type { ReactNode } from 'react';
// Use the real widget library; only browser APIs absent from jsdom are supplied.
// Mantineの表示設定で包んで描画します。画面部品は実物を使い、テスト用の動作モードにします。
export function renderUI(children: ReactNode) {
    return render(<MantineProvider env="test">{children}</MantineProvider>);
}
// fetch の応答を再現します。200番台を成功とし、本文をJSON・文字列のどちらでも読めるようにします。
export function jsonResponse(data: unknown, status = 200) {
    return {
        ok: status >= 200 && status < 300,
        status,
        json: async () => data,
        text: async () => JSON.stringify(data),
        headers: new Headers({ 'Content-Type': 'application/json' }),
    } as Response;
}
// 完了時点をテスト側で決められるPromise（後で結果が決まる処理）を作ります。
// resolve で成功、reject で失敗を通知できるため、送信中の二重操作などを確認できます。
export function deferred<T>() {
    let resolve!: (value: T) => void;
    let reject!: (reason: unknown) => void;
    const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej; });
    return { promise, resolve, reject };
}
