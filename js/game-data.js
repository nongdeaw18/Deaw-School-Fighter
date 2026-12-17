/**
 * Game Data & 6-Category Catalog for "Chibi Fighter (นักสู้โรงเรียนเดียว)"
 * ------------------------------------------------------------------------
 * หมวดข้อมูล 6 หมวดใน Firebase (`game_data/*`) พร้อม Local Fallback:
 * 1. players     : ตัวละครเริ่มต้น 4 แบบ (นักเรียนชาย, นักเรียนหญิง, กระเทย, ทอม) x 3 คลาส + ตรวจชื่อผู้เล่น
 * 2. monsters    : มอนสเตอร์, มินิบอส, บอสประจำด่าน
 * 3. items       : ไอเทมดรอป (ฟื้นเลือด, เพิ่มพลัง, โล่, SP, ความเร็ว)
 * 4. props       : สิ่งของในฉาก (ทำลายได้ / กระโดดข้ามได้ / หยิบโยนได้ เช่น เก้าอี้ โต๊ะ ถังขยะ)
 * 5. backgrounds : ฉาก/พื้นหลังโรงเรียนและข้อมูลเวฟ
 * 6. effects     : เอฟเฟกต์ต่อสู้ (ฮิตสปาร์ค, คลื่นพลัง, ฝุ่น, อัปคลาส)
 */

import { dbRead, dbWrite } from "./firebase-config.js";

const PROFILE_STORAGE_KEY = "chibi_fighter_profile_v1";

export const ARCHETYPES = [
  { id: "boy", label: "นักเรียนชาย", icon: "👦", color: "#38bdf8" },
  { id: "girl", label: "นักเรียนหญิง", icon: "👧", color: "#f472b6" },
  { id: "queer", label: "สาวสอง", icon: "💅", color: "#c084fc" },
  { id: "tom", label: "ทอมเท่", icon: "🧢", color: "#34d399" }
];

export const WEATHER_TYPES = [
  { id: "none", label: "☀️ ปกติ (Normal)" },
  { id: "snow", label: "❄️ หิมะตก (เดินช้าลง)" },
  { id: "rain", label: "🌧️ ฝนตก (ลื่น/ช้าลง)" },
  { id: "wind", label: "💨 ลมแรง (พัดตัวละครถอย)" },
  { id: "meteor", label: "☄️ อุกกาบาตตก (ทำดาเมจ)" },
  { id: "lightning", label: "⚡ ฟ้าผ่า (Lightning)" },
  { id: "random", label: "🎲 สุ่มฤดูกาล/สภาวะ" }
];

export const EFFECT_MOTION_TYPES = [
  { id: "flash", label: "⚡ กะพริบแสง (flash)" },
  { id: "shake", label: "📳 สั่นสะเทือน (shake)" },
  { id: "orbit", label: "🌀 วนรอบตัว (orbit)" },
  { id: "fly_up", label: "⬆️ ลอยขึ้น (fly_up)" },
  { id: "fly_down", label: "⬇️ ตกลง (fly_down)" },
  { id: "explode", label: "💥 ระเบิดขยาย (explode)" },
  { id: "pulse", label: "💓 เต้นเป็นจังหวะ (pulse)" },
  { id: "spin", label: "🔄 หมุนควง (spin)" },
  { id: "bounce", label: "🏀 เด้งดึ๋ง (bounce)" },
  { id: "slide_horizontal", label: "↔️ เลื่อนแนวนอน (slide_horizontal)" },
  { id: "pop_scale", label: "✨ เด้งขยาย (pop_scale)" },
  { id: "float", label: "☁️ ลอยนุ่มนวล (float)" }
];

export const EFFECT_TARGET_SCOPES = [
  { id: "both", label: "👥 ทั้งตัวละครและมอนสเตอร์ (both)" },
  { id: "player", label: "🧑 เฉพาะตัวละครผู้เล่น (player)" },
  { id: "monster", label: "👾 เฉพาะมอนสเตอร์/บอส (monster)" }
];

export const EFFECT_ACTIONS = [
  { id: "none", label: "🎨 แสดงผลภาพอย่างเดียว (none)" },
  { id: "damage", label: "💥 สร้างดาเมจ / ลด HP (damage)" },
  { id: "heal", label: "💚 ฮีล / ฟื้นฟู HP (heal)" },
  { id: "buff_atk", label: "⚔️ บัฟเพิ่มพลังโจมตี (buff_atk)" },
  { id: "buff_def", label: "🛡️ บัฟเพิ่มพลังป้องกัน / เกราะ (buff_def)" },
  { id: "buff_spd", label: "👟 บัฟเพิ่มความเร็วเคลื่อนที่ (buff_spd)" },
  { id: "debuff_slow", label: "🐌 ดีบัฟลดความเร็ว / หนืด (debuff_slow)" },
  { id: "stun", label: "💫 สตั๊น / ชะงักหยุดเคลื่อนไหว (stun)" },
  { id: "knockback", label: "💨 ผลักกระเด็นตามทิศทาง (knockback)" },
  { id: "dot", label: "🔥 ดาเมจต่อเนื่อง พิษ/ไฟไหม้ (dot)" }
];

