/**
 * 2.5D Beat-'em-up Renderer for "Chibi Fighter (นักสู้โรงเรียนเดียว)"
 * -------------------------------------------------------------------
 * - DPR-aware Canvas scaling + crossOrigin = "anonymous"
 * - Depth-sorting (Y-sort) ระหว่างผู้เล่น มอนสเตอร์/บอส สิ่งของในฉาก และไอเทมดรอป
 * - คงระบบวาดร่างจิบิ + หัวคนจริง (drawLayeredChibi) และกรอบโปรไฟล์รีแอคชัน (renderPortraitDisplay)
 */

import { ARENA_WIDTH, ARENA_HEIGHT, FLOOR_Y_MIN, FLOOR_Y_MAX } from "./physics.js";

const imageCache = new Map();

function ensureMediaBin() {
  if (typeof document === "undefined") return null;
  let bin = document.getElementById("chibi-media-cache-bin");
  if (!bin) {
    bin = document.createElement("div");
    bin.id = "chibi-media-cache-bin";
    bin.style.cssText =
      "position:fixed;right:0;bottom:0;width:2px;height:2px;overflow:hidden;opacity:0.05;pointer-events:none;z-index:-1;";
    document.body?.appendChild(bin);
  }
  return bin;
}

function isVideoMediaUrl(url) {
  if (!url) return false;
  if (url.startsWith("data:video/")) return true;
  const clean = url.split("?")[0].toLowerCase();
  return clean.endsWith(".mp4") || clean.endsWith(".webm") || clean.endsWith(".mov") || clean.endsWith(".ogg");
}

function isGifUrl(url) {
  if (!url) return false;
  if (url.startsWith("data:image/gif")) return true;
  return url.split("?")[0].toLowerCase().endsWith(".gif");
}

function computeFrameAnchor(canvas) {
  try {
    const w = canvas.width;
    const h = canvas.height;
    const data = canvas.getContext("2d", { willReadFrequently: true }).getImageData(0, 0, w, h).data;
    // ถ้ามุมซ้ายบนทึบ (ไม่ใช่พื้นหลังโปร่งใส) ไม่ต้องคำนวณ offset
    if (data[3] > 200) return { valid: false, dx: 0, dy: 0, cx: w / 2, topY: 0 };

    let topY = -1;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        if (data[(y * w + x) * 4 + 3] > 40) {
          topY = y;
          break;
        }
      }
      if (topY !== -1) break;
    }
    if (topY === -1) return { valid: false, dx: 0, dy: 0, cx: w / 2, topY: 0 };

    const bandEnd = Math.min(h, topY + Math.max(4, Math.round(h * 0.18)));
    let sumX = 0;
    let count = 0;
    for (let y = topY; y < bandEnd; y++) {
      for (let x = 0; x < w; x++) {
        if (data[(y * w + x) * 4 + 3] > 40) {
          sumX += x;
          count++;
        }
      }
    }
    const cx = count > 0 ? sumX / count : w / 2;
    return { valid: true, cx, topY, w, h };
  } catch {
    return { valid: false, dx: 0, dy: 0, cx: 0, topY: 0 };
  }
}

async function decodeGifFrames(url, entry) {
  if (typeof ImageDecoder === "undefined") return;
  try {
    const res = await fetch(url);
    const buf = await res.arrayBuffer();
    const decoder = new ImageDecoder({ data: buf, type: "image/gif" });
    await decoder.tracks.ready;
    const count = decoder.tracks.selectedTrack?.frameCount || 0;
    if (count <= 1) {
      decoder.close();
      return;
    }
    const frames = [];
    let totalMs = 0;
    let baseAnchor = null;
    for (let i = 0; i < count; i++) {
      const { image } = await decoder.decode({ frameIndex: i });
      const c = document.createElement("canvas");
      c.width = image.displayWidth || image.codedWidth || 128;
      c.height = image.displayHeight || image.codedHeight || 128;
      c.getContext("2d").drawImage(image, 0, 0);
      const durMs = Math.max(25, Math.round((image.duration || 100000) / 1000));
      image.close();

      const anchor = computeFrameAnchor(c);
      if (!baseAnchor && anchor.valid) baseAnchor = anchor;
      const dx = baseAnchor && anchor.valid ? ((anchor.cx - baseAnchor.cx) * 84) / Math.max(1, anchor.w) : 0;
      const dy = baseAnchor && anchor.valid ? ((anchor.topY - baseAnchor.topY) * 82) / Math.max(1, anchor.h) : 0;

      frames.push({ canvas: c, durMs, dx, dy });
      totalMs += durMs;
    }
    decoder.close();
    if (frames.length > 1) {
      entry.gifFrames = frames;
      entry.totalMs = Math.max(1, totalMs);
      entry.loaded = true;
    }
  } catch {
    // fallback to standard <img>
  }
}

