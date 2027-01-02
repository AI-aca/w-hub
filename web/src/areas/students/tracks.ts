// 학생 탭 연도·구분(작업공간 A): 고르기·표시·영재학교·과학고 등록. 계산은 서버(lib/student_tracks.ts)가 하고 화면은 받은 값만 쓴다.
//   기준: docs/인수인계/57_구분_기준.md 2·5절. 처음 열면 고른 연도의 '전체'(구분 없는 학생도 보임 — 총괄 결정 12-23, 관리 걷기 2),
//   한 번 고른 구분(전체·구분 없음 포함)은 기억한다. '구분 없음'은 구분 없는 학생만 거르는 고르기.
import { html, nothing, type TemplateResult } from "lit-html";
import { qtip } from "../../shared/ui/qtip";
import { live } from "lit-html/directives/live.js";
import { api } from "../../shared/core/api";
import { menuRank } from "../../shared/core/menu";
import { type LostKeys, lostKeys, sendKeys } from "../../shared/core/resend";
import { admYearOf, admYearSel } from "../../shared/ui/admyear";
import { refused } from "../../shared/ui/save_state";
import { ask, errMsg, nw, openDialog, personName, toast, ymd } from "../../shared/ui/ui";
import { kstYear } from "../../shared/core/kst";
import { copyLink } from "./tab_admission";
import { stuDrop } from "../../shell/stuslot";
import { admRegNote } from "../../shell/studentreg";

//   영재학교·과학고 입시 등록은 그 등록 줄의 입시 관리 표시(0025 · 항목 116)로 두 구분으로 보인다 — 입시 관리(생기부 + 자소서·면접·합불·링크) · 생기부 진단만.
//   이름은 입시 화면(admission/work.ts WORK_KO)과 같은 말. 한 학생이 내신·실전특강·생기부 진단만·입시 관리 가운데 어느 조합이든 가질 수 있다(입시 둘은 해마다 하나).
export type Track = "manage" | "record" | "special" | "naesin";
/** 고르기 값: 네 구분 + 찾을 때만 쓰는 '구분 없음'·'전체' */
export type Pick = Track | "none" | "all";
const KEYS = sendKeys(); // 새 입시 등록의 화면 열쇠(답만 잃은 뒤 학년도를 고쳐 다시 넣으면 서버가 앞서 들어간 줄을 고침)
export const TRACKS: Track[] = ["manage", "record", "special", "naesin"];
export const TRACK_KO: Record<Track, string> = { manage: "입시 관리", record: "생기부 진단만", special: "실전특강", naesin: "내신" };
/** 보이는 차례(고르기 칸·칩·머리 표) = 그 구분이 속한 메뉴의 위 띠 차례(menu.ts MENUS 한 곳): 내신 · 입시 관리 · 생기부 진단만 · 실전특강.
 *  TRACKS 의 차례는 처음 열 때 고를 구분의 순위(firstPick)로만 쓴다 */
const TRACK_MENU: Record<Track, string> = { naesin: "naesin", manage: "record", record: "record", special: "class" };
export const TRACKS_SHOWN: Track[] = [...TRACKS].sort((a, b) => menuRank(TRACK_MENU[a]) - menuRank(TRACK_MENU[b]));
const inOrder = (ts: Track[]): Track[] => [...ts].sort((a, b) => TRACKS_SHOWN.indexOf(a) - TRACKS_SHOWN.indexOf(b));
/** 영재학교·과학고 입시 등록(구분 카드의 줄 이름) */
export const SCI_KO = "영재학교·과학고 입시";
/** 보관한 학생의 입시 등록 칸(#220 검수 5 — 서버도 보관한 학생의 새 등록·다시 관리는 받지 않음) */
export const ARCHIVED_NOTE = "명단에서 뺀 학생입니다. 명단에 다시 넣으면 입시에 등록할 수 있습니다.";
/** [끝냄] 확인 창 글(#220 검수 4 — 두 작업공간 같음) */
export const endAsk = (y: number): string => `입시 ${y}학년도 관리를 끝낼까요? 끝내면 입시 목록에서 빠집니다(삭제하지 않음 — 입시 목록 조건 줄의 '끝낸 학생도 보기'로 다시 봄). 관리 중인 다른 학년도가 없으면 이 학생의 학생 링크가 닫힙니다.`;
/** 끝낸 뒤 알림에 붙이는 닫은 학생 링크 수(0 이면 말하지 않음) */
export const linksNote = (n: number | undefined): string => (n ? ` 학생 링크 ${n}개를 닫았습니다.` : "");
const CLS: Record<Track, string> = { manage: "chip info", record: "chip info", special: "chip ok", naesin: "chip" };