export function normalizeEffectItem(raw = {}) {
  const dur = Number(raw.duration ?? raw.durationMs ?? 300);
  return {
    ...raw,
    layer: raw.layer || "front",
    motionType: raw.motionType || "pop_scale",
    duration: Number.isFinite(dur) && dur > 0 ? dur : 300,
    durationMs: Number.isFinite(dur) && dur > 0 ? dur : 300,
    intensity: Number.isFinite(Number(raw.intensity)) ? Number(raw.intensity) : 1,
    loop: Boolean(raw.loop ?? false),
    targetScope: raw.targetScope || "both",
    effectAction: raw.effectAction || "none",
    effectValue: Number.isFinite(Number(raw.effectValue)) ? Number(raw.effectValue) : 0,
    statusDuration: Number.isFinite(Number(raw.statusDuration)) ? Number(raw.statusDuration) : 0
  };
}

export const SKILLS_META = {
  dash_strike: { name: "พุ่งศอกโรงเรียนเดียว", icon: "⚡", cooldownMs: 4200, spCost: 25, desc: "พุ่งกระแทกศัตรูเป็นเส้นตรง" },
  shockwave: { name: "ตบสะเทือนลานธง", icon: "💥", cooldownMs: 5000, spCost: 30, desc: "ปล่อยคลื่นกระแทกรอบตัว" },
  whirlwind: { name: "หมุนฟาดส้นตึก", icon: "🌀", cooldownMs: 4800, spCost: 30, desc: "หมุนตัวโจมตีรอบทิศ + ดูดศัตรูใกล้" },
  meteor_slam: { name: "ทุ่มพสุธา", icon: "☄️", cooldownMs: 5600, spCost: 35, desc: "กระโดดทุ่มพื้นสร้างแรงสั่นสะเทือน" }
};

function encodeSvgDataUrl(svg) {
  return "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg.trim());
}

/**
 * สร้างภาพร่างตัวละครจิบิชุดนักเรียนไทย (SVG Data URL) ตามสายและคลาส
 */
export function createChibiBodyDataUrl({
  primary = "#38bdf8",
  secondary = "#1e293b",
  accent = "#facc15",
  archetype = "boy",
  tier = 1
}) {
  const auraRing =
    tier >= 3
      ? `<circle cx="64" cy="70" r="46" fill="none" stroke="${accent}" stroke-width="3" stroke-dasharray="7 5" opacity="0.85"/>`
      : tier === 2
      ? `<circle cx="64" cy="72" r="40" fill="none" stroke="${primary}" stroke-width="2" opacity="0.6"/>`
      : "";

  const skirtOrPants =
    archetype === "girl" || archetype === "queer"
      ? `<path d="M40 84 L88 84 L95 106 L33 106 Z" fill="${secondary}" stroke="#0f172a" stroke-width="3"/>`
      : `<rect x="42" y="84" width="18" height="24" rx="5" fill="${secondary}" stroke="#0f172a" stroke-width="3"/>
         <rect x="68" y="84" width="18" height="24" rx="5" fill="${secondary}" stroke="#0f172a" stroke-width="3"/>`;

  const tieOrRibbon =
    archetype === "girl"
      ? `<polygon points="64,62 53,55 53,69" fill="${accent}"/><polygon points="64,62 75,55 75,69" fill="${accent}"/><circle cx="64" cy="62" r="4" fill="#fff"/>`
      : archetype === "queer"
      ? `<path d="M54 58 Q64 70 74 58" fill="none" stroke="${accent}" stroke-width="4" stroke-linecap="round"/><circle cx="64" cy="65" r="5" fill="${accent}"/>`
      : `<polygon points="64,58 58,76 64,82 70,76" fill="${accent}" stroke="#0f172a" stroke-width="1.5"/>`;

  const cape =
    tier >= 2
      ? `<path d="M38 56 Q22 84 30 104 L46 92 Z" fill="${primary}" opacity="0.88" stroke="#0f172a" stroke-width="2"/>`
      : "";

  return encodeSvgDataUrl(`
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128">
      ${auraRing}
      ${cape}
      <!-- แขนซ้าย-ขวา -->
      <rect x="24" y="58" width="16" height="24" rx="8" fill="#fed7aa" stroke="#0f172a" stroke-width="3"/>
      <rect x="88" y="58" width="16" height="24" rx="8" fill="#fed7aa" stroke="#0f172a" stroke-width="3"/>
      <circle cx="32" cy="82" r="7" fill="${primary}" stroke="#0f172a" stroke-width="2.5"/>
      <circle cx="96" cy="82" r="7" fill="${primary}" stroke="#0f172a" stroke-width="2.5"/>
      <!-- เสื้อนักเรียน -->
      <rect x="38" y="52" width="52" height="36" rx="12" fill="#f8fafc" stroke="#0f172a" stroke-width="3"/>
      <path d="M40 54 L64 66 L88 54" fill="none" stroke="${primary}" stroke-width="3"/>
      ${tieOrRibbon}
      ${skirtOrPants}
      <!-- รองเท้า -->
      <ellipse cx="49" cy="111" rx="11" ry="6" fill="#0f172a"/>
      <ellipse cx="79" cy="111" rx="11" ry="6" fill="#0f172a"/>
    </svg>
  `);
}

/**
 * สร้างหัวจิบิเริ่มต้น (ใช้ร่วมกับ js/head-studio.js)
 */
