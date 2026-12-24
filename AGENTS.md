# Prototype Studio 작업 기준

작업 절차는 개발 환경에 전역 설치한 [agent-workflow-kit](https://github.com/taehyung-lab/agent-workflow-kit)을 따른다. 이 저장소에 키트 사본이나 버전 파일을 설치하지 않는다.

## 프로젝트 지도

- 자료로 시연 만들기는 src/routes/_demo/demos와 src/features/demos, server/demos.ts가 맡는다. 등록하는 자료의 양식은 model/plan-file.ts, 빠짐을 대조하는 번호는 model/materials.ts, 시안에서 읽은 항목과 화면을 대조해 자료에 없는 것을 찾는 규칙은 model/source.ts, 화면 설계서의 형식과 근거 검사는 model/screen-spec.ts, 설계서대로 그리고 움직이는 코드는 model/paint-screen.ts, 시안 그림을 깔고 실제 칸을 얹는 코드는 model/paint-picture.ts, 읽은 글자와 AI가 고른 번호를 항목과 자리로 바꾸는 규칙은 model/drawn-view.ts, 수정 요청을 그림에 반영하는 규칙은 model/edit-picture.ts, 시연 계획과 묶은 물음은 model/plan.ts, 정리글과 이전 합의 보호는 model/demo.ts, 내려받는 문서와 격리는 model/demo-html.ts에 있다. AI는 화면 코드를 쓰지 않는다. 화면이 틀리면 설계서나 그리는 코드를 고치고, 특정 업무의 항목 이름을 코드나 지시문에 넣지 않는다. 글자 인식은 server/read-text.ts(macOS에서만 되고, 없으면 AI가 읽는다), 시안과 설계서를 묻는 말은 server/demo-spec.ts, 만들고 고치는 순서는 server/demo-work.ts, 시안 대조와 버튼 검사는 server/demo-check.ts, 저장과 이어하기는 server/demos.ts다. 자료와 시연은 .studio에 저장하며 커밋하지 않는다. server/demos.test.ts, tests/e2e/demo-check.spec.ts, tests/e2e/demo-check-results.spec.ts, tests/e2e/demos.spec.ts, tests/e2e/demo-context.spec.ts, tests/e2e/paint-screen.spec.ts, tests/e2e/paint-picture.spec.ts로 확인하고 모두 가짜 답을 쓴다. 이 서버 파일이나 서버가 읽는 model을 고치면 개발 서버가 다시 시작돼 진행 중인 작업이 멈춘다.

- 로그인 없는 네 화면은 src/routes/_demo/meetings와 src/features/workshop이 맡는다. 브라우저 검사는 tests/e2e/meeting-studio.spec.ts로 실행한다. AI 선택 시 로컬 mock 개발 서버의 server/studio-ai.ts가 작업을 접수하고 server/jobs.ts가 로그인된 Codex를 호출해 저장까지 잇는다. AI를 쓰는 브라우저 검사는 tests/e2e/studio-test.ts의 test를 써서 가상 응답으로 실행한다. 자료를 나누거나 줄이는 규칙은 src/features/workshop/model/source-areas.ts와 changed-sources.ts가 맡고 server/analysis-scope.test.ts가 전체 분석과 비교한다. 시연 안의 검색·등록 동작은 src/features/workshop/model/work-screen.ts가 맡고 server/demo-run.test.ts와 tests/e2e/booking-demo.spec.ts로 확인한다. 서버 작업의 DB 검사는 빈 데이터베이스로 tests/studio-jobs-db.mjs를 실행한다. 실제 계정 검증은 승인받은 가상 자료로 진행한다. server/workspace.ts가 선택한 로컬 포트에서 PostgreSQL을 사용한다. tests/workspace-db.mjs로 브라우저 간 공유를 확인한다. 외부 팀 접속은 연결하지 않았다.

- 제품 목표와 권한은 README.md, 시연 흐름과 미확정 설계는 docs/review-to-preview.md에서 확인한다. 운영팀은 의견과 답글을 남기며 개발자와 관리자만 수정을 반영한다.
- 시연 진입은 src/routes/_demo, 화면은 src/features/studio에 있다. 역할 전환은 mock 전용이다. 실제 권한은 서버에서 프로젝트별로 검증해야 한다.
- 공통 웹 동작과 폴더 규칙은 설치한 패키지의 .agents/skills/web-kit-*를 따른다. src/runtime/web-kit.ts가 요청과 세션을 연결한다. starter 예제의 계정과 상품 정책은 Studio 요구사항으로 사용하지 않는다.
- Node 24.19.0, pnpm 10.33.0으로 pnpm check를 실행한다. 시연 검사는 tests/e2e/studio.spec.ts에 있다. CI는 .github/workflows/check.yml을 따른다.
- 공개 저장소이므로 가상 자료만 사용한다. 회의 원본, 실제 댓글, 내부 링크, 비밀값을 커밋하지 않는다.
