// 온라인 진단 › 성적표 종이 부품(시안 셋이 같이 씀): 꽉 찬 색 막대 · 균형도 · 영역표 · 난이도 · 한 줄 평 · 문항별 정답표 · 코멘트.
//   무늬 없이 색과 명암으로 가른다(흑백 인쇄에서도): 개인 = 남색(가장 진함) · 학급 평균 = 중간 파랑 · 전체 평균 = 금색(밝음) · 만점 = 아주 옅은 바탕.
import { html, nothing, svg, type TemplateResult } from "lit-html";
import { SECTIONS } from "../../shared/core/diag_calc";
import { pct0 } from "../../shared/core/round1";
import { pt, score } from "./common";
import { avgCols, clsLabel, commentOf, type Item, type Line, lines, pctText, type Rep, say, totalLine } from "./report_data";

/** 갈래 색(색 변수만) */
const TONE = { me: "var(--p-main)", all: "var(--p-gold)", cls: "var(--chart-3)", full: "var(--p-th-bg)" } as const;
type Tone = keyof typeof TONE;
const INK = "var(--p-ink)";
/** 보이는 갈래: 개인 · (전체 평균) · (학급 평균) */
const series = (r: Rep): { k: "me" | "all" | "cls"; label: string }[] => {
  const c = avgCols(r);
  return [{ k: "me", label: "개인" }, ...(c.all ? [{ k: "all" as const, label: "전체 평균" }] : []), ...(c.cls ? [{ k: "cls" as const, label: clsLabel(r) }] : [])];
};
const val = (l: Line, k: "me" | "all" | "cls") => (k === "me" ? l.s : l[k]);
const share = (v: number | null | undefined, m: number) => (v == null || !m ? 0 : Math.max(0, Math.min(100, (100 * v) / m)));

export function legend(r: Rep, full = true): TemplateResult {
  const it: { k: Tone; label: string }[] = [...series(r), ...(full ? [{ k: "full" as const, label: "만점" }] : [])];
  return html`<div class="dr-lg">${it.map((x) => html`<span><i class=${`t-${x.k}`}></i>${x.label}</span>`)}</div>`;
}

/** 세로 막대: 영역마다 옅은 만점 칸 위에 개인 · 평균. 높이는 그 영역 만점에 대한 비율(만점이 다른 영역도 견줄 수 있게), 숫자는 점수 그대로 */
export function columns(r: Rep, w: number, h: number): TemplateResult {
  const ls = lines(r), ser = series(r), top = 18, bot = 22, H = h - top - bot, band = w / Math.max(1, ls.length);
  const bw = Math.min(ls.length < 3 ? 48 : 38, (band * 0.72) / ser.length), box = bw * ser.length + 12;
  return html`<svg class="dx-chart" viewBox="0 0 ${w} ${h}" width=${w} height=${h} role="img" aria-label="영역별 점수 비교">
    ${ls.map((l, i) => {
      const cx = band * i + band / 2, x0 = cx - box / 2;
      return svg`<rect x=${x0} y=${top} width=${box} height=${H} rx="4" style=${`fill:${TONE.full};stroke:var(--p-line)`}></rect>
        <text x=${cx} y=${top - 6} text-anchor="middle" font-size="10.5" style="fill:var(--p-mute)">만점 ${pt(l.m)}</text>
        ${ser.map((s, k) => {
          const v = val(l, s.k), bh = (H * share(v, l.m)) / 100, x = x0 + 6 + bw * k, y = top + H - bh;
          if (v == null) return nothing;
          const inside = bh > H - 16; // 만점에 가까우면 숫자를 막대 안에(만점 글과 겹치지 않게)
          return svg`<rect x=${x + 1} y=${y} width=${bw - 2} height=${bh} rx=${Math.min(3, bh / 2)} style=${`fill:${TONE[s.k]}`}><title>${l.ko} ${s.label} ${pt(v)}</title></rect>
            <text x=${x + bw / 2} y=${inside ? y + 14 : y - 4} text-anchor="middle" font-size="11" font-weight="700" style=${`fill:${inside && s.k !== "all" ? "var(--p-on-main)" : INK}`}>${pt(v)}</text>`;
        })}
        <line x1=${x0} x2=${x0 + box} y1=${top + H} y2=${top + H} style="stroke:var(--p-main)"></line>
        <text x=${cx} y=${h - 5} text-anchor="middle" font-size="12" font-weight="700" style=${`fill:${INK}`}>${l.ko}</text>`;
    })}</svg>`;
}

