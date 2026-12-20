// 재는 도구(ui_probe)의 규칙 시험: 손으로 짠 쪽에서 probe 를 돌려 잰 값을 본다(서버 · DB 없이).
import { expect, test } from "@playwright/test";
import { uiProbe } from "./ui_probe";

const bar = (label: string) => `<svg width="80" height="8"${label ? ` role="img" aria-label="${label}"` : ""}><rect width="40" height="8" fill="#888"/></svg>`;
const table = (cells: string[]) =>
  `<table><thead><tr><th>범위</th><th>막대</th></tr></thead><tbody>${cells.map((c, i) => `<tr><td>${i}</td><td>${c}</td></tr>`).join("")}</tbody></table>`;

test("표 칸: 값(숫자)을 이름에 담은 그림은 내용, 이름 없는 그림은 빈 칸(총괄 msg_d8f5e1eff423)", async ({ page }) => {
  await page.setViewportSize({ width: 1200, height: 800 });
  const blankOf = async (cells: string[]) => {
    await page.setContent(`<!doctype html><html><body style="margin:0;font:14px sans-serif"><main>${table(cells)}</main></body></html>`);
    const p = await page.evaluate(uiProbe) as { tables: { cols: { head: string; blank: number }[] }[] };
    return p.tables[0].cols.find((c) => c.head === "막대")!.blank;
  };
  expect(await blankOf([bar("비율 40%"), bar("비율 12%"), bar("비율 0%")])).toBe(0);
  expect(await blankOf([bar(""), bar(""), bar("")])).toBe(3);
  expect(await blankOf([bar("막대"), bar(""), bar("비율 5%")])).toBe(2); // 숫자 없는 이름도 빈 칸
});

test("표 칸 맞춤: '막대 + 숫자' 칸은 막대와 숫자를 한 묶음으로 잼(글자만 재면 가운데 칸이 오른쪽으로 잡힘 — 총괄 msg_772c136f18ba (3))", async ({ page }) => {
  await page.setViewportSize({ width: 1200, height: 800 });
  const bars = (v: number) => `<span aria-hidden="true" style="display:inline-block;width:80px;height:6px;background:#888"></span> ${v}%`;
  const alignOf = async (align: string) => {
    await page.setContent(`<!doctype html><html><body style="margin:0;font:14px sans-serif"><main><table style="width:600px"><thead><tr><th>영역</th><th style="text-align:center">정답률</th></tr></thead><tbody>${[40, 7, 100].map((v) => `<tr><td>가</td><td style="text-align:${align}">${bars(v)}</td></tr>`).join("")}</tbody></table></main></body></html>`);
    const p = await page.evaluate(uiProbe) as { tables: { cols: { head: string; tdAlign: string }[] }[] };
    return p.tables[0].cols.find((c) => c.head === "정답률")!.tdAlign;
  };
  expect(await alignOf("center")).toBe("center");
  expect(await alignOf("left")).toBe("left");
  expect(await alignOf("right")).toBe("right");
});
