/**
 * Game Data, Skills Catalog, Class Advancement Tree,
 * 20 Minibosses & 20 Bosses + Procedural Chibi Art Generator
 */

import { dbRead, dbWrite } from "./firebase-config.js";

// =========================================================================
// 5 พลังพิเศษแนว Gunbound
// =========================================================================
export const SKILLS_META = {
  stun: {
    id: "stun",
    name: "กระสุนคลื่นไฟฟ้า (Stun)",
    shortName: "STUN",
    icon: "⚡",
    color: "#facc15",
    description: "ยิงโดนแล้วเป้าหมายติดมึนงง ขยับรถและปรับองศาไม่ได้ชั่วคราว"
  },
  lifesteal: {
    id: "lifesteal",
    name: "กระสุนดูดพลังงาน (Lifesteal)",
    shortName: "DRAIN",
    icon: "🩸",
    color: "#f43f5e",
    description: "ดูดพลังชีวิตกลับคืนตามเปอร์เซ็นต์ของดาเมจที่ทำได้"
  },
  slow: {
    id: "slow",
    name: "กระสุนโคลนหนืด (Slow)",
    shortName: "SLOW",
    icon: "🕸️",
    color: "#a855f7",
    description: "ลดระยะเดิน (Fuel) และเร่งความเร็วเกจชาร์จให้เป้าหมายกะจังหวะยากขึ้น"
  },
  shield: {
    id: "shield",
    name: "เกราะพลังงานสะท้อน (Shield)",
    shortName: "SHIELD",
    icon: "🛡️",
    color: "#38bdf8",
    description: "กางโล่ลดดาเมจแรงระเบิดและสะท้อนดาเมจกลับบางส่วน (แพ้ทาง Shot 2 เจาะเกราะ)"
  },
  aoe: {
    id: "aoe",
    name: "ฝนดาวตกปูพรม (AoE)",
    shortName: "METEOR",
    icon: "☄️",
    color: "#fb923c",
    description: "เรียกระเบิดปูพรมหลายลูกครอบคลุมพื้นที่กว้าง ขุดหลุมทำลายตำแหน่งยืนศัตรู"
  }
};

export const MAP_THEMES = [
  {
    id: "eclipse",
    name: "ซากวิหารจันทรุปราคาสีเลือด",
    icon: "🌙",
    skyTop: "#150517",
    skyBottom: "#360926",
    ridgeFar: "#24081f",
    ridgeNear: "#1b0618",
    rimColor: "#ff477e",
    rimGlow: "rgba(255, 71, 126, 0.7)",
    midColor: "#1a1025",
    deepColor: "#0d0814",
    rockLight: "rgba(255, 255, 255, 0.045)",
    rockDark: "rgba(0, 0, 0, 0.25)",
    celestialType: "eclipse",
    cloudColor: "rgba(148, 118, 146, 0.22)"
  },
  {
    id: "cyber",
    name: "มหานครไซเบอร์นีออน",
    icon: "🌃",
    skyTop: "#050b24",
    skyBottom: "#0f2454",
    ridgeFar: "#0b1a3d",
    ridgeNear: "#07122b",
    rimColor: "#38bdf8",
    rimGlow: "rgba(56, 189, 248, 0.75)",
    midColor: "#0f1c36",
    deepColor: "#070d1c",
    rockLight: "rgba(56, 189, 248, 0.06)",
    rockDark: "rgba(0, 0, 0, 0.28)",
    celestialType: "cyber_moon",
    cloudColor: "rgba(56, 189, 248, 0.14)"
  },
  {
    id: "forest",
    name: "หุบเขาพฤกษาเรืองแสง",
    icon: "🌲",
    skyTop: "#051b1a",
    skyBottom: "#0e3a34",
    ridgeFar: "#082925",
    ridgeNear: "#051c19",
    rimColor: "#4ade80",
    rimGlow: "rgba(74, 222, 128, 0.7)",
    midColor: "#102824",
    deepColor: "#071412",
    rockLight: "rgba(74, 222, 128, 0.06)",
    rockDark: "rgba(0, 0, 0, 0.28)",
    celestialType: "twin_moons",
    cloudColor: "rgba(167, 243, 208, 0.14)"
  },
  {
    id: "desert",
    name: "ทะเลทรายสุริยะทองคำ",
    icon: "🏜️",
    skyTop: "#241006",
    skyBottom: "#5c270c",
    ridgeFar: "#3b1807",
    ridgeNear: "#291004",
    rimColor: "#facc15",
    rimGlow: "rgba(250, 204, 21, 0.7)",
    midColor: "#2e1a0f",
    deepColor: "#170c06",
    rockLight: "rgba(253, 224, 71, 0.06)",
    rockDark: "rgba(0, 0, 0, 0.26)",
    celestialType: "golden_sun",
    cloudColor: "rgba(254, 215, 170, 0.16)"
  },
  {
    id: "glacier",
    name: "ยอดเขาน้ำแข็งออโรร่า",
    icon: "🏔️",
    skyTop: "#06152d",
    skyBottom: "#133b5c",
    ridgeFar: "#0d2945",
    ridgeNear: "#081c30",
    rimColor: "#67e8f9",
    rimGlow: "rgba(103, 232, 249, 0.8)",
    midColor: "#132a42",
    deepColor: "#091624",
    rockLight: "rgba(224, 242, 254, 0.08)",
    rockDark: "rgba(0, 0, 0, 0.25)",
    celestialType: "aurora",
    cloudColor: "rgba(224, 242, 254, 0.2)"
  },
  {
    id: "volcano",
    name: "แกนกลางลาวาอเวจี",
    icon: "🌋",
    skyTop: "#1a0606",
    skyBottom: "#4c0d0d",
    ridgeFar: "#2e0909",
    ridgeNear: "#1f0505",
    rimColor: "#fb923c",
    rimGlow: "rgba(251, 146, 60, 0.8)",
    midColor: "#261010",
    deepColor: "#120606",
    rockLight: "rgba(251, 146, 60, 0.07)",
    rockDark: "rgba(0, 0, 0, 0.3)",
    celestialType: "magma_sun",
    cloudColor: "rgba(254, 202, 202, 0.15)"
  }
];

