/**
 * Firebase Realtime Database Multiplayer (rooms/{roomId}) & Leaderboard (game_data/leaderboard)
 * - จำกัดจำนวนห้องสูงสุดไม่เกิน 20 ห้อง (MAX_ACTIVE_ROOMS = 20)
 * - ล้างห้องที่จบเกมแล้ว (ended) ห้องร้าง หรือห้องหมดอายุออกจาก Firebase อัตโนมัติทันที
 * - รีเซ็ตสถานะด่าน หลุมระเบิด เลือด ตำแหน่ง และระดับน้ำใหม่ 100% ทุกครั้งไม่ให้ค้างผลแพ้/ชนะจากรอบเก่า
 * - ซิงก์ระดับน้ำ/ลาวา (hazardY) จาก Host แบบ Real-time ให้ผู้เล่นทุกเครื่องเห็นระดับน้ำเท่ากันเป๊ะ!
 */

import {
  firebaseConfig,
  db,
  isFirebaseConfigured,
  ref,
  set,
  get,
  update,
  remove,
  onValue,
  off,
  onDisconnect,
  serverTimestamp,
  dbRead,
  dbWrite
} from "./firebase-config.js";

export const MAX_ACTIVE_ROOMS = 20;
export const ROOM_TTL_MS = 10 * 60 * 1000; // ลบห้องที่อยู่เกิน 10 นาทีอัตโนมัติ

function isRoomStale(r, now = Date.now()) {
  if (!r || !r.roomId) return true;
  const playerCount = r.players ? Object.keys(r.players).length : 0;
  if (playerCount === 0 || r.status === "ended") return true;
  const created = Number(r.createdAtMs || r.createdAt || 0);
  const updated = Number(r.updatedAtMs || created || 0);
  if (!created || !updated) return true;
  if (now - created > ROOM_TTL_MS) return true;
  if (now - updated > ROOM_TTL_MS) return true;
  return false;
}

function generateRoomCode() {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let code = "";
  for (let i = 0; i < 5; i++) {
    code += chars[Math.floor(Math.random() * chars.length)];
  }
  return code;
}

export class MultiplayerManager {
  constructor() {
    this.playerId = "p_" + Math.random().toString(36).slice(2, 10);
    this.roomId = null;
    this.isHost = false;
    this.roomRef = null;
    this.roomUnsub = null;
    this.lastProcessedShotId = null;
    this.currentMatchId = null;
    this.roomStatus = "waiting";

    if (typeof window !== "undefined") {
      window.addEventListener("pagehide", () => this.quickBeaconCleanup());
    }
  }

  quickBeaconCleanup() {
    if (!this.available || !this.roomId || !firebaseConfig?.databaseURL) return;
    const base = firebaseConfig.databaseURL.replace(/\/$/, "");
    const targetPath =
      this.isHost && this.roomStatus === "waiting"
        ? `rooms/${this.roomId}.json`
        : `rooms/${this.roomId}/players/${this.playerId}.json`;
    try {
      fetch(`${base}/${targetPath}`, { method: "DELETE", keepalive: true }).catch(() => {});
    } catch {
      // ignore
    }
  }

  get available() {
    return isFirebaseConfigured && Boolean(db);
  }

  /**
   * ตรวจสอบและลบห้องที่จบแล้ว / ห้องว่างไม่มีคน / ห้องผีค้างเก่า ออกจาก Firebase ทันที
   */
  async cleanupStaleRooms() {
    if (!this.available) return [];
    const snap = await get(ref(db, "rooms"));
    if (!snap.exists()) return [];
    const val = snap.val() || {};
    const now = Date.now();
    const activeList = [];
    const removals = [];

    for (const [key, r] of Object.entries(val)) {
      if (isRoomStale(r, now)) {
        removals.push(remove(ref(db, `rooms/${key}`)).catch(() => {}));
      } else {
        activeList.push(r);
      }
    }

    if (removals.length > 0) {
      await Promise.all(removals);
    }
    return activeList.sort((a, b) => (b.createdAtMs || 0) - (a.createdAtMs || 0));
  }

