/**
 * HTML5 Canvas Renderer & Layered Chibi + Real-Head Compositing Engine
 * - Cosmic / Tactical Background Renderer (Blood Eclipse, Cyber Moon, Aurora, etc.)
 * - Live Weather VFX Renderer (Rain, Snow, Embers, Volcanic Ash, Twinkling Stars)
 * - Clean dashed yellow trajectory line ending in glowing target dot (matching reference UI)
 * - img.crossOrigin = "anonymous" on every Canvas image
 */

import { WORLD_WIDTH, WORLD_HEIGHT } from "./physics.js";
import { SKILLS_META } from "./game-data.js";

const imageCache = new Map();

export function getCachedImage(url) {
  if (!url) return null;
  const cached = imageCache.get(url);
  if (cached) {
    return cached.loaded ? cached.img : null;
  }

  const img = new Image();
  img.crossOrigin = "anonymous";
  const record = { img, loaded: false, error: false };
  imageCache.set(url, record);

  img.onload = () => {
    record.loaded = true;
  };
  img.onerror = () => {
    record.error = true;
  };
  img.src = url;
  return null;
}

export function preloadImage(url) {
  return new Promise((resolve) => {
    if (!url) return resolve(null);
    const existing = imageCache.get(url);
    if (existing && existing.loaded) return resolve(existing.img);

    const img = new Image();
    img.crossOrigin = "anonymous";
    const record = { img, loaded: false, error: false };
    imageCache.set(url, record);
    img.onload = () => {
      record.loaded = true;
      resolve(img);
    };
    img.onerror = () => {
      record.error = true;
      resolve(null);
    };
    img.src = url;
  });
}

/**
 * Layered Compositing: ร่างจิบิ/ยานพาหนะ (bodyUrl) + หัวคนจริงวงกลมคมชัด (headUrl)
 * ตามค่า headTransform พร้อมโดมแก้วใสและกระบอกปืนเล็งตามมุม
 */
