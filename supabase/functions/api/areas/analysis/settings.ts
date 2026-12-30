// 분석 › 문항 — 선택 목록·출제 통계·관리(선택 목록 저장·기록 수·센터 표시 이름·일괄 가져오기). 5-D.
// 원본 naesin 서버 bootstrap 의 codes(S-07)·stats(S-23)·saveCodes(S-11)·adminCounts(S-15)·saveCenter(S-12)·import(S-24).
// 관리 = 분석 영역 관리 권한(원본 관리자 비밀번호). 과목 저장은 내신과 같이 쓰는 naesinSubjectSave(5-A).
import { log } from "../../lib/audit.ts";
import { defineAction } from "../../lib/registry.ts";
import { fail, str } from "../../lib/util.ts";
import { naesinCenter, periodIn, semIn, subjectIn, yearIn } from "../../lib/naesin_scope.ts";
import { CODE_KINDS, type CodeKind, PAPER_LIMIT, type Question, statsOf } from "../../lib/paper_calc.ts";
import { askMemo, baseIn, keepMemo, lockKey, moved, type PaperKey, paperOf, putBackup, questionsIn, questionsOf, sameQs, textIn } from "../../lib/paper_scope.ts";
import type { Tx } from "../../lib/db.ts";
import { writePaper } from "./papers.ts";
import { josa } from "../../lib/josa.ts";

const AREA = "analysis";
const LEVELS = ["중", "고"];
const levelIn = (v: unknown): "중" | "고" => (LEVELS.includes(String(v)) ? String(v) as "중" | "고" : fail("학교급은 중 또는 고 입니다."));
const kindIn = (v: unknown): CodeKind => ((CODE_KINDS as readonly string[]).includes(String(v)) ? String(v) as CodeKind : fail("목록 종류가 올바르지 않습니다."));
const optInt = (v: unknown, ok: number[]): number | null => (v == null || v === "" ? null : ok.includes(Number(v)) ? Number(v) : fail("조건 값이 올바르지 않습니다."));
const codesAll = (tx: Tx, ws: string) =>
  tx`select kind, subject, level, name, sort from exam_analysis.codes where workspace_id = ${ws} order by kind, subject, level, sort, id`;