export const WEATHER_TYPES = [
  {
    id: "heavy_gravity",
    name: "แรงโน้มถ่วงหนัก +25%",
    icon: "🌙",
    gravityMult: 1.25,
    windMult: 1.0,
    fuelMult: 1.0,
    damageMult: 1.0,
    particleType: "embers",
    desc: "กระสุนถูกดึงลงพื้นเร็วขึ้น 25% ต้องชาร์จแรงยิงเพิ่มขึ้น"
  },
  {
    id: "clear",
    name: "สภาพอากาศปลอดโปร่ง",
    icon: "☀️",
    gravityMult: 1.0,
    windMult: 1.0,
    fuelMult: 1.0,
    damageMult: 1.0,
    particleType: "stars",
    desc: "แรงโน้มถ่วงและกระแสลมสมดุล เหมาะกับการเล็งแม่นยำ"
  },
  {
    id: "storm",
    name: "พายุฝนกระแสลมแรง +40%",
    icon: "⛈️",
    gravityMult: 1.0,
    windMult: 1.4,
    fuelMult: 1.0,
    damageMult: 1.0,
    particleType: "rain",
    desc: "พายุฝนพัดกระสุนปลิวตามแรงลมมากขึ้น 40%"
  },
  {
    id: "blizzard",
    name: "พายุหิมะเยือกแข็ง (Fuel -25%)",
    icon: "❄️",
    gravityMult: 0.95,
    windMult: 1.15,
    fuelMult: 0.75,
    damageMult: 1.0,
    particleType: "snow",
    desc: "หิมะหนาทำให้เคลื่อนที่ได้สั้นลง 25% ในแต่ละเทิร์น"
  },
  {
    id: "low_gravity",
    name: "สภาวะแรงโน้มถ่วงต่ำ -30%",
    icon: "🪐",
    gravityMult: 0.7,
    windMult: 0.9,
    fuelMult: 1.15,
    damageMult: 1.0,
    particleType: "stars",
    desc: "กระสุนลอยค้างกลางอากาศได้ไกลขึ้นมาก"
  },
  {
    id: "heatwave",
    name: "พายุเถ้าภูเขาไฟ (ดาเมจ +20%)",
    icon: "🔥",
    gravityMult: 1.05,
    windMult: 1.1,
    fuelMult: 1.0,
    damageMult: 1.2,
    particleType: "ash",
    desc: "อุณหภูมิเดือดเสริมอานุภาพแรงระเบิดทุกชนิด +20%"
  }
];

/**
 * คืนค่ารูปแบบภัยพิบัติพื้นล่างที่ค่อยๆ สูงขึ้นทุกเทิร์น (น้ำท่วม / ลาวา / น้ำกรด / น้ำแข็ง / พลาสม่า)
 * สัมพันธ์กับฉากและสภาพภูมิอากาศที่สุ่มได้ เพื่อให้เกมบีบพื้นที่และจบไวขึ้นอย่างเร้าใจ!
 */
export function getHazardProfile(themeId, weatherId) {
  if (weatherId === "heatwave" || themeId === "volcano" || themeId === "desert") {
    return {
      type: "lava",
      name: "ลาวาหลอมเหลว",
      icon: "🌋",
      topColor: "rgba(251, 146, 60, 0.92)",
      deepColor: "rgba(153, 27, 27, 0.96)",
      crestColor: "#fde047",
      glowColor: "rgba(249, 115, 22, 0.75)",
      bubbleColor: "#fef08a",
      koText: "🌋 ตกลาวาหลอมละลาย K.O.!"
    };
  }
  if (weatherId === "blizzard" || themeId === "glacier") {
    return {
      type: "ice_sea",
      name: "ทะเลน้ำแข็งเยือกแข็ง",
      icon: "🧊",
      topColor: "rgba(56, 189, 248, 0.84)",
      deepColor: "rgba(12, 74, 110, 0.95)",
      crestColor: "#e0f2fe",
      glowColor: "rgba(103, 232, 249, 0.7)",
      bubbleColor: "#bae6fd",
      koText: "🧊 จมน้ำแข็งเยือกแข็ง K.O.!"
    };
  }
  if (themeId === "forest") {
    return {
      type: "acid",
      name: "บึงกรดมรกต",
      icon: "🧪",
      topColor: "rgba(74, 222, 128, 0.85)",
      deepColor: "rgba(6, 78, 59, 0.95)",
      crestColor: "#bef264",
      glowColor: "rgba(74, 222, 128, 0.7)",
      bubbleColor: "#d9f99d",
      koText: "🧪 จมบึงกรดพิษ K.O.!"
    };
  }
  if (weatherId === "heavy_gravity" || themeId === "eclipse") {
    return {
      type: "void_plasma",
      name: "ทะเลพลาสม่าสีเลือด",
      icon: "🩸",
      topColor: "rgba(244, 63, 94, 0.86)",
      deepColor: "rgba(76, 5, 25, 0.96)",
      crestColor: "#fda4af",
      glowColor: "rgba(255, 71, 126, 0.75)",
      bubbleColor: "#fecdd3",
      koText: "🩸 จมพลาสม่ามืด K.O.!"
    };
  }
  return {
    type: "storm_water",
    name: "น้ำท่วมพายุคลั่ง",
    icon: "🌊",
    topColor: "rgba(14, 165, 233, 0.84)",
    deepColor: "rgba(15, 23, 42, 0.95)",
    crestColor: "#bae6fd",
    glowColor: "rgba(56, 189, 248, 0.65)",
    bubbleColor: "#e0f2fe",
    koText: "🌊 จมน้ำพายุ K.O.!"
  };
}

