// 항목 150 화면 시험: 한글 파일 문항 그림 — 스캔 PDF 쪽을 브라우저(pdf.js)로 그려 자르는 좌표 틀(web/src/areas/analysis/ai_pdfpage.ts).
//   가상 PDF 네 쪽(가로 200×100pt, 왼쪽 아래 50×50 빨간 네모): 1쪽 돌림 없음 · 2쪽 /Rotate 90 · 3쪽 180 · 4쪽 270(검수 Rv273 낮음).
//   상자 [위, 왼쪽, 아래, 오른쪽] 0~1000 은 '보이는 쪽'(돌림 반영) 기준 — 빨강은 1쪽 왼쪽 아래 · 2쪽 왼쪽 위 · 3쪽 오른쪽 위 · 4쪽 오른쪽 아래. 없는 쪽은 실패(그 그림만 빠짐).
//   그린 쪽은 한 장만 들고 있다(검수 Rv273 중간 — 다른 쪽을 그리거나 release 하면 앞 쪽을 놓아줌).
//   실제 AI 가 PDF 를 보고 주는 좌표가 이 틀과 같은지는 실제 시험지로만 확인할 수 있다(이 시험의 범위 밖).
import { expect, test } from "@playwright/test";
import { fakeKoPdf } from "./fake_pdf";
import { WEB } from "./urls";

