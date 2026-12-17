/**
 * Chibi Fighter (นักสู้โรงเรียนเดียว) — Main Game Controller
 * -----------------------------------------------------------
 * - แนวเดินต่อสู้ 2.5D Beat-'em-up ผ่านด่านเป็นเวฟต่อเนื่อง (ไม่ใช่ turn-based)
 * - 4 ตัวละครเริ่มต้น (นักเรียนชาย, นักเรียนหญิง, กระเทย, ทอม) + 3 คลาส + ตรวจชื่อในฐานข้อมูล
 * - หยิบของในฉากโยนใส่กัน (เก้าอี้/โต๊ะ/ถังขยะ), ไอเทมดรอป, มินิบอส & บอส
 * - รองรับเล่นคนเดียวและออนไลน์สูงสุด 4 คน/ห้อง ผ่าน Firebase RTDB
 * - Virtual Joystick (Pointer Events + pointer capture + rAF + deadzone)
 */

import { db, isFirebaseConfigured, onValue, ref } from "./firebase-config.js";
import {
  ARCHETYPES,
  SKILLS_META,
  createDefaultHeadDataUrl,
  expNeededForLevel,
  grantExpToProfile,
  isPlayerNameAllowed,
  loadGameCatalog,
  loadGameSettings,
  loadPlayerProfile,
  mergeGameSettings,
  savePlayerProfile
} from "./game-data.js";
import { HeadStudioController, loadActiveReactionHeads, loadSinglePlayerHeadUrl } from "./head-studio.js";
import {
  MultiplayerManager,
  MAX_ROOM_PLAYERS,
  fetchLeaderboard,
  submitLeaderboardEntry
} from "./multiplayer.js";
import {
  ARENA_WIDTH,
  FLOOR_Y_MAX,
  FLOOR_Y_MIN,
  checkBeltHit,
  clampToArena,
  findNearestThrowableProp,
  resolvePropObstacles,
  stepEnemyAI,
  stepThrownProp,
  stepVerticalJump
} from "./physics.js";
import { GameRenderer, drawLayeredChibi, renderPortraitDisplay } from "./renderer.js";

class ChibiFighterApp {
  constructor() {
    this.catalog = null;
    this.settings = null;
    this.profile = loadPlayerProfile();
    this.mp = new MultiplayerManager();
    this.renderer = null;
    this.headStudio = null;

    this.selectedArchetype = "boy";
    this.lobbyRafId = null;
    this.soundEnabled = true;
    this.audioCtx = null;
    this.bgmAudio = null;
    this.ambientAudio = null;

    this.keys = new Set();
    this.joyInput = { x: 0, y: 0, active: false, pointerId: null };
    this.battleActive = false;
    this.isOnlineMatch = false;
    this.lastFrameTime = 0;
    this.rafId = null;
    this.lastSyncAt = 0;
    this.lastHostWorldSyncAt = 0;
    this.processedClientActions = {};

    this.state = {
      stage: 1,
      wave: 1,
      maxWaves: 3,
      score: 0,
      background: null,
      players: [],
      enemies: [],
      props: [],
      itemDrops: [],
      effects: [],
      projectiles: [],
      floatingTexts: [],
      nearPropId: null,
      weather: { type: "none", windForce: 0, damage: 30, slowPct: 0 },
      meteors: [],
      lastMeteorAt: 0,
      demonActive: false,
      demonTraps: [],
      lastDemonAt: 0
    };

    this.init();
  }

  async init() {
    this.bindUI();
    this.initVirtualJoystick();
    this.initHeadStudio();

    const badge = document.getElementById("firebase-status-badge");
    if (badge) {
      badge.textContent = isFirebaseConfigured ? "🟢 Firebase Connected" : "🟡 Local Fallback";
    }

    this.catalog = await loadGameCatalog();
    this.settings = await loadGameSettings();

    if (db) {
      onValue(ref(db, "game_data/settings"), (snap) => {
        this.settings = mergeGameSettings(snap.exists() ? snap.val() : null);
        const allowHeadUpload = this.settings?.allowCustomHeadUpload !== false;
        document.getElementById("btn-open-head-studio")?.classList.toggle("hidden", !allowHeadUpload);
        if (!allowHeadUpload) {
          this.headStudio?.close();
        }
        if (!this.battleActive) {
          this.renderLobbyPreview();
        }
      });
    }

    const savedClass = this.catalog.players[this.profile.selectedClassId];
    if (savedClass?.archetype) {
      this.selectedArchetype = savedClass.archetype;
    }

    this.renderLobby();
    this.startLobbyPreviewLoop();
    this.refreshLeaderboard();
    this.refreshOpenRooms();
  }

  startLobbyPreviewLoop() {
    if (this.lobbyRafId) return;
    const tick = () => {
      if (!this.battleActive) {
        this.renderLobbyPreview();
      }
      this.lobbyRafId = requestAnimationFrame(tick);
    };
    this.lobbyRafId = requestAnimationFrame(tick);
  }

  initHeadStudio() {
    this.headStudio = new HeadStudioController(() => {
      this.renderLobbyPreview();
      this.showToast("บันทึกหัวจิบิเรียบร้อย!");
    });
  }

