// 성적표 2쪽(A4) 그리기 — 원본 reportHtml(L1580~L1625)·reportPage2(L1627~L1656)·성적표 평균 칩(L1698~L1701)을 같은 구조·같은 글자로 옮겼다.
// 숫자는 모두 계산 파일(mock_calc — 서버와 같은 파일)에서 나온다. 글자·표 모양이 원본과 같은지는 tests/e2e/mock_compare.spec.ts(무작위 자료)와
// tests/e2e/mock_report.spec.ts(실제 화면)가 원본 함수 결과와 비교한다. 그림(report_pic.ts)은 원본 그래프와 같은 값으로 SVG 로 그린다.
// 자리(원장님 12-24 "기존에서 더 예쁘게"): 글자·표의 차례는 원본 그대로 두고, 1쪽 그래프만 CSS 로 표 앞에 놓는다(data-o, report.css).
// 이 파일은 그리기만 한다(이벤트는 평균 칩에서 넘겨받은 함수만). 원본에서 바꾼 것: 이름·센터는 계산 줄이 아니라 명부 학생에서 받는다(D-01).
import { html, nothing, type TemplateResult } from "lit-html";
import { type AvgLine, avgList, type Calc, f1, fmax, fp, GRADE_MIN, gradeScoredN, GRADES, isNum, type MockExam, type Num, scoredN } from "../../shared/core/mock_calc";
import { round1 } from "../../shared/core/round1";
import { convNa } from "./conv_bad";
import { scorePic, verdict, verdictPic } from "./report_pic";

/** logo = 그 작업공간 출력물 로고(관리 설정 '로고'의 doc 자리, data: 주소). 없으면 글자 표시(W 상자). org = 작업공간 이름(서버가 주는 값 — 머리 그림 설명·꼬리 글) */
export interface Who { year: number; round: number; title: string; name: string; center: string; /** 이름이 같은 학생을 가르는 학교(그럴 때만) */ school?: string; logo?: string; org: string }

