// 파일 책임: 로그인 뒤 첫 경로. 기본 화면으로 보낸다.
import { createFileRoute, redirect } from '@tanstack/react-router';

export const Route = createFileRoute('/_app/')({
  beforeLoad: () => {
    throw redirect({ to: import.meta.env.PROD ? '/meetings' : '/products', replace: true });
  },
});
