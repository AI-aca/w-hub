// 첫 화면(areas/core/home.ts) '이어서 하기': 최근 30일 내가 고친 것 중 서로 다른 대상 max 건(home.ts MAX_RECENT — 12).
// 규칙(검수 K9pR 높음-1·높음-2·중간-1·낮음-2, 문서 docs/홈화면_조회.md 5절):
//   - 올릴 기록은 '대상이 무엇인지 아는 동작'의 허용 목록(ALLOW)만. 동작마다 detail 의 어느 값이 어느 표의 번호인지 적었다. 목록에 없는 동작은 건너뛴다
//     (지우기, 대상 없는 설정 저장, 보기·복사·백업, 존칭·오타 분석 같은 고치지 않은 기록, 번호가 다른 표의 것인 '내신 과목 저장' 등).
//   - 대상마다 지금 다시 확인: 대상이 지금도 있음 · 그 종류의 영역 권한·열림(menuAreas 결과 A) · 센터 범위 · 보여 줄 글자(학생 이름·학교 이름)가 지금 내게 보이는 것.
//     예외 없음(모의고사 포함 — 모의 시험은 센터가 없는 전 센터 공통이라 화면처럼 권한·열림으로 보고, 센터가 적힌 시험이면 센터 범위도 본다).
//   - 권한·센터로 거를 수 있는 것은 SQL 에서 먼저 거른 뒤 자른다(중간-1). 읽는 줄은 변경 기록 250줄씩 4쪽(1,000줄)·칸 기록 30시험.
//     대상 확인은 쪽마다 종류별로 한 번에 해서(검수 V3nP 낮음-2), 볼 수 없는 기록이 많아도 상한 안에서 볼 수 있는 max 건을 채운다.
//   - 옛 기출 기록(번호 없음)은 글자로 찾되 내 기출 센터 안에서만, 같은 글자의 시험이 둘 이상이면 건너뛴다(검수 V3nP 낮음-1).
import type { Tx } from "./db.ts";
import type { AreaAccess } from "./perm.ts";
import { inCenters } from "./perm.ts";
import { actionName } from "./action_names.ts";
import { EV } from "./class_words.ts";
import { paperLogReady } from "./paper_cells.ts";
import { changeLogReady } from "./class_change.ts";
import { ADM_WS_SET, trackOfWs } from "./admission_scope.ts";
import { tagged } from "./same_name.ts";
import { tagsFor } from "./same_tag.ts";

export interface Go { menu: string; screen?: string; params?: Record<string, string | number> }
/** head · sub(항목 117 총괄 061139 A — 더하기만, what 은 그대로): 화면 첫 줄 = head(없으면 what), 둘째 줄 앞 = sub. 기출만 나눔(학교 · 학년 · 과목 / "2026 1학기 중간" — 1707 이어서 하기 칸 360px 에서 두 줄에 들어가게, 총괄 결정 msg_3977030b586d) —
 *  모의고사("2026학년도 1차 모의고사") · 실전특강 칸("가2반 2026-12-12 수업") · 일별 보고는 what 이 첫 줄에 들어가고, 나누면 둘째 줄이 칸 폭을 넘어 꺾임 */
export interface Recent { what: string; head?: string; sub?: string; did: string; at: string; go: Go }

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
  | "term" // class.terms.id
  | "daily_day"; // daily 일별 보고 하루(날짜 글자 YYYY-MM-DD) — 작업공간 하나의 장부라 그 날이 대상
interface Rule { area: string; kind: Kind; key: string; key2?: string }
const R = (area: string, kind: Kind, key: string, names: string[], key2?: string) => names.map((n): [string, Rule] => [`${area}|${n}`, { area, kind, key, key2 }]);

