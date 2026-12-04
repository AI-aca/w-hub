// 학생 탭 '구분'(와이즈만): 고르기·표시·영재학교·과학고 등록. 구분 계산은 서버(lib/student_tracks.ts)가 하고 화면은 받은 값만 쓴다.
//   기준: docs/인수인계/57_구분_기준.md 2·5절. 처음 열면 고른 구분의 지금 학생만, '구분 없음'·'전체'는 고를 때만.
import { html, nothing, type TemplateResult } from "lit-html";
import { api } from "../../shared/core/api";
import { errMsg, toast, ymd } from "../../shared/ui/ui";

export type Track = "sci" | "special" | "naesin";
/** 고르기 값: 세 구분 + 찾을 때만 쓰는 '구분 없음'·'전체' */
export type Pick = Track | "none" | "all";
export const TRACKS: Track[] = ["sci", "special", "naesin"];
export const TRACK_KO: Record<Track, string> = { sci: "영재학교·과학고", special: "실전특강", naesin: "내신" };
const SHORT: Record<Track, string> = { sci: "영과", special: "실전", naesin: "내신" };
const CLS: Record<Track, string> = { sci: "chip info", special: "chip ok", naesin: "chip" };

/** years = 학년도별 그 해 구분(서버 yearsOf, 설계 60번). 빈 객체 = 학년도 없음 */
export interface TrackRow { tracks?: Track[]; past_years?: number[]; status: string; years?: Record<string, Track[]> }
export interface SciReg { id: number; school_year: number; status: "active" | "done"; memo: string; ver: number; updated_at: string; updated_by: string }
export interface TrackDetail { list: Track[]; sci_regs: SciReg[]; special_courses: { name: string; class_name: string }[]; naesin: boolean; years?: Record<string, Track[]> }

// 고른 구분은 사람·작업공간마다 브라우저에 기억한다(세 구분만. 저장이 안 되는 브라우저여도 화면은 정상).
const key = (email: string, ws: string) => `whub.students.track.${email}.${ws}`;
export function savedPick(email: string, ws: string): Track | "" {
  try {
    const v = localStorage.getItem(key(email, ws)) ?? "";
    return (TRACKS as string[]).includes(v) ? (v as Track) : "";
  } catch (_) { return ""; }
}
export function savePick(email: string, ws: string, p: Pick): void {
  try { if ((TRACKS as string[]).includes(p)) localStorage.setItem(key(email, ws), p); } catch (_) { /* 저장 못 해도 화면은 그대로 */ }
}

/** 고른 구분에 들어가는 줄인지(서버가 준 tracks 로만 판단) */
export function inPick(r: TrackRow, p: Pick): boolean {
  const t = r.tracks ?? [];
  return p === "all" ? true : p === "none" ? t.length === 0 : t.includes(p);
}
/** 처음 쓰는 사람: 학생이 있는 첫 구분(없으면 영재학교·과학고) */
export const firstPick = (counts: Record<Pick, number>): Track => TRACKS.find((t) => counts[t] > 0) ?? "sci";

export function countPicks(rows: TrackRow[]): Record<Pick, number> {
  const c: Record<Pick, number> = { sci: 0, special: 0, naesin: 0, none: 0, all: 0 };
  for (const r of rows) {
    if (r.status !== "active") continue;
    c.all++;
    const t = r.tracks ?? [];
    if (!t.length) c.none++;
    for (const k of t) c[k]++;
  }
  return c;
}

export const pickLabel = (p: Pick): string => (p === "all" ? "전체" : p === "none" ? "구분 없음" : TRACK_KO[p]);

export function pickSelect(p: Pick, counts: Record<Pick, number>, onPick: (p: Pick) => void): TemplateResult {
  return html`<div class="lab">구분</div>
    <select class="sel" aria-label="구분" .value=${p} @change=${(e: Event) => onPick((e.target as HTMLSelectElement).value as Pick)}>
      ${TRACKS.map((t) => html`<option value=${t} ?selected=${p === t}>${TRACK_KO[t]} ${counts[t]}</option>`)}
      <optgroup label="찾을 때만">
        <option value="none" ?selected=${p === "none"}>구분 없음 ${counts.none}</option>
        <option value="all" ?selected=${p === "all"}>전체 ${counts.all}</option>
      </optgroup>
    </select>`;
}

