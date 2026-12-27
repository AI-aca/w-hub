// 온라인 진단 › 성적표 코멘트(성적·온라인 진단 편집): 종합 · 영역별 5 · 기타사항. 원본 학생DB 30~32열 · generateOverallComment·generateSectionComments.
//   선생님이 고쳐 쓰기(source teacher) · AI 로 만들기(source ai — 지시문 ai.prompts 영역 diag 의 overall·section, 없으면 까닭을 알림).
//   AI 를 기다리는 동안 DB 연결을 잡지 않는다(after 훅). AI 로 만들면 그 응시의 종합·영역 코멘트를 새 글로 바꾼다(기타사항은 그대로).
//   AI 자료(원본 generateOverallComment 8345~ · generateSectionComments 8758~ 이 글에 넣던 값): 점수·백분위·성취 수준 + 전체 평균(총점·영역) +
//   비교 학급(원본 권장학급 = 성적표 화면에서 고른 학급, 그 학급이 미달반이면 최저학급) 평균 + 권장학급 안 총점 백분위(최저학급이면 빈 값 — 원본과 같음).
//   + 유형별(sub_types) · 난이도별(difficulties 의 n · wrong) 문항 수와 맞은 수(원본 8886~8936 · 8505~8530).
//   값은 lib/diag_calc.ts 의 계산(allAvg · classAvg · lowestClassName · isBelow · shifts · classUpperPct)으로만 낸다.
//   학생 이름은 바깥 AI 로 보내지 않는다: 자료의 이름 칸은 자리표 {{이름}}, 받은 글의 자리표를 서버가 이름으로 바꿔 저장한다.
//   덮어쓰기 막기(검수 Rv278 중간 1): AI 글은 ① 빈 칸·AI 가 쓴 칸이고 ② AI 를 부를 때와 판(ver)이 같을 때만 바로 넣는다. 선생님이 쓴 글이 있는 칸이나
//   그사이 누가 고친 칸은 넣지 않고 제안(suggest)으로 돌려준다 — 화면의 [이 글로 바꾸기](diagCommentSave from_ai, 판 확인)를 눌러야 들어간다.
//   글이 바뀔 때마다 바뀌기 전 글을 assess.attempt_comment_history(0035)에 남긴다 — diagCommentHistory 로 읽고, 화면에서 칸에 넣어 [저장]하면 되돌린다.
import type { Tx } from "../../lib/db.ts";
import { log } from "../../lib/audit.ts";
import { defineAction } from "../../lib/registry.ts";
import { fail } from "../../lib/util.ts";
import { oneOf, textIn } from "../../lib/bank_data.ts";
import { allAvg, AVG_KEY, classAvg, classUpperPct, diffCount, isBelow, lowestClassName, normGrade, SECTION_KO, SECTIONS, shifts, subTypeStats, type TypeItem } from "../../lib/diag_calc.ts";
import { afterAi, aiComments } from "../../lib/diag_ai.ts";
import { aiText, spacing } from "../../lib/diag_comment_text.ts";
import { type AttemptRow, attemptOf, classCtx, DIAG, reportOf } from "../../lib/diag_data.ts";

/** AI 에 보내는 이름 자리표(받은 글에서 서버가 학생 이름으로 바꾼다) */
export const NAME_SLOT = "{{이름}}";
export const named = (t: string, name: string) => t.replace(/\{\{\s*이름\s*\}\}/g, () => name); // 함수로 넣어 이름 속 $ 글자를 바꿔치기 규칙으로 읽지 않음
/** AI 답에서 못 읽은 칸이 있을 때 까닭(지시문의 답 모양을 보게) */
const AI_SHAPE = "온라인 진단 설정 › AI 지시문에서 학습 TIP 지시문(답 모양 comment)·영역별 코멘트 지시문(답 모양 comments 안에 영역 이름 Grammar·Writing·Reading·Listening·Vocabulary)을 확인해 주세요.";

