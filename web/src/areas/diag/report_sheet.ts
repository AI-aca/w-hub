// 온라인 진단 › 성적표 종이(보기 창 = 인쇄 = PDF 같은 틀). report.ts 가 목록·보기 창을, report_below.ts 가 종이 아래 고르기·고치기를 맡는다.
//   자료 · 상태 = report_data.ts, 부품 = report_parts.ts, 모양 = report.css.
//   평균 보이기(원본 setReportAvgMode 6393): 모두 = 전체 평균 + 학급 평균 · 전체만 · 학급만(학급 평균이 없으면 전체 평균). 그래프·표가 같이 바뀐다.
//   전체 평균·백분위 = 이 시험지의 채점이 끝난 학생 기준(백분위는 0점을 빼고 셈 · 원본과 같음 — 목록의 연도·학년 고르기와 무관). 학급 평균 = 고른 학급(또는 최저학급)의 학급 평균 설정·기록.
//   문항이 없는 영역(만점 0)은 표·그래프에서 뺀다(원장님 12-24).
//   성적표 배너(원본 'Report Banner' 4852·인쇄 9731-9789): 관리 › 로고의 banner 자리에 올린 그림을 종이 끝 오른쪽에, 인쇄에서는 쪽마다 오른쪽 아래(아래 여백을 쪽마다 비워 둠 — 내용과 겹치지 않게, diag.css).
//     올린 것이 없으면 아무것도 붙이지 않는다(빈자리·깨진 그림 없음).
//   쪽: 기본 2쪽 · 최대 3쪽(원장님 12-24). 첫 쪽 = 왼쪽 요약 기둥(총점 · 배정 반 · 백분위) + 영역별 그래프 · 영역표 · 학습 TIP · 균형도 · 난이도별, 둘째 쪽부터 = 영역별 평 · 선생님 한마디 · 문항별 정답표.
//     학습 TIP 이 첫 쪽에 다 들지 않으면 나머지를 둘째 쪽 맨 앞에 잇는다(splitNote — 세 줄까지의 짧은 글은 나누지 않고 통째로). 영역표는 학습 TIP 이 길어 첫 쪽에 같이 못 들면 둘째 쪽 맨 위로 간다(layout). 둘째 쪽이 많이 비면 글자(isShort) · 정답표 칸(fitPages)을 키운다. 조금 넘치거나 3쪽을 넘으면 줄 사이를 좁힌다(fitPages — 인쇄 직전에 잼). 글을 자르거나 빼지는 않는다.
//     상자(.dr-c · .dr-say · .dr-qt)는 쪽 사이에서 갈리지 않는다(상자 하나가 한 쪽보다 길 때만 줄 사이에서 이어짐). 쪽 머리의 이름 · 쪽 번호는 공용 틀(paper.ts flowPages).
//     가로 판이 넘치면 글은 두 단 · 정답표는 세 단(.dr-cols). 글 상자 · 영역 평은 단 사이에서도 갈리지 않고, 한 단보다 긴 상자만 전체 폭으로 놓는다. 글자 크기는 그대로.
import { html, nothing, type TemplateResult } from "lit-html";
import { logo } from "../../shared/core/brand";
import { paperSheet } from "../../shared/ui/paper";
import { ymd } from "../../shared/ui/ui";
import type { App } from "../../shell/app";
import { wsName } from "../../shell/app";
import { GRADE_KO } from "./common";
import { commentOf, lines, NOTE_KO, OVERALL_KO, pctText, type Rep, totalLine, V } from "./report_data";
import { balance, columns, diffs, hasDiffs, legend, note, questionTable, ring, says, sectionTable, totalCols } from "./report_parts";
import "./report.css";

/** 성취 단계 일곱(diag_calc levelOf 와 같은 말), 높은 것부터 */
const STEPS = ["매우 우수", "우수", "다소 우수", "일반 또는 평범", "다소 부족", "부족", "많이 부족"];

/** 글이 종이에서 차지할 높이(대강, px): 한 줄 = per 자 · 22px */
const textTall = (body: string | undefined, per: number, pad = 56) => (body ? body.split("\n").reduce((n, x) => n + (Math.ceil(x.length / per) || 1), 0) * 22 + pad : 0);

