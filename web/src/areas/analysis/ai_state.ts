// 시험지 사진·PDF 올려 분석(항목 150) 화면 상태: 지금 보는 분석 하나(AIS) · 진행 확인(anaAiGet 3초마다, 공용 every) · 회전 보정 자동 올리기.
//   다른 화면에 갔다 오면 문항 입력을 열 때 같은 시험의 진행 중 분석(anaAiCheck open_run)을 찾아 이어 보인다(입시 waitJob 과 같은 생각).
//   서버 동작: supabase/functions/api/areas/analysis/ai.ts · ai_review.ts. 상태 이름은 0033 ai_runs.status.
import { api, ApiError, isDupUpload, putFile, saveCount } from "../../shared/core/api";
import type { Question } from "../../shared/core/paper_calc";
import { after, errMsg, every, loopAlive, toast, clearToast } from "../../shared/ui/ui";
import { can, type App } from "../../shell/app";
import { A, keyArgs, keyStr, onPaperInput } from "./state";
import { asFile, type Deg, rotatedFromUrl } from "./ai_image";

export interface Block { code: string; msg: string }
export type FieldState = "match" | "mismatch" | "unknown" | "conflict";
/** note = 판정 까닭(1차 지필 → 중간 · 시·도 이름을 떼고 같은 학교 등) · ok_by_teacher = 선생님이 같은 학교라고 확인 */
export interface FieldCheck { state: FieldState; cur: string | number; sheet: string | number | null; text: string; sheet_id?: number; reason?: string; note?: string; ok_by_teacher?: boolean }
export interface MetaCheck { fields: Record<string, FieldCheck>; mismatch: boolean; blocked: boolean; unknown: string[]; school_ok?: string }
/** ids: 줄마다 AI 문항 id(AI 메모를 id 로 찾음 · 사람이 더한 줄은 "") · cats: 줄마다 문항 범주(일반/교과·신경향·융합 — 확정 때 paper_questions.category) — 서버 exam_ai_run.ts Draft */
export interface Draft { questions: Question[]; comment: string; author: string; ids?: string[]; cats?: string[] }
export interface Run {
  id: number; status: string; /** full = 분석·총평까지 · hwpx = 한글 변환 전용 */ mode?: "full" | "hwpx"; school_id: number; school_year: number; subject: string; grade: number; semester: number; period: string;
  school: string; level: string; center_id: number; meta_check: MetaCheck | null; meta_choice: string; draft: Draft | null; draft_ver: number;
  paper_id: number | null; error: string; created_by: string; created_at: string;
}
export interface Job { id: string; kind: string; status: string; step: number; steps: number; message: string; error: string | null; started_at: string | null; now: string }
export interface Page { page_key: string; seq: number; status: string; rotate_cw: number | null; error: string; ea?: string; transcript?: Record<string, unknown> | null; transcript_edit?: Record<string, unknown> | null }
export interface AiInfo { info: { id: string; difficulty_reason: string; category: string; note: string; uncertain: string[] }[] | null; subject_check: string | null }
/** 스캔 PDF 바로 분석: 파일마다 AI 가 읽지 않은 쪽(missing) · 쪽 번호를 믿지 못함(untrusted) — 서버 exam_ai_pdf.ts pdfGaps */
export interface PdfGap { file: number; missing: number[]; pages: number | null; untrusted: boolean }
/** 앱 점검(서버 exam_ai_run.ts checksOf): 원문 응답 점검 · 배점 합계 · 분석 빠짐/겹침/목록에 없음 · 분석 뒤 원문이 고쳐졌는지 */
export interface Checks {
  read: { page: string; number: string; reason: string }[];
  points: { n: number; sum: number; known: number; missing: string[] };
  issues: { missing: string[]; dup: string[]; extra: string[] } | null;
  stale: boolean; items: number;
  /** 방향을 정하지 못한 쪽(AI 가 rotate_cw null) */ orient?: { page: string; note: string }[];
  /** 확정 전에 하나씩 확인해야 하는 것(서버 checksOf todo — anaAiConfirm acks) */ todo?: { key: string; text: string }[];
  /** 원문 점검 전체 수(read 는 화면용으로 줄인 것 — 넘치면 '외 n개') */ read_total?: number;
  /** ③ 응답 점검(허용 값이 아님 등 — 서버가 비우고 받은 칸) */ an_checks?: { id: string; number: string; reason: string }[];
  /** 세부 내용이 '~입니다 · ~합니다'로 끝나지 않은 문항 번호 */ tone?: string[];
  /** ③ 이 본 시험 범위 단원 · 표지의 시험 범위 글 */ scope_units?: string[]; cover_scope_text?: string;
}
/** up_stalled = 올리기가 멈춤(서버 시각으로 판정 — 총괄 결정 12) */
export interface GetRes { run: Run; ai: AiInfo | null; pages: Page[]; pdf_gaps?: PdfGap[]; job: Job | null; checks?: Checks | null; up_stalled?: boolean; now?: string }
/** AI 준비 상태: 과목 형식마다 막힘 · hwpx = 한글 변환 전용 · subjects = AI 대상 과목(빈 목록 = 모두) · set = 설정한 값(false 면 기본값 base) */
export interface Ready { basic: Block | null; english: Block | null; hwpx: Block | null; subjects: string[]; set: boolean; base: string[] }
const flat = (v: string) => v.replace(/\s+/g, "");
/** 과목이 AI 대상인지 — 서버 lib/exam_ai_cfg.ts subjectBlock 과 같은 판정·같은 글 */
export function subjectOff(subject: string): Block | null {
  const list = AIS.ready?.subjects ?? [];
  if (!subject || !list.length || list.some((n) => flat(subject).includes(flat(n)))) return null;
  return { code: "subject_off", msg: `이 작업공간의 AI 분석 대상 과목은 ${list.join("·")}입니다. '${subject}' 과목은 대상이 아니어서 AI 분석을 쓸 수 없습니다([내신 설정] › AI 대상 과목에서 바꿉니다).` };
}

