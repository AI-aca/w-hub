// 시험용 가짜 구글: JWKS 를 내주고, 구글 ID 토큰과 같은 형식의 토큰을 서명한다.
import { exportJWK, generateKeyPair, SignJWT } from "jose";

export const TEST_CLIENT_ID = "test-client.apps.googleusercontent.com";
export const TEST_ISSUER = "https://accounts.google.com";

const { publicKey, privateKey } = await generateKeyPair("RS256", { extractable: true });
const jwk = { ...(await exportJWK(publicKey)), kid: "test-key", alg: "RS256", use: "sig" };
const other = await generateKeyPair("RS256", { extractable: true });

/** 포트를 다른 프로그램이 127.0.0.1(또는 ::1)에서 이미 잡고 있으면 멈춘다.
 *  Windows 에서는 그래도 Deno.serve(0.0.0.0)가 오류 없이 뜨고, localhost 로 보낸 키 요청은 먼저 잡은 프로그램이 받는다
 *  → 로그인이 모두 실패하고 시험은 엉뚱한 'no_session' 으로 떨어진다(예행 보고 Fw1223: diag_locks 0/12 · daily_test 1/22, 같은 꼴을 포트를 일부러 잡아 재현). */
function portFree(port: number) {
  for (const hostname of ["127.0.0.1", "::1"]) {
    let l: Deno.Listener | null = null;
    try {
      l = Deno.listen({ hostname, port });
    } catch (e) {
      if (e instanceof Deno.errors.AddrInUse) {
        throw new Error(`가짜 구글 키 서버 포트 ${port}(${hostname})를 다른 프로그램이 이미 쓰고 있습니다. 이대로면 로그인이 모두 실패합니다. 그 프로그램을 끄거나 다른 WHUB_TEST_SLOT 으로 돌려 주세요.`);
      }
      // ::1 이 없는 PC 등 — 잡혀 있는 것이 아니므로 넘어간다
    }
    l?.close();
  }
}

export function serveJwks(port: number): Deno.HttpServer {
  portFree(port);
  return Deno.serve({ port, onListen: () => {} }, () =>
    new Response(JSON.stringify({ keys: [jwk] }), { headers: { "content-type": "application/json" } }));
}

export interface TokenOpts { email: string; name?: string; aud?: string; verified?: boolean; expired?: boolean; wrongKey?: boolean }

export async function googleToken(o: TokenOpts): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  return await new SignJWT({ email: o.email, email_verified: o.verified ?? true, name: o.name ?? o.email.split("@")[0] })
    .setProtectedHeader({ alg: "RS256", kid: "test-key" })
    .setIssuer(TEST_ISSUER)
    .setAudience(o.aud ?? TEST_CLIENT_ID)
    .setSubject("sub-" + o.email)
    .setIssuedAt(o.expired ? now - 7200 : now)
    .setExpirationTime(o.expired ? now - 3600 : now + 3600)
    .sign(o.wrongKey ? other.privateKey : privateKey);
}
