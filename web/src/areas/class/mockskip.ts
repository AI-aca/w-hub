// 실전특강 › 평가 › 학생 상세: 이 학기에 이은 모의고사 회차 표 + 회차마다 [이 회차 빼기] · [다시 넣기](총괄 결정 12-22 — 서버 mockSkipSave 는 있었는데 누를 곳이 없었음).
//   뺀 회차는 흐리게 보이고 까닭 한 줄(비워도 됨) · 뺀 분 · 뺀 날을 적는다. 빼거나 넣으면 평가를 다시 읽어 모의 몫 · 최종 · 석차가 바로 다시 셈된다.
//   권한은 서버 규칙 그대로(성적·실전특강 입력). 까닭은 변경 기록에 남고 [바뀐 내역](평가 › 반 명단)에 '모의고사 빼기'로 보인다.
//   결시 회는 빼기와 따로 — 원래대로 평균에서 뺀다(총괄 결정 12-22 3).
import { html, nothing, type TemplateResult } from "lit-html";
import { live } from "lit-html/directives/live.js";
import { api } from "../../shared/core/api";
import { EV } from "../../shared/core/class_words";
import { toast, ymd } from "../../shared/ui/ui";
import { longCells } from "../../shared/ui/long_cells";
import type { App } from "../../shell/app";
import { can } from "../../shell/app";
import { type EvResp, type EvRow, f1, fullIn } from "./evaltext";
import { saveErr, saveOnce } from "./log";
import { noneWhy, otherOk } from "./own_ask";
import { RATIO_BAD } from "./ratio_bad";
import { hereAt, noneHere } from "./state";
import { weeklyDirty } from "./week_state";

/** 까닭 한 줄 최대 글자(서버 SKIP_WHY_MAX 와 같음) */
const WHY_MAX = 100;
/** open = 까닭을 쓰는 중인 칸(학생|회차 id) · why = 쓰는 까닭 · busy = 보내는 중 */
const K = { open: "", why: "", busy: false };
const L = longCells("mockskip", { why: ["까닭은", WHY_MAX] });

/** 학생 상세 머리글의 모의 몫 안내(셈 방식마다 — 총괄 결정 12-22 2) */
export function mockHow(mode: string | undefined): string {
  return mode === "subject"
    ? `${EV} 이 과목 칸 (원점수 ÷ 만점 × 100) 의 평균 — 본 회차만(미응시 · 휴회 · 뺀 회차는 셈에서 뺌)`
    : `${EV} 회마다 환산 총점 ÷ 그 회 만점 × 100 의 평균 — 본 회차만(미응시 · 휴회 · 뺀 회차는 셈에서 뺌)`;
}

async function save(app: App, cls: number, r: EvRow, mockId: number, skip: boolean, reason: string): Promise<void> {
  if (K.busy || (skip && L.stop())) return;
  const at = hereAt(), ok = otherOk(app, "scores_weekly", cls);
  if (ok !== true && (!await ok || K.busy)) return;
  K.busy = true; app.redraw();
  try {
    await saveOnce(app, "dash", () => api("mockSkipSave", { term_id: at.term, mock_id: mockId, student_id: r.student_id, skip, ...(skip ? { reason } : {}) }), !skip);
    K.open = ""; K.why = "";
    weeklyDirty.n++; // 평가를 다시 읽어 모의 몫 · 최종 · 석차를 다시 셈
    toast(skip ? "그 시험을 이 학생의 점수 계산에서 뺐습니다." : "그 시험을 이 학생의 점수 계산에 다시 넣었습니다.", "ok");
  } catch (e) { toast(saveErr(e), "bad"); }
  finally { K.busy = false; app.redraw(); }
}

