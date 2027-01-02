// 입시 › 예상질문(선생님 화면) — 상태·서버 응답 모양·불러오기·만들기·초기화. 6-10. 화면은 iqview.ts, 목록 칸은 iqlist.ts.
//   원본(과학고 사이트): 예상 면접 질문 연습 창(답변 확인) · 목록의 [생성] · '○○ 예상질문 전체 초기화'. 만들기·초기화는 관리만(서버도 막음).
//   AI 는 서버에서만 돈다. 누를 때마다 요청 번호(req)를 만들어 보내 같은 요청이 두 번 가도 작업은 하나(요금 한 번).
import { api, ApiError } from "../../shared/core/api";
import { ask, errMsg, every, toast } from "../../shared/ui/ui";
import type { App } from "../../shell/app";
import type { AnnotView } from "./annot_layout";
import { label } from "./state";
import type { AiBlock } from "./ailock";
import { UNASSIGNED } from "./fowords";
import { stuSlot } from "../../shell/stuslot";

export type IqKind = "ps" | "record";
export const IQ_KO: Record<IqKind, string> = { ps: "자소서", record: "생기부" };
/** 생기부 기반 예상질문의 기준(항목 116 (나), 작업공간 A 만): '' = 과학고용(3학년 1학기까지 생기부) · 'gifted' = 영재학교용(2학년 2학기까지 생기부).
 *  두 기준 묶음은 따로 있고(서로 덮지 않음) 학생 답·첨삭·초기화·인쇄도 묶음을 따른다. 작업공간 B·자소서 기반은 늘 '' */
export type IqBasis = "" | "gifted";
export const BASIS_KO: Record<IqBasis, string> = { "": "과학고용", gifted: "영재학교용" };
export interface IqQ { qNum: string; mainCategory: string; subCategory: string; subTitle: string; mainQuestion: string; intention: string; tailQuestions: string[]; title: string }
export interface IqSet { kind: IqKind; basis: IqBasis; questions: IqQ[]; model: string; created_at: string; by_name: string }
export interface IqAns { kind: IqKind; basis: IqBasis; title: string; answer: string; updated_at: string }
/** 답 첨삭(6-14, 문서 65): 표 admission.interview_annotations 와 같은 칸. ver = 고칠 때마다 1씩(고치기·지우기에 보내 409 보호). 화면은 iqannot.ts */
export interface IqAnnot extends AnnotView { id: number; kind: IqKind; basis: IqBasis; question_title: string; ver: number; created_at?: string }
/** 기준 고르기 한 칸(서버 iqBases): 지원했는지 · 지금 만들 수 없으면 까닭(무엇이 없는지).
 *  school·ps_status·ps_why = 자소서 기반도 나뉠 때(두 학교 학생, 항목 116)만: 그 기준 학교 · 그 학교 자소서 상태 · 자소서 기반을 못 만드는 까닭 */
export interface IqBaseOpt { basis: IqBasis; ko: string; stage: string; stage_ko: string; applied: boolean; why: string; school?: string; ps_status?: string; ps_why?: string }
export interface IqResp {
  student: { id: string; name: string; name_no: number; same_tag?: string; school_name: string; center_id: number | null };
  track_id: number; school_year: number; track_status: string; student_status: string; target: string; essay_status: string;
  sets: IqSet[]; answers: IqAns[]; jobs: { id: string; kind: IqKind; basis: IqBasis }[]; ready: Record<IqKind, string>; ai_ready: boolean; missing: string[];
  annotations?: IqAnnot[];
  /** 작업공간 A 만(B 는 null) */
  /** ps_split = 자소서 기반도 같은 기준으로 나뉨(영재학교·과학고 자소서를 둘 다 쓰는 학생) */
  bases?: { list: IqBaseOpt[]; default: IqBasis; ps_split?: boolean } | null;
}
export interface IqJob { id: string; status: string; message: string; error: string | null; kind: IqKind; basis: IqBasis; count: number | null }

