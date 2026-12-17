// 시험지로 AI 분석(항목 150) 화면 상태: 지금 보는 분석 하나(AIS) · 진행 확인(anaAiGet 3초마다, 공용 every) · 회전 보정 자동 올리기.
//   다른 화면에 갔다 오면 문항 입력을 열 때 같은 시험의 진행 중 분석(anaAiCheck open_run)을 찾아 이어 보인다(입시 waitJob 과 같은 생각).
//   서버 동작: supabase/functions/api/areas/analysis/ai.ts · ai_review.ts. 상태 이름은 0033 ai_runs.status.
import { api, ApiError, isDupUpload, putFile } from "../../shared/core/api";
import type { Question } from "../../shared/core/paper_calc";
import { after, errMsg, every, loopAlive, toast } from "../../shared/ui/ui";
import { can, type App } from "../../shell/app";
import { A, keyArgs, keyStr } from "./state";
import { asFile, type Deg, rotatedFromUrl } from "./ai_image";

export interface Block { code: string; msg: string }
export type FieldState = "match" | "mismatch" | "unknown" | "conflict";
export interface FieldCheck { state: FieldState; cur: string | number; sheet: string | number | null; text: string; sheet_id?: number; reason?: string }
export interface MetaCheck { fields: Record<string, FieldCheck>; mismatch: boolean; blocked: boolean; unknown: string[] }
/** ids: 줄마다 AI 문항 id(AI 메모를 id 로 찾음 · 사람이 더한 줄은 "") — 서버 exam_ai_run.ts Draft */
export interface Draft { questions: Question[]; comment: string; author: string; ids?: string[] }
export interface Run {
  id: number; status: string; school_id: number; school_year: number; subject: string; grade: number; semester: number; period: string;
  school: string; level: string; center_id: number; meta_check: MetaCheck | null; meta_choice: string; draft: Draft | null; draft_ver: number;
  paper_id: number | null; error: string; created_by: string; created_at: string;
}
export interface Job { id: string; kind: string; status: string; step: number; steps: number; message: string; error: string | null; started_at: string | null; now: string }
export interface Page { page_key: string; seq: number; status: string; rotate_cw: number | null; error: string; transcript?: Record<string, unknown> | null; transcript_edit?: Record<string, unknown> | null }
export interface AiInfo { info: { id: string; difficulty_reason: string; category: string; note: string; uncertain: string[] }[] | null; subject_check: string | null }
/** 스캔 PDF 바로 분석: 파일마다 AI 가 읽지 않은 쪽(missing) · 쪽 번호를 믿지 못함(untrusted) — 서버 exam_ai_pdf.ts pdfGaps */
export interface PdfGap { file: number; missing: number[]; pages: number | null; untrusted: boolean }
/** 앱 점검(서버 exam_ai_run.ts checksOf): 원문 응답 점검 · 배점 합계 · 분석 빠짐/겹침/목록에 없음 · 분석 뒤 원문이 고쳐졌는지 */
export interface Checks {
  read: { page: string; number: string; reason: string }[];
  points: { n: number; sum: number; known: number; missing: string[] };
  issues: { missing: string[]; dup: string[]; extra: string[] } | null;
  stale: boolean; items: number;
  /** 총평을 쓴 뒤 표를 고쳤음 */ summary_stale?: boolean;
  /** 방향을 정하지 못한 쪽(AI 가 rotate_cw null) */ orient?: { page: string; note: string }[];
  /** 확정 전에 하나씩 확인해야 하는 것(서버 checksOf todo — anaAiConfirm acks) */ todo?: { key: string; text: string }[];
}
export interface GetRes { run: Run; ai: AiInfo | null; pages: Page[]; pdf_gaps?: PdfGap[]; job: Job | null; checks?: Checks | null }

