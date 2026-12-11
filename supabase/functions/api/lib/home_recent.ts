// 첫 화면(areas/core/home.ts) '이어서 하기': 최근 30일 내가 고친 것 중 서로 다른 대상 3건.
// 규칙(검수 K9pR 높음-1·높음-2·중간-1·낮음-2, 문서 docs/홈화면_조회.md 5절):
//   - 올릴 기록은 '대상이 무엇인지 아는 동작'의 허용 목록(ALLOW)만. 동작마다 detail 의 어느 값이 어느 표의 번호인지 적었다. 목록에 없는 동작은 건너뛴다
//     (지우기, 대상 없는 설정 저장, 보기·복사·백업, 존칭·오타 분석 같은 고치지 않은 기록, 번호가 다른 표의 것인 '내신 과목 저장' 등).
//   - 대상마다 지금 다시 확인: 대상이 지금도 있음 · 그 종류의 영역 권한·열림(menuAreas 결과 A) · 센터 범위 · 보여 줄 글자(학생 이름·학교 이름)가 지금 내게 보이는 것.
//     예외 없음(모의고사 포함 — 모의 시험은 센터가 없는 전 센터 공통이라 화면처럼 권한·열림으로 보고, 센터가 적힌 시험이면 센터 범위도 본다).
//   - 권한·센터로 거를 수 있는 것은 SQL 에서 먼저 거른 뒤 자른다(중간-1). 읽는 줄은 변경 기록 300줄·칸 기록 30시험, 대상 확인은 40개까지(많이 건너뛰어도 상한 안에서 3건을 채움).
import type { Tx } from "./db.ts";
import type { AreaAccess } from "./perm.ts";
import { inCenters } from "./perm.ts";
import { EV } from "./class_words.ts";

export interface Go { menu: string; screen?: string; params?: Record<string, string | number> }
export interface Recent { what: string; did: string; at: string; go: Go }
export const label = (name: unknown, no: unknown) => `${name ?? ""}${Number(no) > 0 ? String(no) : ""}`; // 화면 labelOf 와 같은 모양(김가1)

/** 대상 종류 → 대상 표 */
type Kind =
  | "student" // people.students.id (학생 화면)
  | "adm_track" // people.student_tracks.id (track 'sci') → 그 학생 (입시 학생 화면)
  | "adm_student" // people.students.id, 'sci' 등록이 있는 학생 (입시 학생 화면)
  | "mock" // assess.assessments.id, kind 'mock'
  | "naesin" // assess.assessments.id, kind 'naesin'
  | "paper" // exam_analysis.papers.id (옛 기록은 detail.key 글자로 찾음)
  | "cell" // class.session_cells (session_id, class_id)
  | "session" // class.sessions.id → 그 학기
  | "term"; // class.terms.id
interface Rule { area: string; kind: Kind; key: string; key2?: string }
const R = (area: string, kind: Kind, key: string, names: string[], key2?: string) => names.map((n): [string, Rule] => [`${area}|${n}`, { area, kind, key, key2 }]);

/** 허용 목록: `영역|동작 이름` → 대상. key = detail 의 어느 값이 그 표의 번호인지. (기록을 쓰는 곳: 동작 이름으로 areas/·lib/ 에서 찾을 수 있다) */
export const ALLOW = new Map<string, Rule>([
  ...R("students", "student", "id", ["학생 등록", "학생 변경", "구분 변경", "학생 보관", "학생 복원"]),
  ...R("admission", "adm_track", "track_id", ["합불 고치기", "입시 정보 고치기", "입시 관리 끝냄", "입시 다시 관리", "자소서 첨삭 고치기", "자소서 첨삭 달기",
    "자소서 AI 결과 초기화", "자소서 저장", "자소서 최종 제출", "자소서 최종 제출 반려", "자소서 선생님 잠금", "자소서 선생님 잠금 풀기"]),
  ...R("admission", "adm_student", "student_id", ["생기부 올리기", "생기부 일괄 올리기", "생기부 진단", "생기부 진단 숨기기", "생기부 진단 다시 보이기",
    "생기부 원본 숨기기", "생기부 원본 다시 보이기"]),
  ...R("scores_mock", "mock", "id", ["모의 시험 만들기", "모의 시험 설정", "모의 가져오기", "모의 성적 붙여넣기", "모의 응시자 넣기", "모의 응시자 빼기", "모의 칸 되돌리기"]),
  ...R("scores_naesin", "naesin", "id", ["내신 시험 만들기", "내신 성적 붙여넣기", "내신 되돌리기"]),
  ...R("analysis", "paper", "paper_id", ["문항 분석 저장", "문항 분석 직전 저장본 되돌리기"]),
  ...R("scores_weekly", "cell", "session_id", ["성적 붙여넣기"], "class_id"),
  ...R("scores_weekly", "session", "session_id", [`${EV} 만점`]),
  ...R("scores_weekly", "term", "term", ["조치 기록", "리포트 총평 저장", "커트라인 저장", "지망 학교 저장"]),
  ...R("class", "term", "term_id", ["진도 주차 저장", "진도 저장", "업무 일정 저장", "시간표 요약 저장", "휴강 저장", "시간표 상세 저장", "주차 일괄 생성"]),
]);
/** 모의고사·내신 칸 하나하나 고친 기록(assess.attempt_log)은 동작 이름 없이 시험 번호로: '성적 입력' */
export const CELL_DID = "성적 입력";

