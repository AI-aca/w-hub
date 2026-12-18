// 화면 점수표(항목 117 — 기준 A~G 를 기계로 잼)의 측정 함수: 실제 브라우저에 그려진 화면의 계산된 값을 모은다(소스 규칙을 읽지 않는다).
//   page.evaluate(uiProbe) 로 페이지 안에서 돈다 — 바깥 이름을 쓰지 않는다. 점수 계산은 tools/ui-score-calc.mjs.
//   모으는 것: 누르는 것·고르기·알약의 모양(A) · 머리·카드·안내의 글자와 갈 곳(B) · 글자 없는 누르는 것·눌리는 듯한 것(C) ·
//   표 칸마다 머리·내용 맞춤(D) · 머리의 채운 단추(E) · 빈 곳·칸 사이 간격(F) · 글자 크기(T) · 가로 넘침·글자 잘림(즉시 불합격).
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
  const inDialog = (el: Element) => !!el.closest("dialog");
  const ACT = "a[href],button,select,input,textarea,label,summary,[role=button],[role=tab],[tabindex]";
  const words = (el: Element) => {
    // 보이는 글자만(CSS 로 숨긴 글자는 빼고). 그림(svg)은 글자가 없다
    return ((el as HTMLElement).innerText ?? el.textContent ?? "").replace(/\s+/g, " ").trim();
  };
  const hasWord = (s: string) => /[가-힣A-Za-z0-9]/.test(s);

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
    const s = cs(el), k = kindOf(el);
    const r = el.getBoundingClientRect();
    const dis = (el as HTMLButtonElement).disabled === true || el.getAttribute("aria-disabled") === "true";
    controls.push({ kind: k, sel: sel(el), dis, h: Math.round(r.height), radius: px(s.borderTopLeftRadius), fs: px(s.fontSize), fw: s.fontWeight,
      color: s.color, bg: s.backgroundColor, border: px(s.borderTopWidth) ? s.borderTopColor : "none", opacity: s.opacity, cursor: s.cursor });
  }
  for (const el of document.querySelectorAll("a[href], button, [role=button], [role=tab], summary")) {
    if (!vis(el) || inDialog(el)) continue;
    const w = words(el);
    if (!hasWord(w)) nameless.push({ sel: sel(el), zone: zone(el), text: (el.textContent || "").trim().slice(0, 8), aria: el.getAttribute("aria-label") || "" });
  }
  for (const el of document.querySelectorAll(".chip, .qchip")) {
    if (!vis(el) || inDialog(el)) continue;
    const s = cs(el), r = el.getBoundingClientRect();
    controls.push({ kind: el.closest("a,button") || el.matches("button") ? "chip-btn" : "chip", sel: sel(el), dis: false, h: Math.round(r.height), radius: px(s.borderTopLeftRadius), fs: px(s.fontSize), fw: s.fontWeight,
      color: s.color, bg: s.backgroundColor, border: "none", opacity: s.opacity, cursor: s.cursor });
  }
  // 눌리지 않는데 눌리는 듯한 것: 손가락 커서 · 머리 제목 줄의 채운 알약(누르는 것이 아닌데 옆 누르는 알약과 같은 꼴)
  const looksPress: unknown[] = [];
  for (const el of document.querySelectorAll("main *")) {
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
    const b = textRect(c), r = c.getBoundingClientRect(), s = cs(c);
    if (!b.width) return "";
    const l = b.left - (r.left + px(s.paddingLeft)), rt = r.right - px(s.paddingRight) - b.right;
    if (Math.abs(l - rt) <= 6) return "center";
    return l < rt ? "left" : "right";
  };
  const tables: unknown[] = [];
  for (const t of document.querySelectorAll<HTMLTableElement>("main table")) {
    if (!vis(t) || inDialog(t) || t.closest(".rp-page") || t.matches(".rp-t")) continue;
    const head = t.tHead?.rows[t.tHead.rows.length - 1];
    if (!head) continue;
    const n = head.cells.length;
    const body = [...t.tBodies].flatMap((b) => [...b.rows]).filter((r) => r.cells.length === n && vis(r));
    const cols = [];
    let vl = 0, vcolor = "";
    const lo: number[] = [], hi: number[] = [];
    for (let i = 0; i < n; i++) {
      const th = head.cells[i];
      const al: Record<string, number> = {};
      let l = Infinity, r = -Infinity, wrap = false, multi = 0;
      for (const row of body) {
        const c = row.cells[i];
        if (c.hasAttribute("data-wrap")) wrap = true;
        const a = alignOf(c);
        if (a) al[a] = (al[a] ?? 0) + 1;
        const b = textRect(c);
        if (b.width) { l = Math.min(l, b.left); r = Math.max(r, b.right); }
        if (b.width && b.bottom - b.top > px(cs(c).fontSize) * 2.2) multi++; // 한 칸 안에 글이 두 줄 이상
        if (i < n - 1 && px(cs(c).borderRightWidth) > 0) { vl++; vcolor = cs(c).borderRightColor; }
      }
      lo.push(l); hi.push(r);
      const td = Object.entries(al).sort((a, b) => b[1] - a[1]);
      cols.push({ i, head: words(th), thAlign: alignOf(th) || (th.textContent?.trim() ? "" : "empty"), tdAlign: td[0]?.[0] ?? "", tdMixed: td.length > 1 ? al : null, wrap, multi });
    }
    const gaps: number[] = [];
    for (let i = 1; i < n; i++) if (isFinite(lo[i]) && isFinite(hi[i - 1])) gaps.push(Math.round(lo[i] - hi[i - 1]));
    const box = t.closest(".tbox, .gridwrap") ?? t.parentElement!;
    const br = box.getBoundingClientRect();
    const right = Math.max(...hi.filter(isFinite));
    const tdh = body.slice(0, 20).map((r) => Math.round(r.getBoundingClientRect().height));
    const hs = cs(head.cells[0]);
    tables.push({ sel: sel(t), kind: t.matches(".g") ? "g" : "t", rows: body.length, thH: Math.round(head.getBoundingClientRect().height), tdH: tdh,
      thStyle: `${px(hs.fontSize)}/${hs.fontWeight}/${hs.color}/${hs.backgroundColor}`, vlines: vl, vcolor, cols, gaps,
      blankRight: br.width > 0 && isFinite(right) ? Math.round(((br.right - right) / br.width) * 100) : 0, boxW: Math.round(br.width) });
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
    if (!(s.display === "grid" || (s.display === "flex" && s.flexDirection.startsWith("row"))) || !vis(p) || p.closest("table")) continue;
    const kids = [...p.children].filter(vis);
    if (kids.length < 2) continue;
    const rows = new Map<number, Element[]>();
    for (const k of kids) { const t = Math.round(k.getBoundingClientRect().top / 4); rows.set(t, [...(rows.get(t) ?? []), k]); }
    for (const row of rows.values()) {
      if (row.length < 2) continue;
      const hMax = Math.max(...row.map((k) => k.getBoundingClientRect().height));
      if (hMax < 160) continue;
      for (const k of row) {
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
  const side = { grp: st(g0), item: st(i0) };
  const hasCenter = !!document.querySelector("main .head .hctr");
  // 경로 글의 마지막 마디와 화면 제목
  const crumbEl = [...document.querySelectorAll("main .head .crumb")].find(vis), h1 = [...document.querySelectorAll("main .head h1")].find(vis);
  const crumb = { last: crumbEl ? words(crumbEl).split("›").pop()!.trim() : "", title: h1 ? words(h1) : "" };
  // 뜻을 알 수 없는 표시: 글자 없는 작은 색 점·막대(14px 이하) · 점 글자(●•◆■▲▼○◎)만 있는 것 — 범례·글자 이름표가 없으면 C 어긋남
  const marks: unknown[] = [];
  for (const el of document.querySelectorAll("header.top *, aside.side *, main *")) {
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
    const sig = (k: Element) => [...k.children].filter(vis).map((c) => c.tagName.toLowerCase() + "." + [...c.classList].join(".")).join(" ");
    const sigs = [...new Set(kids.map(sig))];
    if (sigs.length > 1) sets.push({ sel: sel(p), cls, sigs });
  }
  return { w: innerWidth, side, hasCenter, crumb, marks, sets, controls, nameless, looksPress, texts, hrefs, tables, pri, priOut, blanks, sizes, small, clipped, overflowX };
}
