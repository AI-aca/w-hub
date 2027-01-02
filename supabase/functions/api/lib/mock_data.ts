// 모의고사 시험 한 개를 DB 에서 읽어 계산 파일(mock_calc.ts)이 받는 모양으로 바꾼다. 서버 액션(areas/mock)이 쓴다(수업 화면용 학생 성적 읽기 mockScoresOf 포함).
//   표: assess.assessments(시험) · sections(수학 math·과학 sci, rev = 과목별 변경 번호) · items(문항) · cutoffs(커트라인 줄)
//       attempts(응시 줄: 명부 학생 = student_id, 보존용 기록 = student_id 없이 taker_name) · item_scores(값 있는 칸만 행)
import { gradeOnDay } from "./mock_grade.ts";
import type { Tx } from "./db.ts";
import type { MockExam, Num } from "./mock_calc.ts";
import { sameNamesOf } from "./same_name.ts";
import { fail, numIn } from "./util.ts";

export const SUBJ = ["math", "sci"] as const;
export type Subj = typeof SUBJ[number];
export const SUBJ_KO: Record<Subj, string> = { math: "수학", sci: "과학" };
export const DEF_AREAS: Record<Subj, string[]> = { math: ["기하", "조합", "대수"], sci: ["물리", "화학", "생명과학", "지구과학"] };
/** 새 시험 기본 커트라인 줄(원본 DEF_CUTS L327) */
export const DEF_CUTS = ["서울, 경기, KSA", "인천, 대구, 대전", "광주, 세종"];
/** 새 시험·가져오기에서 제목을 비웠을 때의 제목: 그 작업공간 이름(서버 DB) + ' 전국 모의고사'. 기관 이름을 코드에 적지 않는다 */
export async function defaultTitle(tx: Tx, ws: string): Promise<string> {
  const [w] = await tx`select name from core.workspaces where id = ${ws}`;
  const name = String(w?.name ?? "").trim();
  return name ? `${name} 전국 모의고사` : "전국 모의고사";
}
export const MOCK_GRADES = ["초6", "중1", "중2", "중3"];
/** 이 시험에 새로 넣을 명부 학생의 학년(학생 번호 → 학년). 모르는 학생은 빠진다(빈칸). [+ 학생 넣기]와 엑셀 가져오기가 같이 쓴다 */
export async function takerGrades(tx: Tx, examId: number, ids: string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  for (const r of await tx`select s.id::text as sid, s.entry_year::int as entry, x.date::text as day from assess.assessments x join people.students s on s.workspace_id = x.workspace_id
                           where x.id = ${examId} and s.id::text = any(${ids})`) { const g = gradeOnDay(r.entry as number | null, r.day as string | null); if (g) out.set(String(r.sid), g); }
  return out;
}
/** 시행일을 넣거나 고쳐 저장한 뒤: 이 시험에서 학년이 빈칸인 명부 학생 줄만 시행일의 학교 학년으로 채운다(원장님 결정 12-30). 값이 있는 줄은 여기서 그대로 두고, 저절로 채워졌던 줄을 새 시행일에 맞추는 것은 lib/mock_regrade.ts(물어 본 뒤). 채운 줄마다 바뀐 내역 '학년' 한 줄. 돌려줌: 채운 줄 수
 *  과목 변경 번호(rev)는 부른 쪽이 올린다. 시험 줄을 잠근 뒤에 부른다 */
export async function fillBlankGrades(tx: Tx, examId: number, by: string): Promise<number> {
  const blank = await tx`select id::int as id, student_id::text as sid from assess.attempts where assessment_id = ${examId} and student_id is not null and coalesce(grade_at, '') = '' order by id for update`;
  const grades = await takerGrades(tx, examId, blank.map((r) => String(r.sid)));
  const fill = blank.filter((r) => grades.has(String(r.sid)));
  if (!fill.length) return 0;
  const ids = fill.map((r) => r.id as number), gs = fill.map((r) => grades.get(String(r.sid))!);
  await tx`update assess.attempts a set grade_at = x.g, ver = a.ver + 1, updated_at = now(), updated_by = ${by} from unnest(${ids}::bigint[], ${gs}::text[]) as x(id, g) where a.id = x.id`;
  await tx`insert into assess.attempt_log (assessment_id, attempt_id, field, action, after, email)
           select ${examId}, x.id, 'grade', 'auto', to_jsonb(x.g), ${by} from unnest(${ids}::bigint[], ${gs}::text[]) with ordinality as x(id, g, ord) order by x.ord`;
  return fill.length;
}

