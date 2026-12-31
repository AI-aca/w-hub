// 온라인 진단 › 성적표 종이 부품: 꽉 찬 색 막대 · 균형도 · 영역표 · 난이도 · 한 줄 평 · 문항별 정답표 · 코멘트.
//   무늬 없이 색과 명암으로 가른다(흑백 인쇄에서도): 개인 = 중간 남색 · 전체 평균 = 녹색 · 학급 평균 = 노랑(이 성적표만, 원장님 12-24) · 만점 = 가장 옅은 남색(색 한 벌 = print.css).
import { html, nothing, svg, type TemplateResult } from "lit-html";
import { SECTIONS } from "../../shared/core/diag_calc";
import { noPicText } from "../../shared/core/nopic";
import { pct0 } from "../../shared/core/round1";
import { pt, score } from "./common";
import { avgCols, clsLabel, commentOf, type Item, type Line, lines, pctText, type Rep, say, totalLine } from "./report_data";

/** 갈래 색(색 변수만). 학급 평균 = 노랑: 막대는 연하게 칠하고 테두리만 한 단계 진하게, 균형도의 선은 진한 쪽(가는 선도 보이게) */
const TONE = { me: "var(--p-me)", all: "var(--p-avg-all)", cls: "var(--p-yellow-3)", full: "var(--p-full)" } as const;
const LINE = { ...TONE, cls: "var(--p-yellow-2)" } as const;
/** 막대 한 개의 색(노랑만 테두리) */
const barTone = (k: Tone) => `fill:${TONE[k]}${k === "cls" ? `;stroke:${LINE.cls}` : ""}`;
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
          return svg`<rect x=${x + 1} y=${y} width=${bw - 2} height=${bh} rx=${Math.min(3, bh / 2)} style=${barTone(s.k)}><title>${l.ko} ${s.label} ${pt(v)}</title></rect>
            <text x=${x + bw / 2} y=${inside ? y + 14 : y - 4} text-anchor="middle" font-size="11" font-weight="700" style=${`fill:${inside && s.k === "me" ? "var(--p-on-main)" : INK}`}>${pt(v)}</text>`;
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
    <polygon points=${poly((l) => share(l.s, l.m))} fill-opacity="0.38" stroke-width="2.4" stroke-linejoin="round" style=${`fill:var(--p-navy-5);stroke:${TONE.me}`}></polygon>
    ${ser.slice(1).map((s) => svg`<polygon points=${poly((l) => share(val(l, s.k), l.m))} fill="none" stroke-width="2.4" stroke-linejoin="round" style=${`stroke:${LINE[s.k]}`}></polygon>`)}
    ${ls.map((l, k) => { const [x, y] = at(k, share(l.s, l.m)); return svg`<circle cx=${x} cy=${y} r="3.4" style=${`fill:${TONE.me}`}></circle>`; })}
    ${ls.map((l, k) => {
      const [x, y] = at(k, 100), dx = (x - c) / R, dy = (y - cy) / R, side = Math.abs(dx) > 0.3, tx = x + dx * 8;
      const ty = y + (side ? (dy < -0.3 ? -10 : dy > 0.3 ? 10 : -3) : dy < 0 ? -7 : 15); // 옆 글자는 이름 · % 두 줄(글꼴이 넓어도 그림 밖으로 안 나가게)
      return svg`<text x=${tx} y=${ty} text-anchor=${side ? (dx > 0 ? "start" : "end") : "middle"} font-size="11.5" font-weight="700" style=${`fill:${INK}`}>${l.ko} ${side ? svg`<tspan x=${tx} dy="14">${l.rate}%</tspan>` : `${l.rate}%`}</text>`;
    })}</svg>`;
}

/** 총점 비교: 영역별 그림과 같은 모양(만점 틀 하나 안에 개인 · 평균 세로 막대). 이름은 막대 아래에, 두 낱말이면 두 줄로 */
export function totalCols(r: Rep, h: number): TemplateResult {
  const l = totalLine(r), ser = series(r), W = 172, top = 4, bot = 28, H = h - top - bot, slot = (W - 8) / 3, x0 = (W - slot * ser.length - 8) / 2;
  return html`<svg class="dr-tb" viewBox="0 0 ${W} ${h}" width=${W} height=${h} role="img" aria-label="총점 비교">
    <rect x=${x0} y=${top} width=${slot * ser.length + 8} height=${H} rx="4" style=${`fill:${TONE.full};stroke:var(--p-line)`}></rect>
    ${ser.map((s, k) => {
      const v = val(l, s.k), bh = (H * share(v, l.m)) / 100, y = top + H - bh, cx = x0 + 4 + slot * (k + 0.5), inside = bh > H - 16, [a, ...b] = s.label.split(" ");
      return svg`<rect x=${cx - 17} y=${y} width="34" height=${bh} rx=${Math.min(3, bh / 2)} style=${barTone(s.k)}></rect>
        <text class="v" x=${cx} y=${inside ? y + 14 : y - 4} text-anchor="middle" font-size="11" font-weight="700" style=${`fill:${inside && s.k === "me" ? "var(--p-on-main)" : INK}`}>${pt(v)}</text>
        <text x=${cx} y=${h - 16} text-anchor="middle" font-size="10.5" style=${`fill:${INK}`}>${a}${b.length ? svg`<tspan x=${cx} dy="12">${b.join(" ")}</tspan>` : nothing}</text>`;
    })}<line x1=${x0} x2=${W - x0} y1=${top + H} y2=${top + H} style="stroke:var(--p-main)"></line></svg>`;
}
/** 둥근 총점 그림(정답률만큼 채움) */
export function ring(r: Rep, size: number): TemplateResult {
  const l = totalLine(r), R = size / 2 - 9, C = 2 * Math.PI * R, len = (C * share(l.s, l.m)) / 100;
  return html`<div class="dr-ring"><svg viewBox="0 0 ${size} ${size}" width=${size} height=${size} aria-hidden="true">
      <circle cx=${size / 2} cy=${size / 2} r=${R} fill="none" stroke-width="13" style="stroke:var(--p-gray-3)"></circle>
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
/** 영역별 평: 그 영역 코멘트(AI · 선생님)가 있으면 그 글, 없으면 정해진 문장(report_data.ts say). 시험지에 없는 영역은 선생님이 쓴 코멘트만 보인다(전에 AI 가 문항 없는 영역에 지어 둔 글은 인쇄하지 않음) */
export function says(r: Rep): TemplateResult {
  const ls = lines(r), more = SECTIONS.filter((k) => !ls.some((l) => l.key === k) && commentOf(r, "section", k)?.body && (commentOf(r, "section", k)?.source !== "ai" || r.sections.some((x) => x.key === k && x.s > 0)));
  const it = [...ls.map((l) => ({ ko: l.ko, body: commentOf(r, "section", l.key)?.body || say(l, clsLabel(r)) })),
    ...more.map((k) => ({ ko: r.sections.find((x) => x.key === k)?.ko ?? k, body: commentOf(r, "section", k)!.body }))].filter((x) => x.body);
  return it.length ? html`<div class="dr-says"><h4>영역별 평</h4>${it.map((x) => html`<div class="dr-say"><b>${x.ko}</b><p>${noPicText(x.body)}</p></div>`)}</div>` : html``;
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
/** 문항별 정답표: 두 영역씩 나란히, 한 줄에 5 ~ 10칸(가장 문항이 많은 영역이 고르게 나뉘는 칸 수 — 빈칸을 줄임). wide = 영역이 적고 글이 짧은 종이: 영역마다 한 줄 전체를 쓴다 */
export function questionTable(r: Rep, wide = false): TemplateResult {
  if (!r.items.length) return html``; // 영역별 점수만 넣은 기록 — 까닭은 종이 아래 고르기 옆에(학부모께 드리는 종이에는 안 적음)
  const most = Math.max(...r.sections.map((s) => r.items.filter((q) => q.section === s.key).length)), cols = Math.max(5, Math.ceil(most / Math.ceil(most / 10)));
  const head = html`<h4>문항별 정답표 <small>O 맞음 · △ 부분 점수 · X 틀림</small></h4>`;
  return html`<div class="dr-qs">${head}<div class=${`dr-q2${wide ? " dr-wide" : ""}`}>${r.sections.filter((s) => r.items.some((q) => q.section === s.key)).map((s) => {
    const qs = r.items.filter((q) => q.section === s.key), rows: Item[][] = [];
    for (let i = 0; i < qs.length; i += cols) rows.push(qs.slice(i, i + cols));
    return html`<div class="dr-qt"><b>${s.ko}</b>${rows.map((g) => html`<div class="tbox"><table class="t dr-qg"><tbody>
      <tr class="dr-qn">${g.map((q) => html`<th>${q.no}</th>`)}${Array.from({ length: cols - g.length }, () => html`<th></th>`)}</tr>
      <tr>${g.map((q) => html`<td class="dr-qd">${q.difficulty || "-"}</td>`)}${Array.from({ length: cols - g.length }, () => html`<td></td>`)}</tr>
      <tr>${g.map((q) => html`<td class=${`dr-qm m-${mark(q) === "O" ? "o" : mark(q) === "X" ? "x" : "p"}`}>${mark(q)}</td>`)}${Array.from({ length: cols - g.length }, () => html`<td></td>`)}</tr>
    </tbody></table></div>`)}</div>`;
  })}</div></div>`;
}

/** 학습 TIP · 선생님 한마디 상자(쓴 것만) */
export function note(r: Rep, kind: "overall" | "note", title: string): TemplateResult | typeof nothing {
  const body = noPicText(commentOf(r, kind)?.body ?? "");
  return body ? html`<div class=${`dr-c${kind === "overall" ? " dr-ov" : ""}`}><h4>${title}</h4><p>${body}</p></div>` : nothing;
}