// =========================================================================
// Procedural Chibi Vehicle/Body & Default Face SVG Data URLs
// ช่วยให้ตัวละคร/ยานพาหนะจิบิและบอสแสดงผลได้สวยงามทันทีโดยไม่ติดลิงก์เสีย
// และผู้ใช้สามารถอัปโหลด bodyUrl / spriteUrl / headUrl จริงทับได้ตลอด
// =========================================================================
function svgToDataUrl(svg) {
  return "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg.trim());
}

export function createChibiBodyDataUrl({
  primary = "#38bdf8",
  secondary = "#1e3a8a",
  accent = "#facc15",
  style = "tank",
  tier = 1
} = {}) {
  const crown =
    tier >= 3
      ? `<polygon points="50,36 58,24 64,34 70,24 78,36" fill="#fde047" stroke="#713f12" stroke-width="2"/>`
      : tier === 2
      ? `<polygon points="56,38 64,27 72,38" fill="${accent}" stroke="#0f172a" stroke-width="2"/>`
      : "";

  const wings =
    tier >= 2
      ? `<path d="M18,74 L4,58 L26,64 Z M110,74 L124,58 L102,64 Z" fill="${accent}" stroke="#0f172a" stroke-width="2.5"/>`
      : "";

  let chassis = "";
  if (style === "mech") {
    chassis = `
      <rect x="34" y="64" width="60" height="36" rx="12" fill="${primary}" stroke="#0f172a" stroke-width="3.5"/>
      <rect x="44" y="72" width="40" height="16" rx="6" fill="${secondary}" stroke="#0f172a" stroke-width="2"/>
      <rect x="32" y="96" width="18" height="20" rx="6" fill="${secondary}" stroke="#0f172a" stroke-width="3"/>
      <rect x="78" y="96" width="18" height="20" rx="6" fill="${secondary}" stroke="#0f172a" stroke-width="3"/>
      <circle cx="64" cy="80" r="6" fill="${accent}"/>
    `;
  } else if (style === "dragon") {
    chassis = `
      <path d="M24,84 Q42,56 64,62 Q86,56 104,84 Q96,108 64,108 Q32,108 24,84 Z" fill="${primary}" stroke="#0f172a" stroke-width="3.5"/>
      <path d="M40,84 Q64,96 88,84 Q80,104 64,104 Q48,104 40,84 Z" fill="${accent}" stroke="#0f172a" stroke-width="2"/>
      <ellipse cx="42" cy="108" rx="14" ry="8" fill="${secondary}" stroke="#0f172a" stroke-width="3"/>
      <ellipse cx="86" cy="108" rx="14" ry="8" fill="${secondary}" stroke="#0f172a" stroke-width="3"/>
    `;
  } else if (style === "ufo") {
    chassis = `
      <ellipse cx="64" cy="92" rx="46" ry="18" fill="${primary}" stroke="#0f172a" stroke-width="3.5"/>
      <ellipse cx="64" cy="84" rx="30" ry="14" fill="${secondary}" stroke="#0f172a" stroke-width="2.5"/>
      <circle cx="38" cy="92" r="5" fill="${accent}"/>
      <circle cx="64" cy="96" r="5" fill="${accent}"/>
      <circle cx="90" cy="92" r="5" fill="${accent}"/>
      <path d="M44,108 L54,118 L74,118 L84,108 Z" fill="rgba(56,189,248,0.45)"/>
    `;
  } else if (style === "boss") {
    chassis = `
      <path d="M18,74 L34,58 L94,58 L110,74 L102,106 L26,106 Z" fill="${primary}" stroke="#0f172a" stroke-width="4"/>
      <rect x="38" y="68" width="52" height="24" rx="8" fill="${secondary}" stroke="#0f172a" stroke-width="2.5"/>
      <polygon points="64,71 72,80 64,89 56,80" fill="${accent}"/>
      <rect x="20" y="98" width="88" height="18" rx="9" fill="#1e293b" stroke="#0f172a" stroke-width="3.5"/>
      <circle cx="34" cy="107" r="6" fill="${accent}"/>
      <circle cx="54" cy="107" r="6" fill="${accent}"/>
      <circle cx="74" cy="107" r="6" fill="${accent}"/>
      <circle cx="94" cy="107" r="6" fill="${accent}"/>
    `;
  } else {
    // Classic Gunbound Chibi Tank
    chassis = `
      <path d="M26,74 Q32,58 64,58 Q96,58 102,74 L104,96 L24,96 Z" fill="${primary}" stroke="#0f172a" stroke-width="3.5"/>
      <rect x="44" y="68" width="40" height="16" rx="8" fill="${secondary}" stroke="#0f172a" stroke-width="2"/>
      <circle cx="64" cy="76" r="5" fill="${accent}"/>
      <rect x="20" y="92" width="88" height="22" rx="11" fill="#1e293b" stroke="#0f172a" stroke-width="3.5"/>
      <circle cx="34" cy="103" r="7" fill="${accent}" stroke="#0f172a" stroke-width="2"/>
      <circle cx="54" cy="103" r="7" fill="#94a3b8" stroke="#0f172a" stroke-width="2"/>
      <circle cx="74" cy="103" r="7" fill="#94a3b8" stroke="#0f172a" stroke-width="2"/>
      <circle cx="94" cy="103" r="7" fill="${accent}" stroke="#0f172a" stroke-width="2"/>
    `;
  }

  // Chibi tiny arms/cockpit collar where real head sits
  const cockpit = `
    <ellipse cx="64" cy="60" rx="22" ry="9" fill="#0f172a" opacity="0.7"/>
    <circle cx="36" cy="76" r="7" fill="#fde68a" stroke="#0f172a" stroke-width="2.5"/>
    <circle cx="92" cy="76" r="7" fill="#fde68a" stroke="#0f172a" stroke-width="2.5"/>
  `;

  return svgToDataUrl(`
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128" width="128" height="128">
      ${wings}
      ${chassis}
      ${cockpit}
      ${crown}
    </svg>
  `);
}