/**
 * years = 연도별 그 해 구분(서버 yearsOf, 설계 60번). 빈 객체 = 연도 없음.
 * 학생 화면의 구분(명단·표·건수·상세 머리·구분 카드 머리)은 모두 고른 연도의 구분(tracksIn)으로 보인다(검수 M-3).
 * 서버가 함께 주는 tracks(지금 구분)는 모의고사 응시자 고르기 등과 같은 기준이며 이 화면은 years 로 덮어 쓴다.
 */
export interface TrackRow { tracks?: Track[]; status: string; years?: Record<string, Track[]>; /** 지금 실전특강이 모두 휴회(서버) */ paused?: boolean }
/** work_manage = 입시 관리 표시(끄면 생기부 진단만), profile_ver = 입시 칸 번호(입시 화면 admProfileSave 로 바꿀 때) */
export interface SciReg { id: number; school_year: number; status: "active" | "done"; memo: string; ver: number; updated_at: string; updated_by: string; updated_by_name?: string; work_manage?: boolean; profile_ver?: number }
/** 반 등록 한 줄: now = 쓰는 중인 과정에 수강 중 · 휴회, years = 그 등록이 들어가는 해(수업 기록·지금 수강 중·등록 줄을 바꾼 해) */
export interface SpecialReg { name: string; class_name: string; status: "active" | "paused" | "left"; now: boolean; years: number[] }
export interface TrackDetail { list: Track[]; /** 지금 실전특강이 모두 휴회 */ paused?: boolean; sci_regs: SciReg[]; special_courses: SpecialReg[]; naesin: boolean; years?: Record<string, Track[]> }

// 고른 구분은 사람·작업공간마다 브라우저에 기억한다(네 구분 · 전체 · 구분 없음 — 예전에 기억한 '영재학교·과학고'(sci)는 버리고 처음 값으로. 저장이 안 되는 브라우저여도 화면은 정상).
const key = (email: string, ws: string) => `whub.students.track.${email}.${ws}`;
const PICKS: string[] = [...TRACKS, "none", "all"];
export function savedPick(email: string, ws: string): Pick | "" {
  try {
    const v = localStorage.getItem(key(email, ws)) ?? "";
    return PICKS.includes(v) ? (v as Pick) : "";
  } catch (_) { return ""; }
}
export function savePick(email: string, ws: string, p: Pick): void {
  try { if (PICKS.includes(p)) localStorage.setItem(key(email, ws), p); } catch (_) { /* 저장 못 해도 화면은 그대로 */ }
}

/** 고른 구분에 들어가는 줄인지(서버가 준 tracks 로만 판단) */
export function inPick(r: TrackRow, p: Pick): boolean {
  const t = r.tracks ?? [];
  return p === "all" ? true : p === "none" ? t.length === 0 : t.includes(p);
}
/** withArchived: '보관한 학생도 보기'를 켰으면 보관 학생도 센다(명단과 같게, 검수 L-4) */
export function countPicks(rows: TrackRow[], withArchived = false): Record<Pick, number> {
  const c: Record<Pick, number> = { manage: 0, record: 0, special: 0, naesin: 0, none: 0, all: 0 };
  for (const r of rows) {
    if (r.status !== "active" && !withArchived) continue;
    c.all++;
    const t = r.tracks ?? [];
    if (!t.length) c.none++;
    for (const k of t) c[k]++;
  }
  return c;
}

/** 실전특강 수의 속: 지금 수강 중 · 휴회 · 그 밖(그만둠 · 닫은 과정). now = 서버가 준 지금 구분의 줄(연도로 덮기 전) */
export function specialParts(ids: Set<string>, now: (TrackRow & { id: string })[]): { on: number; paused: number; past: number } {
  const c = { on: 0, paused: 0, past: 0 };
  for (const r of now) if (ids.has(r.id)) c[!(r.tracks ?? []).includes("special") ? "past" : r.paused ? "paused" : "on"]++;
  return c;
}
export const pickLabel = (p: Pick): string => (p === "all" ? "모든 구분" : p === "none" ? "구분 없음" : TRACK_KO[p]);

