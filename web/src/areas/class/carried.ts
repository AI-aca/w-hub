// 실전특강 › 평가 › 학생 상세: '옮겨 온 횟수' — 날짜를 모르고 횟수만 있는 지난 결석 · 지각 · 교재 미지참 · 태도 지적(서버 class.carried_counts, 원장님 12-28).
//   이 학기의 출결 · 교재 · 태도 점수 셈에 더해져 있고(총괄 결정 12-28) 주간 기록 칸 · 경보에는 없다. 그래서 여기서 따로 밝힌다.
//   보기 = 횟수가 있는 과목만. 고치기 = 관리 권한만, 모든 과목(칸마다 저장 — 충돌 창 · 못 보낸 칸 보관은 공용 cellSave). 고친 기록은 [바뀐 내역].
import { html, nothing, type TemplateResult } from "lit-html";
import { live } from "lit-html/directives/live.js";
import { api } from "../../shared/core/api";
import { drafts } from "../../shared/ui/drafts";
import { toast } from "../../shared/ui/ui";
import type { App } from "../../shell/app";
import { can } from "../../shell/app";
import { type Car, CAR_KO, carText, type EvResp, type EvRow, type EvSubject } from "./evaltext";
import { cellSave, heldInv, heldRaw } from "./log";
import { S } from "./state";
import { weeklyDirty } from "./week_state";

/** 한 칸에 넣을 수 있는 가장 큰 횟수(서버 areas/weekly/carried.ts CARRIED_MAX 와 같음) */
const MAX = 200;
const D = drafts();
/** 방금 저장한 값: 점수를 다시 읽는 동안 칸이 앞 값으로 보이지 않게(d = 그때 화면이 들고 있던 평가 자료 — 새 자료가 오면 쓰지 않는다) */
const NOW = new Map<string, { d: EvResp; v: number }>();

/** 손으로 펼치거나 접은 학생(학기|학생). 없으면 = 횟수가 있을 때만 펼침. 접혀 있으면 표를 그리지 않는다 — 접힌 칸 안에서는 크기 알림이 오지 않아 표 폭 맞춤(table_fit)이 앞 화면 폭에 머문다 */
const OPEN = new Map<string, boolean>();

function save(app: App, d: EvResp, r: EvRow, s: EvSubject, f: keyof Car, ko: string, key: string, el: HTMLInputElement, saved: string): void {
  const raw = el.value.trim(), n = Number(raw), label = `${r.name} ${s.name} 날짜 모르는 지난 ${ko}`;
  if (raw !== "" && !(Number.isInteger(n) && n >= 0 && n <= MAX)) {
    D.drop(key); el.value = saved;
    toast(`${label}: 0~${MAX} 회(정수)입니다. 저장하지 않았습니다.`, "bad");
    return;
  }
  const v = raw === "" ? 0 : n, before = D.from(key) ?? saved;
  D.sending(key);
  void cellSave({
    app, screen: "dash", key, label, raw: String(v), before: Number(before || 0),
    put: async (from, at) => {
      const x = await api<{ value: number; conflict?: boolean }>("carriedSave", { term_id: at.term, student_id: r.student_id, subject_id: s.id, field: f, value: v, from: Number(from ?? 0) });
      NOW.set(key, { d, v: x.value });
      weeklyDirty.n++; // 점수 · 석차를 다시 셈(충돌이어도 — 다른 분 값으로 다시 읽음)
      return x.conflict ? { conflict: x.value } : { value: x.value };
    },
    show: (x) => `${Number(x ?? 0)}회`, ok: () => D.saved(key, raw), drop: () => { D.drop(key, raw); app.redraw(); },
  });
}

/** 옮겨 온 횟수 표(학생 한 명). 볼 것도 고칠 권한도 없으면 그리지 않는다 */
export function carriedTable(app: App, d: EvResp, r: EvRow): TemplateResult | typeof nothing {
  const ed = can(app, "scores_weekly", "admin"), car = (s: EvSubject) => r.comp[s.id]?.car;
  const has = d.subjects.filter((s) => car(s));
  if (!ed && !has.length) return nothing;
  const cell = (s: EvSubject, f: keyof Car, ko: string) => {
    const n = car(s)?.[f] ?? 0;
    if (!ed) return html`<td class="num">${n || html`<span class="note">0</span>`}</td>`;
    const key = `dash:car:${S.termId}:${r.student_id}:${s.id}:${f}`, one = NOW.get(key), m = one?.d === d ? one.v : n, saved = m ? String(m) : "";
    return html`<td class="num"><input class="cin" type="number" min="0" max=${MAX} step="1" inputmode="numeric" placeholder="0" aria-label=${`${r.name} ${s.name} 날짜 모르는 지난 ${ko}`} aria-invalid=${heldInv(key)}
      .value=${live(D.value(key, heldRaw(key) ?? saved))} @input=${D.input(key)} @blur=${D.blur(key, saved)} @change=${(e: Event) => save(app, d, r, s, f, ko, key, e.target as HTMLInputElement, saved)}></td>`;
  };
  const ok = `${S.termId}|${r.student_id}`, open = OPEN.get(ok) ?? has.length > 0;
  return html`<h4>날짜 모르는 지난 기록 <span class="note" style="font-weight:400">날짜 없이 횟수만 있음 · 위 출결 · 교재 · 태도 점수에 들어 있습니다(주간 기록 · 경보에는 없음)</span></h4>
    ${ed ? html`<details data-testid="carried" .open=${live(open)} @toggle=${(e: Event) => { const now = (e.target as HTMLDetailsElement).open; if (now !== open) { OPEN.set(ok, now); app.redraw(); } }}><summary>${has.length ? has.map((s) => `${s.name} ${carText(car(s)!)}`).join(" / ") : "없음 — 넣기"}</summary>${open ? table(d.subjects, cell) : nothing}</details>` : table(has, cell)}`;
}
const table = (subs: EvSubject[], cell: (s: EvSubject, f: keyof Car, ko: string) => TemplateResult): TemplateResult => html`<div class="tbox" style="overflow:auto"><table class="t" aria-label="날짜 모르는 지난 기록"><thead><tr><th>과목</th>${CAR_KO.map(([, l]) => html`<th class="num">${l}</th>`)}</tr></thead>
  <tbody>${subs.map((s) => html`<tr><td class="l">${s.name}</td>${CAR_KO.map(([f, l]) => cell(s, f, l))}</tr>`)}</tbody></table></div>`;