export function createDefaultHeadDataUrl({
  skin = "#fed7aa",
  hair = "#1e293b",
  cheek = "#fb7185",
  mood = "idle",
  accessory = "goggles"
} = {}) {
  let eyes = `
    <circle cx="48" cy="66" r="6" fill="#0f172a"/>
    <circle cx="80" cy="66" r="6" fill="#0f172a"/>
    <circle cx="50" cy="64" r="2.2" fill="#ffffff"/>
    <circle cx="82" cy="64" r="2.2" fill="#ffffff"/>
  `;
  let mouth = `<path d="M54,84 Q64,93 74,84" fill="none" stroke="#7c2d12" stroke-width="4" stroke-linecap="round"/>`;
  let brows = `
    <path d="M40,54 Q48,50 56,54" fill="none" stroke="${hair}" stroke-width="3.5" stroke-linecap="round"/>
    <path d="M72,54 Q80,50 88,54" fill="none" stroke="${hair}" stroke-width="3.5" stroke-linecap="round"/>
  `;

  if (mood === "charging") {
    eyes = `
      <path d="M40,63 L55,67 L40,71" fill="none" stroke="#0f172a" stroke-width="4.5" stroke-linecap="round" stroke-linejoin="round"/>
      <path d="M88,63 L73,67 L88,71" fill="none" stroke="#0f172a" stroke-width="4.5" stroke-linecap="round" stroke-linejoin="round"/>
    `;
    mouth = `<ellipse cx="64" cy="86" rx="10" ry="7" fill="#dc2626" stroke="#7c2d12" stroke-width="3"/>`;
    brows = `
      <path d="M39,50 L57,57" stroke="${hair}" stroke-width="4.5" stroke-linecap="round"/>
      <path d="M89,50 L71,57" stroke="${hair}" stroke-width="4.5" stroke-linecap="round"/>
    `;
  } else if (mood === "hurt") {
    eyes = `
      <path d="M42,60 L54,72 M54,60 L42,72" stroke="#0f172a" stroke-width="4.5" stroke-linecap="round"/>
      <path d="M74,60 L86,72 M86,60 L74,72" stroke="#0f172a" stroke-width="4.5" stroke-linecap="round"/>
    `;
    mouth = `<path d="M52,88 Q64,78 76,88" fill="none" stroke="#7c2d12" stroke-width="4" stroke-linecap="round"/>`;
  } else if (mood === "low_hp") {
    eyes = `
      <circle cx="48" cy="67" r="7" fill="#ffffff" stroke="#0f172a" stroke-width="3"/>
      <circle cx="80" cy="67" r="7" fill="#ffffff" stroke="#0f172a" stroke-width="3"/>
      <circle cx="48" cy="68" r="2.8" fill="#0f172a"/>
      <circle cx="80" cy="68" r="2.8" fill="#0f172a"/>
    `;
    mouth = `<path d="M52,88 Q58,82 64,88 Q70,82 76,88" fill="none" stroke="#7c2d12" stroke-width="3.5" stroke-linecap="round"/>`;
    brows = `
      <path d="M40,56 L55,51" stroke="${hair}" stroke-width="3.5" stroke-linecap="round"/>
      <path d="M88,56 L73,51" stroke="${hair}" stroke-width="3.5" stroke-linecap="round"/>
      <path d="M96,42 Q104,54 96,58 Q88,54 96,42 Z" fill="#38bdf8"/>
    `;
  }

  const acc =
    accessory === "goggles"
      ? `<rect x="34" y="34" width="60" height="16" rx="8" fill="#0ea5e9" stroke="#0f172a" stroke-width="3"/>
         <circle cx="50" cy="42" r="7" fill="#bae6fd" stroke="#0f172a" stroke-width="2.5"/>
         <circle cx="78" cy="42" r="7" fill="#bae6fd" stroke="#0f172a" stroke-width="2.5"/>`
      : accessory === "horns"
      ? `<path d="M26,44 L16,18 L44,32 Z M102,44 L112,18 L84,32 Z" fill="#facc15" stroke="#0f172a" stroke-width="3"/>`
      : accessory === "crown"
      ? `<polygon points="36,34 46,12 64,26 82,12 92,34" fill="#fde047" stroke="#713f12" stroke-width="3"/>`
      : "";

  return svgToDataUrl(`
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128" width="128" height="128">
      <circle cx="64" cy="68" r="42" fill="${skin}" stroke="#0f172a" stroke-width="4"/>
      <path d="M22,64 Q24,22 64,22 Q104,22 106,64 Q94,44 64,44 Q34,44 22,64 Z" fill="${hair}" stroke="#0f172a" stroke-width="3"/>
      <circle cx="38" cy="77" r="6" fill="${cheek}" opacity="0.5"/>
      <circle cx="90" cy="77" r="6" fill="${cheek}" opacity="0.5"/>
      ${brows}
      ${eyes}
      ${mouth}
      ${acc}
    </svg>
  `);
}

