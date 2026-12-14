/**
 * Destructible Terrain & Artillery Ballistics Physics Engine
 * - Deterministic terrain generation (by seed) for 100% synced Multiplayer maps
 * - Pixel-accurate destructible terrain via offscreen canvas (destination-out craters)
 * - Wind force, gravity, slope climbing, pitfall detection, and trajectory prediction
 */

import { MAP_THEMES } from "./game-data.js";

export const WORLD_WIDTH = 1200;
export const WORLD_HEIGHT = 640;
export const GRAVITY = 520; // px / s^2
export const WIND_ACCEL_SCALE = 15; // wind (-15..+15) => horizontal accel
export const MAX_LAUNCH_SPEED = 940;

/**
 * Seeded PRNG (Mulberry32) เพื่อให้ทุกเครื่องใน Multiplayer สร้างภูมิประเทศเหมือนกันเป๊ะ
 */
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
    this.theme = MAP_THEMES[themeIndex % MAP_THEMES.length];

    this.canvas = document.createElement("canvas");
    this.canvas.width = this.width;
    this.canvas.height = this.height;
    this.ctx = this.canvas.getContext("2d", { willReadFrequently: true });

    this.alphaBuffer = null;
    this.craters = [];
    this.generate();
  }

  generate() {
    const ctx = this.ctx;
    const rng = createSeededRandom(this.seed);
    ctx.clearRect(0, 0, this.width, this.height);

    // สุ่มคลื่นภูเขาและเกาะลอยสไตล์ Gunbound
    const f1 = 0.004 + rng() * 0.003;
    const f2 = 0.009 + rng() * 0.005;
    const f3 = 0.019 + rng() * 0.008;
    const p1 = rng() * Math.PI * 2;
    const p2 = rng() * Math.PI * 2;
    const p3 = rng() * Math.PI * 2;
    const baseH = 385 + rng() * 45;
    const hasAbyss = rng() > 0.45; // มีร่องเหวหรือขอบเหวให้ยิงตกแมพได้

    const heights = new Float32Array(this.width);
    for (let x = 0; x < this.width; x++) {
      let y =
        baseH +
        Math.sin(x * f1 + p1) * 70 +
        Math.sin(x * f2 + p2) * 34 +
        Math.cos(x * f3 + p3) * 16;

      // ขอบซ้าย-ขวาลาดลงเป็นหน้าผาเพื่อให้ตกลงเหวได้ถ้าโดนระเบิดขอบฉาก
      const edgeLeft = Math.min(1, x / 85);
      const edgeRight = Math.min(1, (this.width - 1 - x) / 85);
      const edgeMask = Math.min(edgeLeft, edgeRight);
      if (edgeMask < 1) {
        y += (1 - edgeMask) * 290;
      }

      // เหวกลางเล็กน้อยในบางฉาก
      if (hasAbyss) {
        const centerDist = Math.abs(x - this.width * 0.5);
        if (centerDist < 62) {
          y += (1 - centerDist / 62) * 260;
        }
      }

      heights[x] = Math.max(220, Math.min(this.height + 40, y));
    }

    // วาดชั้นดินหลัก (Deep -> Mid)
    const grad = ctx.createLinearGradient(0, 220, 0, this.height);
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

    // วาดลวดลายหินใต้ดิน
    ctx.save();
    ctx.globalCompositeOperation = "source-atop";
    for (let i = 0; i < 65; i++) {
      const rx = rng() * this.width;
      const ry = 250 + rng() * (this.height - 250);
      const rw = 16 + rng() * 44;
      const rh = 8 + rng() * 20;
      ctx.fillStyle = i % 2 === 0 ? "rgba(0,0,0,0.16)" : "rgba(255,255,255,0.08)";
      ctx.beginPath();
      ctx.ellipse(rx, ry, rw, rh, rng() * Math.PI, 0, Math.PI * 2);
      ctx.fill();
    }

    // วาดชั้นผิวบน (หญ้า / หิมะ / ทราย / ลาวา)
    ctx.beginPath();
    for (let x = 0; x < this.width; x++) {
      if (x === 0) ctx.moveTo(x, heights[x]);
      else ctx.lineTo(x, heights[x]);
    }
    for (let x = this.width - 1; x >= 0; x--) {
      ctx.lineTo(x, heights[x] + 18);
    }
    ctx.closePath();
    ctx.fillStyle = this.theme.topColor;
    ctx.fill();

    // เส้นไฮไลต์ขอบผิวบน
    ctx.beginPath();
    for (let x = 0; x < this.width; x++) {
      if (x === 0) ctx.moveTo(x, heights[x] + 1.5);
      else ctx.lineTo(x, heights[x] + 1.5);
    }
    ctx.strokeStyle = "rgba(255,255,255,0.38)";
    ctx.lineWidth = 3;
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
   * ระเบิดพื้นดินให้แหว่งเป็นหลุม (Destructible Terrain)
   */
  carveCrater(x, y, radius, record = true) {
    const cx = Math.round(x);
    const cy = Math.round(y);
    const r = Math.max(12, Math.round(radius));
    const ctx = this.ctx;

    // 1. วาดรอยไหม้ขอบหลุมเฉพาะบริเวณที่มีเนื้อดิน
    ctx.save();
    ctx.globalCompositeOperation = "source-atop";
    ctx.beginPath();
    ctx.arc(cx, cy, r + 6, 0, Math.PI * 2);
    ctx.fillStyle = "rgba(15, 23, 42, 0.55)";
    ctx.fill();
    ctx.restore();

    // 2. เจาะรูโปร่งใสด้วย destination-out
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

  /**
   * รีเพลย์หลุมระเบิดที่ซิงก์มาจาก Firebase
   */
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
    return this.alphaBuffer[(iy * this.width + ix) * 4 + 3] > 35;
  }

  /**
   * หาจุดพื้นผิวสำหรับวางตัวละคร (เริ่มต้นจาก startY)
   */
  findSurfaceY(x, startY = 40) {
    const ix = Math.max(10, Math.min(this.width - 10, Math.round(x)));
    for (let y = Math.max(0, Math.round(startY)); y < this.height; y++) {
      if (this.isSolid(ix, y)) {
        return y;
      }
    }
    return this.height + 60; // ไม่มีพื้น -> ตกเหว
  }

  /**
   * คำนวณมุมเอียงของพื้นเพื่อหมุนตัวรถจิบิตามเนิน
   */
  getSlopeAngle(x, y) {
    const leftY = this.findLocalSurface(x - 12, y);
    const rightY = this.findLocalSurface(x + 12, y);
    if (leftY === null || rightY === null) return 0;
    return Math.max(-0.55, Math.min(0.55, Math.atan2(rightY - leftY, 24)));
  }

  findLocalSurface(x, refY) {
    const ix = Math.max(0, Math.min(this.width - 1, Math.round(x)));
    const minY = Math.max(0, Math.round(refY - 26));
    const maxY = Math.min(this.height - 1, Math.round(refY + 26));
    for (let y = minY; y <= maxY; y++) {
      if (this.isSolid(ix, y)) return y;
    }
    return null;
  }

  /**
   * เดินซ้าย/ขวาตามความชันของภูเขา (ปีนเนินได้สูงสุด maxClimb px)
   */
  tryMoveHorizontal(x, y, dx, maxClimb = 14) {
    const nextX = Math.max(24, Math.min(this.width - 24, x + dx));
    // ถ้าตำแหน่งข้างหน้าเป็นอากาศ -> เดินไปได้แล้วให้แรงโน้มถ่วงจัดการ
    if (!this.isSolid(nextX, y - 2)) {
      return { x: nextX, y, moved: true };
    }
    // พยายามปีนเนินทีละพิกเซล
    for (let step = 1; step <= maxClimb; step++) {
      if (!this.isSolid(nextX, y - step)) {
        return { x: nextX, y: y - step, moved: true };
      }
    }
    // ชนกำแพงชันเกินไป
    return { x, y, moved: false };
  }
}

