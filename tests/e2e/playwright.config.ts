import { defineConfig } from "@playwright/test";

// 시험 전용 포트: 개발 서버(5173)나 남아 있는 다른 서버를 재사용하지 않게 따로 띄운다(reuseExistingServer: false).
const PORT = 5199;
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
  use: { baseURL: `http://localhost:${PORT}/`, viewport: { width: 1360, height: 860 }, locale: "ko-KR" },
  webServer: {
    // 환경 변수는 env 로 넘긴다(명령 앞 'A=b' 는 Windows cmd 에서 안 되고, Git Bash 는 '/' 를 경로로 바꾼다).
    command: `npx vite --config web/vite.config.ts --port ${PORT} --strictPort`,
    env: { WHUB_BASE: "/", VITE_API_URL: "http://localhost:8000/api" },
    cwd: "../..",
    url: `http://localhost:${PORT}/`,
    reuseExistingServer: false,
  },
});
