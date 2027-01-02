// 시험지 사진·PDF 올려 분석(항목 150) — 미스매칭 경고 창(② 글자 읽기 끝, 서버 상태 meta). 시험지 정보가 우선이다(원장님 결정):
//   [시험지 정보로 바꾸기](anaAiMeta sheet — 열쇠를 시험지 값으로, 중복이면 다시 묻고 dup_ok) ·
//   [시험지 정보 고치고 다시 비교](AI 가 시험 정보를 잘못 읽었을 때: 읽은 시험 정보를 고쳐 원문 사람 수정본으로 저장 anaAiPageEdit → anaAiMeta recheck, AI 다시 부르지 않음) ·
//   [취소](분석 취소 anaAiCancel). '고른 값 그대로' 단추는 두지 않는다.
//   학교 이름만 다르게 적힌 경우(지역 이름·꼬리말을 떼어도 다름 — 총괄 결정 10): [같은 학교가 맞음](anaAiMeta school_ok)으로 선생님이 확인한다(별칭 표는 없음). 단추는 시험지 학교가 명부에 없을 때(reason not_in_roster)만 보인다 — 명부의 다른 학교와 같으면 서버가 409.
//   쪽마다 다르게 읽혀 가장 많은 값을 정할 수 없으면(같은 수 — reason split) [시험지 정보로 바꾸기]를 막고 고쳐 다시 비교하게 한다. 그 칸은 빈 칸으로 열고 비운 채 비교하지 못하게 한다.
//   판정 표의 '시험지 값' 아래에는 서버가 남긴 까닭(note — 1차 지필 → 중간 등)을 시험지 글과 함께 보인다.
import { html, nothing, type TemplateResult } from "lit-html";
import { live } from "lit-html/directives/live.js";
import { api, ApiError } from "../../shared/core/api";
import { type DialogHandle, openDialog } from "../../shared/ui/dialog";
import { ask, errMsg, savingLeave, toast } from "../../shared/ui/ui";
import { leftScreen } from "../../shared/ui/leave_wait";
import { failHandled } from "../../shared/ui/net";
import { can, type App } from "../../shell/app";
import { href, onlyHere, withQ } from "../../shared/core/route";
import { A, loadMarks } from "./state";
import { AIS, follow, type MetaCheck, tick } from "./ai_state";
import { josa } from "../../shared/core/josa";

export const META_KO: Record<string, string> = { school: "학교", year: "학년도", grade: "학년", semester: "학기", period: "시험", subject: "과목" };
const FIELDS = ["school", "year", "grade", "semester", "period", "subject"];
/** 단위는 숫자에만 붙인다 — 쪽마다 다르게 읽힌 글('2학년 / 3학년')에는 이미 들어 있다 */
const show = (v: unknown, f: string) => (v === null || v === undefined || v === "" ? "(못 읽음)" : /^\d+$/.test(String(v)) && f === "grade" ? `${v}학년` : /^\d+$/.test(String(v)) && f === "semester" ? `${v}학기` : String(v));
let dlg: DialogHandle | null = null;
/** 창 하나의 값. 창을 열 때마다 새로 만든다 — 답을 기다리는 사이 다른 시험의 창이 열려도 앞 일은 제 것만 읽고 쓴다(전에는 옮긴 시험의 학교 · 학년도가 앞 시험의 원문에 적혔다) */
const fresh = () => ({ busy: false, edit: false, vals: {} as Record<string, string> });
let M = fresh();
/** 누른 때의 분석과 창. here() = 아직 그것을 보고 있는가, away() = 떠났으면 알림 앞에 붙일 시험 이름 */
const pressed = (id = AIS.runId) => { const m = M, r = AIS.got?.run, here = () => AIS.runId === id && M === m, name = r ? `[${r.school} ${r.grade}학년 ${r.semester}학기 ${r.period} ${r.subject}] ` : "";
  return { id, m, here, name, away: () => (here() ? "" : name) }; };

