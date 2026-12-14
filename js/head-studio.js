/**
 * Head Studio: Client-Side Background Removal & My Heads Gallery
 * --------------------------------------------------------------
 * - ถ่ายภาพจากกล้องมือถือ/เว็บแคม หรืออัปโหลดไฟล์ภาพ
 * - ลบพื้นหลังอัตโนมัติในเบราว์เซอร์ (รองรับ AI @imgly/background-removal + Smart Flood-Fill ทันที)
 * - เครื่องมือแก้ไขครบ: ยางลบ (Erase), กู้คืน (Restore), ครอป/ซูม/เลื่อนตำแหน่ง (Move), Undo/Redo
 * - บันทึกเป็น 256x256 PNG พื้นหลังโปร่งใสลง localStorage ("My Heads Gallery")
 * - รองรับ Dynamic Reaction Heads (idle, charging, hurt, low_hp)
 */

import { createDefaultHeadDataUrl } from "./game-data.js";

const GALLERY_KEY = "chibi_gunbound_heads_gallery_v1";
const REACTION_SLOTS_KEY = "chibi_gunbound_reaction_slots_v1";
const EXPORT_SIZE = 256;

// =========================================================================
// My Heads Gallery Storage API
// =========================================================================
export function getDefaultHeadPresets() {
  return [
    {
      id: "preset_pilot_idle",
      name: "Pilot Default",
      dataUrl: createDefaultHeadDataUrl({ mood: "idle", accessory: "goggles" }),
      isPreset: true
    },
    {
      id: "preset_pilot_charge",
      name: "Pilot Charge",
      dataUrl: createDefaultHeadDataUrl({ mood: "charging", accessory: "goggles" }),
      isPreset: true
    },
    {
      id: "preset_pilot_hurt",
      name: "Pilot Hurt",
      dataUrl: createDefaultHeadDataUrl({ mood: "hurt", accessory: "goggles" }),
      isPreset: true
    },
    {
      id: "preset_pilot_low",
      name: "Pilot Low HP",
      dataUrl: createDefaultHeadDataUrl({ mood: "low_hp", accessory: "goggles" }),
      isPreset: true
    }
  ];
}

export function loadHeadsGallery() {
  try {
    const raw = localStorage.getItem(GALLERY_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) return parsed;
    }
  } catch {
    // ignore
  }
  const presets = getDefaultHeadPresets();
  saveHeadsGallery(presets);
  return presets;
}

export function saveHeadsGallery(list) {
  try {
    localStorage.setItem(GALLERY_KEY, JSON.stringify(list));
  } catch (err) {
    console.warn("[HeadStudio] localStorage full:", err);
    alert("พื้นที่จัดเก็บในเบราว์เซอร์เต็ม กรุณาลบหัวเก่าที่ไม่ใช้ก่อนบันทึกใหม่");
  }
}

export function loadActiveReactionHeads() {
  const gallery = loadHeadsGallery();
  const findUrl = (id, fallbackIdx = 0) =>
    gallery.find((h) => h.id === id)?.dataUrl || gallery[fallbackIdx]?.dataUrl || gallery[0]?.dataUrl || "";

  try {
    const raw = localStorage.getItem(REACTION_SLOTS_KEY);
    if (raw) {
      const slots = JSON.parse(raw);
      return {
        ids: slots,
        urls: {
          idle: findUrl(slots.idle, 0),
          charging: findUrl(slots.charging, 1),
          hurt: findUrl(slots.hurt, 2),
          low_hp: findUrl(slots.low_hp, 3)
        }
      };
    }
  } catch {
    // ignore
  }

  const defaultIds = {
    idle: gallery[0]?.id || "",
    charging: gallery[1]?.id || gallery[0]?.id || "",
    hurt: gallery[2]?.id || gallery[0]?.id || "",
    low_hp: gallery[3]?.id || gallery[0]?.id || ""
  };
  saveActiveReactionSlotIds(defaultIds);
  return {
    ids: defaultIds,
    urls: {
      idle: findUrl(defaultIds.idle, 0),
      charging: findUrl(defaultIds.charging, 1),
      hurt: findUrl(defaultIds.hurt, 2),
      low_hp: findUrl(defaultIds.low_hp, 3)
    }
  };
}

