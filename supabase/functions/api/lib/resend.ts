// 다시 보내기 막기(항목 128 — 옛 운영 사이트에서 있었던 사고와 같은 원리).
//   저장 응답을 화면이 받지 못하면(회선 바뀜·시간 넘김) 화면은 같은 저장을 다시 보낸다(또는 선생님이 다시 누른다).
//   새로 '만드는' 저장이 그때마다 또 만들면 한 줄이어야 할 것이 둘이 된다.
// 막는 법(모든 영역이 같은 방식): 화면이 새로 만들 때마다 무작위 열쇠(client_key)를 정해 같이 보낸다(web/src/shared/core/resend.ts).
//   서버는 작업공간·동작·열쇠마다 잠그고(트랜잭션 끝까지), 같은 열쇠로 앞서 만든 것이 있으면 새로 만들지 않고 그 번호를 알려 준다(again).
//   만든 뒤에는 열쇠와 만든 번호를 core.resends 에 남긴다(0028, 유일 열쇠라 DB 도 막는다). 열쇠가 없는 옛 화면 요청은 전처럼 만든다.
//   일일보고 줄은 줄 자체에 열쇠 칸이 있다(daily.entries/expenses.client_key — 붙여넣기 열쇠.0·열쇠.1 때문). 잠금·열쇠 검사는 여기 것을 쓴다.
// 답만 잃은 뒤 값을 고쳐 다시 보내면(2027-01-01) 내용이 달라 새 열쇠가 되고, 앞 것과 고친 것이 둘 다 남았다. 화면이 답을 못 받은 앞 열쇠들(was_keys, 보낸 차례)을
//   같이 보내고, 그 열쇠로 들어간 줄이 있으면 새로 만들지 않고 그 줄을 고친다(fix). 한 줄을 새로 만드는 저장만 — 여러 줄 붙여넣기는 어느 줄이 어느 줄인지 알 수 없어 화면이 묻는다.
//   · 앞 것이 고친 것보다 늦게 도착하면: 고친 것을 남길 때 앞 열쇠들에도 같은 번호를 남겨 두어, 늦게 온 앞 것은 '이미 있음'으로 끝난다(새로 만들지도, 고친 값을 덮지도 않음).
//   · 그 줄이 우리가 보낸 뒤에 바뀌었으면(다른 분이 고침 · 다른 창에서 고침): 남겨 둔 판(ver)과 달라 409 로 알리고 덮지 않는다(sameAsSent).
import type { Tx } from "./db.ts";
import { Fail, fail } from "./util.ts";

/** 화면 열쇠 읽기: 없으면 null(옛 화면 — 막지 않음), 모양이 틀리면 400 */
export function clientKeyIn(v: unknown): string | null {
  if (v == null || v === "") return null;
  const s = String(v);
  if (!/^[A-Za-z0-9_-]{8,40}$/.test(s)) fail("화면 열쇠가 올바르지 않습니다. 새로 고침한 뒤 다시 해 주세요.");
  return s;
}

/** 답을 못 받은 앞 열쇠들 읽기: 보낸 차례 · 20개까지 */
function wasKeysIn(v: unknown): string[] {
  if (v == null) return [];
  if (!Array.isArray(v) || v.length > 20) fail("화면 열쇠가 올바르지 않습니다. 새로 고침한 뒤 다시 해 주세요.");
  return [...new Set((v as unknown[]).map(clientKeyIn).filter((k): k is string => k != null))];
}

/** fix 로 고치기 전에: 그 줄이 우리가 남긴 판 그대로인가. 아니면 409 — 그사이 바뀐 줄을 답 못 받은 옛 창이 덮지 않게.
 *  sent_changed = 앞서 보낸 것이 들어간 것은 확인됨 — 화면이 그 저장의 '저장됐는지 알 수 없습니다' 띠를 거둔다(net.ts fail). 이름 conflict 는 그대로(목록을 다시 받는 화면이 본다) */
export function sameAsSent(ver: unknown, rs: Resend): void {
  if (Number(ver) !== rs.ver) throw new Fail("앞서 보낸 것이 이미 들어갔고, 그 뒤에 다른 곳에서 바뀌었습니다. 창을 닫고 목록에서 확인한 뒤 고쳐 주세요.", 409, "conflict", { sent_changed: true });
}

/** 같은 열쇠 요청 둘이 같은 순간에 와도 차례로 보게 잠근다(트랜잭션 끝까지). 잠금 이름 = `scope|작업공간|열쇠` */
export async function keyLock(tx: Tx, scope: string, ws: string, ck: string): Promise<void> {
  await tx`select pg_advisory_xact_lock(hashtext(${`${scope}|${ws}|${ck}`}))`;
}

