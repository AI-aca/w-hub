// 성적 › 모의고사 › 바뀐 내역(서버 바탕 4 — S3): 점수·응시자·시험 설정 기록을 한 모양으로. 기록은 모두 assess.attempt_log(새 표 없음, 총괄 결정 4).
// 서버가 화면에 그대로 쓸 한국어 종류(kind_ko)·칸 이름(field_ko)·이전/이후 글자·되돌릴 수 있는지(can_undo)를 준다 — 영어 기록 이름(import 등)이 화면에 나가지 않게.
// 되돌리기 규칙은 그대로(mockRevert): 점수 칸 기록(입력·붙여넣기·되돌리기·엑셀 가져오기)만, 지금 칸 값이 그 기록의 '이후' 값일 때만, 점수를 넣을 수 있는 칸만(입력 권한·담당 센터·과목 선생님은 자기 과목·보존용 기록은 관리). 시험 설정 기록은 보기만.
// 보존용 기록(다른 센터의 과거 응시자)의 옛 이름은 보이지 않는다(지금 mockLog 와 같음 — '보존용 기록').
import type { Tx } from "./db.ts";
import { fail, numIn, numOpt } from "./util.ts";
import { type AreaAccess, inCenters, ROLE_RANK } from "./perm.ts";
import { checkScore } from "./mock_calc.ts";
import { examTags, SUBJ_KO, type Subj } from "./mock_data.ts";
import { tagged } from "./same_name.ts";
import { type OwnSubj, ownArea } from "./mock_own.ts";
import { CUT_FIELD_KO, type CutField, ITEM_FIELD_KO, type ItemField } from "./mock_setcell.ts";
import { sameNum } from "./mock_setup.ts";

/** 지금 화면(옛 mockLog, 인자 없음)이 아는 기록만 — 새 종류가 옛 화면에 영어 이름으로 나가지 않게 */
export const OLD_FIELDS = ["score", "paste", "revert", "import", "grade", "taker_delete"];
export const UNDO_FIELDS = ["score", "paste", "revert", "import"];
/** 칸 기록 하나를 지금 되돌릴 수 있는지(값 기준). 되돌리기(mockRevert)와 바뀐 내역의 can_undo 가 이 함수 하나를 써서 둘이 어긋나지 않는다(검수 K5wP 중간-2).
 *  now = 지금 칸 값, max = 지금 문항 배점(문항이 지워진 기록은 두 쪽 모두 이 함수 전에 거름). null = 됨, 아니면 거절 이유 */
export function undoWhy(l: { before: unknown; after: unknown }, now: number | null, max: number): { msg: string; status: number; code: string } | null {
  const after = l.after == null ? null : Number(l.after), before = l.before == null ? null : Number(l.before);
  if (!sameNum(now, after)) return { msg: "그 뒤에 이 칸이 또 바뀌었습니다. 바뀐 내역을 다시 불러온 뒤 해 주세요.", status: 409, code: "cell_conflict" };
  const c = checkScore(before, max);
  if (!c.ok) return { msg: `되돌릴 값이 지금 배점에 맞지 않습니다(${c.err}).`, status: 400, code: "bad_score" };
  return null;
}
/** 답만 끊긴 뒤 다시 누른 되돌리기인가: 이 칸의 마지막 기록이 내가 바로 그 값으로 되돌린 것이고 지금 값도 그 값 → 이미 됐다(또 쓰지 않고 됐다고 알린다).
 *  다른 분이 되돌렸거나 그 뒤에 누가 또 고친 칸은 아니다(undoWhy 의 '또 바뀌었습니다' 그대로) */
export async function undoneByMe(tx: Tx, l: { id: number; attempt_id: number; item_id: number; before: unknown; after: unknown }, now: number | null, email: string): Promise<boolean> {
  const n = (v: unknown) => (v == null ? null : Number(v));
  if (!sameNum(now, n(l.before))) return false;
  const [x] = await tx`select id::int as id, field, before, after, email from assess.attempt_log where attempt_id = ${l.attempt_id} and item_id = ${l.item_id} and field = any(${UNDO_FIELDS}) order by id desc limit 1`;
  return !!x && x.id > l.id && x.field === "revert" && x.email === email && sameNum(n(x.before), n(l.after)) && sameNum(n(x.after), n(l.before));
}
const SCORE = ["score", "paste", "revert", "import", "taker_delete"], TAKER = ["taker_add", "taker_remove", "grade"];
const SETUP_ONE = ["config_save", "exam_create", "exam_delete", "exam_import", "item_add", "item_delete", "item_move", "cutoff_add", "cutoff_delete", "cutoff_move"];
export const GROUPS = { score: "점수", taker: "응시자", setup: "시험 설정" } as const;
type Group = keyof typeof GROUPS;
export const groupOf = (f: string): Group => (SCORE.includes(f) ? "score" : TAKER.includes(f) ? "taker" : "setup");

