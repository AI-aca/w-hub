// 구글 로그인 검증 + 세션
import { createRemoteJWKSet, jwtVerify } from "jose";
import type { Tx } from "./db.ts";
import { Fail, fail, newToken, sha256, str } from "./util.ts";
import { config } from "./config.ts";

const JWKS_URL = Deno.env.get("WHUB_GOOGLE_JWKS_URL") ?? "https://www.googleapis.com/oauth2/v3/certs";
const ISSUERS = (Deno.env.get("WHUB_GOOGLE_ISSUER") ?? "accounts.google.com,https://accounts.google.com").split(",");
const jwks = createRemoteJWKSet(new URL(JWKS_URL));

export const clientId = async (): Promise<string> => (await config()).clientId;

export interface GoogleId { email: string; name: string }

/** 구글 ID 토큰을 서명·발급자·대상·만료까지 검증한다. */
export async function verifyGoogle(credential: string, aud: string): Promise<GoogleId> {
  if (!aud) fail("구글 로그인 설정(클라이언트 ID)이 없습니다.", 500, "config");
  let payload;
  try {
    ({ payload } = await jwtVerify(credential, jwks, { issuer: ISSUERS, audience: aud, clockTolerance: 30 }));
  } catch (_) {
    fail("구글 로그인 확인에 실패했습니다. 다시 시도해 주세요.", 401, "google_invalid");
  }
  const email = str(payload!.email, 200).toLowerCase();
  if (!email || payload!.email_verified !== true) fail("확인된 구글 이메일이 아닙니다.", 401, "google_invalid");
  return { email, name: str(payload!.name, 60) };
}

export const isBootOwner = async (email: string) => (await config()).owners.includes(email);

export async function sessionDays(tx: Tx): Promise<number> {
  const [r] = await tx`select value from core.settings where key = 'session_days'`;
  const n = Number(r?.value ?? 14);
  return Number.isFinite(n) && n >= 1 && n <= 60 ? n : 14;
}

export async function createSession(tx: Tx, email: string, ua: string): Promise<string> {
  const token = newToken();
  const days = await sessionDays(tx);
  // 차단한 계정의 끝난 세션은 30일 남긴다 — 그 창에 '만료'가 아니라 '차단'이라고 알리려고(requireUser)
  await tx`delete from core.sessions s where s.expires_at < now() - interval '30 days' or (s.expires_at < now() and not exists (select 1 from core.users u where u.email = s.email and u.status = 'blocked'))`;
  await tx`insert into core.sessions (token_hash, email, expires_at, user_agent)
           values (${await sha256(token)}, ${email}, now() + make_interval(days => ${days}), ${str(ua, 200)})`;
  return token;
}

/** 더 쓸 수 없게 된 계정의 세션을 끝낸다. 대기: 지운다. 차단: 기한을 지난 것으로 바꿔 끝내고(다시 승인해도 살아나지 않음) 줄은 남긴다 — 그 창에 차단이라고 알리려고(requireUser) */
export async function endSessions(tx: Tx, email: string, blocked: boolean): Promise<void> {
  if (blocked) await tx`update core.sessions set expires_at = now() - interval '1 second' where email = ${email} and expires_at > now()`;
  else await tx`delete from core.sessions where email = ${email}`;
}

export interface Me { email: string; name: string; is_owner: boolean }

/** 세션 토큰으로 승인된 사용자를 찾는다. 없으면 401. */
export async function requireUser(tx: Tx, token: unknown): Promise<Me> {
  const t = str(token, 200);
  if (!t) fail("로그인이 필요합니다.", 401, "no_session");
  // 세션 확인과 최근 접속(last_seen) 쓰기를 한 질의로(요청마다 왕복 하나 덜기). last_seen 은 관리 화면 '최근 접속' 표시에만 쓰고
  //   만료 판정은 expires_at(로그인 때 정함)만 본다 — 그래서 last_seen 을 5분에 한 번만 써도 만료는 늦어지거나 빨라지지 않는다.
  //   쓰기는 확인을 통과한 세션(승인된 계정 · 안 만료)일 때만(전과 같음). 고쳐 쓰는 일(with … update)은 아래 select 가 그 줄을 쓰지 않아도 늘 실행된다
  const h = await sha256(t);
  const [u] = await tx`with u as (select u.email, u.name, u.is_owner from core.sessions s join core.users u on u.email = s.email
                                  where s.token_hash = ${h} and s.expires_at > now() and u.status = 'approved'),
                            seen as (update core.sessions set last_seen = now()
                                     where token_hash = ${h} and last_seen < now() - interval '5 minutes' and exists (select 1 from u) returning 1)
                       select email, name, is_owner from u`;
  if (!u) {
    // 까닭 가르기: 이 세션의 주인이 차단됨. code 는 만료와 같게 둔다(이 답을 모르는 화면도 로그인을 끝내게) — 화면은 blocked(그 계정 이메일)를 보고 차단 화면을 연다
    const [b] = await tx`select u.email from core.sessions s join core.users u on u.email = s.email where s.token_hash = ${h} and u.status = 'blocked'`;
    if (b) throw new Fail("차단된 계정입니다. 다시 쓰려면 관리자에게 요청하세요.", 401, "no_session", { blocked: b.email });
    fail("로그인이 만료되었습니다. 다시 로그인해 주세요.", 401, "no_session");
  }
  return u as Me;
}

export function requireOwner(me: Me): void {
  if (!me.is_owner) fail("원장 계정만 할 수 있습니다.", 403, "forbidden");
}