/** 정수 번호만(참·거짓·배열·빈 글자·소수·너무 큰 수는 아님 — 검수 낮음-2) */
export const num = (v: unknown): number | null =>
  (typeof v === "number" || (typeof v === "string" && /^\d+$/.test(v))) && Number.isSafeInteger(Number(v)) && Number(v) > 0 ? Number(v) : null;
const uuid = (v: unknown) => (typeof v === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v) ? v.toLowerCase() : null);
const iso = (v: unknown) => (v instanceof Date ? v.toISOString() : String(v));
const READ_LOGS = 300, READ_CELLS = 30, MAX_LOOK = 40;

export interface Scope {
  A: Record<string, AreaAccess>; // menuAreas 결과(권한 + 열림). 입시는 와이즈만에서만 들어 있음
  naesin: number[]; analysis: number[]; // 그 영역 화면이 보여 주는 센터(naesinCenters: 지금 운영·사용 중 + 범위 안)
}
interface Cand { at: string; did: string; area: string; kind: Kind; a: unknown; b?: unknown; key?: unknown }

export async function recent(tx: Tx, ws: string, email: string, S: Scope, max: number): Promise<Recent[]> {
  const A = S.A;
  const rules = [...ALLOW].filter(([, r]) => A[r.area] && (r.area !== "admission" || ws === "weiz"));
  const names = [...new Set(rules.map(([k]) => k.split("|")[1]))], areas = [...new Set(rules.map(([, r]) => r.area))];
  const logs = names.length ? await tx`select at, area, action, detail from core.audit_log
    where email = ${email} and workspace_id = ${ws} and at > now() - interval '30 days' and action = any(${names}) and area = any(${areas})
    order by at desc, id desc limit ${READ_LOGS}` : [];
  const mockOk = !!A.scores_mock, naeOk = !!A.scores_naesin && S.naesin.length > 0;
  const cells = mockOk || naeOk ? await tx`select max(l.at) as at, x.id::int as id, x.kind from assess.attempt_log l join assess.assessments x on x.id = l.assessment_id
    where l.email = ${email} and x.workspace_id = ${ws} and x.status = 'active' and l.at > now() - interval '30 days'
      and ((${mockOk} and x.kind = 'mock') or (${naeOk} and x.kind = 'naesin' and x.center_id = any(${S.naesin}::bigint[])))
    group by x.id, x.kind order by 1 desc limit ${READ_CELLS}` : [];
  const cand: Cand[] = [];
  for (const l of logs) {
    const r = ALLOW.get(`${l.area}|${l.action}`), d = (l.detail ?? {}) as Record<string, unknown>;
    if (!r || typeof d !== "object" || Array.isArray(d)) continue;
    cand.push({ at: iso(l.at), did: String(l.action), area: r.area, kind: r.kind, a: d[r.key], b: r.key2 ? d[r.key2] : undefined, key: r.kind === "paper" ? d.key : undefined });
  }
  for (const c of cells) cand.push({ at: iso(c.at), did: CELL_DID, area: c.kind === "mock" ? "scores_mock" : "scores_naesin", kind: c.kind === "mock" ? "mock" : "naesin", a: c.id });
  cand.sort((x, y) => y.at.localeCompare(x.at));
  const out: Recent[] = [], seen = new Set<string>(), tried = new Map<string, Hit | null>();
  for (const c of cand) {
    if (out.length >= max) break;
    const pk = `${c.kind}:${String(c.a)}:${String(c.b ?? "")}:${c.a == null ? String(c.key ?? "") : ""}`; // 같은 대상은 한 번만 확인
    if (!tried.has(pk)) {
      if (tried.size >= MAX_LOOK) break;
      tried.set(pk, await target(tx, ws, S, c));
    }
    const h = tried.get(pk);
    if (!h || seen.has(h.key)) continue;
    seen.add(h.key);
    out.push({ what: h.what, did: c.did, at: c.at, go: h.go });
  }
  return out;
}

