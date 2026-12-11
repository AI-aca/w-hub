// 분석 › 설정(관리 권한만, 원본 센터 관리 V-08·B-37~B-43): 과목 · 선택 목록 · 학원 표시 이름 · 존칭·오타 분석 키 상태 · 학교 목록(보기) · 일괄 가져오기(import.ts).
// 과목 저장은 내신과 같이 쓰는 naesinSubjectSave(5-A, 한 과목씩). 새 과목은 같은 형식 과목의 선택 목록(단원 제외)을 복사한다(원본 saveSubjects).
// 일부러 다름: 학교 추가·이름 바꾸기는 관리 › 센터·학교(원장) 한 곳에서만(학교는 성적·명부와 같이 씀). 센터 비밀번호·Gemini 키 입력은 없음(구글 로그인, 키는 원장님이 서버 설정에 직접).
import { html, nothing, type TemplateResult } from "lit-html";
import { live } from "lit-html/directives/live.js";
import { api } from "../../shared/core/api";
import { CODE_KINDS, type CodeKind, KIND_LABEL } from "../../shared/core/paper_calc";
import { errMsg, nw, toast } from "../../shared/ui/ui";
import { card } from "../../shared/ui/card";
import { accessOf, type App } from "../../shell/app";
import { A, centerOf, codesOf, reloadCodes, schoolsOf, type Subject, subjectsOf } from "./state";
import { confirmP } from "./dlg";
import { importBox } from "./import";
import { grow } from "../../shared/ui/textbox";

const SG = { counts: null as null | { schools: Map<number, number>; subjects: Map<string, number> }, countKey: 0,
  newName: "", newLayout: "basic", cSubj: "", cLevel: "중", cKind: "form" as CodeKind, cText: null as string | null, center: null as string | null, busy: false };

async function loadCounts(app: App): Promise<void> {
  try {
    const r = await api<{ schools: { id: number; n: number }[]; subjects: { name: string; n: number }[] }>("anaCounts", { center_id: A.center });
    SG.counts = { schools: new Map(r.schools.map((x) => [x.id, x.n])), subjects: new Map(r.subjects.map((x) => [x.name, x.n])) };
  } catch { SG.counts = { schools: new Map(), subjects: new Map() }; }
  app.redraw();
}
async function run(app: App, fn: () => Promise<void>): Promise<void> {
  if (SG.busy) return;
  SG.busy = true; app.redraw();
  try { await fn(); } catch (e) { toast(errMsg(e), "bad"); } finally { SG.busy = false; app.redraw(); }
}
function putSubjects(list: Subject[]): void {
  if (!A.boot) return;
  A.boot.subjects = [...A.boot.subjects.filter((s) => s.center_id !== A.center), ...list];
}

async function saveSubject(app: App, s: Subject, patch: Partial<Subject> & { delete?: boolean }): Promise<void> {
  await run(app, async () => {
    if (patch.delete && !(await confirmP("과목 삭제", `${s.name} 과목을 삭제할까요? (기록이 없는 과목만 삭제됩니다)`, "삭제"))) return;
    const r = await api<{ subjects: Subject[] }>("naesinSubjectSave", { center_id: A.center, id: s.id, sort: patch.sort ?? s.sort, active: patch.active ?? s.active, delete: patch.delete === true });
    putSubjects(r.subjects); toast("과목을 저장했습니다.", "ok"); void loadCounts(app);
  });
}
async function addSubject(app: App): Promise<void> {
  const name = SG.newName.trim(), layout = SG.newLayout;
  if (!name) { toast("과목 이름을 입력하세요.", "bad"); return; }
  await run(app, async () => {
    const sort = (subjectsOf().length + 1) * 10;
    const r = await api<{ subjects: Subject[] }>("naesinSubjectSave", { center_id: A.center, name, layout, sort, active: true });
    putSubjects(r.subjects);
    let copied = "";
    const from = subjectsOf().find((x) => x.layout === layout && x.name !== name && (A.codes ?? []).some((c) => c.subject === x.name));
    if (from && !accessOf(app, "analysis")?.center_ids && !(A.codes ?? []).some((c) => c.subject === name)) { // 목록 복사는 모든 센터 관리만(검수 L-3)
      for (const level of ["중", "고"]) for (const kind of CODE_KINDS.filter((k) => k !== "unit")) {
        const names = codesOf(kind, from.name, level);
        if (names.length) await api("anaCodesSave", { kind, subject: name, level, names });
      }
      await reloadCodes(app);
      copied = from.name;
    }
    SG.newName = ""; toast(`과목을 만들었습니다.${copied ? ` (${copied} 의 선택 목록을 복사, 단원 제외)` : ""}`, "ok");
  });
}

