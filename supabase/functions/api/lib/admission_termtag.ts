// 영재학교·과학고 입시 — 뽑은 근거의 '적힌 학기' 표시(itemTerms)로 고른 반영 학기 뒤의 기록을 뺀다. 순수 계산(DB·AI 없음).
//   원본(옛 생기부분석 채점 · 옛 과학고 calculateRecordScore)은 수상 · 탐구 · 독서처럼 개수로 세는 항목의 학기를 몰라, '1-2까지'로 골라도 3-1까지 적힌 생기부면 뒤의 기록까지 세었다.
//   근거 뽑기 AI 가 배열과 나란한 itemTerms(항목마다 학기, 배열과 같은 개수 · 같은 차례)와 attendanceByYear(학년별 출결)를 함께 적고, 빼는 일은 여기서 한다.
//   표시가 없는 진단(예전 진단 · 옮겨 온 것)은 그대로 둔다 — 이미 저장한 점수와 근거가 어긋나지 않게. '3-1까지(ALL)'는 거르지 않으므로 표시를 청하지 않는다.
type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj => (v && typeof v === "object" && !Array.isArray(v) ? v as Obj : {});
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
interface StageSpan { label: string; terms: string[]; years: string[] | null }

/** 표시를 청하는 배열: 학기 열쇠가 없어 글만 담기는 칸. '.' 은 묶음 안의 칸 */
const NEG = "negativeCharacterExtracted";
export const TERM_ARRAYS: Record<"area1" | "area2" | "area3", readonly string[]> = {
  area1: ["mathSciClubsExtracted", "totalAwardsExtracted", "mathSciAwardsExtracted", "mathResearchExtracted", "sciResearchExtracted", "mathSciBooksExtracted"],
  area2: ["careerGoalsExtracted", "interestMentionsExtracted"],
  area3: ["groupProjectsExtracted", "logicDebatesExtracted", "helpSharingExtracted", "leadershipExtracted", "ruleComplianceExtracted", "generalBooksExtracted", "volunteerHoursExtracted",
    "artsSportsExtracted", "leadershipRolesExtracted", ...["fatalArr", "highArr", "midArr", "lowArr"].map((k) => `${NEG}.${k}`)],
};
const ATT = ["unexcusedAbsences", "unexcusedLates", "unexcusedEarlyLeaves", "otherAbsences"] as const;

/** 봉사활동 시간을 학년별로 따로 청하는 글(원장님 2027-01-03 "해마다 더함"): 뽑는 칸(volunteerHoursExtracted)에는 학년이 없어 두 해의 시간이 같은지, 같은 해를 두 번 뽑았는지 가를 수 없다 */
const VOL = "volunteerHoursExtracted", VOL_BY = "volunteerHoursByYear";
const VOL_NOTE = `\n\n[봉사활동 학년별 시간] 위 JSON 에 "${VOL_BY}" 칸을 하나 더 넣으십시오. ${VOL} 에 담은 시간을 1학년과 2학년마다 합계 하나씩, 시간 숫자만 적습니다(1 · 2학년 가운데 봉사활동 기록이 있는 학년만). 이 칸 때문에 다른 칸의 내용이나 개수를 바꾸지 마십시오.\n모양: "${VOL_BY}": { "1": 0, "2": 0 }`;

/** 근거 뽑기 지시문 뒤에 붙이는 글(W-HUB 글). all = 3-1까지(거를 것이 없음) */
export function stageNote(st: StageSpan, k: "area1" | "area2" | "area3" | "gate", all: boolean): string {
  const terms = st.terms.join(", ");
  if (all || k === "gate") return `\n\n[진단 시점] 이 생기부는 "${st.label}" 시점까지 쓰였습니다(쓰인 학기: ${terms}). 아직 쓰이지 않은 학기는 비워 두십시오.${k === "area3" ? VOL_NOTE : ""}`;
  const list = TERM_ARRAYS[k], sample = list.slice(0, 1).map((x) => `"${x}": ["1-1", "2"]`).join("");
  return `\n\n[진단 시점] 점수에는 "${st.label}"까지의 기록만 씁니다(${terms}). 그 뒤에 적힌 기록을 빼는 일은 서버가 하므로, 글에 있는 기록은 위 기준대로 뽑고 언제 기록인지만 아래처럼 표시하십시오. 글에 없는 학기는 비워 두십시오.`
    + `\n[기록 학기 표시] 위 JSON 에 "itemTerms" 칸을 하나 더 넣으십시오. 아래 배열마다 담은 항목과 같은 차례 · 같은 개수로, 그 기록이 적힌 학기를 적습니다. 학기를 알면 "2-1"처럼, 학년만 알면 "2"처럼, 모르면 ""로 적습니다.`
    + ` 수상은 수상 날짜로 학기를 정합니다(3~8월 = 1학기, 9월~이듬해 2월 = 2학기). 이 표시 때문에 다른 칸의 내용이나 개수를 바꾸지 마십시오.`
    + `\n표시할 배열: ${list.join(", ")}\n모양: "itemTerms": { ${sample} }`
    + (k === "area3" ? `\n출결은 합계(attendanceExtracted)와 함께 학년별 숫자를 "attendanceByYear": { "1": { ${ATT.map((x) => `"${x}": 0`).join(", ")} }, "2": { … }, "3": { … } } 로도 적으십시오(생기부에 줄이 있는 학년만).${VOL_NOTE}` : "");
}

