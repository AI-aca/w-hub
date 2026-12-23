// DB 접속: 새 W-HUB 프로젝트 하나만 쓴다. 트랜잭션마다 whub_app 으로 권한을 낮춘다.
import postgres from "postgres";

const DB_URL = Deno.env.get("SUPABASE_DB_URL") ?? "";
if (!DB_URL) console.error("SUPABASE_DB_URL 이 없습니다.");

const MAX = 3;
const client = postgres(DB_URL, {
  prepare: false,
  max: MAX,
  idle_timeout: 20,
  connect_timeout: 15,
  onnotice: () => {},
});

export type Tx = postgres.TransactionSql;

/** 끊긴 접속(쉬는 사이 DB 가 접속을 끊음 · DB 다시 켜짐)의 오류 번호 */
const GONE = new Set(["ECONNRESET", "EPIPE", "CONNECTION_CLOSED", "CONNECTION_ENDED", "CONNECTION_DESTROYED", "57P01"]);
export const connGone = (e: unknown): boolean => GONE.has(String((e as { code?: unknown })?.code ?? ""));

/** 트랜잭션 하나. 쉬던 접속이 끊겨 있어 첫 문장(권한 낮추기)도 못 보냈으면 다른 접속으로 다시(쉬던 접속이 모두 끊겼을 수 있어 접속 수만큼) —
 *  아무것도 하지 않은 채 깨진 것이라 저장도 두 번 되지 않는다. 그 뒤에 끊기면(무엇을 했는지 모름) 다시 하지 않고 500(handler 가 기록).
 *  ([생기부] 일괄 올리기의 admPending 500 — 끊긴 접속을 처음 집은 요청 하나가 서버 오류였다, 항목 117 찾기 시험 A26) */
export async function db<T>(fn: (tx: Tx) => Promise<T>): Promise<T> {
  for (let tries = 0; ; tries++) {
    let began = false;
    try {
      return await client.begin(async (tx) => {
        await tx`set local role whub_app`;
        began = true;
        await tx`set local statement_timeout = '20s'`;
        return await fn(tx);
      }) as T;
    } catch (e) {
      if (began || tries >= MAX || !connGone(e)) throw e;
      await new Promise((r) => setTimeout(r, 100)); // 끊긴 접속을 치우는 사이를 두고
    }
  }
}
