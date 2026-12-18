// 입시 › 생기부 › 합격 사례(항목 169, 왼쪽 목록 한 줄 · 보기 전용 · 관리만, 작업공간 A). 짜임 docs/화면짜임/생기부_합격사례.md 3절.
//   합격 사례는 손으로 올리지 않는다: 지원·합격에 영재학교·과학고 '최종 합'이 들어가면 그 학생 생기부가 자동으로 사례가 된다(서버 lib/admission_exauto.ts).
//   이 화면 = 사례 파일(초기 · 자동, 옛 손 올림) + 최종 합격인데 아직 사례가 없는 학생. 올리기 단추는 없다(옛 '합격 사례 올리기' 화면은 왼쪽 목록에서 뺌).
//   단추: [원본 보기](창 안 PDF — shared/ui/pdf_view) · [뽑기 시작](뽑기 대기 줄, AI 요금 — 확인 창) · [이미 합격한 학생 채우기](몇 명인지 먼저 보임, 뽑기는 하지 않음).
//   이름은 센터 제한 없는 관리만 본다(센터 제한이면 서버가 빈 값 → '가림'). 끝나지 않은 뽑기 작업은 이 화면이 3초마다 진행 확인(admExJobGet)으로 이어 돌린다.
import { html, nothing, type TemplateResult } from "lit-html";
import { api } from "../../shared/core/api";
import { admHref } from "../../shared/core/route";
import { ask, errMsg, every, loopAlive, openDialog, toast, ymd } from "../../shared/ui/ui";
import { failHere } from "../../shared/ui/net";
import { pdfView } from "../../shared/ui/pdf_view";
import { deniedMain } from "../../shell/denied";
import { type App, can } from "../../shell/app";
import { head } from "../../shell/layout";
import { type AiBlock, aiWhy } from "./ailock";
import { OUT_KO } from "./exwords";
import { label } from "./state";
export { exemplarsMain } from "./exemplars"; // 옛 합격 사례 올리기(주소만 남음) · 올리기·진단 기록 — 화면 고르기(view.ts)가 한 줄로 가져가게
export { recLogMain } from "./reclog";

type Src = "legacy" | "manual" | "auto";
interface CFile {
  id: number; source: Src; outcome: string; status: string; school_name: string; created_at: string; parse_status: string;
  school_year: number | null; name: string; name_no: number | null; chars: number; cases: number; extracted: boolean; job_id: string | null; job_kind: string | null;
}
interface CWait { track_id: number; school_year: number; outcome: string; name: string; name_no: number | null; has_record: boolean }
interface CData { files: CFile[]; waiting: CWait[]; wide: boolean; ready: { extract: AiBlock | null } }

const SRC_KO: Record<Src, string> = { legacy: "초기", manual: "손으로 올림", auto: "자동" };
const C = { ws: "", data: null as CData | null, err: "", loading: false, seq: 0, busy: 0, src: "" as "" | Src };
let tick: (() => void) | null = null;

async function load(app: App): Promise<void> {
  const my = ++C.seq;
  C.loading = true;
  try {
    const r = await api<CData>("admExView");
    if (my !== C.seq) return;
    C.data = r; C.err = "";
  } catch (e) { if (my === C.seq) C.err = errMsg(e); }
  C.loading = false;
  watch(app);
  app.redraw();
}
/** 끝나지 않은 뽑기 작업: 진행 확인이 다음 단계(② 저장)를 잡는다 — 이 화면이 열려 있는 동안만. 모두 끝나면 목록을 다시 읽는다 */
function watch(app: App): void {
  if (loopAlive(tick) || !C.data?.files.some((f) => f.job_id)) return;
  const ws = app.ws;
  tick = every(3000, async () => {
    const open = C.data?.files.filter((f) => f.job_id) ?? [];
    if (app.ws !== ws || app.route.parts.at(-1) !== "cases" || !open.length) { tick = null; return false; }
    let left = 0;
    for (const f of open) {
      try {
        const j = (await api<{ job: { status: string } }>("admExJobGet", { job_id: f.job_id })).job;
        if (j.status === "queued" || j.status === "running") left++;
      } catch { /* 한 번 못 받아도 다음 확인에서 다시 */ left++; }
    }
    if (left < open.length) await load(app);
    if (!left) tick = null;
    return left > 0;
  });
}