/** 영역마다 따로 온 답 합치기: itemTerms 는 덮어쓰지 않고 모은다 */
export function mergeExtract(list: unknown[]): Obj {
  const out: Obj = {}, terms: Obj = {};
  for (const r of list) { const o = obj(r); Object.assign(terms, obj(o.itemTerms)); Object.assign(out, o); }
  delete out.itemTerms; delete out._think_scratchpad;
  if (Object.keys(terms).length) out.itemTerms = terms;
  const vol = volByYear(out);
  if (vol) out[VOL_BY] = vol; else delete out[VOL_BY];
  return out;
}
/** 새 진단의 봉사활동 시간을 해마다 하나로(원본처럼 1 · 2학년만): ① AI 가 적은 학년별 칸(빠진 학년은 '적힌 학기' 표시에서 채움) ② 칸이 없으면 그 표시의 학년 ③ 학년을 다 알 수 없으면 3학년이라고 적힌 것을 뺀 나머지에서 뽑은 차례대로 앞의 둘(학년 없는 목록으로 둠).
 *  0시간은 기록이 없는 학년을 채운 것일 수 있어, 뽑은 목록에도 0이 있을 때만 센다. 이 칸이 있는 진단만 해마다 더한다 — 이미 저장된 진단(칸 없음)은 예전 셈 그대로(admission_score.ts 26번) */
function volByYear(d: Obj): Record<string, number> | number[] | null {
  const list = arr(d[VOL]).map(hours), tags = arr(obj(d.itemTerms)[VOL]), same = list.length > 0 && tags.length === list.length;
  const col = yearly(Object.entries(obj(d[VOL_BY])).map(([k, v]): [unknown, number] => [k, hours(v)]).filter(([, h]) => h > 0 || list.includes(0)));
  const tagged = same ? yearly(list.map((h, i) => [tags[i], h])) : {};
  if (Object.keys(col).length) return { ...tagged, ...col };
  if (same && tags.every((t) => { const r = read(t); return r.terms.length || r.years.length; })) return tagged;
  const third = (t: unknown) => { const r = read(t); return (r.terms[0] ?? r.years[0] ?? "").startsWith("3"); }, rest = list.filter((_, i) => !(same && third(tags[i])));
  if (!same) for (const [k, v] of Object.entries(obj(d[VOL_BY]))) { const i = third(k) ? rest.indexOf(hours(v)) : -1; if (i >= 0) rest.splice(i, 1); } // 학년별 칸에 3학년만 적힘
  return list.length ? firstTwo(rest) : null;
}
const firstTwo = (a: unknown): number[] => arr(a).map(hours).slice(0, 2);
/** [적힌 학기 또는 학년, 시간]들 → 1 · 2학년마다 하나. 같은 표시가 둘이면 큰 값, 학기로 나눠 적었으면 더한다(그 학년의 합계가 따로 있으면 그것) */
function yearly(L: [unknown, number][]): Record<string, number> {
  const at: Record<string, number> = {}, by: Record<string, number> = {};
  for (const [t, h] of L) { const r = read(t), k = r.terms[0] ?? r.years[0]; if (k && /^[12]/.test(k)) at[k] = Math.max(at[k] ?? 0, h); }
  for (const [k, h] of Object.entries(at)) { const y = k[0]; by[y] = at[y] ?? (by[y] ?? 0) + h; }
  return by;
}
const hours = (v: unknown): number => Number(String(v ?? "").match(/\d+(?:\.\d+)?/)?.[0] ?? 0);

