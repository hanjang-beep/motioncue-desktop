const canvas = document.querySelector("#motionCanvas");
const ctx = canvas.getContext("2d", { alpha: true });

let config = {
  sensitivity: 12,
  damping: 0.1,
  dotSize: 9,
  dotCount: 14,
  opacity: 0.62,
  color: "#111827",
  pattern: "paired",
  edgeInset: 30
};

let target = { x: 0, y: 0, magnitude: 0 };
let current = { x: 0, y: 0, magnitude: 0 };
let lastFrame = performance.now();
let particles = [];
let particleKey = "";
let particleVelocity = { x: 0, y: 0 };
let motionEnergy = 0;
let lastSpawnAt = 0;
let spawnCursor = 0;
let lastActiveAt = performance.now();
let resetStartedAt = 0;
let resetMode = "idle";
let idleResetDone = false;

function resize() {
  const scale = window.devicePixelRatio || 1;
  canvas.width = Math.floor(window.innerWidth * scale);
  canvas.height = Math.floor(window.innerHeight * scale);
  ctx.setTransform(scale, 0, 0, scale, 0, 0);
}

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function applyDeadzone(value, threshold) {
  const absolute = Math.abs(value);
  if (absolute <= threshold) {
    return 0;
  }
  return Math.sign(value) * (absolute - threshold);
}

function smoothstep(edge0, edge1, value) {
  const amount = clamp((value - edge0) / (edge1 - edge0), 0, 1);
  return amount * amount * (3 - 2 * amount);
}

function mix(from, to, amount) {
  return from + (to - from) * amount;
}

function hexToRgb(hex) {
  const normalized = String(hex || "#111827").replace("#", "").trim();
  const expanded = normalized.length === 3 ? normalized.split("").map((char) => char + char).join("") : normalized;
  const value = Number.parseInt(expanded, 16);

  if (!Number.isFinite(value)) {
    return { r: 17, g: 24, b: 39 };
  }

  return {
    r: (value >> 16) & 255,
    g: (value >> 8) & 255,
    b: value & 255
  };
}

function dotColor(alpha) {
  const base = hexToRgb(config.color);
  return {
    ...base,
    alpha,
    outlineAlpha: alpha * 0.18
  };
}

function edgeFade(progress) {
  return smoothstep(0.03, 0.16, progress) * (1 - smoothstep(0.84, 0.97, progress));
}

function railFade(localX, railWidth) {
  return edgeFade((localX + railWidth / 2) / railWidth);
}

function random01(seed) {
  const value = Math.sin(seed * 12.9898 + 78.233) * 43758.5453;
  return value - Math.floor(value);
}

function layoutFor(width, height) {
  const top = Math.max(16, config.dotSize * 2.2);
  const bottom = Math.max(top + 1, height - top);
  const span = bottom - top;
  const railWidth = clamp(width * 0.12, 64, 128);
  return {
    top,
    bottom,
    span,
    railWidth,
    railHalf: railWidth / 2,
    leftCenter: config.edgeInset,
    rightCenter: width - config.edgeInset
  };
}

function makeParticle(index, layout, fresh = false) {
  const side = index % 2 === 0 ? -1 : 1;
  const row = Math.floor(index / 2);
  const rows = Math.max(1, Math.ceil(Math.max(6, Math.round(config.dotCount))));
  const sideColumn = side < 0 ? 0 : 1;
  const progress = (row + 0.5 + (random01(index + 3) - 0.5) * 0.22) / rows;
  const spreadSlot = ((row * 5 + sideColumn * 3) % 7) / 6 - 0.5;
  const homeLocalX = spreadSlot * layout.railWidth * 0.36;
  const homeY = progress * layout.span;

  return {
    index,
    side,
    seed: random01(index + 19),
    homeLocalX,
    homeY,
    localX: homeLocalX,
    y: homeY,
    birth: fresh ? 0 : 1
  };
}

function ensureParticles(width, height) {
  const layout = layoutFor(width, height);
  const pairCount = Math.max(6, Math.round(config.dotCount));
  const total = pairCount * 2;
  const key = `${total}:${Math.round(width)}:${Math.round(height)}:${Math.round(config.edgeInset)}:${Math.round(config.dotSize)}`;

  if (particleKey !== key || particles.length !== total) {
    particles = Array.from({ length: total }, (_value, index) => makeParticle(index, layout));
    particleKey = key;
  }

  return layout;
}