export function createDefaultHeadDataUrl({
  skin = "#fed7aa",
  hair = "#1e293b",
  mood = "idle",
  accessory = "none"
} = {}) {
  const mouth =
    mood === "hurt"
      ? `<circle cx="64" cy="84" r="7" fill="#7f1d1d"/>`
      : mood === "charging"
      ? `<path d="M52 82 Q64 94 76 82 Z" fill="#991b1b" stroke="#0f172a" stroke-width="2"/>`
      : `<path d="M54 82 Q64 90 74 82" fill="none" stroke="#0f172a" stroke-width="3" stroke-linecap="round"/>`;

  const accSvg =
    accessory === "cap"
      ? `<path d="M26 42 Q64 14 102 42 Z" fill="#10b981" stroke="#0f172a" stroke-width="3"/><rect x="64" y="36" width="44" height="8" rx="4" fill="#059669" stroke="#0f172a" stroke-width="2"/>`
      : accessory === "ribbon"
      ? `<circle cx="92" cy="34" r="8" fill="#f472b6" stroke="#0f172a" stroke-width="2"/>`
      : accessory === "crown"
      ? `<polygon points="40,34 48,16 64,28 80,16 88,34" fill="#facc15" stroke="#0f172a" stroke-width="2.5"/>`
      : "";

  return encodeSvgDataUrl(`
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128">
      <circle cx="64" cy="66" r="40" fill="${hair}"/>
      <circle cx="64" cy="68" r="34" fill="${skin}" stroke="#0f172a" stroke-width="3"/>
      <path d="M30 58 Q46 32 64 42 Q82 32 98 58 Q88 30 64 28 Q40 30 30 58 Z" fill="${hair}"/>
      <ellipse cx="50" cy="66" rx="5.5" ry="7" fill="#0f172a"/>
      <ellipse cx="78" cy="66" rx="5.5" ry="7" fill="#0f172a"/>
      <circle cx="48" cy="63" r="2" fill="#fff"/>
      <circle cx="76" cy="63" r="2" fill="#fff"/>
      <ellipse cx="42" cy="76" rx="6" ry="3.5" fill="#fb7185" opacity="0.5"/>
      <ellipse cx="86" cy="76" rx="6" ry="3.5" fill="#fb7185" opacity="0.5"/>
      ${mouth}
      ${accSvg}
    </svg>
  `);
}

/**
 * หมวด 1: ตัวละครเริ่มต้น 4 แบบ x 3 คลาส (รวม 12 คลาส)
 * allowedNames: ["*"] หมายถึงใช้ได้ทุกคน หรือระบุชื่อเฉพาะเพื่อตรวจสิทธิ์จากฐานข้อมูล
 */
