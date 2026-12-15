// 시험 DB 는 이 PC 안만(항목 117 안전) — 규칙은 이 파일 한 곳. node 와 deno 둘 다 읽는다(가져오는 것 없음).
// 원칙(#169 검수 Rv169): 확인한 값과 접속에 쓰는 값이 같아야 한다.
//   · envBad(env)  = 환경 변수 단계 확인(접속 전, 클라이언트를 만들기 전). 주소는 postgres.js 와 같은 방식으로 뽑아 판정한다.
//   · optionsBad(o) = postgres.js 가 실제로 접속에 쓸 값(sql.options — 호스트 목록·포트 목록·소켓 경로)을 판정한다. 클라이언트를 만든 직후, 첫 질의(첫 접속) 전에 부른다.
//   · resolve(env) = 확인을 거친 접속 값(호스트·포트·DB 이름). sql.mjs 는 환경 변수가 아니라 이 값만으로 접속한다.
//   psql 은 시험 길에서 쓰지 않는다(db_reset.sh 도 sql.mjs 로). libpq 가 읽는 변수(PGSERVICE·PGSERVICEFILE)는 있으면 막는다.
// 부르는 곳: sql.mjs · serve.ts · pg_guard.ts(tests/server · tests/migrate · tests/local 의 deno.json 이 "postgres" 를 이 파일로 돌림) ·
//   tools/live-check/admission.ts(--db 정리).
const LOCAL = new Set(["localhost", "127.0.0.1", "::1", "[::1]"]);
// 소켓 폴더: 유닉스 경로(/…) 또는 Git Bash 가 바꿔 넘긴 Windows 경로(C:/… — PGHOST=/tmp 이 node·deno 에 이렇게 옴). 빈칸·쉼표 없음
const SOCKET = /^(?:\/|[A-Za-z]:[\\/])[^\s,]*$/;
const PORT = /^\d{1,5}$/;
const isLocalName = (h) => LOCAL.has(String(h).trim().toLowerCase());

/** postgres.js(src/index.js parseUrl)와 같은 방식으로 연결 문자열의 호스트 부분을 뽑는다: '://' 뒤 첫 '/'·'?' 앞, 첫 '@' 뒤.
 *  @ 가 둘 이상이거나 쉼표(여러 호스트)가 있으면 읽는 쪽마다 다르게 읽을 수 있어 막는다 */
export function urlBad(name, url) {
  const s = String(url);
  if (!/^postgres(?:ql)?:\/\//i.test(s)) return [`${name}=(postgres:// 주소가 아님)`];
  const part = s.slice(s.indexOf("://") + 3).split(/[?/]/)[0];
  const bad = [];
  if ((part.match(/@/g) ?? []).length > 1) bad.push(`${name} 의 호스트 부분에 @ 가 둘 이상`);
  let host;
  try { host = decodeURIComponent(part.slice(part.indexOf("@") + 1)); } catch { return [`${name}=(주소로 읽히지 않음)`]; }
  if (host.includes(",")) bad.push(`${name} 에 여러 호스트(쉼표)`);
  const m = /^(\[[^\]]*\]|[^:]*)(?::(.*))?$/.exec(host);
  const name0 = m?.[1] ?? "", port = m?.[2];
  if (!isLocalName(name0)) bad.push(`${name} 의 호스트=${name0 || "(없음)"}`);
  if (port != null && port !== "" && !PORT.test(port)) bad.push(`${name} 의 포트가 숫자가 아님`);
  let u;
  try { u = new URL(s.replace(host, host.split(",")[0])); } catch { bad.push(`${name}=(주소로 읽히지 않음)`); return bad; }
  for (const k of ["host", "hostaddr"]) for (const v of u.searchParams.getAll(k)) if (!isLocalName(v) && !SOCKET.test(v)) bad.push(`${name} 의 ?${k}=${v}`);
  return bad;
}

