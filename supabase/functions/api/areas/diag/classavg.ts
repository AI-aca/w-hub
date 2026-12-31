// 온라인 진단 설정 › 탭 '학급 평균'(성적·온라인 진단 편집): 학년×학급의 영역 5 평균 + Total(따로 넣는 값). 원본 학급 평균 시트 8열(대조표 C-14, 66번 12-13 판).
//   학년 하나를 통째로 저장(원본은 시트 전체를 다시 씀). 목록에서 뺀 학급의 줄은 지우지 않는다(설계 2-3 '일부러 다름' — 계산에서만 빠짐).
//   Total 빈 값 = 원본의 빈 칸(학급 추천 옛 길에서 '설정 없음'). 0·음수도 원본 시트 값 그대로 받는다.
//   실제 평균(원본 loadRealAveragesToInputs): 그 학년·학급의 제출한 응시(지운 것 빼고) 평균 — 화면의 [실제 평균 넣기]가 쓴다.
//   그사이 다른 분이 같은 학년을 고쳤으면(학년 지문 stamp 가 다름) 저장하지 않고 새 목록을 준다.
import type { Tx } from "../../lib/db.ts";
import { log } from "../../lib/audit.ts";
import { defineAction } from "../../lib/registry.ts";
import { fail, sha256 } from "../../lib/util.ts";
import { textIn } from "../../lib/bank_data.ts";
import { normGrade, SECTIONS } from "../../lib/diag_calc.ts";
import { sectionScores } from "../../lib/diag_grade.ts";
import { DIAG } from "../../lib/diag_data.ts";
import { round1 } from "../../lib/round1.ts";
import { josa } from "../../lib/josa.ts";

const COLS = ["listening", "reading", "writing", "vocab", "grammar"] as const;
const SEC_OF: Record<(typeof COLS)[number], (typeof SECTIONS)[number]> = { listening: "Listening", reading: "Reading", writing: "Writing", vocab: "Vocabulary", grammar: "Grammar" };

async function load(tx: Tx, ws: string) {
  const avgs = await tx`select grade, class_name, listening::float8 as listening, reading::float8 as reading, writing::float8 as writing, vocab::float8 as vocab,
      grammar::float8 as grammar, total::float8 as total, ver from assess.diag_class_avg where workspace_id = ${ws} order by grade, class_name`;
  const classes = await tx`select grade, name, is_below from assess.diag_classes where workspace_id = ${ws} and deleted_at is null order by grade, sort, id`;
  // a.kind 를 같이 적는다(시험의 kind 와 늘 같다) — 없으면 진단 줄 색인을 못 써 시험지마다 응시 줄 표 전체를 훑는다. 채점 관리 · 응시 기록 · 학급 목록도 같다
  const recs = await tx`select a.grade_at, a.class_name, a.total_score::float8 as total, a.max_score::float8 as max, a.score_breakdown from assess.attempts a join assess.assessments x on x.id = a.assessment_id
    where x.workspace_id = ${ws} and x.kind = 'diag' and a.kind = 'diag' and a.status = 'submitted' and a.deleted_at is null and a.total_score is not null`;
  const real: Record<string, Record<string, number | null> & { n: number }> = {};
  // graded = 학년마다 성적표에 학급 추천 · 학급 평균 비교가 나오는 응시 수(학급 없는 응시 포함) — 평균을 바꾸면 이 성적표들이 다시 계산된다고 화면이 묻는 데 씀
  const graded: Record<string, number> = {};
  // maxes = 학년마다 응시한 시험지의 총점 만점(다른 것만, 작은 것부터). 설정은 학년 · 학급마다 한 벌이라 만점이 여럿이면 총점을 그대로 견줄 수 없다 — 화면이 알림
  const maxes: Record<string, number[]> = {};
  for (const r of recs) {
    const m = Number(r.max ?? 0), ms = (maxes[normGrade(r.grade_at)] ??= []);
    if (m > 0 && !ms.includes(m)) ms.push(m);
    graded[normGrade(r.grade_at)] = (graded[normGrade(r.grade_at)] ?? 0) + 1;
    if (!r.class_name) continue;
    const k = `${normGrade(r.grade_at)}|${r.class_name}`, sc = sectionScores(r.score_breakdown);
    const cur = real[k] ?? (real[k] = { n: 0, total: 0, listening: 0, reading: 0, writing: 0, vocab: 0, grammar: 0 });
    cur.n++; cur.total = (cur.total ?? 0) + Number(r.total);
    for (const c of COLS) cur[c] = (cur[c] ?? 0) + Number(sc[SEC_OF[c]] ?? 0);
  }
  for (const v of Object.values(real)) for (const k of ["total", ...COLS]) v[k] = round1((v[k] ?? 0) / v.n);
  for (const ms of Object.values(maxes)) ms.sort((a, b) => a - b);
  const grades = [...new Set([...classes.map((c) => c.grade as string), ...avgs.map((a) => a.grade as string)])].sort();
  const stamps: Record<string, string> = {};
  for (const g of grades) stamps[g] = (await sha256(JSON.stringify(avgs.filter((a) => a.grade === g).map((a) => [a.class_name, a.ver])))).slice(0, 16);
  return { avgs: avgs.map((a) => ({ ...a })), classes: classes.map((c) => ({ ...c })), real, grades, stamps, graded, maxes };
}
const numOrNull = (v: unknown, what: string, nullable: boolean): number | null => {
  if (v == null || v === "") return nullable ? null : 0;
  const n = typeof v === "number" ? v : typeof v === "string" && /^\s*-?\d+(\.\d+)?\s*$/.test(v) ? Number(v) : NaN;
  if (!Number.isFinite(n) || n < 0 || n > 99999) fail(`${josa(what, "은")} 0 이상 숫자로 넣으세요.`); // 평균은 음수가 될 수 없다(-1 이 저장되던 것 — 설정 걷기 3)
  return Math.round(n * 10) / 10;
};