/** 둘째 쪽에 갈 것(영역표 · 영역별 평 · 선생님 한마디 · 정답표)이 한 쪽을 넉넉히 남기는지(대강). 그러면 글자를 키운다. 가로 종이는 쪽이 낮아 키우지 않는다 */
function isShort(r: Rep, banner: boolean): boolean {
  if (V.land) return false;
  const n = lines(r).length, text = r.comments.reduce((t, c) => t + (c.kind === "overall" ? 0 : textTall(c.body, 50, c.kind === "section" ? 0 : 56)), 0);
  const q = V.qtable && r.items.length ? 30 + lines(r).reduce((t, l) => t + Math.ceil(r.items.filter((x) => x.section === l.key).length / 10) * 50, 0) : 0;
  return text + q + n * 36 + 80 + n * 30 < 640 - (banner ? 120 : 0);
}

/** 학습 TIP 이 첫 쪽에 다 들지 않으면 들어가는 데까지만 두고 나머지를 둘째 쪽 맨 앞 상자로 잇는다(글은 한 글자도 빼지 않음).
 *  over = 첫 쪽이 넘쳤는지. 낱말 사이에서 끊되, 가까이(80자 안)에 줄바꿈 · 문장 끝이 있으면 거기서 끊는다.
 *  짧은 글(세 줄까지)이거나 첫 쪽에 두 줄도 못 남기면 나누지 않고 상자째 둘째 쪽으로 보낸다(한 줄이 낱말째 쪼개지지 않게) */
function splitNote(box: HTMLElement, rest: HTMLElement, over: () => boolean): void {
  const p = box.querySelector<HTMLElement>("p"), full = p?.textContent ?? "";
  if (!p || !over()) return;
  const rows = () => Math.round(p.getBoundingClientRect().height / parseFloat(getComputedStyle(p).lineHeight)), head = box.querySelector("h4");
  if (rows() <= 3) { rest.prepend(box); return; }
  const more = document.createElement("small"); // 끊긴 자리를 알리는 글
  more.textContent = "다음 쪽에 이어집니다";
  head?.append(" ", more);
  const cuts = [...full.matchAll(/\s+/g)].map((m) => m.index);
  let lo = 0, hi = cuts.length - 1;
  while (lo < hi) { // 넘치지 않는 가장 뒤 자리
    const mid = Math.ceil((lo + hi) / 2);
    p.textContent = full.slice(0, cuts[mid]);
    if (over()) hi = mid - 1; else lo = mid;
  }
  const at = cuts[lo] ?? 0, near = Math.max(...[...full.slice(0, at + 1).matchAll(/[.!?。]\s|\n/g)].map((m) => m.index + (m[0] === "\n" ? 0 : 1)), 0);
  const cut = near > 0 && at - near < 80 ? near : at;
  p.textContent = full.slice(0, cut).trimEnd();
  if (over() || rows() < 2) { p.textContent = full; more.remove(); head?.normalize(); rest.prepend(box); return; }
  const next = box.cloneNode(true) as HTMLElement;
  next.querySelector("p")!.textContent = full.slice(cut).trimStart();
  next.querySelector("h4 small")!.textContent = "앞쪽에서 이어짐";
  rest.prepend(next);
}

/** 인쇄 직전(printPapers after): 첫 쪽을 성적과 학습 TIP 으로 채우고 나머지를 둘째 쪽부터 놓는다.
 *  쪽 안쪽 높이 = A4 - 쪽 여백(위 14 · 아래 12mm, paper.ts flowPages) - 배너 자리(diag.css 32mm). 10px 은 글꼴 차이 여유 */