/** 환경 변수 단계: 바깥 주소로 잡힌 변수 이름과 그 호스트(주소 전체는 비밀번호가 들 수 있어 내지 않는다). 없으면 빈 목록 */
export function envBad(env) {
  const bad = [];
  if (env.PGHOST && !isLocalName(env.PGHOST) && !SOCKET.test(env.PGHOST)) bad.push(`PGHOST=${env.PGHOST}`);
  if (env.PGHOSTADDR && !["127.0.0.1", "::1"].includes(env.PGHOSTADDR.trim())) bad.push(`PGHOSTADDR=${env.PGHOSTADDR}`);
  if (env.PGPORT && !PORT.test(env.PGPORT)) bad.push(`PGPORT 가 숫자가 아님(${env.PGPORT})`);
  for (const k of ["PGSERVICE", "PGSERVICEFILE"]) if (env[k]) bad.push(`${k} 가 있음(서비스 파일의 주소는 이 확인이 볼 수 없음 — 지우고 돌리세요)`);
  // DATABASE_URL 은 이 저장소의 어느 길도 읽지 않는다(postgres.js 도 안 읽음) — 다른 프로젝트용 값이 셸에 있어도 막지 않는다(Rv169 '막지 않아도 될 것')
  if (env.SUPABASE_DB_URL) bad.push(...urlBad("SUPABASE_DB_URL", env.SUPABASE_DB_URL));
  return bad;
}
/** 옛 이름(부르는 곳이 있으면 그대로 쓰게) */
export const outside = envBad;

/** postgres.js 가 실제로 접속에 쓸 값(sql.options) 판정: 소켓 경로(path)가 있으면 그것만으로 접속하므로 그 경로 꼴만, 없으면 호스트 목록·포트 목록 모두 */
export function optionsBad(o) {
  const bad = [];
  if (!o || typeof o !== "object") return ["접속 설정을 읽지 못함"];
  if (o.path) {
    if (!/^(?:\/|[A-Za-z]:[\\/])[^\s,]*\/\.s\.PGSQL\.\d{1,5}$/.test(String(o.path))) bad.push(`소켓 경로=${o.path}`);
    return bad;
  }
  const hosts = Array.isArray(o.host) ? o.host : [o.host];
  const ports = Array.isArray(o.port) ? o.port : [o.port];
  for (const h of hosts) if (!isLocalName(h)) bad.push(`접속 호스트=${h}`);
  for (const p of ports) if (!Number.isInteger(p) || p < 1 || p > 65535) bad.push(`접속 포트=${p}`);
  return bad;
}

/** 확인을 거친 접속 값. 소켓 폴더는 같은 PC 의 TCP(localhost)로 바꾼다(시험 DB 는 localhost 로도 듣는다). 확인에 걸리면 null */
export function resolve(env) {
  if (envBad(env).length) return null;
  let host = "localhost", port = Number(env.PGPORT || 5433), database = "postgres";
  const url = env.SUPABASE_DB_URL;
  if (url) {
    const u = new URL(String(url));
    const h = u.hostname.replace(/^\[|\]$/g, "");
    host = h === "::1" ? "::1" : h || "localhost";
    if (u.port) port = Number(u.port);
    if (u.pathname.length > 1) database = decodeURIComponent(u.pathname.slice(1));
  } else if (env.PGHOST && isLocalName(env.PGHOST)) host = env.PGHOST.trim().toLowerCase() === "[::1]" ? "::1" : env.PGHOST.trim();
  return { host, port, database };
}

/** 막을 때 알리는 글 */
export const outsideMsg = (who, bad) => `${who}: 시험 DB 주소가 이 PC 밖이거나 확인할 수 없습니다(${bad.join(" · ")}). 아무것도 하지 않고 멈춥니다 — 시험은 localhost 의 시험 DB 에만 합니다.`;

// 시험 DB 표지(지적 5): 지우기 직전에 붙은 DB 가 시험 DB 인지 본다. 표지 = DB 설정 값 whub.test_db = 'yes'(표를 더하지 않음).
//   표지가 있으면 지움. 없으면 사용자 표가 하나도 없는 새 DB 일 때만 표지를 달고 지움. 그 밖(표가 있는데 표지가 없음)은 지우지 않는다.
export const TEST_MARK = "whub.test_db";