export const AIS = {
  key: "", runId: 0, got: null as GetRes | null, err: "", stop: null as null | (() => void),
  /** 회전 보정을 올리는 중(같은 분석에 두 번 돌지 않게) */ rotating: 0,
  /** 회전 보정이 실패한 까닭(있으면 자동으로 다시 하지 않고 [다시 하기]를 기다린다) */ rotateErr: "",
  /** 확정 저장을 보내는 중(두 번 누름 막기) */ confirming: false,
  /** 다시 하기·취소 같은 서버 동작을 보내는 중(두 번 누름·확정과 겹침 막기) */ acting: false,
  /** 미스매칭 창을 이미 띄운 분석·판정(같은 판정에 창을 거듭 띄우지 않게) */ metaShown: "",
  ready: null as null | Ready, readyWs: "", readyBad: false,
  /** 쪽 방향 확인(상태 rotate): 쪽마다 고른 각도 · 작은 그림 주소 · 어느 분석의 것인지 */ rotPick: {} as Record<string, Deg>, thumbs: {} as Record<string, string>, rotRun: 0,
  /** 검수 화면에서 선생님이 확인했다고 누른 확인 거리(todo key) */ acks: new Set<string>(),
  /** 검수 초안(화면이 고치는 사본)과 그 번호 */ draft: null as Draft | null, draftVer: 0, saving: false,
  onMeta: null as null | ((app: App) => void),
  /** 확정 뒤 ④ 총평 작업을 기다리는 분석(끝나면 onSummary — 문항 입력을 다시 불러 총평 칸을 보인다) */ sumWait: 0, onSummary: null as null | ((app: App, g: GetRes) => void),
};
/** 지금 보는 분석이 검수 중인지(문항 입력 화면이 아래 표를 접음) */
export const inReview = (): boolean => !!AIS.runId && AIS.got?.run.status === "review";
export const OPEN = ["uploading", "orienting", "rotate", "reading", "meta", "analyzing", "review"];
export const runKey = (r: Run) => ({ school_id: r.school_id, school_year: r.school_year, subject: r.subject, grade: r.grade, semester: r.semester, period: r.period });

const readyOf = (r: Ready): Ready => ({ basic: r.basic, english: r.english, hwpx: r.hwpx ?? null, subjects: r.subjects ?? [], set: !!r.set, base: r.base ?? [] });
/** AI 준비 상태(과목 형식마다) — 작업공간마다 한 번 */
export async function loadReady(app: App): Promise<void> {
  if (AIS.readyWs === app.ws) return;
  AIS.readyWs = app.ws;
  const ws = app.ws;
  try { const r = await api<Ready>("anaAiReady", {}); AIS.ready = readyOf(r); AIS.readyBad = false; } catch {
    // 못 받으면 15초 뒤 다시(전에는 화면을 새로 열 때까지 '확인하는 중…' 에 머묾 — 검수 Rv267Km6)
    AIS.ready = null; AIS.readyBad = true;
    after(15_000, () => { if (AIS.readyWs === ws && AIS.readyBad) { AIS.readyWs = ""; app.redraw(); } });
  }
  app.redraw();
}