export const Q = {
  tid: 0, data: null as IqResp | null, err: "", busy: "",
  /** 불러오는 중인 등록 번호(0 = 없음) · 요청 번호(늦게 온 앞 응답은 버림, 검수 Es150 — 자소서 essaystate 와 같은 꼴) */
  loadingTid: 0, seq: 0,
  /** 불러온 횟수(만들기·초기화 뒤 늘어남 — 목록 예상질문 칸이 이것을 보고 새로 받음) */
  loads: 0,
  /** 보고 있는 종류 · 생기부 기반 기준(작업공간 A) · 고른 질문(제목) */
  kind: "ps" as IqKind, basis: "" as IqBasis, sel: "",
  /** 목록 [답 확인]이 고른 종류·기준과 그 등록 번호 — 그 등록을 불러올 때 이것으로 연다(누르는 횟수 줄이기, 품질 E4).
   *  등록 번호를 함께 두어, 앞서 연 다른 학생의 응답이 늦게 와도 이 선택을 가져가거나 덮지 않는다(입시 둘러보기 117 — 시험 흔들림에서 찾음) */
  want: "" as "" | IqKind, wantBasis: null as IqBasis | null, wantTid: 0,
  /** 돌고 있는 만들기 작업(묶음마다 하나 — 열쇠 jobKey) */
  jobs: {} as Partial<Record<string, { id: string; msg: string; stop: () => void }>>,
};
/** 이 종류가 기준을 나누는가: 작업공간 A 생기부 기반 · 두 학교 학생의 자소서 기반(항목 116 — 고른 기준 하나를 두 종류가 같이 씀, 학교를 두 번 고르지 않음) */
export const split = (k: IqKind): boolean => !!Q.data?.bases && (k === "record" || !!Q.data.bases.ps_split);
/** 지금 보는 기준(나누지 않으면 '') */
export const bOf = (k: IqKind): IqBasis => (split(k) ? Q.basis : "");
export const jobKey = (k: IqKind, b: IqBasis): string => (b ? `${k}_${b}` : k);
/** 묶음 이름(안내 글): '자소서' · '생기부(영재학교용)' · '생기부(과학고용)' · 작업공간 B '생기부' — 서버 setKo 와 같은 글 */
export const setKo = (k: IqKind, b: IqBasis = bOf(k)): string => (split(k) ? `${IQ_KO[k]}(${BASIS_KO[b]})` : IQ_KO[k]);
export const setOf = (k: IqKind, b: IqBasis = bOf(k)): IqSet | undefined => Q.data?.sets.find((s) => s.kind === k && (s.basis ?? "") === b);
export const answerOf = (k: IqKind, title: string, b: IqBasis = bOf(k)): IqAns | undefined => Q.data?.answers.find((a) => a.kind === k && (a.basis ?? "") === b && a.title === title);
/** 이 질문 학생 답에 단 첨삭(6-14 — 없으면 빈 목록) */
export const annotsOf = (k: IqKind, title: string): IqAnnot[] => (Q.data?.annotations ?? []).filter((a) => a.kind === k && (a.basis ?? "") === bOf(k) && a.question_title === title);
/** 지금 묶음을 만들 수 없는 까닭(나뉘면 기준마다 — 생기부 기반은 그 학기 생기부, 자소서 기반은 그 학교 자소서 최종 제출) */
export const readyWhy = (k: IqKind): string => whyOf(Q.data, k, split(k) ? Q.basis : null);
/** b = 기준(나뉘지 않는 묶음은 null) — 목록 [질문 만들기](iqlist.ts)도 같은 까닭을 쓴다 */
export function whyOf(d: IqResp | null, k: IqKind, b: IqBasis | null): string {
  const o = b === null ? undefined : d?.bases?.list.find((x) => x.basis === b);
  return o ? (k === "record" ? o.why : o.ps_why ?? "") : d?.ready[k] ?? "";
}
/** AI 키 없음 · 이 종류의 지시문 없음(서버 응답 ai_ready · missing) */
export function iqBlock(d: IqResp, k: IqKind): AiBlock | null {
  const miss = d.missing.filter((n) => n.includes(`${IQ_KO[k]} 기반`));
  if (!d.ai_ready) return { code: "ai_off", msg: "" };
  return miss.length ? { code: "prompt_missing", msg: `AI 지시문이 아직 없습니다(${miss.join(", ")}). 원장님이 면접 › 면접 설정 › AI 지시문에서 넣으면 만들 수 있습니다.`, keys: ["iq_ps"] } : null;
}
export const AI_OFF = "AI 키가 아직 없어 만들 수 없습니다. 원장님이 서버 설정에 직접 넣으면 쓸 수 있습니다.";
/** 지금 이 묶음을 만들 수 없는 까닭 한 줄("" = 만들 수 있음) — 우선순위는 학생 화면 안내 줄과 같다 */
export const blockedBy = (d: IqResp, k: IqKind, b: IqBasis | null): string => {
  const ai = iqBlock(d, k);
  return !openOf(d) ? CLOSED : k === "ps" && d.target === UNASSIGNED ? NO_TARGET : whyOf(d, k, b) || (ai ? ai.msg || AI_OFF : "");
};
export const CLOSED = "입시를 끝냈거나 명단에서 뺀 학생이라 볼 수만 있습니다.", NO_TARGET = "지원학교가 미정입니다. 지원·합격 › 지원 결과 표의 [고치기]에서 정해 주세요.";
/** 처음 만들기 확인 글(학생 화면 · 목록이 같은 글). b = 기준(나뉘지 않으면 null) */
export function makeAsk(d: IqResp, k: IqKind, b: IqBasis | null): string {
  const o = b === null ? undefined : d.bases?.list.find((x) => x.basis === b);
  const src = !o ? `${IQ_KO[k]} 내용으로` : k === "ps" ? `${o.school || BASIS_KO[o.basis]} 자소서로` : `${o.stage_ko} 생기부로`;
  return `${src} AI 예상질문을 만듭니다(AI 요금이 듭니다).${o ? ` 다른 기준(${BASIS_KO[o.basis ? "" : "gifted"]}) 예상질문은 바뀌지 않습니다.` : ""} 실행하시겠습니까?`;
}
/** 처음 볼 기준: 생기부 기반 묶음이 하나뿐이면 그것, 아니면 서버가 정한 기본(영재학교만 지원 = 영재학교용) */
function firstBasis(d: IqResp): IqBasis {
  const rec = d.sets.filter((s) => s.kind === "record");
  return rec.length === 1 ? rec[0].basis ?? "" : d.bases?.default ?? "";
}
/** 처음 볼 종류(목록에서 종류를 고르지 않고 열 때): 질문이 있는 쪽 먼저 — 자소서 기반이 있으면 자소서, 없고 생기부 기반이 있으면 생기부, 둘 다 없으면 자소서.
 *  역할과 상관없이 같다(입시 둘러보기 117 — 빈 탭이 먼저 열려 한 번 더 누르던 것) */