export function createDefaultPlayers() {
  return {
    // --- 1. นักเรียนชาย (Boy) ---
    boy_t1: {
      id: "boy_t1",
      archetype: "boy",
      name: "นักเรียนชาย (ม.ต้น)",
      classTier: 1,
      unlockLevel: 1,
      promoteLevel: 3,
      nextClassId: "boy_t2",
      hp: 420,
      atk: 26,
      speed: 230,
      jumpPower: 470,
      attackRange: 68,
      skillType: "dash_strike",
      skillName: "พุ่งศอกโรงเรียนเดียว",
      color: "#38bdf8",
      allowedNames: ["*"],
      bodyUrl: createChibiBodyDataUrl({ primary: "#38bdf8", secondary: "#1e3a8a", accent: "#facc15", archetype: "boy", tier: 1 }),
      headTransform: { offsetX: 0, offsetY: -34, scale: 0.94, rotation: 0 }
    },
    boy_t2: {
      id: "boy_t2",
      archetype: "boy",
      name: "หัวหน้าห้องสายบู๊",
      classTier: 2,
      unlockLevel: 3,
      promoteLevel: 6,
      nextClassId: "boy_t3",
      hp: 560,
      atk: 34,
      speed: 248,
      jumpPower: 490,
      attackRange: 74,
      skillType: "dash_strike",
      skillName: "หมัดตรงประกาศิต",
      color: "#0ea5e9",
      allowedNames: ["*"],
      bodyUrl: createChibiBodyDataUrl({ primary: "#0ea5e9", secondary: "#0f172a", accent: "#fb923c", archetype: "boy", tier: 2 }),
      headTransform: { offsetX: 0, offsetY: -35, scale: 0.95, rotation: 0 }
    },
    boy_t3: {
      id: "boy_t3",
      archetype: "boy",
      name: "ตำนานเด็กช่าง",
      classTier: 3,
      unlockLevel: 6,
      promoteLevel: 99,
      nextClassId: "",
      hp: 720,
      atk: 45,
      speed: 265,
      jumpPower: 510,
      attackRange: 82,
      skillType: "meteor_slam",
      skillName: "ทุ่มพสุธาโรงเรียนเดียว",
      color: "#f59e0b",
      allowedNames: ["*"],
      bodyUrl: createChibiBodyDataUrl({ primary: "#f59e0b", secondary: "#1e293b", accent: "#fde047", archetype: "boy", tier: 3 }),
      headTransform: { offsetX: 0, offsetY: -36, scale: 0.96, rotation: 0 }
    },

    // --- 2. นักเรียนหญิง (Girl) ---
    girl_t1: {
      id: "girl_t1",
      archetype: "girl",
      name: "นักเรียนหญิง (ดาวโรงเรียน)",
      classTier: 1,
      unlockLevel: 1,
      promoteLevel: 3,
      nextClassId: "girl_t2",
      hp: 380,
      atk: 24,
      speed: 255,
      jumpPower: 485,
      attackRange: 66,
      skillType: "shockwave",
      skillName: "ตบสะเทือนลานธง",
      color: "#f472b6",
      allowedNames: ["*"],
      bodyUrl: createChibiBodyDataUrl({ primary: "#f472b6", secondary: "#312e81", accent: "#f43f5e", archetype: "girl", tier: 1 }),
      headTransform: { offsetX: 0, offsetY: -34, scale: 0.94, rotation: 0 }
    },
    girl_t2: {
      id: "girl_t2",
      archetype: "girl",
      name: "ประธานสภานักเรียน",
      classTier: 2,
      unlockLevel: 3,
      promoteLevel: 6,
      nextClassId: "girl_t3",
      hp: 510,
      atk: 32,
      speed: 270,
      jumpPower: 500,
      attackRange: 74,
      skillType: "shockwave",
      skillName: "ระเบียบวินัยพิฆาต",
      color: "#ec4899",
      allowedNames: ["*"],
      bodyUrl: createChibiBodyDataUrl({ primary: "#ec4899", secondary: "#1e1b4b", accent: "#facc15", archetype: "girl", tier: 2 }),
      headTransform: { offsetX: 0, offsetY: -35, scale: 0.95, rotation: 0 }
    },
    girl_t3: {
      id: "girl_t3",
      archetype: "girl",
      name: "ราชินีลานอเนกประสงค์",
      classTier: 3,
      unlockLevel: 6,
      promoteLevel: 99,
      nextClassId: "",
      hp: 660,
      atk: 42,
      speed: 288,
      jumpPower: 520,
      attackRange: 80,
      skillType: "whirlwind",
      skillName: "พายุริบบิ้นทอง",
      color: "#fb7185",
      allowedNames: ["*"],
      bodyUrl: createChibiBodyDataUrl({ primary: "#fb7185", secondary: "#4c0519", accent: "#fde047", archetype: "girl", tier: 3 }),
      headTransform: { offsetX: 0, offsetY: -36, scale: 0.96, rotation: 0 }
    },

    // --- 3. กระเทย (Queer / Queen) ---
    queer_t1: {
      id: "queer_t1",
      archetype: "queer",
      name: "เจ๊ตัวแม่ (สายฟาด)",
      classTier: 1,
      unlockLevel: 1,
      promoteLevel: 3,
      nextClassId: "queer_t2",
      hp: 400,
      atk: 28,
      speed: 245,
      jumpPower: 480,
      attackRange: 72,
      skillType: "whirlwind",
      skillName: "หมุนฟาดส้นตึก",
      color: "#c084fc",
      allowedNames: ["*"],
      bodyUrl: createChibiBodyDataUrl({ primary: "#c084fc", secondary: "#4c1d95", accent: "#f472b6", archetype: "queer", tier: 1 }),
      headTransform: { offsetX: 0, offsetY: -34, scale: 0.94, rotation: 0 }
    },
    queer_t2: {
      id: "queer_t2",
      archetype: "queer",
      name: "ตัวแม่เวทีโรงเรียน",
      classTier: 2,
      unlockLevel: 3,
      promoteLevel: 6,
      nextClassId: "queer_t3",
      hp: 530,
      atk: 36,
      speed: 262,
      jumpPower: 495,
      attackRange: 78,
      skillType: "whirlwind",
      skillName: "สปอตไลท์สะท้านเวที",
      color: "#a855f7",
      allowedNames: ["*"],
      bodyUrl: createChibiBodyDataUrl({ primary: "#a855f7", secondary: "#3b0764", accent: "#fde047", archetype: "queer", tier: 2 }),
      headTransform: { offsetX: 0, offsetY: -35, scale: 0.95, rotation: 0 }
    },
    queer_t3: {
      id: "queer_t3",
      archetype: "queer",
      name: "จักรพรรดินีส้นตึก",
      classTier: 3,
      unlockLevel: 6,
      promoteLevel: 99,
      nextClassId: "",
      hp: 690,
      atk: 46,
      speed: 278,
      jumpPower: 515,
      attackRange: 86,
      skillType: "shockwave",
      skillName: "แฟชั่นโชว์พิฆาต",
      color: "#e879f9",
      allowedNames: ["*"],
      bodyUrl: createChibiBodyDataUrl({ primary: "#e879f9", secondary: "#701a75", accent: "#fde047", archetype: "queer", tier: 3 }),
      headTransform: { offsetX: 0, offsetY: -36, scale: 0.96, rotation: 0 }
    },

    // --- 4. ทอมเท่ (Tomboy) ---
    tom_t1: {
      id: "tom_t1",
      archetype: "tom",
      name: "ทอมเท่ (สายบู๊)",
      classTier: 1,
      unlockLevel: 1,
      promoteLevel: 3,
      nextClassId: "tom_t2",
      hp: 430,
      atk: 27,
      speed: 248,
      jumpPower: 485,
      attackRange: 70,
      skillType: "dash_strike",
      skillName: "สไลด์เข่าทะลวงฟัน",
      color: "#34d399",
      allowedNames: ["*"],
      bodyUrl: createChibiBodyDataUrl({ primary: "#34d399", secondary: "#064e3b", accent: "#38bdf8", archetype: "tom", tier: 1 }),
      headTransform: { offsetX: 0, offsetY: -34, scale: 0.94, rotation: 0 }
    },
    tom_t2: {
      id: "tom_t2",
      archetype: "tom",
      name: "กัปตันชมรมบาส",
      classTier: 2,
      unlockLevel: 3,
      promoteLevel: 6,
      nextClassId: "tom_t3",
      hp: 580,
      atk: 35,
      speed: 266,
      jumpPower: 505,
      attackRange: 76,
      skillType: "meteor_slam",
      skillName: "สแลมดังก์สะเทือนคอร์ท",
      color: "#10b981",
      allowedNames: ["*"],
      bodyUrl: createChibiBodyDataUrl({ primary: "#10b981", secondary: "#0f172a", accent: "#facc15", archetype: "tom", tier: 2 }),
      headTransform: { offsetX: 0, offsetY: -35, scale: 0.95, rotation: 0 }
    },
    tom_t3: {
      id: "tom_t3",
      archetype: "tom",
      name: "ราชันย์สตรีทไฟเตอร์",
      classTier: 3,
      unlockLevel: 6,
      promoteLevel: 99,
      nextClassId: "",
      hp: 740,
      atk: 44,
      speed: 282,
      jumpPower: 525,
      attackRange: 84,
      skillType: "dash_strike",
      skillName: "พายุหมัดไร้พ่าย",
      color: "#2dd4bf",
      allowedNames: ["*"],
      bodyUrl: createChibiBodyDataUrl({ primary: "#2dd4bf", secondary: "#134e4a", accent: "#fde047", archetype: "tom", tier: 3 }),
      headTransform: { offsetX: 0, offsetY: -36, scale: 0.96, rotation: 0 }
    }
  };
}