/** 가상 PDF(쪽마다 같은 내용 줄, 2·3·4쪽은 /Rotate 90·180·270). xref 위치를 맞게 적는다 */
function fakePdf(): Buffer {
  const body = "1 0 0 rg 0 0 50 50 re f";
  const objs = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R 5 0 R 6 0 R 7 0 R] /Count 4 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 100] /Contents 4 0 R >>",
    `<< /Length ${body.length} >>\nstream\n${body}\nendstream`,
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 100] /Rotate 90 /Contents 4 0 R >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 100] /Rotate 180 /Contents 4 0 R >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 100] /Rotate 270 /Contents 4 0 R >>",
  ];
  let out = "%PDF-1.4\n";
  const at: number[] = [];
  objs.forEach((o, i) => { at.push(out.length); out += `${i + 1} 0 obj\n${o}\nendobj\n`; });
  const xref = out.length;
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${at.map((n) => `${String(n).padStart(10, "0")} 00000 n \n`).join("")}`;
  out += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(out, "latin1");
}

test("스캔 PDF 쪽 그리기: 돌림 없는 쪽·/Rotate 90·180·270 쪽의 상자 틀, 없는 쪽은 실패, 그린 쪽은 한 장만", async ({ page }) => {
  await page.goto(`${WEB}/`);
  const r = await page.evaluate(async (b64) => {
    const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
    const url = URL.createObjectURL(new Blob([bytes], { type: "application/pdf" }));
    const m = await import(/* @vite-ignore */ "/src/areas/analysis/ai_pdfpage.ts");
    const cut = m.pdfCropper();
    /** 잘린 PNG 의 빨간 점 비율(0~1)과 크기 */
    const red = async (no: number, box: number[]) => {
      const c = await cut.crop(url, no, box);
      const bmp = await createImageBitmap(new Blob([c.png], { type: "image/png" }));
      const cv = new OffscreenCanvas(bmp.width, bmp.height), g = cv.getContext("2d")!;
      g.drawImage(bmp, 0, 0);
      const d = g.getImageData(0, 0, bmp.width, bmp.height).data;
      let n = 0;
      for (let i = 0; i < d.length; i += 4) if (d[i] > 200 && d[i + 1] < 60 && d[i + 2] < 60) n++;
      return { ratio: Math.round((n / (d.length / 4)) * 100) / 100, w: c.w, h: c.h };
    };
    const out = {
      p1Red: await red(1, [500, 0, 1000, 250]), p1White: await red(1, [0, 750, 500, 1000]),
      p2Red: await red(2, [0, 0, 250, 500]), p2White: await red(2, [750, 500, 1000, 1000]),
      p3Red: await red(3, [0, 750, 500, 1000]), p3White: await red(3, [500, 0, 1000, 250]),
      p4Red: await red(4, [750, 500, 1000, 1000]), p4White: await red(4, [0, 0, 250, 500]),
      held: cut.held(), released: (cut.release(), cut.held()),
      noPage: await cut.crop(url, 5, [0, 0, 1000, 1000]).then(() => "ok", (e: Error) => e.message),
    };
    cut.close();
    return out;
  }, fakePdf().toString("base64"));
  // 1쪽: 보이는 쪽 2000×1000 → 왼쪽 아래 1/4 가로·1/2 세로가 빨강
  expect(r.p1Red.ratio).toBeGreaterThan(0.95);
  expect([r.p1Red.w, r.p1Red.h]).toEqual([500, 500]);
  expect(r.p1White.ratio).toBe(0);
  // 2쪽(/Rotate 90): 보이는 쪽이 세로 1000×2000 이 되고 빨강은 왼쪽 위
  expect(r.p2Red.ratio).toBeGreaterThan(0.95);
  expect([r.p2Red.w, r.p2Red.h]).toEqual([500, 500]);
  expect(r.p2White.ratio).toBe(0);
  // 3쪽(/Rotate 180): 보이는 쪽 2000×1000, 빨강은 오른쪽 위 · 4쪽(/Rotate 270): 세로 1000×2000, 빨강은 오른쪽 아래
  expect([r.p3Red.ratio > 0.95, r.p3Red.w, r.p3Red.h, r.p3White.ratio]).toEqual([true, 500, 500, 0]);
  expect([r.p4Red.ratio > 0.95, r.p4Red.w, r.p4Red.h, r.p4White.ratio]).toEqual([true, 500, 500, 0]);
  // 쪽을 여럿 그려도 들고 있는 쪽은 한 장 · release 뒤 0장
  expect([r.held, r.released]).toEqual([1, 0]);
  expect(r.noPage).toBe("PDF 에 없는 쪽입니다.");
});

// 공용 부품(shared/ui/pdf_view)과 같은 설정으로 여는지: 글꼴을 넣지 않은 한글 PDF 는 글자표가 없으면 쪽 그림이 빈 종이로 나온다
test("글꼴을 넣지 않은 한글 PDF: 쪽 그림 · 문항 그림에 글자가 그려짐", async ({ page }) => {
  await page.goto(`${WEB}/`);
  const r = await page.evaluate(async (b64) => {
    const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
    const m = await import(/* @vite-ignore */ "/src/areas/analysis/ai_pdfpage.ts");
    /** 그림의 짙은 점 수(0 = 빈 종이) */
    const ink = async (b: Blob) => {
      const bmp = await createImageBitmap(b), cv = new OffscreenCanvas(bmp.width, bmp.height), g = cv.getContext("2d")!;
      g.drawImage(bmp, 0, 0);
      const d = g.getImageData(0, 0, bmp.width, bmp.height).data;
      let n = 0;
      for (let i = 0; i < d.length; i += 4) if (d[i] < 128) n++;
      return n;
    };
    const cut = m.pdfCropper(), url = URL.createObjectURL(new Blob([bytes], { type: "application/pdf" }));
    const c = await cut.crop(url, 1, [0, 0, 500, 1000]);
    const crop = await ink(new Blob([c.png], { type: "image/png" }));
    cut.close();
    const drawn: number[] = [], failed: number[] = [];
    await m.renderPdf(bytes.buffer, () => {}, async (_no: number, img: { main: Blob; thumbUrl: string }) => { URL.revokeObjectURL(img.thumbUrl); drawn.push(await ink(img.main)); return true; }, (no: number) => failed.push(no));
    return { crop, drawn, failed };
  }, fakeKoPdf().toString("base64"));
  expect(r.failed).toEqual([]);
  expect(r.drawn.length).toBe(1);
  expect(r.drawn[0], "쪽 그림(시작 창)의 글자").toBeGreaterThan(500);
  expect(r.crop, "자른 그림(한글 파일)의 글자").toBeGreaterThan(500);
});

test("생기부 올리기의 학기 확인도 같은 설정으로 엶: 글꼴을 넣지 않은 한글 PDF 에서 학년 글자를 읽음", async ({ page }) => {
  await page.goto(`${WEB}/`);
  const r = await page.evaluate(async (b64) => {
    const m = await import(/* @vite-ignore */ "/src/areas/admission/termcheck.ts");
    const file = new File([Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))], "가상.pdf", { type: "application/pdf" });
    return { B: await m.fileShortTerms(file, "B"), A: await m.fileShortTerms(file, "A") };
  }, fakeKoPdf("31c7d0b3e22031c7d0b1e2").toString("base64")); // CP949 '1학년 1학기'
  expect(r, "1학년만 있는 생기부에 2-1 이 모자람을 앎(글자를 못 읽으면 빈 목록)").toEqual({ B: ["2-1"], A: [] });
});
