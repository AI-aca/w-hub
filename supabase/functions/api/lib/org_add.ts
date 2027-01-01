// 관리 › 센터 · 학교 · 선생님 추가: 답만 잃은 뒤 고쳐서 다시 넣어도 하나로(2027-01-01, lib/resend.ts).
//   화면은 새로 넣을 때 client_key 와 답을 못 받은 앞 열쇠들(was_keys)을 같이 보낸다. 앞서 들어간 줄이 있으면 새로 만들지 않고 그 줄을 고친다.
//   세 표에는 판(ver) 칸이 없어 내용 지문(stamp, admin_check.ts)을 수로 바꾼 것을 판 대신 견준다 — 그사이 다른 창이 바꿨으면 409.
import { centerStamp, schoolStamp, staffStamp } from "./admin_check.ts";
import type { Tx } from "./db.ts";
import { ready0044, staffTitleCol } from "./class_homeroom.ts";
import { resendOf, sameAsSent } from "./resend.ts";
import { Fail } from "./util.ts";

type Kind = "center" | "school" | "staff";
const uuid = /^[0-9a-f]{8}-[0-9a-f-]{27}$/i;

/** 그 줄의 지금 내용을 수로(없는 줄이면 null). 줄을 잠근다 */
async function mark(tx: Tx, ws: string, kind: Kind, id: string): Promise<number | null> {
  if (kind === "staff" ? !uuid.test(id) : !/^\d+$/.test(id)) return null;
  const [r] = kind === "center" ? await tx`select name, sort, active, kind from org.centers where id = ${id}::bigint and workspace_id = ${ws} for update`
    : kind === "school" ? await tx`select center_id::int as center_id, name, level, sort, active from org.schools where id = ${id}::bigint and workspace_id = ${ws} for update`
    : await tx`select name, ${staffTitleCol(tx, await ready0044(tx))}, email, phone, subjects, memo, active, center_id::int as center_id from org.staff where id = ${id}::uuid and workspace_id = ${ws} for update`;
  if (!r) return null;
  const s = await (kind === "center" ? centerStamp : kind === "school" ? schoolStamp : staffStamp)(r as never);
  return parseInt(s.slice(0, 12), 16); // 16진수 12자리 = 정확히 담기는 정수
}

export interface OrgAdd {
  /** 저장할 줄의 번호: 고치기면 보낸 번호 그대로, 추가면 앞서 들어간 줄(없으면 null = 새로 만듦) */
  id: unknown;
  /** 앞서 끝난 추가를 다시 보낸 것 — 아무것도 쓰지 말고 성공으로 */
  again: boolean;
  /** 저장한 뒤 그 줄의 번호로 부른다(고치기면 아무것도 안 함) */
  keep(id: unknown): Promise<void>;
}
/** 저장의 첫머리에서 부른다. body.id 가 있으면(고치기) 그대로 지나간다 */
export async function orgAdd(tx: Tx, ws: string, kind: Kind, body: Record<string, unknown>, by: string): Promise<OrgAdd> {
  if (body.id !== undefined && body.id !== null) return { id: body.id, again: false, keep: async () => {} };
  const rs = await resendOf(tx, ws, `${kind}Save`, body.client_key, by, body.was_keys);
  const now = rs.had == null ? null : await mark(tx, ws, kind, rs.had);
  // 학교는 지울 수 있으므로(schools.ts), 답을 못 받은 사이 지워진 것을 말없이 되살리지 않는다. sent_changed = 앞 저장이 들어간 것은 확인됨(화면이 '저장됐는지 알 수 없습니다' 띠를 거둔다)
  if (kind === "school" && rs.had != null && now == null) throw new Fail("앞서 보낸 것은 이미 들어갔고, 그 뒤에 지워졌습니다. 그래도 넣으려면 [저장]을 한 번 더 누르세요.", 404, "not_found", { sent_changed: true });
  if (now != null && rs.fix) sameAsSent(now, rs);
  return { id: now == null ? null : rs.had, again: now != null && !rs.fix, keep: async (id) => { const v = await mark(tx, ws, kind, String(id)); if (v != null) await rs.keep(String(id), v); } };
}