// =========================================================================
// Default Players / Chibi Mobiles & Class Advancement Tree (game_data/players)
// =========================================================================
export function createDefaultPlayers() {
  return {
    armor_t1: {
      id: "armor_t1",
      name: "Armor Chibi Mk.I",
      classTier: 1,
      classPath: "Armor",
      unlockLevel: 1,
      nextClassId: "armor_t2",
      promoteLevel: 3,
      hp: 1000,
      attackPower: 210,
      blastRadius: 46,
      moveFuel: 100,
      chargeShotMultiplier: 1.45,
      skillType: "shield",
      skillCooldown: 3,
      skillDuration: 2,
      skillValue: 45,
      shot2Type: "pierce",
      description: "รถถังสมดุล ยิงแม่น มีเกราะพลังงานสะท้อนดาเมจ",
      bodyUrl: createChibiBodyDataUrl({ primary: "#38bdf8", secondary: "#1e3a8a", accent: "#facc15", style: "tank", tier: 1 }),
      spriteUrl: "",
      headTransform: { offsetX: 0, offsetY: -36, scale: 0.92, rotation: 0 }
    },
    armor_t2: {
      id: "armor_t2",
      name: "Paladin Tank Mk.II",
      classTier: 2,
      classPath: "Armor",
      unlockLevel: 3,
      nextClassId: "armor_t3",
      promoteLevel: 6,
      hp: 1320,
      attackPower: 265,
      blastRadius: 54,
      moveFuel: 115,
      chargeShotMultiplier: 1.55,
      skillType: "shield",
      skillCooldown: 3,
      skillDuration: 2,
      skillValue: 55,
      shot2Type: "pierce",
      description: "อัปคลาสขั้น 2: เกราะสะท้อนแกร่งขึ้น กระสุนเจาะเกราะแรงกว่าเดิม",
      bodyUrl: createChibiBodyDataUrl({ primary: "#0ea5e9", secondary: "#0f172a", accent: "#fde047", style: "tank", tier: 2 }),
      spriteUrl: "",
      headTransform: { offsetX: 0, offsetY: -37, scale: 0.94, rotation: 0 }
    },
    armor_t3: {
      id: "armor_t3",
      name: "Aegis Emperor Mk.III",
      classTier: 3,
      classPath: "Armor",
      unlockLevel: 6,
      nextClassId: "",
      promoteLevel: 99,
      hp: 1700,
      attackPower: 330,
      blastRadius: 62,
      moveFuel: 130,
      chargeShotMultiplier: 1.7,
      skillType: "aoe",
      skillCooldown: 3,
      skillDuration: 1,
      skillValue: 4,
      shot2Type: "pierce",
      description: "คลาสสูงสุดสายรถถัง ปลดล็อกฝนดาวตกปูพรมพร้อมพลังทำลายล้างมหาศาล",
      bodyUrl: createChibiBodyDataUrl({ primary: "#eab308", secondary: "#1e1b4b", accent: "#38bdf8", style: "boss", tier: 3 }),
      spriteUrl: "",
      headTransform: { offsetX: 0, offsetY: -38, scale: 0.95, rotation: 0 }
    },

    mage_t1: {
      id: "mage_t1",
      name: "Volt Mage Chibi",
      classTier: 1,
      classPath: "Mage",
      unlockLevel: 1,
      nextClassId: "mage_t2",
      promoteLevel: 3,
      hp: 880,
      attackPower: 235,
      blastRadius: 48,
      moveFuel: 115,
      chargeShotMultiplier: 1.5,
      skillType: "stun",
      skillCooldown: 3,
      skillDuration: 1,
      skillValue: 1,
      shot2Type: "spread",
      description: "สายเวทไฟฟ้า ยิงกระสุนช็อตให้ศัตรูติด Stun ขยับและเล็งไม่ได้",
      bodyUrl: createChibiBodyDataUrl({ primary: "#a855f7", secondary: "#3b0764", accent: "#facc15", style: "ufo", tier: 1 }),
      spriteUrl: "",
      headTransform: { offsetX: 0, offsetY: -36, scale: 0.92, rotation: 0 }
    },
    mage_t2: {
      id: "mage_t2",
      name: "Storm Archmage",
      classTier: 2,
      classPath: "Mage",
      unlockLevel: 3,
      nextClassId: "mage_t3",
      promoteLevel: 6,
      hp: 1160,
      attackPower: 295,
      blastRadius: 56,
      moveFuel: 130,
      chargeShotMultiplier: 1.65,
      skillType: "stun",
      skillCooldown: 2,
      skillDuration: 2,
      skillValue: 1,
      shot2Type: "spread",
      description: "อัปคลาสขั้น 2: คูลดาวน์สายฟ้าไวขึ้น กระสุนแตกกระจายแรงขึ้น",
      bodyUrl: createChibiBodyDataUrl({ primary: "#c084fc", secondary: "#1e1b4b", accent: "#38bdf8", style: "ufo", tier: 2 }),
      spriteUrl: "",
      headTransform: { offsetX: 0, offsetY: -37, scale: 0.94, rotation: 0 }
    },
    mage_t3: {
      id: "mage_t3",
      name: "Celestial Dragon",
      classTier: 3,
      classPath: "Mage",
      unlockLevel: 6,
      nextClassId: "",
      promoteLevel: 99,
      hp: 1520,
      attackPower: 365,
      blastRadius: 66,
      moveFuel: 145,
      chargeShotMultiplier: 1.8,
      skillType: "aoe",
      skillCooldown: 3,
      skillDuration: 1,
      skillValue: 5,
      shot2Type: "spread",
      description: "คลาสสูงสุดสายเวท ยานมังกรดาราเรียกฝนดาวตก 5 ลูกทำลายล้างฉาก",
      bodyUrl: createChibiBodyDataUrl({ primary: "#ec4899", secondary: "#312e81", accent: "#fde047", style: "dragon", tier: 3 }),
      spriteUrl: "",
      headTransform: { offsetX: 0, offsetY: -38, scale: 0.96, rotation: 0 }
    },

    vamp_t1: {
      id: "vamp_t1",
      name: "Crimson Mech",
      classTier: 1,
      classPath: "Vanguard",
      unlockLevel: 1,
      nextClassId: "vamp_t2",
      promoteLevel: 3,
      hp: 940,
      attackPower: 220,
      blastRadius: 44,
      moveFuel: 120,
      chargeShotMultiplier: 1.5,
      skillType: "lifesteal",
      skillCooldown: 3,
      skillDuration: 1,
      skillValue: 55,
      shot2Type: "pierce",
      description: "หุ่นจิบิสายดูดเลือด ยิงสวนแล้วฟื้น HP ตัวเองได้อย่างต่อเนื่อง",
      bodyUrl: createChibiBodyDataUrl({ primary: "#f43f5e", secondary: "#4c0519", accent: "#fda4af", style: "mech", tier: 1 }),
      spriteUrl: "",
      headTransform: { offsetX: 0, offsetY: -36, scale: 0.92, rotation: 0 }
    },
    vamp_t2: {
      id: "vamp_t2",
      name: "Blood Striker",
      classTier: 2,
      classPath: "Vanguard",
      unlockLevel: 3,
      nextClassId: "vamp_t3",
      promoteLevel: 6,
      hp: 1250,
      attackPower: 280,
      blastRadius: 52,
      moveFuel: 135,
      chargeShotMultiplier: 1.65,
      skillType: "lifesteal",
      skillCooldown: 2,
      skillDuration: 1,
      skillValue: 65,
      shot2Type: "pierce",
      description: "อัปคลาสขั้น 2: ดูดเลือดสูงถึง 65% เดินไกลและยิงเจาะเกราะโหด",
      bodyUrl: createChibiBodyDataUrl({ primary: "#e11d48", secondary: "#1f2937", accent: "#facc15", style: "mech", tier: 2 }),
      spriteUrl: "",
      headTransform: { offsetX: 0, offsetY: -37, scale: 0.94, rotation: 0 }
    },
    vamp_t3: {
      id: "vamp_t3",
      name: "Abyssal Wyvern",
      classTier: 3,
      classPath: "Vanguard",
      unlockLevel: 6,
      nextClassId: "",
      promoteLevel: 99,
      hp: 1620,
      attackPower: 350,
      blastRadius: 60,
      moveFuel: 150,
      chargeShotMultiplier: 1.75,
      skillType: "lifesteal",
      skillCooldown: 2,
      skillDuration: 1,
      skillValue: 80,
      shot2Type: "spread",
      description: "คลาสสูงสุดสายดูดเลือด ยิงกระจายพร้อมดูดพลังชีวิตคืน 80%",
      bodyUrl: createChibiBodyDataUrl({ primary: "#9f1239", secondary: "#09090b", accent: "#fb7185", style: "dragon", tier: 3 }),
      spriteUrl: "",
      headTransform: { offsetX: 0, offsetY: -38, scale: 0.96, rotation: 0 }
    },

    trapper_t1: {
      id: "trapper_t1",
      name: "Sludge Crawler",
      classTier: 1,
      classPath: "Tactician",
      unlockLevel: 1,
      nextClassId: "trapper_t2",
      promoteLevel: 3,
      hp: 960,
      attackPower: 215,
      blastRadius: 52,
      moveFuel: 110,
      chargeShotMultiplier: 1.45,
      skillType: "slow",
      skillCooldown: 3,
      skillDuration: 2,
      skillValue: 55,
      shot2Type: "spread",
      description: "สายป่วนเกม ยิงโคลนหนืดตัดระยะเดินและทำให้เกจแรงศัตรูวิ่งไว",
      bodyUrl: createChibiBodyDataUrl({ primary: "#22c55e", secondary: "#14532d", accent: "#a855f7", style: "tank", tier: 1 }),
      spriteUrl: "",
      headTransform: { offsetX: 0, offsetY: -36, scale: 0.92, rotation: 0 }
    },
    trapper_t2: {
      id: "trapper_t2",
      name: "Venom Siege",
      classTier: 2,
      classPath: "Tactician",
      unlockLevel: 3,
      nextClassId: "armor_t3",
      promoteLevel: 6,
      hp: 1280,
      attackPower: 275,
      blastRadius: 60,
      moveFuel: 125,
      chargeShotMultiplier: 1.6,
      skillType: "aoe",
      skillCooldown: 3,
      skillDuration: 1,
      skillValue: 4,
      shot2Type: "spread",
      description: "อัปคลาสขั้น 2: ระเบิดหลุมกว้าง ขุดพื้นส่งศัตรูตกเหวได้ง่ายดาย",
      bodyUrl: createChibiBodyDataUrl({ primary: "#10b981", secondary: "#1e1b4b", accent: "#c084fc", style: "mech", tier: 2 }),
      spriteUrl: "",
      headTransform: { offsetX: 0, offsetY: -37, scale: 0.94, rotation: 0 }
    }
  };
}

