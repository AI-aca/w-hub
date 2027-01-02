// 기출 분석 › 엑셀로 넣기(docs/내신화면_서버.md anaUpload):
//   파일 읽기(.xlsx·CSV·TSV) → 미리 보기 창(extractExam, 뼈대 9절 — 짧은 일이라 창) → [적용] 시 anaUpload 로 바로 저장(되돌리기는 [바뀐 내역]).
//   올리기가 도는 동안 E.busy 로 삭제·되돌리기·올리기·검사 단추를 잠근다.
import { html, nothing, type TemplateResult } from "lit-html";
import { api, ApiError } from "../../shared/core/api";
import { readXlsx } from "../../shared/core/xlsx_read";
import { type Extracted, extractExam, FIELD_LABEL, offList, parseDelimited, type Sheet, type SkipRow, toQuestions, uploadRequired } from "../../shared/core/paper_calc";
import { filePick } from "../../shared/ui/file_pick";
import { type DialogHandle, openDialog } from "../../shared/ui/dialog";
import { ask, errMsg, openChoice, savingLeave, toast } from "../../shared/ui/ui";
import { pressEnd } from "../../shared/ui/leave_wait";
import type { App } from "../../shell/app";
import { A, codesOf, keyStr, loadList, loadMarks, schoolOf } from "./state";
import { anyList } from "./offlist";
import { withMemoAsk } from "./memo_ask";
import { ensureOnce } from "./paper_field";
import { applySheetRes, E, ensurePaper, onPaper, openEditor, paperHere, type PaperRow, type SheetQ } from "./editor";

// key = 미리 보기를 만든 시험(keyStr). 시험을 바꾸면 앞 시험의 미리 보기는 버린다 — 앞 시험 문항이 새 시험에 저장되지 않게(#161 두 번째 확인 검수 중간 1 과 같은 꼴)
export const UP = { open: false, name: "", info: "", err: "", plan: null as Extracted | null, key: "" };
/** 열린 미리 보기 창(하나) */
let dlg: DialogHandle | null = null;
const shut = () => { Object.assign(UP, { open: false, plan: null, info: "", err: "", key: "" }); const d = dlg; dlg = null; d?.close(); };
const redraw = (app: App) => { dlg?.redraw(); app.redraw(); };

export async function readSheets(f: File): Promise<Sheet[]> {
  if (/\.xls$/i.test(f.name)) throw new Error(".xls 파일(엑셀 97-2003 형식)은 열 수 없습니다. 엑셀에서 .xlsx 또는 CSV 로 다시 저장해 골라 주세요.");
  if (/\.xlsx$/i.test(f.name)) {
    const sheets = await readXlsx(new Uint8Array(await f.arrayBuffer()));
    return sheets.map((s) => ({ name: s.name, grid: s.rows.map((r) => r.map((c) => String(c ?? ""))) }));
  }
  const text = (await f.text()).replace(/^\uFEFF/, "");
  return [{ name: f.name, grid: parseDelimited(text, /\.tsv$/i.test(f.name) ? "\t" : ",") }];
}

const reqNames = () => uploadRequired(E.layout, E.level).map((k) => FIELD_LABEL[k]);

async function pick(app: App, files: File[]): Promise<void> {
  const f = files[0];
  if (!f) return;
  const key = keyStr();
  Object.assign(UP, { open: true, name: f.name, info: "읽는 중…", err: "", plan: null, key });
  // 적용(저장) 중에 닫으면 '저장은 끝까지 됩니다'라고 묻는다. 고른 파일 칸은 고친 칸으로 세지 않는다(file_pick data-nodirty)
  if (!dlg) dlg = openDialog("엑셀로 넣기", () => uploadBody(app), { leave: savingLeave(() => E.busy), onClose: () => { dlg = null; Object.assign(UP, { open: false, plan: null, info: "", err: "", key: "" }); app.redraw(); } });
  redraw(app);
  try {
    const r = extractExam(await readSheets(f), { layout: E.layout, level: E.level, schoolName: schoolOf()?.name ?? "", grade: A.grade, year: A.year, sem: A.sem, period: A.period });
    if (r.errors.length && !r.qs.length && !r.comment) { UP.err = `넣을 수 없습니다\n${r.errors.join("\n")}`; UP.info = ""; }
    else if (!r.qs.length && !r.comment && !r.author) { UP.err = `읽을 내용이 없습니다\n제목 줄에 ${reqNames().join(", ")} 열이 있는지, 지금 고른 시험의 행이 있는지 확인하세요.${r.skips.length ? `\n빠지는 줄 ${r.skips.length}개: ${r.skips.slice(0, 10).map(skipText).join(" / ")}${r.skips.length > 10 ? " …" : ""}` : ""}`; UP.info = ""; }
    else { UP.plan = r; UP.info = ""; }
    if (UP.key !== key) return; // 읽는 사이 다른 파일·시험으로 바뀜
  } catch (e) { UP.err = errMsg(e); UP.info = ""; }
  redraw(app);
}