const get = (d: Obj, path: string): unknown => path.split(".").reduce<unknown>((v, k) => obj(v)[k], d);
/** 표시 하나 → 학기("2-1")들과 학년("2")들. 모르는 모양이면 둘 다 빔 */
function read(tag: unknown): { terms: string[]; years: string[] } {
  const s = String(tag ?? ""), terms = [...s.matchAll(/([1-3])\s*(?:-|학년)\s*([12])(?!\d)/g)].map((m) => `${m[1]}-${m[2]}`);
  return { terms, years: terms.length ? [] : [...s.matchAll(/(?<!\d)([1-3])(?!\d)/g)].map((m) => m[1]) };
}
/** 생기부가 고른 반영 학기를 지나 더 쓰였는지. 학년만 아는 2학년 기록을 '2-1까지'에 넣을지도 이것으로 가른다(2-1까지만 적힌 생기부면 그 기록은 모두 고른 학기 안의 것) */
function past(d: Obj, st: StageSpan): boolean {
  const late = (t: string) => !st.terms.includes(t), lateYear = (y: string) => !st.terms.some((t) => t.startsWith(y));
  if (arr(d.allGrades).map(obj).some((g) => /[A-E]/i.test(String(g.grade ?? "")) && read(g.term).terms.some(late))) return true;
  if ([...arr(d.mathGrades), ...arr(d.sciGrades)].some((g) => /[A-E]/.test(String(g)) && read(g).terms.some(late))) return true;
  return Object.values(obj(d.itemTerms)).some((a) => arr(a).some((t) => { const r = read(t); return r.terms.some(late) || r.years.some(lateYear); }));
}

/** 고른 반영 학기(st) 뒤의 기록을 뺀 근거. 표시가 없거나 ALL(years = null)이면 받은 그대로 돌려준다.
 *  학기를 모르거나 표시 개수가 배열과 다르면 빼지 않고 그대로 센다(unknownTerms 가 그 수를 알린다) */
export function withoutLater(d0: unknown, st: StageSpan): unknown {
  const d = obj(d0);
  if (!st.years || (!d.itemTerms && !d.attendanceByYear && !d[VOL_BY])) return d0;
  const years = [...st.years];
  if (st.terms.includes("2-1") && !years.includes("2") && !past(d, st)) years.push("2");
  const keep = (tag: unknown) => { const r = read(tag); return r.terms.length ? r.terms.some((t) => st.terms.includes(t)) : r.years.length ? r.years.some((y) => years.includes(y)) : true; };
  const out: Obj = { ...d }, tags = obj(d.itemTerms), newTags: Obj = { ...tags };
  for (const path of Object.values(TERM_ARRAYS).flat()) {
    const a = get(d, path), t = tags[path] ?? get(tags, path);
    if (!Array.isArray(a) || !Array.isArray(t) || a.length !== t.length) continue;
    const on = a.map((_, i) => keep(t[i])), [top, sub] = path.split("."), left = a.filter((_, i) => on[i]);
    out[top] = sub ? { ...obj(out[top]), [sub]: left } : left;
    newTags[path] = t.filter((_, i) => on[i]);
  }
  if (d.itemTerms) out.itemTerms = newTags;
  if (Array.isArray(d[VOL_BY])) out[VOL_BY] = firstTwo(out[VOL]); // 학년을 다 모르는 목록: 위에서 거른 것으로 다시
  else if (d[VOL_BY]) { // 고른 학기가 학년 가운데서 끝나면(2-1까지인데 그 뒤도 쓰인 생기부) 그 학년은 합계 대신 거른 목록에서 그 학기로 표시된 것만
    const on = (o: Obj) => Object.entries(o).filter(([y]) => years.includes(y)), a = arr(out[VOL]), t = arr(newTags[VOL]);
    const part = a.length === t.length ? yearly(a.map((h, i) => [t[i], hours(h)])) : {};
    out[VOL_BY] = Object.fromEntries([...on(obj(d[VOL_BY])), ...Object.entries(part).filter(([y]) => !years.includes(y))]);
  }
  const all = Object.entries(obj(d.attendanceByYear)), by = all.filter(([y]) => years.includes(y));
  if (all.length) {
    out.attendanceByYear = Object.fromEntries(by);
    out.attendanceExtracted = Object.fromEntries(ATT.map((k) => [k, by.reduce((s, [, v]) => s + (Number(obj(v)[k]) || 0), 0)]));
  }
  return out;
}

/** 반영 학기를 가리지 못하고 센 기록 수(표시가 비었거나 개수가 어긋난 배열). 표시를 청한 진단이고 생기부가 고른 학기를 지나 더 쓰였을 때만 — 아니면 0 */
export function unknownTerms(d0: unknown, st: StageSpan): number {
  const d = obj(d0), tags = obj(d.itemTerms);
  if (!st.years || !d.itemTerms || !past(d, st)) return 0;
  let n = 0;
  for (const path of Object.values(TERM_ARRAYS).flat()) {
    if (path === VOL && Object.keys(obj(d[VOL_BY])).length) continue; // 학년별 칸으로 가려 셈
    const a = arr(get(d, path)), t = arr(tags[path] ?? get(tags, path));
    n += a.length !== t.length ? a.length : t.filter((x) => { const r = read(x); return !r.terms.length && !r.years.length; }).length;
  }
  return n;
}