  /**
   * ฟังรายการห้องทั้งหมดที่เปิดอยู่ พร้อมกวาดล้างห้องร้าง/เกิน 5 นาทีออกอัตโนมัติ
   */
  subscribeRoomList(callback) {
    if (!this.available) {
      callback([]);
      return () => {};
    }
    const listRef = ref(db, "rooms");
    const handler = (snap) => {
      const val = snap.val() || {};
      const now = Date.now();
      const list = [];

      for (const [key, r] of Object.entries(val)) {
        if (isRoomStale(r, now)) {
          remove(ref(db, `rooms/${key}`)).catch(() => {});
        } else {
          list.push(r);
        }
      }

      list.sort((a, b) => (b.createdAtMs || 0) - (a.createdAtMs || 0));
      callback(list.slice(0, MAX_ACTIVE_ROOMS));
    };
    onValue(listRef, handler);
    this.cleanupStaleRooms().catch(() => {});
    const sweepTimer = setInterval(() => {
      this.cleanupStaleRooms().catch(() => {});
    }, 15000);
    return () => {
      clearInterval(sweepTimer);
      off(listRef, "value", handler);
    };
  }

  /**
   * สร้างห้องใหม่ (จำกัดไม่เกิน 20 ห้องทั้งระบบ!)
   */
  async createRoom(mode = "1v1", playerPayload, envOptions = {}) {
    if (!this.available) {
      throw new Error("กรุณาใส่ firebaseConfig ใน js/firebase-config.js เพื่อเปิดใช้งาน Multiplayer ออนไลน์");
    }
    await this.leaveRoom();

    // 1. ล้างห้องเก่าที่จบแล้วออกก่อน แล้วเช็กโควตา 20 ห้อง
    const activeRooms = await this.cleanupStaleRooms();
    if (activeRooms.length >= MAX_ACTIVE_ROOMS) {
      throw new Error(`ขณะนี้มีห้องเปิดเต็มโควตา ${MAX_ACTIVE_ROOMS} ห้องแล้ว กรุณาเข้าร่วมห้องที่มีอยู่หรือรอห้องเดิมจบเกม`);
    }

    // สุ่มรหัสห้องไม่ให้ซ้ำกับห้องที่เปิดอยู่
    let roomId = generateRoomCode();
    const existingIds = new Set(activeRooms.map((r) => r.roomId));
    while (existingIds.has(roomId)) {
      roomId = generateRoomCode();
    }

    const maxPlayers = mode === "2v2" ? 4 : 2;
    const mapSeed = Math.floor(1000 + Math.random() * 90000);
    const themeIndex = envOptions.themeIndex ?? 0;
    const themeId = envOptions.themeId || "eclipse";
    const weatherId = envOptions.weatherId || "heavy_gravity";
    const now = Date.now();

    const hostPlayer = {
      ...playerPayload,
      id: this.playerId,
      team: 0,
      ready: true,
      alive: true,
      hitCount: 0,
      joinedAt: now
    };

    const roomData = {
      roomId,
      matchId: "m_" + now,
      mode,
      maxPlayers,
      hostId: this.playerId,
      status: "waiting",
      winnerTeam: null,
      mapSeed,
      themeIndex,
      themeId,
      weatherId,
      hazardY: 554,
      wind: Math.floor(Math.random() * 17) - 8,
      turnIndex: 0,
      turnNumber: 1,
      turnOrder: [this.playerId],
      craters: [],
      lastShot: null,
      createdAt: serverTimestamp(),
      createdAtMs: now,
      updatedAtMs: now,
      players: {
        [this.playerId]: hostPlayer
      }
    };

    const rRef = ref(db, `rooms/${roomId}`);
    await set(rRef, roomData);

    // ถ้า Host หลุดตอนยังรอคนคนเดียว ให้ลบทั้งห้องทิ้งทันที ไม่สร้าง Ghost Room!
    onDisconnect(rRef).remove();

    this.roomId = roomId;
    this.isHost = true;
    this.roomRef = rRef;
    this.roomStatus = "waiting";
    this.lastProcessedShotId = null;
    this.currentMatchId = roomData.matchId;
    return roomId;
  }

