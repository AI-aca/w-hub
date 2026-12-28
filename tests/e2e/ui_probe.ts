// 화면 점수표(항목 117 — 기준 A~G 를 기계로 잼)의 측정 함수: 실제 브라우저에 그려진 화면의 계산된 값을 모은다(소스 규칙을 읽지 않는다).
//   page.evaluate(uiProbe) 로 페이지 안에서 돈다 — 바깥 이름을 쓰지 않는다. 점수 계산은 tools/ui-score-calc.mjs.
//   모으는 것: 모양(A) · 글자와 갈 곳(B) · 글자 없는/눌리는 듯한 것(C) · 표 맞춤(D) · 채운 단추(E) · 빈 곳·간격(F) · 글자 크기(T) · 넘침·잘림(즉시). 12-19 더함(총괄 판정을 기계로):
//   같은 수 · 지우는 동작 · 환경 알림 · 칸 속 꼴/자리/누르는 것 수/정보 덩이/빈 칸 · 거름 묶음 · 줄·띠 빈 폭 · 줄 하나 묶음 · 줄 안 거리 · 빈 면 · 고르기 폭 · 올림·초점 남음.
export interface ProbeOut { [k: string]: unknown }

export function uiProbe(): ProbeOut {
  const vis = (el: Element) => (el as HTMLElement).checkVisibility?.({ visibilityProperty: true }) && el.getClientRects().length > 0;
  const cs = (el: Element) => getComputedStyle(el);
  const sel = (el: Element) => {
    let s = el.tagName.toLowerCase();
    const cls = [...el.classList].slice(0, 3);
    if (cls.length) s += `.${cls.join(".")}`;
    const p = el.parentElement;
    const ps = p ? `${p.tagName.toLowerCase()}${p.classList[0] ? `.${p.classList[0]}` : ""} > ` : "";
    const t = (el.getAttribute("aria-label") || el.textContent || "").trim().replace(/\s+/g, " ").slice(0, 24);
    return `${ps}${s}${t ? ` "${t}"` : ""}`;
  };
  const px = (v: string) => Math.round(parseFloat(v) * 10) / 10 || 0;
  const zone = (el: Element) => el.closest("header.top") ? "top" : el.closest("aside.side") ? "side" : el.closest("main .head") ? "head" : el.closest("main") ? "main" : "other";
  const inDialog = (el: Element) => { const d = el.closest("dialog"); return !!d && !(d as HTMLDialogElement).open; }; // 닫힌 창 안만 뺌 — 열린 창 안도 잰다(총괄 msg_b2348ac9fcb9 1)
  const ACT = "a[href],button,select,input,textarea,label,summary,[role=button],[role=tab],[tabindex]";
  const words = (el: Element) => ((el as HTMLElement).innerText ?? el.textContent ?? "").replace(/\s+/g, " ").trim(); // 보이는 글자만(CSS 로 숨긴 글자는 빼고). 그림(svg)은 글자가 없다
  const hasWord = (s: string) => /[가-힣A-Za-z0-9]/.test(s);
  // 지우는 동작: 글자가 삭제·지우기·없애기로 끝나거나 data-del 이 붙은 것(되돌릴 수 없는 일 — 다른 누르는 것과 다른 한 모양이어야 함)
  const isDel = (el: Element) => el.matches("[data-del]") || /(삭제|지우기|없애기)$/.test(words(el));

  // ── 누르는 것·고르기·알약 모양(A) · 글자 없는 것(C)
  const controls: unknown[] = [], nameless: unknown[] = [];
  const kindOf = (el: Element): string => {
    const tbl = el.closest("table.g") ? "g" : el.closest("table") ? "t" : "";
    if (el.closest(".hctr")) return "center";
    if (el.matches("[role=tab], .seg button, .cond-lead button")) return "tab";
    if (el.matches(".qchips button, button.qc")) return "chip-btn"; // 목록 위 빠른 거름 알약(누르는 알약 — 단추와 다른 한 종류)
    if (el.matches("select")) return tbl === "g" ? "select-cell" : "select";
    if (el.matches("input:not([type=checkbox]):not([type=radio]), textarea")) return tbl === "g" ? "input-cell" : "input";
    if (el.matches("input[type=checkbox], input[type=radio]")) return "toggle";
    const d = cs(el).display;
    if (el.matches("a.btn, button:not(.lnk), [role=button]")) return tbl ? "btn-row" : "btn";
    if (el.matches("a[href], button.lnk")) return d.startsWith("inline") && d !== "inline-flex" && d !== "inline-block" ? (tbl ? "link-row" : "link") : (el.matches("button.lnk, a.lnk") ? (tbl ? "link-row" : "link") : "block-link");
    return "other";
  };
  for (const el of document.querySelectorAll("main a[href], main button, main select, main input, main textarea, main [role=button], main [role=tab]")) {
    if (!vis(el) || inDialog(el)) continue;
    const s = cs(el), k0 = kindOf(el);
    const k = isDel(el) && !["select", "select-cell", "input", "input-cell", "toggle"].includes(k0) ? (el.closest("table") ? "del-row" : "del") : k0;
    const r = el.getBoundingClientRect();
    const dis = (el as HTMLButtonElement).disabled === true || el.getAttribute("aria-disabled") === "true";
    controls.push({ kind: k, sel: sel(el), dis, h: Math.round(r.height), radius: px(s.borderTopLeftRadius), fs: px(s.fontSize), fw: s.fontWeight,
      color: s.color, bg: s.backgroundColor, border: px(s.borderTopWidth) ? s.borderTopColor : "none", opacity: s.opacity, cursor: s.cursor });
  }
  for (const el of document.querySelectorAll("a[href], button, [role=button], [role=tab], summary")) {
    if (!vis(el) || inDialog(el)) continue;
    const w = words(el);
    if (!hasWord(w) && !el.hasAttribute("data-uiscore-mini")) nameless.push({ sel: sel(el), zone: zone(el), text: (el.textContent || "").trim().slice(0, 8), aria: el.getAttribute("aria-label") || "" });
  }
  for (const el of document.querySelectorAll(".chip, .qchip")) {
    if (!vis(el) || inDialog(el)) continue;
    const s = cs(el), r = el.getBoundingClientRect();
    controls.push({ kind: el.closest("a,button") || el.matches("button") ? "chip-btn" : "chip", sel: sel(el), dis: false, h: Math.round(r.height), radius: px(s.borderTopLeftRadius), fs: px(s.fontSize), fw: s.fontWeight,
      color: s.color, bg: s.backgroundColor, border: "none", opacity: s.opacity, cursor: s.cursor });
  }
  // 눌리지 않는데 눌리는 듯한 것: 손가락 커서 · 머리 제목 줄의 채운 알약(누르는 것이 아닌데 옆 누르는 알약과 같은 꼴)
  const looksPress: unknown[] = [];
  for (const el of document.querySelectorAll("main *, dialog[open] *")) {
    if (inDialog(el) || el.closest(ACT) || !vis(el)) continue;
    if (el.matches("th[aria-sort], th.sort")) continue; // 정렬되는 표 머리(누르면 정렬 — 눌리는 것)
    if (cs(el).cursor === "pointer" && !(el.parentElement && cs(el.parentElement).cursor === "pointer")) looksPress.push({ sel: sel(el), why: "손가락 커서" });
  }
  for (const el of document.querySelectorAll("main .head .hrow *")) {
    if (el.closest(ACT) || el.querySelector(ACT) || !vis(el)) continue;
    const s = cs(el);
    const filled = s.backgroundColor !== "rgba(0, 0, 0, 0)" && s.backgroundColor !== "transparent";
    if (filled && px(s.borderTopLeftRadius) >= 12 && (el.textContent || "").trim()) looksPress.push({ sel: sel(el), why: "제목 줄의 채운 알약(누르는 것이 아님)" });
  }

  // ── 되풀이(B): 위 띠·왼쪽·머리·숫자 카드·카드 머리의 글자, 머리·본문의 갈 곳(표 줄·목록 줄 밖)
  const texts: unknown[] = [];
  const leafSel = "header.top a, header.top button, aside.side .item, aside.side .grp, main .head .crumb, main .head h1, main .head .hrow > :not(.hacts):not(h1) , main .head .hacts > *, main .kpi .k, main .kpi .v, main .kpi .s, main .pg .pg-k, main .pg .pg-v, main .pg .pg-s, main .card > .ch h3, main .card > .ch .note";
  for (const el of document.querySelectorAll(leafSel)) {
    if (!vis(el) || inDialog(el)) continue;
    const t = words(el);
    if (t.length >= 2) texts.push({ text: t, sel: sel(el), zone: zone(el), on: el.matches(".side .item.on") || el.matches("main .head h1") });
  }
  const hrefs: unknown[] = [];
  for (const el of document.querySelectorAll("main a[href]")) {
    if (!vis(el) || inDialog(el) || el.closest("tbody tr, li")) continue;
    hrefs.push({ href: el.getAttribute("href"), sel: sel(el) });
  }

  // ── 표(D·F·A): 칸마다 머리·내용의 맞춤(그려진 자리로 잼), 줄 높이, 세로 선, 이웃 칸 글자 사이 간격, 오른쪽 빈 폭
  // 칸 안 글자들이 그려진 자리(글자 마디의 사각형을 합침 — 칸을 꽉 채운 상자가 있어도 글자 자리로 잼)
  const textRect = (c: Element) => {
    let l = Infinity, r = -Infinity, t = Infinity, b = -Infinity;
    const w = document.createTreeWalker(c, NodeFilter.SHOW_TEXT);
    for (let n = w.nextNode(); n; n = w.nextNode()) {
      if (!(n.textContent || "").trim() || !n.parentElement || !vis(n.parentElement)) continue;
      const rg = document.createRange();
      rg.selectNodeContents(n);
      for (const q of rg.getClientRects()) { if (!q.width) continue; l = Math.min(l, q.left); r = Math.max(r, q.right); t = Math.min(t, q.top); b = Math.max(b, q.bottom); }
    }
    return { left: l, right: r, width: isFinite(l) ? r - l : 0, top: t, bottom: b };
  };
  const alignOf = (c: HTMLTableCellElement): string => {
    const ctl = c.querySelector("input:not([type=checkbox]), select, textarea") as HTMLElement | null;
    if (ctl && vis(ctl)) {
      const s = cs(ctl);
      const a = ctl.tagName === "SELECT" ? s.textAlignLast !== "auto" ? s.textAlignLast : s.textAlign : s.textAlign;
      return a === "start" ? "left" : a === "end" ? "right" : a === "-webkit-center" ? "center" : a;
    }
    // 맞춤은 칸에 그려진 내용 묶음으로 잰다: 글자 + 그림(막대 · svg · img — 글자 없는 aria-hidden 요소) + 켜고 끄기 칸(checkbox · radio — 내신 설정 "사용") + 줄 묶음(flex) 안에서 최소 폭을 잡은 자리(내신 통계 "비율"의 % 자리 — 막대와 끝을 맞추려 비워 둔 폭도 묶음, 총괄 msg_4d54a2e12db3 (30)). 글자만 재면 '막대 + 숫자' 칸이 가운데여도 숫자만 오른쪽으로 잡힘(온라인 진단 통계, 총괄 msg_772c136f18ba (3))
    const t0 = textRect(c), g = [...c.querySelectorAll("svg, img, canvas, [aria-hidden=true], input[type=checkbox], input[type=radio]"), ...[...c.querySelectorAll("*")].filter((e) => e.parentElement !== c && /flex/.test(cs(e.parentElement as Element).display) && px(cs(e).minWidth) > 0)].filter((e) => vis(e) && !e.parentElement?.closest("svg, [aria-hidden=true]")).map((e) => e.getBoundingClientRect()).filter((q) => q.width), b = g.length ? { left: Math.min(t0.width ? t0.left : Infinity, ...g.map((q) => q.left)), right: Math.max(t0.width ? t0.right : -Infinity, ...g.map((q) => q.right)), width: 1 } : t0, r = c.getBoundingClientRect(), s = cs(c);
    if (!b.width) return "";
    const l = b.left - (r.left + px(s.paddingLeft)), rt = r.right - px(s.paddingRight) - b.right;
    if (Math.abs(l - rt) <= 6) return l + rt <= 12 && /^(start|left|end|right)$/.test(s.textAlign) ? (/^(start|left)$/.test(s.textAlign) ? "left" : "right") : "center"; // 내용이 칸을 꽉 채우면(두 줄로 꺾인 긴 머리 등) 어느 쪽인지 자리로 알 수 없어 칸의 맞춤 값을 씀(내신 설정 390 단원 설명 머리 — 총괄 msg_4d54a2e12db3 (30))
    return l < rt ? "left" : "right";
  };
  // 칸 속 요소 종류(글 · 알약 · 링크 · 단추 · 입력칸) — 한 칸 안에서 줄마다 같은 꼴인가(기준 1)
  const cellKind = (c: Element): string => {
    const ks = new Set<string>();
    for (const e of c.querySelectorAll("input:not([type=hidden]), select, textarea")) if (vis(e)) ks.add(e.matches("[type=checkbox]") ? "체크" : "입력칸");
    for (const e of c.querySelectorAll("a[href], button")) if (vis(e)) ks.add(isDel(e) ? "지우기" : e.matches(".btn, [role=button]") ? "단추" : "링크");
    for (const e of c.querySelectorAll(".chip")) if (vis(e) && !e.closest("a,button")) ks.add("알약");
    const w = document.createTreeWalker(c, NodeFilter.SHOW_TEXT);
    for (let n = w.nextNode(); n; n = w.nextNode()) {
      const pe = n.parentElement;
      if (!(n.textContent || "").trim() || !pe || !vis(pe) || pe.closest("a,button,.chip,select,option,label,input,textarea")) continue;
      ks.add("글"); break;
    }
    return [...ks].sort().join("+");
  };
  // 한 칸 안의 누르는 것 수 · 정보 덩이 수(누르는 것 밖 글: 따로 된 글 요소, 또는 한 글 안 ' · ' 로 이은 것)
  const ctlCount = (c: Element) => [...c.querySelectorAll("a[href], button, select, input:not([type=hidden]), textarea")].filter((e) => vis(e) && !e.parentElement?.closest("a,button")).length;
  const namedPic = (c: Element) => [...c.querySelectorAll("img[aria-label], svg[aria-label]")].some((e) => vis(e) && /\d/.test(e.getAttribute("aria-label") || "")); // 값(숫자)을 이름에 담은 그림은 내용(총괄 msg_d8f5e1eff423) — 이름 없는 그림은 빈 칸
  const infoUnits = (c: Element): string[] => {
    const out: string[] = [];
    const w = document.createTreeWalker(c, NodeFilter.SHOW_TEXT);
    for (let n = w.nextNode(); n; n = w.nextNode()) {
      const pe = n.parentElement, t = (n.textContent || "").trim();
      if (!t || !pe || !vis(pe) || pe.closest("a,button,select,option,input,textarea")) continue; let pv = n.previousSibling; while (pv?.nodeType === 8) pv = pv.previousSibling; const parts = t.split(/\s·\s/).map((x) => x.trim()).filter(Boolean); if (pv?.nodeType === 3 && (pv.textContent || "").trim() && !/·\s*$/.test(pv.textContent || "") && !/^\s*·/.test(n.textContent || "") && out.length && parts.length) out[out.length - 1] += parts.shift(); out.push(...parts); // 같은 부모 안에서 바로 붙은 글 마디(사이에 lit 표시 주석만)는 한 덩이: `${n}명` 이 "0" · "명" 둘로 갈려 정보 둘로 잡히던 것(총괄 msg_c5db2d230566 2)
    }
    return out;
  };
  const tables: unknown[] = [];
  for (const t of document.querySelectorAll<HTMLTableElement>("main table, dialog[open] table")) {
    if (!vis(t) || inDialog(t) || t.closest(".rp-page") || t.matches(".rp-t")) continue;
    const head = t.tHead?.rows[t.tHead.rows.length - 1] ?? t.rows[0], noHead = !t.tHead; // 머리 없는 표는 첫 줄을 머리로(총괄 msg_b2348ac9fcb9 2)
    if (!head) continue;
    const span = (r: HTMLTableRowElement) => [...r.cells].reduce((a, c) => a + c.colSpan, 0), n = span(head), all = [...t.tBodies].flatMap((b) => [...b.rows]).filter((r) => r !== head && vis(r));
    const body = all.filter((r) => span(r) === n && (n < 2 || r.cells.length > 1)), skipped = all.length - body.length; // 칸 수는 colspan 을 펼쳐 셈(한 칸이 줄 전체인 묶음 줄은 뺌) — 거른 줄 수도 남김
    const cellAt = (r: HTMLTableRowElement, i: number) => { let k = 0; for (const c of r.cells) { k += c.colSpan; if (k > i) return c; } return r.cells[r.cells.length - 1]; };
    const vByCol: number[] = Array(n).fill(0), vNeed: number[] = Array(n).fill(0); // 칸마다 오른쪽 세로 선이 있는 줄 수 · 그 자리가 칸 사이인 줄 수(합친 칸 속은 뺌 — 3)
    const cols = [];
    let vl = 0, vcolor = "";
    const lo: number[] = [], hi: number[] = [];
    for (let i = 0; i < n; i++) {
      const th = cellAt(head, i);
      const al: Record<string, number> = {};
      let l = Infinity, r = -Infinity, wrap = false, multi = 0;
      const kinds: Record<string, number> = {}, pos: Record<string, number[]> = {}, acts = new Set<string>();
      let many = 0, two = 0, blank = 0;
      const twoEx: string[] = [];
      for (const row of body) {
        const c = cellAt(row, i);
        if (ctlCount(c) > 1) many++;
        const iu = infoUnits(c);
        if (iu.length > 1) { two++; if (twoEx.length < 3) twoEx.push(iu.join(" | ")); }
        if (!iu.length && !ctlCount(c) && !namedPic(c)) blank++;
        const ck = cellKind(c);
        if (ck) kinds[ck] = (kinds[ck] ?? 0) + 1;
        const cl = c.getBoundingClientRect().left;
        for (const e of c.querySelectorAll("a[href], button, .chip")) {
          if (!vis(e) || e.parentElement?.closest("a,button")) continue;
          const tx = words(e);
          if (!tx) continue;
          (pos[`${e.tagName.toLowerCase()} "${tx}"`] ??= []).push(Math.round(e.getBoundingClientRect().left - cl));
          if (e.matches("a[href], button")) acts.add(tx);
        }
        if (c.hasAttribute("data-wrap")) wrap = true;
        const a = alignOf(c);
        if (a) al[a] = (al[a] ?? 0) + 1;
        const b = textRect(c);
        if (b.width) { l = Math.min(l, b.left); r = Math.max(r, b.right); } if (!t.matches(".g")) for (const e of c.querySelectorAll("input:not([type=checkbox]):not([type=radio]):not([type=hidden]), select, textarea, svg, img")) { const q = e.getBoundingClientRect(); if (vis(e) && q.width) { l = Math.min(l, q.left); r = Math.max(r, q.right); } } // 목록 표 칸을 채운 입력 칸 · 막대 그림은 글자가 없어도 그려진 내용(내신 설정 단원 설명 · 내신 통계 비율 막대 — 총괄 msg_4d54a2e12db3 (11))
        if (b.width && b.bottom - b.top > px(cs(c).fontSize) * 2.2) multi++; // 한 칸 안에 글이 두 줄 이상
        const edge = i < n - 1 && cellAt(row, i + 1) !== c;
        if (edge) vNeed[i]++;
        if (edge && px(cs(c).borderRightWidth) > 0) { vl++; vByCol[i]++; vcolor = cs(c).borderRightColor; }
      }
      lo.push(l); hi.push(r);
      const td = Object.entries(al).sort((a, b) => b[1] - a[1]);
      // 같은 글자 요소의 가로 자리(칸 왼쪽에서) 편차: 같은 것은 줄마다 같은 자리(기준 1·4)
      const xDev = Object.entries(pos).filter(([, xs]) => xs.length > 1).map(([key, xs]) => ({ key, range: Math.max(...xs) - Math.min(...xs), n: xs.length })).filter((x) => x.range > 0);
      cols.push({ i, head: words(th), thAlign: alignOf(th) || (th.textContent?.trim() ? "" : "empty"), tdAlign: td[0]?.[0] ?? "", tdMixed: td.length > 1 ? al : null, wrap, multi, kinds, xDev, acts: [...acts],
        many, two, twoEx, blank });
    }
    const gaps: number[] = [];
    for (let i = 1; i < n; i++) if (isFinite(lo[i]) && isFinite(hi[i - 1])) gaps.push(Math.round(lo[i] - hi[i - 1]));
    const box = t.closest(".tbox, .gridwrap") ?? t.parentElement!;
    const br = box.getBoundingClientRect();
    const right = Math.max(...hi.filter(isFinite)), left = Math.min(...lo.filter(isFinite));
    const tdh = body.slice(0, 20).map((r) => Math.round(r.getBoundingClientRect().height));
    const hs = cs(cellAt(head, 0));
    tables.push({ sel: sel(t), kind: t.matches(".g") ? "g" : "t", rows: body.length, noHead, skipped, vByCol, vNeed, thH: Math.round(head.getBoundingClientRect().height), tdH: tdh,
      thStyle: `${px(hs.fontSize)}/${hs.fontWeight}/${hs.color}/${hs.backgroundColor}`, vlines: vl, vcolor, cols, gaps,
      blankRight: br.width > 0 && isFinite(right) && isFinite(left) ? Math.round((((br.right - right) - (left - br.left)) / br.width) * 100) : 0, boxW: Math.round(br.width),
      // 표 상자 안 가로 밀림(총괄 12-19): 밀리면 이름 칸 고정(sticky) · 더 있음 표시(data-more) · 목록 표는 좁은 폭 차례(data-narrow)가 있는가
      xs: ["auto", "scroll"].includes(cs(box).overflowX) && box.scrollWidth - box.clientWidth > 1 ? { stick: [...(body[0]?.cells ?? [])].some((c) => cs(c).position === "sticky"), more: !!(box as HTMLElement).dataset.more, narrow: t.hasAttribute("data-narrow") } : null });
  }

  // ── 머리의 주된 단추(E): 머리 안 채운 단추 수와 자리, 머리 밖 주된 단추
  const hrow = document.querySelector("main .head .hrow");
  const pri: unknown[] = [];
  if (hrow) {
    const hr = hrow.getBoundingClientRect();
    for (const b of hrow.querySelectorAll(".btn, button, a.btn")) {
      if (!vis(b)) continue;
      const s = cs(b);
      const filled = s.backgroundColor !== "rgba(0, 0, 0, 0)" && s.backgroundColor !== cs(document.querySelector("main .head")!).backgroundColor && !b.closest(".hctr") && s.backgroundColor !== "rgb(255, 255, 255)";
      if (filled) pri.push({ sel: sel(b), rightGap: Math.round(hr.right - b.getBoundingClientRect().right) });
    }
  }
  const priOut = [...document.querySelectorAll("main .content .btn.pri")].filter((b) => vis(b) && !inDialog(b)).map(sel);
  // ── 빈 곳(F): 나란히 놓인 칸(같은 줄 격자·가로 줄)의 아래 빈 높이
  const blanks: unknown[] = [];
  const filledBottom = (el: Element): number => {
    let b = el.getBoundingClientRect().top;
    for (const d of el.querySelectorAll("*")) {
      if (!vis(d) || d.children.length) continue;
      if (!(d.textContent || "").trim() && !d.matches("img,svg,input,select,button,canvas,i")) continue;
      b = Math.max(b, d.getBoundingClientRect().bottom);
    }
    return b;
  };
  for (const p of document.querySelectorAll("main .content *")) {
    const s = cs(p);
    if (!(s.display === "grid" || (s.display === "flex" && s.flexDirection.startsWith("row"))) || !vis(p) || p.closest("table") || p.matches("[data-flow]")) continue; // 흐름 단은 ui_probe2 flowChk
    const kids = [...p.children].filter(vis);
    if (kids.length < 2) continue;
    const rows = new Map<number, Element[]>();
    for (const k of kids) { const t = Math.round(k.getBoundingClientRect().top / 4); rows.set(t, [...(rows.get(t) ?? []), k]); }
    for (const row of rows.values()) {
      if (row.length < 2) continue;
      const hMax = Math.max(...row.map((k) => k.getBoundingClientRect().height));
      if (hMax < 160) continue;
      for (const k of row.filter((x) => !x.querySelector(":scope > .empty"))) { // 공용 빈 상태 표시(.empty)가 붙은 상자는 뺌(총괄 결정 msg_b381a217f346)
        const top = k.getBoundingClientRect().top, empty = top + hMax - filledBottom(k);
        if (empty > 120 && empty / hMax > 0.3) blanks.push({ sel: sel(k), parent: sel(p), empty: Math.round(empty), of: Math.round(hMax) });
      }
    }
  }
  // ── 글자 크기(T) · 글자 잘림 · 가로 넘침(즉시 불합격)
  const sizes: Record<string, number> = {}, small: unknown[] = [], clipped: unknown[] = [];
  for (const el of document.querySelectorAll("body *")) {
    if (inDialog(el) || !vis(el)) continue;
    const own = [...el.childNodes].some((n) => n.nodeType === 3 && (n.textContent || "").trim());
    if (!own) continue;
    const s = cs(el), f = px(s.fontSize);
    if (f === 0) continue; // 글자 크기 0 = 일부러 숨긴 글자(그려지지 않음)
    sizes[f] = (sizes[f] ?? 0) + 1;
    if (f <= 11) small.push({ sel: sel(el), px: f });
    const he = el as HTMLElement;
    const clip = ["hidden", "clip"].includes(s.overflowX) || s.textOverflow === "ellipsis";
    if (clip && he.scrollWidth > he.clientWidth + 1 && !["auto", "scroll"].includes(s.overflowX)) clipped.push({ sel: sel(el), sw: he.scrollWidth, cw: he.clientWidth });
  }
  const overflowX = Math.max(0, document.documentElement.scrollWidth - innerWidth);
  // 왼쪽 목록: 묶음 제목과 메뉴 줄의 글자 크기·굵기·색(구별되는가)
  const g0 = [...document.querySelectorAll("aside.side .grp")].find(vis), i0 = [...document.querySelectorAll("aside.side .item:not(.on)")].find(vis);
  const st = (el?: Element) => el ? { fs: px(cs(el).fontSize), fw: cs(el).fontWeight, color: cs(el).color, opacity: cs(el).opacity } : null;
  const sv = [...document.querySelectorAll("aside.side .s2 .item")].filter(vis).pop() ?? [...document.querySelectorAll("aside.side .item")].filter(vis).pop(), s3 = [...document.querySelectorAll("aside.side .s3, aside.side")].find(vis), sideEl = document.querySelector("aside.side");
  const side = { grp: st(g0), item: st(i0), /* 왼쪽 목록 빈 면(총괄 12-19 (4)): 가운데 마지막 줄 아래 ~ 아래 칸 위 / 판 높이 % */ blank: sv && s3 && sideEl && vis(sideEl) ? Math.round(((s3.matches(".s3") && vis(s3) ? s3.getBoundingClientRect().top : sideEl.getBoundingClientRect().bottom) - sv.getBoundingClientRect().bottom) / sideEl.getBoundingClientRect().height * 100) : 0,
    blankFrom: sv?.closest(".s2") ? "s2" : sv ? "item" : null /* 못 찾음(null)과 빈 면 0% 를 가름(총괄 msg_b2348ac9fcb9 5 · 6) */ };
  // 경로 글의 마지막 마디와 화면 제목
  const crumbEl = [...document.querySelectorAll("main .head .crumb")].find(vis), h1 = [...document.querySelectorAll("main .head h1")].find(vis);
  const crumb = { last: crumbEl ? words(crumbEl).split("›").pop()!.trim() : "", title: h1 ? words(h1) : "" };
  // 뜻을 알 수 없는 표시: 글자 없는 작은 색 점·막대(14px 이하) · 점 글자(●•◆■▲▼○◎)만 있는 것 — 범례·글자 이름표가 없으면 C 어긋남
  const marks: unknown[] = [];
  for (const el of document.querySelectorAll("header.top *, aside.side *, main *, dialog[open] *")) {
    if (inDialog(el) || !vis(el)) continue;
    const r = el.getBoundingClientRect(), t = words(el), s = cs(el);
    const filled = s.backgroundColor !== "rgba(0, 0, 0, 0)" && s.backgroundColor !== "transparent";
    const dotText = !!t && /^[●•◆■▲▼○◎·]+$/.test(t) && !el.children.length;
    if ((filled && !t && !el.children.length && r.width <= 14 && r.height <= 14 && r.width > 0) || dotText) marks.push({ sel: sel(el), why: dotText ? `점 글자 "${t}"` : `색 표시 ${Math.round(r.width)}×${Math.round(r.height)}` });
  }
  // 나란히 놓인 같은 이름의 칸(카드)들의 속 구성이 같은가(한 칸만 막대가 없는 것 같은)
  const sets: unknown[] = [];
  for (const p of document.querySelectorAll("main .content *")) {
    const kids = [...p.children].filter(vis);
    if (kids.length < 2 || p.closest("table")) continue;
    const cls = kids[0].className;
    if (!cls || typeof cls !== "string" || !kids.every((k) => k.className === cls)) continue;
    // 속 구성 = 보이는 자식 종류의 모임(같은 종류가 몇 개인지는 보지 않음 — 담는 칸(단)의 묶음 수 차이는 구성 차이가 아님)
    const sig = (k: Element) => [...new Set([...k.children].filter(vis).map((c) => c.tagName.toLowerCase() + "." + [...c.classList].join(".")))].join(" ");
    const sigs = [...new Set(kids.map(sig))];
    if (sigs.length > 1) sets.push({ sel: sel(p), cls, sigs });
  }
  // 같은 수(B): 제목 줄 글 · 고르기의 보이는 값 · 알약 · 숫자 카드 · 진행 판 · 카드 덧글에 나온 수(표 안은 뺌). 날짜·학년도·학년·학기처럼 이름의 일부인 수는 뺌
  const nums: unknown[] = [];
  const NUM_SRC: [string, string][] = [["제목 줄", "main .head .hrow :is(.hcount, .hchips > *, .note)"], ["고르기", "main select"], ["알약", "main :is(.chip, .qchips button, button.qc)"],
    ["숫자 카드", "main :is(.kpi .v, .kpi .s, .pg .pg-v, .pg .pg-s)"], ["카드 덧글", "main .card > .ch .note"]];
  for (const [src, css] of NUM_SRC) for (const el of document.querySelectorAll(css)) {
    // 자료의 고유 이름 표시(data-proper — 센터·반·학교·학생 이름)가 붙은 글은 수로 읽지 않음(총괄 msg_71a114c81294 · 그 글이 수 꼴이면 ui_probe2 properNum 이 잡음)
    if (!vis(el) || inDialog(el) || el.closest("table") || el.closest(".hctr") || el.closest("[data-proper]")) continue;
    const t = el.matches("select") ? ((el as HTMLSelectElement).selectedOptions[0]?.textContent ?? "").replace(/\s+/g, " ").trim() : [...el.querySelectorAll("[data-proper]")].reduce((x, q) => x.replace(words(q), " "), words(el));
    const clean = t.replace(/\d{1,4}-\d{1,2}(-\d{1,2})?/g, " ").replace(/\d+(?=\s*(학년도|학년|년|월|일|학기|차|회|시|분|등급|번째|위|과목))/g, " ");
    for (const m of clean.matchAll(/\d[\d,.]*/g)) nums.push({ n: m[0].replace(/,/g, "").replace(/\.$/, ""), src, sel: sel(el), text: t });
  }
  // 묶음 머리의 수(표의 묶음 줄 · 홈 할 일 묶음 머리): 이름표가 같은 수만 같은 수 규칙에 넣음(총괄 12-19 — 이름표가 다르면 서로 다른 것을 센 수)
  for (const el of document.querySelectorAll("main table tbody tr, main .ht-h")) {
    if (!vis(el) || inDialog(el) || (el.matches("tr") && (el as HTMLTableRowElement).cells.length !== 1)) continue;
    const t = words(el);
    for (const m of t.replace(/\d{1,4}-\d{1,2}(-\d{1,2})?/g, " ").matchAll(/\d[\d,.]*/g)) nums.push({ n: m[0].replace(/,/g, ""), src: "묶음 머리", sel: sel(el), text: t });
  }
  // 환경 알림(시험 환경 때문에 뜬 것 — AI 키 없음 등): 뜬 채로는 막힌 단추를 판정할 수 없음 → 잴 수 없음
  const env = [...document.querySelectorAll("main [data-ai-block], main [data-env], main .callout")].filter((el) => vis(el) && !inDialog(el) && (el.matches("[data-ai-block], [data-env]") || /키가 아직|서버 설정/.test(words(el))))
    .map((el) => ({ sel: sel(el), text: words(el) }));
  // 못 여는 주소의 안내 카드(shell/denied.ts — 없는 주소 · 권한 없음 · 안 연 메뉴): 재려던 화면이 아니므로 잴 수 없음
  const denied = [...document.querySelectorAll("main [data-testid=denied]")].filter((el) => vis(el) && !inDialog(el)).map((el) => ({ sel: sel(el), text: words(el) }));
  // 거름 묶음(B·A): 표·머리 제목 줄·창 밖의 고르기·찾기·켜고 끄기·거름 알약·탭이 머리/본문의 몇 덩이에 나뉘어 있나
  const fg = new Map<Element, string[]>();
  for (const el of document.querySelectorAll("main select, main input, main .qchips button, main button.qc, main [role=tab]")) {
    if (!vis(el) || inDialog(el) || el.closest("table, .hctr, .head .hrow, form, .card")) continue;
    if (el.matches("input[type=hidden], input[type=file]")) continue;
    let g: Element = el;
    while (g.parentElement && !g.parentElement.matches("main .head, main .content, main")) g = g.parentElement;
    fg.set(g, [...(fg.get(g) ?? []), sel(el)]);
  }
  const filters = [...fg].map(([g, l]) => ({ sel: sel(g), n: l.length, list: l.slice(0, 6) }));
  // 줄·띠(테두리나 바탕이 있는 상자, 본문 폭의 절반 넘게, 높이 24~120) 안의 한쪽 빈 폭(F) — 안쪽 끝 요소가 둘 이상인 것만
  const strips: unknown[] = [];
  const mainW = document.querySelector("main .content")?.getBoundingClientRect().width ?? innerWidth;
  for (const el of document.querySelectorAll("main *")) {
    if (!vis(el) || inDialog(el) || el.closest("table, button, a, select, .side")) continue;
    const s = cs(el);
    if (s.display === "inline" || s.display === "contents" || s.display === "table-row") continue;
    const r = el.getBoundingClientRect();
    if (r.width < mainW * 0.5 || r.height > 120 || r.height < 24) continue;
    const pbg = el.parentElement ? cs(el.parentElement).backgroundColor : "";
    const boxed = px(s.borderTopWidth) > 0 || (s.backgroundColor !== "rgba(0, 0, 0, 0)" && s.backgroundColor !== pbg);
    if (!boxed) continue;
    // 채운 자리 = 안쪽 끝 요소(글자 마디·누르는 것·고르기·입력칸·그림)의 자리를 합침 — 꽉 찬 빈 상자(flex:1)·display:contents 감싸개에 속지 않게
    const leaves = [...el.querySelectorAll("*")].filter((d) => vis(d) && (d.matches("button, a, select, input, textarea, img, svg") || ([...d.childNodes].some((n) => n.nodeType === 3 && (n.textContent || "").trim()) && !d.closest("button, a, select"))));
    if (leaves.length < 2) continue;
    const L = Math.min(...leaves.map((k) => k.getBoundingClientRect().left)), R = Math.max(...leaves.map((k) => k.getBoundingClientRect().right));
    const inL = r.left + px(s.paddingLeft) + px(s.borderLeftWidth), inR = r.right - px(s.paddingRight) - px(s.borderRightWidth), inW = inR - inL;
    if (inW <= 0) continue;
    strips.push({ sel: sel(el), left: Math.round(((L - inL) / inW) * 100), right: Math.round(((inR - R) / inW) * 100), w: Math.round(r.width) });
  }
  // 왼쪽 목록: 줄이 하나뿐인 묶음의 제목(B — 제목이 줄 하나를 되풀이)
  const sideOne = [...document.querySelectorAll("aside.side .sgrp")].filter((g) => vis(g) && g.querySelector(".grp") && [...g.querySelectorAll("a.item, .item")].filter(vis).length === 1)
    .map((g) => ({ sel: sel(g), title: words(g.querySelector(".grp")!) }));
  // 고르기 안 글자 잘림(즉시 불합격, 총괄 12-19): 고른 값 글자 폭이 고르기 안쪽 폭(양옆 안 여백 뺌)보다 넓으면
  const cv = document.createElement("canvas").getContext("2d")!;
  for (const el of document.querySelectorAll<HTMLSelectElement>("main select, aside select, header select")) {
    if (!vis(el) || inDialog(el)) continue;
    const s = cs(el), tx = (el.selectedOptions[0]?.textContent ?? "").trim();
    cv.font = `${s.fontWeight} ${s.fontSize} ${s.fontFamily}`;
    const need = Math.ceil(cv.measureText(tx).width), room = Math.floor(el.clientWidth - px(s.paddingLeft) - px(s.paddingRight));
    if (tx && need > room + 1) clipped.push({ sel: sel(el), sw: need, cw: room, what: "고르기" });
  }
  // 줄 안 정보와 그 줄의 누르는 것 사이 거리(총괄 12-19 (5)): 누르는 줄(글이 둘 이상인 링크·단추) · 누르는 것이 든 가로 줄(높이 64 아래)에서
  //   한 줄로 놓인 덩이(글 요소·누르는 것) 사이 가장 큰 틈. 표 · 머리 제목 줄 · 조건 줄은 뺌(따로 잼)
  const rowGaps: unknown[] = [];
  const unitsOf = (row: Element): DOMRect[] => {
    const us: DOMRect[] = [];
    for (const d of row.querySelectorAll("*")) {
      if (!vis(d)) continue;
      const own = [...d.childNodes].some((n) => n.nodeType === 3 && (n.textContent || "").trim());
      const ctl = d.matches("a[href], button, select, input") && d !== row;
      if (ctl || (own && !d.parentElement?.closest("a[href], button, select") ) || (own && d.parentElement?.closest("a[href], button") === row)) us.push(d.getBoundingClientRect());
    }
    return us;
  };
  for (const row of document.querySelectorAll("main a[href], main button, main li, main .row")) {
    if (!vis(row) || inDialog(row) || row.closest("table, .head, .cond, .qchips, .seg, [role=tablist]")) continue;
    const r = row.getBoundingClientRect();
    if (r.height > 64 || r.width < 300 || (!row.matches("a[href], button") && !row.querySelector("a[href], button"))) continue;
    const us = unitsOf(row).filter((u) => u.width > 0 && u.top < r.top + r.height / 2 + 12 && u.bottom > r.top + r.height / 2 - 12).sort((a, b) => a.left - b.left);
    if (us.length < 2) continue;
    let gap = 0;
    for (let i = 1; i < us.length; i++) gap = Math.max(gap, Math.round(us[i].left - Math.max(...us.slice(0, i).map((u) => u.right))));
    rowGaps.push({ sel: sel(row), gap });
  }
  // 화면에서 빈 면(총괄 12-19 (8)): 본문 내용의 맨 아래에서 창 아래 끝까지 빈 높이(본문이 창보다 짧을 때만)
  const ct = document.querySelector("main .content");
  let screenBlank = 0;
  if (ct && document.documentElement.scrollHeight <= innerHeight + 1) {
    let bottom = ct.getBoundingClientRect().top;
    for (const d of ct.querySelectorAll("*")) if (vis(d) && !d.children.length && ((d.textContent || "").trim() || d.matches("img,svg,input,select,button,canvas"))) bottom = Math.max(bottom, d.getBoundingClientRect().bottom);
    const top = ct.getBoundingClientRect().top;
    screenBlank = Math.round(((innerHeight - bottom) / Math.max(1, innerHeight - top)) * 100);
  }
  // 같은 줄 고르기 칸 폭 가짓수(총괄 12-19 (10)): 조건 줄 · 머리의 고르기를 줄(같은 높이)마다 묶어 폭이 몇 가지인지
  const selRows = new Map<number, Set<number>>();
  for (const el of document.querySelectorAll("main .cond select, main .head select")) {
    if (!vis(el) || el.closest(".hctr")) continue;
    const r = el.getBoundingClientRect(), k = Math.round(r.top / 8); (selRows.get(k) ?? selRows.set(k, new Set()).get(k)!).add(Math.round(r.width));
  }
  const selWidths = [...selRows.values()].filter((ws) => ws.size > 1).map((ws) => [...ws]);
  // 보는 사람에 맞지 않는 말 · 찍은 화면에 남은 올림 · 초점 꼴 · 세로 잘림 · 위 띠 링크 자리는 ui_probe3.ts
  return { w: innerWidth, side, hasCenter: !!document.querySelector("main .head .hctr"), crumb, marks, sets, controls, nameless, looksPress, texts, hrefs, tables, pri, priOut, blanks, sizes, small, clipped, overflowX,
    nums, env, denied, filters, strips, sideOne, rowGaps, screenBlank, selWidths };
}