function firstKind(d: IqResp): IqKind {
  if (d.sets.some((s) => s.kind === "ps")) return "ps";
  return d.sets.some((s) => s.kind === "record") ? "record" : "ps";
}
const total = (d: IqResp): number => d.sets.reduce((a, s) => a + s.questions.length, 0);
/** 지금 질문 묶음 중 학생이 답을 쓴 질문 수(빈 답 제외) */
export const answered = (k: IqKind): number => (setOf(k)?.questions ?? []).filter((q) => (answerOf(k, q.title)?.answer ?? "").trim()).length;
/** 링크를 이 탭에서 여는 누름인지(Ctrl·⌘·Shift·Alt 누름·왼쪽 아닌 단추 = 새 탭·새 창 → 이 탭에 고른 상태를 남기지 않음, PR #143 확인 검수 낮음) */
export const sameTab = (e: Event): boolean => { const m = e as MouseEvent; return !(m.ctrlKey || m.metaKey || m.shiftKey || m.altKey || m.button !== 0); };
/** 목록의 [답 확인]: 누른 칸의 종류(생기부 기반·자소서 기반)·기준으로 바로 연다. 이미 연 학생이면 바로 바꾸고, 아니면 불러올 때 쓴다.
 *  다른 학생을 불러오는 중이면(그 응답이 와서 지금 학생을 바꿀 수 있음) 바로 바꾸지 않고 불러올 때 쓴다 */
export function openKind(tid: number, k: IqKind, b: IqBasis | null = null): void {
  if (Q.tid === tid && (!Q.loadingTid || Q.loadingTid === tid)) Object.assign(Q, { kind: k, sel: "", ...(b !== null ? { basis: b } : {}) });
  else Object.assign(Q, { want: k, wantBasis: b, wantTid: tid });
}
const dropWant = (): void => { Object.assign(Q, { want: "", wantBasis: null, wantTid: 0 }); };
const openOf = (d: IqResp | null): boolean => d?.track_status === "active" && d?.student_status === "active";
export const open = (): boolean => openOf(Q.data);

