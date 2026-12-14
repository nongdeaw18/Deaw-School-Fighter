/**
 * Firebase Configuration & Unified Data Service (Modular SDK v10+)
 * ---------------------------------------------------------------
 * วิธีตั้งค่าสำหรับ Deploy บน GitHub Pages:
 * 1. สร้างโปรเจกต์ที่ https://console.firebase.google.com/
 * 2. เปิดใช้งาน Realtime Database, Storage และ Authentication (Email/Password)
 * 3. นำค่าจาก Project Settings -> Web App มาแทนที่ในตัวแปร `firebaseConfig` ด้านล่าง
 *
 * หมายเหตุ: หากยังไม่ได้ใส่ค่าจริง ระบบจะทำงานในโหมด Local Fallback (localStorage)
 * เพื่อให้ทดสอบ Single Player, My Heads Gallery และ Dashboard ได้ทันที!
 */

import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.5/firebase-app.js";
import {
  getDatabase,
  ref,
  set,
  get,
  update,
  remove,
  push,
  onValue,
  off,
  onDisconnect,
  serverTimestamp
} from "https://www.gstatic.com/firebasejs/10.12.5/firebase-database.js";
import {
  getStorage,
  ref as storageRef,
  uploadBytes,
  getDownloadURL
} from "https://www.gstatic.com/firebasejs/10.12.5/firebase-storage.js";
import {
  getAuth,
  signInWithEmailAndPassword,
  signOut,
  onAuthStateChanged
} from "https://www.gstatic.com/firebasejs/10.12.5/firebase-auth.js";

// =========================================================================
// >>> จุดใส่ firebaseConfig ของคุณ (วางทับค่าตัวอย่างด้านล่างได้เลย) <<<
// =========================================================================
export const firebaseConfig = {
  apiKey: "YOUR_API_KEY",
  authDomain: "YOUR_PROJECT_ID.firebaseapp.com",
  databaseURL: "https://YOUR_PROJECT_ID-default-rtdb.asia-southeast1.firebasedatabase.app",
  projectId: "YOUR_PROJECT_ID",
  storageBucket: "YOUR_PROJECT_ID.appspot.com",
  messagingSenderId: "YOUR_MESSAGING_SENDER_ID",
  appId: "YOUR_APP_ID"
};

export const isFirebaseConfigured =
  Boolean(firebaseConfig.apiKey) &&
  !firebaseConfig.apiKey.includes("YOUR_API_KEY") &&
  Boolean(firebaseConfig.databaseURL) &&
  !firebaseConfig.databaseURL.includes("YOUR_PROJECT_ID");

let app = null;
let db = null;
let storage = null;
let auth = null;

if (isFirebaseConfigured) {
  try {
    app = initializeApp(firebaseConfig);
    db = getDatabase(app);
    storage = getStorage(app);
    auth = getAuth(app);
  } catch (err) {
    console.error("[Firebase] Initialization failed, falling back to local mode:", err);
  }
}

export {
  app,
  db,
  storage,
  auth,
  ref,
  set,
  get,
  update,
  remove,
  push,
  onValue,
  off,
  onDisconnect,
  serverTimestamp,
  storageRef,
  uploadBytes,
  getDownloadURL,
  signInWithEmailAndPassword,
  signOut,
  onAuthStateChanged
};

// =========================================================================
// Local Fallback Keys (ใช้เมื่อยังไม่ต่อ Firebase จริง)
// =========================================================================
const LOCAL_PREFIX = "chibi_gunbound_db_";

function localGet(path) {
  try {
    const raw = localStorage.getItem(LOCAL_PREFIX + path);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function localSet(path, data) {
  try {
    localStorage.setItem(LOCAL_PREFIX + path, JSON.stringify(data));
  } catch (err) {
    console.warn("[LocalDB] Storage quota exceeded:", err);
  }
}

/**
 * อ่านข้อมูลจาก Firebase RTDB (หรือ localStorage ถ้ายังไม่ตั้งค่า Firebase)
 */
export async function dbRead(path) {
  if (db) {
    try {
      const snap = await get(ref(db, path));
      return snap.exists() ? snap.val() : null;
    } catch (err) {
      console.warn(`[Firebase] Read failed for ${path}, using local fallback:`, err);
    }
  }
  return localGet(path);
}

/**
 * เขียนข้อมูลไปยัง Firebase RTDB (และแคชลง localStorage)
 */
export async function dbWrite(path, value) {
  localSet(path, value);
  if (db) {
    await set(ref(db, path), value);
  }
  return value;
}

/**
 * อัปเดตบางฟิลด์ใน path
 */
export async function dbUpdate(path, partial) {
  const existing = localGet(path) || {};
  localSet(path, { ...existing, ...partial });
  if (db) {
    await update(ref(db, path), partial);
  }
}

/**
 * ลบข้อมูลที่ path
 */
export async function dbDelete(path) {
  try {
    localStorage.removeItem(LOCAL_PREFIX + path);
  } catch {
    // ignore
  }
  if (db) {
    await remove(ref(db, path));
  }
}

/**
 * อัปโหลดไฟล์ภาพไปยัง Firebase Storage (หากไม่ต่อ Firebase จะแปลงเป็น Data URL)
 */
export async function uploadAssetFile(file, folder = "sprites") {
  if (storage) {
    const safeName = `${Date.now()}_${file.name.replace(/[^a-zA-Z0-9._-]/g, "_")}`;
    const fileRef = storageRef(storage, `${folder}/${safeName}`);
    await uploadBytes(fileRef, file);
    return await getDownloadURL(fileRef);
  }
  // Fallback: แปลงเป็น Data URL เพื่อทดสอบบนเครื่องได้ทันที
  return await new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}