/** 다른 메뉴에 다녀온 뒤 준비 상태 · AI 대상 과목을 뒤에서 새로 받는다(보이던 것은 두고 바꿈. 못 받으면 그대로) */
export async function againReady(app: App): Promise<void> {
  const ws = app.ws, n = saveCount();
  if (!AIS.ready || AIS.readyWs !== ws) return; // 아직 받지 않았거나 받는 중: loadReady 가 받는다
  try {
    const r = await api<Ready>("anaAiReady", {});
    if (AIS.readyWs !== ws || !AIS.ready) return;
    if (saveCount() !== n) return againReady(app);
    AIS.ready = readyOf(r); app.redraw();
  } catch { /* 보이던 것 그대로 */ }
}

export function resetAi(): void {
  AIS.stop?.();
  Object.assign(AIS, { runId: 0, got: null, err: "", stop: null, rotating: 0, rotateErr: "", confirming: false, metaShown: "", sumWait: 0, draft: null, draftVer: 0, saving: false, acks: new Set<string>(), rotRun: 0, rotPick: {}, thumbs: {} });
}

/** 문항 입력을 연 시험(keyStr)의 진행 중 분석 찾기(입력 권한만 — 열람은 anaAiCheck 를 부를 수 없음) */
export async function findRun(app: App): Promise<void> {
  const key = keyStr();
  if (!key || AIS.key === key) return;
  resetAi(); AIS.key = key;
  if (!can(app, "analysis", "editor")) return;
  try {
    const r = await api<{ open_run: { id: number } | null; sum_run?: { id: number; cut: boolean } | null }>("anaAiCheck", keyArgs());
    if (AIS.key !== key) return;
    if (r.open_run) follow(app, r.open_run.id);
    // 확정한 뒤 총평만 실패한 분석: 화면을 다시 열어도 까닭과 [총평 다시]가 보이게(홈 할 일 '실패한 AI 작업'이 여기로 온다)
    else if (r.sum_run) { follow(app, r.sum_run.id); if (r.sum_run.cut) AIS.sumWait = r.sum_run.id; }
  } catch { /* 열쇠가 맞지 않는 등 — 분석 카드 없이 */ }
}

/** 분석 하나를 따라 보기 시작(진행 확인 3초마다) */
export function follow(app: App, runId: number): void {
  if (AIS.runId !== runId) { resetAi(); AIS.runId = runId; AIS.key = keyStr(); }
  // 바로 한 번 묻고, 계속 물어야 할 때만 3초 주기를 켠다 — 첫 답이 이미 멈춤(실패 · 사람 기다림)이면 주기가 한 번 더 묻지 않게(항목 150 뒤속 12-22)
  void tick(app).then((go) => { if (go && AIS.runId === runId && !loopAlive(AIS.stop)) AIS.stop = every(3000, () => tick(app)); });
}

/** 다른 메뉴에 다녀와 같은 시험을 다시 봄: 그사이 다른 분이 시작 · 취소한 분석과 고친 초안을 받는다. 보이던 카드와 [확인함]은 두고 바꾸고,
 *  저장되지 않은 내 초안(mine)은 덮지 않는다 */
export async function backToRun(app: App, mine: () => boolean): Promise<void> {
  const key = keyStr(), id = AIS.runId;
  if (!key || AIS.key !== key || AIS.acting || AIS.confirming || AIS.rotating || AIS.sumWait) return;
  if (id && AIS.got && OPEN.includes(AIS.got.run.status)) {
    const go = await tick(app, false, mine);
    if (AIS.runId !== id || AIS.key !== key) return;
    if (go && !loopAlive(AIS.stop)) AIS.stop = every(3000, () => tick(app));
    if (AIS.got?.run.status !== "cancelled") return;
  }
  AIS.key = ""; void findRun(app);
}

