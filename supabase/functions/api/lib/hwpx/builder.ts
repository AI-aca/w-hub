// 문항 자료로 HWPX 본문 문단을 쌓는다 — 기출분석 도구 hwpx_writer.py 의 _Builder 를 그대로 옮긴 것.
// 원본과 일부러 다른 곳: 기관 이름(brand·brand_mark 로 받음), 공통 지문(passage·pre)·밑줄(<u>)·인쇄된 선지 기호(labels)·그림 선지 기호(label) 추가, 그림 바이트를 base64 로도 받음.
//   원본도 시험지 뜻을 바꾸던 곳(원장님 지시문 2·5단계 '행·열 보존 · 선택지 기호 한 번'에 맞춤 — tests/server/hwpx_ref_test.ts 가 원본 결과와 함께 적어 둠):
//   빈 선지는 빼되 뒤 선지 기호를 당기지 않는다(원본은 ③ 이 비면 ④ 가 ③ 으로) · 표의 빈 줄을 지우지 않는다 ·
//   표 줄을 표 위 주석으로 빼는 것은 첫·끝 줄이 '(단위: …)'·'자료:'·'출처:' 로 시작하는 칸 하나뿐일 때만(원본은 '자료 A' 처럼 그 낱말이 든 칸 하나면 어디서나 뺌) ·
//   왼쪽 위 머리칸 대각선은 table_diag 일 때만.
import { cellLines, nid, para, richRuns, setWhere, t, textWidth } from "./runs.ts";
import { colCtrl, frameCtrls, grid, numLabel, picture, pointsRuns, secPr, table } from "./shapes.ts";
import {
  BF_HAIR, BF_HEADLINE, BF_INFO, BF_SCORE, BF_SOLID, BF_TOPLINE, COL_GAP, CP_BOLD, CP_BOXT, CP_BRAND, CP_BRANDB, CP_HTITLE, CP_KIND,
  CP_LABEL, CP_NORMAL, CP_PTB, CP_QNUM, CP_STRIP, CP_STRIPB, CP_TAG, HEADER_FOOTER, MARGIN_BOTTOM, MARGIN_TOP, PAGE_H, PP_CENTER,
  PP_CHOICE, PP_KIND, PP_NORMAL, PP_RIGHT, PP_SLOT, PP_STEM, PP_TIGHT, PP_TIGHT_R, TEXT_W, PP_BOX,
} from "./style.ts";
import { cleanNo } from "./tidy.ts";
import type { HwpxBlock, HwpxDoc, HwpxQuestion } from "./types.ts";

const CIRCLED = "①②③④⑤⑥⑦⑧⑨⑩";
/** 파이썬 dict.get(키, 기본) 과 같게: 키가 없을 때만 기본값 */
const opt = <T>(v: T | undefined, def: T): T => (v === undefined ? def : v);
const sum = (a: number[]) => a.reduce((s, x) => s + x, 0);
const int = Math.trunc;
/** 숫자 옵션: 비었거나 숫자가 아니면 기본값(원본은 예외로 멈췄고, 그냥 Number 만 쓰면 NaN 으로 조용히 틀어진다 — 검수 Rv264 낮음) */
const numOpt = (v: unknown, dflt: number): number => { const n = int(Number(v || dflt)); return Number.isFinite(n) ? n : dflt; };

export interface Bin { id: string; path: string; data: Uint8Array; ext: string }