  /**
   * เข้าร่วมห้องที่มีอยู่แล้ว
   */
  async joinRoom(roomId, playerPayload) {
    if (!this.available) {
      throw new Error("กรุณาใส่ firebaseConfig ใน js/firebase-config.js เพื่อเปิดใช้งาน Multiplayer ออนไลน์");
    }
    await this.leaveRoom();

    const cleanId = roomId.trim().toUpperCase();
    const rRef = ref(db, `rooms/${cleanId}`);
    const snap = await get(rRef);
    if (!snap.exists()) {
      throw new Error(`ไม่พบห้องรหัส ${cleanId} (ห้องอาจจบเกมและถูกลบไปแล้ว)`);
    }
    const room = snap.val();
    if (room.status !== "waiting") {
      throw new Error("ห้องนี้เริ่มเกมหรือจบเกมไปแล้ว");
    }
    const currentPlayers = Object.values(room.players || {});
    if (currentPlayers.length >= (room.maxPlayers || 2)) {
      throw new Error("ห้องนี้ผู้เล่นเต็มแล้ว");
    }

    const team0Count = currentPlayers.filter((p) => p.team === 0).length;
    const team1Count = currentPlayers.filter((p) => p.team === 1).length;
    const assignedTeam = team1Count < team0Count ? 1 : 0;

    const myPlayer = {
      ...playerPayload,
      id: this.playerId,
      team: assignedTeam,
      ready: true,
      alive: true,
      hitCount: 0,
      joinedAt: Date.now()
    };

    const myPlayerRef = ref(db, `rooms/${cleanId}/players/${this.playerId}`);
    await set(myPlayerRef, myPlayer);
    await update(rRef, { updatedAtMs: Date.now() }).catch(() => {});
    onDisconnect(myPlayerRef).remove();

    this.roomId = cleanId;
    this.isHost = room.hostId === this.playerId;
    this.roomRef = rRef;
    this.lastProcessedShotId = null;
    this.currentMatchId = room.matchId || null;
    return cleanId;
  }

  /**
   * ฟังการอัปเดตสถานะห้องแบบ Real-time
   */
  subscribeCurrentRoom(onRoomUpdate) {
    if (!this.available || !this.roomId) return;
    if (this.roomUnsub) this.roomUnsub();

    const watchedRoomId = this.roomId;
    const rRef = ref(db, `rooms/${watchedRoomId}`);
    const handler = async (snap) => {
      if (this.roomId !== watchedRoomId) return;
      const room = snap.val();
      if (!room || !room.roomId) {
        onRoomUpdate(null);
        return;
      }
      const playerIds = Object.keys(room.players || {});
      this.roomStatus = room.status || "waiting";
      if (playerIds.length === 0) {
        await remove(rRef).catch(() => {});
        onRoomUpdate(null);
        return;
      }
      // เมื่อมีผู้เล่น >= 2 คนในห้อง ให้ยกเลิก onDisconnect ลบทั้งห้องของ Host แล้วเปลี่ยนเป็นลบเฉพาะตัวผู้เล่นแทน
      if (this.isHost && playerIds.length >= 2) {
        onDisconnect(rRef).cancel().catch(() => {});
        onDisconnect(ref(db, `rooms/${watchedRoomId}/players/${this.playerId}`)).remove();
      }
      // โอนสิทธิ์ Host ถ้า Host เดิมหลุดออก
      if (!room.players[room.hostId] && playerIds[0] === this.playerId) {
        this.isHost = true;
        update(rRef, { hostId: this.playerId, updatedAtMs: Date.now() }).catch(() => {});
      }
      onRoomUpdate(room);
    };
    onValue(rRef, handler);
    this.roomUnsub = () => off(rRef, "value", handler);
  }

