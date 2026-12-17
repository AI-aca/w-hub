// 항목 150 화면 시험: 한글 파일 문항 그림 — 스캔 PDF 쪽을 브라우저(pdf.js)로 그려 자르는 좌표 틀(web/src/areas/analysis/ai_pdfpage.ts).
//   가상 PDF 두 쪽(가로 200×100pt, 왼쪽 아래 50×50 빨간 네모): 1쪽은 돌림 없음, 2쪽은 /Rotate 90.
//   상자 [위, 왼쪽, 아래, 오른쪽] 0~1000 은 '보이는 쪽'(돌림 반영) 기준 — 1쪽은 왼쪽 아래, 2쪽은 왼쪽 위가 빨강이어야 한다. 없는 쪽은 실패(그 그림만 빠짐).
//   실제 AI 가 PDF 를 보고 주는 좌표가 이 틀과 같은지는 실제 시험지로만 확인할 수 있다(이 시험의 범위 밖).
import { expect, test } from "@playwright/test";
import { WEB } from "./urls";

/** 가상 PDF(쪽마다 같은 내용 줄, 두 번째 쪽은 /Rotate 90). xref 위치를 맞게 적는다 */
function fakePdf(): Buffer {
  const body = "1 0 0 rg 0 0 50 50 re f";
  const objs = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R 5 0 R] /Count 2 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 100] /Contents 4 0 R >>",
    `<< /Length ${body.length} >>\nstream\n${body}\nendstream`,
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 100] /Rotate 90 /Contents 4 0 R >>",
  ];
  let out = "%PDF-1.4\n";
  const at: number[] = [];
  objs.forEach((o, i) => { at.push(out.length); out += `${i + 1} 0 obj\n${o}\nendobj\n`; });
  const xref = out.length;
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${at.map((n) => `${String(n).padStart(10, "0")} 00000 n \n`).join("")}`;
  out += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(out, "latin1");
}

test("스캔 PDF 쪽 그리기: 돌림 없는 쪽·/Rotate 90 쪽의 상자 틀, 없는 쪽은 실패", async ({ page }) => {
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
      noPage: await cut.crop(url, 3, [0, 0, 1000, 1000]).then(() => "ok", (e: Error) => e.message),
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
  expect(r.noPage).toBe("PDF 에 없는 쪽입니다.");
});
