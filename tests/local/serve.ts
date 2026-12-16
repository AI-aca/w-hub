// 로컬 시험 서버: 가짜 구글(:8099, /certs · /sign) + 서버 함수(:8000/api)
// 포트는 E2E_API_PORT · E2E_SIGN_PORT · E2E_JWKS_PORT 로 바꿀 수 있다(같은 PC 에서 다른 시험과 겹치지 않게. tests/e2e/urls.ts 와 같은 값).
const API_PORT = Number(Deno.env.get("E2E_API_PORT") ?? 8000), SIGN_PORT = Number(Deno.env.get("E2E_SIGN_PORT") ?? 8099), JWKS_PORT = Number(Deno.env.get("E2E_JWKS_PORT") ?? 8098);
import "./guard_first.ts"; // 맨 앞: 어느 폴더에서 돌려도 시험 DB 지킴이를 거침(#169 N1)
import { googleToken, serveJwks, TEST_CLIENT_ID, TEST_ISSUER } from "../server/fake_google.ts";
import { homepageBad, outside, outsideMsg, resolve, storageBad } from "./db_local.mjs";
import { installFakeAi } from "./fake_ai.ts";
import { FAKE_KEY, serveStorage } from "../server/fake_storage.ts";

// 시험 DB 주소가 이 PC 밖이면 아무 데도 붙지 않고 3 으로 끝낸다(규칙은 db_local.mjs 한 곳. 서버 함수의 연결도 pg_guard.ts 를 거친다)
// 파일 저장소 주소(N8)·홈페이지 보내기 주소도 — 이 PC(가짜)가 아니면 멈춘다(pg_guard 가 먼저 보지만 이 파일만 읽어도 알 수 있게 같은 확인을 둔다)
const bad: string[] = [...outside(Deno.env.toObject()), ...storageBad(Deno.env.toObject()), ...homepageBad(Deno.env.toObject())];
if (bad.length) { console.error(outsideMsg("serve.ts", bad)); Deno.exit(3); }

// 서버 함수(lib/db.ts)가 쓸 주소 = pg_guard.ts 가 가져올 때 표지를 본 값(resolve — 같은 환경 변수에서 같은 값). 예전 기본값(늘 5433)은 PGPORT 와 어긋날 수 있었다
if (!Deno.env.get("SUPABASE_DB_URL")) {
  const to = resolve(Deno.env.toObject())!;
  Deno.env.set("SUPABASE_DB_URL", `postgres://postgres@${to.host}:${to.port}/${encodeURIComponent(to.database)}`);
}
Deno.env.set("WHUB_GOOGLE_JWKS_URL", `http://localhost:${SIGN_PORT}/certs`);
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
const STORE_PORT = Number(Deno.env.get("E2E_STORE_PORT") ?? 8100 + Number(Deno.env.get("WHUB_TEST_SLOT") ?? 0) * 200);
const store = serveStorage(STORE_PORT);
Deno.env.set("SUPABASE_URL", store.url);
Deno.env.set("SUPABASE_SERVICE_ROLE_KEY", FAKE_KEY);

const jwks = serveJwks(JWKS_PORT);
Deno.serve({ port: SIGN_PORT, onListen: () => {} }, async (req) => {
  const u = new URL(req.url);
  const cors = { "Access-Control-Allow-Origin": "*" };
  if (u.pathname === "/certs") return await fetch(`http://localhost:${JWKS_PORT}/certs`);
  // 가짜 AI 를 부른 기록(시험이 '진짜로 AI 단계를 거쳤는지' 본다). DELETE 는 비우기
  if (u.pathname === "/ai-calls") {
    if (req.method === "DELETE") aiCalls.length = 0;
    return Response.json(aiCalls, { headers: cors });
  }
  if (u.pathname === "/sign") {
    const t = await googleToken({ email: u.searchParams.get("email") ?? "", name: u.searchParams.get("name") ?? undefined });
    return new Response(t, { headers: cors });
  }
  return new Response("not found", { status: 404 });
});
void jwks;

const { handle } = await import("../../supabase/functions/api/handler.ts");
Deno.serve({ port: API_PORT, onListen: () => console.log(`api :${API_PORT} ready`) }, (req) => handle(req));