export interface Exam {
  id: number; workspace_id: string; school_year: number; round: number; title: string; date: string | null;
  config: { conv?: { math?: string; sci?: string }; memo?: string; areas?: Partial<Record<Subj, string[]>> };
  in_mock_total: boolean; status: string; ver: number; updated_at: string; updated_by: string;
}
export interface Item { id: number; no: string; area: string; max: number }
export interface Cutoff { id: number; name: string; math: Num; sci: Num; total: Num }
export interface Taker {
  id: number; student_id: string | null; taker_name: string; name: string; name_no: number;
  /** 명부의 학교(보존용 기록은 빈 글) */ school: string; center_id: number | null; center: string; center_kind: string; grade: string; ver: number; keep: boolean;
}
export interface Sheet {
  sec: Record<Subj, { id: number; rev: number }>;
  items: Record<Subj, Item[]>;
  cutoffs: Cutoff[];
  takers: Taker[];
  /** 응시 줄 id → 과목 → 문항 순서대로 점수 */
  scores: Map<number, Record<Subj, Num[]>>;
}

/** 이 작업공간의 모의 시험(지운 것 제외). 없으면 404.
 *  lock = 쓰기 액션: 시험 줄을 먼저 잠근다(for no key update). 모든 쓰기의 잠금 순서를 '시험 → 응시 줄 → 점수 → 과목 변경 번호' 하나로 맞춰,
 *  시험 설정 저장(문항 삭제)과 두 과목 붙여넣기가 겹쳐도 서로 기다리다 막히지(교착) 않고 차례로 처리된다. 읽기(mockGet 등)는 잠그지 않는다. */
export async function examOf(tx: Tx, ws: string, id: unknown, lock = false): Promise<Exam> {
  // 정수(숫자 또는 숫자만 있는 글자)만: 참·거짓·배열은 1번 시험으로, 1e20 은 DB 범위 밖(500)으로 새지 않게 400(검수 K5wP 중간-1)
  if (id == null || id === "") fail("시험을 고르세요.");
  const n = numIn(id, "시험 번호");
  const [e] = lock
    ? await tx`select id::int as id, workspace_id, school_year, round, title, date::text as date, config, in_mock_total,
                      status, ver, updated_at, updated_by
               from assess.assessments where id = ${n} and workspace_id = ${ws} and kind = 'mock' and status = 'active' for no key update`
    : await tx`select id::int as id, workspace_id, school_year, round, title, date::text as date, config, in_mock_total,
                      status, ver, updated_at, updated_by
               from assess.assessments where id = ${n} and workspace_id = ${ws} and kind = 'mock' and status = 'active'`;
  if (!e) fail("없는 시험입니다.", 404, "not_found");
  return e as unknown as Exam;
}

/** 옛 실전특강 연결 칸(assessments.class_session_id, 문서 61 3절)에 값이 남아 있으면 비운다. 이 칸은 코드가 더 이상 쓰지 않으며, DB 정리로 칸을 지운 뒤에도
 *  오류 없이 지나가도록 칸 이름을 SQL 에 직접 쓰지 않고 줄 전체(to_jsonb)에서 읽는다. 값이 있을 때(= 칸이 아직 있을 때)만 비우는 update 를 보낸다.
 *  비우지 않고 두면 0013 트리거가 그 회차의 실전특강 평가 점수 입력을 막으므로, 설정 저장·삭제 때 부른다(in_mock_total 을 바꾸기 전에). */
export async function clearOldLink(tx: Tx, id: number): Promise<void> {
  const [r] = await tx`select to_jsonb(a) -> 'class_session_id' as v from assess.assessments a where a.id = ${id}`;
  if (r && r.v != null) await tx`update assess.assessments set class_session_id = null where id = ${id}`;
}

export const areasOf = (e: Pick<Exam, "config">, s: Subj): string[] => {
  const a = e.config?.areas?.[s];
  return Array.isArray(a) && a.length ? a.map(String) : DEF_AREAS[s];
};
export const convOf = (e: Pick<Exam, "config">) => ({ math: String(e.config?.conv?.math ?? "1.2"), sci: String(e.config?.conv?.sci ?? "2/3") });

/** only = 이 응시 줄만 읽기(바뀐 줄만 받기 mockChanged). 빼면 시험 전체(계산·화면 시험 한 장) — 빼면 전과 같은 결과 */
export async function loadSheet(tx: Tx, examId: number, only?: number[]): Promise<Sheet> {
  return (await readSheets(tx, [examId], only)).get(examId)!;
}

/** 이 시험 응시자의 학생 명부 판 번호를 모두 더한 수: 이름 · 학교처럼 명부에서 고친 것은 시험의 변경 번호가 오르지 않아, 5초 확인이 이것으로 안다(명부를 고칠 때마다 그 학생의 ver 가 오름) */
export async function stuSum(tx: Tx, exams: number | number[]): Promise<number> {
  const [r] = await tx`select coalesce(sum(s.ver), 0)::float as n from assess.attempts a join people.students s on s.id = a.student_id where a.assessment_id = any(${[exams].flat()}::bigint[])`;
  return Number(r.n);
}

