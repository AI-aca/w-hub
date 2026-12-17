// 응시 화면의 실제 서버 클라이언트(DiagExamClient 구현) — 응시 동작 6개(서버 supabase/functions/api/areas/diag/exam.ts, 로그인 없음).
//   서버 응답(정답·점수 없음)을 화면 모양(types.ts)으로 바꾼다. 응시 동작은 로그인 없이 세션 열쇠만 본다(서버 who public — 로그인 값을 읽지 않음). 이 PC 의 선생님 로그인은 [시험 시작] 때 푼다(boot.ts signOutTeacher).
//   문항·지문 글은 서식(HTML)을 빼고 글자로 보인다(문제은행 화면과 같게). 그림은 서버가 준 짧은 시간 유효 주소.
import { api } from "../../../shared/core/api";
import type { DiagExamClient, EnterFail, EnterResult, ExamBundle, ExamPaper, ExamQuestion, Examinee, StartResult } from "./types";

type J = Record<string, unknown>;
/** 서식 글 → 글자(줄바꿈은 살림). 글자 풀기는 브라우저 문서 읽기(스크립트는 돌지 않음), 모든 띄어쓰기 글자는 보통 빈칸 하나로 */
export function plainText(h: unknown): string {
  const marked = String(h ?? "").replace(/<br\s*\/?>/gi, "\n").replace(/<\/(p|div|li)>/gi, "\n");
  const t = new DOMParser().parseFromString(marked, "text/html").body.textContent ?? "";
  return t.replace(/[^\S\n]+/g, " ").replace(/ *\n */g, "\n").replace(/\n{3,}/g, "\n\n").trim();
}

/** 끝에 붙은 빈 보기는 보이지 않는다(예전에 빈 칸째 저장된 문항 — 번호는 앞에서부터라 답 번호는 그대로) */
const dropEmptyTail = (cs: string[]): string[] => { const a = [...cs]; while (a.length && !a[a.length - 1].trim()) a.pop(); return a; };
const fail = (r: J): EnterFail => ({ ok: false, reason: (["wrong", "locked", "used", "expired"].includes(String(r.reason)) ? r.reason : "wrong") as EnterFail["reason"], left: Number(r.left) || 0 });
const who = (e: J): Examinee => ({ name: String(e.name ?? ""), grade: String(e.grade ?? ""), paper_title: String(e.paper_title ?? ""), time_limit_min: Number(e.time_limit_min) || 0, has_audio: e.has_audio === true });

/** diagLoad 응답 → 시험지 */
export function toPaper(r: J): ExamPaper {
  const images = (r.images ?? {}) as Record<string, string>, left = (r.audio_left ?? {}) as Record<string, number>;
  const img = (id: unknown) => (id == null ? "" : images[String(id)] ?? "");
  const bundles: ExamBundle[] = ((r.bundles ?? []) as J[]).map((b) => {
    const max = Number(b.max_play) || 1; // 원본도 0·빈칸은 1회(script.js audioMaxPlay || 1)
    return { id: String(b.id), title: plainText(b.title), body: plainText(b.body_html), image: img(b.image_media_id), audio: b.has_audio === true,
      max_play: max, played: Math.max(0, max - (left[String(b.id)] ?? max)) };
  });
  const questions: ExamQuestion[] = ((r.questions ?? []) as J[]).map((q) => ({
    id: String(q.id), no: String(q.no), section: String(q.section ?? ""), title: plainText(q.title_html), passage: plainText(q.passage_html), image: img(q.image_media_id),
    kind: q.qtype === "객관형" ? "choice" : q.section === "Writing" ? "essay" : "short",
    choices: Array.isArray(q.choices) ? dropEmptyTail((q.choices as unknown[]).map((c) => plainText(c))) : [], label: q.label_type === "alpha" ? "alpha" : "number",
    multi: q.multi === true, bundle_id: q.bundle_id == null ? "" : String(q.bundle_id),
  }));
  const p = (r.paper ?? {}) as J;
  return { title: String(p.title ?? ""), time_limit_min: Number(p.time_limit_min) || 0, remaining_sec: r.remaining_sec == null ? null : Number(r.remaining_sec),
    name: String(r.name ?? ""), questions, bundles, answers: { ...((r.responses ?? {}) as Record<string, string>) } };
}

export const diagClient: DiagExamClient = {
  enter: async (code, name): Promise<EnterResult> => {
    const r = await api<J>("diagEnter", { code, name });
    return r.ok === true ? { ok: true, examinee: who((r.examinee ?? {}) as J) } : fail(r);
  },
  start: async (code, name): Promise<StartResult> => {
    const r = await api<J>("diagStart", { code, name });
    return r.ok === true ? { ok: true, session: String(r.session), examinee: who((r.examinee ?? {}) as J) } : fail(r);
  },
  load: async (session) => toPaper(await api<J>("diagLoad", { session })),
  save: async (session, answers) => { await api("diagSave", { session, answers }); },
  playAudio: async (session, bundleId) => {
    const r = await api<J>("diagAudioPlay", { session, bundle_id: Number(bundleId) });
    return { url: String(r.url ?? ""), left: Number(r.left) || 0 };
  },
  submit: async (session, answers) => { await api("diagSubmit", { session, answers }); },
};
