/**
 * Admin Dashboard Controller (dashboard.html)
 * - ป้องกันสิทธิ์การแก้ไขด้วย Firebase Authentication (Email/Password)
 * - จัดการ game_data/players และ game_data/monsters (normal / miniboss / boss & stage)
 * - กำหนดค่าสถานะ Gunbound, พลังพิเศษ 5 รูปแบบ, สายอัปคลาส และปรับตำแหน่งหัว (headTransform) แบบ Live Preview
 */

import {
  auth,
  isFirebaseConfigured,
  signInWithEmailAndPassword,
  signOut,
  onAuthStateChanged,
  dbWrite,
  uploadAssetFile
} from "./firebase-config.js";
import {
  loadGameCatalog,
  seedDefaultCatalog,
  createChibiBodyDataUrl,
  createDefaultHeadDataUrl
} from "./game-data.js";
import { drawLayeredChibi } from "./renderer.js";
import { loadActiveReactionHeads } from "./head-studio.js";

class DashboardApp {
  constructor() {
    this.tab = "players"; // 'players' | 'monsters'
    this.catalog = { players: {}, monsters: {} };
    this.selectedId = null;
    this.localDemoUnlocked = false;
    this.sampleHeadUrl = loadActiveReactionHeads().urls.idle || createDefaultHeadDataUrl();

    this.previewCanvas = document.getElementById("dash-preview-canvas");
    this.previewCtx = this.previewCanvas?.getContext("2d") || null;
    this.time = 0;

    this.initAuth();
    this.bindEvents();
    requestAnimationFrame((ts) => this.previewLoop(ts));
  }

  showToast(msg) {
    const el = document.getElementById("dash-toast");
    if (!el) return;
    el.textContent = msg;
    el.classList.remove("hidden");
    clearTimeout(this._toastTimer);
    this._toastTimer = setTimeout(() => el.classList.add("hidden"), 3000);
  }

  initAuth() {
    const notice = document.getElementById("auth-mode-notice");
    const localWrap = document.getElementById("local-demo-wrap");

    if (!isFirebaseConfigured || !auth) {
      if (notice) {
        notice.textContent =
          "ยังไม่ได้ใส่ค่า firebaseConfig ใน js/firebase-config.js — คุณสามารถทดสอบแก้ไขข้อมูลแบบ Local Mode ได้ทันที";
      }
      localWrap?.classList.remove("hidden");
      return;
    }

    if (notice) {
      notice.textContent = "เชื่อมต่อ Firebase Authentication พร้อมใช้งาน กรุณาล็อกอินด้วยบัญชีแอดมิน";
    }

    onAuthStateChanged(auth, async (user) => {
      if (user) {
        this.unlockDashboard(`Firebase Admin: ${user.email}`);
      } else if (!this.localDemoUnlocked) {
        document.getElementById("auth-gate")?.classList.remove("hidden");
        document.getElementById("dashboard-app")?.classList.add("hidden");
      }
    });
  }

  async unlockDashboard(userLabel) {
    document.getElementById("auth-gate")?.classList.add("hidden");
    document.getElementById("dashboard-app")?.classList.remove("hidden");
    const lbl = document.getElementById("dash-user-label");
    if (lbl) lbl.textContent = userLabel;

    this.catalog = await loadGameCatalog();
    this.renderList();
    this.selectFirstInCurrentTab();
  }

