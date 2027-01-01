// 실전특강 › 주간 기록 › 보기 '주간 입력'(짜임 1절 · 부록 A1): 반 × 과목 × 주 한 장 — 줄 = 그 주 그 반 학생, 칸 = 출결 · 교재 미지참 · 태도 지적(횟수) · 노트 미흡(횟수) · 과제(A~D) · 발표 · 테스트(짜임 글 4-1).
//   어느 학기나 같은 칸 · 같은 차례(원장님 답 12-31). 발표에 넣는 값만 학기 기준을 따라 횟수 또는 0~5점. 날짜가 붙은 복습 테스트 점수도 그 수업의 테스트 칸에 보이고 거기서 고친다(서버 lib/week_test.ts).
//   넣지 않은 칸에는 셈하는 기본값을 흐리게(원장님 답 12-31): 출결 출석 · 횟수 0 · 과제 B · 테스트 '안 봄'(평균에서 뺌). 결석이면 과제는 D 로 굳어 보인다(저장된 값은 그대로).
//   넓은 화면 = 표(Enter·화살표로 칸 옮김), 좁은 화면(767 아래) = 항목 하나씩 반 전체(week_phone.ts — 처음 보기, 항목 218) 또는 학생 한 명씩 카드에 일곱 칸을 세로로(총괄 판정 Jg120747 라-다 — 표는 한 번에 두 칸만 보여 여러 번 밀어야 했음).
import { html, nothing, type TemplateResult } from "lit-html";
import { live } from "lit-html/directives/live.js";
import { href } from "../../shared/core/route";
import { stuHref } from "../../shared/core/sturoute";
import { gridMove, inputGrid } from "../../shared/ui/grid";
import { toast } from "../../shared/ui/ui";
import type { App } from "../../shell/app";
import { can } from "../../shell/app";
import { NOT_MINE } from "./log";
import { className, S, staffName, subjName } from "./state";
import { kidCol, kidTh, schoolOf, schoolTd, WEEK_SORT } from "./kid_name";
import { CUT_HELP, CUT_STYLE, cutNote, cutOn } from "./week_cut";
import { five, range } from "./week_paste";
import { fillPresent, mind, PH, phoneModes, phoneView } from "./week_phone";
import { ABS_TIP, AREA, badOf, BOX_SEL, D, DEF_TIP, type Field, actLine, held, hwLine, hwOf, KO, mark, ntWord, numStyle, type Pick, qKey, type Row, RQ, savedVal, send, type Sheet, shown, tipOf, toHref, W, wayLine, who } from "./week_state";

const ATT_HINT = "넣지 않으면 출석으로 셉니다";
export const BLANK = "흐린 글은 넣지 않은 칸의 기본값: 출석 · 교재 가져옴 · 0회 · 과제 B. 안 본 테스트는 평균에서 뺍니다 · 결석하면 과제는 D";
/** 휴대폰 폭(표 대신 항목씩 · 한 명씩 넣기) */
export const phone = () => typeof matchMedia === "function" && matchMedia("(max-width:767px)").matches;