export function saveActiveReactionSlotIds(slotIds) {
  try {
    localStorage.setItem(REACTION_SLOTS_KEY, JSON.stringify(slotIds));
  } catch {
    // ignore
  }
}

// =========================================================================
// Head Studio Modal Controller
// =========================================================================
export class HeadStudioController {
  constructor(onSelectionChange) {
    this.onSelectionChange = onSelectionChange;
    this.modal = document.getElementById("head-studio-modal");
    this.canvas = document.getElementById("head-editor-canvas");
    this.ctx = this.canvas ? this.canvas.getContext("2d", { willReadFrequently: true }) : null;

    // Offscreen working layers (256x256)
    this.origCanvas = document.createElement("canvas");
    this.origCanvas.width = EXPORT_SIZE;
    this.origCanvas.height = EXPORT_SIZE;
    this.origCtx = this.origCanvas.getContext("2d", { willReadFrequently: true });

    this.workCanvas = document.createElement("canvas");
    this.workCanvas.width = EXPORT_SIZE;
    this.workCanvas.height = EXPORT_SIZE;
    this.workCtx = this.workCanvas.getContext("2d", { willReadFrequently: true });

    this.sourceImage = null;
    this.crop = { x: 0, y: 0, scale: 1 };
    this.tool = "erase"; // 'move' | 'erase' | 'restore'
    this.brushSize = 22;
    this.tolerance = 38;
    this.history = [];
    this.redoStack = [];
    this.isPointerDown = false;
    this.lastPointer = null;
    this.cameraStream = null;
    this.selectedSlot = "all"; // 'all' | 'idle' | 'charging' | 'hurt' | 'low_hp'

    if (this.modal && this.canvas) {
      this.bindUI();
      this.renderGallery();
      this.renderEditor();
    }
  }

  open() {
    if (!this.modal) return;
    this.modal.classList.remove("hidden");
    this.renderGallery();
    this.renderEditor();
  }

  close() {
    if (!this.modal) return;
    this.stopCamera();
    this.modal.classList.add("hidden");
  }

  setStatus(text) {
    const el = document.getElementById("studio-status");
    if (el) el.textContent = text;
  }