export const AIS = {
  key: "", runId: 0, got: null as GetRes | null, err: "", stop: null as null | (() => void),
  /** 회전 보정을 올리는 중(같은 분석에 두 번 돌지 않게) */ rotating: 0,
  /** 회전 보정이 실패한 까닭(있으면 자동으로 다시 하지 않고 [다시 하기]를 기다린다) */ rotateErr: "",
  /** 확정 저장을 보내는 중(두 번 누름 막기) */ confirming: false,
  /** 미스매칭 창을 이미 띄운 분석·판정(같은 판정에 창을 거듭 띄우지 않게) */ metaShown: "",
  ready: null as null | { basic: Block | null; english: Block | null }, readyWs: "", readyBad: false,
  /** 쪽 방향 확인(상태 rotate): 쪽마다 고른 각도 · 작은 그림 주소 · 어느 분석의 것인지 */ rotPick: {} as Record<string, Deg>, thumbs: {} as Record<string, string>, rotRun: 0,
  /** 검수 화면에서 선생님이 확인했다고 누른 확인 거리(todo key) */ acks: new Set<string>(),
  /** 검수 초안(화면이 고치는 사본)과 그 번호 */ draft: null as Draft | null, draftVer: 0, saving: false,
  onMeta: null as null | ((app: App) => void),
};
/** 지금 보는 분석이 검수 중인지(문항 입력 화면이 아래 표를 접음) */
export const inReview = (): boolean => !!AIS.runId && AIS.got?.run.status === "review";
export const OPEN = ["uploading", "orienting", "rotate", "reading", "meta", "analyzing", "review"];
export const runKey = (r: Run) => ({ school_id: r.school_id, school_year: r.school_year, subject: r.subject, grade: r.grade, semester: r.semester, period: r.period });

/** AI 준비 상태(과목 형식마다) — 작업공간마다 한 번 */
export async function loadReady(app: App): Promise<void> {
  if (AIS.readyWs === app.ws) return;
  AIS.readyWs = app.ws;
  const ws = app.ws;
  try { const r = await api<{ basic: Block | null; english: Block | null }>("anaAiReady", {}); AIS.ready = { basic: r.basic, english: r.english }; AIS.readyBad = false; } catch {
    // 못 받으면 15초 뒤 다시(전에는 화면을 새로 열 때까지 '확인하는 중…' 에 머묾 — 검수 Rv267Km6)
    AIS.ready = null; AIS.readyBad = true;
    after(15_000, () => { if (AIS.readyWs === ws && AIS.readyBad) { AIS.readyWs = ""; app.redraw(); } });
  }
  app.redraw();
}

export function resetAi(): void {
  AIS.stop?.();
  Object.assign(AIS, { runId: 0, got: null, err: "", stop: null, rotating: 0, rotateErr: "", confirming: false, metaShown: "", draft: null, draftVer: 0, saving: false, acks: new Set<string>(), rotRun: 0, rotPick: {}, thumbs: {} });
}

/** 문항 입력을 연 시험(keyStr)의 진행 중 분석 찾기(입력 권한만 — 열람은 anaAiCheck 를 부를 수 없음) */
export async function findRun(app: App): Promise<void> {
  const key = keyStr();
  if (!key || AIS.key === key) return;
  resetAi(); AIS.key = key;
  if (!can(app, "analysis", "editor")) return;
  try {
    const r = await api<{ open_run: { id: number } | null }>("anaAiCheck", keyArgs());
    if (AIS.key === key && r.open_run) follow(app, r.open_run.id);
  } catch { /* 열쇠가 맞지 않는 등 — 분석 카드 없이 */ }
}

/** 분석 하나를 따라 보기 시작(진행 확인 3초마다) */
export function follow(app: App, runId: number): void {
  if (AIS.runId !== runId) { resetAi(); AIS.runId = runId; AIS.key = keyStr(); }
  void tick(app);
  if (!loopAlive(AIS.stop)) AIS.stop = every(3000, () => tick(app));
}