function subjectsCard(app: App): TemplateResult {
  const cnt = (n: string) => SG.counts?.subjects.get(n) ?? 0;
  return card("과목", html`
    <div class="tbox"><table class="t" aria-label="과목 목록"><thead><tr><th>과목명</th><th>입력 형식</th><th>순서</th><th>사용</th><th>기록</th><th>삭제</th></tr></thead>
      <tbody>${subjectsOf().map((s) => html`<tr><td><b>${s.name}</b></td><td>${nw(s.layout === "english" ? "출처·유형형" : "단원·난이도형")}</td>
        <td><input type="number" style="width:76px" aria-label=${`${s.name} 순서`} .value=${live(String(s.sort))} @change=${(e: Event) => void saveSubject(app, s, { sort: Number((e.target as HTMLInputElement).value) || 0 })}></td>
        <td><label><input type="checkbox" .checked=${live(s.active)} aria-label=${`${s.name} 사용`} @change=${(e: Event) => void saveSubject(app, s, { active: (e.target as HTMLInputElement).checked })}> ${s.active ? "사용" : "사용 안 함"}</label></td>
        <td class="note">${cnt(s.name)}건</td>
        <td><button class="btn sm" ?disabled=${SG.busy || cnt(s.name) > 0} title=${cnt(s.name) ? `입력된 기록 ${cnt(s.name)}건이 있어 삭제할 수 없습니다. 사용을 끄세요.` : "삭제"} @click=${() => void saveSubject(app, s, { delete: true })}>✕</button></td></tr>`)}</tbody></table></div>
    <div class="an-tools" style="margin-top:10px"><input class="sel" style="width:220px" placeholder="새 과목 이름(예: 국어)" aria-label="새 과목 이름" maxlength="20" .value=${live(SG.newName)} @input=${(e: Event) => { SG.newName = (e.target as HTMLInputElement).value; }}>
      <select class="sel" style="width:auto" aria-label="새 과목 입력 형식" @change=${(e: Event) => { SG.newLayout = (e.target as HTMLSelectElement).value; }}>
        <option value="basic" ?selected=${SG.newLayout === "basic"}>단원·난이도형</option><option value="english" ?selected=${SG.newLayout === "english"}>출처·유형형</option></select>
      <button class="btn" ?disabled=${SG.busy} @click=${() => void addSubject(app)}>+ 과목 추가</button>
      <span class="note">이름·형식은 만든 뒤 바꿀 수 없습니다. 기록이 있는 과목은 삭제하지 못하고 사용만 끕니다.</span></div>`);
}

