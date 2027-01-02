// 성적 입력을 '점수 빈 줄만' 보기(홈 내신 판을 누르면 — 원장님 12-29): 주소 b=<센터 번호|all> 이 있을 때만.
//   표에는 점수가 빈 줄만(열어 둔 동안 채운 줄은 사라지지 않고 남음 — 다음 칸으로 가던 자리가 움직이지 않게), 표 위 띠에 점수 안 넣은 학생 · 과목 수와
//   빈 줄이 있는 나머지 시험(많은 것부터). 수는 홈과 같은 서버 셈(naesinPick 의 blank). [모든 줄 보기]나 왼쪽 목록 · 다른 화면으로 가면 풀린다.
import { html, nothing, type TemplateResult } from "lit-html";
import { api } from "../../../shared/core/api";
import { href, withQ } from "../../../shared/core/route";
import type { BlankCount, NaesinPickRes } from "../../../shared/core/naesin_pick";
import { failHere } from "../../../shared/ui/net";
import { errMsg } from "../../../shared/ui/ui";
import type { App } from "../../../shell/app";
import { cameBack, newSeen } from "../../../shell/fresh";
import { keyOf, N, type Row } from "./state";

const FEW = 6; // 띠에 바로 보이는 시험 수. 나머지는 [n개 더 보기]
const B = { on: "", key: "", data: null as BlankCount | null, err: "", all: false, sheet: "", seen: new Set<number>() };

/** 주소의 b 를 상태로(shell/naesin.ts applyQ) · 상태를 주소로(성적 입력 화면만 — 다른 화면 링크에는 싣지 않는다) */
export function applyBlankQ(q: Record<string, string>): void { B.on = q.b ?? ""; B.key = ""; B.all = false; B.sheet = ""; }
/** 모든 줄 보기로(가려진 칸으로 갈 때 — hidden.ts) */
export const blankOff = (): void => { B.on = ""; };
export const blankQ = (): Record<string, string> => (B.on ? { b: B.on } : {});

/** 점수를 넣어야 하는데 빈 줄(미응시 · 휴회로 표시한 줄과 명단에서 뺀 학생의 줄은 넣을 점수가 없어 뺌 — 서버 lib/naesin_blank.ts 와 같은 조건) */
export const noScore = (r: Row): boolean => r.score === null && r.status !== "미응시" && r.status !== "휴회" && !r.off;
/** 점수가 빈 줄 + 열어 둔 동안 채운 줄 */
export function blankOnly(rows: Row[]): Row[] {
  if (!B.on) return rows;
  if (B.sheet !== keyOf()) { B.sheet = keyOf(); B.seen = new Set(); }
  for (const r of rows) if (noScore(r)) B.seen.add(r.id);
  return rows.filter((r) => B.seen.has(r.id));
}

const SEEN = newSeen();
/** 시험을 옮길 때마다, 다른 메뉴에 다녀올 때마다 새로 받는다(앞 시험에서 채운 수 · 그사이 다른 분이 채운 수가 빠지게). 보이던 수는 두고 바꾼다 */
async function load(app: App, key: string): Promise<void> {
  B.key = key; B.err = "";
  try {
    const r = await api<NaesinPickRes>("naesinPick", { area: "scores_naesin", blank_year: N.year, ...(Number(B.on) ? { blank_center: Number(B.on) } : {}) });
    if (B.key === key) B.data = r.blank ?? null;
  } catch (e) { if (B.key === key) B.err = errMsg(e); }
  app.redraw();
}

/** 표 위 띠. left = 지금 연 시험에 남은 빈 줄 수(화면의 줄로 셈 — 채우면 바로 줄어듦) */
export function blankBar(app: App, left: number): TemplateResult | typeof nothing {
  if (!B.on) return nothing;
  const key = `${N.ws}|${keyOf()}|${B.on}`;
  if (cameBack(SEEN) || B.key !== key) void load(app, key);
  const d = B.data, slot = `${N.sem}-${N.period}`;
  const rest = (d?.exams ?? []).filter((x) => !(x.center_id === N.center && d!.year === N.year && x.subject === N.subject && `${x.semester}-${x.period}` === slot));
  const many = new Set((d?.exams ?? []).map((x) => x.center_id)).size > 1;
  const all = withQ(href(app.ws, "naesin", "input"), { c: N.center, y: N.year, s: N.subject, e: slot });
  return html`<div class="card" data-testid="naesin-blank" style="margin-bottom:var(--sp-3)"><div class="cb" style="display:grid;gap:var(--sp-2)">
    <div style="display:flex;flex-wrap:wrap;align-items:center;gap:var(--sp-2)"><b>점수 안 넣은 줄만 보는 중</b>
      <span class="note">이 시험 ${left}명${d ? ` · ${d.year}학년도 전체 학생 ${d.kids}명 · ${d.blank}과목` : ""}</span><span class="sp"></span><a class="btn sm" href=${all}>모든 줄 보기</a></div>
    ${B.err ? failHere(B.err, () => { B.key = ""; app.redraw(); }) : !rest.length ? nothing : html`<div style="display:flex;flex-wrap:wrap;align-items:center;gap:var(--sp-2)">
      <span class="note">이 밖에 ${rest.length}개 시험에 빈 줄이 있습니다</span>
      ${(B.all ? rest : rest.slice(0, FEW)).map((x) => html`<a class="btn sm" href=${withQ(href(app.ws, "naesin", "input"), { c: x.center_id, y: d!.year, s: x.subject, e: `${x.semester}-${x.period}`, b: B.on })}>${many ? `${x.center} ` : ""}${x.subject} ${x.semester}학기 ${x.period} · ${x.n}명</a>`)}
      ${rest.length > FEW && !B.all ? html`<button class="btn sm" @click=${() => { B.all = true; app.redraw(); }}>${rest.length - FEW}개 더 보기</button>` : nothing}</div>`}
  </div></div>`;
}
