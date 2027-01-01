// 응시 화면의 실제 서버 클라이언트(DiagExamClient 구현) — 응시 동작 6개(서버 supabase/functions/api/areas/diag/exam.ts, 로그인 없음).
//   서버 응답(정답·점수 없음)을 화면 모양(types.ts)으로 바꾼다. 응시 동작은 로그인 없이 세션 열쇠만 본다(서버 who public — 로그인 값을 읽지 않음). 이 PC 의 선생님 로그인은 [시험 시작] 때 푼다(boot.ts signOutTeacher).
//   문항·지문·보기 글은 허용한 서식(굵게·밑줄 등)만 남겨 넘기고(shared/core/rich_text — 서버와 같은 거름), 화면은 shared/ui/rich 로 그린다. 그림은 서버가 준 짧은 시간 유효 주소.
import { api } from "../../../shared/core/api";
import { type LostKeys, lostKeys, sendKeys } from "../../../shared/core/resend";
import { cleanRich, richPlain } from "../../../shared/core/rich_text";
import { refused } from "../../../shared/ui/save_state";
import type { DiagExamClient, EnterFail, EnterResult, ExamBundle, ExamPaper, ExamQuestion, Examinee, StartResult } from "./types";

type J = Record<string, unknown>;
/** 끝에 붙은 빈 보기는 보이지 않는다(예전에 빈 칸째 저장된 문항 — 번호는 앞에서부터라 답 번호는 그대로) */
const dropEmptyTail = (cs: string[]): string[] => { const a = [...cs]; while (a.length && !richPlain(a[a.length - 1])) a.pop(); return a; };
const fail = (r: J): EnterFail => ({ ok: false, reason: (["wrong", "locked", "used", "expired"].includes(String(r.reason)) ? r.reason : "wrong") as EnterFail["reason"] });
const who = (e: J): Examinee => ({ name: String(e.name ?? ""), grade: String(e.grade ?? ""), paper_title: String(e.paper_title ?? ""), time_limit_min: Number(e.time_limit_min) || 0, has_audio: e.has_audio === true, resumed: e.resumed === true });

/** diagLoad 응답 → 시험지 */
export function toPaper(r: J): ExamPaper {
  const images = (r.images ?? {}) as Record<string, string>, left = (r.audio_left ?? {}) as Record<string, number>;
  const img = (id: unknown) => (id == null ? "" : images[String(id)] ?? "");
  const bundles: ExamBundle[] = ((r.bundles ?? []) as J[]).map((b) => {
    const max = Number(b.max_play) || 1; // 원본도 0·빈칸은 1회(script.js audioMaxPlay || 1)
    return { id: String(b.id), title: cleanRich(b.title), body: cleanRich(b.body_html), image: img(b.image_media_id), audio: b.has_audio === true,
      max_play: max, played: Math.max(0, max - (left[String(b.id)] ?? max)) };
  });
  const questions: ExamQuestion[] = ((r.questions ?? []) as J[]).map((q) => ({
    id: String(q.id), no: String(q.no), section: String(q.section ?? ""), title: cleanRich(q.title_html), passage: cleanRich(q.passage_html), image: img(q.image_media_id),
    kind: q.qtype === "객관형" ? "choice" : q.section === "Writing" ? "essay" : "short",
    choices: Array.isArray(q.choices) ? dropEmptyTail((q.choices as unknown[]).map((c) => cleanRich(c))) : [], label: q.label_type === "alpha" ? "alpha" : "number",
    multi: q.multi === true, pick: Math.max(1, Number(q.pick) || 1), bundle_id: q.bundle_id == null ? "" : String(q.bundle_id),
  }));
  const p = (r.paper ?? {}) as J;
  return { title: String(p.title ?? ""), time_limit_min: Number(p.time_limit_min) || 0, remaining_sec: r.remaining_sec == null ? null : Number(r.remaining_sec),
    name: String(r.name ?? ""), questions, bundles, answers: { ...((r.responses ?? {}) as Record<string, string>) },
    audio_urls: Object.fromEntries(Object.entries((r.audio_urls ?? {}) as Record<string, unknown>).filter(([, u]) => typeof u === "string" && u)) as Record<string, string> };
}

/** 답을 못 받은 앞 제출의 열쇠(세션마다) — 답을 고쳐 다시 제출한 것이 되면 앞 제출이 들어갔는지도 이제 알므로, 위의 '저장됐는지 알 수 없습니다' 붉은 줄이 내려간다(shared/ui/net_lost.ts). 서버는 이 열쇠를 보지 않는다 */
let sub: { session: string; keys: LostKeys } | null = null;
const submitKeys = (session: string): LostKeys => (sub?.session === session ? sub : (sub = { session, keys: lostKeys(sendKeys()) })).keys;

export const diagClient: DiagExamClient = {
  enter: async (code, name, start_key): Promise<EnterResult> => {
    const r = await api<J>("diagEnter", { code, name, start_key });
    return r.ok === true ? { ok: true, examinee: who((r.examinee ?? {}) as J) } : fail(r);
  },
  start: async (code, name, start_key): Promise<StartResult> => {
    const r = await api<J>("diagStart", { code, name, start_key });
    return r.ok === true ? { ok: true, session: String(r.session), examinee: who((r.examinee ?? {}) as J) } : fail(r);
  },
  load: async (session) => toPaper(await api<J>("diagLoad", { session })),
  save: async (session, answers, quit) => { await api("diagSave", { session, answers, ...(quit ? { quit: true } : {}) }); },
  playAudio: async (session, bundleId, heard) => {
    const r = await api<J>("diagAudioPlay", { session, bundle_id: Number(bundleId), heard });
    return { url: String(r.url ?? ""), left: Number(r.left) || 0 };
  },
  submit: async (session, answers) => {
    const keys = submitKeys(session);
    let r: J;
    try { r = await api<J>("diagSubmit", { session, answers, ...keys.of(answers) }); } catch (e) { keys.lost(answers, refused(e)); throw e; }
    keys.done(answers);
    return { late: Array.isArray(r.not_saved) ? r.not_saved.map(String) : [], again: r.again === true };
  },
};
