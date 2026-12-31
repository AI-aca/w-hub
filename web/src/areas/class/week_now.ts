// 실전특강 › 주간 기록 › 보기 '주간 입력'(짜임 1절 · 부록 A1): 반 × 과목 × 주 한 장 — 줄 = 그 주 그 반 학생, 칸 = 출결 · 교재 미지참 · 태도 지적(횟수) · 노트 미흡(횟수) · 과제(A~D) · 발표 · 테스트(짜임 글 4-1).
//   발표 · 테스트 칸은 과정 셈 방식을 따른다(총괄 결정 12-20): 발표(횟수) 또는 수업 참여(A~C) · 테스트(점수) 또는 그 주 복습 n차. 셈이 읽지 않는 칸은 보이지 않음(넣은 값은 지우지 않음).
//   빈 칸은 모두 '-'(아직 안 넣음 — 넣은 줄과 안 넣은 줄이 눈으로 갈림). 셈에서는 빈 출결 = 출석 · 빈 교재 = 지참 · 빈 태도 = 지적 없음(원본 기록표와 같음, 출결 머리에 마우스를 올리면 보임).
//   넓은 화면 = 표(Enter·화살표로 칸 옮김), 좁은 화면(767 아래) = 학생 한 명씩 카드에 여섯 칸을 세로로(총괄 판정 Jg120747 라-다 — 표는 한 번에 두 칸만 보여 여러 번 밀어야 했음).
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
import { AREA, ATT_NONE, ATT_OPTS, attStyle, badOf, BOX_SEL, D, type Field, held, hwLine, KO, mark, ntWord, numStyle, type Pick, qKey, revAt, type Row, RQ, savedVal, send, type Sheet, shown, tipOf, W, wayLine, who } from "./week_state";

