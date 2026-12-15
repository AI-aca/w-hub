// 다시 보내기 막기(항목 128 — 옛 운영 사이트에서 있었던 사고와 같은 원리).
//   저장 응답을 화면이 받지 못하면(회선 바뀜·시간 넘김) 화면은 같은 저장을 다시 보낸다(또는 선생님이 다시 누른다).
//   새로 '만드는' 저장이 그때마다 또 만들면 한 줄이어야 할 것이 둘이 된다.
// 막는 법(모든 영역이 같은 방식): 화면이 새로 만들 때마다 무작위 열쇠(client_key)를 정해 같이 보낸다(web/src/shared/core/resend.ts).
//   서버는 작업공간·동작·열쇠마다 잠그고(트랜잭션 끝까지), 같은 열쇠로 앞서 만든 것이 있으면 새로 만들지 않고 그 번호를 알려 준다(again).
//   만든 뒤에는 열쇠와 만든 번호를 core.resends 에 남긴다(0028, 유일 열쇠라 DB 도 막는다). 열쇠가 없는 옛 화면 요청은 전처럼 만든다.
//   일일보고 줄은 줄 자체에 열쇠 칸이 있다(daily.entries/expenses.client_key — 붙여넣기 열쇠.0·열쇠.1 때문). 잠금·열쇠 검사는 여기 것을 쓴다.
import type { Tx } from "./db.ts";
import { fail } from "./util.ts";

/** 화면 열쇠 읽기: 없으면 null(옛 화면 — 막지 않음), 모양이 틀리면 400 */
export function clientKeyIn(v: unknown): string | null {
  if (v == null || v === "") return null;
  const s = String(v);
  if (!/^[A-Za-z0-9_-]{8,40}$/.test(s)) fail("화면 열쇠가 올바르지 않습니다. 새로 고침한 뒤 다시 해 주세요.");
  return s;
}

/** 같은 열쇠 요청 둘이 같은 순간에 와도 차례로 보게 잠근다(트랜잭션 끝까지). 잠금 이름 = `scope|작업공간|열쇠` */
export async function keyLock(tx: Tx, scope: string, ws: string, ck: string): Promise<void> {
  await tx`select pg_advisory_xact_lock(hashtext(${`${scope}|${ws}|${ck}`}))`;
}

export interface Resend {
  /** 앞서 같은 열쇠로 만든 것의 번호(없으면 null) */
  had: string | null;
  /** 새로 만든 뒤 부른다: 열쇠와 만든 번호를 남김(열쇠가 없으면 아무것도 안 함) */
  keep(ref: string | number): Promise<void>;
}

/** 새로 만드는 저장의 첫머리에서 부른다(권한·입력 검사 뒤, 만들기 전).
 *  had 가 있으면 새로 만들지 말고 그 번호로 처음 응답과 같은 모양을 돌려준다(again: true) */
export async function resendOf(tx: Tx, ws: string, action: string, raw: unknown, by: string): Promise<Resend> {
  const ck = clientKeyIn(raw);
  if (!ck) return { had: null, keep: async () => {} };
  await keyLock(tx, `resend|${action}`, ws, ck);
  const [r] = await tx`select ref from core.resends where workspace_id = ${ws} and action = ${action} and client_key = ${ck}`;
  return {
    had: (r?.ref as string | undefined) ?? null,
    keep: async (ref) => {
      await tx`insert into core.resends (workspace_id, action, client_key, ref, created_by) values (${ws}, ${action}, ${ck}, ${String(ref)}, ${by})
               on conflict (workspace_id, action, client_key) do update set ref = excluded.ref, created_at = now()`; // 앞서 만든 것이 그사이 지워져 다시 만든 경우
    },
  };
}