/** 칸별 표 "고른 값 / 시험지 값" */
export function metaTable(c: MetaCheck): TemplateResult {
  return html`<div class="tbox"><table class="t" aria-label="시험 정보 대조"><thead><tr><th>칸</th><th>고른 값</th><th>시험지 값</th><th>판정</th></tr></thead>
    <tbody>${FIELDS.map((f) => { const x = c.fields[f]; if (!x) return nothing; return html`<tr class=${x.state === "mismatch" ? "ai-bad" : ""}>
      <td class="l">${META_KO[f]}</td><td>${show(x.cur, f)}</td><td>${show(x.sheet ?? x.text, f)}${x.reason === "not_in_roster" ? html` <span class="chip bad">명부에 없음</span>` : nothing}
        ${x.text && String(x.sheet ?? "") !== x.text ? html`<div class="note">시험지 글: ${x.text}</div>` : nothing}${x.note ? html`<div class="note" data-testid="meta-note">${x.note}</div>` : nothing}</td>
      <td>${x.state === "match" ? "같음" : x.state === "mismatch" ? html`<b>다름</b>` : x.state === "conflict" ? "쪽마다 다름" : "확인 못 함"}</td></tr>`; })}</tbody></table></div>`;
}

/** 진행 확인이 meta 상태를 보면 부른다(ai_state AIS.onMeta). 단추가 모두 쓰기라 내신 분석 편집 권한이 없으면 열지 않는다 */
export function openMeta(app: App): void {
  if (!can(app, "analysis", "editor")) return;
  if (dlg) { dlg.redraw(); return; }
  M = fresh();
  dlg = openDialog("시험 정보가 다릅니다", () => body(app), { size: "m", leave: savingLeave(() => M.busy), lock: () => M.busy, dirty: () => M.edit, onClose: () => { dlg = null; app.redraw(); } });
}

function body(app: App): TemplateResult {
  const c = AIS.got?.run.meta_check;
  if (!c) return html`<div class="db">불러오는 중…</div>`;
  const split = FIELDS.filter((f) => c.fields[f]?.reason === "split").map((f) => META_KO[f]);
  const editRows = html`<div class="an-filters">${FIELDS.map((f) => html`<label>${META_KO[f]}<input class="sel" aria-label=${`시험지의 ${META_KO[f]}`} .value=${live(M.vals[f] ?? "")}
      ?disabled=${M.busy} @input=${(e: Event) => { M.vals[f] = (e.target as HTMLInputElement).value; }}></label>`)}</div>
    <p class="note">시험지에 인쇄된 그대로 적습니다(예: 가상중학교 · 2026 · 2 · 1 · 중간 · 수학). 고친 값은 사람이 고친 원문으로 남고 AI 원본은 그대로 둡니다.</p>`;
  return html`<div class="db">
    <p><b>시험지 정보가 우선입니다.</b> 고른 시험 정보와 시험지에 인쇄된 정보가 다릅니다.</p>
    ${metaTable(c)}
    ${c.fields.school?.reason === "not_in_roster" ? html`<p class="note ai-warn">시험지의 학교가 학교 명부에 없습니다. 맞는 학교면 관리 › [센터·학교·선생님]에서 먼저 넣고, [시험지 정보 고치고 다시 비교]를 누르세요.</p>` : nothing}
    ${split.length ? html`<p class="note ai-warn" data-testid="meta-split">시험지의 ${josa(split.join("·"), "이")} 쪽마다 다르게 읽혀 어느 값인지 정하지 못했습니다. 시험지를 보고 [시험지 정보 고치고 다시 비교]에 인쇄된 값을 적어 주세요.</p>` : nothing}
    ${M.edit ? editRows : nothing}</div>
    <div class="df"><button class="btn" ?disabled=${M.busy} @click=${() => void cancelRun(app)}>취소</button>
      ${M.edit ? html`<button class="btn pri" ?disabled=${M.busy} @click=${() => void recheck(app)}>고친 정보로 다시 비교</button>`
      : html`<button class="btn" ?disabled=${M.busy} @click=${() => startEdit(c)}>시험지 정보 고치고 다시 비교</button>
        ${c.fields.school?.state === "mismatch" && c.fields.school.reason === "not_in_roster" ? html`<button class="btn" ?disabled=${M.busy} @click=${() => void schoolOk(app)}>같은 학교가 맞음</button>` : nothing}
        <button class="btn pri" ?disabled=${M.busy || c.blocked} @click=${() => void toSheet(app)}>시험지 정보로 바꾸기</button>`}</div>`;
}

