(() => {
  let theme = "dark";
  const mouse = {
    x: innerWidth / 2,
    y: innerHeight / 2,
    tx: innerWidth / 2,
    ty: innerHeight / 2,
  };

  const THEME_COLORS = { dark: ["#ff85a1", "#a78bfa"], light: ["#ff6b8b", "#3b82f6"] };
  const pickColor = () => THEME_COLORS[theme][Math.random() < 0.5 ? 0 : 1];

  const canvas = document.getElementById("bg-canvas");
  const ctx = canvas?.getContext("2d");
  let width = 0;
  let height = 0;
  let particles = [];

  function resize() {
    const dpr = Math.min(devicePixelRatio || 1, 2);
    width = innerWidth;
    height = innerHeight;
    canvas.width = width * dpr;
    canvas.height = height * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  function spawnParticles() {
    particles = Array.from({ length: width < 768 ? 32 : 56 }, () => ({
      x: Math.random() * width,
      y: Math.random() * height,
      vx: (Math.random() - 0.5) * 0.45,
      vy: (Math.random() - 0.5) * 0.45,
      r: Math.random() * 2 + 1.2,
      alpha: Math.random() * 0.38 + 0.22,
      color: pickColor(),
    }));
  }

  const LINK_LEVELS = 32;

  function animate() {
    mouse.x += (mouse.tx - mouse.x) * 0.08;
    mouse.y += (mouse.ty - mouse.y) * 0.08;
    ctx.clearRect(0, 0, width, height);

    const dark = theme === "dark";
    const maxDist = 120;
    const repelRadius = 130;
    const links = [];

    for (let i = 0; i < particles.length; i++) {
      const p = particles[i];
      p.x += p.vx;
      p.y += p.vy;
      if (p.x < 0 || p.x > width) p.vx *= -1;
      if (p.y < 0 || p.y > height) p.vy *= -1;

      const dx = p.x - mouse.x;
      const dy = p.y - mouse.y;
      const dist = Math.sqrt(dx * dx + dy * dy);
      if (dist > 0 && dist < repelRadius) {
        const force = (1 - dist / repelRadius) * 1.5;
        p.x += (dx / dist) * force;
        p.y += (dy / dist) * force;
      }

      for (let j = i + 1; j < particles.length; j++) {
        const q = particles[j];
        const qx = q.x - p.x;
        const qy = q.y - p.y;
        const d = Math.sqrt(qx * qx + qy * qy);
        if (d >= maxDist) continue;
        const level = Math.round((1 - d / maxDist) * LINK_LEVELS);
        if (level < 1) continue;
        (links[level] ??= []).push(p.x, p.y, q.x, q.y);
      }
    }

    for (let level = 1; level <= LINK_LEVELS; level++) {
      const list = links[level];
      if (!list) continue;
      const alpha = (level / LINK_LEVELS) * (dark ? 0.5 : 0.4);
      ctx.strokeStyle = `rgba(${dark ? "190, 170, 255" : "120, 130, 175"}, ${alpha})`;
      ctx.beginPath();
      for (let k = 0; k < list.length; k += 4) {
        ctx.moveTo(list[k], list[k + 1]);
        ctx.lineTo(list[k + 2], list[k + 3]);
      }
      ctx.stroke();
    }

    for (const p of particles) {
      ctx.globalAlpha = p.alpha;
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;

    requestAnimationFrame(animate);
  }

  const themeColorMeta = document.querySelector('meta[name="theme-color"]');
  const sunIcon = document.getElementById("icon-sun");
  const moonIcon = document.getElementById("icon-moon");

  function applyTheme() {
    document.documentElement.dataset.theme = theme;
    try {
      localStorage.setItem("blyrin_theme", theme);
    } catch {}
    if (themeColorMeta) themeColorMeta.content = theme === "dark" ? "#0a0b10" : "#fafafc";
    if (sunIcon && moonIcon) {
      sunIcon.style.display = theme === "dark" ? "block" : "none";
      moonIcon.style.display = theme === "dark" ? "none" : "block";
    }
    particles.forEach((p) => (p.color = pickColor()));
  }

  function fallbackCopy(text) {
    const area = document.createElement("textarea");
    area.value = text;
    area.style.cssText = "position:fixed;opacity:0";
    document.body.append(area);
    area.select();
    document.execCommand("copy");
    area.remove();
  }

  function copyText(text) {
    if (navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(text).catch(() => fallbackCopy(text));
    } else {
      fallbackCopy(text);
    }
  }

  const AVATAR_COLORS = ["#ff758c", "#8b5cf6", "#3b82f6", "#f59e0b", "#10b981"];

  function bindCardTilt() {
    document.querySelectorAll(".friend-card").forEach((card) => {
      let timer = 0;
      card.addEventListener("pointerenter", () => {
        clearTimeout(timer);
        card.style.willChange = "transform";
      });
      card.addEventListener("pointermove", (e) => {
        const rect = card.getBoundingClientRect();
        if (!rect.width || !rect.height) return;
        const rotateX = ((e.clientY - rect.top - rect.height / 2) / (rect.height / 2)) * -7;
        const rotateY = ((e.clientX - rect.left - rect.width / 2) / (rect.width / 2)) * 7;
        card.style.transform = `perspective(1000px) rotateX(${rotateX.toFixed(2)}deg) rotateY(${rotateY.toFixed(2)}deg) translateY(-4px)`;
      });
      card.addEventListener("pointerleave", () => {
        card.style.transform = "perspective(1000px) rotateX(0deg) rotateY(0deg) translateY(0)";
        clearTimeout(timer);
        timer = setTimeout(() => card.style.removeProperty("will-change"), 400);
      });
    });
  }

  function bindMagnetic() {
    document.querySelectorAll(".magnetic-target").forEach((el) => {
      el.addEventListener("pointermove", (e) => {
        const rect = el.getBoundingClientRect();
        const dx = (e.clientX - rect.left - rect.width / 2) * 0.25;
        const dy = (e.clientY - rect.top - rect.height / 2) * 0.25;
        el.style.transform = `translate(${dx}px, ${dy}px)`;
      });
      el.addEventListener("pointerleave", () => (el.style.transform = "translate(0px, 0px)"));
    });
  }

  function bindAvatarFallback() {
    document.querySelectorAll("img").forEach((img) =>
      img.addEventListener("error", () => {
        const name = img.alt || "B";
        const color = AVATAR_COLORS[name.charCodeAt(0) % AVATAR_COLORS.length];
        const initial = name.trim().charAt(0).toUpperCase();
        const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" width="100" height="100"><rect width="100" height="100" rx="50" fill="${color}"/><text x="50" y="60" font-family="-apple-system, BlinkMacSystemFont, sans-serif" font-size="42" font-weight="700" fill="#fff" text-anchor="middle">${initial}</text></svg>`;
        img.src = `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
      }),
    );
  }

  function bindCopy() {
    document.getElementById("domain-copy-chip")?.addEventListener("click", (e) => {
      e.preventDefault();
      copyText(location.origin || "https://blyrin.cn");
    });
    document.querySelectorAll(".copy-link-btn").forEach((btn) =>
      btn.addEventListener("click", (e) => {
        e.preventDefault();
        e.stopPropagation();
        copyText(btn.dataset.url);
      }),
    );
  }

  document.getElementById("theme-toggle-btn")?.addEventListener("click", () => {
    theme = theme === "dark" ? "light" : "dark";
    applyTheme();
  });

  theme = document.documentElement.dataset.theme === "dark" ? "dark" : "light";
  applyTheme();

  if (canvas && ctx) {
    resize();
    spawnParticles();
    addEventListener(
      "resize",
      () => {
        resize();
        spawnParticles();
      },
      { passive: true },
    );
    addEventListener(
      "pointermove",
      (e) => {
        mouse.tx = e.clientX;
        mouse.ty = e.clientY;
      },
      { passive: true },
    );
    requestAnimationFrame(animate);
  }

  bindCardTilt();
  bindMagnetic();
  bindAvatarFallback();
  bindCopy();

  console.log(
    "%c布铃酱的点心铺%c blyrin.cn",
    "background: #ff6b8b; color: #fff; padding: 4px 8px; border-radius: 4px; font-weight: bold;",
    "color: #ff6b8b; font-weight: bold; margin-left: 8px;",
  );
})();