// =========================================================================
// Default Monsters: 20 Minibosses + 20 Bosses + Normal Mobs (game_data/monsters)
// Stage 1..40: Odd stages = Miniboss (20 ตัว), Even stages = Boss (20 ตัว)
// พร้อมมอนสเตอร์ระดับ Normal สำหรับช่วยเสริมและปรับแต่งใน Dashboard
// =========================================================================
const MINIBOSS_NAMES = [
  "Slime Gunner", "Sand Hopper", "Frost Beetle", "Volt Imp", "Iron Pup",
  "Cactus Mortar", "Cloud Rascal", "Magma Crab", "Scrap Drone", "Bone Lobber",
  "Swamp Toad", "Crystal Wasp", "Thunder Boar", "Dune Scorpion", "Golem Jr.",
  "Neon Striker", "Plasma Moth", "Shadow Cannon", "Star Gremlin", "Obsidian Hound"
];

const BOSS_NAMES = [
  "King Slime Tank", "Pharaoh Siege", "Glacier Mammoth", "Storm Valkyrie", "Mecha Rex",
  "Desert Wyrm", "Sky Admiral", "Inferno Hydra", "Cyber Kraken", "Lich Artillery",
  "Venom Empress", "Prism Titan", "Raijin Warlord", "Solar Scarab", "Colossus Prime",
  "Void Overlord", "Supernova Queen", "Eclipse Shogun", "Astral Leviathan", "Emperor Omega"
];