  bindUI() {
    // Portrait Dismiss & Fullscreen + Landscape Lock
    document.getElementById("btn-dismiss-portrait")?.addEventListener("click", () => {
      document.getElementById("portrait-guide-banner")?.classList.add("hidden");
    });

    const lockLandscapeFullscreen = async (toggleIfActive = true) => {
      try {
        if (!document.fullscreenElement) {
          await document.documentElement.requestFullscreen?.();
          if (screen.orientation?.lock) {
            await screen.orientation.lock("landscape").catch(() => {});
          }
        } else if (toggleIfActive) {
          await document.exitFullscreen?.();
        }
      } catch {
        // ignore if browser blocks programmatic fullscreen
      }
    };
    this.lockLandscapeFullscreen = lockLandscapeFullscreen;

    document.getElementById("btn-request-fullscreen")?.addEventListener("click", () => lockLandscapeFullscreen(false));
    document.getElementById("btn-lobby-fullscreen")?.addEventListener("click", () => lockLandscapeFullscreen(true));
    document.getElementById("btn-fullscreen-hud")?.addEventListener("click", () => lockLandscapeFullscreen(true));

    // ป้องกันการซูมหน้าจอจากการแตะรัว (Double-tap) หรือจีบนิ้ว (Pinch-zoom) บนมือถือ
    let lastTouchEndAt = 0;
    document.addEventListener(
      "touchend",
      (e) => {
        const now = Date.now();
        if (now - lastTouchEndAt <= 320 && (this.battleActive || e.target.closest?.(".battle-screen, button"))) {
          e.preventDefault();
        }
        lastTouchEndAt = now;
      },
      { passive: false }
    );
    document.addEventListener("gesturestart", (e) => e.preventDefault(), { passive: false });
    document.addEventListener("gesturechange", (e) => e.preventDefault(), { passive: false });
    document.addEventListener(
      "touchmove",
      (e) => {
        if (this.battleActive && e.touches.length > 1) {
          e.preventDefault();
        }
      },
      { passive: false }
    );

    // Lobby Tabs
    document.querySelectorAll("[data-lobby-tab]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const tab = btn.dataset.lobbyTab;
        document.querySelectorAll("[data-lobby-tab]").forEach((b) => b.classList.toggle("active", b === btn));
        document.getElementById("panel-play")?.classList.toggle("hidden", tab !== "play");
        document.getElementById("panel-multi")?.classList.toggle("hidden", tab !== "multi");
        if (tab === "multi") this.refreshOpenRooms();
      });
    });

    // Player Name Input -> Real-time DB Allow Check
    const nameInput = document.getElementById("pilot-name-input");
    if (nameInput) {
      nameInput.value = this.profile.name || "";
      nameInput.addEventListener("input", () => {
        this.profile.name = nameInput.value.trim();
        savePlayerProfile(this.profile);
        this.updateNameAuthUI();
      });
    }

    document.getElementById("btn-open-head-studio")?.addEventListener("click", () => {
      if (this.settings?.allowCustomHeadUpload === false) {
        this.showToast("แอดมินปิดการใช้งานแทรกรูปภาพชั่วคราว");
        return;
      }
      this.headStudio?.open();
    });

    document.getElementById("btn-promote-class")?.addEventListener("click", () => {
      this.tryManualPromote();
    });

    document.getElementById("btn-start-campaign")?.addEventListener("click", () => {
      this.startSinglePlayerStage(this.profile.stage || 1);
    });

    document.getElementById("btn-refresh-lb")?.addEventListener("click", () => this.refreshLeaderboard());

    // Multiplayer
    document.getElementById("btn-create-room")?.addEventListener("click", () => this.handleCreateRoom());
    document.getElementById("btn-join-room")?.addEventListener("click", () => {
      const code = document.getElementById("join-room-code")?.value || "";
      this.handleJoinRoom(code);
    });
    document.getElementById("btn-room-leave")?.addEventListener("click", () => this.handleLeaveRoom());
    document.getElementById("btn-room-start")?.addEventListener("click", () => {
      this.mp.startMatch(this.profile.stage || 1);
    });

    // Battle HUD Buttons
    document.getElementById("btn-toggle-sound")?.addEventListener("click", (e) => {
      this.soundEnabled = !this.soundEnabled;
      e.currentTarget.textContent = this.soundEnabled ? "🔊" : "🔇";
      if (!this.soundEnabled) {
        this.bgmAudio?.pause();
        this.ambientAudio?.pause();
      } else {
        this.bgmAudio?.play().catch(() => {});
        this.ambientAudio?.play().catch(() => {});
      }
    });
    document.getElementById("btn-exit-battle")?.addEventListener("click", () => this.exitBattleToLobby());

    const atkBtn = document.getElementById("btn-act-attack");
    atkBtn?.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      atkBtn.setPointerCapture?.(e.pointerId);
      this.handleAttackPress();
    });
    atkBtn?.addEventListener("pointerup", (e) => {
      e.preventDefault();
      this.handleAttackRelease();
    });
    atkBtn?.addEventListener("pointercancel", () => {
      this.handleAttackRelease();
    });
    document.getElementById("btn-act-skill")?.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      this.triggerPlayerSkill();
    });

    // Result Modal
    document.getElementById("btn-result-next")?.addEventListener("click", () => {
      document.getElementById("battle-result-modal")?.classList.add("hidden");
      const nextStage = (this.state.stage || 1) + 1;
      this.profile.stage = nextStage;
      savePlayerProfile(this.profile);
      this.startSinglePlayerStage(nextStage);
    });
    document.getElementById("btn-result-lobby")?.addEventListener("click", () => {
      document.getElementById("battle-result-modal")?.classList.add("hidden");
      this.exitBattleToLobby();
    });

    // Keyboard Controls
    window.addEventListener("keydown", (e) => {
      if (!this.battleActive) return;
      const k = e.key.toLowerCase();
      this.keys.add(k);
      if (k === " " || k === "k") {
        e.preventDefault();
        this.triggerPlayerJump();
      } else if ((k === "j" || k === "z") && !e.repeat) {
        this.handleAttackPress();
      } else if (k === "q" || k === "u") {
        this.triggerPlayerSkill();
      }
    });
    window.addEventListener("keyup", (e) => {
      const k = e.key.toLowerCase();
      this.keys.delete(k);
      if (this.battleActive && (k === "j" || k === "z")) {
        this.handleAttackRelease();
      }
    });

    window.addEventListener("resize", () => this.renderer?.resize());
  }

  /**
   * Virtual Joystick ลื่นไหล (Pointer Events + pointer capture + deadzone + rAF)
   */
  initVirtualJoystick() {
    const pad = document.getElementById("virtual-joystick");
    const knob = document.getElementById("joystick-knob");
    if (!pad || !knob) return;

    const maxRadius = 38;
    const deadzone = 0.14;

    const updateKnob = (clientX, clientY) => {
      const rect = pad.getBoundingClientRect();
      const cx = rect.left + rect.width / 2;
      const cy = rect.top + rect.height / 2;
      let dx = clientX - cx;
      let dy = clientY - cy;
      const dist = Math.hypot(dx, dy);
      if (dist > maxRadius) {
        dx = (dx / dist) * maxRadius;
        dy = (dy / dist) * maxRadius;
      }
      knob.style.transform = `translate3d(${dx}px, ${dy}px, 0)`;

      const nx = dx / maxRadius;
      const ny = dy / maxRadius;
      this.joyInput.x = Math.abs(nx) < deadzone ? 0 : nx;
      this.joyInput.y = Math.abs(ny) < deadzone ? 0 : ny;

      // ดันจอยสติ๊กขึ้น (หรือเฉียงบน) เพื่อกระโดดข้ามไปข้างหน้า
      if (ny < -0.52 && this.battleActive) {
        this.triggerPlayerJump();
      }
    };

    const resetKnob = () => {
      this.joyInput.active = false;
      this.joyInput.pointerId = null;
      this.joyInput.x = 0;
      this.joyInput.y = 0;
      knob.style.transform = "translate3d(0px, 0px, 0)";
    };

    pad.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      this.joyInput.active = true;
      this.joyInput.pointerId = e.pointerId;
      pad.setPointerCapture?.(e.pointerId);
      updateKnob(e.clientX, e.clientY);
    });

    pad.addEventListener("pointermove", (e) => {
      if (!this.joyInput.active || e.pointerId !== this.joyInput.pointerId) return;
      e.preventDefault();
      updateKnob(e.clientX, e.clientY);
    });

    pad.addEventListener("pointerup", (e) => {
      if (e.pointerId === this.joyInput.pointerId) resetKnob();
    });
    pad.addEventListener("pointercancel", (e) => {
      if (e.pointerId === this.joyInput.pointerId) resetKnob();
    });
  }

  getActiveClassForArchetype(archetypeId) {
    const all = Object.values(this.catalog?.players || {}).filter((p) => p.archetype === archetypeId);
    all.sort((a, b) => (a.classTier || 1) - (b.classTier || 1));
    if (!all.length) return Object.values(this.catalog?.players || {})[0];

    const saved = this.catalog.players[this.profile.selectedClassId];
    if (saved && saved.archetype === archetypeId && this.profile.level >= (saved.unlockLevel || 1)) {
      return saved;
    }
    // เลือกคลาสสูงสุดที่เลเวลถึงโดยอัตโนมัติ หรือคลาส 1
    let best = all[0];
    for (const cls of all) {
      if (this.profile.level >= (cls.unlockLevel || 1)) {
        best = cls;
      }
    }
    return best;
  }

  renderLobby() {
    if (!this.catalog) return;
    const cls = this.getActiveClassForArchetype(this.selectedArchetype);
    if (cls) {
      this.profile.selectedClassId = cls.id;
      savePlayerProfile(this.profile);
    }

    // Level & EXP
    const need = expNeededForLevel(this.profile.level);
    const pct = Math.min(100, Math.round((this.profile.exp / need) * 100));
    document.getElementById("pilot-level-text").textContent = `LV.${this.profile.level}`;
    document.getElementById("pilot-exp-fill").style.width = `${pct}%`;
    document.getElementById("pilot-exp-text").textContent = `EXP ${this.profile.exp} / ${need}`;

    // Class Info
    document.getElementById("pilot-class-name").textContent = `${cls?.name || ""} (คลาส ${cls?.classTier || 1}/3)`;
    const statsEl = document.getElementById("pilot-mobile-stats");
    if (statsEl && cls) {
      statsEl.innerHTML = `
        <span class="stat-chip">❤️ HP ${cls.hp}</span>
        <span class="stat-chip">👊 ATK ${cls.atk}</span>
        <span class="stat-chip">👟 SPD ${cls.speed}</span>
        <span class="stat-chip">⚡ ${cls.skillName || "สกิล"}</span>
      `;
    }

    // Promote button
    const promoteBtn = document.getElementById("btn-promote-class");
    if (promoteBtn && cls?.nextClassId && this.profile.level >= (cls.promoteLevel || 99)) {
      promoteBtn.classList.remove("hidden");
    } else {
      promoteBtn?.classList.add("hidden");
    }

    // 4 Starter Archetype Cards
    const listEl = document.getElementById("mobile-selector-list");
    if (listEl) {
      listEl.innerHTML = ARCHETYPES.map((arch) => {
        const activeCls = this.getActiveClassForArchetype(arch.id);
        const isSel = this.selectedArchetype === arch.id;
        return `
          <button type="button" class="starter-card ${isSel ? "active" : ""}" data-arch="${arch.id}">
            <span class="s-ico">${arch.icon}</span>
            <span class="s-meta">
              <strong>${arch.label}</strong>
              <small>คลาส ${activeCls?.classTier || 1}/3 • ${activeCls?.name || ""}</small>
            </span>
          </button>
        `;
      }).join("");

      listEl.querySelectorAll("[data-arch]").forEach((btn) => {
        btn.addEventListener("click", () => {
          this.selectedArchetype = btn.dataset.arch;
          const nextCls = this.getActiveClassForArchetype(this.selectedArchetype);
          if (nextCls) this.profile.selectedClassId = nextCls.id;
          savePlayerProfile(this.profile);
          this.renderLobby();
        });
      });
    }

    // Stage Banner
    const bgs = Object.values(this.catalog.backgrounds || {}).sort((a, b) => (a.stage || 1) - (b.stage || 1));
    const curStage = this.profile.stage || 1;
    const bg = bgs[(curStage - 1) % Math.max(1, bgs.length)];
    document.getElementById("campaign-progress-badge").textContent = `STAGE #${curStage} • ${bg?.waveCount || 3} เวฟ`;
    document.getElementById("campaign-boss-title").textContent = bg?.name || "หน้าประตูโรงเรียนเดียว";

    this.updateNameAuthUI();
    const allowHeadUpload = this.settings?.allowCustomHeadUpload !== false;
    document.getElementById("btn-open-head-studio")?.classList.toggle("hidden", !allowHeadUpload);
    if (!allowHeadUpload) {
      this.headStudio?.close();
    }
    this.renderLobbyPreview();
  }

  updateNameAuthUI() {
    const cls = this.catalog?.players?.[this.profile.selectedClassId];
    const allowed = isPlayerNameAllowed(cls, this.profile.name);
    const statusEl = document.getElementById("name-auth-status");
    const startBtn = document.getElementById("btn-start-campaign");
    const createBtn = document.getElementById("btn-create-room");

    if (statusEl) {
      if (!this.profile.name) {
        statusEl.className = "name-auth-status denied";
        statusEl.textContent = "⚠️ กรุณาใส่ชื่อผู้เล่นเพื่อตรวจสอบสิทธิ์";
      } else if (allowed) {
        statusEl.className = "name-auth-status ok";
        statusEl.textContent = `✅ ชื่อ "${this.profile.name}" ได้รับอนุญาตใช้งานตัวละครนี้`;
      } else {
        statusEl.className = "name-auth-status denied";
        statusEl.textContent = `⛔ ชื่อ "${this.profile.name}" ไม่อยู่ในรายชื่อที่อนุญาตของตัวละครนี้`;
      }
    }
    if (startBtn) startBtn.disabled = !allowed;
    if (createBtn) createBtn.disabled = !allowed;
    return allowed;
  }

  getEffectiveHeadUrl() {
    if (this.settings?.allowCustomHeadUpload === false) {
      return createDefaultHeadDataUrl({ mood: "idle", accessory: "goggles" });
    }
    return loadSinglePlayerHeadUrl();
  }

  renderLobbyPreview() {
    const canvas = document.getElementById("lobby-preview-canvas");
    if (!canvas || !this.catalog) return;
    const ctx = canvas.getContext("2d");
    const cls = this.catalog.players[this.profile.selectedClassId];
    const headUrl = this.getEffectiveHeadUrl();

    const nowSec = performance.now() / 1000;
    const cycle = ["walk", "attack", "hurt"];
    const st = cycle[Math.floor(nowSec / 1.8) % cycle.length];

    ctx.clearRect(0, 0, canvas.width, canvas.height);
    drawLayeredChibi(ctx, {
      x: canvas.width / 2,
      y: canvas.height - 24,
      facing: 1,
      bodyUrl: cls?.bodyUrl || "",
      sprites: cls?.sprites || null,
      actionState: st,
      isMoving: st === "walk",
      attackAnimTimer: st === "attack" ? 0.2 : 0,
      hurtTimer: st === "hurt" ? 0.2 : 0,
      headUrl,
      headTransform: cls?.headTransform,
      scale: (cls?.scale || 1) * 1.25,
      time: nowSec
    });
  }

  tryManualPromote() {
    const cls = this.catalog?.players?.[this.profile.selectedClassId];
    if (!cls?.nextClassId || this.profile.level < (cls.promoteLevel || 99)) return;
    const nextCls = this.catalog.players[cls.nextClassId];
    if (!nextCls) return;
    this.profile.selectedClassId = nextCls.id;
    savePlayerProfile(this.profile);
    this.playTone(680, 0.14);
    this.showToast(`✨ อัปคลาสเป็น ${nextCls.name} สำเร็จ!`);
    this.renderLobby();
  }

  // =====================================================================
  // MULTIPLAYER (MAX 4 PLAYERS) & LEADERBOARD
  // =====================================================================
  async refreshLeaderboard() {
    const listEl = document.getElementById("leaderboard-list");
    if (!listEl) return;
    const rows = await fetchLeaderboard(10);
    if (!rows.length) {
      listEl.innerHTML = `<div class="muted-msg">ยังไม่มีสถิติ — ลุยด่านแรกเพื่อขึ้นทำเนียบได้เลย!</div>`;
      return;
    }
    listEl.innerHTML = rows
      .map(
        (r, i) => `
      <div class="lb-row">
        <span><strong>#${i + 1}</strong> ${r.name || "นักสู้"} <small>(LV.${r.level || 1})</small></span>
        <span>🏆 ${r.score || 0}</span>
      </div>`
      )
      .join("");
  }

  async refreshOpenRooms() {
    const countEl = document.getElementById("online-room-count");
    const listEl = document.getElementById("online-rooms-list");
    if (!listEl) return;
    const rooms = await this.mp.listOpenRooms();
    if (countEl) countEl.textContent = String(rooms.length);
    if (!rooms.length) {
      listEl.innerHTML = `<div class="muted-msg">ยังไม่มีห้องออนไลน์ กด "สร้างห้อง (สูงสุด 4 คน)" ได้เลย!</div>`;
      return;
    }
    listEl.innerHTML = rooms
      .map((r) => {
        const pCount = r.players ? Object.keys(r.players).length : 0;
        return `
        <div class="room-row">
          <span>ห้อง <strong>${r.roomId}</strong> • ด่าน ${r.stage || 1} (${pCount}/${MAX_ROOM_PLAYERS} คน)</span>
          <button type="button" class="btn btn-accent btn-sm" data-join-code="${r.roomId}">เข้าร่วม</button>
        </div>`;
      })
      .join("");
    listEl.querySelectorAll("[data-join-code]").forEach((btn) => {
      btn.addEventListener("click", () => this.handleJoinRoom(btn.dataset.joinCode));
    });
  }

  async handleCreateRoom() {
    if (!this.updateNameAuthUI()) {
      this.showToast("ชื่อผู้เล่นไม่ได้รับอนุญาตให้ใช้ตัวละครนี้");
      return;
    }
    try {
      const headUrl = this.getEffectiveHeadUrl();
      await this.mp.createRoom(
        {
          playerName: this.profile.name,
          classId: this.profile.selectedClassId,
          headUrl,
          stage: this.profile.stage || 1
        },
        (room) => this.onRoomUpdate(room)
      );
      this.showToast(`สร้างห้อง ${this.mp.roomId} สำเร็จ! (สูงสุด 4 คน)`);
    } catch (err) {
      this.showToast(err.message || "สร้างห้องไม่สำเร็จ");
    }
  }

  async handleJoinRoom(code) {
    if (!this.updateNameAuthUI()) {
      this.showToast("ชื่อผู้เล่นไม่ได้รับอนุญาตให้ใช้ตัวละครนี้");
      return;
    }
    try {
      const headUrl = this.getEffectiveHeadUrl();
      await this.mp.joinRoom(
        code,
        {
          playerName: this.profile.name,
          classId: this.profile.selectedClassId,
          headUrl
        },
        (room) => this.onRoomUpdate(room)
      );
      this.showToast(`เข้าห้อง ${this.mp.roomId} แล้ว!`);
    } catch (err) {
      this.showToast(err.message || "เข้าห้องไม่สำเร็จ");
    }
  }

  async handleLeaveRoom() {
    await this.mp.leaveRoom();
    document.getElementById("room-waiting-box")?.classList.add("hidden");
    this.refreshOpenRooms();
  }

  onRoomUpdate(room) {
    const box = document.getElementById("room-waiting-box");
    if (!room) {
      box?.classList.add("hidden");
      if (this.battleActive && this.isOnlineMatch) {
        this.showToast("ห้องถูกปิดแล้ว");
        this.exitBattleToLobby();
      }
      return;
    }

    if (room.status === "waiting") {
      box?.classList.remove("hidden");
      document.getElementById("waiting-room-code").textContent = room.roomId;
      const players = Object.values(room.players || {});
      document.getElementById("waiting-room-players").innerHTML = players
        .map((p) => `<span class="waiting-player-pill">🥊 ${p.name} (${p.id === room.hostId ? "Host" : "P"})</span>`)
        .join("");
      const startBtn = document.getElementById("btn-room-start");
      if (startBtn) startBtn.classList.toggle("hidden", !this.mp.isHost);
      return;
    }

    if (room.status === "playing") {
      if (!this.battleActive) {
        this.startOnlineMatch(room);
      } else {
        this.applyOnlineRoomSync(room);
      }
    }
  }

  // =====================================================================
  // BATTLE ENGINE (2.5D BEAT-'EM-UP WAVES)
  // =====================================================================
  startSinglePlayerStage(stageNum) {
    if (!this.catalog) {
      this.showToast("⏳ กำลังโหลดข้อมูลตัวละคร...");
      return;
    }
    if (!this.updateNameAuthUI()) {
      this.showToast("ชื่อผู้เล่นไม่ได้รับอนุญาตให้ใช้ตัวละครนี้");
      return;
    }
    if (window.matchMedia?.("(pointer: coarse)")?.matches) {
      this.lockLandscapeFullscreen?.(false);
    }
    this.isOnlineMatch = false;
    this.initBattleState(stageNum, [this.createLocalPlayerEntity(180, 420)]);
  }

  startOnlineMatch(room) {
    this.isOnlineMatch = true;
    const roomPlayers = Object.values(room.players || {});
    const entities = roomPlayers.map((rp, idx) => {
      if (rp.id === this.mp.playerId) {
        return this.createLocalPlayerEntity(160 + idx * 55, 370 + idx * 40);
      }
      const cls = this.catalog.players[rp.classId] || Object.values(this.catalog.players)[0];
      return {
        id: rp.id,
        name: rp.name,
        isLocal: false,
        classId: cls.id,
        x: rp.x || 160 + idx * 55,
        y: rp.y || 370 + idx * 40,
        z: rp.z || 0,
        vz: 0,
        facing: rp.facing || 1,
        hp: rp.hp || cls.hp,
        maxHp: rp.maxHp || cls.hp,
        sp: 100,
        maxSp: 100,
        atk: cls.atk,
        speed: cls.speed,
        jumpPower: cls.jumpPower || 480,
        attackRange: cls.attackRange || 72,
        skillType: cls.skillType,
        bodyUrl: cls.bodyUrl,
        sprites: cls.sprites || null,
        defaultFacing: cls.defaultFacing || 1,
        autoFlip: cls.autoFlip !== false,
        actionState: rp.actionState || "idle",
        headUrl: rp.headUrl || "",
        headTransform: cls.headTransform,
        reaction: rp.reaction || "idle",
        hitCount: rp.hitCount || 0,
        hurtTimer: 0,
        attackAnimTimer: 0,
        shieldHp: 0,
        heldProp: null
      };
    });
    this.initBattleState(room.stage || 1, entities);
  }

  createLocalPlayerEntity(x, y) {
    const cls = this.catalog.players[this.profile.selectedClassId] || Object.values(this.catalog.players)[0];
    const heads = loadActiveReactionHeads();
    return {
      id: this.mp.playerId,
      name: this.profile.name || "นักสู้",
      isLocal: true,
      classId: cls.id,
      x,
      y,
      z: 0,
      vz: 0,
      facing: 1,
      hp: cls.hp,
      maxHp: cls.hp,
      sp: 100,
      maxSp: 100,
      atk: cls.atk,
      speed: cls.speed,
      jumpPower: cls.jumpPower || 480,
      attackRange: cls.attackRange || 72,
      scale: cls.scale || 1,
      skillType: cls.skillType,
      skillName: cls.skillName,
      attackEffectId: cls.attackEffectId || "fx_hit",
      skillEffectId: cls.skillEffectId || "fx_skill",
      skillProjectile: Boolean(cls.skillProjectile),
      skillDamage: Number(cls.skillDamage || 0),
      skillRange: Number(cls.skillRange || 130),
      bodyUrl: cls.bodyUrl,
      sprites: cls.sprites || null,
      defaultFacing: cls.defaultFacing || 1,
      autoFlip: cls.autoFlip !== false,
      sounds: cls.sounds || null,
      actionState: "idle",
      headUrl: this.getEffectiveHeadUrl(),
      headTransform: cls.headTransform,
      reaction: "idle",
      hitCount: 0,
      hurtTimer: 0,
      attackAnimTimer: 0,
      lastAttackAt: 0,
      lastSkillAt: 0,
      comboStep: 0,
      shieldHp: 0,
      atkBuff: 0,
      atkBuffUntil: 0,
      speedBuff: 0,
      speedBuffUntil: 0,
      heldProp: null
    };
  }

  initBattleState(stageNum, playerEntities) {
    const bgs = Object.values(this.catalog.backgrounds || {}).sort((a, b) => (a.stage || 1) - (b.stage || 1));
    const bg = bgs[(stageNum - 1) % Math.max(1, bgs.length)];

    let wType = bg?.weatherType || "none";
    if (wType === "random") {
      const pool = ["snow", "rain", "wind", "meteor", "lightning"];
      wType = pool[Math.floor(Math.random() * pool.length)];
    }
    const weather = {
      type: wType,
      windForce: Number(bg?.weatherWindForce ?? (wType === "wind" ? -75 : 0)),
      damage: Number(bg?.weatherDamage ?? 30),
      slowPct: Number(bg?.weatherSlowPct ?? (wType === "snow" ? 20 : wType === "rain" ? 15 : 0))
    };

    const demonModePref = document.getElementById("demon-mode-select")?.value || "auto";
    let demonActive = false;
    if (demonModePref === "on") {
      demonActive = true;
    } else if (demonModePref === "auto" && bg?.demonEnabled !== false) {
      const chance = Number(bg?.demonChance ?? 50);
      demonActive = Math.random() * 100 < chance;
    }

    this.state = {
      stage: stageNum,
      wave: 1,
      maxWaves: bg?.waveCount || 3,
      score: 0,
      background: bg,
      players: playerEntities,
      enemies: [],
      props: [],
      itemDrops: [],
      effects: [],
      projectiles: [],
      floatingTexts: [],
      nearPropId: null,
      weather,
      meteors: [],
      lastMeteorAt: performance.now(),
      lightnings: [],
      lastLightningAt: performance.now(),
      demonActive,
      demonTraps: [],
      lastDemonAt: performance.now()
    };

    this.spawnPropsForStage();
    if (!this.isOnlineMatch || this.mp.isHost) {
      this.spawnWave(1);
    }

    if (demonActive) {
      setTimeout(() => this.showToast("😈 จอมมารบุกแกล้งในด่านนี้! ระวังกับดัก!"), 1200);
    }

    this.startStageBgm(bg);

    document.getElementById("lobby-screen")?.classList.add("hidden");
    document.getElementById("battle-screen")?.classList.remove("hidden");
    document.getElementById("battle-result-modal")?.classList.add("hidden");

    const canvas = document.getElementById("game-canvas");
    if (!this.renderer && canvas) {
      this.renderer = new GameRenderer(canvas);
    }
    this.renderer?.resize();

    this.battleActive = true;
    this.lastFrameTime = performance.now();
    this.loop(this.lastFrameTime);
  }

  spawnPropsForStage() {
    const propDefs = Object.values(this.catalog.props || {});
    if (!propDefs.length) return;

    const list = [];
    let idx = 0;
    const pushProp = (def) => {
      const x = 220 + ((idx * 195) % 860) + (Math.random() * 60 - 30);
      const y = FLOOR_Y_MIN + 30 + ((idx * 73) % (FLOOR_Y_MAX - FLOOR_Y_MIN - 55));
      list.push({
        ...def,
        id: `prop_${idx}_${Date.now()}`,
        x,
        y,
        z: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        rot: 0,
        maxHp: def.hp || 60,
        hp: def.hp || 60,
        heldBy: null,
        thrown: false,
        thrownBy: null
      });
      idx += 1;
    };

    // 1. สิ่งของที่กำหนดจำนวน Spawn (fixed)
    for (const def of propDefs) {
      if (def.spawnMode === "fixed") {
        const count = Math.max(0, Number(def.spawnCount ?? 1));
        for (let i = 0; i < count; i++) pushProp(def);
      }
    }

    // 2. สิ่งของแบบสุ่ม (random)
    const randomPool = propDefs.filter((d) => d.spawnMode !== "fixed");
    const randomCount = randomPool.length ? 4 : 0;
    for (let i = 0; i < randomCount; i++) {
      const def = randomPool[Math.floor(Math.random() * randomPool.length)];
      pushProp(def);
    }

    this.state.props = list;
  }

  spawnWave(waveNum) {
    const monsters = Object.values(this.catalog.monsters || {});
    const normals = monsters.filter((m) => m.tier === "normal");
    const miniboss = monsters.find((m) => m.id === this.state.background?.minibossId) || monsters.find((m) => m.tier === "miniboss");
    const boss = monsters.find((m) => m.id === this.state.background?.bossId) || monsters.find((m) => m.tier === "boss");

    const spawned = [];
    const scaleMult = 1 + (this.state.stage - 1) * 0.22;
    let idx = 0;

    // 1. มอนสเตอร์ที่กำหนดจำนวน Spawn (fixed)
    for (const tmpl of monsters) {
      if (tmpl.spawnMode === "fixed") {
        const count = Math.max(0, Number(tmpl.spawnCount ?? 1));
        for (let c = 0; c < count; c++) {
          spawned.push(this.createEnemyFromTemplate(tmpl, 880 + (idx % 3) * 90, 340 + ((idx * 55) % 190), scaleMult, idx++));
        }
      }
    }

    // 2. มอนสเตอร์แบบสุ่ม (random)
    const randomNormals = normals.filter((m) => m.spawnMode !== "fixed");
    const normalCount = 2 + waveNum;
    for (let i = 0; i < normalCount; i++) {
      const pool = randomNormals.length ? randomNormals : normals;
      const tmpl = pool[Math.floor(Math.random() * Math.max(1, pool.length))] || monsters[0];
      if (!tmpl) continue;
      spawned.push(this.createEnemyFromTemplate(tmpl, 920 + (i % 3) * 85, 345 + ((i * 55) % 190), scaleMult, idx++));
    }

    if (waveNum === Math.max(2, this.state.maxWaves - 1) && miniboss && miniboss.spawnMode !== "fixed") {
      spawned.push(this.createEnemyFromTemplate(miniboss, 1080, 430, scaleMult, 90));
    }
    if (waveNum >= this.state.maxWaves && boss && boss.spawnMode !== "fixed") {
      spawned.push(this.createEnemyFromTemplate(boss, 1110, 435, scaleMult, 99));
    }

    // 3. ไอเทมที่กำหนดจำนวน Spawn (fixed) ประจำเวฟ
    for (const item of Object.values(this.catalog.items || {})) {
      if (item.spawnMode === "fixed") {
        const count = Math.max(0, Number(item.spawnCount ?? 1));
        for (let c = 0; c < count; c++) {
          this.state.itemDrops.push({
            ...item,
            dropId: `drop_fix_${Date.now()}_${c}_${Math.random().toString(36).slice(2, 6)}`,
            x: 340 + Math.random() * 580,
            y: FLOOR_Y_MIN + 40 + Math.random() * (FLOOR_Y_MAX - FLOOR_Y_MIN - 80)
          });
        }
      }
    }

    this.state.enemies = spawned;
    this.showToast(`🔥 WAVE ${waveNum} / ${this.state.maxWaves}!`);
  }

  createEnemyFromTemplate(tmpl, x, y, scaleMult, idx) {
    const maxHp = Math.round((tmpl.hp || 120) * scaleMult);
    return {
      ...tmpl,
      id: `en_${Date.now()}_${idx}`,
      x,
      y,
      z: 0,
      vz: 0,
      facing: -1,
      hp: maxHp,
      maxHp,
      atk: Math.round((tmpl.atk || 14) * scaleMult),
      hurtTimer: 0,
      attackAnimTimer: 0,
      hitCount: 0,
      lastAttackAt: 0,
      reaction: "idle"
    };
  }

  getLocalPlayer() {
    return this.state.players.find((p) => p.isLocal);
  }

  triggerPlayerJump() {
    const p = this.getLocalPlayer();
    if (!p || p.hp <= 0 || p.z > 0) return;
    p.vz = p.jumpPower || 480;
    this.playSoundUrl(p.sounds?.jump, 420, 0.08);
  }

  handleAttackPress() {
    const p = this.getLocalPlayer();
    if (!p || p.hp <= 0) return;

    // ถ้าอยู่ใกล้สิ่งของและยังไม่ได้ถือ -> กดโจมตีคือการจับสิ่งของขึ้นมา
    if (!p.heldProp) {
      const nearest = findNearestThrowableProp(p, this.state.props);
      if (nearest) {
        nearest.heldBy = p.id;
        p.heldProp = nearest;
        this.playSoundUrl(nearest.sounds?.grab, 480, 0.08);
        if (this.isOnlineMatch && !this.mp.isHost) {
          this.mp.pushClientAction({ type: "pickup", propId: nearest.id });
        }
        return;
      }
    }

    // ถ้าไม่ได้จับของ -> โจมตีปกติ
    if (!p.heldProp) {
      this.triggerPlayerAttack();
    }
  }

  handleAttackRelease() {
    const p = this.getLocalPlayer();
    if (!p || p.hp <= 0 || !p.heldProp) return;

    // เมื่อปล่อยปุ่มขณะถือของ -> โยนสิ่งของออกไป!
    const prop = p.heldProp;
    p.heldProp = null;
    prop.heldBy = null;
    prop.thrown = true;
    prop.thrownBy = p.id;
    prop.x = p.x + p.facing * 26;
    prop.y = p.y;
    prop.z = (p.z || 0) + 54;
    prop.vx = p.facing * 650;
    prop.vy = 0;
    prop.vz = 240;
    this.playTone(320, 0.1);
    if (this.isOnlineMatch && !this.mp.isHost) {
      this.mp.pushClientAction({ type: "throw", propId: prop.id, x: prop.x, y: prop.y, facing: p.facing });
    }
  }

  triggerPlayerAttack() {
    const p = this.getLocalPlayer();
    if (!p || p.hp <= 0) return;
    const now = performance.now();
    if (now - p.lastAttackAt < 250) return;
    p.lastAttackAt = now;
    p.attackAnimTimer = 0.22;
    p.comboStep = (p.comboStep + 1) % 3;
    this.playSoundUrl(p.sounds?.attack, 220 + p.comboStep * 45, 0.07);
    this.spawnCustomEffect(p.attackEffectId || "fx_hit", p.x + p.facing * 42, p.y, (p.z || 0) + 32, "#fde047", 32, {
      facing: p.facing,
      sourceType: "player"
    });

    if (this.isOnlineMatch && !this.mp.isHost) {
      this.mp.pushClientAction({ type: "attack", x: p.x, y: p.y, z: p.z, facing: p.facing, atk: this.getPlayerAtk(p) });
      return;
    }
    this.resolveMeleeHit(p, this.getPlayerAtk(p) * (p.comboStep === 2 ? 1.35 : 1), p.attackRange || 74);
  }

  triggerPlayerSkill() {
    const p = this.getLocalPlayer();
    if (!p || p.hp <= 0) return;
    const meta = SKILLS_META[p.skillType] || SKILLS_META.dash_strike;
    const now = performance.now();
    if (p.sp < meta.spCost) {
      this.showToast("SP ไม่พอใช้สกิล!");
      return;
    }
    if (now - p.lastSkillAt < meta.cooldownMs) return;

    p.sp -= meta.spCost;
    p.lastSkillAt = now;
    p.attackAnimTimer = 0.35;
    p.skillAnimTimer = 0.45;
    p.reaction = "charging";
    setTimeout(() => {
      if (p.hp > 0 && p.reaction === "charging") p.reaction = "idle";
    }, 320);

    this.playSoundUrl(p.sounds?.skill, 540, 0.16);
    const fxId = p.skillEffectId || "fx_skill";
    this.spawnCustomEffect(fxId, p.x + p.facing * 45, p.y, (p.z || 0) + 24, "#38bdf8", 78, {
      facing: p.facing,
      sourceType: "player"
    });

    const dmg = p.skillDamage > 0 ? p.skillDamage : this.getPlayerAtk(p) * 2.1;
    const range = p.skillRange || 130;

    if (p.skillProjectile) {
      this.launchSkillProjectile({
        ownerType: "player",
        ownerId: p.id,
        effectId: fxId,
        x: p.x + p.facing * 36,
        y: p.y,
        z: (p.z || 0) + 32,
        facing: p.facing,
        damage: dmg,
        maxDist: Math.max(260, range * 2)
      });
    }

    if (p.skillType === "dash_strike") {
      p.x += p.facing * 110;
      clampToArena(p);
    } else if (p.skillType === "meteor_slam" && p.z === 0) {
      p.vz = 320;
    }

    if (this.isOnlineMatch && !this.mp.isHost) {
      this.mp.pushClientAction({ type: "skill", x: p.x, y: p.y, z: p.z, facing: p.facing, atk: dmg });
      return;
    }
    this.resolveMeleeHit(p, dmg, range, false);
  }

  triggerPlayerGrabOrThrow() {
    const p = this.getLocalPlayer();
    if (!p || p.hp <= 0) return;

    if (p.heldProp) {
      const prop = p.heldProp;
      p.heldProp = null;
      prop.heldBy = null;
      prop.thrown = true;
      prop.thrownBy = p.id;
      prop.x = p.x + p.facing * 26;
      prop.y = p.y;
      prop.z = (p.z || 0) + 54;
      prop.vx = p.facing * 650;
      prop.vy = 0;
      prop.vz = 240;
      this.playTone(320, 0.1);
      if (this.isOnlineMatch && !this.mp.isHost) {
        this.mp.pushClientAction({ type: "throw", propId: prop.id, x: prop.x, y: prop.y, facing: p.facing });
      }
      return;
    }

    const nearest = findNearestThrowableProp(p, this.state.props);
    if (nearest) {
      nearest.heldBy = p.id;
      p.heldProp = nearest;
      this.playTone(480, 0.08);
      if (this.isOnlineMatch && !this.mp.isHost) {
        this.mp.pushClientAction({ type: "pickup", propId: nearest.id });
      }
    }
  }

  getPlayerAtk(p) {
    const now = performance.now();
    const buff = now < (p.atkBuffUntil || 0) ? p.atkBuff || 0 : 0;
    const debuff = now < (p.atkDebuffUntil || 0) ? p.atkDebuff || 0 : 0;
    return Math.max(5, (p.atk || 25) + buff - debuff);
  }

  resolveMeleeHit(attacker, damage, rangeX = 76, directional = true) {
    const dmg = Math.round(damage);
    for (const enemy of this.state.enemies) {
      if (checkBeltHit(attacker, enemy, { rangeX, rangeY: 48, directional })) {
        this.damageEntity(enemy, dmg, attacker.facing, attacker);
      }
    }
    // ตีสิ่งของในฉากที่ทำลายได้
    for (const prop of this.state.props) {
      if (prop.hp <= 0 || prop.heldBy || prop.thrown || !prop.destructible) continue;
      if (checkBeltHit(attacker, prop, { rangeX, rangeY: 45, directional })) {
        prop.hp -= dmg;
        this.spawnEffect(prop.x, prop.y, 20, "#fb923c", 32);
        if (prop.hp <= 0) {
          this.onPropBroken(prop);
        }
      }
    }
  }

  damageEntity(target, dmg, knockDir = 1, attacker = null) {
    let actual = dmg;
    if (target.shieldHp > 0) {
      const absorbed = Math.min(target.shieldHp, actual);
      target.shieldHp -= absorbed;
      actual -= absorbed;
    }
    target.hp = Math.max(0, target.hp - actual);
    target.hurtTimer = 0.24;
    target.hitCount = (target.hitCount || 0) + 1;
    target.reaction = "hurt";
    target.x += knockDir * 16;
    clampToArena(target);

    this.spawnEffect(target.x, target.y, (target.z || 0) + 34, "#fde047", 36);
    this.spawnFloatingText(target.x, target.y - (target.z || 0) - 64, `-${actual}`, "#fde047");
    if (target.sounds?.hurt) this.playSoundUrl(target.sounds.hurt, 180, 0.07);

    if (target.hp <= 0 && attacker && target.expReward) {
      if (target.sounds?.die) this.playSoundUrl(target.sounds.die, 140, 0.15);
      this.state.score += target.expReward;
      this.grantBattleExp(target.expReward);
      if (Math.random() < (this.settings?.dropChance ?? 0.42)) {
        this.spawnRandomItemDrop(target.x, target.y);
      }
    }
  }

  onPropBroken(prop) {
    this.playSoundUrl(prop.sounds?.hit, 190, 0.12);
    if (prop.brokenSpriteUrl) {
      this.state.effects.push({
        x: prop.x,
        y: prop.y,
        z: 18,
        spriteUrl: prop.brokenSpriteUrl,
        offsetX: prop.offsetX || 0,
        offsetY: prop.offsetY || 0,
        scale: prop.scale || 1,
        radius: 42,
        life: 0.55,
        maxLife: 0.55
      });
    } else {
      this.spawnEffect(prop.x, prop.y, 22, "#f97316", 46);
    }
    if (Math.random() < 0.65) {
      this.spawnRandomItemDrop(prop.x, prop.y);
    }
  }

  spawnRandomItemDrop(x, y) {
    const all = Object.values(this.catalog.items || {});
    const pool = all.filter((i) => i.spawnMode !== "fixed");
    const items = pool.length ? pool : all;
    if (!items.length) return;
    const tmpl = items[Math.floor(Math.random() * items.length)];
    if (tmpl.sounds?.drop) this.playSoundUrl(tmpl.sounds.drop, 520, 0.08);
    this.state.itemDrops.push({
      ...tmpl,
      dropId: `drop_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      x,
      y
    });
  }

  grantBattleExp(amount) {
    const res = grantExpToProfile(this.profile, amount);
    this.profile = res.profile;
    if (res.leveledUp) {
      const p = this.getLocalPlayer();
      const cls = this.catalog.players[this.profile.selectedClassId];
      if (p && cls?.nextClassId && this.profile.level >= (cls.promoteLevel || 99)) {
        const nextCls = this.catalog.players[cls.nextClassId];
        if (nextCls) {
          this.profile.selectedClassId = nextCls.id;
          savePlayerProfile(this.profile);
          p.classId = nextCls.id;
          p.maxHp = nextCls.hp;
          p.hp = nextCls.hp;
          p.atk = nextCls.atk;
          p.speed = nextCls.speed;
          p.bodyUrl = nextCls.bodyUrl;
          p.skillType = nextCls.skillType;
          p.skillName = nextCls.skillName;
          this.spawnEffect(p.x, p.y, 40, "#facc15", 72);
          this.showToast(`✨ เลเวลอัป! อัปคลาสเป็น ${nextCls.name}!`);
        }
      }
    }
  }

  updateWeatherAndDemons(dt, now) {
    // อุกกาบาตตก
    if (this.state.weather?.type === "meteor" && now - this.state.lastMeteorAt > 3400) {
      this.state.lastMeteorAt = now;
      const target = this.getLocalPlayer();
      const mx = target ? target.x + (Math.random() * 140 - 70) : 250 + Math.random() * 750;
      const my = target ? target.y + (Math.random() * 60 - 30) : FLOOR_Y_MIN + 80;
      this.state.meteors.push({ x: mx, y: my, z: 420, vz: -460 });
    }

    this.state.meteors = this.state.meteors.filter((m) => {
      m.z += m.vz * dt;
      if (m.z <= 0) {
        this.spawnEffect(m.x, m.y, 12, "#f97316", 62);
        const dmg = this.state.weather?.damage || 30;
        for (const pl of this.state.players) {
          if (pl.hp > 0 && Math.hypot(pl.x - m.x, pl.y - m.y) < 58 && (pl.z || 0) < 40) {
            this.damageEntity(pl, dmg, pl.x >= m.x ? 1 : -1);
          }
        }
        return false;
      }
      return true;
    });

    // ฟ้าผ่า (Lightning)
    if (this.state.weather?.type === "lightning" && now - (this.state.lastLightningAt || 0) > 3800) {
      this.state.lastLightningAt = now;
      const target = this.getLocalPlayer();
      const lx = target ? target.x + (Math.random() * 140 - 70) : 250 + Math.random() * 750;
      const ly = target ? target.y + (Math.random() * 50 - 25) : FLOOR_Y_MIN + 80;
      this.state.lightnings.push({ x: lx, y: ly, life: 0.35, maxLife: 0.35 });
      this.playTone(160, 0.18);
      const dmg = this.state.weather?.damage || 35;
      for (const pl of this.state.players) {
        if (pl.hp > 0 && Math.hypot(pl.x - lx, pl.y - ly) < 58) {
          this.damageEntity(pl, dmg, pl.x >= lx ? 1 : -1);
        }
      }
    }
    this.state.lightnings = (this.state.lightnings || []).filter((lt) => {
      lt.life -= dt;
      return lt.life > 0;
    });

    // โหมดจอมมารแกล้งผู้เล่น
    if (this.state.demonActive) {
      const demons = Object.values(this.catalog.demons || {}).filter((d) => d.enabled !== false);
      if (demons.length && now - this.state.lastDemonAt > 4200) {
        this.state.lastDemonAt = now;
        const pool = demons.filter((d) => d.spawnMode === "fixed");
        const pickList = pool.length ? pool : demons;
        const tmpl = pickList[Math.floor(Math.random() * pickList.length)];
        const target = this.getLocalPlayer();
        if (tmpl && target) {
          if (tmpl.sounds?.spawn) this.playSoundUrl(tmpl.sounds.spawn, 280, 0.14);
          this.state.demonTraps.push({
            ...tmpl,
            x: Math.max(60, Math.min(ARENA_WIDTH - 60, target.x + (Math.random() * 140 - 70))),
            y: Math.max(FLOOR_Y_MIN + 20, Math.min(FLOOR_Y_MAX - 20, target.y + (Math.random() * 50 - 25))),
            z: 0,
            life: (tmpl.durationMs || 2500) / 1000,
            triggered: false
          });
        }
      }
    }

    this.state.demonTraps = this.state.demonTraps.filter((trap) => {
      trap.life -= dt;
      if (!trap.triggered) {
        for (const pl of this.state.players) {
          if (pl.hp > 0 && Math.hypot(pl.x - trap.x, pl.y - trap.y) < 42 && (pl.z || 0) < 40) {
            trap.triggered = true;
            if (trap.sounds?.trigger) this.playSoundUrl(trap.sounds.trigger, 170, 0.14);
            const pwr = Number(trap.power || 30);
            if (trap.effectType === "fire" || trap.effectType === "bomb" || trap.effectType === "debuff_hp") {
              this.damageEntity(pl, pwr, pl.x >= trap.x ? 1 : -1);
            } else if (trap.effectType === "water") {
              pl.x += (pl.x >= trap.x ? 1 : -1) * 90;
              clampToArena(pl);
              this.damageEntity(pl, Math.round(pwr * 0.5), pl.x >= trap.x ? 1 : -1);
            } else if (trap.effectType === "ice_crystal") {
              this.damageEntity(pl, Math.round(pwr * 0.7), pl.x >= trap.x ? 1 : -1);
              pl.speedBuff = -85;
              pl.speedBuffUntil = now + (trap.durationMs || 3200);
              this.spawnFloatingText(pl.x, pl.y - 72, `🧊 แช่แข็ง!`, "#67e8f9");
            } else if (trap.effectType === "debuff_atk") {
              pl.atkDebuff = pwr;
              pl.atkDebuffUntil = now + (trap.durationMs || 6000);
              this.spawnFloatingText(pl.x, pl.y - 72, `😈 ATK -${pwr}`, "#eab308");
            }
            return false;
          }
        }
      }
      return trap.life > 0;
    });
  }

  spawnCustomEffect(effectId, x, y, z, fallbackColor = "#fde047", fallbackRadius = 36, opts = {}) {
    const ef = this.catalog?.effects?.[effectId];
    if (ef?.sounds?.play) {
      this.playSoundUrl(ef.sounds.play, 440, 0.1);
    }
    const dur = Number(ef?.duration ?? ef?.durationMs ?? 280) / 1000;
    const isLoop = Boolean(ef?.loop);
    this.state.effects.push({
      x,
      y,
      z,
      color: ef?.color || fallbackColor,
      radius: fallbackRadius,
      layer: ef?.layer || "front",
      motionType: ef?.motionType || "pop_scale",
      intensity: Number(ef?.intensity ?? 1),
      loop: isLoop,
      loopCycles: isLoop ? 3 : 1,
      facing: opts.facing || 1,
      defaultFacing: ef?.defaultFacing || 1,
      autoFlip: ef?.autoFlip !== false,
      spriteUrl: ef?.spriteUrl || "",
      offsetX: ef?.offsetX || 0,
      offsetY: ef?.offsetY || 0,
      scale: ef?.scale || 1,
      life: dur,
      maxLife: dur
    });

    if (ef && ef.effectAction && ef.effectAction !== "none" && (!this.isOnlineMatch || this.mp.isHost)) {
      this.applyEffectGameplayAction(ef, x, y, opts.facing || 1, opts.sourceType || "player");
    }
  }

  applyEffectGameplayAction(ef, x, y, facing = 1, sourceType = "player") {
    const scope = ef.targetScope || "both";
    const action = ef.effectAction || "none";
    const val = Number(ef.effectValue ?? 0);
    const durMs = Math.max(0, Number(ef.statusDuration ?? 0));
    if (action === "none") return;

    const now = performance.now();
    const radius = Math.max(68, (ef.scale || 1) * 62);
    const targets = [];

    if (scope === "player" || scope === "both") {
      for (const pl of this.state.players) {
        if (pl.hp > 0 && Math.hypot(pl.x - x, pl.y - y) <= radius) {
          targets.push({ entity: pl, isPlayer: true });
        }
      }
    }
    if (scope === "monster" || scope === "both") {
      for (const en of this.state.enemies) {
        if (en.hp > 0 && Math.hypot(en.x - x, en.y - y) <= radius) {
          targets.push({ entity: en, isPlayer: false });
        }
      }
    }

    const localP = this.getLocalPlayer();
    for (const { entity, isPlayer } of targets) {
      if (action === "damage" && val > 0) {
        this.damageEntity(entity, val, facing, !isPlayer && sourceType === "player" ? localP : null);
      } else if (action === "heal" && val > 0) {
        entity.hp = Math.min(entity.maxHp, entity.hp + val);
        this.spawnFloatingText(entity.x, entity.y - 72, `+${val} HP`, "#4ade80");
      } else if (action === "buff_atk") {
        entity.atkBuff = val;
        entity.atkBuffUntil = now + Math.max(1000, durMs);
        this.spawnFloatingText(entity.x, entity.y - 72, `⚔️ +${val} ATK`, "#facc15");
      } else if (action === "buff_def") {
        entity.shieldHp = (entity.shieldHp || 0) + Math.max(10, val);
        this.spawnFloatingText(entity.x, entity.y - 72, `🛡️ +${val} DEF`, "#38bdf8");
      } else if (action === "buff_spd") {
        entity.speedBuff = val;
        entity.speedBuffUntil = now + Math.max(1000, durMs);
        this.spawnFloatingText(entity.x, entity.y - 72, `👟 +${val} SPD`, "#a78bfa");
      } else if (action === "debuff_slow") {
        entity.speedBuff = -Math.abs(val || 60);
        entity.speedBuffUntil = now + Math.max(1000, durMs);
        this.spawnFloatingText(entity.x, entity.y - 72, `🐌 ช้าลง!`, "#94a3b8");
      } else if (action === "stun") {
        entity.stunUntil = now + Math.max(500, durMs);
        this.spawnFloatingText(entity.x, entity.y - 72, `💫 STUN!`, "#fde047");
      } else if (action === "knockback") {
        entity.x += facing * Math.max(24, val || 50);
        clampToArena(entity);
      } else if (action === "dot") {
        entity.dotDamage = Math.max(5, val || 10);
        entity.dotUntil = now + Math.max(1200, durMs);
        entity.lastDotAt = now;
        this.spawnFloatingText(entity.x, entity.y - 72, `🔥 DOT!`, "#f97316");
      }
    }
  }

  launchSkillProjectile({ ownerType, ownerId, effectId, x, y, z, facing, damage, maxDist = 420 }) {
    const ef = this.catalog?.effects?.[effectId];
    this.state.projectiles.push({
      ownerType,
      ownerId,
      x,
      y,
      z,
      facing,
      vx: facing * 460,
      damage,
      traveled: 0,
      maxDist,
      color: ef?.color || (ownerType === "enemy" ? "#ef4444" : "#38bdf8"),
      defaultFacing: ef?.defaultFacing || 1,
      autoFlip: ef?.autoFlip !== false,
      spriteUrl: ef?.spriteUrl || "",
      offsetX: ef?.offsetX || 0,
      offsetY: ef?.offsetY || 0,
      scale: ef?.scale || 1
    });
  }

  spawnEffect(x, y, z, color, radius = 36) {
    this.state.effects.push({ x, y, z, color, radius, life: 0.28, maxLife: 0.28 });
  }

  spawnFloatingText(x, y, text, color = "#fde047") {
    this.state.floatingTexts.push({ x, y, text, color, life: 0.75, maxLife: 0.75 });
  }

  loop(now) {
    if (!this.battleActive) return;
    const dt = Math.min(0.05, (now - this.lastFrameTime) / 1000);
    this.lastFrameTime = now;

    this.update(dt, now);
    this.renderer?.render(this.state, now / 1000);
    this.updateBattleHUD(now / 1000);

    this.rafId = requestAnimationFrame((t) => this.loop(t));
  }

  update(dt, now) {
    const gravity = this.settings?.gravity || 1250;
    const localP = this.getLocalPlayer();

    // 1. Local Player Movement (Joystick + Keyboard)
    if (localP && localP.hp > 0) {
      const isStunned = now < (localP.stunUntil || 0);
      let mx = isStunned ? 0 : this.joyInput.x;
      let my = isStunned ? 0 : this.joyInput.y;
      if (!isStunned) {
        if (this.keys.has("a") || this.keys.has("arrowleft")) mx -= 1;
        if (this.keys.has("d") || this.keys.has("arrowright")) mx += 1;
        if (this.keys.has("w") || this.keys.has("arrowup")) my -= 1;
        if (this.keys.has("s") || this.keys.has("arrowdown")) my += 1;
      }

      const mag = Math.hypot(mx, my);
      if (mag > 0.05) {
        if (mag > 1) {
          mx /= mag;
          my /= mag;
        }
        const newDir = Math.abs(mx) > 0.08 ? (mx >= 0 ? 1 : -1) : localP.facing;
        if (newDir !== localP.lastMoveDir) {
          localP.moveHoldMs = 0;
          localP.lastMoveDir = newDir;
        } else {
          localP.moveHoldMs = (localP.moveHoldMs || 0) + dt * 1000;
        }
        // เดินปกติก่อน แล้วพอกดเดินทิศเดิมต่อเนื่องเกิน 450ms (หรือกด Shift) จะเปลี่ยนเป็นวิ่ง!
        const isRunning = localP.moveHoldMs >= 450 || this.keys.has("shift");
        const spdBuff = now < (localP.speedBuffUntil || 0) ? localP.speedBuff || 0 : 0;
        const slowFactor = 1 - Math.min(0.65, (this.state.weather?.slowPct || 0) / 100);
        const runMult = isRunning ? 1.45 : 1.0;
        const spd = Math.max(40, ((localP.speed || 230) + spdBuff) * runMult * slowFactor);
        localP.x += mx * spd * dt;
        localP.y += my * (spd * 0.72) * dt;
        localP.facing = newDir;
        localP.isMoving = true;
        localP.isRunning = isRunning;
      } else {
        localP.moveHoldMs = 0;
        localP.isMoving = false;
        localP.isRunning = false;
      }

      // แรงลมพัดตัวละครถอย/เลื่อนตามสภาวะอากาศของด่าน
      if (this.state.weather?.windForce) {
        localP.x += this.state.weather.windForce * dt;
      }

      localP.sp = Math.min(localP.maxSp, localP.sp + 9 * dt);
      stepVerticalJump(localP, dt, gravity);
      resolvePropObstacles(localP, this.state.props);
      clampToArena(localP);

      const nearProp = findNearestThrowableProp(localP, this.state.props);
      this.state.nearPropId = nearProp?.id || null;
    }

    // 2. Timers & actionState on all players
    for (const p of this.state.players) {
      if (p.hurtTimer > 0) p.hurtTimer = Math.max(0, p.hurtTimer - dt);
      if (p.attackAnimTimer > 0) p.attackAnimTimer = Math.max(0, p.attackAnimTimer - dt);
      if (p.skillAnimTimer > 0) p.skillAnimTimer = Math.max(0, p.skillAnimTimer - dt);
      if (p.hurtTimer === 0 && p.reaction === "hurt") {
        p.reaction = p.hp / p.maxHp <= 0.35 ? "low_hp" : "idle";
      }
      if (p.isLocal) {
        p.actionState =
          p.hurtTimer > 0
            ? "hurt"
            : p.skillAnimTimer > 0
            ? "skill"
            : p.attackAnimTimer > 0
            ? "attack"
            : p.z > 2
            ? "jump"
            : p.isRunning
            ? "run"
            : p.isMoving
            ? "walk"
            : "idle";
      }
    }

    // 3. Authoritative Simulation (Single Player OR Online Host)
    if (!this.isOnlineMatch || this.mp.isHost) {
      // Thrown Props
      for (const prop of this.state.props) {
        if (!prop.thrown || prop.hp <= 0) continue;
        const res = stepThrownProp(prop, dt, gravity);

        // ชนศัตรู
        for (const enemy of this.state.enemies) {
          if (enemy.hp > 0 && Math.abs(enemy.x - prop.x) < 42 && Math.abs(enemy.y - prop.y) < 38) {
            this.damageEntity(enemy, prop.throwDamage || 75, prop.vx >= 0 ? 1 : -1, localP);
            prop.hp = 0;
            this.onPropBroken(prop);
            break;
          }
        }
        // โยนใส่ผู้เล่นด้วยกัน (ถ้าเปิด friendlyFireThrow และไม่ใช่คนปาเอง)
        if (prop.hp > 0 && this.settings?.friendlyFireThrow) {
          for (const pl of this.state.players) {
            if (pl.hp > 0 && pl.id !== prop.thrownBy && Math.abs(pl.x - prop.x) < 38 && Math.abs(pl.y - prop.y) < 34) {
              this.damageEntity(pl, Math.round((prop.throwDamage || 60) * 0.45), prop.vx >= 0 ? 1 : -1);
              prop.hp = 0;
              this.onPropBroken(prop);
              break;
            }
          }
        }
        if (res.hitGround && prop.hp > 0) {
          prop.thrown = false;
          prop.vx = 0;
          prop.vy = 0;
          prop.vz = 0;
          prop.rot = 0;
          clampToArena(prop);
        }
      }

      // Enemies AI
      for (const enemy of this.state.enemies) {
        if (enemy.hp <= 0) continue;
        if (enemy.hurtTimer > 0) enemy.hurtTimer = Math.max(0, enemy.hurtTimer - dt);
        if (enemy.attackAnimTimer > 0) enemy.attackAnimTimer = Math.max(0, enemy.attackAnimTimer - dt);
        if (enemy.skillAnimTimer > 0) enemy.skillAnimTimer = Math.max(0, enemy.skillAnimTimer - dt);
        stepVerticalJump(enemy, dt, gravity);

        const action = stepEnemyAI(enemy, this.state.players, this.state.props, dt, now);
        if (action === "attack" || action === "boss_slam") {
          if (enemy.sounds?.attack) this.playSoundUrl(enemy.sounds.attack, 200, 0.08);
          this.spawnCustomEffect(enemy.attackEffectId || "fx_hit", enemy.x + enemy.facing * 38, enemy.y, 28, "#ef4444", 36);
          const range = action === "boss_slam" ? 115 : enemy.tier === "boss" ? 88 : 66;
          for (const pl of this.state.players) {
            if (checkBeltHit(enemy, pl, { rangeX: range, rangeY: 44, directional: action !== "boss_slam" })) {
              this.damageEntity(pl, enemy.atk, enemy.facing);
            }
          }
        }

        // มอนสเตอร์ / บอส ปล่อยพลังสกิลตามที่ตั้งค่าใน Dashboard
        if ((enemy.skillEffectId || enemy.skillProjectile) && now - (enemy.lastSkillAt || 0) >= (enemy.skillCooldownMs || 5000)) {
          enemy.lastSkillAt = now;
          enemy.skillAnimTimer = 0.45;
          if (enemy.sounds?.skill) this.playSoundUrl(enemy.sounds.skill, 320, 0.14);
          const fxId = enemy.skillEffectId || "fx_skill";
          const dmg = enemy.skillDamage || Math.round(enemy.atk * 1.5);
          this.spawnCustomEffect(fxId, enemy.x + enemy.facing * 40, enemy.y, 32, "#ef4444", 54);
          if (enemy.skillProjectile) {
            this.launchSkillProjectile({
              ownerType: "enemy",
              ownerId: enemy.id,
              effectId: fxId,
              x: enemy.x + enemy.facing * 36,
              y: enemy.y,
              z: (enemy.z || 0) + 32,
              facing: enemy.facing,
              damage: dmg,
              maxDist: Math.max(260, (enemy.skillRange || 160) * 2)
            });
          } else {
            for (const pl of this.state.players) {
              if (checkBeltHit(enemy, pl, { rangeX: enemy.skillRange || 130, rangeY: 50, directional: false })) {
                this.damageEntity(pl, dmg, enemy.facing);
              }
            }
          }
        }
      }

      // Item Drops Pickup
      this.state.itemDrops = this.state.itemDrops.filter((item) => {
        for (const pl of this.state.players) {
          if (pl.hp > 0 && Math.hypot(pl.x - item.x, pl.y - item.y) < 42) {
            this.applyItemPickup(pl, item);
            return false;
          }
        }
        return true;
      });

      // Wave / Stage Check
      const aliveEnemies = this.state.enemies.filter((e) => e.hp > 0).length;
      const alivePlayers = this.state.players.filter((p) => p.hp > 0).length;

      if (alivePlayers === 0) {
        this.finishBattle(false);
        return;
      }
      if (aliveEnemies === 0) {
        if (this.state.wave < this.state.maxWaves) {
          this.state.wave += 1;
          this.spawnWave(this.state.wave);
        } else {
          this.finishBattle(true);
          return;
        }
      }
    }

    // 4. Weather Meteors, Skill Projectiles & Demon Mode Traps
    this.updateWeatherAndDemons(dt, now);
    this.state.projectiles = (this.state.projectiles || []).filter((proj) => {
      const stepX = proj.vx * dt;
      proj.x += stepX;
      proj.traveled += Math.abs(stepX);
      if (proj.x < 10 || proj.x > ARENA_WIDTH - 10 || proj.traveled >= proj.maxDist) return false;
      if (proj.ownerType === "player") {
        for (const en of this.state.enemies) {
          if (en.hp > 0 && Math.abs(en.x - proj.x) < 42 && Math.abs(en.y - proj.y) < 40) {
            this.damageEntity(en, Math.round(proj.damage), proj.facing, localP);
            return false;
          }
        }
      } else {
        for (const pl of this.state.players) {
          if (pl.hp > 0 && Math.abs(pl.x - proj.x) < 38 && Math.abs(pl.y - proj.y) < 36) {
            this.damageEntity(pl, Math.round(proj.damage), proj.facing);
            return false;
          }
        }
      }
      return true;
    });

    // 5. Effects (with loop cycles), DOT ticks & Floating Texts
    for (const ent of [...this.state.players, ...this.state.enemies]) {
      if (ent.hp > 0 && now < (ent.dotUntil || 0) && now - (ent.lastDotAt || 0) >= 800) {
        ent.lastDotAt = now;
        this.damageEntity(ent, ent.dotDamage || 10, 0);
      }
    }
    this.state.effects = this.state.effects.filter((fx) => {
      fx.life -= dt;
      if (fx.life <= 0 && fx.loop && (fx.loopCycles || 0) > 1) {
        fx.loopCycles -= 1;
        fx.life = fx.maxLife;
      }
      return fx.life > 0;
    });
    this.state.floatingTexts = this.state.floatingTexts.filter((ft) => {
      ft.life -= dt;
      ft.y -= 34 * dt;
      return ft.life > 0;
    });

    // 5. Firebase Compact Sync
    if (this.isOnlineMatch && localP && now - this.lastSyncAt > 85) {
      this.lastSyncAt = now;
      this.mp.syncPlayerState({
        ...localP,
        heldPropId: localP.heldProp?.id || ""
      });
      if (this.mp.isHost && now - this.lastHostWorldSyncAt > 110) {
        this.lastHostWorldSyncAt = now;
        this.mp.syncHostWorld({
          wave: this.state.wave,
          maxWaves: this.state.maxWaves,
          enemies: this.state.enemies.map((e) => ({
            id: e.id,
            name: e.name,
            tier: e.tier,
            x: Math.round(e.x),
            y: Math.round(e.y),
            z: Math.round(e.z || 0),
            facing: e.facing,
            hp: Math.round(e.hp),
            maxHp: Math.round(e.maxHp),
            bodyUrl: e.bodyUrl,
            headUrl: e.headUrl,
            headTransform: e.headTransform
          })),
          itemDrops: this.state.itemDrops
        });
      }
    }
  }

  applyOnlineRoomSync(room) {
    // อัปเดตตำแหน่งผู้เล่นอื่นในห้อง
    const remoteMap = room.players || {};
    for (const [pid, rp] of Object.entries(remoteMap)) {
      if (pid === this.mp.playerId) continue;
      let existing = this.state.players.find((p) => p.id === pid);
      if (existing) {
        existing.x = rp.x ?? existing.x;
        existing.y = rp.y ?? existing.y;
        existing.z = rp.z ?? 0;
        existing.facing = rp.facing ?? 1;
        existing.hp = rp.hp ?? existing.hp;
        existing.maxHp = rp.maxHp ?? existing.maxHp;
        existing.reaction = rp.reaction || "idle";
        existing.actionState = rp.actionState || "idle";
        existing.hitCount = rp.hitCount || 0;
        existing.isMoving = Boolean(rp.isMoving);
        existing.attackAnimTimer = rp.attackAnimTimer || 0;
      }
    }

    // ถ้าไม่ใช่ Host ให้รับสถานะเวฟ/มอนสเตอร์/ไอเทมดรอปจาก Host
    if (!this.mp.isHost && room.world) {
      this.state.wave = room.world.wave || 1;
      this.state.maxWaves = room.world.maxWaves || 3;
      this.state.enemies = room.world.enemies || [];
      this.state.itemDrops = room.world.itemDrops || [];
    }

    // ถ้าเป็น Host ให้ประมวลผล Action จากผู้เล่นอื่น
    if (this.mp.isHost && room.actions) {
      for (const [pid, act] of Object.entries(room.actions)) {
        if (!act || this.processedClientActions[pid] === act.at) continue;
        this.processedClientActions[pid] = act.at;
        const actor = this.state.players.find((p) => p.id === pid);
        if (actor) {
          if (act.type === "attack" || act.type === "skill") {
            this.resolveMeleeHit(actor, act.atk || 25, act.type === "skill" ? 130 : 76, act.type !== "skill");
          } else if (act.type === "pickup") {
            const prop = this.state.props.find((pr) => pr.id === act.propId && !pr.heldBy);
            if (prop) {
              prop.heldBy = pid;
              actor.heldProp = prop;
            }
          } else if (act.type === "throw" && actor.heldProp) {
            const prop = actor.heldProp;
            actor.heldProp = null;
            prop.heldBy = null;
            prop.thrown = true;
            prop.thrownBy = pid;
            prop.vx = (act.facing || 1) * 650;
            prop.vz = 240;
          }
        }
        this.mp.clearClientAction(pid);
      }
    }
  }

  applyItemPickup(player, item) {
    this.playSoundUrl(item.sounds?.pickup, 620, 0.12);
    const now = performance.now();
    if (item.type === "heal") {
      player.hp = Math.min(player.maxHp, player.hp + (item.value || 100));
      this.spawnFloatingText(player.x, player.y - 70, `+${item.value} HP`, "#4ade80");
    } else if (item.type === "sp") {
      player.sp = Math.min(player.maxSp, player.sp + (item.value || 40));
      this.spawnFloatingText(player.x, player.y - 70, `+${item.value} SP`, "#38bdf8");
    } else if (item.type === "shield") {
      player.shieldHp = (player.shieldHp || 0) + (item.value || 100);
      this.spawnFloatingText(player.x, player.y - 70, `🛡️ SHIELD`, "#38bdf8");
    } else if (item.type === "atk_boost") {
      player.atkBuff = item.value || 15;
      player.atkBuffUntil = now + (item.durationMs || 8000);
      this.spawnFloatingText(player.x, player.y - 70, `🔥 ATK UP`, "#fb7185");
    } else if (item.type === "speed_boost") {
      player.speedBuff = item.value || 65;
      player.speedBuffUntil = now + (item.durationMs || 8000);
      this.spawnFloatingText(player.x, player.y - 70, `👟 SPEED UP`, "#c084fc");
    }
  }

  updateBattleHUD(timeSec) {
    const p = this.getLocalPlayer();
    if (p) {
      document.getElementById("hud-player-name").textContent = p.name;
      document.getElementById("hud-alpha-hp-text").textContent = `${Math.round(p.hp)} / ${p.maxHp}`;
      document.getElementById("hud-alpha-hp-fill").style.width = `${Math.max(0, (p.hp / p.maxHp) * 100)}%`;
      document.getElementById("hud-sp-fill").style.width = `${Math.max(0, (p.sp / p.maxSp) * 100)}%`;
      const cls = this.catalog.players[p.classId];
      document.getElementById("hud-player-class").textContent = `LV.${this.profile.level} • คลาส ${cls?.classTier || 1} • SP ${Math.round(p.sp)}`;
      const atkLbl = document.getElementById("lbl-attack-btn");
      if (atkLbl) {
        atkLbl.textContent = p.heldProp ? "ปล่อยเพื่อโยน!" : this.state.nearPropId ? "จับสิ่งของ!" : "โจมตี";
      }

      renderPortraitDisplay(document.getElementById("hud-alpha-portrait"), {
        headUrl: p.headUrl,
        reaction: p.reaction,
        hp: p.hp,
        maxHp: p.maxHp,
        hitCount: p.hitCount,
        hurtTimer: p.hurtTimer,
        time: timeSec
      });
    }

    const aliveEnemies = this.state.enemies.filter((e) => e.hp > 0);
    const wIcon =
      this.state.weather?.type === "snow"
        ? "❄️"
        : this.state.weather?.type === "rain"
        ? "🌧️"
        : this.state.weather?.type === "wind"
        ? "💨"
        : this.state.weather?.type === "meteor"
        ? "☄️"
        : this.state.weather?.type === "lightning"
        ? "⚡"
        : "";
    const demonTag = this.state.demonActive ? " • 😈 โหมดจอมมาร" : "";
    document.getElementById("hud-stage-title").textContent = `${wIcon ? wIcon + " " : ""}${this.state.background?.name || `ด่าน ${this.state.stage}`}${demonTag}`;
    document.getElementById("hud-wave-title").textContent = `WAVE ${this.state.wave} / ${this.state.maxWaves} • ศัตรู ${aliveEnemies.length}`;

    const boss = aliveEnemies.find((e) => e.tier === "boss" || e.tier === "miniboss");
    const bossWrap = document.getElementById("hud-boss-bar-wrap");
    if (boss && bossWrap) {
      bossWrap.classList.remove("hidden");
      document.getElementById("hud-boss-name").textContent = `👑 ${boss.name}`;
      document.getElementById("hud-boss-hp-fill").style.width = `${Math.max(0, (boss.hp / boss.maxHp) * 100)}%`;
    } else {
      bossWrap?.classList.add("hidden");
    }

    const partyEl = document.getElementById("hud-party-roster");
    if (partyEl) {
      partyEl.innerHTML = this.state.players
        .filter((pl) => !pl.isLocal)
        .map((pl) => `<span class="party-chip">${pl.name}: ${Math.round(pl.hp)}</span>`)
        .join("");
    }
  }

  finishBattle(victory) {
    this.battleActive = false;
    this.stopStageBgm();
    if (this.rafId) cancelAnimationFrame(this.rafId);

    if (victory && this.state.score > 0) {
      submitLeaderboardEntry({
        name: this.profile.name || "นักสู้",
        level: this.profile.level,
        score: this.state.score
      }).catch(() => {});
    }

    const modal = document.getElementById("battle-result-modal");
    if (modal) {
      document.getElementById("result-title").textContent = victory ? "🏆 STAGE CLEAR!" : "💀 KNOCKOUT!";
      document.getElementById("result-desc").textContent = victory
        ? `ผ่านด่าน ${this.state.stage} สำเร็จ! คะแนนรวม ${this.state.score}`
        : `พ่ายแพ้ในเวฟ ${this.state.wave} ลองอัปคลาสหรือหยิบเก้าอี้โยนช่วยสู้ดูนะ!`;
      document.getElementById("btn-result-next")?.classList.toggle("hidden", !victory);
      modal.classList.remove("hidden");
    }
  }

  exitBattleToLobby() {
    this.battleActive = false;
    this.stopStageBgm();
    if (this.rafId) cancelAnimationFrame(this.rafId);
    if (this.isOnlineMatch) this.mp.leaveRoom();
    document.getElementById("battle-screen")?.classList.add("hidden");
    document.getElementById("lobby-screen")?.classList.remove("hidden");
    this.renderLobby();
    this.refreshLeaderboard();
  }

  startStageBgm(bg) {
    this.stopStageBgm();
    if (!this.soundEnabled) return;
    if (bg?.sounds?.bgm) {
      try {
        this.bgmAudio = new Audio(bg.sounds.bgm);
        this.bgmAudio.loop = true;
        this.bgmAudio.volume = 0.35;
        this.bgmAudio.play().catch(() => {});
      } catch {
        // ignore
      }
    }
    if (bg?.sounds?.ambient) {
      try {
        this.ambientAudio = new Audio(bg.sounds.ambient);
        this.ambientAudio.loop = true;
        this.ambientAudio.volume = 0.3;
        this.ambientAudio.play().catch(() => {});
      } catch {
        // ignore
      }
    }
  }

  stopStageBgm() {
    if (this.bgmAudio) {
      this.bgmAudio.pause();
      this.bgmAudio = null;
    }
    if (this.ambientAudio) {
      this.ambientAudio.pause();
      this.ambientAudio = null;
    }
  }

  playSoundUrl(url, fallbackFreq = 440, fallbackDur = 0.08, volume = 0.65) {
    if (!this.soundEnabled) return;
    if (url) {
      try {
        const audio = new Audio(url);
        audio.volume = volume;
        audio.play().catch(() => this.playTone(fallbackFreq, fallbackDur));
        return;
      } catch {
        // fallback below
      }
    }
    this.playTone(fallbackFreq, fallbackDur);
  }

  playTone(freq = 440, dur = 0.08) {
    if (!this.soundEnabled) return;
    try {
      this.audioCtx = this.audioCtx || new (window.AudioContext || window.webkitAudioContext)();
      const osc = this.audioCtx.createOscillator();
      const gain = this.audioCtx.createGain();
      osc.frequency.value = freq;
      gain.gain.value = 0.07;
      osc.connect(gain);
      gain.connect(this.audioCtx.destination);
      osc.start();
      osc.stop(this.audioCtx.currentTime + dur);
    } catch {
      // ignore audio context restrictions
    }
  }

  showToast(msg) {
    const el = document.getElementById("toast-banner");
    if (!el) return;
    el.textContent = msg;
    el.classList.remove("hidden");
    clearTimeout(this.toastTimer);
    this.toastTimer = setTimeout(() => el.classList.add("hidden"), 2600);
  }
}

window.addEventListener("DOMContentLoaded", () => {
  new ChibiFighterApp();
});