function respawnParticle(particle, layout, velocity) {
  const jitterX = (random01(spawnCursor + particle.index + 101) - 0.5) * layout.railWidth * 0.22;
  const jitterY = (random01(spawnCursor + particle.index + 211) - 0.5) * layout.span * 0.045;
  const horizontalDominant = Math.abs(velocity.x) > Math.abs(velocity.y) * 1.15;

  if (horizontalDominant) {
    particle.localX = velocity.x >= 0 ? -layout.railHalf * 0.74 : layout.railHalf * 0.74;
    particle.y = mix(layout.span * random01(spawnCursor + particle.index + 307), particle.homeY, 0.42);
  } else {
    particle.localX = mix(jitterX, particle.homeLocalX, 0.35);
    particle.y = velocity.y >= 0 ? -layout.span * 0.015 + jitterY : layout.span * 1.015 + jitterY;
  }

  if (!horizontalDominant && Math.abs(velocity.x) > 1) {
    particle.localX += velocity.x >= 0 ? -layout.railHalf * 0.1 : layout.railHalf * 0.1;
  }

  particle.localX = clamp(particle.localX, -layout.railHalf * 1.04, layout.railHalf * 1.04);
  particle.y = clamp(particle.y, -layout.span * 0.04, layout.span * 1.04);
  particle.birth = 0;
  particle.seed = random01(spawnCursor + particle.index + 401);
  spawnCursor += 1;
}

function exitScore(particle, layout, velocity) {
  const yProgress = clamp(particle.y / layout.span, 0, 1);
  const xProgress = clamp((particle.localX + layout.railHalf) / layout.railWidth, 0, 1);
  const verticalScore = velocity.y >= 0 ? yProgress : 1 - yProgress;
  const horizontalScore = velocity.x >= 0 ? xProgress : 1 - xProgress;
  const verticalWeight = Math.abs(velocity.y);
  const horizontalWeight = Math.abs(velocity.x);
  const total = verticalWeight + horizontalWeight || 1;
  return (verticalScore * verticalWeight + horizontalScore * horizontalWeight) / total;
}

function spawnFromInlet(layout, velocity) {
  if (!particles.length) {
    return;
  }

  let candidate = particles[0];
  let bestScore = -Infinity;
  for (const particle of particles) {
    const score = exitScore(particle, layout, velocity) + random01(spawnCursor + particle.index) * 0.08;
    if (score > bestScore) {
      bestScore = score;
      candidate = particle;
    }
  }

  respawnParticle(candidate, layout, velocity);
}

