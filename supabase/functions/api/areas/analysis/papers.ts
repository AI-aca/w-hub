// 분석 › 문항(영역 analysis) — 시험 목록·열기·저장 표시·저장·직전 저장본 되돌리기·삭제. 5-D.
// 원본 naesin 서버 examList(S-17)·schoolSummary(S-08)·examGet(S-18)·examStamp(S-20)·examSave(S-19)·examRestore(S-21)·examDelete(S-22).
// 권한(Q-03): 보기 = 열람, 저장·되돌리기 = 입력, 시험 삭제 = 관리(Q-13). 센터 범위는 학교의 센터로(lib/paper_scope.ts).
// 저장 표시 = papers.ver(원본은 수정 시각). 화면이 연 시점의 ver(base, 새 시험이면 0)와 다르면 덮어쓰지 않고 conflict 를 돌려준다(force = 덮어쓰기).
// 시험을 지우고 새로 만들면 ver 가 다시 1 부터라, 화면이 연 시험 번호(base_id, 새 시험 0)도 같이 본다(검수 J6n9 중간 5). base_id 를 안 보내는 옛 화면은 ver 만 본다.
// 직전 저장본은 내용이 실제로 바뀐 저장·되돌리기·삭제 때만, 시험 열쇠당 1개(원본 §3-1).
import { log } from "../../lib/audit.ts";
import { defineAction } from "../../lib/registry.ts";
import { fail } from "../../lib/util.ts";
import { naesinCenter, subjectIn, yearIn } from "../../lib/naesin_scope.ts";
import { foldNote, PAPER_LIMIT, publicContent, type Question } from "../../lib/paper_calc.ts";
import { band, type Band, BANDS, isValid, type ScoreRow, stat } from "../../lib/naesin_calc.ts";
import {
  askMemo, backupInfo, backupOf, baseIn, type BackupData, keepMemo, keyText, lockKey, moved, type PaperKey, paperKey, paperOf, type PaperRow, putBackup, questionsIn, questionsOf, sameQs, textIn,
} from "../../lib/paper_scope.ts";
import type { Tx } from "../../lib/db.ts";
import { logWhole, type WholeKind, wholeSum } from "../../lib/paper_cells.ts";
import { carryNotes } from "../../lib/paper_notes.ts";

const AREA = "analysis";

/** 한 센터·학년도의 기출 시험 목록. subject 를 주면 그 과목만(화면 anaList), null 이면 모든 과목(첫 화면 areas/core/home.ts 의 건수). */
export async function paperList(tx: Tx, ws: string, cid: number, year: number, subject: string | null) {
  return await tx`
    select p.id::int as id, p.school_id::int as school_id, s.name as school, s.level, p.grade, p.semester, p.period, p.author, p.ver,
           length(p.comment) > 0 as has_comment, p.updated_at, coalesce(nullif(u.name, ''), p.legacy_by, '') as by_name,
           (select count(*)::int from exam_analysis.paper_questions q where q.paper_id = p.id) as n
    from exam_analysis.papers p join org.schools s on s.id = p.school_id left join core.users u on u.email = p.updated_by
    where p.workspace_id = ${ws} and s.center_id = ${cid} and p.school_year = ${year} and (${subject === null} or p.subject = ${subject ?? ""})
    order by s.level, s.sort, s.name, p.grade, p.semester, p.period desc`;
}

const stampOf = async (tx: Tx, p: PaperRow | null) =>
  p ? { exists: true, id: p.id, ver: p.ver, at: p.updated_at, by: p.by_name, n: (await questionsOf(tx, p.id)).length } : { exists: false, id: 0, ver: 0, at: null, by: "", n: 0 };
const dataOf = async (tx: Tx, p: PaperRow): Promise<BackupData> =>
  ({ author: p.author, comment: p.comment, memo: p.memo, questions: await questionsOf(tx, p.id), saved_at: p.updated_at, saved_by: p.by_name });