export function fitPages(root: HTMLElement): void {
  for (const p of root.querySelectorAll<HTMLElement>(".paper.dr-sheet")) {
    const grid = p.querySelector<HTMLElement>(".dr-grid"), rest = p.querySelector<HTMLElement>(".dr-rest");
    if (!grid || !rest) continue;
    const mm = (v: number) => (v * 96) / 25.4;
    const page = Math.floor(mm((p.classList.contains("land") ? 210 : 297) - 26 - (p.classList.contains("has-bn") ? 32 : 0)) - 10);
    const head = grid.getBoundingClientRect().top - p.getBoundingClientRect().top - parseFloat(getComputedStyle(p).paddingTop);
    const first = Math.floor(page - head), over = () => grid.getBoundingClientRect().height > first + 0.5;
    grid.style.flex = "none"; // 화면 모양에서도 내용 높이 그대로 잰다(인쇄 모양은 report.css 에서 이미 none)
    const box = grid.querySelector<HTMLElement>(".dr-ov"), side = grid.querySelector<HTMLElement>(".dr-side");
    const foot = p.classList.contains("land") ? side?.querySelector<HTMLElement>(".dr-note") : null;
    if (side && foot) { // 가로 판에서 기둥이 첫 쪽보다 길면 각주를 첫 쪽 맨 아래 한 줄로(기둥이 넘치면 학습 TIP · 난이도별까지 통째로 다음 쪽으로 밀린다)
      side.style.alignSelf = "start";
      if (side.getBoundingClientRect().height > first) { grid.classList.add("dr-foot"); grid.append(foot); }
      side.style.alignSelf = "";
    }
    const duo = p.classList.contains("land") ? grid.querySelector<HTMLElement>(".dr-duo") : null, bal = duo?.querySelector<SVGElement>(".dx-radar");
    if (duo && bal) { // 가로 판의 오른쪽 기둥(균형도 · 난이도별)이 첫 쪽보다 높으면(배너 + 난이도 다섯) 균형도만 그만큼 낮춘다(layout 이 대강 맞추고 남은 몇 px 만). 그냥 두면 기둥이 통째로 둘째 쪽으로 밀리고 학습 TIP 도 괜히 잘린다
      duo.style.alignSelf = "start";
      const more = Math.ceil(duo.getBoundingClientRect().height - first), now = bal.getBoundingClientRect().height;
      if (more > 0 && now - more >= 150) bal.style.height = `${now - more}px`;
      duo.style.alignSelf = "";
    }
    if (side) side.style.maxHeight = "0"; // 본문만 잰다(기둥이 높아도 코멘트를 자르지 않게)
    if (over()) p.querySelector(".dr.dr-few")?.classList.add("dr-snug"); // 키운 판이 넘치면 글자는 그대로 두고 표 · 막대의 줄 사이만 도로 좁힌다
    if (box && over()) { // 몇 줄만 넘치면 이 상자의 줄 사이만 좁혀 한 쪽에. 그래도 넘치면 도로 넓게 하고 둘째 쪽으로 잇는다
      box.classList.add("dr-close");
      if (over()) { box.classList.remove("dr-close"); splitNote(box, rest, over); }
    }
    if (side) side.style.maxHeight = "";
    grid.style.minHeight = `${first}px`;
    const tall = () => {
      for (const c of rest.classList.contains("dr-cols") ? rest.querySelectorAll<HTMLElement>(":scope > .dr-c") : []) { // 두 단: 한 단보다 긴 상자만 전체 폭(줄 사이를 좁히면 드는지 잴 때마다 다시 본다)
        c.classList.remove("dr-span");
        c.classList.toggle("dr-span", c.getBoundingClientRect().height > page);
      }
      return rest.getBoundingClientRect().height;
    };
    let h = tall();
    // 가로 종이가 넘치면 글자는 그대로 두고 넓은 폭을 쓴다: 글은 두 단, 정답표는 세 단. 쪽이 줄지 않으면 도로 한 단
    if (p.classList.contains("land") && h > page) {
      const was = Math.ceil(h / page);
      rest.classList.add("dr-cols");
      h = tall();
      if (Math.ceil(h / page) >= was) { rest.classList.remove("dr-cols"); h = tall(); }
    }
    // 다음 쪽에 몇 줄만 남거나 둘째 쪽부터가 두 쪽(모두 3쪽)을 넘으면 줄 사이를 좁혀 본다. 좁혀도 그대로 넘치는 조금 긴 글은 도로 넓게
    if ((h > page && h < page * 1.25) || h > page * 1.9) {
      p.classList.add("dr-tight");
      h = tall();
      if (h > page && h < page * 1.25) { p.classList.remove("dr-tight"); h = tall(); }
    }
    const q = rest.querySelector<HTMLElement>(".dr-qs"), qh = q?.getBoundingClientRect().height ?? 0;
    if (h > page && h < page * 1.7 && h - qh > page * 0.55 && h - qh <= page) { // 정답표를 셋째 쪽에 통째로(표 한 줄만 넘어가지 않게). 칸을 키우고 영역마다 한 줄 전체를 써서 쪽을 채우되, 한 쪽을 넘으면 도로 나란히 · 작게
      q?.classList.add("dr-next", "dr-roomy", "dr-wide");
      for (const c of ["dr-wide", "dr-roomy"]) if (q && q.getBoundingClientRect().height > page) q.classList.remove(c);
    } else if (q && h < page * 0.92) { // 둘째 쪽이 많이 비면 줄 사이와 정답표 칸을 키우고, 그래도 넉넉하면 영역마다 한 줄 전체를 쓴다(한 쪽을 넘으면 도로)
      const add = (el: HTMLElement, c: string) => { el.classList.add(c); h = tall(); if (h > page) { el.classList.remove(c); h = tall(); } };
      add(rest, "dr-roomy"); add(q, "dr-wide");
    }
    if (h <= page && h > page * 0.72) rest.style.minHeight = `${page}px`; // 거의 찬 쪽은 묶음 사이를 고르게 벌려 끝까지
  }
}

