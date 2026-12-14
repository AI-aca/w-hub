// 입시 › 예상질문(선생님 화면) — 상태·서버 응답 모양·불러오기·만들기·초기화. 6-10. 화면은 iqview.ts, 목록 칸은 iqlist.ts.
//   원본(과학고 사이트): 예상 면접 질문 연습 창(답변 확인) · 목록의 [생성] · '○○ 예상질문 전체 초기화'. 만들기·초기화는 관리만(서버도 막음).
//   AI 는 서버에서만 돈다. 누를 때마다 요청 번호(req)를 만들어 보내 같은 요청이 두 번 가도 작업은 하나(요금 한 번).
import { api } from "../../shared/core/api";
import { ask, errMsg, every, toast } from "../../shared/ui/ui";
import type { App } from "../../shell/app";
import type { AnnotView } from "./annot_layout";

export type IqKind = "ps" | "record";
export const IQ_KO: Record<IqKind, string> = { ps: "자소서", record: "생기부" };
export interface IqQ { qNum: string; mainCategory: string; subCategory: string; subTitle: string; mainQuestion: string; intention: string; tailQuestions: string[]; title: string }
export interface IqSet { kind: IqKind; questions: IqQ[]; model: string; created_at: string; by_name: string }
export interface IqAns { kind: IqKind; title: string; answer: string; updated_at: string }
/** 답 첨삭(6-14, 문서 65): 표 admission.interview_annotations 와 같은 칸. ver = 고칠 때마다 1씩(고치기·지우기에 보내 409 보호). 화면은 iqannot.ts */
export interface IqAnnot extends AnnotView { id: number; kind: IqKind; question_title: string; ver: number }
export interface IqResp {
  student: { id: string; name: string; name_no: number; school_name: string; center_id: number | null };
  track_id: number; school_year: number; track_status: string; student_status: string; target: string; essay_status: string;
  sets: IqSet[]; answers: IqAns[]; jobs: { id: string; kind: IqKind }[]; ready: Record<IqKind, string>; ai_ready: boolean; missing: string[];
  annotations?: IqAnnot[];
}
interface IqJob { id: string; status: string; message: string; error: string | null; kind: IqKind; count: number | null }

export const Q = {
  tid: 0, data: null as IqResp | null, err: "", busy: "",
  /** 불러오는 중인 등록 번호(0 = 없음) · 요청 번호(늦게 온 앞 응답은 버림, 검수 Es150 — 자소서 essaystate 와 같은 꼴) */
  loadingTid: 0, seq: 0,
  /** 불러온 횟수(만들기·초기화 뒤 늘어남 — 목록 예상질문 칸이 이것을 보고 새로 받음) */
  loads: 0,
  /** 보고 있는 종류 · 고른 질문(제목) */
  kind: "ps" as IqKind, sel: "",
  /** 목록 [답변 확인]이 고른 종류 — 그 학생을 새로 열 때 이 종류로 연다(누르는 횟수 줄이기, 품질 E4) */
  want: "" as "" | IqKind,
  /** 돌고 있는 만들기 작업(종류마다 하나) */
  jobs: {} as Partial<Record<IqKind, { id: string; msg: string; stop: () => void }>>,
};
export const setOf = (k: IqKind): IqSet | undefined => Q.data?.sets.find((s) => s.kind === k);
export const answerOf = (k: IqKind, title: string): IqAns | undefined => Q.data?.answers.find((a) => a.kind === k && a.title === title);
/** 이 질문 학생 답에 단 첨삭(6-14 — 없으면 빈 목록) */
export const annotsOf = (k: IqKind, title: string): IqAnnot[] => (Q.data?.annotations ?? []).filter((a) => a.kind === k && a.question_title === title);
/** 지금 질문 묶음 중 학생이 답을 쓴 질문 수(빈 답 제외) */
export const answered = (k: IqKind): number => (setOf(k)?.questions ?? []).filter((q) => (answerOf(k, q.title)?.answer ?? "").trim()).length;
/** 링크를 이 탭에서 여는 누름인지(Ctrl·⌘·Shift·Alt 누름·왼쪽 아닌 단추 = 새 탭·새 창 → 이 탭에 고른 상태를 남기지 않음, PR #143 확인 검수 낮음) */
export const sameTab = (e: Event): boolean => { const m = e as MouseEvent; return !(m.ctrlKey || m.metaKey || m.shiftKey || m.altKey || m.button !== 0); };
/** 목록의 [답변 확인]: 누른 칸의 종류(생기부 기반·자소서 기반)로 바로 연다. 이미 연 학생이면 바로 바꾸고, 아니면 불러올 때 쓴다 */
export function openKind(tid: number, k: IqKind): void {
  if (Q.tid === tid) Object.assign(Q, { kind: k, sel: "" });
  else Q.want = k;
}
export const open = (): boolean => Q.data?.track_status === "active" && Q.data?.student_status === "active";