async function writeQs(tx: Tx, id: number, qs: Question[]) {
  // 범주(0037 category — AI 확정이 쓰는 칸, 수동 입력 칸이 아님)는 통째로 다시 쓸 때 번호·내용이 같은 줄에 이어 둔다(총괄 결정 6).
  //   일부러: 손으로 다시 저장(anaSave)해도 범주가 지워지지 않게 하려는 것. AI 확정은 이 뒤에 초안 범주로 덮어쓰되, AI 가 모름(빈 값)이라 한 줄은 덮지 않아 옛 범주가 남는다(검수 Rv286 2차 8)
  const kept = await tx`select no, content, category, note from exam_analysis.paper_questions where paper_id = ${id} and (category <> '' or note <> '')`; // note = 옛 비고 원본(0054 를 되돌릴 때 씀, 화면에는 나가지 않음)
  const cat = new Map(kept.map((r) => [`${r.no}\u0000${r.content}`, r]));
  await tx`delete from exam_analysis.paper_questions where paper_id = ${id}`;
  if (!qs.length) return;
  const rows = qs.map((q, i) => ({ paper_id: id, seq: i + 1, ...q, note: cat.get(`${q.no}\u0000${q.content}`)?.note ?? q.note, category: cat.get(`${q.no}\u0000${q.content}`)?.category ?? "" }));
  await tx`insert into exam_analysis.paper_questions ${tx(rows, "paper_id", "seq", "no", "form", "source", "qtype", "unit", "difficulty", "variant", "content", "note", "category")}`;
  await carryNotes(tx, id, kept.map((r) => r.note as string).filter(Boolean));
}

/** 내용 쓰기(새 시험이면 만들고). 돌려줌 = 새 ver.
 *  시험 내용을 통째로 바꾸는 길(why: 옛 저장·직전 저장본 되돌리기·일괄 가져오기)은 모두 여기를 거치고, 바뀐 내역에 '통째 바뀜'을 남긴다
 *  (lib/paper_cells.ts logWhole — 그 앞의 칸·줄 기록을 되돌려 지운 줄이 새 내용 위에 되살아나지 않게, 검수 Z7mK 중간-1) */
export async function writePaper(tx: Tx, ws: string, k: PaperKey, p: PaperRow | null, c: { author: string; comment: string; memo: string; questions: Question[] }, by: string, why: WholeKind, legacyBy = ""): Promise<number> {
  const after = wholeSum(c.questions.length, c.comment, c.author);
  if (p) {
    const [{ n }] = await tx`select count(*)::int as n from exam_analysis.paper_questions where paper_id = ${p.id}`;
    const [r] = await tx`update exam_analysis.papers set author = ${c.author}, comment = ${c.comment}, memo = ${c.memo}, legacy_by = ${legacyBy},
                         ver = ver + 1, updated_at = now(), updated_by = ${by} where id = ${p.id} returning ver`;
    await writeQs(tx, p.id, c.questions);
    await logWhole(tx, ws, by, p.id, why, wholeSum(n as number, p.comment, p.author), after);
    return r.ver as number;
  }
  const [n] = await tx`insert into exam_analysis.papers (workspace_id, school_id, school_year, subject, grade, semester, period, author, comment, memo, legacy_by, created_by, updated_by)
                       values (${ws}, ${k.school_id}, ${k.year}, ${k.subject}, ${k.grade}, ${k.semester}, ${k.period}, ${c.author}, ${c.comment}, ${c.memo}, ${legacyBy}, ${by}, ${by})
                       returning id::int as id, ver`;
  await writeQs(tx, n.id, c.questions);
  await logWhole(tx, ws, by, n.id, why, null, after);
  return n.ver as number;
}

const sameContent = (a: BackupData, c: { author: string; comment: string; memo: string; questions: Question[] }) =>
  a.author === c.author && a.comment === c.comment && a.memo === c.memo && sameQs(a.questions, c.questions);