  /**
   * Host สั่งเริ่มเกมใหม่ ล้างค่าเก่าจากรอบก่อน 100% (สุ่มด่านใหม่, ลบหลุมเก่า, รีเซ็ต HP/y/ระดับน้ำ)
   */
  async startRoomBattle(room, freshEnv = {}) {
    if (!this.available || !this.roomId || !this.isHost) return;
    const players = Object.values(room.players || {});
    if (players.length < 2) {
      throw new Error("ต้องมีผู้เล่นอย่างน้อย 2 คนจึงจะเริ่มดวลได้");
    }

    const team0 = players.filter((p) => p.team === 0);
    const team1 = players.filter((p) => p.team === 1);
    if (team0.length === 0 || team1.length === 0) {
      players.forEach((p, idx) => {
        p.team = idx % 2;
      });
    }

    const updates = {};
    const turnOrder = [];
    const t0 = players.filter((p) => p.team === 0);
    const t1 = players.filter((p) => p.team === 1);
    const maxLen = Math.max(t0.length, t1.length);
    for (let i = 0; i < maxLen; i++) {
      if (t0[i]) turnOrder.push(t0[i].id);
      if (t1[i]) turnOrder.push(t1[i].id);
    }

    const cleanStatuses = {
      stunTurns: 0,
      slowTurns: 0,
      shieldTurns: 0,
      shieldReducePct: 0,
      lifestealActive: false
    };

    t0.forEach((p, idx) => {
      const spawnX = 160 + idx * 72;
      updates[`players/${p.id}/team`] = 0;
      updates[`players/${p.id}/x`] = spawnX;
      updates[`players/${p.id}/y`] = null; // ให้คำนวณวางบนยอดเนินใหม่เสมอ ไม่ใช้ค่า y จมน้ำจากด่านเก่า!
      updates[`players/${p.id}/facing`] = 1;
      updates[`players/${p.id}/angle`] = 52;
      updates[`players/${p.id}/hp`] = p.maxHp || 1000;
      updates[`players/${p.id}/hitCount`] = 0;
      updates[`players/${p.id}/alive`] = true;
      updates[`players/${p.id}/reaction`] = "idle";
      updates[`players/${p.id}/statuses`] = cleanStatuses;
    });

    t1.forEach((p, idx) => {
      const spawnX = 960 - idx * 72;
      updates[`players/${p.id}/team`] = 1;
      updates[`players/${p.id}/x`] = spawnX;
      updates[`players/${p.id}/y`] = null;
      updates[`players/${p.id}/facing`] = -1;
      updates[`players/${p.id}/angle`] = 52;
      updates[`players/${p.id}/hp`] = p.maxHp || 1000;
      updates[`players/${p.id}/hitCount`] = 0;
      updates[`players/${p.id}/alive`] = true;
      updates[`players/${p.id}/reaction`] = "idle";
      updates[`players/${p.id}/statuses`] = cleanStatuses;
    });

    const newMatchId = "m_" + Date.now();
    this.currentMatchId = newMatchId;
    this.lastProcessedShotId = null;

    updates.matchId = newMatchId;
    updates.mapSeed = Math.floor(1000 + Math.random() * 90000);
    if (freshEnv.themeId) updates.themeId = freshEnv.themeId;
    if (freshEnv.weatherId) updates.weatherId = freshEnv.weatherId;
    updates.status = "playing";
    updates.winnerTeam = null;
    updates.hazardY = 554;
    updates.turnOrder = turnOrder;
    updates.turnIndex = 0;
    updates.turnNumber = 1;
    updates.wind = Math.floor(Math.random() * 19) - 9;
    updates.craters = [];
    updates.lastShot = null;
    updates.updatedAtMs = Date.now();

    await update(ref(db, `rooms/${this.roomId}`), updates);
  }

  /**
   * Host ซิงก์ระดับน้ำ/ลาวา (hazardY) อย่างต่อเนื่องเพื่อให้ทุกเครื่องมีระดับน้ำเท่ากัน 100%
   */
  syncHazardLevel(hazardY) {
    if (!this.available || !this.roomId || !this.isHost) return;
    update(ref(db, `rooms/${this.roomId}`), {
      hazardY: Number(hazardY.toFixed(1)),
      updatedAtMs: Date.now()
    }).catch(() => {});
  }

  syncCraters(craters) {
    if (!this.available || !this.roomId || !Array.isArray(craters)) return;
    update(ref(db, `rooms/${this.roomId}`), {
      craters,
      updatedAtMs: Date.now()
    }).catch(() => {});
  }

  syncMyUnitState(partial) {
    if (!this.available || !this.roomId) return;
    update(ref(db, `rooms/${this.roomId}/players/${this.playerId}`), partial).catch(() => {});
  }

  async broadcastShot(shotPayload) {
    if (!this.available || !this.roomId) return;
    const shot = {
      ...shotPayload,
      id: "shot_" + Date.now() + "_" + Math.floor(Math.random() * 999),
      ts: Date.now()
    };
    this.lastProcessedShotId = shot.id;
    await update(ref(db, `rooms/${this.roomId}`), {
      lastShot: shot,
      updatedAtMs: Date.now()
    });
  }