function toBytes(v: Uint8Array | string): Uint8Array {
  if (typeof v !== "string") return v;
  const bin = atob(v.replace(/^data:[^,]*,/, ""));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export class Builder {
  cols: number;
  colW: number;
  paras: string[] = [];
  bins: Bin[] = [];
  constructor(private doc: HwpxDoc) {
    this.cols = numOpt(doc.columns, 2) >= 2 ? 2 : 1;
    this.colW = this.cols === 2 ? Math.floor((TEXT_W - COL_GAP) / 2) : TEXT_W;
  }

  addBin(data: Uint8Array, ext = "png"): string {
    const id = `image${this.bins.length + 1}`;
    this.bins.push({ id, path: `BinData/${id}.${ext}`, data, ext });
    return id;
  }

  p(runs: string[], pp = PP_NORMAL): void { this.paras.push(para(runs, pp, this.colW)); }

  /** 선택지: 칸을 맞춘 줄 (5 · 4 · 3 · 2 · 1 칸) */
  choices(raw: unknown[], labels0: unknown[] = []): void {
    // 빈 선지도 기호와 함께 빈 채로 둔다(검수 Hx7Q 꼭 4 — 빠진 줄을 한글 파일에서 볼 수 있게). 모두 비면 넣지 않음
    const keep = raw.map((x, i) => [x == null ? "" : x, labels0[i], i] as const);
    if (!keep.some(([x]) => String(x).trim() !== "")) return;
    // 인쇄된 기호가 항목마다 있으면 그것을, 아니면 ①… (빈 선지가 있어도 뒤 기호를 당기지 않음).
    // 항목 글 앞에 기호가 또 적혀 있으면 한 번만 — 선지 전체를 함께 보고 정한다(검수 Hx7Q N1): 빈 것을 뺀 모든 항목이 제 차례의 기호로 시작할 때만 떼고,
    //   하나라도 어긋나면 하나도 떼지 않는다(기호가 두 번 보이는 것이 값이 잘리는 것보다 낫다 — '1.5' · '1 cm' · 'A man').
    //   제 차례의 기호: 인쇄된 기호(labels)가 있으면 그것, 없으면 ①… · (1) · 1) · 1. 중 하나. 동그라미 기호(①·㉠)는 바로 뒤에 글이 붙어도 되고,
    //   그 밖의 기호는 뒤에 '.' 또는 ')' 와 띄어쓰기가 와야 한다(기호가 이미 '1)'·'A.' 꼴이면 띄어쓰기만)
    const own = labels0.length === raw.length && keep.every(([, l]) => String(l ?? "").trim() !== "");
    const marks = keep.map(([, l, i]) => (own ? String(l).trim() : i < CIRCLED.length ? CIRCLED[i] : `(${i + 1})`));
    const cut = (x: unknown, m: string): string | null => {
      const s = String(x).trimStart();
      if (!s.startsWith(m)) return null;
      const rest = s.slice(m.length);
      if (/^[\u2460-\u24ff\u3200-\u32ff]$/u.test(m)) return rest.trimStart();
      if (/[.)]$/.test(m)) return rest === "" || /^\s/.test(rest) ? rest.trimStart() : null;
      const g = rest.match(/^[.)](\s+|$)/);
      return g ? rest.slice(g[0].length) : null;
    };
    const tryAll = (cands: (k: number) => string[]): string[] | null => {
      const out: string[] = [];
      for (const [k, [x]] of keep.entries()) {
        if (String(x).trim() === "") { out.push(""); continue; }
        const c = cands(keep[k][2]).map((m) => cut(x, m)).find((v) => v !== null);
        if (c == null) return null;
        out.push(c);
      }
      return out;
    };
    const items = (own ? tryAll((i) => [marks[keep.findIndex((e) => e[2] === i)]]) : tryAll((i) => [CIRCLED[i] ?? "", `(${i + 1})`, `${i + 1})`, `${i + 1}.`].filter(Boolean)))
      ?? keep.map(([x]) => String(x).trim() === "" ? "" : String(x));
    const avail = this.colW - 200;
    const ws = items.map((x) => textWidth(x) + 1500);
    const n = items.length;
    let k = 1;
    for (const cand of [5, 4, 3, 2]) {
      if (cand <= n && Math.max(...ws) * cand <= avail * 0.97) { k = cand; break; }
    }
    if (n === 5 && k === 4) k = 3;
    if (n === 4 && k === 3) k = 2;
    const rows = Math.ceil(n / k);
    const cw = Math.floor(avail / k);
    const cells: string[][] = [];
    for (let r = 0; r < rows; r++) {
      const row: string[] = [];
      for (let c = 0; c < k; c++) {
        const i = r * k + c;
        row.push(i < n ? para([t(marks[i] + " ", CP_NORMAL), ...richRuns(items[i])], PP_CHOICE, cw) : para([], PP_TIGHT, cw));
      }
      cells.push(row);
    }
    this.p([grid(cells, new Array(k).fill(cw), { margin: [0, 150, 90, 90], heights: new Array(rows).fill(1300) })], PP_TIGHT);
  }

  /** <보기> 같은 테두리 상자. title 이 비면 제목 줄 없이(공통 지문에도 쓴다) */
  box(title: unknown, lines: unknown[]): void {
    const w = this.colW - 300;
    const paras: [string, string][] = [];
    // 괄호만 떼고 띄어쓰기는 남긴다(검수 Hx7Q 나중 6: '[실험 과정]' → '실험 과정'). 띄어쓰기 없는 세 글자 이하는 「보 기」처럼 띄움
    const t0 = String(title || "").replace(/[<>〈〉《》[\]]/g, "").replace(/\s+/g, " ").trim();
    if (t0) paras.push(["title", [...t0].length <= 3 && !t0.includes(" ") ? [...t0].join(" ") : t0]);
    for (const ln of lines || []) paras.push(["line", String(ln ?? "")]);
    let inner = "";
    for (const [kind, x] of paras) inner += kind === "title" ? para([t(x, CP_BOXT)], PP_CENTER, w) : para(richRuns(x), PP_BOX, w);
    const cell = `<hp:tc name="" header="0" hasMargin="0" protect="0" editable="0" dirty="0" borderFillIDRef="${BF_SOLID}">` +
      '<hp:subList id="" textDirection="HORIZONTAL" lineWrap="BREAK" vertAlign="TOP" linkListIDRef="0" ' +
      'linkListNextIDRef="0" textWidth="0" textHeight="0" hasTextRef="0" hasNumRef="0">' +
      `${inner || para([], PP_BOX, w)}</hp:subList><hp:cellAddr colAddr="0" rowAddr="0"/>` +
      `<hp:cellSpan colSpan="1" rowSpan="1"/><hp:cellSz width="${w}" height="1000"/>` +
      '<hp:cellMargin left="850" right="850" top="400" bottom="400"/></hp:tc>';
    const tbl = `<hp:run charPrIDRef="${CP_NORMAL}"><hp:tbl id="${nid()}" zOrder="1" numberingType="TABLE" ` +
      'textWrap="TOP_AND_BOTTOM" textFlow="BOTH_SIDES" lock="0" dropcapstyle="None" pageBreak="CELL" ' +
      `repeatHeader="0" rowCnt="1" colCnt="1" cellSpacing="0" borderFillIDRef="${BF_SOLID}" noAdjust="0">` +
      `<hp:sz width="${w}" widthRelTo="ABSOLUTE" height="${1600 * Math.max(1, paras.length)}" heightRelTo="ABSOLUTE" protect="0"/>` +
      '<hp:pos treatAsChar="1" affectLSpacing="0" flowWithText="1" allowOverlap="0" holdAnchorAndSO="0" ' +
      'vertRelTo="PARA" horzRelTo="COLUMN" vertAlign="TOP" horzAlign="LEFT" vertOffset="0" horzOffset="0"/>' +
      '<hp:outMargin left="0" right="0" top="200" bottom="200"/>' +
      '<hp:inMargin left="850" right="850" top="400" bottom="400"/>' +
      `<hp:tr>${cell}</hp:tr></hp:tbl><hp:t/></hp:run>`;
    this.p([tbl], PP_TIGHT);
  }

  table(raw: unknown[]): void {
    const rows = (raw || []).filter((r): r is unknown[] => Array.isArray(r) && r.length > 0).map((r) => r.map((x) => String(x ?? "")));
    // (단위: …) 같은 주석이 표의 첫·끝 줄을 차지하면 표 위 오른쪽 글로 뺀다. 빈 줄은 지우지 않는다(행·열 보존) — 표 전체가 비었을 때만 그리지 않음
    const isNote = (r: string[]) => { const f = r.filter((x) => x.trim()); return f.length === 1 && r.length > 1 && /^\s*\(?\s*(단위|자료|출처)\s*[:：)]/.test(f[0]); };
    const notes: string[] = [];
    while (rows.length > 1 && isNote(rows[0])) notes.push(rows.shift()!.find((x) => x.trim())!);
    while (rows.length > 1 && isNote(rows[rows.length - 1])) notes.push(rows.pop()!.find((x) => x.trim())!);
    for (const n of notes) this.p(richRuns(n), PP_RIGHT);
    if (!rows.some((r) => r.some((x) => x.trim()))) return;
    const ccnt = Math.max(...rows.map((r) => r.length));
    const avail = this.colW - 600;
    // 칸마다 가장 긴 줄이 꺾이지 않는 폭(글 폭 + 칸 여백)
    const nat: number[] = [];
    for (let c = 0; c < ccnt; c++) {
      let m = 0;
      for (const r of rows) if (c < r.length) for (const ln of cellLines(r[c])) m = Math.max(m, textWidth(ln));
      nat.push(Math.max(1400, m + 1300));
    }
    let widths: number[];
    if (sum(nat) <= avail) {
      const extra = Math.floor((avail - sum(nat)) / ccnt);
      widths = nat.map((x) => x + extra);
    } else {
      // 넘치면 넓은 칸부터 줄인다(좁은 칸 숫자가 꺾이지 않게)
      let cap = Math.max(...nat);
      while (sum(nat.map((x) => Math.min(x, cap))) > avail && cap > 1400) cap -= 100;
      widths = nat.map((x) => Math.min(x, cap));
      if (sum(widths) > avail) {
        const k = avail / sum(widths);
        widths = widths.map((x) => int(x * k));
      }
    }
    const cells = rows.map((r) => Array.from({ length: ccnt }, (_x, c) => [c < r.length ? r[c] : ""]));
    this.p([table(cells, widths, true, null, "CENTER", rows.length > 1, opt(this.doc.table_diag, false))], PP_CENTER);
  }

  figure(blk: HwpxBlock): void {
    if (!blk.png || (typeof blk.png !== "string" && !blk.png.length)) return;
    const data = toBytes(blk.png);
    const pxW = int(Number(blk.w || 300)), pxH = int(Number(blk.h || 200));
    const dpi = Number(blk.dpi || 200);
    let w = int(pxW / dpi * 7200), h = int(pxH / dpi * 7200);
    const maxw = this.colW - 400;
    if (w > maxw) { h = int(h * maxw / w); w = maxw; }
    const bid = this.addBin(data, "png");
    this.p([picture(bid, w, h, blk.name || `${bid}.png`, [pxW, pxH])], PP_CENTER);
  }

  /** 공통 지문(원본에 없던 것): 안내 글 한 줄 + 제목 없는 상자 */
  passage(ps: NonNullable<HwpxQuestion["passage"]>): void {
    if (ps.head) this.p(richRuns(ps.head), PP_STEM);
    const lines = ps.lines || (ps.text ? String(ps.text).split("\n") : []);
    if (lines.length) this.box("", lines);
  }

  /** 문항: [파란 큰 번호 · 단원 · 난이도 ………… 4점] 다음 줄부터 발문 */
  question(q: HwpxQuestion, gap = true): void {
    const num = cleanNo(q.number); // '7.' → '7' (tidy.ts)
    setWhere(num); // 바꾸지 못한 수식을 이 문항 번호로 알림(runs.ts withIssues)
    if (q.passage) this.passage(q.passage);
    for (const blk of q.pre || []) this.block(blk);
    const tag = opt(this.doc.show_tags, true) ? String(q.tag || "").trim() : "";
    const left = num ? [t(numLabel(num), CP_QNUM)] : [];
    if (tag) left.push(t("   ", CP_TAG), t(tag, CP_TAG));
    const right = pointsRuns(q.points);
    const lw = int(this.colW * 0.78), rw = this.colW - lw;
    this.p([grid([[para(left, PP_TIGHT, lw, false, 1450), para(right, PP_TIGHT_R, rw)]], [lw, rw],
      { margin: [0, 0, 0, 120], heights: [1600], valign: "BOTTOM" })], PP_TIGHT);
    for (const blk of q.blocks || []) this.block(blk);
    if (opt(this.doc.work, false)) {
      // 풀이 칸 — 가는 윗줄과 「풀 이」 (기본은 넣지 않음)
      this.p([grid([[para([t("풀 이", CP_LABEL)], PP_TIGHT, this.colW)]], [this.colW],
        { cellBf: () => BF_TOPLINE, margin: [0, 0, 120, 0], heights: [900] })], PP_TIGHT);
    }
    if (gap) {
      const g = numOpt(this.doc.gap_lines, 0);
      for (let i = 0; i < Math.max(1, g + 1); i++) this.p([]);
    }
    setWhere("");
  }

  /** 블록 하나: 글 · 보기 상자 · 표 · 그림(그림 선지 기호가 있으면 앞 줄에) · 선지 */
  block(blk: HwpxBlock): void {
    const ty = blk.type;
    if (ty === "text") this.p(richRuns(blk.text || ""), PP_STEM);
    else if (ty === "box") this.box(blk.title || "", blk.lines || []);
    else if (ty === "table") this.table(blk.rows || []);
    else if (ty === "figure") { if (String(blk.label || "").trim()) this.p(richRuns(String(blk.label).trim()), PP_STEM); this.figure(blk); }
    else if (ty === "choices") this.choices(blk.items || [], blk.labels || []);
  }

  answers(raw: HwpxDoc["answers"]): void {
    const answers = (raw || []).filter((a) => String(a.answer || "").trim());
    if (!answers.length) return;
    this.p([]);
    this.p([t("정답", CP_BOLD)], PP_NORMAL);
    const per = 5;
    const rows: string[][][] = [];
    for (let i = 0; i < answers.length; i += per) {
      const chunk = answers.slice(i, i + per);
      // 번호가 없으면 답만(원본은 파이썬 표기 'None. ③' 이 찍혔다 — 검수 Rv264 낮음). '7.' 도 '7. ③'(cleanNo — '7.. ③' 막기)
      rows.push([...chunk.map((a) => [cleanNo(a.number) ? `${cleanNo(a.number)}. ${a.answer}` : String(a.answer)]),...new Array(per - chunk.length).fill([""])]);
    }
    const w = Math.floor((this.colW - 600) / per);
    this.p([table(rows, new Array(per).fill(w), true, PP_CENTER)], PP_NORMAL);
  }

  /** 첫 쪽 머리: 기관 · 종류 · 제목 | 반 · 이름 · 날짜 · 점수, 그 아래 시험 정보 줄 */
  headBlock(): string[] {
    const doc = this.doc;
    const title = String(doc.title || "").trim() || "시험지";
    const kind = String(doc.kind || "시험지");
    const infoW = opt(doc.name_box, true) ? 17600 : 0;
    const lw = TEXT_W - infoW;
    const brandRuns = [...(doc.brand_mark ? [t(doc.brand_mark + "  ", CP_BRAND)] : []), ...(doc.brand ? [t(doc.brand, CP_BRANDB)] : [])];
    const left = para(brandRuns, PP_TIGHT, lw, false, 700) + para([t(kind, CP_KIND)], PP_KIND, lw, false, 820) +
      para([t(title, CP_HTITLE)], PP_TIGHT, lw, false, 2000);
    const cells: (string | null)[][] = [[left]];
    const widths = [lw];
    if (infoW) {
      const fw = 11400, sw = infoW - 11400;
      const fld = (label: string, value = "") => para([t(label + "   ", CP_LABEL), t(value, CP_PTB)], PP_TIGHT, fw);
      const info = grid([[fld("반"), para([t("점 수", CP_LABEL)], PP_CENTER, sw)], [fld("이름"), null], [fld("날짜", String(doc.date || "")), null]],
        [fw, sw], { cellBf: (_r, c) => (c === 1 ? BF_SCORE : BF_INFO), margin: [300, 300, 80, 80], heights: [1500, 1500, 1500], valign: "CENTER", spans: { "0,1": [1, 3] } });
      cells[0].push(para([info], PP_TIGHT_R, infoW));
      widths.push(infoW);
    }
    const head = grid(cells, widths, { cellBf: () => BF_HEADLINE, margin: [0, 0, 0, 400], heights: [4800], valign: "BOTTOM" });
    // 시험 정보 줄: 문항 · 객관식 · 서답형 · 하 · 중 · 상
    const qs = doc.questions || [];
    //   객관식 수: 형태 칸 값이 있으면 그 값(객관식이면 객관식) — 화면 문항 표와 같은 숫자(총괄 결정 12-22, 기출 분석 걷기). 형태 칸이 빈 문항만 본문 선지 묶음으로 판단
    const isMc = (q: HwpxQuestion) => (String(q.form ?? "").trim() ? /객관/.test(String(q.form)) : (q.blocks || []).some((b) => b.type === "choices" && (b.items || []).length));
    const mc = qs.filter(isMc).length;
    const runs = [t("문항 ", CP_STRIP), t(String(qs.length), CP_STRIPB), t("      객관식 ", CP_STRIP), t(String(mc), CP_STRIPB),
      t("      서답형 ", CP_STRIP), t(String(qs.length - mc), CP_STRIPB)];
    const diff: Record<string, number> = {};
    for (const q of qs) {
      const m = /난이도\s*(특상|상|중|하)/.exec(String(q.tag || ""));
      if (m) diff[m[1]] = (diff[m[1]] || 0) + 1;
    }
    const right: string[] = [];
    if (Object.keys(diff).length && opt(doc.show_tags, true)) {
      for (const k of ["하", "중", "상", "특상"]) if (diff[k]) right.push(t((right.length ? "   " : "") + k + " ", CP_STRIP), t(String(diff[k]), CP_STRIPB));
    }
    const half = Math.floor(TEXT_W / 2);
    const strip = grid([[para(runs, PP_TIGHT, half), para(right, PP_TIGHT_R, TEXT_W - half)]], [half, TEXT_W - half],
      { cellBf: () => BF_HAIR, margin: [0, 0, 160, 160], heights: [1100], valign: "CENTER" });
    return [para([head], PP_TIGHT, TEXT_W), para([strip], PP_TIGHT, TEXT_W), para([], PP_TIGHT, TEXT_W)];
  }

  /** 문항 하나를 테두리 없는 칸(높이 고정, 내용이 길면 늘어남)에 담는다 */
  slot(innerParas: string[], height: number, prefix: string | null = null): void {
    const w = this.colW;
    const inner = innerParas.join("") || para([], PP_NORMAL, w);
    const cell = '<hp:tc name="" header="0" hasMargin="1" protect="0" editable="0" dirty="0" borderFillIDRef="1">' +
      '<hp:subList id="" textDirection="HORIZONTAL" lineWrap="BREAK" vertAlign="TOP" linkListIDRef="0" ' +
      'linkListNextIDRef="0" textWidth="0" textHeight="0" hasTextRef="0" hasNumRef="0">' +
      `${inner}</hp:subList><hp:cellAddr colAddr="0" rowAddr="0"/>` +
      `<hp:cellSpan colSpan="1" rowSpan="1"/><hp:cellSz width="${w}" height="${height}"/>` +
      '<hp:cellMargin left="0" right="0" top="0" bottom="0"/></hp:tc>';
    const tbl = `<hp:run charPrIDRef="${CP_NORMAL}"><hp:tbl id="${nid()}" zOrder="1" numberingType="NONE" ` +
      'textWrap="TOP_AND_BOTTOM" textFlow="BOTH_SIDES" lock="0" dropcapstyle="None" pageBreak="NONE" ' +
      'repeatHeader="0" rowCnt="1" colCnt="1" cellSpacing="0" borderFillIDRef="1" noAdjust="0">' +
      `<hp:sz width="${w}" widthRelTo="ABSOLUTE" height="${height}" heightRelTo="ABSOLUTE" protect="0"/>` +
      '<hp:pos treatAsChar="1" affectLSpacing="0" flowWithText="1" allowOverlap="0" holdAnchorAndSO="0" ' +
      'vertRelTo="PARA" horzRelTo="COLUMN" vertAlign="TOP" horzAlign="LEFT" vertOffset="0" horzOffset="0"/>' +
      '<hp:outMargin left="0" right="0" top="0" bottom="0"/><hp:inMargin left="0" right="0" top="0" bottom="0"/>' +
      `<hp:tr>${cell}</hp:tr></hp:tbl><hp:t/></hp:run>`;
    this.paras.push(para([...(prefix ? [prefix] : []), tbl], PP_SLOT, w));
  }

  questionParas(q: HwpxQuestion): string[] {
    const keep = this.paras;
    this.paras = [];
    this.question(q, false);
    const out = this.paras;
    this.paras = keep;
    return out;
  }

  private frame(title: string): string {
    return para([secPr(1), frameCtrls(title, [this.doc.brand_mark, this.doc.brand].filter((x) => x).join(" "))], PP_TIGHT, TEXT_W);
  }

  buildExam(perCol: number): void {
    // 본문 높이(머리말 · 꼬리말 자리 뺌)에서 칸 높이를 정한다
    const bodyH = PAGE_H - MARGIN_TOP - MARGIN_BOTTOM - HEADER_FOOTER * 2;
    const lineGap = 700; // 칸을 담은 문단의 줄 간격 몫
    const title = String(this.doc.title || "").trim() || "시험지";
    this.paras.push(this.frame(title));
    this.paras.push(...this.headBlock());
    const headH = 8600; // 머리 표(4800) + 정보 줄(1100) + 빈 줄 · 간격
    const safe = 500; // 칸 두 개가 한 단에 꼭 들어가게 남기는 여유
    const hFirst = int((bodyH - headH - 1200) / perCol) - lineGap - safe;
    const hRest = int((bodyH - 1200) / perCol) - lineGap - safe;
    const qs = this.doc.questions || [];
    const slotsFirstPage = perCol * this.cols;
    // 단 나누기는 첫 칸 문단에 붙인다 — 따로 두면 왼쪽 단 맨 위에 빈 줄이 생겨 칸이 밀린다
    qs.forEach((q, i) => this.slot(this.questionParas(q), i < slotsFirstPage ? hFirst : hRest, i === 0 ? colCtrl(this.cols) : null));
    if (!qs.length) this.paras.push(para([colCtrl(this.cols)], PP_NORMAL, this.colW));
  }

  build(): string[] {
    const m = /^exam(\d)$/.exec(String(this.doc.layout || "flow"));
    if (m) {
      this.buildExam(Math.max(1, Math.min(4, Number(m[1]))));
      this.answers(this.doc.answers);
      return this.paras;
    }
    const title = String(this.doc.title || "").trim() || "시험지";
    // 이어 쓰기도 같은 틀(머리 · 꼬리 · 파란 띠), 제목은 한 단(전체 폭)으로 쓰고 다음 문단에서 단을 나눈다
    this.paras.push(this.frame(title));
    this.paras.push(...this.headBlock());
    this.paras.push(para([colCtrl(this.cols)], PP_NORMAL, this.colW));
    for (const q of this.doc.questions || []) this.question(q);
    this.answers(this.doc.answers);
    return this.paras;
  }
}
