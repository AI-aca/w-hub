// 로컬 시험 서버: 가짜 구글(:8099, /certs · /sign) + 서버 함수(:8000/api)
// 포트는 E2E_API_PORT · E2E_SIGN_PORT · E2E_JWKS_PORT 로 바꿀 수 있다(같은 PC 에서 다른 시험과 겹치지 않게. tests/e2e/urls.ts 와 같은 값).
const API_PORT = Number(Deno.env.get("E2E_API_PORT") ?? 8000), SIGN_PORT = Number(Deno.env.get("E2E_SIGN_PORT") ?? 8099), JWKS_PORT = Number(Deno.env.get("E2E_JWKS_PORT") ?? 8098);
import "./guard_first.ts"; // 맨 앞: 어느 폴더에서 돌려도 시험 DB 지킴이를 거침(#169 N1)
import { googleToken, jwksAnswer, serveJwks, TEST_CLIENT_ID, TEST_ISSUER } from "../server/fake_google.ts";
import { homepageBad, outside, outsideMsg, resolve, storageBad } from "./db_local.mjs";
import { installFakeAi } from "./fake_ai.ts";
import { FAKE_KEY, serveStorage } from "../server/fake_storage.ts";
import { type FakeHomepage, serveHomepage } from "../server/fake_homepage.ts";
import { apiPrint } from "./api_print.mjs";

// 앞에 이음 프로그램을 둘지(api_front.mjs — 연결을 닫을 때 가끔 멈추는 Windows 에서 deno 가 닫는 연결을 줄이려고, 기본은 꺼짐). 켜면 안쪽 포트는 빈 것을 받아 쓰고, 정한 포트는 그 프로그램이 듣는다
const FRONT = Deno.build.os === "windows" && Deno.env.get("WHUB_TEST_API_FRONT") === "1";
let signIn = 0;
/** 안쪽 두 포트 앞에 이음 프로그램을 띄우고 준비될 때까지 기다린다. 어느 한쪽이 끝나면 같이 끝난다 */
async function front(apiIn: number): Promise<void> {
  const c = new Deno.Command("node", { args: [`${import.meta.dirname}/api_front.mjs`, `${API_PORT}=${apiIn}`, `${SIGN_PORT}=${signIn}`], stdin: "piped", stdout: "piped", stderr: "inherit" }).spawn();
  void c.status.then((x) => { console.error(`serve.ts: 이음 프로그램이 끝나(${x.code}) 시험 서버도 끝냅니다.`); Deno.exit(x.code || 1); });
  await c.stdout.getReader().read();
}

// 서버 함수 코드를 읽기(아래 import) 바로 전의 지문 — 이 서버가 답하는 코드(띄운 뒤 바뀐 코드는 모름)
const PRINT = apiPrint();

// 시험 DB 주소가 이 PC 밖이면 아무 데도 붙지 않고 3 으로 끝낸다(규칙은 db_local.mjs 한 곳. 서버 함수의 연결도 pg_guard.ts 를 거친다)
// 파일 저장소 주소(N8)·홈페이지 보내기 주소도 — 이 PC(가짜)가 아니면 멈춘다(pg_guard 가 먼저 보지만 이 파일만 읽어도 알 수 있게 같은 확인을 둔다)
const bad: string[] = [...outside(Deno.env.toObject()), ...storageBad(Deno.env.toObject()), ...homepageBad(Deno.env.toObject())];
if (bad.length) { console.error(outsideMsg("serve.ts", bad)); Deno.exit(3); }