/** 균형도(정답률 %): 개인 = 옅게 칠한 남색 면, 평균 = 선. 영역이 셋 이상일 때만 부른다 */
export function balance(r: Rep, size: number): TemplateResult {
  const ls = lines(r), n = ls.length, W = size + 60, c = W / 2, cy = size / 2 + 4, R = size / 2 - 26;
  const at = (k: number, v: number): [number, number] => { const a = -Math.PI / 2 + (2 * Math.PI * k) / n; return [c + (R * v * Math.cos(a)) / 100, cy + (R * v * Math.sin(a)) / 100]; };
  const poly = (f: (l: Line) => number) => ls.map((l, k) => at(k, f(l)).join(",")).join(" ");
  const ser = series(r);
  return html`<svg class="dx-radar" viewBox="0 0 ${W} ${size}" width=${W} height=${size} role="img" aria-label="영역별 균형도">
    <polygon points=${poly(() => 100)} style="fill:var(--p-sum-bg);stroke:var(--p-line)"></polygon>
    ${[25, 50, 75].map((v) => svg`<polygon points=${poly(() => v)} fill="none" style="stroke:var(--p-line2)"></polygon>`)}
    ${ls.map((_, k) => { const [x, y] = at(k, 100); return svg`<line x1=${c} y1=${cy} x2=${x} y2=${y} style="stroke:var(--p-line2)"></line>`; })}
    <polygon points=${poly((l) => share(l.s, l.m))} fill-opacity="0.16" stroke-width="2.4" stroke-linejoin="round" style=${`fill:${TONE.me};stroke:${TONE.me}`}></polygon>
    ${ser.slice(1).map((s) => svg`<polygon points=${poly((l) => share(val(l, s.k), l.m))} fill="none" stroke-width="2.4" stroke-linejoin="round" style=${`stroke:${TONE[s.k]}`}></polygon>`)}
    ${ls.map((l, k) => { const [x, y] = at(k, share(l.s, l.m)); return svg`<circle cx=${x} cy=${y} r="3.4" style=${`fill:${TONE.me}`}></circle>`; })}
    ${ls.map((l, k) => {
      const [x, y] = at(k, 100), dx = (x - c) / R, dy = (y - cy) / R;
      return svg`<text x=${x + dx * 8} y=${y + (dy < -0.3 ? -7 : dy > 0.3 ? 15 : 4)} text-anchor=${dx > 0.3 ? "start" : dx < -0.3 ? "end" : "middle"} font-size="11.5" font-weight="700" style=${`fill:${INK}`}>${l.ko} ${l.rate}%</text>`;
    })}</svg>`;
}

