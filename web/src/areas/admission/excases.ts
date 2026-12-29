// 입시 › 생기부 › 합격 사례(항목 169, 왼쪽 목록 한 줄 · 보기 전용 · 관리만, 작업공간 A). 짜임 docs/화면짜임/생기부_합격사례.md 3절.
//   합격 사례는 손으로 올리지 않는다: 지원·합격에 영재학교·과학고 '최종 합'이 들어가면 그 학생 생기부가 자동으로 사례가 된다(서버 lib/admission_exauto.ts).
//   이 화면 = 사례 파일(초기 · 자동, 옛 손 올림) + 최종 합격인데 아직 사례가 없는 학생. 올리기 단추는 없다(옛 '합격 사례 올리기' 화면은 왼쪽 목록에서 뺌).
//   단추: [원본 보기](창 안 PDF — shared/ui/pdf_view) · [뽑기 시작](뽑기 대기 줄, AI 요금 — 확인 창) · [이미 합격한 학생 채우기](몇 명인지 먼저 보임, 뽑기는 하지 않음).
//   이름은 센터 제한 없는 관리만 본다(센터 제한이면 서버가 빈 값 → '가림'). 뽑기는 서버가 저장까지 스스로 끝낸다. 끊겨 남은 작업은 이 화면의 진행 확인(admExJobGet, 3초마다)이나 다음 진단이 이어 돌린다. 실패하면 까닭과 [다시 하기].
import { namedAs } from "../../shared/core/same_name";
import { html, nothing, type TemplateResult } from "lit-html";
import { live } from "lit-html/directives/live.js";
import { api, ApiError } from "../../shared/core/api";
import { admHref, parseRoute } from "../../shared/core/route";
import { ask, errMsg, every, loopAlive, openDialog, toast, ymd } from "../../shared/ui/ui";
import { failHere } from "../../shared/ui/net";
import { pdfView } from "../../shared/ui/pdf_view";
import { deniedMain } from "../../shell/denied";
import { type App, can } from "../../shell/app";
import { centerPick, cf, condBar, head } from "../../shell/layout";
import { byChip, type QChip, qchips } from "../../shared/ui/qchips";
import { type Col, table, type TableState } from "../../shared/ui/table";
import { type AiBlock, aiWhy } from "./ailock";
import { OUT_KO } from "./exwords";
import { label } from "./state";
import { fillNarrow } from "./narrowfill";
import { purgeCase } from "./purge";
export { exemplarsMain } from "./exemplars"; // 옛 합격 사례 올리기(주소만 남음) · 올리기·진단 기록 — 화면 고르기(view.ts)가 한 줄로 가져가게
export { recLogMain } from "./reclog";

type Src = "legacy" | "manual" | "auto";
interface CFile {
  id: number; source: Src; outcome: string; status: string; school_name: string; created_at: string; parse_status: string;
  school_year: number | null; name: string; name_no: number | null; same_tag?: string; chars: number; cases: number; extracted: boolean; /** 마지막 뽑기가 실패한 까닭(서버 함수 배포 전이면 없음) */ failed?: string | null; job_id: string | null; job_kind: string | null;
  /** 원본을 완전히 삭제함(저장한 사례만 남음) · 학생 생기부 파일을 같이 씀(자동 등록) */ purged?: boolean; shared?: boolean;
}
interface CWait { track_id: number; school_year: number; outcome: string; name: string; name_no: number | null; same_tag?: string; has_record: boolean; has_file?: boolean; name_ask?: boolean }
type Row = CFile & { wait?: CWait };
interface CData { files: CFile[]; waiting: CWait[]; wide: boolean; fill: number; ready: { extract: AiBlock | null } }

const SRC_KO: Record<Src, string> = { legacy: "초기", manual: "손으로 올림", auto: "자동" };
const C = { ws: "", data: null as CData | null, err: "", loading: false, seq: 0, busy: 0, src: "" as "" | Src, ft: { sort: "", desc: false } as TableState, chip: "", q: "" };
let tick: (() => void) | null = null;
/** 다른 주소로 떠났다가 다시 들어오면 목록을 다시 불러온다(지원·합격에서 최종 합격을 넣으면 자동 사례가 바로 생김 — 불러오는 동안은 앞 목록을 그대로 보임) */
let away = false;
addEventListener("hashchange", () => { if (parseRoute().parts.at(-1) !== "cases") away = true; });

