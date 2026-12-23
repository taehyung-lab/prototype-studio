import { workspace } from './server/workspace';
import { studioAI } from './server/studio-ai';
import { demoStudio } from './server/demos';
// 파일 책임: 개발 서버·빌드 설정. 파일 route 생성(TanStack Router), React, Tailwind 4를 연결한다.
import tailwindcss from '@tailwindcss/vite';
import { tanstackRouter } from '@tanstack/router-plugin/vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath, URL } from 'node:url';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [
    workspace(),
    studioAI(),
    demoStudio(),
    tanstackRouter({
      target: 'react',
      autoCodeSplitting: true,
      routeFileIgnorePattern: '\\.test\\.',
    }),
    react(),
    tailwindcss(),
  ],
  // 지연 route에서 사용하는 TSX subpath도 시작 전에 prebundle해 CJS 의존성을 ESM으로 연결한다.
  optimizeDeps: {
    // 검토용 사본의 React가 섞이지 않도록 앱과 시안, 검사 페이지에서만 검색한다.
    entries: ['index.html', 'docs/*.html', 'web-kit-checks/*.html'],
    include: ['@boosterlab/web-kit/permission'],
    extensions: ['.tsx'],
  },
  // 등록한 자료와 시연은 화면 코드가 아니다. 저장할 때 개발 서버가 다시 읽지 않게 한다.
  server: { watch: { ignored: ['**/.studio/**'] } },
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
});
