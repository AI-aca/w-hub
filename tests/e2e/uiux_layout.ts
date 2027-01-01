// 기본 규격 좌표 점검(docs/화면_기준.md 3-6·4-3, 항목 117): 대표 화면을 1440·1024·390 에서 열어 실제 좌표로 단언한다.
//   ① 숫자 카드 줄(.kpis): 한 줄의 카드 폭·높이·사이 간격이 같고, 줄 양끝이 본문(카드 줄의 부모) 양끝과 맞고, 이름표·숫자 줄이 옆 카드와 같은 높이
//   ② 목록 표(table.t, .wide 아님): 화면 폭에 맞춰 늘지 않고 내용 폭(지금 폭 ≤ max-content 폭 — 긴 글 칸 data-wrap 이 있는 표는 그 칸이 남는 폭을 받으므로 뺌),
//      칸은 모두 가운데 · 긴 글 칸(data-wrap)만 왼쪽(원장님 12-14 "표는 가운데 정렬이 기본", 공용 틀 frame.css), 숫자 자릿수 맞춤
//   ③ 줄 단추: 단추가 든 칸이 단추보다 크게 벌어지지 않음(정보 칸 바로 옆) ④ 머리 줄: 제목·단추의 세로 가운데가 한 줄 ⑤ 조건 줄: 칸 높이가 틀의 --ctl(app.css)과 같음
// 사진은 OUT/base_<화면>_<폭>.png. 단언은 expect.soft 라 어긋나도 모든 화면 사진을 다 찍은 뒤 실패로 모인다.
import { expect, type Page } from "@playwright/test";

export const BASE_WIDTHS = [[1440, 900], [1024, 768], [390, 844]] as const;

/** 지금 화면에서 잰 값 묶음 */
type Geo = {
  kpis: { pl: number; pr: number; cards: { x: number; y: number; w: number; h: number; ky: number; vy: number }[] }[];
  tables: { tw: number; nat: number; wide: boolean; bad: string[] }[];
  btnCells: { cw: number; bw: number; hw: number }[];
  head: { cy: number; what: string }[];
  cond: { h: number; what: string }[];
  ctl: number;
};