const KIND_KO: Record<string, string> = {
  score: "점수 입력", paste: "점수 붙여넣기", revert: "점수 되돌리기", import: "엑셀 가져오기", taker_delete: "응시자 삭제(점수)",
  grade: "학년", taker_add: "응시자 넣기", taker_remove: "응시자 삭제",
  config_save: "시험 설정 한꺼번에 저장", exam_create: "시험 만들기", exam_delete: "시험 삭제", exam_import: "엑셀 가져오기",
  item_add: "문항 추가", item_delete: "문항 삭제", item_move: "문항 자리 옮기기", cutoff_add: "커트라인 줄 추가", cutoff_delete: "커트라인 줄 삭제", cutoff_move: "커트라인 줄 옮기기",
};
const EXAM_KO: Record<string, string> = {
  title: "시험 이름", date: "시행일", school_year: "학년도", round: "차수", memo: "메모", in_mock_total: "모의 종합 반영",
  "conv.math": "수학 환산 비율", "conv.sci": "과학 환산 비율", "areas.math": "수학 영역", "areas.sci": "과학 영역",
};
type J = Record<string, unknown>;
type Out = string | number | null;
const obj = (v: unknown): J => (v && typeof v === "object" && !Array.isArray(v) ? v as J : {});
const subjKo = (s: unknown) => SUBJ_KO[s as Subj] ?? "";
/** 칸 값 → 화면 글자(빈칸은 null — 화면이 '빈칸'으로) */
function shown(v: unknown): Out {
  if (v == null || v === "") return null;
  if (typeof v === "boolean") return v ? "반영" : "반영 안 함";
  if (Array.isArray(v)) return v.join(", ");
  if (typeof v === "number" || typeof v === "string") return v;
  return JSON.stringify(v);
}
const place = (after: unknown, unit: string) => (after ? `${after}${unit} 다음` : "맨 위");
const itemText = (x: J) => `영역 ${x.area || "없음"} · 배점 ${x.max}`;
const cutText = (x: J) => `수학 ${x.math ?? "빈칸"} · 과학 ${x.sci ?? "빈칸"}`;