/** 허용 목록: `영역|동작 이름` → 대상. key = detail 의 어느 값이 그 표의 번호인지. (기록을 쓰는 곳: 동작 이름으로 areas/·lib/ 에서 찾을 수 있다) */
export const ALLOW = new Map<string, Rule>([
  ...R("students", "student", "id", ["학생 등록", "학생 변경", "구분 변경", "학생 보관", "학생 복원"]),
  ...R("admission", "adm_track", "track_id", ["합불 고치기", "입시 정보 고치기", "입시 관리 끝냄", "입시 다시 관리", "자소서 첨삭 고치기", "자소서 첨삭 달기",
    "자소서 AI 결과 초기화", "자소서 저장", "자소서 최종 제출", "자소서 최종 제출 반려", "자소서 선생님 잠금", "자소서 선생님 잠금 풀기"]),
  ...R("admission", "adm_student", "student_id", ["생기부 올리기", "생기부 일괄 올리기", "생기부 진단", "외고 생기부 채점 저장", "외고 생기부 AI 채점", "생기부 진단 숨기기", "생기부 진단 다시 보이기",
    "생기부 원본 숨기기", "생기부 원본 다시 보이기", "생기부 원본 완전히 삭제"]),
  ...R("scores_mock", "mock", "id", ["모의 시험 만들기", "모의 시험 설정", "모의 가져오기", "모의 성적 붙여넣기", "모의 응시자 넣기", "모의 응시자 빼기", "모의 칸 되돌리기", "모의 과목 되돌리기"]),
  ...R("scores_naesin", "naesin", "id", ["내신 시험 만들기", "내신 성적 붙여넣기", "내신 되돌리기"]),
  ...R("analysis", "paper", "paper_id", ["문항 분석 저장", "문항 분석 직전 저장본 되돌리기", "문항 분석 시험 만들기"]),
  ...R("scores_weekly", "cell", "session_id", ["성적 붙여넣기"], "class_id"),
  ...R("scores_weekly", "session", "session_id", [`${EV} 만점`]),
  ...R("scores_weekly", "term", "term", ["조치 기록", "리포트 총평 저장", "커트라인 저장", "지망 학교 저장"]),
  ...R("class", "term", "term_id", ["진도 주차 저장", "진도 저장", "업무 일정 저장", "시간표 요약 저장", "휴강 저장", "시간표 상세 저장", "주차 일괄 생성"]),
]);
/** 모의고사·내신 칸 하나하나 고친 기록(assess.attempt_log), 실전특강 성적 칸 기록(class.change_log, 0020)은 동작 이름 없이 대상 번호로: '성적 입력' */
export const CELL_DID = "성적 입력";
/** 실전특강 칸은 그 칸을 넣는 화면 이름(실전특강 › 주간 기록)으로 */
export const WEEK_DID = "주간 기록 입력";
/** 모의고사 attempt_log 가운데 '성적 입력'으로 볼 종류: 점수 칸 저장·붙여넣기·되돌리기·엑셀 올리기 */
const MOCK_CELL_FIELDS = ["score", "paste", "revert", "import"];
/** 일일보고 줄·비용을 넣고 고친 기록(daily.change_log, 0024)은 날짜로 묶어 '일일보고 입력' */
export const DAILY_DID = "일일보고 입력";
/** 문항 입력 칸·줄 자동 저장 기록(exam_analysis.paper_log, 0019)은 시험 번호로 묶어 '문항 입력' */
export const PAPER_CELL_DID = "문항 입력";

/** 정수 번호만(참·거짓·배열·빈 글자·소수·너무 큰 수는 아님 — 검수 낮음-2) */
export const num = (v: unknown): number | null =>
  (typeof v === "number" || (typeof v === "string" && /^\d+$/.test(v))) && Number.isSafeInteger(Number(v)) && Number(v) > 0 ? Number(v) : null;
const uuid = (v: unknown) => (typeof v === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v) ? v.toLowerCase() : null);
const ymd = (v: unknown) => (typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null);
const iso = (v: unknown) => (v instanceof Date ? v.toISOString() : String(v));
// 읽는 양의 상한: 변경 기록은 250줄씩 4쪽(1,000줄)까지, 칸 기록은 30시험. 대상 확인은 쪽마다 종류별로 한 번에(검수 V3nP 낮음-2 —
// 볼 수 없는 기록이 많아도 대상 확인 수 때문에 볼 수 있는 것이 밀려나지 않게). max 건이 확정되면 더 읽지 않는다.
const PAGE = 250, PAGES = 4, READ_CELLS = 30;