/** 성적표 그래프 값(원본 drawChart L1657~L1677 의 datasets 와 같은 값·같은 반올림). 점수가 없으면 원본은 0, 여기는 null → 막대 없이 '-'(표와 같게 — 일부러 다름, 총괄 결정 12-25) */
export function chartData(k: Calc, i: number, AVS: AvgLine[]): { labels: string[]; sets: { label: string; data: Num[] }[] } {
  const r = k.rows[i];
  const z = (x: Num): Num => (isNum(x) ? round1(x) : null); // 표(f1)와 같은 반올림 — 따로 반올림하면 40.45 같은 평균이 표보다 0.1 낮게 그려졌다
  return {
    labels: ["수학 환산", "과학 환산", "환산 총점"],
    sets: [{ label: "만점", data: [k.max.cm, k.max.cs, k.max.ct].map(z) },
      ...AVS.map((a) => ({ label: a.label, data: [a.A.cm, a.A.cs, a.A.ct].map(z) })),
      { label: "개인 점수", data: [r.cm, r.cs, r.conv].map(z) }],
  };
}
/** 성적표 1쪽·2쪽(원본 reportHtml + reportPage2). AVS = 평균 줄(avgList) */
/** 머리 로고: 설정에 올린 그림, 없으면 글자 표시(W 상자) */
const mark = (w: Who): TemplateResult => (w.logo ? html`<img src=${w.logo} alt=${w.org}>` : html`<div class="wmark" role="img" aria-label=${w.org}>W</div>`);
export function reportPages(ex: MockExam, k: Calc, i: number, AVS: AvgLine[], w: Who): TemplateResult {
  const r = k.rows[i];
  const mA = k.mA, sA = k.sA;
  const val = (key: string) => k.cols[key].v[i], pct = (key: string) => fp(k.cols[key].pct[i], key === "conv" ? convNa(ex.config, "미응시") : "미응시");
  const head = html`<tr><th rowspan="2" style="width:74px">구분</th><th colspan=${String(mA.length + 1)} data-sum>수학</th><th colspan=${String(sA.length + 1)} data-sum>과학</th><th rowspan="2">총점</th></tr>
    <tr>${mA.map((a) => html`<th>${a}</th>`)}<th data-sum>수학 계</th>${sA.map((a) => html`<th>${a}</th>`)}<th data-sum>과학 계</th></tr>`;
  // data-sum = 합계 칸 표시(모양만 — 수학 계 · 과학 계 · 종합, 환산 표는 환산 총점)
  const sums = new Set([mA.length, mA.length + 1 + sA.length]);
  const line = (label: string, arr: string[], cls = "") => html`<tr class=${cls}><th class="rh">${label}</th>${arr.map((x, j) => html`<td ?data-sum=${j === arr.length - 1 || (arr.length > 3 && sums.has(j))}>${x}</td>`)}</tr>`;
  const mKeys = mA.map((_, j) => "m" + j), sKeys = sA.map((_, j) => "s" + j);
  const allKeys = [...mKeys, "mt", ...sKeys, "st", "tot"];
  const maxes = [...k.max.m, k.max.mt, ...k.max.s, k.max.st, k.max.tot].map(fmax);
  const mine = allKeys.map((key) => f1(val(key)));
  const pcts = allKeys.map(pct);
  // 값이 하나도 없는 커트라인 줄(새 시험의 이름만 있는 기본 줄 등)은 성적표에 싣지 않는다 — 설정 화면에는 그대로(총괄 결정 12-22 판단 5)
  const cutRows = k.cuts.filter((x) => x.tot != null).map((x) => html`<tr><th class="rh" rowspan="2">${x.name}</th><th class="rh">점수</th><td>${f1(x.math)}</td><td>${f1(x.sci)}</td><td data-sum>${f1(x.tot)}</td></tr>
     <tr><th class="rh">상위 %</th><td>${fp(x.pm)}</td><td>${fp(x.ps)}</td><td data-sum>${fp(x.pt)}</td></tr>`);
  const kpi = (label: string, v: string, unit: string, cls = "") => html`<div class="kp ${cls}"><div class="k">${label}</div><div class="v">${v}${unit ? html`<small>${unit}</small>` : nothing}</div></div>`;
  const foot = (n: number) => html`<div class="foot"><span><b>${w.org}</b> · ${w.title} ${w.round}차</span><span>${w.center} · ${w.school ? `${w.school} · ` : ""}${w.name} · ${n}/2</span></div>`;
  return html`<div class="mrp" data-p="1">
   <div class="hd">${mark(w)}
     <div class="tt"><div class="t1">${w.year}학년도 영재학교 대비</div><div class="t2">${w.title} <b>${w.round}차</b> 결과표</div></div></div>
   <div class="who">
     <div class="id"><div class="k">학생명</div><div class="v">${w.name}</div><div class="c">${w.center} 센터</div>${w.school ? html`<div class="c" data-school>${w.school}</div>` : nothing}</div>
     ${kpi("환산 총점", f1(val("conv")), "/ " + fmax(k.max.ct), "hl")}
     ${kpi("환산 상위 %", pct("conv"), "")}
     ${kpi("총점", f1(val("tot")), "/ " + fmax(k.max.tot))}
     ${verdictPic(verdict(k, i, AVS))}
   </div>
   <div class="sec">성취도 점수 <span>영역별 원점수</span></div>
   <div class="tbox"><table><thead>${head}</thead><tbody>${line("만점", maxes)}${AVS.map((a) => line(a.label, [...a.A.m, a.A.mt, ...a.A.s, a.A.st, a.A.tot].map(f1)))}${line("개인 점수", mine, "me")}${line("상위 %", pcts)}</tbody></table></div>
   <div class="note">▷ 수학 점수는 ${mA.join(", ")}, 과학 점수는 ${sA.join(", ")} 각 영역 점수를 합한 점수입니다. 총점은 수학·과학 점수의 합이며, 1개 과목만 응시한 경우 응시 과목 점수만 나타납니다.</div>
   <div class="two">
     <div><div class="sec">환산 점수</div>
       <div class="tbox"><table><thead><tr><th>구분</th><th>수학 환산</th><th>과학 환산</th><th>환산 총점</th></tr></thead><tbody>
       ${line("만점", [fmax(k.max.cm), fmax(k.max.cs), fmax(k.max.ct)])}
       ${AVS.map((a) => line(a.label, [f1(a.A.cm), f1(a.A.cs), f1(a.A.ct)]))}
       ${line("개인 점수", [f1(r.cm), f1(r.cs), f1(val("conv"))], "me")}
       ${line("상위 %", [pct("mt"), pct("st"), pct("conv")])}</tbody></table></div>
       <div class="note">▷ 환산 점수는 수학과 과학의 비율을 조정한 점수입니다.</div></div>
     <div><div class="sec">학교별 합격 커트라인 <span>예상 · 환산 점수 기준</span></div>
       <div class="tbox"><table><thead><tr><th colspan="2">구분</th><th>수학 환산</th><th>과학 환산</th><th>환산 총점</th></tr></thead><tbody>${cutRows.length ? cutRows : html`<tr><td colspan="5">-</td></tr>`}</tbody></table></div>
       <div class="note">▷ 최근 5개년 2단계 지필 통과 실적 기준의 '합격 안전선'입니다. 환산 총점과 수학 환산 점수를 함께 넘으면 안전권이며, 다소 못 미쳐도 합격 가능합니다. 서류·캠프·면접은 반영하지 않아 최종 합격을 보장하지 않습니다.</div></div>
   </div>
   <div class="sec" data-o="1">성취도 그래프 <span>환산 점수 기준</span></div>
   <div class="chartbox" data-o="1">${scorePic(chartData(k, i, AVS))}</div>
   ${foot(1)}
  </div>${page2(ex, k, i, AVS, w)}`;
}

