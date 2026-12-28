// 시험 DB 는 이 PC 안만(항목 117 안전) — 규칙은 이 파일 한 곳. node 와 deno 둘 다 읽는다(가져오는 것 없음).
// 원칙(#169 검수 Rv169): 확인한 값과 접속에 쓰는 값이 같아야 한다.
//   · envBad(env)  = 환경 변수 단계 확인(접속 전, 클라이언트를 만들기 전). 주소는 postgres.js 와 같은 방식(pgUrl)으로 읽어 판정한다.
//   · optionsBad(o) = postgres.js 가 실제로 접속에 쓸 값(sql.options — 호스트 목록·포트 목록·소켓 경로·socket 함수)을 판정한다. 클라이언트를 만든 직후, 첫 질의(첫 접속) 전에 부른다.
//   · resolve(env) = 확인을 거친 접속 값(호스트·포트·DB 이름). sql.mjs · e2e 의 test_db.ts 는 환경 변수가 아니라 이 값만으로 접속한다.
//   · markBad(sql, db) = 시험 DB 표지 확인(지적 5). sql.mjs --test-db(지우기 직전) · pg_guard.ts(서버·옮겨 오기 시험·시험 서버의 첫 접속 전) · test_db.ts 가 부른다.
//   psql 은 시험 길에서 쓰지 않는다(db_reset.sh 도 sql.mjs 로). libpq 가 읽는 변수(PGSERVICE·PGSERVICEFILE)는 있으면 막는다.
// 부르는 곳: sql.mjs · serve.ts · pg_guard.ts(tests/server · tests/migrate · tests/local 의 deno.json 이 "postgres" 를 이 파일로 돌림, guard_first.ts 가 폴더와 상관없이 확인) ·
//   tests/e2e/test_db.ts(화면 시험의 직접 접속) · tools/live-check/admission.ts(--db 정리).
// IPv6 주소(::1·[::1])는 받지 않는다(#169 확인 검수 N5): postgres.js 는 호스트 글을 ':' 로 잘라 포트를 떼므로 '::1' 은 빈 호스트, '[::1]' 은 '[' 로 읽혀
//   확인은 지나는데 접속은 엉뚱한 곳(또는 실패)이 된다. 확인과 접속이 같게 둘 다 막고 localhost·127.0.0.1 을 쓰게 한다.
const LOCAL = new Set(["localhost", "127.0.0.1"]);
// 소켓 폴더: 유닉스 경로(/…) 또는 Git Bash 가 바꿔 넘긴 Windows 경로(C:/… — PGHOST=/tmp 이 node·deno 에 이렇게 옴). 빈칸·쉼표 없음
const SOCKET = /^(?:\/|[A-Za-z]:[\\/])[^\s,]*$/;
const PORT = /^\d{1,5}$/;
const isLocalName = (h) => LOCAL.has(String(h).trim().toLowerCase());
const v6 = (h) => /^\[?::1\]?$/.test(String(h).trim());
const hostBad = (what, h) => `${what}=${h || "(없음)"}${v6(h) ? "(IPv6 — localhost 나 127.0.0.1 을 쓰세요)" : ""}`;

/** postgres.js 3.4.7(src/index.js parseUrl · parseOptions)이 연결 문자열에서 실제로 쓰는 값을 같은 방식으로 뽑는다(#169 확인 검수 N2).
 *  postgres.js: '://' 뒤 첫 '/'·'?' 앞, 첫 '@' 뒤를 '호스트 글'로 떼고, 그 글의 첫 쉼표 앞만 남긴 주소를 URL 로 읽는다.
 *  접속 호스트 = 여러 호스트면 그 글을 쉼표로 나눈 것, 아니면 URL 의 hostname(비면 PGHOST, 그것도 없으면 localhost) — 각각 ':' 앞.
 *  그래서 'evil.com#@localhost' 처럼 '@' 뒤 글과 URL 의 hostname 이 다르면 실제로는 hostname(evil.com)으로 붙는다. 읽지 못하면 null */
export function pgUrl(url) {
  const s = String(url);
  let part = s.slice(s.indexOf("://") + 3).split(/[?/]/)[0];
  let u;
  try {
    part = decodeURIComponent(part.slice(part.indexOf("@") + 1));
    u = new URL(s.replace(part, part.split(",")[0]));
  } catch { return null; }
  const multi = part.indexOf(",") > -1 ? part : "";
  return { part, multi, hostname: u.hostname, port: u.port, database: decodeURIComponent(u.pathname.slice(1)), params: u.searchParams };
}

