/**
 * Chibi Gunbound - Core Artillery Game Engine & UI Controller
 * -----------------------------------------------------------
 * - Single Player (40 Stages: 20 Minibosses + 20 Bosses + Practice)
 * - Multiplayer Online (1v1 / 2v2 via Firebase RTDB) + Local 1v1 Hotseat
 * - Destructible Terrain, Wind Physics, Trajectory Preview, Shot 1/2/SS
 * - 5 Special Skills (stun, lifesteal, slow, shield, aoe) + Counterplay
 * - Dynamic Reaction Heads (idle, charging, hurt, low_hp)
 * - EXP & Class Advancement (preserve real head while upgrading chibi body!)
 * - Mobile-First Touch Controls (touch-action: none)
 */

import { isFirebaseConfigured } from "./firebase-config.js";
import {
  SKILLS_META,
  loadGameCatalog,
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
import { GameRenderer, drawLayeredChibi } from "./renderer.js";
import { HeadStudioController, loadActiveReactionHeads } from "./head-studio.js";
import {
  MultiplayerManager,
  fetchLeaderboard,
  submitLeaderboardEntry
} from "./multiplayer.js";

// =========================================================================
// Lightweight Procedural WebAudio SFX (ไม่พึ่งไฟล์เสียงภายนอก)
// =========================================================================
class SoundFX {
  constructor() {
    this.ctx = null;
    this.muted = false;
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
    return this.ctx;
  }
  playShoot(heavy = false) {
    const ctx = this.ensure();
    if (!ctx) return;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = heavy ? "sawtooth" : "triangle";
    osc.frequency.setValueAtTime(heavy ? 240 : 380, ctx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(55, ctx.currentTime + (heavy ? 0.32 : 0.18));
    gain.gain.setValueAtTime(0.22, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + (heavy ? 0.34 : 0.2));
    osc.connect(gain).connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + (heavy ? 0.35 : 0.21));
  }
  playExplosion(big = false) {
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
    gain.gain.setValueAtTime(big ? 0.4 : 0.25, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + dur);
    src.connect(filter).connect(gain).connect(ctx.destination);
    src.start();
  }
  playSkill() {
    const ctx = this.ensure();
    if (!ctx) return;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(420, ctx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(980, ctx.currentTime + 0.22);
    gain.gain.setValueAtTime(0.18, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.24);
    osc.connect(gain).connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.25);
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
    this.profile = loadPlayerProfile();
    this.reactionHeads = loadActiveReactionHeads();

    // Game runtime state
    this.mode = "lobby"; // 'lobby' | 'single' | 'hotseat' | 'multiplayer'
    this.currentStage = 1;
    this.currentMonster = null;
    this.terrain = new TerrainMap(101, 0);
    this.canvas = document.getElementById("game-canvas");
    this.renderer = new GameRenderer(this.canvas);

    this.units = [];
    this.turnOrder = [];
    this.turnIndex = 0;
    this.phase = "idle"; // 'aim' | 'firing' | 'resolving' | 'ended'
    this.wind = 0;
    this.turnTimer = 25;
    this.time = 0;
    this.shakeAmount = 0;

    // Projectiles & VFX
    this.projectiles = [];
    this.particles = [];
    this.floatingTexts = [];

    // Local controls state
    this.selectedShot = "shot1"; // 'shot1' | 'shot2' | 'ss'
    this.skillArmed = false;
    this.isCharging = false;
    this.chargeRatio = 0;
    this.chargeDir = 1;
    this.lastPowerRatio = 0.55;
    this.holdInput = { left: false, right: false, angleUp: false, angleDown: false };
    this.dragAim = { active: false, pointerId: null };
    this.lastSyncTs = 0;
    this.pendingResolveTimer = 0;

    // Lobby preview canvas
    this.previewCanvas = document.getElementById("lobby-preview-canvas");
    this.previewCtx = this.previewCanvas?.getContext("2d") || null;

    // Head Studio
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

    // Load catalog (Players/Mobiles & 40 Stages Monsters/Bosses)
    this.catalog = await loadGameCatalog();
    if (!this.catalog.players[this.profile.selectedMobileId]) {
      this.profile.selectedMobileId = Object.keys(this.catalog.players)[0];
      savePlayerProfile(this.profile);
    }

    this.renderFirebaseBadge();
    this.renderLobbyProfile();
    this.renderMobileSelector();
    this.renderStageSelector();
    this.refreshLeaderboard();

    // Subscribe online room list
    if (this.mp.available) {
      this.mp.subscribeRoomList((rooms) => this.renderOnlineRooms(rooms));
    }

    // Start RAF loop
    this.lastFrameTs = performance.now();
    requestAnimationFrame((ts) => this.loop(ts));
  }

  renderFirebaseBadge() {
    const el = document.getElementById("firebase-status-badge");
    if (!el) return;
    if (isFirebaseConfigured) {
      el.textContent = "🟢 Firebase Online";
      el.className = "badge badge-online";
    } else {
      el.textContent = "🟡 Local Mode (ใส่ firebaseConfig เพื่อเปิดออนไลน์)";
      el.className = "badge badge-local";
    }
  }

  // =========================================================================
  // Lobby Rendering & Interactions
  // =========================================================================
  getSelectedMobile() {
    return (
      this.catalog.players[this.profile.selectedMobileId] ||
      Object.values(this.catalog.players)[0]
    );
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

      // เช็กเงื่อนไขอัปคลาส (Class Advancement)
      if (promoteBtn) {
        const nextMobile = mobile.nextClassId ? this.catalog.players[mobile.nextClassId] : null;
        if (nextMobile) {
          promoteBtn.classList.remove("hidden");
          const canPromote = this.profile.level >= (mobile.promoteLevel || 3);
          promoteBtn.disabled = !canPromote;
          promoteBtn.textContent = canPromote
            ? `✨ อัปคลาสเป็น ${nextMobile.name}!`
            : `🔒 อัปคลาสเป็น ${nextMobile.name} (ต้อง LV.${mobile.promoteLevel})`;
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
    ctx.clearRect(0, 0, w, h);

    // พื้นหลังเรดาร์สวยๆ
    const grad = ctx.createRadialGradient(w / 2, h / 2, 12, w / 2, h / 2, w * 0.55);
    grad.addColorStop(0, "rgba(56, 189, 248, 0.35)");
    grad.addColorStop(1, "rgba(15, 23, 42, 0.1)");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);

    const mobile = this.getSelectedMobile();
    if (!mobile) return;
    drawLayeredChibi(ctx, {
      x: w / 2,
      y: h * 0.78,
      facing: 1,
      aimAngle: 35,
      bodyUrl: mobile.bodyUrl,
      headUrl: this.reactionHeads.urls.idle,
      spriteUrl: mobile.spriteUrl,
      headTransform: mobile.headTransform,
      reaction: "idle",
      drawCannon: true,
      scale: 1.35,
      time: this.time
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
          this.showToast(`ต้องถึงเลเวล ${m.unlockLevel} ก่อนจึงจะใช้ ${m.name} ได้ (หรือเก็บ EXP แล้วกดอัปคลาส)`);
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

  renderStageSelector() {
    const grid = document.getElementById("stage-grid");
    if (!grid) return;

    const monsters = Object.values(this.catalog.monsters)
      .filter((m) => (m.stage || 0) >= 1)
      .sort((a, b) => (a.stage || 0) - (b.stage || 0));

    grid.innerHTML = "";
    monsters.forEach((mon) => {
      const stageNum = Number(mon.stage);
      const cleared = stageNum <= this.profile.maxStageCleared;
      const unlocked = stageNum <= this.profile.maxStageCleared + 3 || stageNum === 1;
      const skillMeta = SKILLS_META[mon.skillType] || SKILLS_META.aoe;
      const card = document.createElement("button");
      card.type = "button";
      card.className = `stage-card tier-${mon.tier} ${cleared ? "cleared" : ""} ${unlocked ? "" : "locked"}`;
      card.innerHTML = `
        <div class="stage-card-top">
          <span class="stage-num">STAGE ${stageNum}</span>
          <span class="stage-tier-badge">${mon.tier === "boss" ? "👑 BOSS" : "💀 MINIBOSS"}</span>
        </div>
        <div class="stage-boss-name">${mon.name}</div>
        <div class="stage-meta">❤️ ${mon.hp} • 💥 ${mon.attackPower} • ${skillMeta.icon}</div>
        <div class="stage-status">${cleared ? "✅ ผ่านแล้ว" : unlocked ? "⚔️ พร้อมลุย" : "🔒 ล็อก"}</div>
      `;
      card.addEventListener("click", () => {
        if (!unlocked) {
          this.showToast(`ผ่านด่านก่อนหน้าเพื่อปลดล็อก Stage ${stageNum}`);
          return;
        }
        this.startSinglePlayerStage(mon);
      });
      grid.appendChild(card);
    });
  }

  async refreshLeaderboard() {
    const listEl = document.getElementById("leaderboard-list");
    if (!listEl) return;
    listEl.innerHTML = `<div class="muted-msg">กำลังโหลดอันดับ...</div>`;
    const rows = await fetchLeaderboard(15);
    if (rows.length === 0) {
      listEl.innerHTML = `<div class="muted-msg">ยังไม่มีสถิติผู้เล่น เล่นจบด่านแรกเพื่อขึ้นตารางอันดับ!</div>`;
      return;
    }
    listEl.innerHTML = rows
      .map(
        (r, idx) => `
      <div class="lb-row">
        <span class="lb-rank">#${idx + 1}</span>
        <img class="lb-avatar" src="${r.headUrl || createDefaultHeadDataUrl()}" alt="" />
        <div class="lb-info">
          <strong>${r.name}</strong>
          <small>LV.${r.level || 1} ${r.className || ""} • ด่านสูงสุด ${r.maxStage || 0}</small>
        </div>
        <div class="lb-score">
          <strong>${(r.score || 0).toLocaleString()}</strong>
          <small>${r.wins || 0} ชนะ</small>
        </div>
      </div>
    `
      )
      .join("");
  }

  renderOnlineRooms(rooms) {
    const el = document.getElementById("online-rooms-list");
    if (!el) return;
    if (!rooms || rooms.length === 0) {
      el.innerHTML = `<div class="muted-msg">ยังไม่มีห้องออนไลน์ กด "สร้างห้องใหม่" ได้เลย!</div>`;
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
    // Tabs (Single Player / Multiplayer / Leaderboard)
    document.querySelectorAll("[data-lobby-tab]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const tab = btn.dataset.lobbyTab;
        document.querySelectorAll("[data-lobby-tab]").forEach((b) => b.classList.remove("active"));
        btn.classList.add("active");
        document.querySelectorAll(".lobby-tab-panel").forEach((p) => p.classList.add("hidden"));
        document.getElementById(`panel-${tab}`)?.classList.remove("hidden");
        if (tab === "leaderboard") this.refreshLeaderboard();
      });
    });

    // Pilot name change
    document.getElementById("pilot-name-input")?.addEventListener("change", (e) => {
      this.profile.name = e.target.value.trim() || "Pilot";
      savePlayerProfile(this.profile);
    });

    // Open Head Studio
    document.getElementById("btn-open-head-studio")?.addEventListener("click", () => {
      this.headStudio.open();
    });

    // Class Advancement (อัปคลาสเปลี่ยนชุด/รถ แต่เก็บหัวคนจริงไว้เหมือนเดิม)
    document.getElementById("btn-promote-class")?.addEventListener("click", () => {
      const mobile = this.getSelectedMobile();
      const nextMobile = mobile?.nextClassId ? this.catalog.players[mobile.nextClassId] : null;
      if (!nextMobile) return;
      if (this.profile.level < (mobile.promoteLevel || 3)) return;

      this.profile.selectedMobileId = nextMobile.id;
      savePlayerProfile(this.profile);
      this.sfx.playSkill();
      this.renderLobbyProfile();
      this.renderMobileSelector();
      this.showToast(`🎉 อัปคลาสสำเร็จ! เปลี่ยนยานเป็น ${nextMobile.name} (คงหัวคนจริงไว้ครบถ้วน!)`);
    });

    // Local 1v1 Hotseat (เล่น 2 คนบนเครื่องเดียวได้แม้ยังไม่ใส่ Firebase)
    document.getElementById("btn-hotseat-1v1")?.addEventListener("click", () => {
      this.startHotseatBattle();
    });

    // Online Multiplayer Create / Join / Start / Leave
    document.getElementById("btn-create-room")?.addEventListener("click", () => this.handleCreateOnlineRoom());
    document.getElementById("btn-join-room")?.addEventListener("click", () => {
      const code = document.getElementById("join-room-code")?.value || "";
      if (code.trim()) this.handleJoinOnlineRoom(code.trim());
    });
    document.getElementById("btn-room-start")?.addEventListener("click", async () => {
      if (!this.activeOnlineRoom) return;
      try {
        await this.mp.startRoomBattle(this.activeOnlineRoom);
      } catch (err) {
        this.showToast(err.message);
      }
    });
    document.getElementById("btn-room-leave")?.addEventListener("click", async () => {
      await this.mp.leaveRoom();
      this.activeOnlineRoom = null;
      document.getElementById("room-waiting-box")?.classList.add("hidden");
    });

    // Return to Lobby / Rematch / Next Stage buttons
    document.getElementById("btn-exit-battle")?.addEventListener("click", () => this.returnToLobby());
    document.getElementById("btn-result-lobby")?.addEventListener("click", () => this.returnToLobby());
    document.getElementById("btn-result-next")?.addEventListener("click", () => {
      document.getElementById("battle-result-modal")?.classList.add("hidden");
      if (this.mode === "single") {
        const nextStage = this.currentStage + 1;
        const nextMon = Object.values(this.catalog.monsters).find((m) => Number(m.stage) === nextStage);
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
    try {
      const roomId = await this.mp.createRoom(mode, this.buildOnlinePlayerPayload());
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
            <span>${p.name} (Team ${p.team + 1}) ${p.id === room.hostId ? "👑" : ""}</span>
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
        if (this.mode !== "multiplayer") {
          this.startMultiplayerBattle(room);
        } else {
          this.applyMultiplayerRoomSync(room);
        }
      } else if (room.status === "ended" && this.mode === "multiplayer" && this.phase !== "ended") {
        this.applyMultiplayerRoomSync(room);
        const myUnit = this.units.find((u) => u.id === this.mp.playerId);
        const won = myUnit && room.winnerTeam === myUnit.team;
        this.finishBattle(won);
      }
    });
  }

  // =========================================================================
  // Battle Initialization (Single Player / Hotseat / Multiplayer)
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
      x: overrides.x ?? 220,
      y: overrides.y ?? 100,
      vy: 0,
      facing: overrides.facing ?? 1,
      angle: overrides.angle ?? 45,
      slopeAngle: 0,
      hp: maxHp,
      maxHp,
      attackPower: Number(cfg.attackPower || 200),
      blastRadius: Number(cfg.blastRadius || 45),
      moveFuel: Number(cfg.moveFuel || 100),
      maxFuel: Number(cfg.moveFuel || 100),
      chargeShotMultiplier: Number(cfg.chargeShotMultiplier || 1.45),
      shot2Type: cfg.shot2Type || "pierce",
      skillType: cfg.skillType || "shield",
      skillCooldownMax: Number(cfg.skillCooldown || 3),
      skillCooldownLeft: 0,
      skillDuration: Number(cfg.skillDuration || 2),
      skillValue: Number(cfg.skillValue || 45),
      ssCharge: 0, // 0..100
      bodyUrl: cfg.bodyUrl || "",
      spriteUrl: cfg.spriteUrl || "",
      headUrl: overrides.headUrl || cfg.headUrl || "",
      reactionHeads: overrides.reactionHeads || null,
      headTransform: cfg.headTransform || { offsetX: 0, offsetY: -36, scale: 0.92, rotation: 0 },
      reaction: "idle",
      hurtTimer: 0,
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

  openBattleScreen(stageLabel) {
    document.getElementById("lobby-screen")?.classList.add("hidden");
    document.getElementById("battle-screen")?.classList.remove("hidden");
    document.getElementById("battle-result-modal")?.classList.add("hidden");
    const labelEl = document.getElementById("hud-stage-label");
    if (labelEl) labelEl.textContent = stageLabel;
  }

  returnToLobby() {
    if (this.mode === "multiplayer") {
      this.mp.leaveRoom();
    }
    this.mode = "lobby";
    this.phase = "idle";
    this.projectiles = [];
    this.particles = [];
    this.floatingTexts = [];
    document.getElementById("battle-screen")?.classList.add("hidden");
    document.getElementById("battle-result-modal")?.classList.add("hidden");
    document.getElementById("lobby-screen")?.classList.remove("hidden");
    this.renderLobbyProfile();
    this.renderMobileSelector();
    this.renderStageSelector();
    this.refreshLeaderboard();
  }

  startSinglePlayerStage(monster) {
    this.mode = "single";
    this.currentStage = Number(monster.stage || 1);
    this.currentMonster = monster;

    const themeIdx = (this.currentStage - 1) % 5;
    this.terrain = new TerrainMap(this.currentStage * 7919 + 42, themeIdx);

    const mobile = this.getSelectedMobile();
    const playerUnit = this.createUnitFromConfig(mobile, {
      id: "player_1",
      name: this.profile.name,
      team: 0,
      isAI: false,
      isLocalControl: true,
      x: 210,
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
      x: 960,
      facing: -1,
      headUrl: monster.headUrl || createDefaultHeadDataUrl({ accessory: monster.tier === "boss" ? "crown" : "horns" })
    });

    this.units = [playerUnit, bossUnit];
    this.placeUnitsOnSurface();
    this.turnOrder = [playerUnit.id, bossUnit.id];
    this.turnIndex = 0;
    this.projectiles = [];
    this.particles = [];
    this.floatingTexts = [];
    this.wind = this.randomWind();

    this.openBattleScreen(`STAGE ${this.currentStage} • ${monster.tier === "boss" ? "👑 BOSS" : "💀 MINIBOSS"} ${monster.name}`);
    this.beginTurn();
  }

  startHotseatBattle() {
    this.mode = "hotseat";
    this.currentMonster = null;
    this.terrain = new TerrainMap(Math.floor(Math.random() * 99999), Math.floor(Math.random() * 5));

    const mobile = this.getSelectedMobile();
    const p1 = this.createUnitFromConfig(mobile, {
      id: "hotseat_p1",
      name: `${this.profile.name} (P1)`,
      team: 0,
      isLocalControl: true,
      x: 220,
      facing: 1,
      headUrl: this.reactionHeads.urls.idle,
      reactionHeads: this.reactionHeads.urls
    });
    const allMobiles = Object.values(this.catalog.players);
    const p2Mobile = allMobiles[Math.floor(Math.random() * Math.min(4, allMobiles.length))] || mobile;
    const p2 = this.createUnitFromConfig(p2Mobile, {
      id: "hotseat_p2",
      name: "Challenger (P2)",
      team: 1,
      isLocalControl: true,
      x: 970,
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
    this.wind = this.randomWind();

    this.openBattleScreen("⚔️ LOCAL 1v1 HOTSEAT DUEL");
    this.beginTurn();
  }

  startMultiplayerBattle(room) {
    this.mode = "multiplayer";
    this.currentMonster = null;
    this.terrain = new TerrainMap(room.mapSeed || 101, room.themeIndex || 0);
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
          x: p.x ?? (p.team === 0 ? 220 : 970),
          facing: p.facing ?? (p.team === 0 ? 1 : -1),
          angle: p.angle ?? 45,
          headUrl: p.headUrl,
          reactionHeads: p.reactionHeads
        }
      );
    });

    this.placeUnitsOnSurface();
    this.turnOrder = room.turnOrder || this.units.map((u) => u.id);
    this.turnIndex = room.turnIndex || 0;
    this.wind = room.wind || 0;
    this.projectiles = [];
    this.particles = [];
    this.floatingTexts = [];

    this.openBattleScreen(`🌐 MULTIPLAYER ${room.mode.toUpperCase()} • ห้อง ${room.roomId}`);
    this.beginTurn();
  }

  applyMultiplayerRoomSync(room) {
    if (!room || this.mode !== "multiplayer") return;
    this.terrain.syncCraters(room.craters || []);

    // ซิงก์สถานะของเพื่อน (ตำแหน่ง, องศา, สีหน้า, HP)
    const remotePlayers = room.players || {};
    for (const unit of this.units) {
      const rp = remotePlayers[unit.id];
      if (!rp) continue;
      if (unit.id !== this.mp.playerId) {
        if (typeof rp.x === "number") unit.x = rp.x;
        if (typeof rp.y === "number") unit.y = rp.y;
        if (typeof rp.facing === "number") unit.facing = rp.facing;
        if (typeof rp.angle === "number") unit.angle = rp.angle;
        if (rp.reaction) unit.reaction = rp.reaction;
      }
      if (this.phase !== "firing") {
        if (typeof rp.hp === "number") unit.hp = rp.hp;
        if (typeof rp.alive === "boolean") unit.alive = rp.alive;
        if (rp.statuses) unit.statuses = { ...unit.statuses, ...rp.statuses };
      }
    }

    // ตรวจจับกระสุนที่เพื่อนยิงเข้ามาใหม่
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
        this.spawnShotProjectiles(
          shooter,
          room.lastShot.power,
          room.lastShot.shotType,
          room.lastShot.skillType,
          room.lastShot.wind
        );
      }
    }

    // ซิงก์เทิร์นและแรงลมเมื่อจบรอบ
    if (typeof room.turnIndex === "number" && room.turnIndex !== this.turnIndex && this.projectiles.length === 0) {
      this.turnIndex = room.turnIndex;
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
    return Math.floor(Math.random() * 21) - 10; // -10 .. +10
  }

  getActiveUnit() {
    const id = this.turnOrder[this.turnIndex % this.turnOrder.length];
    return this.units.find((u) => u.id === id) || null;
  }

  // =========================================================================
  // Turn Flow & Skills Processing
  // =========================================================================
  beginTurn() {
    if (this.checkVictoryCondition()) return;

    // หาตัวละครที่ยังมีชีวิตในคิวเทิร์น
    let guard = 0;
    while (guard < this.turnOrder.length) {
      const u = this.getActiveUnit();
      if (u && u.alive) break;
      this.turnIndex = (this.turnIndex + 1) % this.turnOrder.length;
      guard++;
    }

    const active = this.getActiveUnit();
    if (!active) return;

    // รีเซ็ตเชื้อเพลิงการเดิน (ถ้าติด Slow จะถูกลด Fuel ลง 55%)
    active.moveFuel =
      active.statuses.slowTurns > 0
        ? Math.round(active.maxFuel * 0.45)
        : active.maxFuel;

    // ลดคูลดาวน์สกิล
    if (active.skillCooldownLeft > 0) active.skillCooldownLeft--;

    // ลดระยะเวลาโล่เมื่อวนกลับมาถึงเทิร์นตัวเอง
    if (active.statuses.shieldTurns > 0) active.statuses.shieldTurns--;

    this.phase = "aim";
    this.turnTimer = 25;
    this.isCharging = false;
    this.chargeRatio = 0;
    this.skillArmed = false;
    if (this.selectedShot === "ss" && active.ssCharge < 100) {
      this.selectedShot = "shot1";
    }

    this.updateBattleHUD();

    if (active.statuses.stunTurns > 0) {
      this.addFloatingText(active.x, active.y - 88, "⚡ STUNNED! (ขยับ/เล็งไม่ได้)", "#facc15", 16);
    }

    // ถ้าเป็น AI บอส/มอนสเตอร์ ให้เริ่มคำนวณการยิง
    if (active.isAI && this.mode === "single") {
      setTimeout(() => this.runAITurn(active), 950);
    }
  }

  runAITurn(ai) {
    if (this.phase !== "aim" || this.getActiveUnit()?.id !== ai.id || !ai.alive) return;

    const targets = this.units.filter((u) => u.alive && u.team !== ai.team);
    if (targets.length === 0) return;
    const target = targets[Math.floor(Math.random() * targets.length)];

    // ถ้าไม่ติด Stun ให้เดินปรับตำแหน่งนิดหน่อย
    if (ai.statuses.stunTurns <= 0 && ai.moveFuel > 15) {
      const stepDir = Math.random() > 0.5 ? 1 : -1;
      for (let i = 0; i < 12; i++) {
        const res = this.terrain.tryMoveHorizontal(ai.x, ai.y, stepDir * 2.5);
        if (res.moved) {
          ai.x = res.x;
          ai.y = res.y;
          ai.moveFuel = Math.max(0, ai.moveFuel - 2.5);
        }
      }
      ai.slopeAngle = this.terrain.getSlopeAngle(ai.x, ai.y);
    }

    // ใช้สกิลประจำตัวของบอสเมื่อคูลดาวน์พร้อม
    let useSkillType = null;
    if (ai.skillCooldownLeft <= 0 && Math.random() < 0.65) {
      if (ai.skillType === "shield") {
        this.activateSelfSkill(ai);
      } else {
        useSkillType = ai.skillType;
        ai.skillCooldownLeft = ai.skillCooldownMax;
        if (useSkillType === "lifesteal") ai.statuses.lifestealActive = true;
        this.sfx.playSkill();
        this.addFloatingText(ai.x, ai.y - 92, `${SKILLS_META[useSkillType].icon} ${SKILLS_META[useSkillType].shortName}!`, SKILLS_META[useSkillType].color, 18);
      }
    }

    // คำนวณองศาและแรงยิง (ด่านสูงขึ้นจะยิงแม่นขึ้น)
    const inaccuracy = Math.max(0.05, 0.24 - this.currentStage * 0.0045);
    if (ai.statuses.stunTurns <= 0) {
      const sol = solveAIShot({
        shooterX: ai.x,
        shooterY: ai.y,
        targetX: target.x,
        targetY: target.y,
        wind: this.wind,
        inaccuracy
      });
      ai.facing = sol.facing;
      ai.angle = sol.angle;
      const shotType = ai.ssCharge >= 100 ? "ss" : Math.random() < 0.45 ? "shot2" : "shot1";
      if (shotType === "ss") ai.ssCharge = 0;

      ai.reaction = "charging";
      setTimeout(() => {
        if (this.phase !== "aim" || !ai.alive) return;
        ai.reaction = this.getBaseReaction(ai);
        this.fireUnitWeapon(ai, sol.power, shotType, useSkillType);
      }, 650);
    } else {
      // ติด Stun: บอสต้องยิงจากองศาเดิมที่ถูกล็อกไว้
      this.fireUnitWeapon(ai, 0.55 + Math.random() * 0.25, "shot1", useSkillType);
    }
  }

  activateSelfSkill(unit) {
    if (unit.skillType === "shield") {
      unit.statuses.shieldTurns = unit.skillDuration || 2;
      unit.statuses.shieldReducePct = unit.skillValue || 45;
      unit.skillCooldownLeft = unit.skillCooldownMax;
      this.sfx.playSkill();
      this.addFloatingText(unit.x, unit.y - 90, `🛡️ เกราะสะท้อน ${unit.statuses.shieldReducePct}%!`, "#38bdf8", 18);
      if (this.mode === "multiplayer" && unit.id === this.mp.playerId) {
        this.mp.syncMyUnitState({ statuses: unit.statuses });
      }
      this.updateBattleHUD();
    }
  }

  /**
   * วิธีแก้ทางสำหรับ Player เมื่อโดน Stun หรือ Slow (กดปุ่ม CLEANSE แลก Fuel ครึ่งหนึ่ง)
   */
  handleCleanseAction() {
    const active = this.getActiveUnit();
    if (!active || !active.isLocalControl || this.phase !== "aim") return;
    if (active.statuses.stunTurns <= 0 && active.statuses.slowTurns <= 0) {
      this.showToast("ไม่มีสถานะผิดปกติที่ต้องล้าง");
      return;
    }
    active.statuses.stunTurns = 0;
    active.statuses.slowTurns = 0;
    active.moveFuel = Math.round(active.maxFuel * 0.5);
    this.sfx.playSkill();
    this.addFloatingText(active.x, active.y - 92, "✨ CLEANSE! ล้างสถานะสำเร็จ", "#4ade80", 17);
    this.updateBattleHUD();
  }

  // =========================================================================
  // Firing, Ballistics & Destructible Explosions
  // =========================================================================
  fireUnitWeapon(unit, powerRatio, shotType = "shot1", activeSkillType = null) {
    if (this.phase !== "aim") return;
    this.phase = "firing";
    this.isCharging = false;
    this.lastPowerRatio = powerRatio;

    if (shotType === "ss") {
      unit.ssCharge = 0;
    }

    // ถ้าเป็นโหมด Multiplayer ให้ Broadcast กระสุนออกไปให้ทุกเครื่องเห็น
    if (this.mode === "multiplayer" && unit.id === this.mp.playerId) {
      this.mp.broadcastShot({
        shooterId: unit.id,
        x: Math.round(unit.x),
        y: Math.round(unit.y),
        angle: Math.round(unit.angle),
        facing: unit.facing,
        power: Number(powerRatio.toFixed(3)),
        shotType,
        skillType: activeSkillType,
        wind: this.wind
      });
    }

    this.spawnShotProjectiles(unit, powerRatio, shotType, activeSkillType, this.wind);
    this.updateBattleHUD();
  }

  spawnShotProjectiles(unit, powerRatio, shotType, skillType, wind) {
    this.phase = "firing";
    const startX = unit.x + unit.facing * 26;
    const startY = unit.y - 30;
    const isHeavy = shotType === "ss" || skillType === "aoe";
    this.sfx.playShoot(isHeavy);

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
        shotType,
        skillType,
        damage: unit.attackPower * dmgMult,
        blastRadius: unit.blastRadius * radiusMult,
        pierceShield: Boolean(extra.pierceShield),
        color: customColor,
        trailColor: extra.trailColor || "rgba(255,255,255,0.5)",
        trail: [],
        age: 0,
        isMeteorSpawner: Boolean(extra.isMeteorSpawner)
      };
    };

    if (skillType === "aoe") {
      // กระสุนนำวิถีฝนดาวตก: เมื่อตกกระทบจะเรียกฝนดาวตกปูพรมเพิ่มอีกหลายลูก
      this.projectiles.push(
        makeProj(0, 1, 0.75, 0.9, "#fb923c", {
          trailColor: "rgba(251, 146, 60, 0.75)",
          isMeteorSpawner: true
        })
      );
    } else if (shotType === "ss") {
      this.projectiles.push(
        makeProj(0, 1.03, unit.chargeShotMultiplier * 1.15, 1.45, "#f43f5e", {
          pierceShield: true,
          trailColor: "rgba(244, 63, 94, 0.8)"
        })
      );
    } else if (shotType === "shot2") {
      if (unit.shot2Type === "spread") {
        // แตกกระจาย 3 ลูก
        this.projectiles.push(makeProj(-5, 0.96, 0.48, 0.85, "#c084fc", { trailColor: "rgba(192,132,252,0.65)" }));
        this.projectiles.push(makeProj(0, 1.0, 0.52, 0.88, "#e879f9", { trailColor: "rgba(232,121,249,0.65)" }));
        this.projectiles.push(makeProj(5, 1.04, 0.48, 0.85, "#c084fc", { trailColor: "rgba(192,132,252,0.65)" }));
      } else {
        // กระสุนเจาะเกราะแรงสูง (แก้ทาง Shield!)
        this.projectiles.push(
          makeProj(0, 1.02, unit.chargeShotMultiplier * 0.88, 1.12, "#38bdf8", {
            pierceShield: true,
            trailColor: "rgba(56, 189, 248, 0.75)"
          })
        );
      }
    } else {
      // Shot 1 ปกติ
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
    const big = p.shotType === "ss" || p.blastRadius >= 55;
    this.sfx.playExplosion(big);
    this.shakeAmount = Math.max(this.shakeAmount, big ? 16 : 9);

    // 1. ระเบิดพื้นดินแหว่งเป็นหลุม (Destructible Terrain)
    this.terrain.carveCrater(ix, iy, p.blastRadius, true);

    // 2. สร้าง Particles แสงระเบิด
    this.spawnExplosionVFX(ix, iy, p.blastRadius, p.color);

    // 3. ถ้าเป็นสกิล AoE (ฝนดาวตกปูพรม) เรียกอุกกาบาตตกลงมารอบจุดกระทบ
    if (p.isMeteorSpawner) {
      const meteorCount = Math.max(3, Math.min(6, Math.round(shooter?.skillValue || 4)));
      for (let i = 0; i < meteorCount; i++) {
        const offsetX = (i - (meteorCount - 1) / 2) * 58 + (Math.random() - 0.5) * 18;
        this.projectiles.push({
          shooterId: p.shooterId,
          x: Math.max(40, Math.min(WORLD_WIDTH - 40, ix + offsetX)),
          y: -30 - i * 48,
          vx: (Math.random() - 0.5) * 35,
          vy: 280 + Math.random() * 80,
          wind: p.wind * 0.3,
          shotType: "shot2",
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
      this.addFloatingText(ix, iy - 45, "☄️ METEOR SHOWER!", "#fb923c", 20);
    }

    // 4. คำนวณดาเมจและสถานะให้ตัวละครในรัศมีระเบิด
    const hitRadius = p.blastRadius + 30;
    for (const target of this.units) {
      if (!target.alive) continue;
      const dist = Math.hypot(target.x - ix, target.y - 26 - iy);
      if (dist <= hitRadius) {
        const falloff = Math.max(0.32, 1 - dist / (hitRadius * 1.15));
        let dmg = Math.round(p.damage * falloff);

        // เช็กโล่สะท้อน (Shield) + การแก้ทางด้วยกระสุนเจาะเกราะ (Shot 2 / SS)
        if (target.statuses.shieldTurns > 0) {
          if (p.pierceShield) {
            const reduced = Math.round(dmg * 0.85);
            dmg = reduced;
            this.addFloatingText(target.x, target.y - 96, "💥 เจาะเกราะ!", "#38bdf8", 16);
          } else {
            const reducePct = Math.min(75, target.statuses.shieldReducePct || 45);
            const reflected = Math.round(dmg * 0.25);
            dmg = Math.round(dmg * (1 - reducePct / 100));
            if (shooter && shooter.id !== target.id && shooter.alive && reflected > 0) {
              shooter.hp = Math.max(1, shooter.hp - reflected);
              this.addFloatingText(shooter.x, shooter.y - 80, `🛡️ สะท้อน -${reflected}`, "#38bdf8", 16);
            }
          }
        }

        target.hp = Math.max(0, target.hp - dmg);
        target.hurtTimer = 1.15;
        target.reaction = "hurt";
        target.ssCharge = Math.min(100, target.ssCharge + 28);
        this.addFloatingText(target.x, target.y - 68, `-${dmg}`, "#fef08a", big ? 26 : 21);

        // สกิลติดกระสุน (Stun / Slow / Lifesteal)
        if (shooter && target.id !== shooter.id) {
          shooter.ssCharge = Math.min(100, shooter.ssCharge + 34);

          if (p.skillType === "stun") {
            target.statuses.stunTurns = Math.max(1, shooter.skillDuration || 1);
            this.addFloatingText(target.x, target.y - 102, "⚡ STUN!", "#facc15", 18);
          } else if (p.skillType === "slow") {
            target.statuses.slowTurns = Math.max(1, shooter.skillDuration || 2);
            this.addFloatingText(target.x, target.y - 102, "🕸️ SLOW!", "#c084fc", 18);
          } else if (p.skillType === "lifesteal" || shooter.statuses.lifestealActive) {
            const heal = Math.round(dmg * ((shooter.skillValue || 55) / 100));
            shooter.hp = Math.min(shooter.maxHp, shooter.hp + heal);
            this.addFloatingText(shooter.x, shooter.y - 88, `🩸 +${heal} HP`, "#4ade80", 19);
          }

          // เพิ่ม EXP ย่อยทันทีที่ยิงโดนในโหมด Single Player
          if (this.mode === "single" && shooter.team === 0) {
            const { profile, leveledUp } = grantExpToProfile(this.profile, Math.round(dmg * 0.08));
            this.profile = profile;
            if (leveledUp) {
              this.addFloatingText(shooter.x, shooter.y - 115, `⬆️ LEVEL UP ${profile.level}!`, "#fde047", 20);
            }
          }
        }

        // แรงกระแทกนิดหน่อย
        if (target.hp <= 0) {
          target.alive = false;
          this.spawnExplosionVFX(target.x, target.y - 24, 60, "#ef4444");
          this.addFloatingText(target.x, target.y - 80, "💥 K.O.!", "#ef4444", 26);
        }
      }
    }

    if (shooter) shooter.statuses.lifestealActive = false;
  }

  spawnExplosionVFX(x, y, radius, mainColor = "#fb923c") {
    this.particles.push({
      type: "ring",
      x,
      y,
      radius: 8,
      maxRadius: radius * 1.45,
      size: 6,
      color: mainColor,
      life: 0.35,
      maxLife: 0.35
    });
    for (let i = 0; i < 24; i++) {
      const a = Math.random() * Math.PI * 2;
      const spd = 60 + Math.random() * 240;
      this.particles.push({
        type: "dot",
        x,
        y,
        vx: Math.cos(a) * spd,
        vy: Math.sin(a) * spd - 60,
        size: 3 + Math.random() * 6,
        color: i % 3 === 0 ? "#ffffff" : i % 2 === 0 ? mainColor : "#475569",
        life: 0.4 + Math.random() * 0.45,
        maxLife: 0.85
      });
    }
  }

  addFloatingText(x, y, text, color = "#fde047", size = 20) {
    this.floatingTexts.push({
      x,
      y,
      vy: -42,
      text,
      color,
      size,
      life: 1.35,
      maxLife: 1.35
    });
  }

  getBaseReaction(unit) {
    if (unit.hurtTimer > 0) return "hurt";
    if (unit.hp / unit.maxHp <= 0.3) return "low_hp";
    return "idle";
  }

  // =========================================================================
  // Victory / Defeat & End of Turn Sync
  // =========================================================================
  checkVictoryCondition() {
    if (this.phase === "ended") return true;
    const team0Alive = this.units.some((u) => u.team === 0 && u.alive);
    const team1Alive = this.units.some((u) => u.team === 1 && u.alive);

    if (!team0Alive || !team1Alive) {
      const winnerTeam = team0Alive ? 0 : 1;
      if (this.mode === "multiplayer") {
        const myUnit = this.units.find((u) => u.id === this.mp.playerId);
        const won = myUnit && myUnit.team === winnerTeam;
        this.finishBattle(won, winnerTeam);
      } else if (this.mode === "hotseat") {
        this.finishBattle(winnerTeam === 0, winnerTeam);
      } else {
        this.finishBattle(winnerTeam === 0, winnerTeam);
      }
      return true;
    }
    return false;
  }

  async finishBattle(playerWon, winnerTeam = 0) {
    this.phase = "ended";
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

        bonusMsg = `ได้รับ +${expGain} EXP! ${leveledUp ? `⬆️ อัปเป็นเลเวล ${profile.level}!` : ""} ${
          canPromote ? "✨ พร้อมอัปคลาสยานขั้นสูงที่หน้า Lobby แล้ว!" : ""
        }`;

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
        bonusMsg = "ได้รับ +25 EXP ปลอบใจ ลองปรับองศาและใช้สกิลแก้ทางดูนะ!";
      }
    } else if (this.mode === "hotseat") {
      bonusMsg = winnerTeam === 0 ? "ผู้เล่น 1 (ซ้าย) เป็นฝ่ายชนะ!" : "ผู้เล่น 2 (ขวา) เป็นฝ่ายชนะ!";
    } else if (this.mode === "multiplayer") {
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
          ? `🏆 TEAM ${winnerTeam + 1} VICTORY!`
          : playerWon
          ? "🏆 VICTORY!"
          : "💀 DEFEAT";
    }
    if (desc) desc.textContent = bonusMsg;
    if (nextBtn) {
      nextBtn.textContent =
        this.mode === "single" && playerWon ? `ลุย Stage ${this.currentStage + 1} ต่อ ▶` : "เล่นอีกครั้ง";
      nextBtn.classList.toggle("hidden", this.mode === "multiplayer");
    }
    modal?.classList.remove("hidden");
  }

  advanceTurn() {
    const prev = this.getActiveUnit();
    if (prev) {
      // ลดสถานะ Stun / Slow หลังจบเทิร์นของตัวเอง
      if (prev.statuses.stunTurns > 0) prev.statuses.stunTurns--;
      if (prev.statuses.slowTurns > 0) prev.statuses.slowTurns--;
    }

    const nextIndex = (this.turnIndex + 1) % this.turnOrder.length;
    const nextWind = this.randomWind();

    // ถ้าเป็น Multiplayer เฉพาะผู้ที่ยิงในเทิร์นนี้เป็นคน commit ผลขึ้น Firebase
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
  // Main Update & Render Loop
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
    if (this.shakeAmount > 0) {
      this.shakeAmount = Math.max(0, this.shakeAmount - dt * 36);
    }

    // 1. แรงโน้มถ่วงให้ตัวละครร่วงลงหลุมระเบิด (Destructible Terrain Gravity)
    for (const u of this.units) {
      if (!u.alive) continue;
      if (u.hurtTimer > 0) {
        u.hurtTimer = Math.max(0, u.hurtTimer - dt);
      }
      if (!this.isCharging || this.getActiveUnit()?.id !== u.id) {
        u.reaction = this.getBaseReaction(u);
      }

      if (!this.terrain.isSolid(u.x, u.y + 1)) {
        u.vy += GRAVITY * dt;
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

        // ตกเหว (Ring-Out K.O.)
        if (u.y > WORLD_HEIGHT + 34) {
          u.hp = 0;
          u.alive = false;
          this.addFloatingText(u.x, WORLD_HEIGHT - 30, "🌊 FALL K.O.!", "#38bdf8", 24);
        }
      } else {
        u.vy = 0;
        u.slopeAngle = this.terrain.getSlopeAngle(u.x, u.y);
      }
    }

    // 2. การควบคุมของผู้เล่นในช่วงเล็ง (Aim Phase)
    const active = this.getActiveUnit();
    if (this.phase === "aim" && active && active.alive) {
      this.turnTimer -= dt;
      if (this.turnTimer <= 0 && active.isLocalControl) {
        this.addFloatingText(active.x, active.y - 88, "⏰ หมดเวลา!", "#f43f5e", 18);
        this.advanceTurn();
      }

      if (active.isLocalControl) {
        const stunned = active.statuses.stunTurns > 0;
        let changed = false;

        if (!stunned) {
          if (this.holdInput.left && active.moveFuel > 0) {
            active.facing = -1;
            const res = this.terrain.tryMoveHorizontal(active.x, active.y, -92 * dt);
            if (res.moved) {
              active.x = res.x;
              active.y = res.y;
              active.moveFuel = Math.max(0, active.moveFuel - 72 * dt);
              changed = true;
            }
          }
          if (this.holdInput.right && active.moveFuel > 0) {
            active.facing = 1;
            const res = this.terrain.tryMoveHorizontal(active.x, active.y, 92 * dt);
            if (res.moved) {
              active.x = res.x;
              active.y = res.y;
              active.moveFuel = Math.max(0, active.moveFuel - 72 * dt);
              changed = true;
            }
          }
          if (this.holdInput.angleUp) {
            active.angle = Math.min(86, active.angle + 48 * dt);
            changed = true;
          }
          if (this.holdInput.angleDown) {
            active.angle = Math.max(5, active.angle - 48 * dt);
            changed = true;
          }
        }

        // เกจชาร์จแรงยิงแบบกดค้างแล้วปล่อย (ถ้าติด Slow เกจจะวิ่งเร็วขึ้น 1.75 เท่า!)
        if (this.isCharging) {
          active.reaction = "charging";
          const speed = active.statuses.slowTurns > 0 ? 1.65 : 0.92;
          this.chargeRatio += this.chargeDir * speed * dt;
          if (this.chargeRatio >= 1) {
            this.chargeRatio = 1;
            this.chargeDir = -1;
          } else if (this.chargeRatio <= 0.08) {
            this.chargeRatio = 0.08;
            this.chargeDir = 1;
          }
        }

        // ซิงก์ตำแหน่ง/องศา/สีหน้าขึ้น Firebase แบบ Throttle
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

    // 3. อัปเดตกระสุนทั้งหมด (Projectiles)
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const p = this.projectiles[i];
      p.age += dt;
      p.vx += p.wind * WIND_ACCEL_SCALE * dt;
      p.vy += GRAVITY * dt;

      const subSteps = 4;
      let hit = false;
      for (let s = 0; s < subSteps; s++) {
        p.x += (p.vx * dt) / subSteps;
        p.y += (p.vy * dt) / subSteps;

        // ตรวจการชนตัวละคร (หลังพ้นปากกระบอก 0.08s)
        if (p.age > 0.08) {
          for (const u of this.units) {
            if (!u.alive) continue;
            if (u.id === p.shooterId && p.age < 0.25) continue;
            if (Math.hypot(p.x - u.x, p.y - (u.y - 28)) < 26) {
              hit = true;
              break;
            }
          }
        }

        // ตรวจการชนพื้นดิน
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

    // เมื่อกระสุนทั้งหมดระเบิดจบ รอให้ตัวละครตกหลุมนิ่งแล้วเปลี่ยนเทิร์น
    if (this.phase === "firing" && this.projectiles.length === 0) {
      this.phase = "resolving";
      this.pendingResolveTimer = 0.85;
    } else if (this.phase === "resolving") {
      this.pendingResolveTimer -= dt;
      if (this.pendingResolveTimer <= 0) {
        if (!this.checkVictoryCondition()) {
          this.advanceTurn();
        }
      }
    }

    // 4. อัปเดต Particles & Floating Texts
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const pt = this.particles[i];
      pt.life -= dt;
      if (pt.life <= 0) {
        this.particles.splice(i, 1);
        continue;
      }
      if (pt.type === "ring") {
        pt.radius += ((pt.maxRadius - pt.radius) * dt) * 10;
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

    // แสดงเส้นวิถีโค้ง (Trajectory Preview) ให้ผู้เล่นเล็ง
    if (this.phase === "aim" && active && active.alive && active.isLocalControl) {
      const previewPower = this.isCharging ? this.chargeRatio : this.lastPowerRatio;
      trajectoryPoints = simulateTrajectory({
        startX: active.x + active.facing * 26,
        startY: active.y - 30,
        angleDeg: active.angle,
        facing: active.facing,
        powerRatio: previewPower,
        wind: this.wind,
        steps: this.isCharging ? 28 : 16
      });
    }

    this.renderer.render({
      terrain: this.terrain,
      units: this.units,
      activeUnitId: active?.id,
      projectiles: this.projectiles,
      particles: this.particles,
      floatingTexts: this.floatingTexts,
      trajectoryPoints,
      wind: this.wind,
      time: this.time,
      shakeAmount: this.shakeAmount,
      chargeRatio: this.isCharging ? this.chargeRatio : 0,
      lastPowerRatio: this.lastPowerRatio
    });
  }

  updateBattleHUD() {
    const active = this.getActiveUnit();
    const windText = document.getElementById("hud-wind-text");
    const windArrow = document.getElementById("hud-wind-arrow");
    const turnText = document.getElementById("hud-turn-text");
    const timerText = document.getElementById("hud-timer-text");
    const angleText = document.getElementById("hud-angle-val");
    const fuelFill = document.getElementById("hud-fuel-fill");
    const powerFill = document.getElementById("hud-power-fill");
    const powerMarker = document.getElementById("hud-power-last");
    const ssBtn = document.getElementById("btn-shot-ss");
    const skillBtn = document.getElementById("btn-use-skill");
    const cleanseBtn = document.getElementById("btn-use-cleanse");

    if (windText) {
      windText.textContent = this.wind === 0 ? "CALM 0" : `${Math.abs(this.wind)}`;
    }
    if (windArrow) {
      windArrow.textContent = this.wind === 0 ? "•" : this.wind > 0 ? "➜" : "⬅";
      windArrow.style.color = Math.abs(this.wind) >= 7 ? "#f43f5e" : "#38bdf8";
    }
    if (turnText && active) {
      turnText.textContent = active.isLocalControl ? `เทิร์นของคุณ (${active.name})` : `เทิร์นของ ${active.name}`;
    }
    if (timerText) {
      timerText.textContent = `${Math.max(0, Math.ceil(this.turnTimer))}s`;
    }

    if (active) {
      if (angleText) angleText.textContent = `${Math.round(active.angle)}°`;
      if (fuelFill) {
        fuelFill.style.width = `${Math.max(0, Math.min(100, (active.moveFuel / active.maxFuel) * 100))}%`;
      }
      if (ssBtn) {
        const ready = active.ssCharge >= 100;
        ssBtn.disabled = !ready || !active.isLocalControl;
        ssBtn.textContent = ready ? "SS READY!" : `SS ${Math.round(active.ssCharge)}%`;
        ssBtn.classList.toggle("active", this.selectedShot === "ss");
      }
      if (skillBtn) {
        const meta = SKILLS_META[active.skillType] || SKILLS_META.shield;
        const onCd = active.skillCooldownLeft > 0;
        skillBtn.disabled = onCd || !active.isLocalControl || this.phase !== "aim";
        skillBtn.classList.toggle("active", this.skillArmed);
        skillBtn.innerHTML = onCd
          ? `${meta.icon} CD ${active.skillCooldownLeft}`
          : `${meta.icon} ${meta.shortName}`;
      }
      if (cleanseBtn) {
        const hasDebuff = active.statuses.stunTurns > 0 || active.statuses.slowTurns > 0;
        cleanseBtn.classList.toggle("hidden", !hasDebuff || !active.isLocalControl);
      }
    }

    if (powerFill) {
      const pct = this.isCharging ? this.chargeRatio * 100 : 0;
      powerFill.style.width = `${pct.toFixed(1)}%`;
    }
    if (powerMarker) {
      powerMarker.style.left = `${(this.lastPowerRatio * 100).toFixed(1)}%`;
    }

    document.getElementById("btn-shot-1")?.classList.toggle("active", this.selectedShot === "shot1");
    document.getElementById("btn-shot-2")?.classList.toggle("active", this.selectedShot === "shot2");
  }

  // =========================================================================
  // Mobile-First Touch Controls + Canvas Drag Aim + Keyboard
  // =========================================================================
  bindBattleControls() {
    const bindHold = (id, key) => {
      const el = document.getElementById(id);
      if (!el) return;
      const start = (e) => {
        e.preventDefault();
        this.holdInput[key] = true;
      };
      const end = (e) => {
        e.preventDefault();
        this.holdInput[key] = false;
      };
      el.addEventListener("pointerdown", start);
      el.addEventListener("pointerup", end);
      el.addEventListener("pointerleave", end);
      el.addEventListener("pointercancel", end);
    };

    bindHold("btn-move-left", "left");
    bindHold("btn-move-right", "right");
    bindHold("btn-angle-up", "angleUp");
    bindHold("btn-angle-down", "angleDown");

    // ปุ่มกดค้างชาร์จแรงยิง (FIRE / CHARGE)
    const fireBtn = document.getElementById("btn-fire-charge");
    const beginCharge = (e) => {
      if (e) e.preventDefault();
      const active = this.getActiveUnit();
      if (!active || !active.isLocalControl || this.phase !== "aim") return;
      this.isCharging = true;
      this.chargeRatio = 0.1;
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

      let skillToFire = null;
      if (this.skillArmed && active.skillCooldownLeft <= 0) {
        skillToFire = active.skillType;
        active.skillCooldownLeft = active.skillCooldownMax;
        if (skillToFire === "lifesteal") active.statuses.lifestealActive = true;
        this.skillArmed = false;
      }

      active.reaction = this.getBaseReaction(active);
      this.fireUnitWeapon(active, this.chargeRatio, this.selectedShot, skillToFire);
    };

    if (fireBtn) {
      fireBtn.addEventListener("pointerdown", beginCharge);
      fireBtn.addEventListener("pointerup", releaseCharge);
      fireBtn.addEventListener("pointercancel", releaseCharge);
    }

    // ปุ่มเลือกกระสุน Shot 1 / Shot 2 / SS
    document.getElementById("btn-shot-1")?.addEventListener("click", () => {
      this.selectedShot = "shot1";
      this.updateBattleHUD();
    });
    document.getElementById("btn-shot-2")?.addEventListener("click", () => {
      this.selectedShot = "shot2";
      this.updateBattleHUD();
    });
    document.getElementById("btn-shot-ss")?.addEventListener("click", () => {
      const active = this.getActiveUnit();
      if (active && active.ssCharge >= 100) {
        this.selectedShot = "ss";
        this.updateBattleHUD();
      }
    });

    // ปุ่มสกิลพิเศษ (5 รูปแบบ)
    document.getElementById("btn-use-skill")?.addEventListener("click", () => {
      const active = this.getActiveUnit();
      if (!active || !active.isLocalControl || this.phase !== "aim" || active.skillCooldownLeft > 0) return;

      if (active.skillType === "shield") {
        this.activateSelfSkill(active);
      } else {
        this.skillArmed = !this.skillArmed;
        const meta = SKILLS_META[active.skillType];
        if (this.skillArmed) {
          this.sfx.playSkill();
          this.showToast(`${meta.icon} เปิดใช้งาน ${meta.name} สำหรับนัดถัดไป!`);
        }
        this.updateBattleHUD();
      }
    });

    document.getElementById("btn-use-cleanse")?.addEventListener("click", () => {
      this.handleCleanseAction();
    });

    // ลากนิ้วบนจอ Canvas เพื่อปรับองศาเล็งโดยตรง (Mobile-Friendly Direct Aim)
    const updateAimFromClientPoint = (clientX, clientY) => {
      const active = this.getActiveUnit();
      if (!active || !active.isLocalControl || this.phase !== "aim" || active.statuses.stunTurns > 0) return;
      const rect = this.canvas.getBoundingClientRect();
      const wx = ((clientX - rect.left) / rect.width) * WORLD_WIDTH;
      const wy = ((clientY - rect.top) / rect.height) * WORLD_HEIGHT;
      const dx = wx - active.x;
      const dy = active.y - 24 - wy;
      if (Math.hypot(dx, dy) < 12) return;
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

    // Keyboard Support สำหรับ Desktop (A/D เดิน, W/S องศา, Space ชาร์จ/ยิง, 1/2/3 กระสุน, Q สกิล)
    window.addEventListener("keydown", (e) => {
      if (this.mode === "lobby" || e.target.tagName === "INPUT") return;
      if (e.code === "ArrowLeft" || e.code === "KeyA") this.holdInput.left = true;
      if (e.code === "ArrowRight" || e.code === "KeyD") this.holdInput.right = true;
      if (e.code === "ArrowUp" || e.code === "KeyW") this.holdInput.angleUp = true;
      if (e.code === "ArrowDown" || e.code === "KeyS") this.holdInput.angleDown = true;
      if (e.code === "Digit1") {
        this.selectedShot = "shot1";
        this.updateBattleHUD();
      }
      if (e.code === "Digit2") {
        this.selectedShot = "shot2";
        this.updateBattleHUD();
      }
      if (e.code === "Digit3") {
        const active = this.getActiveUnit();
        if (active && active.ssCharge >= 100) {
          this.selectedShot = "ss";
          this.updateBattleHUD();
        }
      }
      if (e.code === "KeyQ") {
        document.getElementById("btn-use-skill")?.click();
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
    this._toastTimer = setTimeout(() => el.classList.add("hidden"), 3200);
  }
}

window.addEventListener("DOMContentLoaded", () => {
  window.__chibiGunbound = new ChibiGunboundApp();
});