/**
 * คำนวณความเร็วเริ่มต้นจากองศา (0..90), ทิศหันหน้า (1 | -1), และแรงยิง (0..1)
 */
export function computeLaunchVelocity(angleDeg, facing, powerRatio) {
  const rad = (angleDeg * Math.PI) / 180;
  const speed = 175 + Math.max(0.05, Math.min(1, powerRatio)) * (MAX_LAUNCH_SPEED - 175);
  return {
    vx: Math.cos(rad) * speed * facing,
    vy: -Math.sin(rad) * speed
  };
}

/**
 * จำลองเส้นวิถีโค้ง (Trajectory Preview) ให้ผู้เล่นเล็งง่ายขึ้น
 */
export function simulateTrajectory({
  startX,
  startY,
  angleDeg,
  facing,
  powerRatio,
  wind,
  steps = 26,
  dt = 0.045
}) {
  const { vx: initVx, vy: initVy } = computeLaunchVelocity(angleDeg, facing, powerRatio);
  const points = [];
  let x = startX;
  let y = startY;
  let vx = initVx;
  let vy = initVy;
  const windAccel = wind * WIND_ACCEL_SCALE;

  for (let i = 0; i < steps; i++) {
    vx += windAccel * dt;
    vy += GRAVITY * dt;
    x += vx * dt;
    y += vy * dt;
    points.push({ x, y });
    if (y > WORLD_HEIGHT + 20 || x < -40 || x > WORLD_WIDTH + 40) break;
  }
  return points;
}

/**
 * แก้สมการวิถีโค้งสำหรับ AI บอส/มอนสเตอร์ เพื่อเล็งยิงใส่ผู้เล่นอย่างสมจริง
 */
export function solveAIShot({
  shooterX,
  shooterY,
  targetX,
  targetY,
  wind,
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
      let y = shooterY - 34;
      let vx = ivx;
      let vy = ivy;
      const dt = 0.04;
      for (let t = 0; t < 85; t++) {
        vx += wind * WIND_ACCEL_SCALE * dt;
        vy += GRAVITY * dt;
        x += vx * dt;
        y += vy * dt;
        const d = Math.hypot(x - targetX, y - (targetY - 24));
        if (d < bestDist) {
          bestDist = d;
          bestAngle = ang;
          bestPower = p;
        }
        if (y > WORLD_HEIGHT + 30) break;
      }
    }
  }

  // เพิ่มความคลาดเคลื่อนตามระดับด่าน (ด่านหลังจะยิงแม่นขึ้น)
  const jitterAngle = (Math.random() - 0.5) * 14 * inaccuracy;
  const jitterPower = (Math.random() - 0.5) * 0.22 * inaccuracy;

  return {
    facing,
    angle: Math.max(15, Math.min(82, Math.round(bestAngle + jitterAngle))),
    power: Math.max(0.2, Math.min(0.98, bestPower + jitterPower))
  };
}
