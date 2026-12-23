// 화면 점수표 측정 둘째 묶음(항목 117 — 판 score-20261219-043214 총괄 판정 msg_8c8199749c6c 의 흠 H1~P6 을 기계로 잼). ui_probe.ts 가 400줄이라 나눔.
//   page.evaluate(uiProbe2) 로 페이지 안에서 돈다 — 바깥 이름을 쓰지 않는다. 점수 계산은 tools/ui-score-calc.mjs(규칙바꾼기록 §10).
//   모으는 것: 줄 전체가 링크인 줄의 할 일 글 꼴(H6) · 격자 한 줄 칸들의 위·아래 끝(H2·H3) · 위아래 격자의 세로 금(H1) · 나란한 카드 속 꼴(깊이 2, H4) ·
//   다 보이는데 '모두 보기'(H7) · 위 메뉴 겹침·못 닿음(M1) · 제목 줄 글(M2, 폭끼리 견줌) · 굳은 제목 줄(M3) · 줄 끝 할 일 글이 홀로 다음 줄(M4) ·
//   칸 안 고르기가 칸 금에 붙음(N1) · 표 폭을 크게 차지한 빈 칸(N2) · 거름 줄 고르기 글자 꼴(N3) · 표 안 세로 굴림(P1) · 고정 칸이 맨 앞이 아님(P3) ·
//   머리 둘째 줄 단추가 왼쪽 금에서 뜸(P4) · 조건 요약에 탭 값이 또 · 두 줄(P5) · 읽는 중에 찍힘 · 위 띠 굴림 막대(P6) · 왼쪽 묶음 제목 꼴.
//   판 061139 총괄 판정(msg_d1940d9a7671): 누르는 글자 꼴(D) · 좁은 폭 숨긴 줄(C) · 같은 목록 줄 높이(A) · 묶음 줄 글 밀림(E).
//   판 051252 총괄 판정(msg_48bad8866755) 새 흠: 숨긴 줄 + 빈 곳(1) · % 없는 막대(2) · 첫 화면 할 일 첫 묶음(4) · 위아래 상자 간격(5) · 넓은 상자 오른쪽 끝(6) · 붙어 남는 높이(7) · 첫 화면 넣는 칸(9) · 카드 줄 짜임(10).
export interface Probe2Out { [k: string]: unknown }

