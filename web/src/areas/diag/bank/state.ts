// 온라인 진단 화면이 같이 쓰는 상태: 시험지 목록 · 고른 시험지(주소 조건 p=) · 그 시험지의 문항·묶음·파일 · 파일 보기 주소.
// 서버: supabase/functions/api/areas/bank/*(bankPapers · bankQuestions · bankMediaUrl). 고른 시험지는 메뉴 전체에 걸친다(왼쪽 위 칸 고르기).
import { api } from "../../../shared/core/api";
import { behind } from "../../../shared/ui/behind";
import { markQ, parseRoute } from "../../../shared/core/route";
import { failHandled } from "../../../shared/ui/net";
import { errMsg, toast } from "../../../shared/ui/ui";
import { can, type App } from "../../../shell/app";
import { newest } from "./fresh";
import { richPlain } from "../../../shared/core/rich_text";

/** 제한 시간을 비운 채 저장하면 말없이 0(제한 없음)이 되던 것 — 묻지 않고 바꾸지 않고, 적게 한다 */
export const NO_TIME = "제한 시간(분)을 적어 주세요. 시간을 제한하지 않으려면 0을 적습니다.";
export interface Paper {
  id: number; name: string; classification: string; target_grade: string; time_limit_min: number; sort: number;
  deleted_at: string | null; ver: number; updated_at: string; updated_by_name: string; q_count: number; score_sum: number; bundle_count: number;
  /** 입장 코드를 받고 아직 시작하지 않은 학생 수 */ code_wait?: number;
}
export interface Question {
  id: number; no: number; section: string; sub_type: string; qtype: string; difficulty: string; score: number; title_html: string; passage_html: string;
  image_media_id: number | null; choices: string[]; answer: string; model_answer: string; bundle_id: number | null; label_type: string; ver: number; updated_at: string;
}
export interface Bundle {
  id: number; title: string; body_html: string; image_media_id: number | null; audio_media_id: number | null; audio_max_play: number; linked_nos: string; sort: number; ver: number;
}
export interface Media { id: number; kind: "image" | "audio" | "brand"; mime: string; bytes: number; file_name: string }
export interface Parts { paper?: Paper; questions: Question[]; bundles: Bundle[]; media: Media[]; conflict?: boolean; id?: number }

export const S = {
  ws: "",
  papers: null as Paper[] | null,
  deleted: [] as Paper[],
  err: "",
  /** 고른 시험지(0 = 아직 안 고름) */
  pid: 0,
  parts: null as Parts | null,
  partsFor: 0,
  partsErr: "",
  /** 보던 시험지가 새로 받은 목록에 없음(다른 분이 지움 — 목록 143번): 다른 시험지로 넘어가지 않고 알린다. 다른 시험지를 고르면 비운다(view.ts) */
  gone: null as { id: number; name: string } | null,
  urls: new Map<number, string>(),
  /** 보기 주소를 받은 때(주소는 10분만 열린다 — dropOldUrls) */
  urlAt: new Map<number, number>(),
  /** 문제은행 보기 권한(view.ts 가 그릴 때마다 적음) — 권한 없는 분에게 시험지 관리로 가는 길을 보이지 않는다(common.ts pickFirst) */
  bankOk: false,
};

/** 작업공간이 바뀌면 처음부터 */
export function resetFor(ws: string): void {
  if (S.ws === ws) return;
  Object.assign(S, { ws, papers: null, deleted: [], err: "", pid: 0, parts: null, partsFor: 0, partsErr: "", gone: null });
  S.urls.clear();
}

const papersTurn = newest(), partsTurn = newest();
export const paperOf = (id: number): Paper | undefined => S.papers?.find((p) => p.id === id);

export async function loadPapers(app: App, withDeleted = false): Promise<void> {
  const on = papersTurn();
  try {
    const r = await api<{ rows: Paper[] }>("bankPapers", withDeleted ? { deleted: true } : {});
    if (!on()) return;
    setPapers(r.rows, withDeleted);
    S.err = "";
  } catch (e) {
    if (!on()) return;
    S.err = errMsg(e); app.redraw();
    // 왼쪽 시험지 칸이 까닭과 [다시 불러오기]를 보이고 있으면 맨 위 붉은 줄이 '지금 보이는 것은 앞 자료'라며 또 말하지 않는다. 왼쪽 목록을 접어 그 칸이 안 보이면 붉은 줄이 알린다
    if (!S.papers && document.querySelector(".diag-pick [role=alert]")?.getClientRects().length) failHandled("bankPapers");
    return;
  }
  app.redraw();
}
/** 처음 받기에 실패한 목록을 다시 받는다 — 안내 글을 지우고 그리면 view.ts 가 처음 열 때처럼 받는다('불러오는 중'이 보인다) */
export function retryPapers(app: App): void { S.err = ""; app.redraw(); }
/** 다른 메뉴에 다녀왔을 때: 보이던 목록을 둔 채 뒤에서 새로 받는다(그사이 다른 분이 만들거나 이름을 바꾼 시험지). 고른 시험지를 다른 분이 지웠으면 그 한 줄은 남긴다 — 고른 것이 풀리면 쓰던 점수까지 사라진다 */
export async function refreshPapers(app: App): Promise<void> {
  const ws = app.ws, on = papersTurn(), r = await behind(() => api<{ rows: Paper[] }>("bankPapers", { ws }), () => on() && app.ws === ws);
  if (!r) return;
  const mine = S.papers?.find((p) => p.id === S.pid), lost = mine && !r.rows.some((p) => p.id === mine.id);
  setPapers(lost ? [...r.rows, mine] : r.rows);
  if (lost) { S.gone = { id: mine.id, name: mine.name }; failHandled("bankQuestions"); } // 지워진 시험지라 문항 받기도 실패한다 — 화면이 까닭을 알리므로 맨 위 붉은 줄로 또 말하지 않는다
  app.redraw();
}
/** 저장 응답의 목록(rows)을 그대로 넣는다 — 지운 시험지는 따로 */
export function setPapers(rows: Paper[], withDeleted = rows.some((p) => p.deleted_at)): void {
  papersTurn(); // 앞서 보낸 목록 답이 늦게 와도 이 목록을 덮지 않게
  const was = S.papers;
  S.papers = rows.filter((p) => !p.deleted_at);
  if (S.gone && paperOf(S.gone.id)) S.gone = null; // 되살림
  // 저장 · 복사 · 삭제의 답에는 삭제한 시험지가 들어 있지 않다 — 그 답으로 비우면 펼쳐 둔 '삭제한 시험지'가 0개로 보였다(걷기 01-02). 되살려 살아 있는 것만 뺀다
  S.deleted = withDeleted ? rows.filter((p) => p.deleted_at) : S.deleted.filter((d) => !rows.some((p) => p.id === d.id));
  if (S.pid && !S.papers.some((p) => p.id === S.pid)) { S.gone = { id: S.pid, name: [...rows, ...(was ?? [])].find((p) => p.id === S.pid)?.name ?? "" }; S.pid = 0; S.parts = null; S.partsFor = 0; }
}

