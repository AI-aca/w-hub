// 학생 한 명 화면: 머리(이름 + 사실 한 줄 "학년 | 학교 | 센터"(글자, 작업공간 B 는 센터 1곳이라 센터 뺌) · 칩은 상태(보관됨)만, 저장 표시, [보관]) + 탭(뼈대 확정 3절 — 위 띠와 같은 이름·차례):
//   [학생 정보]·[내신]·[모의고사]·〔입시: [생기부]·[자소서]·[면접]·[지원·합격]〕·[실전특강](위 띠 차례). [바뀐 내역]은 머리의 보조 단추로 여는 옆 창.
// 탭 이름 아래 한 줄 = 그 일의 지금 상태(tabline.ts — studentGet 의 summary 하나로, 화면을 열 때 탭 조회 셋을 다 부르지 않음). 1024 아래는 이름만(CSS).
// 위 띠에 없는 메뉴·요약이 null(= 그 영역을 볼 수 없음)이면 그 탭을 숨기고, 기록이 없으면 자리를 지키며 흐리게(기록 없음·대상 아님).
// 탭 묶음(studentScores·studentClass·studentAdmission)은 그 탭을 열 때 부른다. 바뀐 내역·마지막 수정의 시스템 계정(migrate:…)은 '옛 자료 옮김'으로.
// 이 화면은 사이트에 하나(차례 4-2): 주소 = #/…/<켜진 탭의 메뉴>/<학생>(shared/core/sturoute.ts) — 탭을 옮기면 위 띠·경로도 그 메뉴로. 경로 = 켜진 탭의 메뉴(누르면 그 메뉴 첫 화면).
//   [생기부] 탭 본문은 입시 영역이 자리(shell/stuslot.ts record)에 건 것(생기부 진단 · 점수 근거). 입시 등록이 없으면 등록 안내(tab_admission.ts).
// 옛 탭 주소(#/…/students/<id>/<탭> — scores·admission·history 와 4-1 의 탭 키)는 새 주소로 바꿔 적고, 모르는 키는 말없이 보내지 않고 공용 안내(unknownScreen).
// 보관: 들어 있는 실전특강 반(active_classes — 휴회 포함)이 있으면 확인 창에서 그 반 목록을 보이고 '함께 빼기'를 고르게 한다(studentArchive leave_classes).
import { html, nothing, type TemplateResult } from "lit-html";
import { href, replaceHash } from "../../shared/core/route";
import { MENUS } from "../../shared/core/menu";
import { stuFacts, stuTabRow, TAB_KEYS, TAB_LABEL } from "./stutabs";
import { STU_TAB_MENU, stuTabOf } from "../../shared/core/sturoute";
import { stuSlot } from "../../shell/stuslot";
import { api } from "../../shared/core/api";
import { errMsg, openDialog, savingLeave, toast } from "../../shared/ui/ui";
import { failHere } from "../../shared/ui/net";
import { openHistoryDrawer, type HistoryRow } from "../../shared/ui/history_drawer";
import type { App } from "../../shell/app";
import { admRegOk } from "../../shell/studentreg";
import { can, centersOf } from "../../shell/app";
import { head, visibleMenus } from "../../shell/layout";
import { unknownScreen } from "../../shell/denied";
import { infoCard, openEdit, who } from "./info";
import { COL_KO, type Detail, label, loadDetail, loadList, type Load, loadTab, retryTab, S, type Student, type TabBundle, toList, toTab } from "./state";
import { classTab } from "./tab_class";
import { diagTab, mockTab, naesinTab } from "./tab_scores";
import { admissionTab, type AdmPart } from "./tab_admission";
import { ADM, type TabKey } from "./tabline";
import { thisYear, trackCard, yearsCard } from "./tracks";
import { admInfoOk, admOpen, foreignRegCard } from "./foreign_reg";

