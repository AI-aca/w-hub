import { defineConfig } from "@playwright/test";
import { API, WEB, WEB_PORT } from "./urls";
import { useWhubTmp } from "../../tools/tmp.mjs";

// Windows: 브라우저 프로필·첨부 등 Playwright·화면 서버가 만드는 임시 파일을 사용자 임시 폴더 아래 whub-e2e-… 에만 두게 한다(항목 117).
// tools/verify.sh 처럼 이미 whub- 폴더로 돌려 두었으면 그대로 쓴다. 일꾼(worker)은 이 설정을 다시 읽어도 물려받은 값이 whub- 라 새로 만들지 않는다.
if (process.platform === "win32") useWhubTmp("e2e");

// 시험 전용 포트(urls.ts): 개발 서버(5173)나 남아 있는 다른 서버를 재사용하지 않게 따로 띄운다(reuseExistingServer: false).
// 결과 JSON: CI 는 흔들림 집계(tools/flaky-report.mjs)에, 로컬은 증거 보관(tools/verify.sh)에 쓴다.
const RESULTS = `${import.meta.dirname}/../../test-results/e2e-results.json`;

export default defineConfig({
  testDir: ".",
  // 느린 서버 흉내(E2E_API_DELAY_MS, tests/e2e/fixtures.ts)에서는 응답마다 늦어지므로 시험 한 개 시간 한도를 늘린다.
  timeout: process.env.E2E_API_DELAY_MS ? 90_000 : 30_000,
  workers: 1,
  // CI 에서만 다시 시도: 다시 해서 통과한 시험은 '흔들림'으로 따로 집계·보고한다. 모든 시도에서 실패하면 빨강.
  retries: process.env.CI ? 2 : 0,
  reporter: [[process.env.CI ? "dot" : "list"], ["json", { outputFile: RESULTS }]],
  use: { baseURL: `${WEB}/`, viewport: { width: 1360, height: 860 }, locale: "ko-KR" },
  webServer: {
    // 환경 변수는 env 로 넘긴다(명령 앞 'A=b' 는 Windows cmd 에서 안 되고, Git Bash 는 '/' 를 경로로 바꾼다).
    command: `npx vite --config web/vite.config.ts --port ${WEB_PORT} --strictPort`,
    env: { WHUB_BASE: "/", VITE_API_URL: API },
    cwd: "../..",
    url: `${WEB}/`,
    reuseExistingServer: false,
  },
});
