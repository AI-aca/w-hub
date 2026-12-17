// HWPX 시험지 틀의 치수·모양 번호와 header.xml 만들기 — 기출분석 도구 hwpx_writer.py 의 앞부분을 그대로 옮긴 것.
import { HEADER_XML } from "./base_xml.ts";

export const PAGE_W = 59528, PAGE_H = 84186; // A4 (HWPUNIT, 1mm = 283.46)
export const MARGIN_LR = 4252, MARGIN_TOP = 4252, MARGIN_BOTTOM = 4252;
export const HEADER_FOOTER = 2835;
export const COL_GAP = 2268;
export const TEXT_W = PAGE_W - MARGIN_LR * 2;

// 더하는 모양 번호 (바탕 문서: borderFill 1~2, charPr 0~6, paraPr 0~19)
export const BF_SOLID = 3, BF_THICK = 4, BF_DIAG = 5; // BF_DIAG: 대각선(\) 머리 칸
export const CP_NORMAL = 0, CP_BOLD = 7, CP_TITLE = 8, CP_SMALL = 9, CP_TAG = 10;
// 시험지 틀의 색
export const AC = "#1D4ED8", INK = "#14161C", INK2 = "#3B3F4A", SUB = "#70757F", FAINT = "#A9ADB6", LINE = "#D9DCE3", WASH = "#F5F6F9", AC_T = "#F4F7FF";
export const CP_QNUM = 11, CP_BRAND = 12, CP_BRANDB = 13, CP_KIND = 14, CP_HTITLE = 15, CP_PT = 16, CP_PTB = 17, CP_LABEL = 18,
  CP_FOOT = 19, CP_PN = 20, CP_RUN = 21, CP_BOXT = 22, CP_STRIP = 23, CP_STRIPB = 24;
/** 밑줄 글자(원본에 없던 것 — W-HUB 에서 더함) */
export const CP_UNDER = 25;
export const BF_EDGE = 6, BF_TH = 7, BF_HEADLINE = 8, BF_HAIR = 9, BF_TOPLINE = 10, BF_INFO = 11, BF_SCORE = 12, BF_RUNLINE = 13;
export const PP_NORMAL = 0, PP_QUESTION = 20, PP_INDENT = 21, PP_CENTER = 22, PP_BOX = 23, PP_SLOT = 24, PP_RIGHT = 25, PP_LEFT = 26;
export const PP_STEM = 27, PP_TIGHT = 28, PP_TIGHT_R = 29, PP_KIND = 30, PP_CHOICE = 31;
export const CHOICE_HANG = 1350; // 「① 」 폭 — 선지가 두 줄이 되면 둘째 줄을 여기에 맞춰 들여쓴다
export const QUESTION_HANG = 1700; // 문항 번호 내어쓰기 (HWPUNIT)

interface CharOpt { bold?: boolean; color?: string; spacing?: number; underline?: boolean }
function charPr(cid: number, height: number, { bold = false, color = "#000000", spacing = 0, underline = false }: CharOpt = {}): string {
  const b = bold ? "<hh:bold/>" : "";
  const u = underline ? '<hh:underline type="BOTTOM" shape="SOLID" color="#000000"/>' : "";
  const sp = spacing;
  return `<hh:charPr id="${cid}" height="${height}" textColor="${color}" shadeColor="none" useFontSpace="0" ` +
    `useKerning="0" symMark="NONE" borderFillIDRef="2">` +
    '<hh:fontRef hangul="0" latin="0" hanja="0" japanese="0" other="0" symbol="0" user="0"/>' +
    '<hh:ratio hangul="100" latin="100" hanja="100" japanese="100" other="100" symbol="100" user="100"/>' +
    `<hh:spacing hangul="${sp}" latin="${sp}" hanja="${sp}" japanese="${sp}" other="${sp}" symbol="${sp}" user="${sp}"/>` +
    '<hh:relSz hangul="100" latin="100" hanja="100" japanese="100" other="100" symbol="100" user="100"/>' +
    '<hh:offset hangul="0" latin="0" hanja="0" japanese="0" other="0" symbol="0" user="0"/>' +
    `${b}${u}</hh:charPr>`;
}