export interface Scope {
  A: Record<string, AreaAccess>; // menuAreas 결과(권한 + 열림). 입시는 작업공간 A에서만 들어 있음
  naesin: number[]; analysis: number[]; // 그 영역 화면이 보여 주는 센터(naesinCenters: 지금 운영·사용 중 + 범위 안)
}
/** act = 기록의 동작 이름 그대로(did 는 화면에 보일 이름) · d = 그 기록의 detail — 둘 다 갈 곳을 고르는 데만 */
interface Cand { at: string; did: string; area: string; kind: Kind; a: unknown; b?: unknown; key?: unknown; act?: string; d?: Record<string, unknown> }
/** to = 동작마다 갈 곳이 다른 대상(입시 학생 · 학기 · 모의고사): 줄 이름이 말하는 일을 하는 화면(찾기 시험 아홉째 — '합불 고치기' 줄이 생기부를 열던 것) */
interface Hit { key: string; what: string; head?: string; sub?: string; go: Go; to?: (c: Cand) => Go }

/** 입시 등록 기록 가운데 지원·합격 목록에서 하는 일(나머지 등록 기록은 모두 자소서) */
const APPLY = new Set(["합불 고치기", "입시 정보 고치기", "입시 관리 끝냄", "입시 다시 관리"]);
/** 학기 기록 → 그 일을 하는 실전특강 화면. '진도 저장' · '진도 주차 저장'은 분야(수학 · 과학)로, 회차 · 일정은 그 회차 · 그 달로(termGo) */
const TERM_SCREEN: Record<string, string> = {
  "조치 기록": "care", "리포트 총평 저장": "report", "커트라인 저장": "report", "지망 학교 저장": "dash",
  "업무 일정 저장": "calendar", "시간표 요약 저장": "summary", "휴강 저장": "detail", "시간표 상세 저장": "detail", "주차 일괄 생성": "detail",
};
function termGo(id: number, c: Cand, sci: Set<number>): Go {
  const act = c.act ?? "", d = c.d ?? {};
  const go = (screen: string, more: Record<string, string | number> = {}): Go => ({ menu: "class", screen, params: { term_id: id, ...more } });
  if (act === "진도 저장" || act === "진도 주차 저장") return go(d.category === "과학" || sci.has(num(d.subject_id) ?? 0) ? "science" : "math");
  const screen = TERM_SCREEN[act], day = ymd(d.on_date), ses = num(d.session_id);
  if (screen === "care") return go(screen, { f: "all" }); // 막 조치한 줄은 '처리할 것'에서 빠지므로 전체로
  if (screen === "calendar" && day) return go(screen, { ym: day.slice(0, 7) });
  if (screen === "detail" && ses != null) return go(screen, { id: ses });
  return screen ? go(screen) : { menu: "class", params: { term_id: id } };
}

const keyOf = (c: Cand) => (typeof c.key === "string" && c.key.length > 0 && c.key.length <= 200 ? c.key : null);
/** 후보의 대상 열쇠(같은 대상은 한 번만 확인). 번호가 아니면 null = 건너뜀 */
function pkOf(c: Cand): string | null {
  switch (c.kind) {
    case "student": case "adm_student": { const u = uuid(c.a); return u ? `${c.kind}:${u}` : null; }
    case "daily_day": { const d = ymd(c.a); return d ? `daily_day:${d}` : null; }
    case "cell": { const s = num(c.a), k = num(c.b); return s != null && k != null ? `cell:${s}:${k}` : null; }
    case "paper": { const id = num(c.a), k = keyOf(c); return id != null ? `paper:${id}` : k ? `paperkey:${k}` : null; }
    default: { const id = num(c.a); return id != null ? `${c.kind}:${id}` : null; }
  }
}

