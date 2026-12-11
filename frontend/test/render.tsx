// test/render.tsx
// 認証情報を利用する画面部品を、共通の準備付きで描画する補助ファイルです。
import type { ReactNode } from 'react'
import { render, type RenderOptions } from '@testing-library/react'
import { SessionProvider } from 'next-auth/react'

type Props = {
  children: ReactNode
  session?: Parameters<typeof SessionProvider>[0]['session']
}

// SessionProviderで子要素を包み、ログイン情報を下の画面部品へ渡します。未指定なら未ログインです。
function Providers({ children, session = null }: Props) {
  return (
    <SessionProvider session={session}>
      {children}
    </SessionProvider>
  )
}

// 描画対象とオプションを受け取り、認証用のラッパーを自動で追加します。
export function renderWithProviders(
  ui: ReactNode,
  options?: Omit<RenderOptions, 'wrapper'> & { session?: Props['session'] },
) {
  // ログイン情報だけを取り出し、それ以外のオプションは描画関数へ渡します。
  const { session, ...rest } = options ?? {}
  return render(ui, {
    wrapper: ({ children }) => <Providers session={session}>{children}</Providers>,
    ...rest,
  })
}
