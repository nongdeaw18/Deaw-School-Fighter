/**
 * HTML5 Canvas Renderer & Layered Chibi + Real-Head Compositing Engine
 * -------------------------------------------------------------------
 * - ตั้งค่า img.crossOrigin = "anonymous" สำหรับรูปบน Canvas ทุกใบ
 * - ประกอบร่าง Chibi Vehicle/Body (bodyUrl) + Real Human Head (headUrl)
 *   ตามค่า headTransform { offsetX, offsetY, scale, rotation }
 * - รองรับ spriteUrl แบบชิ้นเดียวเป็น Fallback
 * - รองรับ Dynamic Reaction Heads (idle, charging, hurt, low_hp)
 */

import { WORLD_WIDTH, WORLD_HEIGHT } from "./physics.js";
import { SKILLS_META } from "./game-data.js";

// =========================================================================
// Safe Image Loader (crossOrigin = "anonymous" ทุกใบ)
// =========================================================================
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

/**
 * Preload รูปและคืน Promise (มีประโยชน์ใน Dashboard Preview)
 */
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
 * ฟังก์ชันกลางสำหรับวาดตัวละครจิบิ + หัวคนจริงแบบ Layered Compositing
 * ใช้ร่วมกันได้ทั้งในหน้าเกมหลัก (index.html) และหน้า Preview (dashboard.html)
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
    scale = 1,
    time = 0,
    statuses = {}
  }
) {
  const bob = Math.sin(time * 4.5 + x * 0.05) * 1.5;
  const hurtShakeX = reaction === "hurt" ? Math.sin(time * 55) * 4 : 0;

  ctx.save();
  ctx.translate(x + hurtShakeX, y);
  ctx.rotate(slopeAngle);
  ctx.scale(scale, scale);

  // เงาใต้รถ/ตัวละคร
  ctx.fillStyle = "rgba(15, 23, 42, 0.35)";
  ctx.beginPath();
  ctx.ellipse(0, 1, 28, 7, 0, 0, Math.PI * 2);
  ctx.fill();

  // วาดลำกล้องปืนตามองศาเล็ง (Cannon Barrel)
  if (drawCannon) {
    ctx.save();
    ctx.translate(0, -24);
    const rad = (aimAngle * Math.PI) / 180;
    const worldAngle = facing === 1 ? -rad : Math.PI + rad;
    ctx.rotate(worldAngle);

    ctx.fillStyle = "#334155";
    ctx.strokeStyle = "#0f172a";
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.roundRect(6, -6, 32, 12, 4);
    ctx.fill();
    ctx.stroke();

    // ปากกระบอกปืน
    ctx.fillStyle = "#facc15";
    ctx.fillRect(32, -7.5, 7, 15);
    ctx.strokeRect(32, -7.5, 7, 15);
    ctx.restore();
  }

  // ถ้าใช้ spriteUrl แบบชิ้นเดียวเป็น Fallback (เมื่อไม่มี bodyUrl)
  const bodyImg = getCachedImage(bodyUrl);
  const spriteImg = getCachedImage(spriteUrl);
  const headImg = getCachedImage(headUrl);

  ctx.save();
  ctx.scale(facing, 1);

  if (!bodyUrl && spriteImg) {
    ctx.drawImage(spriteImg, -44, -84 + bob, 88, 88);
  } else {
    // Layer 1: ร่างจิบิ / ยานพาหนะ (bodyUrl)
    if (bodyImg) {
      ctx.drawImage(bodyImg, -42, -74 + bob, 84, 78);
    } else {
      // Placeholder ระหว่างโหลด
      ctx.fillStyle = "#38bdf8";
      ctx.strokeStyle = "#0f172a";
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.roundRect(-28, -42 + bob, 56, 36, 12);
      ctx.fill();
      ctx.stroke();
    }

    // Layer 2: หัวคนจริงพื้นหลังโปร่งใส (headUrl) ตาม headTransform
    const ht = {
      offsetX: Number(headTransform?.offsetX ?? 0),
      offsetY: Number(headTransform?.offsetY ?? -36),
      scale: Number(headTransform?.scale ?? 0.92),
      rotation: Number(headTransform?.rotation ?? 0)
    };

    ctx.save();
    const headBaseSize = 54 * ht.scale;
    const chargeSquash = reaction === "charging" ? 1 + Math.sin(time * 22) * 0.05 : 1;
    ctx.translate(ht.offsetX, ht.offsetY + bob * 1.4 - 16);
    ctx.rotate((ht.rotation * Math.PI) / 180);
    ctx.scale(chargeSquash, 1 / chargeSquash);

    if (headImg) {
      ctx.drawImage(headImg, -headBaseSize / 2, -headBaseSize / 2, headBaseSize, headBaseSize);
    } else {
      // Fallback circle head
      ctx.fillStyle = "#fed7aa";
      ctx.strokeStyle = "#0f172a";
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(0, 0, headBaseSize * 0.42, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }

    // Dynamic Reaction Visual Overlays (เห็นชัดแม้ผู้เล่นใส่รูปหัวเดียว!)
    if (reaction === "charging") {
      ctx.strokeStyle = "rgba(250, 204, 21, 0.85)";
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(0, 0, headBaseSize * 0.56, 0, Math.PI * 2);
      ctx.stroke();
    } else if (reaction === "hurt") {
      ctx.fillStyle = "rgba(239, 68, 68, 0.34)";
      ctx.beginPath();
      ctx.arc(0, 0, headBaseSize * 0.48, 0, Math.PI * 2);
      ctx.fill();
    } else if (reaction === "low_hp") {
      // หยดเหงื่ออนิเมะเมื่อเลือดวิกฤต
      ctx.fillStyle = "#38bdf8";
      ctx.strokeStyle = "#0f172a";
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(headBaseSize * 0.35, -headBaseSize * 0.35);
      ctx.quadraticCurveTo(headBaseSize * 0.52, -headBaseSize * 0.15, headBaseSize * 0.35, -headBaseSize * 0.08);
      ctx.quadraticCurveTo(headBaseSize * 0.18, -headBaseSize * 0.15, headBaseSize * 0.35, -headBaseSize * 0.35);
      ctx.fill();
      ctx.stroke();
    }

    ctx.restore();
  }

  ctx.restore(); // undo facing flip

  // =========================================================================
  // เอฟเฟกต์สถานะ (5 Skills VFX)
  // =========================================================================
  if (statuses?.shieldTurns > 0) {
    ctx.save();
    const pulse = 0.65 + Math.sin(time * 8) * 0.2;
    ctx.strokeStyle = `rgba(56, 189, 248, ${pulse})`;
    ctx.fillStyle = "rgba(56, 189, 248, 0.16)";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(0, -34, 48, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  if (statuses?.stunTurns > 0) {
    ctx.save();
    ctx.strokeStyle = "#facc15";
    ctx.lineWidth = 2.5;
    for (let i = 0; i < 3; i++) {
      const a = time * 5 + (i * Math.PI * 2) / 3;
      const sx = Math.cos(a) * 26;
      const sy = -72 + Math.sin(a) * 8;
      ctx.beginPath();
      ctx.moveTo(sx - 5, sy);
      ctx.lineTo(sx, sy - 6);
      ctx.lineTo(sx + 5, sy);
      ctx.lineTo(sx, sy + 6);
      ctx.closePath();
      ctx.fillStyle = "#fde047";
      ctx.fill();
      ctx.stroke();
    }
    ctx.restore();
  }

  if (statuses?.slowTurns > 0) {
    ctx.save();
    ctx.fillStyle = "rgba(168, 85, 247, 0.45)";
    ctx.beginPath();
    ctx.ellipse(0, -4, 34, 9, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  if (statuses?.lifestealActive) {
    ctx.save();
    ctx.strokeStyle = "rgba(244, 63, 94, 0.8)";
    ctx.lineWidth = 2;
    ctx.setLineDash([6, 4]);
    ctx.beginPath();
    ctx.arc(0, -34, 42, time * 3, time * 3 + Math.PI * 2);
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
    this.clouds = Array.from({ length: 8 }, (_, i) => ({
      x: i * 175,
      y: 45 + (i % 3) * 58,
      w: 95 + (i % 4) * 35,
      h: 28 + (i % 3) * 10,
      speed: 8 + (i % 3) * 6
    }));
  }

  render(state) {
    const ctx = this.ctx;
    const {
      terrain,
      units,
      activeUnitId,
      projectiles,
      particles,
      floatingTexts,
      trajectoryPoints,
      wind,
      time,
      shakeAmount,
      chargeRatio,
      lastPowerRatio
    } = state;

    ctx.save();
    // Screen Shake เมื่อระเบิดแรง
    if (shakeAmount > 0.2) {
      ctx.translate(
        (Math.random() - 0.5) * shakeAmount,
        (Math.random() - 0.5) * shakeAmount
      );
    }

    // 1. ท้องฟ้า + เมฆพารัลแลกซ์เคลื่อนที่ตามแรงลม
    this.drawSky(ctx, terrain.theme, wind, time);

    // 2. ภูมิประเทศทำลายได้ (Destructible Terrain Canvas)
    ctx.drawImage(terrain.canvas, 0, 0);

    // 3. เส้นวิถีโค้ง (Trajectory Preview)
    if (trajectoryPoints && trajectoryPoints.length > 0) {
      this.drawTrajectory(ctx, trajectoryPoints);
    }

    // 4. ตัวละครทั้งหมด (Players & Monsters/Bosses)
    for (const unit of units) {
      if (!unit.alive) continue;
      const isActive = unit.id === activeUnitId;

      // วงแหวนบอกเทิร์นปัจจุบัน
      if (isActive) {
        ctx.save();
        ctx.strokeStyle = unit.team === 0 ? "#38bdf8" : "#fb7185";
        ctx.lineWidth = 3;
        ctx.setLineDash([8, 5]);
        ctx.beginPath();
        ctx.ellipse(unit.x, unit.y + 2, 34, 10, 0, 0, Math.PI * 2);
        ctx.stroke();

        // ลูกศรชี้ด้านบนหัว
        const arrowY = unit.y - 108 + Math.sin(time * 7) * 5;
        ctx.setLineDash([]);
        ctx.fillStyle = unit.team === 0 ? "#facc15" : "#f43f5e";
        ctx.beginPath();
        ctx.moveTo(unit.x, arrowY + 12);
        ctx.lineTo(unit.x - 9, arrowY);
        ctx.lineTo(unit.x + 9, arrowY);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      }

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
        scale: unit.tier === "boss" ? 1.16 : unit.tier === "miniboss" ? 1.05 : 1,
        time,
        statuses: unit.statuses
      });

      this.drawUnitOverheadHUD(ctx, unit, isActive);

      // วาดวงกลมบอกองศาขณะเล็งสำหรับตัวที่กำลังเล่น
      if (isActive && unit.isLocalControl) {
        this.drawAimProtractor(ctx, unit, chargeRatio, lastPowerRatio);
      }
    }

    // 5. กระสุน (Projectiles)
    for (const p of projectiles) {
      this.drawProjectile(ctx, p);
    }

    // 6. เอฟเฟกต์ระเบิดและควัน (Particles)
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

    // 7. ตัวเลขดาเมจและข้อความสถานะลอยขึ้น (Floating Texts)
    for (const ft of floatingTexts) {
      ctx.save();
      ctx.globalAlpha = Math.max(0, Math.min(1, ft.life / ft.maxLife * 1.4));
      ctx.font = `900 ${ft.size || 22}px system-ui, sans-serif`;
      ctx.textAlign = "center";
      ctx.lineWidth = 4;
      ctx.strokeStyle = "#0f172a";
      ctx.strokeText(ft.text, ft.x, ft.y);
      ctx.fillStyle = ft.color || "#fde047";
      ctx.fillText(ft.text, ft.x, ft.y);
      ctx.restore();
    }

    ctx.restore();
  }

  drawSky(ctx, theme, wind, time) {
    const sky = ctx.createLinearGradient(0, 0, 0, this.height);
    sky.addColorStop(0, theme.skyTop);
    sky.addColorStop(1, theme.skyBottom);
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, this.width, this.height);

    // ดวงอาทิตย์ / ดวงจันทร์ประดับฉาก
    ctx.save();
    ctx.fillStyle = "rgba(255, 255, 255, 0.14)";
    ctx.beginPath();
    ctx.arc(this.width * 0.82, 105, 58, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "rgba(255, 255, 255, 0.25)";
    ctx.beginPath();
    ctx.arc(this.width * 0.82, 105, 36, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // เมฆลอยตามทิศแรงลม
    ctx.fillStyle = theme.cloudColor;
    for (const c of this.clouds) {
      const drift = (c.x + time * (c.speed + wind * 3.5)) % (this.width + 260);
      const drawX = drift < -130 ? drift + this.width + 260 : drift - 130;
      ctx.beginPath();
      ctx.ellipse(drawX, c.y, c.w * 0.5, c.h * 0.5, 0, 0, Math.PI * 2);
      ctx.ellipse(drawX - c.w * 0.25, c.y + 6, c.w * 0.34, c.h * 0.42, 0, 0, Math.PI * 2);
      ctx.ellipse(drawX + c.w * 0.25, c.y + 6, c.w * 0.34, c.h * 0.42, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    // เส้นลมจางๆ เมื่อมีลมแรง
    if (Math.abs(wind) >= 2) {
      ctx.save();
      ctx.strokeStyle = "rgba(255,255,255,0.12)";
      ctx.lineWidth = 2;
      const dir = Math.sign(wind);
      for (let i = 0; i < 6; i++) {
        const y = 70 + i * 75;
        const rawX = ((time * wind * 28 + i * 230) % (this.width + 200) + this.width + 200) % (this.width + 200) - 100;
        ctx.beginPath();
        ctx.moveTo(rawX, y);
        ctx.lineTo(rawX + dir * (28 + Math.abs(wind) * 3), y);
        ctx.stroke();
      }
      ctx.restore();
    }
  }

  drawTrajectory(ctx, points) {
    ctx.save();
    for (let i = 0; i < points.length; i++) {
      const pt = points[i];
      const alpha = Math.max(0.12, 1 - i / points.length);
      const radius = Math.max(2.2, 5.2 - i * 0.12);
      ctx.fillStyle = `rgba(250, 204, 21, ${alpha})`;
      ctx.strokeStyle = `rgba(15, 23, 42, ${alpha * 0.8})`;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, radius, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
    ctx.restore();
  }

  drawAimProtractor(ctx, unit, chargeRatio, lastPowerRatio) {
    ctx.save();
    ctx.translate(unit.x, unit.y - 24);
    const rad = (unit.angle * Math.PI) / 180;
    const worldAngle = unit.facing === 1 ? -rad : Math.PI + rad;

    // โค้งบอกองศา
    ctx.strokeStyle = "rgba(255, 255, 255, 0.25)";
    ctx.lineWidth = 2;
    ctx.beginPath();
    if (unit.facing === 1) {
      ctx.arc(0, 0, 56, -Math.PI / 2, 0);
    } else {
      ctx.arc(0, 0, 56, Math.PI, Math.PI * 1.5);
    }
    ctx.stroke();

    // เส้นทิศเล็ง
    const len = 64 + (chargeRatio > 0 ? chargeRatio * 24 : 0);
    ctx.strokeStyle = chargeRatio > 0 ? "#facc15" : "rgba(56, 189, 248, 0.8)";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(Math.cos(worldAngle) * 34, Math.sin(worldAngle) * 34);
    ctx.lineTo(Math.cos(worldAngle) * len, Math.sin(worldAngle) * len);
    ctx.stroke();

    // ป้ายองศาเล็กๆ
    ctx.font = "800 13px system-ui, sans-serif";
    ctx.textAlign = "center";
    const tx = Math.cos(worldAngle) * 76;
    const ty = Math.sin(worldAngle) * 76;
    ctx.fillStyle = "#0f172a";
    ctx.fillText(`${Math.round(unit.angle)}°`, tx + 1, ty + 1);
    ctx.fillStyle = "#fde047";
    ctx.fillText(`${Math.round(unit.angle)}°`, tx, ty);

    // จุดบอกแรงยิงรอบก่อน
    if (lastPowerRatio > 0) {
      ctx.fillStyle = "rgba(244, 63, 94, 0.85)";
      const lx = Math.cos(worldAngle) * (36 + lastPowerRatio * 48);
      const ly = Math.sin(worldAngle) * (36 + lastPowerRatio * 48);
      ctx.beginPath();
      ctx.arc(lx, ly, 3.5, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.restore();
  }

  drawUnitOverheadHUD(ctx, unit, isActive) {
    const barW = 68;
    const barH = 8;
    const bx = unit.x - barW / 2;
    const by = unit.y + 12;

    // ชื่อ + Tier badge
    ctx.save();
    ctx.font = "700 12px system-ui, sans-serif";
    ctx.textAlign = "center";
    const label = unit.tier === "boss" ? `👑 ${unit.name}` : unit.tier === "miniboss" ? `💀 ${unit.name}` : unit.name;
    ctx.lineWidth = 3;
    ctx.strokeStyle = "#0f172a";
    ctx.strokeText(label, unit.x, by + 23);
    ctx.fillStyle = unit.team === 0 ? "#bae6fd" : "#fecdd3";
    ctx.fillText(label, unit.x, by + 23);

    // แถบ HP
    ctx.fillStyle = "rgba(15, 23, 42, 0.85)";
    ctx.beginPath();
    ctx.roundRect(bx - 1, by - 1, barW + 2, barH + 2, 4);
    ctx.fill();

    const hpPct = Math.max(0, Math.min(1, unit.hp / unit.maxHp));
    ctx.fillStyle = hpPct > 0.5 ? "#22c55e" : hpPct > 0.25 ? "#facc15" : "#ef4444";
    ctx.beginPath();
    ctx.roundRect(bx, by, barW * hpPct, barH, 3);
    ctx.fill();

    // ไอคอนสถานะติดตัว
    const badges = [];
    if (unit.statuses?.stunTurns > 0) badges.push(SKILLS_META.stun.icon);
    if (unit.statuses?.slowTurns > 0) badges.push(SKILLS_META.slow.icon);
    if (unit.statuses?.shieldTurns > 0) badges.push(SKILLS_META.shield.icon);
    if (unit.statuses?.lifestealActive) badges.push(SKILLS_META.lifesteal.icon);
    if (badges.length > 0) {
      ctx.font = "14px system-ui, sans-serif";
      ctx.fillText(badges.join(" "), unit.x, by - 96);
    }

    if (isActive) {
      ctx.font = "700 11px system-ui, sans-serif";
      ctx.fillStyle = "#fde047";
      ctx.fillText(`${Math.ceil(unit.hp)}/${unit.maxHp}`, unit.x, by + 36);
    }
    ctx.restore();
  }

  drawProjectile(ctx, p) {
    ctx.save();
    // หางควัน/แสงของกระสุน
    if (p.trail && p.trail.length > 1) {
      ctx.beginPath();
      for (let i = 0; i < p.trail.length; i++) {
        const pt = p.trail[i];
        if (i === 0) ctx.moveTo(pt.x, pt.y);
        else ctx.lineTo(pt.x, pt.y);
      }
      ctx.strokeStyle = p.trailColor || "rgba(255, 255, 255, 0.55)";
      ctx.lineWidth = p.shotType === "ss" ? 7 : 3.5;
      ctx.lineCap = "round";
      ctx.stroke();
    }

    // ตัวกระสุน
    ctx.translate(p.x, p.y);
    const angle = Math.atan2(p.vy, p.vx);
    ctx.rotate(angle);

    const r = p.shotType === "ss" ? 11 : p.shotType === "shot2" ? 7.5 : 6.5;
    ctx.fillStyle = p.color || "#fde047";
    ctx.strokeStyle = "#0f172a";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.ellipse(0, 0, r * 1.35, r * 0.9, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // แกนสว่าง
    ctx.fillStyle = "#ffffff";
    ctx.beginPath();
    ctx.arc(2, -1, r * 0.38, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
}
