/**
 * Chibi Fighter Admin Dashboard (ครบ 6 หมวด)
 * -----------------------------------------
 * 1. players     (ตัวละคร 4 แบบ / 3 คลาส + allowedNames + headTransform)
 * 2. effects     (เอฟเฟกต์ต่อสู้)
 * 3. monsters    (มอนสเตอร์ / มินิบอส / บอส)
 * 4. items       (ไอเทมดรอป)
 * 5. backgrounds (พื้นหลัง / ด่าน)
 * 6. props       (สิ่งของในฉาก: ทำลายได้ / กระโดดข้ามได้ / หยิบโยนได้)
 */

import { dbDelete, dbRead, dbWrite, uploadAssetFile } from "./firebase-config.js";
import {
  EFFECT_ACTIONS,
  EFFECT_MOTION_TYPES,
  EFFECT_TARGET_SCOPES,
  loadGameCatalog,
  loadGameSettings,
  normalizeEffectItem,
  saveGameSettings,
  seedDefaultCatalog
} from "./game-data.js";
import { drawAnimatedEffect, drawLayeredChibi, getCachedImage, preloadImage } from "./renderer.js";

const ADMIN_PASS = "12345";
const SESSION_KEY = "chibi_fighter_admin_ok";

const ACTION_STATES = [
  { key: "idle", label: "🧍 ยืนเฉยๆ (Idle)" },
  { key: "walk", label: "🚶 เดิน (Walk)" },
  { key: "run", label: "🏃 วิ่ง (Run)" },
  { key: "jump", label: "⬆️ กระโดด (Jump)" },
  { key: "attack", label: "👊 โจมตี (Attack)" },
  { key: "skill", label: "⚡ ปล่อยสกิล (Skill)" },
  { key: "hurt", label: "💥 รับดาเมจ (Hurt)" }
];

const CATEGORY_CONFIG = {
  players: {
    label: "ตัวละคร",
    path: "game_data/players",
    imageField: "bodyUrl",
    defaults: () => ({
      id: "new_char_" + Date.now().toString().slice(-4),
      archetype: "boy",
      name: "ตัวละครใหม่",
      classTier: 1,
      unlockLevel: 1,
      promoteLevel: 3,
      nextClassId: "",
      hp: 420,
      atk: 26,
      speed: 235,
      jumpPower: 480,
      attackRange: 72,
      skillType: "dash_strike",
      skillName: "พุ่งศอกโรงเรียนเดียว",
      allowedNames: ["*"],
      bodyUrl: "",
      headTransform: { offsetX: 0, offsetY: -34, scale: 0.94, rotation: 0 }
    })
  },
  effects: {
    label: "เอฟเฟกต์",
    path: "game_data/effects",
    imageField: "spriteUrl",
    defaults: () =>
      normalizeEffectItem({
        id: "fx_" + Date.now().toString().slice(-4),
        name: "เอฟเฟกต์ใหม่",
        type: "hit",
        layer: "front",
        motionType: "pop_scale",
        duration: 300,
        intensity: 1,
        loop: false,
        targetScope: "both",
        effectAction: "none",
        effectValue: 0,
        statusDuration: 0,
        color: "#fde047",
        scale: 1.0,
        spriteUrl: ""
      })
  },
  monsters: {
    label: "มอนสเตอร์ / บอส",
    path: "game_data/monsters",
    imageField: "bodyUrl",
    defaults: () => ({
      id: "mob_" + Date.now().toString().slice(-4),
      name: "มอนสเตอร์ใหม่",
      tier: "normal",
      stage: 1,
      hp: 150,
      atk: 16,
      speed: 125,
      expReward: 40,
      bodyUrl: "",
      headUrl: "",
      headTransform: { offsetX: 0, offsetY: -34, scale: 0.92, rotation: 0 }
    })
  },
  items: {
    label: "ไอเทมดรอป",
    path: "game_data/items",
    imageField: "spriteUrl",
    defaults: () => ({
      id: "item_" + Date.now().toString().slice(-4),
      name: "ไอเทมใหม่",
      type: "heal",
      value: 100,
      durationMs: 0,
      icon: "🍱",
      color: "#22c55e",
      spriteUrl: ""
    })
  },
  backgrounds: {
    label: "พื้นหลัง / ด่าน",
    path: "game_data/backgrounds",
    imageField: "bgUrl",
    defaults: () => ({
      id: "bg_" + Date.now().toString().slice(-4),
      name: "ด่านโรงเรียนใหม่",
      stage: 1,
      waveCount: 3,
      minibossId: "miniboss_senior",
      bossId: "boss_discipline",
      skyTop: "#1e3a8a",
      skyBottom: "#60a5fa",
      wallColor: "#334155",
      floorColor: "#475569",
      accentColor: "#facc15",
      bgUrl: ""
    })
  },
  props: {
    label: "สิ่งของในฉาก",
    path: "game_data/props",
    imageField: "spriteUrl",
    defaults: () => ({
      id: "prop_" + Date.now().toString().slice(-4),
      name: "เก้าอี้ใหม่",
      destructible: true,
      jumpable: true,
      throwable: true,
      hp: 60,
      throwDamage: 75,
      width: 44,
      height: 44,
      icon: "🪑",
      color: "#d97706",
      spriteUrl: ""
    })
  },
  demons: {
    label: "กับดักจอมมาร",
    path: "game_data/demons",
    imageField: "spriteUrl",
    defaults: () => ({
      id: "demon_" + Date.now().toString().slice(-4),
      name: "กับดักจอมมารใหม่",
      effectType: "fire",
      power: 35,
      durationMs: 2500,
      intervalMs: 4500,
      spawnMode: "random",
      enabled: true,
      offsetX: 0,
      offsetY: 0,
      scale: 1,
      spriteUrl: ""
    })
  },
  users: {
    label: "ผู้เล่นที่เคยเล่น",
    path: "game_data/leaderboard",
    imageField: "headUrl",
    defaults: () => ({
      id: "lb_" + Date.now().toString().slice(-4),
      name: "ผู้เล่น",
      score: 0,
      level: 1,
      stage: 1,
      className: ""
    })
  }
};