/**
 * ตรวจสอบชื่อผู้เล่นว่ามีสิทธิ์ใช้ตัวละครนี้จากข้อมูลในฐานข้อมูลหรือไม่
 */
export function isPlayerNameAllowed(playerClass, playerName, globalAllowList = null) {
  const cleanName = String(playerName || "").trim();
  if (!cleanName) return false;

  const list = Array.isArray(playerClass?.allowedNames) && playerClass.allowedNames.length
    ? playerClass.allowedNames
    : Array.isArray(globalAllowList) && globalAllowList.length
    ? globalAllowList
    : ["*"];

  const normalized = cleanName.toLowerCase();
  return list.some((entry) => {
    const token = String(entry || "").trim().toLowerCase();
    return token === "*" || token === normalized;
  });
}

/**
 * หมวด 2: มอนสเตอร์ / มินิบอส / บอสประจำด่าน
 */
export function createDefaultMonsters() {
  return {
    mob_rookie: {
      id: "mob_rookie",
      name: "นักเลงหน้าโรงเรียน",
      tier: "normal",
      stage: 1,
      hp: 130,
      atk: 14,
      speed: 115,
      expReward: 35,
      color: "#f97316",
      bodyUrl: createChibiBodyDataUrl({ primary: "#f97316", secondary: "#431407", accent: "#fde047", archetype: "boy", tier: 1 }),
      headUrl: createDefaultHeadDataUrl({ hair: "#7c2d12", mood: "charging" }),
      headTransform: { offsetX: 0, offsetY: -34, scale: 0.92, rotation: 0 }
    },
    mob_runner: {
      id: "mob_runner",
      name: "เด็กซิ่งหลังตึก",
      tier: "normal",
      stage: 1,
      hp: 105,
      atk: 16,
      speed: 155,
      expReward: 40,
      color: "#ef4444",
      bodyUrl: createChibiBodyDataUrl({ primary: "#ef4444", secondary: "#1e293b", accent: "#fbbf24", archetype: "tom", tier: 1 }),
      headUrl: createDefaultHeadDataUrl({ hair: "#991b1b", mood: "charging", accessory: "cap" }),
      headTransform: { offsetX: 0, offsetY: -34, scale: 0.92, rotation: 0 }
    },
    miniboss_senior: {
      id: "miniboss_senior",
      name: "รุ่นพี่สายโหด (Miniboss)",
      tier: "miniboss",
      stage: 1,
      hp: 360,
      atk: 24,
      speed: 130,
      expReward: 110,
      color: "#a855f7",
      bodyUrl: createChibiBodyDataUrl({ primary: "#a855f7", secondary: "#1e1b4b", accent: "#f43f5e", archetype: "boy", tier: 2 }),
      headUrl: createDefaultHeadDataUrl({ hair: "#312e81", mood: "charging" }),
      headTransform: { offsetX: 0, offsetY: -36, scale: 0.96, rotation: 0 }
    },
    boss_discipline: {
      id: "boss_discipline",
      name: "อาจารย์ฝ่ายปกครอง (BOSS)",
      tier: "boss",
      stage: 1,
      hp: 720,
      atk: 34,
      speed: 122,
      expReward: 260,
      color: "#dc2626",
      bodyUrl: createChibiBodyDataUrl({ primary: "#dc2626", secondary: "#0f172a", accent: "#facc15", archetype: "boy", tier: 3 }),
      headUrl: createDefaultHeadDataUrl({ hair: "#334155", mood: "charging", accessory: "crown" }),
      headTransform: { offsetX: 0, offsetY: -38, scale: 1.0, rotation: 0 }
    },
    boss_gang_leader: {
      id: "boss_gang_leader",
      name: "หัวโจกต่างสถาบัน (BOSS)",
      tier: "boss",
      stage: 2,
      hp: 940,
      atk: 40,
      speed: 138,
      expReward: 340,
      color: "#e11d48",
      bodyUrl: createChibiBodyDataUrl({ primary: "#e11d48", secondary: "#18181b", accent: "#fde047", archetype: "tom", tier: 3 }),
      headUrl: createDefaultHeadDataUrl({ hair: "#0f172a", mood: "charging", accessory: "crown" }),
      headTransform: { offsetX: 0, offsetY: -38, scale: 1.0, rotation: 0 }
    }
  };
}

