// 기출 분석 › 엑셀로 올리기(docs/내신화면_서버.md anaUpload):
//   파일 읽기(.xlsx·CSV·TSV) → 미리 보기 창(extractExam, 뼈대 9절 — 짧은 일이라 창) → [적용] 시 anaUpload 로 바로 저장(되돌리기는 [바뀐 내역]).
//   올리기가 도는 동안 E.busy 로 삭제·되돌리기·올리기·검사 단추를 잠근다.
import { html, nothing, type TemplateResult } from "lit-html";
import { api, ApiError } from "../../shared/core/api";
import { readXlsx } from "../../shared/core/xlsx_read";
import { type Extracted, extractExam, FIELD_LABEL, parseDelimited, type Sheet, toQuestions, uploadRequired } from "../../shared/core/paper_calc";
import { filePick } from "../../shared/ui/file_pick";
import { type DialogHandle, openDialog } from "../../shared/ui/dialog";
import { errMsg, openChoice, savingLeave, toast } from "../../shared/ui/ui";
import type { App } from "../../shell/app";
import { A, keyStr, loadList, loadMarks, schoolOf } from "./state";
import { applySheetRes, E, ensurePaper, openEditor, type PaperRow, type SheetQ } from "./editor";

// key = 미리 보기를 만든 시험(keyStr). 시험을 바꾸면 앞 시험의 미리 보기는 버린다 — 앞 시험 문항이 새 시험에 저장되지 않게(#161 두 번째 확인 검수 중간 1 과 같은 꼴)
export const UP = { open: false, name: "", info: "", err: "", plan: null as Extracted | null, key: "" };
/** 열린 미리 보기 창(하나) */
let dlg: DialogHandle | null = null;
const shut = () => { Object.assign(UP, { open: false, plan: null, info: "", err: "", key: "" }); const d = dlg; dlg = null; d?.close(); };
const redraw = (app: App) => { dlg?.redraw(); app.redraw(); };

export async function readSheets(f: File): Promise<Sheet[]> {
  if (/\.xls$/i.test(f.name)) throw new Error(".xls 파일(엑셀 97-2003 형식)은 열 수 없습니다. 엑셀에서 .xlsx 또는 CSV 로 다시 저장해 올려 주세요.");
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
  if (!dlg) dlg = openDialog("엑셀로 올리기", () => uploadBody(app), { leave: savingLeave(() => E.busy), onClose: () => { dlg = null; Object.assign(UP, { open: false, plan: null, info: "", err: "", key: "" }); app.redraw(); } });
  redraw(app);
  try {
    const r = extractExam(await readSheets(f), { layout: E.layout, level: E.level, schoolName: schoolOf()?.name ?? "", grade: A.grade, year: A.year, sem: A.sem, period: A.period });
    if (r.errors.length && !r.qs.length && !r.comment) { UP.err = `넣을 수 없습니다\n${r.errors.join("\n")}`; UP.info = ""; }
    else if (!r.qs.length && !r.comment && !r.author) { UP.err = `읽을 내용이 없습니다\n제목 줄에 ${reqNames().join(", ")} 열이 있는지, 지금 고른 시험의 행이 있는지 확인하세요.`; UP.info = ""; }
    else { UP.plan = r; UP.info = ""; }
    if (UP.key !== key) return; // 읽는 사이 다른 파일·시험으로 바뀜
  } catch (e) { UP.err = errMsg(e); UP.info = ""; }
  redraw(app);
}

/** 적용. 계획(p)·그 계획의 시험(key)은 인자로 받는다 — 적용 중 창을 닫아 UP 가 비어도 [그래도 올리기]가 그때의 계획으로 올린다.
 *  시험이 그새 바뀌었으면 올리지 않고 까닭을 알린다(말없이 끝나는 길 없음) */