function drawDots(dt) {
  const width = window.innerWidth;
  const height = window.innerHeight;
  const now = performance.now();
  ctx.clearRect(0, 0, width, height);

  const layout = ensureParticles(width, height);
  const longitudinal = applyDeadzone(current.y, 0.16);
  const lateral = applyDeadzone(current.x, 0.14);
  const seconds = dt / 1000;
  const targetVelocity = {
    x: lateral * config.sensitivity * 3.4,
    y: -longitudinal * config.sensitivity * 4.6
  };
  const velocitySettle = 1 - Math.pow(1 - Math.min(config.damping, 0.14), dt / 16.67);
  particleVelocity.x += (targetVelocity.x - particleVelocity.x) * velocitySettle;
  particleVelocity.y += (targetVelocity.y - particleVelocity.y) * velocitySettle;

  const speed = Math.hypot(particleVelocity.x, particleVelocity.y);
  const targetEnergy = clamp(speed / 48, 0, 1);
  const energySettle = 1 - Math.pow(0.06, dt / 1000);
  motionEnergy += (targetEnergy - motionEnergy) * energySettle;

  if (motionEnergy > 0.18 && now - lastSpawnAt > 260) {
    spawnFromInlet(layout, particleVelocity);
    lastSpawnAt = now;
  }

  const shouldMove = speed > 1.2 || motionEnergy > 0.08;
  if (shouldMove) {
    lastActiveAt = now;
    resetStartedAt = 0;
    resetMode = "idle";
    idleResetDone = false;
  }

  const idleMs = now - lastActiveAt;
  const isResetting = idleMs > 3000 && !shouldMove && !idleResetDone;
  if (isResetting && resetMode === "idle") {
    resetStartedAt = now;
    resetMode = "fading-out";
  }
  const resetElapsed = resetStartedAt ? now - resetStartedAt : 0;
  if (resetMode === "fading-out" && resetElapsed >= 520) {
    for (const particle of particles) {
      particle.localX = particle.homeLocalX;
      particle.y = particle.homeY;
      particle.birth = 0;
    }
    resetStartedAt = now;
    resetMode = "fading-in";
  }
  if (resetMode === "fading-in" && resetElapsed >= 1450) {
    resetMode = "idle";
    resetStartedAt = 0;
    idleResetDone = true;
  }
  const fadeOut = resetMode === "fading-out" ? 1 - smoothstep(0, 1, resetElapsed / 520) : 1;

  for (const particle of particles) {
    const depth = 0.78 + particle.seed * 0.34;
    particle.birth = Math.min(1, particle.birth + seconds * 1.25);

    if (shouldMove) {
      const drift = 0.72 + particle.seed * 0.42;
      particle.localX += particleVelocity.x * seconds * drift;
      particle.y += particleVelocity.y * seconds * drift;
      const distributionPull = Math.min(0.012, seconds * 0.35);
      particle.localX += (particle.homeLocalX - particle.localX) * distributionPull;
      particle.y += (particle.homeY - particle.y) * distributionPull * 0.22;
    }

    const outsideX = particle.localX < -layout.railHalf * 1.1 || particle.localX > layout.railHalf * 1.1;
    const outsideY = particle.y < -layout.span * 0.06 || particle.y > layout.span * 1.06;
    if (shouldMove && (outsideX || outsideY)) {
      respawnParticle(particle, layout, particleVelocity);
    }

    const progress = clamp(particle.y / layout.span, 0, 1);
    const naturalEdgeScale = edgeFade(progress) * railFade(particle.localX, layout.railWidth);
    const edgeScale = resetMode === "fading-in" ? naturalEdgeScale + (1 - naturalEdgeScale) * 0.25 : naturalEdgeScale;
    const birthScale = smoothstep(0, 1, particle.birth);
    const disappearingScale = 0.42 + edgeScale * 0.58;
    const resetScale = resetMode === "fading-out" ? Math.max(0, fadeOut) : 1;
    const radius = config.dotSize * depth * birthScale * disappearingScale * resetScale;
    const alpha = config.opacity * depth * birthScale * edgeScale * resetScale;
    const centerX = particle.side < 0 ? layout.leftCenter : layout.rightCenter;
    const wave = config.pattern === "rail" ? Math.sin(progress * Math.PI * 2 + particle.seed * Math.PI) * 3 : 0;
    const x = centerX + particle.localX + wave;
    const y = layout.top + particle.y;

    drawDot(x, y, radius, dotColor(alpha));

    if (config.pattern === "rail") {
      drawDot(x + (particle.side < 0 ? 18 : -18), y, radius * 0.45, dotColor(alpha * 0.44));
    }
  }
}

function drawDot(x, y, radius, color) {
  if (radius < 0.2 || color.alpha < 0.004) {
    return;
  }

  const glow = ctx.createRadialGradient(x, y, radius * 0.25, x, y, radius * 2.35);
  glow.addColorStop(0, `rgba(${color.r}, ${color.g}, ${color.b}, ${color.alpha})`);
  glow.addColorStop(0.5, `rgba(${color.r}, ${color.g}, ${color.b}, ${color.alpha * 0.14})`);
  glow.addColorStop(1, `rgba(${color.r}, ${color.g}, ${color.b}, 0)`);
  ctx.fillStyle = glow;
  ctx.beginPath();
  ctx.arc(x, y, radius * 2.35, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = `rgba(${color.r}, ${color.g}, ${color.b}, ${Math.min(1, color.alpha + 0.08)})`;
  ctx.beginPath();
  ctx.arc(x, y, radius, 0, Math.PI * 2);
  ctx.fill();

  ctx.lineWidth = Math.max(1, radius * 0.13);
  ctx.strokeStyle = `rgba(${color.r}, ${color.g}, ${color.b}, ${color.outlineAlpha})`;
  ctx.stroke();
}

function frame(now) {
  const dt = Math.min(48, now - lastFrame);
  lastFrame = now;
  const settle = 1 - Math.pow(1 - config.damping, dt / 16.67);
  current.x += (target.x - current.x) * settle;
  current.y += (target.y - current.y) * settle;
  current.magnitude += (target.magnitude - current.magnitude) * settle;
  drawDots(dt);
  requestAnimationFrame(frame);
}

window.addEventListener("resize", resize);

window.motionCue.getInitialState().then((state) => {
  config = { ...config, ...state.config };
});

window.motionCue.onConfig((nextConfig) => {
  config = { ...config, ...nextConfig };
});

window.motionCue.onMotion((motion) => {
  const vector = motion.vector || { x: 0, y: 0, magnitude: 0 };
  config = { ...config, ...(motion.config || {}) };
  target = {
    x: vector.lateral ?? vector.x,
    y: vector.longitudinal ?? vector.y,
    magnitude: vector.magnitude || 0
  };
});

resize();
requestAnimationFrame(frame);