const who = (r: { name: string; name_no: number | null }) => (r.name ? label({ name: r.name, name_no: r.name_no ?? 0 }) : "");
function stateOf(f: CFile): string {
  if (f.status !== "active") return f.source === "auto" ? "보관(합격 취소)" : "숨김";
  if (f.job_id) return f.job_kind === "ex_parse" ? "글자로 바꾸는 중" : "뽑는 중";
  if (f.cases > 0 || f.extracted) return `문장 ${f.cases}개`;
  if (f.parse_status !== "done") return "글자로 바꾸기 전";
  return "뽑기 대기";
}

async function openOriginal(f: CFile): Promise<void> {
  try {
    const r = await api<{ url: string }>("admExFileUrl", { file_id: f.id });
    const t = `합격 사례 원본 — ${OUT_KO[f.outcome] ?? ""}`;
    openDialog(t, () => html`<div class="db">${pdfView(r.url, "합격 사례 원본")}</div>`,
      { size: "l", leave: null, tools: () => html`<a class="btn sm" href=${r.url} target="_blank" rel="noopener">새 창으로 열기</a>` });
  } catch (e) { toast(errMsg(e), "bad"); }
}
async function extract(app: App, f: CFile): Promise<void> {
  if (C.busy || !await ask("뽑기 시작", "이 사례 생기부에서 예시 문장·명칭을 AI 로 뽑아 바로 저장합니다(AI 요금이 듭니다). 이미 있는 사례와 겹치는 문장은 저장하지 않습니다. 시작할까요?", "뽑기 시작")) return;
  C.busy = f.id; app.redraw();
  try { await api("admExExtractStart", { file_id: f.id }); toast("뽑기를 시작했습니다. 이 화면에서 진행을 이어 봅니다.", "ok"); } catch (e) { toast(errMsg(e), "bad"); }
  C.busy = 0;
  await load(app);
}
async function fill(app: App): Promise<void> {
  if (C.busy) return;
  C.busy = -1; app.redraw();
  try {
    const d = await api<{ can: number; missing: number }>("admExAutoFill", { dry: true });
    C.busy = 0; app.redraw();
    if (!d.can) { toast(d.missing ? `등록할 학생이 없습니다. 생기부가 없는 ${d.missing}명은 생기부를 올리면 자동으로 등록됩니다.` : "등록할 학생이 없습니다.", "ok"); return; }
    if (!await ask("이미 합격한 학생 채우기", `최종 합격인데 합격 사례가 없는 학생 ${d.can}명을 합격 사례로 등록합니다.${d.missing ? ` 생기부가 없는 ${d.missing}명은 생기부를 올리면 자동으로 등록됩니다.` : ""} 문장 뽑기(AI)는 하지 않습니다 — 목록의 [뽑기 시작]으로 하나씩 합니다.`, "등록")) return;
    C.busy = -1; app.redraw();
    const r = await api<{ added: number }>("admExAutoFill");
    toast(`${r.added}명을 합격 사례로 등록했습니다.`, "ok");
  } catch (e) { toast(errMsg(e), "bad"); }
  C.busy = 0;
  await load(app);
}