/** 줄·상세에 붙이는 구분 표. short = 왼쪽 명단(좁음)용 줄임 글자, 마우스를 올리면 전체 이름 */
export function trackChips(r: TrackRow, short = false, showNone = false): TemplateResult | typeof nothing {
  const t = r.tracks ?? [];
  if (!t.length) return showNone ? html`<span class="chip" title="지금 구분 없음">지금 구분 없음</span>` : nothing;
  return html`${t.map((k) => html`<span class=${CLS[k]} title=${TRACK_KO[k]} aria-label=${TRACK_KO[k]}>${short ? SHORT[k] : TRACK_KO[k]}</span>`)}`;
}

/** 학생 상세의 '구분' 카드: 영재학교·과학고 등록(관리 권한)·실전특강·내신 근거 한 줄씩 */
export function trackCard(d: TrackDetail, o: { studentId: string; admin: boolean; busy: boolean; setBusy: (b: boolean) => void; done: (d: TrackDetail) => void }): TemplateResult {
  const save = async (school_year: number, status: "active" | "done", ver?: number) => {
    if (o.busy) return;
    o.setBusy(true);
    try {
      const r = await api<{ tracks: TrackDetail }>("studentTrackSave", { student_id: o.studentId, school_year, status, ver });
      toast(status === "active" ? `${school_year}학년도 영재학교·과학고 관리 대상으로 두었습니다.` : `${school_year}학년도 관리를 끝냈습니다.`, "ok");
      o.done(r.tracks);
    } catch (e) { toast(errMsg(e), "bad"); }
    o.setBusy(false);
  };
  const add = (e: Event) => {
    e.preventDefault();
    const inp = (e.target as HTMLFormElement).elements.namedItem("school_year") as HTMLInputElement;
    const y = Number(inp.value);
    if (!Number.isInteger(y) || y < 2000 || y > 2100) { toast("학년도를 확인하세요(예: 2028).", "bad"); return; }
    void save(y, "active");
  };
  const sp = d.special_courses;
  return html`<div class="card" style="max-width:820px;margin-bottom:12px" aria-label="학생 구분"><div class="ch"><h3>구분</h3>
      <div class="sp"></div>${trackChips({ tracks: d.list, status: "active" }, false, true)}</div>
    <div class="cb" style="overflow:auto"><table class="t"><tbody>
      <tr><th style="width:150px;text-align:left">${TRACK_KO.sci}</th><td>
        ${d.sci_regs.length ? d.sci_regs.map((g) => html`<div style="display:flex;gap:8px;align-items:center;margin:2px 0">
            <b>${g.school_year}학년도</b><span class=${g.status === "active" ? "chip info" : "chip"}>${g.status === "active" ? "관리 중" : "끝냄"}</span>
            <span class="note">${ymd(g.updated_at)} · ${g.updated_by}</span>
            ${o.admin ? html`<button class="btn sm" ?disabled=${o.busy} @click=${() => save(g.school_year, g.status === "active" ? "done" : "active", g.ver)}>
              ${g.status === "active" ? "끝냄" : "다시 관리"}</button>` : nothing}</div>`)
          : html`<span class="note">입시 관리 대상으로 등록되지 않았습니다.</span>`}
        ${o.admin ? html`<form style="display:flex;gap:6px;align-items:center;margin-top:6px" @submit=${add}>
            <input name="school_year" type="number" min="2000" max="2100" placeholder="학년도 예: 2028" aria-label="영재학교·과학고 학년도" style="width:150px">
            <button class="btn sm pri" type="submit" ?disabled=${o.busy}>입시 관리 대상으로 등록</button>
            <span class="note">끝내도 지우지 않고 '끝냄'으로 남습니다.</span></form>` : nothing}
      </td></tr>
      <tr><th style="text-align:left">${TRACK_KO.special}</th><td>
        ${sp.length ? html`반 등록: ${sp.map((c) => c.name + (c.class_name ? ` · ${c.class_name}` : "")).join(", ")}` : html`<span class="note">등록된 실전특강 반이 없습니다.</span>`}
        <span class="note"> — 수업 반 등록에서 자동으로 붙습니다.</span></td></tr>
      <tr><th style="text-align:left">${TRACK_KO.naesin}</th><td>
        ${d.naesin ? html`올해 내신 성적이 있습니다.` : html`<span class="note">5단계(내신) 자료가 들어오면 보입니다.</span>`}
        <span class="note"> — 내신 성적에서 자동으로 붙습니다.</span></td></tr>
      <tr><th style="text-align:left">학년도</th><td>${yearsLine(d.years ?? {})}
        <span class="note"> — 수업·성적·입시 관리 자료에서 자동으로 정해집니다(입시 학년도는 준비하는 두 해에 들어감).</span></td></tr>
    </tbody></table></div></div>`;
}

