import { http } from '@/runtime/web-kit';
// 파일 책임: 로그인 요청. 세션 밖 공개 요청이다(runtime/web-kit의 isPublic). 서버 로그아웃은 세션 계약이라 runtime이 보낸다.
import { signIn as signInRequest } from '@/api/generated/auth/auth';
import type { LoginValues } from '../model/login/login-form';

/** 로그인 응답. 성공하면 access 토큰이 있다(로컬 서버에서는 8시간 뒤 다시 로그인한다). */
export interface SignInResponse {
  readonly accessToken: string;
}

/** 로그인 요청만 보낸다. 세션 시작·이동은 하지 않는다(로그인 flow의 완료 단계가 맡는다). */
export async function signIn(values: LoginValues): Promise<SignInResponse> {
  return {
    accessToken: (await signInRequest({ loginId: values.loginId, password: values.password }))
      .accessToken,
  };
}

export const setupQuery = {
  queryKey: ['setup'],
  queryFn: () => http.requestData<{ needed: boolean }>({ url: '/api/auth/setup' }),
  enabled: import.meta.env.PROD,
  staleTime: 0,
  gcTime: 0,
};
export function setupOwner(values: LoginValues) {
  return http.requestData<SignInResponse>({ url: '/api/auth/setup', method: 'POST', data: values });
}