// 서버 함수(lib/db.ts)가 쓸 주소 = pg_guard.ts 가 가져올 때 표지를 본 값(resolve — 같은 환경 변수에서 같은 값). 예전 기본값(늘 5433)은 PGPORT 와 어긋날 수 있었다
if (!Deno.env.get("SUPABASE_DB_URL")) {
  const to = resolve(Deno.env.toObject())!;
  Deno.env.set("SUPABASE_DB_URL", `postgres://postgres@${to.host}:${to.port}/${encodeURIComponent(to.database)}`);
}
// 로그인 검증 열쇠(JWKS)의 주소. 서버 함수가 이 주소로 받으려 하면 아래 globalThis.fetch 가 바로 답한다. localhost 로 부르면 Windows 에서 ::1 을 먼저 두드리다
//   한 번에 약 350ms 씩 늦어(127.0.0.1 은 약 10ms) PC 가 바쁠 때 jose 의 5초 한도에 가까워진다 — 듣는 곳(Deno.serve 기본 0.0.0.0)과 같은 IPv4 주소로 부른다
const LOOP = "127.0.0.1";
Deno.env.set("WHUB_GOOGLE_JWKS_URL", `http://${LOOP}:${SIGN_PORT}/certs`);
Deno.env.set("WHUB_GOOGLE_ISSUER", TEST_ISSUER);
Deno.env.set("WHUB_GOOGLE_CLIENT_ID", TEST_CLIENT_ID);
Deno.env.set("WHUB_OWNER_EMAILS", "owner@test.kr");
// 화면 시험 주소(tests/e2e/urls.ts 와 같은 E2E_WEB_PORT, 기본 5199)만 허용
const WEB_PORT = Deno.env.get("E2E_WEB_PORT") ?? "5199";
Deno.env.set("WHUB_ALLOWED_ORIGINS", `http://localhost:${WEB_PORT},http://127.0.0.1:${WEB_PORT}`);

// 끝까지 해 보는 화면 시험의 틀(항목 116): 화면에서 누른 것이 진짜 서버 함수까지 가되, AI 와 파일 저장소는 이 PC 안의 가짜가 받는다.
//   AI = fake_ai.ts(실제 구글에 보내지 않음, 지시문 표지로 응답을 고름) · 저장소 = 서버 시험과 같은 fake_storage.ts(메모리, E2E_STORE_PORT 기본 8100 + 슬롯 몫).
//   셸에 있던 SUPABASE_URL 은 위에서 이 PC 주소인지 확인했고, 여기서 늘 가짜 저장소로 덮는다.
const aiCalls = installFakeAi();
// 로그인 열쇠는 이 프로세스 안에서 바로 준다(소켓 없이). 원장님 PC 의 Windows 에서 TCP 연결 닫기가 가끔 10초씩 프로세스를 붙잡아(2026-12-29 잼),
//   서버가 자기에게 열쇠를 받는 요청이 한도 5초를 넘겨 로그인이 졌다. 서버 함수는 그대로 주소로 받는 줄 안다. 열쇠 주소(/certs)도 그대로 답한다
const netFetch = globalThis.fetch, KEYS_URL = Deno.env.get("WHUB_GOOGLE_JWKS_URL")!;
globalThis.fetch = (input, init) => ((input instanceof Request ? input.url : String(input)) === KEYS_URL ? Promise.resolve(jwksAnswer()) : netFetch(input, init));
const STORE_PORT = Number(Deno.env.get("E2E_STORE_PORT") ?? 8100 + Number(Deno.env.get("WHUB_TEST_SLOT") ?? 0) * 200);
const store = serveStorage(STORE_PORT);
Deno.env.set("SUPABASE_URL", store.url);
Deno.env.set("SUPABASE_SERVICE_ROLE_KEY", FAKE_KEY);

// 가짜 홈페이지(서버 시험과 같은 fake_homepage.ts — 서명 · 멱등 키를 실제처럼 검사). 시험이 켤 때만 설정이 생긴다: 처음에는 지금처럼 '설정 없음'(503)이다.
//   SIGN 포트의 /homepage — POST ?center=<센터 번호> 켜기 · GET 받은 것 · DELETE 끄기(설정도 지움)
const HOMEPAGE_PORT = Number(Deno.env.get("E2E_HOMEPAGE_PORT") ?? 8105 + Number(Deno.env.get("WHUB_TEST_SLOT") ?? 0) * 200);
const HOMEPAGE_VARS = ["WHUB_HOMEPAGE_INGEST_URL", "WHUB_HOMEPAGE_INGEST_SECRET", "WHUB_HOMEPAGE_CENTER_MAP"];
let homepage: FakeHomepage | null = null;
async function homepageCtl(req: Request, center: string): Promise<unknown> {
  if (req.method === "GET") return homepage?.received.map((x) => x.body) ?? [];
  await homepage?.close();
  homepage = null;
  for (const k of HOMEPAGE_VARS) Deno.env.delete(k);
  if (req.method !== "POST") return { on: false };
  const secret = crypto.randomUUID();
  homepage = serveHomepage(HOMEPAGE_PORT, secret);
  const { CENTER_CODES } = await import("../../supabase/functions/api/lib/homepage_push.ts");
  for (const [i, v] of [homepage.url, secret, JSON.stringify({ [center]: CENTER_CODES[0] })].entries()) Deno.env.set(HOMEPAGE_VARS[i], v);
  return { on: true };
}