/** 연결 문자열 판정. postgres.js 가 실제로 쓸 호스트(pgUrl)와 '@' 뒤 글 둘 다 이 PC 여야 한다.
 *  @ 가 둘 이상이거나 쉼표(여러 호스트)가 있으면 읽는 쪽마다 다르게 읽을 수 있어 막는다 */
export function urlBad(name, url) {
  const s = String(url);
  if (!/^postgres(?:ql)?:\/\//i.test(s)) return [`${name}=(postgres:// 주소가 아님)`];
  const raw = s.slice(s.indexOf("://") + 3).split(/[?/]/)[0];
  const bad = [];
  if ((raw.match(/@/g) ?? []).length > 1) bad.push(`${name} 의 호스트 부분에 @ 가 둘 이상`);
  const p = pgUrl(s);
  if (!p) return [...bad, `${name}=(주소로 읽히지 않음)`];
  if (p.multi) bad.push(`${name} 에 여러 호스트(쉼표)`);
  // '@' 뒤 글(이 확인이 예전에 보던 값)
  const m = /^(\[[^\]]*\]|[^:]*)(?::(.*))?$/.exec(p.part);
  const name0 = m?.[1] ?? "", port0 = m?.[2];
  if (!isLocalName(name0)) bad.push(hostBad(`${name} 의 호스트`, name0));
  if (port0 != null && port0 !== "" && !PORT.test(port0)) bad.push(`${name} 의 포트가 숫자가 아님`);
  // postgres.js 가 실제로 붙을 호스트(URL 의 hostname). 비어 있으면 PGHOST·localhost 로 가므로 envBad 의 PGHOST 확인이 맡는다
  if (p.hostname !== "" && !isLocalName(p.hostname)) bad.push(hostBad(`${name} 의 실제 접속 호스트`, p.hostname));
  else if (p.hostname !== "" && p.hostname.toLowerCase() !== name0.toLowerCase()) bad.push(`${name} 의 호스트 글(${name0})과 실제 접속 호스트(${p.hostname})가 다름`);
  for (const k of ["host", "hostaddr"]) for (const v of p.params.getAll(k)) if (!isLocalName(v) && !SOCKET.test(v)) bad.push(`${name} 의 ?${k}=${v}`);
  // DB 이름(경로)이 비면 postgres.js 는 PGDATABASE·사용자 이름으로 DB 를 고른다 — 확인(resolve)과 다른 DB 가 될 수 있어 막는다(#169 두 번째 확인 검수 새 4)
  if (!p.database) bad.push(`${name} 에 DB 이름이 없음(…/postgres 처럼 적으세요)`);
  return bad;
}

/** 환경 변수 단계: 바깥 주소로 잡힌 변수 이름과 그 호스트(주소 전체는 비밀번호가 들 수 있어 내지 않는다). 없으면 빈 목록 */
export function envBad(env) {
  const bad = [];
  if (env.PGHOST && !isLocalName(env.PGHOST) && !SOCKET.test(env.PGHOST)) bad.push(hostBad("PGHOST", env.PGHOST));
  if (env.PGHOSTADDR && !["127.0.0.1", "::1"].includes(env.PGHOSTADDR.trim())) bad.push(`PGHOSTADDR=${env.PGHOSTADDR}`);
  if (env.PGPORT && !PORT.test(env.PGPORT)) bad.push(`PGPORT 가 숫자가 아님(${env.PGPORT})`);
  for (const k of ["PGSERVICE", "PGSERVICEFILE"]) if (env[k]) bad.push(`${k} 가 있음(서비스 파일의 주소는 이 확인이 볼 수 없음 — 지우고 돌리세요)`);
  // DATABASE_URL 은 이 저장소의 어느 길도 읽지 않는다(postgres.js 도 안 읽음) — 다른 프로젝트용 값이 셸에 있어도 막지 않는다(Rv169 '막지 않아도 될 것')
  if (env.SUPABASE_DB_URL) bad.push(...urlBad("SUPABASE_DB_URL", env.SUPABASE_DB_URL));
  return bad;
}
/** 파일 저장소 주소(#169 확인 검수 N8): 서버 함수 lib/storage.ts 는 SUPABASE_URL · SUPABASE_SERVICE_ROLE_KEY 로 `${url}/storage/v1/…` 에 요청한다(:11).
 *  시험 서버(serve.ts)는 이 둘을 덮지 않으므로, 셸에 바깥 값이 있으면 화면 시험의 올리기가 그 보관함에 간다. 시험에서는 가짜 저장소(이 PC)만 받는다.
 *  판정은 storage.ts 가 실제로 부르는 주소 꼴(끝 '/' 를 떼고 /storage/v1/bucket 을 붙인 것)의 호스트로 한다 */