export function drawLayeredChibi(
  ctx,
  {
    x,
    y,
    facing = 1,
    slopeAngle = 0,
    aimAngle = 45,
    bodyUrl = "",
    headUrl = "",
    spriteUrl = "",
    headTransform = { offsetX: 0, offsetY: -36, scale: 0.92, rotation: 0 },
    reaction = "idle",
    drawCannon = true,
    scale = 0.88,
    time = 0,
    statuses = {},
    team = 0,
    hitCount = 0,
    hurtTimer = 0
  }
) {
  const bob = Math.sin(time * 4.2 + x * 0.05) * 1.4;
  const hurtShakeX = reaction === "hurt" ? Math.sin(time * 55) * 4 : 0;

  ctx.save();
  ctx.translate(x + hurtShakeX, y);
  ctx.rotate(slopeAngle);
  ctx.scale(scale, scale);

  // เงาเรืองแสงใต้พาหนะ
  ctx.fillStyle = "rgba(0, 0, 0, 0.42)";
  ctx.beginPath();
  ctx.ellipse(0, 2, 26, 6, 0, 0, Math.PI * 2);
  ctx.fill();

  // ลำกล้องปืนเล็งตามองศา
  if (drawCannon) {
    ctx.save();
    ctx.translate(0, -22);
    const rad = (aimAngle * Math.PI) / 180;
    const worldAngle = facing === 1 ? -rad : Math.PI + rad;
    ctx.rotate(worldAngle);

    ctx.fillStyle = team === 0 ? "#38bdf8" : "#fb7185";
    ctx.strokeStyle = "#0f172a";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(8, -4.5, 26, 9, 3);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = "#fde047";
    ctx.fillRect(30, -5.5, 5, 11);
    ctx.restore();
  }

  const bodyImg = getCachedImage(bodyUrl);
  const spriteImg = getCachedImage(spriteUrl);
  const headImg = getCachedImage(headUrl);

  ctx.save();
  ctx.scale(facing, 1);

  if (!bodyUrl && spriteImg) {
    ctx.drawImage(spriteImg, -40, -78 + bob, 80, 80);
  } else {
    // Layer 1: Chibi Vehicle / Body
    if (bodyImg) {
      ctx.drawImage(bodyImg, -38, -68 + bob, 76, 72);
    } else {
      ctx.fillStyle = "#38bdf8";
      ctx.beginPath();
      ctx.ellipse(0, -18 + bob, 28, 12, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    // Layer 2: Real Human Head (headUrl) ตาม headTransform
    const ht = {
      offsetX: Number(headTransform?.offsetX ?? 0),
      offsetY: Number(headTransform?.offsetY ?? -36),
      scale: Number(headTransform?.scale ?? 0.92),
      rotation: Number(headTransform?.rotation ?? 0)
    };

    ctx.save();
    const headBaseSize = 53 * ht.scale;
    const chargeSquash = reaction === "charging" ? 1 + Math.sin(time * 22) * 0.05 : 1;
    ctx.translate(ht.offsetX, ht.offsetY + bob * 1.2 - 10);
    ctx.rotate((ht.rotation * Math.PI) / 180);
    ctx.scale(chargeSquash, 1 / chargeSquash);

    // โดมแก้วใสหลังหัวสไตล์ UFO/Cockpit (ช่วยให้หัวคนจริงดูเข้ากับรถจิบิยิ่งขึ้น!)
    ctx.fillStyle = "rgba(186, 230, 253, 0.16)";
    ctx.strokeStyle = team === 0 ? "rgba(125, 211, 252, 0.65)" : "rgba(253, 164, 175, 0.65)";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(0, 2, headBaseSize * 0.52, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    if (headImg) {
      ctx.save();
      ctx.beginPath();
      ctx.arc(0, 1, headBaseSize * 0.49, 0, Math.PI * 2);
      ctx.clip();
      ctx.drawImage(headImg, -headBaseSize / 2, -headBaseSize / 2, headBaseSize, headBaseSize);
      ctx.restore();
    } else {
      ctx.fillStyle = "#fed7aa";
      ctx.beginPath();
      ctx.arc(0, 0, headBaseSize * 0.4, 0, Math.PI * 2);
      ctx.fill();
    }

    // Dynamic Reaction Overlays + หัวโนปูดบนตัวจิบิในสนามเมื่อโดนยิง
    if (reaction === "charging") {
      ctx.strokeStyle = "rgba(250, 204, 21, 0.9)";
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(0, 1, headBaseSize * 0.56, 0, Math.PI * 2);
      ctx.stroke();
    } else if (reaction === "hurt") {
      ctx.fillStyle = "rgba(239, 68, 68, 0.36)";
      ctx.beginPath();
      ctx.arc(0, 1, headBaseSize * 0.5, 0, Math.PI * 2);
      ctx.fill();
    } else if (reaction === "low_hp") {
      ctx.fillStyle = "#38bdf8";
      ctx.beginPath();
      ctx.arc(headBaseSize * 0.36, -headBaseSize * 0.28, 4.5, 0, Math.PI * 2);
      ctx.fill();
    }

    if (hitCount >= 1 || hurtTimer > 0) {
      const throb = 1 + Math.sin(time * 16) * 0.12;
      ctx.save();
      ctx.translate(headBaseSize * 0.16, -headBaseSize * 0.5);
      ctx.scale(throb, throb);
      ctx.fillStyle = "#fb7185";
      ctx.strokeStyle = "#881337";
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.ellipse(0, 0, 6.5, 8.5, 0.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      if (hitCount >= 2) {
        ctx.beginPath();
        ctx.ellipse(1, -8, 4.5, 5.5, -0.15, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
      ctx.restore();
    }

    ctx.restore();
  }

  ctx.restore(); // undo facing

  // เอฟเฟกต์สถานะสกิล 5 รูปแบบ
  if (statuses?.shieldTurns > 0) {
    ctx.save();
    const pulse = 0.6 + Math.sin(time * 8) * 0.2;
    ctx.strokeStyle = `rgba(56, 189, 248, ${pulse})`;
    ctx.fillStyle = "rgba(56, 189, 248, 0.14)";
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(0, -30, 44, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  if (statuses?.stunTurns > 0) {
    ctx.save();
    for (let i = 0; i < 3; i++) {
      const a = time * 5 + (i * Math.PI * 2) / 3;
      const sx = Math.cos(a) * 22;
      const sy = -64 + Math.sin(a) * 6;
      ctx.fillStyle = "#fde047";
      ctx.beginPath();
      ctx.arc(sx, sy, 4, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  if (statuses?.slowTurns > 0) {
    ctx.save();
    ctx.fillStyle = "rgba(168, 85, 247, 0.45)";
    ctx.beginPath();
    ctx.ellipse(0, -2, 30, 7, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  if (statuses?.lifestealActive) {
    ctx.save();
    ctx.strokeStyle = "rgba(244, 63, 94, 0.85)";
    ctx.lineWidth = 2;
    ctx.setLineDash([5, 4]);
    ctx.beginPath();
    ctx.arc(0, -30, 38, time * 3, time * 3 + Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  ctx.restore();
}

/**
 * วาดกรอบรูปโปรไฟล์ด้านบน (TEAM ALPHA / TEAM BETA) พร้อมเอฟเฟกต์การ์ตูนสุดฮาเมื่อโดนโจมตี:
 * - หัวโน / หัวปูด (ก้อนปูดสีชมพูแดงเต้นตุบๆ + ปูดซ้อน 2 ชั้นเมื่อโดนหนัก!)
 * - ตาบวม (รอยช้ำม่วงคล้ำ + ถุงตาบวมตุ่ย)
 * - ตาเข / ตาหมุน (ลูกตาเหล่เข้าหากัน + ดาวมึนหัว + พลาสเตอร์แปะแก้ม)
 */
export function renderPortraitDisplay(
  canvas,
  {
    headUrl = "",
    hp = 100,
    maxHp = 100,
    hitCount = 0,
    hurtTimer = 0,
    reaction = "idle",
    time = 0
  }
) {
  if (!canvas) return;
  const ctx = canvas.getContext("2d");
  const w = canvas.width;
  const h = canvas.height;
  ctx.clearRect(0, 0, w, h);

  const lostRatio = maxHp > 0 ? Math.max(0, 1 - hp / maxHp) : 0;
  const isFreshHit = hurtTimer > 0;
  const shakeX = isFreshHit ? Math.sin(time * 62) * 3.5 : 0;
  const shakeY = isFreshHit ? Math.cos(time * 54) * 2.5 : 0;

  ctx.save();
  ctx.translate(shakeX, shakeY);

  // พื้นหลังในกรอบรูป
  const bg = ctx.createRadialGradient(w * 0.5, h * 0.5, 8, w * 0.5, h * 0.5, w * 0.65);
  bg.addColorStop(0, isFreshHit ? "#7f1d1d" : "#1e293b");
  bg.addColorStop(1, "#090d1a");
  ctx.fillStyle = bg;
  ctx.fillRect(-6, -6, w + 12, h + 12);

  // รูปใบหน้าผู้เล่นที่อัปโหลดมา วาดเต็มกรอบสี่เหลี่ยมคมชัด เห็นหน้าคนจริงชัดเจน 100%!
  const headImg = getCachedImage(headUrl);
  if (headImg) {
    ctx.drawImage(headImg, 0, 2, w, h - 2);
  } else {
    ctx.fillStyle = "#fed7aa";
    ctx.beginPath();
    ctx.arc(w * 0.5, h * 0.56, w * 0.34, 0, Math.PI * 2);
    ctx.fill();
  }

  // แสงกะพริบแดงบางๆ ตอนเพิ่งโดนระเบิดสดๆ
  if (isFreshHit) {
    ctx.fillStyle = `rgba(244, 63, 94, ${0.18 + 0.12 * Math.sin(time * 28)})`;
    ctx.fillRect(0, 0, w, h);
  }

  const showSwollenEye = isFreshHit || hitCount >= 1 || lostRatio >= 0.12;
  const showCrossEyes = isFreshHit || lostRatio >= 0.65;
  const showHeadBump = isFreshHit || hitCount >= 1 || lostRatio >= 0.1;
  const showDoubleBump = (isFreshHit && hitCount >= 2) || hitCount >= 2 || lostRatio >= 0.45;
  const showBothSwollen = hitCount >= 3 || lostRatio >= 0.6;

  // 1. ตาบวมช้ำแบบโปร่งแสง (เห็นดวงตาและใบหน้าจริงชัดเจน ไม่ทึบบังหน้า!)
  if (showSwollenEye) {
    const drawBruise = (ex, ey) => {
      ctx.save();
      ctx.fillStyle = "rgba(126, 34, 206, 0.28)";
      ctx.beginPath();
      ctx.ellipse(ex, ey + 3, w * 0.13, h * 0.09, -0.12, 0, Math.PI * 2);
      ctx.fill();

      // เส้นขอบถุงใต้ตาบวมเล็กๆ
      ctx.strokeStyle = "rgba(190, 24, 93, 0.72)";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(ex, ey + 2, w * 0.1, 0.2, Math.PI - 0.2);
      ctx.stroke();
      ctx.restore();
    };
    drawBruise(w * 0.35, h * 0.49);
    if (showBothSwollen) {
      drawBruise(w * 0.65, h * 0.49);
    }
  }

  // 2. ตาเข / ตาหมุนมึนงง (ขนาดกะทัดรัดโปร่งแสง แสดงจังหวะโดนอัดหรือเลือดวิกฤต โดยยังเห็นหน้าคนจริงชัด)
  if (showCrossEyes) {
    const drawGoofyEye = (ex, ey, isLeft) => {
      ctx.save();
      ctx.globalAlpha = isFreshHit ? 0.82 : 0.68;
      ctx.fillStyle = "#ffffff";
      ctx.strokeStyle = "#0f172a";
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.arc(ex, ey, w * 0.072, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      let px = ex + (isLeft ? w * 0.034 : -w * 0.034);
      let py = ey;
      if (isFreshHit) {
        const spin = time * (isLeft ? 18 : -16);
        px = ex + Math.cos(spin) * (w * 0.032);
        py = ey + Math.sin(spin) * (h * 0.032);
      }
      ctx.fillStyle = "#0f172a";
      ctx.beginPath();
      ctx.arc(px, py, w * 0.03, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    };

    drawGoofyEye(w * 0.37, h * 0.46, true);
    drawGoofyEye(w * 0.63, h * 0.46, false);
  }

  // 3. แก้มแดง + พลาสเตอร์แปะแผลเล็กๆ มุมแก้มล่าง
  if (showSwollenEye) {
    ctx.save();
    ctx.fillStyle = "rgba(244, 63, 94, 0.32)";
    ctx.beginPath();
    ctx.arc(w * 0.74, h * 0.68, w * 0.08, 0, Math.PI * 2);
    ctx.fill();

    ctx.translate(w * 0.24, h * 0.74);
    ctx.rotate(-0.28);
    ctx.fillStyle = "#fef3c7";
    ctx.strokeStyle = "#92400e";
    ctx.lineWidth = 1.3;
    ctx.beginPath();
    ctx.roundRect(-8, -3, 16, 6, 2);
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  // 4. หัวโน / หัวปูดเต้นตุบๆ มุมบนศีรษะ (ไม่บังใบหน้า!)
  if (showHeadBump) {
    const throb = 1 + Math.sin(time * 16) * 0.1;
    ctx.save();
    ctx.translate(w * 0.73, h * 0.17);
    ctx.rotate(0.25);
    ctx.scale(throb, throb);

    // ก้อนโนชั้นแรก
    const bumpGrad = ctx.createRadialGradient(-2, -3, 2, 0, 0, w * 0.16);
    bumpGrad.addColorStop(0, "#fda4af");
    bumpGrad.addColorStop(0.6, "#f43f5e");
    bumpGrad.addColorStop(1, "#9f1239");
    ctx.fillStyle = bumpGrad;
    ctx.strokeStyle = "#4c0519";
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.ellipse(0, 0, w * 0.125, h * 0.145, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // ไฮไลต์เงาวาวบนหัวโน
    ctx.fillStyle = "rgba(255, 255, 255, 0.6)";
    ctx.beginPath();
    ctx.ellipse(-3, -4, w * 0.038, h * 0.025, -0.4, 0, Math.PI * 2);
    ctx.fill();

    // ก้อนปูดซ้อนชั้นที่ 2 (หัวปูดสองชั้นสุดฮาเมื่อโดนหนัก!)
    if (showDoubleBump) {
      ctx.fillStyle = bumpGrad;
      ctx.beginPath();
      ctx.ellipse(2, -h * 0.13, w * 0.085, h * 0.1, -0.25, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }

    // ขีดเส้นปวดตุบๆ รอบหัวโน (💢)
    ctx.strokeStyle = "#fef08a";
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.moveTo(w * 0.14, -h * 0.08);
    ctx.lineTo(w * 0.2, -h * 0.13);
    ctx.moveTo(w * 0.15, 0);
    ctx.lineTo(w * 0.22, -0.01);
    ctx.stroke();
    ctx.restore();
  }

  // 5. ดาวมึนหัวบินวนรอบหน้าผากเมื่อเลือดเหลือน้อยหรือเพิ่งโดนอัด
  if (isFreshHit || lostRatio >= 0.55) {
    ctx.save();
    for (let i = 0; i < 3; i++) {
      const ang = time * 5.5 + (i * Math.PI * 2) / 3;
      const sx = w * 0.5 + Math.cos(ang) * (w * 0.32);
      const sy = h * 0.2 + Math.sin(ang) * (h * 0.06);
      ctx.fillStyle = "#fde047";
      ctx.strokeStyle = "#713f12";
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.arc(sx, sy, 3.6, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
    ctx.restore();
  }

  ctx.restore();
}

export class GameRenderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext("2d");
    this.width = WORLD_WIDTH;
    this.height = WORLD_HEIGHT;
    this.viewHeight = WORLD_HEIGHT;
    this.cameraTopY = 0;
    this.customSettings = null;
    this.canvas.width = this.width;
    this.canvas.height = this.viewHeight;

    // ดวงดาวบนฟ้า
    this.stars = Array.from({ length: 55 }, (_, i) => ({
      x: (i * 197) % WORLD_WIDTH,
      y: 25 + ((i * 89) % 360),
      r: 1 + (i % 3) * 0.7,
      phase: i * 0.7
    }));

    // เมฆลอยช้าๆ
    this.clouds = Array.from({ length: 5 }, (_, i) => ({
      x: 110 + i * 265,
      y: 78 + (i % 3) * 48,
      scale: 0.75 + (i % 3) * 0.22,
      speed: 5 + (i % 3) * 4
    }));

    // อนุภาคสภาพอากาศ (ฝน / หิมะ / เถ้าไฟ / ละอองจันทรุปราคา)
    this.weatherDots = Array.from({ length: 75 }, (_, i) => ({
      x: Math.random() * WORLD_WIDTH,
      y: Math.random() * WORLD_HEIGHT,
      size: 1.5 + (i % 4) * 0.9,
      speed: 40 + (i % 5) * 28,
      drift: (Math.random() - 0.5) * 24
    }));
  }

  setCustomSettings(settings) {
    this.customSettings = settings || null;
  }

  /**
   * ปรับความสูง Canvas ให้ตรงกับสัดส่วนจอจริงแบบเต็มความกว้าง 100% (ไม่มีขอบดำซ้าย-ขวา และภาพไม่บีบ!)
   */
  syncViewport(projectiles = []) {
    const rect = this.canvas.getBoundingClientRect();
    if (rect.width > 40 && rect.height > 40) {
      const targetVH = Math.max(
        320,
        Math.min(680, Math.round(this.width * (rect.height / rect.width)))
      );
      if (this.canvas.height !== targetVH || this.canvas.width !== this.width) {
        this.canvas.width = this.width;
        this.canvas.height = targetVH;
        this.viewHeight = targetVH;
      }
    }

    // ยึดขอบล่างของโลก (WORLD_HEIGHT) เข้ากับขอบล่างจอ และเลื่อนกล้องตามกระสุนมุมสูงอย่างนุ่มนวล
    const baseTopY = this.height - this.viewHeight;
    let targetTopY = baseTopY;
    if (projectiles && projectiles.length > 0) {
      let minPy = Infinity;
      for (const p of projectiles) {
        if (p.y < minPy) minPy = p.y;
      }
      if (minPy - 55 < baseTopY) {
        targetTopY = Math.max(-220, minPy - 55);
      }
    }
    this.cameraTopY += (targetTopY - this.cameraTopY) * 0.16;
  }

  render(state) {
    const ctx = this.ctx;
    const {
      terrain,
      weather,
      hazard,
      hazardY,
      supplyDrops,
      units,
      activeUnitId,
      projectiles,
      particles,
      floatingTexts,
      trajectoryPoints,
      wind,
      time,
      shakeAmount
    } = state;

    this.syncViewport(projectiles);

    // 1. วาดพื้นหลังท้องฟ้าเต็มจอเสมอก่อนเลื่อนกล้อง
    const envCfg = this.customSettings?.environment || {};
    const sky = ctx.createLinearGradient(0, 0, 0, this.viewHeight);
    sky.addColorStop(0, envCfg.skyTopColor || terrain.theme.skyTop);
    sky.addColorStop(1, envCfg.skyBottomColor || terrain.theme.skyBottom);
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, this.width, this.viewHeight);

    const customBgImg = envCfg.customBgUrl ? getCachedImage(envCfg.customBgUrl) : null;
    if (customBgImg) {
      ctx.drawImage(customBgImg, 0, 0, this.width, this.viewHeight);
    }

    ctx.save();
    ctx.translate(0, -this.cameraTopY);
    if (shakeAmount > 0.2) {
      ctx.translate(
        (Math.random() - 0.5) * shakeAmount,
        (Math.random() - 0.5) * shakeAmount
      );
    }

    // 1.5 ดวงดาว + ดวงจันทร์/สุริยุปราคา + ภูเขาเงาด้านหลัง (ข้ามถ้าใส่รูปพื้นหลังเอง)
    if (!customBgImg) {
      this.drawCosmicSky(ctx, terrain.theme, wind, time, true);
    }

    // 2. อนุภาคสภาพอากาศด้านหลัง (ฝน / หิมะ / ละอองไฟ)
    if (envCfg.showWeatherParticles !== false) {
      this.drawWeatherVFX(ctx, weather, wind, time, 0.55);
    }

    // 3. ภูมิประเทศทำลายได้ขอบนีออน (Destructible Terrain)
    ctx.drawImage(terrain.canvas, 0, 0);

    // 3.5 รูปสิ่งปลูกสร้างตรงกลางด่านแบบกำหนดเอง (ถ้าตั้งค่าใน Dashboard)
    if (envCfg.showStructure !== false && envCfg.customStructureUrl) {
      const structImg = getCachedImage(envCfg.customStructureUrl);
      if (structImg) {
        const cx = this.width * 0.5;
        const groundY = terrain.findSurfaceY(cx, 8);
        ctx.drawImage(structImg, cx - 70, groundY - 120, 140, 120);
      }
    }

    // 4. เส้นเล็งสีเหลืองประ + จุดปลายทาง (เหมือนภาพต้นแบบเป๊ะ!)
    if (trajectoryPoints && trajectoryPoints.length > 1) {
      this.drawDashedTrajectory(ctx, trajectoryPoints);
    }

    // 4.5 กล่องไอเทมช่วยเหลือตกจากฟ้า (Supply Crate Drops พร้อมร่มชูชีพ!)
    if (supplyDrops && supplyDrops.length > 0) {
      for (const crate of supplyDrops) {
        this.drawSupplyCrate(ctx, crate, time);
      }
    }

    // 5. ตัวละครทั้งหมด
    for (const unit of units) {
      if (!unit.alive) continue;
      const isActive = unit.id === activeUnitId;

      const activeHeadUrl =
        unit.reactionHeads?.[unit.reaction] ||
        unit.reactionHeads?.idle ||
        unit.headUrl ||
        "";

      drawLayeredChibi(ctx, {
        x: unit.x,
        y: unit.y,
        facing: unit.facing,
        slopeAngle: unit.slopeAngle || 0,
        aimAngle: unit.angle,
        bodyUrl: unit.bodyUrl,
        headUrl: activeHeadUrl,
        spriteUrl: unit.spriteUrl,
        headTransform: unit.headTransform,
        reaction: unit.reaction,
        drawCannon: true,
        scale: unit.tier === "boss" ? 1.28 : 1.15,
        time,
        statuses: unit.statuses,
        team: unit.team,
        hitCount: unit.hitCount || 0,
        hurtTimer: unit.hurtTimer || 0
      });

      this.drawCleanUnitTag(ctx, unit, isActive, time);
    }

    // 5.5 ระดับน้ำท่วม / ลาวาหลอมเหลว / บึงกรด / น้ำแข็ง ที่ค่อยๆ สูงขึ้นบีบเกมให้จบเร็ว!
    if (hazard && typeof hazardY === "number" && hazardY < this.height) {
      this.drawRisingHazard(ctx, hazard, hazardY, time);
    }

    // 6. กระสุน
    for (const p of projectiles) {
      this.drawProjectile(ctx, p);
    }

    // 7. เอฟเฟกต์ระเบิด
    for (const pt of particles) {
      ctx.save();
      const alpha = Math.max(0, pt.life / pt.maxLife);
      ctx.globalAlpha = alpha;
      if (pt.type === "image" && pt.imageUrl) {
        const expImg = getCachedImage(pt.imageUrl);
        if (expImg) {
          const prog = 1 - alpha;
          const sz = (pt.maxRadius || 60) * (0.7 + prog * 1.1);
          ctx.drawImage(expImg, pt.x - sz, pt.y - sz, sz * 2, sz * 2);
        }
      } else if (pt.type === "ring") {
        ctx.strokeStyle = pt.color;
        ctx.lineWidth = pt.size;
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, pt.radius, 0, Math.PI * 2);
        ctx.stroke();
      } else {
        ctx.fillStyle = pt.color;
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, pt.size, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    // 8. อนุภาคสภาพอากาศด้านหน้าบางส่วน
    if (envCfg.showWeatherParticles !== false) {
      this.drawWeatherVFX(ctx, weather, wind, time, 0.35);
    }

    // 9. ตัวเลขดาเมจลอย
    for (const ft of floatingTexts) {
      ctx.save();
      ctx.globalAlpha = Math.max(0, Math.min(1, (ft.life / ft.maxLife) * 1.4));
      ctx.font = `800 ${ft.size || 20}px "Segoe UI", system-ui, sans-serif`;
      ctx.textAlign = "center";
      ctx.lineWidth = 4;
      ctx.strokeStyle = "rgba(8, 12, 24, 0.9)";
      ctx.strokeText(ft.text, ft.x, ft.y);
      ctx.fillStyle = ft.color || "#fde047";
      ctx.fillText(ft.text, ft.x, ft.y);
      ctx.restore();
    }

    ctx.restore();
  }

  drawCosmicSky(ctx, theme, wind, time, skipSkyFill = false) {
    if (!skipSkyFill) {
      const sky = ctx.createLinearGradient(0, 0, 0, this.height);
      sky.addColorStop(0, theme.skyTop);
      sky.addColorStop(1, theme.skyBottom);
      ctx.fillStyle = sky;
      ctx.fillRect(0, 0, this.width, this.height);
    }

    // ดวงดาวระยิบระยับ
    for (const st of this.stars) {
      const alpha = 0.25 + 0.55 * (0.5 + 0.5 * Math.sin(time * 2.2 + st.phase));
      ctx.fillStyle = `rgba(255, 245, 250, ${alpha})`;
      ctx.beginPath();
      ctx.arc(st.x, st.y, st.r, 0, Math.PI * 2);
      ctx.fill();
    }

    // ดวงอาทิตย์/จันทรุปราคา/ออโรร่าประจำฉาก
    const cx = this.width * 0.73;
    const cy = 128;
    ctx.save();
    if (theme.celestialType === "eclipse") {
      // จันทรุปราคาสีเลือด (เหมือนภาพต้นแบบ!)
      const glow = ctx.createRadialGradient(cx, cy, 34, cx, cy, 130);
      glow.addColorStop(0, "rgba(255, 56, 108, 0.85)");
      glow.addColorStop(0.45, "rgba(225, 29, 72, 0.32)");
      glow.addColorStop(1, "rgba(225, 29, 72, 0)");
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(cx, cy, 130, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = "#0e0712";
      ctx.beginPath();
      ctx.arc(cx, cy, 42, 0, Math.PI * 2);
      ctx.fill();
    } else if (theme.celestialType === "cyber_moon") {
      const glow = ctx.createRadialGradient(cx, cy, 28, cx, cy, 120);
      glow.addColorStop(0, "rgba(56, 189, 248, 0.65)");
      glow.addColorStop(1, "rgba(56, 189, 248, 0)");
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(cx, cy, 120, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = "#bae6fd";
      ctx.beginPath();
      ctx.arc(cx, cy, 38, 0, Math.PI * 2);
      ctx.fill();
    } else if (theme.celestialType === "aurora") {
      for (let i = 0; i < 3; i++) {
        const ag = ctx.createLinearGradient(180 + i * 260, 40, 340 + i * 260, 250);
        ag.addColorStop(0, "rgba(45, 212, 191, 0)");
        ag.addColorStop(0.5, `rgba(56, 189, 248, ${0.18 + Math.sin(time + i) * 0.06})`);
        ag.addColorStop(1, "rgba(168, 85, 247, 0)");
        ctx.fillStyle = ag;
        ctx.fillRect(100, 30, this.width - 200, 220);
      }
    } else {
      const sunColor =
        theme.celestialType === "golden_sun"
          ? "rgba(250, 204, 21, 0.7)"
          : theme.celestialType === "magma_sun"
          ? "rgba(249, 115, 22, 0.75)"
          : "rgba(74, 222, 128, 0.55)";
      const glow = ctx.createRadialGradient(cx, cy, 24, cx, cy, 118);
      glow.addColorStop(0, sunColor);
      glow.addColorStop(1, "rgba(0,0,0,0)");
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(cx, cy, 118, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = "rgba(255,255,255,0.85)";
      ctx.beginPath();
      ctx.arc(cx, cy, 34, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();

    // เมฆก้อนนุ่มลอยตามลม
    ctx.fillStyle = theme.cloudColor;
    for (const c of this.clouds) {
      const drift = (c.x + time * (c.speed + wind * 2.5)) % (this.width + 260);
      const dx = drift < -130 ? drift + this.width + 260 : drift - 130;
      const dy = c.y;
      const s = c.scale;
      ctx.beginPath();
      ctx.arc(dx, dy, 24 * s, 0, Math.PI * 2);
      ctx.arc(dx + 22 * s, dy - 8 * s, 28 * s, 0, Math.PI * 2);
      ctx.arc(dx + 48 * s, dy, 22 * s, 0, Math.PI * 2);
      ctx.arc(dx - 20 * s, dy + 4 * s, 18 * s, 0, Math.PI * 2);
      ctx.fill();
    }

    // ภูเขาเงาพารัลแลกซ์ด้านหลัง 2 ชั้น (Silhouette Mountain Ridges)
    ctx.fillStyle = theme.ridgeFar || "rgba(0,0,0,0.25)";
    ctx.beginPath();
    ctx.moveTo(0, this.height);
    ctx.lineTo(0, 380);
    ctx.lineTo(190, 265);
    ctx.lineTo(410, 365);
    ctx.lineTo(660, 235);
    ctx.lineTo(910, 355);
    ctx.lineTo(1120, 260);
    ctx.lineTo(this.width, 350);
    ctx.lineTo(this.width, this.height);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = theme.ridgeNear || "rgba(0,0,0,0.35)";
    ctx.beginPath();
    ctx.moveTo(0, this.height);
    ctx.lineTo(0, 440);
    ctx.lineTo(270, 330);
    ctx.lineTo(520, 430);
    ctx.lineTo(800, 315);
    ctx.lineTo(1040, 425);
    ctx.lineTo(this.width, 340);
    ctx.lineTo(this.width, this.height);
    ctx.closePath();
    ctx.fill();
  }

  drawWeatherVFX(ctx, weather, wind, time, opacityScale = 0.5) {
    if (!weather) return;
    const type = weather.particleType;
    ctx.save();

    if (type === "rain") {
      ctx.strokeStyle = `rgba(125, 211, 252, ${0.55 * opacityScale})`;
      ctx.lineWidth = 1.6;
      for (const d of this.weatherDots) {
        const x = ((d.x + time * (wind * 24 + 40)) % this.width + this.width) % this.width;
        const y = (d.y + time * (d.speed * 7.5)) % this.height;
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(x + wind * 1.4 + 3, y + 18);
        ctx.stroke();
      }
    } else if (type === "snow") {
      ctx.fillStyle = `rgba(240, 249, 255, ${0.85 * opacityScale})`;
      for (const d of this.weatherDots) {
        const x = ((d.x + Math.sin(time * 1.6 + d.y) * 26 + time * wind * 14) % this.width + this.width) % this.width;
        const y = (d.y + time * d.speed * 1.3) % this.height;
        ctx.beginPath();
        ctx.arc(x, y, d.size * 1.15, 0, Math.PI * 2);
        ctx.fill();
      }
    } else if (type === "embers" || type === "ash") {
      const col = type === "embers" ? "255, 180, 195" : "251, 146, 60";
      for (const d of this.weatherDots) {
        const x = ((d.x + Math.sin(time * 1.2 + d.y * 0.05) * 32 + time * wind * 10) % this.width + this.width) % this.width;
        // ลอยขึ้นฟ้าช้าๆ เหมือนละอองพลังงานจันทรุปราคาในภาพต้นแบบ
        const y = ((d.y - time * d.speed * 0.55) % this.height + this.height) % this.height;
        const glowAlpha = (0.35 + 0.45 * Math.sin(time * 3 + d.x)) * opacityScale;
        ctx.fillStyle = `rgba(${col}, ${Math.max(0.08, glowAlpha)})`;
        ctx.beginPath();
        ctx.arc(x, y, d.size * 1.1, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    ctx.restore();
  }

  /**
   * วาดคลื่นน้ำท่วม / ลาวาเดือด / น้ำกรด / ทะเลน้ำแข็ง ด้านล่างฉากที่สูงขึ้นทุกเทิร์น
   */
  drawRisingHazard(ctx, hazard, hazardY, time) {
    ctx.save();
    const grad = ctx.createLinearGradient(0, hazardY - 8, 0, this.height);
    grad.addColorStop(0, hazard.topColor);
    grad.addColorStop(1, hazard.deepColor);

    ctx.beginPath();
    ctx.moveTo(0, this.height);
    for (let x = 0; x <= this.width; x += 18) {
      const wave =
        Math.sin(x * 0.022 + time * 3.4) * 5.5 +
        Math.cos(x * 0.048 - time * 2.3) * 3;
      ctx.lineTo(x, hazardY + wave);
    }
    ctx.lineTo(this.width, this.height);
    ctx.closePath();
    ctx.fillStyle = grad;
    ctx.fill();

    // เส้นสันคลื่นเรืองแสง
    ctx.beginPath();
    for (let x = 0; x <= this.width; x += 18) {
      const wave =
        Math.sin(x * 0.022 + time * 3.4) * 5.5 +
        Math.cos(x * 0.048 - time * 2.3) * 3;
      if (x === 0) ctx.moveTo(x, hazardY + wave);
      else ctx.lineTo(x, hazardY + wave);
    }
    ctx.shadowColor = hazard.glowColor;
    ctx.shadowBlur = 12;
    ctx.strokeStyle = hazard.crestColor;
    ctx.lineWidth = 3.2;
    ctx.stroke();
    ctx.shadowBlur = 0;

    // ฟองลาวาปุดๆ / ฟองคลื่น
    ctx.fillStyle = hazard.bubbleColor;
    for (let i = 0; i < 18; i++) {
      const bx = ((i * 97 + time * (16 + (i % 4) * 8)) % this.width);
      const depth = Math.max(8, this.height - hazardY);
      const by = hazardY + 6 + ((i * 37 - time * 24) % depth + depth) % depth;
      const br = 2 + (i % 3) * 1.5;
      ctx.globalAlpha = 0.55;
      ctx.beginPath();
      ctx.arc(bx, by, br, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  /**
   * วาดกล่องไอเทมช่วยเหลือ (Supply Drop) ขณะกางร่มชูชีพลอยลงมา และเมื่อวางบนพื้น
   */
  drawSupplyCrate(ctx, crate, time) {
    ctx.save();
    const sway = crate.landed ? 0 : Math.sin(time * 3.5 + crate.x * 0.05) * 0.14;
    ctx.translate(crate.x, crate.y);
    ctx.rotate(sway);

    // ร่มชูชีพขณะกำลังลอยลงมา
    if (!crate.landed) {
      ctx.strokeStyle = "rgba(255, 255, 255, 0.7)";
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(-18, -42);
      ctx.lineTo(-9, -24);
      ctx.moveTo(18, -42);
      ctx.lineTo(9, -24);
      ctx.moveTo(0, -44);
      ctx.lineTo(0, -24);
      ctx.stroke();

      ctx.fillStyle = crate.color || "#38bdf8";
      ctx.strokeStyle = "#0f172a";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(0, -42, 20, Math.PI, 0);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }

    // แสงออร่ากระพริบรอบกล่องเมื่อตกลงพื้นแล้ว
    if (crate.landed) {
      const pulse = 0.45 + 0.3 * Math.sin(time * 6);
      ctx.strokeStyle = crate.color || "#fde047";
      ctx.globalAlpha = pulse;
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(0, -13, 22 + Math.sin(time * 6) * 2, 0, Math.PI * 2);
      ctx.stroke();
      ctx.globalAlpha = 1;
    }

    // ตัวกล่องไอเทม
    ctx.fillStyle = "#1e293b";
    ctx.strokeStyle = crate.color || "#fde047";
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.roundRect(-14, -26, 28, 26, 5);
    ctx.fill();
    ctx.stroke();

    // แถบคาดกล่อง
    ctx.fillStyle = "rgba(255,255,255,0.12)";
    ctx.fillRect(-12, -16, 24, 6);

    // ไอคอนข้างกล่อง
    ctx.font = '15px "Segoe UI Emoji", system-ui, sans-serif';
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(crate.icon || "🎁", 0, -13);

    // ป้ายบอกชื่อของดรอปเล็กๆ ด้านบน
    const bob = Math.sin(time * 5) * 2.5;
    ctx.font = '800 10px "Segoe UI", system-ui, sans-serif';
    ctx.lineWidth = 2.5;
    ctx.strokeStyle = "#090d1a";
    ctx.strokeText(crate.label || "ITEM", 0, -33 + bob);
    ctx.fillStyle = "#fef08a";
    ctx.fillText(crate.label || "ITEM", 0, -33 + bob);

    ctx.restore();
  }

  /**
   * เส้นเล็งสีเหลืองประ + จุดกลมปลายเส้น (ตรงตามภาพต้นแบบ)
   */
  drawDashedTrajectory(ctx, points) {
    const maxPts = Math.min(10, points.length);
    ctx.save();
    ctx.strokeStyle = "rgba(250, 204, 21, 0.85)";
    ctx.lineWidth = 2.2;
    ctx.setLineDash([6, 6]);
    ctx.beginPath();
    for (let i = 0; i < maxPts; i++) {
      if (i === 0) ctx.moveTo(points[i].x, points[i].y);
      else ctx.lineTo(points[i].x, points[i].y);
    }
    ctx.stroke();

    const last = points[maxPts - 1];
    ctx.setLineDash([]);
    ctx.fillStyle = "#fde047";
    ctx.shadowColor = "#fde047";
    ctx.shadowBlur = 8;
    ctx.beginPath();
    ctx.arc(last.x, last.y, 4.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  /**
   * ป้ายชื่อ + หลอดเลือดขนาดกะทัดรัดเหนือหัวตัวละคร + ลูกศรสามเหลี่ยมสีเหลืองชี้ตัวที่ถึงเทิร์น
   */
  drawCleanUnitTag(ctx, unit, isActive, time) {
    const topY = unit.y - (unit.tier === "boss" ? 92 : 82);
    const barW = 54;
    const barH = 5.5;

    ctx.save();
    // ลูกศรสามเหลี่ยมสีเหลืองสำหรับตัวที่กำลังเล่น
    if (isActive) {
      const bounce = Math.sin(time * 6.5) * 3.5;
      const ay = topY - 22 + bounce;
      ctx.fillStyle = "#facc15";
      ctx.beginPath();
      ctx.moveTo(unit.x, ay + 9);
      ctx.lineTo(unit.x - 6.5, ay);
      ctx.lineTo(unit.x + 6.5, ay);
      ctx.closePath();
      ctx.fill();
    }

    // ชื่อตัวละครเหนือหลอดเลือด
    ctx.font = '700 12px "Segoe UI", system-ui, sans-serif';
    ctx.textAlign = "center";
    ctx.lineWidth = 3;
    ctx.strokeStyle = "rgba(8, 12, 24, 0.9)";
    ctx.strokeText(unit.name, unit.x, topY - 7);
    ctx.fillStyle = isActive ? "#fde68a" : "#f1f5f9";
    ctx.fillText(unit.name, unit.x, topY - 7);

    // หลอดเลือดเล็กสีเขียวคมชัดใต้ชื่อ
    ctx.fillStyle = "rgba(15, 23, 42, 0.85)";
    ctx.beginPath();
    ctx.roundRect(unit.x - barW / 2, topY - 2, barW, barH, 2.5);
    ctx.fill();

    const pct = Math.max(0, Math.min(1, unit.hp / unit.maxHp));
    ctx.fillStyle = pct > 0.45 ? "#4ade80" : pct > 0.22 ? "#facc15" : "#fb7185";
    ctx.beginPath();
    ctx.roundRect(unit.x - barW / 2, topY - 2, barW * pct, barH, 2.5);
    ctx.fill();

    // ไอคอนสถานะ
    const badges = [];
    if (unit.statuses?.stunTurns > 0) badges.push(SKILLS_META.stun.icon);
    if (unit.statuses?.slowTurns > 0) badges.push(SKILLS_META.slow.icon);
    if (unit.statuses?.shieldTurns > 0) badges.push(SKILLS_META.shield.icon);
    if (unit.statuses?.lifestealActive) badges.push(SKILLS_META.lifesteal.icon);
    if (badges.length > 0) {
      ctx.font = "13px system-ui, sans-serif";
      ctx.fillText(badges.join(" "), unit.x, topY - 28);
    }

    ctx.restore();
  }

  drawProjectile(ctx, p) {
    ctx.save();
    if (p.trail && p.trail.length > 1) {
      ctx.beginPath();
      for (let i = 0; i < p.trail.length; i++) {
        const pt = p.trail[i];
        if (i === 0) ctx.moveTo(pt.x, pt.y);
        else ctx.lineTo(pt.x, pt.y);
      }
      ctx.strokeStyle = p.trailColor || "rgba(250, 204, 21, 0.6)";
      ctx.lineWidth = p.shotType === "ss" ? 6 : 3;
      ctx.lineCap = "round";
      ctx.stroke();
    }

    ctx.translate(p.x, p.y);
    ctx.rotate(Math.atan2(p.vy, p.vx));

    const projCfg = this.customSettings?.projectiles || {};
    const slotKeyMap = {
      cannon: projCfg.cannonUrl,
      cluster: projCfg.clusterUrl,
      laser: projCfg.laserUrl,
      skill: projCfg.skillUrl,
      ss: projCfg.ssUrl,
      barrage: projCfg.barrageUrl
    };
    const bulletUrl = p.customBulletUrl || slotKeyMap[p.weaponKey] || "";
    const bulletImg = bulletUrl ? getCachedImage(bulletUrl) : null;
    const bulletScale = Number(projCfg.scale || 1.0);

    if (bulletImg) {
      const sz = (p.shotType === "ss" ? 40 : 28) * bulletScale;
      ctx.drawImage(bulletImg, -sz / 2, -sz / 2, sz, sz);
    } else {
      const r = (p.shotType === "ss" ? 10 : 6.5) * bulletScale;
      ctx.shadowColor = p.color || "#fde047";
      ctx.shadowBlur = 10;
      ctx.fillStyle = p.color || "#fde047";
      ctx.beginPath();
      ctx.ellipse(0, 0, r * 1.35, r * 0.88, 0, 0, Math.PI * 2);
      ctx.fill();

      ctx.shadowBlur = 0;
      ctx.fillStyle = "#ffffff";
      ctx.beginPath();
      ctx.arc(1.5, 0, r * 0.4, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }
}
