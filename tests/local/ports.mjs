// 시험 포트 묶음(슬롯) — tests/local/slot.sh 와 같은 규칙. 서버 시험의 가짜 서버(구글 키·보관함·홈페이지) 포트를 여기서 정한다.
// WHUB_TEST_SLOT=1~7 이면 기본 포트를 슬롯×200 만큼 옮긴다(같은 PC 에서 전체 시험을 여러 개 동시에). 없거나 0 이면 지금과 같다(slot.sh 와 같은 0~7).
// 포트를 환경 변수로 직접 준 경우(예: WHUB_TEST_JWKS_PORT)는 그 값을 그대로 쓴다.
const get = (k) => (globalThis.Deno ? globalThis.Deno.env.get(k) : globalThis.process?.env?.[k]);
const slot = Number(get("WHUB_TEST_SLOT") || 0);
if (![0, 1, 2, 3, 4, 5, 6, 7].includes(slot)) throw new Error(`WHUB_TEST_SLOT 은 0~7 중 하나여야 합니다(지금: ${get("WHUB_TEST_SLOT")})`);
export const SLOT_OFFSET = slot * 200;
/** 환경 변수 name 이 있으면 그 값, 없으면 기본값 + 슬롯 몫 */
export const testPort = (name, def) => Number(get(name) ?? def + SLOT_OFFSET);