/**
 * หมวด 3: ไอเทมดรอป (Items)
 */
export function createDefaultItems() {
  return {
    item_bento: {
      id: "item_bento",
      name: "ข้าวกล่องป้าแดง",
      type: "heal",
      value: 140,
      durationMs: 0,
      color: "#22c55e",
      icon: "🍱",
      spriteUrl: ""
    },
    item_soda: {
      id: "item_soda",
      name: "น้ำแดงเพิ่มพลัง",
      type: "atk_boost",
      value: 15,
      durationMs: 9000,
      color: "#fb7185",
      icon: "🥤",
      spriteUrl: ""
    },
    item_bag: {
      id: "item_bag",
      name: "กระเป๋านักเรียนกันกระแทก",
      type: "shield",
      value: 120,
      durationMs: 10000,
      color: "#38bdf8",
      icon: "🎒",
      spriteUrl: ""
    },
    item_energy: {
      id: "item_energy",
      name: "ชานมไข่มุก SP+",
      type: "sp",
      value: 45,
      durationMs: 0,
      color: "#facc15",
      icon: "🧋",
      spriteUrl: ""
    },
    item_shoes: {
      id: "item_shoes",
      name: "รองเท้านันยางสปีด",
      type: "speed_boost",
      value: 70,
      durationMs: 8000,
      color: "#a78bfa",
      icon: "👟",
      spriteUrl: ""
    }
  };
}

/**
 * หมวด 4: สิ่งของในฉาก (Props: ทำลายได้ / กระโดดข้ามได้ / หยิบโยนได้)
 */
export function createDefaultProps() {
  return {
    prop_chair: {
      id: "prop_chair",
      name: "เก้าอี้ไม้โรงเรียน",
      destructible: true,
      jumpable: true,
      throwable: true,
      hp: 60,
      throwDamage: 75,
      width: 42,
      height: 44,
      color: "#d97706",
      icon: "🪑",
      spriteUrl: ""
    },
    prop_desk: {
      id: "prop_desk",
      name: "โต๊ะนักเรียน",
      destructible: true,
      jumpable: true,
      throwable: true,
      hp: 100,
      throwDamage: 95,
      width: 64,
      height: 46,
      color: "#b45309",
      icon: "🪵",
      spriteUrl: ""
    },
    prop_bin: {
      id: "prop_bin",
      name: "ถังขยะพลาสติก",
      destructible: true,
      jumpable: true,
      throwable: true,
      hp: 50,
      throwDamage: 65,
      width: 38,
      height: 46,
      color: "#16a34a",
      icon: "🗑️",
      spriteUrl: ""
    },
    prop_crate: {
      id: "prop_crate",
      name: "ลังนมโรงเรียน",
      destructible: true,
      jumpable: true,
      throwable: true,
      hp: 45,
      throwDamage: 60,
      width: 44,
      height: 38,
      color: "#2563eb",
      icon: "📦",
      spriteUrl: ""
    },
    prop_barrier: {
      id: "prop_barrier",
      name: "รั้วกั้นหน้าประตู",
      destructible: true,
      jumpable: true,
      throwable: false,
      hp: 150,
      throwDamage: 0,
      width: 74,
      height: 54,
      color: "#dc2626",
      icon: "🚧",
      spriteUrl: ""
    }
  };
}

/**
 * หมวด 5: พื้นหลัง / ด่าน (Backgrounds / Stages)
 */