/** 가로 겹침 막대 하나: 옅은 만점 칸 · 남색 개인 막대 · 평균 표시(전체 = 금색 위쪽, 학급 = 파랑 아래쪽 — 값이 같아도 둘 다 보이게) */
export function track(l: Line): TemplateResult {
  const mark = (v: number | null | undefined, k: "all" | "cls") => (v == null ? nothing : html`<b class=${`t-${k}`} style=${`left:${share(v, l.m)}%`}></b>`);
  return html`<div class=${l.all != null && l.cls != null ? "dr-tr" : "dr-tr dr-one"}><i class="t-me" style=${`width:${share(l.s, l.m)}%`}></i>${mark(l.all, "all")}${mark(l.cls, "cls")}</div>`;
}
/** 개인 · 평균을 한 줄씩(총점 비교) */
export function totalBars(r: Rep): TemplateResult {
  const l = totalLine(r);
  return html`<div class="dr-tb" role="img" aria-label="총점 비교">${series(r).map((s) => html`<span>${s.label}</span><div class="dr-tr"><i class=${`t-${s.k}`} style=${`width:${share(val(l, s.k), l.m)}%`}></i></div><b>${pt(val(l, s.k))}</b>`)}</div>`;
}
/** 둥근 총점 그림(정답률만큼 채움) */
export function ring(r: Rep, size: number): TemplateResult {
  const l = totalLine(r), R = size / 2 - 9, C = 2 * Math.PI * R, len = (C * share(l.s, l.m)) / 100;
  return html`<div class="dr-ring"><svg viewBox="0 0 ${size} ${size}" width=${size} height=${size} aria-hidden="true">
      <circle cx=${size / 2} cy=${size / 2} r=${R} fill="none" stroke-width="13" style="stroke:var(--p-line2)"></circle>
      <circle cx=${size / 2} cy=${size / 2} r=${R} fill="none" stroke-width="13" style=${`stroke:${TONE.me}`} stroke-dasharray=${`${len} ${C - len}`} transform=${`rotate(-90 ${size / 2} ${size / 2})`}></circle></svg>
    <div><span>총점</span> <b>${pt(l.s)}</b> <span>/ ${pt(l.m)}</span></div></div>`;
}

const cells = (l: Line, bold = false) => html`<td class="l">${bold ? html`<b>${l.ko}</b>` : l.ko}</td><td>${bold ? html`<b>${score(l.s, l.m)}</b>` : score(l.s, l.m)}</td><td>${l.rate == null ? "-" : `${l.rate}%`}</td>
  <td>${pctText(l.pct)}</td><td>${l.level}</td>${l.all !== undefined ? html`<td>${pt(l.all)}</td>` : nothing}${l.cls !== undefined ? html`<td>${pt(l.cls)}</td>` : nothing}`;
const headRow = (r: Rep) => { const c = avgCols(r); return html`<thead><tr><th class="l">영역</th><th>점수</th><th>정답률</th><th>백분위</th><th>단계</th>${c.all ? html`<th>전체 평균</th>` : nothing}${c.cls ? html`<th>${clsLabel(r)}</th>` : nothing}</tr></thead>`; };
/** 영역표(시험지에 있는 영역만 + 합계) */
export function sectionTable(r: Rep): TemplateResult {
  return html`<div class="dr-ch-tab"><div class="tbox"><table class="t">${headRow(r)}<tbody>${lines(r).map((l) => html`<tr>${cells(l)}</tr>`)}<tr class="dr-sum">${cells(totalLine(r), true)}</tr></tbody></table></div></div>`;
}
/** 영역표 + 겹침 막대 + 한 줄 평을 한 표로(시안 나) */
export function barTable(r: Rep): TemplateResult {
  const c = avgCols(r), span = 5 + Number(c.all) + Number(c.cls);
  return html`<div class="dr-ch-tab dr-bt"><div class="tbox"><table class="t">${headRow(r)}
    ${[...lines(r), totalLine(r)].map((l) => html`<tbody class=${l.key === "total" ? "dr-sum" : ""}><tr>${cells(l, true)}</tr>
      <tr class="dr-br"><td colspan=${span}>${track(l)}${l.key === "total" ? nothing : html`<p>${say(l, clsLabel(r))}</p>`}</td></tr></tbody>`)}</table></div></div>`;
}
/** 영역별 한 줄 평 */
export function says(r: Rep): TemplateResult {
  return html`<div class="dr-says">${lines(r).map((l) => html`<b>${l.ko}</b><p>${say(l, clsLabel(r))}</p>`)}</div>`;
}
/** 난이도별(문항이 있는 난이도만): 이름 · 막대 · 점수 */
export function diffs(r: Rep): TemplateResult {
  return html`<div class="dr-df">${r.difficulties.filter((d) => d.m > 0).map((d) => html`<div><span>${d.key}</span><div class="dr-tr"><i class="t-me" style=${`width:${share(d.s, d.m)}%`}></i></div>
    <b>${pt(d.s)} / ${pt(d.m)}</b><small>${pct0(d.s, d.m)}%</small></div>`)}</div>`;
}
export const hasDiffs = (r: Rep) => r.difficulties.some((d) => d.m > 0);