/** 돌려주는 값 = 이 요청으로 새로 받았는지(못 받았거나 그사이 다른 요청이 나갔으면 false — [인쇄] · [PDF로 저장]이 옛 종이를 내보내지 않게) */
export async function load(app: App, tid: number): Promise<boolean> {
  let ok = false;
  const my = ++Q.seq;
  Q.loadingTid = tid;
  if (Q.wantTid && Q.wantTid !== tid) dropWant(); // 다른 학생을 열러 감 → 앞서 고른 종류는 버림(나중에 그 학생을 열 때 남지 않게)
  try {
    const d = await api<IqResp>("admIqGet", { track_id: tid });
    if (my !== Q.seq) return false; // 그사이 다른 요청이 나감 → 이 응답은 버림
    const w = Q.wantTid === tid ? { kind: Q.want || firstKind(d), basis: Q.wantBasis } : null; // 이 학생에게 고른 종류만 쓴다
    if (Q.tid !== tid) { stopAll(); Object.assign(Q, { sel: "", kind: w?.kind ?? firstKind(d), basis: w?.basis ?? firstBasis(d) }); }
    else if (w) Object.assign(Q, { sel: "", kind: w.kind, ...(w.basis !== null ? { basis: w.basis } : {}) });
    if (w) dropWant();
    if (Q.tid === tid && Q.data && total(Q.data) !== total(d)) stuSlot.changed?.(d.student.id); // 만들기 · 삭제 뒤: 탭 이름 아래 '질문 N개'도 새로(만들기는 서버에서 끝나 저장 수로는 모른다)
    Q.tid = tid; Q.data = d; Q.err = ""; Q.loads++; ok = true;
    for (const j of d.jobs) if (!Q.jobs[jobKey(j.kind, j.basis ?? "")]) watch(app, j.kind, j.basis ?? "", j.id);
  } catch (e) {
    if (my !== Q.seq) return false;
    if (Q.tid !== tid) { stopAll(); Object.assign(Q, { tid, data: null, sel: "" }); }
    if (Q.wantTid === tid) dropWant(); // 못 불러왔으면 고른 종류도 버린다(다음에 다른 학생을 열 때 남지 않게, PR #143 검수 낮음 2)
    Q.err = errMsg(e);
  }
  Q.loadingTid = 0;
  app.redraw();
  return ok;
}
/** [다시 시도]: 오류를 지우고 그 등록을 다시 부른다 */
export function retry(app: App, tid: number): void { Q.err = ""; void load(app, tid); app.redraw(); }
function stopAll(): void { for (const j of Object.values(Q.jobs)) j?.stop(); Q.jobs = {}; }

/** 지금 열려 있는 것이 이 등록인지(다른 학생을 불러오는 중이면 아님) */
const openIs = (tid: number): boolean => Q.tid === tid && (!Q.loadingTid || Q.loadingTid === tid);
/** 만들기(원본 [생성]): 처음이면 '실행할지', 이미 있으면 '바뀌고 되돌릴 수 없음·요금 한 번 더'를 묻고 나서만 서버로 보낸다 */
export async function start(app: App, kind: IqKind): Promise<void> {
  if (Q.busy) return; // 만들기·초기화 응답을 기다리는 중에는 새로 보내지 않는다(두 번 누름 막기)
  const d = Q.data!, b = bOf(kind), has = setOf(kind, b), ko = setKo(kind, b);
  const ok = has
    ? await ask(`${ko} 예상질문 다시 만들기`, `${answered(kind) ? `학생 답 ${answered(kind)}개가 있습니다. ` : ""}이 학생은 이미 ${ko} 예상질문이 ${has.questions.length}개 있습니다. 다시 만들면 기존 질문이 새 질문으로 바뀌고 되돌릴 수 없습니다. AI 요금도 한 번 더 듭니다. 학생이 쓴 답은 삭제하지 않지만, 질문 제목이 바뀌면 새 질문 옆에는 나오지 않습니다. 그래도 다시 만드시겠습니까?`, "다시 만들기")
    : await ask(`${ko} 예상질문 만들기`, makeAsk(d, kind, split(kind) ? b : null), "만들기");
  if (!ok || Q.busy) return;
  Q.busy = jobKey(kind, b); app.redraw();
  try {
    const r = await api<{ job_id: string }>("admIqAi", { track_id: d.track_id, kind, ...(split(kind) ? { basis: b } : {}), req: crypto.randomUUID(), redo: !!has, ...(has ? { seen_at: has.created_at } : {}) });
    if (openIs(d.track_id)) watch(app, kind, b, r.job_id); // 그사이 다른 학생을 엶: 돌아오면 그 학생의 작업을 이어 본다(load 의 jobs)
  } catch (e) {
    toast(errMsg(e), "bad");
    if (e instanceof ApiError && e.code === "conflict" && openIs(d.track_id)) await load(app, d.track_id); // 그사이 다른 분이 만든 질문을 보이게
  } finally { Q.busy = ""; app.redraw(); }
}

