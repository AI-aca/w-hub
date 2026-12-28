// 재는 도구(ui_probe)의 규칙 시험: 손으로 짠 쪽에서 probe 를 돌려 잰 값을 본다(서버 · DB 없이).
import { expect, test } from "@playwright/test";
import { toMd } from "../../tools/ui-score-calc.mjs";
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

test("표 빈 폭: 오른쪽 빈 폭에서 왼쪽 빈 폭을 뺀 값(한쪽으로 몰린 폭)으로 잼 — 양쪽이 같으면 0(총괄 msg_c5db2d230566 1)", async ({ page }) => {
  await page.setViewportSize({ width: 1200, height: 800 });
  const blankOf = async (style: string) => {
    await page.setContent(`<!doctype html><html><head><style>td,th{text-align:center}</style></head><body style="margin:0;font:14px sans-serif"><main><div class="tbox" style="width:1000px"><table style="${style}"><thead><tr><th>가</th><th>나</th></tr></thead><tbody><tr><td>가나다</td><td>라마바</td></tr></tbody></table></div></main></body></html>`);
    const p = await page.evaluate(uiProbe) as { tables: { blankRight: number }[] };
    return p.tables[0].blankRight;
  };
  expect(await blankOf("margin:0 auto;width:400px")).toBeLessThanOrEqual(1); // 가운데: 양쪽 빈 폭이 같음
  expect(await blankOf("width:400px")).toBeGreaterThan(50); // 왼쪽에 붙음: 빈 폭이 오른쪽에 몰림
});

test("표 칸 정보 수: 같은 부모 안에서 바로 붙은 글 마디(\"0\" + \"명\")는 한 덩이 — ' · '로 나눈 것만 둘(총괄 msg_c5db2d230566 2)", async ({ page }) => {
  await page.setViewportSize({ width: 1200, height: 800 });
  await page.setContent(`<!doctype html><html><body style="margin:0;font:14px sans-serif"><main><table><thead><tr><th>구간</th><th>인원</th><th>둘</th></tr></thead><tbody><tr><td>가</td><td id="a"></td><td>3명 · 5%</td></tr><tr><td>나</td><td id="b"></td><td>1명 · 2%</td></tr></tbody></table></main></body></html>`);
  await page.evaluate(() => { for (const id of ["a", "b"]) { const c = document.getElementById(id)!; c.append(document.createComment("?lit$1$"), document.createTextNode("0"), document.createTextNode("명")); } });
  const p = await page.evaluate(uiProbe) as { tables: { cols: { head: string; two: number }[] }[] };
  const two = (h: string) => p.tables[0].cols.find((c) => c.head === h)!.two;
  expect(two("인원")).toBe(0);
  expect(two("둘")).toBe(2);
});

test("표 칸 맞춤 · 빈 폭: 켜고 끄기 칸 + 글, 줄 묶음 안 최소 폭 자리, 칸을 채운 빈 입력 칸, 두 줄로 꺾인 머리(총괄 msg_4d54a2e12db3 (11) · (30))", async ({ page }) => {
  await page.setViewportSize({ width: 1200, height: 800 });
  const probe = async (head: string, cells: string[], wrapStyle = "width:600px") => {
    await page.setContent(`<!doctype html><html><body style="margin:0;font:14px sans-serif"><main><div class="tbox" style="width:600px"><table style="${wrapStyle}"><thead><tr><th>가</th>${head}</tr></thead><tbody>${cells.map((c) => `<tr><td>나</td>${c}</tr>`).join("")}</tbody></table></div></main></body></html>`);
    return (await page.evaluate(uiProbe) as { tables: { blankRight: number; cols: { thAlign: string; tdAlign: string }[] }[] }).tables[0];
  };
  // 켜고 끄기 칸 + 글이 가운데면 가운데(글만 재면 오른쪽으로 잡힘 — 내신 설정 "사용")
  const ck = await probe(`<th style="text-align:center">사용</th>`, ["사용", "사용 안 함"].map((w) => `<td style="text-align:center;width:300px"><label><input type="checkbox" style="width:16px;height:16px;margin:0 6px 0 0">${w}</label></td>`));
  expect(ck.cols[1].tdAlign).toBe("center");
  // 줄 묶음(flex) 안 최소 폭 자리(% 는 막대 쪽에 붙임)가 가운데면 가운데(내신 통계 "비율")
  const rate = (v: string) => `<td style="text-align:center;width:300px"><div style="display:flex;justify-content:center;gap:8px"><span style="min-width:48px;text-align:right">${v}</span><svg width="160" height="8" role="img" aria-label="비율 ${v}"><rect width="40" height="8"/></svg></div></td>`;
  const fx = await probe(`<th style="text-align:center">비율</th>`, ["3.6%", "100%", "25%"].map(rate));
  expect(fx.cols[1].tdAlign).toBe("center");
  // 칸을 채운 빈 입력 칸은 그려진 내용(빈 폭이 오른쪽에 몰리지 않음 — 내신 설정 단원 설명)
  const inp = await probe(`<th>설명</th>`, [1, 2].map(() => `<td style="width:100%"><input style="width:100%;box-sizing:border-box"></td>`));
  expect(inp.blankRight).toBeLessThanOrEqual(10);
  // 두 줄로 꺾인 머리 글은 칸의 맞춤 값(왼쪽)으로(줄 폭이 칸을 채워 가운데로 잡히던 것)
  const two = await probe(`<th style="text-align:left;width:90px">아주 긴 머리 글자 둘째 줄까지</th>`, [`<td style="text-align:left">가</td>`], "width:200px");
  expect(two.cols[1].thAlign).toBe("left");
});

test("못 여는 주소의 안내 카드가 열리면 잴 수 없음 — 없는 화면에 점수를 매기지 않음", async ({ page }) => {
  await page.setViewportSize({ width: 1200, height: 800 });
  const probe = async (body: string) => {
    await page.setContent(`<!doctype html><html><body style="margin:0;font:14px sans-serif"><main><div class="content">${body}</div></main></body></html>`);
    return await page.evaluate(uiProbe) as { denied: { sel: string; text: string }[] };
  };
  const gone = await probe('<div class="card" role="alert" data-testid="denied" data-kind="missing"><p>그런 화면이 없습니다.</p></div>');
  expect(gone.denied).toHaveLength(1);
  expect(gone.denied[0].text).toContain("그런 화면이 없습니다");
  expect((await probe('<div class="card"><p>보통 화면입니다.</p></div>')).denied).toHaveLength(0);
  // 표의 총점 · 항목 칸도 비운다(숫자가 남으면 그 화면의 점수로 읽힌다)
  const row = { name: "가상", w: 1707, kind: "", route: "", total: null, items: { A: 20, B: 15, C: 15, D: 15, E: 0, F: 15, T: 10 }, verdict: "잴 수 없음(못 여는 주소)", instant: [], unscored: [], violations: [], judge: {}, shot: "", fill: 0, side: null };
  expect(toMd([row], [])).toContain("| 가상@1707 | - | - | - | - | - | - | - | - | 잴 수 없음(못 여는 주소) |");
});