/** AI 코멘트 자료. 시험지에 문항이 없는 영역(만점 · 점수 0)은 넣지 않는다(원본 activeSections — "0점, 많이 부족" 같은 평이 인쇄되던 것). cls = 성적표 화면에서 고른 비교 학급(없으면 등록 학급 → 추천 학급, reportOf 와 같음) */
async function aiData(tx: Tx, ws: string, a: AttemptRow, cls: string) {
  const r = await reportOf(tx, ws, a, cls);
  const ctx = await classCtx(tx, ws, a.assessment_id);
  const grade = normGrade(a.grade_at), all = allAvg(ctx);
  const low = !!r.chosen && !!grade && isBelow(ctx, grade, r.chosen);
  const target = low ? lowestClassName(ctx, grade) : r.chosen || null;
  const avg = target && grade ? classAvg(ctx, target, grade) : null;
  const shift = shifts(ctx, { grade: grade || null, class_name: a.class_name || null }, r.chosen).total;
  const items = r.items as unknown as TypeItem[];
  return {
    name: NAME_SLOT, grade: r.attempt.grade, total: r.attempt.total, max: r.attempt.max,
    overall: { ...r.overall, avg: all.total },
    sections: r.sections.filter((s) => s.m > 0 || s.s > 0).map((s) => ({ ...s, avg: all[AVG_KEY[s.key]], class_avg: avg?.[s.key] ?? null })),
    compare: { label: low ? "최저학급" : "권장학급", class: target, below: low,
      total_avg: low || !avg ? null : avg.total ?? null, total_pct: low || !target || !grade ? null : classUpperPct(ctx, grade, target, a.total_score, shift) },
    difficulties: r.difficulties.map((d) => ({ ...d, ...diffCount(items, d.key) })),
    sub_types: subTypeStats(items), // 유형별 문항 수 · 맞은 수 · 정답률 · 강점/취약(원본 [세부 유형별 현황] · [강점 유형] · [취약 유형])
    wrong: r.items.filter((i) => i.correct === false).map((i) => ({ no: i.no, section: i.section, sub_type: i.sub_type, difficulty: i.difficulty })),
  };
}

const listOf = async (tx: Tx, id: number) => (await tx`select kind, section, body, source, ver from assess.attempt_comments where attempt_id = ${id} order by kind, section`).map((c) => ({ ...c }));
/** 바뀌기 전 글을 내역에 남김(빈 글은 남기지 않음). cur = attempt_comments 의 그 줄(잠근 뒤 읽은 값) */
async function keepOld(tx: Tx, cur: Record<string, unknown>, by: string, why: "teacher" | "ai"): Promise<void> {
  if (!String(cur.body ?? "").trim()) return;
  await tx`insert into assess.attempt_comment_history (attempt_id, kind, section, body, source, model, ver, why, replaced_by)
    values (${cur.attempt_id as number}, ${cur.kind as string}, ${cur.section as string}, ${cur.body as string}, ${cur.source as string}, ${(cur.model as string) ?? ""}, ${cur.ver as number}, ${why}, ${by})`;
}
const cellKey = (kind: string, section: string) => `${kind}|${section}`;

