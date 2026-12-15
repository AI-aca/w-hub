// 학생 한 명 화면: 머리(이름·센터(작업공간 B 는 센터 1곳이라 숨김)·구분·학교·보관 칩, 저장 표시, [보관]) + 탭(뼈대 확정 3절 — 위 띠와 같은 이름·차례):
//   [학생 정보]·[모의고사]·[내신]·[실전특강]·〔입시: [생기부]·[자소서]·[면접]·[지원·합격]〕. [바뀐 내역]은 학생 정보 탭 맨 아래 펼침.
// 탭 조회(docs/학생화면_탭_조회.md): 위 띠에 없는 메뉴·묶음이 null(= 그 영역을 볼 수 없음)이면 그 탭을 숨기고, 기록이 없으면 자리를 지키며 흐리게(기록 없음·대상 아님).
// 탭 목록에 없는 주소(#/…/students/<id>/<모르는 키>)는 말없이 학생 정보로 보내지 않고 공용 안내(unknownScreen). 옛 탭 주소(scores·admission·history)는 새 탭 주소로 바꿔 적는다.
// 보관: 수강 중인 실전특강 반(active_classes)이 있으면 확인 창에서 그 반 목록을 보이고 '함께 빼기'를 고르게 한다(studentArchive leave_classes).
import { html, nothing, type TemplateResult } from "lit-html";
import { api } from "../../shared/core/api";
import { errMsg, nw, openDialog, personName, toast, ymdhm } from "../../shared/ui/ui";
import type { App } from "../../shell/app";
import { can } from "../../shell/app";
import { head, type Tab, visibleMenus } from "../../shell/layout";
import { unknownScreen } from "../../shell/denied";
import { conflictBox, formBody, saveView } from "./info";
import { type Hist, label, loadDetail, loadList, type Load, S, type Student, toList, toOne } from "./state";
import { classTab } from "./tab_class";
import { mockTab, naesinTab } from "./tab_scores";
import { admDim, admissionTab, type AdmPart } from "./tab_admission";
import { thisYear, trackCard, yearsCard, yearTrackChips } from "./tracks";

/** 탭 = 위 띠와 같은 이름·같은 차례(뼈대 확정 3절): 학생 정보 · 모의고사 · 내신 · 실전특강 · 〔입시: 생기부 · 자소서 · 면접 · 지원·합격〕.
 *  위 띠에 없는 메뉴(권한이 없거나 그 작업공간에 없는 영역 — 작업공간 B 는 모의고사·실전특강 없음)의 탭은 숨긴다. 차례는 학생마다 바꾸지 않는다. */
export const TAB_KEYS = ["info", "mock", "naesin", "class", "record", "essay", "interview", "apply"] as const;
type TabKey = typeof TAB_KEYS[number];
const ADM: readonly TabKey[] = ["record", "essay", "interview", "apply"];
/** 옛 탭 주소 → 새 탭(즐겨찾기·옛 링크). 바뀐 내역은 학생 정보 안 펼침으로 */
const OLD: Record<string, TabKey> = { scores: "mock", admission: "record", history: "info" };

/** 탭 묶음이 null(= 그 영역을 볼 수 없음)인지. 받는 중·오류면 아직 모름(false) */
function denied(key: TabKey): boolean {
  const t = S.tabs;
  if (key === "mock") return !!t.scores.data && t.scores.data.mock == null;
  if (key === "naesin") return !!t.scores.data && t.scores.data.naesin == null;
  if (key === "class") return !!t.cls.data && t.cls.data.courses == null;
  if (ADM.includes(key)) return !!t.adm.data && t.adm.data.admission == null;
  return false;
}
/** 기록이 없어 흐리게 둘 까닭(자리는 지킴). 기록이 있거나 아직 모르면 "" */
function dimOf(app: App, key: TabKey): string {
  const t = S.tabs;
  if (key === "mock") return t.scores.data?.mock && !t.scores.data.mock.exams.length ? "기록 없음" : "";
  if (key === "naesin") return t.scores.data?.naesin && !t.scores.data.naesin.rows.length ? "기록 없음" : "";
  if (key === "class") return t.cls.data?.courses && !t.cls.data.courses.length ? "기록 없음" : "";
  if (ADM.includes(key) && t.adm.data) return admDim(app, t.adm.data, key as AdmPart);
  return "";
}

