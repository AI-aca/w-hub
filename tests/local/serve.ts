// 로컬 시험 서버: 가짜 구글(:8099, /certs · /sign) + 서버 함수(:8000/api)
// 포트는 E2E_API_PORT · E2E_SIGN_PORT · E2E_JWKS_PORT 로 바꿀 수 있다(같은 PC 에서 다른 시험과 겹치지 않게. tests/e2e/urls.ts 와 같은 값).
const API_PORT = Number(Deno.env.get("E2E_API_PORT") ?? 8000), SIGN_PORT = Number(Deno.env.get("E2E_SIGN_PORT") ?? 8099), JWKS_PORT = Number(Deno.env.get("E2E_JWKS_PORT") ?? 8098);
import { googleToken, serveJwks, TEST_CLIENT_ID, TEST_ISSUER } from "../server/fake_google.ts";
import { outside, outsideMsg } from "./db_local.mjs";

// 시험 DB 주소가 이 PC 밖이면 아무 데도 붙지 않고 3 으로 끝낸다(규칙은 db_local.mjs 한 곳. 서버 함수의 연결도 pg_guard.ts 를 거친다)
const bad: string[] = outside(Deno.env.toObject());
if (bad.length) { console.error(outsideMsg("serve.ts", bad)); Deno.exit(3); }

Deno.env.set("SUPABASE_DB_URL", Deno.env.get("SUPABASE_DB_URL") ?? "postgres://postgres@localhost:5433/postgres");
Deno.env.set("WHUB_GOOGLE_JWKS_URL", `http://localhost:${SIGN_PORT}/certs`);
Deno.env.set("WHUB_GOOGLE_ISSUER", TEST_ISSUER);
Deno.env.set("WHUB_GOOGLE_CLIENT_ID", TEST_CLIENT_ID);
Deno.env.set("WHUB_OWNER_EMAILS", "owner@test.kr");
// 화면 시험 주소(tests/e2e/urls.ts 와 같은 E2E_WEB_PORT, 기본 5199)만 허용
const WEB_PORT = Deno.env.get("E2E_WEB_PORT") ?? "5199";
Deno.env.set("WHUB_ALLOWED_ORIGINS", `http://localhost:${WEB_PORT},http://127.0.0.1:${WEB_PORT}`);

const jwks = serveJwks(JWKS_PORT);
Deno.serve({ port: SIGN_PORT, onListen: () => {} }, async (req) => {
  const u = new URL(req.url);
  const cors = { "Access-Control-Allow-Origin": "*" };
  if (u.pathname === "/certs") return await fetch(`http://localhost:${JWKS_PORT}/certs`);
  if (u.pathname === "/sign") {
    const t = await googleToken({ email: u.searchParams.get("email") ?? "", name: u.searchParams.get("name") ?? undefined });
    return new Response(t, { headers: cors });
  }
  return new Response("not found", { status: 404 });
});
void jwks;

const { handle } = await import("../../supabase/functions/api/handler.ts");
Deno.serve({ port: API_PORT, onListen: () => console.log(`api :${API_PORT} ready`) }, (req) => handle(req));
