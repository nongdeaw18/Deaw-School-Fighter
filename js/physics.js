/**
 * Destructible Terrain & Artillery Ballistics Physics Engine
 * - Compact 1120x560 world so characters & structures appear large and crisp on mobile
 * - Central elevated hill + Destructible Center Structures (Castle, House, Brick Wall, Temple Arch)
 *   forcing true Gunbound parabolic arc shots (and destructible brick-by-brick!)
 */

import { MAP_THEMES } from "./game-data.js";

export const WORLD_WIDTH = 1120;
export const WORLD_HEIGHT = 560;
export const GRAVITY = 500;
export const WIND_ACCEL_SCALE = 15;
export const MAX_LAUNCH_SPEED = 900;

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
  constructor(seed = 101, themeIndex = 0, envOverride = null) {
    this.width = WORLD_WIDTH;
    this.height = WORLD_HEIGHT;
    this.seed = seed;
    this.themeIndex = themeIndex % MAP_THEMES.length;
    const baseTheme = MAP_THEMES[this.themeIndex];
    this.envOverride = envOverride || {};
    this.theme = {
      ...baseTheme,
      ...(this.envOverride.groundTopColor ? { midColor: this.envOverride.groundTopColor } : {}),
      ...(this.envOverride.groundDeepColor ? { deepColor: this.envOverride.groundDeepColor } : {}),
      ...(this.envOverride.rimColor ? { rimColor: this.envOverride.rimColor } : {})
    };

    this.canvas = document.createElement("canvas");
    this.canvas.width = this.width;
    this.canvas.height = this.height;
    this.ctx = this.canvas.getContext("2d", { willReadFrequently: true });

    this.alphaBuffer = null;
    this.craters = [];
    this.structureType = "castle";
    this.generate();
  }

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

    // ออกแบบภูมิประเทศ 3 ยอดเขา: เนินฝั่งซ้ายและเนินฝั่งขวาสูงขึ้นชัดเจน (หนีน้ำได้นานขึ้น!)
    // คั่นด้วยร่องหุบเขา และมีภูเขากลาง + ปราสาท/ก้อนอิฐสูงสุดตรงกลางเพื่อบังคับยิงวิถีโค้งเสมอ
    const numAnchors = 16;
    const anchors = [];
    for (let i = 0; i <= numAnchors; i++) {
      const t = i / numAnchors;
      const ax = t * this.width;

      // 1) เนินสูงฝั่งซ้าย (Team Alpha: t ~ 0.16) และเนินสูงฝั่งขวา (Team Beta: t ~ 0.84) ยกสูงขึ้น ~75px!
      const distLeft = Math.abs(t - 0.16);
      const leftHill = distLeft < 0.17 ? Math.cos((distLeft / 0.17) * (Math.PI / 2)) * (82 + rng() * 18) : 0;

      const distRight = Math.abs(t - 0.84);
      const rightHill = distRight < 0.17 ? Math.cos((distRight / 0.17) * (Math.PI / 2)) * (82 + rng() * 18) : 0;

      // 2) เนินเขากลางสูงสุด (Center Fortress: t ~ 0.50) กั้นวิถีกระสุนตรง
      const distCenter = Math.abs(t - 0.5);
      const centerRidge =
        distCenter < 0.18 ? Math.pow(Math.cos((distCenter / 0.18) * (Math.PI / 2)), 0.85) * (128 + rng() * 22) : 0;

      const jitter = (rng() - 0.5) * 18;
      let ay = 434 - Math.max(leftHill, rightHill, centerRidge) + jitter;
      ay = Math.max(274, Math.min(452, ay));
      anchors.push({ x: ax, y: ay });
    }

    const heights = new Float32Array(this.width);
    for (let x = 0; x < this.width; x++) {
      const segFloat = (x / this.width) * numAnchors;
      const idx = Math.min(numAnchors - 1, Math.floor(segFloat));
      const localT = segFloat - idx;
      const smoothT = (1 - Math.cos(localT * Math.PI)) * 0.5;
      heights[x] = anchors[idx].y * (1 - smoothT) + anchors[idx + 1].y * smoothT;
    }

    // 1. วาดชั้นดินหลัก
    const grad = ctx.createLinearGradient(0, 280, 0, this.height);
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

    // ลวดลายหินใต้ดิน
    ctx.save();
    ctx.globalCompositeOperation = "source-atop";
    for (let i = 0; i < 40; i++) {
      const rx = rng() * this.width;
      const ry = 310 + rng() * (this.height - 300);
      const rw = 22 + rng() * 56;
      const rh = 10 + rng() * 26;
      ctx.fillStyle = i % 2 === 0 ? this.theme.rockLight : this.theme.rockDark;
      ctx.beginPath();
      ctx.ellipse(rx, ry, rw, rh, rng() * Math.PI, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();

    // 2. วาดเส้นขอบนีออนบนสันเขา
    ctx.save();
    ctx.beginPath();
    for (let x = 0; x < this.width; x++) {
      if (x === 0) ctx.moveTo(x, heights[x] + 1.5);
      else ctx.lineTo(x, heights[x] + 1.5);
    }
    ctx.shadowColor = this.theme.rimColor;
    ctx.shadowBlur = 10;
    ctx.strokeStyle = this.theme.rimColor;
    ctx.lineWidth = 4.5;
    ctx.stroke();
    ctx.restore();

    // 3. สร้างสิ่งปลูกสร้างทำลายได้ตรงกลางด่าน (ถ้าไม่ได้ปิดหรือใส่รูปเองจาก Dashboard)
    const types = ["castle", "bricks", "house", "fortress"];
    this.structureType = types[Math.floor(rng() * types.length)];
    if (this.envOverride?.showStructure !== false && !this.envOverride?.customStructureUrl) {
      const centerX = Math.round(this.width * 0.5);
      const groundCenterY = heights[centerX];
      this.drawDestructibleCenterStructure(ctx, centerX, groundCenterY, this.structureType, rng);
    }

    this.craters = [];
    this.refreshAlphaBuffer();
  }

  /**
   * วาดปราสาท / บ้าน / กำแพงอิฐ ลงบน Terrain Canvas โดยตรง (ชนกระสุนจริง และระเบิดแหว่งได้จริง!)
   */
  drawDestructibleCenterStructure(ctx, cx, baseGroundY, type, rng) {
    const baseY = baseGroundY + 14; // ฝังฐานลงในเนื้อเนินดินไม่ให้ลอย
    const accent = this.theme.rimColor;

    // ฟังก์ชันช่วยวาดบล็อกก้อนอิฐมีร่องปูน
    const drawBrickWall = (x, y, w, h, brickFill, mortarStroke) => {
      ctx.fillStyle = brickFill;
      ctx.strokeStyle = mortarStroke;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.roundRect(x, y, w, h, 3);
      ctx.fill();
      ctx.stroke();

      const rowH = 14;
      const colW = 24;
      ctx.save();
      ctx.beginPath();
      ctx.rect(x, y, w, h);
      ctx.clip();
      ctx.strokeStyle = "rgba(15, 23, 42, 0.55)";
      ctx.lineWidth = 1.6;
      let rowIdx = 0;
      for (let by = y; by < y + h; by += rowH) {
        ctx.beginPath();
        ctx.moveTo(x, by);
        ctx.lineTo(x + w, by);
        ctx.stroke();
        const offset = (rowIdx % 2) * (colW / 2);
        for (let bx = x + offset; bx < x + w; bx += colW) {
          ctx.beginPath();
          ctx.moveTo(bx, by);
          ctx.lineTo(bx, by + rowH);
          ctx.stroke();
        }
        rowIdx++;
      }
      ctx.restore();

      // ขอบแสงนีออนด้านบนกำแพง
      ctx.save();
      ctx.strokeStyle = accent;
      ctx.shadowColor = accent;
      ctx.shadowBlur = 8;
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + w, y);
      ctx.stroke();
      ctx.restore();
    };

    ctx.save();
    if (type === "castle") {
      // 🏰 ปราสาทหินตรงกลางพร้อมหอคอยคู่และใบเสมา
      drawBrickWall(cx - 64, baseY - 82, 128, 86, "#334155", "#0f172a");
      // หอคอยซ้าย-ขวาสูงขึ้นไปอีก
      drawBrickWall(cx - 82, baseY - 118, 38, 122, "#475569", "#0f172a");
      drawBrickWall(cx + 44, baseY - 118, 38, 122, "#475569", "#0f172a");
      // ใบเสมาบนยอดปราสาท
      for (let bx = cx - 82; bx <= cx + 68; bx += 22) {
        drawBrickWall(bx, baseY - 132, 14, 15, "#64748b", "#0f172a");
      }
      // หน้าต่างไฟเรืองแสง
      ctx.fillStyle = "#fde047";
      ctx.beginPath();
      ctx.arc(cx - 63, baseY - 88, 6, Math.PI, 0);
      ctx.rect(cx - 69, baseY - 88, 12, 14);
      ctx.arc(cx + 63, baseY - 88, 6, Math.PI, 0);
      ctx.rect(cx + 57, baseY - 88, 12, 14);
      ctx.fill();
      // ประตูโค้งตรงกลาง
      ctx.fillStyle = "#1e293b";
      ctx.strokeStyle = accent;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(cx, baseY - 28, 18, Math.PI, 0);
      ctx.lineTo(cx + 18, baseY);
      ctx.lineTo(cx - 18, baseY);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    } else if (type === "house") {
      // 🏠 บ้านหอคอยหลังคาจั่วบนยอดเนินกลาง
      drawBrickWall(cx - 56, baseY - 76, 112, 80, "#7c2d12", "#291515");
      // ปล่องไฟอิฐ
      drawBrickWall(cx + 24, baseY - 122, 22, 48, "#57534e", "#1c1917");
      // หลังคาทรงจั่วสามเหลี่ยม
      ctx.fillStyle = "#b91c1c";
      ctx.strokeStyle = accent;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(cx - 72, baseY - 74);
      ctx.lineTo(cx, baseY - 134);
      ctx.lineTo(cx + 72, baseY - 74);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      // หน้าต่างบ้านสว่างอบอุ่น
      ctx.fillStyle = "#fef08a";
      ctx.strokeStyle = "#451a03";
      ctx.lineWidth = 2;
      ctx.fillRect(cx - 32, baseY - 56, 22, 22);
      ctx.strokeRect(cx - 32, baseY - 56, 22, 22);
      ctx.fillRect(cx + 10, baseY - 56, 22, 22);
      ctx.strokeRect(cx + 10, baseY - 56, 22, 22);
    } else if (type === "bricks") {
      // 🧱 กำแพงก้อนอิฐพีระมิดหลายชั้นสไตล์คลาสสิก
      drawBrickWall(cx - 78, baseY - 46, 156, 50, "#9a3412", "#27120b");
      drawBrickWall(cx - 56, baseY - 88, 112, 44, "#c2410c", "#27120b");
      drawBrickWall(cx - 32, baseY - 126, 64, 40, "#ea580c", "#27120b");
    } else {
      // ⛩️ ป้อมปราการซุ้มศิลาโบราณ
      drawBrickWall(cx - 68, baseY - 105, 36, 108, "#3f3f46", "#18181b");
      drawBrickWall(cx + 32, baseY - 105, 36, 108, "#3f3f46", "#18181b");
      drawBrickWall(cx - 84, baseY - 130, 168, 28, "#52525b", "#18181b");
      drawBrickWall(cx - 42, baseY - 152, 84, 24, "#71717a", "#18181b");
    }
    ctx.restore();
  }

  refreshAlphaBuffer() {
    const img = this.ctx.getImageData(0, 0, this.width, this.height);
    this.alphaBuffer = img.data;
  }

  carveCrater(x, y, radius, record = true) {
    const cx = Math.round(x);
    const cy = Math.round(y);
    const r = Math.max(12, Math.round(radius));
    const ctx = this.ctx;

    ctx.save();
    ctx.globalCompositeOperation = "source-atop";
    ctx.beginPath();
    ctx.arc(cx, cy, r + 4.5, 0, Math.PI * 2);
    ctx.fillStyle = this.theme.rimColor;
    ctx.fill();

    ctx.beginPath();
    ctx.arc(cx, cy, r + 9, 0, Math.PI * 2);
    ctx.strokeStyle = this.theme.rimGlow;
    ctx.lineWidth = 5;
    ctx.stroke();
    ctx.restore();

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
    if (!Array.isArray(remoteCraters) || remoteCraters.length === 0) return;
    for (const c of remoteCraters) {
      if (!c || typeof c.x !== "number" || typeof c.y !== "number") continue;
      const cx = Math.round(c.x);
      const cy = Math.round(c.y);
      const cr = Math.max(12, Math.round(c.r || 42));
      const exists = this.craters.some(
        (lc) => Math.abs(lc.x - cx) <= 2 && Math.abs(lc.y - cy) <= 2 && Math.abs(lc.r - cr) <= 2
      );
      if (!exists) {
        this.carveCrater(cx, cy, cr, true);
      }
    }
  }

  isSolid(x, y) {
    const ix = Math.round(x);
    const iy = Math.round(y);
    if (ix < 0 || ix >= this.width || iy < 0 || iy >= this.height) return false;
    return this.alphaBuffer[(iy * this.width + ix) * 4 + 3] > 40;
  }

  findSurfaceY(x, startY = 20) {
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
    const nextX = Math.max(32, Math.min(this.width - 32, x + dx));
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
  const speed = 175 + Math.max(0.05, Math.min(1, powerRatio)) * (MAX_LAUNCH_SPEED - 175);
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
  terrain = null,
  gravity = GRAVITY,
  windScale = WIND_ACCEL_SCALE,
  inaccuracy = 0.14
}) {
  const facing = targetX >= shooterX ? 1 : -1;
  let bestAngle = 55;
  let bestPower = 0.62;
  let bestDist = Infinity;

  // เน้นมุมโด่ง 40°..78° เพื่อให้ AI ยิงโค้งข้ามปราสาท/กำแพงอิฐตรงกลางได้จริง!
  const candidateAngles = [40, 48, 56, 64, 72, 78];
  for (const ang of candidateAngles) {
    for (let p = 0.25; p <= 0.98; p += 0.04) {
      const { vx: ivx, vy: ivy } = computeLaunchVelocity(ang, facing, p);
      let x = shooterX + facing * 24;
      let y = shooterY - 28;
      let vx = ivx;
      let vy = ivy;
      const dt = 0.04;
      for (let t = 0; t < 95; t++) {
        vx += wind * windScale * dt;
        vy += gravity * dt;
        x += vx * dt;
        y += vy * dt;
        if (terrain && t > 3 && y >= 0 && terrain.isSolid(x, y)) {
          const dHit = Math.hypot(x - targetX, y - (targetY - 22));
          if (dHit < bestDist) {
            bestDist = dHit;
            bestAngle = ang;
            bestPower = p;
          }
          break;
        }
        const d = Math.hypot(x - targetX, y - (targetY - 22));
        if (d < 26 && d < bestDist) {
          bestDist = d;
          bestAngle = ang;
          bestPower = p;
          break;
        }
        if (y > WORLD_HEIGHT + 30) break;
      }
    }
  }

  const jitterAngle = (Math.random() - 0.5) * 12 * inaccuracy;
  const jitterPower = (Math.random() - 0.5) * 0.18 * inaccuracy;

  return {
    facing,
    angle: Math.max(20, Math.min(84, Math.round(bestAngle + jitterAngle))),
    power: Math.max(0.22, Math.min(0.98, bestPower + jitterPower))
  };
}
