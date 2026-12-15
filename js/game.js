/**
 * Chibi Gunbound — Core Tactical Artillery Engine & UI Controller
 * ---------------------------------------------------------------
 * - Full-Bleed Cosmic Tactical HUD (Team Alpha / Turn+Wind+Weather / Team Beta)
 * - Virtual Analog Radar Joystick (Walk + Aim) + Direct Canvas Drag + Keyboard (A/D, W/S, Space, 1-6)
 * - 6-Slot Tactical Arsenal (Cannon, Cluster, Laser, Class Skill, Mega SS, Barrage AoE)
 * - Live Background & Weather Switcher (6 Biomes + 6 Weather Physics Modifiers, changeable anytime!)
 * - Clean Progressive Campaign (auto-advances through 20 Minibosses & 20 Bosses without cluttering Home)
 * - Online Multiplayer (1v1 / 2v2 via Firebase RTDB) + Local 1v1 Hotseat + Leaderboard
 */

import { isFirebaseConfigured } from "./firebase-config.js";
import {
  SKILLS_META,
  MAP_THEMES,
  WEATHER_TYPES,
  getHazardProfile,
  loadGameCatalog,
  loadGameSettings,
  mergeGameSettings,
  loadPlayerProfile,
  savePlayerProfile,
  grantExpToProfile,
  createDefaultHeadDataUrl
} from "./game-data.js";
import {
  TerrainMap,
  WORLD_WIDTH,
  WORLD_HEIGHT,
  GRAVITY,
  WIND_ACCEL_SCALE,
  computeLaunchVelocity,
  simulateTrajectory,
  solveAIShot
} from "./physics.js";
import { GameRenderer, drawLayeredChibi, renderPortraitDisplay } from "./renderer.js";
import { HeadStudioController, loadActiveReactionHeads } from "./head-studio.js";
import {
  MultiplayerManager,
  MAX_ACTIVE_ROOMS,
  fetchLeaderboard,
  submitLeaderboardEntry
} from "./multiplayer.js";

// =========================================================================
// Procedural WebAudio SFX
// =========================================================================
class SoundFX {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this.customSounds = {};
    this.urlAudioCache = new Map();
    this.fartRawBytes = null;
    this.fartAudioBuffer = null;
    this.fartHtmlAudio = new Audio("./miss-fart.mp3");
    this.fartHtmlAudio.preload = "auto";
    this.preloadFartMp3();
  }
  applySettings(settings) {
    this.customSounds = settings?.sounds || {};
    const urls = Object.values(this.customSounds).filter(Boolean);
    urls.forEach((u) => this.preloadCustomUrl(u));
    if (this.customSounds.missUrl && this.customSounds.missUrl !== "./miss-fart.mp3") {
      this.fartHtmlAudio = new Audio(this.customSounds.missUrl);
      this.fartHtmlAudio.preload = "auto";
      this.fartAudioBuffer = null;
      this.fartRawBytes = null;
      this.preloadFartMp3(this.customSounds.missUrl);
    }
  }
  preloadCustomUrl(url) {
    if (!url || this.urlAudioCache.has(url)) return;
    const el = new Audio(url);
    el.preload = "auto";
    this.urlAudioCache.set(url, el);
  }
  playCustomUrl(url, volume = 0.85) {
    if (this.muted || !url) return false;
    try {
      this.preloadCustomUrl(url);
      const cached = this.urlAudioCache.get(url);
      const audio = cached ? cached.cloneNode() : new Audio(url);
      audio.volume = volume;
      audio.play().catch(() => {});
      return true;
    } catch {
      return false;
    }
  }
  async preloadFartMp3(url = "./miss-fart.mp3") {
    try {
      const res = await fetch(url);
      if (res.ok) {
        this.fartRawBytes = await res.arrayBuffer();
      }
    } catch {
      // fallback handled by HTMLAudioElement
    }
  }
  ensure() {
    if (this.muted) return null;
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (AC) this.ctx = new AC();
    }
    if (this.ctx && this.ctx.state === "suspended") {
      this.ctx.resume().catch(() => {});
    }
    // Decode MP3 into WebAudio buffer once AudioContext is unlocked (plays reliably on mobile!)
    if (this.ctx && this.fartRawBytes && !this.fartAudioBuffer && !this._decodingFart) {
      this._decodingFart = true;
      this.ctx
        .decodeAudioData(this.fartRawBytes.slice(0))
        .then((buf) => {
          this.fartAudioBuffer = buf;
        })
        .catch(() => {})
        .finally(() => {
          this._decodingFart = false;
        });
    }
    return this.ctx;
  }
  playShoot(heavy = false, unitCustomUrl = "") {
    if (unitCustomUrl && this.playCustomUrl(unitCustomUrl, 0.85)) return;
    const globalUrl = heavy ? this.customSounds.heavyShootUrl : this.customSounds.shootUrl;
    if (globalUrl && this.playCustomUrl(globalUrl, 0.85)) return;
    const ctx = this.ensure();
    if (!ctx) return;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = heavy ? "sawtooth" : "triangle";
    osc.frequency.setValueAtTime(heavy ? 240 : 380, ctx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(55, ctx.currentTime + (heavy ? 0.32 : 0.18));
    gain.gain.setValueAtTime(0.2, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + (heavy ? 0.34 : 0.2));
    osc.connect(gain).connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + (heavy ? 0.35 : 0.21));
  }
  playExplosion(big = false) {
    if (this.customSounds.explosionUrl && this.playCustomUrl(this.customSounds.explosionUrl, big ? 0.95 : 0.8)) return;
    const ctx = this.ensure();
    if (!ctx) return;
    const dur = big ? 0.45 : 0.28;
    const buf = ctx.createBuffer(1, ctx.sampleRate * dur, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < data.length; i++) {
      data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / data.length, 1.8);
    }
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const filter = ctx.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.value = big ? 360 : 540;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(big ? 0.38 : 0.24, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + dur);
    src.connect(filter).connect(gain).connect(ctx.destination);
    src.start();
  }
  playSkill() {
    if (this.customSounds.skillUrl && this.playCustomUrl(this.customSounds.skillUrl, 0.85)) return;
    const ctx = this.ensure();
    if (!ctx) return;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(420, ctx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(980, ctx.currentTime + 0.22);
    gain.gain.setValueAtTime(0.16, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.24);
    osc.connect(gain).connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.25);
  }
  playPickup() {
    if (this.customSounds.pickupUrl && this.playCustomUrl(this.customSounds.pickupUrl, 0.85)) return;
    const ctx = this.ensure();
    if (!ctx) return;
    const now = ctx.currentTime;
    [523.25, 659.25, 783.99].forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "triangle";
      osc.frequency.setValueAtTime(freq, now + idx * 0.06);
      gain.gain.setValueAtTime(0.18, now + idx * 0.06);
      gain.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.06 + 0.16);
      osc.connect(gain).connect(ctx.destination);
      osc.start(now + idx * 0.06);
      osc.stop(now + idx * 0.06 + 0.17);
    });
  }
  /**
   * เล่นไฟล์เสียงที่ผู้ใช้อัปโหลดมา (miss-fart.mp3) เมื่อยิงพลาดเป้า!
   */
  playFart() {
    if (this.muted) return;
    const ctx = this.ensure();
    if (ctx && this.fartAudioBuffer) {
      const src = ctx.createBufferSource();
      const gain = ctx.createGain();
      src.buffer = this.fartAudioBuffer;
      gain.gain.setValueAtTime(0.95, ctx.currentTime);
      src.connect(gain).connect(ctx.destination);
      src.start(0);
      return;
    }
    if (ctx && this.fartRawBytes) {
      ctx
        .decodeAudioData(this.fartRawBytes.slice(0))
        .then((buf) => {
          this.fartAudioBuffer = buf;
          const src = ctx.createBufferSource();
          const gain = ctx.createGain();
          src.buffer = buf;
          gain.gain.setValueAtTime(0.95, ctx.currentTime);
          src.connect(gain).connect(ctx.destination);
          src.start(0);
        })
        .catch(() => this.playHtmlFartFallback());
      return;
    }
    this.playHtmlFartFallback();
  }
  playHtmlFartFallback() {
    try {
      this.fartHtmlAudio.currentTime = 0;
      this.fartHtmlAudio.volume = 0.95;
      this.fartHtmlAudio.play().catch(() => {});
    } catch {
      // ignore
    }
  }
}

// =========================================================================
// Main Application & Game Engine
// =========================================================================
class ChibiGunboundApp {
  constructor() {
    this.sfx = new SoundFX();
    this.mp = new MultiplayerManager();
    this.catalog = { players: {}, monsters: {} };
    this.gameSettings = mergeGameSettings(null);
    this.profile = loadPlayerProfile();
    this.reactionHeads = loadActiveReactionHeads();

    // Environment, Weather & 3-Minute (180s) Rising Hazard Tide
    this.activeThemeId = MAP_THEMES[Math.floor(Math.random() * MAP_THEMES.length)].id;
    this.activeWeatherId = WEATHER_TYPES[Math.floor(Math.random() * WEATHER_TYPES.length)].id;
    this.battleElapsed = 0;
    this.hazardWarned60 = false;
    this.hazardWarned120 = false;
    this.hazardY = WORLD_HEIGHT - 6;
    this.remoteHazardY = WORLD_HEIGHT - 6;
    this.lastHazardSyncTs = 0;
    this.activeMatchId = null;

    // Runtime state
    this.mode = "lobby"; // 'lobby' | 'single' | 'hotseat' | 'multiplayer'
    this.currentStage = 1;
    this.currentMonster = null;
    this.terrain = new TerrainMap(101, this.getThemeIndex(this.activeThemeId));
    this.canvas = document.getElementById("game-canvas");
    this.renderer = new GameRenderer(this.canvas);

    this.units = [];
    this.turnOrder = [];
    this.turnIndex = 0;
    this.turnNumber = 1;
    this.phase = "idle"; // 'aim' | 'firing' | 'resolving' | 'ended'
    this.wind = 0;
    this.turnTimer = 25;
    this.time = 0;
    this.shakeAmount = 0;

    this.projectiles = [];
    this.particles = [];
    this.floatingTexts = [];
    this.supplyDrops = [];
    this.currentShotHitAny = false;
    this.lastShooterId = null;

    // 6-Slot Weapon Selection (1..6)
    this.selectedWeaponSlot = 1;
    this.isCharging = false;
    this.chargeRatio = 0;
    this.chargeDir = 1;
    this.lastPowerRatio = 0.5;
    this.hasFiredOnce = false;
    this.holdInput = { left: false, right: false, angleUp: false, angleDown: false };
    this.joyVector = { x: 0, y: 0, active: false, pointerId: null };
    this.dragAim = { active: false, pointerId: null };
    this.lastSyncTs = 0;
    this.pendingResolveTimer = 0;

    this.previewCanvas = document.getElementById("lobby-preview-canvas");
    this.previewCtx = this.previewCanvas?.getContext("2d") || null;

    this.headStudio = new HeadStudioController((updatedHeads) => {
      this.reactionHeads = updatedHeads;
      this.renderLobbyProfile();
      this.renderLobbyPreview();
    });

    this.init();
  }

  async init() {
    this.bindLobbyEvents();
    this.bindBattleControls();

    this.catalog = await loadGameCatalog();
    this.gameSettings = await loadGameSettings();
    this.sfx.applySettings(this.gameSettings);
    this.renderer?.setCustomSettings(this.gameSettings);
    if (!this.catalog.players[this.profile.selectedMobileId]) {
      this.profile.selectedMobileId = Object.keys(this.catalog.players)[0];
      savePlayerProfile(this.profile);
    }

    this.renderFirebaseBadge();
    this.renderLobbyProfile();
    this.renderMobileSelector();
    this.renderCampaignBanner();
    this.refreshLeaderboard();

    if (this.mp.available) {
      this.mp.subscribeRoomList((rooms) => this.renderOnlineRooms(rooms));
    }

    this.lastFrameTs = performance.now();
    requestAnimationFrame((ts) => this.loop(ts));
  }

  // =========================================================================
  // Environment & Weather Helpers
  // =========================================================================
  getThemeIndex(themeId) {
    const idx = MAP_THEMES.findIndex((t) => t.id === themeId);
    return idx >= 0 ? idx : 0;
  }

  getActiveTheme() {
    return MAP_THEMES[this.getThemeIndex(this.activeThemeId)];
  }

  getActiveWeather() {
    return WEATHER_TYPES.find((w) => w.id === this.activeWeatherId) || WEATHER_TYPES[0];
  }

  getActiveHazard() {
    const base = getHazardProfile(this.activeThemeId, this.activeWeatherId);
    const env = this.gameSettings?.environment || {};
    const override = env.hazardOverride && env.hazardOverride !== "auto" ? env.hazardOverride : "";
    let merged = { ...base };
    if (override === "water") {
      merged = { ...base, type: "water", name: "น้ำท่วมสูง", icon: "🌊", crestColor: "#38bdf8", bodyTop: "rgba(14,165,233,0.72)", bodyBottom: "rgba(3,105,161,0.94)" };
    } else if (override === "lava") {
      merged = { ...base, type: "lava", name: "ลาวาเดือด", icon: "🌋", crestColor: "#fb923c", bodyTop: "rgba(249,115,22,0.8)", bodyBottom: "rgba(153,27,27,0.95)" };
    } else if (override === "acid") {
      merged = { ...base, type: "acid", name: "บึงกรดพิษ", icon: "☣️", crestColor: "#a3e635", bodyTop: "rgba(132,204,22,0.75)", bodyBottom: "rgba(22,101,52,0.95)" };
    }
    if (env.hazardColor) {
      merged.crestColor = env.hazardColor;
    }
    return merged;
  }