export function detailMain(app: App, cn: (id: number | null) => string): TemplateResult {
  const d = S.detail!;
  const s = d.student;
  const base = (t: string) => toOne(app, s.id, t);
  const menus = new Set(visibleMenus(app).map((m) => m.key));
  const shown = (k: TabKey) => k === "info" || (menus.has(k) && !denied(k));
  let want = app.route.parts[1] ?? "";
  let openHist = false;
  if (OLD[want]) {
    // 옛 주소는 새 탭 주소로 바꿔 적는다(기록 칸을 늘리지 않음). 옛 [성적]은 모의고사가 없으면 내신으로
    openHist = want === "history";
    want = want === "scores" && !menus.has("mock") ? "naesin" : OLD[want];
    history.replaceState(history.state, "", base(want)); // toOne 이 조건(?y=…)까지 붙인다
  }
  const missing = unknownScreen("학생", want, TAB_KEYS, { href: base("info"), label: "‘학생 정보’ 탭으로 가기" });
  if (missing) return missing;
  const tab = (want || "info") as TabKey;
  const LABEL: Record<TabKey, string> = { info: "학생 정보", mock: "모의고사", naesin: "내신", class: "실전특강", record: "생기부", essay: "자소서", interview: "면접", apply: "지원·합격" };
  const tabs: Tab[] = TAB_KEYS.map((k) => {
    const dim = dimOf(app, k);
    return { key: k, label: LABEL[k], href: base(k), off: k !== tab && !shown(k), group: ADM.includes(k) ? "입시" : undefined, dim: !!dim, sub: dim || undefined };
  });
  const yr = S.year || thisYear(), years = d.years ?? {};
  const back = () => html`<a class="btn" href=${base("info")}>‘학생 정보’ 탭으로</a>`;
  const sc = S.tabs.scores, adm = S.tabs.adm;
  let body: TemplateResult;
  if (tab === "mock") body = pending(sc, "모의고사") ?? mockTab(app, sc.data!) ?? hiddenTab("모의고사", back);
  else if (tab === "naesin") body = pending(sc, "내신") ?? naesinTab(app, sc.data!) ?? hiddenTab("내신", back);
  else if (tab === "class") body = pending(S.tabs.cls, "실전특강") ?? classTab(app, S.tabs.cls.data!) ?? hiddenTab("실전특강", back);
  else if (ADM.includes(tab)) body = pending(adm, LABEL[tab]) ?? admissionTab(app, s.id, adm.data!, tab as AdmPart) ?? hiddenTab("입시", back);
  else {
    const tracks = d.tracks
      ? trackCard(d.tracks, years, yr, {
        studentId: s.id, admin: can(app, "students", "admin"), busy: S.trackBusy, me: app.me.user,
        setBusy: (b) => { S.trackBusy = b; app.redraw(); },
        done: (t) => { d.tracks = t; void loadList(app); void loadDetail(app, s.id); },
        admEdit: can(app, "admission", "editor"), reload: () => { void loadList(app); void loadDetail(app, s.id); },
        work: S.pick === "record" || app.route.q.w === "record" ? "record" : "manage",
      })
      : yearsCard(years);
    body = html`${tracks}${formBody(app, s)}${historyBox(app, d.history, openHist)}`;
  }
  return html`${head({
    crumb: html`<a href=${toList(app)}>학생</a>`, // 한 건을 연 화면: 경로 = 목록 화면(눌러서 돌아감), 제목 = 그 학생(화면_기준 3장 3번)
    title: html`${label(s)}`,
    chips: html`${s.center_id != null && app.ws !== "yonsei" ? html`<span class="chip">${cn(s.center_id)}</span>` : nothing}${d.tracks ? yearTrackChips(years, yr) : nothing}${s.school_name ? html`<span class="chip">${s.school_name}</span>` : nothing}${s.status === "archived" ? html`<span class="chip warn">보관됨</span>` : nothing}`,
    save: saveView(app),
    actions: can(app, "students", "admin") ? html`<button class="btn" @click=${() => void archive(app, s, s.status !== "archived")}>${s.status === "archived" ? "보관 해제" : "보관"}</button>` : undefined,
    tabs, tab,
  })}<div class="content">${conflictBox(app)}${body}</div>`;
}

/** 받는 중·오류면 그 안내(그 탭 주소로 바로 들어온 경우). 받았으면 undefined */
function pending<T>(l: Load<T>, what: string): TemplateResult | undefined {
  if (l.err) return html`<div class="card"><div class="cb"><div class="empty" role="alert">${what} 기록을 불러오지 못했습니다: ${l.err}</div></div></div>`;
  if (!l.data) return html`<div class="loading">불러오는 중…</div>`;
  return undefined;
}
/** 묶음이 null(볼 수 없음)인데 주소로 들어온 경우 */
const hiddenTab = (what: string, back: () => TemplateResult) => html`<div class="card" data-testid="stu-tab-hidden"><div class="cb">
  <p style="margin:0 0 12px">이 계정으로는 이 학생의 ${what} 기록을 볼 수 없습니다. 필요하면 원장님께 권한을 요청해 주세요.</p>${back()}</div></div>`;

