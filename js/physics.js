/**
 * Destructible Terrain & Artillery Ballistics Physics Engine
 * - Neon-rimmed cosmic/tactical terrain matching reference visual style
 * - Instant live theme switching (replays craters seamlessly!)
 * - Weather-aware gravity & wind ballistics + Trajectory Preview
 */

import { MAP_THEMES } from "./game-data.js";

export const WORLD_WIDTH = 1280;
export const WORLD_HEIGHT = 720;
export const GRAVITY = 520; // base px / s^2
export const WIND_ACCEL_SCALE = 15;
export const MAX_LAUNCH_SPEED = 960;

export function createSeededRandom(seed) {
  let a = (seed >>> 0) || 1337;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export class TerrainMap {
  constructor(seed = 101, themeIndex = 0) {
    this.width = WORLD_WIDTH;
    this.height = WORLD_HEIGHT;
    this.seed = seed;
    this.themeIndex = themeIndex % MAP_THEMES.length;
    this.theme = MAP_THEMES[this.themeIndex];

    this.canvas = document.createElement("canvas");
    this.canvas.width = this.width;
    this.canvas.height = this.height;
    this.ctx = this.canvas.getContext("2d", { willReadFrequently: true });

    this.alphaBuffer = null;
    this.craters = [];
    this.generate();
  }

  /**
   * เปลี่ยนฉากพื้นหลัง/ธีมสีของภูเขาได้ทันทีแม้กำลังเล่นอยู่ โดยคงหลุมระเบิดเดิมไว้ครบ!
   */
  setThemeById(themeId) {
    const idx = MAP_THEMES.findIndex((t) => t.id === themeId);
    if (idx === -1) return;
    this.themeIndex = idx;
    this.theme = MAP_THEMES[idx];
    const savedCraters = [...this.craters];
    this.generate();
    for (const c of savedCraters) {
      this.carveCrater(c.x, c.y, c.r, true);
    }
  }

  generate() {
    const ctx = this.ctx;
    const rng = createSeededRandom(this.seed);
    ctx.clearRect(0, 0, this.width, this.height);

    // สร้างสันเขาแบบเหลี่ยมมนสลับยอดแหลมสไตล์เกม Artillery สมัยใหม่
    const numAnchors = 11;
    const anchors = [];
    for (let i = 0; i <= numAnchors; i++) {
      const t = i / numAnchors;
      const ax = t * this.width;
      // ตรงกลางเป็นยอดเขาสูง ซ้าย-ขวาเป็นแอ่งยืนยิงกันได้สมดุล
      const centerPeak = Math.sin(t * Math.PI) * 115;
      const wave = (rng() - 0.48) * 145;
      let ay = 470 - centerPeak + wave;
      // ล็อกพื้นที่ยืนฝั่งซ้ายและขวาไม่ให้สูงหรือต่ำเกินไป
      if (i === 1 || i === 2 || i === numAnchors - 1 || i === numAnchors - 2) {
        ay = 435 + (rng() - 0.5) * 65;
      }
      ay = Math.max(275, Math.min(555, ay));
      anchors.push({ x: ax, y: ay });
    }

    // Interpolate with slight smooth rounding near vertices
    const heights = new Float32Array(this.width);
    for (let x = 0; x < this.width; x++) {
      const segFloat = (x / this.width) * numAnchors;
      const idx = Math.min(numAnchors - 1, Math.floor(segFloat));
      const localT = segFloat - idx;
      // Smooth-ridge blend (75% linear sharp ridge + 25% cosine ease)
      const smoothT = localT * 0.72 + ((1 - Math.cos(localT * Math.PI)) * 0.5) * 0.28;
      heights[x] = anchors[idx].y * (1 - smoothT) + anchors[idx + 1].y * smoothT;
    }

    // 1. วาดเนื้อดินชั้นลึก (Dark Subterranean Fill)
    const grad = ctx.createLinearGradient(0, 260, 0, this.height);
    grad.addColorStop(0, this.theme.midColor);
    grad.addColorStop(1, this.theme.deepColor);

    ctx.beginPath();
    ctx.moveTo(0, this.height);
    for (let x = 0; x < this.width; x++) {
      ctx.lineTo(x, heights[x]);
    }
    ctx.lineTo(this.width, this.height);
    ctx.closePath();
    ctx.fillStyle = grad;
    ctx.fill();

    // 2. วาดลวดลายหินวงรีโปร่งแสงด้านในเนื้อดิน (เหมือนภาพต้นแบบ)
    ctx.save();
    ctx.globalCompositeOperation = "source-atop";
    for (let i = 0; i < 48; i++) {
      const rx = rng() * this.width;
      const ry = 290 + rng() * (this.height - 280);
      const rw = 26 + rng() * 68;
      const rh = 12 + rng() * 32;
      ctx.fillStyle = i % 2 === 0 ? this.theme.rockLight : this.theme.rockDark;
      ctx.beginPath();
      ctx.ellipse(rx, ry, rw, rh, rng() * Math.PI, 0, Math.PI * 2);
      ctx.fill();
    }

    // แถบแสงเรืองรองใต้ขอบผิว (Sub-rim inner glow)
    ctx.beginPath();
    for (let x = 0; x < this.width; x++) {
      if (x === 0) ctx.moveTo(x, heights[x]);
      else ctx.lineTo(x, heights[x]);
    }
    ctx.strokeStyle = this.theme.rimGlow;
    ctx.lineWidth = 14;
    ctx.lineJoin = "round";
    ctx.lineCap = "round";
    ctx.stroke();
    ctx.restore();

    // 3. วาดเส้นขอบนีออนเรืองแสงด้านบนสันเขา (Neon Rim Contour)
    ctx.save();
    ctx.beginPath();
    for (let x = 0; x < this.width; x++) {
      if (x === 0) ctx.moveTo(x, heights[x] + 2);
      else ctx.lineTo(x, heights[x] + 2);
    }
    ctx.shadowColor = this.theme.rimColor;
    ctx.shadowBlur = 12;
    ctx.strokeStyle = this.theme.rimColor;
    ctx.lineWidth = 5.5;
    ctx.lineJoin = "round";
    ctx.stroke();

    // เส้นแกนสว่างด้านในขอบ
    ctx.shadowBlur = 0;
    ctx.strokeStyle = "rgba(255, 255, 255, 0.55)";
    ctx.lineWidth = 1.6;
    ctx.stroke();
    ctx.restore();

    this.craters = [];
    this.refreshAlphaBuffer();
  }

  refreshAlphaBuffer() {
    const img = this.ctx.getImageData(0, 0, this.width, this.height);
    this.alphaBuffer = img.data;
  }

  /**
   * ระเบิดพื้นดินเป็นหลุม พร้อมวาดขอบนีออนเรืองแสงรอบปากหลุมระเบิด!
   */
  carveCrater(x, y, radius, record = true) {
    const cx = Math.round(x);
    const cy = Math.round(y);
    const r = Math.max(12, Math.round(radius));
    const ctx = this.ctx;

    // 1. วาดขอบเรืองแสงตามสีธีมเฉพาะบนเนื้อดินที่มีอยู่ (source-atop)
    ctx.save();
    ctx.globalCompositeOperation = "source-atop";
    ctx.beginPath();
    ctx.arc(cx, cy, r + 5, 0, Math.PI * 2);
    ctx.fillStyle = this.theme.rimColor;
    ctx.fill();

    ctx.beginPath();
    ctx.arc(cx, cy, r + 11, 0, Math.PI * 2);
    ctx.strokeStyle = this.theme.rimGlow;
    ctx.lineWidth = 6;
    ctx.stroke();
    ctx.restore();

    // 2. เจาะหลุมโปร่งใส (destination-out)
    ctx.save();
    ctx.globalCompositeOperation = "destination-out";
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    if (record) {
      this.craters.push({ x: cx, y: cy, r });
    }
    this.refreshAlphaBuffer();
  }

  syncCraters(remoteCraters = []) {
    if (!Array.isArray(remoteCraters)) return;
    if (remoteCraters.length < this.craters.length) {
      this.generate();
    }
    for (let i = this.craters.length; i < remoteCraters.length; i++) {
      const c = remoteCraters[i];
      if (c && typeof c.x === "number" && typeof c.y === "number") {
        this.carveCrater(c.x, c.y, c.r || 42, true);
      }
    }
  }

  isSolid(x, y) {
    const ix = Math.round(x);
    const iy = Math.round(y);
    if (ix < 0 || ix >= this.width || iy < 0 || iy >= this.height) return false;
    return this.alphaBuffer[(iy * this.width + ix) * 4 + 3] > 40;
  }

  findSurfaceY(x, startY = 30) {
    const ix = Math.max(12, Math.min(this.width - 12, Math.round(x)));
    for (let y = Math.max(0, Math.round(startY)); y < this.height; y++) {
      if (this.isSolid(ix, y)) {
        return y;
      }
    }
    return this.height + 60;
  }

  getSlopeAngle(x, y) {
    const leftY = this.findLocalSurface(x - 14, y);
    const rightY = this.findLocalSurface(x + 14, y);
    if (leftY === null || rightY === null) return 0;
    return Math.max(-0.5, Math.min(0.5, Math.atan2(rightY - leftY, 28)));
  }

  findLocalSurface(x, refY) {
    const ix = Math.max(0, Math.min(this.width - 1, Math.round(x)));
    const minY = Math.max(0, Math.round(refY - 28));
    const maxY = Math.min(this.height - 1, Math.round(refY + 28));
    for (let y = minY; y <= maxY; y++) {
      if (this.isSolid(ix, y)) return y;
    }
    return null;
  }

  tryMoveHorizontal(x, y, dx, maxClimb = 16) {
    const nextX = Math.max(28, Math.min(this.width - 28, x + dx));
    if (!this.isSolid(nextX, y - 2)) {
      return { x: nextX, y, moved: true };
    }
    for (let step = 1; step <= maxClimb; step++) {
      if (!this.isSolid(nextX, y - step)) {
        return { x: nextX, y: y - step, moved: true };
      }
    }
    return { x, y, moved: false };
  }
}

export function computeLaunchVelocity(angleDeg, facing, powerRatio) {
  const rad = (angleDeg * Math.PI) / 180;
  const speed = 180 + Math.max(0.05, Math.min(1, powerRatio)) * (MAX_LAUNCH_SPEED - 180);
  return {
    vx: Math.cos(rad) * speed * facing,
    vy: -Math.sin(rad) * speed
  };
}

export function simulateTrajectory({
  startX,
  startY,
  angleDeg,
  facing,
  powerRatio,
  wind,
  gravity = GRAVITY,
  windScale = WIND_ACCEL_SCALE,
  steps = 18,
  dt = 0.042
}) {
  const { vx: initVx, vy: initVy } = computeLaunchVelocity(angleDeg, facing, powerRatio);
  const points = [];
  let x = startX;
  let y = startY;
  let vx = initVx;
  let vy = initVy;
  const windAccel = wind * windScale;

  for (let i = 0; i < steps; i++) {
    vx += windAccel * dt;
    vy += gravity * dt;
    x += vx * dt;
    y += vy * dt;
    points.push({ x, y });
    if (y > WORLD_HEIGHT + 20 || x < -40 || x > WORLD_WIDTH + 40) break;
  }
  return points;
}

export function solveAIShot({
  shooterX,
  shooterY,
  targetX,
  targetY,
  wind,
  gravity = GRAVITY,
  windScale = WIND_ACCEL_SCALE,
  inaccuracy = 0.14
}) {
  const facing = targetX >= shooterX ? 1 : -1;
  let bestAngle = 45;
  let bestPower = 0.55;
  let bestDist = Infinity;

  const candidateAngles = [25, 35, 45, 55, 65, 75];
  for (const ang of candidateAngles) {
    for (let p = 0.22; p <= 0.98; p += 0.04) {
      const { vx: ivx, vy: ivy } = computeLaunchVelocity(ang, facing, p);
      let x = shooterX;
      let y = shooterY - 30;
      let vx = ivx;
      let vy = ivy;
      const dt = 0.04;
      for (let t = 0; t < 85; t++) {
        vx += wind * windScale * dt;
        vy += gravity * dt;
        x += vx * dt;
        y += vy * dt;
        const d = Math.hypot(x - targetX, y - (targetY - 22));
        if (d < bestDist) {
          bestDist = d;
          bestAngle = ang;
          bestPower = p;
        }
        if (y > WORLD_HEIGHT + 30) break;
      }
    }
  }

  const jitterAngle = (Math.random() - 0.5) * 14 * inaccuracy;
  const jitterPower = (Math.random() - 0.5) * 0.22 * inaccuracy;

  return {
    facing,
    angle: Math.max(15, Math.min(82, Math.round(bestAngle + jitterAngle))),
    power: Math.max(0.2, Math.min(0.98, bestPower + jitterPower))
  };
}
