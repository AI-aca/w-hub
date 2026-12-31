// 새 학생 · 새 입시 등록: 답만 잃은 뒤 고쳐서 다시 넣어도 하나로(lib/resend.ts).
//   화면이 새로 넣을 때 client_key 와 답을 못 받은 앞 열쇠들(was_keys)을 같이 보낸다. 앞서 들어간 학생 · 등록 줄이 있으면 새로 만들지 않고 그것을 고친다.
//   그사이 다른 곳에서 바뀌었으면(판이 다름) 409 — 덮지 않는다. 등록 줄의 판 = 등록 줄 판 + 입시 칸 판(지원학교 · 담당 · 입시 관리 켬끔도 바뀐 것으로 본다).
import { trackOfWs } from "./admission_scope.ts";
import { WORK_KO } from "./admission_work.ts";
import type { Tx } from "./db.ts";
import { type Resend, resendOf, sameAsSent } from "./resend.ts";
import { TRACK_WS } from "./student_tracks.ts";
import { fail } from "./util.ts";

type B = { client_key?: unknown; was_keys?: unknown };

/** 새 학생 넣기의 첫머리. had = 앞서 들어간 그 학생(없으면 null) — rs.fix 가 아니면 이미 끝난 것이라 그대로 돌려주면 되고, 맞으면 그 줄을 고친다 */
export async function sentStudent(tx: Tx, ws: string, b: B, by: string): Promise<{ had: Record<string, unknown> | null; rs: Resend }> {
  const rs = await resendOf(tx, ws, "studentNew", b.client_key, by, b.was_keys);
  const [had] = rs.had ? await tx`select *, center_id::int as center_id from people.students where id = ${rs.had}::uuid and workspace_id = ${ws} for update` : [];
  if (had && rs.fix) sameAsSent(had.ver, rs);
  return { had: had ?? null, rs };
}

const verOf = async (tx: Tx, id: number): Promise<number> =>
  Number((await tx`select t.ver + coalesce(p.ver, 0) as v from people.student_tracks t left join admission.profiles p on p.track_id = t.id where t.id = ${id}`)[0]?.v ?? 0);

export interface SentTrack {
  /** 앞서 들어간 이 학생의 등록 줄(없으면 null) */
  had: { id: number; school_year: number; manage: boolean } | null;
  /** 그 줄을 이번 값으로 고친다(답을 잃은 뒤 고쳐 보냄). 거짓이고 had 가 있으면 이미 끝난 것 */
  fix: boolean;
  /** 저장이 끝난 뒤 지금 판으로 남김. 같은 등록에 입시 칸까지 넣은 뒤에는 번호 없이 한 번 더 */
  keep(id?: number): Promise<void>;
}
/** 새 입시 등록의 첫머리(studentTrackSave · 여러 명 등록의 줄마다) */
export async function sentTrack(tx: Tx, ws: string, studentId: string, b: B, by: string): Promise<SentTrack> {
  const rs = await resendOf(tx, ws, "studentTrackNew", b.client_key, by, b.was_keys);
  const [t] = rs.had ? await tx`select t.id::int as id, t.school_year, coalesce(p.work_manage, true) as manage from people.student_tracks t left join admission.profiles p on p.track_id = t.id
      where t.id = ${rs.had}::bigint and t.student_id = ${studentId} and t.track = ${trackOfWs(ws)} for update of t` : [];
  if (t && rs.fix) sameAsSent(await verOf(tx, t.id as number), rs);
  let own = t?.id as number | undefined;
  return { had: t ? { id: t.id as number, school_year: t.school_year as number, manage: t.manage === true } : null, fix: !!t && rs.fix,
    keep: async (id) => { own = id ?? own; if (own !== undefined) await rs.keep(own, await verOf(tx, own)); } };
}

/** 앞서 들어간 등록 줄을 고친 값으로(입시 학년도 · 입시 관리/생기부 진단만). 돌려줌 = 변경 기록의 [전, 뒤] */
export async function fixTrack(tx: Tx, ws: string, studentId: string, sent: SentTrack, year: number, manage: boolean, by: string): Promise<[string, string]> {
  const h = sent.had!, lab = (y: number, m: boolean) => `입시 ${y}학년도 관리 중${m ? "" : ` · ${WORK_KO.record}`}`;
  if (h.school_year !== year) {
    const [dup] = await tx`select 1 from people.student_tracks where student_id = ${studentId} and track = ${trackOfWs(ws)} and school_year = ${year}`;
    if (dup) fail(`앞서 보낸 입시 ${h.school_year}학년도 등록이 이미 들어갔고, ${year}학년도에도 이미 등록되어 있습니다. 창을 닫고 학생 화면에서 확인하세요.`, 409, "conflict");
    await tx`update people.student_tracks set school_year = ${year}, ver = ver + 1, updated_at = now(), updated_by = ${by} where id = ${h.id}`;
  }
  if (ws === TRACK_WS) {
    if (manage) await tx`update admission.profiles set work_manage = true, ver = ver + 1, updated_at = now(), updated_by = ${by} where track_id = ${h.id} and not work_manage`;
    else await tx`insert into admission.profiles as p (track_id, work_manage, created_by, updated_by) values (${h.id}, false, ${by}, ${by})
                  on conflict (track_id) do update set work_manage = false, ver = p.ver + 1, updated_at = now(), updated_by = excluded.updated_by where p.work_manage`;
  }
  return [lab(h.school_year, h.manage), lab(year, manage)];
}

/** 앞서 보낸 것에는 입시 등록이 있었는데 이번에는 껐을 때: 이미 들어간 등록을 말없이 두지 않고 알린다(지우지는 않음) */
export async function noTrackLeft(tx: Tx, ws: string, studentId: string, b: B, by: string): Promise<void> {
  const { had } = await sentTrack(tx, ws, studentId, b, by);
  if (had) fail(`앞서 보낸 것이 이미 들어가 입시 ${had.school_year}학년도에도 등록되어 있습니다. 입시 등록을 다시 켜고 등록하거나, 창을 닫고 학생 화면에서 입시를 끝내세요.`, 409, "conflict");
}