/** 여러 시험을 한 번에: 질의 5번(시험 수와 상관없이). 시험마다 loadSheet(tx, id) 와 같은 값.
 *  실전특강 평가 · 첫 화면 · 리포트는 학기 회차(모의고사 10회 안팎)마다 시험을 읽는다 — 시험마다 5번이면 질의가 회차 × 5 로 늘어,
 *  서버와 DB 사이 한 번 왕복 시간 × 질의 수만큼 느려진다(class_golden 자료에서 alertsTerm 질의 86번 → 32번). */
export async function loadSheets(tx: Tx, examIds: number[]): Promise<Map<number, Sheet>> {
  return await readSheets(tx, [...new Set(examIds)]);
}

async function readSheets(tx: Tx, ids: number[], only?: number[]): Promise<Map<number, Sheet>> {
  const out = new Map<number, Sheet>();
  if (!ids.length) return out;
  const all = only === undefined, pick = only ?? [];
  const secs = await tx`select assessment_id::int as aid, id::int as id, key, rev from assess.sections where assessment_id = any(${ids}::bigint[])`;
  const items = await tx`select i.assessment_id::int as aid, i.id::int as id, i.no, i.area, i.max::float as max, s.key from assess.items i join assess.sections s on s.id = i.section_id
                          where i.assessment_id = any(${ids}::bigint[]) order by i.sort, i.id`;
  const cuts = await tx`select assessment_id::int as aid, id::int as id, name, math::float as math, sci::float as sci, total::float as total
                         from assess.cutoffs where assessment_id = any(${ids}::bigint[]) order by sort, id`;
  const takers = await tx`
    select a.assessment_id::int as aid, a.id::int as id, a.student_id::text as student_id, a.taker_name, coalesce(s.name, '') as s_name, coalesce(s.name_no, 0) as name_no, coalesce(s.school_name, '') as school,
           a.center_id::int as center_id, coalesce(c.name, '') as center, coalesce(c.kind, '') as center_kind, coalesce(a.grade_at, '') as grade, a.ver
    from assess.attempts a left join people.students s on s.id = a.student_id left join org.centers c on c.id = a.center_id
    where a.assessment_id = any(${ids}::bigint[]) and (${all} or a.id = any(${pick}::bigint[])) order by a.id`;
  // 점수는 위에서 읽은 응시 줄마다 색인(attempt_id)으로 찾는다. offset 0 = 응시 줄마다 따로 찾게 붙잡아 둠 —
  //   풀어 주면 점수 표 전체를 훑는 계획이 골라져, 다른 해 · 진단 점수가 쌓일수록 이 시험을 여는 시간이 늘었다(점수 60만 칸에서 0.16초)
  const scores = await tx`select t.id::int as a, sc.item_id::int as i, sc.score::float as v from unnest(${takers.map((t) => t.id as number)}::bigint[]) as t(id)
                           cross join lateral (select x.item_id, x.score from assess.item_scores x where x.attempt_id = t.id and x.score is not null offset 0) sc`;
  for (const id of ids) {
    const sec = {} as Sheet["sec"];
    for (const s of SUBJ) {
      const f = secs.find((x) => x.aid === id && x.key === s);
      sec[s] = f ? { id: f.id as number, rev: f.rev as number } : { id: 0, rev: 0 };
    }
    const its = { math: [], sci: [] } as Sheet["items"];
    for (const it of items) if (it.aid === id) its[it.key as Subj]?.push({ id: it.id as number, no: it.no as string, area: it.area as string, max: it.max as number });
    const cutoffs = cuts.filter((c) => c.aid === id).map((c) => ({ id: c.id, name: c.name, math: c.math, sci: c.sci, total: c.total })) as unknown as Cutoff[];
    const tk: Taker[] = takers.filter((r) => r.aid === id).map((r) => ({
      id: r.id as number, student_id: r.student_id as string | null, taker_name: r.taker_name as string,
      name: (r.student_id ? r.s_name : r.taker_name) as string, name_no: r.name_no as number, school: r.school as string,
      center_id: r.center_id as number | null, center: r.center as string, center_kind: r.center_kind as string,
      grade: r.grade as string, ver: r.ver as number, keep: !r.student_id,
    }));
    out.set(id, { sec, items: its, cutoffs, takers: tk, scores: new Map() });
  }
  // 문항 · 응시 줄 번호는 시험마다 겹치지 않으므로(표의 id) 한 판으로 놓는다
  const pos = new Map<number, [Subj, number]>(), rowOf = new Map<number, Record<Subj, Num[]>>();
  for (const sh of out.values()) {
    for (const s of SUBJ) sh.items[s].forEach((it, i) => pos.set(it.id, [s, i]));
    for (const t of sh.takers) { const row = { math: sh.items.math.map(() => null), sci: sh.items.sci.map(() => null) }; sh.scores.set(t.id, row); rowOf.set(t.id, row); }
  }
  for (const r of scores) {
    const p = pos.get(r.i as number), row = rowOf.get(r.a as number);
    if (p && row) row[p[0]][p[1]] = r.v as number;
  }
  return out;
}