export async function load(app: App, tid: number): Promise<void> {
  const my = ++Q.seq;
  Q.loadingTid = tid;
  try {
    const d = await api<IqResp>("admIqGet", { track_id: tid });
    if (my !== Q.seq) return; // 그사이 다른 요청이 나감 → 이 응답은 버림
    if (Q.tid !== tid) { stopAll(); Object.assign(Q, { sel: "", kind: Q.want || "ps", want: "" }); }
    Q.tid = tid; Q.data = d; Q.err = ""; Q.loads++;
    for (const j of d.jobs) if (!Q.jobs[j.kind]) watch(app, j.kind, j.id);
  } catch (e) {
    if (my !== Q.seq) return;
    if (Q.tid !== tid) { stopAll(); Object.assign(Q, { tid, data: null, sel: "" }); }
    Q.want = ""; // 못 불러왔으면 고른 종류도 버린다(다음에 다른 학생을 열 때 남지 않게, PR #143 검수 낮음 2)
    Q.err = errMsg(e);
  }
  Q.loadingTid = 0;
  app.redraw();
}
/** [다시 시도]: 오류를 지우고 그 등록을 다시 부른다 */
export function retry(app: App, tid: number): void { Q.err = ""; void load(app, tid); app.redraw(); }
function stopAll(): void { for (const j of Object.values(Q.jobs)) j?.stop(); Q.jobs = {}; }

/** 만들기(원본 [생성]): 처음이면 '실행할지', 이미 있으면 '바뀌고 되돌릴 수 없음·요금 한 번 더'를 묻고 나서만 서버로 보낸다 */
export async function start(app: App, kind: IqKind): Promise<void> {
  const d = Q.data!, has = setOf(kind), ko = IQ_KO[kind];
  const ok = has
    ? await ask(`${ko} 예상질문 다시 만들기`, `이 학생은 이미 ${ko} 예상질문이 ${has.questions.length}개 있습니다. 다시 만들면 기존 질문이 새 질문으로 바뀌고 되돌릴 수 없습니다. AI 요금도 한 번 더 듭니다. 학생이 쓴 답은 지우지 않지만, 질문 제목이 바뀌면 새 질문 옆에는 나오지 않습니다. 그래도 다시 만드시겠습니까?`, "다시 만들기")
    : await ask(`${ko} 예상질문 만들기`, `${ko} 내용으로 AI 예상질문을 만듭니다(AI 요금이 듭니다). 실행하시겠습니까?`, "만들기");
  if (!ok) return;
  Q.busy = kind; app.redraw();
  try {
    const r = await api<{ job_id: string }>("admIqAi", { track_id: d.track_id, kind, req: crypto.randomUUID(), redo: !!has });
    watch(app, kind, r.job_id);
  } catch (e) { toast(errMsg(e), "bad"); } finally { Q.busy = ""; app.redraw(); }
}

function watch(app: App, kind: IqKind, id: string): void {
  const tid = Q.tid;
  Q.jobs[kind]?.stop();
  const stop = every(2000, async () => {
    if (Q.tid !== tid) return false;
    const j = (await api<{ job: IqJob }>("admIqAiJob", { track_id: tid, job_id: id })).job;
    const cur = Q.jobs[kind];
    if (cur) cur.msg = j.message;
    if (["queued", "running"].includes(j.status)) { app.redraw(); return true; }
    delete Q.jobs[kind];
    if (j.status === "done") { toast(`${IQ_KO[kind]} 예상질문 ${j.count ?? ""}개를 만들었습니다.`, "ok"); await load(app, tid); } else { toast(j.error || "AI 결과를 받지 못했습니다.", "bad"); app.redraw(); }
    return false;
  });
  Q.jobs[kind] = { id, msg: `${IQ_KO[kind]} 예상질문 만드는 중…`, stop };
}

/** 전체 초기화(원본 두 번 확인 → 한 번에 무엇이 사라지는지 개수까지 보여 주고 확인) */
export async function reset(app: App, kind: IqKind): Promise<void> {
  const d = Q.data!, s = setOf(kind), ko = IQ_KO[kind];
  if (!s) return;
  const titles = new Set(s.questions.map((q) => q.title)), n = (d.answers ?? []).filter((a) => a.kind === kind && titles.has(a.title)).length;
  if (!(await ask(`${ko} 예상질문 전체 초기화`, `이 학생의 ${ko} 예상질문 ${s.questions.length}개와, 그 질문들에 학생이 쓴 답 ${n}개가 모두 삭제됩니다. 되돌릴 수 없고, 다시 만들기 전까지 '미생성'으로 보입니다. 삭제하시겠습니까?`, "모두 삭제"))) return;
  Q.busy = `reset-${kind}`; app.redraw();
  try {
    const r = await api<{ deleted: { questions: number; answers: number } }>("admIqReset", { track_id: d.track_id, kind });
    toast(`${ko} 예상질문 ${r.deleted.questions}개와 학생 답 ${r.deleted.answers}개를 삭제했습니다.`, "ok");
    Q.sel = "";
    await load(app, d.track_id);
  } catch (e) { toast(errMsg(e), "bad"); } finally { Q.busy = ""; app.redraw(); }
}