// 시험 서버의 '지금'(Date.now)만 옮긴다 — 어느 날 · 몇 시에 돌려도 같은 결과가 필요한 화면 시험용(홈 '성적 미입력'은 수업 시작 시각을 본다).
//   SIGN 포트의 /clock?at=<ISO 시각> 이면 그때부터 흐르고, at 이 없으면 진짜 시각으로 되돌린다. new Date() 와 DB 시각(로그인 기한 등)은 그대로
const realNow = Date.now.bind(Date);
let shift = 0;
Date.now = () => realNow() + shift;

const jwks = serveJwks(JWKS_PORT);
Deno.serve({ port: FRONT ? 0 : SIGN_PORT, onListen: (a) => { signIn = a.port; } }, async (req) => {
  const u = new URL(req.url);
  const cors = { "Access-Control-Allow-Origin": "*" };
  if (u.pathname === "/certs") return jwksAnswer();
  // 가짜 AI 를 부른 기록(시험이 '진짜로 AI 단계를 거쳤는지' 본다). DELETE 는 비우기
  if (u.pathname === "/ai-calls") {
    if (req.method === "DELETE") aiCalls.length = 0;
    return Response.json(aiCalls, { headers: cors });
  }
  if (u.pathname === "/clock") {
    const at = u.searchParams.get("at");
    shift = at ? Date.parse(at) - realNow() : 0;
    return Response.json({ now: new Date(Date.now()).toISOString() }, { headers: cors });
  }
  if (u.pathname === "/homepage") return Response.json(await homepageCtl(req, u.searchParams.get("center") ?? ""), { headers: cors });
  // 띄울 때 읽은 서버 함수 코드의 지문 — 화면 시험이 시작 전에 지금 코드와 견준다(tests/e2e/api_fresh.ts: 띄워 둔 채 가지를 바꾼 낡은 서버 막기)
  if (u.pathname === "/api-print") return new Response(PRINT, { headers: cors });
  if (u.pathname === "/sign") {
    const t = await googleToken({ email: u.searchParams.get("email") ?? "", name: u.searchParams.get("name") ?? undefined });
    return new Response(t, { headers: cors });
  }
  return new Response("not found", { status: 404 });
});
void jwks;