export function storageBad(env) {
  const u = env.SUPABASE_URL;
  if (!u) return [];
  let h;
  try { h = new URL(`${String(u).replace(/\/+$/, "")}/storage/v1/bucket`).hostname; } catch { return ["SUPABASE_URL=(주소로 읽히지 않음)"]; }
  return isLocalName(h) ? [] : [hostBad("SUPABASE_URL(파일 저장소)의 호스트", h)];
}

/** 홈페이지 보내기 주소(#169 두 번째 확인 검수 — 총괄 결정): 서버 함수 lib/homepage_push.ts 는 WHUB_HOMEPAGE_INGEST_URL(+SECRET·CENTER_MAP)로 성적을 보낸다.
 *  시험 서버는 이 값을 덮지 않으므로, 셸에 실제 값이 있으면 시험 중 보내기가 그 주소로 나간다. 시험에서는 이 PC(가짜 홈페이지)만 받는다 */
export function homepageBad(env) {
  const u = env.WHUB_HOMEPAGE_INGEST_URL;
  if (!u || !String(u).trim()) return [];
  let h;
  try { h = new URL(String(u).trim()).hostname; } catch { return ["WHUB_HOMEPAGE_INGEST_URL=(주소로 읽히지 않음)"]; }
  return isLocalName(h) ? [] : [hostBad("WHUB_HOMEPAGE_INGEST_URL(홈페이지 보내기)의 호스트", h)];
}

/** 표지를 본 DB(to = resolve 값)와 postgres.js 가 실제로 붙을 곳(sql.options)이 같은 시험 DB 서버인지(#169 두 번째 확인 검수 새 1).
 *  포트가 다르면 다른 서버(다른 자리의 시험 DB 나 포트 전달된 다른 DB)이므로 막는다. 같은 서버 안의 다른 DB(옮겨 오기 시험이 스스로 만드는 원본용 DB)는
 *  표지를 본 서버 안이라 지나간다(호스트는 optionsBad 가 이 PC 만 받음) */
export function targetBad(o, to) {
  if (!o || !to) return [];
  // 소켓 경로·파이프는 그것만으로 접속하므로 이름에 든 포트를 본다(전에는 path 가 있으면 포트를 보지 않았다)
  if (o.path) {
    const n = pipePort(o.path) || Number(/\/\.s\.PGSQL\.(\d{1,5})$/.exec(String(o.path))?.[1] ?? 0);
    if (n !== to.port) return [`표지를 본 DB(${to.host}:${to.port})와 다른 소켓 경로(${o.path})로 붙으려 함`];
    if (!pipePort(o.path)) return [];
  }
  const ports = Array.isArray(o.port) ? o.port : [o.port];
  return ports.filter((p) => p !== to.port).map((p) => `표지를 본 DB(${to.host}:${to.port})와 다른 포트(${p})로 붙으려 함`);
}

/** 시험 DB 파이프(Windows, db_pipe.mjs)의 이름. 자리의 포트가 들어 있다 */
export const pipeName = (port) => `\\\\.\\pipe\\whub-test-db-${port}`;
/** 파이프 이름에 든 포트. 그 꼴이 아니면(포트 없는 이름 · 다른 PC 의 파이프) 0 */
export const pipePort = (name) => Number(/^\\\\\.\\pipe\\whub-test-db-([1-9]\d{0,4})$/.exec(String(name))?.[1] ?? 0);
/** 파이프를 쓸지: 스위치(WHUB_TEST_DB_PIPE=1)를 켰고 Windows 일 때만 */
export const pipeOn = (env, windows) => windows && env.WHUB_TEST_DB_PIPE === "1";

/** 옛 이름(부르는 곳이 있으면 그대로 쓰게) */
export const outside = envBad;

