// 온라인 진단 › 문항 관리(문제은행 편집): 고른 시험지(왼쪽 위 칸 · 주소 p=)의 문항 목록과 묶음 목록.
// 문항 줄을 누르면 문항 창(qedit.ts), ↑·↓ 로 순서 바꾸기(번호는 서버가 1부터 다시 매기고 묶음의 연결 번호도 고침). 묶음 줄을 누르면 묶음 창(bundle.ts).
// 질문은 서식(굵게·밑줄 등)째 두 줄까지 보인다(shared/ui/rich — 허용한 태그만 그림).
import { html, nothing, type TemplateResult } from "lit-html";
import { api } from "../../../shared/core/api";
import { SECTION_KO } from "../../../shared/core/diag_calc";
import { href } from "../../../shared/core/route";
import { rich } from "../../../shared/ui/rich";
import { table, type Col, type TableState } from "../../../shared/ui/table";
import { saidAs } from "../../../shared/ui/net_lost";
import { errMsg, toast } from "../../../shared/ui/ui";
import type { App } from "../../../shell/app";
import { head, withHead } from "../../../shell/layout";
import { paperLinks } from "./picks";
import { type Bundle, loadParts, paperOf, type Parts, plain, pts, type Question, retryPapers, S, setParts } from "./state";
import { withTaking } from "./taking";
import { bundleDialog } from "./bundle";
import { questionDialog } from "./qedit";
import { pasteDialog } from "./paste";
import { trashDialog } from "./trash";
import "./bank.css";

const ST: TableState = { sort: "", desc: false };
let moving = false;
/** 끌어서 옮기기(대조서 B-28 — 원본은 끌어 놓기로 문항 순서를 바꿨다): 끄는 문항 · 놓을 줄 표시 */
let drag = 0;
const rowOf = (e: Event) => (e.target as HTMLElement | null)?.closest("tr") ?? null;
let marked: Element | null = null;
const mark = (tr: Element | null) => { if (marked === tr) return; marked?.classList.remove("bk-drop"); marked = tr; tr?.classList.add("bk-drop"); };

/** at = 옮길 자리에 보이는 문항. 번호가 아니라 그 문항을 보낸다 — 그사이 다른 분이 문항을 빼거나 되살려도 보던 이웃과 바뀐다 */
async function move(app: App, q: Question, at?: Question): Promise<void> {
  if (moving || !at) return;
  moving = true;
  const pid = S.pid;
  app.redraw();
  try {
    const r = await withTaking((taking) => api<Parts & { same?: boolean }>("bankQuestionMove", { id: q.id, ver: q.ver, over: at.id, dir: at.no < q.no ? "up" : "down", to: at.no, taking }), pid);
    if (!r) return; // 풀고 있는 학생이 있어 그만둠
    if (S.pid === pid) setParts(pid, r); // 답을 기다리는 사이 시험지를 바꿨으면 지금 보는 시험지의 문항을 덮지 않는다(돌아오면 새로 받음)
    if (r.conflict) toast(saidAs("그사이 다른 분이 문항을 고쳤습니다. 다시 불러온 차례를 보고 다시 옮겨 주세요."), "bad");
  } catch (e) {
    toast(errMsg(e), "bad");
  } finally {
    moving = false;
    app.redraw();
  }
}

/** 묶음 표지(원본 SET_COLOR_PALETTE 의 묶음 색 — 대조서 B-27): 왼쪽 색 띠(차트 색 차례 --chart-1..6) + '묶음 N' + 묶음 질문 앞부분.
 *  색만으로 가르지 않는다 — 번호·질문 글이 늘 함께 보이고, 흑백 인쇄·색을 못 가리는 분도 같은 묶음을 찾을 수 있다. */
const bundleTag = (n: number, b?: Bundle): TemplateResult => html`<span class=${`bk-btag c${((Math.max(1, n) - 1) % 6) + 1}`} data-testid="diag-b-tag"><b>묶음 ${n}</b>${b && plain(b.title) ? html`<span class="note" title=${plain(b.title, 200)}>${plain(b.title, 14)}</span>` : nothing}</span>`;

const ansText = (q: Question): string => (q.qtype === "객관형"
  ? q.answer.split(",").filter(Boolean).map((n) => (q.label_type === "alpha" ? String.fromCharCode(64 + Number(n)) : n)).join(", ") || "-"
  : plain(q.answer, 20) || "-");

