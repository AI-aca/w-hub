// 저장한 그림 = [보기·인쇄] 창의 종이인지 화소로 견주는 도움 함수(기출 분석 · 일일보고가 같이 씀).
//   부르는 시험은 2배로 찍고 글자 자리 맞춤(hinting)을 끈다(analysis_one_look.spec.ts 의 test.use 와 같게).
import type { Page } from "@playwright/test";

/** 저장한 그림과 보기 창의 종이를 같은 크기로 줄여 화소로 견줌 → 크기와 많이 다른 화소 비율(%) */
export async function near(page: Page, png: Buffer, sheet: Buffer): Promise<{ w: number; h: number; off: number }> {
  return await page.evaluate(async ([a, b]) => {
    const px = async (u: string) => { const i = new Image(); i.src = `data:image/png;base64,${u}`; await i.decode(); const c = document.createElement("canvas"); c.width = 397; c.height = 561; const g = c.getContext("2d")!; g.drawImage(i, 0, 0, 397, 561); return { d: g.getImageData(3, 3, 391, 555).data, w: i.width, h: i.height }; };
    const [x, y] = [await px(a), await px(b)];
    let off = 0;
    for (let i = 0; i < x.d.length; i += 4) if (Math.abs(x.d[i] - y.d[i]) + Math.abs(x.d[i + 1] - y.d[i + 1]) + Math.abs(x.d[i + 2] - y.d[i + 2]) > 150) off++;
    return { w: x.w, h: x.h, off: Math.round(off * 40000 / x.d.length) / 100 };
  }, [png.toString("base64"), sheet.toString("base64")]);
}
