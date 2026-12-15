// ログイン・登録・プロフィール・パスワード・削除の画面を描画し、操作後の表示や送信内容を確認します。
// 認証や通信はモック（本物の代用品）に置き換え、成功・失敗・処理待ちの状態を再現します。
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useSession, signIn, signOut } from 'next-auth/react';
import LoginModal from '@/app/components/LoginModal';
import ProfileForm from '@/app/components/ProfileForm';
import AuthPassword from '@/app/components/AuthPassword';
import DeleteAccountModal from '@/app/components/DeleteAccountModal';
import SettingTabs from '@/app/components/SettingTabs';
import DeleteTab from '@/app/components/DeleteTab';
import { toast } from '@/lib/toastPopup';
import { deferred, jsonResponse, renderUI } from '../../../helpers/ui';
jest.mock('next-auth/react', () => ({ useSession: jest.fn(), signIn: jest.fn(), signOut: jest.fn() }));
jest.mock('@/lib/toastPopup', () => ({ toast: { success: jest.fn(), error: jest.fn() } }));
const update = jest.fn();
let fetchMock: jest.Mock;
// ボタンが属するフォームを送信します。change はラベルで入力欄を探して値を変更します。
const submit = (buttonName: string) => fireEvent.submit(screen.getByRole('button', { name: buttonName }).closest('form')!);
const change = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label, { exact: true }), { target: { value } });
// 毎回ログイン済み・通信成功の状態から始め、必要なテストだけ失敗や待機中に切り替えます。
beforeEach(() => {
    jest.clearAllMocks();
    (useSession as jest.Mock).mockReturnValue({ data: { userId: '1' }, status: 'authenticated', update });
    update.mockResolvedValue({});
    (signIn as jest.Mock).mockResolvedValue({ ok: true });
    (signOut as jest.Mock).mockResolvedValue(undefined);
    fetchMock = jest.fn().mockResolvedValue(jsonResponse({}));
    global.fetch = fetchMock;
    jest.spyOn(console, 'error').mockImplementation(() => { });
    jest.spyOn(console, 'log').mockImplementation(() => { });
});
// 一時的に差し替えたログ出力を元に戻します。
afterEach(() => jest.restoreAllMocks());
describe('login and registration', () => {
    // 認証エラーを画面用の説明文に変換し、ダイアログを閉じず再入力できることを確認します。
    it.each([
        ['invalid_credentials', 'メールアドレスまたはパスワードが正しくありません。'],
        ['unknown', '登録またはログインに失敗しました。'],
    ])('keeps login open and explains %s', async (error, text) => {
        const close = jest.fn();
        (signIn as jest.Mock).mockResolvedValue({ error });
        renderUI(<LoginModal opened onClose={close}/>);
        const panel = screen.getByRole('tabpanel', { name: 'メールでログイン' });
        fireEvent.change(within(panel).getByLabelText('メール', { exact: false }), { target: { value: 'test@example.com' } });
        fireEvent.change(within(panel).getByLabelText('パスワード', { exact: false }), { target: { value: 'wrong' } });
        submit('ログイン');
        expect(await screen.findByText(text)).toBeInTheDocument();
        expect(close).not.toHaveBeenCalled();
        expect(screen.getByRole('button', { name: 'ログイン' })).toBeEnabled();
    });
    // deferred で認証の完了を保留し、待機中のボタン無効化と、成功後に閉じる動きを確認します。
    // act は認証完了に伴うReactの画面更新をテスト内で反映させます。
    it('submits credentials once while pending and closes after successful login', async () => {
        const pending = deferred<{
            ok: boolean;
        }>();
        (signIn as jest.Mock).mockReturnValue(pending.promise);
        const close = jest.fn();
        renderUI(<LoginModal opened onClose={close}/>);
        const panel = screen.getByRole('tabpanel', { name: 'メールでログイン' });
        fireEvent.change(within(panel).getByLabelText('メール', { exact: false }), { target: { value: 'test@example.com' } });
        fireEvent.change(within(panel).getByLabelText('パスワード', { exact: false }), { target: { value: 'Password123' } });
        await userEvent.click(screen.getByRole('button', { name: 'ログイン' }));
        expect(screen.getByRole('button', { name: 'ログイン' })).toBeDisabled();
        expect(signIn).toHaveBeenCalledWith('credentials', { email: 'test@example.com', password: 'Password123', mode: 'login', redirect: false });
        await act(async () => pending.resolve({ ok: true }));
        expect(close).toHaveBeenCalledTimes(1);
    });
    // Google・Xの外部ログインを選ぶと、指定したサービスと戻り先で認証を開始することを確認します。
    it.each(['google', 'twitter'])('starts %s OAuth with the home callback', async (provider) => {
        renderUI(<LoginModal opened onClose={jest.fn()}/>);
        await userEvent.click(screen.getByRole('button', { name: provider === 'google' ? 'Googleでログイン' : 'Xでログイン' }));
        expect(signIn).toHaveBeenCalledWith(provider, { callbackUrl: '/' });
    });
    // 仮登録の受付後もログインせず、パスワードを消して確認メールを案内します。
    it.each(['accepted', 'validation', 'offline'])('handles pending registration %s without signing in', async (result) => {
        if (result === 'offline') fetchMock.mockRejectedValue(new Error('offline'));
        else fetchMock.mockResolvedValue(jsonResponse(result === 'validation' ? { error_codes: ['password_too_short'] } : { message: 'verification_email_requested' }, result === 'validation' ? 422 : 202));
        renderUI(<LoginModal opened onClose={jest.fn()}/>);
        await userEvent.click(screen.getByRole('tab', { name: '新規登録' }));
        const panel = screen.getByRole('tabpanel', { name: '新規登録' });
        for (const [label, value] of [['名前', 'Alice'], ['メール', 'alice@example.test'], ['パスワード', 'Password123']]) {
            fireEvent.change(within(panel).getByLabelText(label, { exact: false }), { target: { value } });
        }
        submit('登録');
        await waitFor(() => expect(screen.getByRole('button', { name: '登録' })).toBeEnabled());
        expect(signIn).not.toHaveBeenCalled();
        expect(fetchMock).toHaveBeenCalledWith('/api/bff/auth/signup', expect.objectContaining({ method: 'POST', body: JSON.stringify({ name: 'Alice', email: 'alice@example.test', password: 'Password123' }) }));
        if (result === 'accepted') {
            expect(screen.getByRole('status')).toHaveTextContent('30分以内');
            expect(within(panel).getByLabelText('パスワード', { exact: false })).toHaveValue('');
        } else expect(screen.getByRole('alert')).toBeInTheDocument();
    });
    it('resends only for a supplied address and explains rate limiting', async () => {
        renderUI(<LoginModal opened onClose={jest.fn()}/>);
        const panel = screen.getByRole('tabpanel', { name: 'メールでログイン' });
        fireEvent.change(within(panel).getByLabelText('メール', { exact: false }), { target: { value: 'pending@example.test' } });
        fetchMock.mockResolvedValueOnce(jsonResponse({}, 202)).mockResolvedValueOnce(jsonResponse({ error: 'rate_limited' }, 429));
        await userEvent.click(within(panel).getByRole('button', { name: /再送/ }));
        expect(await screen.findByRole('status')).toHaveTextContent('再送可能');
        await userEvent.click(within(panel).getByRole('button', { name: /再送/ }));
        expect(await screen.findByRole('alert')).toHaveTextContent('上限');
    });
    // 必須入力が空の状態でボタンを押しても、認証関数を呼び出さないことを確認します。
    it('uses browser-required/email validation before invoking signIn', async () => {
        renderUI(<LoginModal opened onClose={jest.fn()}/>);
        await userEvent.click(screen.getByRole('button', { name: 'ログイン' }));
        expect(signIn).not.toHaveBeenCalled();
    });
});
describe('profile', () => {
    const renderProfile = (email = 'alice@example.com') => renderUI(<ProfileForm initialName="Alice" initialEmail={email} userId="1"/>);
    it('shows the original address until the replacement has been verified', async () => {
        fetchMock.mockResolvedValue(jsonResponse({name: 'Alice', email: 'alice@example.com', email_confirmation_required: true}));
        renderProfile();
        change('メールアドレス', 'pending@example.test');
        expect(screen.getByRole('button', { name: '承認メールを送信' })).toBeDisabled();
        submit('承認メールを送信');
        expect(fetchMock).not.toHaveBeenCalled();
        change('現在のパスワード', 'Old12345');
        submit('承認メールを送信');
        expect(await screen.findByRole('status')).toHaveTextContent('現在のメールアドレスに承認メール');
        expect(screen.queryByLabelText('現在のパスワード')).not.toBeInTheDocument();
        expect(screen.getByLabelText('メールアドレス')).toHaveValue('alice@example.com');
        expect(update).toHaveBeenCalledWith();
    });
    it('does not ask for or submit a password when only the name changes', async () => {
        renderProfile();
        change('ユーザー名', 'Bob');
        change('メールアドレス', 'bob@example.com');
        change('現在のパスワード', 'Old12345');
        change('メールアドレス', 'ALICE@example.com');
        expect(screen.queryByLabelText('現在のパスワード')).not.toBeInTheDocument();
        submit('更新');
        await waitFor(() => expect(update).toHaveBeenCalled());
        expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({name: 'Bob'});
    });
    // 外部ログインで作られた仮のメールアドレスに対して、案内が表示されることを確認します。
    it.each(['oauth-google-123@example.invalid', ' OAUTH-X-123@example.invalid '])('warns about placeholder address %s', (email) => {
        renderProfile(email);
        expect(screen.getByText(/現在のメールアドレスは仮/)).toBeInTheDocument();
    });
    // 更新待ちの二重送信を防ぎ、APIが成功してからログイン情報の名前・メールを更新します。
    it('saves edited fields and updates the session only after the API succeeds', async () => {
        const pending = deferred<Response>();
        fetchMock.mockReturnValue(pending.promise);
        renderProfile();
        change('ユーザー名', 'Bob');
        change('メールアドレス', 'bob@example.com');
        change('現在のパスワード', 'Old12345');
        submit('承認メールを送信');
        submit('更新中...');
        expect(fetchMock).toHaveBeenCalledTimes(1);
        expect(update).not.toHaveBeenCalled();
        await act(async () => pending.resolve(jsonResponse({})));
        expect(update).toHaveBeenCalledWith();
        expect(fetchMock).toHaveBeenCalledWith('/api/bff/profile', expect.objectContaining({ method: 'PATCH', body: JSON.stringify({ name: 'Bob', email: 'bob@example.com', current_password: 'Old12345' }) }));
        expect(toast.success).toHaveBeenCalled();
    });
    // 入力エラー・不正な応答・通信失敗・ログイン情報の更新失敗でも、入力を残して再試行できることを確認します。
    it.each(['validation', 'invalid-json', 'network', 'session'])('retains edits and restores retry after %s failure', async (failure) => {
        if (failure === 'validation')
            fetchMock.mockResolvedValue(jsonResponse({ error: 'invalid_email' }, 422));
        if (failure === 'invalid-json')
            fetchMock.mockResolvedValue({ ok: false, json: async () => { throw new SyntaxError(); } });
        if (failure === 'network')
            fetchMock.mockRejectedValue(new Error('offline'));
        if (failure === 'session')
            update.mockRejectedValueOnce(new Error('session failed'));
        renderProfile();
        change('ユーザー名', 'Changed');
        submit('更新');
        await waitFor(() => expect(toast.error).toHaveBeenCalled());
        expect(screen.getByLabelText('ユーザー名')).toHaveValue('Changed');
        expect(screen.getByRole('button', { name: '更新' })).toBeEnabled();
        expect(toast.success).not.toHaveBeenCalled();
    });
});
describe('password decision table', () => {
    // 現在・新規・確認用のパスワードをまとめて入力する、各テスト共通の操作です。
    const fill = (current: string, next: string, confirmation: string) => {
        change('現在のパスワード', current);
        change('新しいパスワード', next);
        change('新しいパスワード（確認）', confirmation);
    };
    // 表の各行で未入力・確認不一致・旧パスワードと同一を再現し、APIを呼ぶ前にエラーを出します。
    it.each([
        ['', '', '', '現在のパスワードを入力してください'],
        ['   ', 'Next1234', 'Next1234', '現在のパスワードを入力してください'],
        ['Old12345', ' ', 'Next1234', '新しいパスワードを入力してください'],
        ['Old12345', 'Next1234', ' ', '確認用の新しいパスワードを入力してください'],
        ['Old12345', 'Next1234', 'Other123', '新しいパスワードが確認用と一致していません'],
        ['Old12345', 'Old12345', 'Old12345', '現在のパスワードとは別の新しいパスワードを入力してください'],
    ])('rejects invalid combination (%s, %s, %s) before transport', (a, b, c, error) => {
        renderUI(<AuthPassword />);
        fill(a, b, c);
        submit('確認メールを送信');
        expect(fetchMock).not.toHaveBeenCalled();
        expect(toast.error).toHaveBeenCalledWith(error);
    });
    // 送信中の再送信を防ぎ、申請受付後は3つのパスワード欄をすべて空にします。
    it('prevents duplicate requests then clears all secrets after success', async () => {
        const pending = deferred<Response>();
        fetchMock.mockReturnValue(pending.promise);
        renderUI(<AuthPassword />);
        fill('Old12345', 'Next1234', 'Next1234');
        submit('確認メールを送信');
        fireEvent.submit(screen.getByLabelText('現在のパスワード').closest('form')!);
        expect(fetchMock).toHaveBeenCalledTimes(1);
        await act(async () => pending.resolve(jsonResponse({ message: 'verification_email_requested' }, 202)));
        for (const label of ['現在のパスワード', '新しいパスワード', '新しいパスワード（確認）'])
            expect(screen.getByLabelText(label)).toHaveValue('');
        expect(toast.success).toHaveBeenCalledWith('確認メールの送信を受け付けました');
        expect(screen.getByRole('status')).toHaveTextContent('30分以内');
    });
    // 認証エラー・JSON解析失敗・通信失敗の後も、入力を残して変更操作を再試行できることを確認します。
    it.each(['rejected', 'invalid-json', 'offline'])('keeps the form available after %s', async (kind) => {
        if (kind === 'rejected')
            fetchMock.mockResolvedValue(jsonResponse({ error: 'invalid_password' }, 401));
        if (kind === 'invalid-json')
            fetchMock.mockResolvedValue({ ok: false, json: async () => { throw new SyntaxError(); } });
        if (kind === 'offline')
            fetchMock.mockRejectedValue(new Error('offline'));
        renderUI(<AuthPassword />);
        fill('Old12345', 'Next1234', 'Next1234');
        submit('確認メールを送信');
        await waitFor(() => expect(toast.error).toHaveBeenCalled());
        expect(screen.getByLabelText('現在のパスワード')).toHaveValue('Old12345');
        expect(screen.getByRole('button', { name: '確認メールを送信' })).toBeEnabled();
    });
});
describe('account deletion and logout', () => {
    const renderDelete = (close = jest.fn()) => renderUI(<DeleteAccountModal opened onClose={close}/>);
    // この画面は確認メールの送信だけを行い、削除やログアウトはまだ実行しません。
    it('queues confirmation once and preserves the session', async () => {
        const pending = deferred<Response>(); fetchMock.mockReturnValue(pending.promise);
        renderDelete(); submit('削除確認メールを送信'); submit('削除確認メールを送信');
        expect(fetchMock).toHaveBeenCalledTimes(1);
        expect(screen.getByRole('button', { name: 'キャンセル' })).toBeDisabled();
        await act(async () => pending.resolve(jsonResponse({}, 202)));
        expect(screen.getByRole('status')).toHaveTextContent('メールをご確認');
        expect(signOut).not.toHaveBeenCalled();
        expect(fetchMock).toHaveBeenCalledWith('/api/bff/auth/email/deletion/request', expect.objectContaining({ method: 'POST', body: '{}' }));
    });
    it.each(['rejected', 'invalid-json', 'offline'])('preserves the account session after %s', async (kind) => {
        if (kind === 'rejected') fetchMock.mockResolvedValue(jsonResponse({ error: 'verified_email_required' }, 422));
        if (kind === 'invalid-json') fetchMock.mockResolvedValue({ ok: false, json: async () => { throw new SyntaxError(); } });
        if (kind === 'offline') fetchMock.mockRejectedValue(new Error('offline'));
        renderDelete(); submit('削除確認メールを送信');
        expect(await screen.findByRole('alert')).toBeInTheDocument();
        expect(signOut).not.toHaveBeenCalled();
        expect(screen.getByRole('button', { name: 'キャンセル' })).toBeEnabled();
    });
    it('closes without a destructive request when cancelled', async () => {
        const close = jest.fn(); renderDelete(close);
        await userEvent.click(screen.getByRole('button', { name: 'キャンセル' }));
        expect(close).toHaveBeenCalled(); expect(fetchMock).not.toHaveBeenCalled();
    });
    // Rails側のログアウト通信が失敗しても、NextAuthのログアウト処理を呼ぶことを確認します。
    it('allows logout despite the absent Rails logout proxy', async () => {
        fetchMock.mockRejectedValue(new Error('offline'));
        renderUI(<DeleteTab />);
        submit('ログアウト');
        await waitFor(() => expect(signOut).toHaveBeenCalledWith({ callbackUrl: '/' }));
    });
    // 認証セッションの終了自体が失敗したら、エラーを表示して再試行できるようにします。
    it('reports a failed signOut and permits retry', async () => {
        (signOut as jest.Mock).mockRejectedValueOnce(new Error('session failed'));
        renderUI(<DeleteTab />);
        submit('ログアウト');
        expect(await screen.findByText(/ログアウトに失敗しました/)).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'ログアウト' })).toBeEnabled();
    });
    // 設定タブの切り替えと削除ダイアログの開閉ができ、プロフィール表示へ戻れることを確認します。
    it('switches profile/password/deletion tabs and opens then closes the deletion dialog', async () => {
        renderUI(<SettingTabs initialName="Alice" initialEmail="a@example.com" userId="1"/>);
        await userEvent.click(screen.getByRole('button', { name: '認証とパスワード' }));
        expect(screen.getByLabelText('現在のパスワード')).toBeInTheDocument();
        await userEvent.click(screen.getByRole('button', { name: 'ログアウトとアカウント削除' }));
        await userEvent.click(screen.getByRole('button', { name: 'アカウント削除' }));
        expect(screen.getByRole('dialog')).toBeInTheDocument();
        await userEvent.click(screen.getByRole('button', { name: 'キャンセル' }));
        await userEvent.click(screen.getByRole('button', { name: 'プロフィール' }));
        expect(screen.getByLabelText('ユーザー名')).toHaveValue('Alice');
    });
});