/** 학기 모의고사 회차 표(학생 한 명, cls = 보고 있는 반). 회차가 없으면 그리지 않는다 */
export function mockSkipTable(app: App, cls: number, d: EvResp, r: EvRow): TemplateResult | typeof nothing {
  if (!d.rounds.length) return nothing;
  const ed = can(app, "scores_weekly", "editor") && !noneHere(app, "scores_weekly");
  const skips = d.skips ?? [], full = fullIn(d.rounds), odd = d.rounds.some((x) => x.full); // 환산 만점이 200 이 아닌 회가 있으면 만점을 칸마다 적는다
  return html`${noneWhy(app, "scores_weekly", "뺀 시험을")}<h4>평가에 넣는 ${EV} 회차 <span class="note" style="font-weight:400">뺀 시험은 이 학생의 점수와 석차 계산에 넣지 않습니다. 안 본 시험과 쉬는 동안의 시험도 넣지 않습니다. 바꾼 점수 = 수학과 과학 점수를 그 시험의 환산 비율(처음 값 수학 60% + 과학 40%)로 바꾼 점수</span></h4>
    <div class="tbox" style="overflow:auto"><table class="t" aria-label=${`${r.name} ${EV} 회차`}><thead><tr><th class="c">회</th><th>${EV}</th><th>시험 날</th><th class="num">${odd ? "바꾼 점수 / 만점" : "바꾼 점수(200점)"}</th><th>점수 계산에</th><th>뺀 까닭</th><th>뺀 사람</th><th>뺀 날</th>${ed ? html`<th>빼기 · 다시 넣기</th>` : nothing}</tr></thead>
      <tbody>${d.rounds.map((x) => {
        const sk = skips.find((s) => s.mock_id === x.id && s.student_id === r.student_id);
        const t = r.trend.find((y) => y.round === x.round);
        const key = `${r.student_id}|${x.id}`, writing = K.open === key;
        const bad = !sk && !t && !!x.bad && !!r.raw?.[x.round]; // 봤지만 환산 비율이 잘못돼 환산이 없는 회
        const dim = sk ? "opacity:.5" : "";
        const state = sk ? html`<b>뺌</b>`
          : t ? "넣음" : html`<span class="note">${!x.has ? "점수 없음" : bad ? "환산 없음(비율 오류)" : r.pause?.includes(x.round) ? "휴회(계산에서 뺌)" : "안 봄(계산에서 뺌)"}</span>`;
        const btn = !ed ? nothing : sk
          ? html`<button class="btn sm" ?disabled=${K.busy} aria-label=${`${x.round}회 다시 넣기`} @click=${() => void save(app, cls, r, x.id, false, "")}>다시 넣기</button>`
          : t && !writing ? html`<button class="btn sm" ?disabled=${K.busy} aria-label=${`${x.round}회 계산에서 빼기`} @click=${() => { K.open = key; K.why = ""; L.clear(); app.redraw(); }}>계산에서 빼기</button>` : nothing;
        return html`<tr data-round=${x.round} data-skip=${sk ? "1" : "0"}>
          <td class="c" style=${dim}>${x.round}회</td><td style=${dim}>${x.name}</td><td class="nw" style=${dim}>${x.date || "-"}</td>
          <td class="num" style=${dim}>${t ? `${f1(t.comp)}${odd ? ` / ${full(x.round)}` : ""}` : bad ? RATIO_BAD : "-"}</td><td style=${sk ? "" : dim}>${state}</td>
          <td style="overflow-wrap:anywhere">${sk ? sk.reason || "적지 않음" : "-"}</td><td>${sk?.by_name || "-"}</td><td class="nw">${sk?.at ? ymd(sk.at) : "-"}</td>${ed ? html`<td style="white-space:nowrap">${btn}</td>` : nothing}</tr>
          ${writing ? html`<tr><td colspan=${ed ? 9 : 8}><div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap">
            <input class="sel" style="flex:1;min-width:200px" aria-label=${`${x.round}회 빼는 까닭`} aria-invalid=${L.bad("why")} placeholder="까닭 한 줄(비워도 됩니다)" ?readonly=${K.busy} .value=${live(K.why)}
              @input=${(e: Event) => { K.why = (e.target as HTMLInputElement).value; L.input("why", K.why, () => app.redraw()); }} @keydown=${(e: KeyboardEvent) => { if (e.key === "Enter") { e.preventDefault(); void save(app, cls, r, x.id, true, K.why.trim()); } }}>
            <button class="btn pri sm" ?disabled=${K.busy} @click=${() => void save(app, cls, r, x.id, true, K.why.trim())}>빼기 저장</button>
            <button class="btn sm" ?disabled=${K.busy} @click=${() => { K.open = ""; K.why = ""; L.clear(); app.redraw(); }}>취소</button></div>${L.why("why")}</td></tr>` : nothing}`;
      })}</tbody></table></div>`;
}
