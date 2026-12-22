import React from "react";
import { createRoot } from "react-dom/client";
import MemoApp from "../memo.jsx";

// ── standalone 저장소 ─────────────────────────────────────
// IndexedDB(대용량)를 기본으로, 안 되면 localStorage로 대체.
// get/set/delete는 Promise를 돌려주고, 저장 실패는 reject로 알린다(앱이 경고를 띄움).
const DB_NAME = "mmm";
const STORE = "kv";
const LS_PREFIX = "memo:";

function openDB() {
  return new Promise((resolve, reject) => {
    if (!("indexedDB" in window)) { reject(new Error("no-idb")); return; }
    let req;
    try { req = indexedDB.open(DB_NAME, 1); } catch (e) { reject(e); return; }
    req.onupgradeneeded = () => { const db = req.result; if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE); };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error("idb-open"));
    req.onblocked = () => reject(new Error("idb-blocked"));
  });
}

function idbStorage(db) {
  const tx = (mode, fn) => new Promise((resolve, reject) => {
    let t;
    try { t = db.transaction(STORE, mode); } catch (e) { reject(e); return; }
    const st = t.objectStore(STORE);
    let result;
    try { const r = fn(st); if (r) r.onsuccess = () => { result = r.result; }; } catch (e) { reject(e); return; }
    t.oncomplete = () => resolve(result);
    t.onerror = () => reject(t.error || new Error("idb-tx"));
    t.onabort = () => reject(t.error || new Error("idb-abort")); // 용량 초과(QuotaExceededError)는 여기로 옴
  });
  return {
    kind: "indexeddb",
    get: async (k) => { const v = await tx("readonly", (st) => st.get(k)); return v == null ? null : { value: v }; },
    set: (k, v) => tx("readwrite", (st) => st.put(v, k)),
    delete: (k) => tx("readwrite", (st) => st.delete(k)),
    keys: () => tx("readonly", (st) => st.getAllKeys()),
  };
}

const lsStorage = {
  kind: "localstorage",
  get: async (k) => { const v = localStorage.getItem(k); return v == null ? null : { value: v }; },
  set: async (k, v) => { localStorage.setItem(k, v); }, // 실패 시 throw → reject
  delete: async (k) => { localStorage.removeItem(k); },
  keys: async () => Object.keys(localStorage),
};

// 사용량 추정: IndexedDB면 브라우저 추정치, localStorage면 글자 수 기준(약 5MB 한도)
async function estimate(kind) {
  if (kind === "indexeddb" && navigator.storage && navigator.storage.estimate) {
    try { const e = await navigator.storage.estimate(); return { usage: e.usage || 0, quota: e.quota || 0 }; } catch {}
  }
  let chars = 0;
  try { for (const k of Object.keys(localStorage)) chars += k.length + (localStorage.getItem(k) || "").length; } catch {}
  return { usage: chars * 2, quota: 5 * 1024 * 1024 };
}

async function setup() {
  if (window.storage) return; // 아티팩트 환경 등에서 이미 제공되면 그대로 사용
  let st = lsStorage;
  try {
    const db = await openDB();
    st = idbStorage(db);
    // 첫 실행: localStorage의 기존 기록을 IndexedDB로 이사 (원본은 지우지 않고 남겨둠)
    const moved = await st.get("mmm:migrated-from-ls");
    if (!moved) {
      for (const k of Object.keys(localStorage)) {
        if (k.startsWith(LS_PREFIX)) { const v = localStorage.getItem(k); if (v != null) await st.set(k, v); }
      }
      await st.set("mmm:migrated-from-ls", new Date().toISOString());
    }
  } catch { st = lsStorage; }
  // 브라우저에 "함부로 지우지 말기" 요청 (거절돼도 동작에는 영향 없음)
  let persisted = false;
  try { if (navigator.storage && navigator.storage.persist) persisted = await navigator.storage.persist(); } catch {}
  window.storage = { ...st, persisted, estimate: () => estimate(st.kind) };
}

setup().finally(() => {
  const el = document.getElementById("root");
  createRoot(el).render(React.createElement(MemoApp));
});