  getEffectiveGravity() {
    return GRAVITY * (this.getActiveWeather().gravityMult || 1.0);
  }

  getEffectiveWindScale() {
    return WIND_ACCEL_SCALE * (this.getActiveWeather().windMult || 1.0);
  }

  /**
   * รีเซ็ตสถานะรันไทม์ทั้งหมดของสนามรบ ป้องกันผลแพ้/ชนะหรือระดับน้ำจากด่านเก่าค้างข้ามแมตช์
   */
  resetBattleRuntimeState() {
    this.phase = "idle";
    this.battleElapsed = 0;
    this.hazardWarned60 = false;
    this.hazardWarned120 = false;
    this.hazardY = WORLD_HEIGHT - 6;
    this.remoteHazardY = WORLD_HEIGHT - 6;
    this.lastHazardSyncTs = 0;
    this.projectiles = [];
    this.particles = [];
    this.floatingTexts = [];
    this.supplyDrops = [];
    this.currentShotHitAny = false;
    this.lastShooterId = null;
    this.isCharging = false;
    this.chargeRatio = 0;
    const modal = document.getElementById("battle-result-modal");
    modal?.classList.add("hidden");
  }

  /**
   * สุ่มฉากพื้นหลังและสภาพภูมิอากาศใหม่ทุกครั้งที่เริ่มแมตช์ พร้อมรีเซ็ตเวลาน้ำขึ้น 3 นาที (180 วินาที)
   */
  rollRandomEnvironment() {
    const randTheme = MAP_THEMES[Math.floor(Math.random() * MAP_THEMES.length)];
    const randWeather = WEATHER_TYPES[Math.floor(Math.random() * WEATHER_TYPES.length)];
    this.activeThemeId = randTheme.id;
    this.activeWeatherId = randWeather.id;
    this.activeMatchId = null;
    this.resetBattleRuntimeState();
  }

  // =========================================================================
  // Clean Lobby Rendering
  // =========================================================================
  renderFirebaseBadge() {
    const el = document.getElementById("firebase-status-badge");
    if (!el) return;
    if (isFirebaseConfigured) {
      el.textContent = "🟢 Firebase Online";
      el.className = "badge badge-online";
    } else {
      el.textContent = "🟡 Local Mode";
      el.className = "badge badge-local";
    }
  }

  getSelectedMobile() {
    return (
      this.catalog.players[this.profile.selectedMobileId] ||
      Object.values(this.catalog.players)[0]
    );
  }

  getNextCampaignMonster() {
    const sorted = Object.values(this.catalog.monsters)
      .filter((m) => Number(m.stage || 0) >= 1)
      .sort((a, b) => Number(a.stage) - Number(b.stage));
    if (sorted.length === 0) return null;
    const nextStageNum = (this.profile.maxStageCleared || 0) + 1;
    return (
      sorted.find((m) => Number(m.stage) === nextStageNum) ||
      sorted[(nextStageNum - 1) % sorted.length]
    );
  }

  renderCampaignBanner() {
    const badgeEl = document.getElementById("campaign-progress-badge");
    const titleEl = document.getElementById("campaign-boss-title");
    const nextMon = this.getNextCampaignMonster();
    if (!nextMon) return;

    const stg = Number(nextMon.stage || 1);
    const tierLabel = nextMon.tier === "boss" ? "👑 BOSS" : "💀 MINIBOSS";
    const skillMeta = SKILLS_META[nextMon.skillType] || SKILLS_META.aoe;

    if (badgeEl) {
      badgeEl.textContent = `CAMPAIGN • ด่านปัจจุบัน #${stg} (เคลียร์แล้ว ${this.profile.maxStageCleared || 0} ด่าน)`;
    }
    if (titleEl) {
      titleEl.textContent = `${tierLabel}: ${nextMon.name} (HP ${nextMon.hp} • สกิล ${skillMeta.icon} ${skillMeta.shortName})`;
    }
  }

  renderLobbyProfile() {
    const nameInput = document.getElementById("pilot-name-input");
    if (nameInput && nameInput.value !== this.profile.name) {
      nameInput.value = this.profile.name;
    }

    const mobile = this.getSelectedMobile();
    const lvEl = document.getElementById("pilot-level-text");
    const expFill = document.getElementById("pilot-exp-fill");
    const expText = document.getElementById("pilot-exp-text");
    const classNameEl = document.getElementById("pilot-class-name");
    const statsEl = document.getElementById("pilot-mobile-stats");
    const promoteBtn = document.getElementById("btn-promote-class");

    if (lvEl) lvEl.textContent = `LV.${this.profile.level}`;
    if (expFill) {
      const pct = Math.min(100, Math.round((this.profile.exp / this.profile.expToNext) * 100));
      expFill.style.width = `${pct}%`;
    }
    if (expText) expText.textContent = `EXP ${this.profile.exp} / ${this.profile.expToNext}`;

    if (mobile) {
      const skillMeta = SKILLS_META[mobile.skillType] || SKILLS_META.shield;
      if (classNameEl) classNameEl.textContent = `${mobile.name} (Tier ${mobile.classTier || 1})`;
      if (statsEl) {
        statsEl.innerHTML = `
          <span>❤️ HP ${mobile.hp}</span>
          <span>💥 ATK ${mobile.attackPower}</span>
          <span>⭕ รัศมี ${mobile.blastRadius}</span>
          <span>⛽ เดิน ${mobile.moveFuel}</span>
          <span>${skillMeta.icon} ${skillMeta.shortName}</span>
        `;
      }

      if (promoteBtn) {
        const nextMobile = mobile.nextClassId ? this.catalog.players[mobile.nextClassId] : null;
        if (nextMobile) {
          promoteBtn.classList.remove("hidden");
          const canPromote = this.profile.level >= (mobile.promoteLevel || 3);
          promoteBtn.disabled = !canPromote;
          promoteBtn.textContent = canPromote
            ? `✨ อัปคลาสเป็น ${nextMobile.name}!`
            : `🔒 อัปคลาสเป็น ${nextMobile.name} (LV.${mobile.promoteLevel})`;
        } else {
          promoteBtn.classList.add("hidden");
        }
      }
    }
  }

  renderLobbyPreview() {
    if (!this.previewCtx) return;
    const ctx = this.previewCtx;
    const w = this.previewCanvas.width;
    const h = this.previewCanvas.height;
    const theme = this.getActiveTheme();

    // จำลองพื้นหลังฉากที่ผู้เล่นเลือกไว้ให้ดูในกรอบพรีวิวเลย!
    const bg = ctx.createLinearGradient(0, 0, 0, h);
    bg.addColorStop(0, theme.skyTop);
    bg.addColorStop(1, theme.skyBottom);
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);

    // เนินดินนีออนในกรอบพรีวิว
    ctx.fillStyle = theme.midColor;
    ctx.fillRect(0, h * 0.78, w, h * 0.22);
    ctx.strokeStyle = theme.rimColor;
    ctx.lineWidth = 3.5;
    ctx.beginPath();
    ctx.moveTo(0, h * 0.78);
    ctx.lineTo(w, h * 0.78);
    ctx.stroke();