export function getCachedMediaFrame(url) {
  if (!url) return null;
  getCachedImage(url);
  const entry = imageCache.get(url);
  if (!entry || entry.failed) return null;
  if (entry.gifFrames && entry.gifFrames.length > 1) {
    let t = performance.now() % entry.totalMs;
    for (const f of entry.gifFrames) {
      if (t < f.durMs) return { img: f.canvas, dx: f.dx || 0, dy: f.dy || 0 };
      t -= f.durMs;
    }
    const f0 = entry.gifFrames[0];
    return { img: f0.canvas, dx: f0.dx || 0, dy: f0.dy || 0 };
  }
  const img = getCachedImage(url);
  return img ? { img, dx: 0, dy: 0 } : null;
}

export function getCachedImage(url) {
  if (!url) return null;
  let entry = imageCache.get(url);
  if (!entry) {
    const bin = ensureMediaBin();
    if (isVideoMediaUrl(url)) {
      const video = document.createElement("video");
      video.crossOrigin = "anonymous";
      video.autoplay = true;
      video.loop = true;
      video.muted = true;
      video.playsInline = true;
      entry = { img: video, isVideo: true, loaded: false, failed: false };
      video.onloadeddata = () => {
        entry.loaded = true;
        video.play().catch(() => {});
      };
      video.onerror = () => {
        entry.failed = true;
      };
      video.src = url;
      bin?.appendChild(video);
      imageCache.set(url, entry);
    } else {
      const img = new Image();
      img.crossOrigin = "anonymous";
      entry = { img, isVideo: false, loaded: false, failed: false, gifFrames: null, totalMs: 0 };
      img.onload = () => {
        entry.loaded = true;
      };
      img.onerror = () => {
        entry.failed = true;
      };
      img.src = url;
      bin?.appendChild(img);
      imageCache.set(url, entry);
      if (isGifUrl(url)) {
        decodeGifFrames(url, entry);
      }
    }
  }
  if (entry.failed) return null;
  if (entry.gifFrames && entry.gifFrames.length > 1) {
    let t = performance.now() % entry.totalMs;
    for (const f of entry.gifFrames) {
      if (t < f.durMs) return f.canvas;
      t -= f.durMs;
    }
    return entry.gifFrames[0].canvas;
  }
  if (entry.isVideo) {
    return entry.img.readyState >= 2 ? entry.img : null;
  }
  return entry.loaded ? entry.img : null;
}

export function preloadImage(url) {
  if (!url) return Promise.resolve(null);
  return new Promise((resolve) => {
    const existing = imageCache.get(url);
    if (existing?.loaded) {
      resolve(existing.img);
      return;
    }
    getCachedImage(url);
    const entry = imageCache.get(url);
    if (!entry) {
      resolve(null);
      return;
    }
    const el = entry.img;
    const done = () => resolve(entry.failed ? null : el);
    if (entry.isVideo) {
      el.addEventListener("loadeddata", done, { once: true });
      el.addEventListener("error", done, { once: true });
    } else {
      el.addEventListener("load", done, { once: true });
      el.addEventListener("error", done, { once: true });
    }
  });
}

/**
 * วาดตัวละครจิบิ (ร่าง + หัวคนจริงตาม headTransform + สถานะ + อาการหัวโน)
 */