export default [
  /** 학급 평균 설정 · 등록 학급 · 실제 평균 · 학년 지문 */
  defineAction({
    name: "diagClassAvg", who: { area: DIAG, need: "editor" },
    run: async ({ tx, ws }) => ({ ok: true, ...(await load(tx, ws)) }),
  }),

  /** 학년 하나 저장: { grade, stamp, rows: [{ class_name, listening, reading, writing, vocab, grammar, total|null }] } */
  defineAction({
    name: "diagClassAvgSave", who: { area: DIAG, need: "editor" },
    run: async ({ tx, ws, me, body }) => {
      const grade = normGrade(textIn(body.grade, 10, "학년", true));
      if (!grade) fail("학년을 고르세요.");
      if (!Array.isArray(body.rows) || body.rows.length > 60) fail("학급 평균은 60줄까지 저장할 수 있습니다.");
      await tx`select pg_advisory_xact_lock(hashtext(${`diag:avg:${ws}:${grade}`}))`;
      const now = await load(tx, ws);
      if ((now.stamps[grade] ?? (await sha256("[]")).slice(0, 16)) !== String(body.stamp ?? "")) return { ok: true, conflict: true, ...now };
      const seen = new Set<string>();
      for (const raw of body.rows as unknown[]) {
        const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
        const cls = textIn(r.class_name, 40, "학급", true).trim();
        if (!cls || seen.has(cls)) fail(cls ? `'${cls}' 학급이 두 번 있습니다.` : "학급 이름이 빈 줄이 있습니다.");
        seen.add(cls);
        const v = Object.fromEntries(COLS.map((c) => [c, numOrNull(r[c], `${cls} ${c}`, false)])) as Record<(typeof COLS)[number], number>;
        const total = numOrNull(r.total, `${cls} Total`, true);
        await tx`insert into assess.diag_class_avg (workspace_id, grade, class_name, listening, reading, writing, vocab, grammar, total, updated_by)
          values (${ws}, ${grade}, ${cls}, ${v.listening}, ${v.reading}, ${v.writing}, ${v.vocab}, ${v.grammar}, ${total}, ${me.email})
          on conflict (workspace_id, grade, class_name) do update set listening = excluded.listening, reading = excluded.reading, writing = excluded.writing,
            vocab = excluded.vocab, grammar = excluded.grammar, total = excluded.total, ver = assess.diag_class_avg.ver + 1, updated_by = excluded.updated_by, updated_at = now()
          where (assess.diag_class_avg.listening, assess.diag_class_avg.reading, assess.diag_class_avg.writing, assess.diag_class_avg.vocab, assess.diag_class_avg.grammar, assess.diag_class_avg.total)
            is distinct from (excluded.listening, excluded.reading, excluded.writing, excluded.vocab, excluded.grammar, excluded.total)`;
      }
      await log(tx, me.email, "진단 학급 평균 저장", { grade, rows: seen.size }, ws, DIAG);
      return { ok: true, ...(await load(tx, ws)) };
    },
  }),
];