export function pickSelect(p: Pick, counts: Record<Pick, number>, onPick: (p: Pick) => void): TemplateResult {
  return html`<select class="sel" aria-label="구분" title="구분" .value=${p} @change=${(e: Event) => onPick((e.target as HTMLSelectElement).value as Pick)}>
      <option value="all" ?selected=${p === "all"}>모든 구분 · ${counts.all}명</option>
      ${TRACKS_SHOWN.map((t) => html`<option value=${t} ?selected=${p === t}>${TRACK_KO[t]} · ${counts[t]}명</option>`)}
      <option value="none" ?selected=${p === "none"}>구분 없음 · ${counts.none}명</option>
    </select>`;
}

/** 줄·상세에 붙이는 구분 표. 어디서나 전체 이름(왼쪽 명단도 줄이지 않음 — 좁으면 명단 줄 둘째 줄로 내림, app.css .item.stu) */
export function trackChips(r: TrackRow, showNone = false): TemplateResult | typeof nothing {
  const t = r.tracks ?? [];
  if (!t.length) return showNone ? html`<span class="chip" title="구분 없음">구분 없음</span>` : nothing;
  return html`${inOrder(t).map((k) => html`<span class=${CLS[k]} aria-label=${TRACK_KO[k]}>${TRACK_KO[k]}</span>${k === "special" && r.paused ? html` <span class="chip warn">휴회</span>` : nothing}`)}`;
}

/** 고른 연도의 구분 표(학생 상세 머리·구분 카드 머리 — 명단·표와 같은 기준·같은 말, 검수 M-3) */
export function yearTrackChips(years: Record<string, Track[]>, y: YearPick, paused = false): TemplateResult {
  return html`<span class="chip info" title="학생 목록에서 고른 연도">${yearLabel(y)}</span>${trackChips({ tracks: tracksIn({ status: "active", years }, y), status: "active", paused: paused && nowYear(y) }, true)}`;
}
const yrs = (ys: number[]): string => ys.map((y) => `${y}년`).join("·");

/**
 * 학생 상세의 '구분' 카드: 머리는 고른 연도의 구분(명단과 같음), 줄마다 근거.
 * '학년도'는 입시 학년도에만 쓰고(예: 입시 2028학년도), 학원에 다닌 해는 'N년'으로 쓴다(검수 M-2).
 */
/** 끌 때 학생 링크 말 — 입시 화면(admission/work.ts linkOff)과 같은 규칙·같은 말(학생 링크 = 관리 중 등록 줄 중 가장 늦은 입시 학년도 줄을 따름) */
function linkOff(reg: SciReg, regs: SciReg[]): string {
  const act = regs.filter((r) => r.status === "active");
  const latest = Math.max(...act.map((r) => r.school_year));
  if (reg.status !== "active" || reg.school_year !== latest) return "학생 링크는 가장 늦은 입시 학년도 줄을 따르므로 이 줄을 꺼도 닫히지 않습니다.";
  const otherOn = act.some((r) => r.id !== reg.id && r.work_manage !== false);
  return `학생 링크도 닫힙니다(다시 켜면 같은 링크가 열립니다).${otherOn ? " 이 학생의 학생 링크는 가장 늦은 입시 학년도 줄을 따릅니다 — 이 줄을 끄면 앞 해가 켜져 있어도 링크가 닫힙니다." : ""}`;
}