interface ParaOpt { align?: string; intent?: number; left?: number; prev?: number; nxt?: number; line?: number; keepNext?: number }
function paraPr(pid: number, { align = "JUSTIFY", intent = 0, left = 0, prev = 0, nxt = 0, line = 160, keepNext = 0 }: ParaOpt = {}): string {
  // HWPX 문단 여백 값은 실제 HWPUNIT 의 두 배로 적힌다 (한글 저장 파일 기준)
  return `<hh:paraPr id="${pid}" tabPrIDRef="0" condense="0" fontLineHeight="0" snapToGrid="1" ` +
    `suppressLineNumbers="0" checked="0"><hh:align horizontal="${align}" vertical="BASELINE"/>` +
    '<hh:heading type="NONE" idRef="0" level="0"/>' +
    '<hh:breakSetting breakLatinWord="KEEP_WORD" breakNonLatinWord="KEEP_WORD" widowOrphan="0" ' +
    `keepWithNext="${keepNext}" keepLines="0" pageBreakBefore="0" lineWrap="BREAK"/>` +
    '<hh:autoSpacing eAsianEng="0" eAsianNum="0"/><hh:margin>' +
    `<hc:intent value="${intent * 2}" unit="HWPUNIT"/><hc:left value="${left * 2}" unit="HWPUNIT"/>` +
    `<hc:right value="0" unit="HWPUNIT"/><hc:prev value="${prev * 2}" unit="HWPUNIT"/>` +
    `<hc:next value="${nxt * 2}" unit="HWPUNIT"/></hh:margin>` +
    `<hh:lineSpacing type="PERCENT" value="${line}" unit="HWPUNIT"/>` +
    '<hh:border borderFillIDRef="2" offsetLeft="0" offsetRight="0" offsetTop="0" offsetBottom="0" ' +
    'connect="0" ignoreMargin="0"/></hh:paraPr>';
}

export const SOLID_BF = '<hh:borderFill id="3" threeD="0" shadow="0" centerLine="NONE" breakCellSeparateLine="0">' +
  '<hh:slash type="NONE" Crooked="0" isCounter="0"/><hh:backSlash type="NONE" Crooked="0" isCounter="0"/>' +
  '<hh:leftBorder type="SOLID" width="0.12 mm" color="#3B3F4A"/>' +
  '<hh:rightBorder type="SOLID" width="0.12 mm" color="#3B3F4A"/>' +
  '<hh:topBorder type="SOLID" width="0.12 mm" color="#3B3F4A"/>' +
  '<hh:bottomBorder type="SOLID" width="0.12 mm" color="#3B3F4A"/>' +
  '<hh:diagonal type="SOLID" width="0.1 mm" color="#000000"/></hh:borderFill>';
const THICK_BF = SOLID_BF.replace('id="3"', 'id="4"').replaceAll('width="0.12 mm"', 'width="0.4 mm"');
const DIAG_BF = SOLID_BF.replace('id="3"', 'id="5"')
  .replace('<hh:backSlash type="NONE" Crooked="0" isCounter="0"/>', '<hh:backSlash type="CENTER" Crooked="0" isCounter="1"/>')
  .replace('<hh:diagonal type="SOLID" width="0.1 mm" color="#000000"/>', '<hh:diagonal type="SOLID" width="0.12 mm" color="#000000"/>');

type Side = [string, string] | null;
/** 테두리 · 칸 배경. 변마다 [굵기, 색] 또는 null */
function bf(bid: number, left: Side = null, right: Side = null, top: Side = null, bottom: Side = null, fill: string | null = null): string {
  const side = (name: string, v: Side) => (!v ? `<hh:${name} type="NONE" width="0.1 mm" color="#000000"/>`
    : `<hh:${name} type="SOLID" width="${v[0]}" color="${v[1]}"/>`);
  const fb = fill ? `<hc:fillBrush><hc:winBrush faceColor="${fill}" hatchColor="#000000" alpha="0"/></hc:fillBrush>` : "";
  return `<hh:borderFill id="${bid}" threeD="0" shadow="0" centerLine="NONE" breakCellSeparateLine="0">` +
    '<hh:slash type="NONE" Crooked="0" isCounter="0"/><hh:backSlash type="NONE" Crooked="0" isCounter="0"/>' +
    side("leftBorder", left) + side("rightBorder", right) + side("topBorder", top) + side("bottomBorder", bottom) +
    '<hh:diagonal type="SOLID" width="0.1 mm" color="#000000"/>' + fb + "</hh:borderFill>";
}

