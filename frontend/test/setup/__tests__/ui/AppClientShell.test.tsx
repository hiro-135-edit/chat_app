// 画面全体を包むコンポーネントが、ログイン状態に応じてログインダイアログを開くか確認します。
import { render, screen, fireEvent } from '@testing-library/react'
import AppClientShell from '@/app/AppClientShell'
import { useSession } from 'next-auth/react'
import '@testing-library/jest-dom'

// ログイン情報をテスト用の値に差し替えます。
jest.mock('next-auth/react', () => ({
  __esModule: true,
  useSession: jest.fn(),
}))

// ヘッダーを単純なボタンに置き換え、クリック時の呼び出しだけを再現します。
jest.mock('@/app/components/Header', () => ({
  __esModule: true,
  default: (props: { onLoginClick: () => void }) => (
    <button onClick={props.onLoginClick}>login</button>
  ),
}))

// ダイアログも簡単な表示に置き換え、開閉を担当する親コンポーネントの動作に絞ります。
jest.mock('@/app/components/LoginModal', () => ({
  __esModule: true,
  default: (props: { opened: boolean }) => (props.opened ? <div>modal</div> : null),
}))

const mockUseSession = useSession as unknown as jest.Mock

describe('AppClientShell', () => {
  // 前のテストで設定したログイン情報と呼び出し履歴を消します。
  beforeEach(() => {
    mockUseSession.mockReset()
  })

  // 未ログインなら、初めは非表示のダイアログがログインボタンのクリック後に表示されます。
  it('shows modal when unauthenticated and login clicked', async () => {
    mockUseSession.mockReturnValue({ status: 'unauthenticated', data: null })

    render(
      <AppClientShell>
        <div>child</div>
      </AppClientShell>,
    )

    expect(screen.queryByText('modal')).not.toBeInTheDocument()
    fireEvent.click(screen.getByText('login'))
    expect(await screen.findByText('modal')).toBeInTheDocument()
  })

  // ログイン済みなら、同じ操作をしてもダイアログは表示しません。
  it('does not open modal when authenticated', () => {
    mockUseSession.mockReturnValue({ status: 'authenticated', data: { user: {} } })

    render(
      <AppClientShell>
        <div>child</div>
      </AppClientShell>,
    )

    fireEvent.click(screen.getByText('login'))
    expect(screen.queryByText('modal')).not.toBeInTheDocument()
  })
})