const { handle } = await import("../../supabase/functions/api/handler.ts");
// 서버 함수(lib/auth.ts)의 구글 열쇠 보관(jose: 처음 로그인 때 받아 10분 보관, 받기 한도 5초)을 '준비됨' 전에 채우고 1분마다 확인한다.
//   PC 가 바쁘면 열쇠 받기가 5초를 넘겨, 새로 띄운 서버의 첫 로그인이 google_invalid 로 지고
//   시험은 빈 토큰으로 다음 요청을 보내 '로그인이 필요합니다'로 떨어졌다(보고 — 부하를 걸어 재현). 확인은 DB 를 건드리지 않는다(verifyGoogle 만).
//   보관이 10분을 넘으면 그 뒤 첫 확인이 다시 받으므로, 로그인이 받기를 기다리는 때는 1분 안쪽으로 줄어든다.
const { verifyGoogle } = await import("../../supabase/functions/api/lib/auth.ts");
async function warmKeys(): Promise<void> {
  for (let i = 1; i <= 5; i++) {
    const t = Date.now();
    try { await verifyGoogle(await googleToken({ email: "warm-keys@test.kr" }), TEST_CLIENT_ID); return; }
    catch (e) { console.log(`[열쇠 미리 받기 실패] ${new Date().toISOString()} ${i}번째 걸림=${Date.now() - t}ms ${(e as Error).message}`); }
  }
}
await warmKeys();
setInterval(() => void warmKeys(), 60_000);
// 로그인이 토큰 없이 끝나면(검증 실패 401 · 너무 많음 429 · 서버 오류 등) 까닭을 시험 서버 기록(verify.sh 의 whub-serve*.log)에 남긴다 — 로컬 로그인 흔들림을 가리려고.
//   서버 함수는 jose 의 실패 까닭을 감추므로(lib/auth.ts) 그 순간 열쇠 주소를 한 번 더 불러 받는지·몇 ms 걸리는지도 같이 적는다. 승인 대기(state)는 실패가 아니라 적지 않는다.
async function jwksProbe(): Promise<string> {
  const t = Date.now();
  try { const r = await fetch(Deno.env.get("WHUB_GOOGLE_JWKS_URL")!, { signal: AbortSignal.timeout(10_000) }); await r.body?.cancel(); return `${r.status} ${Date.now() - t}ms`; }
  catch (e) { return `실패 ${(e as Error).name} ${Date.now() - t}ms`; }
}
// 동작 기록(ACTION_LOG=<파일> 일 때만): 받은 동작마다 한 줄 '동작 이름 \t 화면에서(1)·시험 코드에서(0) \t 성공(1)·실패(0) \t DB 에 썼을 수 있음(1)·아님(0)'.
//   화면(브라우저 fetch)은 sec-fetch-mode 머리를 붙이고, 시험 코드의 바로 부르기(Playwright request)는 붙이지 않는다.
//   '썼을 수 있음' = 요청 앞뒤로 DB 의 다음 거래 번호(xmax)가 늘었음. 읽기만 하는 거래는 번호를 받지 않으므로 0 이면 확실히 읽기만(같은 때 다른 요청이 썼으면 1 이 섞임).
//   tools/ui-write-coverage.mjs 가 모아 '화면으로 한 번도 눌러 보지 않은 쓰기 동작' 표를 만든다(저장 걷기 범위 잡기)
const ACTION_LOG = Deno.env.get("ACTION_LOG") ?? "";
const xpg = ACTION_LOG ? (await import("postgres")).default(Deno.env.get("SUPABASE_DB_URL")!, { max: 1, prepare: false, onnotice: () => {} }) : null;
const xmax = async (): Promise<bigint> => BigInt((await xpg!`select pg_snapshot_xmax(pg_current_snapshot())::text as x`)[0].x);
async function logAction(req: Request, action: string, res: Response, x0: bigint): Promise<void> {
  let ok = res.status < 400;
  if (ok) { try { ok = (await res.clone().json())?.ok !== false; } catch { /* 몸이 JSON 이 아니면 상태만 */ } }
  const wrote = (await xmax()) > x0;
  await Deno.writeTextFile(ACTION_LOG, `${action}\t${req.headers.has("sec-fetch-mode") ? 1 : 0}\t${ok ? 1 : 0}\t${wrote ? 1 : 0}\n`, { append: true });
}
Deno.serve({ port: FRONT ? 0 : API_PORT, onListen: async (a) => { if (FRONT) await front(a.port); console.log(`api :${API_PORT} ready${FRONT ? "(앞에 이음)" : ""}`); } }, async (req) => {
  if (req.method !== "POST") return await handle(req);
  const text = await req.text();
  const t0 = Date.now();
  const x0 = xpg ? await xmax() : 0n;
  const res = await handle(new Request(req.url, { method: req.method, headers: req.headers, body: text }));
  let action = "";
  try { action = JSON.parse(text)?.action ?? ""; } catch { /* JSON 이 아니면 로그인 아님 */ }
  if (xpg && action) await logAction(req, String(action), res, x0);
  if (action !== "login") return res;
  const ms = Date.now() - t0;
  let out: { token?: string; state?: string; error?: string; code?: string } = {};
  try { out = await res.clone().json(); } catch { /* 몸이 JSON 이 아니면 아래에서 상태만 적는다 */ }
  if (!out.token && !out.state) {
    console.log(`[로그인 실패] ${new Date().toISOString()} 상태=${res.status} 걸림=${ms}ms 코드=${out.code ?? "-"} 오류=${out.error ?? "-"} 그 뒤 열쇠 받기=${await jwksProbe()}`);
  }
  return res;
});