export function drawLayeredChibi(
  ctx,
  {
    x,
    y,
    z = 0,
    facing = 1,
    bodyUrl = "",
    sprites = null,
    actionState = "idle",
    headUrl = "",
    spriteUrl = "",
    headTransform = { offsetX: 0, offsetY: -34, scale: 0.94, rotation: 0 },
    reaction = "idle",
    scale = 0.95,
    time = 0,
    isMoving = false,
    attackAnimTimer = 0,
    skillAnimTimer = 0,
    shieldHp = 0,
    hitCount = 0,
    hurtTimer = 0,
    isEnemy = false,
    isBoss = false,
    heldProp = null
  }
) {
  const effectiveState =
    hurtTimer > 0 || reaction === "hurt"
      ? "hurt"
      : skillAnimTimer > 0
      ? "skill"
      : attackAnimTimer > 0
      ? "attack"
      : z > 2
      ? "jump"
      : actionState || (isMoving ? "walk" : "idle");

  ctx.save();
  ctx.translate(x, y - z);
  ctx.scale(scale, scale);

  const chosenBodyUrl =
    sprites?.[effectiveState] ||
    sprites?.idle ||
    bodyUrl ||
    "";

  const bodyFrame = getCachedMediaFrame(chosenBodyUrl);
  const bodyImg = bodyFrame?.img || null;
  const spriteImg = getCachedImage(spriteUrl);
  const headImg = getCachedImage(headUrl);

  ctx.save();
  ctx.scale(facing, 1);

  if (!chosenBodyUrl && spriteImg) {
    ctx.drawImage(spriteImg, -42, -74, 84, 84);
  } else {
    if (bodyImg) {
      ctx.drawImage(bodyImg, -42, -72, 84, 82);
    } else {
      ctx.fillStyle = isEnemy ? "#ef4444" : "#38bdf8";
      ctx.beginPath();
      ctx.roundRect(-22, -46, 44, 46, 12);
      ctx.fill();
    }

    // วาดหัวคนจริงตาม headTransform + ขยับตามเฟรม GIF ของตัวละครอัตโนมัติ
    const ht = {
      offsetX: Number(headTransform?.offsetX ?? 0),
      offsetY: Number(headTransform?.offsetY ?? -34),
      scale: Number(headTransform?.scale ?? 0.94),
      rotation: Number(headTransform?.rotation ?? 0)
    };

    ctx.save();
    const headSize = 54 * ht.scale;
    ctx.translate(ht.offsetX + (bodyFrame?.dx || 0), ht.offsetY - 14 + (bodyFrame?.dy || 0));
    ctx.rotate((ht.rotation * Math.PI) / 180);

    if (headImg) {
      ctx.drawImage(headImg, -headSize / 2, -headSize / 2, headSize, headSize);
    } else {
      ctx.fillStyle = "#fed7aa";
      ctx.beginPath();
      ctx.arc(0, 0, headSize * 0.42, 0, Math.PI * 2);
      ctx.fill();
    }

    // Dynamic Reaction Overlays
    if (reaction === "hurt" || hurtTimer > 0) {
      ctx.fillStyle = "rgba(239, 68, 68, 0.32)";
      ctx.beginPath();
      ctx.arc(0, 0, headSize * 0.5, 0, Math.PI * 2);
      ctx.fill();
    } else if (reaction === "low_hp") {
      ctx.fillStyle = "#38bdf8";
      ctx.beginPath();
      ctx.arc(headSize * 0.36, -headSize * 0.28, 4.5, 0, Math.PI * 2);
      ctx.fill();
    }

    // ก้อนหัวโนปูดเมื่อโดนอัด
    if (hitCount >= 1 || hurtTimer > 0) {
      const throb = 1 + Math.sin(time * 16) * 0.12;
      ctx.save();
      ctx.translate(headSize * 0.16, -headSize * 0.52);
      ctx.scale(throb, throb);
      ctx.fillStyle = "#fb7185";
      ctx.strokeStyle = "#881337";
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.ellipse(0, 0, 6.2, 8.2, 0.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }

    ctx.restore();
  }

  ctx.restore(); // undo facing

  // สิ่งของที่กำลังถืออยู่เหนือหัว
  if (heldProp) {
    ctx.save();
    ctx.translate(0, -88);
    ctx.fillStyle = heldProp.color || "#d97706";
    ctx.strokeStyle = "#0f172a";
    ctx.lineWidth = 2.5;
    const pw = Math.min(44, heldProp.width || 38);
    const ph = Math.min(34, heldProp.height || 34);
    ctx.beginPath();
    ctx.roundRect(-pw / 2, -ph / 2, pw, ph, 6);
    ctx.fill();
    ctx.stroke();
    ctx.font = "20px sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(heldProp.icon || "🪑", 0, 1);
    ctx.restore();
  }

  // เกราะโล่จากไอเทม
  if (shieldHp > 0) {
    ctx.save();
    ctx.strokeStyle = "rgba(56, 189, 248, 0.85)";
    ctx.fillStyle = "rgba(56, 189, 248, 0.14)";
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(0, -34, 46, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  ctx.restore();
}

/**
 * วาดกรอบโปรไฟล์ HUD ด้านบนพร้อม Dynamic Reaction Head
 */
export function renderPortraitDisplay(
  canvas,
  {
    headUrl = "",
    reaction = "idle",
    hp = 100,
    maxHp = 100,
    hitCount = 0,
    hurtTimer = 0,
    time = 0,
    accentColor = "#38bdf8"
  }
) {
  if (!canvas) return;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const w = canvas.width;
  const h = canvas.height;
  ctx.clearRect(0, 0, w, h);

  const bgGrad = ctx.createRadialGradient(w * 0.5, h * 0.38, 6, w * 0.5, h * 0.5, w * 0.7);
  bgGrad.addColorStop(0, "rgba(30, 41, 59, 0.95)");
  bgGrad.addColorStop(1, "rgba(15, 23, 42, 0.98)");
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, w, h);

  const hpRatio = maxHp > 0 ? Math.max(0, hp / maxHp) : 0;
  const isHurt = reaction === "hurt" || hurtTimer > 0;
  const isLow = hpRatio > 0 && hpRatio <= 0.35;
  const isKO = hpRatio <= 0;
  const shakeX = isHurt ? Math.sin(time * 62) * 4.5 : 0;

  ctx.save();
  ctx.translate(w / 2 + shakeX, h * 0.56);

  const headImg = getCachedImage(headUrl);
  const headSize = w * 0.74;
  ctx.save();
  ctx.beginPath();
  ctx.arc(0, 0, headSize * 0.48, 0, Math.PI * 2);
  ctx.clip();
  if (headImg) {
    ctx.drawImage(headImg, -headSize / 2, -headSize / 2, headSize, headSize);
  } else {
    ctx.fillStyle = "#fed7aa";
    ctx.fillRect(-headSize / 2, -headSize / 2, headSize, headSize);
  }
  if (isHurt) {
    ctx.fillStyle = "rgba(239, 68, 68, 0.34)";
    ctx.fillRect(-headSize / 2, -headSize / 2, headSize, headSize);
  } else if (isKO) {
    ctx.fillStyle = "rgba(15, 23, 42, 0.65)";
    ctx.fillRect(-headSize / 2, -headSize / 2, headSize, headSize);
  }
  ctx.restore();

  ctx.strokeStyle = isHurt ? "#ef4444" : accentColor;
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(0, 0, headSize * 0.48, 0, Math.PI * 2);
  ctx.stroke();

  if (hitCount >= 1 || isHurt || isLow) {
    const throb = 1 + Math.sin(time * 14) * 0.12;
    ctx.save();
    ctx.translate(headSize * 0.16, -headSize * 0.45);
    ctx.scale(throb, throb);
    ctx.fillStyle = "#fb7185";
    ctx.strokeStyle = "#881337";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.ellipse(0, 0, 8, 10, 0.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  ctx.restore();
}

/**
 * วาดเอฟเฟกต์พร้อมแอนิเมชัน 12 รูปแบบ (motionType) ใช้ได้ทั้งในเกมและ Dashboard Preview
 */
export function drawAnimatedEffect(ctx, fx, progress = 0, timeSec = 0) {
  const p = Math.max(0, Math.min(1, progress));
  const intensity = Number(fx.intensity ?? 1);
  const motion = fx.motionType || "pop_scale";
  let alpha = fx.loop ? 0.92 : Math.max(0, 1 - Math.pow(p, 1.6));
  let dx = 0;
  let dy = 0;
  let rot = 0;
  let sc = fx.scale || 1;

  switch (motion) {
    case "flash":
      alpha *= 0.25 + 0.75 * Math.abs(Math.sin(p * Math.PI * 4 * intensity));
      break;
    case "shake":
      dx = Math.sin(timeSec * 65) * 10 * intensity;
      dy = Math.cos(timeSec * 52) * 5 * intensity;
      break;
    case "orbit":
      dx = Math.cos(p * Math.PI * 2 * Math.max(1, intensity)) * 28;
      dy = Math.sin(p * Math.PI * 2 * Math.max(1, intensity)) * 14;
      break;
    case "fly_up":
      dy = -p * 68 * intensity;
      break;
    case "fly_down":
      dy = (p - 0.5) * 76 * intensity;
      break;
    case "explode":
      sc *= 0.45 + p * 1.35 * intensity;
      break;
    case "pulse":
      sc *= 1 + Math.sin(p * Math.PI * 4 * intensity) * 0.28;
      break;
    case "spin":
      rot = p * Math.PI * 2 * Math.max(1, intensity);
      break;
    case "bounce":
      dy = -Math.abs(Math.sin(p * Math.PI * 3)) * 34 * intensity;
      break;
    case "slide_horizontal":
      dx = (p - 0.5) * 90 * intensity;
      break;
    case "pop_scale":
      sc *= Math.min(1.25, p * 3.2) * (1 - p * 0.2);
      break;
    case "float":
      dy = Math.sin(p * Math.PI * 2) * 14 * intensity;
      break;
    default:
      break;
  }

  const r = fx.radius || 36;
  const drawDir = fx.autoFlip !== false ? (fx.facing || 1) * Number(fx.defaultFacing || 1) : 1;
  ctx.save();
  ctx.globalAlpha = Math.max(0, Math.min(1, alpha));
  ctx.translate(fx.x + (fx.offsetX || 0) * drawDir + dx * (fx.facing || 1), fx.y - (fx.z || 0) + (fx.offsetY || 0) + dy);
  if (rot) ctx.rotate(rot);
  ctx.scale(sc * drawDir, sc);

  const img = fx.spriteUrl ? getCachedImage(fx.spriteUrl) : null;
  if (img) {
    const s = r * 2;
    ctx.drawImage(img, -s / 2, -s / 2, s, s);
  } else {
    ctx.strokeStyle = fx.color || "#fde047";
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.stroke();

    ctx.fillStyle = fx.color || "#fde047";
    ctx.globalAlpha = Math.max(0, Math.min(1, alpha * 0.35));
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.55, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

export class GameRenderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext("2d");
    this.dpr = 1;
    this.resize();
  }

  resize() {
    if (!this.canvas) return;
    const rect = this.canvas.getBoundingClientRect();
    const cssW = Math.max(320, rect.width || window.innerWidth);
    const cssH = Math.max(200, rect.height || window.innerHeight);
    this.dpr = Math.min(2, window.devicePixelRatio || 1);
    this.canvas.width = Math.round(cssW * this.dpr);
    this.canvas.height = Math.round(cssH * this.dpr);
  }

  render(state, timeSec) {
    const ctx = this.ctx;
    if (!ctx) return;

    const cw = this.canvas.width;
    const ch = this.canvas.height;
    ctx.save();
    ctx.clearRect(0, 0, cw, ch);

    // สเกลให้ ARENA_WIDTH x ARENA_HEIGHT พอดีจอแนวนอนโดยคงสัดส่วนหรือเต็มจอสวยๆ
    const scaleX = cw / ARENA_WIDTH;
    const scaleY = ch / ARENA_HEIGHT;
    ctx.scale(scaleX, scaleY);

    // 1. วาดฉากโรงเรียน (Background)
    this.drawBackground(ctx, state.background, timeSec);

    // 1.5 วาดเอฟเฟกต์ที่ตั้งค่าให้อยู่ "หลัง" ตัวละคร/มอนสเตอร์/สิ่งของ
    for (const fx of state.effects || []) {
      if (fx.layer === "back") this.drawEffect(ctx, fx, timeSec);
    }

    // 2. รวมทุก Entity บนพื้นมาเรียงตามแกน Y (2.5D Depth Sort)
    const renderables = [];

    for (const item of state.itemDrops || []) {
      renderables.push({ sortY: item.y, kind: "item", data: item });
    }
    for (const prop of state.props || []) {
      if (prop.hp > 0 && !prop.heldBy) {
        renderables.push({ sortY: prop.y, kind: "prop", data: prop });
      }
    }
    for (const enemy of state.enemies || []) {
      if (enemy.hp > 0) {
        renderables.push({ sortY: enemy.y, kind: "enemy", data: enemy });
      }
    }
    for (const player of state.players || []) {
      if (player.hp > 0) {
        renderables.push({ sortY: player.y, kind: "player", data: player });
      }
    }

    renderables.sort((a, b) => a.sortY - b.sortY);

    for (const entry of renderables) {
      if (entry.kind === "item") {
        this.drawItemDrop(ctx, entry.data, timeSec);
      } else if (entry.kind === "prop") {
        this.drawProp(ctx, entry.data, state.nearPropId === entry.data.id, timeSec);
      } else if (entry.kind === "enemy") {
        this.drawFighter(ctx, entry.data, timeSec, true);
      } else if (entry.kind === "player") {
        this.drawFighter(ctx, entry.data, timeSec, false);
      }
    }

    // 3. วาดเอฟเฟกต์ที่ตั้งค่าให้อยู่ "หน้า" ตัวละคร/มอนสเตอร์/สิ่งของ + กระสุนพลังสกิล + กับดักจอมมาร
    for (const fx of state.effects || []) {
      if (fx.layer !== "back") this.drawEffect(ctx, fx, timeSec);
    }
    for (const proj of state.projectiles || []) {
      this.drawSkillProjectile(ctx, proj);
    }
    for (const trap of state.demonTraps || []) {
      this.drawDemonTrap(ctx, trap, timeSec);
    }

    // 4. วาดสภาวะอากาศ / ฤดูกาลของด่าน (หิมะ / ฝน / ลมแรง / อุกกาบาต / ฟ้าผ่า)
    this.drawWeatherOverlay(ctx, state.weather, state.meteors || [], state.lightnings || [], timeSec);

    // 5. ตัวเลขดาเมจลอย
    for (const ft of state.floatingTexts || []) {
      ctx.save();
      ctx.globalAlpha = Math.max(0, Math.min(1, ft.life / ft.maxLife));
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

  drawBackground(ctx, bg, timeSec) {
    const skyTop = bg?.skyTop || "#1e3a8a";
    const skyBottom = bg?.skyBottom || "#60a5fa";
    const wallColor = bg?.wallColor || "#334155";
    const floorColor = bg?.floorColor || "#475569";
    const accentColor = bg?.accentColor || "#facc15";

    const bgImg = bg?.bgUrl ? getCachedImage(bg.bgUrl) : null;
    if (bgImg) {
      const ox = bg.offsetX || 0;
      const oy = bg.offsetY || 0;
      const sc = bg.scale || 1;
      ctx.save();
      ctx.translate(ARENA_WIDTH / 2 + ox, ARENA_HEIGHT / 2 + oy);
      ctx.scale(sc, sc);
      ctx.drawImage(bgImg, -ARENA_WIDTH / 2, -ARENA_HEIGHT / 2, ARENA_WIDTH, ARENA_HEIGHT);
      ctx.restore();
      // แถบพื้นบางๆ ช่วยให้เห็นขอบเขตลานเดินชัด
      ctx.fillStyle = "rgba(15, 23, 42, 0.22)";
      ctx.fillRect(0, FLOOR_Y_MIN, ARENA_WIDTH, ARENA_HEIGHT - FLOOR_Y_MIN);
      return;
    }

    // ท้องฟ้า
    const skyGrad = ctx.createLinearGradient(0, 0, 0, FLOOR_Y_MIN);
    skyGrad.addColorStop(0, skyTop);
    skyGrad.addColorStop(1, skyBottom);
    ctx.fillStyle = skyGrad;
    ctx.fillRect(0, 0, ARENA_WIDTH, FLOOR_Y_MIN);

    // เมฆลอยช้าๆ
    ctx.fillStyle = "rgba(255,255,255,0.18)";
    for (let i = 0; i < 4; i++) {
      const cx = ((i * 340 + timeSec * 12) % (ARENA_WIDTH + 180)) - 90;
      const cy = 62 + (i % 2) * 34;
      ctx.beginPath();
      ctx.ellipse(cx, cy, 56, 20, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    // อาคารโรงเรียนด้านหลัง
    ctx.fillStyle = wallColor;
    ctx.fillRect(40, 115, ARENA_WIDTH - 80, FLOOR_Y_MIN - 115);
    ctx.fillStyle = accentColor;
    ctx.fillRect(32, 108, ARENA_WIDTH - 64, 12);

    // หน้าต่างห้องเรียน
    ctx.fillStyle = "rgba(186, 230, 253, 0.38)";
    for (let wx = 85; wx < ARENA_WIDTH - 120; wx += 95) {
      ctx.fillRect(wx, 145, 56, 48);
      ctx.fillRect(wx, 212, 56, 48);
    }

    // ป้ายโรงเรียน
    ctx.fillStyle = "#0f172a";
    ctx.beginPath();
    ctx.roundRect(ARENA_WIDTH / 2 - 170, 126, 340, 38, 8);
    ctx.fill();
    ctx.strokeStyle = accentColor;
    ctx.lineWidth = 2.5;
    ctx.stroke();
    ctx.fillStyle = "#f8fafc";
    ctx.font = "bold 18px system-ui, sans-serif";
    ctx.textAlign = "center";
    ctx.fillText(bg?.name || "โรงเรียนเดียววิทยาคม", ARENA_WIDTH / 2, 151);

    // พื้นลานต่อสู้ (2.5D Belt)
    const floorGrad = ctx.createLinearGradient(0, FLOOR_Y_MIN, 0, ARENA_HEIGHT);
    floorGrad.addColorStop(0, floorColor);
    floorGrad.addColorStop(1, "#1e293b");
    ctx.fillStyle = floorGrad;
    ctx.fillRect(0, FLOOR_Y_MIN, ARENA_WIDTH, ARENA_HEIGHT - FLOOR_Y_MIN);

    // เส้นขอบลาน
    ctx.strokeStyle = "rgba(255,255,255,0.22)";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(0, FLOOR_Y_MIN);
    ctx.lineTo(ARENA_WIDTH, FLOOR_Y_MIN);
    ctx.stroke();

    ctx.strokeStyle = "rgba(255,255,255,0.1)";
    ctx.setLineDash([28, 22]);
    ctx.beginPath();
    ctx.moveTo(0, (FLOOR_Y_MIN + FLOOR_Y_MAX) / 2);
    ctx.lineTo(ARENA_WIDTH, (FLOOR_Y_MIN + FLOOR_Y_MAX) / 2);
    ctx.stroke();
    ctx.setLineDash([]);
  }

  drawProp(ctx, prop, isHighlighted, timeSec) {
    const w = prop.width || 44;
    const h = prop.height || 44;
    const z = prop.z || 0;

    // เงาบนพื้น
    ctx.save();
    ctx.fillStyle = "rgba(0,0,0,0.34)";
    ctx.beginPath();
    ctx.ellipse(prop.x, prop.y + 4, w * 0.48, 8, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    ctx.save();
    ctx.translate(prop.x + (prop.offsetX || 0), prop.y - z - h * 0.4 + (prop.offsetY || 0));
    if (prop.scale && prop.scale !== 1) ctx.scale(prop.scale, prop.scale);
    if (prop.rot) ctx.rotate(prop.rot);

    // วงไฮไลต์เมื่อผู้เล่นอยู่ใกล้สิ่งของที่หยิบได้
    if (isHighlighted) {
      ctx.strokeStyle = `rgba(250, 204, 21, ${0.6 + Math.sin(timeSec * 10) * 0.35})`;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.roundRect(-w / 2 - 5, -h / 2 - 5, w + 10, h + 10, 10);
      ctx.stroke();
    }

    const activeUrl =
      prop.maxHp && prop.hp < prop.maxHp * 0.6 && prop.brokenSpriteUrl
        ? prop.brokenSpriteUrl
        : prop.spriteUrl;
    const img = activeUrl ? getCachedImage(activeUrl) : null;
    if (img) {
      ctx.drawImage(img, -w / 2, -h / 2, w, h);
    } else {
      ctx.fillStyle = prop.color || "#d97706";
      ctx.strokeStyle = "#0f172a";
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.roundRect(-w / 2, -h / 2, w, h, 8);
      ctx.fill();
      ctx.stroke();

      ctx.font = `${Math.round(Math.min(w, h) * 0.62)}px sans-serif`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(prop.icon || "🪑", 0, 2);
    }
    ctx.restore();

    // แถบ HP สิ่งของถ้าโดนตีแล้ว
    if (prop.maxHp && prop.hp < prop.maxHp && !prop.thrown) {
      const ratio = Math.max(0, prop.hp / prop.maxHp);
      ctx.fillStyle = "rgba(15,23,42,0.85)";
      ctx.fillRect(prop.x - 20, prop.y - z - h - 10, 40, 5);
      ctx.fillStyle = "#fb923c";
      ctx.fillRect(prop.x - 20, prop.y - z - h - 10, 40 * ratio, 5);
    }
  }

  drawItemDrop(ctx, item, timeSec) {
    const bob = Math.sin(timeSec * 5 + item.x) * 4;
    ctx.save();
    ctx.fillStyle = "rgba(0,0,0,0.3)";
    ctx.beginPath();
    ctx.ellipse(item.x, item.y + 3, 16, 5, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.translate(item.x + (item.offsetX || 0), item.y - 18 + bob + (item.offsetY || 0));
    if (item.scale && item.scale !== 1) ctx.scale(item.scale, item.scale);
    ctx.fillStyle = item.color || "#22c55e";
    ctx.globalAlpha = 0.28;
    ctx.beginPath();
    ctx.arc(0, 0, 22, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 1;

    const img = item.spriteUrl ? getCachedImage(item.spriteUrl) : null;
    if (img) {
      ctx.drawImage(img, -16, -16, 32, 32);
    } else {
      ctx.fillStyle = "#0f172a";
      ctx.strokeStyle = item.color || "#22c55e";
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(0, 0, 15, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      ctx.font = "17px sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(item.icon || "🎁", 0, 1);
    }
    ctx.restore();
  }

  drawFighter(ctx, f, timeSec, isEnemy) {
    const isBoss = f.tier === "boss";
    const isMiniboss = f.tier === "miniboss";
    const baseScale = isBoss ? 1.28 : isMiniboss ? 1.12 : 0.96;
    const scale = baseScale * (f.scale || 1);
    const drawFacing = f.autoFlip !== false ? (f.facing || 1) * Number(f.defaultFacing || 1) : 1;

    drawLayeredChibi(ctx, {
      x: f.x,
      y: f.y,
      z: f.z || 0,
      facing: drawFacing,
      bodyUrl: f.bodyUrl,
      sprites: f.sprites,
      actionState: f.actionState || (f.isMoving ? "walk" : "idle"),
      headUrl: f.headUrl,
      spriteUrl: f.spriteUrl,
      headTransform: f.headTransform,
      reaction: f.reaction || "idle",
      scale,
      time: timeSec,
      isMoving: Boolean(f.isMoving),
      attackAnimTimer: f.attackAnimTimer || 0,
      skillAnimTimer: f.skillAnimTimer || 0,
      shieldHp: f.shieldHp || 0,
      hitCount: f.hitCount || 0,
      hurtTimer: f.hurtTimer || 0,
      isEnemy,
      isBoss,
      heldProp: f.heldProp || null
    });

    // ชื่อ + แถบ HP บนหัวตัวละคร
    const barW = isBoss ? 86 : 56;
    const barY = f.y - (f.z || 0) - (isBoss ? 128 : 102);
    const ratio = Math.max(0, Math.min(1, f.hp / Math.max(1, f.maxHp)));

    ctx.save();
    ctx.font = "bold 12px system-ui, sans-serif";
    ctx.textAlign = "center";
    ctx.lineWidth = 3;
    ctx.strokeStyle = "#0f172a";
    ctx.strokeText(f.name || "", f.x, barY - 6);
    ctx.fillStyle = isEnemy ? (isBoss ? "#fde047" : "#fda4af") : "#e0f2fe";
    ctx.fillText(f.name || "", f.x, barY - 6);

    ctx.fillStyle = "rgba(15, 23, 42, 0.86)";
    ctx.fillRect(f.x - barW / 2, barY, barW, 6);
    ctx.fillStyle = isEnemy ? (isBoss ? "#f59e0b" : "#ef4444") : "#22c55e";
    ctx.fillRect(f.x - barW / 2, barY, barW * ratio, 6);
    ctx.restore();
  }

  drawEffect(ctx, fx, timeSec = 0) {
    const p = 1 - Math.max(0, fx.life / Math.max(0.01, fx.maxLife));
    drawAnimatedEffect(ctx, fx, p, timeSec);
  }

  drawSkillProjectile(ctx, proj) {
    const drawDir = proj.autoFlip !== false ? (proj.facing || 1) * Number(proj.defaultFacing || 1) : 1;
    ctx.save();
    ctx.translate(proj.x + (proj.offsetX || 0) * drawDir, proj.y - (proj.z || 28) + (proj.offsetY || 0));
    ctx.scale(drawDir * (proj.scale || 1), proj.scale || 1);
    const img = proj.spriteUrl ? getCachedImage(proj.spriteUrl) : null;
    if (img) {
      ctx.drawImage(img, -32, -32, 64, 64);
    } else {
      ctx.fillStyle = proj.color || "#38bdf8";
      ctx.shadowColor = proj.color || "#38bdf8";
      ctx.shadowBlur = 14;
      ctx.beginPath();
      ctx.ellipse(0, 0, 22, 12, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#fff";
      ctx.beginPath();
      ctx.ellipse(4, 0, 10, 6, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  drawDemonTrap(ctx, trap, timeSec) {
    ctx.save();
    // เงาเตือนบนพื้น
    ctx.fillStyle = "rgba(220, 38, 38, 0.26)";
    ctx.beginPath();
    ctx.ellipse(trap.x, trap.y + 4, 24, 8, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.translate(trap.x + (trap.offsetX || 0), trap.y - (trap.z || 0) + (trap.offsetY || 0));
    if (trap.scale && trap.scale !== 1) ctx.scale(trap.scale, trap.scale);

    const img = trap.spriteUrl ? getCachedImage(trap.spriteUrl) : null;
    if (img) {
      ctx.drawImage(img, -28, -28, 56, 56);
    } else {
      const pulse = 1 + Math.sin(timeSec * 12) * 0.12;
      ctx.scale(pulse, pulse);
      const colors = {
        fire: "#f97316",
        bomb: "#ef4444",
        water: "#38bdf8",
        ice_crystal: "#67e8f9",
        debuff_hp: "#a855f7",
        debuff_atk: "#eab308"
      };
      const icons = {
        fire: "🔥",
        bomb: "💣",
        water: "🌊",
        ice_crystal: "🧊",
        debuff_hp: "💔",
        debuff_atk: "⬇️"
      };
      ctx.fillStyle = colors[trap.effectType] || "#ef4444";
      ctx.globalAlpha = 0.3;
      ctx.beginPath();
      ctx.arc(0, 0, 24, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = 1;
      ctx.font = "28px sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(icons[trap.effectType] || "😈", 0, 0);
    }
    ctx.restore();
  }

  drawWeatherOverlay(ctx, weather, meteors, lightnings, timeSec) {
    const type = weather?.type || "none";
    if (type === "snow") {
      ctx.save();
      ctx.fillStyle = "rgba(255, 255, 255, 0.85)";
      for (let i = 0; i < 45; i++) {
        const sx = ((i * 97 + timeSec * (35 + (i % 5) * 8)) % ARENA_WIDTH);
        const sy = ((i * 63 + timeSec * (75 + (i % 4) * 14)) % ARENA_HEIGHT);
        ctx.beginPath();
        ctx.arc(sx, sy, 2 + (i % 3), 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    } else if (type === "rain") {
      ctx.save();
      ctx.strokeStyle = "rgba(125, 211, 252, 0.55)";
      ctx.lineWidth = 2;
      for (let i = 0; i < 55; i++) {
        const rx = ((i * 83 - timeSec * 140) % ARENA_WIDTH + ARENA_WIDTH) % ARENA_WIDTH;
        const ry = ((i * 59 + timeSec * 460) % ARENA_HEIGHT);
        ctx.beginPath();
        ctx.moveTo(rx, ry);
        ctx.lineTo(rx - 8, ry + 18);
        ctx.stroke();
      }
      ctx.restore();
    } else if (type === "wind") {
      ctx.save();
      ctx.strokeStyle = "rgba(226, 232, 240, 0.35)";
      ctx.lineWidth = 2;
      const dir = (weather?.windForce || -90) >= 0 ? 1 : -1;
      for (let i = 0; i < 14; i++) {
        const wx = (((i * 150 + timeSec * 380 * dir) % ARENA_WIDTH) + ARENA_WIDTH) % ARENA_WIDTH;
        const wy = 90 + (i * 37) % (ARENA_HEIGHT - 120);
        ctx.beginPath();
        ctx.moveTo(wx, wy);
        ctx.lineTo(wx + 65 * dir, wy);
        ctx.stroke();
      }
      ctx.restore();
    }

    // วาดอุกกาบาตที่กำลังตกลงมา
    for (const m of meteors) {
      ctx.save();
      ctx.fillStyle = "rgba(239, 68, 68, 0.35)";
      ctx.beginPath();
      ctx.ellipse(m.x, m.y, 28, 10, 0, 0, Math.PI * 2);
      ctx.fill();

      ctx.translate(m.x, m.y - (m.z || 0));
      ctx.fillStyle = "#f97316";
      ctx.beginPath();
      ctx.arc(0, 0, 18, 0, Math.PI * 2);
      ctx.fill();
      ctx.font = "24px sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText("☄️", 0, 0);
      ctx.restore();
    }

    // วาดฟ้าผ่า
    for (const lt of lightnings) {
      const alpha = Math.max(0, lt.life / lt.maxLife);
      ctx.save();
      ctx.globalAlpha = alpha * 0.25;
      ctx.fillStyle = "#fef08a";
      ctx.fillRect(0, 0, ARENA_WIDTH, ARENA_HEIGHT);
      ctx.globalAlpha = alpha;
      ctx.strokeStyle = "#fde047";
      ctx.shadowColor = "#fef08a";
      ctx.shadowBlur = 18;
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.moveTo(lt.x - 16, 0);
      ctx.lineTo(lt.x + 14, lt.y * 0.35);
      ctx.lineTo(lt.x - 12, lt.y * 0.65);
      ctx.lineTo(lt.x, lt.y);
      ctx.stroke();
      ctx.restore();
    }
  }
}
