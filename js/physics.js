/**
 * 2.5D Belt-Scroll Beat-'em-up Physics & AI Engine
 * ------------------------------------------------
 * ระบบพิกัด:
 * - x : แนวนอนซ้าย-ขวา (0 .. ARENA_WIDTH)
 * - y : ความลึกบนพื้นถนน/ลานโรงเรียน (FLOOR_Y_MIN .. FLOOR_Y_MAX)
 * - z : ความสูงจากพื้นเวลาตัวละครหรือสิ่งของลอย/กระโดด (z >= 0, ขึ้นเป็น +)
 */

export const ARENA_WIDTH = 1280;
export const ARENA_HEIGHT = 600;
export const FLOOR_Y_MIN = 315;
export const FLOOR_Y_MAX = 555;
export const GRAVITY = 1250;

/**
 * จำกัดตำแหน่งให้อยู่ภายในขอบเขตลานต่อสู้
 */
export function clampToArena(entity, margin = 34) {
  entity.x = Math.max(margin, Math.min(ARENA_WIDTH - margin, entity.x));
  entity.y = Math.max(FLOOR_Y_MIN, Math.min(FLOOR_Y_MAX, entity.y));
}

/**
 * อัปเดตการกระโดด/แรงโน้มถ่วงในแกน Z
 */
export function stepVerticalJump(entity, dt, gravity = GRAVITY) {
  if (entity.z > 0 || entity.vz !== 0) {
    entity.z += entity.vz * dt;
    entity.vz -= gravity * dt;
    if (entity.z <= 0) {
      entity.z = 0;
      entity.vz = 0;
    }
  }
}

/**
 * ตรวจระยะโจมตีแบบ 2.5D (เช็กทั้งแกน X, ความลึกแกน Y และความสูงแกน Z)
 */
export function checkBeltHit(
  attacker,
  target,
  { rangeX = 76, rangeY = 46, maxZDiff = 68, directional = true } = {}
) {
  if (!attacker || !target || target.hp <= 0) return false;
  const dx = target.x - attacker.x;
  const dy = Math.abs(target.y - attacker.y);
  const dz = Math.abs((target.z || 0) - (attacker.z || 0));

  if (dy > rangeY || dz > maxZDiff) return false;
  if (directional) {
    const facing = attacker.facing || 1;
    // ยอมให้โดนระยะประชิดด้านหลังเล็กน้อย (-16px) เพื่อความลื่นไหล
    if (facing === 1 && (dx < -16 || dx > rangeX)) return false;
    if (facing === -1 && (dx > 16 || dx < -rangeX)) return false;
  } else if (Math.abs(dx) > rangeX) {
    return false;
  }
  return true;
}

/**
 * กันเดินทะลุสิ่งของในฉาก (ถ้ากระโดดสูงพอและ jumpable === true จะกระโดดข้ามได้!)
 */
export function resolvePropObstacles(entity, props) {
  if (!Array.isArray(props)) return;
  const radiusX = 24;
  const laneTol = 24;

  for (const prop of props) {
    if (!prop || prop.hp <= 0 || prop.heldBy || prop.thrown) continue;
    // ถ้ากระโดดข้ามได้และตัวละครลอยสูงกว่า 65% ของความสูงสิ่งของ -> ข้ามได้!
    if (prop.jumpable && (entity.z || 0) >= (prop.height || 40) * 0.65) {
      continue;
    }
    const halfW = (prop.width || 44) * 0.5 + radiusX;
    const dx = entity.x - prop.x;
    const dy = entity.y - prop.y;

    if (Math.abs(dx) < halfW && Math.abs(dy) < laneTol) {
      const pushX = halfW - Math.abs(dx);
      const pushY = laneTol - Math.abs(dy);
      if (pushX < pushY) {
        entity.x += dx >= 0 ? pushX : -pushX;
      } else {
        entity.y += dy >= 0 ? pushY : -pushY;
      }
    }
  }
}

/**
 * หาสิ่งของที่สามารถหยิบโยนได้ใกล้ตัวผู้เล่นที่สุด
 */
