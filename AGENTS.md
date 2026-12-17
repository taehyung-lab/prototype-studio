# Prototype Studio 작업 기준

작업 절차는 개발 환경에 전역 설치한 [agent-workflow-kit](https://github.com/taehyung-lab/agent-workflow-kit)을 따른다. 이 저장소에 키트 사본이나 버전 파일을 설치하지 않는다.

## 프로젝트 지도

- 제품 목표와 권한은 README.md, 시연 흐름과 미확정 설계는 docs/review-to-preview.md에서 확인한다. 운영팀은 의견과 답글을 남기며 개발자와 관리자만 수정을 반영한다.
- 실제 회의 등록·조회는 src/routes/_app/meetings와 src/features/meetings에 있다. 서버와 DB 생성은 server/server.ts와 server/schema.sql, 실행은 README의 PostgreSQL 절을 따른다. 실제 자료로 테스트하지 않는다. 저장 검사는 별도 studio_test에서 pnpm test:storage로 실행한다.
- 시연 진입은 src/routes/_demo, 화면은 src/features/studio에 있다. 역할 전환은 mock 전용이다. 실제 권한은 서버에서 프로젝트별로 검증해야 한다.
- 공통 웹 동작과 폴더 규칙은 설치한 패키지의 .agents/skills/web-kit-*를 따른다. src/runtime/web-kit.ts가 요청과 세션을 연결한다. starter 예제의 계정과 상품 정책은 Studio 요구사항으로 사용하지 않는다.
- Node 24.19.0, pnpm 10.33.0으로 pnpm check를 실행한다. 시연 검사는 tests/e2e/studio.spec.ts에 있다. CI는 .github/workflows/check.yml을 따른다.
- 공개 저장소이므로 가상 자료만 사용한다. 회의 원본, 실제 댓글, 내부 링크, 비밀값을 커밋하지 않는다.
