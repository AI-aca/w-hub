// 입시 › 자소서를 쓰는 학교(항목 116) — 선생님 자소서 편집창(essaystate·essayedit)과 학생 링크 자소서(stuessay·stuedit)가 같이 쓴다.
//   작업공간 A: 과학고 지원학교(합격·링크의 '과학고 지원학교') · 영재학교 지원학교(입시 정보의 '영재학교 지원학교'). 둘 다 지원이면 학교마다 자소서가 따로(글 꼬리표 = 학교 이름).
//   작업공간 B: 외고·국제고 지원학교 하나(지금과 같음). 서버(lib admission_essaysave essayCtx)가 schools 로 보내고, 옛 응답(schools 없음)은 target·conf 로 한 학교를 만든다.
//   영재학교는 과학고 지원학교 표에 넣지 않는다 — 합격·링크의 과학고 숫자에 섞이지 않는다.
import { html, nothing, type TemplateResult } from "lit-html";

/** 학교 하나: 종류 · 이름 · 그 학교 문항 설정(없으면 null — 원장님이 설정에서 넣으면 생김) · 그 학교 자소서 상태(학교마다 따로 — 서버 0026. 옛 응답은 없음) */
export interface School<C> { kind: "sci" | "gifted" | "foreign"; name: string; conf: C | null; status?: string }
/** 문항 하나: 열쇠(학교|라벨) · 학교 · 라벨 · 설정 문항(지원학교 문항이면) · 옛 학교 글((구) — 지금 지원학교가 아닌 학교) */
export interface SchoolItem<Q> { key: string; school: string; label: string; q: Q | null; old: boolean }
export const KIND_KO = { sci: "과학고", gifted: "영재학교", foreign: "지원학교" } as const;

/** 서버 응답 → 학교 목록(schools 가 없던 옛 응답은 target·conf 로 한 학교) */
export function schoolsOf<C>(d: { target: string; conf: C | null; schools?: School<C>[] } | null): School<C>[] {
  if (!d) return [];
  return d.schools ?? (d.target ? [{ kind: "sci", name: d.target, conf: d.conf }] : []);
}

/** 문항 목록: 학교마다 설정 문항(과학고 → 영재학교 차례) + 이 해에 글이 있는 다른 학교 문항(원본 '(구) [학교] 문항') */
export function schoolItems<Q, C extends { questions: Q[] }>(schools: readonly School<C>[], rows: readonly { school_name: string; question_label: string }[]): SchoolItem<Q & { label: string }>[] {
  const out: SchoolItem<Q & { label: string }>[] = [];
  for (const s of schools) for (const q of (s.conf?.questions ?? []) as (Q & { label: string })[]) out.push({ key: `${s.name}|${q.label}`, school: s.name, label: q.label, q, old: false });
  const seen = new Set(out.map((i) => i.key));
  for (const r of rows) {
    const k = `${r.school_name}|${r.question_label}`;
    if (r.school_name && !seen.has(k)) { seen.add(k); out.push({ key: k, school: r.school_name, label: r.question_label, q: null, old: true }); }
  }
  return out;
}

/** 지금 보는 학교: 고른 문항이 지원학교 문항이면 그 학교, 아니면 고른 학교(pick), 그것도 없으면 첫 학교 */
export function activeSchool<C, Q>(schools: readonly School<C>[], items: readonly SchoolItem<Q>[], key: string, pick: string): School<C> | undefined {
  const it = items.find((i) => i.key === key);
  return (it && !it.old ? schools.find((s) => s.name === it.school) : undefined) ?? schools.find((s) => s.name === pick) ?? schools[0];
}
/** 지금 문항: 고른 열쇠 → 없으면 지금 학교의 첫 문항 → 학교를 직접 골랐는데 그 학교 문항이 없으면 없음(빈 안내) → 그 밖은 첫 문항 */
export function currentItem<C, Q>(schools: readonly School<C>[], items: readonly SchoolItem<Q>[], key: string, pick: string): SchoolItem<Q> | undefined {
  const hit = items.find((i) => i.key === key);
  if (hit) return hit;
  const s = activeSchool(schools, items, key, pick);
  return (s ? items.find((i) => !i.old && i.school === s.name) : undefined) ?? (pick && schools.some((x) => x.name === pick) ? undefined : items[0]);
}

/** 학교 이름 칩(머리): 둘 이상이면 '과학고 ○○' '영재학교 ○○', 하나면 영재학교만 종류를 붙인다(과학고·외고는 지금처럼 '지원학교 ○○') */
export function schoolChips<C>(schools: readonly School<C>[]): TemplateResult {
  if (!schools.length) return html`<span class="chip">지원학교 미정</span>`;
  return html`${schools.map((s) => html`<span class="chip">${s.kind === "gifted" || schools.length > 1 ? KIND_KO[s.kind] : "지원학교"} ${s.name}</span>`)}`;
}
/** 학교 상태(작성전·작성중·최종제출): 학교마다 따로. 학교가 없거나 옛 응답이면 fallback(등록 줄 상태) */
export const statusOf = <C>(s: School<C> | undefined, fallback: string): string => s?.status ?? fallback;
/** 상태 칩: 학교가 둘 이상이면 학교마다 이름과 함께('과학고 ○○ · 작성중' — 이때는 schoolChips 를 따로 두지 않음), 하나면 지금처럼 상태만 */
/** 화면에 적는 상태 이름: 저장된 값 "최종제출"은 그대로 두고 보일 때만 띄어 쓴다 */
export const statusKo = (st: string): string => (st === "최종제출" ? "최종 제출" : st);
export function statusChips(schools: readonly { kind: School<unknown>["kind"]; name: string; status?: string }[], fallback: string, cls: Record<string, string>): TemplateResult {
  if (schools.length < 2) { const st = statusOf(schools[0] as School<unknown> | undefined, fallback); return html`<span class=${cls[st] ?? "chip"}>${statusKo(st)}</span>`; }
  return html`${schools.map((s) => { const st = s.status ?? fallback; return html`<span class=${cls[st] ?? "chip"}>${KIND_KO[s.kind]} ${s.name} · ${statusKo(st)}</span>`; })}`;
}
/** 학교 고르기(둘 이상일 때만): 탭 모양. 누르면 그 학교 문항으로 옮긴다 */
export function schoolTabs<C>(schools: readonly School<C>[], active: string, onPick: (name: string) => void): TemplateResult | typeof nothing {
  if (schools.length < 2) return nothing;
  return html`<div class="seg ps-schools" role="tablist" aria-label="자소서 학교">${schools.map((s) => html`<button role="tab" aria-selected=${s.name === active ? "true" : "false"}
    class=${s.name === active ? "on" : ""} @click=${() => onPick(s.name)}>${KIND_KO[s.kind]} · ${s.name}</button>`)}</div>`;
}