const skipText = (x: SkipRow): string => `${x.sheet} ${x.row}줄 — ${x.why}`;
/** 넣기는 하지만 알릴 값 둘 — 한 칸은 한 쪽에만 센다: swap = 바꿔 넣는 칸(난이도 '특별' → '특상', normValue) · off = 적힌 그대로 넣는, 선택 목록에 없는 값 */
function oddOf(p: Extracted): { off: string[]; swap: string[] } {
  const qs = toQuestions(E.layout, p.qs), swapped = (i: number) => !!p.qs[i].difficulty && qs[i].difficulty !== p.qs[i].difficulty;
  const list = offList(E.layout, E.level, A.year, A.grade, qs, (k) => codesOf(k, A.subject, E.level), anyList);
  return {
    off: list.filter((x) => !(x.field === "difficulty" && swapped(x.i))).map((x) => `${p.rows[x.i]}줄 ${FIELD_LABEL[x.field]} ‘${x.value}’`),
    swap: p.qs.flatMap((o, i) => (swapped(i) ? [`${p.rows[i]}줄 난이도 ‘${o.difficulty}’ → ‘${qs[i].difficulty}’${list.some((x) => x.i === i && x.field === "difficulty") ? "(선택 목록에 없는 값)" : ""}`] : [])),
  };
}
/** 다섯 개까지 보이고 나머지는 접어 둔다 */
const some = (a: string[]): TemplateResult => html`${a.slice(0, 5).map((t) => html`<div>${t}</div>`)}${a.length > 5 ? html`<details><summary>나머지 ${a.length - 5}개</summary>${a.slice(5).map((t) => html`<div>${t}</div>`)}</details>` : nothing}`;

/** [적용]: 빠지는 줄이 있으면 한 번 더 묻는다 — 올리면 있던 문항이 모두 바뀌므로 */
async function applyAsk(app: App): Promise<void> {
  const p = UP.plan, key = UP.key;
  if (!p || E.busy) return;
  if (p.qs.length && p.skips.length && !(await ask("빠지는 줄이 있습니다", html`<p style="margin-top:0">엑셀 ${p.total}줄 가운데 <b>${p.skips.length}줄은 넣지 않습니다</b>. 적용하면 이 시험에 있던 문항은 모두 새 문항 ${p.qs.length}개로 바뀝니다.</p>
    <div class="note" style="max-height:200px;overflow:auto">${p.skips.map((x) => html`<div>${skipText(x)}</div>`)}</div>`, "빼고 적용"))) return;
  await apply(app, false, p, key);
}

/** 적용. 계획(p)·그 계획의 시험(key)은 인자로 받는다 — 적용 중 창을 닫아 UP 가 비어도 [그래도 넣기]가 그때의 계획으로 올린다.
 *  시험이 그새 바뀌었으면 올리지 않고 까닭을 알린다(말없이 끝나는 길 없음) */
async function apply(app: App, force = false, p = UP.plan, key = UP.key): Promise<void> {
  if (!p || E.busy) return;
  if (key !== keyStr()) { toast("고른 시험이 바뀌어 넣지 않았습니다. 그 시험을 다시 고른 뒤 파일을 골라 주세요.", "bad"); return; }
  // 새 시험을 만드는 답을 기다리는 사이 다른 시험으로 옮길 수 있다: 글은 누른 시험의 과목 형식으로 다듬고, 판 번호도 만든 시험의 것을 쓴다(옮긴 시험의 판을 보내 '다른 분이 먼저 고쳤다'고 잘못 물었다)
  const at = paperHere(), base = E.ver, qs = toQuestions(E.layout, p.qs), made = at.id ? null : ensureOnce(at);
  E.busy = true; redraw(app);
  try {
    const id = await ensurePaper(app, at), m = await made;
    const body: Record<string, unknown> = { ws: at.ws, id, base: m?.created ? m.ver : base, force };
    if (qs.length) body.questions = qs;
    if (p.comment) body.comment = p.comment;
    if (p.author) body.author = p.author;
    const r = await withMemoAsk((memo_ok) => api<{ paper: PaperRow | null; questions: SheetQ[]; ver: number }>("anaUpload", { ...body, memo_ok }).finally(pressEnd), // 옮겨도 저장된다고 알린 창이라 화면을 옮겼어도 묻는다(고른 파일을 잃지 않게) — 그래서 시험 이름도 적는다
      ` 넣는 시험은 ${at.name}입니다. 넣은 뒤에도 [바뀐 내역]에서 되돌릴 수 있습니다.`);
    if (!r) return; // 메모를 남기려고 그만둠 — 미리 보기 창은 그대로
    if (onPaper(at)) applySheetRes(r);
    E.busy = false; // 바쁨을 끈 뒤 닫는다(닫힌 뒤 연 단추로 커서가 돌아가게)
    shut();
    E.saved = `자동 저장됨 ${new Date().toTimeString().slice(0, 5)}`; E.failed = false;
    void loadMarks(app, true); void loadList(app, true, false);
    toast(`${p.qs.length ? p.qs.length + "문항" : ""}${p.comment ? (p.qs.length ? "과 " : "") + "총평" : ""}을 넣었습니다. 되돌리려면 [바뀐 내역]을 쓰세요.`, "ok");
  } catch (e) {
    if (e instanceof ApiError && e.status === 409 && e.code === "conflict") {
      E.busy = false; redraw(app);
      openChoice("다른 분이 먼저 고쳤습니다", (close) => html`
        <div class="db"><b>${at.name}</b> 시험을 연 뒤에 다른 분이 고쳤습니다. 최신 내용을 불러오거나, 그래도 넣을 수 있습니다(넣기 전 내용은 [바뀐 내역]에서 되돌릴 수 있습니다).</div>
        <div class="df">
          <button class="btn" @click=${close}>취소</button>
          <button class="btn" @click=${() => { close(); void apply(app, true, p, key); }}>그래도 넣기</button>
          <button class="btn" @click=${() => { close(); shut(); void openEditor(app, true); }}>다시 불러오기</button>
        </div>`, { leave: null });
      return;
    }
    toast(errMsg(e), "bad");
  } finally { E.busy = false; redraw(app); }
}