/** 성적표 2쪽: 문항별 상세 점수(문항이 많으면 여러 표로 나눠 같은 칸 너비로) */
function page2(ex: MockExam, k: Calc, i: number, AVS: AvgLine[], w: Who): TemplateResult {
  const r = k.rows[i], c = ex.config, st = k.stu[i], PER = AVS.length >= 3 ? 19 : AVS.length === 2 ? 16 : 13; // 평균 줄이 많으면 한 줄에 문항을 더 넣어 표 수를 줄임
  const block = (key: "math" | "sci", label: string) => {
    const items = c[key].items, my = (key === "math" ? st.m : st.s) || [], avL = AVS.map((a) => ({ label: a.label, v: key === "math" ? a.itemAvg.m : a.itemAvg.s }));
    const took = my.some(isNum);
    if (!items.length) return html`<div class="sec">${label} 문항별 점수</div><div class="note">문항 정보가 없습니다.</div>`;
    const nb = Math.ceil(items.length / PER), per = Math.ceil(items.length / nb);
    const tbls: TemplateResult[] = [];
    for (let b = 0; b < nb; b++) {
      const ids = items.map((_, j) => j).slice(b * per, b * per + per);
      const pad = (row: boolean) => Array.from({ length: per - ids.length }, () => (row ? html`<td class="pad"></td>` : html`<th class="pad"></th>`));
      tbls.push(html`<div class="tbox"><table class="qt"><thead><tr><th class="rh">문항</th>${ids.map((j) => html`<th>${items[j].no}</th>`)}${pad(false)}</tr></thead><tbody>
        <tr><th class="rh">영역</th>${ids.map((j) => html`<td class="ar">${PER > 13 ? items[j].area.replace(/^(생명|지구)과학$/, "$1") : items[j].area}</td>`)}${pad(true)}</tr>
        <tr><th class="rh">만점</th>${ids.map((j) => html`<td>${fmax(items[j].max)}</td>`)}${pad(true)}</tr>
        ${avL.map((a) => html`<tr><th class="rh">${a.label}</th>${ids.map((j) => html`<td>${f1(a.v[j])}</td>`)}${pad(true)}</tr>`)}
        <tr class="me"><th class="rh">개인 점수</th>${ids.map((j) => { const x = my[j]; return html`<td>${isNum(x) ? fmax(x) : took ? "-" : "미응시"}</td>`; })}${pad(true)}</tr></tbody></table></div>`);
    }
    const sum = key === "math" ? r.mt : r.st, mx = key === "math" ? k.max.mt : k.max.st, aa = AVS.map((a) => `${a.label} ${f1(key === "math" ? a.A.mt : a.A.st)}`).join(" · ");
    return html`<div class="sec p2sec">${label} 문항별 점수 <span>${items.length}문항 · 개인 ${isNum(sum) ? fmax(sum) : "미응시"} / 만점 ${fmax(mx)} · ${aa}</span></div>${tbls}`;
  };
  // 인원 = 점수가 하나라도 있는 학생 수(원본은 응시 줄 수 — 일부러 다름, 총괄 결정 12-25). 같은 쪽의 '응시 n명 기준'과 아래 안내 줄이 같은 수가 되게
  return html`<div class="mrp">
   <div class="hd sm">${mark(w)}
     <div class="tt"><div class="t1">${w.year}학년도 영재학교 대비</div><div class="t2">${w.title} <b>${w.round}차</b> 문항별 상세 점수</div></div></div>
   <div class="who2"><span><b>${w.name}</b>${w.center} 센터${w.school ? ` · ${w.school}` : ""}</span><span>응시 ${scoredN(k)}명 기준</span></div>
   ${block("math", "수학")}
   ${block("sci", "과학")}
   <div class="note">▷ ${AVS.map((a) => a.key === "all" ? `전체 평균은 이 시험 응시자 전체(${a.N}명)` : `${a.label}은 이 시험 ${a.key} 응시자(${a.N}명)`).join(", ")}의 문항별 평균입니다. '-'는 해당 문항 점수가 입력되지 않은 경우입니다.</div>
   <div class="foot"><span><b>${w.org}</b> · ${w.title} ${w.round}차</span><span>${w.center} · ${w.school ? `${w.school} · ` : ""}${w.name} · 2/2</span></div>
  </div>`;
}

