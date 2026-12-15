// 시험 DB 는 이 PC 안만(항목 117 안전) — 규칙은 이 파일 한 곳. 시험이 쓰는 DB 주소(PGHOST·PGHOSTADDR·SUPABASE_DB_URL·DATABASE_URL)가 하나라도
//   localhost · 127.0.0.1 · ::1 · 유닉스 소켓 폴더(/…)가 아니면 그 길은 아무 데도 접속하지 않고 3 으로 끝난다.
// 부르는 곳: sql.mjs(실행 전 · --check 로 slot.sh 와 db_reset.sh 가 부름) · serve.ts(켜질 때) · pg_guard.ts(tests/server · tests/migrate · tests/local 의
//   deno.json 이 "postgres" 를 이 파일로 돌림 — deno test 를 바로 돌려도 연결 전에 막힘). node 와 deno 둘 다 읽는다(가져오는 것 없음).
const LOCAL = new Set(["localhost", "127.0.0.1", "::1", "[::1]"]);
const localHost = (h) => String(h).split(",").every((x) => { const v = x.trim().toLowerCase(); return v === "" || v.startsWith("/") || LOCAL.has(v); });

/** 바깥 주소로 잡힌 변수 이름과 그 호스트(주소 전체는 비밀번호가 들 수 있어 내지 않는다). 없으면 빈 목록 */
export function outside(env) {
  const bad = [];
  for (const k of ["PGHOST", "PGHOSTADDR"]) if (env[k] && !localHost(env[k])) bad.push(`${k}=${env[k]}`);
  for (const k of ["SUPABASE_DB_URL", "DATABASE_URL"]) {
    if (!env[k]) continue;
    let u;
    try { u = new URL(env[k]); } catch { bad.push(`${k}=(주소로 읽히지 않음)`); continue; }
    const hosts = [decodeURIComponent(u.hostname), ...u.searchParams.getAll("host"), ...u.searchParams.getAll("hostaddr")];
    if (!hosts.every(localHost)) bad.push(`${k} 의 호스트=${hosts.filter((h) => !localHost(h)).join(",")}`);
  }
  return bad;
}
/** 막을 때 알리는 글 */
export const outsideMsg = (who, bad) => `${who}: 시험 DB 주소가 이 PC 밖입니다(${bad.join(" · ")}). 아무것도 하지 않고 멈춥니다 — 시험은 localhost 의 시험 DB 에만 합니다.`;