/** 파일 고르기 단추(공용 filePick) */
export function uploadButton(app: App, label: string, disabled: boolean, title?: string): TemplateResult {
  return filePick({ label, title, name: "엑셀 파일 고르기", accept: ".xlsx,.xls,.csv,.tsv", disabled, onFiles: (fs) => pick(app, fs) });
}

/** 지금 고른 시험이 미리 보기를 만든 시험과 다르면(창이 열린 채 주소로 시험이 바뀜) 창을 닫는다 — 앞 시험 문항이 새 시험에 저장되지 않게 */
export function uploadGuard(): void { if (UP.open && UP.key && UP.key !== keyStr()) shut(); }

/** 미리 보기 창 본문: 안내·미리 보기·[다른 파일 고르기] · 아래 줄 [닫기][적용] */
function uploadBody(app: App): TemplateResult {
  const sc = schoolOf()?.name ?? "", p = UP.plan, { off, swap } = p?.qs.length ? oddOf(p) : { off: [], swap: [] };
  return html`<div class="db an-up">
    <div><b>엑셀(.xlsx) 또는 CSV 파일</b>로 지금 시험(${sc} ${A.grade}학년 ${A.sem}학기 ${A.period})의 문항을 한꺼번에 넣습니다.<br>
      반드시 <b>${reqNames().join(" · ")}</b> 열이 있어야 합니다.${E.layout === "english" ? " 세부 내용 열은 있으면 함께 들어갑니다(없어도 됨). 비고 열이 있으면 세부 내용 뒤에 붙입니다." : " 비고 열이 있으면 세부 내용 뒤에 붙입니다."}
      총평·작성자는 열로 있거나 표 아래 '총평'·'작성자' 행으로 있으면 함께 들어갑니다.<br>
      <span class="note">적용하면 바로 저장되며, 넣기 전 내용은 [바뀐 내역]에서 되돌릴 수 있습니다.</span></div>
    <div style="margin-top:8px;white-space:pre-line">${UP.info}${UP.err ? html`<span class="err">${UP.err}</span>` : nothing}
      ${p ? html`<b>미리 보기</b> · ${UP.name}<br>${p.total ? html`<span data-testid="up-count">엑셀 <b>${p.total}줄</b> 가운데 넣는 문항 <b>${p.qs.length}개</b> · 빠지는 줄 <b>${p.skips.length}개</b></span><br>` : nothing}문항 <b>${p.qs.length}개</b>${p.qs.length ? "" : " (문항은 그대로 둡니다)"} · 총평 <b>${p.comment ? "있음" : "없음"}</b> · 작성자 <b>${p.author || "없음"}</b>
        <br><span class="note">읽은 시트: ${p.used.join(", ")}</span>${p.errors.length ? html`<br><span style="color:var(--warn)">${p.errors.join("\n")}</span>` : nothing}` : nothing}</div>
    ${off.length ? html`<div class="note" style="margin-top:8px" data-testid="up-odd"><b>목록에 없는 값 ${off.length}칸</b> — 적힌 그대로 넣습니다${some(off)}</div>` : nothing}
    ${swap.length ? html`<div class="note" style="margin-top:8px" data-testid="up-swap"><b>바꿔 넣는 값 ${swap.length}칸</b> — 오른쪽 값으로 넣습니다${some(swap)}</div>` : nothing}
    <div class="an-tools" style="margin:10px 0 0">${uploadButton(app, "다른 파일 고르기", E.busy)}</div>
    ${p?.skips.length ? html`<div class="callout" style="margin-top:10px" data-testid="up-skip"><div><b>빠지는 줄 ${p.skips.length}개</b> — 넣으려면 엑셀을 고쳐 다시 고르세요${some(p.skips.map(skipText))}</div></div>` : nothing}
  </div>
  <div class="df"><div class="sp"></div><button class="btn" ?disabled=${E.busy} @click=${() => dlg?.cancel()}>닫기</button>
    <button class="btn pri" ?disabled=${!p || E.busy} @click=${() => void applyAsk(app)}>적용</button></div>`;
}
