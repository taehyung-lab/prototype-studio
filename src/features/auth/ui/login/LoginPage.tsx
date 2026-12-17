// 파일 책임: 로그인 화면. 자격증명 거절(401)은 입력 아래 한 줄로, 그 밖의 실패는 실패 종류 문구로 보인다. 요청·세션·이동은 로그인 flow가 맡는다.
import { failureCopyKey } from '@/shared/lib/failure-copy';
import { Form } from '@/shared/ui/web-kit/form/form';
import { useTranslation } from 'react-i18next';
import { useLoginFlow } from '../../model/login/use-login-flow';
import type { LoginInput } from '../../model/login/login-form';
import { loginFailureCopyKey } from '../../model/login-failure';

const F = Form.of<LoginInput>();

/** 로그인 폼. notice는 세션 종료 사유처럼 이 화면에 들어온 이유, redirect는 로그인 뒤 돌아갈 곳이다. */
export function LoginPage({
  notice,
  showMockHint,
  redirect,
}: {
  readonly notice?: string;
  readonly showMockHint: boolean;
  readonly redirect: string | undefined;
}) {
  const { t } = useTranslation();
  const { editor, setup } = useLoginFlow({ redirect });
  if (setup.isLoading) return <p role="status">계정 확인 중</p>;
  if (setup.isError) return <p role="alert">서버 연결을 확인하고 새로고침해 주세요.</p>;
  const first = setup.data?.needed;

  return (
    <main className="flex min-h-screen items-center justify-center bg-slate-100 px-4">
      <div className="w-full max-w-sm rounded-2xl border border-slate-200 bg-white p-8 shadow-sm">
        <h1 className="text-xl font-semibold text-slate-900">
          {first ? '첫 관리자 계정 만들기' : t('auth.title')}
        </h1>
        {first && (
          <p className="my-3 text-sm text-slate-600">
            이 컴퓨터의 첫 관리자 계정을 설정합니다. 비밀번호는 12~256자로 입력하세요.
          </p>
        )}
        {notice === undefined ? null : (
          <p role="status" className="mt-4 rounded-md bg-amber-50 px-3 py-2 text-sm text-amber-800">
            {notice}
          </p>
        )}
        <Form
          editor={editor}
          protect={false}
          renderFailure={(failure) =>
            first
              ? '아이디는 80자 이하, 비밀번호는 12~256자로 입력하세요. 이미 등록했다면 새로고침하세요.'
              : t(loginFailureCopyKey(failure) ?? failureCopyKey(failure))
          }
        >
          <F.Text name="loginId" label={t('auth.loginId')} autoFocus autoComplete="username" />
          <F.Text
            name="password"
            label={t('auth.password')}
            type="password"
            autoComplete={first ? 'new-password' : 'current-password'}
          />
          <F.Failure />
          <F.Submit>{first ? '계정 만들기' : t('auth.submit')}</F.Submit>
          {showMockHint && <p>{t('auth.mockHint')}</p>}
        </Form>
      </div>
    </main>
  );
}