export async function measure(page: Page): Promise<Geo> {
  // 자리는 움직임이 끝난 뒤에 잰다(홈 숫자 카드가 차례로 올라오는 동안 재면 한 줄의 카드가 다른 높이에 있어 줄이 갈림 — 뼈대 10절 움직임).
  //   끝없이 도는 것(불러오는 동안의 숨쉬기·띠)과 시간이 아니라 밀기 위치로 도는 것(위 메뉴 끝 흐림)은 기다리지 않는다
  await page.evaluate(() => Promise.all(document.getAnimations()
    .filter((a) => a.timeline instanceof DocumentTimeline && a.effect?.getComputedTiming().iterations !== Infinity)
    .map((a) => a.finished.catch(() => undefined))));
  return page.evaluate(() => {
    const r = (e: Element) => e.getBoundingClientRect();
    const vis = (e: Element) => { const b = r(e); return b.width > 0 && b.height > 0 && getComputedStyle(e).visibility !== "hidden"; };
    const kpis = [...document.querySelectorAll(".content .kpis")].filter(vis).map((k) => {
      const p = k.parentElement!; const pb = r(p); const cs = getComputedStyle(p);
      const kb = r(k);
      return { pl: kb.left - (pb.left + parseFloat(cs.paddingLeft) + parseFloat(cs.borderLeftWidth)), pr: (pb.right - parseFloat(cs.paddingRight) - parseFloat(cs.borderRightWidth)) - kb.right,
        cards: [...k.children].filter(vis).map((c) => { const b = r(c); const kk = c.querySelector(".k"), vv = c.querySelector(".v");
          return { x: b.left, y: b.top, w: b.width, h: b.height, ky: kk ? r(kk).top - b.top : -1, vy: vv ? r(vv).top - b.top : -1 }; }) };
    });
    const tables = [...document.querySelectorAll(".content table.t")].filter(vis).map((t) => {
      const bad: string[] = [];
      // 내용 폭: 표를 잠시 max-content 로 재 본 폭. 지금 폭이 이보다 크면 화면 폭에 맞춰 늘린 것
      const el = t as HTMLElement; const tw = r(t).width; const old = el.style.width; el.style.width = "max-content"; const nat = r(t).width; el.style.width = old;
      for (const c of t.querySelectorAll("th, td")) {
        if ((c as HTMLTableCellElement).colSpan > 1 || c.classList.contains("empty")) continue;
        const want = c.matches("td[data-wrap]") ? ["left", "start"] : ["center"]; // 긴 글 칸(공용 표 wrap)은 칸 내용만 왼쪽, 머리(th.w)는 가운데 — 요구 30 · 총괄 task_b489edf234f1
        const ta = getComputedStyle(c).textAlign;
        if (!want.includes(ta)) bad.push(`${c.tagName} '${(c.textContent ?? "").trim().slice(0, 12)}' ${ta}`);
      }
      if (getComputedStyle(t).fontVariantNumeric !== "tabular-nums") bad.push("tabular-nums 아님");
      return { tw, nat, wide: t.classList.contains("wide") || !!t.querySelector("td[data-wrap]"), bad: bad.slice(0, 5) };
    });
    const btnCells = [...document.querySelectorAll(".content table.t td")].filter((td) => vis(td) && td.querySelector("button, a.btn") && td.children.length === 1).map((td) => {
      const th = (td.closest("table") as HTMLTableElement).tHead?.rows[0]?.cells[(td as HTMLTableCellElement).cellIndex];
      return { cw: r(td).width, bw: r(td.firstElementChild!).width, hw: th ? th.scrollWidth : 0 };
    });
    const hrow = document.querySelector(".head .hrow");
    const head = hrow ? [...hrow.querySelectorAll(":scope > .title, :scope > .btn, :scope > button, :scope > .hsave .btn, :scope > a.btn")].filter(vis)
      .map((e) => { const b = r(e); return { cy: b.top + b.height / 2, top: b.top, bottom: b.bottom, what: (e.textContent ?? "").trim().slice(0, 12) }; }) : [];
    // 좁은 화면에서 줄이 꺾이면 제목과 같은 줄에 있는 것만 비교
    const t0 = head[0];
    const line = t0 ? head.filter((h) => h.top < t0.bottom && h.bottom > t0.top) : [];
    const cond = [...document.querySelectorAll(".cond-f select, .cond-f input:not([type=checkbox]):not([type=radio]), .cond-f .seg, .cond-f > .btn")].filter(vis)
      .map((e) => ({ h: r(e).height, what: e.getAttribute("aria-label") ?? e.tagName }));
    return { kpis, tables, btnCells, head: line.map(({ cy, what }) => ({ cy, what })), cond, ctl: parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--ctl")) };
  });
}

/** 조건 줄 칸 높이의 예외(총괄 결정 12-31, 기준 글 3-6): 휴대폰에서 손가락으로 누르는 주간 기록의 조건 줄만 44px. 다른 화면 · 다른 폭은 모두 --ctl */
const COND_H: Record<string, number> = { "16_수업_input 390px": 44 };
/** 잰 값으로 규칙을 단언(soft). name = 사진·메시지 이름 */
export function assertGeo(g: Geo, name: string): void {
  const near = (a: number, b: number, tol = 1.5) => Math.abs(a - b) <= tol;
  for (const [i, k] of g.kpis.entries()) {
    const n = `${name} 카드 줄 ${i + 1}`;
    expect.soft(Math.abs(k.pl), `${n}: 왼쪽 끝이 본문 끝과 맞음`).toBeLessThanOrEqual(1.5);
    expect.soft(Math.abs(k.pr), `${n}: 오른쪽 끝이 본문 끝과 맞음`).toBeLessThanOrEqual(1.5);
    const rows = new Map<number, typeof k.cards>();
    for (const c of k.cards) { const key = [...rows.keys()].find((y) => near(y, c.y)) ?? c.y; rows.set(key, [...(rows.get(key) ?? []), c]); }
    const all = [...rows.values()]; const full = all[0]?.length ?? 0;
    for (const [ri, row] of all.entries()) {
      row.sort((a, b) => a.x - b.x);
      const h0 = row[0].h;
      expect.soft(row.every((c) => near(c.h, h0)), `${n} ${ri + 1}째 줄: 카드 높이가 같음 ${row.map((c) => c.h.toFixed(0))}`).toBe(true);
      expect.soft(row.every((c) => near(c.ky, row[0].ky) && near(c.vy, row[0].vy)), `${n} ${ri + 1}째 줄: 이름표·숫자 줄 높이가 같음`).toBe(true);
      const gaps = row.slice(1).map((c, j) => c.x - (row[j].x + row[j].w));
      expect.soft(gaps.every((x) => near(x, gaps[0])), `${n} ${ri + 1}째 줄: 사이 간격이 같음 ${gaps.map((x) => x.toFixed(1))}`).toBe(true);
      // 꽉 찬 줄은 폭이 같고, 마지막 줄이 모자라면 남은 카드가 줄 전체(두 칸)를 채운다(어중간한 빈 칸 없음)
      if (row.length === full) expect.soft(row.every((c) => near(c.w, row[0].w)), `${n} ${ri + 1}째 줄: 카드 폭이 같음 ${row.map((c) => c.w.toFixed(0))}`).toBe(true);
      const span = row[row.length - 1].x + row[row.length - 1].w - row[0].x; const span0 = all[0][all[0].length - 1].x + all[0][all[0].length - 1].w - all[0][0].x;
      expect.soft(near(span, span0, 2), `${n} ${ri + 1}째 줄: 줄 오른쪽 끝이 첫 줄과 맞음(빈 칸 없음)`).toBe(true);
    }
  }
  for (const [i, t] of g.tables.entries()) {
    if (!t.wide) expect.soft(t.tw, `${name} 표 ${i + 1}: 화면 폭에 맞춰 늘지 않고 내용 폭`).toBeLessThanOrEqual(t.nat + 1);
    expect.soft(t.bad, `${name} 표 ${i + 1}: 가운데 기본 · 이름·제목 칸만 왼쪽 · 숫자 자릿수`).toEqual([]);
  }
  for (const c of g.btnCells) expect.soft(c.cw, `${name}: 줄 단추 칸이 벌어지지 않음(정보 칸 바로 옆)`).toBeLessThanOrEqual(Math.max(c.bw, c.hw) + 2 * 12 + 4);
  if (g.head.length > 1) expect.soft(g.head.every((h) => Math.abs(h.cy - g.head[0].cy) <= 1.5), `${name}: 머리 줄 세로 가운데 ${g.head.map((h) => `${h.what}@${h.cy.toFixed(1)}`)}`).toBe(true);
  const want = COND_H[name] ?? g.ctl;
  for (const c of g.cond) expect.soft(Math.abs(c.h - want), `${name}: 조건 줄 칸 높이 ${want}px${want === g.ctl ? "(--ctl)" : "(예외)"} (${c.what} ${c.h})`).toBeLessThanOrEqual(1);
}