interface Hit { key: string; what: string; go: Go }
/** 대상 하나를 지금 다시 확인. 없거나 범위 밖이면 null */
async function target(tx: Tx, ws: string, S: Scope, c: Cand): Promise<Hit | null> {
  const A = S.A;
  if (!A[c.area]) return null; // 그 기록 영역의 권한·열림(지금)
  switch (c.kind) {
    case "student": {
      const id = uuid(c.a);
      if (!id || !A.students) return null;
      const [s] = await tx`select id::text as id, name, name_no, center_id::int as center_id from people.students where id = ${id}::uuid and workspace_id = ${ws}`;
      return s && inCenters(A.students, s.center_id) ? { key: `student:${s.id}`, what: label(s.name, s.name_no), go: { menu: "students", params: { id: s.id } } } : null;
    }
    case "adm_track": case "adm_student": {
      if (!A.admission || ws !== "weiz") return null;
      const tid = c.kind === "adm_track" ? num(c.a) : null;
      const sid = tid != null ? ((await tx`select student_id::text as s from people.student_tracks where id = ${tid} and track = 'sci'`)[0]?.s as string | undefined) ?? null : uuid(c.a);
      if (!sid) return null;
      // 입시 화면과 같은 조건(lib/admission_scope.ts admStudent): 이 작업공간 학생 · 'sci' 등록 있음 · 센터 범위 안
      const [s] = await tx`select s.id::text as id, s.name, s.name_no, s.center_id::int as center_id from people.students s
        where s.id = ${sid}::uuid and s.workspace_id = ${ws} and exists (select 1 from people.student_tracks t where t.student_id = s.id and t.track = 'sci')`;
      return s && inCenters(A.admission, s.center_id)
        ? { key: `admission:${s.id}`, what: label(s.name, s.name_no), go: { menu: "admission", screen: "student", params: { student_id: s.id } } } : null;
    }
    case "mock": case "naesin": {
      const id = num(c.a), acc = A[c.kind === "mock" ? "scores_mock" : "scores_naesin"];
      if (id == null || !acc) return null;
      const [x] = await tx`select id::int as id, school_year, round, title, center_id::int as center_id from assess.assessments
                           where id = ${id} and workspace_id = ${ws} and kind = ${c.kind} and status = 'active'`;
      if (!x) return null;
      if (c.kind === "naesin" && !S.naesin.includes(x.center_id)) return null; // 내신 화면 센터(운영·사용 중 + 범위 안)
      if (c.kind === "mock" && x.center_id != null && !inCenters(acc, x.center_id)) return null; // 센터가 적힌 시험이면 그 범위도
      return c.kind === "mock"
        ? { key: `mock:${x.id}`, what: `${x.school_year}학년도 ${x.round}차 모의고사`, go: { menu: "mock", screen: "input", params: { id: x.id } } }
        : { key: `naesin:${x.id}`, what: String(x.title), go: { menu: "naesin", screen: "input", params: { exam_id: x.id } } };
    }
    case "paper": {
      if (!A.analysis || !S.analysis.length) return null;
      const id = num(c.a), key = typeof c.key === "string" && c.key.length <= 200 ? c.key : null;
      if (id == null && !key) return null;
      // 번호가 있으면 번호로, 번호가 없는 옛 기록은 그때 적은 글자(lib/paper_scope.ts keyText 와 같은 모양)로 지금 있는 시험을 찾는다. 못 찾으면 건너뜀
      const [p] = await tx`select p.id::int as id, s.center_id::int as center_id,
          p.school_year || '학년도 ' || s.name || ' ' || p.grade || '학년 ' || p.semester || '학기 ' || p.period || ' ' || p.subject as what
        from exam_analysis.papers p join org.schools s on s.id = p.school_id
        where p.workspace_id = ${ws} and ${id !== null ? tx`p.id = ${id ?? 0}` : tx`p.school_year || '학년도 ' || s.name || ' ' || p.grade || '학년 ' || p.semester || '학기 ' || p.period || ' ' || p.subject = ${key ?? ""}`}
        limit 1`;
      return p && S.analysis.includes(p.center_id) ? { key: `paper:${p.id}`, what: String(p.what), go: { menu: "naesin", screen: "papers" } } : null;
    }
    case "cell": {
      const sid = num(c.a), cid = num(c.b);
      if (sid == null || cid == null || !A.scores_weekly) return null;
      // 시간표에 그 칸(session_cells)이 지금도 있어야 함(검수 낮음-2)
      const [k] = await tx`select s.term_id::int as term_id, s.on_date::text as on_date, k.name from class.session_cells c
        join class.sessions s on s.id = c.session_id join class.classes k on k.id = c.class_id
        join class.terms t on t.id = s.term_id join class.courses co on co.id = t.course_id
        where c.session_id = ${sid} and c.class_id = ${cid} and co.workspace_id = ${ws}`;
      return k ? { key: `cell:${sid}:${cid}`, what: `${k.name} ${k.on_date} 수업`, go: { menu: "class", screen: "input", params: { term_id: k.term_id, session_id: sid, class_id: cid } } } : null;
    }
    case "session": case "term": {
      const id = num(c.a);
      if (id == null || !(A.scores_weekly || A.class)) return null;
      const [t] = c.kind === "term"
        ? await tx`select t.id::int as id, t.name, co.name as course from class.terms t join class.courses co on co.id = t.course_id where t.id = ${id} and co.workspace_id = ${ws}`
        : await tx`select t.id::int as id, t.name, co.name as course from class.sessions s join class.terms t on t.id = s.term_id join class.courses co on co.id = t.course_id
                   where s.id = ${id} and co.workspace_id = ${ws}`;
      // 같은 학기는 영역(수업·실전특강)과 상관없이 한 칸(검수 낮음-2)
      return t ? { key: `term:${t.id}`, what: `${t.course} ${t.name}`, go: { menu: "class", params: { term_id: t.id } } } : null;
    }
  }
}