interface Raw {
  id: number; attempt_id: number | null; item_id: number | null; field: string; before: unknown; after: unknown; at: string; email: string; by_name: string;
  live: boolean; keep: boolean | null; center_id: number | null; s_name: string | null; sid: string | null; i_no: string | null; i_key: string | null; i_area: string | null; i_max: number | null; now_v: number | null; gone: unknown; center_now: string | null;
}
/** 한 줄 → 화면 모양 */
function rowOut(r: Raw, adm: boolean, a: AreaAccess, own: OwnSubj[] | null) {
  const f = r.field, b = obj(r.before), af = obj(r.after), gone = obj(r.gone);
  let field_ko = "", before: Out = shown(r.before), after: Out = shown(r.after), kind_ko = KIND_KO[f] ?? "";
  const cell = () => (r.i_no != null ? `${subjKo(r.i_key)} ${r.i_no}번` : "(삭제한 문항)");
  if (SCORE.includes(f)) field_ko = cell();
  else if (f === "grade") field_ko = "학년";
  else if (f === "taker_add") { field_ko = "응시 줄"; before = null; const p = [r.center_now ?? af.center, af.grade ? `학년 ${af.grade}` : ""].filter(Boolean).join(" · "); after = p ? `넣음(${p})` : "넣음"; } // 학년은 넣을 때 채운 값(총괄 결정 12-22 판단 2)
  else if (f === "taker_remove") { field_ko = "응시 줄"; before = `점수 ${Number(b.n ?? 0)}칸`; after = null; }
  else if (f.startsWith("exam.")) { kind_ko = "시험 설정"; field_ko = EXAM_KO[f.slice(5)] ?? ""; }
  else if (f.startsWith("item.")) {
    const k = f.slice(5) as ItemField;
    kind_ko = af.p ? "문항 붙여넣기" : "문항 고치기"; field_ko = `${subjKo(b.s)} ${b.no}번 ${ITEM_FIELD_KO[k] ?? ""}`; before = shown(b.v); after = shown(af.v);
  } else if (f.startsWith("cutoff.")) {
    const k = f.slice(7) as CutField;
    kind_ko = af.p ? "커트라인 붙여넣기" : "커트라인 고치기"; field_ko = `커트라인 '${b.name}' ${CUT_FIELD_KO[k] ?? ""}`; before = shown(b.v); after = shown(af.v);
  } else if (f === "item_add") { if (af.back) kind_ko = "문항 되살리기"; field_ko = `${subjKo(af.s)} ${af.no}번`; before = null; after = `${itemText(af)} (${place(af.after_no, "번")})`; }
  else if (f === "item_delete") {
    field_ko = `${subjKo(b.s)} ${b.no}번`; after = null;
    before = `${itemText(b)} · 점수 ${Array.isArray(b.scores) ? b.scores.length : 0}칸`;
  } else if (f === "item_move") { field_ko = `${subjKo(b.s)} ${b.no}번 자리`; before = place(b.after_no, "번"); after = place(af.after_no, "번"); }
  else if (f === "cutoff_add") { field_ko = `커트라인 '${af.name}'`; before = null; after = `${cutText(af)} (${place(af.after_name, "")})`; }
  else if (f === "cutoff_delete") { field_ko = `커트라인 '${b.name}'`; before = cutText(b); after = null; }
  else if (f === "cutoff_move") { field_ko = `커트라인 '${b.name}' 자리`; before = place(b.after_name, ""); after = place(af.after_name, ""); }
  else if (f === "exam_create" || f === "exam_delete") {
    const x = f === "exam_create" ? af : b;
    field_ko = "시험"; const t = `${x.school_year}학년도 ${x.round}차 ${x.title ?? ""}`.trim();
    before = f === "exam_create" ? null : t; after = f === "exam_create" ? t + (x.copy_from ? " (앞 차수 문항 복사)" : "") : null;
  } else if (f === "exam_import") { field_ko = "시험"; before = null; after = `학생 ${af.rows ?? 0}줄 · 바뀐 칸 ${af.changed ?? 0}${af.new_exam ? " · 새 시험" : ""}`; }
  else if (f === "config_save") {
    field_ko = "시험 설정 전체"; before = null;
    const it = obj(af.items), del = Array.isArray(af.deleted_items) ? af.deleted_items.length : 0;
    after = `문항 수학 ${it.math ?? 0}·과학 ${it.sci ?? 0} · 커트라인 ${af.cutoffs ?? 0}줄${del ? ` · 삭제한 문항 ${del}개` : ""}`;
  }
  // 누구 줄인가: 지금 있는 응시 줄 → 명부 학생 이름(번호)·보존용 기록, 지운 응시 줄 → 지울 때 남긴 학생(같은 저장의 응시자 삭제 기록)
  const keep = r.live ? r.keep : (gone.keep as boolean | undefined) ?? (f === "taker_remove" ? b.keep as boolean : null);
  const who = r.s_name ? r.s_name : keep ? "보존용 기록" : groupOf(f) === "setup" ? "" : r.live ? "" : "(삭제한 응시자)";
  const mine = ROLE_RANK[a.role] >= ROLE_RANK.editor && (adm || !r.keep) && inCenters(a, r.center_id) && (!own || ownArea(own, r.i_key as Subj, r.i_area ?? "")); // 점수를 넣을 수 있는 칸인가(mockRevert 와 같은 검사)
  const undo = UNDO_FIELDS.includes(f) && r.live && r.i_no != null && r.i_max != null && mine && undoWhy(r, r.now_v ?? null, r.i_max) === null;
  return {
    id: r.id, at: r.at, email: r.email, by_name: r.by_name, kind: f, group: groupOf(f), group_ko: GROUPS[groupOf(f)], kind_ko, field_ko, who,
    attempt_id: r.attempt_id, item_id: r.item_id, before, after, can_undo: undo,
  };
}

export interface LogOpts { before_id: number | null; attempt_id: number | null; student_id: string | null; group: Group | null; limit: number }
export function logOpts(b: J): LogOpts {
  const g = b.kind == null || b.kind === "" ? null : String(b.kind);
  if (g !== null && !(g in GROUPS)) fail("종류는 score(점수)·taker(응시자)·setup(시험 설정) 중 하나입니다.");
  const sid = b.student_id == null || b.student_id === "" ? null : String(b.student_id);
  if (sid !== null && !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(sid)) fail("학생 번호가 올바르지 않습니다.");
  const limit = b.limit == null || b.limit === "" ? 200 : numIn(b.limit, "가져올 줄 수");
  if (limit > 500) fail("한 번에 500줄까지 볼 수 있습니다.");
  return { before_id: numOpt(b.before_id, "앞 기록 번호"), attempt_id: numOpt(b.attempt_id, "응시 줄 번호"), student_id: sid, group: g as Group | null, limit };
}