export function createDefaultBackgrounds() {
  return {
    bg_gate: {
      id: "bg_gate",
      name: "ด่าน 1: หน้าประตูโรงเรียนเดียว",
      stage: 1,
      waveCount: 3,
      minibossId: "miniboss_senior",
      bossId: "boss_discipline",
      skyTop: "#1e3a8a",
      skyBottom: "#60a5fa",
      wallColor: "#334155",
      floorColor: "#475569",
      accentColor: "#facc15",
      weatherType: "none",
      weatherWindForce: 0,
      weatherDamage: 30,
      weatherSlowPct: 0,
      demonEnabled: true,
      demonChance: 45,
      bgUrl: ""
    },
    bg_flagpole: {
      id: "bg_flagpole",
      name: "ด่าน 2: ลานหน้าเสาธง",
      stage: 2,
      waveCount: 4,
      minibossId: "miniboss_senior",
      bossId: "boss_gang_leader",
      skyTop: "#7c2d12",
      skyBottom: "#fb923c",
      wallColor: "#3f3f46",
      floorColor: "#52525b",
      accentColor: "#f97316",
      weatherType: "wind",
      weatherWindForce: -75,
      weatherDamage: 25,
      weatherSlowPct: 0,
      demonEnabled: true,
      demonChance: 55,
      bgUrl: ""
    },
    bg_canteen: {
      id: "bg_canteen",
      name: "ด่าน 3: โรงอาหารเดือด",
      stage: 3,
      waveCount: 4,
      minibossId: "miniboss_senior",
      bossId: "boss_discipline",
      skyTop: "#064e3b",
      skyBottom: "#34d399",
      wallColor: "#1e293b",
      floorColor: "#64748b",
      accentColor: "#22c55e",
      weatherType: "rain",
      weatherWindForce: -30,
      weatherDamage: 30,
      weatherSlowPct: 18,
      demonEnabled: true,
      demonChance: 65,
      bgUrl: ""
    },
    bg_rooftop: {
      id: "bg_rooftop",
      name: "ด่าน 4: ดาดฟ้าท้าดวล",
      stage: 4,
      waveCount: 5,
      minibossId: "miniboss_senior",
      bossId: "boss_gang_leader",
      skyTop: "#311042",
      skyBottom: "#c084fc",
      wallColor: "#1e1b4b",
      floorColor: "#334155",
      accentColor: "#e879f9",
      weatherType: "meteor",
      weatherWindForce: -50,
      weatherDamage: 45,
      weatherSlowPct: 10,
      demonEnabled: true,
      demonChance: 80,
      bgUrl: ""
    }
  };
}

/**
 * หมวด 7: โหมดจอมมาร (สิ่งของ/กับดักแกล้งผู้เล่น)
 */
export function createDefaultDemons() {
  return {
    demon_fire: {
      id: "demon_fire",
      name: "ลูกไฟจอมมาร",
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
    },
    demon_bomb: {
      id: "demon_bomb",
      name: "ระเบิดแกล้ง",
      effectType: "bomb",
      power: 55,
      durationMs: 1800,
      intervalMs: 5500,
      spawnMode: "random",
      enabled: true,
      offsetX: 0,
      offsetY: 0,
      scale: 1,
      spriteUrl: ""
    },
    demon_water: {
      id: "demon_water",
      name: "คลื่นน้ำแกล้งผลัก",
      effectType: "water",
      power: 20,
      durationMs: 2200,
      intervalMs: 5000,
      spawnMode: "random",
      enabled: true,
      offsetX: 0,
      offsetY: 0,
      scale: 1,
      spriteUrl: ""
    },
    demon_hp_curse: {
      id: "demon_hp_curse",
      name: "คำสาปลด HP",
      effectType: "debuff_hp",
      power: 45,
      durationMs: 3000,
      intervalMs: 6500,
      spawnMode: "random",
      enabled: true,
      offsetX: 0,
      offsetY: 0,
      scale: 1,
      spriteUrl: ""
    },
    demon_atk_curse: {
      id: "demon_atk_curse",
      name: "คำสาปลด Attack",
      effectType: "debuff_atk",
      power: 12,
      durationMs: 6000,
      intervalMs: 7000,
      spawnMode: "random",
      enabled: true,
      offsetX: 0,
      offsetY: 0,
      scale: 1,
      spriteUrl: ""
    },
    demon_ice_crystal: {
      id: "demon_ice_crystal",
      name: "น้ำแข็งแท่งผลึก",
      effectType: "ice_crystal",
      power: 30,
      durationMs: 3200,
      intervalMs: 5200,
      spawnMode: "random",
      enabled: true,
      offsetX: 0,
      offsetY: 0,
      scale: 1,
      spriteUrl: ""
    }
  };
}

/**
 * หมวด 6: เอฟเฟกต์ (Effects)
 */
export function createDefaultEffects() {
  return {
    fx_hit: normalizeEffectItem({
      id: "fx_hit",
      name: "ฮิตสปาร์คหมัด",
      type: "hit",
      layer: "front",
      motionType: "explode",
      duration: 260,
      intensity: 1.2,
      loop: false,
      targetScope: "both",
      effectAction: "none",
      effectValue: 0,
      statusDuration: 0,
      color: "#fde047",
      scale: 1.0,
      spriteUrl: ""
    }),
    fx_skill: normalizeEffectItem({
      id: "fx_skill",
      name: "คลื่นพลังสกิล",
      type: "skill",
      layer: "front",
      motionType: "pulse",
      duration: 420,
      intensity: 1.3,
      loop: false,
      targetScope: "monster",
      effectAction: "none",
      effectValue: 0,
      statusDuration: 0,
      color: "#38bdf8",
      scale: 1.4,
      spriteUrl: ""
    }),
    fx_prop_break: normalizeEffectItem({
      id: "fx_prop_break",
      name: "เศษสิ่งของแตก",
      type: "break",
      layer: "front",
      motionType: "explode",
      duration: 360,
      intensity: 1.1,
      loop: false,
      targetScope: "both",
      effectAction: "none",
      effectValue: 0,
      statusDuration: 0,
      color: "#f97316",
      scale: 1.1,
      spriteUrl: ""
    }),
    fx_class_up: normalizeEffectItem({
      id: "fx_class_up",
      name: "ออร่าอัปคลาส",
      type: "levelup",
      layer: "back",
      motionType: "orbit",
      duration: 700,
      intensity: 1.5,
      loop: false,
      targetScope: "player",
      effectAction: "heal",
      effectValue: 80,
      statusDuration: 0,
      color: "#facc15",
      scale: 1.6,
      spriteUrl: ""
    })
  };
}

