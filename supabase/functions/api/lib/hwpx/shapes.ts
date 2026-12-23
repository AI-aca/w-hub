// HWPX 개체 조각(표 · 칸 · 그림 · 구역 설정 · 머리말/꼬리말) — 기출분석 도구 hwpx_writer.py 를 옮긴 것.
// 일부러 다른 곳: 표 왼쪽 위 칸 대각선은 diagHead 일 때만(원본은 두 줄이면 늘 — 두 줄 머리칸에 없는 대각선이 그어짐) ·
//   선지 앞 '1.' 은 뒤에 빈칸이 있을 때만 뗀다(원본은 '1.5' 의 '1.' 을 떼어 '5' 가 됨).
import { cellLines, escape, nid, para, richRuns, t } from "./runs.ts";
import {
  BF_DIAG, BF_EDGE, BF_RUNLINE, BF_SOLID, BF_TH, COL_GAP, CP_FOOT, CP_NORMAL, CP_PN, CP_PT, CP_PTB, CP_RUN, HEADER_FOOTER, LINE,
  MARGIN_BOTTOM, MARGIN_LR, MARGIN_TOP, PAGE_H, PAGE_W, PP_BOX, PP_CENTER, PP_LEFT, PP_NORMAL, PP_RIGHT, PP_TIGHT, PP_TIGHT_R, TEXT_W,
} from "./style.ts";

const sum = (a: number[]) => a.reduce((s, x) => s + x, 0);
const tcOpen = (hasMargin: number, bf: number, valign: string) =>
  `<hp:tc name="" header="0" hasMargin="${hasMargin}" protect="0" editable="0" dirty="0" borderFillIDRef="${bf}">` +
  `<hp:subList id="" textDirection="HORIZONTAL" lineWrap="BREAK" vertAlign="${valign}" linkListIDRef="0" ` +
  'linkListNextIDRef="0" textWidth="0" textHeight="0" hasTextRef="0" hasNumRef="0">';

function cell(textParas: string[], col: number, row: number, width: number, pp = PP_NORMAL, valign = "CENTER", diag = false, bf: number | null = null): string {
  let inner: string;
  if (diag && textParas.length === 2) {
    // 대각선 칸: 오른쪽 위 글, 왼쪽 아래 글
    inner = para(richRuns(textParas[0]), PP_RIGHT, width) + para(richRuns(textParas[1]), PP_LEFT, width);
    bf = BF_DIAG;
  } else {
    inner = textParas.map((x) => para(richRuns(x), pp, width)).join("") || para([], pp, width);
    bf = bf || BF_SOLID;
  }
  return tcOpen(0, bf, valign) + `${inner}</hp:subList><hp:cellAddr colAddr="${col}" rowAddr="${row}"/>` +
    '<hp:cellSpan colSpan="1" rowSpan="1"/>' +
    `<hp:cellSz width="${width}" height="1000"/>` +
    '<hp:cellMargin left="510" right="510" top="141" bottom="141"/></hp:tc>';
}

/** rowsCells: [[ [문단글,...], ... ], ...] */
export function table(rowsCells: string[][][], colWidths: number[], treatChar = true, cellPp: number | null = null, valign = "CENTER", headFill = false, diagHead = false): string {
  const rcnt = rowsCells.length, ccnt = colWidths.length;
  const trs = rowsCells.map((row, r) => {
    const tcs: string[] = [];
    for (let c = 0; c < ccnt; c++) {
      const paras = c < row.length ? row[c] : [""];
      const lines = paras.flatMap((x) => cellLines(x));
      const pp = cellPp !== null ? cellPp : ccnt > 1 ? PP_CENTER : PP_BOX;
      const diag = diagHead && r === 0 && c === 0 && rcnt > 1 && ccnt > 1 && lines.length === 2;
      tcs.push(cell(lines, c, r, colWidths[c], pp, valign, diag, headFill && r === 0 ? BF_TH : null));
    }
    return "<hp:tr>" + tcs.join("") + "</hp:tr>";
  });
  return `<hp:run charPrIDRef="${CP_NORMAL}"><hp:tbl id="${nid()}" zOrder="1" numberingType="TABLE" ` +
    'textWrap="TOP_AND_BOTTOM" textFlow="BOTH_SIDES" lock="0" dropcapstyle="None" pageBreak="CELL" ' +
    `repeatHeader="1" rowCnt="${rcnt}" colCnt="${ccnt}" cellSpacing="0" borderFillIDRef="${BF_SOLID}" noAdjust="0">` +
    `<hp:sz width="${sum(colWidths)}" widthRelTo="ABSOLUTE" height="${1300 * rcnt}" heightRelTo="ABSOLUTE" protect="0"/>` +
    `<hp:pos treatAsChar="${treatChar ? 1 : 0}" affectLSpacing="0" flowWithText="1" allowOverlap="0" ` +
    'holdAnchorAndSO="0" vertRelTo="PARA" horzRelTo="COLUMN" vertAlign="TOP" horzAlign="LEFT" ' +
    'vertOffset="0" horzOffset="0"/><hp:outMargin left="283" right="283" top="283" bottom="283"/>' +
    '<hp:inMargin left="510" right="510" top="141" bottom="141"/>' +
    trs.join("") + "</hp:tbl><hp:t/></hp:run>";
}