/** 쪽마다 다르게 읽힌 칸(sheet 없음)은 빈 칸으로 연다 — '2학년 / 3학년' 처럼 이어 붙은 글을 그대로 보내면 첫 값으로 판정된다(검수 Rv304 중간 2). 시험지를 보고 적는다 */
function startEdit(c: MetaCheck): void {
  for (const f of FIELDS) { const x = c.fields[f]; M.vals[f] = x?.state === "conflict" || x?.reason === "split" ? "" : x?.text || (x?.sheet != null ? String(x.sheet) : ""); }
  M.edit = true; dlg?.redraw();
}

async function run(app: App, fn: () => Promise<void>): Promise<void> {
  const at = pressed(), m = at.m;
  if (m.busy) return;
  m.busy = true; dlg?.redraw();
  try { await fn(); } catch (e) { toast(`${at.away()}${errMsg(e)}`, "bad"); } finally { m.busy = false; dlg?.redraw(); app.redraw(); }
}

/** 열쇠를 시험지 값으로 → 조건 줄도 그 시험으로 */
async function toSheet(app: App, dup = false, id = AIS.runId): Promise<void> {
  const at = pressed(id);
  const here = onlyHere();
  await run(app, async () => {
    try { await api("anaAiMeta", { run_id: id, choice: "sheet", dup_ok: dup }); } catch (e) {
      if (e instanceof ApiError && e.code === "duplicate") {
        at.m.busy = false;
        // 메뉴를 옮겼으면 묻지 않는다. 옮겨도 저장된다고 알린 창이라 [닫기]까지 남는 알림으로(실패 띠가 같은 일을 또 알리지 않게 failHandled)
        if (leftScreen("view")) { failHandled("anaAiMeta"); toast(`${at.name}화면을 옮기셔서 시험 정보를 바꾸지 않았습니다(시험지의 시험에 이미 분석 자료가 있음). 그 시험으로 돌아가 다시 눌러 주세요.`, "bad", { away: true, keep: true }); return; }
        if (await ask("이미 등록된 시험입니다", `${e.message}`, "그래도 새로 분석")) await toSheet(app, true, id);
        return;
      }
      throw e;
    }
    if (AIS.runId !== id) return; // 기다리는 사이 다른 시험으로 옮김 — 조건 줄을 바꾸지 않는다
    await tick(app);
    const r = AIS.got?.run;
    // 이 화면을 연 뒤 명부에 넣은 학교면 학교 목록을 다시 받는다 — 모르는 학교로 옮기면 조건 줄이 비고 분석 카드가 사라진다
    if (r && !A.boot?.schools.some((s) => s.id === r.school_id)) await loadMarks(app, true);
    dlg?.close();
    toast("시험 정보를 시험지 값으로 바꿨습니다. 문항 분석을 시작합니다.", "ok");
    if (r) here(() => { // 다른 화면으로 갔으면 끌고 가지 않는다(틀109)
      AIS.key = "";
      location.hash = withQ(href(app.ws, "naesin", "qinput"), { c: r.center_id, y: r.school_year, s: r.subject, l: r.level, sc: r.school_id, g: r.grade, e: `${r.semester}-${r.period}` });
    });
    follow(app, AIS.runId);
  });
}

