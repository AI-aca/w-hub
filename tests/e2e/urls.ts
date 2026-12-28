// 화면 시험이 쓰는 주소는 여기 한 곳에서만 정한다(설정·시험 파일은 이것을 가져다 쓴다).
// 자리(WHUB_TEST_SLOT)는 tests/local/slot.sh 와 같은 규칙: 이 PC(CI 표시가 없음)에서 값이 없으면 기본 자리 0 으로 떨어지지 않고 멈춘다 —
//   값을 빠뜨린 실행이 남의 자리 0 시험 DB 를 지우고(resetDb) 남의 시험 서버에 자료를 넣은 사고(항목 117). 자리 0 을 쓰려면 WHUB_TEST_SLOT=0. CI 는 값 없이 0.
//   자리가 0 이 아닌데 DB 포트(PGPORT)가 없으면 resetDb 가 기본 5433 으로 가므로 그것도 멈춘다(slot.sh 를 거친 실행은 늘 있음).
const env = process.env;
if (!env.WHUB_TEST_SLOT && !env.CI) {
  throw new Error("자리 값이 없습니다: WHUB_TEST_SLOT(0~7)을 주세요(예: WHUB_TEST_SLOT=1). 기본 자리 0 을 쓰려면 WHUB_TEST_SLOT=0 을 적습니다.");
}
const SLOT = Number(env.WHUB_TEST_SLOT || 0);
if (![0, 1, 2, 3, 4, 5, 6, 7].includes(SLOT)) throw new Error(`WHUB_TEST_SLOT 은 0~7 중 하나여야 합니다(지금: ${env.WHUB_TEST_SLOT})`);
if (SLOT !== 0 && !env.PGPORT && !env.SUPABASE_DB_URL) {
  throw new Error(`자리 ${SLOT} 인데 DB 포트(PGPORT)가 없습니다 — 기본 5433(자리 0)으로 가지 않게 멈춥니다. tests/local/slot.sh 를 거쳐(npm run verify 등) 돌리거나 PGPORT 를 주세요.`);
}
// 포트를 환경 변수로 주면 그 값, 없으면 기본값 + 자리 몫(slot.sh 와 같음)
const port = (k: string, def: number) => Number(env[k] ?? def + SLOT * 200);
// 화면(vite) 포트는 E2E_WEB_PORT 로 바꿀 수 있다. 시험 서버(tests/local/serve.ts)도 같은 값으로 허용 출처를 정한다.
export const WEB_PORT = port("E2E_WEB_PORT", 5199);
// localhost 가 아니라 127.0.0.1: 이 PC(Windows)에서 localhost 는 ::1 을 먼저 두드리는데 그 연결이 가끔 10초씩 멈춰 화면 시험이 시간 초과했다(12-25 잼)
export const WEB = `http://127.0.0.1:${WEB_PORT}`;
// 시험 서버 포트도 E2E_API_PORT · E2E_SIGN_PORT 로 바꿀 수 있다(tests/local/serve.ts 와 같은 값).
export const API = `http://127.0.0.1:${port("E2E_API_PORT", 8000)}/api`;
// 시험 서버의 가짜 파일 저장소(tests/server/fake_storage.ts) — 화면 시험이 파일을 미리 넣어 둘 때
export const STORE = `http://127.0.0.1:${port("E2E_STORE_PORT", 8100)}/storage/v1`;
export const SIGN = `http://127.0.0.1:${port("E2E_SIGN_PORT", 8099)}/sign`;