class DashboardApp {
  constructor() {
    this.catalog = null;
    this.settings = null;
    this.activeCat = "players";
    this.selectedId = null;
    this.draft = null;
    this.previewState = "idle";
    this.previewFacing = 1;
    this.previewRaf = null;
    this.init();
  }

  init() {
    const authed = sessionStorage.getItem(SESSION_KEY) === "1";
    if (authed) {
      this.enterApp();
    }

    document.getElementById("login-form")?.addEventListener("submit", (e) => {
      e.preventDefault();
      const pass = document.getElementById("login-password")?.value || "";
      if (pass === ADMIN_PASS) {
        sessionStorage.setItem(SESSION_KEY, "1");
        this.enterApp();
      } else if (this.activeCat === "effects") {
      const durMs = Math.max(120, Number(d.duration ?? d.durationMs ?? 300));
      const p = ((performance.now() % durMs) / durMs);
      const autoFlip = d.autoFlip !== false;
      const defFacing = Number(d.defaultFacing || 1);
      drawAnimatedEffect(
        ctx,
        {
          ...d,
          facing: autoFlip ? this.previewFacing * defFacing : 1,
          x: canvas.width / 2,
          y: canvas.height / 2,
          z: 0,
          radius: 40
        },
        p,
        timeSec
      );
    } else {
        this.toast("รหัสผ่านไม่ถูกต้อง");
      }
    });

    document.getElementById("btn-logout")?.addEventListener("click", () => {
      sessionStorage.removeItem(SESSION_KEY);
      location.reload();
    });

    document.getElementById("btn-seed-default")?.addEventListener("click", async () => {
      this.catalog = await seedDefaultCatalog();
      this.settings = await loadGameSettings();
      this.renderHeadUploadToggle();
      this.selectFirstInCategory();
      this.toast("Seed ข้อมูลครบ 6 หมวดเรียบร้อย!");
    });

    document.getElementById("btn-toggle-head-upload")?.addEventListener("click", async () => {
      const next = this.settings?.allowCustomHeadUpload === false;
      this.settings = await saveGameSettings({ ...(this.settings || {}), allowCustomHeadUpload: next });
      this.renderHeadUploadToggle();
      this.toast(next ? "เปิดการแทรกรูปภาพในเกมแล้ว" : "ปิดการแทรกรูปภาพในเกมแล้ว");
    });

    document.querySelectorAll(".dash-tab").forEach((btn) => {
      btn.addEventListener("click", async () => {
        this.activeCat = btn.dataset.cat;
        document.querySelectorAll(".dash-tab").forEach((b) => b.classList.toggle("active", b === btn));
        if (this.activeCat === "users" && this.catalog) {
          this.catalog.users = (await dbRead("game_data/leaderboard")) || {};
        }
        this.selectFirstInCategory();
      });
    });

    document.getElementById("btn-new-entity")?.addEventListener("click", () => {
      const def = CATEGORY_CONFIG[this.activeCat].defaults();
      this.selectedId = def.id;
      this.draft = def;
      this.renderList();
      this.renderForm();
      this.renderPreview();
    });

    document.getElementById("btn-randomize-all-monsters")?.addEventListener("click", () => this.randomizeAllMonsters());
    document.getElementById("btn-save-entity")?.addEventListener("click", () => this.saveCurrent());
    document.getElementById("btn-delete-entity")?.addEventListener("click", () => this.deleteCurrent());

    document.getElementById("f-upload-image")?.addEventListener("change", async (e) => {
      const file = e.target.files?.[0];
      if (!file || !this.draft) return;
      const url = await uploadAssetFile(file, this.activeCat);
      const imgField = CATEGORY_CONFIG[this.activeCat].imageField;
      this.draft[imgField] = url;
      if (this.activeCat === "players" || this.activeCat === "monsters") {
        this.draft.sprites = this.draft.sprites || {};
        this.draft.sprites[this.previewState] = url;
        if (this.previewState === "idle") this.draft.bodyUrl = url;
      }
      await preloadImage(url);
      this.renderForm();
      this.renderPreview();
      this.toast("อัปโหลดรูปภาพเรียบร้อย!");
      e.target.value = "";
    });

    document.querySelectorAll("[data-pstate]").forEach((btn) => {
      btn.addEventListener("click", () => {
        this.previewState = btn.dataset.pstate;
        document.querySelectorAll("[data-pstate]").forEach((b) => b.classList.toggle("active", b === btn));
      });
    });

    document.querySelectorAll("[data-pdir]").forEach((btn) => {
      btn.addEventListener("click", () => {
        this.previewFacing = Number(btn.dataset.pdir || 1);
        document.querySelectorAll("[data-pdir]").forEach((b) => b.classList.toggle("active", b === btn));
      });
    });
  }

  async enterApp() {
    document.getElementById("auth-gate")?.classList.add("hidden");
    document.getElementById("dashboard-app")?.classList.remove("hidden");
    const [catalog, settings, users] = await Promise.all([
      loadGameCatalog(),
      loadGameSettings(),
      dbRead("game_data/leaderboard")
    ]);
    this.catalog = { ...catalog, users: users || {} };
    this.settings = settings;
    this.renderHeadUploadToggle();
    this.selectFirstInCategory();
    if (!this.previewRaf) {
      const tick = () => {
        this.renderPreview();
        this.previewRaf = requestAnimationFrame(tick);
      };
      this.previewRaf = requestAnimationFrame(tick);
    }
  }

  renderHeadUploadToggle() {
    const btn = document.getElementById("btn-toggle-head-upload");
    if (!btn) return;
    const enabled = this.settings?.allowCustomHeadUpload !== false;
    btn.classList.toggle("btn-toggle-on", enabled);
    btn.classList.toggle("btn-toggle-off", !enabled);
    btn.setAttribute("aria-pressed", String(enabled));
    btn.textContent = enabled ? "🖼️ แทรกรูปภาพในเกม: เปิด" : "🚫 แทรกรูปภาพในเกม: ปิด";
  }

