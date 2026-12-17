/**
 * Firebase Realtime Database Multiplayer (สูงสุด 4 คน/ห้อง) & Leaderboard
 * ---------------------------------------------------------------------
 * - รองรับเล่นออนไลน์สูงสุด 4 คน/ห้อง (Co-op / Brawl ผ่านด่านเป็นเวฟ)
 * - ซิงก์ตำแหน่ง (x, y, z, facing), การโจมตี/โยนของ, เลือด, เวฟ, บอส, ไอเทมดรอป และสถานะหัว/รีแอคชันแบบกระชับ
 * - ไม่ส่งไฟล์รูปภาพทุกเฟรม (ส่ง headUrl ครั้งเดียวตอนเข้าห้อง/เริ่มเกม และซิงก์ reaction key แทน)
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
  onDisconnect,
  serverTimestamp,
  dbRead,
  dbWrite
} from "./firebase-config.js";

export const MAX_ACTIVE_ROOMS = 20;
export const MAX_ROOM_PLAYERS = 4;
export const ROOM_TTL_MS = 10 * 60 * 1000;

function isRoomStale(r, now = Date.now()) {
  if (!r || !r.roomId) return true;
  const playerCount = r.players ? Object.keys(r.players).length : 0;
  if (playerCount === 0 || r.status === "ended") return true;
  const created = Number(r.createdAtMs || r.createdAt || 0);
  const updated = Number(r.updatedAtMs || created || 0);
  if (!created || !updated) return true;
  if (now - created > ROOM_TTL_MS || now - updated > ROOM_TTL_MS) return true;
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
    this.roomUnsub = null;
    this.roomStatus = "waiting";

    if (typeof window !== "undefined") {
      window.addEventListener("pagehide", () => this.quickBeaconCleanup());
    }
  }

  get available() {
    return isFirebaseConfigured && Boolean(db);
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

  async cleanupStaleRooms() {
    if (!this.available) return [];
    try {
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
      if (removals.length) await Promise.all(removals);
      return activeList;
    } catch {
      return [];
    }
  }

  async listOpenRooms() {
    if (!this.available) return [];
    const active = await this.cleanupStaleRooms();
    return active
      .filter((r) => r.status === "waiting")
      .sort((a, b) => Number(b.createdAtMs || 0) - Number(a.createdAtMs || 0));
  }

  async createRoom({ playerName, classId, headUrl, stage = 1 }, onRoomUpdate) {
    if (!this.available) throw new Error("Firebase ยังไม่พร้อมใช้งาน (กำลังใช้โหมดออฟไลน์บนเครื่อง)");

    const activeRooms = await this.cleanupStaleRooms();
    if (activeRooms.length >= MAX_ACTIVE_ROOMS) {
      throw new Error(`ห้องออนไลน์เต็มครบ ${MAX_ACTIVE_ROOMS} ห้องแล้ว`);
    }

    const roomId = generateRoomCode();
    const now = Date.now();
    this.roomId = roomId;
    this.isHost = true;
    this.roomStatus = "waiting";

    const compactHead = headUrl && headUrl.length < 48000 ? headUrl : "";

    const roomData = {
      roomId,
      mode: "coop4",
      maxPlayers: MAX_ROOM_PLAYERS,
      status: "waiting",
      stage,
      hostId: this.playerId,
      createdAtMs: now,
      updatedAtMs: now,
      players: {
        [this.playerId]: {
          id: this.playerId,
          name: playerName,
          classId,
          headUrl: compactHead,
          reaction: "idle",
          x: 180,
          y: 420,
          z: 0,
          facing: 1,
          hp: 400,
          maxHp: 400,
          hitCount: 0,
          ready: true
        }
      }
    };

    await set(ref(db, `rooms/${roomId}`), roomData);
    onDisconnect(ref(db, `rooms/${roomId}/players/${this.playerId}`)).remove().catch(() => {});
    this.subscribeRoom(roomId, onRoomUpdate);
    return roomId;
  }

  async joinRoom(roomId, { playerName, classId, headUrl }, onRoomUpdate) {
    if (!this.available) throw new Error("Firebase ยังไม่พร้อมใช้งาน");
    const cleanCode = String(roomId || "").trim().toUpperCase();
    const snap = await get(ref(db, `rooms/${cleanCode}`));
    if (!snap.exists()) throw new Error("ไม่พบห้องรหัสนี้");

    const room = snap.val();
    if (isRoomStale(room)) {
      await remove(ref(db, `rooms/${cleanCode}`)).catch(() => {});
      throw new Error("ห้องนี้หมดอายุหรือจบเกมไปแล้ว");
    }

    const players = room.players || {};
    const count = Object.keys(players).length;
    if (!players[this.playerId] && count >= MAX_ROOM_PLAYERS) {
      throw new Error(`ห้องนี้เต็มแล้ว (สูงสุด ${MAX_ROOM_PLAYERS} คน)`);
    }

    this.roomId = cleanCode;
    this.isHost = room.hostId === this.playerId;
    this.roomStatus = room.status || "waiting";

    const compactHead = headUrl && headUrl.length < 48000 ? headUrl : "";
    const slotIdx = count;

    await set(ref(db, `rooms/${cleanCode}/players/${this.playerId}`), {
      id: this.playerId,
      name: playerName,
      classId,
      headUrl: compactHead,
      reaction: "idle",
      x: 150 + slotIdx * 60,
      y: 380 + slotIdx * 35,
      z: 0,
      facing: 1,
      hp: 400,
      maxHp: 400,
      hitCount: 0,
      ready: true
    });

    await update(ref(db, `rooms/${cleanCode}`), { updatedAtMs: Date.now() }).catch(() => {});
    onDisconnect(ref(db, `rooms/${cleanCode}/players/${this.playerId}`)).remove().catch(() => {});
    this.subscribeRoom(cleanCode, onRoomUpdate);
    return cleanCode;
  }

  subscribeRoom(roomId, onRoomUpdate) {
    if (this.roomUnsub) {
      this.roomUnsub();
      this.roomUnsub = null;
    }
    const rRef = ref(db, `rooms/${roomId}`);
    this.roomUnsub = onValue(rRef, (snap) => {
      const val = snap.val();
      if (val) {
        this.roomStatus = val.status || "waiting";
        this.isHost = val.hostId === this.playerId;
      }
      onRoomUpdate?.(val);
    });
  }

  async startMatch(stage = 1) {
    if (!this.available || !this.roomId || !this.isHost) return;
    await update(ref(db, `rooms/${this.roomId}`), {
      status: "playing",
      stage,
      updatedAtMs: Date.now()
    });
  }

  async syncPlayerState(payload) {
    if (!this.available || !this.roomId) return;
    try {
      await update(ref(db, `rooms/${this.roomId}/players/${this.playerId}`), {
        x: Math.round(payload.x),
        y: Math.round(payload.y),
        z: Math.round(payload.z || 0),
        facing: payload.facing || 1,
        hp: Math.round(payload.hp),
        maxHp: Math.round(payload.maxHp),
        classId: payload.classId,
        reaction: payload.reaction || "idle",
        actionState: payload.actionState || "idle",
        hitCount: payload.hitCount || 0,
        heldPropId: payload.heldPropId || "",
        isMoving: Boolean(payload.isMoving),
        attackAnimTimer: payload.attackAnimTimer > 0 ? 0.2 : 0
      });
    } catch {
      // ignore transient network errors
    }
  }

  async syncHostWorld(worldPayload) {
    if (!this.available || !this.roomId || !this.isHost) return;
    try {
      await update(ref(db, `rooms/${this.roomId}`), {
        world: worldPayload,
        updatedAtMs: Date.now()
      });
    } catch {
      // ignore
    }
  }

  async pushClientAction(action) {
    if (!this.available || !this.roomId) return;
    try {
      await set(ref(db, `rooms/${this.roomId}/actions/${this.playerId}`), {
        ...action,
        playerId: this.playerId,
        at: Date.now()
      });
    } catch {
      // ignore
    }
  }

  async clearClientAction(playerId) {
    if (!this.available || !this.roomId || !this.isHost) return;
    await remove(ref(db, `rooms/${this.roomId}/actions/${playerId}`)).catch(() => {});
  }

  async leaveRoom() {
    if (this.roomUnsub) {
      this.roomUnsub();
      this.roomUnsub = null;
    }
    if (this.available && this.roomId) {
      const code = this.roomId;
      this.roomId = null;
      try {
        if (this.isHost) {
          await remove(ref(db, `rooms/${code}`));
        } else {
          await remove(ref(db, `rooms/${code}/players/${this.playerId}`));
        }
      } catch {
        // ignore
      }
    }
    this.roomId = null;
    this.isHost = false;
  }
}

export async function fetchLeaderboard(limit = 15) {
  const data = await dbRead("game_data/leaderboard");
  if (!data) return [];
  return Object.values(data)
    .sort((a, b) => (b.score || 0) - (a.score || 0))
    .slice(0, limit);
}

export async function submitLeaderboardEntry(entry) {
  const existing = (await dbRead("game_data/leaderboard")) || {};
  const key = entry.id || "lb_" + Date.now() + "_" + Math.random().toString(36).slice(2, 6);
  existing[key] = { ...entry, id: key, updatedAt: Date.now() };
  const trimmed = Object.values(existing)
    .sort((a, b) => (b.score || 0) - (a.score || 0))
    .slice(0, 30)
    .reduce((acc, item) => {
      acc[item.id] = item;
      return acc;
    }, {});
  await dbWrite("game_data/leaderboard", trimmed);
  return trimmed;
}