export default [
  defineAction({
    // 선택 목록(작업공간 하나, Q-14) + 존칭·오타 분석 키가 있는지(원본 aiKeyStatus S-13 — 키 값은 돌려주지 않음)
    name: "anaCodes", who: { area: AREA, need: "viewer" },
    run: async ({ tx, ws }) => {
      const [k] = await tx`select count(*) = 2 as on from core.settings where key in ('gemini_key', 'gemini_model') and coalesce(value #>> '{}', '') <> ''`;
      return { ok: true, codes: await codesAll(tx, ws), ai: k?.on === true };
    },
  }),

  defineAction({
    // 출제 통계(원본 stats S-23, C-19): 센터·학년도·과목·학교급 + (학교·학년·학기·시험) 조건의 시험들 문항을 모아 칸 값별 개수
    name: "anaStats", who: { area: AREA, need: "viewer" },
    run: async ({ tx, ws, body: b, access }) => {
      const cid = await naesinCenter(tx, ws, access!, b.center_id);
      const subj = await subjectIn(tx, cid, b.subject);
      const year = yearIn(b.school_year), level = levelIn(b.level);
      const school = b.school_id == null || b.school_id === "" ? null : Number(b.school_id);
      if (school !== null && !Number.isSafeInteger(school)) fail("학교가 올바르지 않습니다.");
      const grade = optInt(b.grade, [1, 2, 3]), sem = optInt(b.semester, [1, 2]);
      const term = b.term == null || b.term === "" ? null : periodIn(b.term);
      const papers = await tx`select p.id::int as id from exam_analysis.papers p join org.schools s on s.id = p.school_id
        where p.workspace_id = ${ws} and s.center_id = ${cid} and s.level = ${level} and p.school_year = ${year} and p.subject = ${subj.name}
          ${school !== null ? tx`and p.school_id = ${school}` : tx``} ${grade !== null ? tx`and p.grade = ${grade}` : tx``}
          ${sem !== null ? tx`and p.semester = ${sem}` : tx``} ${term !== null ? tx`and p.period = ${term}` : tx``}`;
      const ids = papers.map((p) => p.id as number);
      const qs = ids.length
        ? await tx`select form, source, qtype, unit, difficulty, variant from exam_analysis.paper_questions where paper_id = any(${ids}) order by paper_id, seq`
        : [];
      return { ok: true, ...statsOf(ids.length, qs as unknown as Partial<Question>[]) };
    },
  }),

  defineAction({
    // 선택 목록 한 종류 통째로 바꾸기(원본 saveCodes S-11, 관리): 위에서부터 표시 순서, 빈 줄·겹친 줄 뺌.
    //   목록은 작업공간 모든 센터 공통(Q-14)이라 원장·작업공간 전체 관리(센터 제한 없음)만 바꾼다(검수 L-3).
    name: "anaCodesSave", who: { area: AREA, need: "admin" },
    run: async ({ tx, ws, me, body: b, access }) => {
      if (access!.center_ids) fail("선택 목록은 모든 센터가 같이 쓰므로 원장님이나 모든 센터를 맡은 관리 권한만 바꿀 수 있습니다.", 403, "forbidden");
      const kind = kindIn(b.kind), level = levelIn(b.level), subject = str(b.subject, 20);
      if (!subject) fail("과목을 고르세요.");
      if (!Array.isArray(b.names)) fail("목록이 올바르지 않습니다.");
      const names = [...new Set((b.names as unknown[]).map((n) => textIn(n, 60, "목록 한 줄")).filter(Boolean))];
      if (names.length > 300) fail("목록은 300줄까지입니다.");
      await tx`select pg_advisory_xact_lock(hashtext(${`paper-codes|${ws}`}))`;
      // from(없어도 됨, 새 [내신] 설정 화면의 자동 저장): 화면이 보던 목록. 그사이 다른 분이 바꿨으면 쓰지 않고 지금 목록을 돌려준다(성적 입력 칸 저장과 같은 약속)
      if (b.from != null) {
        if (!Array.isArray(b.from)) fail("보던 목록이 올바르지 않습니다.");
        const now = (await tx`select name from exam_analysis.codes where workspace_id = ${ws} and kind = ${kind} and subject = ${subject} and level = ${level} order by sort, id`)
          .map((r) => r.name as string);
        const seen = [...new Set((b.from as unknown[]).map((n) => String(n ?? "").trim()).filter(Boolean))];
        if (JSON.stringify(seen) !== JSON.stringify(now)) {
          if (JSON.stringify(names) === JSON.stringify(now)) return { ok: true, codes: await codesAll(tx, ws) }; // 이미 그 목록(다시 보내기)
          return { ok: true, conflict: true, names: now, codes: await codesAll(tx, ws) };
        }
      }
      await tx`delete from exam_analysis.codes where workspace_id = ${ws} and kind = ${kind} and subject = ${subject} and level = ${level}`;
      if (names.length) {
        await tx`insert into exam_analysis.codes ${tx(names.map((name, i) => ({ workspace_id: ws, kind, subject, level, name, sort: (i + 1) * 10 })), "workspace_id", "kind", "subject", "level", "name", "sort")}`;
      }
      await log(tx, me.email, "문항 분석 선택 목록 저장", { kind, subject, level, n: names.length }, ws, AREA);
      return { ok: true, codes: await codesAll(tx, ws) };
    },
  }),

  defineAction({
    // 학교·과목별 기록 수(원본 adminCounts S-15, 관리): 과목 삭제 단추를 막는 데 씀
    name: "anaCounts", who: { area: AREA, need: "admin" },
    run: async ({ tx, ws, body: b, access }) => {
      const cid = await naesinCenter(tx, ws, access!, b.center_id);
      const schools = await tx`select p.school_id::int as id, count(*)::int as n from exam_analysis.papers p join org.schools s on s.id = p.school_id
                               where p.workspace_id = ${ws} and s.center_id = ${cid} group by p.school_id`;
      const subjects = await tx`select subject as name, count(*)::int as n from (
                                  select p.subject from exam_analysis.papers p join org.schools s on s.id = p.school_id where p.workspace_id = ${ws} and s.center_id = ${cid}
                                  union all select subject from assess.assessments where workspace_id = ${ws} and kind = 'naesin' and center_id = ${cid}) x group by subject`;
      return { ok: true, schools, subjects };
    },
  }),

  defineAction({
    // 학원(센터) 표시 이름(원본 saveCenter S-12, 관리): 리포트·이미지 머리말. 빈칸 = 센터 이름
    name: "anaCenterSave", who: { area: AREA, need: "admin" },
    run: async ({ tx, ws, me, body: b, access }) => {
      const cid = await naesinCenter(tx, ws, access!, b.center_id);
      const name = textIn(b.display_name, 60, "학원 이름");
      // from(없어도 됨, 자동 저장): 화면이 보던 이름. 그사이 다른 분이 바꿨으면 쓰지 않고 지금 이름을 돌려준다. 이미 그 이름이면 그대로 성공
      if (b.from != null) {
        const [c] = await tx`select display_name from org.centers where id = ${cid} for update`;
        const now = String(c?.display_name ?? "");
        if (now === name) return { ok: true, display_name: name };
        if (String(b.from).trim() !== now) return { ok: true, conflict: true, display_name: now };
      }
      await tx`update org.centers set display_name = ${name} where id = ${cid}`;
      await log(tx, me.email, "학원 표시 이름 저장", { center_id: cid }, ws, AREA);
      return { ok: true, display_name: name };
    },
  }),

  defineAction({
    // 일괄 가져오기(원본 import S-24, 관리 Q-11): 화면이 시트를 읽어 묶은 시험(30개씩)을 받아 저장.
    //   학교는 이 센터 명부에 있어야 한다 — 없으면 아무것도 넣지 않고 멈춘다(학교 추가는 원장만 관리 › 센터·학교에서, 검수 L-4. 원본은 새로 만들었음).
    //   선택 목록에 없는 값은 목록 끝에, 같은 시험이면 문항 교체·총평 덮어씀(바뀌기 전 내용은 직전 저장본).
    //   시험마다 base·base_id(미리보기 때 보던 저장 표시·시험 번호, 없던 시험 0)를 보내면 anaSave 와 같은 규칙으로 그사이 바뀐 시험만 넣지 않고
    //   나머지는 저장, blocked: [{ at(보낸 차례), by, saved_at }]로 알린다. 이미 같은 내용이면 막지 않음. 안 보내면(옛 화면) 견주지 않고 전처럼.
    name: "anaImport", who: { area: AREA, need: "admin" },
    run: async ({ tx, ws, me, body: b, access }) => {
      const cid = await naesinCenter(tx, ws, access!, b.center_id);
      const subj = await subjectIn(tx, cid, b.subject);
      const groups = (Array.isArray(b.groups) ? b.groups : []) as Record<string, unknown>[];
      if (!groups.length) fail("가져올 시험이 없습니다.");
      if (groups.length > 30) fail("한 번에 30시험까지 보냅니다.");
      const names = groups.map((raw) => textIn(raw.school, 40, "학교 이름"));
      if (names.some((n) => !n)) fail("학교 이름이 없는 시험이 있습니다.");
      const known = new Map((await tx`select id::int as id, name, level from org.schools where workspace_id = ${ws} and center_id = ${cid} and name = any(${[...new Set(names)]})`)
        .map((s) => [s.name as string, s as unknown as { id: number; level: string }]));
      const missing = [...new Set(names.filter((n) => !known.has(n)))];
      if (missing.length) fail(`학교 명부에 없는 학교가 있어 가져오지 않았습니다: ${missing.join(", ")}. 원장님이 관리 › 센터·학교에서 학교를 먼저 추가한 뒤 다시 가져오세요.`);
      await tx`select pg_advisory_xact_lock(hashtext(${`paper-codes|${ws}`}))`;
      let exams = 0, questions = 0;
      const lost: string[] = []; // 없어질 메모(시험 이름 + 번호) — 끝까지 본 뒤 한 번에 묻는다(물으면 이 묶음은 하나도 저장되지 않음)
      const blocked: { at: number; by: string; saved_at: string | null }[] = [];
      for (const [i, raw] of groups.entries()) {
        const name = names[i], s = known.get(name)!;
        if (s.level !== "중" && s.level !== "고") fail(`${josa(name, "은")} 중·고등학교가 아닙니다.`);
        const grade = Number(raw.grade);
        if (![1, 2, 3].includes(grade)) fail("학년은 1~3 입니다.");
        const k: PaperKey = { school_id: s.id, school: name, center_id: cid, level: s.level as "중" | "고", year: yearIn(raw.year), subject: subj.name, layout: subj.layout,
          grade, semester: semIn(raw.semester), period: periodIn(raw.term) };
        const base = baseIn(raw.base), baseId = baseIn(raw.base_id);
        await lockKey(tx, k);
        const p = await paperOf(tx, ws, k, true);
        const had = p ? await questionsOf(tx, p.id) : [];
        const m = raw.questions == null ? null : keepMemo(had, questionsIn(raw.questions, k.year, k.grade)), qs = m?.questions ?? had;
        const c = {
          author: raw.author == null ? p?.author ?? "" : textIn(raw.author, PAPER_LIMIT.author, "작성자"),
          comment: raw.comment == null ? p?.comment ?? "" : textIn(raw.comment, PAPER_LIMIT.comment, "총평"),
          memo: p?.memo ?? "", questions: qs,
        };
        const diff = moved(p, base, baseId);
        if (!p && diff) { blocked.push({ at: i, by: "", saved_at: null }); continue; } // 그사이 다른 분이 지운 시험
        if (p) {
          const old = { author: p.author, comment: p.comment, memo: p.memo, questions: had, saved_at: p.updated_at, saved_by: p.by_name };
          if (old.author === c.author && old.comment === c.comment && sameQs(old.questions, qs)) { exams++; questions += qs.length; continue; }
          if (diff) { blocked.push({ at: i, by: p.by_name, saved_at: p.updated_at }); continue; }
          lost.push(...(m?.lost ?? []).map((x) => `${name} ${grade}학년 ${k.semester}학기 ${k.period} ${x}`));
          await putBackup(tx, ws, k, old, me.email);
        }
        await writePaper(tx, ws, k, p, c, me.email, "import");
        // 작업공간 공유 선택 목록(코드표)에 새 값 붙이기는 센터 제한 없는 관리만 — anaCodesSave(wideOnly)와 같은 격리(3차 점검 B-1).
        //   센터 제한 관리가 가져오면 문항 값은 그대로 저장되고 목록에만 붙지 않는다
        if (access!.center_ids == null) for (const kind of CODE_KINDS) {
          const vals = [...new Set(qs.map((q) => q[kind]).filter((v) => v && v.length <= 60))]; // 목록 한 줄은 60자까지(표 한도)
          if (!vals.length) continue;
          await tx`insert into exam_analysis.codes (workspace_id, kind, subject, level, name, sort)
                   select ${ws}, ${kind}, ${subj.name}, ${k.level}, v.name, coalesce((select max(sort) from exam_analysis.codes
                     where workspace_id = ${ws} and kind = ${kind} and subject = ${subj.name} and level = ${k.level}), 0) + v.i * 10
                   from unnest(${vals}::text[]) with ordinality as v(name, i)
                   on conflict (workspace_id, kind, subject, level, name) do nothing`;
        }
        exams++; questions += qs.length;
      }
      askMemo(lost, b.memo_ok);
      await log(tx, me.email, "문항 분석 일괄 가져오기", { center_id: cid, subject: subj.name, exams, questions, ...(blocked.length ? { blocked: blocked.length } : {}) }, ws, AREA);
      return { ok: true, exams, questions, ...(groups.some((x) => x.base != null) ? { blocked } : {}) };
    },
  }),
];
