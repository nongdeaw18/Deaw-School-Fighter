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
    team = 0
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
    const headBaseSize = 46 * ht.scale;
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

    // Dynamic Reaction Overlays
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

export class GameRenderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext("2d");
    this.width = WORLD_WIDTH;
    this.height = WORLD_HEIGHT;
    this.canvas.width = this.width;
    this.canvas.height = this.height;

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

  render(state) {
    const ctx = this.ctx;
    const {
      terrain,
      weather,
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

    ctx.save();
    if (shakeAmount > 0.2) {
      ctx.translate(
        (Math.random() - 0.5) * shakeAmount,
        (Math.random() - 0.5) * shakeAmount
      );
    }

    // 1. ท้องฟ้า + ดวงจันทร์/สุริยุปราคา + ภูเขาเงาด้านหลัง
    this.drawCosmicSky(ctx, terrain.theme, wind, time);

    // 2. อนุภาคสภาพอากาศด้านหลัง (ฝน / หิมะ / ละอองไฟ)
    this.drawWeatherVFX(ctx, weather, wind, time, 0.55);

    // 3. ภูมิประเทศทำลายได้ขอบนีออน (Destructible Terrain)
    ctx.drawImage(terrain.canvas, 0, 0);

    // 4. เส้นเล็งสีเหลืองประ + จุดปลายทาง (เหมือนภาพต้นแบบเป๊ะ!)
    if (trajectoryPoints && trajectoryPoints.length > 1) {
      this.drawDashedTrajectory(ctx, trajectoryPoints);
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
        scale: unit.tier === "boss" ? 1.02 : 0.88,
        time,
        statuses: unit.statuses,
        team: unit.team
      });

      this.drawCleanUnitTag(ctx, unit, isActive, time);
    }

    // 6. กระสุน
    for (const p of projectiles) {
      this.drawProjectile(ctx, p);
    }

    // 7. เอฟเฟกต์ระเบิด
    for (const pt of particles) {
      ctx.save();
      ctx.globalAlpha = Math.max(0, pt.life / pt.maxLife);
      if (pt.type === "ring") {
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
    this.drawWeatherVFX(ctx, weather, wind, time, 0.35);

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

  drawCosmicSky(ctx, theme, wind, time) {
    // ไล่เฉดท้องฟ้า
    const sky = ctx.createLinearGradient(0, 0, 0, this.height);
    sky.addColorStop(0, theme.skyTop);
    sky.addColorStop(1, theme.skyBottom);
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, this.width, this.height);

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
    const topY = unit.y - 68;
    const barW = 46;
    const barH = 5;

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

    const r = p.shotType === "ss" ? 10 : 6.5;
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
    ctx.restore();
  }
}
