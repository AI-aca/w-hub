// 온라인 진단 › 학년 → 학급 고르기(원본 handleGradeChange06 · updateClassDropdown06, 대조표 B-42)와 학급 추천(원본 calcAndRecommendClass06 → recommendClassByScore, C-15).
//   점수 직접 넣기·입장 코드 발급이 같이 쓴다. 학년은 등록 학급이 있는 학년(학급 목록 탭)에서 고르고, 학년을 바꾸면 그 학년의 등록 학급만 보인다.
//   등록 학년이 하나도 없으면 전처럼 글자 칸(학급을 아직 등록하지 않은 작업공간도 쓸 수 있게).
//   학급 추천은 서버 성적표와 같은 함수(shared/core/diag_calc recommendClass)를 화면에서 부른다 — 자료는 기존 읽기 둘:
//   등록 학급·학급 평균 설정(diagClassAvg, 진단 편집) · 그 시험지 응시 기록(diagAttempts — 제출하고 총점이 있는 것).
//   기록 차례(동점일 때 먼저 나온 학급)는 서버 classCtx(옮겨 온 기록 → 제출 시각 → 번호)와 같게 맞춘다(옮겨 온 기록은 번호 차례 = 옮긴 차례).
import { html, nothing, type TemplateResult } from "lit-html";
import { live } from "lit-html/directives/live.js";
import { api } from "../../shared/core/api";
import { type ClassAvg, type ClassCtx, type DiagClass, normGrade, recommendClass } from "../../shared/core/diag_calc";
import { errMsg } from "../../shared/ui/ui";
import type { AttemptRow } from "./common";

interface Resp { avgs: ClassAvg[]; classes: { grade: string; name: string; is_below: boolean }[]; grades: string[] }
/** ws = 받은 자료의 작업공간 · want = 지금 화면의 작업공간(다르면 앞 작업공간 자료를 쓰지 않음 — 검수 Rv277 낮음 2) */
const K = { ws: "", want: "", data: null as Resp | null, err: "", busy: false };
/** 받는 중에 또 부른 곳들(발급 창 등) — 받으면 같이 다시 그린다. 안 그리면 창이 등록 학급을 모르는 글자 칸으로 남는다 */
const waits = new Set<() => void>();
const mine = (): Resp | null => (K.ws === K.want ? K.data : null);

/** 등록 학급·학급 평균 설정(작업공간마다 한 번, again = 다시 받기). 받는 중에 작업공간이 바뀌면 끝난 뒤 새 작업공간 것을 다시 받는다 */
export async function loadClasses(ws: string, redraw: () => void, again = false): Promise<void> {
  K.want = ws;
  if (!again && K.ws === ws && (K.data || K.err)) return;
  waits.add(redraw);
  if (K.busy) return;
  K.busy = true;
  let data: Resp | null = null, err = "";
  try { data = await api<Resp>("diagClassAvg"); } catch (e) { err = errMsg(e); }
  if (err && K.ws === ws && K.data) K.busy = false; // 다시 받기를 못 했으면 앞에 받은 것을 그대로 쓴다
  else Object.assign(K, { ws, data, err, busy: false });
  if (K.want !== ws) { void loadClasses(K.want, redraw); return; }
  const now = [...waits]; waits.clear();
  for (const w of now) w();
}
/** 등록 학급을 받았거나 받지 못한 것이 정해짐(그 전에는 등록 학년이 없는 것처럼 보인다) */
export const classesReady = (): boolean => K.ws === K.want && !!(K.data || K.err);
export const classGrades = (): string[] => mine()?.grades ?? [];
export const classesOf = (grade: string): { name: string; is_below: boolean }[] => (mine()?.classes ?? []).filter((c) => normGrade(c.grade) === normGrade(grade));