const KIND: Record<string, string> = { students: "학생 정보", class: "실전특강" };
/** [바뀐 내역]: '학생 정보' 탭 맨 아래 펼침(뼈대 확정 3절 — 따로 탭을 두지 않음). 학생 정보와 실전특강 수강(반 이동 W2반 → W3반 등)을 한 목록에, 구분 칩과 과정 이름으로 가른다.
 *  옛 …/history 주소로 오면 펼친 채 연다 */
function historyBox(app: App, rows: Hist[], open: boolean): TemplateResult {
  return html`<details class="card stu-hist" style="margin-top:14px" ?open=${open}><summary class="ch"><h3>바뀐 내역</h3><span class="note">${rows.length ? `${rows.length}건` : "아직 없음"}</span></summary>
    <div class="cb">${rows.length ? historyList(app, rows) : html`<div class="empty">아직 바뀐 내역이 없습니다.</div>`}</div></details>`;
}
function historyList(app: App, rows: Hist[]): TemplateResult {
  const val = (v: unknown) => String(v ?? "") || "(없음)";
  return html`<ul class="tl" data-testid="stu-history">${rows.map((h) => {
    const area = h.area ?? "students";
    const changes = h.detail.changes as Record<string, [unknown, unknown]> | undefined;
    const course = area === "class" ? String(h.detail.course ?? "") : "";
    return html`<li data-area=${area}><div class="d">${ymdhm(h.at)}</div>
      <div class="t"><span class="chip ${area === "class" ? "info" : ""}">${KIND[area] ?? area}</span>${course ? html` <span class="chip">${course}</span>` : nothing}
        <b>${nw(h.action)}</b> · ${personName(h.email, h.name, app.me.user)}
        ${changes ? html`<div class="note">${Object.entries(changes).map(([k, [a, b]]) => html`${k}: ${val(a)} → ${val(b)}<br>`)}</div>` : nothing}</div></li>`;
  })}</ul>`;
}

/** 보관 / 보관 해제. 보관은 확인 창에서 묻고, 수강 중인 실전특강 반이 있으면 그 반에서도 뺄지 고르게 한다 */
async function archive(app: App, s: Student, archived: boolean): Promise<void> {
  if (!archived) { await runArchive(app, s, false, false); return; }
  const act = S.detail?.active_classes ?? [];
  let leave = false, busy = false;
  openDialog("학생 보관", (close, redraw) => html`<div class="db" data-testid="stu-archive">
      <p style="margin:0 0 10px">${label(s)} 학생을 보관할까요? 성적·기록은 그대로 남고 명단에서만 빠집니다.${app.ws === "weiz" || app.ws === "yonsei" ? " 열려 있는 학생 자소서 링크는 닫힙니다." : ""}</p>
      ${act.length ? html`<p style="margin:0 0 6px">이 학생은 실전특강 반 ${act.length}곳에 수강 중입니다.</p>
        <ul style="margin:0 0 10px;padding-left:18px">${act.map((c) => html`<li>${c.course} · ${c.class_name || "반 없음"}${c.course_active ? nothing : html` <span class="chip">쓰지 않는 과정</span>`}</li>`)}</ul>
        <label class="chk"><input type="checkbox" .checked=${leave} @change=${(e: Event) => { leave = (e.target as HTMLInputElement).checked; redraw(); }}>수강 중인 실전특강 반에서도 함께 빼기</label>
        <p class="note" style="margin:6px 0 0">${leave ? "보관하면서 위 반 모두에서 '빠짐'으로 바꿉니다(실전특강 바뀐 내역에 남음)." : "반에는 그대로 남습니다. 나중에 실전특강 › 학생·반편성에서 뺄 수 있습니다."}</p>` : nothing}
    </div>
    <div class="df"><button class="btn" @click=${close}>취소</button>
      <button class="btn pri" ?disabled=${busy} @click=${async () => { busy = true; redraw(); const ok = await runArchive(app, s, true, act.length > 0 && leave); busy = false; if (ok) close(); else redraw(); }}>${busy ? "보관 중…" : "보관"}</button></div>`);
}

async function runArchive(app: App, s: Student, archived: boolean, leave: boolean): Promise<boolean> {
  try {
    const r = await api<{ left_classes?: number; links_closed?: number }>("studentArchive", { id: s.id, archived, ...(archived ? { leave_classes: leave } : {}) });
    const more = [r.links_closed ? `학생 자소서 링크 ${r.links_closed}개를 닫았습니다.` : "", r.left_classes ? `실전특강 반 ${r.left_classes}곳에서 뺐습니다.` : ""].filter(Boolean).join(" ");
    toast(`${archived ? "보관했습니다." : "보관을 해제했습니다."}${more ? ` ${more}` : ""}`, "ok");
    await loadList(app);
    await loadDetail(app, s.id);
    return true;
  } catch (e) { toast(errMsg(e), "bad"); return false; }
}