export function picture(binId: string, w: number, h: number, name = "figure.png", px: [number, number] = [0, 0]): string {
  const cx = Math.floor(w / 2), cy = Math.floor(h / 2);
  const id = nid(), inst = nid();
  return `<hp:run charPrIDRef="${CP_NORMAL}"><hp:pic id="${id}" zOrder="2" numberingType="PICTURE" ` +
    'textWrap="TOP_AND_BOTTOM" textFlow="BOTH_SIDES" lock="0" dropcapstyle="None" href="" groupLevel="0" ' +
    `instid="${inst}" reverse="0"><hp:offset x="0" y="0"/><hp:orgSz width="${w}" height="${h}"/>` +
    '<hp:curSz width="0" height="0"/><hp:flip horizontal="0" vertical="0"/>' +
    `<hp:rotationInfo angle="0" centerX="${cx}" centerY="${cy}" rotateimage="1"/>` +
    '<hp:renderingInfo><hc:transMatrix e1="1" e2="0" e3="0" e4="0" e5="1" e6="0"/>' +
    '<hc:scaMatrix e1="1" e2="0" e3="0" e4="0" e5="1" e6="0"/>' +
    '<hc:rotMatrix e1="1" e2="0" e3="0" e4="0" e5="1" e6="0"/></hp:renderingInfo>' +
    `<hp:imgRect><hc:pt0 x="0" y="0"/><hc:pt1 x="${w}" y="0"/><hc:pt2 x="${w}" y="${h}"/><hc:pt3 x="0" y="${h}"/></hp:imgRect>` +
    '<hp:imgClip left="0" right="0" top="0" bottom="0"/><hp:inMargin left="0" right="0" top="0" bottom="0"/>' +
    '<hp:imgDim dimwidth="0" dimheight="0"/>' +
    `<hc:img binaryItemIDRef="${binId}" bright="0" contrast="0" effect="REAL_PIC" alpha="0"/><hp:effects/>` +
    `<hp:sz width="${w}" widthRelTo="ABSOLUTE" height="${h}" heightRelTo="ABSOLUTE" protect="0"/>` +
    '<hp:pos treatAsChar="1" affectLSpacing="0" flowWithText="1" allowOverlap="0" holdAnchorAndSO="0" ' +
    'vertRelTo="PARA" horzRelTo="COLUMN" vertAlign="TOP" horzAlign="LEFT" vertOffset="0" horzOffset="0"/>' +
    '<hp:outMargin left="0" right="0" top="0" bottom="0"/>' +
    `<hp:shapeComment>그림입니다.\n원본 그림의 이름: ${escape(name)}\n` +
    `원본 그림의 크기: 가로 ${px[0]}pixel, 세로 ${px[1]}pixel</hp:shapeComment></hp:pic><hp:t/></hp:run>`;
}

const colPr = (columns: number) => {
  const colLine = columns > 1 ? `<hp:colLine type="SOLID" width="0.12 mm" color="${LINE}"/>` : "";
  return `<hp:colPr id="" type="NEWSPAPER" layout="LEFT" colCount="${columns}" sameSz="1" ` +
    `sameGap="${columns > 1 ? COL_GAP : 0}">${colLine}</hp:colPr>`;
};