/** 탭마다 부를 묶음 */
const BUNDLE: Partial<Record<TabKey, TabBundle>> = { mock: "scores", naesin: "scores", diag: "scores", class: "cls", record: "adm", essay: "adm", interview: "adm", apply: "adm" };
/** 탭 줄(이름·차례·숨김·흐리게)은 stutabs.ts 하나 — 같은 학생의 입시 화면(자소서·면접)도 같은 줄(항목 117 E9) */
/** 옛 탭 주소 → 새 탭(즐겨찾기·옛 링크). 바뀐 내역은 학생 정보 탭 + 바뀐 내역 옆 창으로 */
const OLD: Record<string, TabKey> = { scores: "mock", admission: "record", history: "info" };
/** 옛 …/history 로 왔으면 바꿔 적은 뒤 바뀐 내역 옆 창을 연다(그 학생) */
let openHistFor = "";


export function detailMain(app: App): TemplateResult {
  const d = S.detail!;
  const s = d.student;
  const base = (t: TabKey) => toTab(app, s.id, t);
  const menus = new Set(visibleMenus(app).map((m) => m.key));
  // #/…/students/<학생>/<키>: 옛 탭 이름·4-1 의 탭 키는 새 주소(그 탭의 메뉴)로 바꿔 적는다(기록 칸을 늘리지 않음). 옛 [성적]은 모의고사가 없으면 내신으로
  const want = app.route.menu === "students" ? app.route.parts[1] ?? "" : "";
  if (want) {
    const to: TabKey | undefined = OLD[want] ? (want === "scores" && !menus.has("mock") ? "naesin" : OLD[want]) : (TAB_KEYS as readonly string[]).includes(want) ? want as TabKey : undefined;
    if (to) {
      if (want === "history") openHistFor = s.id;
      replaceHash(base(to));
      return html`<div class="loading">불러오는 중…</div>`;
    }
    const missing = unknownScreen("학생", want, TAB_KEYS, { href: base("info"), label: "‘학생 정보’ 탭으로 가기" });
    if (missing) return missing;
  }
  if (openHistFor === s.id) { openHistFor = ""; queueMicrotask(() => openHistory(app)); } // 옛 …/history 주소: 바꿔 적은 뒤 바뀐 내역 옆 창을 연 채로
  const tab: TabKey = stuTabOf(app.route) ?? "info";
  const LABEL = TAB_LABEL;
  const tabs = stuTabRow(app, d, tab);
  const need = BUNDLE[tab];
  if (need) loadTab(app, s.id, need);
  const retry = () => { if (need) retryTab(app, s.id, need); };
  const yr = S.year || thisYear(), years = d.years ?? {};
  const back = () => html`<a class="btn" href=${base("info")}>‘학생 정보’ 탭으로</a>`;
  const sc = S.tabs.scores, adm = S.tabs.adm;
  let body: TemplateResult;
  let part: ReturnType<NonNullable<typeof stuSlot.record>> | null = null;
  if (tab === "mock") body = pending(sc, "모의고사", retry) ?? mockTab(app, sc.data!) ?? hiddenTab("모의고사", back);
  else if (tab === "naesin") body = pending(sc, "내신", retry) ?? naesinTab(app, sc.data!) ?? hiddenTab("내신", back);
  else if (tab === "diag") body = pending(sc, "온라인 진단", retry) ?? diagTab(app, sc.data!) ?? hiddenTab("온라인 진단", back);
  else if (tab === "class") body = pending(S.tabs.cls, "실전특강", retry) ?? classTab(app, S.tabs.cls.data!) ?? hiddenTab("실전특강", back);
  // 입시 등록 여부는 학생 응답의 요약으로 먼저 안다 — 입시 탭 묶음을 기다리지 않고 바로 입시 영역이 받기 시작(앞 학생 요청이 걸려 있어도 곧바로, #193 검수 8)
  else if (tab === "record" && stuSlot.record && (adm.data?.admission?.registered ?? d.summary?.admission?.registered)) {
    // 생기부 탭 = 입시 영역의 생기부 진단(+ 점수 근거). 머리에 입시 등록 칩·입시 관리 켜기·그 저장 표시를 더한다
    part = stuSlot.record(app, s.id, app.route.parts.slice(1));
    body = part.body;
  } else if (ADM.includes(tab)) body = pending(adm, LABEL[tab], retry) ?? admissionTab(app, s.id, label(s), adm.data!, tab as AdmPart) ?? hiddenTab("입시", back);
  else {
    const tracks = d.tracks
      ? trackCard(d.tracks, years, yr, {
        studentId: s.id, who: label(s), admin: can(app, "students", "admin"), reg: admRegOk(app, s.center_id), busy: S.trackBusy, me: app.me.user,
        setBusy: (b) => { S.trackBusy = b; app.redraw(); },
        done: (t) => { d.tracks = t; void loadList(app); void again(app, s.id); },
        // 입시 관리 켜고 끄기(admProfileSave): 입시 입력 권한 + 입시 영역 열림 + 이 학생 센터가 내 입시 센터 범위(서버 areaOpen·inCenters, 3차 점검 A-1)
        admEdit: admOpen(app) && admInfoOk(app, s), reload: () => { void loadList(app); void again(app, s.id); },
        work: S.pick === "record" || app.route.q.w === "record" ? "record" : "manage",
        entryYear: s.entry_year,
        classGo: menus.has("class") && can(app, "class", "editor") ? href(app.ws, "class", "0", "roster") : undefined,
        archived: s.status === "archived",
      })
      : html`${d.adm_regs ? foreignRegCard(app, s, d.adm_regs, { busy: S.trackBusy, setBusy: (b) => { S.trackBusy = b; app.redraw(); }, reload: () => { void loadList(app); void again(app, s.id); } }) : nothing}${yearsCard(years)}`;
    // 넓은 화면은 학생 정보 | 구분 두 칸(총괄 판정 msg_b45fa9211ba9 — 오른쪽 절반이 비던 것), 1099 아래는 학생 정보가 먼저 위(390 첫 화면 — 둘러보기 S5)
    body = html`<div class="duo"><div class="duo-col s6">${infoCard(app, s)}</div><div class="duo-col s6">${tracks}</div></div>`;
  }
  const facts = stuFacts(app, s);
  return html`${head({
    // 경로 = 켜진 탭의 메뉴(누르면 그 메뉴 첫 화면, 학생 정보 탭이면 학생 목록), 제목 = 그 학생(화면_기준 3장 3번 · 뼈대 확정 3절)
    crumb: html`<a href=${tab === "info" ? toList(app) : href(app.ws, STU_TAB_MENU[tab])}>${MENUS.find((m) => m.key === STU_TAB_MENU[tab])?.name ?? "학생"}</a>`,
    title: html`${label(s)}`,
    // 사실 한 줄(학년 | 학교 | 센터)은 글자로, 칩은 상태(보관됨)에만(뼈대 확정 3절). 구분(입시 관리·실전특강·내신)은 학생 정보 탭의 구분 카드에
    chips: html`${facts ? html`<span class="hfacts" data-testid="stu-facts">${facts}</span>` : nothing}${s.status === "archived" ? html`<span class="chip warn">명단에서 뺌</span>` : nothing}${part?.chips ?? nothing}`,
    // 학생 정보 탭의 주된 일 = [정보 고치기](머리 주 단추 — 짜임 글 Zj4Wq8Rt2Kp6Ym3 1, 총괄 msg_cf40a2eaba08)
    save: part?.save, primary: part?.primary ?? (tab === "info" && can(app, "students", "editor") ? html`<button class="btn pri" @click=${() => openEdit(app)}>정보 고치기</button>` : undefined),
    actions: html`${part?.actions ?? nothing}${can(app, "students", "admin") ? html`<button class="btn" @click=${() => void archive(app, s, s.status !== "archived")}>${s.status === "archived" ? "명단에 다시 넣기" : "명단에서 빼기"}</button>` : nothing}<button class="btn" @click=${() => openHistory(app)}>바뀐 내역</button>`, // [바뀐 내역] + 탭 보조 단추(입시 [생기부] 숨기기 등) + 보관
    tabs, tab,
  })}<div class="content">${body}</div>${part?.over ?? nothing}`;
}