  bindUI() {
    document.getElementById("btn-close-studio")?.addEventListener("click", () => this.close());
    document.getElementById("studio-file-input")?.addEventListener("change", (e) => {
      const file = e.target.files?.[0];
      if (file) this.loadImageFile(file);
      e.target.value = "";
    });

    // Camera controls
    document.getElementById("btn-studio-camera")?.addEventListener("click", () => this.toggleCamera());
    document.getElementById("btn-studio-snap")?.addEventListener("click", () => this.captureFromCamera());

    // Auto BG removal buttons
    document.getElementById("btn-auto-bg-fast")?.addEventListener("click", () => this.runSmartFloodCutout());
    document.getElementById("btn-auto-bg-ai")?.addEventListener("click", () => this.runAiBgRemoval());

    // Tool mode buttons
    document.querySelectorAll("[data-studio-tool]").forEach((btn) => {
      btn.addEventListener("click", () => {
        this.tool = btn.dataset.studioTool;
        document.querySelectorAll("[data-studio-tool]").forEach((b) => b.classList.remove("active"));
        btn.classList.add("active");
        this.setStatus(
          this.tool === "move"
            ? "โหมดครอป/เลื่อน: ลากเพื่อจัดตำแหน่งหน้าให้พอดีวงกลม"
            : this.tool === "erase"
            ? "โหมดยางลบ: ระบายเพื่อลบพื้นหลังส่วนเกิน"
            : "โหมดกู้คืน: ระบายเพื่อดึงส่วนที่ลบเกินกลับมา"
        );
      });
    });

    // Sliders
    document.getElementById("studio-zoom")?.addEventListener("input", (e) => {
      this.crop.scale = parseFloat(e.target.value);
      this.rebakeFromSource();
    });
    document.getElementById("studio-brush")?.addEventListener("input", (e) => {
      this.brushSize = parseInt(e.target.value, 10);
      const lbl = document.getElementById("studio-brush-val");
      if (lbl) lbl.textContent = `${this.brushSize}px`;
    });
    document.getElementById("studio-tolerance")?.addEventListener("input", (e) => {
      this.tolerance = parseInt(e.target.value, 10);
      const lbl = document.getElementById("studio-tol-val");
      if (lbl) lbl.textContent = `${this.tolerance}`;
    });

    // Undo / Redo / Reset / Circle Mask
    document.getElementById("btn-studio-undo")?.addEventListener("click", () => this.undo());
    document.getElementById("btn-studio-redo")?.addEventListener("click", () => this.redo());
    document.getElementById("btn-studio-circle")?.addEventListener("click", () => this.applyOvalFaceMask());

    // Save to My Heads Gallery
    document.getElementById("btn-studio-save")?.addEventListener("click", () => this.saveCurrentToGallery());

    // Reaction slot selector
    document.querySelectorAll("[data-reaction-slot]").forEach((btn) => {
      btn.addEventListener("click", () => {
        this.selectedSlot = btn.dataset.reactionSlot;
        document.querySelectorAll("[data-reaction-slot]").forEach((b) => b.classList.remove("active"));
        btn.classList.add("active");
      });
    });

    // Canvas pointer interactions (mouse & touch)
    const getPos = (ev) => {
      const rect = this.canvas.getBoundingClientRect();
      const sx = EXPORT_SIZE / rect.width;
      const sy = EXPORT_SIZE / rect.height;
      return {
        x: (ev.clientX - rect.left) * sx,
        y: (ev.clientY - rect.top) * sy
      };
    };

    this.canvas.addEventListener("pointerdown", (ev) => {
      ev.preventDefault();
      this.canvas.setPointerCapture(ev.pointerId);
      this.isPointerDown = true;
      const pos = getPos(ev);
      this.lastPointer = pos;
      if (this.tool === "erase" || this.tool === "restore") {
        this.pushHistory();
        this.applyBrush(pos.x, pos.y, pos.x, pos.y);
      }
    });

    this.canvas.addEventListener("pointermove", (ev) => {
      if (!this.isPointerDown) return;
      ev.preventDefault();
      const pos = getPos(ev);
      if (this.tool === "move" && this.sourceImage) {
        this.crop.x += pos.x - this.lastPointer.x;
        this.crop.y += pos.y - this.lastPointer.y;
        this.rebakeFromSource();
      } else if (this.tool === "erase" || this.tool === "restore") {
        this.applyBrush(this.lastPointer.x, this.lastPointer.y, pos.x, pos.y);
      }
      this.lastPointer = pos;
    });

    const endPointer = () => {
      this.isPointerDown = false;
      this.lastPointer = null;
    };
    this.canvas.addEventListener("pointerup", endPointer);
    this.canvas.addEventListener("pointercancel", endPointer);
  }