const ATT_HINT = `‘${ATT_NONE}’은 아직 넣지 않은 칸이고 출석으로 셉니다`;
const phone = () => typeof matchMedia === "function" && matchMedia("(max-width:767px)").matches;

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
  const save = (r: Row, f: Field, raw: string) => void send(app, { t: "rec", sid, cid: cls, sub: p.sub, st: r.student.id, f, no: 0, wk: sh.week.id, raw, label: `${who(r.student)} ${KO[f]}`, before: r[f] });
  const mv = (ri: number, ci: number) => (e: KeyboardEvent) => {
    const t = e.target;
    if (t instanceof HTMLInputElement && t.type === "checkbox" && (e.key === "ArrowLeft" || e.key === "ArrowRight")) {
      const next = document.querySelector<HTMLElement>(`[data-gr="${ri}"][data-gc="${ci + (e.key === "ArrowLeft" ? -1 : 1)}"]`);
      if (next) { e.preventDefault(); next.focus(); }
      return;
    }
    gridMove(e, ri, ci);
  };
  const dis = (r: Row) => !ed || r.paused;
  // 칸 하나의 넣는 것(표 칸 · 카드 줄이 같이 씀)
  const sel = (r: Row, ri: number, ci: number, f: Field, opts: [string, string][], cur: string) => html`<select class="sel" .value=${live(cur)} ?disabled=${dis(r)}
    style=${`${card ? "" : `${BOX_SEL};`}${mark(k(r.student.id, f))}${attStyle(f, cur)}`} aria-invalid=${badOf(k(r.student.id, f))} title=${tipOf(k(r.student.id, f))} aria-label=${`${who(r.student)} ${KO[f]}`} data-k=${k(r.student.id, f)} data-f=${f} data-gr=${ri} data-gc=${ci}
    @keydown=${mv(ri, ci)} @change=${(e: Event) => save(r, f, (e.target as HTMLSelectElement).value)}>${opts.map(([v, l]) => html`<option value=${v} ?selected=${cur === v}>${l}</option>`)}</select>`;
  const chk = (r: Row, ri: number, ci: number, f: "book", on: boolean) => html`<input type="checkbox" .checked=${live(on)} ?disabled=${dis(r)} style=${mark(k(r.student.id, f))}
    aria-invalid=${badOf(k(r.student.id, f))} title=${tipOf(k(r.student.id, f))} aria-label=${`${who(r.student)} ${KO[f]}`} data-k=${k(r.student.id, f)} data-f=${f} data-gr=${ri} data-gc=${ci} @keydown=${mv(ri, ci)}
    @change=${(e: Event) => save(r, f, String((e.target as HTMLInputElement).checked))}>`;
  // 숫자 칸(총괄 판정 12-20 — 고르기보다 치는 쪽이 빠름, Tab 으로 다음 칸): 횟수(태도 지적 · 노트 미흡 · 발표) = 0~50 정수, 빈 칸 = 0(셈) ·
  //   넣은 0 은 0 으로, 빈칸만 '-'(넣은 0 도 'N명 입력'에 들어가므로 보이게 · 지우면 빈칸으로 — 총괄 12-23)
  //   테스트(점수) = 이 수업의 테스트 칸(records.test, 0~100 · 빈 칸은 안 봄 — 평균에서 뺌)
  const num = (r: Row, ri: number, ci: number, f: "beh" | "nt" | "act" | "test") => {
    const int = f !== "test", max = int ? 50 : 100, v = r[f];
    const key = k(r.student.id, f), saved = savedVal(key, v == null ? "" : String(v));
    return html`<input class=${card ? "sel" : "cin"} type="number" min="0" max=${max} step=${int ? "1" : "0.1"} inputmode=${int ? "numeric" : "decimal"} placeholder="-" style=${numStyle(key, dis(r))}
      aria-invalid=${badOf(key)} title=${tipOf(key)} ?disabled=${dis(r)} .value=${live(held(key) ? RQ.get(key)!.raw : D.value(key, saved))} @input=${D.input(key)} @blur=${D.blur(key, saved)}
      aria-label=${`${who(r.student)} ${KO[f]}`} data-k=${key} data-f=${f} data-gr=${ri} data-gc=${ci} @keydown=${mv(ri, ci)} @change=${(e: Event) => {
        const x = (e.target as HTMLInputElement).value.trim(), n = Number(x);
        if (x !== "" && !(n >= 0 && n <= max && (!int || Number.isInteger(n)))) {
          D.drop(key); (e.target as HTMLInputElement).value = saved;
          toast(`${who(r.student)} ${KO[f]}: ${int ? "0~50 회(정수)" : "0~100 점"}입니다. 저장하지 않았습니다.`, "bad"); return;
        }
        save(r, f, x);
      }}>`;
  };
  // 복습 n차(이 수업 칸이 본 날인 차수 + 다음 차수 빈 칸): 점수 칸 하나(응시 표시는 항목별 › 복습 테스트에서)
  const rev = (r: Row, ri: number, ci: number, no: number) => {
    const m = sh.review.find((x) => x.no === no)?.rows.find((x) => x.student_id === r.student.id);
    const key = qKey("rev", revAt(p.sub, no), cls, r.student.id, "score"), saved = savedVal(key, m?.score == null ? "" : String(m.score));
    return html`<input class=${card ? "sel" : "cin"} type="number" min="0" max="100" step="0.1" inputmode="decimal" placeholder="-" style=${numStyle(key, dis(r))} aria-invalid=${held(key) ? "true" : "false"} ?disabled=${dis(r)}
      .value=${live(held(key) ? RQ.get(key)!.raw : D.value(key, saved))} @input=${D.input(key)} @blur=${D.blur(key, saved)} aria-label=${`${who(r.student)} 복습 ${no}차`} data-k=${key} data-f=${`rev${no}`} data-gr=${ri} data-gc=${ci}
      @keydown=${mv(ri, ci)} @change=${(e: Event) => {
        const v = (e.target as HTMLInputElement).value.trim();
        if (v !== "" && !(Number(v) >= 0 && Number(v) <= 100)) { D.drop(key); (e.target as HTMLInputElement).value = saved; toast(`${who(r.student)} 복습 ${no}차: 0~100 점입니다. 저장하지 않았습니다.`, "bad"); return; }
        void send(app, { t: "rev", sid, cid: cls, sub: p.sub, st: r.student.id, f: "score", no, wk: sh.week.id, raw: v, label: `${who(r.student)} 복습 ${no}차`, before: { score: m?.score ?? null, state: m?.state ?? "응시" } });
      }}>`;
  };
  const md = sh.modes, byWeek = md?.test === "week", byCount = md?.act === "count";
  // 복습 칸 = 이 회차에 적힌 차수 + 다음 차수 빈 칸 하나(총괄 결정 12-22 — 서버 review_next, 한도를 넘으면 없음)
  const nos = byWeek ? [] : [...sh.review.map((x) => x.no), ...(sh.review_next ? [sh.review_next] : [])];
  // '반 옮김'(반을 옮겼지만 이 장에 기록이 남은 학생)은 이름 옆에 — 맨 끝 칸은 좁은 화면에서 가려진다. 옮겨 온 주 · 휴회는 칸 하나(비고 — 맨 끝, 거의 빈 칸이라 학생 옆 자리를 쓰지 않음: 총괄 판정 12-20)에 글 한 가지로
  const moved = sh.rows.some((r) => r.from_week != null || r.paused);
  const memo = (r: Row) => [r.from_week != null ? `${wkLabel(r.from_week)}부터` : "", r.paused ? "휴회" : ""].filter(Boolean).join(" · ");
  const wkLabel = (no: number) => (W.st?.weeks.find((w) => w.no === no)?.label ?? `${no}주차`);
  // 카드(좁은 화면)는 학교 · 옮겨 온 주 · 휴회를 이름 굵은 글 안 작은 글로(카드마다 속 꼴 한 가지)
  const nameOf = (r: Row, withMemo = false) => html`${kidCol({ ...r.student, student_id: r.student.id }, toStudent ? stuHref(app.ws, "class", r.student.id) : null)}${r.moved_out ? html`<small class="note"> · 반 옮김</small>` : nothing}${withMemo ? [schoolOf(r.student.id), memo(r)].filter((x) => x && x !== "-").map((x) => html`<small class="note"> · ${x}</small>`) : nothing}`;
  // 한 줄의 칸: [머리 이름(단위 붙임), 넣는 것, 제 모양 칸인가(체크 · 숫자 칸 — 칸에 꽉 찬 고르기가 아니라 틀의 넣는 칸 상자 input.cin 그대로: 처음 보는 분도 넣는 곳인 줄 알게, 총괄 판정 12-20)]
  const cells = (r: Row, ri: number): [string, TemplateResult, boolean][] => {
    const id = r.student.id;
    return [
      ["출결", sel(r, ri, 0, "att", ATT_OPTS, shown(k(id, "att"), r.att ?? "")), false],
      // 카드(좁은 화면)는 칸마다 '이름 + 고르기' 한 모양이라 체크 칸 대신 고르기(— · 미지참 / — · 지적)
      card ? ["교재 미지참", sel(r, ri, 1, "book", [["", "-"], ["true", "미지참"]], shown(k(id, "book"), r.book === true ? "true" : "") === "true" ? "true" : ""), false]
        : ["교재 미지참", chk(r, ri, 1, "book", shown(k(id, "book"), r.book === true) === "true"), true],
      // 태도 지적 = 그 주 횟수(셈 = 횟수 × 기준의 태도 감점, 처음 값 3 — 총괄 결정 12-20)
      ["태도 지적한 번수", num(r, ri, 2, "beh"), true],
      [`${ntWord(p.sub)} 번수`, num(r, ri, 3, "nt"), true],
      ["과제(A~D)", sel(r, ri, 4, "hw", ["", "A", "B", "C", "D"].map((o) => [o, o || "-"]), shown(k(id, "hw"), r.hw)), false],
      byCount ? ["발표(횟수)", num(r, ri, 5, "act"), true] : ["수업 참여(A~C)", sel(r, ri, 5, "act_g", ["", "A", "B", "C"].map((o) => [o, o || "-"]), shown(k(id, "act_g"), r.act_g)), false],
      ...(byWeek ? [["테스트(점수)", num(r, ri, 6, "test"), true] as [string, TemplateResult, boolean]] : []),
      ...nos.map((no, j): [string, TemplateResult, boolean] => [`복습 ${no}차`, rev(r, ri, 6 + j, no), true]),
    ];
  };
  // 셈 안내는 마우스를 올리지 않아도(키보드 · 390) 보이게 표 아래 한 줄로(총괄 결정 12-20)
  const count = html`<p class="note" style="margin:var(--sp-2) 0 0" data-testid="week-note">${sh.fill.done}/${sh.fill.total}명 입력 · ${ATT_HINT} · ${hwLine(md)}</p>`;
  const top = html`${lock ? html`<div class="callout warn" style="margin-bottom:var(--sp-3)">${lock}</div>` : nothing}${md ? html`<p class="note" style="margin:0 0 var(--sp-2)" data-testid="week-way">${wayLine(md, nos.length > 0)}</p>` : nothing}`;
  // 카드의 칸 이름은 글(span)만 — 고르기 · 넣는 칸은 저마다 aria-label 이 있다. <label> 로 감싸면 고르기의 A~D 글이 칸 이름에 붙어 읽힘(uiux 영어_낱말 ABCD)
  if (card) {
    return html`${top}${ed ? nothing : html`<div class="note" role="note" data-testid="view-only" style="margin:0 0 var(--sp-2)"><b>지금은 보기만 할 수 있습니다.</b> 고치려면 관리자에게 요청하세요.</div>`}
      <div role="list" aria-label=${`${className(cls)} ${subjName(p.sub)} 주간 기록`}>${sh.rows.map((r, ri) => html`<div class="card" role="listitem" style="margin-bottom:var(--sp-3)">
        <div class="ch">${nameOf(r, true)}</div>
        ${[cells(r, ri).slice(0, 6), cells(r, ri).slice(6)].filter((g) => g.length).map((g) => html`<div class="cb form">${g.map(([l, ctl]) =>
          html`<div class="cf" title=${l === "출결" ? ATT_HINT : ""}><span class="cf-l">${l}</span>${ctl}</div>`)}</div>`)}</div>`)}</div>${count}`;
  }
  const ncol = 8 + (moved ? 1 : 0) + (byWeek ? 1 : 0) + nos.length;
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