/** 받는 중·오류면 그 안내. 오류는 그 자리에 까닭과 [다시 시도](화면_기준 4-10). 받았으면 undefined */
function pending<T>(l: Load<T>, what: string, retry: () => void): TemplateResult | undefined {
  if (l.err) return failHere(`${what} 기록 — ${l.err}`, retry);
  if (!l.data) return html`<div class="loading">불러오는 중…</div>`;
  return undefined;
}
/** 묶음이 null(볼 수 없음)인데 주소로 들어온 경우 */
const hiddenTab = (what: string, back: () => TemplateResult) => html`<div class="card" data-testid="stu-tab-hidden"><div class="cb">
  <p style="margin:0 0 12px">이 계정으로는 이 학생의 ${what} 기록을 볼 수 없습니다. 필요하면 관리자에게 권한을 요청하세요.</p>${back()}</div></div>`;

const KIND: Record<string, string> = { students: "학생 정보", class: "실전특강" };
/** [바뀐 내역] 옆 창(공용 history_drawer — 다른 다섯 메뉴와 같은 모양, 항목 117 뼈대 9절). 머리의 보조 단추로 연다.
 *  학생 정보와 실전특강 수강(반 이동 W2반 → W3반 등)을 한 목록에: 대상 = 구분(학생 정보 / 실전특강 · 그때 과정 이름), 거르기 단추로 가른다.
 *  한 번에 여러 칸을 고친 줄은 칸마다 한 줄. 값은 열 때 studentGet 으로 한 번 새로 받는다(고치기 창 [저장] 직후에 열어도 방금 바뀐 줄이 보이게) —
 *  거르기는 받아 둔 것을 다시 쓴다(실패했으면 [다시 시도]에서 다시 받음, #204 검수 9). 실전특강 거르기는 실전특강 메뉴가 보일 때만(검수 10). 옛 …/history 주소로 오면 연 채로 */