/** 진행 확인 한 번. 사람을 기다리는 상태(검수·미스매칭)나 끝난 상태면 멈춘다(false). mine = 저장되지 않은 내 초안이 있음(받은 초안으로 덮지 않는다) */
export async function tick(app: App, withText = false, mine = () => false): Promise<boolean> {
  const id = AIS.runId;
  if (!id) return false;
  try {
    const g = await api<GetRes>("anaAiGet", { run_id: id, with_text: withText });
    if (AIS.runId !== id) return false;
    AIS.got = g; AIS.err = "";
    if (g.run.draft && (AIS.draft === null || g.run.draft_ver > AIS.draftVer && !AIS.saving && !mine())) { AIS.draft = structuredClone(g.run.draft); AIS.draftVer = g.run.draft_ver; }
    const st = g.run.status, busy = !!g.job && ["queued", "running"].includes(g.job.status);
    if (st !== "rotate") AIS.rotateErr = "";
    // 'rotate': 선생님이 각도를 확인한 뒤 [이 방향으로 읽기](rotateUp) — 자동으로 돌리지 않는다(총괄 ㉳). 고를 각도는 AI 값(null 은 0)으로 채워 둠
    if (st === "rotate" && AIS.rotRun !== id) { AIS.rotRun = id; AIS.rotPick = Object.fromEntries(g.pages.map((p) => [p.page_key, (p.rotate_cw ?? 0) as Deg])); AIS.thumbs = {}; }
    // 미스매칭 창은 고칠 수 있는 분(내신 분석 편집)에게만 — 보기 권한은 단추마다 403 이라 띄우지 않는다(권한·UX 교차 점검 보완 1)
    // 그 시험의 문항 입력을 보고 있을 때만 — 이 확인은 다른 메뉴로 옮겨도 도는데, 옮긴 화면 위에 창이 저절로 떴다(할 일 142번). 돌아오면 backToRun 이 다시 확인해 연다
    if (st === "meta" && !busy && onPaperInput() && AIS.key === keyStr() && can(app, "analysis", "editor") && AIS.metaShown !== `${id}:${JSON.stringify(g.run.meta_check)}`) {
      AIS.metaShown = `${id}:${JSON.stringify(g.run.meta_check)}`;
      AIS.onMeta?.(app);
    }
    if (st === "confirmed" && AIS.sumWait === id && !busy) { AIS.sumWait = 0; AIS.onSummary?.(app, g); }
    app.redraw();
    if (st === "rotate" && !busy) return false; // 선생님 확인을 기다림(진행 확인을 쉰다 — 누르면 rotateUp 이 다시 켬)
    if (st === "uploading" && g.up_stalled) return false;
    // 멈춤: 작업이 실패했거나, 작업은 끝났는데 분석에 까닭(error)이 남은 때(① 쪽 방향 · ② 글자 읽기에서 쪽 하나라도 실패하면 작업은 'done' 으로 끝나고
    // 상태는 orienting/reading 그대로 — 예전에는 여기서 3초마다 끝없이 다시 물었다. 화면은 까닭과 [다시 하기]를 보임(ai_view progress))
    const stopped = g.job?.status === "failed" || (!busy && !!g.run.error);
    return busy || ["uploading", "orienting", "rotate", "reading", "analyzing"].includes(st) && !stopped;
  } catch (e) {
    if (AIS.runId !== id) return false;
    AIS.err = errMsg(e); app.redraw();
    return !(e instanceof ApiError && [403, 404].includes(e.status));
  }
}

/** 시험지 올리기가 멈췄는지(올리는 창을 닫았거나 연결이 끊김) — 서버 시각으로 판정한 anaAiGet up_stalled(PC 시계가 틀려도 같음 — 총괄 결정 12) */
export const upStalled = (r: Run): boolean => r.status === "uploading" && AIS.got?.run.id === r.id && !!AIS.got.up_stalled;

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
    clearToast("돌린 쪽 그림을 올리지 못했습니다"); // 다시 하기가 성공하면 앞의 실패 알림을 접음
    if (AIS.runId === id) follow(app, id); // 올리는 사이 다른 시험으로 옮겼으면 그 화면에 이 분석을 띄우지 않는다(돌아오면 findRun 이 찾는다)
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
  if (AIS.acting) return false;
  AIS.acting = true; app.redraw();
  try {
    await api(action, { run_id: AIS.runId, ...body });
    if (done) toast(done, "ok");
    follow(app, AIS.runId);
    return true;
  } catch (e) { toast(errMsg(e), "bad"); return false; } finally { AIS.acting = false; app.redraw(); }
}

/** 이 분석이 지금 조건 줄의 시험과 같은 열쇠인지 */
export const sameKey = (r: Run): boolean => r.school_id === A.school && r.school_year === A.year && r.subject === A.subject && r.grade === A.grade && r.semester === A.sem && r.period === A.period;
