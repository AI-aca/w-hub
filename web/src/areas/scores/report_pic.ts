// 모의고사 성적표 그림(SVG): 한 줄 판정 글 · 성취도 그래프(환산 점수). 값은 모두 계산 파일(mock_calc)에서 받은 것을 그대로 쓴다.
//   그림은 원본 글자·표 대조(tests/e2e/mock_tokens.ts)에 들어가지 않는다. 색은 결과지 색 한 벌(print.css)만, 무늬 없음.
import { nothing, svg, type SVGTemplateResult, type TemplateResult } from "lit-html";
import { type AvgLine, type Calc, cutsPassed, isNum, type Num } from "../../shared/core/mock_calc";
import { round1 } from "../../shared/core/round1";

const wide = (s: string, fs = 11) => [...s].reduce((a, c) => a + (c > "~" ? fs : c === " " ? fs * 0.3 : fs * 0.58), 0);
const FRAME = "fill:var(--rp-max)";
/** 평균 갈래 색: 전체 평균 = 중간 녹색, 학년 평균 = 차례 색 */
const avgCol = (labels: string[], label: string) => label === "전체 평균" ? "var(--rp-all)" : `var(--rp-a${1 + (labels.filter((x) => x !== "전체 평균").indexOf(label) % 4)})`;

/** 한 줄 판정: 첫 평균과의 차이 · 넘은 합격 안전선 수(환산 총점과 수학 환산이 둘 다 넘어야 넘은 것 — 커트라인 표 안내 글과 같은 뜻). 넘었는지는 원래 값으로 견주고(cutsPassed), 한 자리로는 넘은 것처럼 보이는 곳은 '0.1점 미만 모자랍니다'로 알린다 */
export function verdict(k: Calc, i: number, AVS: AvgLine[]): string {
  const r = k.rows[i];
  if (!isNum(r.conv)) return "";
  const me = round1(r.conv), av = AVS.find((a) => isNum(a.A.ct)), { all, over, near } = cutsPassed(k, i);
  const d = av ? round1(me - round1(av.A.ct as number)) : 0;
  return [av ? (d === 0 ? `환산 총점이 ${av.label}과 같습니다` : `환산 총점이 ${av.label}보다 ${Math.abs(d).toFixed(1)}점 ${d > 0 ? "높습니다" : "낮습니다"}`) : "",
    all ? `합격 안전선 ${all}곳 가운데 ${over}곳을 ${near ? `넘었고 ${near}곳은 0.1점 미만 모자랍니다` : "넘었습니다"}` : ""].filter(Boolean).join("  ·  ");
}
/** 긴 판정 글은 칸(676) 안에 들게 글자를 줄인다(굵은 글자 몫 5%) */
export const verdictPic = (say: string): SVGTemplateResult | typeof nothing => say ? svg`<svg class="say" viewBox="0 0 676 16" width="100%" role="img" aria-label=${say}><text x="0" y="12.5" font-size=${Math.min(13, Math.floor((13 * 676) / (wide(say, 13) * 1.05) * 10) / 10)} font-weight="700" style="fill:var(--rp-head)">${say}</text></svg>` : nothing;

/** 성취도 그래프: 과목마다 그 과목 만점 높이의 틀 안에 개인 · 평균 막대(틀 꼭대기 = 만점, 점수가 없으면 막대 없이 '-') — 만점이 다른 세 칸을 같은 눈높이로 견준다 */
export function scorePic(d: { labels: string[]; sets: { label: string; data: Num[] }[] }): TemplateResult {
  const last = d.sets.length - 1, W = 706, H = 190, T = 40, B = 22, h = H - T - B, base = T + h, gap = 16, fw = (W - gap * (d.labels.length - 1)) / d.labels.length;
  const names = d.sets.slice(1, last).map((s) => s.label), order = [last, ...Array.from({ length: last - 1 }, (_, j) => j + 1)]; // 개인이 맨 앞, 평균은 표의 줄 차례
  const slot = Math.min(50, (fw - 20) / last), bw = slot - Math.min(10, slot * 0.2);
  const fill = (n: number) => (n === last ? "var(--rp-me)" : avgCol(names, d.sets[n].label));
  let lx = 0;
  return svg`<svg viewBox="0 0 ${W} ${H}" width="100%" height="100%" preserveAspectRatio="xMidYMid meet" role="img" aria-label="성취도 그래프">
    ${[...order, 0].map((n) => { const x = lx; lx += 32 + wide(d.sets[n].label); return svg`<rect x=${x} y="2" width="12" height="12" style=${n ? `fill:${fill(n)}` : "fill:var(--rp-max);stroke:var(--rp-ln2)"}></rect><text x=${x + 16} y="12" font-size="11" style="fill:var(--rp-ink)">${d.sets[n].label}</text>`; })}
    ${d.labels.map((lab, g) => {
      const x0 = (fw + gap) * g, mid = x0 + fw / 2, m = d.sets[0].data[g] ?? 0, left = mid - (slot * last) / 2;
      return svg`<rect x=${x0} y=${T} width=${fw} height=${h} rx="6" style=${FRAME}></rect><text x=${x0 + fw} y=${T - 6} text-anchor="end" font-size="10.5" style="fill:var(--rp-sub)">만점 ${m.toFixed(1)}</text>
        ${order.map((n, j) => {
          const v = d.sets[n].data[g], say = v == null ? "-" : v.toFixed(1), bh = v != null && m > 0 ? (h * Math.max(0, Math.min(v, m))) / m : 0, r = Math.min(4, bh), x = left + slot * j + (slot - bw) / 2, me = n === last, inside = bh > h - 18;
          return svg`${v == null ? nothing : svg`<path d=${`M${x},${base} v${-(bh - r)} q0,${-r} ${r},${-r} h${bw - 2 * r} q${r},0 ${r},${r} v${bh - r} z`} style=${`fill:${fill(n)}`}><title>${`${d.sets[n].label} ${say}`}</title></path>`}
            <text x=${x + bw / 2} y=${inside ? base - bh + 15 : base - bh - 5} text-anchor="middle" font-size=${me ? "14" : "11"} font-weight=${me ? "700" : "400"} style=${`fill:${me ? (inside ? "var(--rp-paper)" : "var(--rp-me)") : "var(--rp-ink)"}`}>${say}</text>`;
        })}<text x=${mid} y=${H - 6} text-anchor="middle" font-size="12.5" font-weight="700" style="fill:var(--rp-head)">${lab}</text>`;
    })}
  </svg>` as unknown as TemplateResult;
}