  async commitTurnResult({ units, craters, nextTurnIndex, nextWind, hazardY, winnerTeam = null }) {
    if (!this.available || !this.roomId) return;
    const targetRoomId = this.roomId;
    const updates = {
      craters,
      turnIndex: nextTurnIndex,
      wind: nextWind,
      updatedAtMs: Date.now()
    };
    if (typeof hazardY === "number") {
      updates.hazardY = Number(hazardY.toFixed(1));
    }
    if (winnerTeam !== null) {
      updates.status = "ended";
      updates.winnerTeam = winnerTeam;
    }
    for (const u of units) {
      updates[`players/${u.id}/x`] = Math.round(u.x);
      updates[`players/${u.id}/y`] = Math.round(u.y);
      updates[`players/${u.id}/hp`] = Math.max(0, Math.round(u.hp));
      updates[`players/${u.id}/hitCount`] = u.hitCount || 0;
      updates[`players/${u.id}/alive`] = Boolean(u.alive);
      updates[`players/${u.id}/reaction`] = u.reaction || "idle";
      updates[`players/${u.id}/statuses`] = u.statuses || {};
    }
    await update(ref(db, `rooms/${targetRoomId}`), updates);

    // เมื่อเกมจบแล้ว ให้ลบห้องนั้นทิ้งออกจาก Firebase อัตโนมัติหลัง 1.8 วินาที (หลังทุกเครื่องขึ้นหน้าสรุปผลแล้ว)
    if (winnerTeam !== null) {
      setTimeout(() => {
        remove(ref(db, `rooms/${targetRoomId}`)).catch(() => {});
      }, 1800);
    }
  }

  /**
   * ลบห้องทันทีเมื่อจบเกมแล้วกดออก
   */
  async destroyCurrentRoom() {
    const targetId = this.roomId;
    if (this.roomUnsub) {
      this.roomUnsub();
      this.roomUnsub = null;
    }
    this.roomId = null;
    this.isHost = false;
    this.roomRef = null;
    this.currentMatchId = null;
    this.lastProcessedShotId = null;
    if (this.available && targetId) {
      await remove(ref(db, `rooms/${targetId}`)).catch(() => {});
    }
  }

  async leaveRoom() {
    if (this.roomUnsub) {
      this.roomUnsub();
      this.roomUnsub = null;
    }
    if (this.available && this.roomId) {
      const rId = this.roomId;
      const rRef = ref(db, `rooms/${rId}`);
      const myRef = ref(db, `rooms/${rId}/players/${this.playerId}`);
      try {
        onDisconnect(rRef).cancel().catch(() => {});
        onDisconnect(myRef).cancel().catch(() => {});
        await remove(myRef);
        const snap = await get(ref(db, `rooms/${rId}`));
        const room = snap.val();
        const remaining = room && room.players ? Object.keys(room.players).length : 0;
        if (!room || remaining === 0 || room.status === "ended") {
          await remove(rRef);
        }
      } catch {
        // ignore
      }
    }
    this.roomId = null;
    this.isHost = false;
    this.roomRef = null;
    this.currentMatchId = null;
    this.lastProcessedShotId = null;
  }
}

// =========================================================================
// Leaderboard Service (game_data/leaderboard)
// =========================================================================
export async function fetchLeaderboard(limit = 15) {
  const data = await dbRead("game_data/leaderboard");
  if (!data) return [];
  return Object.values(data)
    .filter((entry) => entry && entry.name)
    .sort((a, b) => (b.score || 0) - (a.score || 0))
    .slice(0, limit);
}

export async function submitLeaderboardEntry(entry) {
  const safeKey = (entry.name || "pilot").toLowerCase().replace(/[^a-z0-9_-]/g, "_").slice(0, 24) || "pilot";
  const current = (await dbRead("game_data/leaderboard")) || {};
  const prev = current[safeKey] || {};
  const merged = {
    id: safeKey,
    name: entry.name,
    score: Math.max(prev.score || 0, Math.round(entry.score || 0)),
    wins: Math.max(prev.wins || 0, entry.wins || 0),
    maxStage: Math.max(prev.maxStage || 0, entry.maxStage || 0),
    level: Math.max(prev.level || 1, entry.level || 1),
    className: entry.className || prev.className || "Armor Chibi",
    headUrl: entry.headUrl || prev.headUrl || "",
    updatedAt: Date.now()
  };
  current[safeKey] = merged;
  await dbWrite("game_data/leaderboard", current);
  return merged;
}