/** 바뀐 내역의 옛 칸 이름 → 지금 화면 이름(서버가 12-23 전에 남긴 기록. 새 기록은 서버가 화면 이름으로 남김) */
const OLD_KO: Record<string, string> = { 입학년도: COL_KO.entry_year };
/** 한 일의 이름이 수강 상태를 이미 말하는 기록 → 그 날짜 칸. 상태 줄을 따로 두지 않고 날짜 한 줄로 보인다('수강 빼기 · 그만둔 날 2026-12-31'). 기록은 그대로 */
const DAY_OF: Record<string, string[] | undefined> = { "수강 빼기": ["그만둔 날"], "다시 수강": ["다시 듣는 날"], 휴회: ["날짜"], 복귀: ["날짜"] };

function openHistory(app: App): void {
  const val = (v: unknown) => String(v ?? "") || "빈칸";
  // 센터 칸은 서버가 번호(center_id)로 남긴다 — 이름으로 보인다('센터 3 → 5'로 보이던 것, 학생 메뉴 걷기 12-23)
  const cen = (v: unknown) => v == null || v === "" ? "빈칸" : centersOf(app).find((c) => c.id === Number(v))?.name ?? `센터 ${String(v)}`;
  const shown = (k: string, v: unknown) => (k === "센터" ? cen(v) : val(v));
  const id = S.detail?.student.id ?? "";
  let got: Promise<Detail["history"]> | null = null;
  const hist = () => (got ??= api<Detail>("studentGet", { id }).then((d) => d.history, (e: unknown) => { got = null; throw e; }));
  const cls = visibleMenus(app).some((m) => m.key === "class");
  openHistoryDrawer({
    title: "바뀐 내역", subtitle: S.detail ? label(S.detail.student) : "",
    filters: [{ key: "", label: "전체" }, { key: "students", label: KIND.students }, ...(cls ? [{ key: "class", label: KIND.class }] : [])],
    empty: "아직 바뀐 내역이 없습니다.",
    load: async ({ filter }) => (await hist()).filter((h) => !filter || (h.area ?? "students") === filter).flatMap((h, i): HistoryRow[] => {
      const area = h.area ?? "students";
      const course = area === "class" ? String(h.detail.course ?? "") : "";
      const one = { at: h.at, who: who(app, h.email, h.name), action: h.action, target: [KIND[area] ?? area, course].filter(Boolean).join(" · "), undoable: false };
      const raw = (h.detail.changes as Record<string, [unknown, unknown]> | undefined) ?? {}, day = DAY_OF[h.action]?.find((k) => raw[k] && raw["수강 상태"]);
      const changes = Object.entries(raw).filter(([k]) => !day || k !== "수강 상태");
      return changes.length ? changes.map(([k, [a, b]], j) => ({ ...one, id: i * 1000 + j, field: OLD_KO[k] ?? k, diff: k === day ? val(b) : `${shown(k, a)} → ${shown(k, b)}` })) : [{ ...one, id: i * 1000, field: "", diff: "" }];
    }),
  });
}