/** postgres.js 가 실제로 접속에 쓸 값(sql.options) 판정: socket(호스트를 통째로 무시하는 사용자 접속 함수)이 있으면 막고(#169 확인 검수 N3),
 *  소켓 경로(path)가 있으면 그것만으로 접속하므로 그 경로 꼴만, 없으면 호스트 목록·포트 목록 모두.
 *  pipe = 파이프를 켠 자리의 포트(pg_guard.ts 만 준다). 그 포트가 든 파이프 이름만 지나가고, 이때는 호스트·포트 목록도 마저 본다. 안 주면 파이프는 모두 막는다 */
export function optionsBad(o, pipe = 0) {
  const bad = [];
  if (!o || typeof o !== "object") return ["접속 설정을 읽지 못함"];
  if (o.socket) return ["socket 함수가 있음(접속 대상을 이 확인이 볼 수 없음)"];
  if (o.path && !(pipe && pipePort(o.path) === pipe)) {
    // 빗금 둘로 시작하면 Windows 에서 다른 PC 의 파이프·폴더일 수 있어 막는다
    if (/^[\\/]{2}/.test(String(o.path)) || !/^(?:\/|[A-Za-z]:[\\/])[^\s,]*\/\.s\.PGSQL\.\d{1,5}$/.test(String(o.path))) bad.push(`소켓 경로=${o.path}`);
    return bad;
  }
  const hosts = Array.isArray(o.host) ? o.host : [o.host];
  const ports = Array.isArray(o.port) ? o.port : [o.port];
  for (const h of hosts) if (!isLocalName(h)) bad.push(hostBad("접속 호스트", h));
  for (const p of ports) if (!Number.isInteger(p) || p < 1 || p > 65535) bad.push(`접속 포트=${p}`);
  return bad;
}

/** 확인을 거친 접속 값(postgres.js 가 같은 환경에서 쓸 값과 같게 — pgUrl). 소켓 폴더는 같은 PC 의 TCP(localhost)로 바꾼다(시험 DB 는 localhost 로도 듣는다).
 *  확인에 걸리면 null */
export function resolve(env) {
  if (envBad(env).length) return null;
  const pgHost = env.PGHOST && isLocalName(env.PGHOST) ? env.PGHOST.trim() : "localhost";
  let host = pgHost, port = Number(env.PGPORT || 5433), database = "postgres";
  if (env.SUPABASE_DB_URL) {
    const p = pgUrl(env.SUPABASE_DB_URL);
    if (!p) return null;
    host = p.hostname || pgHost;
    if (p.port) port = Number(p.port);
    if (p.database) database = p.database;
  }
  return { host, port, database };
}

/** 막을 때 알리는 글 */
export const outsideMsg = (who, bad) => `${who}: 시험 DB 주소가 이 PC 밖이거나 확인할 수 없습니다(${bad.join(" · ")}). 아무것도 하지 않고 멈춥니다 — 시험은 localhost 의 시험 DB 에만 합니다.`;

// 시험 DB 표지(지적 5): 지우거나 쓰기 전에 붙은 DB 가 시험 DB 인지 본다. 표지 = DB 설정 값 whub.test_db = 'yes'(표를 더하지 않음).
//   표지가 있으면 지나감. 없으면 사용자 표가 하나도 없는 새 DB 일 때만 표지를 달고 지나감. 그 밖(표가 있는데 표지가 없음 — 예: localhost 로 포트를 전달한 다른 DB)은 막는다.
export const TEST_MARK = "whub.test_db";
/** sql = 이미 확인을 거친 postgres.js 클라이언트(그 접속에서 본다). 막을 까닭 글, 지나가면 "" */
export async function markBad(sql, database) {
  const [m] = await sql`select current_setting(${TEST_MARK}, true) as v`;
  if (m.v === "yes") return "";
  const [t] = await sql`select count(*)::int as n from pg_class c join pg_namespace s on s.oid = c.relnamespace
    where c.relkind in ('r', 'p') and s.nspname not in ('pg_catalog', 'information_schema') and s.nspname not like 'pg_toast%'`;
  if (t.n > 0) {
    return `붙은 DB(${database})에 시험 DB 표지(${TEST_MARK})가 없고 표가 ${t.n}개 있습니다. 지우거나 쓰지 않고 멈춥니다. ` +
      "이 PC 의 시험 DB 라면 새로 만드세요(Windows: npm run setup:win · Linux: tests/local/db_up.sh).";
  }
  await sql.unsafe(`alter database "${String(database).replace(/"/g, '""')}" set ${TEST_MARK} = 'yes'`);
  return "";
}
