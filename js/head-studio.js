/**
 * Single Head Upload & Background Removal Module
 * ----------------------------------------------
 * - คงไว้เฉพาะการ "อัปโหลดรูป" (Upload Photo) เพียงหัวเดียว ไม่ต้องมีคลังหลายหัวหรือเลือกสลับหลายสถานะ
 * - รองรับลบพื้นหลังอัตโนมัติในเบราว์เซอร์ (AI / ตัดด่วน Flood-Fill) + ยางลบ / กู้คืน / เลื่อนซูม / ครอปวงรี
 * - บันทึกเป็น 256x256 PNG พื้นหลังโปร่งใสเพียง 1 หัวหลักใน localStorage ใช้ทั่วทั้งเกม!
 */

const SINGLE_HEAD_KEY = "chibi_gunbound_single_head_v2";
const LEGACY_GALLERY_KEY = "chibi_gunbound_heads_gallery_v1";
const EXPORT_SIZE = 256;

/**
 * โหลดรูปหัวเดียวของผู้เล่น (หากเคยอัปโหลดไว้ในเวอร์ชันก่อนจะดึงรูปที่อัปโหลดล่าสุดมาให้อัตโนมัติ)
 */
export function loadSinglePlayerHeadUrl() {
  try {
    const saved = localStorage.getItem(SINGLE_HEAD_KEY);
    if (saved && saved.startsWith("data:image/")) {
      return saved;
    }
    // Migrate จากคลังเดิมถ้าผู้เล่นเคยอัปโหลดรูปจริงไว้แล้ว
    const legacyRaw = localStorage.getItem(LEGACY_GALLERY_KEY);
    if (legacyRaw) {
      const parsed = JSON.parse(legacyRaw);
      if (Array.isArray(parsed)) {
        const custom = parsed.find((h) => h && !h.isPreset && h.dataUrl);
        if (custom) {
          localStorage.setItem(SINGLE_HEAD_KEY, custom.dataUrl);
          return custom.dataUrl;
        }
      }
    }
  } catch {
    // ignore
  }
  return "";
}

export function saveSinglePlayerHeadUrl(dataUrl) {
  try {
    localStorage.setItem(SINGLE_HEAD_KEY, dataUrl);
  } catch (err) {
    console.warn("[HeadUpload] localStorage quota warning:", err);
  }
}

/**
 * Wrapper คืนค่าโครงสร้างเดิมเพื่อให้ทุกส่วนของเกม (รถจิบิ + กรอบโปรไฟล์บน + Multiplayer) ใช้รูปหัวเดียวนี้ทั้งหมด
 */
export function loadActiveReactionHeads() {
  const url = loadSinglePlayerHeadUrl();
  return {
    ids: { idle: "single", charging: "single", hurt: "single", low_hp: "single" },
    urls: { idle: url, charging: url, hurt: url, low_hp: url }
  };
}

export class HeadStudioController {
  constructor(onSelectionChange) {
    this.onSelectionChange = onSelectionChange;
    this.modal = document.getElementById("head-studio-modal");
    this.canvas = document.getElementById("head-editor-canvas");
    this.ctx = this.canvas ? this.canvas.getContext("2d", { willReadFrequently: true }) : null;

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
    this.tool = "erase";
    this.brushSize = 22;
    this.tolerance = 38;
    this.history = [];
    this.redoStack = [];
    this.isPointerDown = false;
    this.lastPointer = null;

    if (this.modal && this.canvas) {
      this.bindUI();
      // โหลดหัวปัจจุบันขึ้นแสดงบนแคนวาสเฉพาะเมื่อผู้เล่นเคยอัปโหลดไว้แล้ว
      const initialHead = loadSinglePlayerHeadUrl();
      if (initialHead) {
        this.loadImageDataUrl(initialHead, true);
      } else {
        this.renderEditor();
      }
    }
  }

  open() {
    if (!this.modal) return;
    this.modal.classList.remove("hidden");
    this.renderEditor();
  }