async function load(app: App): Promise<void> {
  const my = ++C.seq;
  C.loading = true; away = false;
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

const who = (r: { name: string; name_no: number | null; same_tag?: string }) => (r.name ? label(r) : "");
/** 등록 전 줄의 상태(원장님 12-22 13번): 쓸 생기부가 있으면 채우기 대상, 파일은 있는데 글이 짧으면 다시 올리기, 파일이 없을 때만 생기부 없음.
 *  has_file 은 서버가 새로 주는 값 — 서버 함수가 바뀌기 전(값 없음)에는 옛 글 그대로 */
const waitState = (w: CWait) => (w.has_record ? "채우기 대상" : w.name_ask ? "생기부 이름 · 학교 확인 필요" : w.has_file ? "생기부 글이 짧음(다시 올리기)" : "생기부 없음");
function stateOf(f: CFile): string {
  if (f.purged) return `원본 삭제됨 · 문장 ${f.cases}개`;
  if (f.status !== "active") return f.source === "auto" ? "보관(합격 취소)" : "숨김";
  if (f.job_id) return f.job_kind === "ex_parse" ? "글자로 바꾸는 중" : "뽑는 중";
  if (f.failed) return "뽑기 실패";
  if (f.cases > 0 || f.extracted) return `문장 ${f.cases}개`;
  if (f.parse_status !== "done") return "글자로 바꾸기 전";
  return "뽑기 대기";
}

async function openOriginal(app: App, f: CFile): Promise<void> {
  // 원본 창의 [완전히 삭제](센터 제한 없는 관리만). 자동 사례는 학생 생기부 파일을 같이 쓰므로 학생 화면에서 삭제한다
  const purge = C.data?.wide && !f.shared ? () => purgeCase(f, [who(f), f.school_name, OUT_KO[f.outcome]].filter(Boolean).join(" · "), () => load(app)) : null;
  try {
    const r = await api<{ url: string }>("admExFileUrl", { file_id: f.id });
    const t = `합격 사례 원본 — ${OUT_KO[f.outcome] ?? ""}`;
    const h = openDialog(t, () => html`<div class="db">${pdfView(r.url, "합격 사례 원본")}</div>`,
      { size: "l", leave: null, tools: () => html`${purge ? html`<button class="btn sm bad" data-act="case-purge" @click=${() => { h.close(); purge(); }}>완전히 삭제</button>` : nothing}<a class="btn sm" href=${r.url} target="_blank" rel="noopener">새 창으로 열기</a>` });
  } catch (e) {
    // 삭제하다 멈춰 파일만 없어진 숨긴 줄: 이어서 삭제할 수 있게 창을 바로 연다
    if (purge && f.status !== "active" && e instanceof ApiError && e.code === "not_found") return purge();
    toast(errMsg(e), "bad");
  }
}
async function extract(app: App, f: CFile): Promise<void> {
  if (C.busy || !await ask("뽑기 시작", "이 사례 생기부에서 예시 문장·명칭을 AI 로 뽑아 바로 저장합니다(AI 요금이 듭니다). 이미 있는 사례와 겹치는 문장은 저장하지 않습니다. 시작할까요?", "뽑기 시작")) return;
  C.busy = f.id; app.redraw();
  try { await api("admExExtractStart", { file_id: f.id, ...(f.failed ? { redo: true } : {}) }); toast("뽑기를 시작했습니다. 이 화면에서 진행을 이어 봅니다.", "ok"); } catch (e) { toast(errMsg(e), "bad"); }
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
  if (!can(app, "admission", "admin")) return deniedMain({ kind: "perm", msg: "‘합격 사례’ 화면은 입시 관리 권한이 있는 분만 볼 수 있습니다. 필요하면 관리자에게 권한을 요청하세요.", go: { href: admHref(app.ws), label: "학생 목록으로 가기" } });
  if (C.ws !== app.ws) { Object.assign(C, { ws: app.ws, data: null, err: "", loading: false, src: "", chip: "", q: "" }); C.seq++; }
  if ((!C.data || away) && !C.err && !C.loading) void load(app);
  const d = C.data;
  const n = (s: Src) => d?.files.filter((f) => f.source === s).length ?? 0;
  // [이미 합격한 학생 채우기]: 처음 한 번 쓰는 일이라 주된 단추가 아닌 보통 단추, 채울 학생이 0명이면 그리지 않음(총괄 msg_fc97057afaa7 1 — 화면 종류 '보기 전용 목록')
  const actions = d?.wide && d.fill > 0 ? html`<button class="btn" ?disabled=${!!C.busy} @click=${() => void fill(app)}>${C.busy === -1 ? "세는 중…" : "이미 합격한 학생 채우기"}</button>` : undefined;
  const off = d?.ready.extract ?? null;
  // 최종 합격인데 자동 사례가 아직 없는 학생은 같은 표의 '등록 전' 줄(등록 방식 = 자동, 상태 = 채우기 대상 / 생기부 없음 — 등록·원본·뽑기 칸 없음). 표 둘로 나누면 칸이 적은 표가 넓은 화면에서 비어 보여 하나로(화면 점수표 F)
  const pend: Row[] = (d?.waiting ?? []).map((w) => ({ id: -w.track_id, source: "auto", outcome: w.outcome, status: "active", school_name: "", created_at: "", parse_status: "", school_year: w.school_year,
    name: w.name, name_no: w.name_no, same_tag: w.same_tag, chars: 0, cases: 0, extracted: false, job_id: null, job_kind: null, wait: w }));
  const q = C.q.trim();
  const base: Row[] = [...pend, ...(d?.files ?? [])].filter((f) => (!C.src || f.source === C.src) && (!q || (f.name ?? "").includes(q) || namedAs(q, f)));
  // 빠른 거름 칩(생기부 진단 목록과 같은 부품 qchips — 할 일 있는 줄의 수가 거르기 전에도 보임). [뽑기 시작] 칸은 '뽑기 대기' 칩을 켰을 때만(진단 목록의 할 일 칸과 같은 꼴 — 총괄 msg_95f2e9822d59 (1))
  const chips: QChip<Row>[] = [
    { key: "wait", label: "등록 전", test: (f) => !!f.wait },
    { key: "ex", label: "뽑기 대기", test: (f) => !f.wait && stateOf(f) === "뽑기 대기", tone: "warn" },
    ...(d?.files.some((f) => stateOf(f) === "뽑기 실패") || C.chip === "bad" ? [{ key: "bad", label: "뽑기 실패", test: (f: Row) => !f.wait && stateOf(f) === "뽑기 실패", tone: "warn" } as QChip<Row>] : []),
  ];
  const list = byChip(base, chips, C.chip);
  const exOn = C.chip === "ex" && !!d?.wide;
  const dash = (t = "-") => html`<span class="note">${t}</span>`; // 빈 칸은 사이트 다른 표와 같은 '-'(총괄 msg_5cc91d41c578 4)
  const fcols: Col<Row>[] = [
    { key: "n", label: "학생", left: true, fit: true, value: (f) => who(f), cell: (f) => who(f) || dash(d?.wide ? "-" : "가림") },
    { key: "o", label: "합격", fit: true, value: (f) => OUT_KO[f.outcome] ?? "" },
    { key: "sc", label: "학교", fit: true, value: (f) => f.school_name, cell: (f) => f.school_name || dash() }, // 어느 학교 합격 사례인지(사례 파일에 적힌 학교 — 등록 전 줄은 아직 없음)
    { key: "y", label: "학년도", num: true, fit: true, value: (f) => f.school_year, cell: (f) => (f.school_year == null ? dash() : String(f.school_year)) },
    { key: "src", label: "등록 방식", fit: true, value: (f) => SRC_KO[f.source] },
    // 뽑기 실패는 까닭과 [다시 하기]를 칩을 켜지 않아도 보인다(합격을 넣은 선생님은 이 화면을 볼 수 없어 관리가 여기서 알아챈다)
    { key: "st", label: "상태", value: (f) => (f.wait ? waitState(f.wait) : stateOf(f)), cell: (f) => (f.wait ? waitState(f.wait) : f.failed && stateOf(f) === "뽑기 실패" ? html`<div style="display:grid;gap:4px;justify-items:center"><span><span class="chip bad">뽑기 실패</span>${d?.wide
      ? html` <button class="btn sm" aria-label=${`${who(f)} 뽑기 다시 하기`} ?disabled=${!!C.busy || !!off} @click=${() => void extract(app, f)}>${C.busy === f.id ? "시작하는 중…" : "다시 하기"}</button>` : nothing}</span><span class="note">${f.failed}</span></div>` : stateOf(f)) },
    { key: "at", label: "등록한 날", fit: true, value: (f) => f.created_at, cell: (f) => (f.wait ? dash() : html`<span class="nw">${ymd(f.created_at)}</span>`) },
    { key: "orig", label: "원본", act: true, value: () => null, cell: (f) => (f.wait ? dash() : f.purged ? dash("원본 삭제됨") : html`<button class="lnk adm-lnk" @click=${() => void openOriginal(app, f)}>원본 보기</button>`) },
    ...(exOn ? [{ key: "ex", label: "사례 뽑기" /* 칸 이름 = 하는 일('할 일' 금지, 총괄 msg_c873b931c9db 3) */, act: true, value: () => null, cell: (f: Row) => (!f.wait && stateOf(f) === "뽑기 대기"
      ? html`<button class="btn sm" ?disabled=${!!C.busy || !!off} @click=${() => void extract(app, f)}>${C.busy === f.id ? "시작하는 중…" : "뽑기 시작"}</button>` : dash()) } as Col<Row>] : []),
  ];
  const setChip = (k: string) => { C.chip = k; app.redraw(); };
  const cond = d ? condBar(app, { summary: [`등록 방식 ${C.src ? SRC_KO[C.src] : "전체"}`, q ? `검색: ${q}` : "", chips.find((c) => c.key === C.chip)?.label ?? ""].filter(Boolean).join(" · "), center: centerPick({ name: "전체 센터" }),
    first: cf(html`<select class="sel" aria-label="등록 방식" @change=${(e: Event) => { C.src = (e.target as HTMLSelectElement).value as "" | Src; app.redraw(); }}>
      <option value="" .selected=${live(!C.src)}>전체</option>${(["legacy", "auto", "manual"] as Src[]).filter((s) => s !== "manual" || n("manual")).map((s) => html`<option value=${s} .selected=${live(C.src === s)}>${SRC_KO[s]}</option>`)}</select>`, "등록 방식"),
    body: html`${cf(html`<input class="sel" type="search" aria-label="학생 검색" placeholder="학생 이름 검색" .value=${live(C.q)} @input=${(e: Event) => { C.q = (e.target as HTMLInputElement).value; app.redraw(); }}>`)}${qchips(base, chips, C.chip, setChip)}` }) : undefined;
  const body = C.err ? failHere(C.err, () => { C.err = ""; void load(app); }) : !d ? html`<div class="loading" role="status">불러오는 중…</div>` : html`
    ${aiWhy(app, off, "AI 키가 아직 없어 문장 뽑기를 할 수 없습니다. 원장님이 서버 설정에 직접 넣으면 쓸 수 있습니다.")}
    <div class="card" aria-label="합격 사례 목록">
      ${table(list, fcols, C.ft, { redraw: app.redraw, label: "합격 사례", narrow: ["n", "st", "orig"], empty: "합격 사례가 없습니다." })}
    </div>`;
  // 센터: 작업공간 전체를 보는 화면이라 '전체 센터' 이름만(누르지 않음 — 한 센터 계정의 이름만 표시와 같은 모양, 총괄 msg_fc97057afaa7 3)
  if (d) fillNarrow("합격 사례", 3);
  // 머리 옆 한 마디(총괄 msg_5dd1c7a93bf0 4 — 표 위아래 긴 안내는 없앰, 자세한 것은 사용 안내 3절)
  const sub = html`<span class="hfacts">최종 합격이면 자동 등록</span>`;
  return html`${head({ title: "합격 사례", center: d ? undefined : centerPick({ name: "전체 센터" }), chips: sub, cond, actions })}<div class="content">${body}</div>`;
}
