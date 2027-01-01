// 있던 줄을 고치다 답만 잃은 뒤 다시 저장(회차 · 시간대 · 특이사항 · 요청): 앞 저장이 이미 들어가 판(ver)이 올랐는데, 그것을 '다른 분이 먼저 고쳤습니다'로 알리던 것.
//   화면이 보냈지만 답을 못 받은 값들(was)을 같이 보내고, 지금 줄이 그 하나 그대로이고 마지막으로 고친 사람도 나면 내 앞 저장으로 본다(공통과제 답 stuAsgSave 와 같은 방식).
//   그 뒤에 누가 한 칸이라도 바꿨거나(값이 다름) 확인 · 반 칸 저장 등으로 판을 올렸으면(고친 사람이 다름) 전처럼 409 — 덮지 않는다.
import type { Resend } from "./resend.ts";
import { sameVer } from "./scope.ts";
import { Fail } from "./util.ts";

/** 견줄 때의 값: 빈칸 · 없음 · 고르지 않음(0) · 꺼짐은 같은 것으로 */
const norm = (v: unknown): string => (v == null || v === 0 || v === false ? "" : String(v).trim());

/** 판 견줌. row = 지금 줄(ver · updated_by 와 keys 의 칸), body = 받은 것(ver · was) */
export function sameVerOrMine(row: Record<string, unknown>, body: Record<string, unknown>, me: string, keys: string[]): void {
  if (Number(body.ver) === Number(row.ver)) return;
  const was = Array.isArray(body.was) ? body.was.slice(-20) as unknown[] : [];
  const mine = (w: unknown) => !!w && typeof w === "object" && keys.every((k) => k in w && norm((w as Record<string, unknown>)[k]) === norm(row[k]));
  if (row.updated_by === me && was.some(mine)) return;
  sameVer(Number(row.ver), body.ver);
}

/** 위와 같고, 늦게 닿은 저장도 막는다. 돌려줌 = 이번 저장이 남길 판(쓸 때 ver 에 그대로 넣는다).
 *  창은 답을 잃을 때마다 was 에 하나씩 더하므로(같은 값이어도) was 의 수 = 이번이 몇 번째인가. 판을 '본 판 + 그 수 + 1' 로 남기면,
 *  먼저 보냈다가 늦게 닿은 것은 was 가 적어 판이 모자란다 — 그사이 처음 고친 값으로 되돌려 저장해 값이 우연히 같아도 덮지 않는다 */
export function verOrMine(row: Record<string, unknown>, body: Record<string, unknown>, me: string, keys: string[]): number {
  const n = Array.isArray(body.was) ? Math.min(body.was.length, 20) : 0, top = Number(body.ver) + n;
  if (Number(row.ver) > top) sameVer(Number(row.ver), body.ver);
  sameVerOrMine(row, body, me, keys);
  return Math.max(Number(row.ver), top || 0) + 1;
}

/** 새로 넣는 저장을 다시 보냈는데 앞서 들어간 것이 그 뒤에 지워졌으면(there = 그 줄이 아직 있는가) 다시 만들지 않고 알린다 — 지운 뒤 늦게 닿은 저장이 지운 것을 되살리지 않게.
 *  sent_changed = 앞서 보낸 것이 들어간 것은 확인됨. 화면은 이 답을 받으면 열쇠를 버려(web rowbase.ts lostOr) 한 번 더 누르면 새로 들어간다 */
export function sentGone(rs: Resend | null, there: unknown): void {
  if (rs?.had && !there) throw new Fail("앞서 보낸 것은 이미 들어갔고, 그 뒤에 지워졌습니다. 그래도 넣으려면 [저장]을 한 번 더 누르세요.", 404, "not_found", { sent_changed: true });
}

/** 순서 · 이름처럼 값 하나를 통째로 바꾸는 저장: 화면이 보던 값(from)이 지금 값(cur)과 다르면 409(msg) — 늦게 닿은 첫 저장도, 다른 분이 바꾼 것도 덮지 않는다.
 *  true = 이미 바꿀 값(want) 그대로라 쓸 것이 없음. 답을 잃은 내 앞 저장이 남긴 값이면(rs.fix) 그 위에 이어 바꾼다. 이미 끝난 열쇠면 쓰지 않는다.
 *  쓴 뒤와 true 일 때 rs.keep(want) 로 남긴다. from 을 안 보내는 옛 화면은 전처럼 */
export function seenOrMine(rs: Resend, cur: string, want: string, from: string | null, msg: string): boolean {
  if (cur === want) return true;
  if (rs.had ? !rs.fix || (rs.had !== cur && from !== cur) : from != null && from !== cur) throw new Fail(msg, 409, "conflict", rs.had ? { sent_changed: true } : {});
  return false;
}