/** 바뀐 내역 한 쪽(새것부터, 기록 번호 순). next_before_id = 다음 쪽을 부를 값(더 없으면 null) */
export async function logPage(tx: Tx, examId: number, a: AreaAccess, o: LogOpts, own: OwnSubj[] | null) {
  const fields = o.group === "score" ? SCORE : o.group === "taker" ? TAKER : null;
  const rows = await tx`
    select l.id::int as id, l.attempt_id::int as attempt_id, l.item_id::int as item_id, l.field, coalesce(l.before, pg.g) as before, l.after, l.at, l.email, coalesce(u.name, '') as by_name,
           (t.id is not null) as live, case when t.id is null then null else t.student_id is null end as keep, t.center_id::int as center_id,
           st.name as s_name, k.sid::text as sid,
           i.no as i_no, sec.key as i_key, i.area as i_area, i.max::float as i_max, sc.score::float as now_v, g.before as gone, cn.name as center_now
    from assess.attempt_log l
      left join assess.assessments ex on ex.id = l.assessment_id
      left join assess.attempts t on t.id = l.attempt_id
      left join lateral (select r.before from assess.attempt_log r where l.field = 'taker_delete' and l.attempt_id is null and r.assessment_id = l.assessment_id
                         and r.field = 'taker_remove' and r.at = l.at and r.email = l.email order by r.id limit 1) g on true
      -- 학년을 바꾼 옛 기록에는 앞 학년이 없다(12-31 까지) → 같은 응시 줄의 바로 앞 기록(고치기 · 시행일로 채우기 · 응시자 넣기)에서 읽는다
      left join lateral (select case when r.field = 'grade' then r.after else r.after -> 'grade' end as g from assess.attempt_log r where l.field = 'grade' and l.before is null
                         and r.assessment_id = l.assessment_id and r.attempt_id = l.attempt_id and r.id < l.id and r.field in ('grade', 'taker_add') order by r.id desc limit 1) pg on true
      left join lateral (select coalesce(t.student_id, nullif(coalesce(case when l.field in ('taker_add', 'taker_remove') then coalesce(l.after, l.before) ->> 'student_id' end,
                                g.before ->> 'student_id'), '')::uuid) as sid) k on true
      left join people.students st on st.id = k.sid
      left join assess.items i on i.id = l.item_id left join assess.sections sec on sec.id = i.section_id
      left join assess.item_scores sc on sc.attempt_id = l.attempt_id and sc.item_id = l.item_id
      left join core.users u on u.email = l.email
      -- 기록에는 넣을 때의 센터 이름이 글자로 남아 있다 → 지금 이름으로(옛 이름 목록 0021 org.center_match, 못 찾으면 적힌 글자 그대로 — 찾기 시험 여섯째 3절)
      left join lateral (select m.name from org.center_match(ex.workspace_id, l.after ->> 'center') m where l.field = 'taker_add' order by m.id limit 1) cn on true
    where l.assessment_id = ${examId}
      and (${o.before_id === null} or l.id < ${o.before_id ?? 0})
      and (${o.attempt_id === null} or l.attempt_id = ${o.attempt_id ?? 0})
      and (${o.student_id === null} or k.sid = ${o.student_id ?? "00000000-0000-0000-0000-000000000000"}::uuid)
      and (${o.group === null} or (${fields !== null} and l.field = any(${fields ?? []})) or (${o.group === "setup"} and (l.field like 'exam.%' or l.field like 'item.%' or l.field like 'cutoff.%' or l.field = any(${SETUP_ONE}))))
    order by l.id desc limit ${o.limit + 1}` as unknown as Raw[];
  const adm = ROLE_RANK[a.role] >= ROLE_RANK.admin;
  const more = rows.length > o.limit, page = rows.slice(0, o.limit);
  if (page.some((r) => r.s_name)) { const tags = await examTags(tx, examId, page.map((r) => r.sid)); for (const r of page) if (r.s_name) r.s_name = tagged(tags, r.sid, r.s_name); } // 적힌 때의 글이 아니라 학생 번호로 지금 이름을 만든다
  return { rows: page.map((r) => rowOut(r, adm, a, own)), next_before_id: more ? page[page.length - 1].id : null };
}