export function findNearestThrowableProp(fighter, props, maxDist = 72) {
  if (!fighter || !Array.isArray(props)) return null;
  let best = null;
  let bestDist = maxDist;
  for (const prop of props) {
    if (!prop || prop.hp <= 0 || !prop.throwable || prop.heldBy || prop.thrown) continue;
    const dist = Math.hypot(prop.x - fighter.x, (prop.y - fighter.y) * 1.35);
    if (dist < bestDist) {
      bestDist = dist;
      best = prop;
    }
  }
  return best;
}

/**
 * อัปเดตสิ่งของที่ถูกโยนออกไป (โปรเจกไทล์แบบ 2.5D)
 * คืนค่า { hitGround: boolean }
 */
export function stepThrownProp(prop, dt, gravity = GRAVITY) {
  prop.x += (prop.vx || 0) * dt;
  prop.y += (prop.vy || 0) * dt;
  prop.z = (prop.z || 0) + (prop.vz || 0) * dt;
  prop.vz = (prop.vz || 0) - gravity * 0.85 * dt;
  prop.rot = (prop.rot || 0) + (prop.vx >= 0 ? 9 : -9) * dt;

  if (prop.z <= 0) {
    prop.z = 0;
    return { hitGround: true };
  }
  if (prop.x < 10 || prop.x > ARENA_WIDTH - 10) {
    return { hitGround: true };
  }
  return { hitGround: false };
}

/**
 * AI มอนสเตอร์/มินิบอส/บอส เดินเข้าหาเป้าหมายที่ใกล้ที่สุดในลานต่อสู้
 * คืนค่า action: null | "attack" | "boss_slam"
 */
export function stepEnemyAI(enemy, targets, props, dt, nowMs) {
  if (!enemy || enemy.hp <= 0) return null;
  if (enemy.stunUntil && nowMs < enemy.stunUntil) return null;
  if (enemy.hurtTimer > 0) return null;

  const aliveTargets = targets.filter((t) => t && t.hp > 0);
  if (!aliveTargets.length) return null;

  let nearest = aliveTargets[0];
  let bestD = Infinity;
  for (const t of aliveTargets) {
    const d = Math.hypot(t.x - enemy.x, (t.y - enemy.y) * 1.4);
    if (d < bestD) {
      bestD = d;
      nearest = t;
    }
  }

  const dx = nearest.x - enemy.x;
  const dy = nearest.y - enemy.y;
  enemy.facing = dx >= 0 ? 1 : -1;

  const atkRangeX = enemy.tier === "boss" ? 86 : enemy.tier === "miniboss" ? 74 : 60;
  const atkRangeY = 34;

  // ถ้าเข้าใกล้ระยะโจมตีแล้ว
  if (Math.abs(dx) <= atkRangeX && Math.abs(dy) <= atkRangeY) {
    const cd = enemy.tier === "boss" ? 1150 : enemy.tier === "miniboss" ? 1300 : 1450;
    if (nowMs - (enemy.lastAttackAt || 0) >= cd) {
      enemy.lastAttackAt = nowMs;
      enemy.attackAnimTimer = 0.28;
      if (enemy.tier === "boss" && Math.random() < 0.35 && enemy.z === 0) {
        enemy.vz = 360;
        return "boss_slam";
      }
      return "attack";
    }
    return null;
  }

  // เดินเข้าหาเป้าหมาย
  const spd = enemy.speed || 120;
  const dist = Math.hypot(dx, dy) || 1;
  const vx = (dx / dist) * spd;
  const vy = (dy / dist) * (spd * 0.72);
  enemy.x += vx * dt;
  enemy.y += vy * dt;

  // ถ้าติดสิ่งของที่กระโดดข้ามได้ ให้ลองกระโดดข้ามอัตโนมัติ
  if (enemy.z === 0 && Array.isArray(props)) {
    const blocked = props.some(
      (p) => p.hp > 0 && !p.heldBy && !p.thrown && p.jumpable && Math.abs(p.x - enemy.x) < 42 && Math.abs(p.y - enemy.y) < 26
    );
    if (blocked && Math.random() < 0.08) {
      enemy.vz = 420;
    }
  }

  resolvePropObstacles(enemy, props);
  clampToArena(enemy);
  return null;
}