/** 고친 시험 정보를 시험 정보가 있는 쪽(없으면 첫 쪽)의 원문 수정본에 넣고 다시 판정 */
async function recheck(app: App): Promise<void> {
  // 시험지에서 읽은 칸을 비우면 '확인 못 함'이 되어 고른 값으로 넘어간다 — 시험지 정보 우선 규칙을 비켜 가지 않게 막는다
  //   (쪽마다 다르게 읽힌 칸은 글이 없어도 읽은 칸이다 — 서버도 409 meta_blank 로 막는다)
  const c = AIS.got?.run.meta_check;
  const blanked = FIELDS.filter((f) => { const x = c?.fields[f]; return !!(x && (x.state !== "unknown" || x.text || (x.sheet != null && String(x.sheet) !== ""))) && !(M.vals[f] ?? "").trim(); });
  if (blanked.length) {
    toast(`시험지에서 읽은 칸은 비울 수 없습니다(${blanked.map((f) => META_KO[f]).join(", ")}). 시험지에 인쇄된 값을 적어 주세요.`, "bad");
    return;
  }
  // 학년도·학년·학기는 숫자 하나만(예: '2', '2학년') — 값이 둘이면 판정이 첫 값을 집는다
  const many = ["year", "grade", "semester"].filter((f) => ((M.vals[f] ?? "").match(/\d+/g) ?? []).length > 1);
  if (many.length) {
    toast(`${many.map((f) => META_KO[f]).join(", ")}에는 시험지에 인쇄된 값 하나만 적어 주세요.`, "bad");
    return;
  }
  const at = pressed(), id = at.id, vals = { ...at.m.vals }; // 누른 때 적힌 값
  await run(app, async () => {
    const g = await api<{ pages: { page_key: string; transcript?: Record<string, unknown> | null; transcript_edit?: Record<string, unknown> | null; status: string; ea?: string }[] }>(
      "anaAiGet", { run_id: id, with_text: true });
    const meta = Object.fromEntries(FIELDS.map((f) => {
      const t = (vals[f] ?? "").trim(), n = Number(t);
      const d = t.match(/\d+/)?.[0];
      return [f, t ? (f === "school" || f === "subject" || f === "period" ? { text: t, value: t } : { text: t, value: Number.isInteger(n) ? n : d ? Number(d) : null }) : null];
    }));
    const read = g.pages.filter((p) => p.status === "read");
    const withMeta = read.filter((p) => (p.transcript_edit ?? p.transcript ?? {}).detected_meta);
    for (const p of withMeta.length ? withMeta : read.slice(0, 1)) {
      const w = await api<{ conflict?: boolean }>("anaAiPageEdit", { run_id: id, page_key: p.page_key, transcript: { ...(p.transcript_edit ?? p.transcript ?? {}), detected_meta: meta }, base: p.ea ?? "" });
      if (w.conflict) throw new Error("그사이 다른 분이 이 시험지 원문을 고쳤습니다. 창을 닫았다가 다시 열어 주세요.");
    }
    const r = await api<{ mismatch: boolean }>("anaAiMeta", { run_id: id, choice: "recheck" });
    if (r.mismatch) { at.m.edit = false; if (at.here()) await tick(app); toast(`${at.away()}고친 정보도 고른 값과 다릅니다. 표를 확인해 주세요.`, "bad"); return; }
    toast(`${at.away()}시험 정보가 맞습니다. 문항 분석을 시작합니다.`, "ok");
    if (at.here()) { dlg?.close(); follow(app, id); }
  });
}

/** 학교 이름만 다르게 적힌 같은 학교: 선생님 확인 → 다시 판정(다른 칸이 같으면 분석으로) */
async function schoolOk(app: App): Promise<void> {
  const at = pressed(), id = at.id;
  const x = AIS.got?.run.meta_check?.fields.school;
  if (!(await ask("같은 학교가 맞습니까?", `시험지에는 '${x?.text || x?.sheet || "?"}', 고른 학교는 '${x?.cur ?? ""}' 입니다. 지역 이름·꼬리말을 떼어도 이름이 다릅니다. 시험지를 보고 같은 학교가 맞을 때만 확인해 주세요.`, "같은 학교가 맞음", "돌아가기"))) return;
  await run(app, async () => {
    const r = await api<{ mismatch: boolean }>("anaAiMeta", { run_id: id, choice: "school_ok" });
    if (at.here()) await tick(app);
    if (r.mismatch) { toast(`${at.away()}학교는 같다고 확인했습니다. 다른 칸이 아직 다릅니다.`, "bad"); return; }
    toast(`${at.away()}시험 정보가 맞습니다. 다음 단계로 넘어갑니다.`, "ok");
    if (at.here()) { dlg?.close(); follow(app, id); }
  });
}

async function cancelRun(app: App): Promise<void> {
  const at = pressed(), id = at.id;
  if (!(await ask("분석 취소", "이 AI 분석을 취소할까요? 올린 시험지는 남지만 분석은 다시 처음부터 해야 합니다.", "분석 취소", "돌아가기"))) return;
  await run(app, async () => {
    await api("anaAiCancel", { run_id: id });
    if (at.here()) { dlg?.close(); await tick(app); }
    toast(`${at.away()}분석을 취소했습니다.`, "ok");
  });
}
