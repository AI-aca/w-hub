// 시험지 AI 분석(항목 150) — ④ 총평. 원장님 프롬프트 순서대로 **담당자가 확정한 문항**으로 쓴다(총괄 결정 — 예전에는 ③ 직후 AI 초안으로 썼다).
//   확정(anaAiConfirm)이 시험을 총평 없이 저장하고 이 단계를 작업으로 건다. 끝나면 확정한 시험의 총평 칸에 넣는다 —
//     총평 칸이 비어 있거나 앞서 AI 가 쓴 총평 그대로일 때만(그사이 선생님이 쓴 총평은 덮어쓰지 않음). 바뀐 내역에는 '총평' 칸 고침 한 줄.
//   그래서 확정 전 초안 총평이 확정본처럼 저장되거나 홈페이지로 나가는 길이 없다(총평을 쓰는 동안 홈페이지 보내기는 막음 — areas/analysis/homepage.ts).
//   [총평 다시](anaAiRedo summary, 확정한 분석)도 같은 단계.
import { db, type Tx } from "./db.ts";
import { fail } from "./util.ts";
import { englishStats, EXAM_ADDON, examStats, stepPrompts, textOnly } from "./exam_ai.ts";
import { latexText, plainEnds } from "./exam_ai_text.ts";
import { curOf, publicContent } from "./paper_calc.ts";
import { questionsOf } from "./paper_scope.ts";
import { bumpPaper, logCell } from "./paper_cells.ts";
import { codeLists, layoutOf, qsSig, runById, type RunRow } from "./exam_ai_run.ts";

/** 시험 정보(학교·학년·학기·과목·교육과정 — 원장님 프롬프트 63줄) 등 ③④ 에 넣는 시험 설명. 교육과정은 학년도·학년으로 정한 개정(단원 목록과 같은 규칙 curOf) */
export const examInfo = (r: RunRow) => ({ school: r.school, level: r.level, school_year: r.school_year, grade: r.grade, semester: r.semester, period: r.period, subject: r.subject,
  curriculum: curOf(r.school_year, r.grade) === "22개정" ? "2022 개정 교육과정" : "2015 개정 교육과정" });

export const runMeta = (tx: Tx, runId: number, model: string, vers: Record<string, number>) =>
  tx`update exam_analysis.ai_runs set model = ${model}, prompt_vers = prompt_vers || ${tx.json(vers as never)}, updated_at = now() where id = ${runId}`;

/** ④ 총평: 확정한 시험의 문항으로 앱이 계산한 통계 + 문항 요약 → 글 → 확정한 시험의 총평 칸(위 머리 주석의 조건). by = 확정한 분(바뀐 내역) */
export async function summaryStep(ws: string, runId: number, until: number, by: string): Promise<{ write: (tx: Tx) => Promise<void> }> {
  const prep = await db(async (tx) => {
    const r = await runById(tx, ws, runId);
    if (!r || r.status !== "confirmed" || !r.paper_id) fail("총평은 확정한 문항으로 씁니다. 먼저 확정해 주세요.", 409, "bad_state");
    const qs = await questionsOf(tx, r!.paper_id!);
    if (!qs.length) fail("확정한 시험에 문항이 없어 총평을 쓸 수 없습니다.");
    const order = (await codeLists(tx, ws, r!.subject, r!.level, r!.grade, r!.school_year)).difficulty;
    return { r: r!, qs, order, english: (await layoutOf(tx, r!.center_id, r!.subject)) === "english", p: await stepPrompts(tx, ws, "exam_summary", ["common", "summary"]) };
  });
  const qs = prep.qs, en = prep.english, stats = { ...(en ? englishStats : examStats)(qs, prep.order), sig: qsSig(qs) };
  const input = { exam: examInfo(prep.r), stats, questions: qs.map((q) => ({ no: q.no, form: q.form, ...(en ? { qtype: q.qtype, source: q.source, variant: q.variant } : { unit: q.unit }), difficulty: q.difficulty, content: publicContent(q.content) })) };
  const { text, model } = await textOnly(prep.p.key, `${prep.p.text.common}\n\n${prep.p.text.summary}${en ? `\n\n${EXAM_ADDON.summary_english}` : ""}\n\n${EXAM_ADDON.tone_summary}\n\n[입력]\n${JSON.stringify(input)}`, until);
  const summary = latexText(text.trim()).slice(0, 10000);
  return {
    write: async (tx) => {
      const [r] = await tx`select status, paper_id::int as paper_id, summary from exam_analysis.ai_runs where id = ${runId}`;
      if (r?.status !== "confirmed" || !r.paper_id) return;
      const [p] = await tx`select comment from exam_analysis.papers where id = ${r.paper_id} for update`;
      if (p && (p.comment === "" || p.comment === r.summary) && p.comment !== summary) {
        await tx`update exam_analysis.papers set comment = ${summary} where id = ${r.paper_id}`;
        await logCell(tx, ws, by, { paper_id: r.paper_id, q_id: null, field: "comment", kind: "edit", before: p.comment, after: summary, label: "총평(AI)" });
        await bumpPaper(tx, r.paper_id, by);
      }
      await tx`update exam_analysis.ai_runs set summary = ${summary}, stats = ${tx.json(stats as never)}, updated_at = now() where id = ${runId}`;
      await runMeta(tx, runId, model, prep.p.vers);
    },
  };
}

/** 총평 작업 끝 글: 총평 칸에 들어갔는지 */
export async function summaryDone(tx: Tx, runId: number): Promise<string> {
  const [x] = await tx`select r.summary, p.comment from exam_analysis.ai_runs r left join exam_analysis.papers p on p.id = r.paper_id where r.id = ${runId}`;
  return x && x.comment === x.summary ? `확정한 문항으로 총평을 써서 총평 칸에 넣었습니다.${plainEnds(String(x.comment ?? ""), true).length ? " '~입니다 · ~합니다'로 끝나지 않은 문장이 있습니다. 문항 입력의 [존칭·오타 검사]로 고쳐 주세요." : ""}` : "총평을 썼지만 그사이 고친 총평이 있어 넣지 않았습니다(문항 입력의 총평을 확인해 주세요).";
}

/** ③ 결과 여럿(문항을 나눠 부른 것) 합치기: 문항은 차례대로 · 과목 확인은 하나라도 mismatch 면 mismatch, 모두 같으면 그 값, 그 밖은 unknown · 출제 단원은 합침 */
export function mergeParts(parts: unknown[]): unknown {
  if (parts.length === 1) return parts[0];
  const os = parts.map((p) => (p && typeof p === "object" && !Array.isArray(p) ? p as Record<string, unknown> : {})), scs = os.map((o) => String(o.subject_check ?? ""));
  return {
    subject_check: scs.includes("mismatch") ? "mismatch" : scs.every((x) => x === scs[0]) ? scs[0] : "unknown",
    cover_scope_text: os.map((o) => o.cover_scope_text).find((v) => typeof v === "string" && v.trim()) ?? "",
    scope_units: [...new Set(os.flatMap((o) => (Array.isArray(o.scope_units) ? o.scope_units : [])))],
    questions: os.flatMap((o) => (Array.isArray(o.questions) ? o.questions : [])),
  };
}