/** 계산 파일 입력. 이름 칸에는 응시 줄 번호(#id)를 넣는다 — 원본은 이름 빈 줄을 빼므로, 보존용 기록 이름을 가린 화면에서도 빠지지 않게. */
export function toCalc(e: Pick<Exam, "config">, sh: Sheet): MockExam {
  return {
    config: {
      math: { areas: areasOf(e, "math"), items: sh.items.math.map((x) => ({ no: x.no, area: x.area, max: x.max })) },
      sci: { areas: areasOf(e, "sci"), items: sh.items.sci.map((x) => ({ no: x.no, area: x.area, max: x.max })) },
      conv: convOf(e),
      cutoffs: sh.cutoffs.map((c) => ({ name: c.name, math: c.math, sci: c.sci })),
    },
    students: sh.takers.map((t) => ({ name: `#${t.id}`, center: t.center, grade: t.grade, m: sh.scores.get(t.id)!.math, s: sh.scores.get(t.id)!.sci })),
  };
}

/** 과목 변경 번호를 올린다(점수·문항이 바뀔 때). 다른 사람 화면이 5초마다 이것으로 새 입력을 알아챈다. */
export async function bump(tx: Tx, examId: number, s: Subj, by: string): Promise<void> {
  await tx`update assess.sections set rev = rev + 1 where assessment_id = ${examId} and key = ${s}`;
  await tx`update assess.assessments set updated_at = now(), updated_by = ${by} where id = ${examId}`;
}

/** 화면에 보내는 시험 한 장. 보존용 기록의 옛 이름(개인정보)은 입력·관리 권한에게만(seeKeep), 열람에게는 빈칸. */
export async function sheetOut(tx: Tx, e: Exam, seeKeep: boolean) {
  return (await sheetsOut(tx, [e], seeKeep))[0];
}

/** 여러 시험을 한 번에(성적 추이): 시험마다 sheetOut 과 같은 값 · 받은 차례 그대로. 질의 수는 시험 수와 상관없다(loadSheets) */
/** 이 시험 응시자(명부 학생)의 같은 이름 구별 글(학생 번호 → 글, lib/same_name.ts). more = 지금 응시 줄은 없지만 함께 보이는 학생(바뀐 내역의 삭제한 응시자 등) */
export async function examTags(tx: Tx, examId: number, more: (string | null)[] = []): Promise<Record<string, string>> {
  const ids = (await tx`select student_id::text as id from assess.attempts where assessment_id = ${examId} and student_id is not null`).map((r) => r.id as string);
  return await sameNamesOf(tx, [...new Set([...ids, ...more.filter((x): x is string => !!x)])]);
}

export async function sheetsOut(tx: Tx, es: Exam[], seeKeep: boolean) {
  if (!es.length) return [];
  const sheets = await loadSheets(tx, es.map((e) => e.id));
  const who = new Map((await tx`select email, coalesce(name, '') as name from core.users where email = any(${[...new Set(es.map((e) => e.updated_by))]})`)
    .map((u) => [u.email as string, u.name as string])); // 고친 사람 이름(남은 화면 일)
  const tags = await sameNamesOf(tx, [...new Set([...sheets.values()].flatMap((s) => s.takers.flatMap((t) => (t.student_id ? [t.student_id] : []))))]);
  return es.map((e) => outOf(e, sheets.get(e.id)!, who.get(e.updated_by) ?? "", seeKeep, tags));
}

function outOf(e: Exam, sh: Sheet, by: string, seeKeep: boolean, tags: Record<string, string>) {
  return {
    ok: true,
    exam: {
      id: e.id, school_year: e.school_year, round: e.round, title: e.title, date: e.date ?? "", conv: convOf(e), memo: String(e.config?.memo ?? ""),
      areas: { math: areasOf(e, "math"), sci: areasOf(e, "sci") }, in_mock_total: e.in_mock_total, ver: e.ver, revs: { math: sh.sec.math.rev, sci: sh.sec.sci.rev }, updated_at: e.updated_at, updated_by: e.updated_by, updated_by_name: by,
    },
    items: sh.items,
    cutoffs: sh.cutoffs,
    takers: sh.takers.map((t) => ({
      ...t, name: t.keep && !seeKeep ? "" : t.name, taker_name: seeKeep ? t.taker_name : "", tag: tags[t.student_id ?? ""] ?? "",
      m: sh.scores.get(t.id)!.math, s: sh.scores.get(t.id)!.sci,
    })),
  };
}