export async function recent(tx: Tx, ws: string, email: string, S: Scope, max: number): Promise<Recent[]> {
  const A = S.A;
  const rules = [...ALLOW].filter(([, r]) => A[r.area] && (r.area !== "admission" || ADM_WS_SET.has(ws)));
  const names = [...new Set(rules.map(([k]) => k.split("|")[1]))], areas = [...new Set(rules.map(([, r]) => r.area))];
  const mockOk = !!A.scores_mock, naeOk = !!A.scores_naesin && S.naesin.length > 0;
  // 모의고사는 점수 입력 계열 기록만 '성적 입력'(검수 K5wP 낮음-2). 시험 만들기·설정·응시자 넣기/삭제도 같은 표에 남지만(서버 바탕 4)
  //   그것들은 core.audit_log 줄(모의 시험 만들기 등)로 나온다 — 같은 시각이면 앞에 둔 이 후보가 이겨 이름이 '성적 입력'으로 바뀌지 않게
  const cells = mockOk || naeOk ? await tx`select max(l.at) as at, x.id::int as id, x.kind from assess.attempt_log l join assess.assessments x on x.id = l.assessment_id
    where l.email = ${email} and x.workspace_id = ${ws} and x.status = 'active' and l.at > now() - interval '30 days'
      and ((${mockOk} and x.kind = 'mock' and l.field = any(${MOCK_CELL_FIELDS})) or (${naeOk} and x.kind = 'naesin' and x.center_id = any(${S.naesin}::bigint[])))
    group by x.id, x.kind order by 1 desc limit ${READ_CELLS}` : [];
  const cand: Cand[] = cells.map((c) => ({ at: iso(c.at), did: CELL_DID, area: c.kind === "mock" ? "scores_mock" : "scores_naesin", kind: c.kind === "mock" ? "mock" : "naesin", a: c.id }));
  // 문항 입력 자동 저장(exam_analysis.paper_log, lib/paper_cells.ts)은 칸마다 기록이 남으므로 시험 번호로 묶어 30시험(칸 기록과 같은 방식, (email, at desc) 색인).
  //   core.audit_log 의 '문항 입력' 묶음 한 줄은 허용 목록에 넣지 않는다(같은 시험이 두 번 후보가 되지 않게 — 대상 확인은 아래 resolve 그대로)
  if (A.analysis && S.analysis.length && (await paperLogReady(tx))) { // 0019 전 서버면 건너뜀(첫 화면이 멈추지 않게)
    //   지금 있는 시험·내 기출 센터(S.analysis)로 먼저 거른 뒤 자른다(지운 시험·범위 밖 시험 기록이 30개를 차지해 볼 수 있는 시험이 밀리지 않게 — 검수 Z7mK 낮음-1).
    //   권한·열림·존재는 아래 resolve 에서 한 번 더 본다(그대로). 통째 바뀜(save·restore·import)은 칸 입력이 아니다 — 옛 저장·되돌리기는 변경 기록 줄로 이미 나온다
    const ps = await tx`select max(l.at) as at, l.paper_id::int as id from exam_analysis.paper_log l
      join exam_analysis.papers p on p.id = l.paper_id and p.workspace_id = ${ws} join org.schools s on s.id = p.school_id
      where l.email = ${email} and l.workspace_id = ${ws} and l.at > now() - interval '30 days' and s.center_id = any(${S.analysis}::bigint[])
        and l.kind not in ('save', 'restore', 'import')
      group by l.paper_id order by 1 desc limit ${READ_CELLS}`;
    for (const p of ps) cand.push({ at: iso(p.at), did: PAPER_CELL_DID, area: "analysis", kind: "paper", a: p.id });
  }
  // 실전특강 성적 칸 하나 입력(recordSave)은 core.audit_log 에 남지 않으므로 0020 class.change_log 의 성적 칸 기록을 회차×반으로 묶어 30칸((email, at desc) 색인).
  //   0020 전 서버면 건너뜀. 붙여넣기(paste)는 core.audit_log 의 '성적 붙여넣기'로 이미 나오므로 빼고, 지금 있는 칸(session_cells)만 먼저 걸러
  //   지운 칸 기록이 30건 한도를 먹어 살아 있는 칸을 밀어내지 않게 한다(검수 PR #90 낮음-1). 권한·열림은 아래 resolve 가 같은 규칙으로 본다(같은 칸은 한 번만)
  if (A.scores_weekly && (await changeLogReady(tx))) {
    const cs = await tx`select max(l.at) as at, l.session_id::int as s, l.class_id::int as k from class.change_log l
      join class.session_cells sc on sc.session_id = l.session_id and sc.class_id = l.class_id
      where l.email = ${email} and l.workspace_id = ${ws} and l.target = 'record' and l.kind <> 'paste'
        and l.at > now() - interval '30 days' and l.session_id is not null and l.class_id is not null
      group by l.session_id, l.class_id order by 1 desc limit ${READ_CELLS}`;
    for (const c of cs) cand.push({ at: iso(c.at), did: WEEK_DID, area: "scores_weekly", kind: "cell", a: c.s, b: c.k });
  }
  // 일일보고(작업공간 B): 그날 줄·비용을 넣고 고치고 지우고 되살린 기록(daily.change_log — 옛 자료 옮김 import 는 빼고)을 날짜로 묶어 30날.
  //   마감·기준값·설정은 하루 장부를 고친 것이 아니라 넣지 않는다. 권한·열림은 아래 resolve·pickOut 이 같은 규칙(A.daily)으로 본다
  if (A.daily) {
    const ds = await tx`select max(at) as at, day::text as d from daily.change_log
      where email = ${email} and workspace_id = ${ws} and target in ('entry', 'expense') and kind <> 'import'
        and at > now() - interval '30 days' and day is not null
      group by day order by 1 desc limit ${READ_CELLS}`;
    for (const d of ds) cand.push({ at: iso(d.at), did: DAILY_DID, area: "daily", kind: "daily_day", a: d.d });
  }
  const hit = new Map<string, Hit>(), looked = new Set<string>();
  let out: Recent[] = [], before: { at: string; id: number } | null = null;
  for (let p = 0; p < PAGES; p++) {
    // 허용 동작·열린 영역만 SQL 에서 거른 뒤 한 쪽씩(검수 K9pR 중간-1)
    // 쪽 넘김 기준 시각은 DB 글자(at_raw, 1/1000000초)로 넘겨 DB 안에서 비교한다 — JS 시각(1/1000초)으로 넘기면 250번째 줄과 같은 1/1000초 안의 다음 줄을 건너뜀(검수 M6tK 낮음-1)
    const logs: Record<string, unknown>[] = names.length ? await tx`select id, at, at::text as at_raw, area, action, detail from core.audit_log
      where email = ${email} and workspace_id = ${ws} and at > now() - interval '30 days' and action = any(${names}) and area = any(${areas})
        ${before ? tx`and (at, id) < (${before.at}::text::timestamptz, ${before.id}::bigint)` : tx``}
      order by at desc, id desc limit ${PAGE}` : [];
    for (const l of logs) {
      const r = ALLOW.get(`${l.area}|${l.action}`), d = (l.detail ?? {}) as Record<string, unknown>;
      if (!r || typeof d !== "object" || Array.isArray(d)) continue;
      cand.push({ at: iso(l.at), did: actionName(String(l.action)), area: r.area, kind: r.kind, a: d[r.key], b: r.key2 ? d[r.key2] : undefined, act: String(l.action), d, key: r.kind === "paper" ? d.key : undefined });
    }
    const fresh = cand.filter((c) => { const k = pkOf(c); return k != null && !looked.has(k) && !!looked.add(k); });
    for (const [k, h] of await resolve(tx, ws, S, fresh)) hit.set(k, h);
    out = pickOut(cand, hit, A, max);
    const last = logs.at(-1), end = logs.length < PAGE || !last;
    if (end) break;
    before = { at: String(last.at_raw), id: Number(last.id) };
    const edge = iso(last.at); // 이 시각보다 새 것은 다 읽었음. 그보다 새로운 max 건이 정해졌으면 끝
    if (out.filter((o) => o.at > edge).length >= max) break;
  }
  return out;
}