export default [
  /** 고쳐 쓰기: { attempt_id, kind('overall'|'section'|'note'), section?, body, ver?(있던 글이면) } → comments · 그사이 바뀜 { conflict } */
  defineAction({
    name: "diagCommentSave", who: { area: DIAG, need: "editor" },
    run: async ({ tx, ws, me, body }) => {
      const a = await attemptOf(tx, ws, body.attempt_id, true);
      const kind = oneOf(body.kind, ["overall", "section", "note"] as const, "코멘트 종류");
      const section = kind === "section" ? oneOf(body.section, SECTIONS, "영역") : "";
      const raw = textIn(body.body ?? "", 10000, "코멘트");
      const text = kind === "note" ? raw : spacing(raw); // 원본 saveReportData 9446: 종합·영역 코멘트만 띄어쓰기 다듬기(기타사항은 그대로)
      const fromAi = body.from_ai === true && kind !== "note"; // AI 제안을 [이 글로 바꾸기]로 넣음(글쓴이 표시 AI 그대로)
      const [cur] = await tx`select id, attempt_id, kind, section, body, source, model, ver from assess.attempt_comments where attempt_id = ${a.id} and kind = ${kind} and section = ${section} for update`;
      if (cur && Number(body.ver) !== cur.ver) return { ok: true, conflict: true, comments: await listOf(tx, a.id) };
      if (!cur && body.ver != null && body.ver !== "" && Number(body.ver) !== 0) return { ok: true, conflict: true, comments: await listOf(tx, a.id) };
      const src = fromAi ? "ai" : "teacher";
      if (cur) {
        if (cur.body !== text) await keepOld(tx, cur, me.email, fromAi ? "ai" : "teacher");
        await tx`update assess.attempt_comments set body = ${text}, source = ${src}, model = '', ver = ver + 1, updated_by = ${me.email}, updated_at = now() where id = ${cur.id}`;
      } else {
        const r = await tx`insert into assess.attempt_comments (attempt_id, kind, section, body, source, updated_by) values (${a.id}, ${kind}, ${section}, ${text}, ${src}, ${me.email})
          on conflict (attempt_id, kind, section) do nothing returning id`;
        if (!r.length) return { ok: true, conflict: true, comments: await listOf(tx, a.id) };
      }
      await log(tx, me.email, fromAi ? "진단 AI 코멘트 제안 넣기" : "진단 코멘트 고치기", { id: a.id, kind, section }, ws, DIAG);
      return { ok: true, comments: await listOf(tx, a.id) };
    },
  }),

  /** AI 로 만들기: { attempt_id, cls?(성적표 화면의 비교 학급), only?('overall' 또는 영역 이름 — 그 하나만 다시 만들기) } → comments(새 글) · AI 를 쓸 수 없으면 409 와 까닭.
   *  받은 글은 원본 후처리(lib/diag_comment_text.ts aiText — 소개 문장 빼기·존칭·백분위 표현·띄어쓰기)를 거쳐 저장한다.
   *  AI 답에서 하나도 못 읽으면 409 ai_empty(아무것도 쓰지 않음), 일부만 읽으면 읽은 칸만 쓰고 missing(못 만든 칸 이름)·warn(까닭) — 이미 있던 코멘트는 빈 글로 덮지 않는다 */
  defineAction({
    name: "diagCommentAi", who: { area: DIAG, need: "editor" },
    run: async ({ tx, ws, me, body }) => {
      const a = await attemptOf(tx, ws, body.attempt_id);
      if (a.status !== "submitted" || a.total_score == null) fail("점수가 있는 응시만 코멘트를 만들 수 있습니다.", 409, "not_graded");
      const cls = typeof body.cls === "string" ? body.cls.trim().slice(0, 40) : "";
      const only = body.only == null || body.only === "" ? "" : oneOf(body.only, ["overall", ...SECTIONS] as const, "다시 만들 코멘트");
      const data = await aiData(tx, ws, a, cls);
      const on = data.sections.map((s) => s.key as string); // 문항이 있는 영역
      if (only && only !== "overall" && !on.includes(only)) fail(`이 시험지에는 ${SECTION_KO[only as keyof typeof SECTION_KO]} 문항이 없어 AI 코멘트를 만들지 않습니다.`, 409, "no_items");
      const now = await listOf(tx, a.id);
      const saved = Object.fromEntries(now.filter((c) => c.kind === "section" && c.body && on.includes(c.section as string)).map((c) => [c.section as string, c.body as string]));
      const vers = Object.fromEntries(now.map((c) => [cellKey(c.kind as string, c.section as string), c.ver as number])); // AI 를 부를 때의 판(그사이 바뀜 확인)
      await log(tx, me.email, "진단 AI 코멘트 만들기", { id: a.id, ...(only ? { only } : {}) }, ws, DIAG);
      return { id: a.id, by: me.email, name: a.taker_name, data, only, on, saved, vers };
    },
    after: async (prep, { ws }) => {
      const p = prep as { id: number; by: string; name: string; data: unknown; only: string; on: string[]; saved: Record<string, string>; vers: Record<string, number> };
      const out = await aiComments(ws, p.data, Date.now() + 120_000, p.only || undefined, p.saved);
      if ("error" in out) fail(out.error, 409, "ai_off");
      const c = out as { overall: string; sections: Partial<Record<string, string>>; model: string; section_model: string };
      const want = p.only ? [p.only] : ["overall", ...p.on];
      const missing = want.filter((k) => !(k === "overall" ? c.overall : c.sections[k])).map((k) => (k === "overall" ? "종합" : SECTION_KO[k as keyof typeof SECTION_KO]));
      if (missing.length === want.length) fail(`AI 답에서 코멘트를 하나도 읽지 못해 아무것도 바꾸지 않았습니다. ${AI_SHAPE}`, 409, "ai_empty");
      return await afterAi(async (tx) => {
        const suggest: { kind: string; section: string; body: string; why: "teacher" | "changed" }[] = [];
        /** 빈 칸·AI 칸이고 판이 그대로면 넣고(옛 글은 내역에), 아니면 제안으로 */
        const put = async (kind: string, section: string, text: string) => {
          const model = kind === "section" ? c.section_model : c.model; // 종합·영역은 답한 모델이 다를 수 있음(모델 차례)
          const [cur] = await tx`select id, attempt_id, kind, section, body, source, model, ver from assess.attempt_comments where attempt_id = ${p.id} and kind = ${kind} and section = ${section} for update`;
          const was = p.vers[cellKey(kind, section)];
          if (cur ? cur.ver !== was : was !== undefined) { suggest.push({ kind, section, body: text, why: "changed" }); return; }
          if (cur && cur.source === "teacher" && String(cur.body).trim()) { suggest.push({ kind, section, body: text, why: "teacher" }); return; }
          if (cur) {
            await keepOld(tx, cur, p.by, "ai");
            await tx`update assess.attempt_comments set body = ${text}, source = 'ai', model = ${model}, ver = ver + 1, updated_by = ${p.by}, updated_at = now() where id = ${cur.id}`;
          } else {
            const r = await tx`insert into assess.attempt_comments (attempt_id, kind, section, body, source, model, updated_by) values (${p.id}, ${kind}, ${section}, ${text}, 'ai', ${model}, ${p.by})
              on conflict (attempt_id, kind, section) do nothing returning id`;
            if (!r.length) suggest.push({ kind, section, body: text, why: "changed" });
          }
        };
        if (c.overall) await put("overall", "", named(aiText(c.overall), p.name));
        for (const k of SECTIONS) if (p.on.includes(k) && c.sections[k]) await put("section", k, named(aiText(c.sections[k]!), p.name));
        const warn = missing.length ? `AI 답에서 ${missing.join("·")} 코멘트를 읽지 못해 그 칸은 그대로 두었습니다. ${AI_SHAPE}` : "";
        return { ok: true, comments: await listOf(tx, p.id), ...(suggest.length ? { suggest } : {}), ...(missing.length ? { missing, warn } : {}) };
      });
    },
  }),

  /** 바뀐 내역: { attempt_id, kind, section? } → rows(최근 30개 — 바뀌기 전 글 · 그 글을 쓴 쪽 · 바뀐 때 · 왜). 되돌리기는 화면이 칸에 넣어 diagCommentSave(판 확인) */
  defineAction({
    name: "diagCommentHistory", who: { area: DIAG, need: "editor" },
    run: async ({ tx, ws, body }) => {
      const a = await attemptOf(tx, ws, body.attempt_id);
      const kind = oneOf(body.kind, ["overall", "section", "note"] as const, "코멘트 종류");
      const section = kind === "section" ? oneOf(body.section, SECTIONS, "영역") : "";
      const rows = await tx`select id::int as id, body, source, why, replaced_at from assess.attempt_comment_history
        where attempt_id = ${a.id} and kind = ${kind} and section = ${section} order by id desc limit 30`;
      return { ok: true, rows: rows.map((r) => ({ ...r })) };
    },
  }),
];