export default [
  defineAction({
    // 시험 목록(원본 examList S-17 + schoolSummary S-08): 센터·학년도·과목의 모든 시험 — 문항 수·총평 유무·작성자·마지막 저장.
    //   사이드바 학교 옆 숫자·시험 4칸·시험 목록 탭이 이 하나로 그린다(범위 고르기는 화면).
    name: "anaList", who: { area: AREA, need: "viewer" },
    run: async ({ tx, ws, body: b, access }) => {
      const cid = await naesinCenter(tx, ws, access!, b.center_id);
      const subj = await subjectIn(tx, cid, b.subject);
      return { ok: true, papers: await paperList(tx, ws, cid, yearIn(b.school_year), subj.name) };
    },
  }),

  defineAction({
    // 시험 하나 열기(원본 examGet S-18): 시험(없으면 null)·문항·직전 저장본 정보·저장 표시(ver).
    //   문항 리포트(화면 · 인쇄 · 저장 그림)만 부른다 — 고치는 화면은 anaSheet. 그래서 내부 메모('[메모]' 줄부터)는 세부 내용과 총평에서 모두 뺀다(새로 고치지 않은 옛 화면에서도 나가지 않게)
    name: "anaGet", who: { area: AREA, need: "viewer" },
    run: async ({ tx, ws, body: b, access }) => {
      const k = await paperKey(tx, ws, access!, b);
      const p = await paperOf(tx, ws, k);
      return { ok: true, layout: k.layout, level: k.level, paper: p && { ...p, comment: publicContent(p.comment) }, questions: p ? (await questionsOf(tx, p.id)).map((q) => ({ ...q, content: publicContent(q.content) })) : [], backup: backupInfo(await backupOf(tx, ws, k)), ver: p?.ver ?? 0 };
    },
  }),

  defineAction({
    // 저장 표시만(원본 examStamp S-20): 저장 직전·30초마다 화면이 확인
    name: "anaStamp", who: { area: AREA, need: "viewer" },
    run: async ({ tx, ws, body: b, access }) => {
      const k = await paperKey(tx, ws, access!, b);
      return { ok: true, ...(await stampOf(tx, await paperOf(tx, ws, k))) };
    },
  }),

  defineAction({
    // 저장(원본 examSave S-19): 충돌 확인 → 내용이 바뀌었으면 직전 저장본 보관 → 문항 통째로 바꿈. 저장자 = 계정(D-02), 작성자 칸은 글자로만.
    name: "anaSave", who: { area: AREA, need: "editor" },
    run: async ({ tx, ws, me, body: b, access }) => {
      const k = await paperKey(tx, ws, access!, b);
      const c = {
        author: textIn(b.author, PAPER_LIMIT.author, "작성자"), comment: textIn(b.comment, PAPER_LIMIT.comment, "총평"),
        memo: textIn(b.memo, PAPER_LIMIT.memo, "비고"), questions: questionsIn(b.questions, k.year, k.grade),
      };
      const base = baseIn(b.base), baseId = baseIn(b.base_id);
      await lockKey(tx, k);
      const p = await paperOf(tx, ws, k, true);
      if (b.force !== true && moved(p, base, baseId)) return { ok: true, conflict: true, ...(await stampOf(tx, p)) };
      if (!p) await subjectIn(tx, k.center_id, k.subject, true); // 새 시험은 사용 중 과목만
      const old = p ? await dataOf(tx, p) : null;
      if (old) { const m = keepMemo(old.questions, c.questions); askMemo(m.lost, b.memo_ok); c.questions = m.questions; }
      if (old && sameContent(old, c)) return { ok: true, n: c.questions.length, id: p!.id, ver: p!.ver, unchanged: true };
      if (old) await putBackup(tx, ws, k, old, me.email);
      const ver = await writePaper(tx, ws, k, p, c, me.email, "save");
      const id = p?.id ?? (await paperOf(tx, ws, k))!.id; // 화면이 다음 저장에 base_id 로 보낼 시험 번호
      // paper_id: 첫 화면 '이어서 하기'가 그 시험이 지금도 있고 내 범위인지 찾는 번호(lib/home_recent.ts). 화면 응답은 그대로
      await log(tx, me.email, "문항 분석 저장", { key: keyText(k), n: c.questions.length, force: b.force === true, paper_id: id }, ws, AREA);
      return { ok: true, n: c.questions.length, id, ver };
    },
  }),

  defineAction({
    // 직전 저장본으로 되돌리기(원본 examRestore S-21): 저장본 ↔ 지금 내용 맞바꿈(다시 누르면 원래대로). 지운 시험이면 다시 만들고 저장본은 비움.
    name: "anaRestore", who: { area: AREA, need: "editor" },
    run: async ({ tx, ws, me, body: b, access }) => {
      const k = await paperKey(tx, ws, access!, b);
      const base = baseIn(b.base), baseId = baseIn(b.base_id);
      await lockKey(tx, k);
      const p = await paperOf(tx, ws, k, true);
      if (moved(p, base, baseId)) return { ok: true, conflict: true, ...(await stampOf(tx, p)) };
      const bk = await backupOf(tx, ws, k);
      if (!bk) fail("이전 버전이 없습니다.", 404, "not_found");
      const d = bk!.data;
      const c = { author: String(d.author ?? ""), comment: String(d.comment ?? ""), memo: String(d.memo ?? ""), questions: ((d.questions || []) as Question[]).map(foldNote) }; // 0054 전 저장본의 비고는 세부 내용으로
      if (p) await putBackup(tx, ws, k, await dataOf(tx, p), me.email);
      else await tx`delete from exam_analysis.paper_backups where id = ${bk!.id}`;
      const ver = await writePaper(tx, ws, k, p, c, me.email, "restore");
      const pid = p?.id ?? (await paperOf(tx, ws, k))?.id ?? null; // 첫 화면 '이어서 하기'용 번호(응답은 그대로)
      await log(tx, me.email, "문항 분석 직전 저장본 되돌리기", { key: keyText(k), n: c.questions.length, paper_id: pid }, ws, AREA);
      return { ok: true, n: c.questions.length, ver };
    },
  }),

  defineAction({
    // 성적 ↔ 문항 연결(X-11): 같은 센터·학년도·과목·학기·시험의 내신 성적 중 이 학교·학년 줄의 요약(이름 없이 숫자만). 연결 칸은 만들지 않고 열쇠로 계산.
    //   점수 범위는 내신 결과 통계와 같은 계산(naesin_calc.stat·band, 상태 '정상'만). 성적이 없으면 linked = false(화면은 칸을 그리지 않음).
    name: "anaScores", who: { area: AREA, need: "viewer" },
    run: async ({ tx, ws, body: b, access }) => {
      const k = await paperKey(tx, ws, access!, b);
      const rows = await tx`select a.score::float8 as score, a.status from assess.assessments x
        join assess.attempts a on a.assessment_id = x.id and a.kind = 'naesin' and a.deleted_at is null
        where x.workspace_id = ${ws} and x.kind = 'naesin' and x.status = 'active' and x.center_id = ${k.center_id} and x.subject = ${k.subject}
          and x.school_year = ${k.year} and x.semester = ${k.semester} and x.period = ${k.period}
          and a.school_id = ${k.school_id} and a.grade_at = ${`${k.level}${k.grade}`}` as unknown as ScoreRow[];
      const bands = BANDS.map((x) => [x, rows.filter((r) => isValid(r) && band(r.score) === x).length] as [Band, number]);
      return { ok: true, linked: rows.length > 0, stat: stat(rows), bands };
    },
  }),

  defineAction({
    // 시험 삭제(원본 examDelete S-22, 관리만 Q-13): 지우기 직전 내용을 직전 저장본으로 보관(되돌리기로 살림) → 시험·문항 삭제. 감사 기록(D-08).
    name: "anaDelete", who: { area: AREA, need: "admin" },
    run: async ({ tx, ws, me, body: b, access }) => {
      const k = await paperKey(tx, ws, access!, b);
      const base = baseIn(b.base), baseId = baseIn(b.base_id);
      await lockKey(tx, k);
      const p = await paperOf(tx, ws, k, true);
      if (!p) fail("없는 시험입니다.", 404, "not_found");
      if (moved(p, base, baseId)) return { ok: true, conflict: true, ...(await stampOf(tx, p)) };
      const d = await dataOf(tx, p!);
      await putBackup(tx, ws, k, d, me.email);
      await tx`delete from exam_analysis.papers where id = ${p!.id}`;
      await log(tx, me.email, "문항 분석 시험 삭제", { key: keyText(k), n: d.questions.length }, ws, AREA);
      return { ok: true };
    },
  }),
];