/** 최근 것부터, 지금 보이는 대상만, 같은 대상은 한 번 */
function pickOut(cand: Cand[], hit: Map<string, Hit>, A: Record<string, AreaAccess>, max: number): Recent[] {
  const out: Recent[] = [], seen = new Set<string>();
  for (const c of [...cand].sort((x, y) => y.at.localeCompare(x.at))) {
    if (out.length >= max) break;
    const k = pkOf(c), h = k ? hit.get(k) : undefined;
    if (!h || !A[c.area] || seen.has(h.key)) continue; // 그 기록 영역의 권한·열림(지금)
    seen.add(h.key);
    out.push({ what: h.what, ...(h.head ? { head: h.head, sub: h.sub } : {}), did: c.did, at: c.at, go: h.to?.(c) ?? h.go });
  }
  return out;
}

/** 후보 대상들을 종류마다 한 번에 지금 다시 확인(질의 수 = 종류 수, 대상 수와 상관없음). 돌려줌: 대상 열쇠 → 지금 보이는 대상. 없거나 범위 밖이면 빠짐 */
async function resolve(tx: Tx, ws: string, S: Scope, cands: Cand[]): Promise<Map<string, Hit>> {
  const A = S.A, hit = new Map<string, Hit>();
  const pick = <T>(kinds: Kind[], f: (c: Cand) => T | null): T[] =>
    [...new Set(cands.filter((c) => kinds.includes(c.kind)).map(f).filter((x): x is T => x != null))];
  // 학생(학생 화면): 이 작업공간 · 학생 센터 범위
  const stu = A.students ? pick(["student"], (c) => uuid(c.a)) : [];
  if (stu.length) {
    const got = await tx`select id::text as id, name, center_id::int as center_id from people.students where id = any(${stu}::uuid[]) and workspace_id = ${ws}`;
    const tags = await tagsFor(tx, got.filter((s) => inCenters(A.students!, s.center_id)), "id");
    for (const s of got)
      if (inCenters(A.students, s.center_id)) hit.set(`student:${s.id}`, { key: `student:${s.id}`, what: tagged(tags, s.id, s.name), go: { menu: "students", params: { id: s.id } } });
  }
  // 입시(lib/admission_scope.ts admStudent 와 같은 조건): 이 작업공간 학생 · 그 작업공간 입시 구분(trackOfWs) 등록 있음 · 입시 센터 범위
  if (A.admission && ADM_WS_SET.has(ws)) {
    const track = trackOfWs(ws);
    const tids = pick(["adm_track"], (c) => num(c.a)), sids = pick(["adm_student"], (c) => uuid(c.a));
    if (tids.length || sids.length) {
      const rows = await tx`select s.id::text as id, s.name, s.center_id::int as center_id, t.id::int as tid, t.school_year::int as school_year,
          (t.status = 'active' and s.status = 'active') as live, coalesce(p.work_manage, true) as manage
        from people.students s left join people.student_tracks t on t.student_id = s.id and t.track = ${track} and t.id = any(${tids}::bigint[])
          left join admission.profiles p on p.track_id = t.id
        where s.workspace_id = ${ws} and exists (select 1 from people.student_tracks x where x.student_id = s.id and x.track = ${track})
          and (s.id = any(${sids}::uuid[]) or t.id is not null)`;
      const tags = await tagsFor(tx, rows.filter((s) => inCenters(A.admission!, s.center_id)), "id");
      for (const s of rows) {
        if (!inCenters(A.admission, s.center_id)) continue;
        const go = (more: Record<string, string | number> = {}): Go => ({ menu: "admission", screen: "student", params: { student_id: s.id, ...more } });
        const h: Hit = { key: `admission:${s.id}`, what: tagged(tags, s.id, s.name), go: go() };
        // 지원·합격 = 그 등록의 학년도 목록에서 그 학생 줄(끝낸 등록 · 보관 학생은 '끝낸 학생도 보기'를 켠 채). 생기부 진단만 하는 등록은 그 목록에 없어 생기부로
        if (s.tid != null) hit.set(`adm_track:${s.tid}`, { ...h, to: (c) => !APPLY.has(c.act ?? "") ? go({ page: "essay", track_id: s.tid })
          : s.manage ? go({ page: "apply", track_id: s.tid, ...(s.school_year ? { year: s.school_year } : {}), ...(s.live ? {} : { done: 1 }) }) : go() });
        if (sids.includes(s.id)) hit.set(`adm_student:${s.id}`, h);
      }
    }
  }
  // 모의·내신 시험: 그 종류(kind)만 · 사용 중. 내신은 내신 화면 센터, 모의는 센터가 적힌 시험이면 그 범위
  for (const k of ["mock", "naesin"] as const) {
    const acc = A[k === "mock" ? "scores_mock" : "scores_naesin"], xs = acc ? pick([k], (c) => num(c.a)) : [];
    if (!xs.length) continue;
    for (const x of await tx`select id::int as id, school_year, round, title, center_id::int as center_id, semester, period, subject from assess.assessments
                             where id = any(${xs}::bigint[]) and workspace_id = ${ws} and kind = ${k} and status = 'active'`) {
      if (k === "naesin" ? !S.naesin.includes(x.center_id) : x.center_id != null && !inCenters(acc, x.center_id)) continue;
      hit.set(`${k}:${x.id}`, k === "mock"
        ? { key: `mock:${x.id}`, what: `${x.school_year}학년도 ${x.round}차 모의고사`, go: { menu: "mock", screen: "input", params: { id: x.id } },
          // 모의고사 설정 화면은 관리만 연다 — 그 밖은 성적 입력 그대로
          to: (c) => ({ menu: "mock", screen: c.act === "모의 시험 설정" && (acc.role === "admin" || acc.role === "owner") ? "settings" : "input", params: { id: x.id } }) }
        : { key: `naesin:${x.id}`, what: String(x.title), // 그 시험을 여는 데 드는 값을 모두(화면 주소는 시험 번호가 아니라 센터 · 학년도 · 과목 · 시험 — 번호만 주면 다른 시험이 열렸다, 찾기 시험 여덟째)
          go: { menu: "naesin", screen: "input", params: { exam_id: x.id, center_id: x.center_id, school_year: x.school_year, subject: x.subject, exam: `${x.semester}-${x.period}` } } });
    }
  }
  // 기출: 번호(paper_id)로, 번호가 없는 옛 기록은 그때 적은 글자(lib/paper_scope.ts keyText 와 같은 모양)로. 찾을 때부터 내 기출 센터 안에서만(검수 V3nP 낮음-1)
  if (A.analysis && S.analysis.length) {
    const pids = pick(["paper"], (c) => num(c.a)), keys = pick(["paper"], (c) => (num(c.a) == null ? keyOf(c) : null));
    if (pids.length || keys.length) {
      const W = () => tx`p.school_year || '학년도 ' || s.name || ' ' || p.grade || '학년 ' || p.semester || '학기 ' || p.period || ' ' || p.subject`;
      const rows = await tx`select p.id::int as id, ${W()} as what, s.name || ' ' || p.grade || '학년 ' || p.subject as head,
          p.school_year || ' ' || p.semester || '학기 ' || p.period as sub,
          p.school_year, p.subject, p.grade, p.semester, p.period, s.id::int as school_id, s.level, s.center_id::int as center_id from exam_analysis.papers p join org.schools s on s.id = p.school_id
        where p.workspace_id = ${ws} and s.center_id = any(${S.analysis}::bigint[]) and (p.id = any(${pids}::bigint[]) or ${W()} = any(${keys}::text[]))`;
      const h = (r: Record<string, unknown>): Hit => ({ key: `paper:${r.id}`, what: String(r.what), head: String(r.head), sub: String(r.sub),
        // 그 시험의 문항 입력(실패한 AI 작업 줄과 같은 갈 곳 — 전에는 시험을 빼고 기출 시험 목록만 열었다)
        go: { menu: "naesin", screen: "qinput", params: { center_id: r.center_id as number, school_year: r.school_year as number, subject: String(r.subject), level: String(r.level), school_id: r.school_id as number, grade: r.grade as number, exam: `${r.semester}-${r.period}` } } });
      for (const r of rows) if (pids.includes(r.id as number)) hit.set(`paper:${r.id}`, h(r));
      // 같은 글자의 시험이 내 범위에 둘 이상이면(센터마다 같은 이름 학교) 어느 것인지 알 수 없으므로 건너뜀
      for (const k of keys) { const m = rows.filter((r) => r.what === k); if (m.length === 1) hit.set(`paperkey:${k}`, h(m[0])); }
    }
  }
  // 실전특강 칸: 시간표에 그 칸(session_cells)이 지금도 있고 이 작업공간 과정
  const pairs = A.scores_weekly ? pick(["cell"], (c) => { const s = num(c.a), k = num(c.b); return s != null && k != null ? `${s}:${k}` : null; }) : [];
  if (pairs.length) {
    const ss = pairs.map((x) => Number(x.split(":")[0])), cs = pairs.map((x) => Number(x.split(":")[1]));
    for (const k of await tx`select c.session_id::int as sid, c.class_id::int as cid, s.term_id::int as term_id, s.on_date::text as on_date, k.name
        from class.session_cells c join unnest(${ss}::bigint[], ${cs}::bigint[]) as u(s, k) on c.session_id = u.s and c.class_id = u.k
        join class.sessions s on s.id = c.session_id join class.classes k on k.id = c.class_id
        join class.terms t on t.id = s.term_id join class.courses co on co.id = t.course_id where co.workspace_id = ${ws}`)
      hit.set(`cell:${k.sid}:${k.cid}`, { key: `cell:${k.sid}:${k.cid}`, what: `${k.name} ${k.on_date} 수업`,
        go: { menu: "class", screen: "input", params: { term_id: k.term_id, session_id: k.sid, class_id: k.cid } } });
  }
  // 학기(회차 → 그 학기): 이 작업공간 과정. 같은 학기는 영역(수업·실전특강)과 상관없이 한 칸
  if (A.scores_weekly || A.class) {
    const tids = pick(["term"], (c) => num(c.a)), sids = pick(["session"], (c) => num(c.a));
    // 진도 저장 기록은 과목 번호만 남으므로 그 과목이 과학인지 본다(진도 화면이 분야마다 다름)
    const subs = pick(["term"], (c) => (c.act === "진도 저장" ? num(c.d?.subject_id) : null));
    const sci = new Set<number>(subs.length ? (await tx`select id::int as id from class.subjects where id = any(${subs}::bigint[]) and category = '과학'`).map((x) => x.id as number) : []);
    const term = (t: Record<string, unknown>): Hit => ({ key: `term:${t.id}`, what: `${t.course} ${t.name}`, go: { menu: "class", params: { term_id: t.id as number } }, to: (c) => termGo(t.id as number, c, sci) });
    if (tids.length) {
      for (const t of await tx`select t.id::int as id, t.name, co.name as course from class.terms t join class.courses co on co.id = t.course_id
                               where t.id = any(${tids}::bigint[]) and co.workspace_id = ${ws}`) hit.set(`term:${t.id}`, term(t));
    }
    if (sids.length) {
      for (const t of await tx`select s.id::int as sid, t.id::int as id, t.name, co.name as course from class.sessions s join class.terms t on t.id = s.term_id
                               join class.courses co on co.id = t.course_id where s.id = any(${sids}::bigint[]) and co.workspace_id = ${ws}`) hit.set(`session:${t.sid}`, term(t));
    }
  }
  // 일일보고 하루: 대상 표가 따로 없다(날짜 = 그 날 일별 보고). 권한·열림(A.daily)만
  if (A.daily) for (const d of pick(["daily_day"], (c) => ymd(c.a)))
    hit.set(`daily_day:${d}`, { key: `daily_day:${d}`, what: `일별 보고 ${d}`, go: { menu: "daily", screen: "day", params: { d } } });
  return hit;
}