  selectFirstInCategory() {
    const isMonsters = this.activeCat === "monsters";
    const isUsers = this.activeCat === "users";
    document.getElementById("btn-randomize-all-monsters")?.classList.toggle("hidden", !isMonsters);
    document.getElementById("btn-new-entity")?.classList.toggle("hidden", isUsers);
    document.getElementById("btn-save-entity")?.classList.toggle("hidden", isUsers);

    const map = this.catalog?.[this.activeCat] || {};
    const keys = Object.keys(map);
    this.selectedId = keys[0] || null;
    this.draft = this.selectedId ? structuredClone(map[this.selectedId]) : CATEGORY_CONFIG[this.activeCat].defaults();
    this.renderList();
    this.renderForm();
    this.renderPreview();
  }

  renderList() {
    const listEl = document.getElementById("entity-list");
    if (!listEl) return;
    const map = this.catalog?.[this.activeCat] || {};
    const items = Object.values(map);
    if (this.activeCat === "users" && items.length === 0) {
      listEl.innerHTML = `<div class="muted" style="padding:10px;">ยังไม่มีรายชื่อผู้เล่นที่เคยเล่น</div>`;
      return;
    }
    listEl.innerHTML = items
      .map((item) => {
        const sub =
          this.activeCat === "users"
            ? `LV.${item.level || 1} • ${item.score || 0} คะแนน`
            : item.id;
        return `
      <button type="button" class="entity-item ${item.id === this.selectedId ? "active" : ""}" data-id="${item.id}">
        <span>${item.icon || ""} ${item.name || item.id}</span>
        <small>${sub}</small>
      </button>`;
      })
      .join("");

    listEl.querySelectorAll("[data-id]").forEach((btn) => {
      btn.addEventListener("click", () => {
        this.selectedId = btn.dataset.id;
        this.draft = structuredClone(map[this.selectedId]);
        this.renderList();
        this.renderForm();
        this.renderPreview();
      });
    });
  }