export function exCasesMain(app: App): TemplateResult {
  if (!can(app, "admission", "admin")) return deniedMain({ kind: "perm", msg: "‘합격 사례’ 화면은 입시 관리 권한이 있는 분만 볼 수 있습니다. 필요하면 원장님께 권한을 요청해 주세요.", go: { href: admHref(app.ws), label: "학생 목록으로 가기" } });
  if (C.ws !== app.ws) { Object.assign(C, { ws: app.ws, data: null, err: "", loading: false, src: "" }); C.seq++; }
  if (!C.data && !C.err && !C.loading) void load(app);
  const d = C.data;
  const n = (s: Src) => d?.files.filter((f) => f.source === s).length ?? 0;
  const chips = d ? html`<span class="chip">초기 ${n("legacy")}</span><span class="chip">자동 ${n("auto")}</span>${n("manual") ? html`<span class="chip">손으로 올림 ${n("manual")}</span>` : nothing}` : undefined;
  const actions = d?.wide ? html`<button class="btn" ?disabled=${!!C.busy} @click=${() => void fill(app)}>${C.busy === -1 ? "세는 중…" : "이미 합격한 학생 채우기"}</button>` : undefined;
  const off = d?.ready.extract ?? null;
  const list = (d?.files ?? []).filter((f) => !C.src || f.source === C.src);
  const body = C.err ? failHere(C.err, () => { C.err = ""; void load(app); }) : !d ? html`<div class="loading" role="status">불러오는 중…</div>` : html`
    <p class="note" style="margin:0 0 10px">지원·합격에서 영재학교·과학고 <b>최종 합격</b>을 고르면 그 학생의 생기부가 자동으로 합격 사례가 됩니다(영재학교 = 2학년 2학기까지, 과학고 = 3학년 1학기까지의 문장을 뽑음). 합격을 지우면 보관되어 진단 예시에서 빠집니다. 사례 문장은 학생 조언과 진단 결과표의 '합격자 근거' 창에서 예시로 쓰입니다.</p>
    ${aiWhy(app, off, "AI 키가 아직 없어 문장 뽑기를 할 수 없습니다. 원장님이 서버 설정에 직접 넣으면 쓸 수 있습니다.")}
    ${d.waiting.length ? html`<div class="card" style="margin-bottom:14px" aria-label="최종 합격 · 사례 아직 없음"><div class="cb">
      <h2 style="font-size:14px;margin:0 0 8px">최종 합격 · 사례 아직 없음 ${d.waiting.length}명</h2>
      <div class="tbox"><table class="t" style="width:100%" aria-label="사례 아직 없음"><thead><tr><th>학생</th><th>학년도</th><th>합격</th><th>상태</th></tr></thead><tbody>
        ${d.waiting.map((w) => html`<tr><td>${who(w) || html`<span class="note">가림</span>`}</td><td>${w.school_year}</td><td>${OUT_KO[w.outcome] ?? ""}</td>
          <td>${w.has_record ? html`채우기 대상 <span class="note">— [이미 합격한 학생 채우기]</span>` : html`생기부 없음 <span class="note">— 올리면 자동 등록</span>`}</td></tr>`)}
      </tbody></table></div></div></div>` : nothing}
    <div class="card" aria-label="합격 사례 목록"><div class="cb">
      <div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap;margin-bottom:8px"><h2 style="font-size:14px;margin:0">합격 사례 ${list.length}개</h2>
        <label class="note" style="display:flex;gap:6px;align-items:center"><span class="nw">어디서</span><select class="sel" style="width:auto" aria-label="어디서" @change=${(e: Event) => { C.src = (e.target as HTMLSelectElement).value as "" | Src; app.redraw(); }}>
          <option value="" ?selected=${!C.src}>전체</option>${(["legacy", "auto", "manual"] as Src[]).filter((s) => s !== "manual" || n("manual")).map((s) => html`<option value=${s} ?selected=${C.src === s}>${SRC_KO[s]}</option>`)}</select></label></div>
      <div class="tbox"><table class="t" style="width:100%" aria-label="합격 사례"><thead><tr><th>어디서</th><th>합격</th><th>학생</th><th>학년도</th><th>상태</th><th>등록</th><th>원본</th>${d.wide ? html`<th>뽑기</th>` : nothing}</tr></thead><tbody>
        ${list.map((f) => html`<tr>
          <td><span class="chip">${SRC_KO[f.source]}</span></td><td>${OUT_KO[f.outcome] ?? ""}</td>
          <td>${who(f) || html`<span class="note">${d.wide ? "—" : "가림"}</span>`}</td><td>${f.school_year ?? html`<span class="note">—</span>`}</td>
          <td>${stateOf(f)}</td><td class="nw">${ymd(f.created_at)}</td>
          <td class="nw"><button class="btn sm" @click=${() => void openOriginal(f)}>원본 보기</button></td>
          ${d.wide ? html`<td class="nw">${stateOf(f) === "뽑기 대기" ? html`<button class="btn sm" ?disabled=${!!C.busy || !!off} @click=${() => void extract(app, f)}>${C.busy === f.id ? "시작하는 중…" : "뽑기 시작"}</button>` : html`<span class="note">—</span>`}</td>` : nothing}</tr>`)}
        ${list.length ? nothing : html`<tr><td colspan=${d.wide ? 8 : 7} class="empty">합격 사례가 없습니다.</td></tr>`}
      </tbody></table></div>
      <p class="note" style="margin:8px 0 0">자동 사례는 학생이 올린 생기부를 그대로 가리킵니다(파일을 따로 복사하지 않음). 초기 사례는 처음에 한꺼번에 넣어 둔 것으로 그대로 둡니다.</p>
    </div></div>`;
  return html`${head({ title: "합격 사례", chips, actions })}<div class="content">${body}</div>`;
}