  async toggleCamera() {
    const camBox = document.getElementById("studio-camera-box");
    const video = document.getElementById("studio-video");
    if (!camBox || !video) return;

    if (this.cameraStream) {
      this.stopCamera();
      return;
    }

    try {
      this.cameraStream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: "user", width: { ideal: 512 }, height: { ideal: 512 } },
        audio: false
      });
      video.srcObject = this.cameraStream;
      await video.play();
      camBox.classList.remove("hidden");
      this.setStatus("กล้องพร้อมแล้ว! จัดหน้าให้อยู่กลางเฟรมแล้วกดถ่ายภาพ");
    } catch (err) {
      this.setStatus("ไม่สามารถเปิดกล้องได้ (" + err.message + ") กรุณาใช้อัปโหลดรูปแทน");
    }
  }

  stopCamera() {
    const camBox = document.getElementById("studio-camera-box");
    const video = document.getElementById("studio-video");
    if (this.cameraStream) {
      this.cameraStream.getTracks().forEach((t) => t.stop());
      this.cameraStream = null;
    }
    if (video) video.srcObject = null;
    if (camBox) camBox.classList.add("hidden");
  }

  captureFromCamera() {
    const video = document.getElementById("studio-video");
    if (!video || !video.videoWidth) return;
    const temp = document.createElement("canvas");
    temp.width = video.videoWidth;
    temp.height = video.videoHeight;
    const tctx = temp.getContext("2d");
    // Mirror front camera
    tctx.translate(temp.width, 0);
    tctx.scale(-1, 1);
    tctx.drawImage(video, 0, 0);
    this.stopCamera();
    this.loadImageDataUrl(temp.toDataURL("image/png"));
  }

  loadImageFile(file) {
    const reader = new FileReader();
    reader.onload = () => this.loadImageDataUrl(reader.result);
    reader.readAsDataURL(file);
  }

  loadImageDataUrl(url) {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => {
      this.sourceImage = img;
      // Fit image to cover 256x256
      const minSide = Math.min(img.width, img.height);
      this.crop = {
        x: 0,
        y: 0,
        scale: EXPORT_SIZE / minSide
      };
      const zoomSlider = document.getElementById("studio-zoom");
      if (zoomSlider) {
        zoomSlider.min = (this.crop.scale * 0.4).toFixed(2);
        zoomSlider.max = (this.crop.scale * 2.5).toFixed(2);
        zoomSlider.value = this.crop.scale.toFixed(2);
      }
      this.history = [];
      this.redoStack = [];
      this.rebakeFromSource();
      this.setStatus("โหลดรูปสำเร็จ! กด 'ตัดพื้นหลัง AI' หรือ 'ตัดพื้นหลังด่วน' ได้เลย");
    };
    img.src = url;
  }

  rebakeFromSource() {
    if (!this.sourceImage) return;
    const drawTo = (ctx) => {
      ctx.clearRect(0, 0, EXPORT_SIZE, EXPORT_SIZE);
      const w = this.sourceImage.width * this.crop.scale;
      const h = this.sourceImage.height * this.crop.scale;
      const dx = (EXPORT_SIZE - w) / 2 + this.crop.x;
      const dy = (EXPORT_SIZE - h) / 2 + this.crop.y;
      ctx.drawImage(this.sourceImage, dx, dy, w, h);
    };
    drawTo(this.origCtx);
    drawTo(this.workCtx);
    this.renderEditor();
  }

  pushHistory() {
    const snap = this.workCtx.getImageData(0, 0, EXPORT_SIZE, EXPORT_SIZE);
    this.history.push(snap);
    if (this.history.length > 20) this.history.shift();
    this.redoStack = [];
  }

  undo() {
    if (this.history.length === 0) return;
    this.redoStack.push(this.workCtx.getImageData(0, 0, EXPORT_SIZE, EXPORT_SIZE));
    const prev = this.history.pop();
    this.workCtx.putImageData(prev, 0, 0);
    this.renderEditor();
  }

  redo() {
    if (this.redoStack.length === 0) return;
    this.history.push(this.workCtx.getImageData(0, 0, EXPORT_SIZE, EXPORT_SIZE));
    const next = this.redoStack.pop();
    this.workCtx.putImageData(next, 0, 0);
    this.renderEditor();
  }

  applyBrush(x0, y0, x1, y1) {
    const dist = Math.hypot(x1 - x0, y1 - y0);
    const steps = Math.max(1, Math.ceil(dist / 3));
    const radius = this.brushSize / 2;

    if (this.tool === "erase") {
      this.workCtx.save();
      this.workCtx.globalCompositeOperation = "destination-out";
      this.workCtx.fillStyle = "rgba(0,0,0,1)";
      for (let i = 0; i <= steps; i++) {
        const t = i / steps;
        const x = x0 + (x1 - x0) * t;
        const y = y0 + (y1 - y0) * t;
        this.workCtx.beginPath();
        this.workCtx.arc(x, y, radius, 0, Math.PI * 2);
        this.workCtx.fill();
      }
      this.workCtx.restore();
    } else if (this.tool === "restore") {
      // กู้คืนพิกเซลจาก origCanvas เฉพาะพื้นที่หัวแปรง
      const origData = this.origCtx.getImageData(0, 0, EXPORT_SIZE, EXPORT_SIZE);
      const workData = this.workCtx.getImageData(0, 0, EXPORT_SIZE, EXPORT_SIZE);
      const od = origData.data;
      const wd = workData.data;
      const rSq = radius * radius;

      for (let i = 0; i <= steps; i++) {
        const t = i / steps;
        const cx = x0 + (x1 - x0) * t;
        const cy = y0 + (y1 - y0) * t;
        const minX = Math.max(0, Math.floor(cx - radius));
        const maxX = Math.min(EXPORT_SIZE - 1, Math.ceil(cx + radius));
        const minY = Math.max(0, Math.floor(cy - radius));
        const maxY = Math.min(EXPORT_SIZE - 1, Math.ceil(cy + radius));
        for (let py = minY; py <= maxY; py++) {
          for (let px = minX; px <= maxX; px++) {
            if ((px - cx) * (px - cx) + (py - cy) * (py - cy) <= rSq) {
              const idx = (py * EXPORT_SIZE + px) * 4;
              wd[idx] = od[idx];
              wd[idx + 1] = od[idx + 1];
              wd[idx + 2] = od[idx + 2];
              wd[idx + 3] = od[idx + 3];
            }
          }
        }
      }
      this.workCtx.putImageData(workData, 0, 0);
    }
    this.renderEditor();
  }

  /**
   * ตัดพื้นหลังด่วนในเบราว์เซอร์ (Zero-download Edge Flood-Fill + Soft Feather)
   */
  runSmartFloodCutout() {
    this.pushHistory();
    const imgData = this.workCtx.getImageData(0, 0, EXPORT_SIZE, EXPORT_SIZE);
    const data = imgData.data;
    const w = EXPORT_SIZE;
    const h = EXPORT_SIZE;

    // เก็บสีพื้นหลังจากขอบทั้ง 4 มุม
    const samples = [
      [2, 2],
      [w - 3, 2],
      [2, h - 3],
      [w - 3, h - 3],
      [Math.floor(w / 2), 2],
      [2, Math.floor(h / 2)],
      [w - 3, Math.floor(h / 2)]
    ].map(([sx, sy]) => {
      const idx = (sy * w + sx) * 4;
      return [data[idx], data[idx + 1], data[idx + 2]];
    });

    const tolSq = this.tolerance * this.tolerance * 3;
    const visited = new Uint8Array(w * h);
    const queue = new Int32Array(w * h);
    let qHead = 0;
    let qTail = 0;

    const matchesBg = (idx4) => {
      if (data[idx4 + 3] === 0) return true;
      const r = data[idx4];
      const g = data[idx4 + 1];
      const b = data[idx4 + 2];
      for (const [sr, sg, sb] of samples) {
        const d = (r - sr) * (r - sr) + (g - sg) * (g - sg) + (b - sb) * (b - sb);
        if (d <= tolSq) return true;
      }
      return false;
    };

    // เริ่ม Flood-Fill จากทุกพิกเซลรอบขอบ
    const enqueue = (px, py) => {
      const pos = py * w + px;
      if (visited[pos]) return;
      visited[pos] = 1;
      queue[qTail++] = pos;
    };
    for (let x = 0; x < w; x++) {
      enqueue(x, 0);
      enqueue(x, h - 1);
    }
    for (let y = 0; y < h; y++) {
      enqueue(0, y);
      enqueue(w - 1, y);
    }

    while (qHead < qTail) {
      const pos = queue[qHead++];
      const idx4 = pos * 4;
      if (!matchesBg(idx4)) continue;

      data[idx4 + 3] = 0;
      const px = pos % w;
      const py = (pos - px) / w;
      if (px > 0) enqueue(px - 1, py);
      if (px < w - 1) enqueue(px + 1, py);
      if (py > 0) enqueue(px, py - 1);
      if (py < h - 1) enqueue(px, py + 1);
    }

    // Soften 1px halo edges
    for (let y = 1; y < h - 1; y++) {
      for (let x = 1; x < w - 1; x++) {
        const idx = (y * w + x) * 4;
        if (data[idx + 3] > 0) {
          let transparentNeighbors = 0;
          if (data[((y - 1) * w + x) * 4 + 3] === 0) transparentNeighbors++;
          if (data[((y + 1) * w + x) * 4 + 3] === 0) transparentNeighbors++;
          if (data[(y * w + (x - 1)) * 4 + 3] === 0) transparentNeighbors++;
          if (data[(y * w + (x + 1)) * 4 + 3] === 0) transparentNeighbors++;
          if (transparentNeighbors >= 2) {
            data[idx + 3] = Math.round(data[idx + 3] * 0.45);
          }
        }
      }
    }

    this.workCtx.putImageData(imgData, 0, 0);
    this.renderEditor();
    this.setStatus("ตัดพื้นหลังด่วนเสร็จแล้ว! ใช้ยางลบ/กู้คืนแต่งขอบเพิ่มเติมได้");
  }

  /**
   * ตัดพื้นหลังด้วย AI ฝั่ง Client (@imgly/background-removal) พร้อม fallback อัตโนมัติ
   */
  async runAiBgRemoval() {
    this.setStatus("กำลังโหลดโมเดล AI ลบพื้นหลังบนเบราว์เซอร์ (อาจใช้เวลาสักครู่ในครั้งแรก)...");
    try {
      const blob = await new Promise((resolve) => this.workCanvas.toBlob(resolve, "image/png"));
      if (!blob) throw new Error("No image on canvas");

      const mod = await import("https://cdn.jsdelivr.net/npm/@imgly/background-removal@1.4.5/+esm");
      const removeBackground = mod.removeBackground || mod.default;
      if (typeof removeBackground !== "function") throw new Error("AI module unavailable");

      this.pushHistory();
      const resultBlob = await removeBackground(blob, {
        progress: (key, current, total) => {
          if (total > 0) {
            const pct = Math.round((current / total) * 100);
            this.setStatus(`AI กำลังประมวลผล (${key}): ${pct}%`);
          }
        }
      });

      const url = URL.createObjectURL(resultBlob);
      await new Promise((resolve, reject) => {
        const img = new Image();
        img.crossOrigin = "anonymous";
        img.onload = () => {
          this.workCtx.clearRect(0, 0, EXPORT_SIZE, EXPORT_SIZE);
          this.workCtx.drawImage(img, 0, 0, EXPORT_SIZE, EXPORT_SIZE);
          URL.revokeObjectURL(url);
          resolve();
        };
        img.onerror = reject;
        img.src = url;
      });
      this.renderEditor();
      this.setStatus("ลบพื้นหลังด้วย AI สำเร็จ! กดบันทึกเป็น 256x256 PNG ได้เลย");
    } catch (err) {
      console.warn("[HeadStudio] AI BG removal fallback to Smart Cutout:", err);
      this.setStatus("ไม่สามารถเชื่อมต่อโมเดล AI ได้ สลับไปใช้ 'ตัดพื้นหลังด่วน' อัตโนมัติ...");
      this.runSmartFloodCutout();
    }
  }

  /**
   * ครอปทรงวงรีใบหน้าอย่างรวดเร็ว
   */
  applyOvalFaceMask() {
    this.pushHistory();
    this.workCtx.save();
    this.workCtx.globalCompositeOperation = "destination-in";
    this.workCtx.beginPath();
    this.workCtx.ellipse(EXPORT_SIZE / 2, EXPORT_SIZE / 2, EXPORT_SIZE * 0.4, EXPORT_SIZE * 0.45, 0, 0, Math.PI * 2);
    this.workCtx.fill();
    this.workCtx.restore();
    this.renderEditor();
    this.setStatus("ครอปกรอบใบหน้าทรงวงรีเรียบร้อย!");
  }

  renderEditor() {
    if (!this.ctx) return;
    const ctx = this.ctx;
    ctx.clearRect(0, 0, EXPORT_SIZE, EXPORT_SIZE);

    // Checkerboard background เพื่อแสดงความโปร่งใส
    const cell = 16;
    for (let y = 0; y < EXPORT_SIZE; y += cell) {
      for (let x = 0; x < EXPORT_SIZE; x += cell) {
        ctx.fillStyle = (x / cell + y / cell) % 2 === 0 ? "#1e293b" : "#334155";
        ctx.fillRect(x, y, cell, cell);
      }
    }

    // ภาพที่กำลังแก้ไข
    ctx.drawImage(this.workCanvas, 0, 0);

    // เส้นไกด์กรอบหน้า 256x256
    ctx.save();
    ctx.strokeStyle = "rgba(56, 189, 248, 0.7)";
    ctx.lineWidth = 2;
    ctx.setLineDash([6, 4]);
    ctx.beginPath();
    ctx.ellipse(EXPORT_SIZE / 2, EXPORT_SIZE / 2, EXPORT_SIZE * 0.4, EXPORT_SIZE * 0.45, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  saveCurrentToGallery() {
    const nameInput = document.getElementById("studio-head-name");
    const name = nameInput?.value?.trim() || `My Head #${Date.now().toString().slice(-3)}`;
    const dataUrl = this.workCanvas.toDataURL("image/png");

    const gallery = loadHeadsGallery();
    const newItem = {
      id: "head_" + Date.now(),
      name,
      dataUrl,
      isPreset: false
    };
    gallery.unshift(newItem);
    saveHeadsGallery(gallery);

    // กำหนดให้ใช้งานทันทีตามช่อง Reaction ที่เลือก
    this.assignHeadToSlot(newItem.id, this.selectedSlot);
    if (nameInput) nameInput.value = "";
    this.renderGallery();
    this.setStatus(`บันทึก '${name}' (256x256 PNG โปร่งใส) ลง My Heads Gallery แล้ว!`);
  }

  assignHeadToSlot(headId, slot = "all") {
    const active = loadActiveReactionHeads();
    const nextIds = { ...active.ids };
    if (slot === "all") {
      nextIds.idle = headId;
      nextIds.charging = headId;
      nextIds.hurt = headId;
      nextIds.low_hp = headId;
    } else {
      nextIds[slot] = headId;
    }
    saveActiveReactionSlotIds(nextIds);
    this.renderGallery();
    if (typeof this.onSelectionChange === "function") {
      this.onSelectionChange(loadActiveReactionHeads());
    }
  }

  deleteHead(headId) {
    let gallery = loadHeadsGallery().filter((h) => h.id !== headId);
    if (gallery.length === 0) gallery = getDefaultHeadPresets();
    saveHeadsGallery(gallery);
    this.renderGallery();
    if (typeof this.onSelectionChange === "function") {
      this.onSelectionChange(loadActiveReactionHeads());
    }
  }

  renderGallery() {
    const grid = document.getElementById("my-heads-gallery");
    const slotsPreview = document.getElementById("reaction-slots-preview");
    const gallery = loadHeadsGallery();
    const active = loadActiveReactionHeads();

    if (slotsPreview) {
      const slotDefs = [
        { key: "idle", label: "ปกติ (Idle)" },
        { key: "charging", label: "ชาร์จ (Charge)" },
        { key: "hurt", label: "โดนยิง (Hurt)" },
        { key: "low_hp", label: "วิกฤต (Low HP)" }
      ];
      slotsPreview.innerHTML = slotDefs
        .map(
          (s) => `
        <div class="reaction-slot-card">
          <img src="${active.urls[s.key]}" alt="${s.label}" />
          <span>${s.label}</span>
        </div>
      `
        )
        .join("");
    }

    if (!grid) return;
    grid.innerHTML = "";
    gallery.forEach((item) => {
      const card = document.createElement("div");
      const isSelected = active.ids.idle === item.id;
      card.className = `head-card ${isSelected ? "selected" : ""}`;
      card.innerHTML = `
        <img src="${item.dataUrl}" alt="${item.name}" />
        <div class="head-card-name">${item.name}</div>
        <div class="head-card-actions">
          <button type="button" class="btn-mini use-btn">ใช้หัวนี้</button>
          ${item.isPreset ? "" : `<button type="button" class="btn-mini del-btn">ลบ</button>`}
        </div>
      `;
      card.querySelector(".use-btn")?.addEventListener("click", () => {
        this.assignHeadToSlot(item.id, this.selectedSlot);
        this.setStatus(`ตั้งค่า '${item.name}' ให้ช่อง ${this.selectedSlot.toUpperCase()} แล้ว!`);
      });
      card.querySelector(".del-btn")?.addEventListener("click", () => {
        this.deleteHead(item.id);
      });
      grid.appendChild(card);
    });
  }
}