  renderForm() {
    const form = document.getElementById("entity-form");
    if (!form || !this.draft) return;
    document.getElementById("editor-heading").textContent = `แก้ไข${CATEGORY_CONFIG[this.activeCat].label}: ${this.draft.name || this.draft.id}`;

    const d = this.draft;
    const field = (label, key, type = "text", opts = {}) => {
      const val = key.includes(".") ? key.split(".").reduce((o, k) => o?.[k], d) ?? "" : d[key] ?? "";
      if (type === "checkbox") {
        return `<label class="checkbox-row"><input type="checkbox" data-key="${key}" ${val ? "checked" : ""} /> ${label}</label>`;
      }
      if (type === "select") {
        const options = (opts.options || [])
          .map((o) => {
            const ov = typeof o === "object" ? o.value : o;
            const ol = typeof o === "object" ? o.label : o;
            return `<option value="${ov}" ${String(val) === String(ov) ? "selected" : ""}>${ol}</option>`;
          })
          .join("");
        return `<label>${label}<select data-key="${key}">${options}</select></label>`;
      }
      if (type === "range") {
        const numVal = val === "" || val === undefined ? (opts.defaultVal ?? 0) : Number(val);
        return `<label>${'<div class="range-label-row">'}<span>${label}</span><span class="range-val" data-range-val="${key}">${numVal}</span></div><input type="range" data-key="${key}" min="${opts.min ?? -100}" max="${opts.max ?? 100}" step="${opts.step ?? 1}" value="${numVal}" /></label>`;
      }
      const cls = opts.full ? "full-col" : "";
      const displayVal = Array.isArray(val) ? val.join(", ") : val;
      return `<label class="${cls}">${label}<input type="${type}" data-key="${key}" value="${String(displayVal).replace(/"/g, "&quot;")}" ${opts.step ? `step="${opts.step}"` : ""} /></label>`;
    };

    const spawnFields = () =>
      field("รูปแบบการ Spawn", "spawnMode", "select", {
        options: [
          { value: "random", label: "🎲 สุ่ม (Random)" },
          { value: "fixed", label: "📌 กำหนดจำนวน (Fixed)" }
        ]
      }) +
      field("จำนวนที่ Spawn", "spawnCount", "range", { min: 0, max: 12, step: 1, defaultVal: 1 });

    const effectOptions = [
      { value: "", label: "-- ค่าเริ่มต้น --" },
      ...Object.values(this.catalog?.effects || {}).map((ef) => ({
        value: ef.id,
        label: `✨ ${ef.name || ef.id}`
      }))
    ];

    const skillEffectFields = () =>
      field("Effect ท่าโจมตีปกติ", "attackEffectId", "select", { options: effectOptions }) +
      field("Effect ท่าปล่อยพลัง/สกิล", "skillEffectId", "select", { options: effectOptions }) +
      field("ปล่อยพลังพุ่งระยะไกล (Projectile)", "skillProjectile", "checkbox") +
      field("พลังโจมตีสกิล (Skill Damage)", "skillDamage", "range", { min: 10, max: 250, step: 5, defaultVal: 55 }) +
      field("ระยะสกิล (Skill Range)", "skillRange", "range", { min: 60, max: 420, step: 10, defaultVal: 140 });

    const flipFields = () =>
      field("ทิศทางรูปต้นฉบับ (Default Facing)", "defaultFacing", "select", {
        options: [
          { value: "1", label: "▶️ รูปต้นฉบับหันขวา" },
          { value: "-1", label: "◀️ รูปต้นฉบับหันซ้าย" }
        ]
      }) +
      `<label class="checkbox-row"><input type="checkbox" data-key="autoFlip" ${d.autoFlip !== false ? "checked" : ""} /> 🔄 ฟลิปซ้าย-ขวาอัตโนมัติ (Auto Flip)</label>`;

    let html = field("ID (Key)", "id") + field("ชื่อรายการ", "name");

    if (this.activeCat === "players") {
      html +=
        flipFields() +
        field("สายตัวละคร (Archetype)", "archetype", "select", {
          options: [
            { value: "boy", label: "นักเรียนชาย (boy)" },
            { value: "girl", label: "นักเรียนหญิง (girl)" },
            { value: "queer", label: "สาวสอง (queer)" },
            { value: "tom", label: "ทอมเท่ (tom)" }
          ]
        }) +
        field("Class Tier (1-3)", "classTier", "number") +
        field("Unlock Level", "unlockLevel", "number") +
        field("Promote Level", "promoteLevel", "number") +
        field("Next Class ID", "nextClassId") +
        field("HP", "hp", "number") +
        field("ATK", "atk", "number") +
        field("Speed", "speed", "number") +
        field("Jump Power", "jumpPower", "number") +
        field("Hit Range (ระยะโจมตี)", "attackRange", "range", { min: 40, max: 150, step: 2, defaultVal: 72 }) +
        field("Skill Type", "skillType", "select", { options: ["dash_strike", "shockwave", "whirlwind", "meteor_slam"] }) +
        field("Skill Name", "skillName") +
        skillEffectFields() +
        field("รายชื่อผู้เล่นที่อนุญาต (คั่นด้วย , หรือ * = ทุกคน)", "allowedNames", "text", { full: true }) +
        field("Head Offset X", "headTransform.offsetX", "range", { min: -60, max: 60, step: 1, defaultVal: 0 }) +
        field("Head Offset Y", "headTransform.offsetY", "range", { min: -90, max: 30, step: 1, defaultVal: -34 }) +
        field("Head Scale", "headTransform.scale", "range", { min: 0.4, max: 2.0, step: 0.02, defaultVal: 0.94 }) +
        field("Body Scale", "scale", "range", { min: 0.5, max: 2.0, step: 0.05, defaultVal: 1.0 }) +
        field("Body Image URL (ค่าเริ่มต้น)", "bodyUrl", "text", { full: true }) +
        this.renderSpriteSlotsHtml(d) +
        this.renderAudioSlotsHtml(d, [
          { key: "sounds.attack", label: "👊 เสียงต่อสู้/โจมตี" },
          { key: "sounds.jump", label: "⬆️ เสียงกระโดด" },
          { key: "sounds.skill", label: "⚡ เสียงใช้สกิล" },
          { key: "sounds.hurt", label: "💥 เสียงโดนตี" }
        ]);
    } else if (this.activeCat === "monsters") {
      html +=
        flipFields() +
        field("Tier", "tier", "select", { options: ["normal", "miniboss", "boss"] }) +
        field("Stage", "stage", "number") +
        field("HP", "hp", "number") +
        field("ATK", "atk", "number") +
        field("Speed", "speed", "number") +
        field("EXP Reward", "expReward", "number") +
        spawnFields() +
        skillEffectFields() +
        field("คูลดาวน์สกิลบอส/มอน (ms)", "skillCooldownMs", "range", { min: 2000, max: 12000, step: 500, defaultVal: 5000 }) +
        field("Head Offset X", "headTransform.offsetX", "range", { min: -60, max: 60, step: 1, defaultVal: 0 }) +
        field("Head Offset Y", "headTransform.offsetY", "range", { min: -90, max: 30, step: 1, defaultVal: -34 }) +
        field("Head Scale", "headTransform.scale", "range", { min: 0.4, max: 2.0, step: 0.02, defaultVal: 0.94 }) +
        field("Monster Scale", "scale", "range", { min: 0.5, max: 2.2, step: 0.05, defaultVal: 1.0 }) +
        `<div class="full-col sprite-slot-row" style="align-items:end;">
          <label style="flex:1;">หัวมอนสเตอร์ (Head URL / คลิป)<input type="text" data-key="headUrl" value="${String(d.headUrl || "").replace(/"/g, "&quot;")}" /></label>
          <label class="btn btn-outline btn-sm" style="margin-bottom:2px;">📁 อัปโหลดหัว<input type="file" accept="image/*,video/*" id="f-upload-monster-head" hidden /></label>
        </div>` +
        field("Body URL (ค่าเริ่มต้น)", "bodyUrl", "text", { full: true }) +
        this.renderSpriteSlotsHtml(d) +
        this.renderAudioSlotsHtml(d, [
          { key: "sounds.attack", label: "👾 เสียงมอนสเตอร์โจมตี" },
          { key: "sounds.skill", label: "⚡ เสียงปล่อยสกิลมอน/บอส" },
          { key: "sounds.hurt", label: "💢 เสียงมอนสเตอร์โดนตี" },
          { key: "sounds.die", label: "💀 เสียงมอนสเตอร์ตาย" }
        ]);
    } else if (this.activeCat === "items") {
      html +=
        field("Type", "type", "select", { options: ["heal", "atk_boost", "shield", "sp", "speed_boost"] }) +
        field("Value", "value", "number") +
        field("Duration (ms)", "durationMs", "number") +
        field("Icon Emoji", "icon") +
        field("Color", "color", "color") +
        spawnFields() +
        field("Offset X", "offsetX", "range", { min: -80, max: 80, step: 2, defaultVal: 0 }) +
        field("Offset Y", "offsetY", "range", { min: -80, max: 80, step: 2, defaultVal: 0 }) +
        field("Scale", "scale", "range", { min: 0.4, max: 2.5, step: 0.05, defaultVal: 1.0 }) +
        field("Sprite URL (ปกติ)", "spriteUrl", "text", { full: true }) +
        `<div class="full-col sprite-slot-row" style="align-items:end;">
          <label style="flex:1;">รูป/คลิปตอนเสียหายหรือแตก (Broken Sprite)<input type="text" data-key="brokenSpriteUrl" value="${String(d.brokenSpriteUrl || "").replace(/"/g, "&quot;")}" /></label>
          <label class="btn btn-outline btn-sm" style="margin-bottom:2px;">📁 อัปโหลดตอนแตก<input type="file" accept="image/*,video/*" id="f-upload-prop-broken" hidden /></label>
        </div>` +
        this.renderAudioSlotsHtml(d, [
          { key: "sounds.drop", label: "🎁 เสียงตอนไอเทมดรอป" },
          { key: "sounds.pickup", label: "✨ เสียงตอนเก็บไอเทม" }
        ]);
    } else if (this.activeCat === "props") {
      html +=
        field("ทำลายได้ (Destructible)", "destructible", "checkbox") +
        field("กระโดดข้ามได้ (Jumpable)", "jumpable", "checkbox") +
        field("หยิบโยนได้ (Throwable)", "throwable", "checkbox") +
        field("HP", "hp", "number") +
        field("Throw Damage", "throwDamage", "number") +
        field("Width", "width", "number") +
        field("Height", "height", "number") +
        field("Icon Emoji", "icon") +
        field("Color", "color", "color") +
        spawnFields() +
        field("Offset X", "offsetX", "range", { min: -80, max: 80, step: 2, defaultVal: 0 }) +
        field("Offset Y", "offsetY", "range", { min: -80, max: 80, step: 2, defaultVal: 0 }) +
        field("Scale", "scale", "range", { min: 0.4, max: 2.5, step: 0.05, defaultVal: 1.0 }) +
        field("Sprite URL (ปกติ)", "spriteUrl", "text", { full: true }) +
        `<div class="full-col sprite-slot-row" style="align-items:end;">
          <label style="flex:1;">รูป/คลิปตอนเสียหายหรือแตก (Broken Sprite)<input type="text" data-key="brokenSpriteUrl" value="${String(d.brokenSpriteUrl || "").replace(/"/g, "&quot;")}" /></label>
          <label class="btn btn-outline btn-sm" style="margin-bottom:2px;">📁 อัปโหลดตอนแตก<input type="file" accept="image/*,video/*" id="f-upload-prop-broken" hidden /></label>
        </div>` +
        this.renderAudioSlotsHtml(d, [
          { key: "sounds.grab", label: "🪑 เสียงหยิบสิ่งของ" },
          { key: "sounds.hit", label: "💥 เสียงปา/กระแทกแตก" }
        ]);
    } else if (this.activeCat === "backgrounds") {
      html +=
        field("Stage", "stage", "number") +
        field("Wave Count", "waveCount", "number") +
        field("Miniboss ID", "minibossId") +
        field("Boss ID", "bossId") +
        field("สภาวะอากาศ / ฤดูกาล", "weatherType", "select", {
          options: [
            { value: "none", label: "☀️ ปกติ" },
            { value: "snow", label: "❄️ หิมะตก (เดินช้าลง)" },
            { value: "rain", label: "🌧️ ฝนตก (ลื่น/ช้าลง)" },
            { value: "wind", label: "💨 ลมแรง (พัดถอย)" },
            { value: "meteor", label: "☄️ อุกกาบาตตก" },
            { value: "lightning", label: "⚡ ฟ้าผ่า (Lightning)" },
            { value: "random", label: "🎲 สุ่มฤดูกาล" }
          ]
        }) +
        field("แรงลมพัดถอย (Wind Force)", "weatherWindForce", "range", { min: -180, max: 180, step: 5, defaultVal: 0 }) +
        field("ดาเมจสภาวะ (เช่น อุกกาบาต)", "weatherDamage", "range", { min: 0, max: 120, step: 5, defaultVal: 30 }) +
        field("เดินช้าลง (%)", "weatherSlowPct", "range", { min: 0, max: 60, step: 2, defaultVal: 0 }) +
        field("เปิดโหมดจอมมารในด่านนี้", "demonEnabled", "checkbox") +
        field("โอกาสสุ่มจอมมารลง (%)", "demonChance", "range", { min: 0, max: 100, step: 5, defaultVal: 50 }) +
        field("Sky Top", "skyTop", "color") +
        field("Sky Bottom", "skyBottom", "color") +
        field("Floor Color", "floorColor", "color") +
        field("Offset X", "offsetX", "range", { min: -120, max: 120, step: 2, defaultVal: 0 }) +
        field("Offset Y", "offsetY", "range", { min: -120, max: 120, step: 2, defaultVal: 0 }) +
        field("Scale", "scale", "range", { min: 0.5, max: 2.0, step: 0.05, defaultVal: 1.0 }) +
        field("Background Image/Video URL", "bgUrl", "text", { full: true }) +
        this.renderAudioSlotsHtml(d, [
          { key: "sounds.bgm", label: "🎵 เสียงดนตรีประจำด่าน (BGM)" },
          { key: "sounds.ambient", label: "🌬️ เสียงพื้นหลัง/สภาพอากาศ" }
        ]);
    } else if (this.activeCat === "demons") {
      html +=
        field("เปิดใช้งาน", "enabled", "checkbox") +
        field("รูปแบบการสุ่ม", "spawnMode", "select", {
          options: [
            { value: "random", label: "🎲 สุ่มปล่อยแกล้ง (Random)" },
            { value: "fixed", label: "📌 ปล่อยแน่นอน (Fixed)" }
          ]
        }) +
        field("ประเภทการแกล้ง", "effectType", "select", {
          options: [
            { value: "fire", label: "🔥 ปล่อยไฟ (Fire)" },
            { value: "bomb", label: "💣 ปล่อยระเบิด (Bomb)" },
            { value: "water", label: "🌊 ปล่อยน้ำผลัก (Water)" },
            { value: "ice_crystal", label: "🧊 น้ำแข็งแท่งผลึก (Ice)" },
            { value: "debuff_hp", label: "💔 ลดค่า HP" },
            { value: "debuff_atk", label: "⬇️ ลดค่า Attack" }
          ]
        }) +
        field("ความแรง (Power)", "power", "range", { min: 5, max: 150, step: 5, defaultVal: 35 }) +
        field("ระยะเวลาผล (ms)", "durationMs", "range", { min: 500, max: 10000, step: 250, defaultVal: 2500 }) +
        field("ความถี่การปล่อย (ms)", "intervalMs", "range", { min: 1500, max: 15000, step: 500, defaultVal: 4500 }) +
        field("Offset X", "offsetX", "range", { min: -80, max: 80, step: 2, defaultVal: 0 }) +
        field("Offset Y", "offsetY", "range", { min: -80, max: 80, step: 2, defaultVal: 0 }) +
        field("Scale", "scale", "range", { min: 0.4, max: 2.5, step: 0.05, defaultVal: 1.0 }) +
        field("Sprite / Video URL", "spriteUrl", "text", { full: true }) +
        this.renderAudioSlotsHtml(d, [
          { key: "sounds.spawn", label: "😈 เสียงจอมมารปล่อยกับดัก" },
          { key: "sounds.trigger", label: "💥 เสียงกับดักระเบิด/ทำงาน" }
        ]);
    } else if (this.activeCat === "users") {
      if (!this.selectedId) {
        form.innerHTML = `<div class="full-col muted" style="padding:12px;">ยังไม่มีข้อมูลผู้เล่นที่เคยเล่นให้จัดการ</div>`;
        return;
      }
      const updatedText = d.updatedAt ? new Date(d.updatedAt).toLocaleString("th-TH") : "-";
      form.innerHTML = `
        <div class="full-col" style="display:grid;gap:8px;background:#1e293b;padding:12px;border-radius:10px;border:1px solid var(--border);">
          <div><strong>ชื่อผู้เล่น:</strong> ${String(d.name || "-")}</div>
          <div><strong>ID:</strong> ${String(d.id || "-")}</div>
          <div><strong>เลเวล / ด่าน:</strong> LV.${Number(d.level || 1)} • Stage ${Number(d.stage || 1)}</div>
          <div><strong>คะแนนสูงสุด:</strong> ${Number(d.score || 0).toLocaleString()}</div>
          <div><strong>คลาสที่ใช้:</strong> ${String(d.className || "-")}</div>
          <div><strong>เล่นล่าสุด:</strong> ${updatedText}</div>
        </div>
        <div class="full-col" style="display:flex;gap:8px;flex-wrap:wrap;margin-top:6px;">
          <button type="button" id="btn-delete-single-user" class="btn btn-danger btn-sm">🗑️ ลบผู้เล่นนี้</button>
          <button type="button" id="btn-clear-all-users" class="btn btn-outline btn-sm">🧹 ลบผู้เล่นทั้งหมด</button>
        </div>
      `;
      document.getElementById("btn-delete-single-user")?.addEventListener("click", () => this.deleteCurrent());
      document.getElementById("btn-clear-all-users")?.addEventListener("click", async () => {
        this.catalog.users = {};
        await dbDelete("game_data/leaderboard");
        this.selectFirstInCategory();
        this.toast("ลบรายชื่อผู้เล่นทั้งหมดเรียบร้อย!");
      });
      return;
    } else if (this.activeCat === "effects") {
      html +=
        flipFields() +
        field("Type", "type", "select", { options: ["hit", "skill", "break", "levelup"] }) +
        field("ลำดับชั้นการแสดงผล (Layer)", "layer", "select", {
          options: [
            { value: "front", label: "⬆️ หน้าตัวละคร / สิ่งของ (Front)" },
            { value: "back", label: "⬇️ หลังตัวละคร / สิ่งของ (Back)" }
          ]
        }) +
        field("รูปแบบแอนิเมชัน (motionType)", "motionType", "select", {
          options: EFFECT_MOTION_TYPES.map((m) => ({ value: m.id, label: m.label }))
        }) +
        field("เป้าหมายที่ได้รับผล (targetScope)", "targetScope", "select", {
          options: EFFECT_TARGET_SCOPES.map((t) => ({ value: t.id, label: t.label }))
        }) +
        field("ประเภทผลกระทบ (effectAction)", "effectAction", "select", {
          options: EFFECT_ACTIONS.map((a) => ({ value: a.id, label: a.label }))
        }) +
        field("ความแรงผลกระทบ (effectValue)", "effectValue", "number") +
        field("ระยะเวลาติดสถานะ (statusDuration ms)", "statusDuration", "number") +
        field("ระยะเวลาแอนิเมชัน (duration ms)", "duration", "number") +
        field("ความเข้มแอนิเมชัน (intensity)", "intensity", "range", { min: 0.2, max: 3.0, step: 0.1, defaultVal: 1.0 }) +
        field("เล่นวนซ้ำ (loop)", "loop", "checkbox") +
        field("Color", "color", "color") +
        field("Offset X", "offsetX", "range", { min: -80, max: 80, step: 2, defaultVal: 0 }) +
        field("Offset Y", "offsetY", "range", { min: -80, max: 80, step: 2, defaultVal: 0 }) +
        field("Scale", "scale", "range", { min: 0.4, max: 2.5, step: 0.05, defaultVal: 1.0 }) +
        field("Sprite / GIF / Video URL", "spriteUrl", "text", { full: true }) +
        this.renderAudioSlotsHtml(d, [
          { key: "sounds.play", label: "🔊 เสียงเอฟเฟกต์" }
        ]);
    }

    form.innerHTML = html;

    form.querySelectorAll("[data-key]").forEach((input) => {
      input.addEventListener("input", () => this.syncFieldToDraft(input));
      input.addEventListener("change", () => this.syncFieldToDraft(input));
    });

    document.getElementById("f-upload-monster-head")?.addEventListener("change", async (e) => {
      const file = e.target.files?.[0];
      if (!file || !this.draft) return;
      const url = await uploadAssetFile(file, "monsters/heads");
      this.draft.headUrl = url;
      await preloadImage(url);
      this.renderForm();
      this.renderPreview();
      this.toast("อัปโหลดหัวมอนสเตอร์เรียบร้อย!");
    });

    document.getElementById("f-upload-prop-broken")?.addEventListener("change", async (e) => {
      const file = e.target.files?.[0];
      if (!file || !this.draft) return;
      const url = await uploadAssetFile(file, "props/broken");
      this.draft.brokenSpriteUrl = url;
      await preloadImage(url);
      this.renderForm();
      this.renderPreview();
      this.toast("อัปโหลดรูปสิ่งของตอนเสียหาย/แตกเรียบร้อย!");
    });

    form.querySelectorAll("[data-sprite-upload]").forEach((fileInput) => {
      fileInput.addEventListener("change", async (e) => {
        const file = e.target.files?.[0];
        const stateKey = fileInput.dataset.spriteUpload;
        if (!file || !this.draft || !stateKey) return;
        const url = await uploadAssetFile(file, `${this.activeCat}/${stateKey}`);
        this.draft.sprites = this.draft.sprites || {};
        this.draft.sprites[stateKey] = url;
        if (stateKey === "idle") this.draft.bodyUrl = url;
        await preloadImage(url);
        this.previewState = stateKey;
        document.querySelectorAll("[data-pstate]").forEach((b) => b.classList.toggle("active", b.dataset.pstate === stateKey));
        this.renderForm();
        this.toast(`อัปโหลดรูปท่า "${stateKey}" เรียบร้อย!`);
      });
    });

    form.querySelectorAll("[data-audio-upload]").forEach((fileInput) => {
      fileInput.addEventListener("change", async (e) => {
        const file = e.target.files?.[0];
        const audioKey = fileInput.dataset.audioUpload;
        if (!file || !this.draft || !audioKey) return;
        const url = await uploadAssetFile(file, `audio/${this.activeCat}`);
        const [parent, child] = audioKey.split(".");
        this.draft[parent] = this.draft[parent] || {};
        this.draft[parent][child] = url;
        this.renderForm();
        this.toast("อัปโหลดไฟล์เสียงเรียบร้อย!");
      });
    });

    form.querySelectorAll("[data-audio-test]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const audioKey = btn.dataset.audioTest;
        const [parent, child] = audioKey.split(".");
        const url = this.draft?.[parent]?.[child];
        if (!url) {
          this.toast("ยังไม่มีไฟล์เสียงในช่องนี้");
          return;
        }
        try {
          const audio = new Audio(url);
          audio.volume = 0.7;
          audio.play().catch(() => this.toast("ไม่สามารถเล่นเสียงได้"));
        } catch {
          this.toast("ไม่สามารถเล่นเสียงได้");
        }
      });
    });
  }

  renderAudioSlotsHtml(d, slots) {
    const html = slots
      .map((s) => {
        const [parent, child] = s.key.split(".");
        const val = d?.[parent]?.[child] || "";
        return `
        <div class="sprite-slot">
          <span>${s.label}</span>
          <div class="sprite-slot-row">
            <input type="text" data-key="${s.key}" value="${String(val).replace(/"/g, "&quot;")}" placeholder="URL เสียง (.mp3/.wav) หรืออัปโหลด" />
            <label class="btn btn-outline btn-sm" style="padding:4px 8px;" title="อัปโหลดเสียง">
              🎵
              <input type="file" accept="audio/*" data-audio-upload="${s.key}" hidden />
            </label>
            <button type="button" class="btn btn-outline btn-sm" style="padding:4px 8px;" data-audio-test="${s.key}" title="ทดสอบเสียง">🔊</button>
          </div>
        </div>`;
      })
      .join("");

    return `
      <div class="sprite-grid">
        <div class="sprite-grid-title">🔊 ตั้งค่าเสียงประกอบ (Audio / BGM / SFX)</div>
        ${html}
      </div>
    `;
  }

  renderSpriteSlotsHtml(d) {
    const sprites = d.sprites || {};
    const slots = ACTION_STATES.map((st) => {
      const val = sprites[st.key] || (st.key === "idle" ? d.bodyUrl || "" : "");
      return `
        <div class="sprite-slot">
          <span>${st.label}</span>
            <div class="sprite-slot-row">
            <input type="text" data-key="sprites.${st.key}" value="${String(val).replace(/"/g, "&quot;")}" placeholder="URL หรืออัปโหลด" />
            <label class="btn btn-outline btn-sm" style="padding:4px 8px;">
              📁
              <input type="file" accept="image/*,video/*" data-sprite-upload="${st.key}" hidden />
            </label>
          </div>
        </div>
      `;
    }).join("");

    return `
      <div class="sprite-grid">
        <div class="sprite-grid-title">🎬 รูปท่าทางตัวละคร 6 สถานะ (ยืน / เดิน / วิ่ง / กระโดด / โจมตี / รับดาเมจ)</div>
        ${slots}
      </div>
    `;
  }

  syncFieldToDraft(input) {
    const key = input.dataset.key;
    let val =
      input.type === "checkbox"
        ? input.checked
        : input.type === "number" || input.type === "range"
        ? Number(input.value)
        : input.value;
    if (input.type === "range") {
      const badge = document.querySelector(`[data-range-val="${key}"]`);
      if (badge) badge.textContent = String(val);
    }
    if (key === "defaultFacing") {
      val = Number(val) || 1;
    }
    if (key === "allowedNames" && typeof val === "string") {
      val = val
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
    }
    if (key.includes(".")) {
      const [parent, child] = key.split(".");
      this.draft[parent] = this.draft[parent] || {};
      this.draft[parent][child] = val;
      if (parent === "sprites" && child === "idle") {
        this.draft.bodyUrl = val;
      }
    } else {
      this.draft[key] = val;
      if (key === "bodyUrl") {
        this.draft.sprites = this.draft.sprites || {};
        this.draft.sprites.idle = val;
      }
      if (key === "duration") {
        this.draft.durationMs = Number(val) || 300;
      }
    }
    this.renderPreview();
  }

  renderPreview() {
    const canvas = document.getElementById("dash-preview-canvas");
    if (!canvas || !this.draft) return;
    const ctx = canvas.getContext("2d");
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    const d = this.draft;
    const timeSec = performance.now() / 1000;
    const stateBar = document.getElementById("preview-state-bar");
    const flipBar = document.getElementById("preview-flip-bar");
    const isChar = this.activeCat === "players" || this.activeCat === "monsters";
    if (stateBar) stateBar.classList.toggle("hidden", !isChar);
    if (flipBar) flipBar.classList.toggle("hidden", !isChar && this.activeCat !== "effects");

    if (isChar) {
      const st = this.previewState || "idle";
      const zJump = st === "jump" ? Math.abs(Math.sin(timeSec * 4.5)) * 36 : 0;
      const autoFlip = d.autoFlip !== false;
      const defFacing = Number(d.defaultFacing || 1);
      const drawFacing = autoFlip ? this.previewFacing * defFacing : 1;
      drawLayeredChibi(ctx, {
        x: canvas.width / 2,
        y: canvas.height - 26,
        z: zJump,
        facing: drawFacing,
        bodyUrl: d.bodyUrl || "",
        sprites: d.sprites || null,
        actionState: st,
        isMoving: st === "walk" || st === "run",
        attackAnimTimer: st === "attack" ? 0.2 : 0,
        skillAnimTimer: st === "skill" ? 0.2 : 0,
        hurtTimer: st === "hurt" ? 0.2 : 0,
        headUrl: d.headUrl || "",
        headTransform: d.headTransform,
        scale: (d.scale || 1) * 1.25,
        time: timeSec
      });
    } else if (this.activeCat === "backgrounds") {
      const ox = d.offsetX || 0;
      const oy = d.offsetY || 0;
      const sc = d.scale || 1;
      ctx.save();
      ctx.translate(canvas.width / 2 + ox, canvas.height / 2 + oy);
      ctx.scale(sc, sc);
      ctx.translate(-canvas.width / 2, -canvas.height / 2);
      const img = d.bgUrl ? getCachedImage(d.bgUrl) : null;
      if (img) {
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      } else {
        const g = ctx.createLinearGradient(0, 0, 0, canvas.height);
        g.addColorStop(0, d.skyTop || "#1e3a8a");
        g.addColorStop(0.6, d.skyBottom || "#60a5fa");
        g.addColorStop(0.61, d.floorColor || "#475569");
        g.addColorStop(1, "#1e293b");
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, canvas.width, canvas.height);
      }
      ctx.restore();
    } else if (this.activeCat === "effects") {
      const durMs = Math.max(120, Number(d.duration ?? d.durationMs ?? 300));
      const p = ((performance.now() % durMs) / durMs);
      const autoFlip = d.autoFlip !== false;
      const defFacing = Number(d.defaultFacing || 1);
      drawAnimatedEffect(
        ctx,
        {
          ...d,
          facing: autoFlip ? this.previewFacing * defFacing : 1,
          x: canvas.width / 2,
          y: canvas.height / 2,
          z: 0,
          radius: 40
        },
        p,
        timeSec
      );
    } else {
      const ox = d.offsetX || 0;
      const oy = d.offsetY || 0;
      const sc = d.scale || 1;
      ctx.save();
      ctx.translate(canvas.width / 2 + ox, canvas.height / 2 + oy);
      ctx.scale(sc, sc);
      const img = d.spriteUrl ? getCachedImage(d.spriteUrl) : null;
      if (img) {
        ctx.drawImage(img, -48, -48, 96, 96);
      } else {
        ctx.fillStyle = d.color || "#38bdf8";
        ctx.beginPath();
        ctx.arc(0, 0, 42, 0, Math.PI * 2);
        ctx.fill();
        ctx.font = "36px sans-serif";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(d.icon || "✨", 0, 0);
      }
      ctx.restore();
    }
  }

  async randomizeAllMonsters() {
    const monsters = this.catalog?.monsters;
    if (!monsters || !Object.keys(monsters).length) {
      this.toast("ไม่พบข้อมูลมอนสเตอร์");
      return;
    }
    const randStep = (min, max, step = 1) => {
      const count = Math.floor((max - min) / step) + 1;
      return min + Math.floor(Math.random() * count) * step;
    };
    const effectIds = ["", ...Object.keys(this.catalog?.effects || {})];
    const pickEffect = () => effectIds[Math.floor(Math.random() * effectIds.length)] || "";

    let updatedCount = 0;
    for (const mob of Object.values(monsters)) {
      const tier = mob.tier || "normal";
      if (tier === "boss") {
        mob.hp = randStep(550, 980, 10);
        mob.atk = randStep(28, 55, 1);
        mob.speed = randStep(110, 170, 5);
        mob.expReward = randStep(180, 350, 10);
        mob.skillDamage = randStep(75, 160, 5);
      } else if (tier === "miniboss") {
        mob.hp = randStep(280, 520, 10);
        mob.atk = randStep(20, 40, 1);
        mob.speed = randStep(115, 175, 5);
        mob.expReward = randStep(80, 150, 5);
        mob.skillDamage = randStep(50, 110, 5);
      } else {
        mob.hp = randStep(90, 220, 5);
        mob.atk = randStep(10, 26, 1);
        mob.speed = randStep(100, 175, 5);
        mob.expReward = randStep(25, 65, 5);
        mob.skillDamage = randStep(25, 75, 5);
      }
      mob.attackEffectId = pickEffect();
      mob.skillEffectId = pickEffect();
      mob.skillProjectile = Math.random() < 0.5;
      mob.skillRange = randStep(90, 320, 10);
      mob.skillCooldownMs = randStep(2500, 8500, 500);
      updatedCount += 1;
    }

    if (this.selectedId && monsters[this.selectedId]) {
      this.draft = structuredClone(monsters[this.selectedId]);
    }
    await dbWrite("game_data/monsters", monsters);
    this.renderList();
    this.renderForm();
    this.renderPreview();
    this.toast(`🎲 สุ่มพลังและความสามารถมอนสเตอร์ทั้งหมด ${updatedCount} ตัวแล้ว!`);
  }

  async saveCurrent() {
    if (!this.draft?.id) {
      this.toast("กรุณาระบุ ID");
      return;
    }
    const id = String(this.draft.id).trim();
    this.draft.id = id;
    this.catalog[this.activeCat][id] = structuredClone(this.draft);
    this.selectedId = id;
    await dbWrite(`${CATEGORY_CONFIG[this.activeCat].path}/${id}`, this.draft);
    this.renderList();
    this.toast(`บันทึก ${this.draft.name || id} สำเร็จ!`);
  }

  async deleteCurrent() {
    if (!this.selectedId) return;
    delete this.catalog[this.activeCat][this.selectedId];
    await dbDelete(`${CATEGORY_CONFIG[this.activeCat].path}/${this.selectedId}`);
    this.selectFirstInCategory();
    this.toast("ลบรายการเรียบร้อย");
  }

  toast(msg) {
    const el = document.getElementById("dash-toast");
    if (!el) return;
    el.textContent = msg;
    el.classList.remove("hidden");
    clearTimeout(this._t);
    this._t = setTimeout(() => el.classList.add("hidden"), 2500);
  }
}

window.addEventListener("DOMContentLoaded", () => {
  new DashboardApp();
});