const SKILL_CYCLE = ["stun", "slow", "shield", "lifesteal", "aoe"];
const STYLE_CYCLE = ["tank", "mech", "ufo", "dragon", "boss"];
const PALETTES = [
  { p: "#22c55e", s: "#14532d", a: "#fde047", skin: "#bbf7d0", hair: "#166534" },
  { p: "#f59e0b", s: "#78350f", a: "#fef08a", skin: "#fde68a", hair: "#92400e" },
  { p: "#38bdf8", s: "#0c4a6e", a: "#e0f2fe", skin: "#bae6fd", hair: "#0369a1" },
  { p: "#a855f7", s: "#3b0764", a: "#facc15", skin: "#e9d5ff", hair: "#581c87" },
  { p: "#ef4444", s: "#7f1d1d", a: "#fb923c", skin: "#fecaca", hair: "#991b1b" }
];

export function createDefaultMonsters() {
  const monsters = {};

  // 5 Normal Mobs (สำหรับปรับแต่งหรือใช้เป็นด่านฝึกซ้อม Stage 0 / เสริม)
  for (let i = 0; i < 5; i++) {
    const pal = PALETTES[i % PALETTES.length];
    const id = `normal_${i + 1}`;
    monsters[id] = {
      id,
      name: `Scout Bot #${i + 1}`,
      tier: "normal",
      stage: 0,
      hp: 450 + i * 70,
      attackPower: 110 + i * 12,
      blastRadius: 36,
      moveFuel: 80,
      chargeShotMultiplier: 1.25,
      skillType: SKILL_CYCLE[i % SKILL_CYCLE.length],
      skillCooldown: 4,
      skillDuration: 1,
      skillValue: 35,
      expReward: 40 + i * 10,
      bodyUrl: createChibiBodyDataUrl({ primary: pal.p, secondary: pal.s, accent: pal.a, style: STYLE_CYCLE[i % 4], tier: 1 }),
      headUrl: createDefaultHeadDataUrl({ skin: pal.skin, hair: pal.hair, accessory: "goggles" }),
      spriteUrl: "",
      headTransform: { offsetX: 0, offsetY: -35, scale: 0.88, rotation: 0 }
    };
  }

  // 20 Minibosses (ด่านเลขคี่ 1, 3, 5, ..., 39)
  for (let i = 0; i < 20; i++) {
    const stage = i * 2 + 1;
    const pal = PALETTES[i % PALETTES.length];
    const skillType = SKILL_CYCLE[i % SKILL_CYCLE.length];
    const id = `miniboss_${String(i + 1).padStart(2, "0")}`;
    monsters[id] = {
      id,
      name: MINIBOSS_NAMES[i],
      tier: "miniboss",
      stage,
      hp: 680 + stage * 42,
      attackPower: 135 + Math.floor(stage * 5.5),
      blastRadius: 40 + Math.min(20, Math.floor(stage / 2)),
      moveFuel: 85 + Math.min(45, stage),
      chargeShotMultiplier: Number((1.3 + stage * 0.01).toFixed(2)),
      skillType,
      skillCooldown: 3,
      skillDuration: skillType === "stun" ? 1 : 2,
      skillValue: skillType === "aoe" ? 3 : skillType === "shield" ? 40 : 45,
      expReward: 75 + stage * 14,
      bodyUrl: createChibiBodyDataUrl({
        primary: pal.p,
        secondary: pal.s,
        accent: pal.a,
        style: STYLE_CYCLE[i % 4],
        tier: i >= 10 ? 2 : 1
      }),
      headUrl: createDefaultHeadDataUrl({
        skin: pal.skin,
        hair: pal.hair,
        accessory: "horns"
      }),
      spriteUrl: "",
      headTransform: { offsetX: 0, offsetY: -36, scale: 0.9, rotation: 0 }
    };
  }

  // 20 Bosses (ด่านเลขคู่ 2, 4, 6, ..., 40)
  for (let i = 0; i < 20; i++) {
    const stage = (i + 1) * 2;
    const pal = PALETTES[(i + 2) % PALETTES.length];
    const skillType = SKILL_CYCLE[(i + 1) % SKILL_CYCLE.length];
    const id = `boss_${String(i + 1).padStart(2, "0")}`;
    monsters[id] = {
      id,
      name: BOSS_NAMES[i],
      tier: "boss",
      stage,
      hp: 920 + stage * 58,
      attackPower: 165 + Math.floor(stage * 6.8),
      blastRadius: 48 + Math.min(24, Math.floor(stage / 2)),
      moveFuel: 95 + Math.min(55, stage),
      chargeShotMultiplier: Number((1.4 + stage * 0.012).toFixed(2)),
      skillType,
      skillCooldown: 3,
      skillDuration: skillType === "stun" ? 1 : 2,
      skillValue: skillType === "aoe" ? 4 : skillType === "shield" ? 50 : 55,
      expReward: 140 + stage * 22,
      bodyUrl: createChibiBodyDataUrl({
        primary: pal.p,
        secondary: pal.s,
        accent: pal.a,
        style: i % 2 === 0 ? "boss" : "dragon",
        tier: 3
      }),
      headUrl: createDefaultHeadDataUrl({
        skin: pal.skin,
        hair: pal.hair,
        accessory: "crown"
      }),
      spriteUrl: "",
      headTransform: { offsetX: 0, offsetY: -38, scale: 0.98, rotation: 0 }
    };
  }

  return monsters;
}