export async function loadParts(app: App, id = S.pid): Promise<void> {
  if (!id) return;
  const on = partsTurn();
  try {
    const r = await api<Parts>("bankQuestions", { paper_id: id });
    if (S.pid !== id || !on()) return;
    setParts(id, r);
  } catch (e) {
    if (S.pid !== id || !on()) return;
    S.partsErr = errMsg(e);
    if (S.gone?.id === id) failHandled("bankQuestions");
  }
  app.redraw();
}
/** 문항·묶음 저장 응답(시험지의 문항·묶음·파일 전부)을 그대로 넣는다 */
export function setParts(id: number, r: Parts): void {
  partsTurn(); // 저장 답 뒤에 온 옛 목록이 덮지 않게
  const keep = S.parts?.paper;
  S.parts = { paper: r.paper ?? keep, questions: r.questions, bundles: r.bundles, media: r.media };
  S.partsFor = id;
  S.partsErr = "";
  const p = paperOf(id);
  if (p) { p.q_count = r.questions.length; p.score_sum = r.questions.reduce((a, q) => a + q.score, 0); p.bundle_count = r.bundles.length; }
}

/** 시험지를 고르면 주소(p=)에 남기고 그 시험지의 문항을 받는다 — 문항(bankQuestions)은 문제은행 보기 권한이 있을 때만
 *  (성적·온라인 진단만 있는 분은 문항 없이 쓴다: view.ts 첫 불러오기와 같은 규칙, 권한·UX 교차 점검 꼭 고칠 것 2) */
export function pickPaper(app: App, id: number): void {
  if (id === S.pid) return;
  S.pid = id;
  S.parts = null;
  S.partsFor = id;
  S.partsErr = "";
  // 보던 탭(t=학생 통계·평균·AI·낱말)은 남긴다 — 시험지만 바꿨는데 탭이 첫 탭으로 돌아가지 않게(셋째 찾기 시험 B11)
  const t = parseRoute().q.t;
  markQ("diag", { ...(id ? { p: id } : {}), ...(t ? { t } : {}) });
  if (id && can(app, "bank", "viewer")) void loadParts(app, id);
  app.redraw();
}

/** 문항 · 묶음 창을 열 때: 받은 지 5분이 넘은 보기 주소를 버려 새로 받게 한다 — 10분이 지난 주소는 그림이 깨지고 듣기가 나지 않는다(창을 연 동안에는 바꾸지 않는다: 듣던 소리가 끊긴다) */
export function dropOldUrls(): void {
  for (const [k, at] of S.urlAt) if (Date.now() - at > 5 * 60_000) { S.urls.delete(k); S.urlAt.delete(k); }
}

/** 파일 보기 주소(10분) — 아직 없는 것만 받아 둔다 */
export async function needUrls(app: App, ids: (number | null)[], redraw?: () => void): Promise<void> {
  const want = [...new Set(ids.filter((x): x is number => !!x && !S.urls.has(x)))].slice(0, 60);
  if (!want.length) return;
  try {
    const r = await api<{ urls: Record<string, string> }>("bankMediaUrl", { ids: want });
    for (const [k, v] of Object.entries(r.urls)) { S.urls.set(Number(k), v); S.urlAt.set(Number(k), Date.now()); }
    app.redraw();
    redraw?.(); // 창 안의 미리보기는 창이 다시 그린다
  } catch (e) {
    toast(errMsg(e), "bad");
  }
}

/** 배점 보이기(0.5 단위) */
export const pts = (n: number): string => (Number.isInteger(n) ? String(n) : n.toFixed(1));
/** 글 칸 한 줄 요약(서식은 빼고 글자만 — 정렬·고르기 칸·짧은 이름) */
export const plain = (s: string, n = 60): string => {
  const t = richPlain(s);
  return t.length > n ? t.slice(0, n) + "…" : t;
};