function watch(app: App, kind: IqKind, b: IqBasis, id: string): void {
  const tid = Q.tid, key = jobKey(kind, b), ko = setKo(kind, b);
  Q.jobs[key]?.stop();
  const stop = every(2000, async () => {
    if (Q.tid !== tid) return false;
    const j = (await api<{ job: IqJob }>("admIqAiJob", { track_id: tid, job_id: id })).job;
    if (!openIs(tid)) return false; // 묻는 사이 다른 학생을 엶: 앞 학생을 다시 불러 지금 학생의 칸을 지우지 않음
    const cur = Q.jobs[key];
    if (cur) cur.msg = j.message;
    if (["queued", "running"].includes(j.status)) { app.redraw(); return true; }
    delete Q.jobs[key];
    if (Q.loadingTid && Q.loadingTid !== tid) return false;
    if (j.status === "done") { toast(`${ko} 예상질문 ${j.count ?? ""}개를 만들었습니다.`, "ok"); await load(app, tid); } else { toast(j.error || "AI 결과를 받지 못했습니다.", "bad"); app.redraw(); }
    return false;
  });
  Q.jobs[key] = { id, msg: `${ko} 예상질문 만드는 중…`, stop };
}

/** 전체 초기화(원본 두 번 확인 → 한 번에 무엇이 사라지는지 개수까지 보여 주고 확인). 지금 보는 묶음만(다른 기준 묶음은 그대로).
 *  물은 답 수를 함께 보내, 묻는 사이 학생이 답을 더 썼으면 서버가 지우지 않고(409 answers_grew) 새 수로 다시 묻는다. 거기서 취소하면 그 답이 보이게 다시 불러온다 */
export async function reset(app: App, kind: IqKind): Promise<void> {
  if (Q.busy) return;
  const d = Q.data!, b = bOf(kind), s = setOf(kind, b), ko = setKo(kind, b);
  if (!s) return;
  const on = () => openIs(d.track_id);
  const sure = (n: number, more = "") => ask(`${ko} 질문과 답 삭제`, `${more}질문 ${s.questions.length}개 · 학생 답 ${n}개가 삭제됩니다. 되돌릴 수 없고, 다시 만들기 전까지 '아직 없음'으로 보입니다.`, "삭제");
  let n = answered(kind);
  if (!(await sure(n)) || Q.busy) return;
  Q.busy = `reset-${jobKey(kind, b)}`; app.redraw();
  try {
    for (;;) {
      try {
        const r = await api<{ deleted: { questions: number; answers: number } }>("admIqReset", { track_id: d.track_id, kind, answers: n, seen_at: s.created_at, ...(split(kind) ? { basis: b } : {}) });
        toast(`${on() ? "" : `${label(d.student)} 학생의 `}${ko} 질문 ${r.deleted.questions}개와 학생 답 ${r.deleted.answers}개를 삭제했습니다.`, "ok", { away: !on() });
        if (!on()) return; // 그사이 다른 학생을 엶: 그 학생이 고른 질문 · 화면은 그대로
        Q.sel = "";
        break;
      } catch (e) {
        const now = e instanceof ApiError && e.code === "answers_grew" ? Number(/(\d+)개가 되었/.exec(e.message)?.[1]) : NaN; // 새 수는 서버 글에서
        if (!(now > n) || !on()) throw e; // 다른 학생의 화면에서 다시 묻지 않음
        const was = n; n = now;
        if (!(await sure(n, `그사이 학생이 답을 더 써 ${was}개에서 ${n}개가 되었습니다. `))) break;
      }
    }
    await load(app, d.track_id);
  } catch (e) {
    toast(errMsg(e), "bad");
    if (e instanceof ApiError && e.status >= 400 && e.status < 500 && on()) await load(app, d.track_id); // 이미 삭제된 묶음이면 없는 질문이 남지 않게
  } finally { Q.busy = ""; app.redraw(); }
}