/** 진행 확인 한 번. 사람을 기다리는 상태(검수·미스매칭)나 끝난 상태면 멈춘다(false) */
export async function tick(app: App, withText = false): Promise<boolean> {
  const id = AIS.runId;
  if (!id) return false;
  try {
    const g = await api<GetRes>("anaAiGet", { run_id: id, with_text: withText });
    if (AIS.runId !== id) return false;
    AIS.got = g; AIS.err = "";
    if (g.run.draft && (AIS.draft === null || g.run.draft_ver > AIS.draftVer && !AIS.saving)) { AIS.draft = structuredClone(g.run.draft); AIS.draftVer = g.run.draft_ver; }
    const st = g.run.status, busy = !!g.job && ["queued", "running"].includes(g.job.status);
    if (st !== "rotate") AIS.rotateErr = "";
    // 'rotate': 선생님이 각도를 확인한 뒤 [이 방향으로 읽기](rotateUp) — 자동으로 돌리지 않는다(총괄 ㉳). 고를 각도는 AI 값(null 은 0)으로 채워 둠
    if (st === "rotate" && AIS.rotRun !== id) { AIS.rotRun = id; AIS.rotPick = Object.fromEntries(g.pages.map((p) => [p.page_key, (p.rotate_cw ?? 0) as Deg])); AIS.thumbs = {}; }
    if (st === "meta" && !busy && AIS.metaShown !== `${id}:${JSON.stringify(g.run.meta_check)}`) {
      AIS.metaShown = `${id}:${JSON.stringify(g.run.meta_check)}`;
      AIS.onMeta?.(app);
    }
    app.redraw();
    if (st === "rotate" && !busy) return false; // 선생님 확인을 기다림(진행 확인을 쉰다 — 누르면 rotateUp 이 다시 켬)
    if (st === "uploading" && upStalled(g.run)) return false;
    return busy || ["uploading", "orienting", "rotate", "reading", "analyzing"].includes(st) && !(g.job?.status === "failed");
  } catch (e) {
    if (AIS.runId !== id) return false;
    AIS.err = errMsg(e); app.redraw();
    return !(e instanceof ApiError && [403, 404].includes(e.status));
  }
}

/** 시험지 올리기가 멈춘 것으로 보는 시간(올리는 창을 닫았거나 연결이 끊김 — 서버에는 올리기 단계 작업이 없어 화면이 시간으로 판단) */
const UP_STALL_MS = 10 * 60 * 1000;
export const upStalled = (r: Run): boolean => r.status === "uploading" && Date.now() - Date.parse(r.created_at) > UP_STALL_MS;

/** 회전 보정 실패 뒤 [다시 하기] */
export function retryRotate(app: App): void {
  AIS.rotateErr = "";
  void rotateUp(app, AIS.runId);
}

/** 회전 보정: 선생님이 확인한 각도(rotPick — anaAiRotate rotations)로 돌릴 쪽 주소를 받아 브라우저가 돌린 그림을 올리고 [글자 읽기]를 시작. 실패하면 멈추고 [다시 하기]를 기다린다 */
export async function rotateUp(app: App, id: number): Promise<void> {
  if (AIS.rotating === id) return;
  AIS.rotating = id; AIS.rotateErr = ""; app.redraw();
  try {
    const s = await api<{ pages: { page_key: string; rotate_cw: Deg; url: string }[] }>("anaAiRotate", { run_id: id, step: "sign", rotations: AIS.rotPick });
    for (const p of s.pages) {
      const v = await api<{ url: string }>("anaAiImage", { run_id: id, page_key: p.page_key, which: "image" });
      // [다시 하기]면 지난번에 올라간 쪽은 저장소가 '이미 있음'(409, 또는 400 + 본문 409·Duplicate — isDupUpload)으로 거절한다 — 올라간 것으로 보고 넘어간다(크기는 step done 이 확인)
      try { await putFile(p.url, asFile(await rotatedFromUrl(v.url, p.rotate_cw), `${p.page_key}_r.jpg`)); } catch (e) {
        if (!isDupUpload(e)) throw e;
      }
    }
    await api("anaAiRotate", { run_id: id, step: "done" });
    follow(app, id);
  } catch (e) {
    if (AIS.runId === id) {
      AIS.rotateErr = `돌린 쪽 그림을 올리지 못했습니다: ${errMsg(e)}`;
      AIS.stop?.(); AIS.stop = null;
      toast(AIS.rotateErr, "bad");
      app.redraw();
    }
  } finally { if (AIS.rotating === id) AIS.rotating = 0; app.redraw(); }
}

/** 서버 동작 하나를 부르고 진행 확인을 다시 켠다(다시 하기·취소 등) */
export async function act(app: App, action: string, body: Record<string, unknown>, done = ""): Promise<boolean> {
  try {
    await api(action, { run_id: AIS.runId, ...body });
    if (done) toast(done, "ok");
    follow(app, AIS.runId);
    return true;
  } catch (e) { toast(errMsg(e), "bad"); return false; }
}

/** 이 분석이 지금 조건 줄의 시험과 같은 열쇠인지 */
export const sameKey = (r: Run): boolean => r.school_id === A.school && r.school_year === A.year && r.subject === A.subject && r.grade === A.grade && r.semester === A.sem && r.period === A.period;