export const DEFAULT_GAME_SETTINGS = {
  gravity: 1250,
  comboWindowMs: 650,
  dropChance: 0.42,
  friendlyFireThrow: true,
  allowOfflineMock: true,
  allowCustomHeadUpload: true
};

export function mergeGameSettings(raw) {
  return { ...DEFAULT_GAME_SETTINGS, ...(raw || {}) };
}

/**
 * โหลดข้อมูลทั้ง 6 หมวดจาก Firebase (หรือ Fallback เมื่อว่าง/ออฟไลน์)
 */
export async function loadGameCatalog() {
  const [players, monsters, items, props, backgrounds, effects, demons] = await Promise.all([
    dbRead("game_data/players"),
    dbRead("game_data/monsters"),
    dbRead("game_data/items"),
    dbRead("game_data/props"),
    dbRead("game_data/backgrounds"),
    dbRead("game_data/effects"),
    dbRead("game_data/demons")
  ]);

  const defPlayers = createDefaultPlayers();
  const defMonsters = createDefaultMonsters();
  const defItems = createDefaultItems();
  const defProps = createDefaultProps();
  const defBackgrounds = createDefaultBackgrounds();
  const defEffects = createDefaultEffects();
  const defDemons = createDefaultDemons();

  const rawEffects = effects && Object.keys(effects).length ? { ...defEffects, ...effects } : defEffects;
  const normalizedEffects = {};
  for (const [k, v] of Object.entries(rawEffects)) {
    normalizedEffects[k] = normalizeEffectItem(v);
  }

  return {
    players: players && Object.keys(players).length ? { ...defPlayers, ...players } : defPlayers,
    monsters: monsters && Object.keys(monsters).length ? { ...defMonsters, ...monsters } : defMonsters,
    items: items && Object.keys(items).length ? { ...defItems, ...items } : defItems,
    props: props && Object.keys(props).length ? { ...defProps, ...props } : defProps,
    backgrounds: backgrounds && Object.keys(backgrounds).length ? { ...defBackgrounds, ...backgrounds } : defBackgrounds,
    effects: normalizedEffects,
    demons: demons && Object.keys(demons).length ? { ...defDemons, ...demons } : defDemons
  };
}

/**
 * Seed ข้อมูลเริ่มต้นครบ 7 หมวดลงฐานข้อมูล
 */
export async function seedDefaultCatalog() {
  const data = {
    players: createDefaultPlayers(),
    monsters: createDefaultMonsters(),
    items: createDefaultItems(),
    props: createDefaultProps(),
    backgrounds: createDefaultBackgrounds(),
    effects: createDefaultEffects(),
    demons: createDefaultDemons(),
    settings: DEFAULT_GAME_SETTINGS
  };
  await Promise.all([
    dbWrite("game_data/players", data.players),
    dbWrite("game_data/monsters", data.monsters),
    dbWrite("game_data/items", data.items),
    dbWrite("game_data/props", data.props),
    dbWrite("game_data/backgrounds", data.backgrounds),
    dbWrite("game_data/effects", data.effects),
    dbWrite("game_data/demons", data.demons),
    dbWrite("game_data/settings", data.settings)
  ]);
  return data;
}

export async function loadGameSettings() {
  const raw = await dbRead("game_data/settings");
  return mergeGameSettings(raw);
}

export async function saveGameSettings(settings) {
  const merged = mergeGameSettings(settings);
  await dbWrite("game_data/settings", merged);
  return merged;
}

export function loadPlayerProfile() {
  try {
    const raw = localStorage.getItem(PROFILE_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      return {
        name: parsed.name || "นักสู้หน้าใหม่",
        level: Math.max(1, Number(parsed.level || 1)),
        exp: Math.max(0, Number(parsed.exp || 0)),
        selectedClassId: parsed.selectedClassId || "boy_t1",
        stage: Math.max(1, Number(parsed.stage || 1)),
        headAdjust: parsed.headAdjust || { offsetX: 0, offsetY: 0, scale: 1 }
      };
    }
  } catch {
    // ignore
  }
  return {
    name: "นักสู้หน้าใหม่",
    level: 1,
    exp: 0,
    selectedClassId: "boy_t1",
    stage: 1
  };
}

export function savePlayerProfile(profile) {
  try {
    localStorage.setItem(PROFILE_STORAGE_KEY, JSON.stringify(profile));
  } catch {
    // ignore
  }
}

export function expNeededForLevel(level) {
  return 120 + (Math.max(1, level) - 1) * 90;
}

export function grantExpToProfile(profile, amount) {
  const next = { ...profile, exp: (profile.exp || 0) + Math.max(0, Math.round(amount)) };
  let leveledUp = false;
  while (next.exp >= expNeededForLevel(next.level)) {
    next.exp -= expNeededForLevel(next.level);
    next.level += 1;
    leveledUp = true;
  }
  savePlayerProfile(next);
  return { profile: next, leveledUp };
}