/** 학급 추천 자료(서버 classCtx 와 같은 모양) */
export function ctxOf(rows: AttemptRow[]): ClassCtx {
  const classes: DiagClass[] = (mine()?.classes ?? []).map((c, i) => ({ grade: c.grade, name: c.name, is_below: c.is_below, sort: i, id: i }));
  const recs = rows.filter((r) => r.status === "submitted" && !r.deleted_at && r.total != null)
    .sort((a, b) => (a.source === "legacy" ? 0 : 1) - (b.source === "legacy" ? 0 : 1) || (a.source === "legacy" ? a.id - b.id : 0)
      || String(a.submitted_at ?? "\uffff").localeCompare(String(b.submitted_at ?? "\uffff")) || a.id - b.id);
  return { classes, avgs: mine()?.avgs ?? [], records: recs.map((r) => ({ grade: r.grade_at, class_name: r.class_name, total: r.total })) };
}
/** 총점 → 추천 학급(학년·점수가 없으면 null) */
export const recommendOf = (rows: AttemptRow[], grade: string, total: number | null): string | null => (!grade || total == null ? null : recommendClass(ctxOf(rows), total, grade));

/** 학년 칸: 등록 학년이 있으면 고르기, 없으면 글자 칸 */
export function gradeField(o: { value: string; onPick: (v: string) => void; testid?: string; label?: string }): TemplateResult {
  const gs = classGrades(), lab = o.label ?? "학년";
  if (!gs.length) return html`<label class="fld"><span>${lab}</span><input data-max="10" placeholder="예: 중2" data-testid=${o.testid ?? nothing} .value=${live(o.value)}
    @input=${(e: Event) => o.onPick((e.target as HTMLInputElement).value)}></label>`;
  const known = !o.value || gs.some((g) => normGrade(g) === normGrade(o.value));
  const cur = gs.find((g) => normGrade(g) === normGrade(o.value)) ?? o.value; // 고르기 칸 값(되돌린 값도 화면에 보이게 live — ?selected 만으로는 사용자가 고른 칸이 남음)
  return html`<label class="fld"><span>${lab}</span><select class="sel" data-testid=${o.testid ?? nothing} .value=${live(cur)} @change=${(e: Event) => o.onPick((e.target as HTMLSelectElement).value)}>
    <option value="" ?selected=${!o.value}>학년을 고르세요</option>${known ? nothing : html`<option value=${o.value} selected>${o.value}(등록 안 됨)</option>`}
    ${gs.map((g) => html`<option value=${g} ?selected=${normGrade(g) === normGrade(o.value)}>${g}</option>`)}</select></label>`;
}

/** 학급 칸: 그 학년의 등록 학급(미달반 표시). rec = 추천 학급(있으면 맨 위에 '추천: …') · 등록 학급이 없으면 글자 칸 */
export function classField(o: { grade: string; value: string; rec?: string | null; onPick: (v: string) => void; testid?: string; label?: string }): TemplateResult {
  const lab = o.label ?? "학급";
  if (!classGrades().length) return html`<label class="fld"><span>${lab}</span><input data-max="40" data-testid=${o.testid ?? nothing} .value=${live(o.value)}
    @input=${(e: Event) => o.onPick((e.target as HTMLInputElement).value)}></label>`;
  const cs = classesOf(o.grade), known = !o.value || cs.some((c) => c.name === o.value);
  const first = !o.grade ? "학년을 먼저 고르세요" : cs.length ? (o.rec === undefined ? "학급 없음" : "점수를 넣으면 추천") : "이 학년에 등록한 학급이 없습니다";
  return html`<label class="fld"><span>${lab}${o.rec ? html` <small class="note" data-testid="diag-rec">추천: ${o.rec}</small>` : nothing}</span>
    <select class="sel" data-testid=${o.testid ?? nothing} ?disabled=${!o.grade} .value=${live(o.value)} @change=${(e: Event) => o.onPick((e.target as HTMLSelectElement).value)}>
    <option value="" ?selected=${!o.value}>${first}</option>${known ? nothing : html`<option value=${o.value} selected>${o.value}(등록 안 됨)</option>`}
    ${cs.map((c) => html`<option value=${c.name} ?selected=${c.name === o.value}>${c.name}${c.is_below ? "(미달반)" : ""}${c.name === o.rec ? " · 추천" : ""}</option>`)}</select></label>`;
}
export const classErr = (): string => (K.ws === K.want ? K.err : "");