/** 첫 쪽 짜임(대강, px): 막대 그림 · 균형도 높이와 영역표를 첫 쪽에 둘지. 막대 그림은 낮게 두고(원장님 12-24 "쓸데없이 상하로 깁니다") 남는 자리에 영역표를 올린다.
 *  학습 TIP 이 길어 영역표까지 못 들면 표는 둘째 쪽으로 보내고 글을 첫 쪽에 더 담는다.
 *  big = 글자를 키운 판: 표 한 줄 45px · 난이도 한 줄 60px 이라 그 높이로 잰다. 넉넉한 줄 사이로 못 들면 좁힌 줄 사이(snug, 표 37 · 난이도 48)로 본다 */
function layout(r: Rep, banner: boolean, big: boolean): { chart: number; radar: number; tab1: boolean; snug?: boolean } {
  const n = lines(r).length, land = V.land, gap = 16, head = 30, low = land ? 150 : 190, d = r.difficulties.filter((x) => x.m > 0).length;
  const ov = textTall(commentOf(r, "overall")?.body, big ? 38 : land && !banner ? 48 : 44), tip = ov ? ov + gap : 0;
  if (land) { // 배너가 있는 가로 판은 쪽이 낮아 영역표를 늘 둘째 쪽에
    const room = 610 - (banner ? 121 : 0) - head - tip, tab = head + 34 + (n + 1) * 31 + gap, tab1 = !banner && room - tab >= low;
    // 배너가 있으면 첫 쪽이 500px(채점 확정 전 글이 있으면 469). 오른쪽 기둥 = 균형도 + 제목 둘 84 + 난이도 한 줄 39 → 난이도가 많으면 균형도를 작게 그린다(글자 크기는 그대로)
    return { chart: Math.max(banner ? 210 : low, Math.min(250, room - (tab1 ? tab : 0))), radar: banner ? Math.min(236, (r.attempt.grade_status === "confirmed" ? 500 : 469) - 84 - 39 * d) : 236, tab1 };
  }
  const fit = (snug: boolean) => {
    const duo = n < 3 ? (d ? 220 : 0) : Math.max(head + 220, big && d ? 30 + d * (snug ? 40 : 44) + (d - 1) * (snug ? 8 : 16) : 0);
    return { room: 940 - (banner ? 121 : 0) - head - gap - tip - duo, tab: (big ? 74 + (n + 1) * (snug ? 37 : 45) : head + 34 + (n + 1) * 31) + gap };
  };
  const wide = fit(false), tight = fit(true), holds = (x: typeof wide) => x.room - x.tab >= low, snug = big && !holds(wide) && holds(tight);
  const { room, tab } = snug ? tight : wide, tab1 = holds({ room, tab }), left = room - (tab1 ? tab : 0);
  const radar = 220 + Math.max(0, Math.min(40, left - 250));
  return { chart: Math.max(low, Math.min(n < 3 ? 300 : 250, left - (radar - 220))), radar, tab1, snug };
}

