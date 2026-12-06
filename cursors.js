(() => {
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) {
    document.documentElement.classList.remove("is-preparing");
    return;
  }

  const TAU = Math.PI * 2;
  const BASE_ANGLE = Math.atan2(-1, -1);
  const clamp = (v, a, b) => Math.min(Math.max(v, a), b);
  const gauss = () =>
    Math.sqrt(-2 * Math.log(Math.random() || 1e-9)) * Math.cos(TAU * Math.random());
  const noise = (mean = 95) => Math.exp(Math.log(mean) + 0.35 * gauss());
  const ease = (t) => {
    const u = t ** 0.86;
    return u * u * u * (10 - 15 * u + 6 * u * u);
  };
  const easeInOut = (t) => 0.5 - Math.cos(Math.PI * t) / 2;

  const SPEED = 0.52;
  const duration = (dist, min, k = SPEED) =>
    (120 + 140 * Math.log2(dist / Math.max(min, 6) + 1)) * k;

  const COLORS = ["pink", "violet", "blue", "amber", "emerald", "rose"];
  const NAMES = [
    "布丁",
    "奶糖",
    "抹茶",
    "团子",
    "可可",
    "麻薯",
    "桃桃",
    "苏打",
    "红豆",
    "栗子",
    "青提",
    "芝士",
  ];

  const ICONS = {
    arrow: '<path class="body" d="M2 2L14 6.7L8.7 8.7L6.7 14Z"/>',
    cross:
      '<path class="rim" d="M8 2.5V13.5M2.5 8H13.5"/><circle class="rim" cx="8" cy="8" r="2.8"/>' +
      '<path class="ink" d="M8 2.5V13.5M2.5 8H13.5"/><circle class="ink" cx="8" cy="8" r="2.8"/>',
    ibeam:
      '<path class="rim" d="M6 2.5H10M6 13.5H10M8 2.5V13.5"/>' +
      '<path class="ink" d="M6 2.5H10M6 13.5H10M8 2.5V13.5"/>',
    resize:
      '<path class="rim" d="M4 4L12 12M4 4V7.5M4 4H7.5M12 12V8.5M12 12H8.5"/>' +
      '<path class="ink" d="M4 4L12 12M4 4V7.5M4 4H7.5M12 12V8.5M12 12H8.5"/>',
    pen: '<path class="body" d="M2 14L3.3 10L10.6 2.7L13.3 5.4L6 12.7Z"/>',
  };
  const HOTSPOT = {
    arrow: { x: 2, y: 2 },
    cross: { x: 8, y: 8 },
    ibeam: { x: 8, y: 8 },
    resize: { x: 8, y: 8 },
    pen: { x: 2, y: 14 },
  };

  const rectStore = new WeakMap();
  const ctmStore = new WeakMap();
  const caretStore = new WeakMap();
  const fontStore = new WeakMap();
  let epoch = 0;
  let viewX = 0;
  let viewY = 0;

  function refreshView() {
    if (scrollX === viewX && scrollY === viewY) return;
    viewX = scrollX;
    viewY = scrollY;
    epoch++;
  }

  function memoOf(store, key, build) {
    refreshView();
    const hit = store.get(key);
    if (hit && hit.epoch === epoch) return hit.value;
    const value = build(key);
    store.set(key, { epoch, value });
    return value;
  }

  function cachedRect(el) {
    return memoOf(rectStore, el, (node) => node.getBoundingClientRect());
  }

  function cachedCtm(el) {
    return memoOf(ctmStore, el, (node) => node.getScreenCTM());
  }

  function measureCaret(leaf) {
    const node = leaf.el.firstChild;
    if (!node || node.nodeType !== 3) return null;
    const range = document.createRange();
    const firsts = [];
    const lasts = [];
    for (let i = 0; i < node.length; i++) {
      range.setStart(node, i);
      range.setEnd(node, i + 1);
      const rects = range.getClientRects();
      firsts.push(rects.length ? rects[0] : null);
      lasts.push(rects.length ? rects[rects.length - 1] : null);
    }
    return { firsts, lasts, fallback: leaf.el.getBoundingClientRect() };
  }

  function cachedCaret(leaf) {
    return memoOf(caretStore, leaf, measureCaret);
  }

  function cachedFont(el) {
    return memoOf(fontStore, el, (node) => {
      const cs = getComputedStyle(node);
      return {
        family: cs.fontFamily,
        size: cs.fontSize,
        weight: cs.fontWeight,
        spacing: cs.letterSpacing,
      };
    });
  }

  function resolve(target) {
    if (!target) return { x: 0, y: 0 };
    if ("at" in target) return target.at;
    if ("get" in target) return target.get();
    const r = cachedRect(target.el);
    return {
      x: r.left + r.width * target.fx + (target.dx ?? 0),
      y: r.top + r.height * target.fy + (target.dy ?? 0),
    };
  }

  function offsetTarget(target, dx, dy) {
    if ("el" in target) return { ...target, dx: (target.dx ?? 0) + dx, dy: (target.dy ?? 0) + dy };
    if ("at" in target) return { at: { x: target.at.x + dx, y: target.at.y + dy } };
    return {
      get: () => {
        const p = target.get();
        return { x: p.x + dx, y: p.y + dy };
      },
    };
  }

  const events = [];
  const drivers = [];
  let rafId = 0;
  let activeJob = null;

  function kick() {
    if (!rafId) rafId = requestAnimationFrame(tick);
  }

  function at(t, fn) {
    const item = { t, fn, job: activeJob };
    events.push(item);
    if (activeJob) activeJob.events.add(item);
    kick();
  }

  function drive(t0, t1, fn) {
    const item = { t0, t1, fn, job: activeJob };
    drivers.push(item);
    if (activeJob) activeJob.drivers.add(item);
    kick();
  }

  function tick(now) {
    rafId = 0;
    for (let i = events.length - 1; i >= 0; i--) {
      const e = events[i];
      if (e.t > now) continue;
      events.splice(i, 1);
      if (e.job) e.job.events.delete(e);
      e.fn();
    }
    for (let i = drivers.length - 1; i >= 0; i--) {
      const d = drivers[i];
      if (now < d.t0) continue;
      const p = Math.min((now - d.t0) / Math.max(d.t1 - d.t0, 1), 1);
      d.fn(p, now);
      if (p >= 1) {
        drivers.splice(i, 1);
        if (d.job) d.job.drivers.delete(d);
      }
    }
    step(now);
    if (events.length || drivers.length || pool.length || leaving.length || orbit) kick();
  }

  const pool = [];
  const leaving = [];
  const idle = new Map();
  let handLayer = null;
  let index = 0;
  let orbit = null;

  class Hand {
    constructor(position, free) {
      this.color = COLORS[index % COLORS.length];
      this.el = document.createElement("i");
      this.el.className = `rv-hand k-${this.color}`;
      this.icon = document.createElement("span");
      this.icon.className = "rv-icon";
      const tag = document.createElement("span");
      tag.className = "rv-tag";
      tag.textContent = NAMES[index % NAMES.length];
      tag.style.rotate = `${(Math.random() - 0.5) * 9}deg`;
      this.el.append(this.icon, tag);
      handLayer.append(this.el);
      index++;

      this.acts = [];
      this.pos = position;
      this.at = { at: position };
      this.free = free;
      this.tool = null;
      this.down = false;
      this.aim = false;
      this.heading = BASE_ANGLE;
      this.setTool("arrow");
      this.place(position);
    }

    setTool(tool) {
      if (tool === this.tool) return;
      this.tool = tool;
      this.icon.innerHTML = `<svg viewBox="0 0 16 16">${ICONS[tool]}</svg>`;
      this.el.dataset.tool = tool;
      const hot = HOTSPOT[tool];
      this.icon.style.transformOrigin = `${hot.x}px ${hot.y}px`;
    }

    place(p) {
      const hot = HOTSPOT[this.tool ?? "arrow"];
      const dx = p.x - this.pos.x;
      const dy = p.y - this.pos.y;
      if (!this.aim) {
        this.heading = BASE_ANGLE;
      } else if (dx * dx + dy * dy > 0.64) {
        const want = Math.atan2(dy, dx);
        this.heading +=
          Math.atan2(Math.sin(want - this.heading), Math.cos(want - this.heading)) * 0.25;
      }
      this.pos = p;
      const rotate = this.tool === "arrow" ? this.heading - BASE_ANGLE : 0;
      this.el.style.transform = `translate(${p.x - hot.x}px, ${p.y - hot.y}px)`;
      this.icon.style.rotate = rotate ? `${rotate}rad` : "";
    }

    setDown(down) {
      if (down === this.down) return;
      this.down = down;
      this.el.classList.toggle("is-down", down);
    }

    update(t, resolveTarget) {
      while (this.acts.length > 1 && this.acts[0].t1 < t) this.acts.shift();
      const act = this.acts.find((a) => t < a.t1) ?? this.acts.at(-1);
      if (!act) return;

      this.setTool(act.tool);
      this.setDown(!!act.down && t >= act.t0 && t < act.t1);
      this.aim = !!act.aim && t >= act.t0 && t < act.t1;

      if (act.path) {
        const p = clamp((t - act.t0) / Math.max(act.t1 - act.t0, 1), 0, 1);
        const p2 = act.path(p, t);
        if (p2) return this.place(p2);
      }

      const p = clamp((t - act.t0) / Math.max(act.t1 - act.t0, 1), 0, 1);
      const from = resolveTarget(act.from);
      const to = resolveTarget(act.to);
      const e = act.ease ? act.ease(p) : ease(p);
      const dx = to.x - from.x;
      const dy = to.y - from.y;
      const bow = (act.bow ?? 0) * Math.sin(Math.PI * e);
      this.place({ x: from.x + dx * e - dy * bow, y: from.y + dy * e + dx * bow });
    }
  }

  function capacity() {
    return Math.round(clamp((innerWidth * innerHeight) / 110000, 4, 14));
  }

  function nearestEdge(p) {
    const d = [p.x, innerWidth - p.x, p.y, innerHeight - p.y];
    const i = d.indexOf(Math.min(...d));
    const x = clamp(p.x, 0, innerWidth);
    const y = clamp(p.y, 0, innerHeight);
    return [
      { x: -40, y },
      { x: innerWidth + 40, y },
      { x, y: -40 },
      { x, y: innerHeight + 40 },
    ][i];
  }

  function pick(point, earliest) {
    const now = performance.now();
    let best = null;
    let bestAt = Infinity;
    for (const hand of pool) {
      const at = resolve(hand.at);
      const t = Math.max(
        Math.max(hand.free, now) + duration(Math.hypot(point.x - at.x, point.y - at.y), 24),
        earliest,
      );
      if (t < bestAt) {
        best = hand;
        bestAt = t;
      }
    }
    const cost = pool.length < capacity() ? 120 : pool.length < capacity() + 6 ? 450 : Infinity;
    if (cost < Infinity) {
      const edge = nearestEdge(point);
      const t = Math.max(
        now + duration(Math.hypot(point.x - edge.x, point.y - edge.y), 24),
        earliest,
      );
      if (!best || t + cost < bestAt) {
        const hand = new Hand(edge, now);
        pool.push(hand);
        if (activeJob) activeJob.hands.add(hand);
        return hand;
      }
    }
    return best;
  }

  const EXIT_FAN = [-Math.PI / 3, -Math.PI / 9, Math.PI / 9, Math.PI / 3];
  let exitSeq = 0;

  function exitTo(hand, now) {
    const p = hand.pos;
    const outward = Math.atan2(p.y - innerHeight / 2, p.x - innerWidth / 2);
    const slot = exitSeq++ % EXIT_FAN.length;
    const angle = outward + EXIT_FAN[slot] + (Math.random() - 0.5) * 0.16;
    const reach = Math.max(innerWidth, innerHeight) + 120;
    const target = { x: p.x + Math.cos(angle) * reach, y: p.y + Math.sin(angle) * reach };
    const end = now + duration(reach, 40) * 2.2;
    hand.acts = [
      {
        t0: now,
        t1: end,
        from: { at: p },
        to: { at: target },
        tool: "arrow",
        bow: 0.05 * (Math.random() < 0.5 ? -1 : 1),
      },
    ];
    leaving.push({ hand, gone: end + 50 });
  }

  function wander(hand, state, now) {
    if (now < state.next) return;
    state.next = now + 1200 + Math.random() * 1400;
    if (Math.random() > 0.2) return;
    const a = Math.random() * TAU;
    const r = 18 + Math.random() * 42;
    hand.at = { at: hand.pos };
    const to = { at: { x: hand.pos.x + Math.cos(a) * r, y: hand.pos.y + Math.sin(a) * r } };
    hand.acts.push({
      t0: now,
      t1: now + 700 + Math.random() * 400,
      from: hand.at,
      to,
      tool: "arrow",
      bow: 0.12,
    });
    hand.at = to;
    hand.free = hand.acts.at(-1).t1;
  }

  function stroke(hand, target, start, minDist, tool = "arrow") {
    const now = performance.now();
    const from = resolve(hand.at);
    const to = resolve(target);
    const dist = Math.hypot(to.x - from.x, to.y - from.y);
    if (dist < 2) return start;

    const curve = (Math.random() < 0.75 ? 1 : -0.6) * (0.02 + Math.random() * 0.05);
    const perp = Math.min(dist * 0.04, 18) * (Math.random() - 0.5);
    const ux = (to.x - from.x) / dist;
    const uy = (to.y - from.y) / dist;
    const ox = -ux * dist * curve - uy * perp;
    const oy = -uy * dist * curve + ux * perp;
    const mid = offsetTarget(target, ox, oy);
    const bow = (Math.random() < 0.5 ? -1 : 1) * (0.03 + Math.random() * 0.05);

    const depart = Math.max(hand.free, now, start - duration(dist, minDist) * 1.2);
    const arrive = depart + duration(dist, minDist);
    hand.acts.push({ t0: depart, t1: arrive, from: hand.at, to: mid, tool: "arrow", bow });
    if (Math.hypot(ox, oy) < 1.5) {
      hand.at = target;
      hand.free = arrive;
      return arrive;
    }
    const settle = arrive + duration(Math.hypot(ox, oy), minDist) * 0.8;
    hand.acts.push({ t0: arrive, t1: settle, from: mid, to: target, tool, bow: bow * 0.3 });
    hand.at = target;
    hand.free = settle;
    return settle;
  }

  function press(hand, t0, t1, tool, down = false) {
    hand.acts.push({ t0, t1, from: hand.at, to: hand.at, tool, down });
    hand.free = Math.max(hand.free, t1);
  }

  function glide(hand, target, t0, t1, tool, down = false, easeFn) {
    hand.acts.push({ t0, t1, from: hand.at, to: target, tool, down, ease: easeFn, bow: 0 });
    hand.at = target;
    hand.free = Math.max(hand.free, t1);
  }

  function makeFrame(layer) {
    const box = document.createElement("div");
    box.className = "rv-frame";
    box.style.display = "none";
    for (const cls of ["tl", "tr", "bl", "br"]) {
      const handle = document.createElement("i");
      handle.className = cls;
      box.append(handle);
    }
    const badge = document.createElement("span");
    badge.className = "rv-badge";
    box.append(badge);
    layer.append(box);
    return { box, badge };
  }

  function placeFrame(box, base, x, y, w, h) {
    box.style.cssText = `display:block;left:${x - base.left}px;top:${y - base.top}px;width:${w}px;height:${h}px`;
  }

  function fadeOut(el) {
    el.classList.add("rv-leaving");
    setTimeout(() => el.remove(), 800);
  }

  function drawFrame(section, el, start) {
    const layer = layers.get(section);
    const rect = cachedRect(el);
    if (!rect.width && !rect.height) {
      at(start, () => el.classList.remove("rv-hidden"));
      return start;
    }

    const spec = { el, fx: 0, fy: 0 };
    const hand = pick(resolve(spec), start);
    const reach = stroke(hand, spec, start, Math.min(rect.width, rect.height, 48), "cross");
    const grow0 = Math.max(reach + noise(), start);
    const grow1 =
      grow0 +
      clamp(
        Math.max(170 + 105 * Math.log2(Math.hypot(rect.width, rect.height) / 24 + 1), 260),
        260,
        700,
      );

    press(hand, reach, grow0, "cross");
    glide(hand, { el, fx: 1, fy: 1 }, grow0, grow1, "cross", true, ease);
    press(hand, grow1, grow1 + 70, "cross");

    const label = el.dataset.frame || "";
    const { box, badge } = makeFrame(layer);
    const boxW = Math.round(rect.width);
    const boxH = Math.round(rect.height);
    drive(grow0, grow1, (p) => {
      const k = ease(p);
      const r = cachedRect(el);
      placeFrame(box, cachedRect(section), r.left, r.top, r.width * k, r.height * k);
      const w = Math.round(boxW * k);
      const h = Math.round(boxH * k);
      const text = label ? `${label} ${w} × ${h}` : `${w} × ${h}`;
      if (badge.textContent !== text) badge.textContent = text;
    });
    const group = el.closest("[data-frame-group]");
    if (group) {
      at(grow0, () => {
        if (!group.classList.contains("rv-hidden")) return;
        group.classList.remove("rv-hidden");
        group.classList.add("rv-arrive");
        group.addEventListener("animationend", () => group.classList.remove("rv-arrive"), {
          once: true,
        });
      });
    }

    at(grow1, () => {
      el.classList.remove("rv-hidden");
      el.classList.add("rv-arrive");
      el.addEventListener("animationend", () => el.classList.remove("rv-arrive"), { once: true });
    });
    at(grow1 + 420 + Math.random() * 160, () => fadeOut(box));
    return grow1;
  }

  const KEY_ROWS = ["qwertyuiop", "asdfghjkl", "zxcvbnm", "1234567890"];

  function neighborKey(ch, text) {
    const low = ch.toLowerCase();
    for (const row of KEY_ROWS) {
      const i = row.indexOf(low);
      if (i < 0) continue;
      const j = i === 0 ? 1 : i === row.length - 1 ? i - 1 : i + (Math.random() < 0.5 ? -1 : 1);
      return ch === low ? row[j] : row[j].toUpperCase();
    }
    if (/[\u4e00-\u9fff]/.test(ch)) {
      const choices = text.filter((c) => c !== ch && /[\u4e00-\u9fff]/.test(c));
      return choices.length ? choices[Math.floor(Math.random() * choices.length)] : null;
    }
    return null;
  }

  function typingPlan(chars, base, allowTypos) {
    const delay = (i) => {
      if (chars[i] === "") return 0;
      const prev = chars[i - 1] ?? " ";
      let d = Math.exp(Math.log(base) + 0.35 * gauss());
      if (/\s/.test(prev)) d *= 1.5;
      if (/[,.;:!?，。；：！？、]/.test(prev)) d *= 1.9;
      if (/[A-Z]/.test(chars[i])) d *= 1.2;
      return d;
    };

    const plan = [];
    let t = 0;
    let typoUsed = false;
    for (let i = 0; i < chars.length; i++) {
      const typo =
        allowTypos && !typoUsed && i > 1 && i < chars.length - 4 && Math.random() < 1 / 60
          ? neighborKey(chars[i], chars)
          : null;
      if (typo) {
        typoUsed = true;
        let cur = typo;
        t += delay(i);
        plan.push({ t, n: i, extra: cur });
        for (let k = 1; k <= 1 + Math.floor(Math.random() * 2); k++) {
          cur += chars[i + k];
          t += delay(i + k);
          plan.push({ t, n: i, extra: cur });
        }
        t += 240 + Math.random() * 220;
        while (cur) {
          cur = Array.from(cur).slice(0, -1).join("");
          t += 70 + Math.random() * 40;
          plan.push({ t, n: i, extra: cur });
        }
        t += 110;
      }
      t += delay(i);
      plan.push({ t, n: i + 1, extra: "" });
    }
    const scale = clamp(t / 1200, 1, 4);
    return plan.map((p) => ({ ...p, t: p.t / scale }));
  }

  const highlighter = "highlights" in CSS ? new Highlight() : null;
  if (highlighter) CSS.highlights.set("rv-untyped", highlighter);

  function makeLeaf(el) {
    const text = el.textContent ?? "";
    const chars = Array.from(text);
    if (!text.trim() || !chars.length || el.children.length) return null;
    const leaf = { el, chars, shown: 0, mode: highlighter ? "highlight" : "clip" };
    if (highlighter) {
      leaf.range = document.createRange();
      leaf.range.selectNodeContents(el);
      highlighter.add(leaf.range);
    } else {
      el.style.clipPath = "inset(0 100% 0 0)";
    }
    return leaf;
  }

  function show(leaf, n) {
    n = clamp(n, 0, leaf.chars.length);
    if (n === leaf.shown) return;
    leaf.shown = n;
    const done = n >= leaf.chars.length;
    if (leaf.mode === "highlight") {
      if (done) highlighter.delete(leaf.range);
      else leaf.range.setStart(leaf.el.firstChild, n);
    } else {
      leaf.el.style.clipPath = done ? "" : `inset(0 ${(1 - n / leaf.chars.length) * 100}% 0 0)`;
    }
  }

  function caretPoint(leaf) {
    const data = cachedCaret(leaf);
    if (!data) return leaf.el.getBoundingClientRect();
    const { firsts, lasts, fallback } = data;
    const n = Math.min(leaf.shown, firsts.length);
    if (n >= firsts.length) {
      const last = lasts[lasts.length - 1];
      if (!last) return fallback;
      return { left: last.right - 1, top: last.top, height: last.height };
    }
    const rect = firsts[n];
    if (!rect) return fallback;
    return { left: rect.left, top: rect.top, height: rect.height };
  }

  function updateSlip(slip, section, leaf, step, active) {
    const extra = active ? (step?.extra ?? "") : "";
    if (!extra) {
      slip.style.display = "none";
      return;
    }
    const node = leaf.el.firstChild;
    const data = node && node.nodeType === 3 ? cachedCaret(leaf) : null;
    const rect = data ? data.firsts[Math.min(step.n, node.length - 1)] : null;
    if (!rect) {
      slip.style.display = "none";
      return;
    }
    const font = cachedFont(node.parentElement);
    const box = cachedRect(section);
    slip.textContent = extra;
    slip.style.cssText =
      `display:block;left:${rect.left - box.left}px;top:${rect.top - box.top}px;` +
      `height:${rect.height}px;line-height:${rect.height}px;font-family:${font.family};` +
      `font-size:${font.size};font-weight:${font.weight};letter-spacing:${font.spacing}`;
  }

  function typeOut(section, leaf, start) {
    const layer = layers.get(section);
    const point = () => {
      const r = caretPoint(leaf);
      return { x: r.left, y: r.top + r.height / 2 };
    };
    const begin = { get: point };
    const first = { at: point() };
    const hand = pick(point(), start);
    const reach = stroke(hand, first, start, 20, "ibeam");
    const hover = Math.max(reach + noise(), start);
    press(hand, reach, hover, "ibeam");
    const down = hover + 90;
    press(hand, hover, down, "ibeam", true);

    const think = 240;
    const plan = typingPlan(leaf.chars, 44, true);
    const total = down + think + (plan.at(-1)?.t ?? 0) + 120;

    const slip = document.createElement("span");
    slip.className = "rv-slip";
    slip.style.display = "none";
    layer.append(slip);

    hand.acts.push({ t0: down, t1: total, from: first, to: begin, tool: "ibeam", bow: 0 });
    hand.at = begin;
    hand.free = total;

    drive(down, total, (p, now) => {
      const local = now - down - think;
      let i = -1;
      while (i + 1 < plan.length && plan[i + 1].t <= local) i++;
      const step = plan[i];
      show(leaf, p < 1 ? (step?.n ?? 0) : leaf.chars.length);
      updateSlip(slip, section, leaf, step, p < 1);
    });

    press(hand, total, total + 80, "ibeam");
    at(total, () => slip.remove());
    return total + 80;
  }

  function drawGuide(section, guide, start) {
    const layer = layers.get(section);
    const line = document.createElement("i");
    line.className = guide.across ? "rv-guide rv-across" : "rv-guide";
    layer.append(line);

    const hand = pick(resolve(guide.from), start);
    const reach = stroke(hand, guide.from, start, 10, "cross");
    const grow0 = reach + noise();
    const from = resolve(guide.from);
    const to = resolve(guide.to);
    const grow1 = grow0 + duration(Math.hypot(to.x - from.x, to.y - from.y), 40) * 1.25;

    press(hand, reach, grow0, "cross");
    glide(hand, guide.to, grow0, grow1, "cross", true, ease);
    press(hand, grow1, grow1 + 70, "cross");

    drive(grow0, grow1, () => {
      const a = resolve(guide.from);
      const b = hand.pos;
      const r = cachedRect(section);
      const dpr = devicePixelRatio || 1;
      const snap = (v) => Math.round(v * dpr) / dpr;
      line.style.cssText = guide.across
        ? `display:block;top:${snap(a.y) - r.top}px;left:${snap(a.x) - r.left}px;width:${Math.max(b.x - a.x, 0)}px`
        : `display:block;left:${snap(a.x) - r.left}px;top:${snap(a.y) - r.top}px;height:${Math.max(b.y - a.y, 0)}px`;
    });
    at(grow1, () => {
      const a = resolve(guide.from);
      const r = cachedRect(section);
      const dpr = devicePixelRatio || 1;
      const snap = (v) => Math.round(v * dpr) / dpr;
      line.style.cssText = guide.across
        ? `display:block;top:${snap(a.y) - r.top}px`
        : `display:block;left:${snap(a.x) - r.left}px`;
      line.classList.add("is-full");
    });
    at(grow1 + 1500, () => fadeOut(line));
    return grow1;
  }

  function drawPen(pathEl, len, start) {
    const points = Array.from({ length: 97 }, (_, i) => pathEl.getPointAtLength((len * i) / 96));
    const screenAt = (frac) => {
      const n = frac * (points.length - 1);
      const i = Math.min(Math.floor(n), points.length - 2);
      const a = points[i];
      const b = points[i + 1];
      const x = a.x + (b.x - a.x) * (n - i);
      const y = a.y + (b.y - a.y) * (n - i);
      const m = cachedCtm(pathEl);
      return m ? { x: m.a * x + m.c * y + m.e, y: m.b * x + m.d * y + m.f } : { x, y };
    };

    const origin = { get: () => screenAt(0) };
    const hand = pick(resolve(origin), start);
    const reach = stroke(hand, origin, start, 12, "pen");
    const t0 = Math.max(reach + noise(), start);
    const t1 = t0 + 1300;

    press(hand, reach, t0, "pen");
    hand.acts.push({
      t0,
      t1,
      from: origin,
      to: origin,
      tool: "pen",
      down: true,
      path: (p) => screenAt(easeInOut(p)),
    });
    hand.at = { get: () => screenAt(1) };
    hand.free = t1;

    drive(t0, t1, (p) => {
      pathEl.style.strokeDashoffset = `${len * (1 - easeInOut(p))}`;
    });
    at(t1, () => {
      pathEl.style.strokeDasharray = "";
      pathEl.style.strokeDashoffset = "";
    });
    return t1;
  }

  function drawRing(section, start) {
    const head = section.querySelector("h2");
    if (!head || !head.getClientRects().length) return start;
    const layer = layers.get(section);
    const box = cachedRect(head);
    const base = cachedRect(section);
    const pad = 9;
    const x = box.left - base.left - pad;
    const y = box.top - base.top - pad;
    const w = box.width + pad * 2;
    const h = box.height + pad * 2;
    const cy = y + h / 2;
    const jitter = () => (Math.random() - 0.5) * 7;

    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("class", "rv-ink");
    const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
    path.setAttribute(
      "d",
      `M${x} ${cy}C${x + jitter()} ${y + jitter()},${x + w / 2} ${y},${x + w} ${cy}` +
        `C${x + w + jitter()} ${y + h + jitter()},${x + w / 2} ${y + h},${x} ${cy}`,
    );
    svg.append(path);
    layer.append(svg);

    const len = path.getTotalLength();
    path.style.strokeDasharray = `${len}`;
    path.style.strokeDashoffset = `${len}`;
    const done = drawPen(path, len, start);
    at(done + 1600, () => fadeOut(svg));
    return done;
  }

  const plans = new WeakMap();
  const layers = new WeakMap();
  const jobs = new WeakMap();
  const pending = new Set();
  let heroStart = 0;

  const topLevel = (els) => els.filter((el) => !els.some((o) => o !== el && o.contains(el)));

  function guidesFor(section) {
    const container = section.closest(".app-container") ?? section;
    const cs = getComputedStyle(container);
    const xAt = (side) => {
      const r = cachedRect(container);
      const s = cachedRect(section);
      const dpr = devicePixelRatio || 1;
      const x =
        side === 0 ? r.left + parseFloat(cs.paddingLeft) : r.right - parseFloat(cs.paddingRight);
      const inside = side === 0 ? Math.max(x, s.left) + 2 : Math.min(x, s.right) - 2;
      return Math.round(inside * dpr) / dpr;
    };
    const bounds = () => {
      const r = cachedRect(section);
      return {
        top: Math.max(r.top, 0) + 3,
        bottom: Math.min(r.bottom, innerHeight) - 3,
        left: Math.max(r.left, 0) + 3,
        right: Math.min(r.right, innerWidth) - 3,
      };
    };

    const out = [];
    for (const side of [0, 1]) {
      out.push({
        from: { get: () => ({ x: xAt(side), y: bounds().top }) },
        to: { get: () => ({ x: xAt(side), y: bounds().bottom }) },
      });
    }
    const head = section.querySelector("h1, h2");
    if (head && head.getClientRects().length) {
      const top = () => cachedRect(head).top;
      out.push({
        across: true,
        from: { get: () => ({ x: bounds().left, y: top() }) },
        to: { get: () => ({ x: bounds().right, y: top() }) },
      });
    }
    return out;
  }

  function prepare(section) {
    const layer = document.createElement("div");
    layer.className = "rv-layer";
    section.append(layer);
    layers.set(section, layer);

    const frames = topLevel([...section.querySelectorAll("[data-frame]")]);
    for (const el of frames) el.classList.add("rv-hidden");
    for (const group of section.querySelectorAll("[data-frame-group]"))
      group.classList.add("rv-hidden");

    const leaves = [];
    for (const el of section.querySelectorAll("[data-type]")) {
      const leaf = makeLeaf(el);
      if (leaf) leaves.push(leaf);
    }

    const lights = [...section.querySelectorAll("[data-highlight]")];
    for (const el of lights) el.classList.add("rv-unlit");

    const draws = [];
    for (const svg of section.querySelectorAll("[data-draw]")) {
      const pathEl = svg.querySelector("path");
      if (!pathEl) continue;
      const len = pathEl.getTotalLength();
      pathEl.style.strokeDasharray = `${len}`;
      pathEl.style.strokeDashoffset = `${len}`;
      draws.push({ pathEl, len });
    }

    plans.set(section, {
      section,
      layer,
      frames,
      leaves,
      lights,
      draws,
      guides: guidesFor(section),
      ring: !!section.querySelector("h2"),
    });
  }

  function frameOffsets(frames) {
    const groupOf = (el) => el.closest("[data-frame-group]") ?? el;
    const counter = new Map();
    const parts = frames.map((el) => {
      const group = groupOf(el);
      const n = counter.get(group) ?? 0;
      counter.set(group, n + 1);
      return n;
    });
    const rows = new Map();
    for (const el of frames) {
      const key = Math.round(cachedRect(groupOf(el)).top / 8);
      if (!rows.has(key)) rows.set(key, rows.size);
    }
    return frames.map((el, i) => {
      const key = Math.round(cachedRect(groupOf(el)).top / 8);
      return rows.get(key) * 260 + parts[i] * 150;
    });
  }

  function buildTimeline(plan, start) {
    const { section, frames, leaves, lights, draws, guides, ring } = plan;
    let end = start;

    guides.forEach((g, i) => {
      end = Math.max(end, drawGuide(section, g, start + 20 + i * 90));
    });
    const offsets = frameOffsets(frames);
    frames.forEach((el, i) => {
      end = Math.max(end, drawFrame(section, el, start + offsets[i]));
    });
    leaves.forEach((leaf, i) => {
      end = Math.max(end, typeOut(section, leaf, start + 180 + i * 260));
    });
    draws.forEach((d, i) => {
      end = Math.max(end, drawPen(d.pathEl, d.len, start + 320 + i * 200));
    });
    if (ring) end = Math.max(end, drawRing(section, start + 980));

    const gap = Math.min(45, 700 / Math.max(lights.length, 1));
    lights.forEach((el, i) => {
      at(start + 520 + i * gap, () => el.classList.replace("rv-unlit", "rv-lit"));
    });
    return Math.max(end + 120, start + 520 + Math.max(lights.length - 1, 0) * gap + 460);
  }

  function finish(job) {
    if (job.done) return;
    job.done = true;
    pending.delete(job);
    if (!pending.size) at(performance.now() + 500, startOrbit);
  }

  function flush(job) {
    if (job.done) return;
    const now = performance.now();
    for (const d of [...job.drivers]) {
      const i = drivers.indexOf(d);
      if (i >= 0) drivers.splice(i, 1);
      d.fn(1, now);
    }
    for (const e of [...job.events].sort((a, b) => a.t - b.t)) {
      const i = events.indexOf(e);
      if (i >= 0) events.splice(i, 1);
      e.fn();
    }
    for (const hand of job.hands) {
      if (!pool.includes(hand)) continue;
      hand.acts = [];
      hand.at = { at: hand.pos };
      hand.free = now;
      idle.delete(hand);
    }
    finish(job);
  }

  function reveal(section) {
    const plan = plans.get(section);
    if (!plan || jobs.has(section)) return;
    const job = { events: new Set(), drivers: new Set(), hands: new Set(), done: false };
    jobs.set(section, job);
    pending.add(job);

    activeJob = job;
    const start = Math.max(performance.now(), heroStart) + Number(section.dataset.revealDelay ?? 0);
    const end = buildTimeline(plan, start);
    activeJob = null;

    at(end, () => finish(job));
  }

  const revealed = new WeakSet();

  function observe(sections) {
    const timers = new Map();
    const io = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          const section = entry.target;
          if (entry.isIntersecting) {
            clearTimeout(timers.get(section));
            if (revealed.has(section)) continue;
            timers.set(
              section,
              setTimeout(() => {
                if (revealed.has(section)) return;
                revealed.add(section);
                reveal(section);
              }, 160),
            );
          } else {
            clearTimeout(timers.get(section));
            const job = jobs.get(section);
            if (job) flush(job);
          }
        }
      },
      { rootMargin: "0px 0px -12% 0px" },
    );
    for (const section of sections) io.observe(section);
  }

  let pointer = { x: innerWidth / 2, y: innerHeight / 2 };
  let lastScroll = -Infinity;

  addEventListener(
    "pointermove",
    (e) => {
      pointer = { x: e.clientX, y: e.clientY };
    },
    { passive: true },
  );
  addEventListener("scroll", () => (lastScroll = performance.now()), { passive: true });
  addEventListener(
    "resize",
    () => {
      epoch++;
      if (!orbit) return;
      for (const hand of orbit.hands) {
        const i = pool.indexOf(hand);
        if (i >= 0) pool.splice(i, 1);
        exitTo(hand, performance.now());
      }
      orbit = null;
    },
    { passive: true },
  );

  function swirl(target) {
    const now = performance.now();
    const end = now + 900;
    const count = Math.min(capacity(), 7);
    for (let i = 0; i < count; i++) {
      const spread = 0.85 + Math.random() * 0.5;
      const speed = (0.0022 + Math.random() * 0.0018) * (i % 4 === 3 ? -1 : 1);
      const phase = (i / count) * TAU + Math.random() * 0.5;
      const posAt = (t) => {
        const r = cachedRect(target);
        const a = phase + speed * (t - now);
        return {
          x: r.left + r.width / 2 + Math.cos(a) * r.width * spread,
          y: r.top + r.height / 2 + Math.sin(a) * r.height * spread * 0.85,
        };
      };
      const start = posAt(now);
      const far = Math.max(innerWidth, innerHeight);
      const from = { x: start.x + Math.cos(phase) * far, y: start.y + Math.sin(phase) * far };
      const hand = new Hand(from, now);
      pool.push(hand);
      hand.acts.push({
        t0: now,
        t1: end,
        from: hand.at,
        to: hand.at,
        tool: "arrow",
        aim: true,
        path: (p, t) => {
          const k = ease(clamp((t - now) / 420, 0, 1));
          const point = posAt(t);
          return { x: from.x + (point.x - from.x) * k, y: from.y + (point.y - from.y) * k };
        },
      });
      hand.at = { get: () => posAt(end) };
      hand.free = end;
    }
    return end;
  }

  function startOrbit() {
    const now = performance.now();
    const hands = [...pool];
    const count = Math.min(5, capacity());
    while (hands.length < count) {
      const hand = new Hand(nearestEdge(pointer), now);
      pool.push(hand);
      hands.push(hand);
    }
    for (const extra of hands.splice(count)) {
      const i = pool.indexOf(extra);
      if (i >= 0) pool.splice(i, 1);
      exitTo(extra, now);
    }
    for (const hand of hands) {
      hand.acts = [];
      hand.setTool("arrow");
      hand.setDown(false);
      hand.aim = true;
      idle.delete(hand);
    }
    orbit = {
      until: now + 5000,
      start: now,
      tick: 0,
      hands,
      orbits: hands.map((hand, i) => ({
        r: 28 + Math.random() * 34,
        speed: (0.0018 + Math.random() * 0.0016) * (i % 4 === 3 ? -1 : 1),
        phase: (i / hands.length) * TAU,
        lag: 120 + Math.random() * 240,
      })),
    };
  }

  function stepOrbit(now) {
    const o = orbit;
    const dt = Math.min(now - (o.tick || now), 50);
    o.tick = now;
    if (now > o.until) {
      orbit = null;
      for (const hand of o.hands) {
        const i = pool.indexOf(hand);
        if (i >= 0) pool.splice(i, 1);
        hand.at = { at: hand.pos };
        hand.free = now;
        exitTo(hand, now);
      }
      return;
    }
    o.hands.forEach((hand, i) => {
      const orb = o.orbits[i];
      const a = orb.phase + orb.speed * (now - o.start);
      const target = {
        x: pointer.x + Math.cos(a) * orb.r,
        y: pointer.y + Math.sin(a) * orb.r * 0.85,
      };
      const k = 1 - Math.exp(-dt / orb.lag);
      hand.place({
        x: hand.pos.x + (target.x - hand.pos.x) * k,
        y: hand.pos.y + (target.y - hand.pos.y) * k,
      });
    });
  }

  function step(now) {
    if (orbit) {
      stepOrbit(now);
    } else {
      for (const hand of pool) hand.update(now, resolve);
      for (let i = pool.length - 1; i >= 0; i--) {
        const hand = pool[i];
        const busy = Math.max(hand.free, hand.acts.at(-1)?.t1 ?? 0);
        if (busy > now) continue;
        let state = idle.get(hand);
        if (!state) {
          state = { since: busy, next: now + 600 + Math.random() * 900 };
          idle.set(hand, state);
          hand.acts.push({ t0: now, t1: now + 1, from: hand.at, to: hand.at, tool: "arrow" });
        }
        const outside =
          hand.pos.x < 0 || hand.pos.y < 0 || hand.pos.x > innerWidth || hand.pos.y > innerHeight;
        if (now - state.since > 2400 || outside || now - lastScroll < 250) {
          pool.splice(i, 1);
          idle.delete(hand);
          exitTo(hand, now);
        } else {
          wander(hand, state, now);
        }
      }
    }
    for (let i = leaving.length - 1; i >= 0; i--) {
      const { hand, gone } = leaving[i];
      hand.update(now, resolve);
      if (now >= gone) {
        hand.el.remove();
        leaving.splice(i, 1);
      }
    }
  }

  function boot() {
    const sections = [...document.querySelectorAll("[data-section]")];
    if (!sections.length) {
      document.documentElement.classList.remove("is-preparing");
      return;
    }
    handLayer = document.createElement("div");
    handLayer.className = "rv-hands";
    handLayer.setAttribute("aria-hidden", "true");
    document.body.append(handLayer);

    for (const section of sections) prepare(section);
    document.documentElement.classList.remove("is-preparing");

    const avatar = document.querySelector(".hero-section .avatar-wrapper");
    heroStart = avatar ? swirl(avatar) - 150 : performance.now();
    observe(sections);
    kick();
  }

  const ready = Promise.race([
    document.fonts?.ready ?? Promise.resolve(),
    new Promise((resolve) => setTimeout(resolve, 600)),
  ]);
  ready.then(boot);
})();
