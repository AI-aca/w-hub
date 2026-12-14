// 학생 한 명 화면: 머리(이름·센터(작업공간 B 는 센터 1곳이라 숨김)·구분·학교·보관 칩, 저장 표시, [보관]) + 탭 다섯 [기본 정보]·[성적]·[실전특강]·[입시]·[바뀐 내역].
// 탭 조회(docs/학생화면_탭_조회.md): 묶음이 null(= 그 영역을 볼 수 없음)이면 그 탭을 숨긴다("준비 중" 글자를 두지 않음, 화면 기준 1-6).
// 탭 목록에 없는 주소(#/…/students/<id>/<모르는 키>)는 말없이 기본 정보로 보내지 않고 공용 안내(unknownScreen).
// 보관: 수강 중인 실전특강 반(active_classes)이 있으면 확인 창에서 그 반 목록을 보이고 '함께 빼기'를 고르게 한다(studentArchive leave_classes).
import { html, nothing, type TemplateResult } from "lit-html";
import { api } from "../../shared/core/api";
import { errMsg, nw, openDialog, personName, toast, ymdhm } from "../../shared/ui/ui";
import type { App } from "../../shell/app";
import { can } from "../../shell/app";
import { head, type Tab } from "../../shell/layout";
import { unknownScreen } from "../../shell/denied";
import { conflictBox, formBody, saveView } from "./info";
import { type Hist, label, loadDetail, loadList, type Load, S, type Student, toList, toOne } from "./state";
import { classTab } from "./tab_class";
import { scoresTab } from "./tab_scores";
import { admissionTab } from "./tab_admission";
import { thisYear, trackCard, yearsCard, yearTrackChips } from "./tracks";

export const TAB_KEYS = ["info", "scores", "class", "admission", "history"] as const;
type TabKey = typeof TAB_KEYS[number];

/** 그 탭을 보일지: 받은 묶음이 null 이 아닐 때만(받는 중·오류면 숨김 — 그 탭 주소로 바로 들어왔으면 본문에 상태를 보인다) */
function shown(key: TabKey): boolean {
  const t = S.tabs;
  if (key === "scores") return !!t.scores.data && (t.scores.data.mock != null || t.scores.data.naesin != null);
  if (key === "class") return t.cls.data?.courses != null;
  if (key === "admission") return t.adm.data?.admission != null;
  return true;
}

export function detailMain(app: App, cn: (id: number | null) => string): TemplateResult {
  const d = S.detail!;
  const s = d.student;
  const want = app.route.parts[1] ?? "";
  const base = (t: string) => toOne(app, s.id, t);
  const missing = unknownScreen("학생", want, TAB_KEYS, { href: base("info"), label: "‘기본 정보’ 탭으로 가기" });
  if (missing) return missing;
  const tab = (want || "info") as TabKey;
  const LABEL: Record<TabKey, string> = { info: "기본 정보", scores: "성적", class: "실전특강", admission: "입시", history: "바뀐 내역" };
  const tabs: Tab[] = TAB_KEYS.map((k) => ({ key: k, label: LABEL[k], href: base(k), off: k !== tab && !shown(k) }));
  const yr = S.year || thisYear(), years = d.years ?? {};
  const back = () => html`<a class="btn" href=${base("info")}>‘기본 정보’ 탭으로</a>`;
  let body: TemplateResult;
  if (tab === "history") body = historyTab(app, d.history);
  else if (tab === "scores") body = pending(S.tabs.scores, "성적") ?? scoresTab(app, S.tabs.scores.data!) ?? hiddenTab("성적", back);
  else if (tab === "class") body = pending(S.tabs.cls, "실전특강") ?? classTab(app, S.tabs.cls.data!) ?? hiddenTab("실전특강", back);
  else if (tab === "admission") body = pending(S.tabs.adm, "입시") ?? admissionTab(app, s.id, S.tabs.adm.data!) ?? hiddenTab("입시", back);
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
    body = html`${tracks}${formBody(app, s)}`;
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

const KIND: Record<string, string> = { students: "기본 정보", class: "실전특강" };
/** [바뀐 내역]: 기본 정보와 실전특강 수강(반 이동 W2반 → W3반 등)을 한 목록에, 구분 칩과 과정 이름으로 가른다 */
function historyTab(app: App, rows: Hist[]): TemplateResult {
  if (!rows.length) return html`<div class="card"><div class="cb"><div class="empty">아직 바뀐 내역이 없습니다.</div></div></div>`;
  const val = (v: unknown) => String(v ?? "") || "(없음)";
  return html`<div class="card"><div class="cb"><ul class="tl" data-testid="stu-history">${rows.map((h) => {
    const area = h.area ?? "students";
    const changes = h.detail.changes as Record<string, [unknown, unknown]> | undefined;
    const course = area === "class" ? String(h.detail.course ?? "") : "";
    return html`<li data-area=${area}><div class="d">${ymdhm(h.at)}</div>
      <div class="t"><span class="chip ${area === "class" ? "info" : ""}">${KIND[area] ?? area}</span>${course ? html` <span class="chip">${course}</span>` : nothing}
        <b>${nw(h.action)}</b> · ${personName(h.email, h.name, app.me.user)}
        ${changes ? html`<div class="note">${Object.entries(changes).map(([k, [a, b]]) => html`${k}: ${val(a)} → ${val(b)}<br>`)}</div>` : nothing}</div></li>`;
  })}</ul></div></div>`;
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