async function apply(app: App, force = false, p = UP.plan, key = UP.key): Promise<void> {
  if (!p || E.busy) return;
  if (key !== keyStr()) { toast("고른 시험이 바뀌어 올리지 않았습니다. 그 시험을 다시 고른 뒤 파일을 올려 주세요.", "bad"); return; }
  E.busy = true; redraw(app);
  try {
    const id = await ensurePaper(app);
    const body: Record<string, unknown> = { id, base: E.ver, force };
    if (p.qs.length) body.questions = toQuestions(E.layout, p.qs);
    if (p.comment) body.comment = p.comment;
    if (p.author) body.author = p.author;
    const r = await api<{ paper: PaperRow | null; questions: SheetQ[]; ver: number }>("anaUpload", body);
    applySheetRes(r);
    E.busy = false; // 바쁨을 끈 뒤 닫는다(닫힌 뒤 연 단추로 커서가 돌아가게)
    shut();
    E.saved = `자동 저장됨 ${new Date().toTimeString().slice(0, 5)}`; E.failed = false;
    void loadMarks(app, true); void loadList(app, true, false);
    toast(`${p.qs.length ? p.qs.length + "문항" : ""}${p.comment ? (p.qs.length ? "과 " : "") + "총평" : ""}을 올렸습니다. 되돌리려면 [바뀐 내역]을 쓰세요.`, "ok");
  } catch (e) {
    if (e instanceof ApiError && e.status === 409 && e.code === "conflict") {
      E.busy = false; redraw(app);
      openChoice("다른 분이 먼저 수정했습니다", (close) => html`
        <div class="db">이 시험을 연 뒤에 다른 분이 수정했습니다. 최신 내용을 불러오거나, 그래도 올릴 수 있습니다(올리기 전 내용은 [바뀐 내역]에서 되돌릴 수 있습니다).</div>
        <div class="df">
          <button class="btn" @click=${close}>취소</button>
          <button class="btn" @click=${() => { close(); void apply(app, true, p, key); }}>그래도 올리기</button>
          <button class="btn pri" @click=${() => { close(); shut(); void openEditor(app, true); }}>다시 불러오기</button>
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
  const sc = schoolOf()?.name ?? "", p = UP.plan;
  return html`<div class="db an-up">
    <div><b>엑셀(.xlsx) 또는 CSV 파일</b>로 지금 시험(${sc} ${A.grade}학년 ${A.sem}학기 ${A.period})의 문항을 한꺼번에 올립니다.<br>
      반드시 <b>${reqNames().join(" · ")}</b> 열이 있어야 합니다.${E.layout === "english" ? " 문항 내용·비고 열은 있으면 함께 들어갑니다(없어도 됨)." : " 비고 열은 있으면 함께 들어갑니다."}
      총평·작성자는 열로 있거나 표 아래 '총평'·'작성자' 행으로 있으면 함께 들어갑니다.<br>
      <span class="note">적용하면 바로 저장되며, 올리기 전 내용은 [바뀐 내역]에서 되돌릴 수 있습니다.</span></div>
    <div style="margin-top:8px;white-space:pre-line">${UP.info}${UP.err ? html`<span class="err">${UP.err}</span>` : nothing}
      ${p ? html`<b>미리 보기</b> · ${UP.name}<br>문항 <b>${p.qs.length}개</b>${p.qs.length ? "" : " (문항은 그대로 둡니다)"} · 총평 <b>${p.comment ? "있음" : "없음"}</b> · 작성자 <b>${p.author || "없음"}</b>
        <br><span class="note">읽은 시트: ${p.used.join(", ")}</span>${p.errors.length ? html`<br><span style="color:var(--warn)">${p.errors.join("\n")}</span>` : nothing}` : nothing}</div>
    <div class="an-tools" style="margin:10px 0 0">${uploadButton(app, "다른 파일 고르기", E.busy)}</div>
  </div>
  <div class="df"><div class="sp"></div><button class="btn" ?disabled=${E.busy} @click=${() => dlg?.cancel()}>닫기</button>
    <button class="btn pri" ?disabled=${!p || E.busy} @click=${() => void apply(app)}>적용</button></div>`;
}