  close() {
    if (!this.modal) return;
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

    document.getElementById("btn-auto-bg-fast")?.addEventListener("click", () => this.runSmartFloodCutout());
    document.getElementById("btn-auto-bg-ai")?.addEventListener("click", () => this.runAiBgRemoval());
    document.getElementById("btn-studio-circle")?.addEventListener("click", () => this.applyOvalFaceMask());

    document.querySelectorAll("[data-studio-tool]").forEach((btn) => {
      btn.addEventListener("click", () => {
        this.tool = btn.dataset.studioTool;
        document.querySelectorAll("[data-studio-tool]").forEach((b) => b.classList.remove("active"));
        btn.classList.add("active");
      });
    });

    document.getElementById("studio-zoom")?.addEventListener("input", (e) => {
      this.crop.scale = parseFloat(e.target.value);
      this.rebakeFromSource();
    });
    document.getElementById("studio-brush")?.addEventListener("input", (e) => {
      this.brushSize = parseInt(e.target.value, 10);
      const lbl = document.getElementById("studio-brush-val");
      if (lbl) lbl.textContent = `${this.brushSize}px`;
    });

    document.getElementById("btn-studio-undo")?.addEventListener("click", () => this.undo());
    document.getElementById("btn-studio-save")?.addEventListener("click", () => this.saveSingleHead());

    const getPos = (ev) => {
      const rect = this.canvas.getBoundingClientRect();
      return {
        x: ((ev.clientX - rect.left) / rect.width) * EXPORT_SIZE,
        y: ((ev.clientY - rect.top) / rect.height) * EXPORT_SIZE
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

  loadImageFile(file) {
    const reader = new FileReader();
    reader.onload = () => this.loadImageDataUrl(reader.result, false);
    reader.readAsDataURL(file);
  }

  loadImageDataUrl(url, silent = false) {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => {
      this.sourceImage = img;
      const minSide = Math.min(img.width, img.height);
      this.crop = { x: 0, y: 0, scale: EXPORT_SIZE / minSide };
      const zoomSlider = document.getElementById("studio-zoom");
      if (zoomSlider) {
        zoomSlider.min = (this.crop.scale * 0.4).toFixed(2);
        zoomSlider.max = (this.crop.scale * 2.5).toFixed(2);
        zoomSlider.value = this.crop.scale.toFixed(2);
      }
      this.history = [];
      this.redoStack = [];
      this.rebakeFromSource();
      if (!silent) {
        this.setStatus("อัปโหลดรูปแล้ว! กด 'ตัดพื้นหลังด่วน' หรือ 'ครอปวงรี' แล้วกดบันทึกได้เลย");
      }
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
    this.history.push(this.workCtx.getImageData(0, 0, EXPORT_SIZE, EXPORT_SIZE));
    if (this.history.length > 15) this.history.shift();
  }

  undo() {
    if (this.history.length === 0) return;
    const prev = this.history.pop();
    this.workCtx.putImageData(prev, 0, 0);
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
        this.workCtx.beginPath();
        this.workCtx.arc(x0 + (x1 - x0) * t, y0 + (y1 - y0) * t, radius, 0, Math.PI * 2);
        this.workCtx.fill();
      }
      this.workCtx.restore();
    } else if (this.tool === "restore") {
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

  runSmartFloodCutout() {
    this.pushHistory();
    const imgData = this.workCtx.getImageData(0, 0, EXPORT_SIZE, EXPORT_SIZE);
    const data = imgData.data;
    const w = EXPORT_SIZE;
    const h = EXPORT_SIZE;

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
        if ((r - sr) * (r - sr) + (g - sg) * (g - sg) + (b - sb) * (b - sb) <= tolSq) return true;
      }
      return false;
    };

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

    this.workCtx.putImageData(imgData, 0, 0);
    this.renderEditor();
    this.setStatus("ตัดพื้นหลังเสร็จแล้ว! กด 'บันทึกใช้รูปหัวนี้' ได้เลย");
  }

  async runAiBgRemoval() {
    this.setStatus("กำลังประมวลผลตัดพื้นหลังด้วย AI...");
    try {
      const blob = await new Promise((resolve) => this.workCanvas.toBlob(resolve, "image/png"));
      if (!blob) throw new Error("No image");
      const mod = await import("https://cdn.jsdelivr.net/npm/@imgly/background-removal@1.4.5/+esm");
      const removeBackground = mod.removeBackground || mod.default;
      this.pushHistory();
      const resultBlob = await removeBackground(blob);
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
      this.setStatus("ตัดพื้นหลัง AI สำเร็จ! กด 'บันทึกใช้รูปหัวนี้' ได้เลย");
    } catch {
      this.runSmartFloodCutout();
    }
  }

  applyOvalFaceMask() {
    this.pushHistory();
    this.workCtx.save();
    this.workCtx.globalCompositeOperation = "destination-in";
    this.workCtx.beginPath();
    this.workCtx.ellipse(EXPORT_SIZE / 2, EXPORT_SIZE / 2, EXPORT_SIZE * 0.41, EXPORT_SIZE * 0.46, 0, 0, Math.PI * 2);
    this.workCtx.fill();
    this.workCtx.restore();
    this.renderEditor();
    this.setStatus("ครอปกรอบใบหน้าเรียบร้อย!");
  }

  renderEditor() {
    if (!this.ctx) return;
    const ctx = this.ctx;
    ctx.clearRect(0, 0, EXPORT_SIZE, EXPORT_SIZE);
    const cell = 16;
    for (let y = 0; y < EXPORT_SIZE; y += cell) {
      for (let x = 0; x < EXPORT_SIZE; x += cell) {
        ctx.fillStyle = (x / cell + y / cell) % 2 === 0 ? "#1e293b" : "#334155";
        ctx.fillRect(x, y, cell, cell);
      }
    }
    ctx.drawImage(this.workCanvas, 0, 0);
    ctx.save();
    ctx.strokeStyle = "rgba(56, 189, 248, 0.7)";
    ctx.lineWidth = 2;
    ctx.setLineDash([6, 4]);
    ctx.beginPath();
    ctx.ellipse(EXPORT_SIZE / 2, EXPORT_SIZE / 2, EXPORT_SIZE * 0.41, EXPORT_SIZE * 0.46, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  saveSingleHead() {
    const dataUrl = this.workCanvas.toDataURL("image/png");
    saveSinglePlayerHeadUrl(dataUrl);
    if (typeof this.onSelectionChange === "function") {
      this.onSelectionChange(loadActiveReactionHeads());
    }
    this.close();
  }
}