/** 원본 mark()(script.js 9324) 차례 그대로: 정답 표시 O → 부분 점수 △ → 오답 표시 X → 만점 O → 0점 X → 그 밖 △.
 *  일부러 다름: 점수가 아직 없는 문항(AI 채점 실패·채점 전)은 '-'. 원본은 빈 점수를 0 으로 읽어 X 로 보였다 — W-HUB 에는 '아직 채점 안 함'이 따로 있어 틀림과 가른다 */
const mark = (q: Item): string => {
  if (q.score == null) return "-";
  if (q.correct === true) return "O";
  if (q.score > 0 && q.max > 0 && q.score < q.max) return "△";
  if (q.correct === false) return "X";
  if (q.max > 0 && q.score === q.max) return "O";
  if (q.max > 0 && q.score === 0) return "X";
  return "△";
};
/** 문항별 정답표: 영역마다 10칸씩 */
export function questionTable(r: Rep): TemplateResult {
  if (!r.items.length) return html`<div><h4>문항별 정답표</h4><p class="dr-note">영역별 점수만 넣은 기록이라 문항별 정답표가 없습니다.</p></div>`;
  // 제목은 첫 영역 묶음 안에(쪽 끝에 제목만 남지 않게 — .dr-qt 는 쪽에서 갈리지 않음)
  const head = html`<h4>문항별 정답표 <small>O 맞음 · △ 부분 점수 · X 틀림</small></h4>`;
  return html`<div>${r.sections.filter((s) => r.items.some((q) => q.section === s.key)).map((s, si) => {
    const qs = r.items.filter((q) => q.section === s.key), rows: Item[][] = [];
    for (let i = 0; i < qs.length; i += 10) rows.push(qs.slice(i, i + 10));
    return html`<div class="dr-qt">${si ? nothing : head}<b>${s.ko}</b>${rows.map((g) => html`<div class="tbox"><table class="t dr-qg"><tbody>
      <tr class="dr-qn">${g.map((q) => html`<th>${q.no}</th>`)}${Array.from({ length: 10 - g.length }, () => html`<th></th>`)}</tr>
      <tr>${g.map((q) => html`<td class="dr-qd">${q.difficulty || "-"}</td>`)}${Array.from({ length: 10 - g.length }, () => html`<td></td>`)}</tr>
      <tr>${g.map((q) => html`<td class=${`dr-qm m-${mark(q) === "O" ? "o" : mark(q) === "X" ? "x" : "p"}`}>${mark(q)}</td>`)}${Array.from({ length: 10 - g.length }, () => html`<td></td>`)}</tr>
    </tbody></table></div>`)}</div>`;
  })}</div>`;
}

/** 선생님 코멘트(쓴 칸만). 하나도 없으면 아무것도 그리지 않는다 */
export function comments(r: Rep): TemplateResult | typeof nothing {
  const it = [{ name: "종합", body: commentOf(r, "overall")?.body },
    ...SECTIONS.map((k) => ({ name: r.sections.find((x) => x.key === k)?.ko ?? k, body: commentOf(r, "section", k)?.body })),
    { name: "기타사항", body: commentOf(r, "note")?.body }].filter((x) => x.body);
  return it.length ? html`<div class="dr-cs"><h4>선생님 코멘트</h4>${it.map((x) => html`<div class="dr-c"><b>${x.name}</b><p>${x.body}</p></div>`)}</div>` : nothing;
}