export function trackCard(d: TrackDetail, years: Record<string, Track[]>, y: YearPick, o: { studentId: string; /** 학생 이름(링크 복사 알림) */ who: string; admin: boolean; /** 입시 등록을 할 수 있음(admRegOk) */ reg: boolean; busy: boolean; me?: { email: string; name: string }; setBusy: (b: boolean) => void; done: (d: TrackDetail) => void;
  /** 입시 화면 입력 이상: 관리 중 등록 줄의 입시 관리 켜고 끄기(입시 화면 머리와 같은 서버 동작) */
  admEdit?: boolean; reload?: () => void;
  /** 새 입시 등록의 구분 처음 값(온 곳 — 학생 목록에서 '생기부 진단만'을 골라 왔으면 그것, 검수 낮음 3) */
  work?: "manage" | "record";
  /** 실전특강 반이 없을 때 반편성으로 가는 주소(수업 입력 권한일 때만, 2절 표 8) */
  classGo?: string;
  /** 학생의 중1 입학 연도 — 입시 등록 창의 학년도 처음 값(2절 표 30) */
  entryYear?: number | null;
  /** 보관한 학생: [입시 등록]·[다시 관리] 대신 한 줄([끝냄]은 그대로, #220 검수 5) */
  archived?: boolean }): TemplateResult {
  const setWork = async (g: SciReg, on: boolean) => {
    if (o.busy) return;
    if (!on && !await ask("입시 관리 끄기", `입시 ${g.school_year}학년도를 '${TRACK_KO.record}'으로 바꿀까요? 자소서·면접·합불 자료는 그대로 남고 입시의 [자소서]·[면접] 목록과 지원 결과 보기에서만 빠집니다. ${linkOff(g, d.sci_regs)} 생기부 진단은 그대로 씁니다.`, "생기부 진단만으로")) { o.setBusy(false); return; } // 취소: 다시 그려 칸을 켬으로 되돌림(live)
    const was = g.work_manage;
    g.work_manage = on; // 저장하는 동안 칸이 바라는 값으로 보이게(실패하면 되돌림)
    o.setBusy(true);
    try {
      await api("admProfileSave", { track_id: g.id, ver: g.profile_ver ?? 0, work_manage: on });
      toast(on ? `입시 ${g.school_year}학년도 입시 관리를 켰습니다.` : `입시 ${g.school_year}학년도를 '${TRACK_KO.record}'으로 바꿨습니다. 자료는 그대로 있습니다.`, "ok");
      // 입시 화면 머리(admission/work.ts)와 같이: 관리 중인 다른 입시 관리 줄이 없으면 자소서·면접·지원·합격 목록에서 빠지므로 그 목록의 왼쪽 명단에서도 뺀다(셋째 찾기 시험 A27)
      if (!on && !d.sci_regs.some((x) => x.id !== g.id && x.status === "active" && x.work_manage !== false)) stuDrop(o.studentId, ["essay", "interview", "apply"]);
      o.reload?.();
    } catch (e) { g.work_manage = was; toast(errMsg(e), "bad"); o.reload?.(); } // 막혀도 다시 읽어 다음 누름이 새 번호로(아래 save 와 같음) — 전에는 새로 고침 전까지 계속 막혔다
    o.setBusy(false);
  };
  /** 저장했으면 true */
  const save = async (school_year: number, status: "active" | "done", ver?: number, work?: "manage" | "record", keys?: LostKeys): Promise<boolean> => {
    if (o.busy) return false;
    if (status === "done" && !work && !await ask("입시 끝내기", endAsk(school_year), "끝내기")) return false;
    o.setBusy(true);
    let ok = false;
    const b = { student_id: o.studentId, school_year, status, ver, ...(work ? { adm_work: work } : {}) };
    try {
      const r = await api<{ tracks: TrackDetail; links_closed?: number }>("studentTrackSave", { ...b, ...keys?.of(b) });
      keys?.done(b);
      toast(work ? `입시 ${school_year}학년도를 '${TRACK_KO[work]}'${work === "record" ? "으로" : "로"} 등록했습니다.`
        : status === "active" ? `입시 ${school_year}학년도 영재학교·과학고 관리 대상으로 두었습니다.` : `입시 ${school_year}학년도 관리를 끝냈습니다.${linksNote(r.links_closed)}`, "ok");
      o.done(r.tracks);
      ok = true;
    } catch (e) { keys?.lost(b, refused(e)); toast(errMsg(e), "bad"); o.reload?.(); } // 실패해도(409 등) 다시 읽어 다음 누름이 새 값으로(#220 검수 3)
    o.setBusy(false);
    return ok;
  };
  // [입시 등록] 작은 창(뼈대 9절 — 본문에 늘 펼쳐 두던 입력을 단추 + 창으로). 칸·안내 글은 전과 같음
  const addDialog = () => {
    const f = { year: admYearOf(o.entryYear), work: o.work === "record" ? "record" : "manage", busy: false }, keys = lostKeys(KEYS);
    openDialog("입시 등록", (close, redraw, cancel) => {
      const go = async (e?: Event) => {
        e?.preventDefault();
        if (f.busy) return; // 저장 중 Enter·두 번 누름(카드의 o.busy 는 그린 때 값이라 창 안에서는 이 값으로 막음, #199 검수 5)
        const n = Number(f.year);
        if (!Number.isInteger(n) || n < 2000 || n > 2100) { toast("입시 학년도를 확인하세요(예: 2028).", "bad"); return; }
        f.busy = true; redraw();
        const ok = await save(n, "active", undefined, f.work === "record" ? "record" : "manage", keys);
        f.busy = false;
        if (ok) close(); else redraw();
      };
      return html`<form class="db" style="display:grid;grid-template-columns:minmax(0,1fr);align-content:start;gap:var(--sp-3)" @submit=${go}>
          <label class="fld"><span>입시 학년도 <small class="note">처음 값은 학생 학년으로(중3 = 다음 학년도 입시)</small></span>${admYearSel({ value: f.year, label: "영재학교·과학고 입시 학년도", have: d.sci_regs.map((g) => g.school_year), disabled: f.busy, onChange: (v) => { f.year = v; } })}</label>
          <label class="fld"><span>입시 구분</span><select class="sel" name="adm_work" aria-label="입시 구분" ?disabled=${f.busy} @change=${(e: Event) => { f.work = (e.target as HTMLSelectElement).value; }}>
            <option value="manage" .selected=${live(f.work !== "record")}>입시 관리(생기부 + 자소서·면접·합불·링크)</option>
            <option value="record" .selected=${live(f.work === "record")}>생기부 진단만</option></select></label>
          <p class="note" style="margin:0">여러 명 등록과 같은 구분을 고릅니다(나중에 이 카드나 [생기부] 탭 위쪽의 단추로 바꿀 수 있습니다). 끝내도 삭제하지 않고 '끝냄'으로 남습니다.</p></form>
        <div class="df"><button class="btn" ?disabled=${f.busy} @click=${cancel}>취소</button>
          <button class="btn pri" ?disabled=${f.busy} @click=${() => void go()}>${f.busy ? "등록 중…" : "입시 등록"}</button></div>`;
    }, { size: "s", leave: (how) => (f.busy ? { msg: `입시 등록을 저장하는 중입니다. ${how === "close" ? "닫아도" : "옮겨도"} 저장은 끝까지 됩니다.`, go: how === "close" ? "닫기" : "옮기기", stay: "기다리기" } : null) });
  };
  // 학생 링크 = 관리 중 등록 줄 중 가장 늦은 입시 학년도 줄(linkOff 와 같은 규칙) — 그 줄에만 [학생 링크 복사](셋째 찾기 시험 A36: 자소서·면접 화면에 가지 않아도 복사)
  const linkYear = Math.max(...d.sci_regs.filter((r) => r.status === "active").map((r) => r.school_year));
  const sp = d.special_courses;
  const nsYears = Object.keys(years).filter((k) => years[k].includes("naesin")).map(Number).sort((a, b) => b - a);
  return html`<div class="card stu-card stu-tracks" aria-label="학생 구분"><div class="ch"><h3>구분</h3>
      <div class="sp"></div>${yearTrackChips(years, y, d.paused)}</div>
    <div class="cb tbox" style="overflow:auto"><table class="t"><tbody>
      <tr><th class="l">${SCI_KO}</th><td data-wrap>
        ${d.sci_regs.length ? d.sci_regs.map((g) => html`<div style="display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin:2px 0">
            <b>입시 ${g.school_year}학년도</b><span class=${g.status === "active" ? "chip info" : "chip"}>${g.status === "active" ? "관리 중" : "끝냄"}</span>
            ${o.admEdit && g.status === "active"
              ? html`<label class="chk" title="끄면 생기부 진단만(자소서·면접·합불·학생 링크 없음). 자료는 삭제하지 않습니다."><input type="checkbox" ?disabled=${o.busy}
                  aria-label=${`입시 ${g.school_year}학년도 입시 관리(자소서·면접·합불·학생 링크)`} .checked=${live(g.work_manage !== false)}
                  @change=${(e: Event) => void setWork(g, (e.target as HTMLInputElement).checked)}>${TRACK_KO.manage}</label>
                ${g.work_manage === false ? html`<span class="chip info">${TRACK_KO.record}</span>` : nothing}
                ${g.work_manage !== false && g.school_year === linkYear ? html`<button class="btn sm" data-act="stu-link-copy" ?disabled=${o.busy} @click=${() => void copyLink(g.id, o.who)}>학생 링크 복사</button>` : nothing}
                ${qtip(g.work_manage === false ? "켜면 자소서·면접·지원·합격 목록에도 나옵니다." : "끄면 생기부 진단만 하고 자소서·면접·지원·합격 목록에서 빠집니다(자료는 삭제하지 않음).")}`
              : html`<span class="chip info">${g.work_manage === false ? TRACK_KO.record : TRACK_KO.manage}</span>`}
            <span class="note">${yrs([g.school_year - 2, g.school_year - 1])} 학생 · ${nw(ymd(g.updated_at))} · ${personName(g.updated_by, g.updated_by_name, o.me)}</span>
            ${o.admin && !(o.archived && g.status !== "active") ? html`<button class="btn sm" ?disabled=${o.busy} @click=${() => save(g.school_year, g.status === "active" ? "done" : "active", g.ver)}>
              ${g.status === "active" ? "끝냄" : "다시 관리"}</button>
              ${qtip(g.status === "active" ? "끝내면 입시 목록에서 빠집니다. 입시 목록 조건 줄의 '끝낸 학생도 보기'로 다시 봅니다(삭제하지 않음)." : "다시 관리하면 입시 목록에 다시 나옵니다.")}` : nothing}</div>`)
          : html`<span class="note">영재학교·과학고 입시에 등록되지 않았습니다.</span>`}
        ${admRegNote(o.admin, o.reg) ? html`<div class="note" style="margin-top:6px">${admRegNote(o.admin, o.reg)}</div>` : nothing}
        ${o.reg && o.archived ? html`<div class="note" style="margin-top:6px">${ARCHIVED_NOTE}</div>` : nothing}
        ${o.reg && !o.archived ? html`<div style="margin-top:6px"><button class="btn sm" ?disabled=${o.busy} @click=${addDialog}>${d.sci_regs.some((g) => g.status === "active") ? "다른 학년도 입시 등록" : "입시 등록"}</button></div>` : nothing}
      </td></tr>
      <tr><th class="l">${TRACK_KO.special}</th><td data-wrap>
        ${sp.length ? sp.map((c) => html`<div style="display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin:2px 0">
            <span>반 등록: ${c.name}${c.class_name ? ` · ${c.class_name}` : ""}</span>
            <span class=${c.now ? c.status === "paused" ? "chip warn" : "chip ok" : "chip"}>${c.now ? c.status === "paused" ? "휴회" : "수강 중" : c.status === "left" ? "그만둠" : "닫은 과정"}</span>
            <span class="note">${yrs(c.years)} 학생</span></div>`)
          : html`<span class="note">등록된 실전특강 반이 없습니다.</span>${o.classGo ? html`<a class="btn sm" style="margin-left:8px" href=${o.classGo}>실전특강 반에 넣으러 가기</a>` : nothing}`}
        <span class="note">반에 넣으면 여기에 보입니다</span></td></tr>
      <tr><th class="l">${TRACK_KO.naesin}</th><td data-wrap>
        ${nsYears.length ? html`${yrs(nsYears)} 내신 점수가 있습니다.` : html`<span class="note">내신 점수를 넣으면 여기에 보입니다</span>`}</td></tr>
      <tr><th class="l">연도</th><td data-wrap>${yearsLine(years)}</td></tr>
    </tbody></table></div></div>`;
}