export function nowView(app: App, sh: Sheet, p: Pick): TemplateResult {
  const ed = sh.can_edit;
  if (!sh.cell) {
    return html`<div class="card"><div class="empty">이 반에 이 주 ${subjName(p.sub)} 수업이 없습니다.
      ${can(app, "class", "editor") ? html`<div style="margin-top:var(--sp-3)"><a class="btn" href=${href(app.ws, "class", String(S.termId), "detail")}>시간표에서 고치기</a></div>` : nothing}</div></div>`;
  }
  if (!sh.rows.length) {
    return html`<div class="card"><div class="empty">이 주에 ${className(p.cls)} 학생이 없습니다.
      ${can(app, "class", "editor") ? html`<div style="margin-top:var(--sp-3)"><a class="btn" href=${href(app.ws, "class", String(S.termId), "roster")}>학생 넣기</a></div>` : nothing}</div></div>`;
  }
  const c = sh.cell, sid = c.session_id, cls = p.cls;
  const lock = !ed && can(app, AREA, "editor") && !sh.mine ? `이 수업(${className(cls)} ${subjName(p.sub)})은 ${staffName(c.staff_id) ? `${staffName(c.staff_id)} 선생님 담당입니다` : "담당 선생님을 아직 정하지 않았습니다"}. ${NOT_MINE}` : "";
  const toStudent = can(app, "students", "viewer");
  const card = phone();
  const k = (st: string, f: Field) => qKey("rec", sid, cls, st, f);
  const put = (r: Row, f: Field, raw: string) => mind(app, k(r.student.id, f), send(app, { t: "rec", sid, cid: cls, sub: p.sub, st: r.student.id, f, no: 0, wk: sh.week.id, raw, label: `${who(r.student)} ${KO[f]}`, before: r[f] }));
  const save = (r: Row, f: Field, raw: string) => void put(r, f, raw);
  const mv = (ri: number, ci: number) => (e: KeyboardEvent) => {
    const t = e.target;
    if (t instanceof HTMLInputElement && t.type === "checkbox" && (e.key === "ArrowLeft" || e.key === "ArrowRight")) {
      const next = document.querySelector<HTMLElement>(`[data-gr="${ri}"][data-gc="${ci + (e.key === "ArrowLeft" ? -1 : 1)}"]`);
      if (next) { e.preventDefault(); next.focus(); }
      return;
    }
    gridMove(e, ri, ci);
  };
  const dis = (r: Row) => !ed || r.paused, md = sh.modes;
  // 칸 하나의 넣는 것(표 칸 · 카드 줄이 같이 씀)
  const sel = (r: Row, ri: number, ci: number, f: Field, opts: [string, string][], cur: string, why: "def" | "abs" | "" = "") => html`<select class="sel" .value=${live(cur)} ?disabled=${dis(r) || why === "abs"} data-def=${why || nothing}
    style=${card ? mark(k(r.student.id, f)) : `${BOX_SEL};${mark(k(r.student.id, f))}`} aria-invalid=${badOf(k(r.student.id, f))} title=${tipOf(k(r.student.id, f)) || (why === "def" ? DEF_TIP : why === "abs" ? ABS_TIP : "")} aria-label=${`${who(r.student)} ${KO[f]}`} data-k=${k(r.student.id, f)} data-f=${f} data-gr=${ri} data-gc=${ci}
    @keydown=${mv(ri, ci)} @change=${(e: Event) => save(r, f, (e.target as HTMLSelectElement).value)}>${opts.map(([v, l]) => html`<option value=${v} ?selected=${cur === v}>${l}</option>`)}</select>`;
  const chk = (r: Row, ri: number, ci: number, f: "book", on: boolean) => html`<input type="checkbox" .checked=${live(on)} ?disabled=${dis(r)} style=${mark(k(r.student.id, f))}
    aria-invalid=${badOf(k(r.student.id, f))} title=${tipOf(k(r.student.id, f))} aria-label=${`${who(r.student)} ${KO[f]}`} data-k=${k(r.student.id, f)} data-f=${f} data-gr=${ri} data-gc=${ci} @keydown=${mv(ri, ci)}
    @change=${(e: Event) => save(r, f, String((e.target as HTMLInputElement).checked))}>`;
  // 숫자 칸(총괄 판정 12-20 — 고르기보다 치는 쪽이 빠름, Tab 으로 다음 칸). 넣은 0 은 진한 0, 넣지 않은 칸은 흐린 글(week_state.ts range)
  const num = (r: Row, ri: number, ci: number, f: "beh" | "nt" | "act" | "test") => {
    const { int, max, say, hint } = range(f, md), v = r[f];
    const key = k(r.student.id, f), saved = savedVal(key, v == null ? "" : String(v)), seen = held(key) ? RQ.get(key)!.raw : D.value(key, saved), cut = f === "test" && cutOn(r.test_cut, v, seen);
    return html`<input class=${card ? "sel" : "cin"} type="number" min="0" max=${max} step=${int ? "1" : "0.1"} inputmode=${int ? "numeric" : "decimal"} placeholder=${hint} style=${numStyle(key, dis(r)) || (cut ? CUT_STYLE : "")}
      aria-invalid=${badOf(key)} title=${tipOf(key) || (cut ? CUT_HELP : "")} ?disabled=${dis(r)} .value=${live(seen)} @input=${D.input(key)} @blur=${D.blur(key, saved)}
      aria-label=${`${who(r.student)} ${KO[f]}`} data-k=${key} data-f=${f} data-gr=${ri} data-gc=${ci} @keydown=${mv(ri, ci)} @change=${(e: Event) => {
        const x = (e.target as HTMLInputElement).value.trim(), n = Number(x);
        if (x !== "" && !(n >= 0 && n <= max && (!int || Number.isInteger(n)))) {
          D.drop(key); (e.target as HTMLInputElement).value = saved;
          toast(`${who(r.student)} ${KO[f]}: ${say}입니다. 저장하지 않았습니다.`, "bad"); return;
        }
        save(r, f, x);
      }}>${cutNote(cut)}`;
  };
  // '반 옮김'(반을 옮겼지만 이 장에 기록이 남은 학생)은 이름 옆에 — 맨 끝 칸은 좁은 화면에서 가려진다. 옮겨 온 주 · 휴회는 칸 하나(비고 — 맨 끝, 거의 빈 칸이라 학생 옆 자리를 쓰지 않음: 총괄 판정 12-20)에 글 한 가지로
  const moved = sh.rows.some((r) => r.from_week != null || r.paused);
  const memo = (r: Row) => [r.from_week != null ? `${wkLabel(r.from_week)}부터` : "", r.paused ? "휴회" : ""].filter(Boolean).join(" · ");
  const wkLabel = (no: number) => (W.st?.weeks.find((w) => w.no === no)?.label ?? `${no}주차`);
  // 카드(좁은 화면)는 학교 · 옮겨 온 주 · 휴회를 이름 굵은 글 안 작은 글로(카드마다 속 꼴 한 가지)
  const nameOf = (r: Row, withMemo = false) => html`${kidCol({ ...r.student, student_id: r.student.id }, toStudent ? stuHref(app.ws, "class", r.student.id) : null)}${r.moved_out ? html`<small class="note"> · 반 옮김</small>` : nothing}${withMemo ? [schoolOf(r.student.id), memo(r)].filter((x) => x && x !== "-").map((x) => html`<small class="note"> · ${x}</small>`) : nothing}`;
  // 한 줄의 칸: [머리 이름(단위 붙임), 넣는 것, 제 모양 칸인가(체크 · 숫자 칸 — 칸에 꽉 찬 고르기가 아니라 틀의 넣는 칸 상자 input.cin 그대로: 처음 보는 분도 넣는 곳인 줄 알게, 총괄 판정 12-20)]
  const cells = (r: Row, ri: number): [string, TemplateResult, boolean][] => {
    const id = r.student.id, att = shown(k(id, "att"), r.att ?? ""), hw = shown(k(id, "hw"), r.hw);
    return [
      ["출결", sel(r, ri, 0, "att", [["출석", "출석"], ["지각", "지각"], ["결석", "결석"]], att || "출석", att ? "" : "def"), false],
      // 카드(좁은 화면)는 칸마다 '이름 + 고르기' 한 모양이라 체크 칸 대신 고르기(— · 미지참 / — · 지적)
      card ? ["교재 미지참", sel(r, ri, 1, "book", [["", "-"], ["true", "미지참"]], shown(k(id, "book"), r.book === true ? "true" : "") === "true" ? "true" : ""), false]
        : ["교재 미지참", chk(r, ri, 1, "book", shown(k(id, "book"), r.book === true) === "true"), true],
      // 태도 지적 = 그 주 횟수(셈 = 횟수 × 기준의 태도 감점, 처음 값 3 — 총괄 결정 12-20)
      ["태도 지적한 번수", num(r, ri, 2, "beh"), true],
      [`${ntWord(p.sub)} 번수`, num(r, ri, 3, "nt"), true],
      ["과제(A~D)", sel(r, ri, 4, "hw", ["A", "B", "C", "D"].map((o) => [o, o]), hwOf(hw, att), att === "결석" ? "abs" : hw ? "" : "def"), false],
      [five(md) ? "발표(0~5점)" : "발표(횟수)", num(r, ri, 5, "act"), true],
      ["테스트(점수)", num(r, ri, 6, "test"), true],
    ];
  };
  // 셈 안내는 마우스를 올리지 않아도(키보드 · 390) 보이게 표 아래 한 줄로(총괄 결정 12-20)
  const count = html`<p class="note" style="margin:var(--sp-2) 0 0" data-testid="week-note">${sh.fill.done}/${sh.fill.total}명 입력 · ${BLANK} · ${actLine(md)} · ${hwLine(md)}${md?.test === "review" ? html` · 테스트 점수는 복습 테스트 점수와 함께 평균합니다 <a href=${toHref(app, { ...p, view: "item", x: "review" })}>복습 테스트 보기</a>` : nothing}</p>`;
  const top = html`${lock ? html`<div class="callout warn" style="margin-bottom:var(--sp-3)">${lock}</div>` : nothing}${md ? html`<p class="note" style="margin:0 0 var(--sp-2)" data-testid="week-way">${wayLine(md)}</p>` : nothing}`;
  // 카드의 칸 이름은 글(span)만 — 고르기 · 넣는 칸은 저마다 aria-label 이 있다. <label> 로 감싸면 고르기의 A~D 글이 칸 이름에 붙어 읽힘(uiux 영어_낱말 ABCD)
  if (card) {
    const lead = html`${phoneModes(app)}${top}${ed ? nothing : html`<div class="note" role="note" data-testid="view-only" style="margin:0 0 var(--sp-2)"><b>지금은 보기만 할 수 있습니다.</b> 고치려면 관리자에게 요청하세요.</div>`}`;
    if (PH.by === "item") {
      const fs: Field[] = ["att", "book", "beh", "nt", "hw", "act", "test"], heads = cells(sh.rows[0], 0).map(([l]) => l); // 이름 · 차례는 PC 표의 머리 그대로
      const hint: Record<Field, string> = { att: `${ATT_HINT} · 결석하면 과제는 D`, book: "안 가져온 학생만 누릅니다", beh: "지적한 만큼 수를 올립니다", nt: "미흡한 만큼 수를 올립니다", hw: `넣지 않으면 B, 결석하면 D 로 셉니다 · ${hwLine(md)}`, act: actLine(md), test: "안 본 학생은 비워 둡니다(평균에서 뺌)" };
      return html`${lead}${phoneView(app, { rows: sh.rows, items: fs.map((f, i) => [f, heads[i]]), ed, name: (r) => nameOf(r, true), key: k, num: (r, ri, f) => num(r, ri, 0, f), put,
        max: (f) => range(f, md).max, hint: (f) => hint[f], present: () => void fillPresent(app, { sid, cls }, sh.rows, k) })}`;
    }
    return html`${lead}
      <div class="wkp-cards" role="list" aria-label=${`${className(cls)} ${subjName(p.sub)} 주간 기록`}>${sh.rows.map((r, ri) => html`<div class="card" role="listitem" style="margin-bottom:var(--sp-3)">
        <div class="ch">${nameOf(r, true)}</div>
        ${html`<div class="cb form">${cells(r, ri).map(([l, ctl]) =>
          html`<div class="cf" title=${l === "출결" ? ATT_HINT : ""}><span class="cf-l">${l}</span>${ctl}</div>`)}</div>`}</div>`)}</div>${count}`;
  }
  const ncol = 9 + (moved ? 1 : 0);
  return html`${top}
  ${inputGrid({
    label: `${className(cls)} ${subjName(p.sub)} 주간 기록 표`, cls: "wk full",
    // 칸 폭을 고르게(공용 틀 목록 표와 같은 규칙 — 남는 폭을 칸마다 나눔, 학생 이름 칸은 한 몫 육 반 · 학교 칸은 한 몫 삼 반 — 1280 에서 옆으로 밀리지 않는 폭)
    cols: html`${Array.from({ length: ncol }, (_, i) => html`<col style=${`width:${([155, 130, 155][i] ?? 100) / (ncol + 1.4)}%`}>`)}`, style: `min-width:${Math.round((ncol + 1.4) * 92)}px;table-layout:fixed`,
    head: html`<tr>${kidTh(WEEK_SORT, "name", app.redraw, true)}${kidTh(WEEK_SORT, "school", app.redraw)}
      ${cells(sh.rows[0], 0).map(([l]) => html`<th style="padding:0 var(--sp-1);white-space:normal" title=${l === "출결" ? ATT_HINT : ""}>${l}</th>`)}${moved ? html`<th>비고</th>` : nothing}</tr>`,
    body: html`${sh.rows.map((r, ri) => html`<tr class=${r.att === "결석" ? "abs" : ""}>
        <td class="fx c" style="left:0">${nameOf(r)}</td>${schoolTd(r.student.id, "c")}
        ${cells(r, ri).map(([, ctl]) => html`<td class="c" style="padding-left:var(--sp-1);padding-right:var(--sp-1)">${ctl}</td>`)}
        ${moved ? html`<td class="c note">${memo(r) || "-"}</td>` : nothing}
      </tr>`)}`,
    viewOnly: ed ? undefined : "기록은",
  })}${count}`;
}