function codesCard(app: App): TemplateResult {
  const subs = subjectsOf();
  if (!subs.some((s) => s.name === SG.cSubj)) SG.cSubj = A.subject || subs[0]?.name || "";
  const cur = codesOf(SG.cKind, SG.cSubj, SG.cLevel).join("\n");
  const text = SG.cText ?? cur;
  const wide = !accessOf(app, "analysis")?.center_ids; // 목록은 모든 센터 공통 — 원장·모든 센터 관리만 고침(서버도 막음, 검수 L-3)
  const change = async (patch: Partial<typeof SG>) => {
    if (SG.cText !== null && SG.cText !== cur && !(await confirmP("선택 목록", "선택 목록이 변경되었지만 아직 저장되지 않았습니다.\n다른 목록으로 바꾸면 저장하지 않은 내용은 사라집니다. 그래도 바꿀까요?", "바꾸기"))) { app.redraw(); return; }
    Object.assign(SG, patch, { cText: null }); app.redraw();
  };
  return card("선택 목록", html`
    <div class="an-filters">
      <label>과목<select @change=${(e: Event) => void change({ cSubj: (e.target as HTMLSelectElement).value })}>${subs.map((s) => html`<option ?selected=${s.name === SG.cSubj}>${s.name}</option>`)}</select></label>
      <label>학교급<select @change=${(e: Event) => void change({ cLevel: (e.target as HTMLSelectElement).value })}>${["중", "고"].map((l) => html`<option ?selected=${l === SG.cLevel}>${l}</option>`)}</select></label>
      <label>종류<select @change=${(e: Event) => void change({ cKind: (e.target as HTMLSelectElement).value as CodeKind })}>${CODE_KINDS.map((k) => html`<option value=${k} ?selected=${k === SG.cKind}>${KIND_LABEL[k]}</option>`)}</select></label>
    </div>
    ${wide ? nothing : html`<div class="note">선택 목록은 모든 센터가 같이 씁니다. 바꾸려면 원장님이나 모든 센터를 맡은 관리 권한이 필요합니다(보기만).</div>`}
    <textarea ${grow()} aria-label="선택 목록" ?disabled=${!wide} style="width:100%;font:inherit;padding:8px 10px;border:1px solid var(--line);border-radius:8px" .value=${live(text)}
      @input=${(e: Event) => { SG.cText = (e.target as HTMLTextAreaElement).value; }}></textarea>
    ${SG.cKind === "unit" ? html`<div class="note">단원은 <b>[중2] 단원명 (22개정)</b> 형식으로 적습니다(학년·개정으로 문항 입력의 단원 목록을 거름).</div>` : nothing}
    <div class="an-tools" style="margin-top:8px"><span class="sp"></span><button class="btn pri" ?disabled=${SG.busy || !wide} @click=${() => void run(app, async () => {
      const names = (SG.cText ?? cur).split("\n").map((s) => s.trim()).filter(Boolean);
      const r = await api<{ codes: typeof A.codes }>("anaCodesSave", { kind: SG.cKind, subject: SG.cSubj, level: SG.cLevel, names });
      A.codes = r.codes; SG.cText = null; toast("목록을 저장했습니다.", "ok");
    })}>목록 저장</button></div>`, "모든 센터 공통 · 위에서부터 표시 순서 · 한 줄에 하나");
}

function centerCard(app: App): TemplateResult {
  const c = centerOf();
  const v = SG.center ?? c?.display_name ?? "";
  return card("학원(센터) 표시 이름", html`
    <div class="an-tools" style="margin:0"><input class="sel" style="min-width:260px" maxlength="60" aria-label="학원 표시 이름" placeholder=${c?.name ?? ""} .value=${live(v)} @input=${(e: Event) => { SG.center = (e.target as HTMLInputElement).value; }}>
      <button class="btn" ?disabled=${SG.busy} @click=${() => void run(app, async () => {
        const r = await api<{ display_name: string }>("anaCenterSave", { center_id: A.center, display_name: v });
        if (c) c.display_name = r.display_name; SG.center = null; toast("저장했습니다.", "ok");
      })}>저장</button>
      <span class="note">문항 리포트·출제 통계 이미지 머리말에 씁니다. 비우면 센터 이름(${c?.name ?? ""}).</span></div>`);
}

export function settingsMain(app: App): TemplateResult {
  if (SG.countKey !== A.center) { SG.countKey = A.center; SG.counts = null; SG.cText = null; SG.center = null; void loadCounts(app); }
  const scs = schoolsOf();
  return html`<div class="set-stack">
    ${subjectsCard(app)}
    ${card("학교 목록", html`
      <div class="tbox"><table class="t" aria-label="학교 목록"><thead><tr><th>학교</th><th>학교급</th><th>사용</th><th>문항 분석 기록</th></tr></thead>
        <tbody>${scs.map((s) => html`<tr><td>${s.name}</td><td>${s.level}</td><td>${s.active ? "사용" : "사용 안 함"}</td><td class="note">${SG.counts?.schools.get(s.id) ?? 0}건</td></tr>`)}</tbody></table></div>`,
      "학교 추가·이름 바꾸기는 관리 › 센터·학교에서(학교는 성적·명부와 같이 씀)")}
    ${codesCard(app)}
    ${importBox(app)}
    ${centerCard(app)}
    ${card("존칭·오타 분석(AI)", html`<div>모든 센터 공통 · ${A.ai ? "✓ 키 설정됨" : "키 없음(분석 안 함 — 저장은 그대로 됩니다)"}</div>
      <div class="note">AI 키와 모델 이름은 원장님이 서버 설정에 직접 넣습니다(화면에는 키를 보이지 않음).</div>`)}</div>`;
}