/** 평균 줄 안내 글(원본 avgMsg L1571) */
export const avgMsg = (L: AvgLine[]): string => (L.length === 1 ? `${L[0].label}만 반영합니다.` : `${L.slice(0, -1).map((a) => a.label).join(", ")}과 ${L[L.length - 1].label}의 <${L.length}개> 평균을 반영합니다.`);

export interface AvgState { mode: "default" | "pick"; sel: string[] }
/** 평균 칩 줄 안내 글(avgBar 의 .avgmsg · .hint 와 같은 말). 화면은 이 글을 칩 줄에 늘어놓지 않고 [설명] 풍선에 둔다 — avgBar 는 원본과 같은 짜임 그대로(시험이 원본과 대조), 줄 안 두 글은 화면 CSS 로 숨김(항목 117 총괄 판정 msg_d25bb3d6a1a7) */
export const avgNote = (ex: MockExam, k: Calc, i: number, st: AvgState): string[] =>
  [(st.mode === "default" ? `기본값: 이 학생${k.rows[i]?.grade ? `(${k.rows[i].grade})` : "(학년 없음)"}은 ` : "직접 선택: ") + avgMsg(avgList(ex, k, i, st.mode, st.sel)), `응시 ${GRADE_MIN}명 미만인 학년은 평균에서 제외합니다(${GRADE_MIN}명부터 가능).`];
/** 성적표 평균 칩(원본 L1698~L1701): 기본값 · 전체 · 학년별(10명 미만 학년은 끔). 인원 = 점수가 하나라도 있는 학생 수(원본은 응시 줄 수 — 일부러 다름). onPick(key, checked) 은 화면이 받는다 */
export function avgBar(ex: MockExam, k: Calc, i: number, st: AvgState, onPick: (key: string, e: Event) => void): TemplateResult {
  const L = avgList(ex, k, i, st.mode, st.sel);
  const chips = ([["all", "전체 평균", scoredN(k)], ...GRADES.map((g) => [g, `${g} 평균`, gradeScoredN(k, g)])] as [string, string, number][])
    .filter(([key, , n]) => key === "all" || n);
  return html`<div class="row noprint avgbar"><span class="sub">성적표 평균</span><label class="chip def ${st.mode === "default" ? "on" : ""}" title="학생마다 자기 학년 평균 + 윗학년 평균(학년이 없으면 전체 평균)"><input type="checkbox" data-avg="default" ?checked=${st.mode === "default"} @change=${(e: Event) => onPick("default", e)}>기본값</label><span class="sep2"></span>${chips.map(([key, label, n]) => {
      const off = key !== "all" && n < GRADE_MIN, on = !off && L.some((a) => a.key === key);
      return html`<label class="chip ${on ? "on" : ""} ${off ? "off" : ""}" title=${off ? `응시 ${GRADE_MIN}명 미만이라 평균에서 제외합니다` : ""}><input type="checkbox" data-avg=${key} ?checked=${on} ?disabled=${off} @change=${(e: Event) => onPick(key, e)}>${label} <small>${n}명</small></label>`; })}
      <span class="avgmsg">${(st.mode === "default" ? `기본값: 이 학생${k.rows[i]?.grade ? `(${k.rows[i].grade})` : "(학년 없음)"}은 ` : "직접 선택: ") + avgMsg(L)}</span><span class="hint">※ 응시 ${GRADE_MIN}명 미만인 학년은 평균에서 제외합니다(${GRADE_MIN}명부터 가능).</span></div>`;
}

/** 한 쪽이 A4 를 넘치면 그래프 높이부터 줄이고(g1·g2) 그래도 넘치면 표를 촘촘하게(f1~f3) — 원본 fitRp(L1573).
 *  그래도 넘치면(문항이 아주 많은 2쪽, 원본은 아래가 잘림) 꼬리말을 뺀 내용을 쪽에 맞을 때까지 비율로 줄인다(fz, 검수 L-4 — 일부러 다름 51번 16-4) */
export function fitPages(root: ParentNode): void {
  root.querySelectorAll<HTMLElement>(".mrp").forEach((rp) => {
    rp.classList.remove("g1", "g2", "f1", "f2", "f3", "fz");
    const kids = [...rp.children].filter((x): x is HTMLElement => x instanceof HTMLElement && !x.classList.contains("foot"));
    kids.forEach((x) => x.style.removeProperty("zoom"));
    const over = () => rp.scrollHeight > rp.clientHeight + 1;
    const steps = rp.querySelector(".chartbox") ? ["g1", "g2", "f1", "f2", "f3"] : ["f1", "f2", "f3"];
    for (const c of steps) { if (!over()) break; rp.classList.add(c); }
    if (!over()) return;
    rp.classList.add("fz");
    for (let z = 0.95; z > 0.2 && over(); z -= 0.05) kids.forEach((x) => x.style.setProperty("zoom", z.toFixed(2)));
  });
}