/** 보관 / 보관 해제. 보관은 확인 창에서 묻고, 수강 중인 실전특강 반이 있으면 그 반에서도 뺄지 고르게 한다 */
async function archive(app: App, s: Student, archived: boolean): Promise<void> {
  if (!archived) { await runArchive(app, s, false, false); return; }
  const act = S.detail?.active_classes ?? [];
  let leave = false, busy = false;
  openDialog("명단에서 빼기", (close, redraw) => html`<div class="db" data-testid="stu-archive">
      <p style="margin:0 0 10px">${label(s)} 학생을 명단에서 뺄까요? 성적·기록은 그대로 남고, 언제든 [명단에 다시 넣기]로 되돌릴 수 있습니다.${app.ws === "weiz" || app.ws === "yonsei" ? " 열려 있는 학생 자소서 링크는 닫힙니다." : ""}</p>
      ${act.length ? html`<p style="margin:0 0 6px">이 학생은 실전특강 반 ${act.length}곳에 들어 있습니다.</p>
        <ul style="margin:0 0 10px;padding-left:18px">${act.map((c) => html`<li>${c.course} · ${c.class_name || "반 없음"}${c.paused ? html` <span class="chip warn">휴회</span>` : nothing}${c.course_active ? nothing : html` <span class="chip">쓰지 않는 과정</span>`}</li>`)}</ul>
        <label class="chk"><input type="checkbox" .checked=${leave} @change=${(e: Event) => { leave = (e.target as HTMLInputElement).checked; redraw(); }}>실전특강 반에서도 함께 빼기</label>
        <p class="note" style="margin:6px 0 0">${leave ? "명단에서 빼면서 위 반 모두에서 '그만둠'으로 바꿉니다(실전특강 바뀐 내역에 남음)." : "반에는 그대로 남습니다. 나중에 실전특강 › 학생·반편성에서 뺄 수 있습니다."}</p>` : nothing}
    </div>
    <div class="df"><button class="btn" @click=${close}>취소</button>
      <button class="btn pri" ?disabled=${busy} @click=${async () => { busy = true; redraw(); const ok = await runArchive(app, s, true, act.length > 0 && leave, () => { busy = false; }); busy = false; if (ok) close(); else redraw(); }}>${busy ? "빼는 중…" : "명단에서 빼기"}</button></div>`, { leave: savingLeave(() => busy), lock: () => busy });
}

/** 저장 답이 온 뒤 그 학생을 다시 읽는다. 기다리는 사이 다른 학생으로 옮겼으면 읽지 않는다 — 읽으면 지금 학생의 화면과 [정보 고치기]에 쓰던 글이 바뀐다(다시 열 때 새로 받음) */
const again = async (app: App, id: string): Promise<void> => { if (S.detailId === id) await loadDetail(app, id); };
/** sent = 서버 응답을 받은 때 — 창의 바쁨을 끈다(뒤의 목록·상세 다시 읽기는 저장 중이 아님) */
async function runArchive(app: App, s: Student, archived: boolean, leave: boolean, sent?: () => void): Promise<boolean> {
  try {
    const r = await api<{ left_classes?: number; links_closed?: number }>("studentArchive", { id: s.id, archived, ...(archived ? { leave_classes: leave } : {}) });
    sent?.();
    const more = [r.links_closed ? `학생 자소서 링크 ${r.links_closed}개를 닫았습니다.` : "", r.left_classes ? `실전특강 반 ${r.left_classes}곳에서 뺐습니다.` : ""].filter(Boolean).join(" ");
    toast(`${archived ? "명단에서 뺐습니다." : "명단에 다시 넣었습니다."}${more ? ` ${more}` : ""}`, "ok");
    await loadList(app);
    await again(app, s.id);
    return true;
  } catch (e) { sent?.(); toast(errMsg(e), "bad"); return false; }
}