const T: Side = ["0.12 mm", INK2];
const FRAME_BFS = [
  bf(BF_EDGE, ["3.0 mm", AC]), // 왼쪽 파란 띠
  bf(BF_TH, T, T, T, T, WASH), // 표 머리 칸
  bf(BF_HEADLINE, null, null, null, ["0.5 mm", INK]), // 첫 쪽 머리 굵은 밑줄
  bf(BF_HAIR, null, null, null, ["0.12 mm", LINE]), // 시험 정보 줄 밑 실선
  bf(BF_TOPLINE, null, null, ["0.12 mm", LINE]), // 풀이 칸 윗줄
  bf(BF_INFO, ["0.25 mm", INK], ["0.25 mm", INK], ["0.25 mm", INK], ["0.12 mm", LINE]), // 반 · 이름 · 날짜 칸
  bf(BF_SCORE, ["0.25 mm", INK], ["0.25 mm", INK], ["0.25 mm", INK], ["0.25 mm", INK], AC_T), // 점수 칸
  bf(BF_RUNLINE, null, null, null, ["0.4 mm", INK]), // 둘째 쪽부터 머리 밑줄
];

function addItems(xml: string, tag: string, items: string[]): string {
  const re = new RegExp(`<hh:${tag} itemCnt="(\\d+)">`);
  const m = re.exec(xml);
  if (!m) throw new Error(`바탕 header.xml 에 ${tag} 가 없습니다`);
  const cnt = Number(m[1]) + items.length;
  xml = xml.slice(0, m.index) + `<hh:${tag} itemCnt="${cnt}">` + xml.slice(m.index + m[0].length);
  const end = xml.indexOf(`</hh:${tag}>`);
  return xml.slice(0, end) + items.join("") + xml.slice(end);
}

export function buildHeader(): string {
  let h = addItems(HEADER_XML, "borderFills", [SOLID_BF, THICK_BF, DIAG_BF, ...FRAME_BFS]);
  // 본문 글꼴을 고딕(함초롬돋움)으로
  h = h.replace('<hh:fontRef hangul="1" latin="1" hanja="1" japanese="1" other="1" symbol="1" user="1"/>',
    '<hh:fontRef hangul="0" latin="0" hanja="0" japanese="0" other="0" symbol="0" user="0"/>');
  h = addItems(h, "charProperties", [
    charPr(CP_BOLD, 1000, { bold: true }), charPr(CP_TITLE, 1500, { bold: true }), charPr(CP_SMALL, 900), charPr(CP_TAG, 780, { color: INK2 }),
    charPr(CP_QNUM, 1450, { bold: true, color: AC }), charPr(CP_BRAND, 700, { bold: true, color: SUB, spacing: 20 }),
    charPr(CP_BRANDB, 700, { bold: true, color: INK }), charPr(CP_KIND, 820, { bold: true, color: AC }),
    charPr(CP_HTITLE, 2000, { bold: true, color: INK }), charPr(CP_PT, 760, { color: SUB }),
    charPr(CP_PTB, 800, { bold: true, color: INK }), charPr(CP_LABEL, 700, { bold: true, color: SUB, spacing: 30 }),
    charPr(CP_FOOT, 700, { color: FAINT }), charPr(CP_PN, 900, { bold: true, color: INK }),
    charPr(CP_RUN, 900, { bold: true, color: INK }), charPr(CP_BOXT, 780, { bold: true, color: INK, spacing: 40 }),
    charPr(CP_STRIP, 760, { color: SUB }), charPr(CP_STRIPB, 780, { bold: true, color: INK }),
    charPr(CP_UNDER, 1000, { underline: true }),
  ]);
  h = addItems(h, "paraProperties", [
    paraPr(PP_QUESTION, { intent: -QUESTION_HANG, left: QUESTION_HANG }),
    paraPr(PP_INDENT, { left: QUESTION_HANG }),
    paraPr(PP_CENTER, { align: "CENTER" }),
    paraPr(PP_BOX, { line: 150 }),
    paraPr(PP_SLOT, { line: 100 }),
    paraPr(PP_RIGHT, { align: "RIGHT" }),
    paraPr(PP_LEFT, { align: "LEFT" }),
    paraPr(PP_STEM, { line: 165, nxt: 120 }),
    paraPr(PP_TIGHT, { align: "LEFT", line: 130 }),
    paraPr(PP_TIGHT_R, { align: "RIGHT", line: 130 }),
    paraPr(PP_KIND, { align: "LEFT", line: 130, prev: 200, nxt: 300 }),
    paraPr(PP_CHOICE, { align: "LEFT", intent: -CHOICE_HANG, line: 160 }), // 한글: 음수 들여쓰기 = 둘째 줄부터 들여씀
  ]);
  return h;
}