/** 구분이 없는 작업공간(작업공간 B)의 학생 상세: 연도 한 줄만(검수 L-5) */
export function yearsCard(years: Record<string, Track[]>): TemplateResult {
  return html`<div class="card stu-card" aria-label="학생 연도"><div class="cb">
    <b>연도</b> ${yearsLine(years)}</div></div>`;
}

// ── 연도(두 작업공간 같음, 설계 60번) ─────────────────────────────────────────────
// 화면 말: 학원에 다닌 해(1~12월)는 'N년'·'연도', 입시 학년도는 '입시 N학년도'. 한 화면에 '학년도'가 두 뜻으로 보이지 않게 한다(검수 M-2).
/** 연도 고르기 값: '2026' 같은 해 · 'all' 전체 · 'none' 연도 없음 */
export type YearPick = string;
/** 올해 = 한국 시간 1월 기준(57번 5절 4) */
export const thisYear = (): string => String(kstYear()); // 한국 연도(shared/core/kst)
export const yearLabel = (y: YearPick): string => (y === "all" ? "모든 연도" : y === "none" ? "아직 자료 없음" : `${y}년`);
/** 지금 상태(휴회)를 붙여 보일 연도인지 — 지난 해를 골랐으면 그때 일이 아니라 붙이지 않는다 */
export const nowYear = (y: YearPick): boolean => y === "all" || y === thisYear();
export const inYear = (r: TrackRow, y: YearPick): boolean => {
  const ks = Object.keys(r.years ?? {});
  return y === "all" ? true : y === "none" ? ks.length === 0 : ks.includes(y);
};
/** 고른 학년도의 구분(전체 = 모든 학년도를 합침, 학년도 없음 = 없음) */
export function tracksIn(r: TrackRow, y: YearPick): Track[] {
  const m = r.years ?? {};
  if (y === "none") return [];
  if (y !== "all") return inOrder(m[y] ?? []);
  return TRACKS_SHOWN.filter((t) => Object.values(m).some((l) => l.includes(t)));
}
/** 검색 결과에 붙이는 해: 올해까지 중 가장 최근, 올해까지가 없으면(입시 준비 해가 아직 안 옴) 가장 가까운 앞으로의 해(검수 L-2) */
export function lastYear(r: TrackRow): string {
  const ks = Object.keys(r.years ?? {}).sort(), now = thisYear();
  return ks.filter((k) => k <= now).at(-1) ?? ks[0] ?? "";
}
/** 연도별 학생 수. withArchived: '보관한 학생도 보기'를 켰으면 보관 학생도 센다(명단과 같게, 검수 L-4) */
export function countYears(rows: TrackRow[], withArchived = false): { by: Record<string, number>; none: number; all: number } {
  const by: Record<string, number> = {};
  let none = 0, all = 0;
  for (const r of rows) {
    if (r.status !== "active" && !withArchived) continue;
    all++;
    const ks = Object.keys(r.years ?? {});
    if (!ks.length) none++;
    for (const k of ks) by[k] = (by[k] ?? 0) + 1;
  }
  return { by, none, all };
}
/** 처음 고를 연도 = 전체(총괄 결정 12-23 — 올해로 두면 연도 자료가 없는 학생이 가려져 안 보이는 쪽이 더 나쁨). 고르면 그 해만 */
export const FIRST_YEAR: YearPick = "all";
/** ready = 명단을 받았는가 — 받기 전에는 수 대신 '…', 받지 못했으면 '?'(0 으로 보이지 않게, #161 두 번째 확인 검수 낮음 6) */
export function yearSelect(y: YearPick, c: ReturnType<typeof countYears>, onPick: (y: YearPick) => void, ready: boolean | "fail" = true): TemplateResult {
  const n = (v: number | undefined) => (ready === true ? v ?? 0 : ready === "fail" ? "?" : "…");
  const now = thisYear();
  const ys = [...new Set([...Object.keys(c.by), now])].sort().reverse();
  // 연도 = 그 해 수업·성적·입시 관리 자료가 있는 학생(설명은 마우스를 올리면 보임 — 조건 줄은 이름 없이 한 줄)
  return html`<select class="sel" aria-label="연도" title="자료 있는 연도: 그 해 수업 · 성적 · 입시 관리 자료가 있는 학생" .value=${y} @change=${(e: Event) => onPick((e.target as HTMLSelectElement).value)}>
      ${ys.map((k) => html`<option value=${k} ?selected=${y === k}>${k}년${k === now ? "(올해)" : ""} · ${n(c.by[k])}명</option>`)}
      <optgroup label="찾을 때만">
        <option value="none" ?selected=${y === "none"}>아직 자료 없음 · ${n(c.none)}명</option>
        <option value="all" ?selected=${y === "all"}>모든 연도 · ${n(c.all)}명</option>
      </optgroup>
    </select>`;
}
/** 상세의 연도 한 줄: 2026년(실전특강·내신) · 2025년(내신) */
function yearsLine(m: Record<string, Track[]>): TemplateResult | string {
  const ks = Object.keys(m).sort().reverse();
  if (!ks.length) return html`<span class="note">아직 자료 없음(수업 · 성적 · 입시 관리 자료가 들어오면 그 해가 보입니다)</span>`;
  return ks.map((k) => `${k}년${m[k].length ? `(${m[k].map((t) => TRACK_KO[t]).join("·")})` : ""}`).join(" · ");
}