export function secPr(columns: number, frame = true): string {
  const pbf = (ty: string) => (frame
    ? `<hp:pageBorderFill type="${ty}" borderFillIDRef="${BF_EDGE}" textBorder="CONTENT" headerInside="1" footerInside="1" ` +
      'fillArea="PAPER"><hp:offset left="0" right="0" top="0" bottom="0"/></hp:pageBorderFill>'
    : `<hp:pageBorderFill type="${ty}" borderFillIDRef="1" textBorder="PAPER" headerInside="0" footerInside="0" ` +
      'fillArea="PAPER"><hp:offset left="1417" right="1417" top="1417" bottom="1417"/></hp:pageBorderFill>');
  return `<hp:run charPrIDRef="${CP_NORMAL}"><hp:secPr id="" textDirection="HORIZONTAL" spaceColumns="${COL_GAP}" ` +
    'tabStop="8000" outlineShapeIDRef="1" memoShapeIDRef="0" textVerticalWidthHead="0" masterPageCnt="0">' +
    '<hp:grid lineGrid="0" charGrid="0" wonggojiFormat="0"/>' +
    '<hp:startNum pageStartsOn="BOTH" page="0" pic="0" tbl="0" equation="0"/>' +
    `<hp:visibility hideFirstHeader="${frame ? 1 : 0}" hideFirstFooter="0" hideFirstMasterPage="0" border="SHOW_ALL" ` +
    'fill="SHOW_ALL" hideFirstPageNum="0" hideFirstEmptyLine="0" showLineNumber="0"/>' +
    '<hp:lineNumberShape restartType="0" countBy="0" distance="0" startNumber="0"/>' +
    `<hp:pagePr landscape="WIDELY" width="${PAGE_W}" height="${PAGE_H}" gutterType="LEFT_ONLY">` +
    `<hp:margin header="${HEADER_FOOTER}" footer="${HEADER_FOOTER}" gutter="0" left="${MARGIN_LR}" ` +
    `right="${MARGIN_LR}" top="${MARGIN_TOP}" bottom="${MARGIN_BOTTOM}"/></hp:pagePr>` +
    '<hp:footNotePr><hp:autoNumFormat type="DIGIT" userChar="" prefixChar="" suffixChar=")" supscript="0"/>' +
    '<hp:noteLine length="-1" type="SOLID" width="0.12 mm" color="#000000"/>' +
    '<hp:noteSpacing betweenNotes="283" belowLine="567" aboveLine="850"/>' +
    '<hp:numbering type="CONTINUOUS" newNum="1"/><hp:placement place="EACH_COLUMN" beneathText="0"/></hp:footNotePr>' +
    '<hp:endNotePr><hp:autoNumFormat type="DIGIT" userChar="" prefixChar="" suffixChar=")" supscript="0"/>' +
    '<hp:noteLine length="14692344" type="SOLID" width="0.12 mm" color="#000000"/>' +
    '<hp:noteSpacing betweenNotes="0" belowLine="567" aboveLine="850"/>' +
    '<hp:numbering type="CONTINUOUS" newNum="1"/><hp:placement place="END_OF_DOCUMENT" beneathText="0"/></hp:endNotePr>' +
    ["BOTH", "EVEN", "ODD"].map(pbf).join("") + "</hp:secPr>" +
    `<hp:ctrl>${colPr(columns)}</hp:ctrl></hp:run>`;
}

/** 아래 가운데 쪽 번호 ( - 1 - ) */
export const pageNum = () => `<hp:run charPrIDRef="${CP_NORMAL}"><hp:ctrl><hp:pageNum pos="BOTTOM_CENTER" formatType="DIGIT" ` +
  'sideChar="-"/></hp:ctrl></hp:run>';

/** 문서 중간에서 단 수를 바꾸는 조각 */
export const colCtrl = (columns: number) => `<hp:run charPrIDRef="${CP_NORMAL}"><hp:ctrl>${colPr(columns)}</hp:ctrl></hp:run>`;

export interface GridOpt {
  tblBf?: number; cellBf?: ((r: number, c: number) => number) | null; margin?: [number, number, number, number];
  heights?: number[] | null; valign?: string; spans?: Record<string, [number, number]>;
}
/** cells[r][c] = 칸 안 문단 XML(null 이면 합쳐진 자리). cellBf(r, c) → 테두리 번호. spans["r,c"] = [열, 행] */
export function grid(cells: (string | null)[][], widths: number[], { tblBf = 1, cellBf = null, margin = [0, 0, 0, 0], heights = null, valign = "TOP", spans = {} }: GridOpt = {}): string {
  const [ml, mr, mt, mb] = margin;
  const hs = heights || cells.map(() => 1000);
  let totalH = 0;
  const trs = cells.map((row, r) => {
    totalH += hs[r];
    const tcs: string[] = [];
    row.forEach((inner, c) => {
      if (inner === null) return;
      const [cs, rs] = spans[`${r},${c}`] || [1, 1];
      const w = sum(widths.slice(c, c + cs));
      const ch = sum(hs.slice(r, r + rs));
      const bf = cellBf ? cellBf(r, c) : tblBf;
      tcs.push(tcOpen(1, bf, valign) + `${inner || para([], PP_TIGHT, w)}</hp:subList><hp:cellAddr colAddr="${c}" rowAddr="${r}"/>` +
        `<hp:cellSpan colSpan="${cs}" rowSpan="${rs}"/><hp:cellSz width="${w}" height="${ch}"/>` +
        `<hp:cellMargin left="${ml}" right="${mr}" top="${mt}" bottom="${mb}"/></hp:tc>`);
    });
    return "<hp:tr>" + tcs.join("") + "</hp:tr>";
  });
  return `<hp:run charPrIDRef="${CP_NORMAL}"><hp:tbl id="${nid()}" zOrder="1" numberingType="NONE" ` +
    'textWrap="TOP_AND_BOTTOM" textFlow="BOTH_SIDES" lock="0" dropcapstyle="None" pageBreak="CELL" ' +
    `repeatHeader="0" rowCnt="${cells.length}" colCnt="${widths.length}" cellSpacing="0" borderFillIDRef="${tblBf}" noAdjust="0">` +
    `<hp:sz width="${sum(widths)}" widthRelTo="ABSOLUTE" height="${totalH}" heightRelTo="ABSOLUTE" protect="0"/>` +
    '<hp:pos treatAsChar="1" affectLSpacing="0" flowWithText="1" allowOverlap="0" holdAnchorAndSO="0" ' +
    'vertRelTo="PARA" horzRelTo="COLUMN" vertAlign="TOP" horzAlign="LEFT" vertOffset="0" horzOffset="0"/>' +
    '<hp:outMargin left="0" right="0" top="0" bottom="0"/>' +
    `<hp:inMargin left="${ml}" right="${mr}" top="${mt}" bottom="${mb}"/>` +
    trs.join("") + "</hp:tbl><hp:t/></hp:run>";
}

