// 그림 저장용 한글 글꼴(Noto Sans KR, SIL OFL 1.1 — shared/fonts/OFL.txt). 원본 내신 사이트는 저장할 때마다 구글 글꼴에서 받아 넣었다
// (53번 C-22). W-HUB 는 저장소 안 파일을 쓴다(결정 Q-17 '라이브러리·글꼴은 저장소에 포함').
// 파일 shared/fonts/NotoSansKR-sub.woff2: Noto Sans KR 2.04 가변 글꼴(굵기 100~900)에서 KS X 1001 한글 2,350자 + 영문·숫자·기호 몇 개만 남긴 것
//   (304,948바이트, sha256 e6544422d1e0b7cd…). 그 밖의 드문 한글 글자는 컴퓨터 글꼴로 그려진다.
// 그림 안(SVG foreignObject)에서는 바깥 파일을 받지 못해 data: 주소로 넣는다. 처음 쓸 때만 불러온다(화면 첫 열기에는 받지 않음).
export const KR_FONT = "WhubNotoKR";
let css: Promise<string> | null = null;

/** 글꼴 CSS(@font-face, data: 주소). 같은 글꼴을 이 화면에도 등록해 미리 보기와 저장 그림이 같은 글꼴이 되게 한다 */
export function krFontCss(): Promise<string> {
  css ??= import("../fonts/NotoSansKR-sub.woff2?inline").then(async (m) => {
    const url = m.default;
    try { const f = new FontFace(KR_FONT, `url(${url})`, { weight: "100 900" }); await f.load(); document.fonts.add(f); } catch { /* 화면 미리 보기만 컴퓨터 글꼴 */ }
    return `@font-face{font-family:"${KR_FONT}";src:url(${url}) format("woff2");font-weight:100 900;font-style:normal}`;
  }).catch((e: unknown) => { css = null; throw e; }); // 받지 못했으면 다음에 다시
  return css;
}
