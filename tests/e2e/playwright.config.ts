import { defineConfig } from "@playwright/test";
import { API, WEB, WEB_PORT } from "./urls";

// Windows: 브라우저 프로필·첨부 등 임시 파일은 사용자 임시 폴더 아래 whub- 폴더에만 둔다(항목 117). 이 설정은 따로 읽히는 프로세스에서 돌아
// 여기서 환경을 바꿔도 시험 일꾼에게 가지 않으므로, 띄우기 전에 바꾸는 npm run test:e2e(tools/e2e.mjs)·tools/verify.sh 로 돌린다. 아니면 알리기만 한다.
if (process.platform === "win32" && !/[\\/]whub-[^\\/]+([\\/]|$)/.test(process.env.TEMP ?? "")) {
  console.warn("[임시 폴더] TEMP 가 whub- 폴더가 아닙니다 — 브라우저 임시 파일이 사용자 임시 폴더 바로 아래에 생깁니다. npm run test:e2e -- <인자> 로 돌려 주세요.");
}

// 시험 전용 포트(urls.ts): 개발 서버(5173)나 남아 있는 다른 서버를 재사용하지 않게 따로 띄운다(reuseExistingServer: false).
// 결과 JSON: CI 는 흔들림 집계(tools/flaky-report.mjs)에, 로컬은 증거 보관(tools/verify.sh)에 쓴다.
const RESULTS = `${import.meta.dirname}/../../test-results/e2e-results.json`;

// E2E_BUILT=1(기본 꺼짐, CI 는 쓰지 않음): 개발 서버 대신 배포와 같은 한 묶음(vite build → dist)을 띄운다. 쓰는 법과 못 돌리는 시험은 README.md '화면 시험을 빨리 돌리기'.
//   개발 서버는 코드 파일 수백 개를 하나씩 주고 시험마다 새 브라우저가 처음부터 다시 받아, 바쁜 PC 에서 화면 한 번 여는 데 십여 초가 걸린다(2026-12-31). 기다리는 한도는 그대로 두고 받는 양을 줄인다
const BUILT = process.env.E2E_BUILT === "1", VITE = "npx vite", CONF = "--config web/vite.config.ts";

export default defineConfig({
  testDir: ".",
  // 시작 전: 시험 서버(serve.ts)가 지금 서버 함수 코드로 떠 있는지(띄워 둔 채 가지를 바꾼 낡은 서버면 까닭을 알리고 멈춤 — api_fresh.ts)
  globalSetup: "./api_fresh.ts",
  // 느린 서버 흉내(E2E_API_DELAY_MS, tests/e2e/fixtures.ts)에서는 응답마다 늦어지므로 시험 한 개 시간 한도를 늘린다.
  timeout: process.env.E2E_API_DELAY_MS ? 90_000 : 30_000,
  workers: 1,
  // CI 에서만 다시 시도: 다시 해서 통과한 시험은 '흔들림'으로 따로 집계·보고한다. 모든 시도에서 실패하면 빨강.
  expect: { timeout: process.env.GUIDE_CLIPS === "1" ? 120_000 : 5_000 }, // 안내 그림을 찍을 때만 길게(guide_steps.ts LOAD 와 같은 까닭). 5초 = Playwright 기본값
  retries: process.env.CI ? 2 : 0,
  // CI 에서 실패가 이만큼 쌓이면 남은 시험을 멈춘다 — 서버·로그인이 깨진 run 이 시험마다 30초 × 3번씩 몇 시간을 먹지 않게.
  //   shard 로 나눠 돌리면 shard 마다 따로 세므로 workflow 가 E2E_MAX_FAILURES 로 나눠 줄 수 있다
  maxFailures: process.env.CI ? Number(process.env.E2E_MAX_FAILURES ?? 40) : 0,
  // CI 에서 시험 묶음 하나가 75분을 넘으면 멈춘다 — 시험 하나의 시간 한도(timeout)로 안 끊기는 곳에서 출력 없이 멈춘 run(PR 319, 29분 두 번)도 끝나게.
  //   workflow 단계 한도 80분보다 먼저 끝나 결과 JSON·흔들림 집계·증거가 남는다
  globalTimeout: process.env.CI ? 75 * 60_000 : 0,
  // CI 보고는 줄마다(line) — 어느 시험에서 도는지·막혔는지 로그에서 바로 보이게(dot 은 끝나기 전에는 안 보임)
  reporter: [[process.env.CI ? "line" : "list"], ["json", { outputFile: RESULTS }]],
  // 브라우저 날짜 = 한국 날짜(서버 todayKST 와 같게). CI 기계는 UTC 라 한국 0~9시에 화면의 '오늘'이 하루 늦어 홈 카드 수와 화면 수가 어긋났다(PR 308 CI).
  // 글자 다듬기는 회색(--disable-lcd-text): Windows 기본 LCD(서브픽셀) 다듬기는 글자 가장자리에 주황 · 파랑 화소를 남겨, 세로 획이 촘촘한 ㅃ(뺌 · 빠 · 빼)이
  //   사진에서 다른 색 · 굵기로 보였다(글꼴에 글자가 빠진 것이 아님 — 같은 글꼴로 그려짐, 색 번진 화소 1718 → 0, 총괄 12-22). 사진을 보는 시험이 많아 화면 시험 전체에 둔다
  use: { baseURL: `${WEB}/`, viewport: { width: 1360, height: 860 }, locale: "ko-KR", timezoneId: "Asia/Seoul", launchOptions: { args: ["--disable-lcd-text"] } },
  webServer: {
    // 환경 변수는 env 로 넘긴다(명령 앞 'A=b' 는 Windows cmd 에서 안 되고, Git Bash 는 '/' 를 경로로 바꾼다).
    command: `${BUILT ? `${VITE} build ${CONF} && ${VITE} preview` : VITE} ${CONF} --host 127.0.0.1 --port ${WEB_PORT} --strictPort`,
    env: { WHUB_BASE: "/", VITE_API_URL: API },
    cwd: "../..",
    url: `${WEB}/`,
    reuseExistingServer: false,
  },
});