/**
 * โหลดข้อมูล Players & Monsters จาก Firebase (หรือใช้ชุด Default ถ้ายังว่าง)
 */
export async function loadGameCatalog() {
  let players = await dbRead("game_data/players");
  let monsters = await dbRead("game_data/monsters");

  const defaultPlayers = createDefaultPlayers();
  const defaultMonsters = createDefaultMonsters();

  if (!players || Object.keys(players).length === 0) {
    players = defaultPlayers;
  }
  if (!monsters || Object.keys(monsters).length === 0) {
    monsters = defaultMonsters;
  }

  return { players, monsters };
}

/**
 * Seed ข้อมูลเริ่มต้น (Vehicles + 20 Minibosses + 20 Bosses) ลง Firebase/Local
 */
export async function seedDefaultCatalog() {
  const players = createDefaultPlayers();
  const monsters = createDefaultMonsters();
  await dbWrite("game_data/players", players);
  await dbWrite("game_data/monsters", monsters);
  return { players, monsters };
}

// =========================================================================
// Player Profile (EXP / Level / Unlocked Class / Max Stage)
// =========================================================================
const PROFILE_KEY = "chibi_gunbound_profile_v1";

export function loadPlayerProfile() {
  const defaults = {
    name: "Commander",
    level: 1,
    exp: 0,
    expToNext: 150,
    maxStageCleared: 0,
    selectedMobileId: "mage_t1",
    selectedThemeId: "eclipse",
    selectedWeatherId: "heavy_gravity",
    wins: 0,
    score: 0
  };
  try {
    const raw = localStorage.getItem(PROFILE_KEY);
    if (raw) return { ...defaults, ...JSON.parse(raw) };
  } catch {
    // ignore
  }
  return defaults;
}

export function savePlayerProfile(profile) {
  try {
    localStorage.setItem(PROFILE_KEY, JSON.stringify(profile));
  } catch (err) {
    console.warn("Failed to save profile:", err);
  }
}

export function grantExpToProfile(profile, amount) {
  const updated = { ...profile };
  updated.exp += Math.max(0, Math.round(amount));
  let leveledUp = false;
  while (updated.exp >= updated.expToNext) {
    updated.exp -= updated.expToNext;
    updated.level += 1;
    updated.expToNext = Math.round(150 * Math.pow(1.28, updated.level - 1));
    leveledUp = true;
  }
  savePlayerProfile(updated);
  return { profile: updated, leveledUp };
}

// =========================================================================
// Custom Game Settings (Sounds, Bullets, VFX, Background & Map Elements)
// =========================================================================
export const DEFAULT_GAME_SETTINGS = {
  sounds: {
    shootUrl: "",
    heavyShootUrl: "",
    explosionUrl: "",
    missUrl: "./miss-fart.mp3",
    skillUrl: "",
    pickupUrl: ""
  },
  projectiles: {
    cannonUrl: "",
    clusterUrl: "",
    laserUrl: "",
    skillUrl: "",
    ssUrl: "",
    barrageUrl: "",
    scale: 1.0
  },
  vfx: {
    explosionUrl: "",
    explosionColor: "#fb923c",
    trailColor: "",
    intensity: 1.0,
    screenShake: true
  },
  environment: {
    customBgUrl: "",
    skyTopColor: "",
    skyBottomColor: "",
    groundTopColor: "",
    groundDeepColor: "",
    rimColor: "",
    customStructureUrl: "",
    showStructure: true,
    showWeatherParticles: true,
    hazardOverride: "auto",
    hazardColor: ""
  }
};

export function mergeGameSettings(raw) {
  const src = raw && typeof raw === "object" ? raw : {};
  return {
    sounds: { ...DEFAULT_GAME_SETTINGS.sounds, ...(src.sounds || {}) },
    projectiles: { ...DEFAULT_GAME_SETTINGS.projectiles, ...(src.projectiles || {}) },
    vfx: { ...DEFAULT_GAME_SETTINGS.vfx, ...(src.vfx || {}) },
    environment: { ...DEFAULT_GAME_SETTINGS.environment, ...(src.environment || {}) }
  };
}

export async function loadGameSettings() {
  try {
    const raw = await dbRead("game_data/settings");
    return mergeGameSettings(raw);
  } catch {
    return mergeGameSettings(null);
  }
}

export async function saveGameSettings(settings) {
  const merged = mergeGameSettings(settings);
  await dbWrite("game_data/settings", merged);
  return merged;
}