  bindEvents() {
    // Firebase Email/Password Login
    document.getElementById("login-form")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      if (!isFirebaseConfigured || !auth) {
        this.showToast("กรุณาใส่ firebaseConfig ก่อน หรือกดปุ่มทดสอบโหมด Local ด้านล่าง");
        return;
      }
      const email = document.getElementById("login-email").value.trim();
      const pass = document.getElementById("login-password").value;
      try {
        await signInWithEmailAndPassword(auth, email, pass);
        this.showToast("เข้าสู่ระบบสำเร็จ!");
      } catch (err) {
        this.showToast("ล็อกอินไม่สำเร็จ: " + err.message);
      }
    });

    // Local Demo Mode (เมื่อยังไม่ตั้งค่า Firebase)
    document.getElementById("btn-enter-local-demo")?.addEventListener("click", () => {
      this.localDemoUnlocked = true;
      this.unlockDashboard("Local Demo Mode (บันทึกใน localStorage)");
    });

    // Logout
    document.getElementById("btn-logout")?.addEventListener("click", async () => {
      this.localDemoUnlocked = false;
      if (auth) await signOut(auth).catch(() => {});
      document.getElementById("auth-gate")?.classList.remove("hidden");
      document.getElementById("dashboard-app")?.classList.add("hidden");
    });

    // Seed Default 40 Stages & Classes
    document.getElementById("btn-seed-default")?.addEventListener("click", async () => {
      if (!confirm("ต้องการรีเซ็ต/เติมข้อมูลเริ่มต้น (ยานจิบิ 11 คลาส + 20 มินิบอส + 20 บอส) ลงฐานข้อมูลใช่ไหม?")) return;
      this.catalog = await seedDefaultCatalog();
      this.renderList();
      this.selectFirstInCurrentTab();
      this.showToast("🌱 Seed ข้อมูลเริ่มต้นครบ 40 ด่านและสายอัปคลาสเรียบร้อย!");
    });

    // Switch Tabs (Players / Monsters)
    document.querySelectorAll("[data-entity-tab]").forEach((btn) => {
      btn.addEventListener("click", () => {
        this.tab = btn.dataset.entityTab;
        document.querySelectorAll("[data-entity-tab]").forEach((b) => b.classList.remove("active"));
        btn.classList.add("active");
        document.getElementById("monster-tier-filter")?.classList.toggle("hidden", this.tab !== "monsters");
        document.getElementById("monster-only-fields")?.classList.toggle("hidden", this.tab !== "monsters");
        document.getElementById("player-only-fields")?.classList.toggle("hidden", this.tab !== "players");
        this.renderList();
        this.selectFirstInCurrentTab();
      });
    });

    document.getElementById("monster-tier-filter")?.addEventListener("change", () => this.renderList());

    // Create New Entity
    document.getElementById("btn-new-entity")?.addEventListener("click", () => {
      const ts = Date.now().toString().slice(-4);
      if (this.tab === "players") {
        const id = `mobile_${ts}`;
        this.fillForm({
          id,
          name: "New Chibi Mobile",
          classTier: 1,
          unlockLevel: 1,
          promoteLevel: 3,
          nextClassId: "",
          shot2Type: "pierce",
          hp: 1000,
          attackPower: 220,
          blastRadius: 48,
          moveFuel: 110,
          chargeShotMultiplier: 1.5,
          skillType: "shield",
          skillCooldown: 3,
          skillDuration: 2,
          skillValue: 45,
          bodyUrl: createChibiBodyDataUrl({ primary: "#38bdf8", style: "tank", tier: 1 }),
          headUrl: "",
          spriteUrl: "",
          headTransform: { offsetX: 0, offsetY: -36, scale: 0.92, rotation: 0 }
        });
      } else {
        const id = `boss_custom_${ts}`;
        this.fillForm({
          id,
          name: "New Artillery Boss",
          tier: "boss",
          stage: 41,
          expReward: 250,
          hp: 1600,
          attackPower: 260,
          blastRadius: 56,
          moveFuel: 100,
          chargeShotMultiplier: 1.5,
          skillType: "aoe",
          skillCooldown: 3,
          skillDuration: 2,
          skillValue: 4,
          bodyUrl: createChibiBodyDataUrl({ primary: "#ef4444", style: "boss", tier: 3 }),
          headUrl: createDefaultHeadDataUrl({ accessory: "crown" }),
          spriteUrl: "",
          headTransform: { offsetX: 0, offsetY: -38, scale: 0.95, rotation: 0 }
        });
      }
      this.selectedId = null;
      document.getElementById("editor-heading").textContent = "✨ สร้างรายการใหม่";
    });

    // Save Entity to Firebase RTDB / Local
    document.getElementById("btn-save-entity")?.addEventListener("click", () => this.saveCurrentEntity());

    // Delete Entity
    document.getElementById("btn-delete-entity")?.addEventListener("click", () => this.deleteCurrentEntity());

    // HeadTransform live sliders
    ["f-ht-ox", "f-ht-oy", "f-ht-sc", "f-ht-rot"].forEach((id) => {
      document.getElementById(id)?.addEventListener("input", () => this.updateSliderLabels());
    });

    // File uploads to Firebase Storage
    const bindUpload = (inputId, targetFieldId, folder) => {
      document.getElementById(inputId)?.addEventListener("change", async (e) => {
        const file = e.target.files?.[0];
        if (!file) return;
        this.showToast("กำลังอัปโหลดภาพ...");
        try {
          const url = await uploadAssetFile(file, folder);
          document.getElementById(targetFieldId).value = url;
          this.showToast("อัปโหลดภาพสำเร็จ!");
        } catch (err) {
          this.showToast("อัปโหลดไม่สำเร็จ: " + err.message);
        }
        e.target.value = "";
      });
    };
    bindUpload("upload-body", "f-bodyUrl", "bodies");
    bindUpload("upload-head", "f-headUrl", "heads");
    bindUpload("upload-sprite", "f-spriteUrl", "sprites");
  }

  getCurrentCollection() {
    return this.tab === "players" ? this.catalog.players : this.catalog.monsters;
  }

  selectFirstInCurrentTab() {
    const items = this.getSortedItems();
    if (items.length > 0) {
      this.selectEntity(items[0].id);
    }
  }

  getSortedItems() {
    const col = this.getCurrentCollection() || {};
    let items = Object.values(col);
    if (this.tab === "monsters") {
      const tierFilter = document.getElementById("monster-tier-filter")?.value || "all";
      if (tierFilter !== "all") {
        items = items.filter((m) => m.tier === tierFilter);
      }
      items.sort((a, b) => (a.stage || 0) - (b.stage || 0));
    } else {
      items.sort((a, b) => (a.classTier || 1) - (b.classTier || 1));
    }
    return items;
  }

  renderList() {
    const container = document.getElementById("entity-list");
    if (!container) return;
    const items = this.getSortedItems();
    container.innerHTML = "";

    items.forEach((item) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = `entity-item ${item.id === this.selectedId ? "active" : ""}`;
      const sub =
        this.tab === "monsters"
          ? `Stage ${item.stage ?? 0} • ${item.tier} • HP ${item.hp}`
          : `Tier ${item.classTier || 1} • HP ${item.hp} • ${item.skillType}`;
      btn.innerHTML = `
        <img src="${item.bodyUrl || item.spriteUrl || createChibiBodyDataUrl()}" alt="" />
        <div class="entity-item-info">
          <strong>${item.name}</strong>
          <small>${sub}</small>
        </div>
      `;
      btn.addEventListener("click", () => this.selectEntity(item.id));
      container.appendChild(btn);
    });
  }

  selectEntity(id) {
    const item = this.getCurrentCollection()?.[id];
    if (!item) return;
    this.selectedId = id;
    this.fillForm(item);
    document.getElementById("editor-heading").textContent = `แก้ไข: ${item.name} (${item.id})`;
    this.renderList();
  }

  fillForm(item) {
    const setVal = (id, val) => {
      const el = document.getElementById(id);
      if (el) el.value = val ?? "";
    };
    setVal("f-id", item.id);
    setVal("f-name", item.name);
    setVal("f-tier", item.tier || "miniboss");
    setVal("f-stage", item.stage ?? 1);
    setVal("f-expReward", item.expReward ?? 100);
    setVal("f-classTier", item.classTier ?? 1);
    setVal("f-unlockLevel", item.unlockLevel ?? 1);
    setVal("f-promoteLevel", item.promoteLevel ?? 3);
    setVal("f-nextClassId", item.nextClassId || "");
    setVal("f-shot2Type", item.shot2Type || "pierce");
    setVal("f-hp", item.hp ?? 1000);
    setVal("f-attackPower", item.attackPower ?? 200);
    setVal("f-blastRadius", item.blastRadius ?? 46);
    setVal("f-moveFuel", item.moveFuel ?? 100);
    setVal("f-chargeShotMultiplier", item.chargeShotMultiplier ?? 1.45);
    setVal("f-skillType", item.skillType || "shield");
    setVal("f-skillCooldown", item.skillCooldown ?? 3);
    setVal("f-skillDuration", item.skillDuration ?? 2);
    setVal("f-skillValue", item.skillValue ?? 45);
    setVal("f-bodyUrl", item.bodyUrl || "");
    setVal("f-headUrl", item.headUrl || "");
    setVal("f-spriteUrl", item.spriteUrl || "");

    const ht = item.headTransform || { offsetX: 0, offsetY: -36, scale: 0.92, rotation: 0 };
    setVal("f-ht-ox", ht.offsetX ?? 0);
    setVal("f-ht-oy", ht.offsetY ?? -36);
    setVal("f-ht-sc", ht.scale ?? 0.92);
    setVal("f-ht-rot", ht.rotation ?? 0);
    this.updateSliderLabels();
  }

  readForm() {
    const num = (id, def = 0) => {
      const v = Number(document.getElementById(id)?.value);
      return Number.isFinite(v) ? v : def;
    };
    const str = (id) => (document.getElementById(id)?.value || "").trim();

    const base = {
      id: str("f-id").replace(/[^a-zA-Z0-9_-]/g, "_"),
      name: str("f-name") || "Unnamed",
      hp: num("f-hp", 1000),
      attackPower: num("f-attackPower", 200),
      blastRadius: num("f-blastRadius", 46),
      moveFuel: num("f-moveFuel", 100),
      chargeShotMultiplier: num("f-chargeShotMultiplier", 1.45),
      skillType: str("f-skillType") || "shield",
      skillCooldown: num("f-skillCooldown", 3),
      skillDuration: num("f-skillDuration", 2),
      skillValue: num("f-skillValue", 45),
      bodyUrl: str("f-bodyUrl"),
      headUrl: str("f-headUrl"),
      spriteUrl: str("f-spriteUrl"),
      headTransform: {
        offsetX: num("f-ht-ox", 0),
        offsetY: num("f-ht-oy", -36),
        scale: num("f-ht-sc", 0.92),
        rotation: num("f-ht-rot", 0)
      }
    };

    if (this.tab === "monsters") {
      base.tier = str("f-tier") || "miniboss";
      base.stage = num("f-stage", 1);
      base.expReward = num("f-expReward", 100);
    } else {
      base.classTier = num("f-classTier", 1);
      base.unlockLevel = num("f-unlockLevel", 1);
      base.promoteLevel = num("f-promoteLevel", 3);
      base.nextClassId = str("f-nextClassId");
      base.shot2Type = str("f-shot2Type") || "pierce";
    }
    return base;
  }

  async saveCurrentEntity() {
    const data = this.readForm();
    if (!data.id) {
      this.showToast("กรุณาระบุ ID ของตัวละคร");
      return;
    }
    const col = this.getCurrentCollection();
    if (this.selectedId && this.selectedId !== data.id) {
      delete col[this.selectedId];
    }
    col[data.id] = data;
    this.selectedId = data.id;

    const dbPath = this.tab === "players" ? "game_data/players" : "game_data/monsters";
    try {
      await dbWrite(dbPath, col);
      this.renderList();
      document.getElementById("editor-heading").textContent = `แก้ไข: ${data.name} (${data.id})`;
      this.showToast(`💾 บันทึก '${data.name}' ลง ${dbPath} เรียบร้อย!`);
    } catch (err) {
      this.showToast("บันทึกไม่สำเร็จ: " + err.message);
    }
  }

  async deleteCurrentEntity() {
    if (!this.selectedId) return;
    if (!confirm(`ยืนยันการลบ '${this.selectedId}' ?`)) return;
    const col = this.getCurrentCollection();
    delete col[this.selectedId];
    const dbPath = this.tab === "players" ? "game_data/players" : "game_data/monsters";
    await dbWrite(dbPath, col);
    this.selectedId = null;
    this.renderList();
    this.selectFirstInCurrentTab();
    this.showToast("🗑️ ลบข้อมูลเรียบร้อยแล้ว");
  }

  updateSliderLabels() {
    const set = (id, txt) => {
      const el = document.getElementById(id);
      if (el) el.textContent = txt;
    };
    set("val-ox", document.getElementById("f-ht-ox")?.value ?? "0");
    set("val-oy", document.getElementById("f-ht-oy")?.value ?? "-36");
    set("val-sc", document.getElementById("f-ht-sc")?.value ?? "0.92");
    set("val-rot", `${document.getElementById("f-ht-rot")?.value ?? "0"}°`);
  }

  previewLoop(ts) {
    this.time = ts / 1000;
    if (this.previewCtx && !document.getElementById("dashboard-app")?.classList.contains("hidden")) {
      const ctx = this.previewCtx;
      const w = this.previewCanvas.width;
      const h = this.previewCanvas.height;
      ctx.clearRect(0, 0, w, h);

      // เส้นกากบาทอ้างอิงพื้น
      ctx.strokeStyle = "rgba(148, 163, 184, 0.18)";
      ctx.beginPath();
      ctx.moveTo(0, h * 0.78);
      ctx.lineTo(w, h * 0.78);
      ctx.moveTo(w / 2, 0);
      ctx.lineTo(w / 2, h);
      ctx.stroke();

      const data = this.readForm();
      drawLayeredChibi(ctx, {
        x: w / 2,
        y: h * 0.78,
        facing: 1,
        aimAngle: 35,
        bodyUrl: data.bodyUrl,
        headUrl: data.headUrl || this.sampleHeadUrl,
        spriteUrl: data.spriteUrl,
        headTransform: data.headTransform,
        reaction: "idle",
        drawCannon: true,
        scale: 1.45,
        time: this.time
      });
    }
    requestAnimationFrame((t) => this.previewLoop(t));
  }
}

window.addEventListener("DOMContentLoaded", () => {
  new DashboardApp();
});