// ── 학년도(두 작업공간 같음, 설계 60번) ─────────────────────────────────────────────
/** 학년도 고르기 값: '2026' 같은 학년도 · 'all' 전체 · 'none' 학년도 없음 */
export type YearPick = string;
/** 이번 학년도 = 한국 시간 1월 기준(57번 5절 4) */
export const thisYear = (): string => new Intl.DateTimeFormat("en", { timeZone: "Asia/Seoul", year: "numeric" }).format(new Date());
export const yearLabel = (y: YearPick): string => (y === "all" ? "전체 학년도" : y === "none" ? "학년도 없음" : `${y}학년도`);
export const inYear = (r: TrackRow, y: YearPick): boolean => {
  const ks = Object.keys(r.years ?? {});
  return y === "all" ? true : y === "none" ? ks.length === 0 : ks.includes(y);
};
/** 고른 학년도의 구분(전체 = 모든 학년도를 합침, 학년도 없음 = 없음) */
export function tracksIn(r: TrackRow, y: YearPick): Track[] {
  const m = r.years ?? {};
  if (y === "none") return [];
  if (y !== "all") return m[y] ?? [];
  return TRACKS.filter((t) => Object.values(m).some((l) => l.includes(t)));
}
/** 가장 최근 학년도(검색 결과에 붙이는 표시) */
export const lastYear = (r: TrackRow): string => Object.keys(r.years ?? {}).sort().at(-1) ?? "";
/** 학년도별 학생 수(보관 제외) */
export function countYears(rows: TrackRow[]): { by: Record<string, number>; none: number; all: number } {
  const by: Record<string, number> = {};
  let none = 0, all = 0;
  for (const r of rows) {
    if (r.status !== "active") continue;
    all++;
    const ks = Object.keys(r.years ?? {});
    if (!ks.length) none++;
    for (const k of ks) by[k] = (by[k] ?? 0) + 1;
  }
  return { by, none, all };
}
/**
 * 처음 고를 학년도: 이번 학년도에 학생이 있으면 그것. 없으면(해가 바뀐 직후 등) 자료가 있는 가장 최근 학년도 + 알림 한 줄.
 * 학년도 자료가 있는 학생이 하나도 없으면 전체 + 알림.
 */
export function firstYear(c: ReturnType<typeof countYears>): { year: YearPick; note: string } {
  const now = thisYear();
  if ((c.by[now] ?? 0) > 0 || !c.all) return { year: now, note: "" };
  const ys = Object.keys(c.by).filter((y) => c.by[y] > 0).sort();
  const last = ys.filter((y) => y <= now).at(-1) ?? ys.at(-1);
  if (last) return { year: last, note: `${now}학년도 자료가 아직 없어 가장 최근 ${last}학년도 학생을 보여 드립니다.` };
  return { year: "all", note: "학년도가 정해진 학생이 없어 전체를 보여 드립니다." };
}
export function yearSelect(y: YearPick, c: ReturnType<typeof countYears>, onPick: (y: YearPick) => void): TemplateResult {
  const now = thisYear();
  const ys = [...new Set([...Object.keys(c.by), now])].sort().reverse();
  // 글자색은 --ink2(대비 4.5:1 이상, docs/화면_기준.md 10). 흐린 --mute 는 기준 미달이라 새 글자에는 쓰지 않는다
  return html`<div class="lab" style="color:var(--ink2)" title="1~12월 기준. 그 해에 수업·성적·입시 관리 자료가 있는 학생입니다. 입시 학년도(예: 2028학년도 입시)는 준비하는 두 해(2026·2027)에 들어갑니다.">학년도</div>
    <select class="sel" aria-label="학년도" .value=${y} @change=${(e: Event) => onPick((e.target as HTMLSelectElement).value)}>
      ${ys.map((k) => html`<option value=${k} ?selected=${y === k}>${k}학년도${k === now ? "(이번)" : ""} ${c.by[k] ?? 0}</option>`)}
      <optgroup label="찾을 때만">
        <option value="none" ?selected=${y === "none"}>학년도 없음 ${c.none}</option>
        <option value="all" ?selected=${y === "all"}>전체 ${c.all}</option>
      </optgroup>
    </select>`;
}
/** 상세 카드의 학년도 한 줄: 2026학년도(실전특강·내신) · 2025학년도(내신) */
function yearsLine(m: Record<string, Track[]>): TemplateResult | string {
  const ks = Object.keys(m).sort().reverse();
  if (!ks.length) return html`<span class="note">학년도 없음(수업·성적·입시 관리 자료가 아직 없습니다)</span>`;
  return ks.map((k) => `${k}학년도${m[k].length ? `(${m[k].map((t) => TRACK_KO[t]).join("·")})` : ""}`).join(" · ");
}