/** 앞에 보내고 답을 못 받은 열쇠들(고치지 않고 묻기만)로 이미 들어간 것의 번호 — 여러 명 등록에서 고치거나 뺀 줄이 앞서 들어갔는지 화면이 알리게(내가 보낸 것만).
 *  앞 요청이 아직 도는 중이면 끝날 때까지 기다린다. 자기 줄들의 열쇠를 모두 잡은 뒤(저장 끝에) 부른다 */
export async function landedOf(tx: Tx, ws: string, action: string, raw: unknown, by: string): Promise<string[]> {
  if (raw == null) return [];
  if (!Array.isArray(raw) || raw.length > 500) fail("화면 열쇠가 올바르지 않습니다. 새로 고침한 뒤 다시 해 주세요.");
  const ks = [...new Set((raw as unknown[]).map(clientKeyIn).filter((k): k is string => k != null))];
  for (const k of ks) await keyLock(tx, `resend|${action}`, ws, k);
  const rows = ks.length ? await tx`select distinct ref from core.resends where workspace_id = ${ws} and action = ${action} and client_key = any(${ks}) and created_by = ${by}` : [];
  return [...new Set(rows.map((r) => String(r.ref).split("@v")[0]!))];
}

export interface Resend {
  /** 앞서 만든 것의 번호(없으면 null) */
  had: string | null;
  /** 남길 때 적은 줄의 판(적지 않았으면 처음 판 1) */
  ver: number;
  /** had 의 줄을 이번 값으로 고친다(답을 못 받은 뒤 값을 고쳐 다시 보냄). 거짓이면 이미 끝난 것을 다시 보낸 것 — 처음 응답과 같은 모양만 돌려준다 */
  fix: boolean;
  /** 새로 만들거나 고친 뒤 부른다: 열쇠(답 못 받은 앞 열쇠들도)와 만든 번호를 남김(열쇠가 없으면 아무것도 안 함). was_keys 를 받는 저장은 줄의 지금 판도 넘긴다 */
  keep(ref: string | number, ver?: number): Promise<void>;
}

/** 새로 만드는 저장의 첫머리에서 부른다(권한·입력 검사 뒤, 만들기 전).
 *  had 가 있고 그 줄이 있으면: fix 가 아니면 처음 응답과 같은 모양을 돌려주고(again: true), fix 면 sameAsSent 로 견준 뒤 그 줄을 고치고 keep.
 *  had 의 줄이 그사이 지워졌으면 새로 만들고 keep.
 *  was = 화면이 답을 못 받은 앞 열쇠들(body.was_keys). 받는 저장만 넘긴다 — 안 넘기면 fix 는 늘 거짓 */
export async function resendOf(tx: Tx, ws: string, action: string, raw: unknown, by: string, was?: unknown): Promise<Resend> {
  const ck = clientKeyIn(raw);
  if (!ck) return { had: null, ver: 1, fix: false, keep: async () => {} };
  const olds = wasKeysIn(was).filter((k) => k !== ck);
  // 앞 요청이 아직 서버에서 도는 중이면 끝날 때까지 기다린다. 보낸 차례로 잠가 서로 물리지 않게(모든 요청이 같은 차례)
  for (const k of [...olds, ck]) await keyLock(tx, `resend|${action}`, ws, k);
  const [own] = await tx`select ref from core.resends where workspace_id = ${ws} and action = ${action} and client_key = ${ck}`;
  // 앞 열쇠들로 들어간 것(내가 보낸 것만). 이번 열쇠가 이미 있으면 보지 않는다 — 끝난 것이거나 더 새 것이 대신한 것
  const [old] = !own && olds.length ? await tx`select ref from core.resends where workspace_id = ${ws} and action = ${action} and client_key = any(${olds}) and created_by = ${by} order by created_at desc, ref desc limit 1` : [];
  const [had, ver] = String((own ?? old)?.ref ?? "").split("@v"); // '번호' 또는 '번호@v판'(칸을 늘리지 않고 ref 에 같이 적는다)
  return {
    had: had || null, ver: Number(ver ?? 1), fix: !own && !!old,
    keep: async (ref, v) => {
      const r = v === undefined ? String(ref) : `${ref}@v${v}`;
      for (const k of [...olds, ck]) {
        await tx`insert into core.resends as x (workspace_id, action, client_key, ref, created_by) values (${ws}, ${action}, ${k}, ${r}, ${by})
                 on conflict (workspace_id, action, client_key) do update set ref = excluded.ref, created_at = now() where x.client_key = ${ck} or x.created_by = excluded.created_by`; // 앞서 만든 것이 그사이 지워져 다시 만든 경우 · 앞 열쇠도 새 판으로(남의 열쇠는 안 건드림)
      }
    },
  };
}