/** 배정 반(저장된 등록 학급): 총점 숫자와 같은 크기. 긴 이름은 기둥 폭에 맞춰 한 단계씩 작게, 그래도 길면 줄을 바꾼다. 없으면 줄째 내지 않는다 */
function classLine(name: string): TemplateResult | typeof nothing {
  const n = [...name].reduce((t, c) => t + (/[ -~]/.test(c) ? 0.6 : 1), 0); // 글자 폭(영문 · 숫자는 한글의 0.6)
  return name ? html`<div class="dr-big dr-cls" data-testid="diag-report-class-name"><span>배정 반</span> <b class=${n > 7 ? "dr-c3" : n > 4.5 ? "dr-c2" : ""}>${name}</b></div>` : nothing;
}

export function sheet(app: App, r: Rep): TemplateResult {
  const a = r.attempt;
  const rest = [a.grade, a.class_name, a.test_date ? ymd(a.test_date) : ""].filter(Boolean).join(" · ");
  const info = html`${a.taker_name ? html`<b>${a.taker_name}</b>${rest ? " · " : ""}` : nothing}${rest}`;
  const same = (x: string | null) => !!x && x === a.class_name; // 총점 아래 '배정 반'과 같은 이름은 각주에 되풀이하지 않는다
  const cmp = r.chosen && (r.lowest || !same(r.chosen)) ? ` · 비교 학급: ${r.lowest ? "최저학급" : r.chosen}` : "";
  const bn = logo(app.ws, "banner");
  const t = totalLine(r), few = lines(r).length < 3, land = V.land, short = isShort(r, !!bn), big = (few || short) && !land;
  const { chart, radar, tab1, snug } = layout(r, !!bn, big), tab = html`<div class="dr-k dr-tabs"><h4>영역별 점수</h4>${sectionTable(r)}</div>`;
  const duo = html`<div class="dr-duo">${few ? nothing : html`<div class="dr-k dr-pic dr-ch-bal"><h4>영역별 균형도 <small>정답률 %</small></h4>${balance(r, radar)}</div>`}
          ${hasDiffs(r) ? html`<div class="dr-k dr-dfs"><h4>난이도별</h4>${diffs(r)}</div>` : nothing}</div>`;
  const base = html`<p class="dr-note" data-testid="diag-report-pop">백분위·전체 평균은 이 시험지의 채점이 끝난 학생 ${r.overall.population}명 기준(백분위는 0점을 빼고 셈)${r.recommend && !same(r.recommend) ? ` · 추천 학급: ${r.recommend}` : ""}${cmp}</p>`;
  const body = html`${a.grade_status !== "confirmed" ? html`<p class="dr-warn">채점 확정 전(${GRADE_KO[a.grade_status] ?? a.grade_status}) 점수입니다.</p>` : nothing}
    <div class=${`dr${big ? " dr-few" : ""}${snug ? " dr-snug" : ""}`}><div class="dr-grid">
      <div class="dr-side"><div class="dr-kpi">${ring(r, 164)}${classLine(a.class_name)}<div class="dr-big dr-pct"><span>전체 백분위</span> <b>${pctText(t.pct)}</b> <span>${r.overall.label}</span></div></div>
        <div class="dr-k"><h4>성취 단계</h4><ol class="dr-lad">${STEPS.map((n) => html`<li class=${n === t.level ? "dr-on" : ""}>${n}</li>`)}</ol></div>
        <div class="dr-k"><h4>총점 비교</h4>${totalCols(r, land ? 74 : bn ? 88 : 132)}</div>${base}</div>
      <div class="dr-main"><div class="dr-k dr-pic dr-ch-sec"><h4 class="dr-hl">영역별 점수 비교 ${legend(r)}</h4>${columns(r, 476, chart)}</div>
        ${tab1 ? tab : nothing}
        ${note(r, "overall", OVERALL_KO)}
        ${duo}</div></div>
      <div class="dr-rest">${tab1 ? nothing : tab}${says(r)}${note(r, "note", NOTE_KO)}${V.qtable ? questionTable(r, few && short) : nothing}</div></div>
    ${bn ? html`<img class="dr-bn" src=${bn.url} alt="" data-testid="diag-report-banner">` : nothing}`;
  return paperSheet({ ws: app.ws, org: wsName(app), title: `${a.paper_title} 성적표`, info }, body, { page: 1, pages: 1, cls: `dr-sheet flow${bn ? " has-bn" : ""}`, land });
}