const autonum = (kind: string) => `<hp:ctrl><hp:autoNum num="1" numType="${kind}"><hp:autoNumFormat type="DIGIT" userChar="" prefixChar="" ` +
  'suffixChar="" supscript="0"/></hp:autoNum></hp:ctrl>';

const hfCtrl = (kind: string, inner: string, hid: number) =>
  `<hp:ctrl><hp:${kind} id="${hid}" applyPageType="BOTH"><hp:subList id="" textDirection="HORIZONTAL" ` +
  // 머리 줄은 머리말 자리 위쪽에, 쪽 번호 줄은 꼬리말 자리 아래쪽에 — 본문 첫 문항 · 끝과 띄운다
  `lineWrap="BREAK" vertAlign="${kind === "header" ? "TOP" : "BOTTOM"}" linkListIDRef="0" linkListNextIDRef="0" ` +
  `textWidth="${TEXT_W}" textHeight="${HEADER_FOOTER}" hasTextRef="0" hasNumRef="0">${inner}</hp:subList></hp:${kind}></hp:ctrl>`;

/** 둘째 쪽부터: 제목 · 이름 ____ / 모든 쪽 아래: 기관 이름 · 제목 · 쪽 번호.
 *  기관 이름(brand)은 원본에 글자로 박혀 있었지만, 여기서는 부르는 쪽이 넘긴다(서버 DB 에서 받은 값. 없으면 제목만) — 일부러 다름 */
export function frameCtrls(title: string, brand: string): string {
  const half = Math.floor(TEXT_W / 2);
  const run = grid([[para([t(title, CP_RUN)], PP_TIGHT, half),
    para([t("이름  ", CP_PT), t("______________", CP_PT)], PP_TIGHT_R, half)]],
  [half, TEXT_W - half], { tblBf: 1, cellBf: () => BF_RUNLINE, margin: [0, 0, 0, 200], heights: [1300], valign: "BOTTOM" });
  const foot = grid([[para([t((brand ? brand + " · " : "") + title, CP_FOOT)], PP_TIGHT, half),
    para([`<hp:run charPrIDRef="${CP_PN}">` + autonum("PAGE") + "<hp:t/></hp:run>",
      `<hp:run charPrIDRef="${CP_FOOT}"><hp:t> / </hp:t>` + autonum("TOTAL_PAGE") + "<hp:t/></hp:run>"], PP_TIGHT_R, half)]],
  [half, TEXT_W - half], { heights: [1000], valign: "CENTER" });
  return `<hp:run charPrIDRef="${CP_NORMAL}">` + hfCtrl("header", para([run], PP_TIGHT, TEXT_W), 1) +
    hfCtrl("footer", para([foot], PP_TIGHT, TEXT_W), 2) + "<hp:t/></hp:run>";
}

export function numLabel(num: unknown): string {
  const n = String(num || "").trim();
  return /^\d+$/.test(n) ? n.padStart(2, "0") : n;
}

export function pointsRuns(pts: unknown): string[] {
  const m = /(\d+(?:\.\d+)?)/.exec(String(pts || ""));
  return m ? [t(m[1], CP_PTB), t("점", CP_PT)] : [];
}

export const stripMarker = (s: unknown) => String(s || "").replace(/^\s*([①-⑩]|\(\d+\)|\d+\)|[1-9]\.(?=\s))\s*/, "");