export function questionsMain(app: App): TemplateResult {
  const p = S.pid ? paperOf(S.pid) : undefined;
  const parts = S.parts && S.partsFor === S.pid ? S.parts : null;
  const qs = parts?.questions ?? [];
  const bundleNo = new Map((parts?.bundles ?? []).map((b, i) => [b.id, i + 1]));
  const bundleOf = new Map((parts?.bundles ?? []).map((b) => [b.id, b]));
  const hd = head({
    title: "문항 관리",
    chips: parts ? html`<span class="chip">${p?.name ?? parts.paper?.name ?? ""}</span><span class="chip">${qs.length}문항</span><span class="chip">배점 합 ${pts(qs.reduce((a, q) => a + q.score, 0))}</span>` : undefined,
    primary: S.pid && parts ? html`<button class="btn pri" data-testid="diag-q-new" @click=${() => questionDialog(app, S.pid, null)}>+ 새 문항</button>` : undefined,
    actions: S.pid && parts ? html`<button class="btn" data-testid="diag-paste-new" @click=${() => pasteDialog(app, S.pid)}>붙여 넣어 추가</button>
      <button class="btn" data-testid="diag-b-new" @click=${() => bundleDialog(app, S.pid, null, (parts.bundles.length ?? 0) + 1)}>+ 새 묶음</button>
      <button class="btn" data-testid="diag-q-trash" @click=${() => trashDialog(app, S.pid, p?.name ?? parts.paper?.name ?? "")}>되살리기</button>
      <button class="btn" @click=${() => { S.parts = null; void loadParts(app); app.redraw(); }}>다시 불러오기</button>` : undefined,
  });
  if (!S.pid || (S.papers && !p)) return withHead(hd, html`<div class="content diag"><div class="card"><div class="cb">
    ${S.papers || !S.err ? html`<p class="diag-lead">문항을 고칠 시험지를 고르세요.</p>` : nothing}${pickInline(app)}</div></div></div>`);
  if (!parts) return withHead(hd, html`<div class="content">${S.partsErr ? html`<div class="card"><div class="empty" role="alert">${S.partsErr}
    <div class="diag-gap"><button class="btn" @click=${() => void loadParts(app)}>다시 불러오기</button></div></div></div>` : html`<div class="loading">불러오는 중…</div>`}</div>`);
  const last = qs.length;
  const cols: Col<Question>[] = [
    // 번호 칸 = 끌어 옮기는 자리(잡는 손 모양 · 기호 손잡이 없음 — 항목 117 짜임 글 19, 총괄 답 5)
    { key: "no", label: "번호", value: (q) => q.no, num: true, cell: (q) => html`<span class="bk-grip" draggable="true" data-qid=${q.id} aria-label=${`${q.no}번 끌어서 옮기기`} title="끌어서 순서 바꾸기"
      @dragstart=${(e: DragEvent) => { drag = q.id; e.dataTransfer?.setData("text/plain", String(q.id)); }} @dragend=${() => { drag = 0; mark(null); }}>${q.no}</span>` },
    { key: "section", label: "영역", value: (q) => q.section, cell: (q) => SECTION_KO[q.section as keyof typeof SECTION_KO] ?? q.section },
    { key: "qtype", label: "유형", value: (q) => q.qtype },
    { key: "difficulty", label: "난이도", value: (q) => q.difficulty },
    { key: "score", label: "배점", value: (q) => q.score, num: true, cell: (q) => pts(q.score) },
    { key: "title", label: "질문", value: (q) => plain(q.title_html), left: true, wrap: true, cell: (q) => html`${plain(q.title_html) ? html`<span class="rich-clip" data-testid="diag-q-rich">${rich(q.title_html)}</span>` : html`<span class="note">질문 없음</span>`}${q.image_media_id ? html` <span class="chip">그림</span>` : nothing}` },
    { key: "answer", label: "정답", value: (q) => ansText(q) },
    { key: "bundle", label: "묶음", value: (q) => (q.bundle_id ? bundleNo.get(q.bundle_id) ?? 0 : null), cell: (q) => (q.bundle_id ? bundleTag(bundleNo.get(q.bundle_id) ?? 0, bundleOf.get(q.bundle_id)) : "-") },
    // 칸 하나에 단추 하나(총괄 msg_8d4680aa2bfc): 올리기 · 내리기 두 칸
    { key: "up", label: "올리기", act: true, value: () => null, cell: (q) => html`<button class="btn sm" aria-label=${`${q.no}번 위로`} ?disabled=${moving || q.no <= 1} @click=${() => void move(app, q, qs.find((x) => x.no === q.no - 1))}>위로</button>` },
    { key: "down", label: "내리기", act: true, value: () => null, cell: (q) => html`<button class="btn sm" aria-label=${`${q.no}번 아래로`} ?disabled=${moving || q.no >= last} @click=${() => void move(app, q, qs.find((x) => x.no === q.no + 1))}>아래로</button>` },
    { key: "edit", label: "고치기", act: true, value: () => null, cell: (q) => html`<button class="btn sm" aria-label=${`${q.no}번 고치기`} @click=${() => questionDialog(app, S.pid, q)}>고치기</button>` },
  ];
  return withHead(hd, html`<div class="content diag">
    <div class="card"><div class="ch"><h3>문항</h3><span class="note">번호를 끌거나 [위로][아래로]로 순서를 바꿉니다 · 번호는 저절로 매겨집니다</span></div>
      <div class="cb flush" data-testid="diag-questions" @dragover=${(e: DragEvent) => { const t = rowOf(e); if (drag && t) { e.preventDefault(); mark(t); } }}
        @drop=${(e: DragEvent) => { const t = rowOf(e); mark(null); const from = qs.find((x) => x.id === drag), to = qs.find((x) => x.id === Number(t?.querySelector("[data-qid]")?.getAttribute("data-qid"))); drag = 0;
          if (t && from && to && from.id !== to.id) { e.preventDefault(); void move(app, from, to); } }}>${table(qs, cols, ST, { redraw: app.redraw, narrow: ["no", "title", "up", "down", "edit"],
        empty: "아직 문항이 없습니다. 머리의 ‘+ 새 문항’을 누르세요." })}</div></div>
    ${bundleCard(app, parts.bundles)}
  </div>`);
}