    const mobile = this.getSelectedMobile();
    if (!mobile) return;
    drawLayeredChibi(ctx, {
      x: w / 2,
      y: h * 0.78,
      facing: 1,
      aimAngle: 38,
      bodyUrl: mobile.bodyUrl,
      headUrl: this.reactionHeads.urls.idle,
      spriteUrl: mobile.spriteUrl,
      headTransform: mobile.headTransform,
      reaction: "idle",
      drawCannon: true,
      scale: 1.28,
      time: this.time,
      team: 0
    });
  }

  renderMobileSelector() {
    const container = document.getElementById("mobile-selector-list");
    if (!container) return;
    const mobiles = Object.values(this.catalog.players).sort(
      (a, b) => (a.classTier || 1) - (b.classTier || 1)
    );
    container.innerHTML = "";
    mobiles.forEach((m) => {
      const unlocked = this.profile.level >= (m.unlockLevel || 1);
      const selected = this.profile.selectedMobileId === m.id;
      const skillMeta = SKILLS_META[m.skillType] || SKILLS_META.shield;
      const card = document.createElement("button");
      card.type = "button";
      card.className = `mobile-card ${selected ? "selected" : ""} ${unlocked ? "" : "locked"}`;
      card.innerHTML = `
        <img src="${m.bodyUrl || m.spriteUrl}" alt="${m.name}" />
        <div class="mobile-card-info">
          <strong>${m.name}</strong>
          <small>${skillMeta.icon} ${skillMeta.shortName} • HP ${m.hp} • ATK ${m.attackPower}</small>
          ${unlocked ? `<span class="tier-pill">Tier ${m.classTier || 1}</span>` : `<span class="lock-pill">🔒 LV.${m.unlockLevel}</span>`}
        </div>
      `;
      card.addEventListener("click", () => {
        if (!unlocked) {
          this.showToast(`ต้องถึงเลเวล ${m.unlockLevel} ก่อนจึงจะปลดล็อก ${m.name}`);
          return;
        }
        this.profile.selectedMobileId = m.id;
        savePlayerProfile(this.profile);
        this.renderLobbyProfile();
        this.renderMobileSelector();
      });
      container.appendChild(card);
    });
  }

  async refreshLeaderboard() {
    const listEl = document.getElementById("leaderboard-list");
    if (!listEl) return;
    listEl.innerHTML = `<div class="muted-msg">กำลังโหลดทำเนียบผู้เล่นที่เก่งที่สุด...</div>`;
    const rows = await fetchLeaderboard(15);
    if (rows.length === 0) {
      listEl.innerHTML = `<div class="muted-msg">ยังไม่มีสถิติผู้เล่น กด "เริ่มเกมลุยด่านทันที" เพื่อขึ้นครองอันดับ #1 คนแรก!</div>`;
      return;
    }
    const medalFor = (i) => (i === 0 ? "🥇 #1" : i === 1 ? "🥈 #2" : i === 2 ? "🥉 #3" : `#${i + 1}`);
    listEl.innerHTML = rows
      .map(
        (r, idx) => `
      <div class="lb-row ${idx < 3 ? `top-${idx + 1}` : ""}">
        <span class="lb-rank">${medalFor(idx)}</span>
        <img class="lb-avatar" src="${r.headUrl || createDefaultHeadDataUrl()}" alt="" />
        <div class="lb-info">
          <strong>${r.name} ${idx === 0 ? "👑" : ""}</strong>
          <small>LV.${r.level || 1} ${r.className || ""} • เคลียร์ด่าน ${r.maxStage || 0}</small>
        </div>
        <div class="lb-score">
          <strong>${(r.score || 0).toLocaleString()} แต้ม</strong>
          <small>${r.wins || 0} ชนะ</small>
        </div>
      </div>
    `
      )
      .join("");
  }

  renderOnlineRooms(rooms) {
    const countEl = document.getElementById("online-room-count");
    const activeCount = Array.isArray(rooms) ? rooms.length : 0;
    if (countEl) countEl.textContent = `${activeCount}`;

    const createBtn = document.getElementById("btn-create-room");
    if (createBtn) {
      const full = activeCount >= MAX_ACTIVE_ROOMS;
      createBtn.disabled = full;
      createBtn.textContent = full ? `ห้องเต็ม (${MAX_ACTIVE_ROOMS}/${MAX_ACTIVE_ROOMS})` : "สร้างห้องออนไลน์";
    }

    const el = document.getElementById("online-rooms-list");
    if (!el) return;
    if (!rooms || rooms.length === 0) {
      el.innerHTML = `<div class="muted-msg">ยังไม่มีห้องออนไลน์ กด "สร้างห้องออนไลน์" เพื่อเปิดห้องดวลได้เลย! (จำกัดสูงสุด ${MAX_ACTIVE_ROOMS} ห้อง)</div>`;
      return;
    }
    el.innerHTML = "";
    rooms.forEach((r) => {
      const count = Object.keys(r.players || {}).length;
      const row = document.createElement("div");
      row.className = "room-row";
      row.innerHTML = `
        <div>
          <strong>ห้อง ${r.roomId}</strong> (${r.mode})
          <small>• ผู้เล่น ${count}/${r.maxPlayers || 2} • ${r.status === "waiting" ? "รอผู้เล่น" : "กำลังแข่ง"}</small>
        </div>
        <button type="button" class="btn btn-primary btn-sm" ${r.status !== "waiting" || count >= (r.maxPlayers || 2) ? "disabled" : ""}>เข้าร่วม</button>
      `;
      row.querySelector("button")?.addEventListener("click", () => this.handleJoinOnlineRoom(r.roomId));
      el.appendChild(row);
    });
  }

  bindLobbyEvents() {
    document.querySelectorAll("[data-lobby-tab]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const tab = btn.dataset.lobbyTab;
        document.querySelectorAll("[data-lobby-tab]").forEach((b) => b.classList.remove("active"));
        btn.classList.add("active");
        document.querySelectorAll(".lobby-tab-panel").forEach((p) => p.classList.add("hidden"));
        document.getElementById(`panel-${tab}`)?.classList.remove("hidden");
        if (tab === "play") this.refreshLeaderboard();
      });
    });

    document.getElementById("btn-refresh-lb")?.addEventListener("click", () => {
      this.refreshLeaderboard();
    });

    document.getElementById("pilot-name-input")?.addEventListener("change", (e) => {
      this.profile.name = e.target.value.trim() || "Commander";
      savePlayerProfile(this.profile);
    });

    document.getElementById("btn-open-head-studio")?.addEventListener("click", () => {
      this.headStudio.open();
    });

    // Class Advancement
    document.getElementById("btn-promote-class")?.addEventListener("click", () => {
      const mobile = this.getSelectedMobile();
      const nextMobile = mobile?.nextClassId ? this.catalog.players[mobile.nextClassId] : null;
      if (!nextMobile || this.profile.level < (mobile.promoteLevel || 3)) return;

      this.profile.selectedMobileId = nextMobile.id;
      savePlayerProfile(this.profile);
      this.sfx.playSkill();
      this.renderLobbyProfile();
      this.renderMobileSelector();
      this.showToast(`🎉 อัปคลาสเป็น ${nextMobile.name} สำเร็จ! (คงหัวคนจริงไว้เหมือนเดิม)`);
    });

    // Launch Campaign immediately (no stage picker clutter!)
    document.getElementById("btn-start-campaign")?.addEventListener("click", () => {
      const mon = this.getNextCampaignMonster();
      if (mon) this.startSinglePlayerStage(mon);
    });

    // Local 1v1 Hotseat
    document.getElementById("btn-hotseat-1v1")?.addEventListener("click", () => {
      this.startHotseatBattle();
    });

    // Online Multiplayer
    document.getElementById("btn-create-room")?.addEventListener("click", () => this.handleCreateOnlineRoom());
    document.getElementById("btn-join-room")?.addEventListener("click", () => {
      const code = document.getElementById("join-room-code")?.value || "";
      if (code.trim()) this.handleJoinOnlineRoom(code.trim());
    });
    document.getElementById("btn-room-start")?.addEventListener("click", async () => {
      if (!this.activeOnlineRoom) return;
      try {
        this.rollRandomEnvironment();
        await this.mp.startRoomBattle(this.activeOnlineRoom, {
          themeId: this.activeThemeId,
          weatherId: this.activeWeatherId
        });
      } catch (err) {
        this.showToast(err.message);
      }
    });
    document.getElementById("btn-room-leave")?.addEventListener("click", async () => {
      await this.mp.leaveRoom();
      this.activeOnlineRoom = null;
      this.activeMatchId = null;
      document.getElementById("room-waiting-box")?.classList.add("hidden");
    });

    // Top-right Battle Quick Buttons (Fullscreen+Landscape, Sound, Settings/Weather Modal, Exit)
    const toggleLandscapeFullscreen = async () => {
      try {
        if (!document.fullscreenElement) {
          await document.documentElement.requestFullscreen();
          if (screen.orientation && screen.orientation.lock) {
            await screen.orientation.lock("landscape").catch(() => {});
          }
        } else {
          await document.exitFullscreen();
        }
      } catch {
        this.showToast("กรุณาหมุนโทรศัพท์เป็นแนวนอนเพื่อมุมมองที่ดีที่สุด");
      }
    };
    document.getElementById("btn-request-fullscreen")?.addEventListener("click", toggleLandscapeFullscreen);
    document.getElementById("btn-fullscreen-hud")?.addEventListener("click", toggleLandscapeFullscreen);

    document.getElementById("btn-toggle-sound")?.addEventListener("click", (e) => {
      this.sfx.muted = !this.sfx.muted;
      e.currentTarget.textContent = this.sfx.muted ? "🔇" : "🔊";
    });

    // Exit / Result buttons
    document.getElementById("btn-exit-battle")?.addEventListener("click", () => this.returnToLobby());
    document.getElementById("btn-result-lobby")?.addEventListener("click", () => this.returnToLobby());
    document.getElementById("btn-result-next")?.addEventListener("click", () => {
      document.getElementById("battle-result-modal")?.classList.add("hidden");
      if (this.mode === "single") {
        const nextMon = this.getNextCampaignMonster();
        if (nextMon) this.startSinglePlayerStage(nextMon);
        else this.returnToLobby();
      } else if (this.mode === "hotseat") {
        this.startHotseatBattle();
      } else {
        this.returnToLobby();
      }
    });
  }

  buildOnlinePlayerPayload() {
    this.reactionHeads = loadActiveReactionHeads();
    const mobile = this.getSelectedMobile();
    return {
      name: this.profile.name,
      level: this.profile.level,
      mobileId: mobile.id,
      className: mobile.name,
      maxHp: mobile.hp,
      hp: mobile.hp,
      attackPower: mobile.attackPower,
      blastRadius: mobile.blastRadius,
      moveFuel: mobile.moveFuel,
      chargeShotMultiplier: mobile.chargeShotMultiplier || 1.45,
      skillType: mobile.skillType,
      skillCooldown: mobile.skillCooldown || 3,
      skillDuration: mobile.skillDuration || 2,
      skillValue: mobile.skillValue || 45,
      shot2Type: mobile.shot2Type || "pierce",
      bodyUrl: mobile.bodyUrl || "",
      spriteUrl: mobile.spriteUrl || "",
      headTransform: mobile.headTransform || { offsetX: 0, offsetY: -36, scale: 0.92, rotation: 0 },
      headUrl: this.reactionHeads.urls.idle,
      reactionHeads: this.reactionHeads.urls
    };
  }

  async handleCreateOnlineRoom() {
    const mode = document.getElementById("mp-mode-select")?.value || "1v1";
    this.rollRandomEnvironment();
    try {
      const roomId = await this.mp.createRoom(mode, this.buildOnlinePlayerPayload(), {
        themeIndex: this.getThemeIndex(this.activeThemeId),
        themeId: this.activeThemeId,
        weatherId: this.activeWeatherId
      });
      this.enterOnlineWaitingRoom(roomId);
    } catch (err) {
      this.showToast(err.message);
    }
  }

  async handleJoinOnlineRoom(roomId) {
    try {
      const joined = await this.mp.joinRoom(roomId, this.buildOnlinePlayerPayload());
      this.enterOnlineWaitingRoom(joined);
    } catch (err) {
      this.showToast(err.message);
    }
  }

  enterOnlineWaitingRoom(roomId) {
    const box = document.getElementById("room-waiting-box");
    const codeEl = document.getElementById("waiting-room-code");
    if (box) box.classList.remove("hidden");
    if (codeEl) codeEl.textContent = roomId;

    this.mp.subscribeCurrentRoom((room) => {
      if (!room) {
        box?.classList.add("hidden");
        if (this.mode === "multiplayer") {
          this.showToast("ห้องถูกปิดแล้ว");
          this.returnToLobby();
        }
        return;
      }
      this.activeOnlineRoom = room;
      const players = Object.values(room.players || {});
      const listEl = document.getElementById("waiting-room-players");
      if (listEl) {
        listEl.innerHTML = players
          .map(
            (p) => `
          <div class="waiting-player-pill team-${p.team}">
            <img src="${p.headUrl || createDefaultHeadDataUrl()}" alt="" />
            <span>${p.name} (${p.team === 0 ? "ALPHA" : "BETA"}) ${p.id === room.hostId ? "👑" : ""}</span>
          </div>
        `
          )
          .join("");
      }

      const startBtn = document.getElementById("btn-room-start");
      if (startBtn) {
        startBtn.classList.toggle("hidden", room.hostId !== this.mp.playerId);
        startBtn.disabled = players.length < 2;
      }

      if (room.status === "playing") {
        // หากเป็น matchId ใหม่ หรือเพิ่งเข้าฉากสู้ ให้รีเซ็ตด่านใหม่ทั้งหมด 100% ไม่เก็บผลจากด่านเก่า!
        if (this.mode !== "multiplayer" || (room.matchId && room.matchId !== this.activeMatchId)) {
          this.startMultiplayerBattle(room);
        } else {
          this.applyMultiplayerRoomSync(room);
        }
      } else if (
        room.status === "ended" &&
        this.mode === "multiplayer" &&
        this.phase !== "ended" &&
        (!room.matchId || room.matchId === this.activeMatchId) &&
        room.winnerTeam !== null &&
        room.winnerTeam !== undefined
      ) {
        this.applyMultiplayerRoomSync(room);
        const myUnit = this.units.find((u) => u.id === this.mp.playerId);
        const won = Boolean(myUnit && room.winnerTeam === myUnit.team);
        this.finishBattle(won, room.winnerTeam);
      }
    });
  }

  // =========================================================================
  // Battle Setup & Units
  // =========================================================================
  createUnitFromConfig(cfg, overrides = {}) {
    const maxHp = Number(cfg.hp || 900);
    return {
      id: overrides.id || "u_" + Math.random().toString(36).slice(2, 8),
      name: overrides.name || cfg.name || "Unit",
      team: overrides.team ?? 0,
      isAI: Boolean(overrides.isAI),
      isLocalControl: Boolean(overrides.isLocalControl),
      tier: cfg.tier || "player",
      x: overrides.x ?? 250,
      y: overrides.y ?? 100,
      vy: 0,
      facing: overrides.facing ?? 1,
      angle: overrides.angle ?? 45,
      slopeAngle: 0,
      hp: maxHp,
      maxHp,
      attackPower: Number(cfg.attackPower || 200),
      blastRadius: Number(cfg.blastRadius || 46),
      moveFuel: Number(cfg.moveFuel || 100),
      maxFuel: Number(cfg.moveFuel || 100),
      chargeShotMultiplier: Number(cfg.chargeShotMultiplier || 1.45),
      shot2Type: cfg.shot2Type || "pierce",
      skillType: cfg.skillType || "shield",
      skillCooldownMax: Number(cfg.skillCooldown || 3),
      skillCooldownLeft: 0,
      skillDuration: Number(cfg.skillDuration || 2),
      skillValue: Number(cfg.skillValue || 45),
      ssCharge: 0,
      // 6-Slot Arsenal Ammo
      ammo: {
        cluster: 3,
        laser: 3,
        barrage: 1
      },
      bodyUrl: cfg.bodyUrl || "",
      spriteUrl: cfg.spriteUrl || "",
      customShootSoundUrl: cfg.customShootSoundUrl || "",
      customBulletUrl: cfg.customBulletUrl || "",
      headUrl: overrides.headUrl || cfg.headUrl || "",
      reactionHeads: overrides.reactionHeads || null,
      headTransform: cfg.headTransform || { offsetX: 0, offsetY: -36, scale: 0.92, rotation: 0 },
      reaction: "idle",
      hurtTimer: 0,
      hitCount: 0,
      alive: true,
      statuses: {
        stunTurns: 0,
        slowTurns: 0,
        shieldTurns: 0,
        shieldReducePct: 0,
        lifestealActive: false
      }
    };
  }

  async enterFullscreenLandscape() {
    try {
      const el = document.documentElement;
      const req = el.requestFullscreen || el.webkitRequestFullscreen;
      if (req && !document.fullscreenElement && !document.webkitFullscreenElement) {
        await req.call(el);
      }
      if (screen.orientation && screen.orientation.lock) {
        await screen.orientation.lock("landscape").catch(() => {});
      }
    } catch {
      // บาง WebView ไม่รองรับ Fullscreen API แต่หน้าจอจะขยายเต็ม 100dvw/100dvh อัตโนมัติ
    }
  }

  openBattleScreen() {
    this.enterFullscreenLandscape();
    document.getElementById("lobby-screen")?.classList.add("hidden");
    document.getElementById("battle-screen")?.classList.remove("hidden");
    document.getElementById("battle-result-modal")?.classList.add("hidden");
  }

  returnToLobby() {
    if (document.fullscreenElement && document.exitFullscreen) {
      document.exitFullscreen().catch(() => {});
    }
    if (this.mode === "multiplayer") {
      if (this.phase === "ended") {
        this.mp.destroyCurrentRoom();
      } else {
        this.mp.leaveRoom();
      }
      this.activeOnlineRoom = null;
      this.activeMatchId = null;
      document.getElementById("room-waiting-box")?.classList.add("hidden");
    }
    this.mode = "lobby";
    this.resetBattleRuntimeState();
    this.supplyDrops = [];
    this.currentShotHitAny = false;
    this.lastShooterId = null;
    document.getElementById("battle-screen")?.classList.add("hidden");
    document.getElementById("battle-result-modal")?.classList.add("hidden");
    document.getElementById("lobby-screen")?.classList.remove("hidden");
    this.renderLobbyProfile();
    this.renderMobileSelector();
    this.renderCampaignBanner();
    this.refreshLeaderboard();
  }

  startSinglePlayerStage(monster) {
    this.reactionHeads = loadActiveReactionHeads();
    this.mode = "single";
    this.currentStage = Number(monster.stage || 1);
    this.currentMonster = monster;
    this.turnNumber = 1;
    this.rollRandomEnvironment();

    this.terrain = new TerrainMap(
      this.currentStage * 7919 + Math.floor(Math.random() * 500),
      this.getThemeIndex(this.activeThemeId),
      this.gameSettings?.environment
    );

    const mobile = this.getSelectedMobile();
    const playerUnit = this.createUnitFromConfig(mobile, {
      id: "player_1",
      name: this.profile.name,
      team: 0,
      isAI: false,
      isLocalControl: true,
      x: 185,
      angle: 52,
      facing: 1,
      headUrl: this.reactionHeads.urls.idle,
      reactionHeads: this.reactionHeads.urls
    });

    const bossUnit = this.createUnitFromConfig(monster, {
      id: "enemy_boss",
      name: monster.name,
      team: 1,
      isAI: true,
      isLocalControl: false,
      x: 935,
      angle: 52,
      facing: -1,
      headUrl:
        monster.headUrl ||
        createDefaultHeadDataUrl({
          accessory: monster.tier === "boss" ? "crown" : "horns"
        })
    });

    this.units = [playerUnit, bossUnit];
    this.placeUnitsOnSurface();
    this.turnOrder = [playerUnit.id, bossUnit.id];
    this.turnIndex = 0;
    this.projectiles = [];
    this.particles = [];
    this.floatingTexts = [];
    this.supplyDrops = [];
    this.currentShotHitAny = false;
    this.lastShooterId = null;
    this.wind = this.randomWind();

    // รีเซ็ตของดรอปเมื่อเริ่มแมตช์ใหม่
    this.supplyDrops = [];
    this.openBattleScreen();
    this.beginTurn();
  }

  startHotseatBattle() {
    this.reactionHeads = loadActiveReactionHeads();
    this.mode = "hotseat";
    this.currentMonster = null;
    this.turnNumber = 1;
    this.rollRandomEnvironment();
    this.terrain = new TerrainMap(
      Math.floor(Math.random() * 99999),
      this.getThemeIndex(this.activeThemeId),
      this.gameSettings?.environment
    );

    const mobile = this.getSelectedMobile();
    const p1 = this.createUnitFromConfig(mobile, {
      id: "hotseat_p1",
      name: this.profile.name,
      team: 0,
      isLocalControl: true,
      x: 185,
      angle: 52,
      facing: 1,
      headUrl: this.reactionHeads.urls.idle,
      reactionHeads: this.reactionHeads.urls
    });
    const allMobiles = Object.values(this.catalog.players);
    const p2Mobile = allMobiles[Math.floor(Math.random() * Math.min(4, allMobiles.length))] || mobile;
    const p2 = this.createUnitFromConfig(p2Mobile, {
      id: "hotseat_p2",
      name: "CyberBot",
      team: 1,
      isLocalControl: true,
      x: 935,
      angle: 52,
      facing: -1,
      headUrl: createDefaultHeadDataUrl({ hair: "#dc2626", accessory: "horns" })
    });

    this.units = [p1, p2];
    this.placeUnitsOnSurface();
    this.turnOrder = [p1.id, p2.id];
    this.turnIndex = 0;
    this.projectiles = [];
    this.particles = [];
    this.floatingTexts = [];
    this.supplyDrops = [];
    this.currentShotHitAny = false;
    this.lastShooterId = null;
    this.wind = this.randomWind();

    // รีเซ็ตของดรอปเมื่อเริ่มแมตช์ใหม่
    this.supplyDrops = [];
    this.openBattleScreen();
    this.beginTurn();
  }

  startMultiplayerBattle(room) {
    this.reactionHeads = loadActiveReactionHeads();
    this.resetBattleRuntimeState();
    this.mode = "multiplayer";
    this.currentMonster = null;
    this.activeMatchId = room.matchId || "m_live";
    this.mp.lastProcessedShotId = null;
    this.turnNumber = room.turnNumber || 1;
    if (room.themeId) this.activeThemeId = room.themeId;
    if (room.weatherId) this.activeWeatherId = room.weatherId;
    const initHazard = typeof room.hazardY === "number" ? room.hazardY : WORLD_HEIGHT - 6;
    this.hazardY = initHazard;
    this.remoteHazardY = initHazard;

    this.terrain = new TerrainMap(
      room.mapSeed || 101,
      this.getThemeIndex(this.activeThemeId),
      this.gameSettings?.environment
    );
    this.terrain.syncCraters(room.craters || []);

    const players = Object.values(room.players || {});
    this.units = players.map((p) => {
      const mobile = this.catalog.players[p.mobileId] || this.getSelectedMobile();
      return this.createUnitFromConfig(
        {
          ...mobile,
          hp: p.maxHp || mobile.hp,
          attackPower: p.attackPower || mobile.attackPower,
          blastRadius: p.blastRadius || mobile.blastRadius,
          moveFuel: p.moveFuel || mobile.moveFuel,
          skillType: p.skillType || mobile.skillType,
          bodyUrl: p.bodyUrl || mobile.bodyUrl,
          spriteUrl: p.spriteUrl || mobile.spriteUrl,
          headTransform: p.headTransform || mobile.headTransform
        },
        {
          id: p.id,
          name: p.name,
          team: p.team ?? 0,
          isAI: false,
          isLocalControl: p.id === this.mp.playerId,
          x: p.x ?? (p.team === 0 ? 190 : 930),
          facing: p.facing ?? (p.team === 0 ? 1 : -1),
          angle: p.angle ?? 52,
          headUrl: p.headUrl,
          reactionHeads: p.reactionHeads
        }
      );
    });

    this.placeUnitsOnSurface();
    // ซิงก์ตำแหน่ง y บนยอดเนินเริ่มต้นของตัวเองขึ้น Firebase ทันที
    const me = this.units.find((u) => u.id === this.mp.playerId);
    if (me) {
      this.mp.syncMyUnitState({
        x: Math.round(me.x),
        y: Math.round(me.y),
        hp: me.maxHp,
        alive: true,
        hitCount: 0
      });
    }
    this.turnOrder = room.turnOrder || this.units.map((u) => u.id);
    this.turnIndex = room.turnIndex || 0;
    this.wind = room.wind || 0;
    this.projectiles = [];
    this.particles = [];
    this.floatingTexts = [];
    this.supplyDrops = [];
    this.currentShotHitAny = false;
    this.lastShooterId = null;

    // รีเซ็ตของดรอปเมื่อเริ่มแมตช์ใหม่
    this.supplyDrops = [];
    this.openBattleScreen();
    this.beginTurn();
  }

  applyMultiplayerRoomSync(room) {
    if (!room || this.mode !== "multiplayer") return;
    if (room.mapSeed && room.mapSeed !== this.terrain.seed) {
      this.activeThemeId = room.themeId || this.activeThemeId;
      this.terrain = new TerrainMap(
        room.mapSeed,
        this.getThemeIndex(this.activeThemeId),
        this.gameSettings?.environment
      );
    } else if (room.themeId && room.themeId !== this.activeThemeId) {
      this.activeThemeId = room.themeId;
      this.terrain.setThemeById(room.themeId);
    }
    if (room.weatherId && room.weatherId !== this.activeWeatherId) {
      this.activeWeatherId = room.weatherId;
    }
    if (typeof room.hazardY === "number") {
      this.remoteHazardY = room.hazardY;
    }
    this.terrain.syncCraters(room.craters || []);

    const remotePlayers = room.players || {};
    for (const unit of this.units) {
      const rp = remotePlayers[unit.id];
      if (!rp) continue;
      if (unit.id !== this.mp.playerId) {
        if (typeof rp.x === "number") unit.x = rp.x;
        if (typeof rp.y === "number" && rp.y > 40 && rp.y < WORLD_HEIGHT + 25) {
          unit.y = rp.y;
        }
        if (typeof rp.facing === "number") unit.facing = rp.facing;
        if (typeof rp.angle === "number") unit.angle = rp.angle;
        if (rp.reaction) unit.reaction = rp.reaction;
      }
      // ป้องกันค่า hp=0/alive=false ค้างจากเสี้ยววินาทีแรกตอนเริ่มเกมใหม่
      if (this.phase !== "firing" && this.battleElapsed > 0.8) {
        if (typeof rp.hp === "number") unit.hp = rp.hp;
        if (typeof rp.hitCount === "number") unit.hitCount = rp.hitCount;
        if (typeof rp.alive === "boolean") unit.alive = rp.alive;
        if (rp.statuses) unit.statuses = { ...unit.statuses, ...rp.statuses };
      }
    }

    if (
      room.lastShot &&
      room.lastShot.id &&
      room.lastShot.id !== this.mp.lastProcessedShotId &&
      room.lastShot.shooterId !== this.mp.playerId
    ) {
      this.mp.lastProcessedShotId = room.lastShot.id;
      const shooter = this.units.find((u) => u.id === room.lastShot.shooterId);
      if (shooter) {
        shooter.x = room.lastShot.x;
        shooter.y = room.lastShot.y;
        shooter.angle = room.lastShot.angle;
        shooter.facing = room.lastShot.facing;
        this.spawnWeaponProjectiles(
          shooter,
          room.lastShot.power,
          room.lastShot.weaponKey,
          room.lastShot.skillType,
          room.lastShot.wind
        );
      }
    }

    if (typeof room.turnIndex === "number" && room.turnIndex !== this.turnIndex && this.projectiles.length === 0) {
      this.turnIndex = room.turnIndex;
      this.turnNumber++;
      this.wind = room.wind ?? this.wind;
      this.beginTurn();
    }
  }

  placeUnitsOnSurface() {
    for (const u of this.units) {
      u.y = this.terrain.findSurfaceY(u.x, 20);
      u.slopeAngle = this.terrain.getSlopeAngle(u.x, u.y);
      u.vy = 0;
    }
  }

  randomWind() {
    const stormBoost = this.activeWeatherId === "storm" ? 4 : 0;
    const range = 9 + stormBoost;
    return Math.floor(Math.random() * (range * 2 + 1)) - range;
  }

  getActiveUnit() {
    const id = this.turnOrder[this.turnIndex % this.turnOrder.length];
    return this.units.find((u) => u.id === id) || null;
  }

  // =========================================================================
  // Turn Flow & 6-Slot Arsenal Logic
  // =========================================================================
  beginTurn() {
    if (this.checkVictoryCondition()) return;

    let guard = 0;
    while (guard < this.turnOrder.length) {
      const u = this.getActiveUnit();
      if (u && u.alive) break;
      this.turnIndex = (this.turnIndex + 1) % this.turnOrder.length;
      guard++;
    }

    const active = this.getActiveUnit();
    if (!active) return;

    // เช็กว่าตัวละครยืนแช่ขอบน้ำท่วม / ลาวาอยู่หรือไม่ (โดนดาเมจเผา/จม 18% ต่อเทิร์น บีบให้ต้องปีนหนี!)
    if (active.y >= this.hazardY - 3) {
      const hz = this.getActiveHazard();
      const burnDmg = Math.max(45, Math.round(active.maxHp * 0.18));
      active.hp = Math.max(0, active.hp - burnDmg);
      active.hitCount = (active.hitCount || 0) + 1;
      active.hurtTimer = 2.2;
      active.reaction = "hurt";
      this.addFloatingText(active.x, active.y - 68, `${hz.icon} -${burnDmg}`, hz.crestColor, 20);
      if (active.hp <= 0) {
        active.alive = false;
        this.spawnExplosionVFX(active.x, this.hazardY, 50, hz.crestColor);
        this.addFloatingText(active.x, this.hazardY - 26, hz.koText, hz.crestColor, 24);
        if (this.checkVictoryCondition()) return;
        return this.beginTurn();
      }
    }

    const weatherFuelMult = this.getActiveWeather().fuelMult || 1.0;
    const slowMult = active.statuses.slowTurns > 0 ? 0.45 : 1.0;
    active.moveFuel = Math.round(active.maxFuel * weatherFuelMult * slowMult);

    if (active.skillCooldownLeft > 0) active.skillCooldownLeft--;
    if (active.statuses.shieldTurns > 0) active.statuses.shieldTurns--;

    // ปล่อยของดรอป (Supply Crate ร่มชูชีพ) ลงมาช่วยผู้เล่นทุกๆ 2 เทิร์น!
    if (this.turnNumber >= 2 && this.turnNumber % 2 === 0 && this.supplyDrops.length < 3) {
      this.spawnSupplyDrop();
    }

    this.phase = "aim";
    this.turnTimer = 20;
    this.isCharging = false;
    this.chargeRatio = 0;

    // Auto-fallback to Slot 1 Cannon if previous slot has 0 ammo
    if (!this.isWeaponSlotUsable(active, this.selectedWeaponSlot)) {
      this.selectedWeaponSlot = 1;
    }

    this.updateBattleHUD();

    if (active.statuses.stunTurns > 0) {
      this.addFloatingText(active.x, active.y - 84, "⚡ STUNNED! (ขยับ/ปรับมุมไม่ได้)", "#facc15", 16);
    }

    if (active.isAI && this.mode === "single") {
      setTimeout(() => this.runAITurn(active), 900);
    }
  }

  /**
   * ปล่อยกล่องไอเทมช่วยเหลือติดร่มชูชีพลงมาจากฟ้า (เดินชนหรือยิงใส่กล่องเพื่อเก็บได้ทันที!)
   */
  spawnSupplyDrop() {
    const catalog = [
      { type: "heal", icon: "💚", label: "+320 HP", color: "#4ade80" },
      { type: "atk", icon: "🔥", label: "ATK +50%", color: "#fb923c" },
      { type: "shield", icon: "🛡️", label: "โล่พลังงาน", color: "#38bdf8" },
      { type: "ss", icon: "☢️", label: "MEGA 100%", color: "#f43f5e" },
      { type: "ammo", icon: "🎁", label: "+กระสุนพิเศษ", color: "#facc15" }
    ];
    const pick = catalog[Math.floor(Math.random() * catalog.length)];
    // สุ่มจุดตกทั้งฝั่งซ้าย กลางเนิน หรือฝั่งขวา
    const dropX = Math.round(135 + Math.random() * (WORLD_WIDTH - 270));
    this.supplyDrops.push({
      id: "drop_" + Date.now() + "_" + Math.floor(Math.random() * 999),
      x: dropX,
      y: -25,
      vy: 68,
      landed: false,
      ...pick
    });
    this.showToast(`🪂 กล่องไอเทม (${pick.icon} ${pick.label}) กำลังร่อนร่มชูชีพลงมา! เดินเก็บหรือยิงใส่กล่องได้เลย`);
  }

  collectSupplyCrate(unit, crate) {
    if (!unit || !unit.alive) return;
    this.sfx.playPickup();
    if (crate.type === "heal") {
      const heal = 320;
      unit.hp = Math.min(unit.maxHp, unit.hp + heal);
      unit.hitCount = Math.max(0, (unit.hitCount || 0) - 1);
      this.addFloatingText(unit.x, unit.y - 86, `💚 +${heal} HP!`, "#4ade80", 20);
    } else if (crate.type === "atk") {
      unit.statuses.atkBoost = true;
      this.addFloatingText(unit.x, unit.y - 86, "🔥 พลังยิงนัดหน้า +50%!", "#fb923c", 20);
    } else if (crate.type === "shield") {
      unit.statuses.shieldTurns = 2;
      unit.statuses.shieldReducePct = 50;
      this.addFloatingText(unit.x, unit.y - 86, "🛡️ ได้รับโล่ลดดาเมจ 50%!", "#38bdf8", 20);
    } else if (crate.type === "ss") {
      unit.ssCharge = 100;
      this.addFloatingText(unit.x, unit.y - 86, "☢️ MEGA SS เต็ม 100%!", "#f43f5e", 21);
    } else {
      unit.ammo.cluster += 2;
      unit.ammo.laser += 2;
      unit.ammo.barrage += 1;
      this.addFloatingText(unit.x, unit.y - 86, "🎁 เติมอาวุธพิเศษเต็มพิกัด!", "#fde047", 20);
    }
    this.spawnExplosionVFX(crate.x, crate.y - 12, 28, crate.color);
    this.updateBattleHUD();
  }

  isWeaponSlotUsable(unit, slot) {
    if (!unit) return false;
    if (slot === 1) return true; // Cannon (∞)
    if (slot === 2) return unit.ammo.cluster > 0;
    if (slot === 3) return unit.ammo.laser > 0;
    if (slot === 4) return unit.skillCooldownLeft <= 0;
    if (slot === 5) return unit.ssCharge >= 100;
    if (slot === 6) return unit.ammo.barrage > 0;
    return false;
  }

  selectWeaponSlot(slot) {
    const active = this.getActiveUnit();
    if (!active || !active.isLocalControl || this.phase !== "aim") return;
    if (!this.isWeaponSlotUsable(active, slot)) {
      this.showToast(slot === 5 ? "เกจ Mega (SS) ยังไม่เต็ม 100%" : "กระสุนหมดหรือสกิลกำลังคูลดาวน์");
      return;
    }

    // ถ้า Slot 4 เป็นสกิลกางโล่ (shield) กดแล้วเปิดโล่ทันที!
    if (slot === 4 && active.skillType === "shield") {
      this.activateSelfSkill(active);
      this.selectedWeaponSlot = 1;
      this.updateBattleHUD();
      return;
    }

    this.selectedWeaponSlot = slot;
    this.sfx.playSkill();
    this.updateBattleHUD();
  }

  runAITurn(ai) {
    if (this.phase !== "aim" || this.getActiveUnit()?.id !== ai.id || !ai.alive) return;

    const targets = this.units.filter((u) => u.alive && u.team !== ai.team);
    if (targets.length === 0) return;
    const target = targets[Math.floor(Math.random() * targets.length)];

    if (ai.statuses.stunTurns <= 0 && ai.moveFuel > 15) {
      const stepDir = Math.random() > 0.5 ? 1 : -1;
      for (let i = 0; i < 10; i++) {
        const res = this.terrain.tryMoveHorizontal(ai.x, ai.y, stepDir * 2.5);
        if (res.moved) {
          ai.x = res.x;
          ai.y = res.y;
          ai.moveFuel = Math.max(0, ai.moveFuel - 2.5);
        }
      }
      ai.slopeAngle = this.terrain.getSlopeAngle(ai.x, ai.y);
    }

    let weaponKey = "cannon";
    let useSkillType = null;

    if (ai.ssCharge >= 100) {
      weaponKey = "mega";
      ai.ssCharge = 0;
    } else if (ai.skillCooldownLeft <= 0 && Math.random() < 0.65) {
      if (ai.skillType === "shield") {
        this.activateSelfSkill(ai);
      } else {
        weaponKey = ai.skillType === "aoe" ? "barrage" : "skill_shot";
        useSkillType = ai.skillType;
        ai.skillCooldownLeft = ai.skillCooldownMax;
        if (useSkillType === "lifesteal") ai.statuses.lifestealActive = true;
      }
    } else if (ai.ammo.cluster > 0 && Math.random() < 0.38) {
      weaponKey = "cluster";
      ai.ammo.cluster--;
    } else if (ai.ammo.laser > 0 && target.statuses.shieldTurns > 0) {
      weaponKey = "laser";
      ai.ammo.laser--;
    }

    const inaccuracy = Math.max(0.05, 0.24 - this.currentStage * 0.0045);
    if (ai.statuses.stunTurns <= 0) {
      const sol = solveAIShot({
        shooterX: ai.x,
        shooterY: ai.y,
        targetX: target.x,
        targetY: target.y,
        wind: this.wind,
        terrain: this.terrain,
        gravity: this.getEffectiveGravity(),
        windScale: this.getEffectiveWindScale(),
        inaccuracy
      });
      ai.facing = sol.facing;
      ai.angle = sol.angle;

      ai.reaction = "charging";
      setTimeout(() => {
        if (this.phase !== "aim" || !ai.alive) return;
        ai.reaction = this.getBaseReaction(ai);
        this.executeShot(ai, sol.power, weaponKey, useSkillType);
      }, 620);
    } else {
      this.executeShot(ai, 0.52 + Math.random() * 0.22, weaponKey, useSkillType);
    }
  }

  activateSelfSkill(unit) {
    if (unit.skillType === "shield") {
      unit.statuses.shieldTurns = unit.skillDuration || 2;
      unit.statuses.shieldReducePct = unit.skillValue || 45;
      unit.skillCooldownLeft = unit.skillCooldownMax;
      this.sfx.playSkill();
      this.addFloatingText(unit.x, unit.y - 86, `🛡️ SHIELD ${unit.statuses.shieldReducePct}%!`, "#38bdf8", 18);
      if (this.mode === "multiplayer" && unit.id === this.mp.playerId) {
        this.mp.syncMyUnitState({ statuses: unit.statuses });
      }
      this.updateBattleHUD();
    }
  }

  handleCleanseAction() {
    const active = this.getActiveUnit();
    if (!active || !active.isLocalControl || this.phase !== "aim") return;
    if (active.statuses.stunTurns <= 0 && active.statuses.slowTurns <= 0) return;
    active.statuses.stunTurns = 0;
    active.statuses.slowTurns = 0;
    active.moveFuel = Math.round(active.moveFuel * 0.5);
    this.sfx.playSkill();
    this.addFloatingText(active.x, active.y - 88, "✨ CLEANSE! ล้างสถานะสำเร็จ", "#4ade80", 17);
    this.updateBattleHUD();
  }

  // =========================================================================
  // Firing & Destructible Explosions
  // =========================================================================
  fireSelectedSlot(unit, powerRatio) {
    let weaponKey = "cannon";
    let skillType = null;

    if (this.selectedWeaponSlot === 2 && unit.ammo.cluster > 0) {
      weaponKey = "cluster";
      unit.ammo.cluster--;
    } else if (this.selectedWeaponSlot === 3 && unit.ammo.laser > 0) {
      weaponKey = "laser";
      unit.ammo.laser--;
    } else if (this.selectedWeaponSlot === 4 && unit.skillCooldownLeft <= 0) {
      skillType = unit.skillType;
      weaponKey = skillType === "aoe" ? "barrage" : "skill_shot";
      unit.skillCooldownLeft = unit.skillCooldownMax;
      if (skillType === "lifesteal") unit.statuses.lifestealActive = true;
    } else if (this.selectedWeaponSlot === 5 && unit.ssCharge >= 100) {
      weaponKey = "mega";
      unit.ssCharge = 0;
    } else if (this.selectedWeaponSlot === 6 && unit.ammo.barrage > 0) {
      weaponKey = "barrage";
      skillType = "aoe";
      unit.ammo.barrage--;
    }

    this.selectedWeaponSlot = 1;
    this.executeShot(unit, powerRatio, weaponKey, skillType);
  }

  executeShot(unit, powerRatio, weaponKey = "cannon", skillType = null) {
    if (this.phase !== "aim") return;
    this.phase = "firing";
    this.isCharging = false;
    this.lastPowerRatio = powerRatio;
    if (unit.isLocalControl) {
      this.hasFiredOnce = true;
    }

    if (this.mode === "multiplayer" && unit.id === this.mp.playerId) {
      this.mp.broadcastShot({
        shooterId: unit.id,
        x: Math.round(unit.x),
        y: Math.round(unit.y),
        angle: Math.round(unit.angle),
        facing: unit.facing,
        power: Number(powerRatio.toFixed(3)),
        weaponKey,
        skillType,
        wind: this.wind
      });
    }

    this.spawnWeaponProjectiles(unit, powerRatio, weaponKey, skillType, this.wind);
    this.updateBattleHUD();
  }

  spawnWeaponProjectiles(unit, powerRatio, weaponKey, skillType, wind) {
    this.phase = "firing";
    this.currentShotHitAny = false;
    this.lastShooterId = unit.id;
    const startX = unit.x + unit.facing * 24;
    const startY = unit.y - 28;
    const weatherDmgMult = this.getActiveWeather().damageMult || 1.0;
    const boostMult = unit.statuses?.atkBoost ? 1.5 : 1.0;
    if (unit.statuses) unit.statuses.atkBoost = false;
    const isHeavy = weaponKey === "mega" || weaponKey === "barrage";
    this.sfx.playShoot(isHeavy, unit.customShootSoundUrl);
    const customTrail = this.gameSettings?.vfx?.trailColor || "";

    const makeProj = (angleOffset, powerMult, dmgMult, radiusMult, customColor, extra = {}) => {
      const { vx, vy } = computeLaunchVelocity(
        Math.max(5, Math.min(88, unit.angle + angleOffset)),
        unit.facing,
        Math.min(1, powerRatio * powerMult)
      );
      return {
        shooterId: unit.id,
        x: startX,
        y: startY,
        vx,
        vy,
        wind,
        weaponKey: weaponKey === "mega" ? "ss" : weaponKey,
        shotType: weaponKey === "mega" ? "ss" : "normal",
        skillType,
        damage: unit.attackPower * dmgMult * weatherDmgMult * boostMult,
        blastRadius: unit.blastRadius * radiusMult,
        pierceShield: Boolean(extra.pierceShield),
        customBulletUrl: unit.customBulletUrl || "",
        color: customColor,
        trailColor: customTrail || extra.trailColor || "rgba(250, 204, 21, 0.6)",
        trail: [],
        age: 0,
        isMeteorSpawner: Boolean(extra.isMeteorSpawner)
      };
    };

    if (weaponKey === "barrage" || skillType === "aoe") {
      this.projectiles.push(
        makeProj(0, 1, 0.72, 0.9, "#fb923c", {
          trailColor: "rgba(251, 146, 60, 0.8)",
          isMeteorSpawner: true
        })
      );
    } else if (weaponKey === "mega") {
      this.projectiles.push(
        makeProj(0, 1.02, unit.chargeShotMultiplier * 1.2, 1.5, "#f43f5e", {
          pierceShield: true,
          trailColor: "rgba(244, 63, 94, 0.85)"
        })
      );
    } else if (weaponKey === "cluster") {
      this.projectiles.push(makeProj(-5, 0.96, 0.48, 0.84, "#c084fc", { trailColor: "rgba(192,132,252,0.7)" }));
      this.projectiles.push(makeProj(0, 1.0, 0.54, 0.88, "#e879f9", { trailColor: "rgba(232,121,249,0.7)" }));
      this.projectiles.push(makeProj(5, 1.04, 0.48, 0.84, "#c084fc", { trailColor: "rgba(192,132,252,0.7)" }));
    } else if (weaponKey === "laser") {
      this.projectiles.push(
        makeProj(0, 1.05, unit.chargeShotMultiplier * 0.92, 1.08, "#38bdf8", {
          pierceShield: true,
          trailColor: "rgba(56, 189, 248, 0.85)"
        })
      );
    } else {
      const color =
        skillType === "stun"
          ? "#facc15"
          : skillType === "slow"
          ? "#a855f7"
          : skillType === "lifesteal"
          ? "#f43f5e"
          : "#fde047";
      this.projectiles.push(makeProj(0, 1, 1.0, 1.0, color));
    }
  }

  detonateProjectile(p, ix, iy) {
    const shooter = this.units.find((u) => u.id === p.shooterId);
    const big = p.shotType === "ss" || p.blastRadius >= 56;
    this.sfx.playExplosion(big);
    if (this.gameSettings?.vfx?.screenShake !== false) {
      this.shakeAmount = Math.max(this.shakeAmount, big ? 15 : 8);
    }

    // 1. เจาะหลุมระเบิดขอบนีออน
    this.terrain.carveCrater(ix, iy, p.blastRadius, true);
    if (this.mode === "multiplayer" && p.shooterId === this.mp.playerId) {
      this.mp.syncCraters(this.terrain.craters);
    }

    // 2. เอฟเฟกต์แสงระเบิด
    this.spawnExplosionVFX(ix, iy, p.blastRadius, p.color);

    // 3. สกิลฝนดาวตกปูพรม (Barrage / AoE)
    if (p.isMeteorSpawner) {
      const meteorCount = Math.max(3, Math.min(6, Math.round(shooter?.skillValue || 4)));
      for (let i = 0; i < meteorCount; i++) {
        const offsetX = (i - (meteorCount - 1) / 2) * 58 + (Math.random() - 0.5) * 18;
        this.projectiles.push({
          shooterId: p.shooterId,
          x: Math.max(40, Math.min(WORLD_WIDTH - 40, ix + offsetX)),
          y: -30 - i * 48,
          vx: (Math.random() - 0.5) * 32,
          vy: 290 + Math.random() * 80,
          wind: p.wind * 0.3,
          shotType: "normal",
          skillType: null,
          damage: (shooter?.attackPower || 180) * 0.48,
          blastRadius: (shooter?.blastRadius || 44) * 0.92,
          pierceShield: false,
          color: "#fb923c",
          trailColor: "rgba(251, 146, 60, 0.85)",
          trail: [],
          age: 0,
          isMeteorSpawner: false
        });
      }
      this.addFloatingText(ix, iy - 42, "☄️ METEOR BARRAGE!", "#fb923c", 20);
    }

    // 3.5 ถ้ายิงโดนกล่องไอเทมช่วยเหลือ (Supply Drop) ผู้ยิงได้รับของทันที!
    for (let c = this.supplyDrops.length - 1; c >= 0; c--) {
      const crate = this.supplyDrops[c];
      if (Math.hypot(ix - crate.x, iy - (crate.y - 12)) <= p.blastRadius + 28) {
        this.supplyDrops.splice(c, 1);
        if (shooter) {
          this.currentShotHitAny = true;
          this.collectSupplyCrate(shooter, crate);
        }
      }
    }

    // 4. ดาเมจและสถานะพิเศษ
    const hitRadius = p.blastRadius + 34;
    for (const target of this.units) {
      if (!target.alive) continue;
      const dist = Math.hypot(target.x - ix, target.y - 26 - iy);
      if (dist <= hitRadius) {
        if (!shooter || target.team !== shooter.team) {
          this.currentShotHitAny = true;
        }
        const falloff = Math.max(0.34, 1 - dist / (hitRadius * 1.15));
        let dmg = Math.round(p.damage * falloff);

        if (target.statuses.shieldTurns > 0) {
          if (p.pierceShield) {
            dmg = Math.round(dmg * 0.88);
            this.addFloatingText(target.x, target.y - 92, "⚡ เจาะเกราะ!", "#38bdf8", 16);
          } else {
            const reducePct = Math.min(75, target.statuses.shieldReducePct || 45);
            const reflected = Math.round(dmg * 0.25);
            dmg = Math.round(dmg * (1 - reducePct / 100));
            if (shooter && shooter.id !== target.id && shooter.alive && reflected > 0) {
              shooter.hp = Math.max(1, shooter.hp - reflected);
              shooter.hitCount = (shooter.hitCount || 0) + 1;
              shooter.hurtTimer = 1.8;
              this.addFloatingText(shooter.x, shooter.y - 76, `🛡️ สะท้อน -${reflected}`, "#38bdf8", 16);
            }
          }
        }

        target.hp = Math.max(0, target.hp - dmg);
        target.hitCount = (target.hitCount || 0) + 1;
        target.hurtTimer = 2.5;
        target.reaction = "hurt";
        target.ssCharge = Math.min(100, target.ssCharge + 28);
        this.addFloatingText(target.x, target.y - 64, `-${dmg}`, "#fef08a", big ? 25 : 20);

        if (shooter && target.id !== shooter.id) {
          shooter.ssCharge = Math.min(100, shooter.ssCharge + 34);

          if (p.skillType === "stun") {
            target.statuses.stunTurns = Math.max(1, shooter.skillDuration || 1);
            this.addFloatingText(target.x, target.y - 96, "⚡ STUN!", "#facc15", 18);
          } else if (p.skillType === "slow") {
            target.statuses.slowTurns = Math.max(1, shooter.skillDuration || 2);
            this.addFloatingText(target.x, target.y - 96, "🕸️ SLOW!", "#c084fc", 18);
          } else if (p.skillType === "lifesteal" || shooter.statuses.lifestealActive) {
            const heal = Math.round(dmg * ((shooter.skillValue || 55) / 100));
            shooter.hp = Math.min(shooter.maxHp, shooter.hp + heal);
            this.addFloatingText(shooter.x, shooter.y - 84, `🩸 +${heal} HP`, "#4ade80", 18);
          }

          if (this.mode === "single" && shooter.team === 0) {
            const { profile, leveledUp } = grantExpToProfile(this.profile, Math.round(dmg * 0.08));
            this.profile = profile;
            if (leveledUp) {
              this.addFloatingText(shooter.x, shooter.y - 110, `⬆️ LEVEL UP ${profile.level}!`, "#fde047", 20);
            }
          }
        }

        if (target.hp <= 0) {
          target.alive = false;
          this.spawnExplosionVFX(target.x, target.y - 22, 62, "#fb7185");
          this.addFloatingText(target.x, target.y - 78, "💥 K.O.!", "#fb7185", 26);
        }
      }
    }

    if (shooter) shooter.statuses.lifestealActive = false;

    // หากทีมใดทีมหนึ่งตายหมดแล้ว ให้ตัดจบด่านทันที ไม่ต้องรอกระสุนลูกอื่นตกค้างจนรู้สึกเหมือนค้าง!
    const team0Alive = this.units.some((u) => u.team === 0 && u.alive);
    const team1Alive = this.units.some((u) => u.team === 1 && u.alive);
    if (!team0Alive || !team1Alive) {
      this.projectiles = [];
      this.checkVictoryCondition();
    }
  }

  spawnExplosionVFX(x, y, radius, mainColor = "#fb923c") {
    const vfx = this.gameSettings?.vfx || {};
    const expColor = vfx.explosionColor || mainColor;
    const count = Math.max(6, Math.round(22 * Number(vfx.intensity || 1.0)));

    if (vfx.explosionUrl) {
      this.particles.push({
        type: "image",
        imageUrl: vfx.explosionUrl,
        x,
        y,
        maxRadius: radius * 1.35,
        life: 0.42,
        maxLife: 0.42
      });
    }

    this.particles.push({
      type: "ring",
      x,
      y,
      radius: 8,
      maxRadius: radius * 1.45,
      size: 5,
      color: expColor,
      life: 0.34,
      maxLife: 0.34
    });
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const spd = 60 + Math.random() * 230;
      this.particles.push({
        type: "dot",
        x,
        y,
        vx: Math.cos(a) * spd,
        vy: Math.sin(a) * spd - 60,
        size: 2.5 + Math.random() * 5,
        color: i % 3 === 0 ? "#ffffff" : i % 2 === 0 ? expColor : this.getActiveTheme().rimColor,
        life: 0.4 + Math.random() * 0.4,
        maxLife: 0.8
      });
    }
  }

  addFloatingText(x, y, text, color = "#fde047", size = 20) {
    this.floatingTexts.push({
      x,
      y,
      vy: -40,
      text,
      color,
      size,
      life: 1.3,
      maxLife: 1.3
    });
  }

  getBaseReaction(unit) {
    if (unit.hurtTimer > 0) return "hurt";
    if (unit.hp / unit.maxHp <= 0.3) return "low_hp";
    return "idle";
  }

  // =========================================================================
  // Victory / Defeat & Turn Advance
  // =========================================================================
  checkVictoryCondition() {
    if (this.phase === "ended") return true;
    const team0Alive = this.units.some((u) => u.team === 0 && u.alive);
    const team1Alive = this.units.some((u) => u.team === 1 && u.alive);

    if (!team0Alive || !team1Alive) {
      const winnerTeam = team0Alive ? 0 : 1;
      if (this.mode === "multiplayer") {
        const myUnit = this.units.find((u) => u.id === this.mp.playerId);
        this.finishBattle(Boolean(myUnit && myUnit.team === winnerTeam), winnerTeam);
      } else {
        this.finishBattle(winnerTeam === 0, winnerTeam);
      }
      return true;
    }
    return false;
  }

  finishBattle(playerWon, winnerTeam = 0) {
    if (this.phase === "ended") return;
    this.phase = "ended";
    this.projectiles = [];
    this.isCharging = false;
    const modal = document.getElementById("battle-result-modal");
    const title = document.getElementById("result-title");
    const desc = document.getElementById("result-desc");
    const nextBtn = document.getElementById("btn-result-next");

    let bonusMsg = "";
    if (this.mode === "single") {
      if (playerWon) {
        const expGain = Number(this.currentMonster?.expReward || 120);
        const { profile, leveledUp } = grantExpToProfile(this.profile, expGain);
        profile.wins = (profile.wins || 0) + 1;
        profile.maxStageCleared = Math.max(profile.maxStageCleared || 0, this.currentStage);
        profile.score = (profile.score || 0) + expGain * 5 + this.currentStage * 100;
        savePlayerProfile(profile);
        this.profile = profile;

        const mobile = this.getSelectedMobile();
        const canPromote =
          mobile?.nextClassId &&
          this.catalog.players[mobile.nextClassId] &&
          profile.level >= (mobile.promoteLevel || 3);

        bonusMsg = `เคลียร์ด่าน #${this.currentStage} สำเร็จ! ได้รับ +${expGain} EXP ${
          leveledUp ? `⬆️ เลื่อนเป็น LV.${profile.level}!` : ""
        } ${canPromote ? "✨ พร้อมอัปคลาสยานขั้นสูงแล้ว!" : ""}`;

        submitLeaderboardEntry({
          name: profile.name,
          score: profile.score,
          wins: profile.wins,
          maxStage: profile.maxStageCleared,
          level: profile.level,
          className: mobile?.name,
          headUrl: this.reactionHeads.urls.idle
        }).catch(() => {});
      } else {
        const { profile } = grantExpToProfile(this.profile, 25);
        this.profile = profile;
        bonusMsg = "ได้รับ +25 EXP — ลองปรับมุมยิงหรือเปลี่ยนอาวุธเจาะเกราะแก้มืออีกครั้ง!";
      }
    } else if (this.mode === "hotseat") {
      bonusMsg = winnerTeam === 0 ? "TEAM ALPHA เป็นฝ่ายชนะ!" : "TEAM BETA เป็นฝ่ายชนะ!";
    } else if (this.mode === "multiplayer") {
      // ซิงก์ผลจบแมตช์ขึ้น Firebase ทันทีและสั่งลบห้องอัตโนมัติไม่ให้ห้องค้างสะสม
      if (this.mp.roomId && (this.mp.isHost || this.lastShooterId === this.mp.playerId)) {
        this.mp.commitTurnResult({
          units: this.units,
          craters: this.terrain?.craters || [],
          nextTurnIndex: this.turnIndex,
          nextWind: this.wind,
          hazardY: this.hazardY,
          winnerTeam
        }).catch(() => {});
      }
      if (playerWon) {
        const { profile } = grantExpToProfile(this.profile, 180);
        profile.wins = (profile.wins || 0) + 1;
        profile.score = (profile.score || 0) + 500;
        savePlayerProfile(profile);
        this.profile = profile;
        submitLeaderboardEntry({
          name: profile.name,
          score: profile.score,
          wins: profile.wins,
          maxStage: profile.maxStageCleared,
          level: profile.level,
          className: this.getSelectedMobile()?.name,
          headUrl: this.reactionHeads.urls.idle
        }).catch(() => {});
        bonusMsg = "ชนะศึก Multiplayer! ได้รับ +180 EXP และ +500 คะแนนอันดับ!";
      } else {
        bonusMsg = "พ่ายแพ้ในการดวล Multiplayer ไว้แก้มือรอบหน้า!";
      }
    }

    if (title) {
      title.textContent =
        this.mode === "hotseat"
          ? `🏆 ${winnerTeam === 0 ? "TEAM ALPHA" : "TEAM BETA"} WINS!`
          : playerWon
          ? "🏆 VICTORY!"
          : "💀 DEFEAT";
    }
    if (desc) desc.textContent = bonusMsg;
    if (nextBtn) {
      nextBtn.textContent =
        this.mode === "single"
          ? playerWon
            ? `ลุยด่านถัดไป (#${this.currentStage + 1}) ▶`
            : "แก้มือด่านนี้อีกครั้ง ▶"
          : "เล่นอีกครั้ง";
      nextBtn.classList.toggle("hidden", this.mode === "multiplayer");
    }
    modal?.classList.remove("hidden");
  }

  advanceTurn() {
    const prev = this.getActiveUnit();
    if (prev) {
      if (prev.statuses.stunTurns > 0) prev.statuses.stunTurns--;
      if (prev.statuses.slowTurns > 0) prev.statuses.slowTurns--;
    }

    const nextIndex = (this.turnIndex + 1) % this.turnOrder.length;
    const nextWind = this.randomWind();
    this.turnNumber++;

    if (this.mode === "multiplayer") {
      if (prev && prev.id === this.mp.playerId) {
        const team0Alive = this.units.some((u) => u.team === 0 && u.alive);
        const team1Alive = this.units.some((u) => u.team === 1 && u.alive);
        const winnerTeam = !team0Alive ? 1 : !team1Alive ? 0 : null;
        this.mp.commitTurnResult({
          units: this.units,
          craters: this.terrain.craters,
          nextTurnIndex: nextIndex,
          nextWind,
          hazardY: this.hazardY,
          winnerTeam
        });
      }
      this.turnIndex = nextIndex;
      this.wind = nextWind;
      this.beginTurn();
      return;
    }

    this.turnIndex = nextIndex;
    this.wind = nextWind;
    this.beginTurn();
  }

  // =========================================================================
  // Main Loop & Tactical HUD Update
  // =========================================================================
  loop(now) {
    const dt = Math.min(0.05, (now - this.lastFrameTs) / 1000);
    this.lastFrameTs = now;
    this.time += dt;

    if (this.mode === "lobby") {
      this.renderLobbyPreview();
    } else {
      this.updateBattle(dt);
      this.renderBattle();
    }

    requestAnimationFrame((ts) => this.loop(ts));
  }

  updateBattle(dt) {
    const effGravity = this.getEffectiveGravity();
    const effWindScale = this.getEffectiveWindScale();

    if (this.shakeAmount > 0) {
      this.shakeAmount = Math.max(0, this.shakeAmount - dt * 36);
    }

    // ระบบน้ำ/ลาวา: พัก 25 วินาทีแรกที่ขอบล่างสุด แล้วค่อยๆ เอ่อขึ้นช้าๆ ใช้เวลาเต็ม 3 นาที (180s)
    // และในโหมด Multiplayer จะซิงก์ค่า hazardY เดียวกันจาก Host 100% ทำให้ระดับน้ำทุกเครื่องเท่ากันเป๊ะ!
    const HAZARD_START_Y = WORLD_HEIGHT - 6; // 554 (ขอบล่างสุด)
    const HAZARD_MAX_Y = 324;
    const HAZARD_GRACE_SEC = 25;
    const HAZARD_DURATION_SEC = 180;
    if (this.phase !== "ended") {
      this.battleElapsed += dt;
    }
    const riseElapsed = Math.max(0, this.battleElapsed - HAZARD_GRACE_SEC);
    const floodProgress = Math.min(1, riseElapsed / HAZARD_DURATION_SEC);
    const computedHazardY = HAZARD_START_Y - floodProgress * (HAZARD_START_Y - HAZARD_MAX_Y);

    if (this.mode === "multiplayer") {
      if (this.mp.isHost) {
        this.hazardY = computedHazardY;
        if (this.time - this.lastHazardSyncTs > 0.7) {
          this.lastHazardSyncTs = this.time;
          this.mp.syncHazardLevel(this.hazardY);
        }
      } else {
        this.hazardY += (this.remoteHazardY - this.hazardY) * Math.min(1, dt * 6);
      }
    } else {
      this.hazardY = computedHazardY;
    }
    const hazard = this.getActiveHazard();
    if (!this.hazardWarned60 && this.battleElapsed >= 60) {
      this.hazardWarned60 = true;
      this.showToast(`${hazard.icon} ผ่านไป 1 นาที: ${hazard.name}เริ่มเอ่อขึ้นมาที่ตีนเขาแล้ว!`);
    } else if (!this.hazardWarned120 && this.battleElapsed >= 120) {
      this.hazardWarned120 = true;
      this.showToast(`${hazard.icon} เหลืออีก 1 นาทีก่อน${hazard.name}จะท่วมหุบเขา! รีบเผด็จศึก!`);
    }

    // 1. Gravity settling on destructible terrain + จมน้ำ/ลาวา K.O.
    for (const u of this.units) {
      if (!u.alive) continue;
      if (u.hurtTimer > 0) u.hurtTimer = Math.max(0, u.hurtTimer - dt);
      if (!this.isCharging || this.getActiveUnit()?.id !== u.id) {
        u.reaction = this.getBaseReaction(u);
      }

      if (!this.terrain.isSolid(u.x, u.y + 1)) {
        u.vy += effGravity * dt;
        const nextY = u.y + u.vy * dt;
        let landed = false;
        const steps = Math.max(1, Math.ceil(Math.abs(nextY - u.y) / 2));
        for (let s = 1; s <= steps; s++) {
          const testY = u.y + ((nextY - u.y) * s) / steps;
          if (this.terrain.isSolid(u.x, testY)) {
            u.y = testY;
            u.vy = 0;
            u.slopeAngle = this.terrain.getSlopeAngle(u.x, u.y);
            landed = true;
            break;
          }
        }
        if (!landed) u.y = nextY;
      } else {
        u.vy = 0;
        u.slopeAngle = this.terrain.getSlopeAngle(u.x, u.y);
      }

      // ตรวจว่าตัวละครจมลงไปใต้ระดับน้ำท่วม / ลาวา หรือตกเหวหรือไม่!
      if (u.y >= this.hazardY + 15 || u.y > WORLD_HEIGHT + 30) {
        u.hp = 0;
        u.hitCount = (u.hitCount || 0) + 2;
        u.hurtTimer = 3.0;
        u.alive = false;
        this.sfx.playExplosion(true);
        this.spawnExplosionVFX(u.x, Math.min(WORLD_HEIGHT - 12, this.hazardY), 52, hazard.crestColor);
        this.addFloatingText(
          u.x,
          Math.min(WORLD_HEIGHT - 28, this.hazardY - 22),
          hazard.koText,
          hazard.crestColor,
          23
        );
        this.projectiles = [];
        this.checkVictoryCondition();
      }
    }

    // 1.5 อัปเดตกล่องของดรอปร่มชูชีพ (Supply Drops) และการเดินชนเพื่อเก็บของ
    for (let c = this.supplyDrops.length - 1; c >= 0; c--) {
      const crate = this.supplyDrops[c];
      if (!this.terrain.isSolid(crate.x, crate.y + 1)) {
        crate.landed = false;
        crate.y += (crate.vy || 68) * dt;
        if (this.terrain.isSolid(crate.x, crate.y)) {
          while (this.terrain.isSolid(crate.x, crate.y - 1) && crate.y > 0) {
            crate.y -= 1;
          }
          crate.landed = true;
        }
      } else {
        crate.landed = true;
      }

      // จมน้ำ/ลาวาหายไป
      if (crate.y >= this.hazardY + 12 || crate.y > WORLD_HEIGHT + 20) {
        this.supplyDrops.splice(c, 1);
        continue;
      }

      // ตัวละครเดินเข้าไปเก็บกล่อง
      for (const u of this.units) {
        if (!u.alive) continue;
        if (Math.hypot(u.x - crate.x, (u.y - 18) - (crate.y - 12)) < 40) {
          this.supplyDrops.splice(c, 1);
          this.collectSupplyCrate(u, crate);
          break;
        }
      }
    }

    // 2. Player Controls (Virtual Joystick + Keyboard + Charge)
    const active = this.getActiveUnit();
    if (this.phase === "aim" && active && active.alive) {
      this.turnTimer -= dt;
      if (this.turnTimer <= 0 && active.isLocalControl) {
        this.addFloatingText(active.x, active.y - 84, "⏰ หมดเวลา!", "#fb7185", 18);
        this.advanceTurn();
      }

      if (active.isLocalControl) {
        const stunned = active.statuses.stunTurns > 0;
        let changed = false;

        if (!stunned) {
          // รวมค่าจาก Virtual Joystick + Keyboard
          const moveAxis =
            Math.abs(this.joyVector.x) > 0.22
              ? this.joyVector.x
              : (this.holdInput.right ? 1 : 0) - (this.holdInput.left ? 1 : 0);

          const aimAxis =
            Math.abs(this.joyVector.y) > 0.22
              ? -this.joyVector.y
              : (this.holdInput.angleUp ? 1 : 0) - (this.holdInput.angleDown ? 1 : 0);

          if (Math.abs(moveAxis) > 0.05 && active.moveFuel > 0) {
            active.facing = moveAxis >= 0 ? 1 : -1;
            const res = this.terrain.tryMoveHorizontal(active.x, active.y, moveAxis * 96 * dt);
            if (res.moved) {
              active.x = res.x;
              active.y = res.y;
              active.moveFuel = Math.max(0, active.moveFuel - Math.abs(moveAxis) * 70 * dt);
              changed = true;
            }
          }

          if (Math.abs(aimAxis) > 0.05) {
            active.angle = Math.max(5, Math.min(86, active.angle + aimAxis * 54 * dt));
            changed = true;
          }
        }

        if (this.isCharging) {
          active.reaction = "charging";
          const speed = active.statuses.slowTurns > 0 ? 1.65 : 0.92;
          this.chargeRatio += this.chargeDir * speed * dt;
          if (this.chargeRatio >= 1) {
            this.chargeRatio = 1;
            this.chargeDir = -1;
          } else if (this.chargeRatio <= 0.06) {
            this.chargeRatio = 0.06;
            this.chargeDir = 1;
          }
        }

        if (this.mode === "multiplayer" && (changed || this.isCharging) && this.time - this.lastSyncTs > 0.14) {
          this.lastSyncTs = this.time;
          this.mp.syncMyUnitState({
            x: Math.round(active.x),
            y: Math.round(active.y),
            facing: active.facing,
            angle: Math.round(active.angle),
            reaction: active.reaction
          });
        }
      }
    }

    // 3. Update Projectiles with Weather Gravity & Wind
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const p = this.projectiles[i];
      p.age += dt;
      p.vx += p.wind * effWindScale * dt;
      p.vy += effGravity * dt;

      const subSteps = 4;
      let hit = false;
      for (let s = 0; s < subSteps; s++) {
        p.x += (p.vx * dt) / subSteps;
        p.y += (p.vy * dt) / subSteps;

        if (p.age > 0.08) {
          for (const u of this.units) {
            if (!u.alive) continue;
            if (u.id === p.shooterId && p.age < 0.25) continue;
            if (Math.hypot(p.x - u.x, p.y - (u.y - 24)) < 25) {
              hit = true;
              break;
            }
          }
        }

        // ตรวจการชนกล่องไอเทมกลางอากาศ/บนพื้น
        if (!hit && p.age > 0.06) {
          for (const crate of this.supplyDrops) {
            if (Math.hypot(p.x - crate.x, p.y - (crate.y - 13)) < 22) {
              hit = true;
              break;
            }
          }
        }

        if (!hit && p.y >= 0 && this.terrain.isSolid(p.x, p.y)) {
          hit = true;
        }
        if (hit) break;
      }

      p.trail.push({ x: p.x, y: p.y });
      if (p.trail.length > 18) p.trail.shift();

      if (hit) {
        this.detonateProjectile(p, p.x, p.y);
        this.projectiles.splice(i, 1);
      } else if (p.y > WORLD_HEIGHT + 80 || p.x < -120 || p.x > WORLD_WIDTH + 120) {
        this.projectiles.splice(i, 1);
      }
    }

    if (this.phase === "firing" && this.projectiles.length === 0) {
      // ถ้ายิงพลาดไม่โดนศัตรูและไม่ได้เก็บกล่อง -> ส่งเสียงตดสุดฮา ปู๊ดดดด~💨!
      if (!this.currentShotHitAny && !this.checkVictoryCondition()) {
        this.sfx.playFart();
        const shooter = this.units.find((u) => u.id === this.lastShooterId);
        if (shooter && shooter.alive) {
          this.addFloatingText(shooter.x, shooter.y - 88, "💨 ปู๊ดดด~ ยิงว่าว!", "#a3e635", 20);
        }
      }
      if (this.phase !== "ended") {
        this.phase = "resolving";
        this.pendingResolveTimer = 0.22; // สลับเทิร์น/จบด่านไวทันใจ ไม่หน่วงค้าง!
      }
    } else if (this.phase === "resolving") {
      this.pendingResolveTimer -= dt;
      if (this.pendingResolveTimer <= 0) {
        if (!this.checkVictoryCondition()) {
          this.advanceTurn();
        }
      }
    }

    // 4. Particles & Floating Texts
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const pt = this.particles[i];
      pt.life -= dt;
      if (pt.life <= 0) {
        this.particles.splice(i, 1);
        continue;
      }
      if (pt.type === "ring") {
        pt.radius += (pt.maxRadius - pt.radius) * dt * 10;
      } else {
        pt.vy += 320 * dt;
        pt.x += pt.vx * dt;
        pt.y += pt.vy * dt;
      }
    }

    for (let i = this.floatingTexts.length - 1; i >= 0; i--) {
      const ft = this.floatingTexts[i];
      ft.life -= dt;
      ft.y += ft.vy * dt;
      if (ft.life <= 0) this.floatingTexts.splice(i, 1);
    }

    this.updateBattleHUD();
  }

  renderBattle() {
    const active = this.getActiveUnit();
    let trajectoryPoints = [];

    if (this.phase === "aim" && active && active.alive && active.isLocalControl) {
      const previewPower = this.isCharging ? this.chargeRatio : this.lastPowerRatio;
      trajectoryPoints = simulateTrajectory({
        startX: active.x + active.facing * 24,
        startY: active.y - 26,
        angleDeg: active.angle,
        facing: active.facing,
        powerRatio: previewPower,
        wind: this.wind,
        gravity: this.getEffectiveGravity(),
        windScale: this.getEffectiveWindScale(),
        steps: this.isCharging ? 15 : 10
      });
    }

    this.renderer.render({
      terrain: this.terrain,
      weather: this.getActiveWeather(),
      hazard: this.getActiveHazard(),
      hazardY: this.hazardY,
      supplyDrops: this.supplyDrops,
      units: this.units,
      activeUnitId: active?.id,
      projectiles: this.projectiles,
      particles: this.particles,
      floatingTexts: this.floatingTexts,
      trajectoryPoints,
      wind: this.wind,
      time: this.time,
      shakeAmount: this.shakeAmount
    });
  }

  updateBattleHUD() {
    const active = this.getActiveUnit();

    // 1. TEAM ALPHA & TEAM BETA Top Cards (วาด Live Portrait พร้อมหัวโน หัวปูด ตาเข ตาบวม!)
    const updateTeamCard = (teamNum, prefix) => {
      const members = this.units.filter((u) => u.team === teamNum);
      if (members.length === 0) return;
      const curHp = members.reduce((s, u) => s + Math.max(0, Math.ceil(u.hp)), 0);
      const maxHp = members.reduce((s, u) => s + u.maxHp, 0);
      const lead = members.find((u) => u.id === active?.id) || members[0];
      const avatarUrl =
        lead.reactionHeads?.[lead.reaction] ||
        lead.reactionHeads?.idle ||
        lead.headUrl ||
        createDefaultHeadDataUrl();

      const portraitCanvas = document.getElementById(`hud-${prefix}-portrait`);
      if (portraitCanvas) {
        renderPortraitDisplay(portraitCanvas, {
          headUrl: avatarUrl,
          hp: lead.hp,
          maxHp: lead.maxHp,
          hitCount: lead.hitCount || 0,
          hurtTimer: lead.hurtTimer || 0,
          reaction: lead.reaction,
          time: this.time
        });
      }
      const hpTxt = document.getElementById(`hud-${prefix}-hp-text`);
      if (hpTxt) hpTxt.textContent = `${curHp} / ${maxHp}`;

      const hpFill = document.getElementById(`hud-${prefix}-hp-fill`);
      if (hpFill) hpFill.style.width = `${maxHp > 0 ? (curHp / maxHp) * 100 : 0}%`;

      const rosterEl = document.getElementById(`hud-${prefix}-roster`);
      if (rosterEl) {
        rosterEl.textContent = members
          .map((m) => `• ${m.name} (${Math.max(0, Math.ceil(m.hp))})`)
          .join("  ");
      }
    };

    updateTeamCard(0, "alpha");
    updateTeamCard(1, "beta");

    // 2. Top-Center Turn + Wind + Timer + Random Environment & Rising Hazard Info
    const turnTitle = document.getElementById("hud-turn-title");
    if (turnTitle && active) {
      const teamName = active.team === 0 ? "ALPHA" : "BETA";
      turnTitle.textContent = `เทิร์น #${this.turnNumber}: ${active.name} (${teamName})`;
    }

    const windArrow = document.getElementById("hud-wind-arrow");
    const windText = document.getElementById("hud-wind-text");
    if (windArrow) {
      windArrow.textContent = this.wind === 0 ? "•" : this.wind > 0 ? "➜" : "⬅";
      windArrow.style.color = Math.abs(this.wind) >= 7 ? "#fb7185" : "#38bdf8";
    }
    if (windText) windText.textContent = `${Math.abs(this.wind)}`;

    const timerText = document.getElementById("hud-timer-text");
    if (timerText) timerText.textContent = `${Math.max(0, Math.ceil(this.turnTimer))}`;

    const envPill = document.getElementById("hud-env-pill");
    if (envPill) {
      const th = this.getActiveTheme();
      const wt = this.getActiveWeather();
      const hz = this.getActiveHazard();
      const startY = WORLD_HEIGHT - 6;
      const maxY = 324;
      const floodPct = Math.max(
        0,
        Math.min(100, Math.round(((startY - this.hazardY) / (startY - maxY)) * 100))
      );
      envPill.textContent = `${th.icon} ${th.name} • ${wt.name} • ${hz.icon} ${hz.name} ${floodPct}%`;
    }

    // 3. Bottom-Left Fuel + Angle + Cleanse
    if (active) {
      const angleEl = document.getElementById("hud-angle-val");
      if (angleEl) angleEl.textContent = `${Math.round(active.angle)}°`;

      const fuelFill = document.getElementById("hud-fuel-fill");
      if (fuelFill) {
        fuelFill.style.width = `${Math.max(0, Math.min(100, (active.moveFuel / active.maxFuel) * 100))}%`;
      }

      const cleanseBtn = document.getElementById("btn-use-cleanse");
      if (cleanseBtn) {
        const hasDebuff = active.statuses.stunTurns > 0 || active.statuses.slowTurns > 0;
        cleanseBtn.classList.toggle("hidden", !hasDebuff || !active.isLocalControl);
      }

      // 4. Bottom-Right 6-Slot Arsenal Badges & States
      const skillMeta = SKILLS_META[active.skillType] || SKILLS_META.slow;
      const wicon4 = document.getElementById("wicon-4");
      const wname4 = document.getElementById("wname-4");
      if (wicon4) wicon4.textContent = skillMeta.icon;
      if (wname4) wname4.textContent = skillMeta.shortName;

      const setSlot = (slotNum, ammoTxt, usable) => {
        const btn = document.getElementById(`wslot-${slotNum}`);
        const badge = document.getElementById(`wammo-${slotNum}`);
        if (badge) badge.textContent = ammoTxt;
        if (btn) {
          btn.disabled = !usable || !active.isLocalControl || this.phase !== "aim";
          btn.classList.toggle("active", this.selectedWeaponSlot === slotNum);
        }
      };

      setSlot(1, "∞", true);
      setSlot(2, `${active.ammo.cluster}`, active.ammo.cluster > 0);
      setSlot(3, `${active.ammo.laser}`, active.ammo.laser > 0);
      setSlot(
        4,
        active.skillCooldownLeft > 0 ? `CD${active.skillCooldownLeft}` : "พร้อม",
        active.skillCooldownLeft <= 0
      );
      setSlot(
        5,
        active.ssCharge >= 100 ? "SS!" : `${Math.floor(active.ssCharge)}%`,
        active.ssCharge >= 100
      );
      setSlot(6, `${active.ammo.barrage}`, active.ammo.barrage > 0);
    }

    // 5. Dynamic FIRE Button (แสดง % ความแรง + เปลี่ยนสีตามลำดับ ฟ้า -> เขียว -> เหลือง -> ส้ม -> แดง)
    const fireBtn = document.getElementById("btn-fire-charge");
    const fireMain = document.getElementById("fire-btn-main");
    const fireSub = document.getElementById("fire-btn-sub");
    if (fireBtn && fireMain && fireSub) {
      if (this.isCharging) {
        const pct = Math.max(1, Math.round(this.chargeRatio * 100));
        const tier =
          pct <= 25 ? "t1" : pct <= 50 ? "t2" : pct <= 75 ? "t3" : pct <= 90 ? "t4" : "t5";
        const tierLabel =
          pct <= 25
            ? "เบา"
            : pct <= 50
            ? "ปานกลาง"
            : pct <= 75
            ? "แรง"
            : pct <= 90
            ? "แรงสูง"
            : "เต็มพิกัด!";
        fireBtn.dataset.powerTier = tier;
        fireBtn.style.setProperty("--charge-deg", `${(pct * 3.6).toFixed(1)}deg`);
        fireMain.textContent = `${pct}%`;
        fireSub.textContent = tierLabel;
      } else {
        fireBtn.dataset.powerTier = "idle";
        fireBtn.style.setProperty("--charge-deg", "0deg");
        fireMain.textContent = "FIRE";
        fireSub.textContent = this.hasFiredOnce
          ? `ล่าสุด ${Math.round(this.lastPowerRatio * 100)}%`
          : "กดค้างชาร์จ";
      }
    }

    // ซิงก์สีพื้นหลังขอบจอให้กลืนเป็นเนื้อเดียวกับท้องฟ้าของฉากปัจจุบัน
    const battleScreen = document.getElementById("battle-screen");
    if (battleScreen && this.terrain?.theme?.skyTop) {
      battleScreen.style.background = `linear-gradient(180deg, ${this.terrain.theme.skyTop} 0%, ${this.terrain.theme.deepColor} 100%)`;
    }
  }

  // =========================================================================
  // Controls: Virtual Analog Radar Joystick + 6-Slot Arsenal + Canvas Aim + Keyboard
  // =========================================================================
  bindBattleControls() {
    // 1. Virtual Analog Radar Joystick (รองรับขนาดย่ออัตโนมัติบนจอมือถือแนวนอน)
    const joyPad = document.getElementById("virtual-joystick");
    const joyKnob = document.getElementById("joystick-knob");

    const updateJoystick = (clientX, clientY) => {
      if (!joyPad || !joyKnob) return;
      const rect = joyPad.getBoundingClientRect();
      const maxRadius = Math.max(18, rect.width * 0.32);
      const cx = rect.left + rect.width / 2;
      const cy = rect.top + rect.height / 2;
      let dx = clientX - cx;
      let dy = clientY - cy;
      const dist = Math.hypot(dx, dy);
      if (dist > maxRadius) {
        dx = (dx / dist) * maxRadius;
        dy = (dy / dist) * maxRadius;
      }
      joyKnob.style.transform = `translate(${dx.toFixed(1)}px, ${dy.toFixed(1)}px)`;
      this.joyVector.x = dx / maxRadius;
      this.joyVector.y = dy / maxRadius;
    };

    const resetJoystick = () => {
      this.joyVector = { x: 0, y: 0, active: false, pointerId: null };
      if (joyKnob) joyKnob.style.transform = "translate(0px, 0px)";
    };

    if (joyPad) {
      joyPad.addEventListener("pointerdown", (e) => {
        e.preventDefault();
        joyPad.setPointerCapture(e.pointerId);
        this.joyVector.active = true;
        this.joyVector.pointerId = e.pointerId;
        updateJoystick(e.clientX, e.clientY);
      });
      joyPad.addEventListener("pointermove", (e) => {
        if (!this.joyVector.active || this.joyVector.pointerId !== e.pointerId) return;
        e.preventDefault();
        updateJoystick(e.clientX, e.clientY);
      });
      joyPad.addEventListener("pointerup", resetJoystick);
      joyPad.addEventListener("pointercancel", resetJoystick);
    }

    // 2. 6-Slot Weapon Buttons
    document.querySelectorAll("[data-weapon-slot]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const slot = Number(btn.dataset.weaponSlot);
        this.selectWeaponSlot(slot);
      });
    });

    // 3. Cleanse Debuff Button
    document.getElementById("btn-use-cleanse")?.addEventListener("click", () => {
      this.handleCleanseAction();
    });

    // 4. Round Orange FIRE / CHARGE Button
    const fireBtn = document.getElementById("btn-fire-charge");
    const beginCharge = (e) => {
      if (e) e.preventDefault();
      const active = this.getActiveUnit();
      if (!active || !active.isLocalControl || this.phase !== "aim") return;
      this.isCharging = true;
      this.chargeRatio = 0.08;
      this.chargeDir = 1;
      active.reaction = "charging";
      fireBtn?.classList.add("charging");
    };
    const releaseCharge = (e) => {
      if (e) e.preventDefault();
      if (!this.isCharging) return;
      this.isCharging = false;
      fireBtn?.classList.remove("charging");
      const active = this.getActiveUnit();
      if (!active || !active.isLocalControl || this.phase !== "aim") return;
      active.reaction = this.getBaseReaction(active);
      this.fireSelectedSlot(active, this.chargeRatio);
    };

    if (fireBtn) {
      fireBtn.addEventListener("pointerdown", beginCharge);
      fireBtn.addEventListener("pointerup", releaseCharge);
      fireBtn.addEventListener("pointercancel", releaseCharge);
    }

    // 5. Direct Canvas Drag Aiming (พิกัดตรงกับ Native Aspect Camera เต็มจอ 100%)
    const updateAimFromClientPoint = (clientX, clientY) => {
      const active = this.getActiveUnit();
      if (!active || !active.isLocalControl || this.phase !== "aim" || active.statuses.stunTurns > 0) return;
      const rect = this.canvas.getBoundingClientRect();
      if (rect.width <= 0) return;
      const scale = rect.width / WORLD_WIDTH;
      const wx = (clientX - rect.left) / scale;
      const wy = (clientY - rect.top) / scale + (this.renderer.cameraTopY || 0);

      const dx = wx - active.x;
      const dy = active.y - 24 - wy;
      if (Math.hypot(dx, dy) < 14) return;
      active.facing = dx >= 0 ? 1 : -1;
      const deg = (Math.atan2(Math.max(5, dy), Math.abs(dx)) * 180) / Math.PI;
      active.angle = Math.max(5, Math.min(86, deg));
    };

    this.canvas.addEventListener("pointerdown", (e) => {
      if (this.mode === "lobby" || this.phase !== "aim") return;
      e.preventDefault();
      this.dragAim = { active: true, pointerId: e.pointerId };
      updateAimFromClientPoint(e.clientX, e.clientY);
    });
    this.canvas.addEventListener("pointermove", (e) => {
      if (!this.dragAim.active || this.dragAim.pointerId !== e.pointerId) return;
      e.preventDefault();
      updateAimFromClientPoint(e.clientX, e.clientY);
    });
    const stopDrag = () => {
      this.dragAim.active = false;
    };
    this.canvas.addEventListener("pointerup", stopDrag);
    this.canvas.addEventListener("pointercancel", stopDrag);

    // 6. Keyboard Controls (A/D Walk, W/S Angle, Space Charge, 1-6 Weapons)
    window.addEventListener("keydown", (e) => {
      if (this.mode === "lobby" || e.target.tagName === "INPUT") return;
      if (e.code === "ArrowLeft" || e.code === "KeyA") this.holdInput.left = true;
      if (e.code === "ArrowRight" || e.code === "KeyD") this.holdInput.right = true;
      if (e.code === "ArrowUp" || e.code === "KeyW") this.holdInput.angleUp = true;
      if (e.code === "ArrowDown" || e.code === "KeyS") this.holdInput.angleDown = true;

      if (e.code >= "Digit1" && e.code <= "Digit6") {
        const slot = Number(e.code.replace("Digit", ""));
        this.selectWeaponSlot(slot);
      }
      if (e.code === "Space" && !e.repeat) {
        beginCharge(e);
      }
    });

    window.addEventListener("keyup", (e) => {
      if (e.code === "ArrowLeft" || e.code === "KeyA") this.holdInput.left = false;
      if (e.code === "ArrowRight" || e.code === "KeyD") this.holdInput.right = false;
      if (e.code === "ArrowUp" || e.code === "KeyW") this.holdInput.angleUp = false;
      if (e.code === "ArrowDown" || e.code === "KeyS") this.holdInput.angleDown = false;
      if (e.code === "Space") releaseCharge(e);
    });
  }

  showToast(message) {
    const el = document.getElementById("toast-banner");
    if (!el) return;
    el.textContent = message;
    el.classList.remove("hidden");
    clearTimeout(this._toastTimer);
    this._toastTimer = setTimeout(() => el.classList.add("hidden"), 3000);
  }
}

window.addEventListener("DOMContentLoaded", () => {
  window.__chibiGunbound = new ChibiGunboundApp();
});