export function uiProbe2(): Probe2Out {
  const vis = (el: Element) => (el as HTMLElement).checkVisibility?.({ visibilityProperty: true }) && el.getClientRects().length > 0;
  const cs = (el: Element) => getComputedStyle(el);
  const words = (el: Element) => ((el as HTMLElement).innerText ?? el.textContent ?? "").replace(/\s+/g, " ").trim();
  const sel = (el: Element) => {
    let s = el.tagName.toLowerCase();
    const cls = [...el.classList].slice(0, 3);
    if (cls.length) s += `.${cls.join(".")}`;
    const p = el.parentElement, t = (el.getAttribute("aria-label") || el.textContent || "").trim().replace(/\s+/g, " ").slice(0, 24);
    return `${p ? `${p.tagName.toLowerCase()}${p.classList[0] ? `.${p.classList[0]}` : ""} > ` : ""}${s}${t ? ` "${t}"` : ""}`;
  };
  const R = (el: Element) => el.getBoundingClientRect();
  const r0 = (n: number) => Math.round(n);
  const clear = (c: string) => c === "transparent" || c === "rgba(0, 0, 0, 0)";
  const bgOf = (el: Element | null): string => { for (let e = el; e; e = e.parentElement) { const b = cs(e).backgroundColor; if (!clear(b)) return b; } return "rgb(255, 255, 255)"; };
  /** 상자 = 세 면 이상 테두리가 있거나 둘레와 다른 바탕을 가진 60×30 넘는 요소 */
  const isBox = (el: Element) => {
    const r = R(el), s = cs(el);
    if (r.width < 60 || r.height < 30) return false;
    const sides = [s.borderTopWidth, s.borderRightWidth, s.borderBottomWidth, s.borderLeftWidth].filter((w) => parseFloat(w) > 0).length;
    return sides >= 3 || (!clear(s.backgroundColor) && s.backgroundColor !== bgOf(el.parentElement));
  };
  /** 요소 안의 가장 바깥 상자들(자기가 상자면 자기 하나) */
  const boxesIn = (el: Element): Element[] => {
    if (isBox(el)) return [el];
    const out: Element[] = [];
    for (const c of el.children) if (vis(c)) out.push(...boxesIn(c));
    return out;
  };
  const cols = (g: Element) => cs(g).gridTemplateColumns.trim().split(/\s+/).filter((x) => x !== "none").length;
  const grids = [...document.querySelectorAll("main *")].filter((g) => vis(g) && !g.closest("table, dialog") && cs(g).display === "grid" && cols(g) >= 2 && [...g.children].filter(vis).length >= 2);

  // H6 줄 전체가 링크인 줄(블록 링크)의 할 일 글: 줄 끝 글 요소(.lnk · em)의 꼴을 '링크' 꼴로 잼(블록 링크 자체는 정보 줄이라 꼴을 재지 않았다)
  const actWords: unknown[] = [];
  for (const a of document.querySelectorAll("main a[href]")) {
    if (!vis(a) || a.closest("dialog") || cs(a).display.startsWith("inline") && cs(a).display !== "inline-flex") continue;
    const w = [...a.querySelectorAll(".lnk, em")].filter(vis).pop();
    if (!w) continue;
    const s = cs(w);
    actWords.push({ kind: a.closest("table") ? "link-row" : "link", sel: sel(w), dis: false, fs: Math.round(parseFloat(s.fontSize) * 10) / 10, fw: s.fontWeight, color: s.color, row: sel(a) });
  }
  // M4 줄 끝 할 일 글이 홀로 다음 줄로 내려감: 할 일 글의 위 끝이 그 줄 다른 글 요소들의 아래 끝보다 아래
  const actAlone: unknown[] = [];
  for (const a of document.querySelectorAll("main a[href]")) {
    if (!vis(a) || a.closest("dialog, table")) continue;
    const w = [...a.querySelectorAll(":scope > .lnk, :scope > em")].filter(vis).pop();
    if (!w) continue;
    const before = [...(w.parentElement?.children ?? [])].filter((c) => c !== w && vis(c)).map(R);
    if (before.length && R(w).top >= Math.max(...before.map((b) => b.bottom)) - 2) actAlone.push({ sel: sel(a), act: words(w) });
  }
  // H2 · H3 격자 한 줄 칸들의 위 끝 · 아래 끝(칸 안 가장 바깥 상자들 기준): 2px 넘게 다르면 어긋남
  const rowEdges: unknown[] = [];
  // 아래 끝 예외(총괄 결정 msg_5e0d16285888 가): 공용 빈 상태 표시(.empty) 하나와 제목(h2 · h3)만 든 상자 = 빈 안내 한 줄뿐인 상자(내용 높이만 — 결정 msg_b381a217f346 (3)). 위 끝은 예외 없음
  const emptyOnly = (k: Element) => [k, ...boxesIn(k)].some((b) => { const kids = [...b.children].filter(vis), e = kids.filter((c) => c.matches(".empty")); return e.length === 1 && !e[0].children.length && (e[0] as HTMLElement).innerText.trim().split("\n").length === 1 && kids.every((c) => c.matches(".empty, h2, h3")); });
  for (const g of grids) {
    const kids = [...g.children].filter(vis), byRow = new Map<number, { el: Element; top: number; bottom: number }[]>();
    for (const k of kids) {
      const bs = boxesIn(k);
      if (!bs.length) continue;
      const key = r0(R(k).top / 4);
      (byRow.get(key) ?? byRow.set(key, []).get(key)!).push({ el: k, top: Math.min(...bs.map((b) => R(b).top)), bottom: Math.max(...bs.map((b) => R(b).bottom)) });
    }
    // 줄 가르기(위 끝 / 4px)가 어긋난 칸을 다른 줄로 떼어 놓아 위 끝 어긋남이 안 잡히던 구멍(총괄 msg_5e0d16285888 조건 2 확인 중 찾음): 옆으로 나란하고 위아래가 겹치는 두 칸의 위 끝이 3~40px 다르면 어긋남(같은 줄로 묶인 것은 아래에서 잼)
    const all = [...byRow.values()].flat();
    for (const x of all) for (const y of all) if (x.top < y.top - 2 && y.top - x.top <= 40 && r0(R(x.el).top / 4) !== r0(R(y.el).top / 4) && (R(x.el).right <= R(y.el).left || R(y.el).right <= R(x.el).left) && y.top < x.bottom) rowEdges.push({ sel: sel(g), what: "위 끝", list: [x, y].map((z) => `${sel(z.el)} ${r0(z.top)}`) });
    for (const row of byRow.values()) {
      if (row.length < 2) continue;
      for (const f of ["top", "bottom"] as const) {
        if (f === "bottom" && g.matches("[data-flow]")) continue; // 흐름 단(총괄 결정 msg_4cb28463b030 가): 아래 끝은 재지 않음 — 아래 flowChk
        const rw = f === "bottom" ? row.filter((x) => !emptyOnly(x.el)) : row, vs = rw.map((x) => x[f]);
        if (rw.length > 1 && Math.max(...vs) - Math.min(...vs) > 2) rowEdges.push({ sel: sel(g), what: f === "top" ? "위 끝" : "아래 끝", list: rw.map((x) => `${sel(x.el)} ${r0(x[f])}`) });
      }
    }
  }
  // 흐름 단(data-flow — 줄 수가 자료마다 달라 아래 끝이 다른 단, 홈 할 일 단에만): 위 끝 같음(위 rowEdges) · 단 폭 같음(단 하나가 칸 하나일 때) · 단 안 묶음 사이 틈 같음, 2px 넘게 다르면 어긋남
  const flowChk: unknown[] = [];
  for (const g of document.querySelectorAll("main [data-flow]")) {
    const kids = [...g.children].filter(vis);
    const ws = kids.map((k) => R(k).width), tracks = cs(g).gridTemplateColumns.trim().split(/\s+/).length;
    if (kids.length < 2 || tracks !== kids.length) continue; // 단 하나가 칸 하나인 흐름 단만(홈 할 일 세 단). 할 일 · 이어서 하기 줄은 아래 끝만 재지 않음
    if (Math.max(...ws) - Math.min(...ws) > 2) flowChk.push({ sel: sel(g), what: "단 폭", list: kids.map((k) => `${sel(k)} ${r0(R(k).width)}`) });
    const gaps = kids.flatMap((k) => { const cs2 = [...k.children].filter(vis); return cs2.slice(1).map((c, i) => ({ k, v: r0(R(c).top - R(cs2[i]).bottom) })); });
    if (gaps.length > 1 && Math.max(...gaps.map((x) => x.v)) - Math.min(...gaps.map((x) => x.v)) > 2) flowChk.push({ sel: sel(g), what: "묶음 사이 틈", list: gaps.map((x) => `${sel(x.k)} ${x.v}`) });
  }
  // H1 위아래로 이어진 격자(칸 셋 이상)의 세로 금: 양 끝이 같은 두 띠의 칸 금(칸 안 격자가 칸 폭 90% 이상이면 그 칸들) 모임이 다르면 어긋남
  const edgesOf = (g: Element): number[] => {
    const e: number[] = [];
    for (const k of [...g.children].filter(vis)) {
      const inner = [k, ...k.querySelectorAll("*")].find((x) => x !== g && grids.includes(x) && R(x).width >= R(k).width * 0.9);
      const leaf = inner && inner !== k ? [...inner.children].filter(vis) : [k];
      for (const l of leaf) e.push(r0(R(l).left), r0(R(l).right));
    }
    return [...new Set(e)].sort((a, b) => a - b);
  };
  const bands = grids.filter((g) => !grids.some((o) => o !== g && o.contains(g))).map((g) => ({ g, r: R(g), e: edgesOf(g) })).filter((b) => b.e.length >= 6);
  // H1 12칸 바탕 눈금(총괄 결정 msg_8957def742e7 — 모음 화면): 맨 바깥 격자(칸 둘 이상)마다 칸 금. 계산 쪽이 가장 넓은 띠로 12칸(사이 16px) 금을 만들고 모든 금이 그 위인지 봄
  const grid12 = grids.filter((g) => !grids.some((o) => o !== g && o.contains(g))).map((g) => ({ sel: sel(g), left: r0(R(g).left), right: r0(R(g).right), edges: edgesOf(g) })).filter((b) => b.edges.length >= 4);
  const vLines: unknown[] = [];
  for (const a of bands) for (const b of bands) {
    if (a === b || b.r.top < a.r.bottom || b.r.top - a.r.bottom > 120 || Math.abs(a.r.left - b.r.left) > 2 || Math.abs(a.r.right - b.r.right) > 2) continue;
    const miss = (x: number[], y: number[]) => x.filter((v) => !y.some((w) => Math.abs(v - w) <= 2));
    const m = [...miss(a.e, b.e), ...miss(b.e, a.e)];
    if (m.length) vLines.push({ up: sel(a.g), down: sel(b.g), upEdges: a.e, downEdges: b.e, miss: m });
  }
  // H4 나란한 같은 꼴 카드(상자)의 속 구성 깊이 2(자식과 손자 종류): 있을 때만 나오는 것(data-opt)은 뺌
  const cardSets: unknown[] = [];
  for (const p of document.querySelectorAll("main .content *")) {
    const kids = [...p.children].filter(vis);
    if (kids.length < 2 || p.closest("table") || !kids.every((k) => k.className === kids[0].className && isBox(k))) continue;
    const kind = (c: Element) => c.tagName.toLowerCase() + "." + [...c.classList].join(".");
    const sig = (k: Element) => [...k.children].filter((c) => vis(c) && !c.matches("[data-opt]")).map((c) => `${kind(c)}(${[...new Set([...c.children].filter(vis).map(kind))].join(" ")})`).join(" ");
    const sigs = [...new Set(kids.map(sig))];
    if (sigs.length > 1) cardSets.push({ sel: sel(p), cls: String(kids[0].className), sigs });
  }
  // H7 다 보이는데 '모두 보기': 묶음 머리의 수 = 보이는 줄 수
  const moreAll: unknown[] = [];
  for (const m of document.querySelectorAll("main a[href], main button")) {
    if (!vis(m) || !/^(모두|전체) 보기/.test(words(m))) continue;
    const box = m.closest("section, .card");
    const head = box?.querySelector(".ht-n") ?? box?.querySelector(".ch, h3, h4");
    const n = Number((head ? words(head) : "").match(/\d[\d,]*/)?.[0]?.replace(/,/g, "") ?? NaN), li = box ? [...box.querySelectorAll("li")].filter(vis).length : 0;
    if (li && n === li) moreAll.push({ sel: sel(m), n, li });
  }
  // M1 위 메뉴: 메뉴 글끼리 겹침 · 밀어도 닿지 않는 메뉴
  const menu = document.querySelector("header.top nav.menu"), menuHit: string[] = [];
  if (menu) {
    const as = [...menu.querySelectorAll("a")].filter(vis), rs = as.map(R);
    for (let i = 0; i < as.length; i++) for (let j = i + 1; j < as.length; j++) {
      const w = Math.min(rs[i].right, rs[j].right) - Math.max(rs[i].left, rs[j].left);
      if (w > 2 && Math.min(rs[i].bottom, rs[j].bottom) - Math.max(rs[i].top, rs[j].top) > 2) menuHit.push(`겹침 ${words(as[i])} · ${words(as[j])} ${r0(w)}px`);
    }
    const roll = (e: Element | null): boolean => !!e && e !== document.body && (e.scrollWidth > e.clientWidth + 1 && /auto|scroll/.test(cs(e).overflowX) || roll(e.parentElement));
    const mr = R(menu);
    for (let i = 0; i < as.length; i++) if ((rs[i].right > mr.right + 1 || rs[i].left < mr.left - 1) && !roll(as[i].parentElement)) menuHit.push(`닿지 않음 ${words(as[i])}`);
  }
  // M2 제목 줄 글(누르는 것·고르기 빼고): 폭끼리 견줌(넓은 폭에 있고 좁은 폭에 없으면 어긋남 — 계산은 화면끼리)
  const headInfo = [...document.querySelectorAll("main .head .hrow *")].filter((el) => vis(el) && !el.closest("a, button, select, h1, .hctr") && [...el.childNodes].some((n) => n.nodeType === 3 && (n.textContent || "").trim()))
    .flatMap((el) => [...el.childNodes].filter((n) => n.nodeType === 3).map((n) => (n.textContent || "").trim()).filter(Boolean));
  // M3 굳은 제목 줄: 본문만 굴러가고 제목 줄(.head)은 남는가 · 그 높이
  const ct = document.querySelector<HTMLElement>("main .content"), hd = document.querySelector("main .head");
  const stuck = !!ct && !!hd && /auto|scroll/.test(cs(ct).overflowY) && ct.scrollHeight > ct.clientHeight + 1 ? r0(R(hd).height) : 0;
  // N1 칸 안 고르기가 칸을 넘어 꺾쇠가 칸 금에 붙음(고르기 오른쪽 끝이 칸 오른쪽 금 밖). 표 · 칸마다 하나로 셈
  const selEdge: unknown[] = [], seenCol = new Set<string>();
  for (const s of document.querySelectorAll("main table select")) {
    const td = s.closest("td"), t = s.closest("table");
    if (!vis(s) || !td || !t) continue;
    const d = R(td).right - R(s).right, th = t.querySelector("thead tr")?.children[(td as HTMLTableCellElement).cellIndex], key = `${sel(t)}|${th ? words(th) : (td as HTMLTableCellElement).cellIndex}`;
    if (d < -1 && !seenCol.has(key)) { seenCol.add(key); selEdge.push({ sel: `${sel(t)} 칸 "${th ? words(th) : ""}"`, gap: r0(d) }); }
  }
  // N2 표 폭을 크게(15% 넘게) 차지하는데 모든 줄이 빈 칸
  const emptyCols: unknown[] = [];
  for (const t of document.querySelectorAll("main table")) {
    if (!vis(t)) continue;
    const head = t.querySelector("thead tr"), rows = [...t.querySelectorAll("tbody tr")].filter((r) => vis(r) && (r as HTMLTableRowElement).cells.length > 1);
    if (!head || !rows.length) continue;
    [...head.children].forEach((th, i) => {
      const cells = rows.map((r) => (r as HTMLTableRowElement).cells[i]).filter(Boolean);
      // 글을 쓰는 칸(input · textarea)은 비어 있어도 뺀다 — 총괄 051252 결정 6: 남는 폭은 비고 칸이 받는다(글을 쓰는 칸이라 넓어도 됨)
      const empty = cells.every((c) => !words(c) && !c.querySelector("input:not([type=hidden]), textarea, select, img, svg, button, a"));
      const pct = r0((R(th).width / R(t).width) * 100);
      if (empty && pct > 15) emptyCols.push({ sel: sel(t), head: words(th), pct });
    });
  }
  // N3 거름 줄 · 제목 줄 고르기 글자 꼴(색 · 굵기) 가짓수
  const selLooks = [...new Set([...document.querySelectorAll("main .cond select, main .head select")].filter(vis).map((s) => `${cs(s).color} ${cs(s).fontWeight}`))];
  // P1 표 상자 안 세로 굴림(본문과 따로) · P3 밀리는 표의 고정 칸이 맨 앞 칸이 아님
  const tableRoll: unknown[] = [], stickNotFirst: unknown[] = [];
  for (const b of document.querySelectorAll("main .tbox, main .gridwrap")) {
    if (!vis(b)) continue;
    if (/auto|scroll/.test(cs(b).overflowY) && b.scrollHeight > b.clientHeight + 1) tableRoll.push({ sel: sel(b), sh: b.scrollHeight, ch: b.clientHeight });
    const row = b.querySelector("tbody tr:not(.sub-h)") as HTMLTableRowElement | null;
    if (!row || b.scrollWidth <= b.clientWidth + 1) continue;
    const cells = [...row.cells].filter(vis), st = cells.findIndex((c) => cs(c).position === "sticky");
    if (st > 0) stickNotFirst.push({ sel: sel(b), at: st + 1, cell: sel(cells[st]) });
  }
  // P4 제목 줄의 둘째 줄부터: 첫 요소가 왼쪽 금에서 떨어져 있고 줄 끝도 오른쪽 금에 닿지 않거나 요소가 둘 이상
  const headFloat: unknown[] = [];
  const hr = document.querySelector("main .head .hrow");
  if (hr) {
    const flat = (e: Element): Element[] => [...e.children].flatMap((c) => (cs(c).display === "contents" ? flat(c) : vis(c) && !c.matches(".sp") ? [c] : []));
    const items = flat(hr), lines = new Map<number, Element[]>(), hl = R(hr);
    for (const it of items) { const k = r0(R(it).top / 12); (lines.get(k) ?? lines.set(k, []).get(k)!).push(it); }
    [...lines.entries()].sort((a, b) => a[0] - b[0]).slice(1).forEach(([, l]) => {
      const left = Math.min(...l.map((x) => R(x).left)) - hl.left;
      if (left > 2 && l.length > 1) headFloat.push({ sel: sel(l[0]), left: r0(left) });
    });
  }
  // P5 조건 요약: 늘 보이는 첫째 조건(lead)의 지금 값이 요약에 또 · 요약이 두 줄
  const sumEl = document.querySelector("main .cond .cond-v"), leadOn = document.querySelector("main .cond .cond-lead :is(button.on, [aria-pressed=true]), main .cond .cond-lead select");
  const leadV = leadOn ? (leadOn.matches("select") ? ((leadOn as HTMLSelectElement).selectedOptions[0]?.textContent ?? "") : words(leadOn)).trim() : "";
  const condSum = sumEl && vis(sumEl) ? { again: !!leadV && vis(leadOn!) && words(sumEl).includes(leadV) ? leadV : "", lines: Math.round(R(sumEl).height / (parseFloat(cs(sumEl).lineHeight) || parseFloat(cs(sumEl).fontSize) * 1.45)) } : null;
  // P6 읽는 중(본문 옅게)에 찍힘 · 위 띠 안 보이는 굴림 막대
  const loading = !!document.querySelector("main.main[data-net], .net-bar");
  const topBars = [...document.querySelectorAll("header.top *")].filter((e) => vis(e) && /auto|scroll/.test(cs(e).overflowX) && (e as HTMLElement).offsetHeight - e.clientHeight - parseFloat(cs(e).borderTopWidth) - parseFloat(cs(e).borderBottomWidth) > 0).map(sel);
  // 왼쪽 묶음 제목 꼴(총괄 12-19 결정: 줄보다 작지 않게 · 굵게(700 이상) · 짙게(투명도 없음))
  const g = document.querySelector("aside.side .sgrp .grp"), it = document.querySelector("aside.side a.item:not(.on)");
  const sideTitle = g && it && vis(g) ? { fs: parseFloat(cs(g).fontSize), fw: Number(cs(g).fontWeight), color: cs(g).color, itemFs: parseFloat(cs(it).fontSize), itemFw: Number(cs(it).fontWeight) } : null;
  // ── 총괄 판정 051252(msg_48bad8866755) 새 흠 1 · 2 · 4 · 5 · 6 · 7 · 9 · 10 ──
  const boxOf = (el: Element): Element | null => { for (let e = el.parentElement; e && e !== document.body; e = e.parentElement) if (isBox(e)) return e; return null; };
  const ctEl = document.querySelector("main .content"), cr = ctEl ? R(ctEl) : null;
  const cin = ctEl && cr ? { l: cr.left + parseFloat(cs(ctEl).paddingLeft), r: cr.right - parseFloat(cs(ctEl).paddingRight) } : null;
  // 새1 숨긴 줄이 있는데 상자 안에 그 줄이 들어갈 빈 곳: '모두 보기 (n 더)' · '더 보기 (n건)' 가 있는 상자에서 (마지막 줄 아래 ~ 그 단추 위) + (단추 아래 ~ 상자 안 아래 끝) ≥ 견줄 높이.
  //   견줄 높이 = 숨긴 첫 줄(li[hidden])의 실제 높이(잠깐 보이게 해 잰 뒤 되돌림 — 총괄 결정 msg_b0ef09f2de12). 숨긴 줄을 그려 두지 않은 화면은 보이는 줄 가운데 가장 낮은 높이
  const hideRoom: unknown[] = [];
  for (const m of document.querySelectorAll("main a[href], main button")) {
    if (!vis(m) || !/(모두|더) 보기\s*\(\d/.test(words(m))) continue;
    const box = m.closest("section, .card"), lis = box ? [...box.querySelectorAll("li")].filter(vis) : [];
    if (!box || !lis.length) continue;
    const bs = cs(box), inBottom = R(box).bottom - parseFloat(bs.paddingBottom) - parseFloat(bs.borderBottomWidth);
    const room = R(m).top - R(lis[lis.length - 1]).bottom + Math.max(0, inBottom - R(m).bottom), next = box.querySelector<HTMLElement>("li[hidden]");
    let rowH = Math.min(...lis.map((l) => R(l).height)), how = "보이는 줄 가운데 가장 낮은 줄";
    if (next) { next.hidden = false; rowH = R(next).height; next.hidden = true; how = "숨긴 첫 줄"; }
    if (room >= rowH) hideRoom.push({ sel: sel(m), room: r0(room), rowH: r0(rowH), how });
  }
  // 새2 진행이 아닌 곳의 진행 막대 꼴: 높이 2~8px · 폭 40px 넘는 띠 안에 폭·몫(style width|flex)으로 찬 조각이 있는데, 그 띠가 든 상자에 % 가 없음
  const barNoPct: unknown[] = [];
  for (const b of document.querySelectorAll("main .content *")) {
    if (!vis(b) || b.closest("table, svg")) continue;
    const r = R(b);
    if (r.height > 8 || r.height < 2 || r.width < 40 || ![...b.children].some((c) => /width|flex/.test(c.getAttribute("style") ?? ""))) continue;
    const card = boxOf(b);
    if (card && !/\d\s*%/.test(words(card))) barNoPct.push({ sel: sel(card), bar: sel(b) });
  }
  // 새4 첫 화면(굴리기 전)에 할 일 첫 묶음(본문의 줄 있는 첫 section)이 다 들어오는가 — 아래 끝 · 화면 높이
  const ft = [...document.querySelectorAll("main .content section")].find((s) => vis(s) && s.querySelector("li"));
  const firstTask = ft ? { sel: sel(ft), bottom: r0(R(ft).bottom), vh: innerHeight } : null;
  // 새5 본문 폭(90% 넘음)으로 위아래 붙어 놓인 상자들 사이 간격(40px 아래만): 4px 넘게 다르면 어긋남
  const outer = ctEl ? boxesIn(ctEl) : [];
  const wide = cin ? outer.filter((b) => R(b).width >= (cin.r - cin.l) * 0.9).sort((a, b) => R(a).top - R(b).top) : [];
  const stackGaps: { a: string; b: string; gap: number }[] = [];
  for (let i = 0; i + 1 < wide.length; i++) {
    const gap = R(wide[i + 1]).top - R(wide[i]).bottom;
    if (gap >= 0 && gap < 40) stackGaps.push({ a: sel(wide[i]), b: sel(wide[i + 1]), gap: r0(gap) });
  }
  // 새6 본문 왼쪽 금에서 시작하는 넓은 상자(본문 폭 50% 넘음)들의 오른쪽 끝: 가장 긴 것보다 4px 넘게 짧으면 어긋남
  const left0 = cin ? outer.filter((b) => Math.abs(R(b).left - cin.l) <= 2 && R(b).width >= (cin.r - cin.l) * 0.5) : [];
  const maxR = Math.max(0, ...left0.map((b) => R(b).right));
  // 오른쪽이 빈 바탕일 때만 셈(총괄 결정 msg_4cb28463b030 나): 같은 줄(위아래 겹침)에 바로 옆(틈 40px 안)에서 시작해 오른쪽 끝이 가장 긴 끝과 같은 상자가 있으면 세지 않음
  const filled = (b: Element) => [...document.querySelectorAll("main .content *")].some((x) => vis(x) && R(x).left >= R(b).right - 2 && R(x).left - R(b).right <= 40 && Math.abs(R(x).right - maxR) <= 2 && R(x).top < R(b).bottom && R(x).bottom > R(b).top);
  const rightShort = left0.filter((b) => R(b).right < maxR - 4 && !filled(b)).map((b) => ({ sel: sel(b), right: r0(R(b).right), max: r0(maxR) }));
  // 새7 굴려도 위에 붙어 남는 높이: 본문이 굴러가는 곳의 위 끝(그 위는 늘 남음) + 그 안 붙는(sticky) 것들(표 머리 빼고) · 허용 = 위 띠 아래 끝 + 한 줄(56)
  const roller = [...document.querySelectorAll<HTMLElement>("main.main .content, main.main")].find((m) => m.scrollHeight > m.clientHeight + 1 && /auto|scroll/.test(cs(m).overflowY));
  const topEl = document.querySelector("header.top");
  const stickArea = roller && topEl ? {
    px: r0(R(roller).top + [...roller.querySelectorAll("*")].filter((e) => vis(e) && cs(e).position === "sticky" && cs(e).top !== "auto" && !e.closest("table")).reduce((a, e) => a + R(e).height, 0)),
    limit: r0(R(topEl).bottom + 56), what: [...(roller.matches("main.main") ? [] : [...document.querySelectorAll("main.main > *")].filter((e) => vis(e) && !e.contains(roller) && R(e).bottom <= R(roller).top + 1).map(sel)),
      ...[...roller.querySelectorAll("*")].filter((e) => vis(e) && cs(e).position === "sticky" && cs(e).top !== "auto" && !e.closest("table")).map(sel)] } : null;
  // 새9 옆으로 밀리는 넣는 표: 첫 화면(상자 안에 다 보이는 칸, 고정 칸 빼고)에 글을 넣는 칸(input · textarea)이 없음 — 그 줄에 넣는 칸이 있을 때
  const inputLate: unknown[] = [];
  for (const b of document.querySelectorAll("main .gridwrap")) {
    if (!vis(b) || b.scrollWidth <= b.clientWidth + 1) continue;
    const row = [...b.querySelectorAll<HTMLTableRowElement>("tbody tr")].find((t) => vis(t) && t.querySelector("input:not([type=hidden]), textarea"));
    if (!row) continue;
    const br = R(b), seen = [...row.cells].filter((c) => vis(c) && cs(c).position !== "sticky" && R(c).left >= br.left - 1 && R(c).right <= br.right + 1);
    if (!seen.some((c) => c.querySelector("input:not([type=hidden]), textarea"))) {
      const ths = b.querySelector("thead tr")?.children;
      inputLate.push({ sel: sel(b), seen: seen.map((c) => (ths?.[c.cellIndex] ? words(ths[c.cellIndex]) : String(c.cellIndex))) });
    }
  }
  // 새10 나란한 같은 꼴 카드의 줄 짜임: 카드 안 조각들이 몇 줄로 놓였나(세로로 겹치는 것은 한 줄)가 카드마다 다름
  const cardRows: unknown[] = [];
  const nRows = (k: Element) => {
    const rs = [...k.children].filter((c) => vis(c) && !c.matches("[data-opt]")).map(R).sort((a, b) => a.top - b.top);
    let n = 0, bot = -1e9;
    for (const x of rs) { if (x.top >= bot - 2) { n++; bot = x.bottom; } else bot = Math.max(bot, x.bottom); }
    return n;
  };
  for (const p of document.querySelectorAll("main .content *")) {
    const kids = [...p.children].filter(vis);
    if (kids.length < 2 || p.closest("table") || !kids.every((k) => k.className === kids[0].className && isBox(k))) continue;
    if (new Set(kids.map(nRows)).size > 1) cardRows.push({ sel: sel(p), cls: String(kids[0].className), rows: kids.map((k) => `${words(k).slice(0, 24)}: ${nRows(k)}줄`) });
  }
  // 굴림 상자 안 가로 넘침(총괄 결정 msg_3fc3ca681ba9 — 넘침이 어느 굴림 상자 안으로 숨든 같은 흠): 문서 밖 모든 굴림 상자(overflow-x auto · scroll)의 scrollWidth − clientWidth.
  //   뺀 것: 표를 옆으로 미는 상자(.tbox · .gridwrap). 옆 밀림 줄(총괄 판정 msg_b8af87532356)은 (1) 공용 틀 표시 data-more(layout.ts markMore — 옆 밀림 줄로 등록한 줄에만 붙음)가
  //   l · r 로 붙어 있고 (2) 더 있음 표시(끝 흐림 = mask-image)가 실제로 걸려 있을 때만 따로 적고 셈에서 뺌. 종류 이름으로 빼지 않음 — 표시가 없거나 흐림이 없는 줄의 넘침은 셈
  const boxOver: unknown[] = [], sideRows: unknown[] = [];
  for (const e of document.querySelectorAll("body *")) {
    if (!vis(e) || !/auto|scroll/.test(cs(e).overflowX) || e.scrollWidth <= e.clientWidth + 1 || e.matches(".tbox, .gridwrap")) continue;
    const s = cs(e), fade = [s.maskImage, s.getPropertyValue("-webkit-mask-image")].some((m) => m && m !== "none");
    ((/[lr]/.test(e.getAttribute("data-more") ?? "") && fade) ? sideRows : boxOver).push({ sel: sel(e), over: e.scrollWidth - e.clientWidth });
  }
  // ── 판 061139 총괄 판정(msg_d1940d9a7671) 흠 A · C · D · E
  // D 누르는 글자 꼴: 누르는 것(a · button · role=button) 자신이나 그 안에서 글이 할 일 글(바꾸기 · 열기 · 보기 …)인 것의 색이 .lnk 색(--info)과 다름.
  //   단추 꼴(.btn · 테두리나 바탕이 있는 누르는 것) 자신은 뺌(단추 셈) — 그 안의 할 일 글은 셈. 위 띠 · 왼쪽 목록 · 탭 · 지우는 꼴(.bad)은 뺌
  const infoC = (() => { const t = document.createElement("span"); t.style.color = "var(--info)"; document.body.append(t); const c = cs(t).color; t.remove(); return c; })();
  const ACT = /^(바꾸기|열기|보기|접기|펼치기|입력|조치|대응|진단|상세|고치기|되살리기|(더|모두) 보기( \(.*\))?)$/;
  const boxy = (e: Element) => { const s = cs(e); return parseFloat(s.borderTopWidth) + parseFloat(s.borderBottomWidth) > 0 || !clear(s.backgroundColor); };
  const pressLook: unknown[] = [];
  for (const c of document.querySelectorAll("a[href], button, [role=button]")) {
    if (!vis(c) || c.closest("header.top, aside.side, .tabs, .seg, [role=tablist]")) continue;
    for (const e of [c, ...c.querySelectorAll("*")]) {
      if (!vis(e) || !ACT.test(words(e)) || e.closest(".bad")) continue;
      if (e === c && (c.matches(".btn") || boxy(c))) continue;
      if (cs(e).color !== infoC) pressLook.push({ sel: sel(e), text: words(e), color: cs(e).color, info: infoC });
      break;
    }
  }
  // C 좁은 폭 숨긴 줄: 767 아래에서 숨긴 줄(li[hidden])이 있는 상자(쪽 전체가 굴러 높이 제한이 없음 — 서버가 준 줄은 다 보임)
  const narrowHidden = innerWidth <= 767 ? [...new Set([...document.querySelectorAll("li[hidden]")].map((li) => li.closest("section, .card, .ht-g")).filter((b): b is Element => !!b && vis(b)))].map(sel) : [];
  // A 같은 목록의 줄 높이: 상자 안 줄 링크 목록(ul > li > a, 2줄 이상)에서 숨긴 줄까지 잠깐 보이게 해 잰 줄 높이가 4px 넘게 다르면(이름 · 대상 글이 꺾인 줄)
  const rowHeights: unknown[] = [];
  for (const ul of document.querySelectorAll("section ul, .card ul")) {
    const lis = [...ul.children].filter((li) => li.tagName === "LI" && li.querySelector(":scope > a"));
    if (lis.length < 2 || !vis(ul)) continue;
    const hid = lis.filter((li) => (li as HTMLElement).hidden);
    hid.forEach((li) => { (li as HTMLElement).hidden = false; });
    const hs = lis.map((li) => r0(R(li).height));
    hid.forEach((li) => { (li as HTMLElement).hidden = true; });
    const lo = Math.min(...hs), hi = Math.max(...hs);
    if (hi - lo > 4) rowHeights.push({ sel: sel(ul), lo, hi, tall: lis.filter((_, i) => hs[i] > lo + 4).map((li) => words(li)).slice(0, 4) });
  }
  // E 묶음 줄 글: 옆으로 넘치는 표 상자 안 한 칸짜리 줄(td colspan 3 이상)의 글이 옆으로 밀면 따라 나감(칸이나 그 안에 position sticky 없음)
  const groupSlide: unknown[] = [];
  for (const box of document.querySelectorAll(".tbox, .gridwrap")) {
    if (!vis(box) || box.scrollWidth <= box.clientWidth + 1) continue;
    const bad = [...box.querySelectorAll("tr")].map((tr) => tr.querySelector(":scope > td[colspan]")).filter((td): td is HTMLTableCellElement => !!td && td.colSpan >= 3 && !!words(td) && vis(td))
      .filter((td) => ![td, ...td.querySelectorAll("*")].some((e) => cs(e).position === "sticky")).map((td) => words(td));
    if (bad.length) groupSlide.push({ sel: sel(box), rows: bad.slice(0, 4), n: bad.length });
  }
  // 왼쪽 목록 같은 그림(총괄 판정 072532 새 G — 접으면 그림만 보여 줄을 가를 수 없음): 한 왼쪽 목록(aside.side) 안 줄(.item)의 그림(svg path d)이 같은 묶음
  const iconMap = new Map<string, string[]>();
  for (const it of document.querySelectorAll("aside.side .item")) {
    const d = it.querySelector("svg path")?.getAttribute("d");
    if (d) iconMap.set(d, [...(iconMap.get(d) ?? []), it.getAttribute("title") || words(it)]);
  }
  const iconDup = [...iconMap.values()].filter((v) => v.length > 1);
  // 접은 거름 줄 요약에 고른 값이 없음(총괄 판정 msg_61bd3f17c784 3 — "조건 · 바꾸기"만): 보이는 .cond-sum 의 요약 글이 비었거나 "조건"
  const condNoValue = [...document.querySelectorAll("main .cond-sum .cond-v")].filter((e) => vis(e) && /^(조건)?$/.test(words(e))).map((e) => sel(e.closest(".cond-sum")!));
  // 조건 줄 안 단추 묶음의 단추 수(총괄 msg_9bd8f1613a3c): 여섯을 넘으면 즉시 불합격 — 넘침 흐림 화면 시험(site_more 25)을 그런 묶음이 없어 뺐으므로, 다시 생기면 시험을 되살릴 때를 알린다
  const condSegBig = [...document.querySelectorAll("main .cond .seg")].map((e) => ({ sel: sel(e), n: e.querySelectorAll("button, a").length })).filter((x) => x.n > 6);
  // 고유 이름 표시(data-proper)가 붙은 글이 n명 · n건 · n% 꼴 = 수를 이름 표시로 빼돌림(총괄 msg_71a114c81294)
  const properNum = [...document.querySelectorAll("main [data-proper]")].filter((el) => vis(el) && /\d[\d,.]*\s*(명|건|%)/.test(words(el))).map((el) => `${sel(el)} "${words(el)}"`);
  // 위 띠 차례(요구 15 — 총괄 msg_c397b000cc85): 위 메뉴 칸(nav.menu)의 보이는 링크를 코드 차례대로 글자 · 왼쪽 끝 · 오른쪽 끝 · 입시 묶음(.mgrp 안 · 접힌 묶음 링크 .mfold) 여부(메뉴 칸 왼쪽에서, 옆으로 민 만큼 더함)
  const mnav = document.querySelector("header.top nav.menu");
  const topOrder = mnav ? [...mnav.querySelectorAll("a")].filter(vis).map((e, i) => ({ i, text: words(e), left: r0(R(e).left - R(mnav).left + mnav.scrollLeft), right: r0(R(e).right - R(mnav).left + mnav.scrollLeft), adm: e.classList.contains("madm"), grp: !!e.closest(".mgrp") || e.classList.contains("mfold") })) : null;
  return { flowChk, actWords, actAlone, rowEdges, vLines, cardSets, moreAll, menuHit, headInfo, stuck, selEdge, emptyCols, selLooks, tableRoll, stickNotFirst, headFloat, condSum, loading, topBars, sideTitle,
    hideRoom, barNoPct, firstTask, stackGaps, rightShort, stickArea, inputLate, cardRows, boxOver, sideRows, topOrder, pressLook, narrowHidden, rowHeights, groupSlide, iconDup, properNum, condNoValue, condSegBig, grid12 };
}

/** 붙은 머리 사이 틈(총괄 판정 msg_61bd3f17c784 2): 본문을 끝까지 굴린 상태에서 부른다(ui_score.spec — 끝 사진 찍을 때).
 *  굴림 상자 위 끝부터 붙어 있는 줄들(sticky 로 붙은 표 머리 · 시험 탭 줄 · 띄운 표 머리 .thfloat)을 위에서부터 쌓고, 줄과 줄 사이(굴림 상자 위 끝 ~ 첫 줄 포함)
 *  틈 가운데 높이에 그 줄 폭 안 여러 점을 찍어 굴러가는 내용(표 칸 · 글)이 보이면 어긋남 */
export function stuckGap(): { sel: string; gap: [number, number]; hit: string }[] {
  const vis = (el: Element) => (el as HTMLElement).checkVisibility?.({ visibilityProperty: true }) && el.getClientRects().length > 0;
  const sel = (el: Element) => `${el.tagName.toLowerCase()}${[...el.classList].map((c) => "." + c).join("")} "${((el as HTMLElement).innerText ?? "").replace(/\s+/g, " ").trim().slice(0, 24)}"`;
  const m = [...document.querySelectorAll<HTMLElement>("main.main .content, main.main")].find((e) => e.scrollHeight > e.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(e).overflowY));
  if (!m) return [];
  // 띄운 표 머리(.thfloat)는 pointer-events:none 이라 elementFromPoint 가 그 아래를 돌려줌 — 재는 동안만 auto
  const fl = [...document.querySelectorAll<HTMLElement>(".thfloat")];
  for (const e of fl) e.style.pointerEvents = "auto";
  const top0 = m.getBoundingClientRect().top, out: { sel: string; gap: [number, number]; hit: string }[] = [];
  // 붙어 있는 것 = sticky 인데 지금 자리가 제자리(top 을 auto 로 잠깐 바꿔 잰 자리)와 다른 것 + 띄운 표 머리(.thfloat)
  const moved = (e: HTMLElement) => { const r = e.getBoundingClientRect().top, t = e.style.top; e.style.top = "auto"; const n = e.getBoundingClientRect().top; e.style.top = t; return Math.abs(r - n) > 1; };
  const stuck = [...m.querySelectorAll<HTMLElement>("*")].filter((e) => vis(e) && !e.matches("td, tbody th") && getComputedStyle(e).position === "sticky" && getComputedStyle(e).top !== "auto" && moved(e))
    .concat([...document.querySelectorAll<HTMLElement>(".thfloat")].filter(vis))
    .map((e) => ({ e, r: e.getBoundingClientRect() })).filter(({ r }) => r.top < top0 + 200 && r.bottom > top0);
  const rows = new Map<number, { e: Element; r: DOMRect }[]>();
  for (const x of stuck) rows.set(Math.round(x.r.top), [...(rows.get(Math.round(x.r.top)) ?? []), x]);
  let y = top0;
  // 틈(위 줄 아래 끝 ~ 이 줄 위 끝)과 이 줄 자체(옆 빈 곳 — 표 머리 줄 끝 빈 칸이 안 붙으면 그 자리로 표 줄이 보임)를 표 폭(표 안이면 표, 아니면 그 줄) 전체에서 찍어 봄
  const hitAt = (L: number, Rr: number, y1: number, y2: number) => {
    for (let x = L + 4; x < Rr - 2; x += 24) {
      const h = document.elementFromPoint(x, (y1 + y2) / 2);
      if (h && m.contains(h) && h !== m && !h.closest("thead") && !stuck.some((x) => x.e.contains(h)) && (h.closest("td, li, tr") || (h.textContent ?? "").trim())) return h;
    }
    return null;
  };
  for (const [t, xs] of [...rows].sort((a, b) => a[0] - b[0])) {
    const span = xs.map((x) => (x.e.closest("table") ?? x.e).getBoundingClientRect()), L = Math.min(...span.map((r) => r.left)), Rr = Math.max(...span.map((r) => r.right)), bot = Math.max(...xs.map((x) => x.r.bottom));
    const h1 = t - y > 2 ? hitAt(L, Rr, y, t) : null, h2 = h1 ? null : hitAt(L, Rr, t + 2, bot - 2);
    if (h1 || h2) out.push({ sel: sel(xs[0].e), gap: h1 ? [Math.round(y), t] : [t, Math.round(bot)], hit: sel((h1 ?? h2)!) });
    y = Math.max(y, bot);
  }
  for (const e of fl) e.style.pointerEvents = "";
  return out;
}