function bundleCard(app: App, rows: Bundle[]): TemplateResult {
  const cols: Col<Bundle>[] = [
    { key: "n", label: "묶음", value: (b) => rows.indexOf(b) + 1, num: true, cell: (b) => bundleTag(rows.indexOf(b) + 1) },
    { key: "title", label: "묶음 질문", value: (b) => b.title, left: true, wrap: true, cell: (b) => (plain(b.title) ? html`<span class="rich-clip">${rich(b.title)}</span>` : plain(b.body_html, 40) || html`<span class="note">비어 있음</span>`) },
    { key: "nos", label: "묶인 문항", value: (b) => b.linked_nos, cell: (b) => b.linked_nos || "-" },
    { key: "media", label: "파일", value: () => null, cell: (b) => html`${b.image_media_id ? html`<span class="chip">그림</span>` : nothing}${b.audio_media_id ? html`<span class="chip">듣기 ${b.audio_max_play || 1}회</span>` : nothing}${!b.image_media_id && !b.audio_media_id ? "-" : nothing}` },
    { key: "edit", label: "고치기", act: true, value: () => null, cell: (b) => html`<button class="btn sm" aria-label=${`묶음 ${rows.indexOf(b) + 1} 고치기`} @click=${() => bundleDialog(app, S.pid, b, rows.indexOf(b) + 1)}>고치기</button>` },
  ];
  return html`<div class="card"><div class="ch"><h3>묶음</h3><span class="chip">${rows.length}개</span><span class="note">여러 문항이 같이 보는 지문·그림·듣기 소리</span></div>
    <div class="cb flush" data-testid="diag-bundles">${table(rows, cols, { sort: "", desc: false }, { redraw: app.redraw,
      empty: "묶음이 없습니다. 지문이나 듣기를 여러 문항이 같이 보면 머리의 ‘+ 새 묶음’을 누르세요." })}</div></div>`;
}

/** 시험지가 없을 때 본문의 고르기(좁은 화면에서 왼쪽 목록이 접혀 있어도 고를 수 있게) */
function pickInline(app: App): TemplateResult {
  const rows = S.papers ?? [];
  if (S.papers && !rows.length) return html`<p class="note">아직 시험지가 없습니다. 먼저 시험지를 만드세요. <a class="btn sm" href=${href(app.ws, "diag", "papers")}>시험지 관리로 가기</a></p>`;
  return S.papers ? paperLinks() : S.err ? html`<div class="empty" role="alert">${S.err}<div class="diag-gap"><button class="btn" @click=${() => retryPapers(app)}>다시 불러오기</button></div></div>` : html`<div class="loading">불러오는 중…</div>`;
}
