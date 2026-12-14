/**
 * Firebase Realtime Database Multiplayer (rooms/{roomId}) & Leaderboard (game_data/leaderboard)
 * - รองรับห้องดวล 1v1 และ 2v2
 * - ซิงก์ตำแหน่งรถ, องศา, แรงยิง, ทิศทางลม, หลุมระเบิด (craters), HP และสีหน้า Dynamic Reaction Heads
 * - ติดตั้ง onDisconnect() ล้างผู้เล่นและห้องว่างอัตโนมัติ
 */

import {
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
    this.roomsListRef = null;
    this.lastProcessedShotId = null;
  }

  get available() {
    return isFirebaseConfigured && Boolean(db);
  }

  /**
   * ฟังรายการห้องทั้งหมดที่เปิดรออยู่ (rooms)
   */
  subscribeRoomList(callback) {
    if (!this.available) {
      callback([]);
      return () => {};
    }
    const listRef = ref(db, "rooms");
    const handler = (snap) => {
      const val = snap.val() || {};
      const list = Object.values(val)
        .filter((r) => r && r.roomId && r.status !== "ended")
        .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
      callback(list);
    };
    onValue(listRef, handler);
    return () => off(listRef, "value", handler);
  }

  /**
   * สร้างห้องใหม่ (1v1 หรือ 2v2) พร้อมฉากพื้นหลังและสภาพภูมิอากาศที่ Host เลือก
   */
  async createRoom(mode = "1v1", playerPayload, envOptions = {}) {
    if (!this.available) {
      throw new Error("กรุณาใส่ firebaseConfig ใน js/firebase-config.js เพื่อเปิดใช้งาน Multiplayer ออนไลน์");
    }
    await this.leaveRoom();

    const roomId = generateRoomCode();
    const maxPlayers = mode === "2v2" ? 4 : 2;
    const mapSeed = Math.floor(1000 + Math.random() * 90000);
    const themeIndex = envOptions.themeIndex ?? 0;
    const themeId = envOptions.themeId || "eclipse";
    const weatherId = envOptions.weatherId || "heavy_gravity";

    const hostPlayer = {
      ...playerPayload,
      id: this.playerId,
      team: 0,
      ready: true,
      joinedAt: Date.now()
    };

    const roomData = {
      roomId,
      mode,
      maxPlayers,
      hostId: this.playerId,
      status: "waiting",
      mapSeed,
      themeIndex,
      themeId,
      weatherId,
      wind: Math.floor(Math.random() * 17) - 8,
      turnIndex: 0,
      turnNumber: 1,
      turnOrder: [this.playerId],
      craters: [],
      lastShot: null,
      createdAt: serverTimestamp(),
      players: {
        [this.playerId]: hostPlayer
      }
    };

    const rRef = ref(db, `rooms/${roomId}`);
    await set(rRef, roomData);

    // ตั้งค่า onDisconnect ให้ลบผู้เล่น (และลบห้องถ้ายังรออยู่) อัตโนมัติเมื่อหลุดการเชื่อมต่อ
    const myPlayerRef = ref(db, `rooms/${roomId}/players/${this.playerId}`);
    onDisconnect(myPlayerRef).remove();
    onDisconnect(rRef).update({ hostDisconnectedAt: serverTimestamp() });

    this.roomId = roomId;
    this.isHost = true;
    this.roomRef = rRef;
    this.lastProcessedShotId = null;
    return roomId;
  }

  /**
   * เข้าร่วมห้องที่มีอยู่แล้ว
   */
  async joinRoom(roomId, playerPayload) {
    if (!this.available) {
      throw new Error("กรุณาใส่ firebaseConfig ใน js/firebase-config.js เพื่อเปิดใช้งาน Multiplayer ออนไลน์");
    }
    const cleanId = roomId.trim().toUpperCase();
    const rRef = ref(db, `rooms/${cleanId}`);
    const snap = await get(rRef);
    if (!snap.exists()) {
      throw new Error(`ไม่พบห้องรหัส ${cleanId}`);
    }
    const room = snap.val();
    if (room.status !== "waiting") {
      throw new Error("ห้องนี้เริ่มเกมไปแล้ว");
    }
    const currentPlayers = Object.values(room.players || {});
    if (currentPlayers.length >= (room.maxPlayers || 2)) {
      throw new Error("ห้องนี้ผู้เล่นเต็มแล้ว");
    }

    // จัดทีมอัตโนมัติให้สมดุล (Team 0 vs Team 1)
    const team0Count = currentPlayers.filter((p) => p.team === 0).length;
    const team1Count = currentPlayers.filter((p) => p.team === 1).length;
    const assignedTeam = team1Count < team0Count ? 1 : 0;

    const myPlayer = {
      ...playerPayload,
      id: this.playerId,
      team: assignedTeam,
      ready: true,
      joinedAt: Date.now()
    };

    const myPlayerRef = ref(db, `rooms/${cleanId}/players/${this.playerId}`);
    await set(myPlayerRef, myPlayer);
    onDisconnect(myPlayerRef).remove();

    this.roomId = cleanId;
    this.isHost = room.hostId === this.playerId;
    this.roomRef = rRef;
    this.lastProcessedShotId = null;
    return cleanId;
  }

  /**
   * ฟังการอัปเดตสถานะห้องแบบ Real-time
   */
  subscribeCurrentRoom(onRoomUpdate) {
    if (!this.available || !this.roomId) return;
    if (this.roomUnsub) this.roomUnsub();

    const rRef = ref(db, `rooms/${this.roomId}`);
    const handler = async (snap) => {
      const room = snap.val();
      if (!room) {
        onRoomUpdate(null);
        return;
      }
      // หากไม่มีผู้เล่นเหลือ ลบห้องทิ้ง
      const playerIds = Object.keys(room.players || {});
      if (playerIds.length === 0) {
        await remove(rRef).catch(() => {});
        onRoomUpdate(null);
        return;
      }
      // โอนสิทธิ์ Host ถ้า Host เดิมหลุดออก
      if (!room.players[room.hostId] && playerIds[0] === this.playerId) {
        this.isHost = true;
        update(rRef, { hostId: this.playerId }).catch(() => {});
      }
      onRoomUpdate(room);
    };
    onValue(rRef, handler);
    this.roomUnsub = () => off(rRef, "value", handler);
  }

  /**
   * Host สั่งเริ่มเกมในห้อง Multiplayer (วางตำแหน่งผู้เล่นและลำดับเทิร์น)
   */
  async startRoomBattle(room) {
    if (!this.available || !this.roomId || !this.isHost) return;
    const players = Object.values(room.players || {});
    if (players.length < 2) {
      throw new Error("ต้องมีผู้เล่นอย่างน้อย 2 คนจึงจะเริ่มดวลได้");
    }

    const team0 = players.filter((p) => p.team === 0);
    const team1 = players.filter((p) => p.team === 1);
    // ถ้าทุกคนอยู่ทีมเดียวกัน แบ่งครึ่งอัตโนมัติ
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

    t0.forEach((p, idx) => {
      const spawnX = 190 + idx * 140;
      updates[`players/${p.id}/team`] = 0;
      updates[`players/${p.id}/x`] = spawnX;
      updates[`players/${p.id}/facing`] = 1;
      updates[`players/${p.id}/angle`] = 45;
      updates[`players/${p.id}/hp`] = p.maxHp || 1000;
      updates[`players/${p.id}/alive`] = true;
      updates[`players/${p.id}/reaction`] = "idle";
    });
    t1.forEach((p, idx) => {
      const spawnX = 1010 - idx * 140;
      updates[`players/${p.id}/team`] = 1;
      updates[`players/${p.id}/x`] = spawnX;
      updates[`players/${p.id}/facing`] = -1;
      updates[`players/${p.id}/angle`] = 45;
      updates[`players/${p.id}/hp`] = p.maxHp || 1000;
      updates[`players/${p.id}/alive`] = true;
      updates[`players/${p.id}/reaction`] = "idle";
    });

    updates.status = "playing";
    updates.turnOrder = turnOrder;
    updates.turnIndex = 0;
    updates.wind = Math.floor(Math.random() * 19) - 9;
    updates.craters = [];
    updates.lastShot = null;

    await update(ref(db, `rooms/${this.roomId}`), updates);
  }

  /**
   * ซิงก์การเปลี่ยนฉากพื้นหลัง / สภาพภูมิอากาศในห้อง
   */
  syncEnvironment(themeId, weatherId) {
    if (!this.available || !this.roomId) return;
    update(ref(db, `rooms/${this.roomId}`), { themeId, weatherId }).catch(() => {});
  }

  /**
   * ซิงก์ตำแหน่ง/องศา/สีหน้า (Reaction Head) ของตัวเองแบบ Real-time
   */
  syncMyUnitState(partial) {
    if (!this.available || !this.roomId) return;
    update(ref(db, `rooms/${this.roomId}/players/${this.playerId}`), partial).catch(() => {});
  }

  /**
   * ส่งคำสั่งยิงกระสุนให้เพื่อนในห้องเห็นวิถีเดียวกันทันที
   */
  async broadcastShot(shotPayload) {
    if (!this.available || !this.roomId) return;
    const shot = {
      ...shotPayload,
      id: "shot_" + Date.now() + "_" + Math.floor(Math.random() * 999),
      ts: Date.now()
    };
    this.lastProcessedShotId = shot.id;
    await update(ref(db, `rooms/${this.roomId}`), { lastShot: shot });
  }

  /**
   * ซิงก์ผลหลังการระเบิด (หลุมระเบิดบนพื้น, HP ทุกตัว, แรงลมใหม่ และสลับเทิร์น)
   */
  async commitTurnResult({ units, craters, nextTurnIndex, nextWind, hazardTargetY, winnerTeam = null }) {
    if (!this.available || !this.roomId) return;
    const updates = {
      craters,
      turnIndex: nextTurnIndex,
      wind: nextWind
    };
    if (typeof hazardTargetY === "number") {
      updates.hazardTargetY = Math.round(hazardTargetY);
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
    await update(ref(db, `rooms/${this.roomId}`), updates);
  }

  /**
   * ออกจากห้องและล้างข้อมูลตัวเอง (ถ้าไม่เหลือใคร ลบห้องทันที)
   */
  async leaveRoom() {
    if (this.roomUnsub) {
      this.roomUnsub();
      this.roomUnsub = null;
    }
    if (this.available && this.roomId) {
      const rRef = ref(db, `rooms/${this.roomId}`);
      const myRef = ref(db, `rooms/${this.roomId}/players/${this.playerId}`);
      try {
        await remove(myRef);
        const snap = await get(ref(db, `rooms/${this.roomId}/players`));
        if (!snap.exists() || Object.keys(snap.val() || {}).length === 0) {
          await remove(rRef);
        }
      } catch {
        // ignore
      }
    }
    this.roomId = null;
    this.isHost = false;
    this.roomRef = null;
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
