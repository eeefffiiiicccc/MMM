import { useState, useRef, useEffect, useCallback, useMemo, Fragment } from "react";

const VERSION = "0.55.1"; // 업데이트마다 올림
const BUILD = "2027-01-02"; // 빌드 날짜 (VERSION과 같이 올림)

// ── 저장 키 ─────────────────────────────────────────────
const K = { html: "memo:html:v3", people: "memo:people:v3", prefs: "memo:prefs:v3", blockmeta: "memo:blockmeta:v3", tagmeta: "memo:tagmeta:v3", moodmeta: "memo:moodmeta:v3", bookmarkmeta: "memo:bookmarkmeta:v3", hlmeta: "memo:hlmeta:v3", linkgraph: "memo:linkgraph:v3", templates: "memo:templates:v3", snaps: "memo:snaps:v3", archives: "memo:archives:v1" };

// 내장 템플릿 (텍스트 골격)
const BUILTIN_TPL = [
  { id: "bt-expr", name: "표현 노트", text: "원문: \n병음: \n뜻: \n뉘앙스: " },
  { id: "bt-meet", name: "회의 노트", text: "일시: \n참석: \n안건: \n결정: \n할일: " },
  { id: "bt-day", name: "하루 로그", text: "오늘 한 일: \n기분: \n내일 할 것: " },
];

// ── 유틸 ────────────────────────────────────────────────
const pad = (n) => String(n).padStart(2, "0");
const nowStamp = () => {
  const d = new Date();
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
};
const dayKey = (d = new Date()) => `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}`;
const nowTime = () => { const d = new Date(); return `${pad(d.getHours())}:${pad(d.getMinutes())}`; };
const uid = () => Math.random().toString(36).slice(2, 9);
const esc = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

// 문자열 → 안정적 색 (노션식 랜덤 라벨)
const LABEL_COLORS = [
  ["#E9D5C4", "#8A5A2B"], ["#D3E4D0", "#3B6B44"], ["#CFE0EC", "#2C5A82"],
  ["#E6D4E8", "#6A3B76"], ["#F0D9C8", "#9A5228"], ["#DCE0C0", "#5E6620"],
  ["#F2D0D6", "#9C3A55"], ["#CFE6E6", "#2E6E6E"], ["#E4DBC5", "#7A6522"],
  ["#D8D3EA", "#4E4488"],
];
const colorOf = (s) => {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
  return LABEL_COLORS[h % LABEL_COLORS.length];
};

const TYPE = {
  ts: { name: "타임스탬프", mark: "◷" },
  block: { name: "블럭", mark: "▤" },
  tag: { name: "태그", mark: "#" },
  bookmark: { name: "북마크", mark: "★" },
  mood: { name: "무드", mark: "☺" },
  person: { name: "사람", mark: "@" },
  link: { name: "링크", mark: "🔗" },
  check: { name: "체크박스", mark: "☑" },
  period: { name: "기간", mark: "⬚" },
  sig: { name: "표식", mark: "✦" },
  wikilink: { name: "내부 링크", mark: "↪" },
  dice: { name: "주사위", mark: "🎲" },
};

// 블럭 좌측 상태 라벨 프리셋
const BLK_STATUS = { "작업중": "#E0A030", "완료": "#3B8B5A", "보류": "#9AA0A6", "대기": "#4A86C8", "아이디어": "#E0506A", "중요": "#D84F5C" };

// 시그니파이어 (빠른 1타 표식)
const SIG = {
  star: { g: "★", name: "중요", color: "#E0A030" },
  idea: { g: "!", name: "아이디어", color: "#E0506A" },
  q: { g: "?", name: "의문", color: "#4A86C8" },
  heart: { g: "♥", name: "마음", color: "#D84F8C" },
};

// 무드 5점 척도 (색 + 대표 이모지)
const MOOD_SCALE = {
  5: { color: "#4CAF6E", emoji: "😊", name: "아주 좋음" },
  4: { color: "#A8CF5A", emoji: "🙂", name: "좋음" },
  3: { color: "#E8C55A", emoji: "😐", name: "보통" },
  2: { color: "#E89A5A", emoji: "😔", name: "나쁨" },
  1: { color: "#D96B6B", emoji: "😣", name: "아주 나쁨" },
};

const HL = ["h1", "h2", "h3", "h4", "h5"];
const FC = ["f1", "f2", "f3", "f4", "f5"];
const HL_NAME = { h1: "노랑", h2: "시안", h3: "라임", h4: "마젠타", h5: "오렌지" };
const CONV_NAME = { tag: "태그", person: "사람", bookmark: "북마크", block: "블럭" };
const CONV_TARGETS = ["tag", "bookmark", "person", "block"]; // 전환 가능 타입
const FC_NAME = { f1: "흑", f2: "적", f3: "록", f4: "청", f5: "자" };

// ── 파일 저장 (이름이 유지되도록 범용 바이너리 형식으로, 문서에 잠깐 붙였다가 클릭) ──
function saveFile(name, text) {
  const url = URL.createObjectURL(new Blob([text], { type: "application/octet-stream" }));
  const a = document.createElement("a"); a.href = url; a.download = name; a.style.display = "none";
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

// ── 주사위 ─────────────────────────────────────────────
const rollDie = (sides) => { if (sides === "홀짝") return (cryptoInt(2) === 0 ? "홀" : "짝"); return String(cryptoInt(sides) + 1); };
function cryptoInt(n) { try { const a = new Uint32Array(1); crypto.getRandomValues(a); return a[0] % n; } catch { return Math.floor(Math.random() * n); } }
const diceRolls = (n) => (n.getAttribute("data-rolls") || "").split(",").filter(Boolean);
const diceText = (n) => { const sd = n.getAttribute("data-sides") || ""; const r = diceRolls(n); const opt = n.getAttribute("data-opt") || ""; return `${sd === "홀짝" ? "홀짝" : "d" + sd} → ${r.join(" → ")}${opt ? " · " + opt : ""}`; };

// ── 검색: 본문을 "줄" 단위로 모으기 (날짜·태그·사람·형광 색 포함) ─────────
// ── 동기화 (Supabase · 서버 없이 브라우저에서 바로) ───────────
const SB_URL = "https://enztnglofppgtkdpvxrb.supabase.co";
const SB_KEY = "sb_publishable_RB9k3hej7AHw1dpg9y2n7A_F89CJbjP"; // 공개용 키 (앱에 들어가도 되는 값, 보안은 RLS가 맡음)
const sbFetch = async (path, { method = "GET", token, body, headers = {} } = {}) => {
  const h = { apikey: SB_KEY, "Content-Type": "application/json", ...headers };
  if (token) h.Authorization = "Bearer " + token;
  const r = await fetch(SB_URL + path, { method, headers: h, body: body == null ? undefined : JSON.stringify(body) });
  let j = null; const t = await r.text(); try { j = t ? JSON.parse(t) : null; } catch { j = t; }
  if (!r.ok) { const e = new Error((j && (j.msg || j.message || j.error_description || j.error)) || ("HTTP " + r.status)); e.status = r.status; e.body = j; throw e; }
  return j;
};
const b64 = { enc: (buf) => { let s = ""; const a = new Uint8Array(buf); for (let i = 0; i < a.length; i += 0x8000) s += String.fromCharCode.apply(null, a.subarray(i, i + 0x8000)); return btoa(s); }, dec: (str) => { const s = atob(str); const a = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) a[i] = s.charCodeAt(i); return a; } };
const cryptoOK = () => !!(window.crypto && window.crypto.subtle);
const deriveKey = async (pass, salt) => {
  const base = await crypto.subtle.importKey("raw", new TextEncoder().encode(pass), "PBKDF2", false, ["deriveKey"]);
  return crypto.subtle.deriveKey({ name: "PBKDF2", salt, iterations: 200000, hash: "SHA-256" }, base, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
};
const sealText = async (pass, text) => {
  const salt = crypto.getRandomValues(new Uint8Array(16)); const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveKey(pass, salt);
  const ct = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, new TextEncoder().encode(text));
  return JSON.stringify({ mmm: 1, alg: "AES-GCM/PBKDF2-200k", salt: b64.enc(salt), iv: b64.enc(iv), ct: b64.enc(ct) });
};
const openText = async (pass, blob) => {
  const o = JSON.parse(blob); const key = await deriveKey(pass, b64.dec(o.salt));
  const pt = await crypto.subtle.decrypt({ name: "AES-GCM", iv: b64.dec(o.iv) }, key, b64.dec(o.ct));
  return new TextDecoder().decode(pt);
};
const strHash = (t) => { let h = 5381; for (let i = 0; i < t.length; i++) h = ((h << 5) + h + t.charCodeAt(i)) | 0; return (h >>> 0).toString(36) + ":" + t.length; };
const normName = (x) => String(x || "").trim().replace(/\s+/g, "_");
// 글 속의 #이름 / @이름 / @@이름 / #[이름] 토큰 바꾸기
const reTok = (txt, sig, oldN, newN) => {
  if (!txt || !oldN) return txt;
  const esc = oldN.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const sg = sig === "#" ? "#" : "@@?";
  return txt.replace(new RegExp(`(^|[\\s(\\u00A0])(${sg})(?:\\[${esc}\\]|${esc})(?=$|[\\s.,!?:;)\\]…·\\u00A0])`, "g"), (_, pre, s2) => pre + s2 + newN);
};
let MOOD_DIARY = {};
// 엑스 등에서 온 글: 추적 꼬리 자르기 · "@아이디 (링크)" 출처 줄은 사람 칩 대신 "출처:"로
const cleanShareText = (t) => (t || "")
  .replace(/(https?:\/\/(?:www\.)?(?:x|twitter)\.com\/[^\s?)]+)\?[^\s)]*/g, "$1")
  .replace(/([?&])(utm_[a-z]+|fbclid|igshid|si)=[^&\s)]*/g, "$1").replace(/[?&](?=[\s)]|$)/gm, "").replace(/\?&/g, "?")
  .replace(/(^|\n)@([A-Za-z0-9_]{1,30})\s*\((https?:\/\/(?:www\.)?(?:x|twitter)\.com\/[^)\s]+)\)/g, "$1출처: $2 ($3)");
const TWEET_RE = /^https?:\/\/(?:www\.|mobile\.)?(?:x|twitter)\.com\/([A-Za-z0-9_]{1,30})\/status\/(\d+)/;
const SNS_SITES = [
  { k: "x", label: "𝕏 엑스", re: TWEET_RE },
  { k: "bsky", label: "🦋 블루스카이", re: /^https?:\/\/(?:www\.)?bsky\.app\/profile\/([^/\s]+)\/post\/([A-Za-z0-9]+)/ },
  { k: "reddit", label: "👽 레딧", re: /^https?:\/\/(?:www\.|old\.|new\.|m\.)?reddit\.com\/r\/[^/\s]+\/(?:comments|s)\/[A-Za-z0-9_]+/ },
  { k: "yt", label: "▶ 유튜브", re: /^https?:\/\/(?:(?:www\.|m\.)?youtube\.com\/(?:watch\?|shorts\/|live\/)|youtu\.be\/)\S+/ },
  { k: "masto", label: "🐘 마스토돈류", re: /^https?:\/\/([a-z0-9.-]+\.[a-z]{2,})\/@([A-Za-z0-9_.]+)(?:@[a-z0-9.-]+)?\/(\d{6,})/i },
  { k: "threads", label: "🧵 스레드", re: /^https?:\/\/(?:www\.)?threads\.(?:net|com)\/@([^/\s]+)\/post\/([A-Za-z0-9_-]+)/, linkOnly: true },
  { k: "insta", label: "📷 인스타", re: /^https?:\/\/(?:www\.)?instagram\.com\/(?:([A-Za-z0-9_.]+)\/)?(p|reel|reels|tv)\/([A-Za-z0-9_-]+)/, linkOnly: true },
];
const snsSiteOf = (u) => { const t = (u || "").trim(); return SNS_SITES.find((x) => x.re.test(t)) || null; };
const snsOn = (k) => { try { if (localStorage.getItem("mmm:snsFetch") === "0") return false; if (!k) return true; const o = JSON.parse(localStorage.getItem("mmm:snsSites") || "{}"); return o[k] !== false; } catch { return true; } };
const snsSet = (k, v) => { try { const o = JSON.parse(localStorage.getItem("mmm:snsSites") || "{}"); o[k] = v; localStorage.setItem("mmm:snsSites", JSON.stringify(o)); } catch {} };
const ymd = (d) => d && !isNaN(d) ? `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}` : "";
const unHtml = (h) => { const d = document.createElement("div"); d.innerHTML = (h || "").replace(/<br\s*\/?>/gi, "\n").replace(/<\/p>\s*<p>/gi, "\n\n"); return (d.textContent || "").trim(); };
async function getJSON(url, ms = 8000) { const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), ms); try { const r = await fetch(url, { signal: ctl.signal }); if (!r.ok) return null; return await r.json(); } catch { return null; } finally { clearTimeout(t); } }
const xMode = () => { try { return localStorage.getItem("mmm:xThread") || "ask"; } catch { return "ask"; } }; // ask | all | one
// 인용한 글(+그 글이 또 인용한 글, 2단까지) 본문을 아래에 붙임
const xQuote = (q, depth = 0) => { if (!q || depth > 1 || !(q.text || q.media)) return ""; const h = (q.author && q.author.screen_name) || ""; const d = q.created_timestamp ? ymd(new Date(q.created_timestamp * 1000)) : ""; const med = [...((q.media && (q.media.photos || q.media.all)) || [])].map((x) => x.url).filter(Boolean); const body = [(q.text || "").trim(), ...med.map((u) => "🖼 " + u)].filter(Boolean).join("\n"); const url = q.url || (q.id ? `https://x.com/${h}/status/${q.id}` : ""); return `\n\n↪ 인용 @${h}${d ? " · " + d : ""}\n${body.split("\n").map((l) => "┃ " + l).join("\n")}${url ? "\n┃ " + url : ""}${xQuote(q.quote, depth + 1).replace(/\n/g, "\n┃ ").replace(/^\n┃ \n┃ /, "\n┃\n┃ ")}`; };
const xPost0 = (st, fallbackHandle) => { if (!st || !st.text && !(st.media && (st.media.all || st.media.photos))) return null; const d = st.created_timestamp ? new Date(st.created_timestamp * 1000) : (st.created_at ? new Date(st.created_at) : null); const h = (st.author && st.author.screen_name) || fallbackHandle || ""; return { id: String(st.id || ""), text: st.text || "", handle: h, name: (st.author && st.author.name) || "", date: ymd(d), ts: st.created_timestamp || (d ? d.getTime() / 1000 : 0), url: st.url || (st.id ? `https://x.com/${h}/status/${st.id}` : ""), media: [...((st.media && (st.media.photos || st.media.all)) || [])].map((x) => x.url).filter(Boolean) }; };
const xPost = (st, fb) => { const p = xPost0(st, fb) || (st && st.quote ? xPost0({ ...st, text: "(인용만)" }, fb) : null); if (!p) return null; const q = (() => { try { return localStorage.getItem("mmm:xQuote") !== "0"; } catch { return true; } })() ? xQuote(st.quote) : ""; return q ? { ...p, text: (p.text || "") + q, hasQuote: true } : p; };
async function fetchTweet(url) {
  const m = (url || "").trim().match(TWEET_RE); if (!m) return null;
  const base = `https://x.com/${m[1]}/status/${m[2]}`;
  // 타래: 글쓴이 본인이 이어 단 글들 (v2 /thread) · 안 되면 글 하나만 (v1)
  if (xMode() !== "one") {
    const j2 = await getJSON(`https://api.fxtwitter.com/2/thread/${m[2]}`, 10000);
    const focal = xPost(j2 && j2.status, m[1]);
    if (focal) {
      const all = [focal, ...((j2.thread || []).map((x) => xPost(x, m[1])).filter(Boolean))];
      const seen = new Set(); const list = all.filter((p) => p.handle.toLowerCase() === focal.handle.toLowerCase() && p.id && !seen.has(p.id) && seen.add(p.id)).sort((a, b) => a.ts - b.ts);
      return { icon: "𝕏", text: focal.text, handle: focal.handle, name: focal.name, date: focal.date, url: base, media: focal.media, thread: list.length > 1 ? list : null, focalId: focal.id };
    }
  }
  const j = await getJSON(`https://api.fxtwitter.com/${m[1]}/status/${m[2]}`); const tw = j && j.tweet; if (!tw || !tw.text) return null;
  const p = xPost(tw, m[1]);
  return { icon: "𝕏", text: p.text, handle: p.handle, name: p.name, date: p.date, url: base, media: p.media };
}
// 타래에서 고른 글들을 스크랩 하나로
function joinThread(tw, picked) {
  if (!picked || picked.length < 2) { const p = picked && picked[0]; return p ? { ...tw, text: p.text, media: p.media, date: p.date, url: p.url || tw.url, thread: null } : { ...tw, thread: null }; }
  const n = picked.length;
  const text = picked.map((p, i) => `(${i + 1}/${n}) ${p.text}${p.media.length ? "\n" + p.media.map((u) => "🖼 " + u).join("\n") : ""}`).join("\n\n");
  return { ...tw, text, media: [], date: picked[0].date, url: picked[0].url || tw.url, title: picked[0].text.split("\n\n↪ 인용")[0].replace(/https?:\/\/\S+/g, "").trim(), threadN: n, thread: null };
}
// 주소 하나 → { icon, text, handle, name, date, url, media, title?, linkOnly? } · 못 읽으면 null (그땐 링크로)
async function fetchSocial(url0) {
  const url = (url0 || "").trim(); const site = snsSiteOf(url); if (!site || !snsOn(site.k)) return null;
  try {
    if (site.k === "x") return await fetchTweet(url);
    if (site.k === "bsky") {
      const m = url.match(site.re); let did = m[1];
      if (!did.startsWith("did:")) { const r = await getJSON(`https://public.api.bsky.app/xrpc/com.atproto.identity.resolveHandle?handle=${encodeURIComponent(did)}`); if (!r?.did) return null; did = r.did; }
      const j = await getJSON(`https://public.api.bsky.app/xrpc/app.bsky.feed.getPostThread?uri=${encodeURIComponent(`at://${did}/app.bsky.feed.post/${m[2]}`)}&depth=0&parentHeight=0`);
      const p = j?.thread?.post; if (!p?.record) return null;
      const imgs = (p.embed?.images || p.embed?.media?.images || []).map((x) => x.fullsize).filter(Boolean);
      const ext = p.embed?.external; const extra = ext?.uri ? ["", "🔗 " + (ext.title ? ext.title + " " : "") + ext.uri] : [];
      return { icon: "🦋", text: [p.record.text || "", ...extra].join("\n").trim(), handle: p.author?.handle || m[1], name: p.author?.displayName || "", date: ymd(new Date(p.record.createdAt)), url, media: imgs };
    }
    if (site.k === "reddit") {
      const base = url.replace(/[?#].*$/, "").replace(/\/$/, "").replace(/^https?:\/\/(?:old\.|new\.|m\.)?reddit/, "https://www.reddit");
      const j = await getJSON(base + ".json?raw_json=1&limit=1"); const d = Array.isArray(j) ? j[0]?.data?.children?.[0]?.data : null; if (!d) return null;
      const media = []; if (d.post_hint === "image" && d.url) media.push(d.url); if (d.gallery_data && d.media_metadata) d.gallery_data.items.forEach((it) => { const mm = d.media_metadata[it.media_id]; const u = mm?.s?.u || mm?.s?.gif; if (u) media.push(u); });
      const link = !d.is_self && d.url && !media.includes(d.url) ? ["", "🔗 " + d.url] : [];
      return { icon: "👽", title: d.title, text: [d.title, d.selftext ? "\n" + d.selftext : "", ...link].join("\n").trim(), handle: "u/" + d.author, name: "r/" + d.subreddit, date: ymd(new Date(d.created_utc * 1000)), url: "https://www.reddit.com" + d.permalink, media };
    }
    if (site.k === "yt") {
      const j = await getJSON(`https://noembed.com/embed?url=${encodeURIComponent(url)}`); if (!j || j.error || !j.title) return null;
      return { icon: "▶", title: j.title, text: j.title, handle: j.author_name || "", name: "", date: "", url, media: j.thumbnail_url ? [j.thumbnail_url] : [] };
    }
    if (site.k === "masto") {
      const m = url.match(site.re); const j = await getJSON(`https://${m[1]}/api/v1/statuses/${m[3]}`); if (!j || !j.content) return null;
      return { icon: "🐘", text: unHtml(j.content), handle: j.account?.acct || m[2], name: j.account?.display_name || "", date: ymd(new Date(j.created_at)), url: j.url || url, media: (j.media_attachments || []).map((x) => x.url).filter(Boolean) };
    }
    if (site.linkOnly) {
      const m = url.match(site.re); const handle = site.k === "threads" ? m[1] : (m[1] || "");
      return { icon: site.label.split(" ")[0], linkOnly: true, text: "", handle, name: "", date: "", url: url.replace(/[?#].*$/, ""), media: [], site: site.label.split(" ")[1] };
    }
  } catch { return null; }
  return null;
}
// 밖에서 온 글의 맨줄 구분선(---, ***, ___, ===, - - -) → 그냥 글자 선. MMM 구획선은 앱에서 그은 것만
// 체크 종류: "" 할 일 ☐ · "buy" 살 것 ◇ · "o" 동그라미 ○(뜻은 비워둠)
const CK_KINDS = [["", "☐", "할 일"], ["buy", "◇", "살 것"], ["o", "○", "동그라미"]];
const ckGlyph = (k, done, moved, drop) => drop ? "✕" : k === "buy" ? (done ? "◆" : "◇") : k === "o" ? (done ? "●" : moved ? "▷" : "○") : done ? "☑" : moved ? "▷" : "☐";
const ckMark = { buy: "◇", o: "○" };
// 판 이름: 탭이름_YYMMDD (시작 날짜)
const boardName = (tabName, start) => `${tabName || "판"}_${String(start || "").replace(/\D/g, "").slice(2, 8)}`;
const moodAt = (ts) => { const t = String(ts || ""); return t.length >= 16 ? `<span class="mood-at">${t.slice(5, 10)} ${t.slice(11, 16)}</span>` : ""; };
const isMMMText = (t) => /⟦|◷|<!-- MMM:meta|\[!quote\]|\[[ x>-]\]\{/.test(t || "");
const plainRules = (t) => isMMMText(t) ? t : (t || "").replace(/(^|\n)[ \t]*(?:-{3,}|\*{3,}|_{3,}|={3,}|(?:- ){2,}-|(?:\* ){2,}\*)[ \t]*(?=\n|$)/g, "$1───────");
// 표 칸 위치 지도: grid[r][c] = 그 자리를 차지한 셀 (합친 칸 포함)
function tableGrid(t) {
  const rows = [...t.querySelectorAll("tr")].filter((r) => r.closest("table") === t); const grid = rows.map(() => []);
  rows.forEach((tr, r) => { let c = 0; [...tr.children].forEach((cell) => { while (grid[r][c]) c++; const cs = +cell.getAttribute("colspan") || 1, rs = +cell.getAttribute("rowspan") || 1; for (let i = 0; i < rs && r + i < rows.length; i++) for (let j = 0; j < cs; j++) grid[r + i][c + j] = cell; c += cs; }); });
  return { rows, grid, width: Math.max(0, ...grid.map((g) => g.length)) };
}
// 마크다운 표시를 걷어낸 일반 글 (.txt 내보내기용) · 태그 #이름 은 그대로
function mdToPlain(t) {
  return (t || "").split("\n").map((l) => l
    .replace(/^#{1,6} (.*)$/, "$1")
    .replace(/^(\s*)- \[ \] /, "$1☐ ").replace(/^(\s*)- \[x\] /i, "$1☑ ").replace(/^(\s*)[-*+] /, "$1• ")
    .replace(/^> ?/, "").replace(/^(?:-{3,}|\*{3,}|_{3,})\s*$/, "────────")
    .replace(/\*\*(.+?)\*\*/g, "$1").replace(/__(.+?)__/g, "$1").replace(/~~(.+?)~~/g, "$1").replace(/==(.+?)==(\{h\d\})?/g, "$1").replace(/`([^`]+)`/g, "$1")
    .replace(/\[([^\]]+)\]\((https?:[^)]+)\)/g, "$1 ($2)").replace(/\[\^(\d+)\]/g, "($1)")
  ).join("\n");
}
function htmlToMd(html) {
  const doc = new DOMParser().parseFromString(html, "text/html");
  const BLK = /^(UL|OL|TABLE|PRE|BLOCKQUOTE|H[1-6]|P|DIV|HR|SECTION|ARTICLE|MAIN|HEADER|FOOTER|LI|FIGURE)$/;
  const inline = (n) => { let s = ""; n.childNodes.forEach((c) => {
    if (c.nodeType === 3) { s += c.nodeValue.replace(/[ \t\r\n]+/g, " "); return; } if (c.nodeType !== 1) return;
    const t = c.tagName; if (/^(SCRIPT|STYLE|SVG|BUTTON)$/.test(t)) return; const inner = () => inline(c);
    if (t === "BR") s += "\n";
    else if (t === "STRONG" || t === "B") { const v = inner().trim(); if (v) s += `**${v}**`; }
    else if (t === "EM" || t === "I") { const v = inner().trim(); if (v) s += `*${v}*`; }
    else if (t === "DEL" || t === "S") { const v = inner().trim(); if (v) s += `~~${v}~~`; }
    else if (t === "MARK") { const v = inner().trim(); if (v) s += `==${v}==`; }
    else if (t === "CODE") s += "`" + (c.textContent || "") + "`";
    else if (t === "A") { const h = c.getAttribute("href") || ""; const v = inner().trim(); s += /^https?:/.test(h) && v && v !== h ? `[${v}](${h})` : (v || h); }
    else if (t === "IMG") { const u = c.getAttribute("src") || ""; if (/^https?:/.test(u)) s += `![${c.getAttribute("alt") || ""}](${u})`; }
    else if (t === "INPUT" && c.type === "checkbox") s += c.checked ? "[x] " : "[ ] ";
    else s += inner();
  }); return s; };
  const block = (n, depth) => {
    const L = []; let buf = "";
    const flush = () => { const v = buf.replace(/[ \t]+\n/g, "\n").trim(); if (v) v.split("\n").forEach((x) => L.push(x.trim())); buf = ""; };
    n.childNodes.forEach((c) => {
      if (c.nodeType === 3) { buf += c.nodeValue.replace(/[ \t\r\n]+/g, " "); return; } if (c.nodeType !== 1) return;
      const t = c.tagName; if (/^(SCRIPT|STYLE|SVG|BUTTON)$/.test(t)) return;
      if (!BLK.test(t)) { const tmp = document.createElement("span"); tmp.appendChild(c.cloneNode(true)); buf += inline(tmp); return; }
      flush();
      if (/^H[1-6]$/.test(t)) L.push("#".repeat(Math.min(3, +t[1])) + " " + inline(c).replace(/\n/g, " ").trim());
      else if (t === "P") { const v = inline(c).trim(); if (v) v.split("\n").forEach((x) => L.push(x.trim())); }
      else if (t === "HR") L.push("───────");
      else if (t === "UL" || t === "OL") { let k = +(c.getAttribute("start") || 1); [...c.children].forEach((li) => { if (li.tagName !== "LI") return; const main = li.cloneNode(true); main.querySelectorAll(":scope > ul, :scope > ol").forEach((x) => x.remove()); const txt = (main.querySelector("p,div") && main.children.length ? block(main, 0).join(" ") : inline(main)).replace(/\n+/g, " ").trim(); L.push("  ".repeat(depth) + (t === "OL" ? `${k++}. ` : "- ") + txt); [...li.children].filter((x) => x.tagName === "UL" || x.tagName === "OL").forEach((sb) => { const w = document.createElement("div"); w.appendChild(sb.cloneNode(true)); L.push(...block(w, depth + 1)); }); }); }
      else if (t === "BLOCKQUOTE") block(c, 0).forEach((x) => L.push("> " + x));
      else if (t === "PRE") L.push("```\n" + (c.textContent || "").replace(/\n$/, "") + "\n```");
      else if (t === "TABLE") { [...c.querySelectorAll("tr")].forEach((r, i) => { L.push("| " + [...r.children].map((x) => inline(x).replace(/\n/g, " ").replace(/\|/g, "\\|").trim()).join(" | ") + " |"); if (i === 0) L.push("| " + [...r.children].map(() => "---").join(" | ") + " |"); }); }
      else L.push(...block(c, depth));
    });
    flush(); return L;
  };
  return block(doc.body, 0).join("\n").replace(/\n{3,}/g, "\n\n").trim();
}
let ALL_TAGS = []; // 입력칸 태그 자동완성용
function TagHint({ value, onPick }) {
  const last = ((value || "").match(/(?:^|\s)#?([^\s#]*)$/) || [])[1] || "";
  if (!last) return null;
  const lo = last.toLowerCase(); const c = ALL_TAGS.filter((t) => t.toLowerCase().includes(lo) && t !== last).sort((a, b) => (b.toLowerCase().startsWith(lo) ? 1 : 0) - (a.toLowerCase().startsWith(lo) ? 1 : 0)).slice(0, 8);
  if (!c.length) return null;
  return <div className="taghint">{c.map((t) => <button key={t} type="button" className="chipbtn" onMouseDown={(e) => e.preventDefault()} onClick={() => onPick(value.replace(/(#?)[^\s#]*$/, (m, h) => h + t) + " ")}>#{t}</button>)}</div>;
} // moodId → diary (검색용)
const NOTE_TAG_RE = /(^|[\s(])#\[?([^\s#@=*~\]]+)\]?/g;
const NOTE_PERSON_RE = /(^|[\s(])@@?\[?([^\s#@=*~\]]+)\]?/g;
const noteTokens = (t) => { const tags = [], ppl = []; let m; NOTE_TAG_RE.lastIndex = 0; while ((m = NOTE_TAG_RE.exec(t))) tags.push(m[2]); NOTE_PERSON_RE.lastIndex = 0; while ((m = NOTE_PERSON_RE.exec(t))) ppl.push(m[2]); return { tags, ppl }; };
function collectLines(root) {
  const lines = []; let cur = null; let date = ""; let lineTags = []; let groupTags = []; let para = 0; let blankRun = 0; let scrapN = 0;
  const start = () => { cur = { text: "", tags: [], people: [], slots: new Set(), hlIds: [], date, node: null, ltags: [...lineTags, ...groupTags], scrap: false, para, scrapId: 0 }; };
  const flush = () => {
    if (cur && cur.text.replace(/\s+/g, "")) {
      cur.slots = [...cur.slots]; cur.text = cur.text.replace(/\s+/g, " ").trim();
      // 태그만 있는 줄 → 다음 선까지 아래 전부
      const bare = cur.text.replace(/(^|\s)[#@]+\[?[^\s\]]+\]?/g, "").replace(/[\s·,]/g, "");
      if (!bare && cur.tags.length && !cur.scrapId) { groupTags = [...new Set([...groupTags, ...cur.tags])]; para++; }
      lines.push(cur); blankRun = 0;
    } else if (!cur) { blankRun++; if (blankRun >= 1) para++; }
    cur = null;
  };
  const walk = (n, ctx) => {
    for (const c of [...n.childNodes]) {
      if (c.nodeType === 3) { const v = (c.nodeValue || "").replace(/​/g, ""); if (!v) continue; if (!cur) start(); if (!cur.node && v.trim()) cur.node = c; cur.text += v; if (ctx.slot) cur.slots.add(ctx.slot); if (ctx.scrap) { cur.scrap = true; cur.scrapId = ctx.scrapId; } continue; }
      if (c.nodeType !== 1) continue;
      if (c.matches && c.matches(EXPORT_SKIP)) continue;
      if (c.tagName === "BR") { flush(); continue; }
      if (c.classList.contains("hr-divider")) { flush(); const t = c.getAttribute("data-time"); if (t) date = t.slice(0, 10); lineTags = (c.getAttribute("data-tags") || "").split(" ").filter(Boolean); groupTags = []; para++; continue; }
      if (c.classList.contains("daybreak")) { flush(); const m = (c.getAttribute("data-date") || "").match(/(\d{4})-?(\d{2})-?(\d{2})/); if (m) date = `${m[1]}-${m[2]}-${m[3]}`; lineTags = []; groupTags = []; para++; continue; }
      const a = c.getAttribute("data-anchor"); const l = c.getAttribute("data-label") || "";
      if (a === "ts") { const m = l.match(/\d{4}-\d{2}-\d{2}/); if (m) { date = m[0]; if (cur) cur.date = date; } if (!cur) start(); cur.text += " "; continue; }
      if (a === "tag" || a === "person") { if (!cur) start(); if (ctx.scrap) { cur.scrap = true; cur.scrapId = ctx.scrapId; } (a === "tag" ? cur.tags : cur.people).push(l); if (!cur.node) cur.node = c; cur.text += (c.textContent === l ? (a === "tag" ? "#" : "@") + l : c.textContent) + " "; continue; }
      if (a === "mood") { if (!cur) start(); const dy = MOOD_DIARY[c.getAttribute("data-id")] || ""; const tk = noteTokens(l + " " + dy); cur.tags.push(...tk.tags); cur.people.push(...tk.ppl); if (!cur.node) cur.node = c; cur.text += " " + l + " " + dy + " "; continue; }
      if (a === "link" || a === "wikilink") { if (!cur) start(); if (!cur.node) cur.node = c; cur.text += l + " "; continue; }
      if (a && EXPORT_DROP_ANCHOR.has(a)) { if (!cur) start(); if (!cur.node) cur.node = c; cur.text += " "; continue; }
      const isScrap = c.classList.contains("scrap");
      const blockish = !c.classList.contains("sec-wrap") && (c.tagName === "DIV" || c.tagName === "P" || c.tagName === "BLOCKQUOTE" || c.tagName === "TR" || c.tagName === "TABLE" || a === "block" || isScrap);
      if (c.tagName === "TD" || c.tagName === "TH") { if (!cur) start(); cur.text += " | "; }
      if (blockish) flush();
      const slot = c.getAttribute("data-hl");
      if (slot) { if (!cur) start(); const id = c.getAttribute("data-id"); if (id) cur.hlIds.push(id); }
      if (isScrap) { scrapN++; para++; }
      const sid = isScrap ? scrapN : ctx.scrapId;
      if (isScrap) { const tk = noteTokens(c.getAttribute("data-title") || ""); if (tk.tags.length || tk.ppl.length) { if (!cur) start(); cur.scrapId = sid; cur.tags.push(...tk.tags); cur.people.push(...tk.ppl); } }
      walk(c, { ...ctx, ...(slot ? { slot } : {}), ...(isScrap ? { scrap: true, scrapId: sid } : {}) });
      if (blockish) flush();
      if (isScrap) para++;
    }
  };
  const _start = start;
  walk(root, {}); flush();
  // 문단·📎 안의 태그는 그 문단·접기 전체에
  const share = (key) => { const m = new Map(); lines.forEach((l) => { const k = key(l); if (k == null) return; const a = m.get(k) || new Set(); l.tags.forEach((t) => a.add(t)); m.set(k, a); }); lines.forEach((l) => { const k = key(l); if (k == null) return; const a = m.get(k); if (a && a.size) l.ltags = [...new Set([...(l.ltags || []), ...[...a].filter((t) => !l.tags.includes(t))])]; }); };
  share((l) => l.scrapId ? "s" + l.scrapId : null);
  share((l) => l.scrapId ? null : "p" + l.para);
  return lines;
}
// 검색식: "가" "나" (둘 다) · -"다" (빼기) · ("가" | "나") (하나라도) · 따옴표 없는 낱말도 됨
function parseQuery(q) {
  const pos = [], neg = [], ors = [];
  const strip = (t) => t.trim().replace(/^"|"$/g, "").trim().toLowerCase();
  (q.match(/-?\([^)]*\)|-?"[^"]+"|-?\S+/g) || []).forEach((tok) => {
    const not = tok.startsWith("-"); const t = not ? tok.slice(1) : tok;
    if (t.startsWith("(")) { const g = t.slice(1, -1).split("|").map(strip).filter(Boolean); if (g.length) (not ? neg.push(...g) : ors.push(g)); return; }
    const w = strip(t); if (!w || w === "|") return;
    (not ? neg : pos).push(w);
  });
  return { pos, neg, ors, empty: !pos.length && !neg.length && !ors.length };
}
function matchQuery(text, pq) {
  const t = text.toLowerCase();
  return pq.pos.every((w) => t.includes(w)) && !pq.neg.some((w) => t.includes(w)) && pq.ors.every((g) => g.some((w) => t.includes(w)));
}

// ── 선 경계 (불판 보기 창에서도 씀) ─────────────────────────
const isElemB = (x) => !!(x && x.nodeType === 1 && (x.classList?.contains("daybreak") || x.classList?.contains("hr-divider")));
const isSecB = (x) => !!(x && x.nodeType === 1 && (x.classList?.contains("daybreak") || (x.classList?.contains("hr-divider") && /^(bold|double)$/.test(x.getAttribute("data-hrstyle") || ""))));

// ── 내보내기용 공통 헬퍼 (앱·다이제스트 공용) ───────────────
const SUPD = ["⁰", "¹", "²", "³", "⁴", "⁵", "⁶", "⁷", "⁸", "⁹"];
const supNum = (n) => String(n).split("").map((d) => SUPD[+d] || d).join("");
const EXPORT_SKIP = ".blk-badge,.blk-fold,.blk-gear,.blk-desctag,.blk-status,.bm-desctail,.paste-mark";
const EXPORT_DROP_ANCHOR = new Set(["ts", "mood", "sig", "check", "period"]); // 칩은 글에서 제거(링크는 라벨 유지)
// DOM 노드 → 칩/마커 없는 깨끗한 글. notes 배열을 주면 하이라이트에 각주 번호를 달고 메모를 모음.
// opts.chips = true 면 칩을 지우지 않고 읽을 수 있는 글자로 남김(복사용): ◷ 시각, ☐/☑, #태그, @사람, 링크 라벨(주소)
function extractText(node, hlMeta, notes, opts) {
  const chips = !!(opts && opts.chips);
  let out = "";
  node.childNodes.forEach((n) => {
    if (n.nodeType === 3) { out += (n.nodeValue || "").replace(/\u200B/g, ""); return; }
    if (n.nodeType !== 1) return;
    if (n.tagName === "TABLE") { const rows = [...n.querySelectorAll("tr")]; out += (out && !out.endsWith("\n") ? "\n" : "") + rows.map((r) => "| " + [...r.children].map((c) => extractText(c, hlMeta, notes, opts).replace(/\n+/g, " ").trim()).join(" | ") + " |").join("\n") + "\n"; return; }
    if (n.matches && n.matches(EXPORT_SKIP)) return;
    const anchor = n.getAttribute && n.getAttribute("data-anchor");
    const label = (n.getAttribute && n.getAttribute("data-label")) || "";
    if (anchor && EXPORT_DROP_ANCHOR.has(anchor)) {
      if (!chips) return;
      if (anchor === "ts") { out += n.getAttribute("data-role") === "close" ? `⌟${label}` : `◷ ${label}`; return; }
      if (anchor === "mood") { out += label; return; }
      if (anchor === "check") { out += ckGlyph(n.getAttribute("data-ck") || "", n.getAttribute("data-done") === "1", n.getAttribute("data-moved"), n.getAttribute("data-dropped") === "1"); return; }
      if (anchor === "period") { out += `⬚ ${(n.getAttribute("data-start") || "")}~${(n.getAttribute("data-end") || "")}`; return; }
      if (anchor === "sig") { out += (n.textContent || "").trim(); return; }
      out += (n.textContent || "").trim(); return;
    }
    if (anchor === "link") { const u = n.getAttribute("data-url") || ""; out += chips && u && u !== label ? `${label} (${u})` : label; return; }
    if (anchor === "wikilink") { out += chips ? `[[${label}]]` : label; return; }
    if (anchor === "dice") { out += "🎲 " + diceText(n); return; }
    if (n.classList && n.classList.contains("scrap")) { const t = extractText(n, hlMeta, notes, opts).replace(/\n+$/, ""); out += (out && !out.endsWith("\n") ? "\n" : "") + `📎 ${n.getAttribute("data-title") || "스크랩"}\n` + t.split("\n").map((x) => "> " + x).join("\n") + "\n"; return; }
    if (n.classList && n.classList.contains("scrap-note")) { const t = extractText(n, hlMeta, notes, opts).trim(); if (t) out += (out && !out.endsWith("\n") ? "\n" : "") + t.split("\n").map((x) => "💬 " + x).join("\n"); return; }
    if (n.classList && n.classList.contains("wave-log")) { out += "〰 " + (n.getAttribute("data-log") || ""); return; }
    if (n.classList && n.classList.contains("amend")) { out += "↻ " + (n.getAttribute("data-txt") || ""); return; }
    if (n.classList && n.classList.contains("sec-wrap")) { out += extractText(n, hlMeta, notes, opts); return; }
    if (chips && (anchor === "tag" || anchor === "person") && (n.textContent || "") === label) { out += (anchor === "tag" ? "#".repeat(Math.min(3, Math.max(1, +n.getAttribute("data-lv") || 1))) : n.getAttribute("data-kind") === "real" ? "@" : "@@") + label; return; }
    const hl = n.getAttribute && n.getAttribute("data-hl");
    if (hl && notes) {
      const inner = extractText(n, hlMeta, notes, opts);
      const id = n.getAttribute("data-id");
      const m = (hlMeta && hlMeta[id]) || {};
      const note = (m.note || "").trim();
      if (note || (m.tags && m.tags.length)) { const k = notes.length + 1; notes.push({ k, note, tags: m.tags || [], text: inner.trim(), hl }); out += inner + supNum(k); }
      else out += inner;
      return;
    }
    if (opts && opts.alts && n.getAttribute && n.getAttribute("data-anchor") === "block") {
      const al = opts.alts(n);
      if (al) {
        const nl = () => { if (out && !out.endsWith("\n")) out += "\n"; };
        nl(); out += `── ${al.activeHead} ──\n` + extractText(n, hlMeta, notes, { ...opts, alts: (x) => (x === n ? null : opts.alts(x)) }).replace(/\n+$/, "") + "\n";
        al.others.forEach((o) => { const h = document.createElement("div"); h.innerHTML = o.html; out += `── ${o.head} ──\n` + extractText(h, hlMeta, notes, opts).replace(/\n+$/, "") + "\n"; });
        return;
      }
    }
    const tag = n.tagName;
    if (tag === "BR") { out += "\n"; return; }
    if (n.classList && n.classList.contains("daybreak")) { out += (out && !out.endsWith("\n") ? "\n" : "") + "── " + (n.getAttribute("data-date") || "") + " ──\n"; return; }
    if (n.classList && n.classList.contains("hr-divider")) { const nm = n.getAttribute("data-name") || ""; out += (out && !out.endsWith("\n") ? "\n" : "") + (nm ? `─── ${nm} ───` : "───") + "\n"; return; }
    if (tag === "DIV" || tag === "P") { out += (out && !out.endsWith("\n") ? "\n" : "") + extractText(n, hlMeta, notes, opts) + "\n"; return; }
    out += extractText(n, hlMeta, notes, opts);
  });
  return out;
}
// 본문/구획 하나를 평문으로. withNotes면 하이라이트 각주를 아래에 붙임.
// 태그가 "무엇에" 붙었는지 (지금 판·지난 판 공통): 📎 안 → 그 접기, 태그뿐인 줄 → 바로 아래 접기/줄, 아니면 그 줄
function tagTarget(chip, root, hlMeta) {
  const sc = chip.closest?.(".scrap");
  const lineOf = (n) => { let top = n; while (top.parentNode && top.parentNode !== root) top = top.parentNode; if (top.nodeType === 1 && /^(DIV|P)$/.test(top.tagName) && !top.classList.contains("scrap")) return [top]; const L = []; let x = top; while (x && !(x.nodeType === 1 && (x.tagName === "BR" || /^(DIV|P|HR|TABLE|UL|OL|BLOCKQUOTE|PRE)$/.test(x.tagName) || x.classList?.contains("scrap") || x.classList?.contains("daybreak") || x.getAttribute?.("data-anchor") === "block"))) { L.unshift(x); x = x.previousSibling; } x = top.nextSibling; while (x && !(x.nodeType === 1 && (x.tagName === "BR" || /^(DIV|P|HR|TABLE|UL|OL|BLOCKQUOTE|PRE)$/.test(x.tagName) || x.classList?.contains("scrap") || x.classList?.contains("daybreak") || x.getAttribute?.("data-anchor") === "block"))) { L.push(x); x = x.nextSibling; } return L; };
  const txt = (nodes) => { const b = document.createElement("div"); nodes.forEach((n) => b.appendChild(n.cloneNode(true))); return { full: cleanExportText(b, hlMeta || {}, false, { chips: true }).trim(), bare: (() => { b.querySelectorAll("[data-anchor]").forEach((c) => c.remove()); return (b.textContent || "").replace(/\s+/g, " ").trim(); })() }; };
  const foldOut = (f) => ({ title: "📎 " + (f.getAttribute("data-title") || "접은 글"), full: "📎 " + (f.getAttribute("data-title") || "접은 글") + "\n" + cleanExportText(f, hlMeta || {}, false, { chips: true }).trim(), when: (f.getAttribute("data-date") || "").slice(0, 16), fold: f });
  if (sc) return foldOut(sc);
  const blk = chip.closest?.('[data-anchor="block"]');
  if (blk && !(blk.getAttribute("data-label") || "").startsWith("🗺")) { const lb = blk.getAttribute("data-label") || "블럭"; const c = blk.cloneNode(true); c.querySelectorAll(".blk-badge,.blk-fold,.blk-gear,.blk-desctag,.blk-status").forEach((b) => b.remove()); return { title: "▤ " + lb, full: "▤ " + lb + "\n" + cleanExportText(c, hlMeta || {}, false, { chips: true }).trim(), when: "", fold: blk }; }
  const line = lineOf(chip); const t = txt(line);
  if (!t.bare) { // 태그만 있는 줄 → 아래 것
    let x = line[line.length - 1]?.nextSibling; while (x && ((x.nodeType === 1 && x.tagName === "BR") || (x.nodeType === 3 && !x.nodeValue.trim()))) x = x.nextSibling;
    if (x && x.nodeType === 1 && x.classList?.contains("scrap")) return foldOut(x);
    if (x && !(x.nodeType === 1 && (x.classList?.contains("daybreak") || x.tagName === "HR"))) { const nl = lineOf(x.nodeType === 3 ? x : x.firstChild || x); const t2 = txt(nl); if (t2.bare) return { title: t2.bare.slice(0, 80), full: t.full + "\n" + t2.full, when: "" }; if (x.nodeType === 1) { const tt = cleanExportText(x, hlMeta || {}, false, { chips: true }).trim(); if (tt) return { title: tt.replace(/\s+/g, " ").slice(0, 80), full: t.full + "\n" + tt, when: "" }; } }
    else if (x && x.nodeType === 1 && x.tagName === "HR") { const nm = x.getAttribute("data-name") || x.getAttribute("data-lbl") || ""; if (nm) return { title: "— " + nm, full: t.full + "\n— " + nm, when: "" }; }
  }
  return { title: t.bare.slice(0, 80) || t.full.slice(0, 80), full: t.full, when: "" };
}
function cleanExportText(node, hlMeta, withNotes, opts) {
  if (!node) return "";
  const notes = withNotes ? [] : null;
  let body = extractText(node, hlMeta, notes, opts).replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
  if (notes && notes.length) {
    body += "\n\n────────── 메모 ──────────";
    notes.forEach((f) => { body += `\n${f.k}. ${f.text ? "「" + f.text + "」 " : ""}${f.note}${f.tags.length ? "  [" + f.tags.map((t) => "#" + t).join(" ") + "]" : ""}`; });
  }
  return body;
}

export default function MemoApp() {
  const ed = useRef(null);
  const fileRef = useRef(null);
  const savedSel = useRef(null);
  const rootRef = useRef(null);
  const [menuOpen, setMenuOpen] = useState(false); // 헤더 메뉴(저장·불러오기 등) 펼침

  const [ready, setReady] = useState(false);
  const [index, setIndex] = useState([]);
  const [people, setPeople] = useState([]);
  const [blockMeta, setBlockMeta] = useState({}); // { blockLabel: {desc,created,edited} }
  const [tagMeta, setTagMeta] = useState({}); // { tagLabel: {desc, created, fields:{}} }
  // 탭(공간): 지금 탭 본문은 에디터(K.html), 나머지 탭 본문은 목록에
  const TABS_K = "memo:tabs:v1";
  const DEF_TABS = { active: "t0", list: [{ id: "t0", name: "나", icon: "📓" }, { id: "t1", name: "일", icon: "🗂" }] };
  const [tabs, setTabs0] = useState(DEF_TABS); const tabsRef = useRef(DEF_TABS);
  const visTab = (v) => !v || v === "all" || v === tabs.active;
  // ##태그 = 2번째 탭 전용, ###태그 = 3번째 탭 전용. 1번 탭에서 보일지는 설정 (기본: 분리)
  const [scopedMain, setScopedMain0] = useState(() => { try { return localStorage.getItem("mmm:scopedMain") === "1"; } catch { return false; } });
  const scopedMainRef = useRef(scopedMain); scopedMainRef.current = scopedMain;
  const setScopedMain = (v) => { setScopedMain0(v); try { localStorage.setItem("mmm:scopedMain", v ? "1" : "0"); } catch {} };
  const lvShown = (lv) => { lv = +lv || 1; if (lv <= 1) return true; const T = tabsRef.current || tabs; const idx = T.list.findIndex((t) => t.id === T.active); if (idx === lv - 1) return true; return idx === 0 && scopedMainRef.current; };
  const [moodMeta, setMoodMeta] = useState({}); // { moodId: {desc, fields:{}} } — 무드 일기
  const [bookmarkMeta, setBookmarkMeta] = useState({}); // { bookmarkId: {desc, fields} }
  const [hlMeta, setHlMeta] = useState({}); // { hlId: {note} } 형광 구간 설명
  const [linkGraph, setLinkGraph] = useState({}); // { blockLabel: [연결된 blockLabel…] } 실 잇기(백링크)
  const [hlEditor, setHlEditor] = useState(null); // {id, note}
  const [digestTab, setDigestTab] = useState("period"); // 갈무리 허브 초기 탭
  const [digestRange, setDigestRange] = useState("7"); // 갈무리 기간별 초기 범위
  const [periodEditor, setPeriodEditor] = useState(null); // {start, end, editId?}
  const [bmMarkers, setBmMarkers] = useState([]); // 북마크 좌측 거터 마커 [{id,label,top}]
  const [bookmarkEditor, setBookmarkEditor] = useState(null);
  const [panel, setPanel] = useState("all");
  const [palette, setPalette_] = useState("pastel");
  const [dark, setDark] = useState(false);
  const [tone, setTone] = useState(() => { try { return localStorage.getItem("mmm:tone") || "base"; } catch { return "base"; } });
  const pickTone = (t) => { if (t === "night") { setDark(true); } else { setDark(false); setTone(t); try { localStorage.setItem("mmm:tone", t); } catch {} } };
  const [split, setSplit] = useState(0.55); // 에디터 비율
  const [splitLocked, setSplitLocked] = useState(false);
  const [lastSaved, setLastSaved] = useState(null);
  const [saving, setSaving] = useState(false);
  const [findOpen, setFindOpen] = useState(false);
  const [findQ, setFindQ] = useState("");
  const [replaceQ, setReplaceQ] = useState("");
  const [showReplace, setShowReplace] = useState(false);
  const [findInfo, setFindInfo] = useState({ cur: 0, total: 0 });

  const [cmd, setCmd] = useState(false);
  const [cmdQ, setCmdQ] = useState("");
  const [toast, setToast] = useState("");
  const [personEditor, setPersonEditor] = useState(null);
  const [blockEditor, setBlockEditor] = useState(null);
  const [collect, setCollect] = useState(null); // {type:'tag'|'person', label}
  const [metaEditor, setMetaEditor] = useState(null); // {type, label, ...} 더보기 팝업
  const [expanded, setExpanded] = useState({}); // 인라인 펼침 상태 { "tag:꽥": true }
  const [templates, setTemplates] = useState([]); // [{id,name,html}] 사용자 템플릿
  const [tplSave, setTplSave] = useState(null); // {html} 저장 네이밍 모달
  const [showGraph, setShowGraph] = useState(false); // 연결 그래프 뷰
  const [showTidy, setShowTidy] = useState(false); // 정돈 센터
  const [capture, setCapture] = useState(""); // 빠른 캡처 인박스 입력
  const [readView, setReadView] = useState(null); // {title, text} 읽기/공유 모드
  const [showAbout, setShowAbout] = useState(false); // 로고 클릭 → 제목·컨셉
  const [snaps, setSnaps] = useState([]); // 자동 스냅샷 [{t,html,metas…}]
  const [saveErr, setSaveErr] = useState(null); // 저장 실패 {key,msg,at}
  const [storeUse, setStoreUse] = useState(null); // 저장 공간 {pct, usage, quota, kind}
  const [showHistory, setShowHistory] = useState(false);
  const [showExport, setShowExport] = useState(false);
  const [exportText, setExportText] = useState("");
  const [exportMode, setExportMode] = useState("token"); // token | fn | sel | block
  const [exportTitle, setExportTitle] = useState(""); // 구획/선택 내보내기 제목
  const exportSelRef = useRef(null); // 선택 구간 html 보관
  const [showCheat, setShowCheat] = useState(false);
  const [activeTsId, setActiveTsId] = useState(null); // 커서 위치 기준 닫을 수 있는 ts
  const [closeMenu, setCloseMenu] = useState(null); // [{id,label}] 여러 ts 닫기 선택
  const [vSwitch, setVSwitch] = useState(null); // {id, label, variants, active, x, y} 안 전환 미니 팝업
  const [reselectBlock, setReselectBlock] = useState(null); // {id, label} 블럭 범위 재지정 모드
  const [reselectHl, setReselectHl] = useState(null); // {id, slot} 형광 범위 고치기
  const [sideOpen, setSideOpen] = useState(false); // 모바일 사이드 서랍
  const [mobileSplit, setMobileSplit] = useState(false); // 모바일 좌우 동시배치 모드
  const [toolsOpen, setToolsOpen] = useState(true); // 상단 서식·도구줄 펼침
  const [dateBoundary, setDateBoundary] = useState(false); // 자정 넘으면 날짜 경계선 자동
  const [insOpen, setInsOpen] = useState(true); // 넣기 줄 펼침
  const [viewOnly, setViewOnly] = useState(false); // 보기 전용 (안 쓰고 읽기만)
  const [copyPlain, setCopyPlain] = useState(false); // 복사: 보이는 그대로 (각주·마크다운 없이)
  const [hlTip, setHlTip] = useState(null); // 형광 눌렀을 때 작은 ✎ 버튼
  const hlTipRef = useRef(null); useEffect(() => { hlTipRef.current = hlTip; if (!hlTip) return; const t = setTimeout(() => setHlTip(null), 7000); return () => clearTimeout(t); }, [hlTip]);
  const [carryMode, setCarryMode] = useState("ask"); // 날짜 바뀌면 못 끝낸 체크: ask | auto | off
  const [carryAsk, setCarryAsk] = useState(null); // {ids, pick}
  // 날마다 당길 종류 (기본: 할 일·동그라미 O, 살 것 X)
  const [carryKinds, setCarryKinds0] = useState(() => { try { return { "": true, buy: false, o: true, ...(JSON.parse(localStorage.getItem("mmm:carryKinds")) || {}) }; } catch { return { "": true, buy: false, o: true }; } });
  const setCarryKind = (k) => setCarryKinds0((m) => { const n = { ...m, [k]: !m[k] }; try { localStorage.setItem("mmm:carryKinds", JSON.stringify(n)); } catch {} return n; });
  const carryKindsRef = useRef(null); carryKindsRef.current = carryKinds;
  const lastCarryRef = useRef("");
  const lastEditRef = useRef(null);
  const [hlNames, setHlNames] = useState({}); // 형광 색별 내 뜻 이름 (범례) {h1:"못 떠올린 표현"}
  const [lineTime, setLineTime] = useState(false); // 선 칠 때 시각 자동 기록
  const [lineEditor, setLineEditor] = useState(null); // 선 편집기
  const [showPan, setShowPan] = useState(false); // 불판 센터
  const [archives, setArchives] = useState([]); // 옛 불판 목록 [{id,start,end,at,chars}]
  const [arcView, setArcView] = useState(null); // 보고 있는 옛 불판
  const [lastBackup, setLastBackup] = useState(""); // 마지막 백업 시각
  const [nagHidden, setNagHidden] = useState(false);
  const [showSearch, setShowSearch] = useState(false); // 검색 결과 목록
  const [printMode, setPrintMode] = useState(false); // 폰 인쇄 모드 (끝내기 버튼)
  const printRestore = useRef(null);
  const pasteMark = useRef(null);
  const [scrapAsk, setScrapAsk] = useState(false);
  const [stamps, setStamps] = useState(["침착하게 살려줘"]);
  const [stampFor, setStampFor] = useState(null); // 날짜선 data-date
  const lastDayRef = useRef(null); // 마지막 활동 날짜 (YYYYMMDD)
  const [tplEdit, setTplEdit] = useState(null); // {id,name,text} 템플릿 수정
  const [showDigest, setShowDigest] = useState(false); // 갈무리 허브
  const [anchorMenu, setAnchorMenu] = useState(null); // {id,type,label,x,y} 롱프레스 메뉴
  const [moodEditor, setMoodEditor] = useState(null); // null | {} (new) | {edit:id, ...initial}
  const [linkEditor, setLinkEditor] = useState(null); // null | {url, label, note, editId?}
  const [showCal, setShowCal] = useState(false);
  const [calMonth, setCalMonth] = useState(() => { const d = new Date(); return { y: d.getFullYear(), m: d.getMonth() }; });

  const flash = (m) => { setToast(m); setTimeout(() => setToast(""), 1700); };

  // ── 로드 ─────────────────────────────────────────────
  useEffect(() => {
    (async () => {
      let html = "";
      try { const d = await window.storage.get(K.html); if (d?.value) html = d.value; } catch {}
      try { const p = await window.storage.get(K.people); if (p?.value) setPeople(JSON.parse(p.value)); } catch {}
      try { const b = await window.storage.get(K.blockmeta); if (b?.value) setBlockMeta(JSON.parse(b.value)); } catch {}
      try { const t = await window.storage.get(K.tagmeta); if (t?.value) setTagMeta(JSON.parse(t.value)); } catch {}
      try { const mm = await window.storage.get(K.moodmeta); if (mm?.value) setMoodMeta(JSON.parse(mm.value)); } catch {}
      try { const bm = await window.storage.get(K.bookmarkmeta); if (bm?.value) setBookmarkMeta(JSON.parse(bm.value)); } catch {}
      try { const hm = await window.storage.get(K.hlmeta); if (hm?.value) setHlMeta(JSON.parse(hm.value)); } catch {}
      try { const lg = await window.storage.get(K.linkgraph); if (lg?.value) setLinkGraph(JSON.parse(lg.value)); } catch {}
      try { const tp = await window.storage.get(K.templates); if (tp?.value) setTemplates(JSON.parse(tp.value)); } catch {} try { const le = await window.storage.get("memo:lastedit"); if (le?.value) { try { const j = JSON.parse(le.value); lastEditRef.current = typeof j === "number" ? j : j; } catch { lastEditRef.current = parseInt(le.value, 10); } } } catch {}
      try { const sn = await window.storage.get(K.snaps); if (sn?.value) setSnaps(JSON.parse(sn.value)); } catch {}
      try { const tr = await window.storage.get("memo:trash"); if (tr?.value) setTrash(JSON.parse(tr.value)); } catch {}
      try { const ar = await window.storage.get(K.archives); if (ar?.value) setArchives(JSON.parse(ar.value)); } catch {}
      try {
        const pr = await window.storage.get(K.prefs);
        if (pr?.value) { const o = JSON.parse(pr.value); if (o.palette) setPalette_(o.palette); if (typeof o.dark === "boolean") setDark(o.dark); if (o.split) setSplit(o.split); if (typeof o.splitLocked === "boolean") setSplitLocked(o.splitLocked); if (typeof o.mobileSplit === "boolean") setMobileSplit(o.mobileSplit); if (typeof o.toolsOpen === "boolean") setToolsOpen(o.toolsOpen); if (typeof o.dateBoundary === "boolean") setDateBoundary(o.dateBoundary); if (o.hlNames && typeof o.hlNames === "object") setHlNames(o.hlNames); if (typeof o.lineTime === "boolean") setLineTime(o.lineTime); if (typeof o.insOpen === "boolean") setInsOpen(o.insOpen); if (typeof o.viewOnly === "boolean") setViewOnly(o.viewOnly); if (typeof o.copyPlain === "boolean") setCopyPlain(o.copyPlain); if (o.carryMode) setCarryMode(o.carryMode); if (o.lastCarry) lastCarryRef.current = o.lastCarry; if (o.lastBackup) setLastBackup(o.lastBackup); if (Array.isArray(o.stamps) && o.stamps.length) setStamps(o.stamps); if (o.lastDay) lastDayRef.current = o.lastDay; }
      } catch {}
      if (ed.current) { ed.current.innerHTML = html || ""; ensureEditableTail(); }
      if (!(html || "").replace(/<[^>]+>|\s|\u200B/g, "")) setEmptyStart(true);
      lastSnapshot.current = ed.current ? ed.current.innerHTML : "";
      setReady(true);
      setTimeout(() => { ensureFoldHandles(); scan(); }, 0);
      setTimeout(() => { try { const lv = localStorage.getItem("mmm:lastVersion"); if (lv !== VERSION) { takeSnapshotRef.current?.(true, `업데이트 전 (v${lv || "?"} → v${VERSION})`); localStorage.setItem("mmm:lastVersion", VERSION); } } catch {} }, 200);
      setTimeout(() => { if (migrateBlockDescsRef.current?.()) { saveHTMLRef.current?.(); scanRef.current?.(); } }, 300);
    })();
    // eslint-disable-next-line
  }, []);

  // ── 저장 창구: 모든 저장은 여기로. 실패하면 경고 상태를 켠다 ─────────
  const put = useCallback(async (k, v) => {
    try {
      await window.storage.set(k, v);
      if (k === K.html) setSaveErr(null);
      return true;
    } catch (e) {
      const msg = (e && (e.name || e.message)) || "저장 실패";
      setSaveErr({ key: k, msg: String(msg), at: Date.now() });
      return false;
    }
  }, []);
  const savePeople = useCallback((p) => { put(K.people, JSON.stringify(p)); }, [put]);
  const saveBlockMeta = useCallback((b) => { put(K.blockmeta, JSON.stringify(b)); }, [put]);
  const saveTagMeta = useCallback((t) => { put(K.tagmeta, JSON.stringify(t)); }, [put]);
  const saveMoodMeta = useCallback((m) => { put(K.moodmeta, JSON.stringify(m)); }, [put]);
  const saveBookmarkMeta = useCallback((m) => { put(K.bookmarkmeta, JSON.stringify(m)); }, [put]);
  const saveHlMeta = useCallback((m) => { put(K.hlmeta, JSON.stringify(m)); }, [put]);
  const saveLinkGraph = useCallback((m) => { put(K.linkgraph, JSON.stringify(m)); }, [put]);
  const saveTemplates = useCallback((m) => { put(K.templates, JSON.stringify(m)); }, [put]);
  // 스냅샷: 공간이 모자라 실패하면 오래된 것부터 줄여 다시 시도 (본문 저장 공간을 먼저 지킴)
  const saveSnaps = useCallback(async (m) => {
    let arr = m;
    for (let i = 0; i < 4; i++) {
      try { await window.storage.set(K.snaps, JSON.stringify(arr)); if (arr.length !== m.length) setSnaps(arr); return; }
      catch { if (arr.length <= 1) { arr = []; } else { arr = arr.slice(0, Math.max(1, Math.floor(arr.length / 2))); } }
    }
    try { await window.storage.set(K.snaps, "[]"); setSnaps([]); } catch {}
  }, []);
  const savePrefs = useCallback((o) => { put(K.prefs, JSON.stringify(o)); }, [put]);
  // 저장 공간 사용량 (1분마다, 저장 실패 직후에도)
  useEffect(() => {
    if (!ready) return;
    let alive = true;
    const tick = async () => {
      try {
        if (window.storage && window.storage.estimate) {
          const e = await window.storage.estimate();
          if (alive && e && e.quota) setStoreUse({ pct: Math.min(100, (e.usage / e.quota) * 100), usage: e.usage, quota: e.quota, kind: window.storage.kind || "" });
        }
      } catch {}
    };
    tick();
    const iv = setInterval(tick, 60000);
    return () => { alive = false; clearInterval(iv); };
  }, [ready, saveErr]);
  const [carryTick, setCarryTick] = useState(0);
  useEffect(() => { if (ready) savePrefs({ palette, dark, split, splitLocked, mobileSplit, toolsOpen, dateBoundary, hlNames, lineTime, lastBackup, stamps, lastDay: lastDayRef.current, carryMode, lastCarry: lastCarryRef.current, insOpen, viewOnly, copyPlain }); }, [palette, dark, split, splitLocked, mobileSplit, toolsOpen, dateBoundary, hlNames, lineTime, lastBackup, stamps, carryMode, carryTick, insOpen, viewOnly, copyPlain, ready, savePrefs]);

  // ── 저장(디바운스) ───────────────────────────────────
  const saveTimer = useRef(null);
  const lastGood = useRef({ html: "", len: 0, tab: "" });
  const doSave = useCallback(async () => {
    let ok = true;
    // 안전장치: 저장 한 번 사이에 글이 크게 줄면 직전 상태를 스냅샷으로 남김
    if (ed.current) { try { const len = (ed.current.textContent || "").length; const g = lastGood.current; const tab = tabsRef.current?.active || ""; if (g.html && g.tab === tab && g.len - len > Math.max(300, g.len * 0.15) && !bigCutOk.current) { takeSnapshotRef.current?.(true, `크게 줄기 직전 (−${(g.len - len).toLocaleString()}자)`, g.html); flash(`글이 ${(g.len - len).toLocaleString()}자 줄었어요 · 직전 상태는 🕑 스냅샷에 있어요`); } bigCutOk.current = false; lastGood.current = { html: ed.current.innerHTML, len, tab }; } catch {} }
    if (ed.current) ok = await put(K.html, ed.current.innerHTML);
    if (ok) setLastSaved(new Date());
    setSaving(false);
  }, [put]);
  const bigCutOk = useRef(false); // 치우기·불러오기처럼 일부러 줄이는 건 경고 안 함
  const saveHTML = useCallback(() => {
    setSaving(true);
    if (saveTimer.current) clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(doSave, 800);
  }, [doSave]);
  const saveNow = useCallback(() => {
    if (saveTimer.current) clearTimeout(saveTimer.current);
    doSave();
    flash("저장됨 ✓");
  }, [doSave]);

  // 앵커에 "딸린 텍스트" 추출: 줄 끝(다음 <br>·구분선)·다음 앵커·블럭 끝까지.
  // 타임스탬프 열기는 짝 닫기가 있으면 그 사이 텍스트를 데려옴.
  // 태그·사람이 "무엇에" 붙었는지: 📎 안이면 그 제목, 같은 줄 글, 태그뿐인 줄이면 바로 아래 (📎 제목·표·다음 줄)
  // 언제 쓴 건지: 📎 날짜 → 가까운 위 선 시각 → 날짜선
  const whenOf = (el) => {
    const sc = el.closest?.(".scrap"); let top = el; while (top.parentNode && top.parentNode !== ed.current) top = top.parentNode;
    let x = top; while (x) { if (x.nodeType === 1) { if (x.classList?.contains("hr-divider") && x.getAttribute("data-time")) return fmtWhen(x.getAttribute("data-time")); if (x.classList?.contains("daybreak")) { const d = (x.getAttribute("data-date") || "").replace(/(\d{4})-?(\d\d)-?(\d\d)/, "$1-$2-$3"); return d ? fmtWhen(d) : ""; } } x = x.previousSibling; }
    return sc?.getAttribute("data-date") ? fmtWhen(sc.getAttribute("data-date")) : "";
  };
  const fmtWhen = (t) => { const m = (t || "").match(/^(\d{4})-(\d\d)-(\d\d)(?:[ T](\d\d:\d\d))?/); if (!m) return ""; const y = m[1] === String(new Date().getFullYear()) ? "" : m[1].slice(2) + "-"; return `${y}${m[2]}-${m[3]}${m[4] ? " " + m[4] : ""}`; };
  // 같이 붙은 태그: 같은 줄 + (📎 안이면) 그 접기 머리 태그
  const coOf = (el) => {
    const self = el.getAttribute("data-label"); const got = [];
    const add = (c) => { const l = c.getAttribute?.("data-label"); if (c.getAttribute?.("data-anchor") === "tag" && l && l !== self && !got.includes(l)) got.push(l); };
    let x = el.previousSibling; while (x && !(x.nodeType === 1 && (x.tagName === "BR" || /^(DIV|P|HR)$/.test(x.tagName)))) { if (x.nodeType === 1) add(x); x = x.previousSibling; }
    x = el.nextSibling; while (x && !(x.nodeType === 1 && (x.tagName === "BR" || /^(DIV|P|HR)$/.test(x.tagName)))) { if (x.nodeType === 1) add(x); x = x.nextSibling; }
    const sc = el.closest?.(".scrap"); if (sc) sc.querySelectorAll(':scope > .scrap-tags [data-anchor="tag"]').forEach(add);
    if (el.parentElement?.classList?.contains("scrap-tags")) [...el.parentElement.children].forEach(add);
    return got.slice(0, 5);
  };
  const aboutOf = (el) => {
    const T = (n) => (n.nodeType === 3 ? n.nodeValue : n.nodeType === 1 && !n.getAttribute?.("data-anchor") && n.tagName !== "BR" ? (n.textContent || "") : "");
    const clip = (t, k = 44) => { t = t.replace(/\s+/g, " ").trim(); return t.length > k ? t.slice(0, k) + "…" : t; };
    const sc = el.closest?.(".scrap"); if (sc) return "📎 " + clip(sc.getAttribute("data-title") || "접은 글");
    const blk = el.closest?.('[data-anchor="block"]');
    let host = el; while (host.parentNode && host.parentNode !== ed.current && !host.parentNode.matches?.('[data-anchor="block"],td,th,.tf-wrap')) host = host.parentNode;
    if (host.parentNode?.classList?.contains("tf-wrap")) {} 
    // 같은 줄
    let a0 = el, txt = ""; let x = el.previousSibling; while (x && !(x.nodeType === 1 && (x.tagName === "BR" || /^(DIV|P|HR)$/.test(x.tagName)))) { txt = T(x) + txt; x = x.previousSibling; }
    x = el.nextSibling; let last = el; while (x && !(x.nodeType === 1 && (x.tagName === "BR" || /^(DIV|P|HR)$/.test(x.tagName)))) { txt += T(x); last = x; x = x.nextSibling; }
    if (txt.replace(/[\s·,]/g, "")) return clip(txt);
    // 태그뿐인 줄 → 아래로
    let y = x; if (y && y.nodeType === 1 && y.tagName === "BR") y = y.nextSibling;
    while (y && y.nodeType === 3 && !y.nodeValue.trim()) y = y.nextSibling;
    if (!y) return blk ? "▤ " + (blk.getAttribute("data-label") || "") : "";
    if (y.nodeType === 1 && y.classList?.contains("scrap")) return "📎 " + clip(y.getAttribute("data-title") || "접은 글");
    if (y.nodeType === 1 && y.tagName === "TABLE") return "▦ 표 · " + clip(y.rows?.[0]?.textContent || "", 30);
    if (y.nodeType === 1 && y.getAttribute?.("data-anchor") === "block") return "▤ " + (y.getAttribute("data-label") || "");
    if (y.nodeType === 1 && (y.classList?.contains("hr-divider") || y.classList?.contains("daybreak"))) return "";
    let t2 = ""; while (y && !(y.nodeType === 1 && (y.tagName === "BR" || /^(DIV|P|HR|TABLE)$/.test(y.tagName) || y.classList?.contains("scrap")))) { t2 += y.nodeType === 3 ? y.nodeValue : (y.textContent || ""); y = y.nextSibling; }
    return t2.trim() ? "↓ " + clip(t2) : "";
  };
  const associatedText = (el) => {
    if (!ed.current) return "";
    const type = el.getAttribute("data-anchor");
    // ts 열기 + 짝 닫기 → 사이 텍스트
    if (type === "ts" && el.getAttribute("data-role") === "open") {
      const close = ed.current.querySelector(`[data-anchor="ts"][data-role="close"][data-openid="${el.getAttribute("data-id")}"]`);
      if (close) {
        try { const r = document.createRange(); r.setStartAfter(el); r.setEndBefore(close); const t = r.toString().replace(/\s+/g, " ").trim(); if (t) return t.slice(0, 200); } catch {}
      }
    }
    // 그 외: 뒤쪽으로 줄 끝/다음 앵커/블럭 끝까지 텍스트 수집
    let scope = el.closest('[data-anchor="block"]');
    if (!scope || scope === el) scope = el.parentElement?.closest('[data-anchor="block"]') || ed.current;
    let out = "";
    // 줄 경계: 가장 가까운 블럭 수준 요소(DIV/P 등)가 다르면 다른 줄
    const BLOCKISH = /^(DIV|P|LI|UL|OL|H[1-6]|BLOCKQUOTE|PRE|TABLE|TR)$/;
    const lineHost = (n) => { let x = n.nodeType === 1 ? n : n.parentElement; while (x && x !== scope) { if (BLOCKISH.test(x.tagName) && x.getAttribute("data-anchor") !== "block" && !x.classList.contains("sec-wrap")) return x; x = x.parentElement; } return scope; };
    const myLine = lineHost(el);
    const walker = document.createTreeWalker(scope, NodeFilter.SHOW_ALL);
    walker.currentNode = el;
    const skips = []; // 인접 태그 묶음(건너뛸 앵커들)
    let node;
    while ((node = walker.nextNode())) {
      if (el.contains(node)) continue; // 앵커 자신의 내용은 건너뜀
      if (skips.some((a) => a.contains(node))) continue; // 건너뛴 인접 앵커의 내용
      if (node.nodeType === 1) {
        if (node.tagName === "BR") break;
        if (node.classList?.contains("hr-divider") || node.classList?.contains("daybreak")) break;
        // 표시 전용 요소(설명 꼬리·배지)는 통째로 건너뜀
        if (node.classList?.contains("bm-desctail") || node.classList?.contains("blk-desctag") || node.classList?.contains("blk-badge") || node.classList?.contains("blk-vchip")) { skips.push(node); continue; }
        const atype = node.getAttribute && node.getAttribute("data-anchor");
        if (atype) {
          const isRange = atype === "tag" || atype === "person" || atype === "bookmark";
          // 아직 본문 없이 인접한 태그/사람/북마크 → 묶음으로 보고 건너뛰어 컨텐츠 공유
          if (isRange && !out.trim()) { skips.push(node); continue; }
          break; // 이미 컨텐츠 수집됨 → 다음 앵커부터는 그쪽 몫
        }
        continue;
      }
      if (node.nodeType === 3) { if (lineHost(node) !== myLine) break; out += node.nodeValue; }
      if (out.length > 220) break;
    }
    // 앞쪽에 못 붙었으면: 태그/사람/북마크가 문장 뒤에 붙은 경우 → 앞 문단을 거꾸로 수집
    if (!out.trim() && (type === "tag" || type === "person" || type === "bookmark")) {
      const bw = document.createTreeWalker(scope, NodeFilter.SHOW_ALL);
      bw.currentNode = el;
      let back = "", bnode;
      while ((bnode = bw.previousNode())) {
        if (el.contains(bnode)) continue;
        if (bnode.nodeType === 1) {
          if (bnode.tagName === "BR") break;
          if (bnode.classList?.contains("hr-divider") || bnode.classList?.contains("daybreak")) break;
          const atype = bnode.getAttribute && bnode.getAttribute("data-anchor");
          if (atype) break; // 앞의 다른 앵커를 만나면 멈춤 (그쪽 몫)
          continue;
        }
        if (bnode.nodeType === 3) {
          if (lineHost(bnode) !== myLine) break; // 앞 줄로 넘어감
          const host = bnode.parentElement && bnode.parentElement.closest("[data-anchor]");
          if (host && host !== scope && !host.contains(el)) break; // 앞쪽 다른 앵커의 글자(이름 등)는 그쪽 몫
          back = bnode.nodeValue + back;
        }
        if (back.length > 220) break;
      }
      const bt = back.replace(/\s+/g, " ").trim();
      if (bt) return bt.slice(-200);
    }
    return out.replace(/\s+/g, " ").trim().slice(0, 200);
  };

  // ── 인덱스 스캔 ──────────────────────────────────────
  const scan = useCallback(() => {
    if (!ed.current) return;
    refreshLines(); refreshDice();
    const els = ed.current.querySelectorAll("[data-anchor]");
    const list = [];
    const orderCount = {}; // label별 순번
    els.forEach((el) => {
      const type = el.getAttribute("data-anchor");
      if (type === "tag" && !lvShown(el.getAttribute("data-lv"))) return;
      let label = el.getAttribute("data-label") || el.textContent;
      if (type === "sig") label = SIG[el.getAttribute("data-sig")]?.name || label;
      // 소속 블럭 찾기
      let blk = el.closest('[data-anchor="block"]');
      if (blk === el) blk = blk.parentElement?.closest('[data-anchor="block"]');
      const blockLabel = blk && blk !== el ? blk.getAttribute("data-label") : "";
      // 순번
      const okey = type + ":" + label;
      orderCount[okey] = (orderCount[okey] || 0) + 1;
      // 딸린 텍스트 (줄 끝까지 or 닫기까지)
      const note = associatedText(el);
      // 블럭 제목 = 첫 줄 텍스트 (배지·핸들 제외)
      let title = "";
      if (type === "block") {
        const clone = el.cloneNode(true);
        clone.querySelectorAll(".blk-badge,.blk-fold,.blk-gear,.blk-desctag,.blk-status").forEach((b) => b.remove());
        clone.querySelectorAll(":scope > .blk-desc").forEach((d) => { const nb = d.nextSibling; if (nb && nb.nodeType === 1 && nb.tagName === "BR") nb.remove(); d.remove(); });
        const firstLine = clone.innerHTML.split(/<br\s*\/?>/i)[0];
        const tmp = document.createElement("div"); tmp.innerHTML = firstLine;
        title = (extractText(tmp, null, null) || "").replace(/\s+/g, " ").trim().slice(0, 60);
        // 이름 없는 블럭: 본문 전체 대신 첫 줄을 이름으로 (화면용 기호 제외)
        if (!el.getAttribute("data-label")) label = title.slice(0, 30) || "(이름 없음)";
      }
      // 주변 문맥 (칩이면 앞뒤 텍스트)
      let context = "";
      if (el.classList.contains("chip")) {
        const prev = (el.previousSibling?.textContent || "").slice(-24);
        const next = (el.nextSibling?.textContent || "").slice(0, 24);
        context = (prev + " ⟨" + (el.getAttribute("data-label") || "") + "⟩ " + next).replace(/\s+/g, " ").trim();
      } else if (type === "tag" || type === "person") {
        context = aboutOf(el);
      } else {
        context = (el.textContent || "").replace(/\s+/g, " ").trim().slice(0, 46);
      }
      list.push({
        id: el.getAttribute("data-id"),
        type, label, title,
        snippet: (extractText(el, null, null) || "").replace(/\s+/g, " ").trim().slice(0, 46),
        context, note, when: (type === "tag" || type === "person") ? whenOf(el) : "", co: (type === "tag" || type === "person") ? coOf(el) : [],
        order: orderCount[okey],
        blockLabel,
        kind: el.getAttribute("data-kind") || "",
        role: el.getAttribute("data-role") || "",
        day: el.getAttribute("data-day") || "",
        scale: el.getAttribute("data-scale") || "",
        ts: el.getAttribute("data-ts") || "",
        url: el.getAttribute("data-url") || "",
        created: el.getAttribute("data-created") || "",
        checked: el.getAttribute("data-checked") || "",
        done: el.getAttribute("data-done") === "1",
        moved: el.getAttribute("data-moved") || "",
        ck: el.getAttribute("data-ck") || "",
        dropped: el.getAttribute("data-dropped") === "1",
        why: el.getAttribute("data-why") || "",
        dnote: el.getAttribute("data-dnote") || "",
        desc: type === "block" ? (el.querySelector(":scope > .blk-desc")?.textContent || "").replace(/\s+/g, " ").trim() : "",
        due: el.getAttribute("data-due") || "",
        start: el.getAttribute("data-start") || "",
        end: el.getAttribute("data-end") || "",
        sig: el.getAttribute("data-sig") || "",
      });
    });
    // 선에 건 태그(*** #태그) → 아래 요소 전체가 그 태그
    ed.current.querySelectorAll("hr.hr-divider[data-tags]").forEach((hr) => {
      const holder = document.createElement("div");
      let x = hr.nextSibling;
      while (x && !isElemBoundary(x)) { holder.appendChild(x.cloneNode(true)); x = x.nextSibling; }
      const note = (extractText(holder, null, null) || "").replace(/\s+/g, " ").trim().slice(0, 200);
      (hr.getAttribute("data-tags") || "").split(" ").filter(Boolean).forEach((t) => {
        const okey = "tag:" + t; orderCount[okey] = (orderCount[okey] || 0) + 1;
        list.push({ id: hr.getAttribute("data-id"), type: "tag", label: t, title: "", snippet: "", context: "선 " + (hr.getAttribute("data-name") || ""), note, order: orderCount[okey], blockLabel: "", kind: "", role: "", day: "", scale: "", ts: "", url: "", created: "", checked: "", done: false, start: "", end: "", sig: "", lineTag: true });
      });
    });
    setIndex(list);
  }, []);

  // 아토믹 태그·사람(내용===라벨) 라벨은 ce=false 강제 (붙여넣기·복원분 포함)
  const normalizeAnchors = () => {
    if (!ed.current) return;
    ed.current.querySelectorAll('[data-anchor="tag"],[data-anchor="person"]').forEach((s) => {
      const atomic = (s.textContent || "") === (s.getAttribute("data-label") || "");
      if (atomic) { if (s.getAttribute("contenteditable") !== "false") s.setAttribute("contenteditable", "false"); }
      else if (s.getAttribute("contenteditable") === "false") s.removeAttribute("contenteditable");
    });
    // 칩이 붙어 있으면 사이에 보이지 않는 칸(ZWSP)을 넣어 커서가 들어갈 수 있게
    ed.current.querySelectorAll('span[contenteditable="false"]').forEach((c) => {
      const nx = c.nextSibling;
      if (nx && nx.nodeType === 1 && nx.tagName === "SPAN" && nx.getAttribute("contenteditable") === "false") c.after(document.createTextNode("\u200B"));
    });
    ensureEditableTail();
    fixBlockHl();
  };
  // 예전에 문단(div)째 칠해져 색이 안 보이던 형광을 문단별로 다시 칠함
  const fixBlockHl = () => {
    const root = ed.current; if (!root) return;
    root.querySelectorAll("span[data-hl], span[data-fc]").forEach((sp) => {
      if (!sp.isConnected || !sp.querySelector("div,p,li,blockquote")) return;
      const attrs = ["data-hl", "data-fc", "data-id", "data-hlnote"].map((k) => [k, sp.getAttribute(k)]).filter(([, v]) => v != null);
      const first = sp.firstChild, last = sp.lastChild; if (!first) { sp.remove(); return; }
      unwrap(sp);
      const r = document.createRange(); r.setStartBefore(first); r.setEndAfter(last);
      const sel = window.getSelection(); const keep = sel && sel.rangeCount ? sel.getRangeAt(0).cloneRange() : null;
      wrapEachText(r, (x) => attrs.forEach(([k, v]) => x.setAttribute(k, v)));
      if (keep) { try { sel.removeAllRanges(); sel.addRange(keep); } catch {} }
    });
  };
  // 커서 바로 앞이 칩이면 그 칩 하나만 지우기 (사이의 ZWSP 포함)
  const isAtomChip = (x) => !!(x && x.nodeType === 1 && x.tagName === "SPAN" && x.getAttribute("contenteditable") === "false" && (x.hasAttribute("data-anchor") || x.classList.contains("kimchil")));
  const deleteChipBefore = () => {
    const sel = window.getSelection(); if (!sel || !sel.rangeCount || !sel.isCollapsed || !ed.current?.contains(sel.anchorNode)) return false;
    let node = sel.anchorNode, off = sel.anchorOffset; const zw = [];
    let prev = null;
    if (node.nodeType === 3) {
      const before = node.nodeValue.slice(0, off);
      if (before.replace(/\u200B/g, "") !== "") return false;
      if (before) zw.push([node, off]);
      prev = node.previousSibling;
    } else prev = node.childNodes[off - 1] || null;
    while (prev && prev.nodeType === 3 && !prev.nodeValue.replace(/\u200B/g, "")) { zw.push([prev, prev.nodeValue.length]); prev = prev.previousSibling; }
    if (!isAtomChip(prev)) return false;
    const after = prev.nextSibling;
    prev.remove();
    zw.forEach(([t, o]) => { if (t.parentNode) { if (t === node) { t.nodeValue = t.nodeValue.slice(o); } else t.remove(); } });
    const r = document.createRange();
    if (node.nodeType === 3 && node.parentNode) r.setStart(node, 0);
    else if (after && after.parentNode) r.setStartBefore(after);
    else r.selectNodeContents(ed.current), r.collapse(false);
    r.collapse(true); sel.removeAllRanges(); sel.addRange(r); savedSel.current = r.cloneRange();
    onInput();
    return true;
  };
  useEffect(() => { recomputeBmMarkers(); const h = () => recomputeBmMarkers(); window.addEventListener("resize", h); const vv = window.visualViewport; vv?.addEventListener("resize", h); return () => { window.removeEventListener("resize", h); vv?.removeEventListener("resize", h); }; }, [ready, index]); // eslint-disable-line
  // 북마크 좌측 거터 마커 위치 재계산 (스크롤·편집 때)
  const recomputeBmMarkers = () => {
    if (!ed.current) { setBmMarkers([]); return; }
    const edRect = ed.current.getBoundingClientRect();
    const edOff = ed.current.offsetTop;
    const ms = [...ed.current.querySelectorAll('[data-anchor="bookmark"]')].map((el) => {
      const r = el.getBoundingClientRect();
      const vis = r.bottom > edRect.top + 2 && r.top < edRect.bottom - 2;
      return { id: el.getAttribute("data-id"), label: el.getAttribute("data-label") || "", top: (r.top - edRect.top) + edOff, vis };
    });
    setBmMarkers(ms);
  };
  const bmRaf = useRef(0);
  const onEditorScroll = () => { if (hlTipRef.current) setHlTip((t) => (t ? { ...t } : t)); if (bmRaf.current) return; bmRaf.current = requestAnimationFrame(() => { bmRaf.current = 0; recomputeBmMarkers(); }); };
  // 거터 북마크 점: 탭=이동, 길게=편집
  const bmHold = useRef(null);
  const bmPress = (id) => ({
    onPointerDown: (e) => { e.preventDefault(); const t = setTimeout(() => { bmHold.current = "done"; if (navigator.vibrate) try { navigator.vibrate(15); } catch {} openBookmarkEdit(id); }, 450); bmHold.current = t; },
    onPointerUp: () => { const t = bmHold.current; if (t && t !== "done") { clearTimeout(t); jump(id); } bmHold.current = null; },
    onPointerLeave: () => { const t = bmHold.current; if (t && t !== "done") clearTimeout(t); bmHold.current = null; },
    onPointerCancel: () => { const t = bmHold.current; if (t && t !== "done") clearTimeout(t); bmHold.current = null; },
  });
  // 자정 경계: 새 날의 첫 입력에 날짜 경계선(두 줄)을 문서 끝에 한 번만 — 켜졌을 때만, 쓴 게 있을 때만
  const dateBoundaryRef = useRef(false);
  const checkCarryRef = useRef(null);
  const [otherTab, setOtherTab] = useState(false);
  const [resBack, setResBack] = useState(null);
  const [showCards, setShowCards] = useState(false);
  const [showSync, setShowSync] = useState(false);
  const [sync, setSync] = useState({ status: "off" }); // off|idle|busy|ok|error|offline|locked
  const syncCfg = useRef(null); // {email, sess:{at,rt,exp,uid}, pass, device, ver, hash, on}
  const syncBusy = useRef(false);
  const [syncNote, setSyncNote] = useState(null);
  const [trash, setTrash] = useState([]); // 사라진 블럭 [{id,label,html,at}]
  const [trashToast, setTrashToast] = useState(null);
  const [showTrash, setShowTrash] = useState(false);
  const [showLegend, setShowLegend] = useState(false); // >>앵커로 점프한 뒤 돌아가기
  const [emptyStart, setEmptyStart] = useState(false);
  useEffect(() => {
    let bc; try { bc = new BroadcastChannel("mmm-tabs"); } catch { return; }
    const me = Math.random().toString(36).slice(2);
    bc.onmessage = (e) => { const d = e.data || {}; if (d.from === me) return; if (d.t === "hello") { bc.postMessage({ t: "here", from: me }); setOtherTab(true); } if (d.t === "here") setOtherTab(true); if (d.t === "bye") setOtherTab(false); };
    bc.postMessage({ t: "hello", from: me });
    const bye = () => { try { bc.postMessage({ t: "bye", from: me }); } catch {} };
    window.addEventListener("pagehide", bye);
    return () => { bye(); window.removeEventListener("pagehide", bye); bc.close(); };
  }, []);
  const migrateBlockDescsRef = useRef(null); const saveHTMLRef = useRef(null); const scanRef = useRef(null); const trackBlocksRef = useRef(null); const syncSoonRef = useRef(null); const takeSnapshotRef = useRef(null);
  const maybeDaybreakRef = useRef(null);
  useEffect(() => { dateBoundaryRef.current = dateBoundary; }, [dateBoundary]);
  const maybeDaybreak = () => {
    const today = dayKey();
    const last = lastDayRef.current;
    lastDayRef.current = today;
    if (last && last !== today) { put(K.prefs, JSON.stringify({ palette, dark, split, splitLocked, mobileSplit, toolsOpen, dateBoundary, hlNames, lineTime, lastBackup, stamps, lastDay: today, carryMode, lastCarry: lastCarryRef.current })); }
    if (last && last !== today && last.slice(0, 4) !== today.slice(0, 4)) { try { if (localStorage.getItem("mmm:yearEgg") !== today.slice(0, 4)) setYearEgg(today.slice(0, 4)); } catch {} }
    if (!dateBoundaryRef.current || !ed.current) return;
    if (!last || last === today) return;
    if (ed.current.querySelector(`.daybreak[data-date="${today}"]`)) return;
    const div = document.createElement("div");
    div.className = "daybreak"; div.setAttribute("contenteditable", "false"); div.setAttribute("data-date", today);
    div.textContent = `${today.slice(0, 4)}-${today.slice(4, 6)}-${today.slice(6, 8)}`;
    // 커서가 맨 끝에 있었으면 선 아래로 데려감
    const sel = window.getSelection(); let atEnd = false;
    if (sel && sel.rangeCount && ed.current.contains(sel.anchorNode)) { const r = document.createRange(); r.selectNodeContents(ed.current); r.setStart(sel.anchorNode, sel.anchorOffset); atEnd = !r.toString().replace(/[\s\u200B]/g, ""); }
    // 끝에 쌓인 빈 줄은 걷고 선을 바로 붙임
    { const root = ed.current; const blank = (x) => x && ((x.nodeType === 3 && !x.nodeValue.replace(/[\s\u200B]/g, "")) || (x.nodeType === 1 && x.tagName === "BR") || (x.nodeType === 1 && /^(DIV|P)$/.test(x.tagName) && !x.className && !(x.textContent || "").replace(/[\s\u200B]/g, "") && !x.querySelector("[data-anchor],img,hr,table,.scrap"))); while (root.lastChild && blank(root.lastChild)) root.lastChild.remove(); }
    ed.current.appendChild(div);
    const br = document.createElement("br"); ed.current.appendChild(br);
    if (atEnd) { const r = document.createRange(); r.setStartBefore(br); r.collapse(true); sel.removeAllRanges(); sel.addRange(r); savedSel.current = r.cloneRange(); }
  };
  // 편집 불가 줄(날짜선·구분선 등)이 맨 끝이거나 서로 붙어 있으면 커서 들어갈 빈 줄을 확보
  const ensureEditableTail = () => {
    const root = ed.current; if (!root) return;
    // 커서가 못 들어가는 덩어리: 편집 불가 줄, 접기 상자, 구간 접기, 블럭
    const blockish = (x) => x && x.nodeType === 1 && ((x.getAttribute("contenteditable") === "false" && (x.tagName === "HR" || x.tagName === "DIV" || x.classList?.contains("daybreak"))) || x.classList?.contains("scrap") || (x.classList?.contains("sec-wrap") && !x.classList?.contains("tf-wrap")) || x.tagName === "TABLE" || x.getAttribute("data-anchor") === "block");
    const isBR = (x) => x && x.nodeType === 1 && x.tagName === "BR";
    const blankText = (x) => x && x.nodeType === 3 && !x.nodeValue.replace(/[\s\u200B]/g, "");
    let last = root.lastChild; while (blankText(last) && last.previousSibling) last = last.previousSibling;
    if (blockish(last) && !isBR(last.nextSibling)) last.after(document.createElement("br"));
    if (blockish(last) && isBR(last.nextSibling) && !last.nextSibling.nextSibling) last.nextSibling.after(document.createTextNode("\u200B"));
    // 덩어리끼리 바로 붙어 있으면 사이에 빈 줄 (접기 상자 → 접기 상자)
    // 단, 접기 → 접기는 붙여 둠 (필요하면 접기 오른쪽 끝 ↵로 줄 열기)
    [...root.children].forEach((c) => { const nx = c.nextElementSibling; if ((c.classList?.contains("scrap") || c.getAttribute("data-anchor") === "block") && blockish(nx) && c.nextSibling === nx && !(c.classList?.contains("scrap") && nx.classList?.contains("scrap"))) c.after(document.createElement("br")); });
  };
  // 비상 탈출: 문서 맨 끝, 어떤 덩어리(접기·구간 접기·블럭·표·필터) 밖의 빈 줄에 커서
  const goEnd = () => {
    const root = ed.current; if (!root) return;
    if (viewMode !== "flow") setViewMode("flow");
    const blank = (x) => x && ((x.nodeType === 3 && !x.nodeValue.replace(/[\s\u200B]/g, "")) || (x.nodeType === 1 && x.tagName === "BR"));
    let last = root.lastChild; while (last && blank(last) && last.previousSibling && blank(last.previousSibling)) last = last.previousSibling;
    // 맨 끝이 빈 줄(BR + 빈 글자)이 아니면 새로 하나
    let tail = root.lastChild;
    const endsClean = tail && tail.nodeType === 3 && tail.previousSibling?.nodeType === 1 && tail.previousSibling.tagName === "BR" && !tail.nodeValue.replace(/[\s\u200B]/g, "");
    if (!endsClean) { const lc = root.lastChild; const needBr = !(lc && lc.nodeType === 1 && lc.tagName === "BR"); if (needBr) root.appendChild(document.createElement("br")); tail = document.createTextNode("\u200B"); root.appendChild(tail); }
    root.focus({ preventScroll: true }); const r = document.createRange(); r.setStart(tail, tail.nodeValue.length); r.collapse(true); const sl = window.getSelection(); sl.removeAllRanges(); sl.addRange(r); savedSel.current = r.cloneRange();
    root.scrollTop = root.scrollHeight; setTimeout(() => { root.scrollTop = root.scrollHeight; }, 60);
    flash("맨 끝 빈 줄로 왔어요");
  };
  // 마지막으로 쓴 곳 기억 (새로고침해도 남게)
  const lastEditTimer = useRef(null);
  const noteLastEdit = () => {
    clearTimeout(lastEditTimer.current);
    lastEditTimer.current = setTimeout(() => { const o = caretTextOffset(); if (o >= 0) { const txt = ed.current?.textContent || ""; const ctx = txt.slice(Math.max(0, o - 24), o); lastEditRef.current = { o, ctx }; try { put("memo:lastedit", JSON.stringify({ o, ctx })); } catch {} } }, 400);
  };
  const jumpLastEdit = (quiet) => {
    const le = lastEditRef.current; let o = typeof le === "number" ? le : le?.o; if (o == null || o < 0) { if (quiet !== true) flash("아직 쓴 곳이 없어요"); return; }
    if (le && typeof le === "object" && le.ctx && le.ctx.length >= 4) { const txt = ed.current?.textContent || ""; let best = -1, bd = Infinity, i = txt.indexOf(le.ctx); while (i >= 0) { const d = Math.abs(i + le.ctx.length - o); if (d < bd) { bd = d; best = i; } i = txt.indexOf(le.ctx, i + 1); } if (best >= 0) o = best + le.ctx.length; }
    const r = placeCaretAtOffset(o, { reveal: true, force: true });
    const host = r && (r.startContainer.nodeType === 3 ? r.startContainer.parentElement : r.startContainer);
    if (host && host !== ed.current) { host.classList.add("flash"); setTimeout(() => host.classList.remove("flash"), 1200); }
  };
  const [ac, setAc] = useState(null); const acRef = useRef(null); acRef.current = ac;
  const updateAc = () => {
    const sl = window.getSelection(); if (!sl?.rangeCount || !sl.isCollapsed) { if (acRef.current) setAc(null); return; }
    const n = sl.anchorNode; if (!n || n.nodeType !== 3 || !ed.current?.contains(n) || n.parentElement?.closest?.("[data-anchor],td,th")) { if (acRef.current) setAc(null); return; }
    const before = (n.nodeValue || "").slice(0, sl.anchorOffset); const m = before.match(/(^|[\s(\u00a0])(###|##|#|@@|@)([^\s#@]{0,30})$/);
    if (!m) { if (acRef.current) setAc(null); return; }
    const k = m[2], q = m[3].toLowerCase(); let items;
    if (k[0] === "#") items = ALL_TAGS.filter((t) => t.toLowerCase().includes(q)).sort((a, b) => (b.toLowerCase().startsWith(q) ? 1 : 0) - (a.toLowerCase().startsWith(q) ? 1 : 0)).slice(0, 7).map((t) => ({ label: t }));
    else items = [...(people || []), ...[...(ed.current?.querySelectorAll('[data-anchor="person"]') || [])].map((c) => ({ name: c.getAttribute("data-label"), kind: c.getAttribute("data-kind") }))].filter((p, i, A) => p.name && A.findIndex((y) => y.name === p.name) === i).filter((p) => visTab(p.vis) && !(people || []).some((y) => y.name === p.name && !visTab(y.vis)) && (k === "@@" ? p.kind !== "real" : true) && (p.name || "").toLowerCase().includes(q)).sort((a, b) => ((b.name || "").toLowerCase().startsWith(q) ? 1 : 0) - ((a.name || "").toLowerCase().startsWith(q) ? 1 : 0)).slice(0, 7).map((p) => ({ label: p.name, p }));
    if (!items.length) { if (acRef.current) setAc(null); return; }
    const rr = sl.getRangeAt(0).cloneRange(); let rect = rr.getBoundingClientRect(); if (!rect || (!rect.width && !rect.height && !rect.left)) rect = n.parentElement.getBoundingClientRect();
    setAc({ k, q: m[3], items, x: Math.min(rect.left, window.innerWidth - 220), y: rect.bottom + 4, idx: 0, node: n, off: sl.anchorOffset });
  };
  const pickAc = (it) => {
    const a = acRef.current; setAc(null); if (!a || !a.node?.isConnected) return;
    const r = document.createRange(); const st = Math.max(0, a.off - a.k.length - a.q.length); r.setStart(a.node, st); r.setEnd(a.node, a.off); r.deleteContents(); r.collapse(true);
    const sl = window.getSelection(); sl.removeAllRanges(); sl.addRange(r); savedSel.current = r.cloneRange();
    if (a.k[0] === "#") { const chip = makeTagChip(it.label, a.k.length); r.insertNode(chip); const sp = document.createTextNode("\u00a0"); chip.after(sp); const r2 = document.createRange(); r2.setStart(sp, 1); r2.collapse(true); sl.removeAllRanges(); sl.addRange(r2); savedSel.current = r2.cloneRange(); onInput(); scan(); }
    else actPerson({ ...it.p, id: it.p.id || "", kind: it.p.kind || "real" });
  };
  const onInput = () => { setTimeout(() => updateAc(), 0); syncSoonRef.current?.(); if (hlTipRef.current && Date.now() - (hlTipRef.current.at || 0) > 400) setHlTip(null); trackBlocksRef.current?.(); noteLastEdit(); waveTouchRef.current?.(); maybeDaybreak(); if (lastCarryRef.current !== dayKey().replace(/(\d{4})(\d{2})(\d{2})/, "$1-$2-$3")) setTimeout(() => checkCarryRef.current?.(), 0); checkInline(); normalizeAnchors(); snapshot();
    // 긴 문서: 무거운 재계산(칩 목록·접기 손잡이·저장·북마크)은 타자 멈춘 뒤 한 번에
    const big = (ed.current?.textContent?.length || 0) > 15000;
    if (big) { clearTimeout(heavyT.current); heavyT.current = setTimeout(() => { ensureFoldHandles(); scan(); saveHTML(); recomputeBmMarkers(); }, 350); } else { ensureFoldHandles(); scan(); saveHTML(); recomputeBmMarkers(); } };
  const heavyT = useRef(0);
  // 빠른 캡처: 문서 맨 위에 한 줄 쏟기 (나중에 분류)
  const [sideTagQ, setSideTagQ] = useState(""); const [sideTagAll, setSideTagAll] = useState(false);
  const [digestTags, setDigestTags] = useState(null); const [digestKey, setDigestKey] = useState(0);
  const openTagExport = (tags) => { setDigestTags(tags); setDigestKey((k) => k + 1); setDigestTab("tagx"); setShowDigest(true); };
  const [viewMode, setViewMode0] = useState(() => { try { return localStorage.getItem("mmm:viewMode") || "flow"; } catch { return "flow"; } });
  const setViewMode = (v) => { setViewMode0(v); try { localStorage.setItem("mmm:viewMode", v); } catch {} };
  const viewModeRef = useRef(viewMode); viewModeRef.current = viewMode;
  useEffect(() => { const f = (e) => flash(e.detail); window.addEventListener("mmm-flash", f); return () => window.removeEventListener("mmm-flash", f); }, []); // eslint-disable-line
  const [threadPick, setThreadPick] = useState(null); const [yearEgg, setYearEgg] = useState(null);
  const confirmThread = (picked) => { const tp = threadPick; setThreadPick(null); if (!tp) return; const tw = joinThread(tp.tw, picked); if (tp.at) { const s1 = window.getSelection(); s1.removeAllRanges(); s1.addRange(tp.at); savedSel.current = tp.at; } const box = buildTweetScrap(tw); insertNodeAtCaret(box, false); const br = document.createElement("br"); box.after(br); onInput(); flash(picked.length > 1 ? `타래 ${picked.length}개를 스크랩 하나로` : "글 하나만 스크랩으로"); openIntake(box); };
  const [capTab, setCapTab] = useState(""); const [, setTick] = useState(0); const [snsOpen, setSnsOpen] = useState(false);
  const [capOn, setCapOn0] = useState(() => { try { return localStorage.getItem("mmm:capOn") === "1"; } catch { return false; } });
  const setCapOn = (v) => { setCapOn0(v); try { localStorage.setItem("mmm:capOn", v ? "1" : "0"); } catch {} };
  const [foldWrap, setFoldWrap0] = useState(() => { try { return localStorage.getItem("mmm:foldWrap") !== "0"; } catch { return true; } });
  const setFoldWrap = (v) => { setFoldWrap0(v); try { localStorage.setItem("mmm:foldWrap", v ? "1" : "0"); } catch {} };
  const commitCapture = () => {
    const t = capture.trim(); if (!t || !ed.current) return;
    if (capTab && capTab !== tabsRef.current.active) { const T = tabsRef.current; const tg = T.list.find((x) => x.id === capTab); if (tg) { const d = document.createElement("div"); d.textContent = t; setTabs({ ...T, list: T.list.map((x) => (x.id === capTab ? { ...x, html: d.outerHTML + (x.html || "") } : x)) }); setCapture(""); setCapTab(""); syncSoonRef.current?.(); flash(`${tg.icon} ${tg.name} 탭 맨 위로 캡처됨`); return; } }
    const div = document.createElement("div"); div.textContent = t;
    ed.current.insertBefore(div, ed.current.firstChild);
    setCapture(""); onInput(); flash("캡처됨 ↑");
  };
  // 읽기 모드용: html → 칩·마커 없는 깨끗한 글
  const cleanTextFromHtml = (html) => {
    const d = document.createElement("div"); d.innerHTML = html;
    d.querySelectorAll(".blk-badge,.blk-fold,.blk-gear,.blk-desctag,.blk-status,.bm-desctail,[data-anchor='tag'],[data-anchor='sig'],.chip-mood,.chip-check,.chip-period").forEach((n) => n.remove());
    d.querySelectorAll("br").forEach((br) => br.replaceWith("\n"));
    d.querySelectorAll("div,p").forEach((dv) => dv.append(document.createTextNode("\n")));
    return (d.textContent || "").replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
  };
  const openReadBlock = (id) => {
    const el = ed.current?.querySelector(`[data-id="${id}"]`); if (!el) return;
    const c = el.cloneNode(true); const title = (() => { const cc = el.cloneNode(true); cc.querySelectorAll(".blk-badge,.blk-fold,.blk-gear,.blk-desctag,.blk-status").forEach((n) => n.remove()); const first = (cc.innerHTML.split(/<br\s*\/?>/i)[0] || ""); const t = document.createElement("div"); t.innerHTML = first; return (t.textContent || "").trim(); })();
    setReadView({ title: title || el.getAttribute("data-label"), text: cleanTextFromHtml(c.innerHTML) });
  };

  // 인라인 생성 (onInput 기반 — 모바일 IME·블럭 안에서도 견고)
  // 커서 바로 앞이 "#태그 "/"@사람 "/"@@안사람 " 형태면 앵커로 변환
  const checkInline = () => {
    const s = window.getSelection();
    if (!s.rangeCount) return;
    const r = s.getRangeAt(0);
    if (!r.collapsed) return;
    const node = r.startContainer;
    if (node.nodeType !== 3) return;
    const upto = node.nodeValue.slice(0, r.startOffset);
    const dm = upto.match(/`주사위 (\d+|홀짝)`$/);
    if (dm) {
      const start = r.startOffset - dm[0].length;
      const del = document.createRange(); del.setStart(node, start); del.setEnd(node, r.startOffset); del.deleteContents();
      const sides = dm[1] === "홀짝" ? "홀짝" : String(Math.max(2, parseInt(dm[1], 10)));
      const span = document.createElement("span");
      span.setAttribute("data-anchor", "dice"); span.setAttribute("data-id", uid()); span.setAttribute("data-label", sides === "홀짝" ? "홀짝" : "d" + sides);
      span.setAttribute("data-sides", sides); span.setAttribute("data-rolls", rollDie(sides === "홀짝" ? "홀짝" : parseInt(sides, 10)));
      span.setAttribute("contenteditable", "false"); span.className = "chip chip-dice rolling";
      span.innerHTML = `<span class="chip-txt">🎲</span>`;
      del.insertNode(span); caretOutAfter(span); renderDice(span, true);
      return;
    }
    const km = upto.match(/(?:⏳(\d{4}[-.]\d{2}[-.]\d{2}))?[|｜¦]{2}([^|｜¦\n]{1,200})[|｜¦]{2}$/); // 키보드마다 다른 세로줄(전각 등)도 받음 · ⏳날짜 앞에 붙으면 시간 쪽지
    if (km) {
      const start = r.startOffset - km[0].length;
      if (km[1]) { const del = document.createRange(); del.setStart(node, start); del.setEnd(node, r.startOffset); del.deleteContents(); const span = makeCapsule(km[1].replace(/\./g, "-"), km[2]); del.insertNode(span); caretOutAfter(span); return; }
      km[1] = km[2];
      const del = document.createRange(); del.setStart(node, start); del.setEnd(node, r.startOffset); del.deleteContents();
      const span = document.createElement("span"); span.className = "kimchil"; span.setAttribute("data-open", "0"); span.setAttribute("contenteditable", "false"); span.textContent = km[1];
      del.insertNode(span); caretOutAfter(span);
      return;
    }
    const wl = upto.match(/\[\[([^\[\]\n]{1,60})\]\]$/);
    if (wl) {
      const start = r.startOffset - wl[0].length;
      const del = document.createRange(); del.setStart(node, start); del.setEnd(node, r.startOffset); del.deleteContents();
      const span = document.createElement("span");
      span.setAttribute("data-anchor", "wikilink"); span.setAttribute("data-id", uid()); span.setAttribute("data-label", wl[1].trim());
      span.setAttribute("contenteditable", "false"); span.className = "chip chip-wiki";
      span.innerHTML = `<span class="chip-txt">↪ ${esc(wl[1].trim())}</span>`;
      del.insertNode(span); caretOutAfter(span);
      return;
    }
    const m = upto.match(/(^|\s)(@@|@|###|##|#)([^\s@#]{1,40})(\s| )$/);
    if (!m) return;
    const sym = m[2], name = m[3], spLen = m[4].length;
    const nameEnd = r.startOffset - spLen;
    const tokenStart = nameEnd - (sym.length + name.length);
    const del = document.createRange();
    del.setStart(node, tokenStart); del.setEnd(node, nameEnd);
    del.deleteContents();
    let span;
    if (sym[0] === "#") {
      span = document.createElement("span");
      span.setAttribute("data-anchor", "tag"); span.setAttribute("data-id", uid()); span.setAttribute("data-label", name); if (sym.length > 1) span.setAttribute("data-lv", String(sym.length));
      span.className = "amark amark-tag";
      const [bg, fg] = colorOf(name); span.style.setProperty("--lblbg", bg); span.style.setProperty("--lblfg", fg);
      span.textContent = name;
    } else {
      const kind = sym === "@@" ? "fic" : "real";
      let p = people.find((x) => x.name === name && x.kind === kind);
      if (!p) { p = { id: uid(), kind, name, fields: {}, ...(tabsRef.current.active !== tabsRef.current.list[0]?.id ? { vis: tabsRef.current.active } : {}) }; setPeople((prev) => { const nx = [...prev, p]; savePeople(nx); return nx; }); }
      span = document.createElement("span");
      span.setAttribute("data-anchor", "person"); span.setAttribute("data-id", uid()); span.setAttribute("data-label", name);
      span.setAttribute("data-kind", kind); span.setAttribute("data-pid", p.id);
      span.className = "amark amark-person";
      const [bg, fg] = colorOf(name); span.style.setProperty("--lblbg", bg); span.style.setProperty("--lblfg", fg);
      span.textContent = name;
    }
    span.setAttribute("contenteditable", "false");
    del.insertNode(span);
    // 앵커 뒤에 커서가 앉을 자리 보장 (ce=false 바로 뒤 입력이 안으로 빨려드는 것 방지)
    let after = span.nextSibling;
    if (!after || after.nodeType !== 3) { after = document.createTextNode(" "); span.after(after); }
    const nr = document.createRange(); nr.setStart(after, after.nodeValue === " " ? 1 : 0); nr.collapse(true);
    s.removeAllRanges(); s.addRange(nr); savedSel.current = nr.cloneRange();
  };

  // ── Undo / Redo (스냅샷 스택) ────────────────────────
  const undoStack = useRef([]);
  const redoStack = useRef([]);
  const lastSnapshot = useRef(""); // 마지막 html (중복 스냅샷 방지용)
  const lastMeta = useRef({}); // lastSnapshot에 대응하는 meta
  const suppressSnap = useRef(false);
  // 현재 메타데이터 번들 (snapshot 시점에 함께 저장) — ref로 항상 최신값 참조
  const metaRef = useRef({});
  const blockMetaRef = useRef({}); // ensureFoldHandles가 항상 최신 blockMeta를 보도록 (setState 비동기 대비)
  const bookmarkMetaRef = useRef({});
  useEffect(() => { MOOD_DIARY = Object.fromEntries(Object.entries(moodMeta || {}).map(([k, v]) => [k, v?.diary || ""])); }, [moodMeta]);
  useEffect(() => { metaRef.current = { blockMeta, tagMeta, moodMeta, bookmarkMeta, people }; blockMetaRef.current = blockMeta; bookmarkMetaRef.current = bookmarkMeta; }, [blockMeta, tagMeta, moodMeta, bookmarkMeta, people]);
  // 청크 단위 실행취소: 연속 타이핑(간격 650ms 미만)은 한 덩어리로 묶음. 쉬거나 덩어리가 커지면 끊음.
  const lastInputAt = useRef(0);
  const burstBaseLen = useRef(0);
  const lastCaretAt = useRef(-1);
  const snapshot = () => {
    if (!ed.current || suppressSnap.current) return;
    const cur = ed.current.innerHTML;
    if (cur === lastSnapshot.current) return;
    const now = Date.now();
    const gap = now - lastInputAt.current;
    lastInputAt.current = now;
    const coalesce = gap < 650 && undoStack.current.length > 0 && Math.abs(cur.length - burstBaseLen.current) < 240;
    if (!coalesce) {
      undoStack.current.push({ html: lastSnapshot.current, meta: lastMeta.current, at: lastCaretAt.current });
      if (undoStack.current.length > 200) undoStack.current.shift();
      burstBaseLen.current = (lastSnapshot.current || "").length;
    }
    redoStack.current = [];
    lastCaretAt.current = caretTextOffset();
    lastSnapshot.current = cur;
    lastMeta.current = metaRef.current;
  };
  const restoreMeta = (m) => {
    if (!m) return;
    if (m.blockMeta) { setBlockMeta(m.blockMeta); saveBlockMeta(m.blockMeta); }
    if (m.tagMeta) { setTagMeta(m.tagMeta); saveTagMeta(m.tagMeta); }
    if (m.moodMeta) { setMoodMeta(m.moodMeta); saveMoodMeta(m.moodMeta); }
    if (m.bookmarkMeta) { setBookmarkMeta(m.bookmarkMeta); saveBookmarkMeta(m.bookmarkMeta); }
    if (m.people) { setPeople(m.people); savePeople(m.people); }
  };
  // 길게 누르면 연속 실행(가속) — 실행취소/다시실행 버튼용
  const holdTimer = useRef(null);
  const clearHold = () => { if (holdTimer.current) { clearTimeout(holdTimer.current); holdTimer.current = null; } };
  const holdRepeat = (fn) => ({
    onPointerDown: (e) => {
      e.preventDefault();
      fn();
      let delay = 420;
      const tick = () => { fn(); delay = Math.max(70, delay * 0.78); holdTimer.current = setTimeout(tick, delay); };
      holdTimer.current = setTimeout(tick, 420);
    },
    onPointerUp: clearHold,
    onPointerLeave: clearHold,
    onPointerCancel: clearHold,
  });
  // 스크롤 위치 보존용 (innerHTML 교체 시 맨 위로 튀는 것 방지)
  const captureScroll = () => ({ y: window.scrollY || 0, se: document.scrollingElement?.scrollTop || 0, ed: ed.current?.scrollTop || 0 });
  const restoreScroll = (s) => { try { if (ed.current) ed.current.scrollTop = s.ed; if (document.scrollingElement) document.scrollingElement.scrollTop = s.se; window.scrollTo(0, s.y); } catch {} };
  // 글자 위치(본문 처음부터 몇 번째 글자) ↔ 커서
  const caretTextOffset = () => {
    const sel = window.getSelection(); if (!sel || !sel.rangeCount || !ed.current?.contains(sel.anchorNode)) return -1;
    const r = document.createRange(); r.selectNodeContents(ed.current); r.setEnd(sel.anchorNode, sel.anchorOffset);
    return r.toString().length;
  };
  const placeCaretAtOffset = (off, opt = {}) => {
    const root = ed.current; if (!root) return null;
    const tw = document.createTreeWalker(root, NodeFilter.SHOW_TEXT); let n, acc = 0, hit = null, last = null;
    while ((n = tw.nextNode())) { const L = n.nodeValue.length; last = n; if (acc + L >= off) { hit = [n, Math.max(0, off - acc)]; break; } acc += L; }
    const r = document.createRange();
    if (hit) r.setStart(hit[0], hit[1]); else if (last) r.setStart(last, last.nodeValue.length); else r.setStart(root, root.childNodes.length);
    r.collapse(true);
    // 편집 불가 칩 안이면 칩 뒤로
    let p = r.startContainer.nodeType === 3 ? r.startContainer.parentElement : r.startContainer; const ce = p?.closest?.('[contenteditable="false"]'); if (ce && root.contains(ce) && ce !== root) { r.setStartAfter(ce); r.collapse(true); }
    try { root.focus({ preventScroll: true }); } catch { root.focus(); }
    const s = window.getSelection(); s.removeAllRanges(); s.addRange(r); savedSel.current = r.cloneRange();
    if (opt.reveal) {
      const rect = (r.getClientRects()[0]) || (r.startContainer.nodeType === 3 ? r.startContainer.parentElement : r.startContainer)?.getBoundingClientRect?.();
      const er = root.getBoundingClientRect();
      if (rect && (opt.force || rect.top < er.top + 20 || rect.bottom > er.bottom - 20)) root.scrollTop += rect.top - er.top - root.clientHeight / 2;
    }
    return r;
  };
  // 바뀐 첫 글자 위치
  const firstDiff = (a, b) => { const n = Math.min(a.length, b.length); let i = 0; while (i < n && a.charCodeAt(i) === b.charCodeAt(i)) i++; return i; };
  const undo = () => {
    if (!ed.current || undoStack.current.length === 0) { flash("되돌릴 게 없어요"); return; }
    const sc = captureScroll();
    suppressSnap.current = true;
    redoStack.current.push({ html: ed.current.innerHTML, meta: metaRef.current, at: caretTextOffset() });
    const prev = undoStack.current.pop();
    const oldTxt = ed.current.textContent || "";
    ed.current.innerHTML = prev.html; blockCache.current = null;
    const nt = ed.current.textContent || ""; let diffAt = firstDiff(oldTxt, nt);
    if (diffAt >= Math.min(oldTxt.length, nt.length) && oldTxt.length === nt.length) diffAt = prev.at >= 0 ? prev.at : diffAt;
    else if (nt.length < oldTxt.length) diffAt = Math.min(diffAt, nt.length); else diffAt = diffAt + Math.max(0, nt.length - oldTxt.length);
    lastSnapshot.current = prev.html;
    lastMeta.current = prev.meta;
    restoreMeta(prev.meta);
    scan(); saveHTML();
    suppressSnap.current = false;
    restoreScroll(sc); placeCaretAtOffset(diffAt, { reveal: true }); const sc2 = captureScroll(); requestAnimationFrame(() => restoreScroll(sc2));
    flash("실행취소");
  };
  const redo = () => {
    if (!ed.current || redoStack.current.length === 0) { flash("다시실행할 게 없어요"); return; }
    const sc = captureScroll();
    suppressSnap.current = true;
    undoStack.current.push({ html: ed.current.innerHTML, meta: metaRef.current, at: caretTextOffset() });
    const next = redoStack.current.pop();
    const oldTxt = ed.current.textContent || "";
    ed.current.innerHTML = next.html; blockCache.current = null;
    const nt2 = ed.current.textContent || ""; let diffAt = firstDiff(oldTxt, nt2);
    if (diffAt >= Math.min(oldTxt.length, nt2.length) && oldTxt.length === nt2.length) diffAt = next.at >= 0 ? next.at : diffAt;
    else if (nt2.length > oldTxt.length) diffAt = diffAt + (nt2.length - oldTxt.length);
    lastSnapshot.current = next.html;
    lastMeta.current = next.meta;
    restoreMeta(next.meta);
    scan(); saveHTML();
    suppressSnap.current = false;
    restoreScroll(sc); placeCaretAtOffset(diffAt, { reveal: true }); const sc2 = captureScroll(); requestAnimationFrame(() => restoreScroll(sc2));
    flash("다시실행");
  };

  // ── 인라인 생성 (#태그 @사람 @@안사람 + 공백/엔터) ────
  const tryInlineCreate = (e) => {
    if (e.key !== " " && e.key !== "Enter") return false;
    const s = window.getSelection();
    if (!s.rangeCount) return false;
    const r = s.getRangeAt(0);
    if (!r.collapsed) return false;
    const node = r.startContainer;
    if (node.nodeType !== 3) return false; // 텍스트 노드에서만
    const upto = node.nodeValue.slice(0, r.startOffset);
    // 끝쪽의 #foo / @@foo / @foo 잡기 (공백/시작 뒤)
    const m = upto.match(/(^|\s)(@@|@|###|##|#)([^\s@#]{1,40})$/);
    if (!m) return false;
    const sym = m[2], name = m[3];
    const tokenStart = r.startOffset - (sym.length + name.length);
    // 토큰 텍스트 지우고 앵커 삽입
    const delRange = document.createRange();
    delRange.setStart(node, tokenStart);
    delRange.setEnd(node, r.startOffset);
    delRange.deleteContents();
    // 삽입 위치를 selection으로
    s.removeAllRanges(); s.addRange(delRange);
    savedSel.current = delRange.cloneRange();

    if (sym[0] === "#") {
      // 태그: 라벨만, 내용=이름
      const span = document.createElement("span");
      span.setAttribute("data-anchor", "tag"); span.setAttribute("data-id", uid()); span.setAttribute("data-label", name); if (sym.length > 1) span.setAttribute("data-lv", String(sym.length));
      span.className = "amark amark-tag";
      const [bg, fg] = colorOf(name); span.style.setProperty("--lblbg", bg); span.style.setProperty("--lblfg", fg);
      span.textContent = name;
      delRange.insertNode(span);
      placeCaretAfter(span);
      onInput();
    } else {
      const kind = sym === "@@" ? "fic" : "real";
      // 기존 인물 찾기 (이름+kind 일치)
      let p = people.find((x) => x.name === name && x.kind === kind);
      if (!p) { p = { id: uid(), kind, name, fields: {}, ...(tabsRef.current.active !== tabsRef.current.list[0]?.id ? { vis: tabsRef.current.active } : {}) }; setPeople((prev) => { const nx = [...prev, p]; savePeople(nx); return nx; }); }
      const span = document.createElement("span");
      span.setAttribute("data-anchor", "person"); span.setAttribute("data-id", uid()); span.setAttribute("data-label", name);
      span.setAttribute("data-kind", kind); span.setAttribute("data-pid", p.id);
      span.className = "amark amark-person";
      const [bg, fg] = colorOf(name); span.style.setProperty("--lblbg", bg); span.style.setProperty("--lblfg", fg);
      span.textContent = name;
      delRange.insertNode(span);
      placeCaretAfter(span);
      onInput();
    }
    e.preventDefault();
    return true;
  };
  const placeCaretAfter = (node) => {
    const sp = document.createTextNode("\u00A0");
    node.after(sp);
    const s = window.getSelection();
    const nr = document.createRange();
    nr.setStartAfter(sp); nr.collapse(true);
    s.removeAllRanges(); s.addRange(nr);
    savedSel.current = nr.cloneRange();
  };

  // ── 붙여넣기 정리 (외부 서식 제거, 평문 삽입) ─────────
  // ── 복사·잘라내기: 형광 메모를 각주로 함께 ─────────────────
  // 평문판(카톡 등): 각주 번호 + 아래 메모 목록 / 서식판(문서·노트 앱): 형광 배경색 + 위첨자 + 메모 목록
  // MMM에 다시 붙일 때: 칩·형광·메모 원래대로 (data-mmm 꾸러미)
  const b64e = (str) => { try { return btoa(unescape(encodeURIComponent(str))); } catch { return ""; } };
  const b64d = (str) => { try { return decodeURIComponent(escape(atob(str))); } catch { return ""; } };
  const hlColor = (slot) => { try { return getComputedStyle(ed.current).getPropertyValue("--" + slot).trim() || "#FFF176"; } catch { return "#FFF176"; } };
  const selectionHolder = () => {
    const sel = window.getSelection(); if (!sel || !sel.rangeCount || sel.isCollapsed) return null;
    const r = sel.getRangeAt(0); if (!ed.current || !ed.current.contains(r.commonAncestorContainer)) return null;
    const holder = document.createElement("div"); holder.appendChild(r.cloneContents());
    // 선택이 형광 하나의 안쪽에만 있으면 그 형광으로 감싸 줌 (메모가 따라가게)
    let a = r.commonAncestorContainer; a = a.nodeType === 1 ? a : a.parentElement;
    const hlA = a && a.closest && a.closest("[data-hl]");
    if (hlA && ed.current.contains(hlA)) { const w = hlA.cloneNode(false); while (holder.firstChild) w.appendChild(holder.firstChild); holder.appendChild(w); }
    return holder;
  };
  const fcColor = (slot) => { try { return getComputedStyle(ed.current).getPropertyValue("--" + slot).trim() || ""; } catch { return ""; } };
  const richCopyHTML = (holder, notes, noSup) => {
    const c = holder.cloneNode(true);
    c.querySelectorAll(EXPORT_SKIP).forEach((n) => n.remove());
    c.querySelectorAll("[data-fc]").forEach((n) => { const col = fcColor(n.getAttribute("data-fc")); const f = document.createElement("span"); if (col) f.style.color = col; while (n.firstChild) f.appendChild(n.firstChild); n.replaceWith(f); });
    let k = 0;
    c.querySelectorAll("[data-hl]").forEach((n) => {
      const m = hlMeta[n.getAttribute("data-id")] || {};
      const mark = document.createElement("mark"); mark.style.background = hlColor(n.getAttribute("data-hl"));
      while (n.firstChild) mark.appendChild(n.firstChild);
      n.replaceWith(mark);
      if (!noSup && ((m.note || "").trim() || (m.tags || []).length)) { k++; const sup = document.createElement("sup"); sup.textContent = String(k); mark.after(sup); }
    });
    c.querySelectorAll("[data-anchor]").forEach((n) => {
      const t = n.getAttribute("data-anchor"); const l = n.getAttribute("data-label") || "";
      let rep = null;
      if (t === "ts") rep = document.createTextNode(n.getAttribute("data-role") === "close" ? `⌟${l}` : `◷ ${l}`);
      else if (t === "mood") rep = document.createTextNode(l);
      else if (t === "check") rep = document.createTextNode(ckGlyph(n.getAttribute("data-ck") || "", n.getAttribute("data-done") === "1"));
      else if (t === "period") rep = document.createTextNode(`⬚ ${n.getAttribute("data-start") || ""}~${n.getAttribute("data-end") || ""}`);
      else if (t === "sig") rep = document.createTextNode((n.textContent || "").trim());
      else if (t === "link") { rep = document.createElement("a"); rep.href = n.getAttribute("data-url") || "#"; rep.textContent = l; }
      else if ((t === "tag" || t === "person") && (n.textContent || "") === l) rep = document.createTextNode((t === "tag" ? "#" : n.getAttribute("data-kind") === "real" ? "@" : "@@") + l);
      if (rep) n.replaceWith(rep);
      else { n.removeAttribute("contenteditable"); n.removeAttribute("style"); n.removeAttribute("class"); }
    });
    let html = c.innerHTML;
    if (notes.length) html += `<hr><ol style="font-size:0.9em">${notes.map((f) => `<li>${f.text ? "「" + esc(f.text) + "」 " : ""}${esc(f.note).replace(/\n/g, "<br>")}${f.tags.length ? " [" + f.tags.map((t) => "#" + esc(t)).join(" ") + "]" : ""}</li>`).join("")}</ol>`;
    return html;
  };
  const onCopyCut = (e, cut) => {
    const holder = selectionHolder(); if (!holder) return;
    const notes = []; if (!copyPlain) extractText(holder, hlMeta, notes, { chips: true });
    const plain = copyPlain ? cleanExportText(holder, hlMeta, false, { chips: true }) : cleanExportText(holder, hlMeta, true, { chips: true });
    const sub = {}; holder.querySelectorAll("[data-hl][data-id]").forEach((n) => { const id = n.getAttribute("data-id"); if (hlMeta[id]) sub[id] = hlMeta[id]; });
    const pack = b64e(JSON.stringify({ html: holder.innerHTML, hl: sub }));
    try {
      e.clipboardData.setData("text/plain", plain);
      e.clipboardData.setData("text/html", `<div data-mmm="${pack}">${richCopyHTML(holder, notes, copyPlain)}</div>`);
      e.preventDefault();
    } catch { return; } // 클립보드를 못 쓰면 브라우저 기본 복사
    if (cut) { document.execCommand("delete"); onInput(); }
  };
  // MMM 꾸러미 붙여넣기: 형광에 새 id를 주고 메모를 복사해 옴
  const pasteMMMPack = (html) => {
    const m = html.match(/data-mmm="([^"]+)"/); if (!m) return false;
    let data; try { data = JSON.parse(b64d(m[1])); } catch { return false; }
    if (!data || typeof data.html !== "string") return false;
    const tmp = document.createElement("div"); tmp.innerHTML = data.html;
    const add = {};
    tmp.querySelectorAll("[data-hl]").forEach((n) => { const old = n.getAttribute("data-id"); const nid = "hl_" + uid(); n.setAttribute("data-id", nid); if (old && data.hl && data.hl[old]) add[nid] = { ...data.hl[old] }; });
    insertSanitizedChips(tmp.innerHTML);
    if (Object.keys(add).length) { const n = { ...hlMeta, ...add }; setHlMeta(n); saveHlMeta(n); }
    return true;
  };
  const onPaste = (e) => {
    const cd = e.clipboardData || window.clipboardData;
    let text = plainRules(cd.getData("text/plain"));
    const html = cd.getData("text/html");
    const sns0 = !/\s/.test(text.trim()) ? snsSiteOf(text) : null;
    if (sns0 && snsOn(sns0.k)) {
      e.preventDefault();
      const at = (window.getSelection()?.rangeCount ? window.getSelection().getRangeAt(0).cloneRange() : null);
      flash(sns0.linkOnly ? `${sns0.label} 스크랩 칸 만드는 중…` : `${sns0.label} 글 가져오는 중…`);
      fetchSocial(text).then((tw) => {
        if (at) { const s1 = window.getSelection(); s1.removeAllRanges(); s1.addRange(at); savedSel.current = at; }
        if (!tw) { document.execCommand("insertText", false, cleanShareText(text.trim())); onInput(); flash("내용을 못 가져와서 링크로만 넣었어요"); return; }
        if (tw.thread && xMode() === "ask") { setThreadPick({ tw, at, label: sns0.label }); return; }
        if (tw.thread) tw = joinThread(tw, tw.thread);
        const box = buildTweetScrap(tw); insertNodeAtCaret(box, false); const br = document.createElement("br"); box.after(br);
        onInput(); flash(tw.linkOnly ? `${sns0.label}: 밖에서 본문을 못 읽는 곳이라 칸만 · 본문은 직접 붙여 주세요` : `${sns0.label} 글을 스크랩으로`); openIntake(box);
      });
      return;
    }
    // 단독 URL 붙여넣기 → 링크 스크랩 모달 (제목/메모 입력)
    if (/^(https?:\/\/|www\.)\S+$/i.test(text.trim())) {
      e.preventDefault();
      rememberSel();
      setLinkEditor({ url: text.trim(), label: "", note: "" });
      return;
    }
    // MMM에서 복사한 것 → 칩·형광·메모 그대로 복원
    if (html && /data-mmm="/.test(html)) {
      e.preventDefault();
      if (pasteMMMPack(html)) { onInput(); return; }
    }
    // MMM 문법(⟦Block⟧·각주·날짜선 등)이 든 글 → 구조째 복원해서 붙임 (응급 복구용)
    if (text && (/⟦(Block:|═|☺|◷|✦)/.test(text) || /<!-- MMM:meta/.test(text) || /\n\[\^\d+\]: /.test(text))) {
      e.preventDefault();
      if (pasteMMMText(text)) return;
    }
    // 채팅·웹 화면에서 복사: 서식(목록·구분선·표·제목·인용)을 마크다운으로 살려서
    if (html && !/data-anchor=|data-mmm=/.test(html) && /<(ul|ol|li|hr|table|h[1-6]|blockquote|pre)\b/i.test(html)) {
      const mdx = htmlToMd(html);
      if (mdx.trim()) { e.preventDefault(); const st = nowStamp().slice(0, 16); const t3 = mdx.replace(/(^|\n)([ \t]*)[-*+] \[( |x|X)\] /g, (_, pre, ind, x) => `${pre}${ind}${x === " " ? `[ ]{${st}}` : `[x]{${st}>${st}}`} `); if (pasteMMMText(/x\.com|twitter\.com|utm_/.test(t3) ? cleanShareText(t3) : t3, "서식 그대로 붙였어요 (목록·구분선·표·제목)", { ask: true })) return; }
    }
    // 앵커/칩(타임스탬프 등)을 잘라내서 붙여넣기 — 우리 마크업이면 복원
    if (html && /data-anchor=/.test(html)) {
      e.preventDefault();
      insertSanitizedChips(html);
      onInput();
      return;
    }
    e.preventDefault();
    if (/(^|\n)\s*[-*+] \S|(^|\n)> \S|`[^`\n]+`|!\[[^\]\n]*\]\(/.test(text) && !/^https?:\/\/\S+$/.test(text.trim())) {
      const st = nowStamp().slice(0, 16);
      const t3 = text.replace(/(^|\n)[ \t]*[-*+] \[( |x|X)\] /g, (_, pre, x) => `${pre}${x === " " ? `[ ]{${st}}` : `[x]{${st}>${st}}`} `);
      if (pasteMMMText(/x\.com|twitter\.com|utm_/.test(t3) ? cleanShareText(t3) : t3, "마크다운 서식으로 붙였어요", { ask: true })) return;
    }
    if (/\*\*[^*\n]+\*\*|~~[^~\n]+~~|==[^=\n]+==|\[[^\]\n]+\]\(https?:|(^|\n)#{1,6} \S|(^|\n)\s*\|[^\n]*\|\s*\n\s*\|?\s*:?-{2,}|(^|[\s(])\*[^*\s][^*\n]*\*(?=[\s.,!?)]|$)/.test(text)) {
      const t2 = /x\.com|twitter\.com|utm_/.test(text) ? cleanShareText(text) : text;
      if (pasteMMMText(t2, "마크다운 서식으로 붙였어요", { ask: true })) return;
    }
    if (/x\.com|twitter\.com|utm_|(^|\n)@\w+\s*\(/.test(text)) { const t2 = cleanShareText(text); if (t2 !== text) { text = t2; flash("출처·링크 꼬리 정리했어요"); } }
    const long = text.length > 400 || text.split("\n").length > 6;
    const s0 = window.getSelection();
    const inBox = s0.rangeCount && (() => { const n = s0.getRangeAt(0).startContainer; return !!(n.nodeType === 1 ? n : n.parentElement)?.closest?.('.scrap, .sec-wrap, [data-anchor="block"]'); })();
    if (long && !inBox && s0.rangeCount && ed.current.contains(s0.getRangeAt(0).startContainer)) {
      // 긴 글: 임시 상자에 넣어두고 "스크랩으로 접을까?" 물어봄 (안 접으면 상자만 풀림)
      dropPasteMark();
      const r = s0.getRangeAt(0); r.deleteContents();
      const zone = document.createElement("span"); zone.className = "paste-zone";
      text.replace(/\r/g, "").split("\n").forEach((ln, i) => { if (i) zone.appendChild(document.createElement("br")); zone.appendChild(document.createTextNode(ln)); });
      r.insertNode(zone);
      const after = document.createRange(); after.setStartAfter(zone); after.collapse(true); s0.removeAllRanges(); s0.addRange(after); savedSel.current = after.cloneRange();
      pasteMark.current = zone;
      onInput();
      setScrapAsk(true); setTimeout(() => { if (pasteMark.current === zone) dropPasteMark(); }, 9000);
      return;
    }
    // 여러 줄은 직접 넣음: 브라우저가 📎 접기·블럭 상자를 줄마다 쪼개는 것 방지
    if (/\n/.test(text) && s0.rangeCount && ed.current.contains(s0.getRangeAt(0).startContainer)) { insertPlainLines(text); onInput(); return; }
    document.execCommand("insertText", false, text);
    onInput();
  };
  const insertPlainLines = (text) => {
    const s0 = window.getSelection(); const r = s0.getRangeAt(0); r.deleteContents();
    const frag = document.createDocumentFragment(); let last = null;
    text.replace(/\r/g, "").split("\n").forEach((ln, i) => { if (i) { last = document.createElement("br"); frag.appendChild(last); } if (ln) { last = document.createTextNode(ln); frag.appendChild(last); } });
    r.insertNode(frag);
    if (last) { const after = document.createRange(); after.setStartAfter(last); after.collapse(true); s0.removeAllRanges(); s0.addRange(after); savedSel.current = after.cloneRange(); }
  };
  // 붙여넣은 HTML에서 우리 앵커·칩만 살려서(새 id 부여) 커서 위치에 삽입
  const insertSanitizedChips = (html) => {
    const tmp = document.createElement("div");
    tmp.innerHTML = html;
    // 표시 전용 요소 제거
    tmp.querySelectorAll(".blk-badge,.blk-fold,.blk-gear,.blk-desctag,.blk-status,.bm-desctail").forEach((n) => n.remove());
    // 앵커·칩에 새 data-id 부여 (중복 방지), contenteditable=false 유지
    tmp.querySelectorAll("[data-anchor]").forEach((n) => { n.setAttribute("data-id", uid()); });
    const frag = document.createDocumentFragment();
    while (tmp.firstChild) frag.appendChild(tmp.firstChild);
    const s = window.getSelection();
    if (!s.rangeCount) { ed.current.appendChild(frag); return; }
    const r = s.getRangeAt(0); r.deleteContents(); r.insertNode(frag);
    r.collapse(false); s.removeAllRanges(); s.addRange(r);
  };

  // 커서가 특정 앵커 span 안에 있으면 그 span 반환
  const caretInAnchor = (types) => {
    const s = window.getSelection();
    if (!s.rangeCount) return null;
    let n = s.getRangeAt(0).startContainer;
    n = n.nodeType === 1 ? n : n.parentElement;
    while (n && n !== ed.current) {
      const a = n.getAttribute?.("data-anchor");
      if (a && types.includes(a)) return n;
      n = n.parentElement;
    }
    return null;
  };
  // 커서가 span의 끝(마지막 위치)에 있는지
  const caretAtEndOf = (el) => {
    const s = window.getSelection();
    if (!s.rangeCount) return false;
    const r = s.getRangeAt(0);
    if (!r.collapsed) return false;
    const test = document.createRange();
    test.selectNodeContents(el);
    test.setStart(r.endContainer, r.endOffset);
    return test.toString().length === 0;
  };
  // 커서를 el 바로 뒤로 (공백 텍스트 노드 하나 두고)
  const caretOutAfter = (el) => {
    const s = window.getSelection();
    let sib = el.nextSibling;
    if (!sib || sib.nodeType !== 3) { sib = document.createTextNode("\u00A0"); el.after(sib); }
    const nr = document.createRange();
    nr.setStart(sib, sib.nodeType === 3 ? Math.min(1, sib.nodeValue.length) : 0);
    nr.collapse(true);
    s.removeAllRanges(); s.addRange(nr);
    savedSel.current = nr.cloneRange();
  };

  // 커서 직전이 빈 줄인지 (연속 Enter 감지)
  const caretAfterEmptyLine = () => {
    const s = window.getSelection(); if (!s.rangeCount) return false;
    const r = s.getRangeAt(0);
    const node = r.startContainer;
    if (node.nodeType === 3) { if (r.startOffset > 0) return false; return node.previousSibling?.nodeName === "BR"; }
    const child = node.childNodes[r.startOffset - 1];
    return child?.nodeName === "BR";
  };
  const removeTrailingBr = () => {
    const s = window.getSelection(); if (!s.rangeCount) return;
    const r = s.getRangeAt(0); const node = r.startContainer;
    if (node.nodeType === 1) { const c = node.childNodes[r.startOffset - 1]; if (c?.nodeName === "BR") c.remove(); }
    else if (node.nodeType === 3 && r.startOffset === 0 && node.previousSibling?.nodeName === "BR") node.previousSibling.remove();
  };
  // Enter 처리 공통 (keydown·beforeinput 양쪽에서 호출). 처리하면 true.
  // 불릿: "- " / "• " / "1. " 줄에서 Enter → 다음 줄도 같은 머리. 빈 불릿에서 Enter → 목록 끝
  const tryBullet = () => {
    const sl = window.getSelection(); if (!sl || !sl.rangeCount || !sl.isCollapsed) return false;
    const r = sl.getRangeAt(0); const ls = lineStartRange(r.cloneRange()); if (!ls) return false;
    const pre = document.createRange(); pre.setStart(ls.startContainer, ls.startOffset); pre.setEnd(r.startContainer, r.startOffset);
    const before = pre.toString().replace(/\u200b/g, "").replace(/\u00a0/g, " ");
    const m = before.match(/^(\s*)([-•▍]|(\d{1,3})[.)])( )(.*)$/s); if (!m) return false;
    // 줄 끝에서만 (가운데서 Enter는 평소대로)
    const post = document.createRange(); post.setStart(r.startContainer, r.startOffset); post.setEnd(ed.current, ed.current.childNodes.length);
    const restLine = (post.toString().split("\n")[0] || ""); const nx = r.startContainer.nodeType === 3 ? r.startContainer.nodeValue.slice(r.startOffset) : ""; if (nx.replace(/\u200b/g, "").trim()) return false;
    if (!m[5].trim()) { pre.deleteContents(); pre.collapse(true); { const c = pre.startContainer; const nx = c.nodeType === 1 ? c.childNodes[pre.startOffset] : (pre.startOffset >= c.nodeValue.length ? c.nextSibling : c); if (!nx || (nx.nodeType === 3 && !nx.nodeValue.replace(/[\s\u200b]/g, "") && !nx.nextSibling)) { const br = document.createElement("br"); pre.insertNode(br); pre.setStartBefore(br); pre.collapse(true); } } const s2 = window.getSelection(); s2.removeAllRanges(); s2.addRange(pre); savedSel.current = pre.cloneRange(); onInput(); flash("목록 끝"); return true; }
    if (m[2] === "•" || m[2] === "▍") { const first = (() => { let n = ls.startContainer.nodeType === 1 ? ls.startContainer.childNodes[ls.startOffset] : null; while (n && !(n.nodeType === 1 && n.classList?.contains("md-mk"))) { if (n.nodeType === 3 && n.nodeValue.trim()) return null; n = n.nextSibling; } return n; })(); document.execCommand("insertLineBreak"); const sl2 = window.getSelection(); const r2 = sl2.getRangeAt(0); const sp = mkSpan(m[2] === "▍" ? "q" : "ul", +(first?.getAttribute("data-ind") || 0)); r2.insertNode(sp); const tx = document.createTextNode(" "); sp.after(tx); const r3 = document.createRange(); r3.setStart(tx, 1); r3.collapse(true); sl2.removeAllRanges(); sl2.addRange(r3); savedSel.current = r3.cloneRange(); onInput(); return true; }
    const head = m[1] + (m[3] ? (parseInt(m[3], 10) + 1) + m[2].slice(-1) : m[2]) + " ";
    document.execCommand("insertLineBreak"); document.execCommand("insertText", false, head); onInput(); return true;
  };
  const cellAtCaret = () => { const sl = window.getSelection(); const an = sl?.anchorNode; const c = an && (an.nodeType === 1 ? an : an.parentElement)?.closest?.("td,th"); return c && ed.current?.contains(c) ? c : null; };
  const putCaretIn = (c, atEnd = true) => { const r = document.createRange(); r.selectNodeContents(c); r.collapse(!atEnd); const sl = window.getSelection(); sl.removeAllRanges(); sl.addRange(r); savedSel.current = r.cloneRange(); };
  const doEnter = () => {
    if (cellAtCaret()) { document.execCommand("insertLineBreak"); onInput(); return true; }
    if (tryFenceBlock()) return true;
    if (tryDivider()) return true;
    if (tryBullet()) return true;
    // 태그/사람/북마크 끝에서 Enter → 밖으로 탈출
    const inline = caretInAnchor(["tag", "person", "bookmark"]);
    if (inline && caretAtEndOf(inline)) {
      caretOutAfter(inline); document.execCommand("insertText", false, "\n"); onInput(); return true;
    }
    // 접기 상자·구간 접기 안 Enter → 상자가 쪼개지지 않게 줄바꿈만. 끝에서 빈 줄 + Enter면 상자 밖으로
    { const sel0 = window.getSelection(); const an = sel0 && sel0.anchorNode; const hostEl = an && (an.nodeType === 1 ? an : an.parentElement); const box = hostEl?.closest?.(".scrap, .sec-wrap");
      if (box && ed.current?.contains(box)) {
        if (caretAtEndOf(box) && caretAfterEmptyLine()) { removeTrailingBr(); const r = document.createRange(); let after = box.nextSibling; if (!(after && after.nodeType === 1 && after.tagName === "BR")) { after = document.createElement("br"); box.after(after); } r.setStartBefore(after); r.collapse(true); sel0.removeAllRanges(); sel0.addRange(r); savedSel.current = r.cloneRange(); onInput(); return true; }
        document.execCommand("insertLineBreak"); onInput(); return true;
      } }
    // 블럭 안 Enter → 기본은 내부 줄바꿈, 끝에서 연속 Enter(빈 줄)면 탈출
    const blk = caretInAnchor(["block"]);
    if (blk) {
      if (caretAtEndOf(blk) && caretAfterEmptyLine()) {
        removeTrailingBr(); caretOutAfter(blk); document.execCommand("insertText", false, "\n"); onInput(); return true;
      }
      document.execCommand("insertLineBreak"); onInput(); return true;
    }
    return false;
  };

  // 구분선(hr) 등 ce=false 요소가 커서 옆에 있으면 지워주기
  const delArm = useRef(null);
  const bigEl = (x) => x && x.nodeType === 1 && (x.classList?.contains("hr-divider") || x.classList?.contains("daybreak") || x.classList?.contains("scrap") || x.classList?.contains("sec-wrap") || x.tagName === "TABLE" || x.getAttribute?.("data-anchor") === "block");
  const askRemove = (el) => {
    const what = el.tagName === "TABLE" ? "▦ 이 표" : el.classList.contains("scrap") ? `📎 이 접기(${(el.getAttribute("data-title") || "").slice(0, 20) || "제목 없음"})` : el.getAttribute?.("data-anchor") === "block" ? "이 블럭" : el.classList.contains("sec-wrap") ? "이 접힌 구간" : "이 선";
    if (!window.confirm(`${what}을(를) 통째로 지울까요?\n(내용 포함 · 실행취소로 되돌릴 수 있어요)`)) return;
    const nx = el.nextSibling; el.remove(); if (nx && nx.nodeType === 1 && nx.tagName === "BR" && nx.previousSibling?.nodeType === 1 && nx.previousSibling.tagName === "BR") nx.remove();
    ensureEditableTail(); onInput(); scan(); flash("지웠어요 · 실행취소로 되돌릴 수 있어요");
  };
  // 접기 사이 빈 줄: 비었는지
  const emptyLineNode = (x) => x && ((x.nodeType === 1 && x.tagName === "BR") || (x.nodeType === 3 && !x.nodeValue.replace(/[\s\u00a0\u200b]/g, "")) || (x.nodeType === 1 && /^(DIV|P)$/.test(x.tagName) && !x.className && !(x.textContent || "").replace(/[\s\u00a0\u200b]/g, "") && !x.querySelector("[data-anchor],img,hr,table")));
  const isFold = (x) => x && x.nodeType === 1 && x.classList?.contains("scrap");
  // 접기와 접기 사이 빈 줄 한 번에 정리 (붙이기)
  const tidyFoldGaps = (silent) => {
    const root = ed.current; if (!root) return 0; let n = 0;
    [...root.querySelectorAll(".scrap")].forEach((sc) => {
      if (sc.parentNode !== root) return; const mid = []; let x = sc.nextSibling;
      while (x && emptyLineNode(x)) { mid.push(x); x = x.nextSibling; }
      if (isFold(x) && mid.length) { mid.forEach((m) => m.remove()); n++; }
    });
    if (n) onInput(); if (!silent) flash(n ? `접기 사이 빈 줄 ${n}곳 붙임` : "붙일 곳 없음"); return n;
  };
  // 접기 아래에 빈 줄 하나 열고 커서 두기
  const openLineAfter = (el) => {
    const root = ed.current; if (!root || !el) return; let nx = el.nextSibling;
    while (nx && nx.nodeType === 3 && !nx.nodeValue.replace(/[\s\u00a0]/g, "") && !nx.nodeValue.includes("\u200b")) nx = nx.nextSibling;
    let target;
    if (nx && emptyLineNode(nx) && nx.nodeType === 1 && nx.tagName === "BR") target = nx;
    else { const br = document.createElement("br"); el.after(br); target = br; if (!br.nextSibling) br.after(document.createElement("br")); }
    const r = document.createRange(); r.setStartBefore(target); r.collapse(true); ed.current.focus(); const sl = window.getSelection(); sl.removeAllRanges(); sl.addRange(r); savedSel.current = r.cloneRange();
    onInput();
  };
  const removeAdjacentDivider = (dir) => {
    const s = window.getSelection();
    if (!s.rangeCount) return false;
    const r = s.getRangeAt(0);
    if (!r.collapsed) return false;
    const node = r.startContainer, off = r.startOffset;
    // 줄이 상자(DIV)로 된 경우(폰 Enter): 줄 맨 앞/끝에서 옆이 접기·표·선이면 브라우저 기본 지우기(병합) 대신 처리
    { const root = ed.current; let line = node; while (line && line.parentNode !== root) line = line.parentNode;
      if (line && line !== node.parentNode?.closest?.(".scrap") && line.nodeType === 1 && /^(DIV|P)$/.test(line.tagName) && !line.className && !line.closest(".scrap")) {
        const rr = document.createRange(); if (dir === "back") { rr.setStart(line, 0); rr.setEnd(node, off); } else { rr.setStart(node, off); rr.setEnd(line, line.childNodes.length); }
        const edge = !rr.toString().replace(/[\s\u200b\u00a0]/g, "") && !rr.cloneContents().querySelector?.("[data-anchor],img");
        let sib = dir === "back" ? line.previousSibling : line.nextSibling; while (sib && sib.nodeType === 3 && !sib.nodeValue.replace(/[\s\u200b\u00a0]/g, "")) sib = dir === "back" ? sib.previousSibling : sib.nextSibling;
        if (edge && bigEl(sib)) {
          const empty = !(line.textContent || "").replace(/[\s\u200b\u00a0]/g, "") && !line.querySelector("[data-anchor],img");
          if (empty) { const after = line.nextSibling; line.remove(); const r2 = document.createRange(); if (dir === "back") r2.setStartAfter(sib); else if (after) r2.setStartBefore(after); else r2.setStartAfter(sib); r2.collapse(true); s.removeAllRanges(); s.addRange(r2); savedSel.current = r2.cloneRange(); ensureEditableTail(); onInput(); return true; }
          askRemove(sib); return true;
        }
        if (edge && sib && sib.nodeType === 1 && /^(DIV|P)$/.test(sib.tagName) && !sib.className && !(sib.textContent || "").replace(/[\s\u200b\u00a0]/g, "") && !sib.querySelector("[data-anchor],img")) { sib.remove(); onInput(); return true; }
      } }
    let cand;
    // 안 보이는 글자(\u200b·공백)만 있으면 줄 맨 앞/끝으로 침
    const invis = (t) => !t.replace(/[\s\u00a0\u200b]/g, "");
    if (dir === "back") {
      if (node.nodeType === 3) cand = (off > 0 && !invis(node.nodeValue.slice(0, off))) ? null : node.previousSibling;
      else cand = node.childNodes[off - 1] || null;
    } else {
      if (node.nodeType === 3) cand = (off < node.nodeValue.length && !invis(node.nodeValue.slice(off))) ? null : node.nextSibling;
      else cand = node.childNodes[off] || null;
    }
    // 빈 텍스트노드/nbsp는 건너뜀
    while (cand && cand.nodeType === 3 && !cand.nodeValue.replace(/[\s ]/g, "")) cand = dir === "back" ? cand.previousSibling : cand.nextSibling;
    if (!cand || cand.nodeType !== 1) return false;
    const big = cand.classList?.contains("hr-divider") || cand.classList?.contains("daybreak") || cand.classList?.contains("scrap") || cand.classList?.contains("sec-wrap") || cand.tagName === "TABLE";
    if (big) {
      // 반대편: 지금 줄이 비었나
      let other = dir === "back" ? (node.nodeType === 3 ? (off >= node.nodeValue.length ? node.nextSibling : null) : node.childNodes[off]) : (node.nodeType === 3 ? (off === 0 ? node.previousSibling : null) : node.childNodes[off - 1]);
      const curTxt = node.nodeType === 3 ? node.nodeValue.replace(/[\s\u00a0\u200b]/g, "") : "";
      if (node.nodeType === 3 && curTxt) other = "text";
      if (node.nodeType === 3 && !curTxt && !other) other = dir === "back" ? node.nextSibling : node.previousSibling;
      while (other && other !== "text" && other.nodeType === 3 && !other.nodeValue.replace(/[\s\u00a0\u200b]/g, "")) other = dir === "back" ? other.nextSibling : other.previousSibling;
      // 접기·선 두 개 사이에 낀 빈 줄 → 그 줄만 지움 (붙이기)
      if (other && other !== "text" && other.nodeType === 1 && bigEl(other) && node.nodeType === 3 && !curTxt) { node.remove(); onInput(); return true; }
      if (other && other !== "text" && other.nodeType === 1 && other.tagName === "BR") {
        other.remove();
        const rr = document.createRange(); if (dir === "back") rr.setStartAfter(cand); else rr.setStartBefore(cand); rr.collapse(true); const ss = window.getSelection(); ss.removeAllRanges(); ss.addRange(rr); savedSel.current = rr.cloneRange();
        onInput(); return true;
      }
      cand.classList.add("flash"); setTimeout(() => cand.classList.remove("flash"), 1200);
      askRemove(cand);
      return true;
    }
    if (cand.tagName === "BR") { cand.remove(); onInput(); return true; }
    if (/^(DIV|P)$/.test(cand.tagName) && !cand.className && !(cand.textContent || "").replace(/[\s\u200b\u00a0]/g, "") && !cand.querySelector("[data-anchor],img")) { cand.remove(); onInput(); return true; }
    const anc = cand.getAttribute?.("data-anchor");
    if (anc && cand.getAttribute("contenteditable") === "false") { cand.remove(); onInput(); return true; }
    return false;
  };
  const onEditorKeyDown = (e) => {
    if (acRef.current) { const a = acRef.current; if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); setAc({ ...a, idx: (a.idx + (e.key === "ArrowDown" ? 1 : a.items.length - 1)) % a.items.length }); return; } if ((e.key === "Enter" || e.key === "Tab") && !e.isComposing) { e.preventDefault(); pickAc(a.items[a.idx]); return; } if (e.key === "Escape") { e.preventDefault(); setAc(null); return; } }
    if (e.key === "Tab" && !cellAtCaret()) { const sl = window.getSelection(); if (sl?.rangeCount) { const ls = lineStartRange(sl.getRangeAt(0).cloneRange()); let n = ls && ls.startContainer.nodeType === 1 ? ls.startContainer.childNodes[ls.startOffset] : null; while (n && n.nodeType === 3 && !n.nodeValue.replace(/[\s\u200b]/g, "")) n = n.nextSibling; if (n && n.nodeType === 1 && n.classList?.contains("md-ul")) { e.preventDefault(); const v = Math.max(0, Math.min(4, (+n.getAttribute("data-ind") || 0) + (e.shiftKey ? -1 : 1))); n.setAttribute("data-ind", String(v)); onInput(); return; } } }
    if (e.key === "Tab") { const c = cellAtCaret(); if (c) { e.preventDefault(); const t = c.closest("table"); const cells = [...t.querySelectorAll("td,th")]; let i = cells.indexOf(c) + (e.shiftKey ? -1 : 1); if (i >= cells.length) { tableAct(c, "rowBelow"); return; } if (i >= 0) putCaretIn(cells[i]); return; } }
    if ((e.key === "Backspace" || e.key === "Delete") && !e.isComposing) {
      if (guardRangeDelete()) { e.preventDefault(); return; }
      if (e.key === "Backspace") { const sl = window.getSelection(); if (sl?.rangeCount && sl.isCollapsed) { const r = sl.getRangeAt(0); let c = r.startContainer, o = r.startOffset; let prev = null; if (c.nodeType === 3) { if (o <= 1 && !c.nodeValue.slice(0, o).replace(/[ \u00a0]/g, "")) prev = c.previousSibling; } else prev = c.childNodes[o - 1]; if (prev && prev.nodeType === 1 && prev.classList?.contains("md-mk")) { e.preventDefault(); const nx = prev.nextSibling; if (nx && nx.nodeType === 3 && /^[ \u00a0]/.test(nx.nodeValue)) { nx.nodeValue = nx.nodeValue.slice(1); } const rr = document.createRange(); rr.setStartBefore(prev); rr.collapse(true); prev.remove(); sl.removeAllRanges(); sl.addRange(rr); onInput(); return; } } }
      if (removeAdjacentDivider(e.key === "Backspace" ? "back" : "fwd")) { e.preventDefault(); return; }
      if (e.key === "Backspace" && deleteChipBefore()) { e.preventDefault(); return; }
    }
    if (e.key === "Enter" && !e.isComposing && e.keyCode !== 229) { if (doEnter()) { e.preventDefault(); return; } }
    // 태그/사람/북마크 끝에서 Space → 탈출
    if (e.key === " " && !e.isComposing) {
      const inline = caretInAnchor(["tag", "person", "bookmark"]);
      if (inline && caretAtEndOf(inline)) { e.preventDefault(); caretOutAfter(inline); document.execCommand("insertText", false, " "); onInput(); return; }
    }
    // 인라인 생성(#@)은 onInput의 checkInline에서 처리 (모바일 IME 대응)
  };
  // 모바일/IME: Enter가 keydown으로 안 잡힐 때 beforeinput으로 보강
  // 드래그로 📎·표·블럭에 반쯤 걸친 지우기: 걸친 덩어리는 남기고 바깥만 지움. 처리하면 true
  const guardRangeDelete = () => {
    const sl = window.getSelection(); if (!sl?.rangeCount || sl.isCollapsed) return false;
    const r = sl.getRangeAt(0); if (!ed.current?.contains(r.commonAncestorContainer)) return false;
    const box = (n) => (n.nodeType === 1 ? n : n.parentElement)?.closest?.('.scrap, .sec-wrap, table, [data-anchor="block"]');
    const a = box(r.startContainer), z = box(r.endContainer); if (a === z) return false;
    if (z && !(a && a.contains(z))) r.setEndBefore(z);
    if (a && !(z && z.contains(a))) r.setStartAfter(a);
    if (r.collapsed === false) r.deleteContents(); r.collapse(true); sl.removeAllRanges(); sl.addRange(r); savedSel.current = r.cloneRange();
    onInput(); flash("📎·표·블럭은 반쯤 걸치면 안 지워요 · 통째로 고르면 지워져요"); return true;
  };
  const delRef = useRef(null); delRef.current = { guard: guardRangeDelete, adj: removeAdjacentDivider, chip: deleteChipBefore };
  useEffect(() => { const e0 = ed.current; if (!e0) return; const h = (ev) => { const t = ev.inputType || ""; if (!/^delete/.test(t)) return; ev.__mmmDel = true; const D = delRef.current; if (D.guard()) { ev.preventDefault(); return; } if (t === "deleteContentBackward" || t === "deleteContentForward") { if (D.adj(t === "deleteContentBackward" ? "back" : "fwd")) { ev.preventDefault(); return; } if (t === "deleteContentBackward" && D.chip?.()) ev.preventDefault(); } }; e0.addEventListener("beforeinput", h); return () => e0.removeEventListener("beforeinput", h); }, [ready]); // eslint-disable-line
  // 메뉴: 불릿·번호·인용 (여러 줄이면 줄마다, 이미 있으면 떼기) · 코드
  const lineStartsIn = (r0) => {
    const out = []; const seen = new Set(); const key = (c, o) => { const n = c.nodeType === 1 ? c.childNodes[o] || c : c; if (!n.__mmk) n.__mmk = Math.random().toString(36).slice(2); return n.__mmk + ":" + (c.nodeType === 1 ? "e" : o); };
    const add = (rr) => { const ls = lineStartRange(rr); if (!ls) return; const k = key(ls.startContainer, ls.startOffset); if (seen.has(k)) return; seen.add(k); out.push([ls.startContainer, ls.startOffset]); };
    add(r0.cloneRange());
    if (!r0.collapsed) { const tw = document.createTreeWalker(ed.current, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT, { acceptNode: (n) => (n.nodeType === 1 ? (n.getAttribute?.("contenteditable") === "false" ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_SKIP) : (n.nodeValue.replace(/[\s\u200b\u00a0]/g, "") ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_SKIP)) }); let n; while ((n = tw.nextNode())) { if (!r0.intersectsNode(n)) continue; if (n.parentElement?.closest('[contenteditable="false"]') && n.nodeType === 3) continue; const rr = document.createRange(); if (n.nodeType === 3) rr.setStart(n, 0); else rr.setStartBefore(n); rr.collapse(true); add(rr); } }
    return out;
  };
  const actList = (kind, ckType = "") => {
    ed.current?.focus(); const sl0 = window.getSelection(); let r0 = (sl0?.rangeCount && ed.current.contains(sl0.anchorNode)) ? sl0.getRangeAt(0).cloneRange() : restoreSel(); if (!r0) { flash("넣을 자리를 먼저 눌러주세요"); return; }
    if (kind === "code") {
      if (r0.collapsed) { const c = document.createElement("code"); c.className = "md-code"; c.textContent = "코드"; r0.insertNode(c); const rr = document.createRange(); rr.selectNodeContents(c); sl0.removeAllRanges(); sl0.addRange(rr); onInput(); return; }
      try { const c = document.createElement("code"); c.className = "md-code"; c.appendChild(r0.extractContents()); r0.insertNode(c); onInput(); } catch { flash("한 줄 안에서만 코드로 바꿀 수 있어요"); } return;
    }
    const pts = lineStartsIn(r0);
    const firstMk = (c, o) => { let n = c.nodeType === 1 ? c.childNodes[o] : null; while (n && n.nodeType === 3 && !n.nodeValue.replace(/[\s\u200b]/g, "")) n = n.nextSibling; return n; };
    const has = (c, o) => { const n = c.nodeType === 1 ? firstMk(c, o) : (c.nodeType === 3 && !c.nodeValue.slice(o).trim() ? c.nextSibling : null); if (kind === "ck") return !!(n && n.nodeType === 1 && n.getAttribute?.("data-anchor") === "check"); if (kind === "ol") { const t = c.nodeType === 3 ? c.nodeValue.slice(o) : (n && n.nodeType === 3 ? n.nodeValue : ""); return /^\d{1,3}[.)] /.test(t); } return !!(n && n.nodeType === 1 && n.classList?.contains("md-" + (kind === "ul" ? "ul" : "q"))); };
    const remove = pts.length && has(pts[0][0], pts[0][1]);
    pts.slice().reverse().forEach(([c, o], ri) => {
      const i = pts.length - 1 - ri;
      if (remove) {
        if (kind === "ol") { const tn = c.nodeType === 3 ? c : firstMk(c, o); if (tn && tn.nodeType === 3) tn.nodeValue = tn.nodeValue.replace(/^\s*\d{1,3}[.)] /, ""); return; }
        if (kind === "ck") { const n = firstMk(c, o); if (n && n.nodeType === 1 && n.getAttribute?.("data-anchor") === "check") { const nx = n.nextSibling; n.remove(); if (nx && nx.nodeType === 3) nx.nodeValue = nx.nodeValue.replace(/^ /, ""); } return; }
        const n = firstMk(c, o); if (n && n.nodeType === 1 && n.classList?.contains("md-mk")) { const nx = n.nextSibling; n.remove(); if (nx && nx.nodeType === 3) nx.nodeValue = nx.nodeValue.replace(/^ /, ""); }
        return;
      }
      if (has(c, o)) return;
      const r = document.createRange(); r.setStart(c, o); r.collapse(true);
      if (kind === "ck") { const chip = buildChip("check", "todo", { "data-created": nowStamp(), "data-done": "0", "data-checked": "", ...(ckType ? { "data-ck": ckType } : {}) }); renderCheckChip(chip); const sp = document.createTextNode(" "); r.insertNode(sp); r.insertNode(chip); return; }
      if (kind === "ol") r.insertNode(document.createTextNode(`${i + 1}. `));
      else { const tx = document.createTextNode(" "); r.insertNode(tx); r.insertNode(mkSpan(kind === "ul" ? "ul" : "q")); }
    });
    onInput(); flash(remove ? "목록 표시 뗐어요" : pts.length > 1 ? `${pts.length}줄에 붙였어요` : "Enter 치면 다음 줄도 이어져요");
  };
  const indentLines = (d) => {
    ed.current?.focus(); const sl0 = window.getSelection(); const r0 = (sl0?.rangeCount && ed.current.contains(sl0.anchorNode)) ? sl0.getRangeAt(0).cloneRange() : restoreSel(); if (!r0) return;
    const pts = lineStartsIn(r0);
    pts.slice().reverse().forEach(([c, o]) => {
      let n = c.nodeType === 1 ? c.childNodes[o] : null; while (n && n.nodeType === 3 && !n.nodeValue.replace(/[\s\u200b]/g, "")) n = n.nextSibling;
      if (n && n.nodeType === 1 && (n.classList?.contains("md-ul") || n.classList?.contains("md-ind"))) { const v = Math.max(0, Math.min(6, (+n.getAttribute("data-ind") || 0) + d)); if (v === 0 && n.classList.contains("md-ind")) n.remove(); else n.setAttribute("data-ind", String(Math.min(v, n.classList.contains("md-ul") ? 4 : 6))); return; }
      if (d > 0) { const sp = document.createElement("span"); sp.className = "md-ind"; sp.setAttribute("data-ind", "1"); sp.setAttribute("contenteditable", "false"); const r = document.createRange(); r.setStart(c, o); r.collapse(true); r.insertNode(sp); }
    });
    onInput();
  };
  const mkSpan = (k, ind = 0) => { const sp = document.createElement("span"); sp.className = "md-mk md-" + k; sp.setAttribute("contenteditable", "false"); if (k === "ul") sp.setAttribute("data-ind", String(ind)); sp.textContent = k === "q" ? "▍" : "•"; return sp; };
  const onBeforeInput = (e) => {
    if (e.inputType === "insertText" && e.data === " ") { const sl = window.getSelection(); if (sl?.rangeCount && sl.isCollapsed && !(sl.anchorNode?.nodeType === 1 ? sl.anchorNode : sl.anchorNode?.parentElement)?.closest?.("td,th,.scrap-tags")) { const r = sl.getRangeAt(0); const ls = lineStartRange(r.cloneRange()); if (ls) { const pre = document.createRange(); pre.setStart(ls.startContainer, ls.startOffset); pre.setEnd(r.startContainer, r.startOffset); const t = pre.toString().replace(/\u200b/g, ""); const mm = t.match(/^(\s*)([-*>])$/); if (mm) { e.preventDefault(); pre.deleteContents(); const sp = mkSpan(mm[2] === ">" ? "q" : "ul", Math.floor(mm[1].length / 2)); pre.insertNode(sp); const sp2 = document.createTextNode(" "); sp.after(sp2); const r2 = document.createRange(); r2.setStart(sp2, 1); r2.collapse(true); sl.removeAllRanges(); sl.addRange(r2); savedSel.current = r2.cloneRange(); onInput(); return; } } } }
    if (e.inputType === "insertText" && /^[@#]/.test(e.data || "")) {
      const sl = window.getSelection(); const an = sl?.anchorNode; const chip = an && (an.nodeType === 3 ? an.parentElement : an)?.closest?.('[data-anchor="tag"],[data-anchor="person"]');
      if (chip && ed.current?.contains(chip) && sl.isCollapsed) {
        const rr = document.createRange(); rr.selectNodeContents(chip); rr.setEnd(sl.anchorNode, sl.anchorOffset); const k = rr.toString().length; const L = (chip.textContent || "").length;
        if (k < L) { e.preventDefault(); if (k === 0) { const r2 = document.createRange(); r2.setStartBefore(chip); r2.collapse(true); sl.removeAllRanges(); sl.addRange(r2); document.execCommand("insertText", false, e.data + " "); const r3 = sl.getRangeAt(0); r3.setStart(r3.startContainer, Math.max(0, r3.startOffset - 1)); r3.collapse(true); sl.removeAllRanges(); sl.addRange(r3); } else { caretOutAfter(chip); document.execCommand("insertText", false, " " + e.data); } onInput(); return; }
      }
    }
    if (e.inputType === "insertParagraph" || e.inputType === "insertLineBreak") {
      if (doEnter()) e.preventDefault();
    }
    if ((e.inputType === "deleteContentBackward" || e.inputType === "deleteContentForward") && !e.nativeEvent?.__mmmDel) {
      if (removeAdjacentDivider(e.inputType === "deleteContentBackward" ? "back" : "fwd")) { e.preventDefault(); return; }
      if (e.inputType === "deleteContentBackward" && deleteChipBefore()) e.preventDefault();
    }
  };

  // ── 길게 누르기(롱프레스) → 앵커 설정 메뉴 (모바일) ──
  const longPressTimer = useRef(null);
  const longPressPos = useRef(null);
  const openAnchorMenu = (el, pos) => {
    const type = el.getAttribute("data-anchor");
    const id = el.getAttribute("data-id");
    const label = el.getAttribute("data-label");
    const rect = el.getBoundingClientRect();
    let info = null;
    if (type === "tag" || type === "person") {
      const occ = index.filter((a) => a.type === type && a.label === label);
      info = { count: occ.length, recent: occ.slice(-3).reverse().map((a) => (a.note || a.context || a.snippet || "").trim()).filter(Boolean) };
      if (type === "tag") { info.desc = tagMeta[label]?.desc || ""; info.relations = tagMeta[label]?.relations || []; }
      if (type === "person") { const pp = people.find((p) => p.name === label); info.kind = pp?.kind; info.fields = pp?.fields || {}; }
    }
    setAnchorMenu({ id, type, label, info, x: pos?.x ?? rect.left, y: pos?.y ?? rect.bottom + 4 });
  };
  const anchorMenuEdit = (m) => {
    setAnchorMenu(null);
    if (m.type === "block") openBlockEditor(m.id);
    else if (m.type === "tag") openMeta("tag", m.label);
    else if (m.type === "person") openMeta("person", m.label);
    else if (m.type === "bookmark") openBookmarkEdit(m.id);
    else if (m.type === "link") openLinkEdit(m.id);
    else if (m.type === "period") openPeriodEdit(m.id);
    else if (m.type === "mood") { const a = index.find((x) => x.id === m.id); if (a) openMoodEdit(a); }
    else if (m.type === "ts") { jump(m.id); }
  };
  // ── 포인터: 태그·사람 좌우드래그 재배치 + 롱프레스 메뉴 (마우스·터치 통합) ──
  // PC: 앵커를 집어 좌우로 끌면 재배치. 폰: 꾹 눌러(480ms) 집은 뒤 좌우 끌면 재배치, 안 끌고 떼면 설정 메뉴.
  const reRef = useRef(null);
  const isWS = (n) => n && n.nodeType === 3 && !n.nodeValue.replace(/[\s ]/g, "");
  const isReord = (n) => n && n.nodeType === 1 && (n.getAttribute?.("data-anchor") === "tag" || n.getAttribute?.("data-anchor") === "person");
  const collectRun = (el) => {
    const anchors = [el];
    let p = el.previousSibling;
    while (p) { if (isWS(p)) { p = p.previousSibling; continue; } if (isReord(p)) { anchors.unshift(p); p = p.previousSibling; continue; } break; }
    let n = el.nextSibling;
    while (n) { if (isWS(n)) { n = n.nextSibling; continue; } if (isReord(n)) { anchors.push(n); n = n.nextSibling; continue; } break; }
    return anchors;
  };
  const rebuildRun = (R, order) => {
    const parent = R.parent; if (!parent) return;
    const first = R.run[0], last = R.run[R.run.length - 1];
    const beforeRef = first.previousSibling;
    const between = []; let c = first;
    while (c) { between.push(c); if (c === last) break; c = c.nextSibling; }
    const anchorNext = (() => { let x = last.nextSibling; return x; })();
    between.forEach((n) => n.remove());
    const frag = document.createDocumentFragment();
    order.forEach((a, i) => { if (i > 0) frag.appendChild(document.createTextNode(" ")); frag.appendChild(a); });
    parent.insertBefore(frag, beforeRef ? beforeRef.nextSibling : parent.firstChild);
  };
  const sameOrder = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);
  const applyReorder = (R, x) => {
    const others = R.run.filter((a) => a !== R.el);
    let idx = 0; others.forEach((a) => { const r = a.getBoundingClientRect(); if (x > r.left + r.width / 2) idx++; });
    const order = [...others]; order.splice(idx, 0, R.el);
    if (sameOrder(order, R.run)) return;
    rebuildRun(R, order); R.run = order;
  };
  const onPointerDown = (e) => {
    let t = e.target.closest?.("[data-anchor]");
    let isHl = false;
    if (!t) { const hl = e.target.closest?.("[data-hl]"); if (hl) { t = hl; isHl = true; } }
    if (!t) { reRef.current = null; return; }
    const type = isHl ? "hl" : t.getAttribute("data-anchor");
    // 블럭 자체를 누른 경우(= 블럭 안 일반 텍스트) → 아무것도 하지 않음. 네이티브 선택·복사·붙여넣기 그대로. 설정은 ⚙.
    if (type === "block") { reRef.current = null; return; }
    const R = { el: t, type, startX: e.clientX, startY: e.clientY, armed: e.pointerType === "mouse", active: false, moved: false, holdMenu: false, pointerId: e.pointerId, timer: null };
    if (e.pointerType !== "mouse") {
      R.timer = setTimeout(() => { if (reRef.current !== R) return; R.armed = true; R.holdMenu = true; if (navigator.vibrate) try { navigator.vibrate(15); } catch {} }, 480);
    }
    reRef.current = R;
  };
  const onPointerMove = (e) => {
    const R = reRef.current; if (!R) return;
    const dx = e.clientX - R.startX, dy = e.clientY - R.startY;
    if (e.pointerType === "mouse" && !R.armed) {
      if ((R.type === "tag" || R.type === "person") && Math.abs(dx) > 6 && Math.abs(dx) > Math.abs(dy)) R.armed = true; else return;
    }
    if (!R.armed) { if (Math.abs(dx) > 10 || Math.abs(dy) > 10) { if (R.timer) { clearTimeout(R.timer); R.timer = null; } reRef.current = null; } return; }
    if (R.type !== "tag" && R.type !== "person") return;
    if (!R.active) {
      if (Math.abs(dx) < 6) return;
      R.active = true; R.el.classList.add("re-drag");
      ed.current?.classList.add("reordering");
      try { ed.current.setPointerCapture(e.pointerId); } catch {}
    }
    R.moved = true; R.holdMenu = false; R.lastX = e.clientX; R.lastY = e.clientY;
    if (e.cancelable) e.preventDefault();
    showDropHint(e.clientX, e.clientY);
  };
  // 드롭 위치 힌트(얇은 세로선)
  const dropHintRef = useRef(null);
  const showDropHint = (x, y) => {
    let node, off;
    if (document.caretRangeFromPoint) { const rr = document.caretRangeFromPoint(x, y); if (!rr) return; node = rr.startContainer; off = rr.startOffset; }
    else if (document.caretPositionFromPoint) { const c = document.caretPositionFromPoint(x, y); if (!c) return; node = c.offsetNode; off = c.offset; }
    else return;
    if (!ed.current?.contains(node)) return;
    try { const r = document.createRange(); r.setStart(node, off); r.collapse(true); const rect = r.getBoundingClientRect(); const er = ed.current.getBoundingClientRect(); if (dropHintRef.current) { dropHintRef.current.style.display = "block"; dropHintRef.current.style.left = (rect.left - er.left) + "px"; dropHintRef.current.style.top = (rect.top - er.top + ed.current.scrollTop) + "px"; dropHintRef.current.style.height = (rect.height || 18) + "px"; } } catch {}
  };
  // 포인터 위치의 캐럿으로 드래그 중인 앵커를 자유 이동 (떨어져 있어도 어디든)
  const freeMove = (R, x, y) => {
    let node, off;
    if (document.caretRangeFromPoint) { const rr = document.caretRangeFromPoint(x, y); if (!rr) return; node = rr.startContainer; off = rr.startOffset; }
    else if (document.caretPositionFromPoint) { const c = document.caretPositionFromPoint(x, y); if (!c) return; node = c.offsetNode; off = c.offset; }
    else return;
    if (!ed.current || !ed.current.contains(node)) return;
    if (R.el.contains(node)) return;
    const host = node.nodeType === 1 ? node : node.parentNode;
    const chip = host?.closest?.('[data-anchor],[contenteditable="false"]');
    const range = document.createRange();
    if (chip && chip !== R.el && ed.current.contains(chip)) {
      // 다른 칩 안이면 그 칩의 좌/우 중 가까운 쪽에
      const cr = chip.getBoundingClientRect();
      if (x < cr.left + cr.width / 2) range.setStartBefore(chip); else range.setStartAfter(chip);
    } else { try { range.setStart(node, off); } catch { return; } }
    range.collapse(true);
    try { range.insertNode(R.el); } catch {}
  };
  const ensureSpaceAround = (el) => {
    const prev = el.previousSibling, next = el.nextSibling;
    if (prev && prev.nodeType === 3 && !/[\s ]$/.test(prev.nodeValue)) el.before(document.createTextNode(" "));
    if (next && next.nodeType === 3 && !/^[\s ]/.test(next.nodeValue)) el.after(document.createTextNode(" "));
    if (!next) el.after(document.createTextNode(" "));
  };
  const onPointerUp = () => {
    const R = reRef.current; if (!R) return;
    if (R.timer) clearTimeout(R.timer);
    if (R.active) { if (dropHintRef.current) dropHintRef.current.style.display = "none"; freeMove(R, R.lastX, R.lastY); R.el.classList.remove("re-drag"); ed.current?.classList.remove("reordering"); ensureSpaceAround(R.el); onInput(); flash("이동함"); }
    else if (R.holdMenu && !R.moved) { const selNow = window.getSelection(); if (R.type === "hl") { if (!selNow || selNow.isCollapsed) { const rc = R.el.getBoundingClientRect(); setHlTip({ at: Date.now(), id: ensureHlId(R.el), x: Math.min(rc.left, window.innerWidth - 150), y: rc.top }); } } else openAnchorMenu(R.el, { x: R.startX, y: R.el.getBoundingClientRect().bottom + 4 }); }
    reRef.current = null;
  };

  // ── 선 체계 ──────────────────────────────────────────
  // *** 점선(요소, dashed) · ___ 중요선(구획, bold) · - - - 물결선(작업중, wave) · --- 실선(예전) · === → 중요선
  // 선은 항상 아래를 설명한다: 이름·태그·시각·상태가 다음 선까지의 구간에 적용
  const divStyleOf = (tok) => tok[0] === "*" ? "dashed" : tok[0] === "_" ? "bold" : /^- -/.test(tok) ? "wave" : tok[0] === "=" ? "bold" : "solid";
  const DIV_TOK = /^(\*{3,}|_{3,}|(?:- ){2,}-|-{3,}|={3,})(?:\s+([\s\S]*))?$/;
  const parseLineRest = (rest) => {
    let time = "";
    rest = (rest || "").replace(/\s*◷\s?(\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2})\s*/, (_, t) => { time = t; return " "; });
    const tags = [];
    rest = rest.replace(/(^|\s)#\[([^\]]+)\]/g, (_, p1, t) => { tags.push(t); return " "; }).replace(/(^|\s)#([^\s#]+)/g, (_, p1, t) => { tags.push(t); return " "; });
    return { name: rest.replace(/\s+/g, " ").trim(), tags, time };
  };
  const isSecBoundary = (x) => x && x.nodeType === 1 && (x.classList?.contains("daybreak") || (x.classList?.contains("hr-divider") && /^(bold|double)$/.test(x.getAttribute("data-hrstyle") || "")));
  const isElemBoundary = (x) => x && x.nodeType === 1 && (x.classList?.contains("daybreak") || x.classList?.contains("hr-divider"));
  // 선 라벨(이름 · #태그 · 시각 · 역링크 수)을 속성으로 그려줌
  const renderHr = (hr, backrefs) => {
    const nm = hr.getAttribute("data-name") || "";
    const tags = (hr.getAttribute("data-tags") || "").split(" ").filter(Boolean);
    const tm = hr.getAttribute("data-time") || "";
    const no = hr.getAttribute("data-no") || "";
    // 숙성: 물결선(작업중)이 며칠째인지
    let age = "";
    if ((hr.getAttribute("data-hrstyle") || "") === "wave") { const m = (tm || "").match(/^(\d{4})-(\d{2})-(\d{2})/); if (m) { const d0 = new Date(+m[1], +m[2] - 1, +m[3]); const t = new Date(); const dd = Math.floor((new Date(t.getFullYear(), t.getMonth(), t.getDate()) - d0) / 86400000); if (dd >= 1) { age = `〰 ${dd}일째`; hr.setAttribute("data-age", dd >= 14 ? "3" : dd >= 7 ? "2" : "1"); } else hr.removeAttribute("data-age"); } } else hr.removeAttribute("data-age");
    let auto = "";
    if (!nm && !tags.length) { const got = []; let y = hr.nextSibling; while (y && !isElemBoundary(y)) { if (y.nodeType === 1) { const L = y.getAttribute?.("data-anchor") === "tag" ? [y] : [...(y.querySelectorAll?.('[data-anchor="tag"]') || [])]; L.forEach((c) => { const l = c.getAttribute("data-label"); if (l && !got.includes(l)) got.push(l); }); } y = y.nextSibling; } auto = got.slice(0, 3).map((t) => "#" + t).join(" ") + (got.length > 3 ? ` +${got.length - 3}` : ""); }
    const parts = [no ? "№" + no : "", nm, tags.map((t) => "#" + t).join(" "), auto, age, tm && !age ? "◷ " + tm.slice(5) : "", backrefs ? "↩" + backrefs : ""].filter(Boolean);
    if (parts.length) hr.setAttribute("data-lbl", parts.join("  ·  ")); else hr.removeAttribute("data-lbl");
    if (!hr.getAttribute("data-id")) hr.setAttribute("data-id", uid());
  };
  // >>N 앵커: 하루(날짜선 사이) 안에서 선마다 번호. >>3 = 그날 3번, >>1216.3 / >>20261216.3 = 다른 날
  const lineNoMap = useRef({});
  const RES_RE = />>(\d{8}\.\d+|\d{4}\.\d+|\d+)(?![\d.])/g;
  const dayOfNode = (node) => { let day = ""; const all = ed.current ? [...ed.current.querySelectorAll(".daybreak")] : []; for (const d of all) { if (d.compareDocumentPosition(node) & Node.DOCUMENT_POSITION_FOLLOWING) day = (d.getAttribute("data-date") || "").replace(/-/g, ""); else break; } return day; };
  const resolveRef = (ref, fromNode) => {
    const m = String(ref).match(/^(?:(\d{8})|(\d{4}))?\.?(\d+)$/) || String(ref).match(/^(\d+)$/);
    let day = "", n = "";
    if (/^\d+$/.test(ref)) { day = dayOfNode(fromNode); n = ref; }
    else { const [a, b] = ref.split("."); n = b; if (a.length === 8) day = a; else { const base = dayOfNode(fromNode) || nowStamp().slice(0, 10).replace(/-/g, ""); day = base.slice(0, 4) + a; } }
    return lineNoMap.current[day + "." + n] || null;
  };
  const wrapResRefs = () => {
    const root = ed.current; if (!root) return;
    root.querySelectorAll("span.res-ref").forEach((sp) => { const t = sp.textContent || ""; RES_RE.lastIndex = 0; const m = RES_RE.exec(t); if (!m || m[0] !== t) { sp.replaceWith(document.createTextNode(t)); } });
    const sel = window.getSelection(); const caretNode = sel && sel.rangeCount ? sel.anchorNode : null;
    const tw = document.createTreeWalker(root, NodeFilter.SHOW_TEXT); const todo = []; let x;
    while ((x = tw.nextNode())) { if (x === caretNode) continue; if (x.parentElement?.closest?.('[contenteditable="false"], span.res-ref')) continue; if (x.nodeValue.includes(">>")) { RES_RE.lastIndex = 0; if (RES_RE.test(x.nodeValue)) todo.push(x); } }
    todo.forEach((tn) => {
      const t = tn.nodeValue; const frag = document.createDocumentFragment(); let last = 0; RES_RE.lastIndex = 0; let m;
      while ((m = RES_RE.exec(t))) { if (m.index > last) frag.appendChild(document.createTextNode(t.slice(last, m.index))); const sp = document.createElement("span"); sp.className = "res-ref"; sp.textContent = m[0]; frag.appendChild(sp); last = m.index + m[0].length; }
      if (last < t.length) frag.appendChild(document.createTextNode(t.slice(last)));
      tn.replaceWith(frag);
    });
  };
  const refreshLines = () => {
    if (!ed.current) return;
    { const P = []; pinEls.current = []; ed.current.querySelectorAll("hr.hr-divider").forEach((h) => { const nm = h.getAttribute("data-name") || ""; if (!nm.startsWith("📌")) return; let t = ""; for (let x = h.nextSibling; x && t.length < 400; x = x.nextSibling) { if (x.nodeType === 1 && (x.classList?.contains("hr-divider") || x.classList?.contains("daybreak"))) break; t += x.nodeType === 1 && x.tagName === "BR" ? "\n" : (x.textContent || ""); } pinEls.current.push(h); P.push({ i: P.length, name: nm.replace(/^📌\s*/, "") || "고정", time: h.getAttribute("data-time") || "", tags: (h.getAttribute("data-tags") || "").split(" ").filter(Boolean), body: t.replace(/[\u200b\u2060-\u2064]/g, "").replace(/\n{2,}/g, "\n").trim() }); }); const k = JSON.stringify(P); if (k !== pinKey.current) { pinKey.current = k; setPins(P); } }
    const refs = {};
    ed.current.querySelectorAll('[data-anchor="wikilink"]').forEach((w) => { const l = w.getAttribute("data-label") || ""; refs[l] = (refs[l] || 0) + 1; });
    // 번호 매기기
    const map = {}; let day = "", n = 0;
    ed.current.querySelectorAll(".daybreak, hr.hr-divider").forEach((x) => { if (x.classList.contains("daybreak")) { day = (x.getAttribute("data-date") || "").replace(/-/g, ""); n = 0; return; } n++; x.setAttribute("data-no", String(n)); map[day + "." + n] = x; });
    lineNoMap.current = map;
    wrapResRefs();
    const back = {};
    ed.current.querySelectorAll("span.res-ref").forEach((sp) => { const hr = resolveRef((sp.textContent || "").slice(2), sp); if (hr) { const id = hr.getAttribute("data-id"); back[id] = (back[id] || 0) + 1; sp.removeAttribute("data-broken"); } else sp.setAttribute("data-broken", "1"); });
    ed.current.querySelectorAll("hr.hr-divider").forEach((hr) => renderHr(hr, (refs[hr.getAttribute("data-name") || ""] || 0) + (back[hr.getAttribute("data-id")] || 0)));
  };
  const makeDivider = (style = "solid", attrs = {}) => {
    const hr = document.createElement("hr");
    hr.className = "hr-divider";
    hr.setAttribute("data-hrstyle", style);
    hr.setAttribute("contenteditable", "false");
    hr.setAttribute("data-id", uid());
    if (attrs.name) hr.setAttribute("data-name", attrs.name);
    if (attrs.tags && attrs.tags.length) hr.setAttribute("data-tags", attrs.tags.join(" "));
    const tm = attrs.time || (lineTime ? nowStamp() : "");
    if (tm) hr.setAttribute("data-time", tm);
    renderHr(hr, 0);
    return hr;
  };
  // 물결선(작업중) 구간을 고치면 기록 줄의 "✎ 마지막 편집"을 갱신. 닫힌(점선 등) 뒤엔 안 건드림
  const waveTouchRef = useRef(null); const waveLast = useRef("");
  waveTouchRef.current = () => {
    const sl = window.getSelection(); const an = sl?.anchorNode; if (!an || !ed.current?.contains(an)) return;
    let top = an; while (top && top.parentNode !== ed.current) top = top.parentNode; if (!top) return;
    let x = top; while (x && !(x.nodeType === 1 && (x.classList?.contains("hr-divider") || x.classList?.contains("daybreak")))) x = x.previousSibling;
    if (!x || !x.classList.contains("hr-divider") || x.getAttribute("data-hrstyle") !== "wave") return;
    const stamp = nowStamp().slice(5, 16); const key = x.getAttribute("data-id") + stamp; if (waveLast.current === key) return; waveLast.current = key;
    let y = x.nextSibling, log = null, end = null; while (y && !isElemBoundary(y)) { if (y.nodeType === 1 && y.classList?.contains("wave-log")) log = y; end = y; y = y.nextSibling; }
    if (!log) {
      log = document.createElement("span"); log.className = "wave-log"; log.setAttribute("contenteditable", "false");
      const st = (x.getAttribute("data-time") || nowStamp()).slice(5, 16); log.setAttribute("data-log", "작업중 " + st);
      if (y) { const pv = y.previousSibling; if (pv && pv !== x && !(pv.nodeType === 1 && pv.tagName === "BR")) x.parentNode.insertBefore(document.createElement("br"), y); x.parentNode.insertBefore(log, y); x.parentNode.insertBefore(document.createElement("br"), y); }
      // 열린 구간(뒤에 선이 없음)이면 문서 맨 아래 대신 물결선 바로 밑에
      else { const br = document.createElement("br"); x.after(log); log.after(br); }
    }
    const v = (log.getAttribute("data-log") || ""); const segs = v.split(" → "); segs[segs.length - 1] = segs[segs.length - 1].replace(/\s*·\s*✎ \d\d-\d\d \d\d:\d\d$/, "") + " · ✎ " + stamp;
    const nv = segs.join(" → "); log.setAttribute("data-log", nv); log.textContent = "〰 " + nv;
  };
  // 물결선 상태 변경 기록: 그 요소의 맨 아래(다음 선 바로 위)에 한 줄로 쌓음
  const logLineChange = (hr, entry) => {
    const stamp = `${entry} ${nowStamp().slice(5, 16)}`;
    let x = hr.nextSibling, log = null;
    while (x && !isElemBoundary(x)) { if (x.nodeType === 1 && x.classList?.contains("wave-log")) log = x; x = x.nextSibling; }
    if (log) { const v = (log.getAttribute("data-log") || "") + " → " + stamp; log.setAttribute("data-log", v); log.textContent = "〰 " + v; return; }
    // 첫 기록: 물결선에서 벗어나는 경우 시작 시각(선의 시각)부터 적음
    const since = entry !== "작업중" && hr.getAttribute("data-time") ? `작업중 ${hr.getAttribute("data-time").slice(5, 16)} → ` : "";
    const span = document.createElement("span");
    span.className = "wave-log"; span.setAttribute("contenteditable", "false"); span.setAttribute("data-log", since + stamp); span.textContent = "〰 " + since + stamp;
    const parent = hr.parentNode;
    if (x) {
      const prev = x.previousSibling;
      if (prev && prev !== hr && !(prev.nodeType === 1 && prev.tagName === "BR")) parent.insertBefore(document.createElement("br"), x);
      parent.insertBefore(span, x);
    } else {
      // 뒤에 선이 없으면 문서 맨 아래 대신 선 바로 밑에
      hr.after(span); span.after(document.createElement("br"));
    }
  };
  const insertDivider = (style = "solid", attrs = {}) => {
    ed.current?.focus(); restoreSel();
    const hr = makeDivider(style, attrs);
    insertNodeAtCaret(hr, false);
    const br = document.createElement("br");
    hr.after(br);
    const s = window.getSelection(); const r = document.createRange();
    r.setStartAfter(br); r.collapse(true); s.removeAllRanges(); s.addRange(r); savedSel.current = r.cloneRange();
    if (style === "wave" && !hr.getAttribute("data-time")) { hr.setAttribute("data-time", nowStamp()); renderHr(hr, 0); } // 물결선은 시작 시각을 선에 남김
    onInput(); flash(style === "wave" ? "물결선 · 작업중" : style === "bold" ? "중요선" : style === "dashed" ? "점선" : "구분선");
  };
  // 현재 줄이 선 문법이면 선으로 치환: ***, ___, - - -, ---, === (+ 이름, #태그, ◷시각)
  const tryDivider = () => {
    const s = window.getSelection();
    if (!s.rangeCount) return false;
    const r = s.getRangeAt(0);
    if (!r.collapsed) return false;
    let node = r.startContainer, off = r.startOffset;
    if (node.nodeType === 1) { const c = node.childNodes[off - 1]; if (c && c.nodeType === 3) { node = c; off = c.nodeValue.length; } else if (c && c.nodeType === 1 && c.getAttribute("data-anchor") === "tag") { node = c; off = -1; } else return false; }
    // 커서 뒤에 같은 줄 내용이 남아 있으면 선으로 바꾸지 않음
    const after = node.nodeType === 3 && off >= 0 ? node.nodeValue.slice(off) : "";
    if (after.replace(/[\s ]/g, "")) return false;
    let nx = node.nextSibling;
    while (nx && nx.nodeType === 3 && !nx.nodeValue.replace(/[\s ]/g, "")) nx = nx.nextSibling;
    if (nx && !(nx.nodeType === 1 && nx.tagName === "BR")) return false;
    // 줄 시작까지 거꾸로: 글자와 태그만 허용
    const parts = []; let first = node, cut = 0;
    const pushNode = (n, upto) => {
      if (n.nodeType === 3) { const v = upto == null ? n.nodeValue : n.nodeValue.slice(0, upto); const k = v.lastIndexOf("\n"); if (k >= 0) { parts.unshift(v.slice(k + 1)); cut = k + 1; return "stop"; } parts.unshift(v); return "go"; }
      if (n.nodeType === 1 && n.getAttribute("data-anchor") === "tag") { const l = n.getAttribute("data-label") || ""; parts.unshift(/\s/.test(l) ? `#[${l}]` : `#${l}`); return "go"; }
      return "bad";
    };
    let st = pushNode(node, off >= 0 && node.nodeType === 3 ? off : null);
    if (st === "bad") return false;
    let p = node;
    while (st === "go") {
      const pv = p.previousSibling;
      if (!pv || (pv.nodeType === 1 && (pv.tagName === "BR" || isElemBoundary(pv)))) break;
      st = pushNode(pv, null); if (st === "bad") return false;
      p = pv; first = pv; if (st === "stop") break;
    }
    const lineText = parts.join("").replace(/ /g, " ").trim();
    const m = lineText.match(DIV_TOK);
    if (!m) return false;
    const style = divStyleOf(m[1]);
    const attrs = m[2] ? parseLineRest(m[2]) : {};
    const delRange = document.createRange();
    if (first.nodeType === 3) delRange.setStart(first, first === node ? cut : cut); else delRange.setStartBefore(first);
    if (node.nodeType === 3 && off >= 0) delRange.setEnd(node, off); else delRange.setEndAfter(node);
    delRange.deleteContents();
    s.removeAllRanges(); s.addRange(delRange); savedSel.current = delRange.cloneRange();
    insertDivider(style, attrs);
    return true;
  };
  // 이름 붙은 중요선 접기: 다음 중요선(또는 날짜선)까지를 감싸서 숨김
  const toggleSection = (hr) => {
    if (hr.getAttribute("data-folded") === "1") {
      const w = hr.nextSibling;
      if (w && w.nodeType === 1 && w.classList.contains("sec-wrap")) { while (w.firstChild) w.parentNode.insertBefore(w.firstChild, w); w.remove(); }
      hr.removeAttribute("data-folded");
    } else {
      const wrap = document.createElement("div"); wrap.className = "sec-wrap"; wrap.setAttribute("data-secfold", "1");
      let x = hr.nextSibling;
      const moving = [];
      while (x && !isSecBoundary(x)) { moving.push(x); x = x.nextSibling; }
      if (!moving.length) { flash("접을 내용이 없어요"); return; }
      hr.after(wrap); moving.forEach((n) => wrap.appendChild(n));
      hr.setAttribute("data-folded", "1");
    }
    onInput();
  };
  // 선 세기: 날짜선 3 > 중요선 2 > 나머지 1. 구간 = 선부터 같은 세기 이상 선 직전까지
  const lineRank = (x) => !x || x.nodeType !== 1 ? 0 : x.classList?.contains("daybreak") ? 3 : x.classList?.contains("hr-divider") ? (/^(bold|double)$/.test(x.getAttribute("data-hrstyle") || "") ? 2 : 1) : 0;
  const sectionOf = (hr) => { const rk = lineRank(hr); const out = [hr]; let x = hr.nextSibling; while (x && !(lineRank(x) >= rk)) { out.push(x); x = x.nextSibling; } return out; };
  const sectionTitle = (hr, nodes) => {
    const nm = hr.getAttribute("data-name"); if (nm) return nm;
    const h = document.createElement("div"); (nodes || sectionOf(hr)).slice(1).forEach((n) => { if (!(n.nodeType === 1 && n.classList?.contains("move-from"))) h.appendChild(n.cloneNode(true)); });
    const t = extractText(h, {}, null).split("\n").map((x) => x.trim()).find(Boolean) || "";
    return t.length > 24 ? t.slice(0, 24) + "…" : t || "이름 없는 구간";
  };
  const allLinesFor = (exceptHr) => [...(ed.current?.querySelectorAll("hr.hr-divider") || [])].filter((h) => h !== exceptHr && !(exceptHr && sectionOf(exceptHr).some((n) => n === h || (n.nodeType === 1 && n.contains(h))))).map((h) => ({ id: h.getAttribute("data-id"), label: ({ dashed: "┄ ", bold: "━ ", double: "━ ", wave: "〰 ", solid: "─ " }[h.getAttribute("data-hrstyle") || "solid"] || "") + sectionTitle(h) + (h.getAttribute("data-time") ? " · " + h.getAttribute("data-time").slice(5, 10) : "") }));
  const moveSection = (hrId, targetId, mode = "move") => {
    const root = ed.current; const hr = root?.querySelector(`hr[data-id="${hrId}"]`); if (!hr) return;
    if (hr.getAttribute("data-folded") === "1") toggleSection(hr);
    if (mode === "copy") return copySection(hr, targetId);
    const nodes = sectionOf(hr);
    const title = sectionTitle(hr, nodes);
    const day = nowStamp().slice(0, 10);
    let anchor = null; // 이 노드 뒤에 붙임 (null = 맨 아래)
    if (targetId) {
      const t = root.querySelector(`hr[data-id="${targetId}"]`); if (!t) { flash("대상 선을 못 찾음"); return; }
      if (t.getAttribute("data-folded") === "1") toggleSection(t);
      const tn = sectionOf(t); anchor = tn[tn.length - 1];
      if (nodes.includes(anchor)) { flash("자기 안으로는 못 옮겨요"); return; }
      { let y = anchor.nextSibling; while (y && y.nodeType === 1 && y.tagName === "BR") y = y.nextSibling; if (y === hr) { flash("이미 그 선 바로 아래예요"); return; } }
    } else {
      const last = root.lastChild; if (nodes.includes(last) && nodes[0] === hr && !nodes[nodes.length - 1].nextSibling) { flash("이미 맨 아래예요"); return; }
      if (!targetId) maybeDaybreak();
    }
    const after = nodes[nodes.length - 1].nextSibling;
    // 원래 자리: ▷ 흔적
    const stubTxt = `「${title}」 → ${nowStamp()}${targetId ? " " + (sectionTitle(root.querySelector(`hr[data-id="${targetId}"]`)) || "") + " 아래" : ""}로 이사`;
    const stub = document.createElement("span"); stub.className = "move-stub"; stub.setAttribute("contenteditable", "false"); stub.setAttribute("data-txt", stubTxt); stub.setAttribute("data-target", hrId); stub.textContent = "▷ " + stubTxt;
    const parent = nodes[0].parentNode;
    const frag = document.createDocumentFragment(); nodes.forEach((n) => frag.appendChild(n));
    const prevBR = after ? after.previousSibling : parent.lastChild;
    parent.insertBefore(stub, after); parent.insertBefore(document.createElement("br"), after);
    if (prevBR && prevBR.nodeType === 1 && prevBR.tagName !== "BR" && !lineRank(prevBR) && prevBR.tagName === "SPAN") stub.before(document.createElement("br"));
    // 새 자리: 선 + ⟵ 표시 + 내용
    const from = document.createElement("span"); from.className = "move-from"; from.setAttribute("contenteditable", "false");
    const prevDay = (() => { let y = hr.nextSibling, d = ""; while (y && y.nodeType === 1 && (y.tagName === "BR" || y.classList?.contains("move-from"))) { const m = (y.getAttribute("data-txt") || "").match(/· (\d{4}-\d\d-\d\d(?: \d\d:\d\d)?)/); if (m) d = m[1]; y = y.nextSibling; } return d; })();
    const fromTxt = `${prevDay ? prevDay + " 이사 자리" : (hr.getAttribute("data-time") || "").slice(0, 16) || "예전 자리"}에서 옴 · ${nowStamp()}`;
    from.setAttribute("data-txt", fromTxt); from.textContent = "⟵ " + fromTxt;
    // 선 바로 뒤에 표시 (기존 표시는 교체)
    // 이사 이력은 쌓아 둠: 맨 위 ⟵ 줄들 아래에 새 줄 추가
    { let at = hr; let y = hr.nextSibling; while (y && y.nodeType === 1 && y.classList?.contains("move-from")) { at = y; y = y.nextSibling; if (y && y.nodeType === 1 && y.tagName === "BR") { at = y; y = y.nextSibling; } } if (at === hr) hr.after(from, document.createElement("br")); else at.after(from, document.createElement("br")); }
    if (anchor) {
      let at = anchor;
      if (!(at.nodeType === 1 && (at.tagName === "BR" || lineRank(at) || /^(DIV|P)$/.test(at.tagName)))) { const br = document.createElement("br"); at.after(br); at = br; }
      at.parentNode.insertBefore(frag, at.nextSibling);
    } else {
      const lc = root.lastChild; if (lc && !(lc.nodeType === 1 && (lc.tagName === "BR" || lineRank(lc) || /^(DIV|P)$/.test(lc.tagName)))) root.appendChild(document.createElement("br"));
      root.appendChild(frag);
    }
    stub.setAttribute("data-target", hr.getAttribute("data-id"));
    onInput(); refreshLines?.();
    setTimeout(() => { hr.scrollIntoView({ block: "center", behavior: "smooth" }); hr.classList.add("flash"); setTimeout(() => hr.classList.remove("flash"), 1200); }, 50);
    flash(targetId ? "선 아래로 옮김 ✓" : "맨 아래로 옮김 ✓");
  };
  // ↕ 옮기기 모드: 줄·접기·블럭·선·날짜선을 한 칸씩 위아래로
  const [mv, setMv] = useState(null); // {a: firstNode, b: lastNode, tick}
  const mvRef = useRef(null); mvRef.current = mv;
  const MV_BLOCK = /^(DIV|P|HR|TABLE|BLOCKQUOTE|UL|OL|PRE|H[1-6]|SECTION|FIGURE|DETAILS)$/;
  const isBlk = (n) => n && n.nodeType === 1 && (MV_BLOCK.test(n.tagName) || bigEl(n));
  const mvUnits = () => {
    const root = ed.current; const units = []; let cur = [];
    for (const n of [...root.childNodes]) {
      if (isBlk(n)) { if (cur.length) { units.push(cur); cur = []; } units.push([n]); continue; }
      cur.push(n); if (n.nodeType === 1 && n.tagName === "BR") { units.push(cur); cur = []; }
    }
    if (cur.length) units.push(cur);
    return units.filter((u) => !(u.length === 1 && u[0].nodeType === 3 && !u[0].nodeValue));
  };
  const topOf = (n) => { const root = ed.current; while (n && n.parentNode && n.parentNode !== root) n = n.parentNode; return n && n.parentNode === root ? n : null; };
  const mvIdx = (units, n) => units.findIndex((u) => u.includes(n));
  const mvFixBr = () => { // 글 줄이 블럭 없이 다른 글 줄에 붙지 않게 BR 보충
    for (const u of mvUnits()) { const last = u[u.length - 1]; if (isBlk(last) || (last.nodeType === 1 && last.tagName === "BR")) continue; const nx = last.nextSibling; if (nx && !isBlk(nx)) last.after(document.createElement("br")); }
  };
  const startMove = (nodeA, nodeB) => {
    if (hoistLines()) onInput();
    const a = topOf(nodeA), b = topOf(nodeB || nodeA); if (!a || !b) { flash("옮길 곳을 못 찾았어요"); return; }
    const us = mvUnits(); let i = mvIdx(us, a), j = mvIdx(us, b); if (i < 0 || j < 0) { flash("옮길 곳을 못 찾았어요"); return; } if (i > j) [i, j] = [j, i];
    document.activeElement?.blur?.(); window.getSelection()?.removeAllRanges();
    setMv({ a: us[i][0], b: us[j][us[j].length - 1], tick: 0 });
  };
  const startMoveHere = () => {
    const sl = window.getSelection(); if (!sl?.rangeCount || !ed.current?.contains(sl.anchorNode)) { flash("옮길 줄에 먼저 커서를 두세요"); return; }
    const r = sl.getRangeAt(0); const pick = (n, o) => (n.nodeType === 1 && n.childNodes[o]) ? n.childNodes[Math.min(o, n.childNodes.length - 1)] : n;
    let a = pick(r.startContainer, r.startOffset), b = pick(r.endContainer, Math.max(0, r.endOffset - (r.collapsed ? 0 : 1)));
    if (a === ed.current) a = ed.current.childNodes[Math.min(r.startOffset, ed.current.childNodes.length - 1)];
    if (b === ed.current) b = ed.current.childNodes[Math.max(0, Math.min(r.endOffset - 1, ed.current.childNodes.length - 1))];
    startMove(a, b);
  };
  const mvGroup = (us, m) => { const i = mvIdx(us, m.a), j = mvIdx(us, m.b); return i < 0 || j < 0 ? null : [i, j]; };
  const isEdge = (u) => u.length === 1 && u[0].nodeType === 1 && (u[0].classList.contains("daybreak") || u[0].matches?.("hr.hr-divider"));
  const mvStep = (dir, far) => {
    const m = mvRef.current; if (!m || !ed.current) return; let moved = 0;
    if (far === "all") { const us = mvUnits(); const g = mvGroup(us, m); if (!g) { setMv(null); return; } const nodes = us.slice(g[0], g[1] + 1).flat(); if (dir > 0 ? g[1] >= us.length - 1 : g[0] === 0) { flash(dir < 0 ? "맨 위예요" : "맨 아래예요"); return; } const root = ed.current; if (dir > 0) { const lc = root.lastChild; if (lc && !isBlk(lc) && !(lc.nodeType === 1 && lc.tagName === "BR") && !isBlk(nodes[0])) root.appendChild(document.createElement("br")); nodes.forEach((n) => root.appendChild(n)); } else { const first = root.firstChild; nodes.forEach((n) => root.insertBefore(n, first)); } moved = 1; far = false; }
    for (let k = 0; k < 400 && !(moved && far === false); k++) {
      const us = mvUnits(); const g = mvGroup(us, m); if (!g) { setMv(null); return; } const [i, j] = g;
      const groupNodes = us.slice(i, j + 1).flat();
      if (dir < 0) { if (i === 0) break; const u = us[i - 1]; const after = groupNodes[groupNodes.length - 1]; let ref = after.nextSibling; u.forEach((n) => ed.current.insertBefore(n, ref)); moved++; if (!far || (far !== "all" && isEdge(u))) break; }
      else { if (j >= us.length - 1) break; const u = us[j + 1]; u.forEach((n) => ed.current.insertBefore(n, groupNodes[0])); moved++; if (!far || (far !== "all" && isEdge(u))) break; }
    }
    if (!moved) { flash(dir < 0 ? "맨 위예요" : "맨 아래예요"); return; }
    mvFixBr(); onInput(); setMv((x) => x && { ...x, tick: x.tick + 1 });
    setTimeout(() => { try { (m.a.nodeType === 1 ? m.a : m.a.parentElement)?.scrollIntoView({ block: "center", behavior: "smooth" }); } catch {} }, 20);
  };
  const mvGrow = (side) => { // 묶음 늘리기/줄이기
    const m = mvRef.current; if (!m) return; const us = mvUnits(); const g = mvGroup(us, m); if (!g) return; let [i, j] = g;
    if (side === "up+" && i > 0) i--; else if (side === "dn+" && j < us.length - 1) j++; else if (side === "up-" && i < j) i++; else if (side === "dn-" && j > i) j--; else return;
    setMv({ ...m, a: us[i][0], b: us[j][us[j].length - 1], tick: m.tick + 1 });
  };
  const mvToSecEnd = () => { // 이 구획 끝(다음 선·날짜선 앞)까지 묶기
    const m = mvRef.current; if (!m) return; const us = mvUnits(); const g = mvGroup(us, m); if (!g) return; let [i, j] = g;
    while (j < us.length - 1 && !isEdge(us[j + 1])) j++;
    setMv({ ...m, a: us[i][0], b: us[j][us[j].length - 1], tick: m.tick + 1 });
  };
  const mvPickEdge = (dir) => { // 가장 가까운 선·날짜선 하나만 고르기
    const m = mvRef.current; if (!m) return; const us = mvUnits(); const g = mvGroup(us, m); if (!g) return;
    let k = dir < 0 ? g[0] - 1 : g[1] + 1; while (k >= 0 && k < us.length && !isEdge(us[k])) k += dir;
    if (k < 0 || k >= us.length) { flash("그쪽엔 선이 없어요"); return; }
    setMv({ ...m, a: us[k][0], b: us[k][0], tick: m.tick + 1 });
  };
  const [mvBox, setMvBox] = useState(null);
  useEffect(() => {
    if (!mv) { setMvBox(null); return; }
    const calc = () => { const m = mvRef.current; if (!m || !m.a.isConnected || !m.b.isConnected) { setMvBox(null); return; } try { const r = document.createRange(); r.setStartBefore(m.a); r.setEndAfter(m.b); const rs = [...r.getClientRects()]; if (!rs.length) return setMvBox(null); const top = Math.min(...rs.map((x) => x.top)), bot = Math.max(...rs.map((x) => x.bottom)); const er = ed.current.getBoundingClientRect(); setMvBox({ top, h: Math.max(18, bot - top), left: er.left, w: er.width }); } catch { setMvBox(null); } };
    calc(); const t = setInterval(calc, 250); window.addEventListener("scroll", calc, true); window.addEventListener("resize", calc);
    return () => { clearInterval(t); window.removeEventListener("scroll", calc, true); window.removeEventListener("resize", calc); };
  }, [mv]); // eslint-disable-line
  const [scrapMenu, setScrapMenu] = useState(null);
  const openScrapMenu = (sc) => { if (!sc.getAttribute("data-sid")) sc.setAttribute("data-sid", uid()); const st = sc.querySelector(":scope > .scrap-tags"); setScrapMenu({ note: (() => { const nt = sc.querySelector(":scope > .scrap-note"); if (!nt) return ""; const c = nt.cloneNode(true); c.querySelectorAll("br").forEach((x) => x.replaceWith("\n")); return (c.textContent || "").replace(/[\u200b]/g, "").trim(); })(), sid: sc.getAttribute("data-sid"), title: sc.getAttribute("data-title") || "", tags: st ? [...st.querySelectorAll("[data-anchor]")].map((c) => (c.getAttribute("data-anchor") === "tag" ? "#" : c.getAttribute("data-kind") === "fic" ? "@@" : "@") + c.getAttribute("data-label")).join(" ") : "", lines: (() => { const h = sc.cloneNode(true); return extractText(h, {}, null).split("\n").map((x) => x.trim()).filter(Boolean).slice(0, 10).map((x) => x.length > 60 ? x.slice(0, 60) + "…" : x); })() }); };
  const scrapEl = (sid) => ed.current?.querySelector(`.scrap[data-sid="${sid}"]`);
  const scrapAct = (sid, act, arg) => {
    const sc = scrapEl(sid); setScrapMenu(null); if (!sc) return;
    if (act === "move") { startMove(sc); return; }
    if (act === "openline") { setTimeout(() => openLineAfter(sc), 30); return; }
    if (act === "title") { sc.setAttribute("data-title", (arg || "").trim() || "접은 글"); onInput(); flash("제목 바꿈"); return; }
    if (act === "tags") { setScrapTags(sc, arg || ""); onInput(); scan(); flash("접기 태그 바꿈"); return; }
    if (act === "note") { let nt = sc.querySelector(":scope > .scrap-note"); const v = (arg || "").trim(); if (!v) { if (nt) nt.remove(); onInput(); flash("코멘트 지움"); return; } if (!nt) { nt = document.createElement("div"); nt.className = "scrap-note"; sc.appendChild(nt); } nt.innerHTML = ""; v.split("\n").forEach((ln, k) => { if (k) nt.appendChild(document.createElement("br")); nt.appendChild(document.createTextNode(ln)); }); ensureFoldHandles(); onInput(); flash("💬 코멘트 달았어요 · 펼치면 맨 아래 상자에"); return; }
    if (act === "unwrap") {
      const b = document.createElement("b"); b.textContent = sc.getAttribute("data-title") || "";
      const frag = document.createDocumentFragment(); if (b.textContent) { frag.appendChild(b); frag.appendChild(document.createElement("br")); }
      while (sc.firstChild) frag.appendChild(sc.firstChild); sc.replaceWith(frag); onInput(); flash("접기를 풀었어요 · 제목은 굵은 첫 줄로 남김"); return;
    }
    if (act === "block") {
      const n = index.filter((a) => a.type === "block").length + 1; const label = `Block_${dayKey()}_${pad(n)}`;
      const span = document.createElement("span"); span.setAttribute("data-anchor", "block"); span.setAttribute("data-id", uid()); span.setAttribute("data-label", label); span.setAttribute("data-created", nowStamp()); span.className = "amark amark-block";
      while (sc.firstChild) span.appendChild(sc.firstChild);
      while (span.lastChild && span.lastChild.nodeName === "BR") span.lastChild.remove();
      const t = sc.getAttribute("data-title"); sc.replaceWith(span); if (t) { const sp = makeDescSpan(""); sp.textContent = t; placeDesc(span, sp); }
      onInput(); flash("▤ 블럭으로 키웠어요 · " + label); return;
    }
    if (act === "copy") { const h = document.createElement("div"); h.appendChild(sc.cloneNode(true)); exportSelRef.current = h.innerHTML; setExportTitle("📎 " + (sc.getAttribute("data-title") || "")); setExportMode("block"); setExportText(renderExport("block")); setShowExport(true); return; }
    if (act === "lift") { maybeDaybreak(); const nb = sc.nextSibling; const stub = document.createElement("span"); stub.className = "move-stub"; stub.setAttribute("contenteditable", "false"); const tx = `「${sc.getAttribute("data-title") || "접은 글"}」 → ${nowStamp().slice(0, 10)}로 이사`; stub.setAttribute("data-txt", tx); stub.textContent = "▷ " + tx; sc.parentNode.insertBefore(stub, nb); const lc = ed.current.lastChild; if (lc && !(lc.nodeType === 1 && lc.tagName === "BR")) ed.current.appendChild(document.createElement("br")); ed.current.appendChild(sc); ed.current.appendChild(document.createElement("br")); onInput(); sc.scrollIntoView({ block: "center", behavior: "smooth" }); flash("맨 아래로 이사 ✓"); return; }
    if (act === "merge") {
      const t = sc.getAttribute("data-title"); let n = 0;
      for (;;) { let x = sc.nextSibling; const gap = []; while (x && ((x.nodeType === 3 && !x.nodeValue.replace(/[\s\u200b]/g, "")) || (x.nodeType === 1 && x.tagName === "BR"))) { gap.push(x); x = x.nextSibling; }
        if (!(x && x.nodeType === 1 && x.classList?.contains("scrap") && x.getAttribute("data-title") === t)) break;
        gap.forEach((g) => g.remove()); if (sc.lastChild && sc.lastChild.nodeName !== "BR") sc.appendChild(document.createElement("br")); while (x.firstChild) sc.appendChild(x.firstChild); x.remove(); n++; }
      onInput(); flash(n ? `아래 같은 제목 ${n}개를 합쳤어요` : "바로 아래에 같은 제목 접기가 없어요"); return;
    }
    if (act === "del") { if (!window.confirm("이 접기 상자를 통째로 지울까요? (실행취소로 되돌릴 수 있어요)")) return; const nb = sc.nextSibling; sc.remove(); if (nb && nb.nodeType === 1 && nb.tagName === "BR") nb.remove(); onInput(); flash("지웠어요"); }
  };
  // 블럭 → 📎 접기로 줄이기
  const blockToScrap = (id) => {
    const blk = ed.current?.querySelector(`[data-anchor="block"][data-id="${id}"]`); if (!blk) return;
    const d = blk.querySelector(":scope > .blk-desc"); const title = (d?.textContent || "").trim() || blk.getAttribute("data-label") || "접은 글";
    if (d) { const nb = d.nextSibling; d.remove(); if (nb && nb.nodeType === 1 && nb.tagName === "BR") nb.remove(); }
    blk.querySelectorAll(":scope > .blk-badge,:scope > .blk-fold,:scope > .blk-gear,:scope > .blk-status,:scope > .blk-desctag").forEach((x) => x.remove());
    const box = document.createElement("div"); box.className = "scrap"; box.setAttribute("data-title", title); box.setAttribute("data-date", (blk.getAttribute("data-created") || nowStamp()).slice(0, 16));
    while (blk.firstChild) box.appendChild(blk.firstChild);
    blk.replaceWith(box); onInput(); flash("📎 접기로 줄였어요 (대안·상태는 빠져요)");
  };
  const tableCellRef = useRef(null); const [tableMenu, setTableMenu] = useState(false);
  const actTable = () => {
    const c = cellAtCaret() || (savedSel.current && (() => { const n = savedSel.current.startContainer; return (n.nodeType === 1 ? n : n.parentElement)?.closest?.("td,th"); })());
    if (c && ed.current?.contains(c)) { tableCellRef.current = c; setTableMenu(true); return; }
    setTablePick(true);
  };
  const [tablePick, setTablePick] = useState(false);
  const makeTable = (cols, rows) => {
    setTablePick(false); cols = Math.min(10, Math.max(1, cols | 0)); rows = Math.min(30, Math.max(2, rows | 0));
    const t = document.createElement("table"); t.className = "md-table"; const tb = document.createElement("tbody"); t.appendChild(tb);
    for (let r = 0; r < rows; r++) { const tr = document.createElement("tr"); for (let k = 0; k < cols; k++) { const c2 = document.createElement(r ? "td" : "th"); c2.appendChild(document.createElement("br")); tr.appendChild(c2); } tb.appendChild(tr); }
    ed.current?.focus(); restoreSel(); insertNodeAtCaret(t, false); const br = document.createElement("br"); t.after(br); if (t.previousSibling && !(t.previousSibling.nodeType === 1 && t.previousSibling.tagName === "BR")) t.before(document.createElement("br"));
    putCaretIn(t.querySelector("th"), false); onInput(); flash("▦ 표 · Tab으로 다음 칸 · 칸 길게 누르면 줄·칸 추가/삭제");
  };
  const tableAct = (cell, act) => {
    setTableMenu(false); if (!cell || !cell.isConnected) return; const tr = cell.parentElement; const t = cell.closest("table"); const col = [...tr.children].indexOf(cell);
    const blank = (tag) => { const c = document.createElement(tag); c.appendChild(document.createElement("br")); return c; };
    if (act === "mergeRight" || act === "mergeDown" || act === "split") {
      const G = tableGrid(t); const r0 = G.rows.indexOf(tr); const c0 = G.grid[r0].indexOf(cell); const cs = +cell.getAttribute("colspan") || 1, rs = +cell.getAttribute("rowspan") || 1;
      const take = (o) => { const has = (o.textContent || "").trim() || o.querySelector("[data-anchor],img"); if (has) { if ((cell.textContent || "").trim()) cell.appendChild(document.createTextNode(" ")); while (o.firstChild) { const x = o.firstChild; if (x.nodeName === "BR" && !x.nextSibling) { x.remove(); continue; } cell.appendChild(x); } } o.remove(); };
      if (act === "mergeRight") { const o = G.grid[r0][c0 + cs]; if (!o || G.grid[r0].indexOf(o) !== c0 + cs || G.rows.indexOf(o.parentElement) !== r0 || (+o.getAttribute("rowspan") || 1) !== rs) { flash("오른쪽에 높이가 같은 칸이 있어야 합쳐져요"); return; } cell.setAttribute("colspan", String(cs + (+o.getAttribute("colspan") || 1))); take(o); flash("칸을 합쳤어요 (마크다운: ||)"); }
      if (act === "mergeDown") { const rowB = G.grid[r0 + rs]; const o = rowB && rowB[c0]; if (!o || rowB.indexOf(o) !== c0 || G.rows.indexOf(o.parentElement) !== r0 + rs || (+o.getAttribute("colspan") || 1) !== cs) { flash("아래에 너비가 같은 칸이 있어야 합쳐져요"); return; } if (r0 === 0 && cell.tagName === "TH") { flash("머리줄은 아래로 못 합쳐요"); return; } cell.setAttribute("rowspan", String(rs + (+o.getAttribute("rowspan") || 1))); take(o); flash("칸을 합쳤어요 (마크다운: ^^)"); }
      if (act === "split") { if (cs === 1 && rs === 1) { flash("합친 칸이 아니에요"); return; } const tag = cell.tagName.toLowerCase(); cell.removeAttribute("colspan"); cell.removeAttribute("rowspan");
        for (let i = 0; i < rs; i++) { const row = G.rows[r0 + i]; if (!row) break; const startJ = i === 0 ? 1 : 0; let ref = null; for (let c = c0 + cs; c < G.width; c++) { const x = G.grid[r0 + i][c]; if (x && x.parentElement === row && G.grid[r0 + i].indexOf(x) === c) { ref = x; break; } } for (let j = startJ; j < cs; j++) { const nc = blank(i === 0 ? tag : "td"); if (i === 0) { let after = cell; for (let k = 1; k < j; k++) after = after.nextElementSibling || after; after.after(nc); } else row.insertBefore(nc, ref); } }
        flash("칸을 나눴어요"); }
      onInput(); return;
    }
    if (act === "rowBelow" || act === "rowAbove") { const nr = document.createElement("tr"); const gw = tableGrid(t).width || tr.children.length; for (let k = 0; k < gw; k++) nr.appendChild(blank("td")); if (act === "rowAbove" && tr.parentElement.firstElementChild !== tr) tr.before(nr); else tr.after(nr); putCaretIn(nr.children[Math.max(0, col)], false); }
    if (act === "colRight") { t.querySelectorAll("tr").forEach((r, i) => { const ref = r.children[col]; const nc = blank(r.firstElementChild?.tagName === "TH" ? "th" : "td"); if (ref) ref.after(nc); else r.appendChild(nc); }); putCaretIn(tr.children[col + 1], false); }
    if (act === "delRow") { if (t.querySelectorAll("tr").length <= 1) return tableAct(cell, "delTable"); const first = tr.parentElement.firstElementChild === tr; const nx = tr.nextElementSibling; tr.remove(); if (first && nx) [...nx.children].forEach((c) => { const th = document.createElement("th"); while (c.firstChild) th.appendChild(c.firstChild); c.replaceWith(th); }); }
    if (act === "delCol") { if (tr.children.length <= 1) return tableAct(cell, "delTable"); t.querySelectorAll("tr").forEach((r) => r.children[col]?.remove()); }
    if (act === "delTable") { if (!window.confirm("표를 통째로 지울까요? (실행취소 가능)")) return; const nb = t.nextSibling; t.remove(); if (nb && nb.nodeType === 1 && nb.tagName === "BR") nb.remove(); }
    if (act === "copy") { const h = document.createElement("div"); h.appendChild(t.cloneNode(true)); copyText(serialize(h).trim()); return; }
    onInput();
  };
  const grabSection = (hrId, how) => {
    const root = ed.current; const hr = root?.querySelector(`hr[data-id="${hrId}"]`); if (!hr) return;
    if (hr.getAttribute("data-folded") === "1") toggleSection(hr);
    const nodes = sectionOf(hr); const last = nodes[nodes.length - 1];
    if (how === "select") {
      const r = document.createRange(); r.setStartBefore(hr); r.setEndAfter(last); root.focus({ preventScroll: true }); const sl = window.getSelection(); sl.removeAllRanges(); sl.addRange(r); savedSel.current = r.cloneRange();
      flash("구간 전체 선택됨 · 복사하거나 형광·블럭 등에 쓰세요"); return;
    }
    const h = document.createElement("div"); nodes.forEach((n) => h.appendChild(n.cloneNode(true)));
    exportSelRef.current = h.innerHTML; setExportTitle("⧉ " + sectionTitle(hr, nodes)); setExportMode("block"); setExportText(renderExport("block")); setShowExport(true);
  };
  // 남기고 이어쓰기: 원래 구간은 그대로, 사본을 아래에 + 서로 링크
  const copySection = (hr, targetId) => {
    const root = ed.current; const nodes = sectionOf(hr); const title = sectionTitle(hr, nodes); const day = nowStamp().slice(0, 10);
    let anchor = null;
    if (targetId) { const t = root.querySelector(`hr[data-id="${targetId}"]`); if (!t) { flash("대상 선을 못 찾음"); return; } if (t.getAttribute("data-folded") === "1") toggleSection(t); const tn = sectionOf(t); anchor = tn[tn.length - 1]; }
    else maybeDaybreak();
    const frag = document.createDocumentFragment(); nodes.forEach((n) => frag.appendChild(n.cloneNode(true)));
    const nhr = frag.firstChild; const nid = uid(); nhr.setAttribute("data-id", nid); nhr.setAttribute("data-time", nowStamp()); nhr.removeAttribute("data-folded"); nhr.removeAttribute("data-n");
    const hlAdd = {}; const bmAdd = {};
    frag.querySelectorAll("[data-id]").forEach((el) => { if (el === nhr) return; const o = el.getAttribute("data-id"); const n2 = uid(); el.setAttribute("data-id", n2); if (el.hasAttribute("data-hl") && hlMeta[o]) hlAdd[n2] = { ...hlMeta[o] }; });
    frag.querySelectorAll('[data-anchor="block"]').forEach((b) => { const l = b.getAttribute("data-label") || ""; const nl = l + "_c"; b.setAttribute("data-label", nl); if (blockMeta[l]) bmAdd[nl] = { ...blockMeta[l] }; });
    frag.querySelectorAll(".move-stub").forEach((x) => { const nb = x.nextSibling; x.remove(); if (nb && nb.nodeType === 1 && nb.tagName === "BR") nb.remove(); });
    if (Object.keys(hlAdd).length) setHlMeta((m) => ({ ...m, ...hlAdd }));
    if (Object.keys(bmAdd).length) { setBlockMeta((m) => ({ ...m, ...bmAdd })); blockMetaRef.current = { ...blockMetaRef.current, ...bmAdd }; }
    // 사본 쪽 ⟵ (원본 이력 아래에 추가)
    const from = document.createElement("span"); from.className = "move-from"; from.setAttribute("contenteditable", "false");
    const fromTxt = `원본 ${(hr.getAttribute("data-time") || "").slice(0, 16) || "예전 자리"}에서 옴 · ${nowStamp()} 사본`;
    from.setAttribute("data-txt", fromTxt); from.setAttribute("data-src", hr.getAttribute("data-id")); from.textContent = "⟵ " + fromTxt;
    { let at = nhr; let y = nhr.nextSibling; while (y && y.nodeType === 1 && y.classList?.contains("move-from")) { at = y; y = y.nextSibling; if (y && y.nodeType === 1 && y.tagName === "BR") { at = y; y = y.nextSibling; } } at.after(from, document.createElement("br")); }
    // 원본 끝에 ▷ 이어 쓴 곳 링크
    const stubTxt = `「${title}」 → ${nowStamp()} 사본으로 이어 씀`;
    const stub = document.createElement("span"); stub.className = "move-stub"; stub.setAttribute("contenteditable", "false"); stub.setAttribute("data-txt", stubTxt); stub.setAttribute("data-target", nid); stub.textContent = "▷ " + stubTxt;
    const last = nodes[nodes.length - 1]; let at0 = last;
    if (!(at0.nodeType === 1 && (at0.tagName === "BR" || /^(DIV|P)$/.test(at0.tagName)))) { const b = document.createElement("br"); at0.after(b); at0 = b; }
    at0.after(stub); stub.after(document.createElement("br"));
    if (anchor) { let at = anchor === last ? stub.nextSibling : anchor; if (!(at.nodeType === 1 && (at.tagName === "BR" || lineRank(at) || /^(DIV|P)$/.test(at.tagName)))) { const br = document.createElement("br"); at.after(br); at = br; } at.parentNode.insertBefore(frag, at.nextSibling); }
    else { const lc = root.lastChild; if (lc && !(lc.nodeType === 1 && (lc.tagName === "BR" || lineRank(lc) || /^(DIV|P)$/.test(lc.tagName)))) root.appendChild(document.createElement("br")); root.appendChild(frag); }
    onInput(); refreshLines?.();
    setTimeout(() => { nhr.scrollIntoView({ block: "center", behavior: "smooth" }); nhr.classList.add("flash"); setTimeout(() => nhr.classList.remove("flash"), 1200); }, 50);
    flash("원본은 두고 사본을 아래로 ✓");
  };
  // 폰에서 친 줄(DIV) 안에 들어간 선·날짜선을 맨 바깥으로 꺼냄 (구간 계산이 형제 노드 기준이라)
  const hoistLines = () => {
    const root = ed.current; if (!root) return 0; let n = 0;
    root.querySelectorAll("hr.hr-divider, .daybreak").forEach((ln) => {
      let guard = 0;
      while (ln.parentNode && ln.parentNode !== root && guard++ < 8) {
        const par = ln.parentNode; if (!(par.nodeType === 1 && /^(DIV|P|SPAN)$/.test(par.tagName)) || par.closest('.scrap, [data-anchor="block"], table, blockquote') || par.classList.contains("daybreak")) return;
        const tail = par.cloneNode(false); while (ln.nextSibling) tail.appendChild(ln.nextSibling);
        par.after(ln); ln.after(tail);
        const empty = (x) => !x.textContent.replace(/[\s\u200b]/g, "") && !x.querySelector("[data-anchor],img,hr,.scrap,table,.daybreak");
        if (empty(tail)) tail.remove(); if (empty(par)) par.remove(); n++;
      }
    });
    return n;
  };
  // 구간 자리 바꾸기: 같은 세기 선끼리 위/아래 한 칸
  const shiftSection = (hrId, dir) => {
    const root = ed.current; hoistLines(); const hr = root?.querySelector(`hr[data-id="${hrId}"]`); if (!hr) return;
    if (hr.getAttribute("data-folded") === "1") toggleSection(hr);
    const rk = lineRank(hr); const mine = sectionOf(hr);
    if (dir < 0) {
      let x = hr.previousSibling; while (x && !(lineRank(x) >= rk)) x = x.previousSibling;
      if (!x || lineRank(x) > rk) { flash("더 위로는 못 가요 (위에 더 큰 선)"); return; }
      if (x.getAttribute("data-folded") === "1") toggleSection(x);
      mine.forEach((n) => x.parentNode.insertBefore(n, x));
    } else {
      const nx = mine[mine.length - 1].nextSibling;
      if (!nx || lineRank(nx) !== rk) { flash(nx && lineRank(nx) > rk ? "더 아래로는 못 가요 (아래에 더 큰 선·날짜선)" : "더 아래로는 못 가요"); return; }
      if (nx.getAttribute("data-folded") === "1") toggleSection(nx);
      sectionOf(nx).forEach((n) => hr.parentNode.insertBefore(n, hr));
    }
    { const t = mine[mine.length - 1]; if (t.nodeType === 1 && t.tagName !== "BR" && !/^(DIV|P)$/.test(t.tagName) && t.nextSibling && lineRank(t.nextSibling)) t.after(document.createElement("br")); }
    { const p = hr.previousSibling; if (p && !(p.nodeType === 1 && (p.tagName === "BR" || lineRank(p) || /^(DIV|P)$/.test(p.tagName)))) hr.before(document.createElement("br")); }
    onInput(); refreshLines?.();
    setLineEditor((le) => le ? { ...le } : le);
    hr.scrollIntoView({ block: "center", behavior: "smooth" }); hr.classList.add("flash"); setTimeout(() => hr.classList.remove("flash"), 900);
  };
  const jumpStub = (el) => {
    const root = ed.current; if (!root) return;
    if (el.classList.contains("move-stub")) {
      let t = root.querySelector(`hr[data-id="${el.getAttribute("data-target")}"]`);
      if (!t) { const m = (el.getAttribute("data-txt") || "").match(/^「(.+?)」/); if (m) t = [...root.querySelectorAll("hr.hr-divider")].find((h) => sectionTitle(h) === m[1] && h.nextSibling?.classList?.contains?.("move-from")); }
      if (t) { t.scrollIntoView({ block: "center", behavior: "smooth" }); t.classList.add("flash"); setTimeout(() => t.classList.remove("flash"), 1200); } else flash("옮긴 곳을 못 찾음 — 검색으로 찾아보세요");
    } else {
      if (el.getAttribute("data-src")) { const o = root.querySelector(`hr[data-id="${el.getAttribute("data-src")}"]`); if (o) { o.scrollIntoView({ block: "center", behavior: "smooth" }); o.classList.add("flash"); setTimeout(() => o.classList.remove("flash"), 1200); return; } }
      if (/^원본 /.test(el.getAttribute("data-txt") || "")) { const m = (el.getAttribute("data-txt") || "").match(/· (\d{4}-\d\d-\d\d) 사본/); let h0 = el.previousSibling; while (h0 && h0.tagName !== "HR") h0 = h0.previousSibling; const ttl0 = h0 ? sectionTitle(h0) : ""; const st0 = [...root.querySelectorAll(".move-stub")].find((x) => (x.getAttribute("data-txt") || "") === `「${ttl0}」 → ${m ? m[1] : ""} 사본으로 이어 씀`); if (st0) { st0.scrollIntoView({ block: "center", behavior: "smooth" }); st0.classList.add("flash"); setTimeout(() => st0.classList.remove("flash"), 1200); } else flash("원본을 못 찾음"); return; }
      let hr = el.previousSibling; while (hr && hr.nodeType === 1 && (hr.tagName === "BR" || hr.classList?.contains("move-from"))) hr = hr.previousSibling; const ttl = hr && hr.tagName === "HR" ? sectionTitle(hr) : "";
      const dday = ((el.getAttribute("data-txt") || "").match(/· (\d{4}-\d\d-\d\d)/) || [])[1];
      { const cands = [...root.querySelectorAll(".move-stub")].filter((x) => (x.getAttribute("data-target") === hr?.getAttribute("data-id") || (x.getAttribute("data-txt") || "").startsWith("「" + ttl + "」")) && !/사본으로/.test(x.getAttribute("data-txt") || "")); const hit = dday && cands.find((x) => (x.getAttribute("data-txt") || "").includes("→ " + dday)); if (hit) { hit.scrollIntoView({ block: "center", behavior: "smooth" }); hit.classList.add("flash"); setTimeout(() => hit.classList.remove("flash"), 1200); return; } }
      const st = [...root.querySelectorAll(".move-stub")].find((x) => x.getAttribute("data-target") === hr?.getAttribute("data-id")) || [...root.querySelectorAll(".move-stub")].find((x) => (x.getAttribute("data-txt") || "").startsWith("「" + ttl + "」"));
      if (st) { st.scrollIntoView({ block: "center", behavior: "smooth" }); st.classList.add("flash"); setTimeout(() => st.classList.remove("flash"), 1200); } else flash("원래 자리를 못 찾음");
    }
  };
  const openLineEditor = (hr) => {
    let x = hr.nextSibling, log = "";
    while (x && !isElemBoundary(x)) { if (x.nodeType === 1 && x.classList?.contains("wave-log")) log = x.getAttribute("data-log") || ""; x = x.nextSibling; }
    setLineEditor({ lines: allLinesFor(hr), title: sectionTitle(hr), id: hr.getAttribute("data-id"), style: hr.getAttribute("data-hrstyle") || "solid", name: hr.getAttribute("data-name") || "", tags: (hr.getAttribute("data-tags") || "").split(" ").filter(Boolean).join(" "), time: hr.getAttribute("data-time") || "", log });
  };
  const saveLineEdit = (data) => {
    const hr = ed.current?.querySelector(`hr[data-id="${lineEditor?.id}"]`); setLineEditor(null);
    if (!hr) return;
    const old = hr.getAttribute("data-hrstyle") || "solid";
    hr.setAttribute("data-hrstyle", data.style);
    const set = (k, v) => { if (v) hr.setAttribute(k, v); else hr.removeAttribute(k); };
    set("data-name", data.name.trim()); set("data-tags", (data.tags.match(/[^\s#]+/g) || []).join(" ")); set("data-time", data.time.trim());
    if (old !== data.style && (old === "wave" || data.style === "wave")) logLineChange(hr, data.style === "wave" ? "작업중" : data.style === "dashed" ? "완료" : data.style === "bold" ? "중요선" : "실선");
    if (hr.getAttribute("data-folded") === "1" && !(data.style === "bold" && data.name.trim())) toggleSection(hr);
    onInput(); flash("선 수정");
  };
  const deleteLine = () => {
    const hr = ed.current?.querySelector(`hr[data-id="${lineEditor?.id}"]`); setLineEditor(null);
    if (!hr) return;
    if (hr.getAttribute("data-folded") === "1") toggleSection(hr);
    hr.remove(); onInput(); flash("선 지움");
  };

  // ── 본문 검색 ────────────────────────────────────────
  const findNext = (back = false) => {
    if (!findQ) return;
    ed.current?.focus();
    // 전체 발생 수 세기
    const text = ed.current?.textContent || "";
    const total = findQ ? (text.toLowerCase().split(findQ.toLowerCase()).length - 1) : 0;
    const found = window.find ? window.find(findQ, false, back, true, false, false, false) : false;
    setFindInfo({ cur: found ? 1 : 0, total });
    if (!found) flash("찾는 내용이 없어요");
  };

  // ── 찾아 바꾸기 ──────────────────────────────────────
  // 앵커 칩(contenteditable=false) 안쪽 텍스트는 건드리지 않음.
  // 범위 앵커(태그/블럭/사람 라벨)의 텍스트는 바꾸되 라벨 속성은 유지.
  const textNodesForReplace = () => {
    if (!ed.current) return [];
    const walker = document.createTreeWalker(ed.current, NodeFilter.SHOW_TEXT, {
      acceptNode: (n) => {
        // 칩(점 앵커) 내부·배지는 제외
        let p = n.parentElement;
        while (p && p !== ed.current) {
          if (p.classList?.contains("chip") || p.classList?.contains("blk-badge")||p.classList?.contains("blk-fold")||p.classList?.contains("blk-gear")||p.classList?.contains("blk-desctag")||p.classList?.contains("bm-desctail")||p.classList?.contains("blk-status")) return NodeFilter.FILTER_REJECT;
          p = p.parentElement;
        }
        return NodeFilter.FILTER_ACCEPT;
      },
    });
    const nodes = []; let n;
    while ((n = walker.nextNode())) nodes.push(n);
    return nodes;
  };
  const replaceOne = () => {
    if (!findQ) return;
    snapshot();
    const q = findQ.toLowerCase();
    for (const node of textNodesForReplace()) {
      const low = node.nodeValue.toLowerCase();
      const i = low.indexOf(q);
      if (i >= 0) {
        node.nodeValue = node.nodeValue.slice(0, i) + replaceQ + node.nodeValue.slice(i + findQ.length);
        onInput();
        flash("1건 바꿈");
        return;
      }
    }
    flash("바꿀 내용이 없어요");
  };
  const replaceAll = () => {
    if (!findQ) return;
    snapshot();
    let count = 0;
    const q = findQ.toLowerCase();
    for (const node of textNodesForReplace()) {
      let val = node.nodeValue, out = "", rest = val, idx;
      const low = () => rest.toLowerCase();
      while ((idx = low().indexOf(q)) >= 0) {
        out += rest.slice(0, idx) + replaceQ;
        rest = rest.slice(idx + findQ.length);
        count++;
      }
      out += rest;
      if (out !== val) node.nodeValue = out;
    }
    if (count) { onInput(); flash(`${count}건 모두 바꿈`); }
    else flash("바꿀 내용이 없어요");
  };

  // 모바일 키보드가 올라와도 상단 도구줄이 화면 밖으로 밀리지 않게 — 보이는 영역(visualViewport)에 맞춤
  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return;
    const apply = () => { if (rootRef.current) { rootRef.current.style.height = vv.height + "px"; rootRef.current.style.top = vv.offsetTop + "px"; } };
    apply();
    vv.addEventListener("resize", apply);
    vv.addEventListener("scroll", apply);
    return () => { vv.removeEventListener("resize", apply); vv.removeEventListener("scroll", apply); };
  }, []);

  // 전역 selectionchange로 에디터 선택을 지속 추적 (툴바 클릭해도 유지)
  useEffect(() => {
    const h = () => {
      const s = window.getSelection();
      if (s && s.rangeCount && ed.current?.contains(s.anchorNode)) {
        const r = s.getRangeAt(0);
        if (!r.collapsed) savedSel.current = r.cloneRange();
      }
    };
    document.addEventListener("selectionchange", h);
    return () => document.removeEventListener("selectionchange", h);
  }, []);

  // ── 선택 저장/복원 ───────────────────────────────────
  const rememberSel = () => {
    const s = window.getSelection();
    if (s && s.rangeCount && ed.current?.contains(s.anchorNode)) savedSel.current = s.getRangeAt(0).cloneRange();
    updateActiveTs();
  };
  const restoreSel = () => {
    // 라이브 선택이 에디터 안에 유효하게 있으면 그대로 사용
    const s = window.getSelection();
    if (s && s.rangeCount && ed.current?.contains(s.anchorNode) && !s.getRangeAt(0).collapsed) {
      savedSel.current = s.getRangeAt(0).cloneRange();
      return savedSel.current;
    }
    const r = savedSel.current;
    if (!r) return null;
    // 저장된 range가 아직 DOM에 붙어있는지 확인
    if (!ed.current?.contains(r.startContainer) || !ed.current?.contains(r.endContainer)) return null;
    try { s.removeAllRanges(); s.addRange(r); } catch { return null; }
    return r;
  };

  // 커서 앞쪽에서 가장 가까운 '열린·미닫힘' 타임스탬프 찾기
  const updateActiveTs = () => {
    if (!ed.current) return;
    const s = window.getSelection();
    if (!s.rangeCount || !ed.current.contains(s.anchorNode)) { setActiveTsId(null); return; }
    const caret = s.getRangeAt(0);
    const opens = [...ed.current.querySelectorAll('[data-anchor="ts"][data-role="open"]')];
    let best = null;
    for (const el of opens) {
      if (el.getAttribute("data-closed") === "1") continue;
      const r = document.createRange();
      r.selectNode(el);
      // el이 caret보다 앞(위)에 있으면 후보
      if (r.compareBoundaryPoints(Range.START_TO_START, caret) <= 0) best = el;
    }
    setActiveTsId(best ? best.getAttribute("data-id") : null);
  };

  // ── 서식: 네이티브 ───────────────────────────────────
  const execFmt = (cmdName) => {
    ed.current?.focus(); restoreSel();
    document.execCommand(cmdName, false, null);
    rememberSel(); onInput();
  };

  const applyWrap = (range, configure) => {
    const span = document.createElement("span");
    configure(span);
    try { range.surroundContents(span); }
    catch { const frag = range.extractContents(); span.appendChild(frag); range.insertNode(span); }
    const s = window.getSelection();
    s.removeAllRanges();
    const nr = document.createRange();
    // 텍스트 기반 경계로 선택 (element 경계는 이후 분할 로직에서 문제)
    const firstText = span.firstChild;
    const lastText = span.lastChild;
    if (firstText && lastText) {
      try {
        nr.setStart(firstText, 0);
        nr.setEnd(lastText, lastText.nodeType === 3 ? lastText.nodeValue.length : lastText.childNodes.length);
      } catch { nr.selectNodeContents(span); }
    } else nr.selectNodeContents(span);
    s.addRange(nr);
    savedSel.current = nr.cloneRange();
    return span;
  };

  // 선택 안에서 특정 attr을 가진 span들 수집
  const spansInSelection = (attr) => {
    const s = window.getSelection();
    if (!s.rangeCount) return [];
    const out = [];
    ed.current.querySelectorAll(`[${attr}]`).forEach((el) => {
      if (el.hasAttribute("data-anchor")) return;
      if (s.containsNode(el, true)) out.push(el);
    });
    return out;
  };

  // 문단(div/p)을 넘는 선택: 글자 조각마다 따로 감싸기 (span 안에 div가 들어가면 색이 안 보임)
  const crossesBlocks = (range) => {
    const root = ed.current; const BL = "div,p,li,blockquote";
    const bo = (n) => { const el = n.nodeType === 1 ? n : n.parentElement; const b = el?.closest?.(BL); return b && root.contains(b) && b !== root ? b : root; };
    if (bo(range.startContainer) !== bo(range.endContainer)) return true;
    const ca = range.commonAncestorContainer; if (ca.nodeType !== 1) return false;
    return [...ca.querySelectorAll(BL)].some((b) => range.intersectsNode(b) && !b.contains(range.startContainer));
  };
  const wrapEachText = (range, configure) => {
    const ca = range.commonAncestorContainer.nodeType === 1 ? range.commonAncestorContainer : range.commonAncestorContainer.parentNode;
    const tw = document.createTreeWalker(ca, NodeFilter.SHOW_TEXT); const list = []; let t;
    while ((t = tw.nextNode())) { if (!range.intersectsNode(t)) continue; if (t.parentElement?.closest?.('[contenteditable="false"]')) continue; list.push(t); }
    const made = [];
    list.forEach((node) => {
      const len = node.nodeValue.length;
      const st = node === range.startContainer ? range.startOffset : 0;
      const en = node === range.endContainer ? range.endOffset : len;
      if (st >= en || !node.nodeValue.slice(st, en).replace(/[\s\u200B]/g, "")) return;
      let n = node; if (en < len) n.splitText(en); if (st > 0) n = n.splitText(st);
      const sp = document.createElement("span"); configure(sp); n.parentNode.insertBefore(sp, n); sp.appendChild(n); made.push(sp);
    });
    if (made.length) { const s = window.getSelection(); const nr = document.createRange(); nr.setStartBefore(made[0]); nr.setEndAfter(made[made.length - 1]); s.removeAllRanges(); s.addRange(nr); savedSel.current = nr.cloneRange(); }
    return made;
  };
  // span 언랩 (내용은 유지, 껍데기만 제거)
  const unwrap = (el) => { const p = el.parentNode; while (el.firstChild) p.insertBefore(el.firstChild, el); p.removeChild(el); };

  // 선택이 특정 attr=val 로 "완전히" 덮여있는지
  const selectionFullyHas = (attr, val) => {
    const s = window.getSelection();
    if (!s.rangeCount) return false;
    const r = s.getRangeAt(0);
    let root = r.commonAncestorContainer;
    // 텍스트 노드면 부모를 루트로 (TreeWalker가 텍스트노드 루트에선 아무것도 안 돌려줌)
    if (root.nodeType === 3) {
      let cur = root.parentElement, hit = false;
      while (cur && cur !== ed.current) { if (cur.getAttribute(attr) === val) { hit = true; break; } cur = cur.parentElement; }
      return hit;
    }
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    let node, any = false;
    while ((node = walker.nextNode())) {
      if (!s.containsNode(node, true)) continue;
      if (!node.nodeValue.trim()) continue;
      any = true;
      let cur = node.parentElement, hit = false;
      while (cur && cur !== ed.current) {
        if (cur.getAttribute(attr) === val) { hit = true; break; }
        cur = cur.parentElement;
      }
      if (!hit) return false;
    }
    return any;
  };

  // 핵심: 현재 선택 범위에서 attr 서식을 벗겨냄 (부분/전체 모두 대응).
  const stripAttrInSelection = (attr) => {
    const s = window.getSelection();
    if (!s.rangeCount) return;
    let r = s.getRangeAt(0);
    if (r.collapsed) return;

    // 선택을 감싸는 attr 조상 span이 있으면, 조상을 선택 경계로 분할하여
    // 선택 부분이 조상 밖으로 나오게 한다 (앞/뒤 조각은 attr 유지).
    let anc = r.commonAncestorContainer;
    anc = anc.nodeType === 1 ? anc : anc.parentElement;
    let ancSpan = null, cur = anc;
    while (cur && cur !== ed.current) { if (cur.hasAttribute?.(attr) && !cur.hasAttribute("data-anchor")) { ancSpan = cur; } cur = cur.parentElement; }

    if (ancSpan) {
      // 빠른 경로: 선택이 조상 span 전체 텍스트를 덮으면 통째로 벗김 (양끝 잔여 방지)
      const spanText = (ancSpan.textContent || "");
      const selText = r.toString();
      const covers = spanText.trim().length > 0 && selText.trim() === spanText.trim();
      if (covers) {
        const marker = document.createTextNode("");
        ancSpan.parentNode.insertBefore(marker, ancSpan);
        unwrap(ancSpan);
        // 재선택: marker 다음부터 (대략) — 안전하게 전체 선택 유지
        const nr = document.createRange();
        nr.setStartAfter(marker);
        // 끝을 marker 다음 형제 텍스트 끝으로
        try { nr.setEnd(r.endContainer, r.endOffset); } catch { nr.collapse(true); }
        s.removeAllRanges(); s.addRange(nr); savedSel.current = nr.cloneRange();
        marker.remove();
        ed.current.normalize();
        return;
      }
      // ancSpan 전체를 [앞 | 선택 | 뒤] 세 조각으로 재구성
      const before = document.createRange();
      before.selectNodeContents(ancSpan);
      before.setEnd(r.startContainer, r.startOffset);
      const after = document.createRange();
      after.selectNodeContents(ancSpan);
      after.setStart(r.endContainer, r.endOffset);
      const beforeFrag = before.cloneContents();
      const afterFrag = after.cloneContents();
      const midFrag = r.cloneContents();
      // mid 안의 attr 제거
      const midHolder = document.createElement("span");
      midHolder.appendChild(midFrag);
      midHolder.querySelectorAll(`[${attr}]`).forEach((x) => { if (!x.hasAttribute("data-anchor")) unwrap(x); });

      const parent = ancSpan.parentNode;
      const frag = document.createDocumentFragment();
      const midNodes = [];
      // 앞/뒤 조각이 공백만이면 attr 없이 그대로 (형광 잔여 방지)
      const beforeOnlySpace = !beforeFrag.textContent.trim();
      const afterOnlySpace = !afterFrag.textContent.trim();
      if (beforeFrag.textContent) { if (beforeOnlySpace) { frag.appendChild(beforeFrag); } else { const b = ancSpan.cloneNode(false); b.appendChild(beforeFrag); frag.appendChild(b); } }
      while (midHolder.firstChild) { midNodes.push(midHolder.firstChild); frag.appendChild(midHolder.firstChild); }
      if (afterFrag.textContent) { if (afterOnlySpace) { frag.appendChild(afterFrag); } else { const a = ancSpan.cloneNode(false); a.appendChild(afterFrag); frag.appendChild(a); } }
      parent.replaceChild(frag, ancSpan);
      if (midNodes.length) {
        const nr = document.createRange();
        nr.setStartBefore(midNodes[0]); nr.setEndAfter(midNodes[midNodes.length - 1]);
        s.removeAllRanges(); s.addRange(nr); savedSel.current = nr.cloneRange();
      }
      ed.current.normalize();
      return;
    }

    // 조상 span 없음: 선택 내부의 attr span들만 제거
    const frag = r.extractContents();
    const holder = document.createElement("span");
    holder.appendChild(frag);
    holder.querySelectorAll(`[${attr}]`).forEach((x) => { if (!x.hasAttribute("data-anchor")) unwrap(x); });
    const nodes = [];
    const cleaned = document.createDocumentFragment();
    while (holder.firstChild) { nodes.push(holder.firstChild); cleaned.appendChild(holder.firstChild); }
    r.insertNode(cleaned);
    if (nodes.length) {
      const nr = document.createRange();
      nr.setStartBefore(nodes[0]); nr.setEndAfter(nodes[nodes.length - 1]);
      s.removeAllRanges(); s.addRange(nr); savedSel.current = nr.cloneRange();
    }
  };

  const wrapSlot = (attr, val) => {
    ed.current?.focus();
    const r = restoreSel();
    if (!r || r.collapsed) { flash("먼저 구간을 선택하세요"); return; }

    if (selectionFullyHas(attr, val)) {
      stripAttrInSelection(attr); // 토글 OFF
      rememberSel(); onInput(); flash("서식 해제");
      return;
    }
    // 적용/교체: 기존 같은-attr 먼저 벗기고 새로 씌움
    stripAttrInSelection(attr);
    const s = window.getSelection();
    if (s.rangeCount && !s.getRangeAt(0).collapsed) {
      const R = s.getRangeAt(0); const hid = "hl_" + uid();
      const cfg = (span) => { span.setAttribute(attr, val); if (attr === "data-hl") span.setAttribute("data-id", hid); };
      if (crossesBlocks(R)) wrapEachText(R, cfg); else applyWrap(R, cfg);
    }
    rememberSel(); onInput();
  };

  // ── 형광 구간 설명(선택) ──────────────────────────────
  const ensureHlId = (el) => { let id = el.getAttribute("data-id"); if (!id) { id = uid(); el.setAttribute("data-id", id); } return id; };
  const openHlEditor = (id) => { const el = ed.current?.querySelector(`[data-hl][data-id="${id}"]`); setHlEditor({ id, slot: el?.getAttribute("data-hl") || "h1", note: hlMeta[id]?.note || "", tags: (hlMeta[id]?.tags || []).map((t) => "#" + t).join(" ") }); };
  const saveHl = (data) => {
    const els = [...(ed.current?.querySelectorAll(`[data-hl][data-id="${data.id}"]`) || [])];
    const note = (data.note || "").trim();
    const tags = [...new Set((data.tags || "").match(/[^\s#]+/g) || [])];
    if (data.remove) { els.forEach((x) => unwrap(x)); setHlMeta((m) => { const n = { ...m }; delete n[data.id]; saveHlMeta(n); return n; }); setHlEditor(null); onInput(); flash("형광을 뺐어요"); return; }
    setHlMeta((m) => { const n = { ...m }; if (note || tags.length) n[data.id] = { ...(m[data.id] || {}), note, tags }; else delete n[data.id]; saveHlMeta(n); return n; });
    els.forEach((el) => { if (data.slot) el.setAttribute("data-hl", data.slot); if (note || tags.length) el.setAttribute("data-hlnote", "1"); else el.removeAttribute("data-hlnote"); });
    setHlEditor(null); onInput(); flash(note || tags.length ? "형광 저장" : "형광 저장 (메모 없음)");
  };

  const clearFmt = () => {
    ed.current?.focus(); restoreSel();
    const s = window.getSelection();
    // 선택 없음(커서만) → 현재 서식(형광·글씨색·굵게 등) 밖으로 빠져나가 새로 쓰기 시작
    if (s && s.rangeCount && s.getRangeAt(0).collapsed) {
      const r = s.getRangeAt(0); const host = r.startContainer.nodeType === 1 ? r.startContainer : r.startContainer.parentNode;
      const fmt = host?.closest?.('[data-hl],[data-fc],b,strong,i,em,u,s,strike,del');
      if (fmt && ed.current.contains(fmt)) {
        const zwsp = document.createTextNode("​"); fmt.after(zwsp);
        const nr = document.createRange(); nr.setStart(zwsp, 1); nr.collapse(true);
        s.removeAllRanges(); s.addRange(nr); savedSel.current = nr.cloneRange();
        flash("서식 끊음 — 여기서부터 새로");
        return;
      }
      flash("서식 밖이에요");
      return;
    }
    document.execCommand("removeFormat", false, null);
    stripAttrInSelection("data-hl");
    restoreSel();
    stripAttrInSelection("data-fc");
    rememberSel(); onInput();
  };

  // ── 포인트 앵커 (칩) ─────────────────────────────────
  const buildChip = (type, label, data = {}) => {
    const chip = document.createElement("span");
    chip.setAttribute("data-anchor", type);
    chip.setAttribute("data-id", uid());
    chip.setAttribute("data-label", label);
    chip.setAttribute("contenteditable", "false");
    chip.className = "chip chip-" + type;
    Object.entries(data).forEach(([k, v]) => chip.setAttribute(k, v));
    return chip;
  };

  const insertNodeAtCaret = (node, trailingSpace = true) => {
    ed.current?.focus();
    let r = restoreSel();
    if (!r) { r = document.createRange(); r.selectNodeContents(ed.current); r.collapse(false); }
    r.collapse(false);
    r.insertNode(node);
    const s = window.getSelection();
    const nr = document.createRange();
    if (trailingSpace) { const sp = document.createTextNode("\u00A0"); node.after(sp); nr.setStartAfter(sp); }
    else nr.setStartAfter(node);
    nr.collapse(true);
    s.removeAllRanges(); s.addRange(nr);
    savedSel.current = nr.cloneRange();
  };

  const actTs = () => {
    const chip = buildChip("ts", nowStamp(), { "data-day": dayKey(), "data-role": "open" });
    renderTsChip(chip);
    insertNodeAtCaret(chip);
    onInput();
    flash("타임스탬프");
  };
  // ts 칩 내부 렌더 (라벨 + 닫기 아이콘)
  const renderTsChip = (chip) => {
    const label = chip.getAttribute("data-label");
    chip.innerHTML = `<span class="chip-txt">◷\u2009${esc(label)}</span>`;
  };

  const actMood = () => { rememberSel(); setMoodEditor({}); };
  const openMoodEdit = (a) => {
    // 기존 무드 칩에서 값 역파싱
    const el = ed.current?.querySelector(`[data-id="${a.id}"]`);
    const scale = a.scale ? Number(a.scale) : 0;
    // label에서 이모지/멘트 분리 시도 (첫 토큰이 이모지면 이모지, 나머지 멘트)
    const label = a.label || "";
    const emojiMatch = label.match(/^\p{Emoji}/u);
    const emoji = emojiMatch ? emojiMatch[0] : "";
    const note = emoji ? label.slice(emoji.length).trim() : label;
    setMoodEditor({ edit: a.id, scale, emoji, note, diary: moodMeta[a.id]?.diary || "" });
  };
  const insertMood = ({ scale, emoji, note, diary }) => {
    const label = [emoji, note].filter(Boolean).join(" ") || (scale ? MOOD_SCALE[scale].emoji : "☺");
    const editId = moodEditor?.edit;
    if (editId) {
      // 기존 칩 갱신
      const el = ed.current?.querySelector(`[data-id="${editId}"]`);
      if (el) {
        el.setAttribute("data-label", label);
        el.setAttribute("data-scale", scale || "");
        el.innerHTML = `${scale ? `<span class="mood-dot" style="background:${MOOD_SCALE[scale].color}"></span>` : ""}${esc(label)}`;
      }
      setMoodMeta((m) => { const n = { ...m }; if (diary) n[editId] = { diary }; else delete n[editId]; saveMoodMeta(n); return n; });
      onInput(); setMoodEditor(null); flash("무드 수정됨");
      return;
    }
    const mid = uid();
    const chip = buildChip("mood", label, { "data-day": dayKey(), "data-ts": nowStamp(), "data-scale": scale || "" });
    chip.setAttribute("data-id", mid);
    chip.innerHTML = `${scale ? `<span class="mood-dot" style="background:${MOOD_SCALE[scale].color}"></span>` : ""}${esc(label)}`;
    insertNodeAtCaret(chip);
    if (diary) { setMoodMeta((m) => { const n = { ...m, [mid]: { diary } }; saveMoodMeta(n); return n; }); }
    onInput(); setMoodEditor(null); flash("무드 " + label);
  };

  // 타임스탬프 닫기 — 현재 커서 위치에 닫는 칩 삽입 (끝 시간 기록)
  const closeTs = (openId) => {
    const open = ed.current?.querySelector(`[data-id="${openId}"]`);
    if (!open) return;
    const startLabel = open.getAttribute("data-label");
    const endLabel = nowStamp().slice(-8); // 현재 시각을 끝 시간으로 (HH:MM:SS 뒤쪽) — 실제로는 시:분
    const endTime = nowTime();
    const closeChip = buildChip("ts", endTime, { "data-role": "close", "data-openid": openId, "data-start": startLabel });
    closeChip.innerHTML = `<span class="chip-txt">⌟ ${esc(endTime)} 끝</span>`;
    closeChip.classList.add("chip-ts-close");
    insertNodeAtCaret(closeChip);
    open.setAttribute("data-closed", "1");
    open.setAttribute("data-end", endTime); // 여는 칩에도 끝 시간 기록 (모아보기용)
    onInput();
    setActiveTsId(null);
    setCloseMenu(null);
    flash("타임스탬프 구간 닫힘");
  };

  // ── 범위 앵커 ────────────────────────────────────────
  const wrapAnchor = (type, label, data = {}) => {
    ed.current?.focus();
    const r = restoreSel();
    if (!r || r.collapsed) { flash("먼저 구간을 선택하세요"); return false; }
    applyWrap(r, (span) => {
      span.setAttribute("data-anchor", type);
      span.setAttribute("data-id", uid());
      span.setAttribute("data-label", label);
      span.className = "amark amark-" + type;
      if (type === "tag" || type === "person") {
        const [bg, fg] = colorOf(label);
        span.style.setProperty("--lblbg", bg);
        span.style.setProperty("--lblfg", fg);
      }
      Object.entries(data).forEach(([k, v]) => span.setAttribute(k, v));
    });
    rememberSel(); onInput();
    return true;
  };

  const actBlock = () => {
    const n = index.filter((a) => a.type === "block").length + 1;
    const label = `Block_${dayKey()}_${pad(n)}`;
    ed.current?.focus();
    const r = restoreSel();
    if (r && !r.collapsed) { const before = new Set([...ed.current.querySelectorAll('[data-anchor="block"]')].map((b) => b.getAttribute("data-id"))); if (wrapAnchor("block", label, { "data-created": nowStamp() })) { flash("블럭 · " + label); const nb = [...ed.current.querySelectorAll('[data-anchor="block"]')].find((b) => !before.has(b.getAttribute("data-id"))); if (nb) setTimeout(() => openTitlePick(nb), 60); } return; }
    // 선택 없음 → 빈 블럭 박스 생성 + 안에 커서
    const span = document.createElement("span");
    span.setAttribute("data-anchor", "block"); span.setAttribute("data-id", uid());
    span.setAttribute("data-label", label); span.setAttribute("data-created", nowStamp());
    span.className = "amark amark-block";
    span.appendChild(document.createElement("br"));
    insertNodeAtCaret(span, false);
    // 커서를 블럭 안으로
    const s = window.getSelection(); const nr = document.createRange();
    nr.setStart(span, 0); nr.collapse(true); s.removeAllRanges(); s.addRange(nr); savedSel.current = nr.cloneRange();
    onInput(); flash("빈 블럭 · 바로 입력하세요");
  };
  // 블럭 범위 재설정: 팝업 닫고 재지정 모드로
  const startReselectBlock = (id) => {
    const el = ed.current?.querySelector(`[data-id="${id}"]`);
    if (!el) return;
    setBlockEditor(null);
    setReselectBlock({ id, label: el.getAttribute("data-label") });
    flash("블럭 범위를 다시 드래그하세요");
  };
  const confirmReselectBlock = () => {
    const info = reselectBlock;
    if (!info) return;
    const old = ed.current?.querySelector(`[data-id="${info.id}"]`);
    const s = window.getSelection();
    if (!s.rangeCount || s.getRangeAt(0).collapsed || !ed.current.contains(s.anchorNode)) { flash("새 범위를 드래그한 뒤 확인하세요"); return; }
    const R = s.getRangeAt(0).cloneRange();
    if (old) {
      // 기존 블럭의 배지·접기핸들 제거 후 언랩 (내용은 흐름에 남음, R은 유효 유지)
      old.querySelectorAll(".blk-badge,.blk-fold,.blk-gear,.blk-desctag,.blk-status").forEach((x) => x.remove());
      const created = old.getAttribute("data-created") || nowStamp();
      // R이 old 내부를 가리키면 언랩해도 노드 identity 유지되어 유효
      unwrap(old);
      // 새 범위를 같은 id/label로 블럭 지정
      try {
        applyWrap(R, (span) => {
          span.setAttribute("data-anchor", "block");
          span.setAttribute("data-id", info.id);
          span.setAttribute("data-label", info.label);
          span.setAttribute("data-created", created);
          span.className = "amark amark-block";
        });
      } catch { flash("범위가 겹쳐서 실패 — 다시 시도하세요"); }
    }
    setReselectBlock(null);
    onInput();
    flash("블럭 범위 변경됨");
  };
  // 형광 범위 고치기: 옛 형광을 풀고 새 범위에 같은 색·같은 id(메모 유지)로 다시 칠함
  const confirmReselectHl = () => {
    const info = reselectHl; if (!info || !ed.current) return;
    const s = window.getSelection();
    let R = s && s.rangeCount && !s.getRangeAt(0).collapsed && ed.current.contains(s.anchorNode) ? s.getRangeAt(0).cloneRange() : null;
    if (!R && savedSel.current && !savedSel.current.collapsed) R = savedSel.current.cloneRange();
    if (!R) { flash("새 범위를 드래그한 뒤 확인하세요"); return; }
    const olds = [...ed.current.querySelectorAll(`[data-hl][data-id="${info.id}"]`)];
    const slot = olds[0]?.getAttribute("data-hl") || info.slot;
    const hadNote = olds.some((o) => o.getAttribute("data-hlnote") === "1");
    olds.forEach((o) => unwrap(o));
    try {
      const cfg = (span) => { span.setAttribute("data-hl", slot); span.setAttribute("data-id", info.id); if (hadNote) span.setAttribute("data-hlnote", "1"); };
      if (crossesBlocks(R)) wrapEachText(R, cfg); else applyWrap(R, cfg);
    } catch { flash("범위가 겹쳐서 실패 — 다시 시도하세요"); }
    setReselectHl(null); s?.removeAllRanges?.();
    onInput(); flash("형광 범위를 고쳤어요 · 메모 그대로");
  };
  // 삽입된 조각의 앵커 data-id 재발급 (중복 방지)
  const refreshIds = (frag) => { frag.querySelectorAll("[data-id]").forEach((x) => x.setAttribute("data-id", uid())); };
  // 블럭 해제: 블럭 껍데기 제거, 선택한 안(들)을 본문에 남김
  const dissolveBlock = (id, keepIndices) => {
    const el = ed.current?.querySelector(`[data-id="${id}"]`);
    if (!el) return;
    const label = el.getAttribute("data-label");
    const meta = blockMeta[label] || {};
    let variants = meta.variants ? [...meta.variants] : [blockInnerHTML(el)];
    const active = meta.activeVariant ?? 0;
    variants[active] = blockInnerHTML(el); // 현재 안 최신화
    const idxs = (keepIndices && keepIndices.length ? keepIndices : [active]).filter((i) => i >= 0 && i < variants.length);
    const html = idxs.map((i) => variants[i]).join('<hr class="hr-divider" data-hrstyle="solid" contenteditable="false">');
    const holder = document.createElement("span");
    holder.innerHTML = html;
    holder.querySelectorAll(".blk-badge,.blk-fold,.blk-gear,.blk-desctag,.blk-status").forEach((x) => x.remove());
    refreshIds(holder);
    const parent = el.parentNode;
    while (holder.firstChild) parent.insertBefore(holder.firstChild, el);
    parent.removeChild(el);
    setBlockMeta((m) => { const n = { ...m }; delete n[label]; saveBlockMeta(n); return n; });
    onInput();
    flash(idxs.length > 1 ? `블럭 해제 · ${idxs.length}개 안 남김` : "블럭 해제됨");
  };
  // 접기/펼치기 (팝업·프로그램에서)
  const toggleFold = (id) => {
    const el = ed.current?.querySelector(`[data-id="${id}"]`);
    if (!el) return;
    const folded = el.getAttribute("data-folded") === "1";
    if (folded) el.removeAttribute("data-folded"); else el.setAttribute("data-folded", "1");
    const fold = el.querySelector(":scope > .blk-fold"); if (fold) fold.textContent = folded ? "▾" : "▸";
    setBlockEditor(null); saveHTML(); flash(folded ? "펼침" : "접힘");
  };
  // ── 자동 스냅샷 히스토리 (undo와 별개 · 과거 시점 복원) ──
  const snapDataRef = useRef({});
  useEffect(() => { snapDataRef.current = { blockMeta, tagMeta, moodMeta, bookmarkMeta, hlMeta, linkGraph, people }; });
  const lastSnapHtmlRef = useRef("");
  const takeSnapshotHist = (force, why, htmlOverride) => {
    if (!ed.current) return;
    const html = htmlOverride || ed.current.innerHTML;
    if (!html || html.length < 20) return;
    if (!force && html === lastSnapHtmlRef.current) return;
    if (!htmlOverride) lastSnapHtmlRef.current = html;
    const d = snapDataRef.current;
    const snap = { t: Date.now(), why: why || "", html, tab: tabsRef.current.active, blockMeta: d.blockMeta, tagMeta: d.tagMeta, moodMeta: d.moodMeta, bookmarkMeta: d.bookmarkMeta, hlMeta: d.hlMeta, linkGraph: d.linkGraph, people: d.people };
    // 최근 15개 + 그 밖엔 날마다 마지막 1개씩 14일
    setSnaps((s) => {
      const all = [snap, ...s];
      const recent = all.slice(0, 15); const seen = new Set(recent.map((x) => new Date(x.t).toDateString()));
      const daily = []; for (const x of all.slice(15)) { const k = new Date(x.t).toDateString(); if (!seen.has(k) && daily.length < 14) { seen.add(k); daily.push(x); } }
      const n = [...recent, ...daily]; saveSnaps(n); return n;
    });
    if (force && !why) flash("스냅샷 저장됨");
  };
  useEffect(() => { const iv = setInterval(() => takeSnapshotHist(false), 5 * 60 * 1000); return () => clearInterval(iv); }, []); // eslint-disable-line
  const restoreSnap = (snap) => {
    if (!ed.current || !snap) return;
    takeSnapshotHist(true, "복원 직전"); // 복원 전 현재 상태도 스냅샷
    if (snap.tabs) adoptTabs(snap); else { if (snap.tab && snap.tab !== tabsRef.current.active && tabsRef.current.list.some((t) => t.id === snap.tab)) switchTab(snap.tab); ed.current.innerHTML = snap.html; }
    blockCache.current = null;
    restoreMeta({ blockMeta: snap.blockMeta || {}, tagMeta: snap.tagMeta || {}, moodMeta: snap.moodMeta || {}, bookmarkMeta: snap.bookmarkMeta || {}, people: snap.people || [] });
    if (snap.hlMeta) { setHlMeta(snap.hlMeta); saveHlMeta(snap.hlMeta); }
    if (snap.linkGraph) { setLinkGraph(snap.linkGraph); saveLinkGraph(snap.linkGraph); }
    blockMetaRef.current = snap.blockMeta || {}; bookmarkMetaRef.current = snap.bookmarkMeta || {};
    ensureFoldHandles(); scan(); saveHTML();
    setShowHistory(false); flash("이 시점으로 복원");
  };
  // 모든 블럭 접기/펼치기 (일부만 펼쳐져 있어도 상태 통일)
  const foldAllBlocks = (kind = "block") => {
    if (!ed.current) return;
    const blks = kind === "scrap" ? [] : [...ed.current.querySelectorAll('[data-anchor="block"]')];
    const scs = kind === "block" ? [] : [...ed.current.querySelectorAll(".scrap")];
    if (!blks.length && !scs.length) { flash(kind === "scrap" ? "접기 상자가 없어요" : kind === "block" ? "블럭이 없어요" : "블럭·접기가 없어요"); return; }
    const anyOpen0 = [...blks, ...scs].some((b) => b.getAttribute("data-folded") !== "1");
    scs.forEach((b) => { if (anyOpen0) b.setAttribute("data-folded", "1"); else b.removeAttribute("data-folded"); });
    if (!blks.length) { saveHTML(); flash(anyOpen0 ? "접기 모두 접음" : "접기 모두 펼침"); return; }
    const anyOpen = anyOpen0;
    blks.forEach((b) => {
      if (anyOpen) b.setAttribute("data-folded", "1"); else b.removeAttribute("data-folded");
      const fh = b.querySelector(":scope > .blk-fold"); if (fh) fh.textContent = anyOpen ? "▸" : "▾";
    });
    saveHTML(); flash(anyOpen ? "모두 접음" : "모두 펼침");
  };
  // 요소 전환 (승격): 범위 앵커(태그·사람·북마크·블럭) 간 타입 변경
  const convertAnchor = (id, to) => {
    const el = ed.current?.querySelector(`[data-id="${id}"]`);
    if (!el) return;
    const from = el.getAttribute("data-anchor");
    if (from === to) return;
    const label = el.getAttribute("data-label") || el.textContent;
    if (from === "block") { el.querySelectorAll(".blk-badge,.blk-fold,.blk-gear,.blk-desctag,.blk-status").forEach((x) => x.remove()); el.removeAttribute("data-folded"); setBlockMeta((m) => { const n = { ...m }; delete n[el.getAttribute("data-label")]; saveBlockMeta(n); return n; }); }
    el.setAttribute("data-anchor", to);
    el.className = "amark amark-" + to;
    ["data-kind", "data-created", "data-ts", "data-folded"].forEach((a) => el.removeAttribute(a));
    el.style.removeProperty("--lblbg"); el.style.removeProperty("--lblfg");
    if (to === "tag" || to === "person") { const [bg, fg] = colorOf(label); el.style.setProperty("--lblbg", bg); el.style.setProperty("--lblfg", fg); if (to === "person") el.setAttribute("data-kind", "real"); }
    if (to === "bookmark") el.setAttribute("data-ts", nowStamp());
    if (to === "block") { el.setAttribute("data-created", nowStamp()); const n = index.filter((a) => a.type === "block").length + 1; el.setAttribute("data-label", `Block_${dayKey()}_${pad(n)}`); }
    onInput(); flash(`${CONV_NAME[from] || from} → ${CONV_NAME[to] || to} 전환`);
  };

  const actTag = () => { const l = prompt("태그 이름")?.trim(); if (l && wrapAnchor("tag", l)) flash("#" + l); };
  // 태그 넣기: 선택 구간이 있으면 감싸고, 없으면 커서에 태그 삽입
  const insertTag = (name) => {
    name = normName(name); if (!name) return;
    ed.current?.focus();
    const r = restoreSel();
    if (r && !r.collapsed) { wrapAnchor("tag", name); flash("#" + name); return; }
    const span = document.createElement("span");
    span.setAttribute("data-anchor", "tag"); span.setAttribute("data-id", uid()); span.setAttribute("data-label", name);
    span.className = "amark amark-tag";
    const [bg, fg] = colorOf(name); span.style.setProperty("--lblbg", bg); span.style.setProperty("--lblfg", fg);
    span.textContent = name;
    span.setAttribute("contenteditable", "false");
    insertNodeAtCaret(span);
    onInput(); flash("#" + name);
  };
  const actBookmark = () => {
    rememberSel();
    const s = window.getSelection();
    const selectedText = s && s.rangeCount ? s.getRangeAt(0).toString().trim().slice(0, 40) : "";
    setBookmarkEditor({ name: selectedText || "", desc: "", fields: {} });
  };
  const saveBookmarkNew = (data) => {
    if (!data.name.trim()) { setBookmarkEditor(null); return; }
    restoreSel();
    const stamp = nowStamp();
    if (wrapAnchor("bookmark", data.name.trim(), { "data-ts": stamp })) {
      const el = [...ed.current.querySelectorAll('[data-anchor="bookmark"]')].reverse().find((x) => x.getAttribute("data-label") === data.name.trim());
      if (el) {
        const bid = el.getAttribute("data-id");
        const n = { ...bookmarkMetaRef.current, [bid]: { desc: data.desc || "", fields: data.fields || {}, created: stamp } };
        bookmarkMetaRef.current = n;
        setBookmarkMeta(() => { saveBookmarkMeta(n); return n; });
        ensureFoldHandles(); saveHTML();
      }
      flash("★ " + data.name.trim());
    }
    setBookmarkEditor(null);
  };
  // 기존 북마크 더보기 (세부 편집)
  const openBookmarkEdit = (id) => {
    const el = ed.current?.querySelector(`[data-id="${id}"]`);
    if (!el) return;
    const meta = bookmarkMeta[id] || {};
    setBookmarkEditor({ editId: id, name: el.getAttribute("data-label") || "", desc: meta.desc || "", fields: meta.fields || {}, created: meta.created || el.getAttribute("data-ts") || "" });
  };
  const saveBookmarkEdit = (data) => {
    const el = ed.current?.querySelector(`[data-id="${data.editId}"]`);
    if (el && data.name.trim()) el.setAttribute("data-label", data.name.trim());
    const n = { ...bookmarkMetaRef.current, [data.editId]: { desc: data.desc || "", fields: data.fields || {}, created: data.created || "" } };
    bookmarkMetaRef.current = n;
    setBookmarkMeta(() => { saveBookmarkMeta(n); return n; });
    setBookmarkEditor(null);
    onInput(); flash("북마크 수정됨");
  };
  // ── 하이퍼링크 (스크랩) ───────────────────────────────
  const normalizeUrl = (u) => { u = (u || "").trim(); if (!u) return ""; if (!/^https?:\/\//i.test(u)) u = "https://" + u; return u; };
  const hostOf = (u) => { try { return new URL(normalizeUrl(u)).hostname.replace(/^www\./, ""); } catch { return (u || "").replace(/^https?:\/\//, "").split("/")[0]; } };
  const faviconUrl = (u) => `https://www.google.com/s2/favicons?domain=${encodeURIComponent(hostOf(u))}&sz=32`;
  // 소셜 네트워크면 @계정명, 아니면 null
  const SOCIAL_HOSTS = { "twitter.com": 1, "x.com": 1, "instagram.com": 1, "facebook.com": 1, "tiktok.com": 1, "threads.net": 1, "github.com": 1, "youtube.com": 1, "t.me": 1, "telegram.me": 1, "weibo.com": 1, "xiaohongshu.com": 1, "bsky.app": 1, "linkedin.com": 1, "mastodon.social": 1 };
  const socialHandle = (u) => {
    try {
      const url = new URL(normalizeUrl(u)); const host = url.hostname.replace(/^www\./, "");
      if (!SOCIAL_HOSTS[host]) return null;
      const segs = url.pathname.split("/").filter(Boolean);
      let seg = segs[0] || ""; if (!seg) return null;
      if (host.includes("linkedin.com")) { if (seg === "in" && segs[1]) seg = segs[1]; else return null; }
      if (host.includes("youtube.com")) { if (!seg.startsWith("@") && seg !== "c" && seg !== "user") return null; if ((seg === "c" || seg === "user") && segs[1]) seg = segs[1]; }
      seg = seg.replace(/^@/, "");
      if (/^(watch|shorts|p|reel|reels|status|home|explore|hashtag|search|i|intent|share|about|help|login)$/i.test(seg)) return null;
      return "@" + seg;
    } catch { return null; }
  };
  // 기본 제목: 소셜이면 @계정, 아니면 풀주소
  const defaultLinkLabel = (u) => socialHandle(u) || normalizeUrl(u);
  // 페이지 제목 best-effort (온라인일 때만, 실패 시 도메인). 리더 프록시 경유 — 네트워크 없으면 조용히 포기.
  const fetchTitle = async (u) => {
    const url = normalizeUrl(u);
    try {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 7000);
      const res = await fetch("https://r.jina.ai/" + url, { signal: ctrl.signal, headers: { "X-Return-Format": "text" } });
      clearTimeout(timer);
      if (res.ok) {
        const txt = await res.text();
        const m = txt.match(/^Title:\s*(.+)$/m) || txt.match(/<title[^>]*>([^<]+)<\/title>/i);
        if (m && m[1].trim()) return m[1].trim().slice(0, 120);
      }
    } catch {}
    return "";
  };
  const renderLinkChip = (chip) => {
    const label = chip.getAttribute("data-label") || hostOf(chip.getAttribute("data-url"));
    const url = chip.getAttribute("data-url") || "";
    chip.innerHTML = `<img class="lk-fav" src="${esc(faviconUrl(url))}" alt="" onerror="this.style.display='none'"><span class="chip-txt">${esc(label)}</span><span class="lk-ext">↗</span>`;
  };
  const actLink = () => {
    rememberSel();
    const s = window.getSelection();
    const sel = s && s.rangeCount ? s.getRangeAt(0).toString().trim() : "";
    const looksUrl = /^(https?:\/\/|www\.)\S+$/i.test(sel) || /\.\w{2,}(\/|$)/.test(sel);
    setLinkEditor(looksUrl ? { url: sel, label: "", note: "" } : { url: "", label: sel.slice(0, 80), note: "" });
  };
  const saveLinkNew = (data) => {
    const url = normalizeUrl(data.url);
    if (!url) { setLinkEditor(null); return; }
    const label = (data.label || "").trim() || defaultLinkLabel(url);
    restoreSel();
    const chip = buildChip("link", label, { "data-url": url });
    renderLinkChip(chip);
    insertNodeAtCaret(chip);
    if (data.note && data.note.trim()) {
      const lid = chip.getAttribute("data-id");
      setBookmarkMeta((m) => { const n = { ...m, ["lk_" + lid]: { note: data.note.trim() } }; saveBookmarkMeta(n); bookmarkMetaRef.current = n; return n; });
    }
    setLinkEditor(null);
    onInput(); flash("🔗 " + label);
  };
  const openLinkEdit = (id) => {
    const el = ed.current?.querySelector(`[data-id="${id}"]`);
    if (!el) return;
    setLinkEditor({ editId: id, url: el.getAttribute("data-url") || "", label: el.getAttribute("data-label") || "", note: bookmarkMeta["lk_" + id]?.note || "" });
  };
  const saveLinkEdit = (data) => {
    const el = ed.current?.querySelector(`[data-id="${data.editId}"]`);
    if (el) {
      const url = normalizeUrl(data.url);
      el.setAttribute("data-url", url);
      el.setAttribute("data-label", (data.label || "").trim() || defaultLinkLabel(url));
      renderLinkChip(el);
    }
    setBookmarkMeta((m) => { const n = { ...m, ["lk_" + data.editId]: { note: (data.note || "").trim() } }; saveBookmarkMeta(n); bookmarkMetaRef.current = n; return n; });
    setLinkEditor(null);
    onInput(); flash("링크 수정됨");
  };
  // ── 체크박스 ──────────────────────────────────────────
  const renderCheckChip = (chip) => {
    const done = chip.getAttribute("data-done") === "1";
    const moved = !done && chip.getAttribute("data-moved");
    const due = chip.getAttribute("data-due") || "";
    const kd = chip.getAttribute("data-ck") || ""; const drop = !done && chip.getAttribute("data-dropped") === "1";
    chip.innerHTML = `<span class="ck-box${kd ? " ck-k-" + kd : ""}">${ckGlyph(kd, done, moved, drop)}</span>${due ? `<span class="ck-due">⏰${due.slice(5)}</span>` : ""}${done && (chip.getAttribute("data-checked") || "").length >= 16 ? `<span class="ck-at">${chip.getAttribute("data-checked").slice(5, 16)}</span>` : ""}${drop && String(moved).length >= 16 ? `<span class="ck-at ck-at-drop">${String(moved).slice(5, 16)}</span>` : ""}${(() => { const mm = drop ? chip.getAttribute("data-why") : chip.getAttribute("data-dnote"); return mm ? `<span class="ck-memo${drop ? " drop" : ""}">✎ ${esc(mm)}</span>` : ""; })()}`;
    if (drop) chip.setAttribute("title", `폐기 ${moved}${chip.getAttribute("data-why") ? " · " + chip.getAttribute("data-why") : ""} (누르면 되살리기)`); else if (moved) chip.setAttribute("title", "다음 날로 넘김 " + moved); else chip.removeAttribute("title");
    if (done) { const dn = chip.getAttribute("data-dnote"); if (dn) chip.setAttribute("title", `완료 ${(chip.getAttribute("data-checked") || "").slice(0, 16)} · ${dn}`); }
    chip.classList.toggle("ck-drop", !!drop);
    chip.setAttribute("data-label", done ? "done" : "todo");
    if (done) chip.classList.add("ck-done"); else chip.classList.remove("ck-done");
  };
  const actCheck = (kd = "") => {
    const chip = buildChip("check", "todo", { "data-created": nowStamp(), "data-done": "0", "data-checked": "", ...(kd ? { "data-ck": kd } : {}) });
    renderCheckChip(chip);
    insertNodeAtCaret(chip);
    onInput(); flash(kd === "buy" ? "◇ 살 것" : kd === "o" ? "○ 동그라미" : "☐ 체크박스");
  };
  // 미룸/마이그레이션: 미완료 체크박스를 오늘 날짜로 복제해 문서 끝에 추가
  // 체크가 있는 줄 전체(앞에 붙은 태그·표식·사람·형광까지) 노드 목록
  const checkLineNodes = (el) => {
    const root = ed.current; let top = el;
    while (top.parentElement && top.parentElement !== root && !/^(DIV|P|LI|BLOCKQUOTE)$/.test(top.parentElement.tagName) && top.parentElement.getAttribute("data-anchor") !== "block") top = top.parentElement;
    const stop = (x) => x.nodeType === 1 && (x.tagName === "BR" || /^(DIV|P|BLOCKQUOTE)$/.test(x.tagName) || isElemB(x) || x.matches?.(".blk-badge,.blk-fold,.blk-gear,.blk-status,.blk-desctag"));
    let a = top; while (a.previousSibling && !stop(a.previousSibling)) a = a.previousSibling;
    const out = []; let x = a; while (x && !stop(x)) { out.push(x); x = x.nextSibling; }
    return out;
  };
  // 넘긴(▷) 체크 → 살아 있는 사본으로
  const checkLineText = (c) => { const h = document.createElement("div"); checkLineNodes(c).forEach((n) => h.appendChild(n.cloneNode(true))); h.querySelectorAll('[data-anchor="check"]').forEach((x) => x.remove()); return (h.textContent || "").replace(/\s+/g, " ").trim(); };
  const jumpMovedCheck = (chk) => {
    const t = checkLineText(chk); const all = [...ed.current.querySelectorAll('[data-anchor="check"]')]; const i = all.indexOf(chk);
    const live = all.slice(i + 1).find((c) => checkLineText(c) === t && (!c.getAttribute("data-moved") || c.getAttribute("data-done") === "1"));
    if (live) { live.scrollIntoView({ block: "center", behavior: "smooth" }); live.classList.add("flash"); setTimeout(() => live.classList.remove("flash"), 1200); flash(`▷ ${chk.getAttribute("data-moved")}에 넘긴 것 — 지금 자리로 왔어요`); }
    else flash(`▷ ${chk.getAttribute("data-moved")}에 넘김 · 이어진 자리를 못 찾음 (길게 눌러 되살리기)`);
  };
  const migrateChecks = (ids, opt = {}) => {
    if (!ed.current || !ids || !ids.length) return 0;
    const stamp = nowStamp(); const today = stamp.slice(0, 10);
    const frag = document.createDocumentFragment();
    frag.appendChild(document.createElement("br"));
    frag.appendChild(makeDivider("dashed"));
    const hdr = document.createElement("div"); hdr.textContent = `⟲ ${opt.auto ? "미완 이월" : "당김"} ${ids.length}건 · ${stamp}`; frag.appendChild(hdr);
    let n = 0; const seen = new Set(); const hlAdd = {};
    const root = ed.current;
    const isLineHost = (x) => x && x.nodeType === 1 && /^(DIV|P)$/.test(x.tagName) && !x.classList.contains("scrap") && !x.classList.contains("daybreak") && x.getAttribute("data-anchor") !== "block" && !x.querySelector(".scrap,hr,table,.daybreak");
    const isWall = (x) => x && x.nodeType === 1 && !isLineHost(x) && x.tagName !== "BR" && (/^(HR|TABLE|BLOCKQUOTE|DIV|P|UL|OL|PRE)$/.test(x.tagName) || x.classList.contains("daybreak"));
    // 체크 줄 묶음 바로 위의 "머리 줄"(예: 식재료 ◷ #쇼핑) — 태그째 따라가게
    const headerOf = (first) => {
      let host = first.parentNode !== root && isLineHost(first.parentNode) ? first.parentNode : null; let p = host ? host.previousSibling : first.previousSibling;
      for (let hop = 0; hop < 60 && p; hop++) {
        let lineNodes;
        if (isLineHost(p)) { lineNodes = [p]; p = p.previousSibling; }
        else if (isWall(p)) return null;
        else { if (p.nodeType === 1 && p.tagName === "BR") p = p.previousSibling; const ln = []; while (p && !(p.nodeType === 1 && p.tagName === "BR") && !isWall(p) && !isLineHost(p)) { ln.unshift(p); p = p.previousSibling; } lineNodes = ln; }
        const box = document.createElement("div"); lineNodes.forEach((x) => box.appendChild(x.cloneNode(true)));
        if (box.querySelector('[data-anchor="check"]')) continue;
        if (!box.textContent.replace(/[\s\u200b]/g, "")) return null;
        return box.querySelector('[data-anchor="tag"],[data-anchor="person"]') ? { key: lineNodes[0], box } : null;
      }
      return null;
    };
    const groups = []; // {kind, hkey, hbox, lines: []}
    ids.forEach((id) => {
      const el = ed.current.querySelector(`[data-anchor="check"][data-id="${id}"]`);
      if (!el || el.getAttribute("data-done") === "1" || el.getAttribute("data-moved")) return;
      const nodes = checkLineNodes(el);
      if (!nodes.length || seen.has(nodes[0])) return; seen.add(nodes[0]);
      const line = document.createElement("div");
      nodes.forEach((nd) => line.appendChild(nd.cloneNode(true)));
      const kind = el.getAttribute("data-ck") || ""; const h = headerOf(nodes[0]);
      let g = groups.find((x) => x.kind === kind && x.hkey === (h?.key || null)); if (!g) { g = { kind, hkey: h?.key || null, hbox: h?.box || null, lines: [] }; groups.push(g); }
      g.lines.push(line);
      // 줄 안의 체크: 원본은 ▷(넘김), 사본은 새 체크
      line.querySelectorAll('[data-anchor="check"]').forEach((c) => {
        const src = ed.current.querySelector(`[data-anchor="check"][data-id="${c.getAttribute("data-id")}"]`);
        if (c.getAttribute("data-done") === "1" || (src && src.getAttribute("data-moved"))) { c.remove(); return; } // 이미 끝났거나 넘긴 건 따라오지 않음
        if (src) { src.setAttribute("data-moved", today); renderCheckChip(src); }
        c.setAttribute("data-created", c.getAttribute("data-created") || stamp); c.removeAttribute("data-moved"); c.setAttribute("data-checked", "");
      });
      // 아이디 새로 (형광 메모는 따라감)
      line.querySelectorAll("[data-id]").forEach((c) => { const old = c.getAttribute("data-id"); const nid = (c.hasAttribute("data-hl") ? "hl_" : "") + uid(); c.setAttribute("data-id", nid); if (c.hasAttribute("data-hl") && hlMeta[old]) hlAdd[nid] = hlMeta[old]; });
      line.querySelectorAll('[data-anchor="check"]').forEach((c) => renderCheckChip(c));
      n++;
    });
    if (!n) return 0;
    // 종류별로(할 일 → 동그라미 → 살 것), 종류가 바뀌면 빈 줄 하나
    const KO = { "": 0, o: 1, buy: 2 }; groups.sort((a, b) => KO[a.kind] - KO[b.kind]);
    let prevKind = null;
    groups.forEach((g) => {
      if (prevKind !== null && prevKind !== g.kind) { const bl = document.createElement("div"); bl.appendChild(document.createElement("br")); frag.appendChild(bl); }
      prevKind = g.kind;
      if (g.hbox) { g.hbox.querySelectorAll("[data-id]").forEach((c) => c.setAttribute("data-id", (c.hasAttribute("data-hl") ? "hl_" : "") + uid())); frag.appendChild(g.hbox); }
      g.lines.forEach((l) => frag.appendChild(l));
    });
    if (Object.keys(hlAdd).length) setHlMeta((m) => { const nm = { ...m, ...hlAdd }; saveHlMeta(nm); return nm; });
    ed.current.appendChild(frag);
    onInput();
    try { ed.current.scrollTop = ed.current.scrollHeight; } catch {}
    flash(`${n}건 오늘로 당김 ✓`);
    return n;
  };
  // ◇ 살 것: 📌 살 것 칸 하나에 모음 / 산 것 비우기
  const BUY_NAME = "📌 살 것";
  const buySection = () => {
    const root = ed.current; const hr = [...root.querySelectorAll("hr.hr-divider")].find((h) => h.parentNode === root && (h.getAttribute("data-name") || "") === BUY_NAME);
    if (!hr) return null; let end = hr.nextSibling; while (end && !(end.nodeType === 1 && (end.matches?.("hr.hr-divider") || end.classList?.contains("daybreak")))) end = end.nextSibling;
    return { hr, end, has: (n) => { for (let x = hr.nextSibling; x && x !== end; x = x.nextSibling) if (x === n || (x.nodeType === 1 && x.contains(n))) return true; return false; } };
  };
  const gatherBuy = () => {
    if (!ed.current) return 0; const root = ed.current;
    let sec = buySection();
    const items = [...root.querySelectorAll('[data-anchor="check"][data-ck="buy"]')].filter((c) => c.getAttribute("data-done") !== "1" && !c.closest('[data-locked="1"]') && !c.closest(".scrap") && !(sec && sec.has(c)));
    if (!sec) { const br = document.createElement("br"); root.appendChild(br); const hr = makeDivider("dashed", { name: BUY_NAME }); root.appendChild(hr); sec = buySection(); }
    let n = 0;
    items.forEach((c) => {
      const nodes = checkLineNodes(c); if (!nodes.length) return;
      const last = nodes[nodes.length - 1]; const nx = last.nextSibling; const pv = nodes[0].previousSibling;
      const line = document.createElement("div"); nodes.forEach((nd) => line.appendChild(nd));
      // 빈 줄이 남지 않게: 앞뒤 BR 하나 정리
      if (nx && nx.nodeType === 1 && nx.tagName === "BR" && (!pv || (pv.nodeType === 1 && pv.tagName === "BR") || pv === null)) nx.remove();
      else if (pv && pv.nodeType === 1 && pv.tagName === "BR" && (!nx || (nx.nodeType === 1 && /^(DIV|P|HR)$/.test(nx.tagName)))) pv.remove();
      const par = pv?.parentNode || nx?.parentNode; if (par && par !== root && par.nodeType === 1 && /^(DIV|P)$/.test(par.tagName) && !par.textContent.replace(/[\s\u200b]/g, "") && !par.querySelector("[data-anchor],img,hr")) par.remove();
      sec.end ? root.insertBefore(line, sec.end) : root.appendChild(line); n++;
    });
    onInput(); setTimeout(() => { try { sec.hr.scrollIntoView({ block: "start", behavior: "smooth" }); } catch {} }, 60);
    flash(n ? `◇ ${n}건 ${BUY_NAME}으로 모음` : `${BUY_NAME}: 새로 모을 건 없음`);
    return n;
  };
  const clearBought = () => {
    const sec = ed.current && buySection(); if (!sec) { flash(`${BUY_NAME} 칸이 아직 없어요`); return 0; }
    const done = []; for (let x = sec.hr.nextSibling; x && x !== sec.end; x = x.nextSibling) if (x.nodeType === 1) x.querySelectorAll?.('[data-anchor="check"][data-ck="buy"][data-done="1"]').forEach((c) => done.push(c)), x.matches?.('[data-anchor="check"][data-ck="buy"][data-done="1"]') && done.push(x);
    if (!done.length) { flash("◆ 산 것 없음"); return 0; }
    if (!window.confirm(`${BUY_NAME}에서 ◆ 산 것 ${done.length}건을 지울까요? (실행취소로 되돌릴 수 있어요)`)) return 0;
    done.forEach((c) => { if (!c.isConnected) return; const nodes = checkLineNodes(c); const par = nodes[0]?.parentNode; const nx = nodes[nodes.length - 1]?.nextSibling; nodes.forEach((nd) => nd.remove()); if (par && par !== ed.current && /^(DIV|P)$/.test(par.tagName) && !par.textContent.replace(/[\s\u200b]/g, "") && !par.querySelector("[data-anchor],img,hr")) par.remove(); else if (nx && nx.nodeType === 1 && nx.tagName === "BR") nx.remove(); });
    onInput(); flash(`◆ ${done.length}건 비움`); return done.length;
  };
  // ✕ 폐기: 끌올 대신 "이 날짜에 버림" (+사유). 원래 자리에 ✕로 남고 문서 끝에 기록 한 줄
  const dropChecks = (ids, why0) => {
    if (!ed.current || !ids || !ids.length) return 0;
    const why = why0 === undefined ? window.prompt(`✕ ${ids.length}건 폐기 — 사유 (비워도 돼요)`, "") : why0;
    if (why === null) return 0;
    const stamp = nowStamp(); const w = (why || "").replace(/[{}\n>]/g, " ").trim(); let n = 0;
    ids.forEach((id) => { const el = ed.current.querySelector(`[data-anchor="check"][data-id="${id}"]`); if (!el || el.getAttribute("data-done") === "1" || el.getAttribute("data-moved")) return; el.setAttribute("data-moved", stamp); el.setAttribute("data-dropped", "1"); if (w) el.setAttribute("data-why", w); else el.removeAttribute("data-why"); renderCheckChip(el); n++; });
    if (!n) return 0;
    maybeDaybreak();
    const root = ed.current; const lc = root.lastChild; if (lc && !(lc.nodeType === 1 && (lc.tagName === "BR" || /^(DIV|P|HR)$/.test(lc.tagName)))) root.appendChild(document.createElement("br"));
    const line = document.createElement("div"); line.className = "ck-droplog"; line.textContent = `✕ 폐기 ${n}건 · ${stamp}${w ? " · " + w : ""}`; root.appendChild(line);
    onInput(); flash(`✕ ${n}건 폐기`); return n;
  };
  // 날짜가 바뀌었을 때: 어제까지 못 끝낸 체크
  const staleChecks = (opt = {}) => {
    const today = nowStamp().slice(0, 10);
    return [...(ed.current?.querySelectorAll('[data-anchor="check"]') || [])].filter((c) => (opt.kinds ? opt.kinds[c.getAttribute("data-ck") || ""] : true) && c.getAttribute("data-done") !== "1" && !c.getAttribute("data-moved") && !c.closest('[data-locked="1"]') && (c.getAttribute("data-created") || "").slice(0, 10) && (c.getAttribute("data-created") || "").slice(0, 10) < today).map((c) => c.getAttribute("data-id"));
  };
  const carryModeRef = useRef("ask"); useEffect(() => { carryModeRef.current = carryMode; }, [carryMode]);
  const checkCarry = () => {
    if (!ed.current) return;
    const today = nowStamp().slice(0, 10);
    if (lastCarryRef.current === today || carryModeRef.current === "off") return;
    const ids = staleChecks({ kinds: carryKindsRef.current });
    if (!ids.length) { lastCarryRef.current = today; setCarryTick((t) => t + 1); return; }
    if (carryModeRef.current === "auto") { maybeDaybreak(); migrateChecks(ids, { auto: true }); lastCarryRef.current = today; setCarryTick((t) => t + 1); }
    else { const all = staleChecks(); const kindOf = (id) => ed.current.querySelector(`[data-anchor="check"][data-id="${id}"]`)?.getAttribute("data-ck") || ""; setCarryAsk({ ids: all, kindOf: Object.fromEntries(all.map((id) => [id, kindOf(id)])), pick: { ...carryKindsRef.current } }); }
  };
  checkCarryRef.current = checkCarry;
  maybeDaybreakRef.current = () => { const before = ed.current?.querySelectorAll(".daybreak").length || 0; maybeDaybreak(); if ((ed.current?.querySelectorAll(".daybreak").length || 0) > before) onInput(); };
  useEffect(() => {
    if (!ready) return;
    const t0 = setTimeout(() => checkCarryRef.current?.(), 600);
    const on = () => { if (document.visibilityState !== "hidden") { maybeDaybreakRef.current?.(); checkCarryRef.current?.(); } };
    document.addEventListener("visibilitychange", on); window.addEventListener("focus", on);
    const iv = setInterval(on, 60000);
    return () => { clearTimeout(t0); document.removeEventListener("visibilitychange", on); window.removeEventListener("focus", on); clearInterval(iv); };
  }, [ready]);
  const carryDone = () => { lastCarryRef.current = nowStamp().slice(0, 10); setCarryTick((t) => t + 1); setCarryAsk(null); };
  // 완료 / 폐기 메모 (체크 칩에 붙음)
  const [ckNote, setCkNote] = useState(null); const ckNoteT = useRef(null);
  const editCkNote = (id) => {
    const el = ed.current?.querySelector(`[data-anchor="check"][data-id="${id}"]`); setCkNote(null); if (!el) return;
    const drop = el.getAttribute("data-dropped") === "1"; const attr = drop ? "data-why" : "data-dnote";
    const v = window.prompt(drop ? "✕ 폐기 메모 (사유)" : el.getAttribute("data-done") === "1" ? "✎ 완료 메모" : "✎ 메모", el.getAttribute(attr) || ""); if (v === null) return;
    const w = v.replace(/[{}\n>]/g, " ").trim(); if (w) el.setAttribute(attr, w); else el.removeAttribute(attr);
    renderCheckChip(el); onInput(); flash(w ? "메모 붙임" : "메모 지움");
  };
  const toggleCheck = (el) => {
    const done = el.getAttribute("data-done") === "1";
    if (done) { const at = el.getAttribute("data-checked") || ""; if (!window.confirm(`완료를 해제할까요?${at ? `\n(완료 ${at.slice(0, 16)} 기록이 지워져요)` : ""}`)) return; }
    const sy = window.scrollY;
    el.setAttribute("data-done", done ? "0" : "1");
    el.setAttribute("data-checked", done ? "" : nowStamp());
    el.removeAttribute("data-moved");
    renderCheckChip(el);
    // 완료된 항목은 뒤따르는 줄 텍스트에 취소선 효과(시각용 클래스)
    saveHTML(); scan(); flash(done ? "체크 해제" : "완료 ✓");
    requestAnimationFrame(() => { if (Math.abs(window.scrollY - sy) > 4) window.scrollTo(0, sy); });
    if (!done && !el.getAttribute("data-dnote")) { if (ckNoteT.current) clearTimeout(ckNoteT.current); setCkNote({ id: el.getAttribute("data-id") }); ckNoteT.current = setTimeout(() => setCkNote(null), 6000); }
  };
  // ── 시그니파이어 (★중요 !아이디어 ?의문 ♥마음) ──────────
  const renderSigChip = (chip) => {
    const kind = chip.getAttribute("data-sig") || "star";
    const s = SIG[kind] || SIG.star;
    chip.innerHTML = `<span class="sig-g" style="color:${s.color}">${s.g}</span>`;
    chip.setAttribute("data-label", s.name);
  };
  // 커서가 있는 줄의 맨 앞 지점 (BR·블럭 경계 다음, 블럭 배지 뒤)
  const lineStartRange = (r) => {
    const root = ed.current; if (!root || !r) return null;
    const node = r.startContainer, off = r.startOffset;
    const BL = /^(DIV|P|LI|H[1-6]|BLOCKQUOTE)$/;
    let host = node.nodeType === 1 ? node : node.parentElement;
    while (host && host !== root && !BL.test(host.tagName)) host = host.parentElement;
    if (!host || !root.contains(host)) host = root;
    const ref = node.nodeType === 3 ? node : (node.childNodes[off] || null);
    const before = (x) => { if (!ref) return x !== node && !x.contains(node) && node.contains(x); const pos = x.compareDocumentPosition(ref); return !!(pos & Node.DOCUMENT_POSITION_FOLLOWING) && !(pos & Node.DOCUMENT_POSITION_CONTAINED_BY); };
    let last = null;
    const w = document.createTreeWalker(host, NodeFilter.SHOW_ELEMENT);
    let x; while ((x = w.nextNode())) { if (x.tagName === "BR" || BL.test(x.tagName) || x.classList.contains("hr-divider") || x.classList.contains("daybreak")) { if (before(x) && !(x.contains && x.contains(node))) last = x; } }
    const out = document.createRange();
    if (last) out.setStartAfter(last);
    else {
      let c = host.firstChild;
      while (c && c.nodeType === 1 && c.matches?.(".blk-badge,.blk-fold,.blk-gear,.blk-status,.blk-desctag")) c = c.nextSibling;
      if (c) out.setStartBefore(c); else out.setStart(host, host.childNodes.length);
    }
    out.collapse(true);
    return out;
  };
  const SCHED_RE = /📅(\d{4}-\d{2}-\d{2})(?:[ T](\d{1,2}:\d{2}))?(?:\s*~\s*(\d{4}-)?(\d{2}-\d{2}))?/g;
  const collectSchedsAll = () => { const T = tabsRef.current; const out = collectScheds(); const icon = (id) => T.list.find((t) => t.id === id)?.icon || ""; if (T.list.length > 1) out.forEach((x) => (x.tabIcon = icon(T.active))); T.list.forEach((t) => { if (t.id === T.active || !t.html) return; const d = document.createElement("div"); d.innerHTML = t.html; collectScheds(d).forEach((x) => out.push({ ...x, id: x.id + "_" + t.id, tab: t.id, tabIcon: t.icon })); }); return out; };
  const jumpSched = (it) => { if (it.tab && it.tab !== tabsRef.current.active) { switchTab(it.tab); setTimeout(() => { const tw = document.createTreeWalker(ed.current, NodeFilter.SHOW_TEXT); let n; while ((n = tw.nextNode())) if ((n.nodeValue || "").includes(it.tok)) { jumpNode(n); break; } }, 150); } else jumpNode(it.node); };
  // 일정 찾기: 줄 어디든 📅(글자든 표식 칩이든)가 있고, 그 줄에 날짜가 있으면 일정. 날짜 앞뒤에 체크·칩이 끼어도 OK
  const collectScheds = (rootArg) => {
    const root = rootArg || ed.current; if (!root) return [];
    const out = []; const seen = new Set();
    const stop = (x) => x.nodeType === 1 && (x.tagName === "BR" || /^(DIV|P|TABLE)$/.test(x.tagName) || x.classList?.contains("hr-divider") || x.classList?.contains("daybreak") || x.classList?.contains("scrap"));
    const DATE = /(\d{4}-\d{2}-\d{2})(?:[ T](\d{1,2}:\d{2}))?(?:\s*~\s*(\d{4}-)?(\d{2}-\d{2}))?/;
    const tw = document.createTreeWalker(root, NodeFilter.SHOW_TEXT); let n;
    while ((n = tw.nextNode())) {
      if (!/\d{4}-\d{2}-\d{2}/.test(n.nodeValue || "")) continue;
      let top = n; while (top.parentNode && top.parentNode !== root && !/^(DIV|P|TD|TH)$/.test(top.parentNode.tagName) && !top.parentNode.classList?.contains("scrap")) top = top.parentNode;
      const line = [top]; let x = top.previousSibling; while (x && !stop(x)) { line.unshift(x); x = x.previousSibling; } x = top.nextSibling; while (x && !stop(x)) { line.push(x); x = x.nextSibling; }
      if (seen.has(line[0])) continue;
      const isChip = (y) => y.nodeType === 1 && y.getAttribute?.("data-anchor");
      const hasCal = line.some((y) => (y.textContent || "").includes("📅") || (isChip(y) && /📅|일정/.test((y.getAttribute("data-label") || "") + (y.getAttribute("data-glyph") || ""))));
      if (!hasCal) continue;
      const plain = line.map((y) => (y.nodeType === 3 ? y.nodeValue : isChip(y) ? " " : (y.textContent || ""))).join("");
      const m = plain.match(DATE); if (!m) continue;
      seen.add(line[0]);
      const ck = line.find((y) => y.nodeType === 1 && y.getAttribute?.("data-anchor") === "check");
      const tags = []; line.forEach((y) => { if (y.nodeType !== 1) return; const L = y.getAttribute?.("data-anchor") === "tag" ? [y] : [...(y.querySelectorAll?.('[data-anchor="tag"]') || [])]; L.forEach((c) => { const l = c.getAttribute("data-label"); if (l && !tags.includes(l)) tags.push(l); }); });
      const txt = plain.replace(m[0], "").replace(/📅/g, "").replace(/\s+/g, " ").trim();
      let end = m[4] ? (m[3] || m[1].slice(0, 5)) + m[4] : ""; if (end && end < m[1] && !m[3]) end = (+m[1].slice(0, 4) + 1) + "-" + m[4];
      out.push({ id: "sch_" + out.length, tok: m[0], date: m[1], time: m[2] || "", end, text: txt.length > 70 ? txt.slice(0, 70) + "…" : txt || "(일정)", tags, node: n, done: ck ? ck.getAttribute("data-done") === "1" : null, moved: ck ? !!ck.getAttribute("data-moved") : false, ckId: ck?.getAttribute("data-id") || null });
    }
    return out;
  };
  const jumpNode = (n) => { const el = n.nodeType === 3 ? n.parentElement : n; const tw0 = el?.closest(".tf-wrap"); if (tw0) { tw0.classList.add("open"); tw0.removeAttribute("contenteditable"); } else if (el?.closest(".sec-wrap")) { const h0 = el.closest(".sec-wrap").previousSibling; if (h0) toggleSection(h0); } const r = document.createRange(); r.setStart(n, 0); r.collapse(true); const sl = window.getSelection(); sl.removeAllRanges(); sl.addRange(r); savedSel.current = r.cloneRange(); (el || ed.current).scrollIntoView({ block: "center", behavior: "smooth" }); el?.classList?.add("flash"); setTimeout(() => el?.classList?.remove("flash"), 1200); };
  const [schedAsk, setSchedAsk] = useState(null);
  const actSched = () => { const ls0 = window.getSelection(); const cur = (ls0 && ls0.rangeCount && ed.current?.contains(ls0.anchorNode)) ? ls0.getRangeAt(0).cloneRange() : restoreSel(); savedSel.current = cur; setSchedAsk({ date: nowStamp().slice(0, 10), time: "", end: "" }); };
  const insertSched = (v) => {
    setSchedAsk(null); if (!v.date) return;
    let tok = "📅" + v.date + (v.time ? " " + v.time : "");
    if (v.end && v.end > v.date) tok += "~" + (v.end.slice(0, 4) === v.date.slice(0, 4) ? v.end.slice(5) : v.end);
    const cur = savedSel.current; const ls = lineStartRange(cur);
    if (ls) { let nx = ls.startContainer.nodeType === 1 ? ls.startContainer.childNodes[ls.startOffset] : null; if (nx && nx.nodeType === 1 && /^(check|sig)$/.test(nx.getAttribute("data-anchor") || "")) { ls.setStartAfter(nx); let sp = nx.nextSibling; if (sp && sp.nodeType === 3 && /^\s/.test(sp.nodeValue)) ls.setStart(sp, 1); ls.collapse(true); } const s0 = window.getSelection(); s0.removeAllRanges(); s0.addRange(ls); savedSel.current = ls; }
    ed.current?.focus(); insertNodeAtCaret(document.createTextNode(tok + " "), false); onInput(); flash("📅 일정 · 캘린더에 들어가요");
  };
  const actSig = (kind) => {
    const chip = buildChip("sig", SIG[kind]?.name || "", { "data-sig": kind });
    renderSigChip(chip);
    const ls0 = window.getSelection();
    const cur = (ls0 && ls0.rangeCount && ed.current?.contains(ls0.anchorNode)) ? ls0.getRangeAt(0).cloneRange() : restoreSel();
    const ls = lineStartRange(cur);
    if (ls) {
      // 이미 줄 앞에 표식이 있으면 바꿔 끼우기
      let nx = ls.startContainer.nodeType === 1 ? ls.startContainer.childNodes[ls.startOffset] : null;
      if (nx && nx.nodeType === 1 && nx.getAttribute("data-anchor") === "sig") { const sp0 = nx.nextSibling; nx.replaceWith(chip); renderSigChip(chip); onInput(); flash(SIG[kind]?.g + " " + SIG[kind]?.name); if (sp0) { const s = window.getSelection(); const r = document.createRange(); r.setStartAfter(sp0); r.collapse(true); s.removeAllRanges(); s.addRange(r); savedSel.current = r.cloneRange(); } return; }
      savedSel.current = ls; const s0 = window.getSelection(); s0.removeAllRanges(); s0.addRange(ls);
    }
    insertNodeAtCaret(chip, false);
    // 시그니파이어 뒤엔 공백 하나
    const sp = document.createTextNode(" "); chip.after(sp);
    const s = window.getSelection(); const r = document.createRange(); r.setStartAfter(sp); r.collapse(true); s.removeAllRanges(); s.addRange(r); savedSel.current = r.cloneRange();
    onInput(); flash(SIG[kind]?.g + " " + SIG[kind]?.name);
  };

  // ── 템플릿(스니펫) ────────────────────────────────────
  const saveTemplateFromSelection = () => {
    const sel = window.getSelection();
    let html = "";
    if (sel && sel.rangeCount && !sel.getRangeAt(0).collapsed) {
      const cont = document.createElement("div"); cont.appendChild(sel.getRangeAt(0).cloneContents()); html = cont.innerHTML;
    } else {
      // 커서가 블럭 안이면 그 블럭 본문
      const anc = sel?.anchorNode; const blk = (anc?.nodeType === 1 ? anc : anc?.parentNode)?.closest?.('[data-anchor="block"]');
      if (blk) { const c = blk.cloneNode(true); c.querySelectorAll(".blk-badge,.blk-fold,.blk-gear,.blk-desctag,.blk-status").forEach((n) => n.remove()); html = c.innerHTML; }
    }
    if (!html.trim()) { flash("템플릿으로 저장할 내용을 선택하세요"); return; }
    rememberSel();
    setTplSave({ html });
  };
  const commitTemplate = (name, html) => {
    const nm = (name || "").trim() || "템플릿 " + (templates.length + 1);
    setTemplates((t) => { const n = [...t, { id: uid(), name: nm, html }]; saveTemplates(n); return n; });
    setTplSave(null); flash("템플릿 저장: " + nm);
  };
  const deleteTemplate = (id) => { setTemplates((t) => { const n = t.filter((x) => x.id !== id); saveTemplates(n); return n; }); };
  const openTplEdit = (t) => { const text = t.text != null ? t.text : (() => { const d = document.createElement("div"); d.innerHTML = t.html || ""; return (d.innerText || "").replace(/ /g, " ").trim(); })(); setTplEdit({ id: t.id, name: t.name, text, hadHtml: !!t.html }); };
  const saveTplEdit = (data) => {
    setTemplates((ts) => { const n = ts.map((x) => { if (x.id !== data.id) return x; const nm = (data.name || "").trim() || x.name; if (x.html) { const d = document.createElement("div"); d.innerHTML = x.html; const orig = (d.innerText || "").replace(/ /g, " ").trim(); if (data.text === orig) return { ...x, name: nm }; } return { id: x.id, name: nm, text: data.text }; }); saveTemplates(n); return n; });
    setTplEdit(null); flash("템플릿 수정됨");
  };
  const insertTemplate = (tpl) => {
    ed.current?.focus(); restoreSel();
    if (tpl.html) { insertSanitizedChips(tpl.html); }
    else if (tpl.text) {
      const lines = tpl.text.split("\n");
      const s = window.getSelection(); if (!s.rangeCount) { ed.current.appendChild(document.createTextNode(tpl.text)); } else {
        const r = s.getRangeAt(0); r.deleteContents();
        const frag = document.createDocumentFragment();
        lines.forEach((ln, i) => { if (i > 0) frag.appendChild(document.createElement("br")); frag.appendChild(document.createTextNode(ln)); });
        r.insertNode(frag); r.collapse(false); s.removeAllRanges(); s.addRange(r);
      }
    }
    onInput(); flash("템플릿 꽂음: " + tpl.name);
  };

  // ── 기간 스탬프 (시작일~종료일) ───────────────────────
  const todayISO = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
  const renderPeriodChip = (chip) => {
    const s = chip.getAttribute("data-start") || ""; const e = chip.getAttribute("data-end") || "";
    // 날짜(YYYY-MM-DD) 또는 날짜+시간(YYYY-MM-DDThh:mm) 모두 지원
    const short = (d) => { if (!d) return ""; const [dp, tp] = d.split("T"); return dp.slice(2) + (tp ? " " + tp.slice(0, 5) : ""); };
    chip.innerHTML = `<span class="chip-txt">⬚ ${short(s)}${e ? " ~ " + short(e) : " ~"}</span>`;
    chip.setAttribute("data-label", `${s}~${e}`);
    chip.setAttribute("data-day", s.slice(0, 10).replace(/-/g, ""));
  };
  const actPeriod = () => { rememberSel(); setPeriodEditor({ start: todayISO(), end: "" }); };
  const savePeriodNew = (data) => {
    const start = (data.start || "").trim(); if (!start) { setPeriodEditor(null); return; }
    restoreSel();
    const chip = buildChip("period", "", { "data-start": start, "data-end": (data.end || "").trim() });
    renderPeriodChip(chip);
    insertNodeAtCaret(chip);
    setPeriodEditor(null); onInput(); flash("기간 스탬프");
  };
  const openPeriodEdit = (id) => {
    const el = ed.current?.querySelector(`[data-id="${id}"]`);
    if (!el) return;
    setPeriodEditor({ editId: id, start: el.getAttribute("data-start") || "", end: el.getAttribute("data-end") || "" });
  };
  const savePeriodEdit = (data) => {
    const el = ed.current?.querySelector(`[data-id="${data.editId}"]`);
    if (el) { el.setAttribute("data-start", (data.start || "").trim()); el.setAttribute("data-end", (data.end || "").trim()); renderPeriodChip(el); }
    setPeriodEditor(null); onInput(); flash("기간 수정됨");
  };
  const actPerson = (p) => {
    ed.current?.focus();
    const r = restoreSel();
    const sym = p.kind === "real" ? "@" : "@@";
    if (r && !r.collapsed) { if (wrapAnchor("person", p.name, { "data-kind": p.kind, "data-pid": p.id })) flash(sym + p.name); return; }
    const span = document.createElement("span");
    span.setAttribute("data-anchor", "person"); span.setAttribute("data-id", uid()); span.setAttribute("data-label", p.name);
    span.setAttribute("data-kind", p.kind); span.setAttribute("data-pid", p.id);
    span.className = "amark amark-person";
    const [bg, fg] = colorOf(p.name); span.style.setProperty("--lblbg", bg); span.style.setProperty("--lblfg", fg);
    span.textContent = p.name;
    span.setAttribute("contenteditable", "false");
    insertNodeAtCaret(span);
    onInput(); flash(sym + p.name);
  };

  // ── 점프 ─────────────────────────────────────────────
  const jump = (id) => {
    const el = ed.current?.querySelector(`[data-id="${id}"]`);
    if (!el) return;
    el.scrollIntoView({ block: "center", behavior: "smooth" });
    el.classList.add("flash");
    setTimeout(() => el.classList.remove("flash"), 1200);
    setCmd(false);
  };
  // 색-의미 다이제스트용: N번째 형광 구간으로 점프
  const jumpHighlight = (slot, i) => {
    const els = ed.current?.querySelectorAll(`[data-hl="${slot}"]`);
    const el = els && els[i];
    if (!el) return;
    setShowDigest(false);
    setTimeout(() => {
      el.scrollIntoView({ block: "center", behavior: "smooth" });
      el.classList.add("flash"); setTimeout(() => el.classList.remove("flash"), 1200);
    }, 60);
  };
  const removeAnchor = (id) => {
    const el = ed.current?.querySelector(`[data-id="${id}"]`);
    if (!el) return;
    // ts open 삭제 시 짝 close도
    if (el.getAttribute("data-anchor") === "ts" && el.getAttribute("data-role") === "open") {
      const close = ed.current.querySelector(`[data-openid="${id}"]`);
      if (close) close.remove();
    }
    if (el.classList.contains("chip")) el.remove();
    else { const p = el.parentNode; while (el.firstChild) p.insertBefore(el.firstChild, el); p.removeChild(el); }
    onInput();
  };

  // ── 인물 ─────────────────────────────────────────────
  const savePerson = (person) => {
    person = { ...person, name: normName(person.name) || person.name };
    const prevP = people.find((x) => x.id === person.id);
    if (prevP && prevP.name !== person.name) renameInText("@", prevP.name, person.name);
    setPeople((p) => {
      const next = p.find((x) => x.id === person.id) ? p.map((x) => (x.id === person.id ? person : x)) : [...p, person];
      savePeople(next); return next;
    });
    // 본문에 이미 태깅된 라벨·표시·색 일괄 갱신
    if (ed.current) {
      const [bg, fg] = colorOf(person.name);
      ed.current.querySelectorAll(`[data-anchor="person"][data-pid="${person.id}"]`).forEach((el) => {
        const old = el.getAttribute("data-label");
        el.setAttribute("data-label", person.name);
        if ((el.textContent || "").trim() === old) el.textContent = person.name;
        el.style.setProperty("--lblbg", bg); el.style.setProperty("--lblfg", fg);
      });
      onInput();
    }
    setPersonEditor(null);
  };
  // 메모·설명·무드·선 태그 같은 "글 속" 토큰도 같이 바꿈
  const renameInText = (sig, oldN, newN, tagArr) => {
    const R = (t) => reTok(t, sig, oldN, newN);
    setHlMeta((m) => { let ch = false; const n = {}; Object.entries(m || {}).forEach(([k, v]) => { const nv = { ...v }; if (v?.note) { const t = R(v.note); if (t !== v.note) { nv.note = t; ch = true; } } if (tagArr && Array.isArray(v?.tags)) { const t = tagArr(v.tags); if (t.join("\u0001") !== v.tags.join("\u0001")) { nv.tags = [...new Set(t)]; ch = true; } } n[k] = nv; }); if (ch) saveHlMeta(n); return ch ? n : m; });
    setBlockMeta((m) => { let ch = false; const n = {}; Object.entries(m || {}).forEach(([k, v]) => { const nv = { ...v }; if (v?.desc) { const t = R(v.desc); if (t !== v.desc) { nv.desc = t; ch = true; } } n[k] = nv; }); if (ch) saveBlockMeta(n); return ch ? n : m; });
    setMoodMeta((m) => { let ch = false; const n = {}; Object.entries(m || {}).forEach(([k, v]) => { const nv = { ...v }; if (v?.diary) { const t = R(v.diary); if (t !== v.diary) { nv.diary = t; ch = true; } } n[k] = nv; }); if (ch) saveMoodMeta(n); return ch ? n : m; });
    if (ed.current) {
      ed.current.querySelectorAll('[data-anchor="mood"]').forEach((c) => { const l = c.getAttribute("data-label") || ""; const t = R(l); if (t !== l) { c.setAttribute("data-label", t); c.childNodes.forEach((x) => { if (x.nodeType === 3) x.nodeValue = R(x.nodeValue); }); } });
      ed.current.querySelectorAll(".scrap[data-title]").forEach((sc) => { const v = sc.getAttribute("data-title") || ""; const t = R(v); if (t !== v) sc.setAttribute("data-title", t); });
      if (sig === "#") ed.current.querySelectorAll("hr.hr-divider[data-tags]").forEach((h) => { const t = [...new Set((h.getAttribute("data-tags") || "").split(" ").map((x) => (x === oldN ? newN : x)))].join(" "); h.setAttribute("data-tags", t); renderHr(h, 0); });
      // 아직 칩이 안 된 맨 글자 토큰
      const tw = document.createTreeWalker(ed.current, NodeFilter.SHOW_TEXT); let x; const todo = [];
      while ((x = tw.nextNode())) { if (x.parentElement?.closest?.('[contenteditable="false"]')) continue; const t = R(x.nodeValue); if (t !== x.nodeValue) todo.push([x, t]); }
      todo.forEach(([n, t]) => (n.nodeValue = t));
    }
  };
  const fixSpacedNames = () => {
    const tags = [...new Set(index.filter((a) => a.type === "tag" && /\s/.test(a.label)).map((a) => a.label))];
    tags.forEach((t) => renameTag(t, normName(t)));
    const ppl = people.filter((p) => /\s/.test(p.name));
    ppl.forEach((p) => { const nn = normName(p.name); renameInText("@", p.name, nn); if (ed.current) { const [bg, fg] = colorOf(nn); [...ed.current.querySelectorAll('[data-anchor="person"]')].filter((el) => el.getAttribute("data-pid") === p.id || el.getAttribute("data-label") === p.name).forEach((el) => { const old = el.getAttribute("data-label"); el.setAttribute("data-label", nn); if ((el.textContent || "").trim() === old) el.textContent = nn; el.style.setProperty("--lblbg", bg); el.style.setProperty("--lblfg", fg); }); } });
    if (ppl.length) setPeople((ps) => { const n = ps.map((p) => (/\s/.test(p.name) ? { ...p, name: normName(p.name) } : p)); savePeople(n); return n; });
    onInput(); flash(`${tags.length + ppl.length}개 이름을 _ 로 바꿈`);
  };
  // ── 동기화: 로컬이 원본, 서버는 암호화된 사본 하나 ──
  const SYNC_K = "mmm:sync:v1";
  const saveSyncCfg = () => { try { put(SYNC_K, JSON.stringify(syncCfg.current || {})); } catch {} };
  const syncBundle = () => JSON.stringify({ app: "MESSY_MEMORY_MAP", v: 5, exportedAt: nowStamp(), html: curTabHtml(), tabs: tabsForBundle(), people, blockMeta, tagMeta, moodMeta, bookmarkMeta, hlMeta, linkGraph, templates, prefs: { hlNames } });
  const contentHash = () => {
    const canon = (root) => { try { fnCtx.current = []; const body = serialize(root).replace(/\n{3,}/g, "\n\n").trim(); const fns = (fnCtx.current || []).map((f) => f.k + ":" + f.note + "|" + (f.tags || []).join(",")); fnCtx.current = null; return body + "\n" + fns.join("\n"); } catch { fnCtx.current = null; return root.innerHTML || ""; } };
    const T = tabsRef.current; const parts = {};
    T.list.forEach((t) => { const d = document.createElement("div"); d.innerHTML = t.id === T.active ? curTabHtml() : (t.html || ""); parts[t.id] = canon(d); });
    if (!T.list.some((t) => t.id === T.active) && ed.current) { const d = document.createElement("div"); d.innerHTML = curTabHtml(); parts[T.active] = canon(d); }
    const names = T.list.map((t) => t.id + ":" + t.icon + t.name).join("|");
    return strHash(JSON.stringify([Object.keys(parts).sort().map((k) => parts[k]), names, people, blockMeta, tagMeta, moodMeta, bookmarkMeta, hlMeta, linkGraph, templates, hlNames]));
  };
  const sbToken = async () => {
    const c = syncCfg.current; if (!c?.sess) throw Object.assign(new Error("로그인 필요"), { status: 401 });
    if (Date.now() / 1000 > (c.sess.exp || 0) - 60) {
      const j = await sbFetch("/auth/v1/token?grant_type=refresh_token", { method: "POST", body: { refresh_token: c.sess.rt } });
      c.sess = { at: j.access_token, rt: j.refresh_token, exp: j.expires_at || Math.floor(Date.now() / 1000) + (j.expires_in || 3600), uid: j.user?.id || c.sess.uid }; saveSyncCfg();
    }
    return c.sess.at;
  };
  const sbLogin = async (email, password, signup) => {
    if (signup) { const j = await sbFetch("/auth/v1/signup", { method: "POST", body: { email, password } }); if (j?.access_token) return j; }
    return sbFetch("/auth/v1/token?grant_type=password", { method: "POST", body: { email, password } });
  };
  const applyRemote = (data, why) => {
    if (!ed.current || typeof data.html !== "string") return;
    takeSnapshotHist(true, why);
    if (!adoptTabs(data)) ed.current.innerHTML = data.html; put(K.html, ed.current.innerHTML); blockCache.current = null; ensureEditableTail();
    restoreMeta({ blockMeta: data.blockMeta || {}, tagMeta: data.tagMeta || {}, moodMeta: data.moodMeta || {}, bookmarkMeta: data.bookmarkMeta || {}, people: data.people || [] });
    if (data.hlMeta) { setHlMeta(data.hlMeta); saveHlMeta(data.hlMeta); }
    if (data.linkGraph) { setLinkGraph(data.linkGraph); saveLinkGraph(data.linkGraph); }
    if (data.templates) { setTemplates(data.templates); saveTemplates(data.templates); }
    if (data.prefs?.hlNames) setHlNames(data.prefs.hlNames);
    lastSnapshot.current = ed.current.innerHTML;
    setTimeout(() => { ensureFoldHandles(); scan(); }, 0);
    saveHTML();
    if (!touchedRef.current) setTimeout(() => { try { jumpLastEdit(true); } catch {} }, 250);
  };
  const keepRemoteAsSnap = (data, why) => {
    const snap = { t: Date.now(), why, html: data.html || "", tabs: data.tabs, blockMeta: data.blockMeta, tagMeta: data.tagMeta, moodMeta: data.moodMeta, bookmarkMeta: data.bookmarkMeta, hlMeta: data.hlMeta, linkGraph: data.linkGraph, people: data.people };
    setSnaps((s) => { const n = [snap, ...s]; saveSnaps(n); return n; });
  };
  // 서버 사본: 하루 1개(그날 마지막으로 올린 글), 7일치 · 이미 암호화된 덩어리 그대로라 서버는 못 읽음
  const ymdToday = () => nowStamp().slice(0, 10);
  const serverSnap = async (token, data) => {
    const c = syncCfg.current; if (!c || c.snapOff === "no-table") return;
    try {
      const day = ymdToday();
      await sbFetch("/rest/v1/mmm_snaps?on_conflict=user_id,day", { method: "POST", token, body: { day, data, device: c.device, updated_at: new Date().toISOString() }, headers: { Prefer: "resolution=merge-duplicates,return=minimal" } });
      if (c.snapPruned !== day) { const d = new Date(); d.setDate(d.getDate() - 7); const cut = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; await sbFetch(`/rest/v1/mmm_snaps?day=lt.${cut}`, { method: "DELETE", token, headers: { Prefer: "return=minimal" } }); c.snapPruned = day; }
      c.snapDay = day; delete c.snapOff; saveSyncCfg();
    } catch (e) { const m = String(e?.message || e); if (/mmm_snaps|42P01|PGRST205|404|does not exist|schema cache/i.test(m)) { c.snapOff = "no-table"; saveSyncCfg(); } }
  };
  const listServerSnaps = async () => { const c = syncCfg.current; const token = await sbToken(); const r = (await sbFetch("/rest/v1/mmm_snaps?select=day,device,updated_at&order=day.desc", { token })) || []; if (c.snapOff) { delete c.snapOff; saveSyncCfg(); } return r; };
  const restoreServerSnap = async (day) => {
    const c = syncCfg.current; const token = await sbToken(); const rows = await sbFetch(`/rest/v1/mmm_snaps?select=data,device&day=eq.${day}`, { token }); const row = rows && rows[0]; if (!row) throw new Error("그 날 사본이 없어요");
    let text; try { text = await openText(c.pass, row.data); } catch { throw new Error("암호화 문구가 그 사본과 달라요"); }
    applyRemote(JSON.parse(text), `서버 사본(${day})으로 되돌리기 직전`);
    flash(`${day} 서버 사본으로 되돌렸어요 · 이 기기 글은 🕑 예전 상태로에 · 서버에 올리려면 ⬆ 덮기`);
  };
  const doSync = async (reason, mode) => {
    const c = syncCfg.current;
    if (!c?.on || !c.sess) return;
    if (!c.pass) { setSync({ status: "locked", msg: "암호화 문구가 필요해요" }); return; }
    if (!cryptoOK()) { setSync({ status: "error", msg: "이 환경에선 암호화를 못 해서 동기화를 쉬어요 (원본은 안전)" }); return; }
    if (syncBusy.current) return; syncBusy.current = true;
    setSync((s) => ({ ...s, status: "busy" }));
    try {
      const token = await sbToken();
      const rows = await sbFetch("/rest/v1/mmm_docs?select=data,version,device,updated_at", { token });
      const remote = rows && rows[0];
      const hNow = contentHash(); const migrated = c.hk !== 2; const dirty = !migrated && hNow !== c.hash;
      const push = async (nextVer, guardVer) => {
        const data = await sealText(c.pass, syncBundle());
        if (guardVer == null) await sbFetch("/rest/v1/mmm_docs", { method: "POST", token, body: { data, version: nextVer, device: c.device }, headers: { Prefer: "return=minimal" } });
        else { const r = await sbFetch(`/rest/v1/mmm_docs?user_id=eq.${c.sess.uid}&version=eq.${guardVer}`, { method: "PATCH", token, body: { data, version: nextVer, device: c.device, updated_at: new Date().toISOString() }, headers: { Prefer: "return=representation" } }); if (!r || !r.length) throw Object.assign(new Error("다른 기기가 먼저 올렸어요"), { race: true }); }
        c.ver = nextVer; c.hash = hNow; c.hk = 2; saveSyncCfg();
        serverSnap(token, data);
      };
      const settle = () => setTimeout(() => { c.hash = contentHash(); c.hk = 2; saveSyncCfg(); }, 1800);
      if (mode === "push" && remote) {
        try { const t0 = await openText(c.pass, remote.data); keepRemoteAsSnap(JSON.parse(t0), `서버 사본 (이 기기로 덮기 직전 · ${remote.device || "?"})`); } catch {}
        await push(remote.version + 1, remote.version);
        setSyncNote({ kind: "got", msg: `☁ 이 기기(${c.device}) 글로 서버를 덮었어요. 다른 기기는 열면 이걸 받아요` });
      } else if (mode === "pull" && remote) {
        let text; try { text = await openText(c.pass, remote.data); } catch { throw Object.assign(new Error("암호화 문구가 서버 사본과 달라요"), { lock: true }); }
        applyRemote(JSON.parse(text), `서버 사본으로 바꾸기 직전 (이 기기 「${c.device}」 글)`);
        c.ver = remote.version; c.hash = contentHash(); c.hk = 2; saveSyncCfg(); settle();
        setSyncNote({ kind: "got", msg: `☁ ${remote.device || "다른 기기"} 버전으로 바꿨어요. 이 기기 글은 🕑 예전 상태로에 있어요` });
      }
      else if (!remote) { await push(1, null); }
      else if (remote.version === c.ver) { if (dirty) await push(remote.version + 1, remote.version); else if (migrated) { c.hash = hNow; c.hk = 2; saveSyncCfg(); } }
      else {
        let text; try { text = await openText(c.pass, remote.data); } catch { throw Object.assign(new Error("암호화 문구가 서버 사본과 달라요"), { lock: true }); }
        const data = JSON.parse(text);
        if (migrated && c.ver != null) {
          keepRemoteAsSnap(data, `서버 사본 (${remote.device || "다른 기기"} · 업데이트 직후 보관)`);
          c.hash = hNow; c.hk = 2; c.ver = c.ver; saveSyncCfg();
          setSyncNote({ kind: "conflict", msg: `☁ 업데이트 직후라 자동으로 맞추지 않았어요. ${remote.device || "다른 기기"} 버전은 🕑 예전 상태로에 보관했어요. ☁ 창에서 ⬇ 받기 / ⬆ 덮기 중 골라주세요` });
          setSync({ status: "ok", at: nowStamp(), why: reason }); return;
        }
        if (!dirty || c.ver == null) {
          // 처음 합류하는 기기는 서버 사본을 받음 (이 기기 글은 스냅샷으로 남김)
          applyRemote(data, c.ver == null ? `동기화 처음 연결 직전 (이 기기 「${c.device}」 글)` : `동기화로 받기 직전 (${remote.device || "다른 기기"} 버전 받음)`);
          c.ver = remote.version; c.hash = contentHash(); c.hk = 2; saveSyncCfg(); settle();
          setSyncNote({ kind: "got", msg: `☁ ${remote.device || "다른 기기"}에서 고친 내용을 받아왔어요` });
        } else {
          keepRemoteAsSnap(data, `다른 기기 버전 (${remote.device || "?"} · ${(() => { const d = new Date(remote.updated_at); return isNaN(d) ? "" : `${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")} ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`; })()})`);
          await push(remote.version + 1, remote.version);
          setSyncNote({ kind: "conflict", msg: `☁ 두 기기에서 따로 고쳤어요. 이 기기 글을 올렸고, ${remote.device || "다른 기기"} 버전은 🕑 예전 상태로에 보관했어요` });
        }
      }
      setSync({ status: "ok", at: nowStamp(), why: reason });
    } catch (e) {
      if (e.race) { syncBusy.current = false; setTimeout(() => doSync("retry"), 1500); return; }
      if (e.lock) { c.pass = ""; saveSyncCfg(); setSync({ status: "locked", msg: e.message }); }
      else if (e.status === 401 || e.status === 400 && /refresh/i.test(e.message)) { c.sess = null; saveSyncCfg(); setSync({ status: "error", msg: "다시 로그인해 주세요" }); }
      else if (!navigator.onLine || e instanceof TypeError) setSync({ status: "offline", msg: "연결 안 됨 · 로컬에 저장 중" });
      else setSync({ status: "error", msg: e.message || "동기화 실패 · 로컬에 저장 중" });
    } finally { syncBusy.current = false; setTimeout(() => afterSync.current?.(), 50); }
  };
  const doSyncRef = useRef(null); doSyncRef.current = doSync;
  // 열 때·돌아올 때·쓰다가 쉬면(20초) 동기화
  const syncIdle = useRef(null);
  useEffect(() => {
    if (!ready) return;
    (async () => { try { const v = await window.storage.get(SYNC_K); if (v?.value) syncCfg.current = JSON.parse(v.value); } catch {} if (syncCfg.current?.on) { setSync({ status: "idle" }); setTimeout(() => doSyncRef.current?.("open"), 1500); } })();
    const on = () => { if (document.visibilityState === "visible") doSyncRef.current?.("focus"); else doSyncRef.current?.("leave"); };
    document.addEventListener("visibilitychange", on); window.addEventListener("online", on);
    const iv = setInterval(() => doSyncRef.current?.("timer"), 5 * 60000);
    return () => { document.removeEventListener("visibilitychange", on); window.removeEventListener("online", on); clearInterval(iv); };
  }, [ready]);
  const syncSoon = () => { if (!syncCfg.current?.on) return; clearTimeout(syncIdle.current); syncIdle.current = setTimeout(() => doSyncRef.current?.("idle"), 20000); };
  // ── 사라진 블럭 지키기: 블럭이 통째로 없어지면 휴지통에 담고 되살리기 안내 ──
  const blockCache = useRef(null); const blockCacheTimer = useRef(null);
  const cacheBlocks = () => { const m = new Map(); ed.current?.querySelectorAll('[data-anchor="block"]').forEach((b) => { const id = b.getAttribute("data-id"); if (!id || b.getAttribute("data-locked") === "1") return; const txt = (b.textContent || "").replace(/\s+/g, ""); if (txt.length < 20) return; m.set(id, { id, label: b.getAttribute("data-label") || "", title: (b.textContent || "").replace(/\s+/g, " ").trim().slice(0, 40), html: b.outerHTML, len: txt.length }); }); blockCache.current = m; };
  const resetBlockTrack = () => { clearTimeout(blockCacheTimer.current); cacheBlocks(); };
  const trackBlocks = () => {
    if (!ed.current) return;
    if (!blockCache.current) { cacheBlocks(); return; }
    const now = new Set([...ed.current.querySelectorAll('[data-anchor="block"]')].map((b) => b.getAttribute("data-id")));
    const gone = [...blockCache.current.values()].filter((b) => !now.has(b.id));
    if (gone.length) {
      const at = nowStamp();
      setTrash((t) => { const n = [...gone.map((g) => ({ ...g, at })), ...t].slice(0, 30); put("memo:trash", JSON.stringify(n)); return n; });
      setTrashToast({ items: gone, at });
      gone.forEach((g) => blockCache.current.delete(g.id));
    }
    clearTimeout(blockCacheTimer.current); blockCacheTimer.current = setTimeout(cacheBlocks, 1200);
  };
  const reviveBlock = (item) => {
    if (!ed.current || !item) return;
    const holder = document.createElement("div"); holder.innerHTML = item.html; const node = holder.firstChild; if (!node) return;
    if (ed.current.querySelector(`[data-anchor="block"][data-id="${item.id}"]`)) node.setAttribute("data-id", uid());
    node.removeAttribute("data-folded");
    const lc = ed.current.lastChild; if (lc && !(lc.nodeType === 1 && lc.tagName === "BR")) ed.current.appendChild(document.createElement("br"));
    const note = document.createElement("span"); note.className = "amend"; note.setAttribute("contenteditable", "false"); const tx = `되살림 ${nowStamp()} · ${item.at || ""} 사라졌던 블럭`; note.setAttribute("data-txt", tx); note.textContent = "↻ " + tx;
    ed.current.appendChild(note); ed.current.appendChild(document.createElement("br")); ed.current.appendChild(node); ed.current.appendChild(document.createElement("br"));
    onInput(); resetBlockTrack();
    setTimeout(() => { node.scrollIntoView({ block: "center", behavior: "smooth" }); node.classList.add("flash"); setTimeout(() => node.classList.remove("flash"), 1400); }, 60);
    setTrash((t) => { const n = t.filter((x) => !(x.id === item.id && x.at === item.at)); put("memo:trash", JSON.stringify(n)); return n; });
    flash("블럭을 맨 아래에 되살렸어요");
  };
  // 넣기 줄이 가로로 밀리는(폰) 경우 메뉴를 화면 기준으로 띄움
  const placeDropMenu = (e) => {
    const d = e.target.closest?.(".drop"); if (!d) return;
    const b = d.querySelector(":scope > .abtn"); if (!b) return;
    const r = b.getBoundingClientRect(); const w = Math.min(260, window.innerWidth - 16);
    d.style.setProperty("--mx", Math.max(8, Math.min(r.left, window.innerWidth - w - 8)) + "px");
    d.style.setProperty("--my", (r.bottom + 4) + "px");
  };
  // 탭으로 여닫기 (호버가 안 먹는 폰 대비) — 메뉴 항목을 누르면 닫힘
  const toggleDropMenu = (e) => {
    const tb = e.target.closest?.(".drop > .abtn");
    if (tb) { const d = tb.parentElement; const was = d.classList.contains("open"); document.querySelectorAll(".drop.open").forEach((x) => x.classList.remove("open")); if (!was) { placeDropMenu(e); d.classList.add("open"); } return; }
    if (e.target.closest?.(".menu .menu-i, .menu .tpl-i")) setTimeout(() => document.querySelectorAll(".drop.open").forEach((x) => x.classList.remove("open")), 0);
  };
  useEffect(() => { const off = (e) => { if (!e.target.closest?.(".drop")) document.querySelectorAll(".drop.open").forEach((x) => x.classList.remove("open")); }; document.addEventListener("pointerdown", off); return () => document.removeEventListener("pointerdown", off); }, []);
  // 블럭 설명 = 블럭 첫 줄의 › 줄 (텍스트 원본)
  const makeDescSpan = (html) => { const sp = document.createElement("span"); sp.className = "blk-desc"; sp.innerHTML = html || ""; return sp; };
  const placeDesc = (blk, sp) => { let c = blk.firstChild; while (c && c.nodeType === 1 && c.matches?.(".blk-badge,.blk-fold,.blk-gear,.blk-status,.blk-desctag")) c = c.nextSibling; const br = document.createElement("br"); if (c) { blk.insertBefore(sp, c); sp.after(br); } else { blk.appendChild(sp); blk.appendChild(br); } };
  // 블럭 제목: 새로 쓰거나 본문 한 줄을 맨 위 제목 줄(> 설명)로
  const blockLines = (blk) => {
    const out = []; let cur = [];
    const push = () => { if (cur.length) { const h = document.createElement("div"); cur.forEach((n) => h.appendChild(n.cloneNode(true))); const t = extractText(h, {}, null).replace(/\s+/g, " ").trim(); if (t) out.push({ nodes: cur, text: t }); } cur = []; };
    [...blk.childNodes].forEach((c) => {
      if (c.nodeType === 1 && c.matches?.(".blk-badge,.blk-fold,.blk-gear,.blk-status,.blk-desctag,.blk-desc,.move-from,.move-stub")) return;
      if (c.nodeType === 1 && c.tagName === "BR") { push(); return; }
      if (c.nodeType === 1 && c.tagName === "HR") { push(); const nm = c.getAttribute("data-name"); if (nm) out.push({ nodes: [c], text: nm, hr: true }); return; }
      if (c.nodeType === 1 && /^(DIV|P)$/.test(c.tagName) && !c.classList.contains("scrap") && !c.classList.contains("sec-wrap")) { push(); cur = [c]; push(); return; }
      cur.push(c);
    });
    push(); return out.slice(0, 12);
  };
  const [titlePick, setTitlePick] = useState(null);
  const openTitlePick = (blk) => setTitlePick({ id: blk.getAttribute("data-id"), lines: blockLines(blk).map((l) => ({ text: l.text.length > 60 ? l.text.slice(0, 60) + "…" : l.text, hr: !!l.hr })), has: !!blk.querySelector(":scope > .blk-desc") });
  const applyTitle = (id, ch) => {
    const blk = ed.current?.querySelector(`[data-anchor="block"][data-id="${id}"]`); if (!blk) return;
    const old = blk.querySelector(":scope > .blk-desc"); if (old) { const nb = old.nextSibling; old.remove(); if (nb && nb.nodeType === 1 && nb.tagName === "BR") nb.remove(); }
    const sp = makeDescSpan("");
    if (ch.text != null) sp.textContent = ch.text;
    else {
      const l = blockLines(blk)[ch.idx]; if (!l) return;
      if (l.hr) sp.textContent = l.text;
      else {
        const last = l.nodes[l.nodes.length - 1]; const nb = last.nextSibling;
        l.nodes.forEach((n) => { if (n.nodeType === 1 && /^(DIV|P)$/.test(n.tagName)) { while (n.firstChild) sp.appendChild(n.firstChild); n.remove(); } else sp.appendChild(n); });
        while (sp.lastChild && sp.lastChild.nodeName === "BR") sp.lastChild.remove();
        if (nb && nb.nodeType === 1 && nb.tagName === "BR") nb.remove();
      }
    }
    placeDesc(blk, sp); setTitlePick(null); onInput(); flash("제목 달았어요 · 접으면 이 줄이 보여요");
  };
  const addDescLine = (blockId) => {
    const blk = ed.current?.querySelector(`[data-anchor="block"][data-id="${blockId}"]`); if (!blk) return;
    let sp = blk.querySelector(":scope > .blk-desc");
    if (!sp) { if (blk.getAttribute("data-folded") === "1") { blk.removeAttribute("data-folded"); } sp = makeDescSpan(""); placeDesc(blk, sp); }
    const r = document.createRange(); r.selectNodeContents(sp); r.collapse(false); ed.current.focus(); const sel = window.getSelection(); sel.removeAllRanges(); sel.addRange(r); savedSel.current = r.cloneRange();
    onInput();
  };
  migrateBlockDescsRef.current = () => migrateBlockDescs(); saveHTMLRef.current = saveHTML; scanRef.current = scan; trackBlocksRef.current = trackBlocks; syncSoonRef.current = syncSoon; takeSnapshotRef.current = takeSnapshotHist;
  const migrateBlockDescs = () => {
    const root = ed.current; if (!root) return 0; let n = 0; const moved = [];
    root.querySelectorAll('[data-anchor="block"]').forEach((blk) => {
      const lab = blk.getAttribute("data-label") || ""; const d = (blockMetaRef.current?.[lab]?.desc || "").trim();
      if (!d || blk.querySelector(":scope > .blk-desc")) { if (d) moved.push(lab); return; }
      let html = ""; try { html = parseToHTML(d).replace(/(<br>)+$/, ""); } catch { html = esc(d); }
      placeDesc(blk, makeDescSpan(html)); moved.push(lab); n++;
    });
    if (moved.length) setBlockMeta((m) => { const nm = { ...m }; moved.forEach((l) => { if (nm[l]) { nm[l] = { ...nm[l] }; delete nm[l].desc; } }); saveBlockMeta(nm); return nm; });
    return n;
  };
  // 태그 일괄 이름 변경 (모든 곳 + 메타)
  const [pins, setPins] = useState([]); const pinEls = useRef([]); const pinKey = useRef("");
  const [pinOpen, setPinOpen0] = useState(() => { try { return localStorage.getItem("mmm:pinOpen") !== "0"; } catch { return true; } });
  const setPinOpen = (v) => { setPinOpen0(v); try { localStorage.setItem("mmm:pinOpen", v ? "1" : "0"); } catch {} };
  const [tfAll, setTfAll0] = useState(() => { try { return localStorage.getItem("mmm:tfAll") === "1"; } catch { return false; } });
  const setTfAll = (v) => { setTfAll0(v); try { localStorage.setItem("mmm:tfAll", v ? "1" : "0"); } catch {} };
  const [tagFilter, setTagFilter0] = useState(() => { try { return JSON.parse(localStorage.getItem("mmm:tagFilter")) || {}; } catch { return {}; } });
  const setTagFilter = (f) => { setTagFilter0(f); try { localStorage.setItem("mmm:tagFilter", JSON.stringify(f)); } catch {} };
  const cycleTF = (l) => { const cur = tagFilter[l]; const n = { ...tagFilter }; if (!cur) n[l] = "hide"; else if (cur === "hide") n[l] = "only"; else delete n[l]; setTagFilter(n); };
  const unwrapTF = (root) => { (root || ed.current)?.querySelectorAll(".tf-wrap").forEach((w) => { while (w.firstChild) w.parentNode.insertBefore(w.firstChild, w); w.remove(); }); };
  const applyTF = () => {
    const root = ed.current; if (!root) return; unwrapTF();
    const hide = Object.keys(tagFilter).filter((k) => tagFilter[k] === "hide"); const only = Object.keys(tagFilter).filter((k) => tagFilter[k] === "only");
    if (!hide.length && !only.length) return;
    const segs = []; let cur = { head: null, nodes: [] };
    [...root.childNodes].forEach((c) => { if (c.nodeType === 1 && (c.classList.contains("hr-divider") || c.classList.contains("daybreak"))) { segs.push(cur); cur = { head: c, nodes: [] }; } else cur.nodes.push(c); });
    segs.push(cur);
    let nh = 0;
    segs.forEach((sg) => {
      const meaningful = sg.nodes.some((n) => (n.nodeType === 3 && n.nodeValue.replace(/[\s\u200b]/g, "")) || (n.nodeType === 1 && n.tagName !== "BR"));
      if (!meaningful) return;
      const ts = new Set((sg.head?.getAttribute?.("data-tags") || "").split(" ").filter(Boolean));
      sg.nodes.forEach((n) => { if (n.nodeType !== 1) return; const A = (c) => { const a0 = c.getAttribute("data-anchor"); if (a0 === "tag") ts.add(c.getAttribute("data-label")); else if (a0 === "person") ts.add("@" + c.getAttribute("data-label")); }; A(n); n.querySelectorAll?.('[data-anchor="tag"],[data-anchor="person"]').forEach(A); if (n.classList?.contains("scrap")) (noteTokens(n.getAttribute("data-title") || "").tags || []).forEach((t) => ts.add(t)); });
      const tl = [...ts];
      const out = (hide.length && tl.some((t) => hide.includes(t))) || (only.length && !(tfAll ? only.every((t) => tl.includes(t)) : tl.some((t) => only.includes(t))));
      if (!out) return;
      const w = document.createElement("div"); w.className = "sec-wrap tf-wrap"; w.setAttribute("contenteditable", "false");
      const first = (sg.nodes.map((n) => n.textContent || "").join(" ").replace(/\s+/g, " ").trim()).slice(0, 24);
      w.setAttribute("data-tfnote", `⋯ ${tl.length ? tl.slice(0, 3).map((t) => t[0] === "@" ? t : "#" + t).join(" ") : first + "…"} · 가려짐 (누르면 잠깐 보기)`);
      sg.nodes[0].before(w); sg.nodes.forEach((n) => w.appendChild(n)); nh++;
    });
    return nh;
  };
  // 열 때 맨 위 대신 쓰던 곳으로
  const openedAt = useRef(false);
  const touchedRef = useRef(false);
  // 폰 키보드 높이만큼 떠 있는 창(스크랩 태그 창 등)을 위로
  useEffect(() => { const vv = window.visualViewport; if (!vv) return; const f = () => { const off = Math.max(0, window.innerHeight - vv.height - vv.offsetTop); document.documentElement.style.setProperty("--kb", off + "px"); }; f(); vv.addEventListener("resize", f); vv.addEventListener("scroll", f); return () => { vv.removeEventListener("resize", f); vv.removeEventListener("scroll", f); }; }, []);
  useEffect(() => { const f = () => { touchedRef.current = true; }; window.addEventListener("pointerdown", f, true); window.addEventListener("keydown", f, true); window.addEventListener("wheel", f, true); return () => { window.removeEventListener("pointerdown", f, true); window.removeEventListener("keydown", f, true); window.removeEventListener("wheel", f, true); }; }, []);
  // 열 때 엉뚱한 곳이 잠깐 보였다가 튀지 않게: 자리 잡을 때까지 본문을 가려 두고, 다 잡히면 보여줌
  useEffect(() => { try { if ("scrollRestoration" in history) history.scrollRestoration = "manual"; } catch {} if (ed.current && !openedAt.current) ed.current.style.visibility = "hidden"; }, []); // eslint-disable-line
  useEffect(() => {
    if (!ready || openedAt.current) return; openedAt.current = true;
    const show = () => { if (ed.current) ed.current.style.visibility = ""; };
    const go = () => { if (touchedRef.current) return; try { jumpLastEdit(true); } catch {} };
    requestAnimationFrame(go);
    const ts = [setTimeout(go, 450), setTimeout(go, 1000), setTimeout(show, 1100), setTimeout(() => { if (!touchedRef.current) go(); }, 2600), setTimeout(show, 3000)];
    return () => { ts.forEach(clearTimeout); show(); };
  }, [ready]); // eslint-disable-line
  // 구획 왼쪽 띠: 선 아래 구간을 한 덩어리로 (화면에만 그림, 글에는 안 들어감)
  const bandsRef = useRef(null); const bandsRaf = useRef(0);
  // 구획 표시: off | band(태그색 띠) | shade(번갈아 바탕) | both
  const [bandMode, setBandMode0] = useState(() => { try { const v = localStorage.getItem("mmm:bands"); return v === "0" ? "off" : v && v !== "1" ? v : "both"; } catch { return "both"; } });
  const setBandMode = (v) => { setBandMode0(v); try { localStorage.setItem("mmm:bands", v); } catch {} };
  const [shadeLv, setShadeLv0] = useState(() => { try { return +localStorage.getItem("mmm:shade") || 4; } catch { return 4; } });
  const setShadeLv = (v) => { setShadeLv0(v); try { localStorage.setItem("mmm:shade", String(v)); } catch {} };
  const bandsOn = bandMode !== "off"; const setBandsOn = (v) => setBandMode(v ? "both" : "off");
  const secTag = (hr, stop) => { const own = (hr.getAttribute("data-tags") || "").split(/[\s,]+/).map((x) => x.replace(/^#/, "")).filter(Boolean)[0]; if (own) return own; for (let x = hr.nextSibling; x && x !== stop; x = x.nextSibling) { if (x.nodeType !== 1) continue; const c = x.getAttribute?.("data-anchor") === "tag" ? x : x.querySelector?.('[data-anchor="tag"]'); if (c) return c.getAttribute("data-label"); } return ""; };
  const drawBands = () => {
    const box = bandsRef.current, e = ed.current; if (!box || !e) return;
    if (!bandsOn) { box.innerHTML = ""; return; }
    const wr = box.parentElement.getBoundingClientRect(), er = e.getBoundingClientRect();
    box.style.top = (er.top - wr.top) + "px"; box.style.left = (er.left - wr.left) + "px"; box.style.width = er.width + "px"; box.style.height = er.height + "px";
    const kids = [...e.children].filter((x) => x.classList.contains("hr-divider") || x.classList.contains("daybreak"));
    const last = e.lastChild; let endY = last ? (last.nodeType === 1 ? last.getBoundingClientRect().bottom : (() => { const r = document.createRange(); r.selectNode(last); return r.getBoundingClientRect().bottom; })()) - er.top : 0;
    let h = ""; let par = 0; const showBand = bandMode === "band" || bandMode === "both"; const showShade = bandMode === "shade" || bandMode === "both";
    kids.forEach((hr, i) => {
      if (!hr.classList.contains("hr-divider")) return; par++;
      const nx = kids[i + 1]; const top = hr.getBoundingClientRect().bottom - er.top + 2; const bot = (nx ? nx.getBoundingClientRect().top - er.top : endY) - 4;
      if (bot <= top || bot < 0 || top > er.height) return;
      const st = hr.getAttribute("data-hrstyle") || "solid"; const k = st === "wave" ? "wave" : /^(bold|double)$/.test(st) ? "big" : "thin";
      const t0 = Math.max(top, 0), b0 = Math.min(bot, er.height);
      if (showShade && par % 2 === 0) h += `<div class="ss" style="top:${Math.round(t0 - 3)}px;height:${Math.round(b0 - t0 + 6)}px;background:color-mix(in srgb, var(--ink) ${shadeLv}%, transparent)"></div>`;
      if (showBand) { const tg = secTag(hr, nx); const col = tg ? colorOf(tg)[1] : ""; const cs = col ? (k === "wave" ? `border-left-color:color-mix(in srgb, ${col} 70%, transparent)` : `background:color-mix(in srgb, ${col} ${k === "big" ? 75 : 55}%, transparent)`) : ""; h += `<div class="sb sb-${k}${tg ? " sb-tag" : ""}" style="top:${Math.round(t0)}px;height:${Math.round(b0 - t0)}px;${cs}"></div>`; }
    });
    box.innerHTML = h;
  };
  const bandsSoon = () => { cancelAnimationFrame(bandsRaf.current); bandsRaf.current = requestAnimationFrame(drawBands); };
  useEffect(() => {
    if (!ready || !ed.current) return; const e = ed.current; bandsSoon();
    e.addEventListener("scroll", bandsSoon, { passive: true }); window.addEventListener("resize", bandsSoon);
    const mo = new MutationObserver(bandsSoon); mo.observe(e, { childList: true, subtree: true, attributes: true, attributeFilter: ["data-folded", "data-hrstyle", "class", "data-tags", "data-label"] });
    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(bandsSoon) : null; ro?.observe(e);
    return () => { e.removeEventListener("scroll", bandsSoon); window.removeEventListener("resize", bandsSoon); mo.disconnect(); ro?.disconnect(); };
  }, [ready, bandMode, shadeLv]); // eslint-disable-line
  // 형광 왕복 정리: 꺼내기(⟨꼬리표⟩ 달린 글) → 밖에서 손보기 → 붓기(메모·태그·색만 바뀜, 원문은 그대로)
  const slotName = (k) => hlNames[k] || HL_NAME[k] || k;
  const exportHlTidy = () => {
    const seen = new Set(); const by = {}; HL.forEach((k) => (by[k] = []));
    ed.current?.querySelectorAll("[data-hl][data-id]").forEach((sp) => { const id = sp.getAttribute("data-id"); if (seen.has(id)) return; seen.add(id); const k = sp.getAttribute("data-hl"); const all = [...ed.current.querySelectorAll(`[data-hl][data-id="${id}"]`)]; const txt = all.map((x) => x.textContent || "").join(" ").replace(/\s+/g, " ").trim(); (by[k] ||= []).push({ id, txt }); });
    const L = ["# 형광 정리본 — ⟨꼬리표⟩는 지우지 마세요. 줄을 다른 ## 색 아래로 옮기면 색이 바뀌고, ## 빼기 아래로 옮기면 형광을 뺍니다.", "# 들여쓴 줄 = 메모 (첫 줄은 뜻), #태그는 어디 써도 돼요. 원문 줄은 고쳐도 무시돼요.", ""];
    HL.forEach((k) => { if (!by[k]?.length) return; L.push(`## ${slotName(k)}`); by[k].forEach(({ id, txt }) => { const m = hlMeta[id] || {}; L.push(`- ${txt} ⟨${id}⟩`); const note = (m.note || "").trim(); const tg = (m.tags || []).map((t) => "#" + t).join(" "); const nl = note ? note.split("\n") : []; if (tg) { if (nl.length) nl[nl.length - 1] += "  " + tg; else nl.push(tg); } nl.forEach((x) => L.push("  " + x)); }); L.push(""); });
    L.push("## 빼기", "");
    return L.join("\n");
  };
  const parseHlTidy = (text) => {
    const nameToSlot = {}; HL.forEach((k) => { nameToSlot[slotName(k).toLowerCase()] = k; nameToSlot[(HL_NAME[k] || "").toLowerCase()] = k; nameToSlot[k] = k; });
    const out = []; let cur = null; let slot = null; let unknown = [];
    text.replace(/\r/g, "").split("\n").forEach((ln) => {
      const h = ln.match(/^##\s+(.+?)\s*$/); if (h) { const nm = h[1].toLowerCase(); slot = /^(빼기|remove|delete)$/.test(nm) ? "__rm" : (nameToSlot[nm] || null); if (!slot) unknown.push(h[1]); cur = null; return; }
      const it = ln.match(/^\s*[-*]\s+(.*?)\s*⟨([A-Za-z0-9_-]+)⟩\s*$/); if (it) { cur = { id: it[2], slot, lines: [] }; out.push(cur); return; }
      if (cur && /^(\s{1,}|\t)\S/.test(ln)) { cur.lines.push(ln.replace(/^\s+/, "")); return; }
      if (cur && !ln.trim()) return;
      if (!/^#\s/.test(ln)) cur = null;
    });
    return { items: out.map((x) => { const raw = x.lines.join("\n"); const tags = [...new Set((raw.match(/(^|\s)#([^\s#]+)/g) || []).map((t) => normName(t.trim().slice(1))))]; const note = raw.split("\n").map((l) => l.replace(/(^|\s)#[^\s#]+/g, "").replace(/\s+$/, "")).join("\n").replace(/\n+$/, "").trim(); return { id: x.id, slot: x.slot, note, tags }; }), unknown };
  };
  const tidyPreview = (text) => {
    const { items, unknown } = parseHlTidy(text); const rows = [];
    items.forEach((it) => {
      const sp = ed.current?.querySelector(`[data-hl][data-id="${it.id}"]`); if (!sp) { rows.push({ ...it, kind: "missing" }); return; }
      const m = hlMeta[it.id] || {}; const ch = [];
      if (it.slot === "__rm") ch.push("빼기");
      else { if (it.slot && it.slot !== sp.getAttribute("data-hl")) ch.push(`색 → ${slotName(it.slot)}`); if ((m.note || "").trim() !== it.note) ch.push("메모"); const a = [...(m.tags || [])].sort().join(" "), b = [...it.tags].sort().join(" "); if (a !== b) ch.push("태그"); }
      rows.push({ ...it, txt: (sp.textContent || "").slice(0, 40), ch, kind: ch.length ? "change" : "same" });
    });
    return { rows, unknown };
  };
  const applyHlTidy = (rows) => {
    const go = rows.filter((r) => r.kind === "change" && r.on !== false); if (!go.length) return 0;
    takeSnapshotHist(true, `형광 정리본 붓기 직전 (${go.length}개)`);
    setHlMeta((m) => { const n = { ...m }; go.forEach((r) => { if (r.slot === "__rm") { delete n[r.id]; return; } n[r.id] = { ...(n[r.id] || {}), note: r.note, tags: r.tags }; }); saveHlMeta(n); return n; });
    go.forEach((r) => { const els = [...(ed.current?.querySelectorAll(`[data-hl][data-id="${r.id}"]`) || [])]; if (r.slot === "__rm") els.forEach((x) => { while (x.firstChild) x.parentNode.insertBefore(x.firstChild, x); x.remove(); }); else if (r.slot && r.slot !== "__rm") els.forEach((x) => x.setAttribute("data-hl", r.slot)); });
    onInput(); scan(); return go.length;
  };
  const [hlTidy, setHlTidy] = useState(null);
  const setTabs = (t) => { tabsRef.current = t; setTabs0(t); put(TABS_K, JSON.stringify(t)); };
  useEffect(() => { if (!ready) return; (async () => { try { const v = await window.storage.get(TABS_K); if (v?.value) { const t = JSON.parse(v.value); if (t?.list?.length) { tabsRef.current = t; setTabs0(t); } } } catch {} })(); }, [ready]); // eslint-disable-line
  const curTabHtml = () => { if (!ed.current) return ""; const c = ed.current.cloneNode(true); c.querySelectorAll(".tf-wrap").forEach((w) => { while (w.firstChild) w.parentNode.insertBefore(w.firstChild, w); w.remove(); }); return c.innerHTML; };
  const tabsForBundle = () => { const T = tabsRef.current; return { active: T.active, list: T.list.map((t) => ({ id: t.id, name: t.name, icon: t.icon, color: t.color, html: t.id === T.active ? undefined : (t.html || "") })) }; };
  const switchTab = (id) => {
    const T = tabsRef.current; if (!ed.current || id === T.active) return; const nt = T.list.find((t) => t.id === id); if (!nt) return;
    const curHtml = curTabHtml();
    const list = T.list.map((t) => (t.id === T.active ? { ...t, html: curHtml, le: lastEditRef.current } : t));
    setTabs({ active: id, list });
    ed.current.innerHTML = nt.html || ""; put(K.html, ed.current.innerHTML);
    lastEditRef.current = nt.le ?? null;
    undoStack.current = []; redoStack.current = []; lastSnapshot.current = ed.current.innerHTML; blockCache.current = null;
    ensureEditableTail(); ensureFoldHandles(); scan(); refreshLines?.();
    setTimeout(() => { applyTF(); bandsSoon(); if (lastEditRef.current) jumpLastEdit(true); else ed.current.scrollTop = ed.current.scrollHeight; }, 60);
  };
  const addTab = () => { const v = window.prompt("새 탭 이름 (앞에 이모지를 넣으면 아이콘)", "📁 새 탭"); if (!v || !v.trim()) return; const m = v.trim().match(/^(\p{Extended_Pictographic}\uFE0F?)\s*(.*)$/u); const t = { id: "t" + uid(), name: (m ? m[2] : v).trim() || "새 탭", icon: m ? m[1] : "📁", html: "" }; setTabs({ ...tabsRef.current, list: [...tabsRef.current.list, t] }); flash(`${t.icon} ${t.name} 탭 생김 · 길게 누르면 이름·삭제`); };
  const tabMenu = (id) => {
    const T = tabsRef.current; const t = T.list.find((x) => x.id === id); if (!t) return;
    const v = window.prompt(`탭 이름 바꾸기 (앞 이모지 = 아이콘)\n← → 로 순서: 이름 앞에 < 또는 > 를 붙이면 그쪽으로 한 칸\n지우려면 "삭제" 입력 (빈 탭만)`, `${t.icon} ${t.name}`); if (v == null) return;
    const vv = v.trim();
    if (vv === "삭제") { const html = t.id === T.active ? curTabHtml() : (t.html || ""); const tmp = document.createElement("div"); tmp.innerHTML = html; if ((tmp.textContent || "").replace(/[\s\u200b]/g, "")) { flash("글이 있는 탭은 못 지워요 · 구간을 다른 탭으로 옮긴 뒤 지우세요"); return; } if (T.list.length <= 1) return; if (t.id === T.active) switchTab(T.list.find((x) => x.id !== id).id); const T2 = tabsRef.current; setTabs({ ...T2, list: T2.list.filter((x) => x.id !== id) }); flash("탭을 지웠어요"); return; }
    if (/^[<>]/.test(vv)) { const i = T.list.findIndex((x) => x.id === id); const j = vv[0] === "<" ? i - 1 : i + 1; if (j < 0 || j >= T.list.length) return; const L = [...T.list]; [L[i], L[j]] = [L[j], L[i]]; setTabs({ ...T, list: L }); return; }
    const m = vv.match(/^(\p{Extended_Pictographic}\uFE0F?)\s*(.*)$/u); setTabs({ ...T, list: T.list.map((x) => (x.id === id ? { ...x, icon: m ? m[1] : x.icon, name: (m ? m[2] : vv).trim() || x.name } : x)) });
  };
  // 원격·백업·스냅샷의 탭 묶음 받아들이기 (지금 보던 탭은 유지)
  const adoptTabs = (data) => {
    if (!ed.current) return false; const T = data.tabs;
    if (!T?.list?.length) { const L = tabsRef.current; if (L.active !== L.list[0]?.id) { setTabs({ ...L, list: L.list.map((t) => (t.id === L.list[0].id ? { ...t, html: data.html } : t)) }); return true; } return false; }
    const map = {}; T.list.forEach((t) => (map[t.id] = t.id === T.active ? data.html : (t.html || "")));
    const want = map[tabsRef.current.active] !== undefined ? tabsRef.current.active : T.active;
    ed.current.innerHTML = map[want] || "";
    setTabs({ active: want, list: T.list.map((t) => ({ id: t.id, name: t.name, icon: t.icon, color: t.color, html: map[t.id] })) });
    return true;
  };
  // 구간을 다른 탭으로 이사 (양쪽 링크)
  const moveSectionToTab = (hrId, tabId) => {
    const T = tabsRef.current; const tgt = T.list.find((t) => t.id === tabId); const root = ed.current; const hr = root?.querySelector(`hr[data-id="${hrId}"]`); if (!tgt || !hr) return;
    if (hr.getAttribute("data-folded") === "1") toggleSection(hr);
    const nodes = sectionOf(hr); const title = sectionTitle(hr, nodes); const day = nowStamp().slice(0, 10); const here = T.list.find((t) => t.id === T.active);
    const box = document.createElement("div"); nodes.forEach((n) => box.appendChild(n.cloneNode(true)));
    const from = document.createElement("span"); from.className = "move-from"; from.setAttribute("contenteditable", "false"); const ft = `${here?.icon || ""} ${here?.name || ""} 탭에서 옴 · ${nowStamp()}`; from.setAttribute("data-txt", ft); from.textContent = "⟵ " + ft;
    box.firstChild.after(from, document.createElement("br"));
    const stub = document.createElement("span"); stub.className = "move-stub"; stub.setAttribute("contenteditable", "false"); const st = `「${title}」 → ${tgt.icon} ${tgt.name} 탭으로 이사 · ${nowStamp()}`; stub.setAttribute("data-txt", st); stub.textContent = "▷ " + st;
    nodes[0].before(stub); stub.after(document.createElement("br")); nodes.forEach((n) => n.remove());
    const th = (tgt.html || "").replace(/(<br>)*$/, ""); setTabs({ ...T, list: T.list.map((t) => (t.id === tabId ? { ...t, html: (th ? th + "<br>" : "") + box.innerHTML + "<br>" } : t)) });
    onInput(); flash(`「${title}」 → ${tgt.icon} ${tgt.name} 탭으로 옮겼어요`);
  };
  useEffect(() => {
    if (!ed.current) return; const hidden = new Set((people || []).filter((p) => !visTab(p.vis)).map((p) => p.name));
    ed.current.querySelectorAll('[data-anchor="person"]').forEach((c) => { if (hidden.has(c.getAttribute("data-label"))) c.classList.add("p-blind"); else c.classList.remove("p-blind"); });
    ed.current.querySelectorAll('[data-anchor="tag"][data-lv]').forEach((c) => c.classList.toggle("t-blind", !lvShown(c.getAttribute("data-lv"))));
  });
  const tfKey = JSON.stringify(tagFilter) + (tfAll ? "&" : "|");
  useEffect(() => { if (!ready) return; const n = applyTF(); if (Object.keys(tagFilter).length) flash(n ? `필터: ${n}구간 가림` : "필터: 가릴 구간이 없어요"); }, [tfKey, ready]); // eslint-disable-line
  const [tagEdit, setTagEdit] = useState(null);
  const removeTagAll = (l) => {
    takeSnapshotHist(true, `#${l} 지우기 직전`);
    ed.current?.querySelectorAll('[data-anchor="tag"]').forEach((c) => { if (c.getAttribute("data-label") === l) c.replaceWith(document.createTextNode(c.textContent || l)); });
    ed.current?.querySelectorAll("hr.hr-divider[data-tags]").forEach((h) => { const t = (h.getAttribute("data-tags") || "").split(" ").filter((x) => x && x !== l).join(" "); if (t) h.setAttribute("data-tags", t); else h.removeAttribute("data-tags"); });
    setHlMeta((m) => { const n = {}; Object.entries(m || {}).forEach(([k, v]) => { n[k] = Array.isArray(v?.tags) ? { ...v, tags: v.tags.filter((x) => x !== l) } : v; }); saveHlMeta(n); return n; });
    setTagEdit(null); onInput(); scan(); refreshLines(); flash(`#${l} 태그를 지웠어요 (글자는 남김) · 🕑 직전 스냅샷`);
  };
  const [showMerge, setShowMerge] = useState(false);
  const mergeTags = (from, to) => {
    to = normName(to); const src = from.filter((t) => t !== to); if (!to || !src.length) return;
    takeSnapshotHist(true, `태그 합치기 직전 (${src.map((t) => "#" + t).join(" ")} → #${to})`);
    src.forEach((t) => renameTag(t, to)); setShowMerge(false);
    flash(`${src.length}개를 #${to}(으)로 합쳤어요 · 🕑 예전 상태로에 직전 스냅샷`);
  };
  const renameTag = (oldL, newL) => {
    newL = normName(newL);
    if (!newL || newL === oldL) return;
    renameInText("#", oldL, newL, (t) => t.map((x) => (x === oldL ? newL : x)));
    if (ed.current) {
      const [bg, fg] = colorOf(newL);
      ed.current.querySelectorAll('[data-anchor="tag"]').forEach((el) => {
        if (el.getAttribute("data-label") === oldL) {
          el.setAttribute("data-label", newL);
          if ((el.textContent || "").trim() === oldL) el.textContent = newL;
          el.style.setProperty("--lblbg", bg); el.style.setProperty("--lblfg", fg);
        }
      });
    }
    setTagMeta((m) => { const n = { ...m }; if (n[oldL]) { n[newL] = { ...(n[newL] || {}), ...n[oldL] }; delete n[oldL]; } saveTagMeta(n); return n; });
    onInput(); flash(`#${oldL} → #${newL} 일괄 변경`);
  };
  // ── 정돈 센터용 헬퍼 ──────────────────────────────────
  const deleteAnchorById = (id) => { const el = ed.current?.querySelector(`[data-id="${id}"]`); if (el) { el.remove(); onInput(); flash("삭제됨"); } };
  const cleanupOrphanMeta = () => {
    const usedTags = new Set(index.filter((a) => a.type === "tag").map((a) => a.label));
    const usedPpl = new Set(index.filter((a) => a.type === "person").map((a) => a.label));
    setTagMeta((m) => { const n = {}; Object.keys(m).forEach((k) => { if (usedTags.has(k)) n[k] = m[k]; }); saveTagMeta(n); return n; });
    setPeople((ps) => { const n = ps.filter((p) => usedPpl.has(p.name)); savePeople(n); return n; });
    flash("미사용 태그·사람 정보 정리됨");
  };
  const foldBlockById = (id, fold) => {
    const el = ed.current?.querySelector(`[data-id="${id}"]`); if (!el) return;
    if (fold) el.setAttribute("data-folded", "1"); else el.removeAttribute("data-folded");
    const fh = el.querySelector(":scope > .blk-fold"); if (fh) fh.textContent = fold ? "▸" : "▾";
    saveHTML();
  };
  const delPerson = (id) => { setPeople((p) => { const n = p.filter((x) => x.id !== id); savePeople(n); return n; }); };

  // 개별 인물 내보내기
  // 지금 판 + 같은 탭 지난 판의 언급을 내용째(접기 포함) 모아서
  const exportPerson = (p) => {
    const head = Object.entries(p.fields || {}).filter(([, v]) => v).map(([k, v]) => `· ${k}: ${v}`);
    openMerged({ type: "person", label: p.name, kind: p.kind }, null, head);
  };

  // 블럭 텍스트 (배지 제외)
  const blockText = (el) => {
    const clone = el.cloneNode(true);
    clone.querySelectorAll(".blk-badge,.blk-fold,.blk-gear,.blk-desctag,.blk-status").forEach((b) => b.remove());
    return clone.textContent || "";
  };

  // 블럭 내부 HTML (배지 제외)
  const blockInnerHTML = (el) => {
    const clone = el.cloneNode(true);
    clone.querySelectorAll(".blk-badge,.blk-fold,.blk-gear,.blk-desctag,.blk-status").forEach((b) => b.remove());
    return clone.innerHTML;
  };

  // ── 블럭 메타(설명·정보·대안스택) ────────────────────
  const openBlockEditor = (id) => {
    const el = ed.current?.querySelector(`[data-id="${id}"]`);
    if (!el) return;
    const label = el.getAttribute("data-label");
    const text = blockText(el);
    const html = blockInnerHTML(el);
    const inTags = [...el.querySelectorAll('[data-anchor="tag"]')].map((x) => x.getAttribute("data-label"));
    const inPeople = [...el.querySelectorAll('[data-anchor="person"]')].map((x) => x.getAttribute("data-label"));
    const meta = blockMeta[label] || {};
    // variants: HTML 조각 배열. 없으면 현재 블럭 HTML을 1안으로.
    let variants = meta.variants;
    let active = meta.activeVariant ?? 0;
    if (!variants || variants.length === 0) { variants = [html]; active = 0; }
    else { variants = [...variants]; variants[active] = html; } // 현재 안 = 본문 최신 HTML로 동기화
    setBlockEditor({
      id, label, content: text,
      desc: "", descLine: (el.querySelector(":scope > .blk-desc")?.textContent || "").trim(),
      status: meta.status || "",
      created: el.getAttribute("data-created") || meta.created || "—",
      edited: meta.edited || "—",
      chars: text.replace(/\s/g, "").length,
      words: text.trim() ? text.trim().split(/\s+/).length : 0,
      tags: [...new Set(inTags)],
      people: [...new Set(inPeople)],
      variants, active, vTitles: meta.vTitles || [], exportAll: !!meta.exportAll,
      links: linkGraph[label] || [],
      backlinks: Object.keys(linkGraph).filter((src) => (linkGraph[src] || []).includes(label)),
      allBlocks: [...ed.current.querySelectorAll('[data-anchor="block"]')].map((b) => b.getAttribute("data-label")).filter((l) => l && l !== label),
    });
  };
  // 실 잇기: 블럭 라벨 기준 연결 추가/제거 + 점프
  const addBlockLink = (srcLabel, tgtLabel) => {
    if (!srcLabel || !tgtLabel || srcLabel === tgtLabel) return;
    setLinkGraph((g) => { const cur = g[srcLabel] || []; if (cur.includes(tgtLabel)) return g; const n = { ...g, [srcLabel]: [...cur, tgtLabel] }; saveLinkGraph(n); return n; });
  };
  const removeBlockLink = (srcLabel, tgtLabel) => {
    setLinkGraph((g) => { const n = { ...g, [srcLabel]: (g[srcLabel] || []).filter((x) => x !== tgtLabel) }; if (!n[srcLabel].length) delete n[srcLabel]; saveLinkGraph(n); return n; });
  };
  const jumpToLabel = (label) => {
    const el = ed.current?.querySelector(`[data-anchor="block"][data-label="${(label || "").replace(/"/g, '\\"')}"]`);
    if (el) { el.scrollIntoView({ block: "center", behavior: "smooth" }); el.classList.add("flash"); setTimeout(() => el.classList.remove("flash"), 1200); }
  };
  const saveBlock = (data) => {
    const el = ed.current?.querySelector(`[data-id="${data.id}"]`);
    if (el) {
      const oldLabel = el.getAttribute("data-label");
      el.setAttribute("data-label", data.label);
      const variants = data.variants;
      const active = data.active;
      // 활성 안의 HTML을 본문에 반영 (서식·태그·타임스탬프 보존)
      const curHTML = blockInnerHTML(el);
      if (variants && variants[active] != null && variants[active] !== curHTML) {
        el.innerHTML = variants[active];
      }
      updateBlockBadge(el, active + 1, variants ? variants.length : 0);
      const next = { ...blockMetaRef.current };
      const prev = next[oldLabel] || {};
      if (oldLabel !== data.label) delete next[oldLabel];
      next[data.label] = { ...prev, desc: data.desc, status: data.status || "", created: prev.created || el.getAttribute("data-created") || nowStamp(), edited: nowStamp(), variants, activeVariant: active, vTitles: data.vTitles || prev.vTitles || [], exportAll: data.exportAll ?? !!prev.exportAll };
      blockMetaRef.current = next; // 동기 반영
      setBlockMeta(() => { saveBlockMeta(next); return next; });
      onInput();
    }
    setBlockEditor(null);
  };
  // 본문에서 바로 다른 안으로 갈아끼우기 (팝업 없이)
  const switchVariant = (id, vi) => {
    const el = ed.current?.querySelector(`[data-id="${id}"]`);
    if (!el) return;
    const label = el.getAttribute("data-label");
    const meta = blockMetaRef.current[label] || blockMeta[label] || {};
    let variants = meta.variants ? [...meta.variants] : [blockInnerHTML(el)];
    const active = meta.activeVariant ?? 0;
    // 현재 본문 HTML을 현재 안에 먼저 저장 (편집분 보존)
    variants[active] = blockInnerHTML(el);
    if (vi < 0 || vi >= variants.length) return;
    el.innerHTML = variants[vi];
    const nMeta = { ...blockMetaRef.current, [label]: { ...meta, variants, activeVariant: vi } };
    blockMetaRef.current = nMeta; // 동기 반영 (ensureFoldHandles가 최신 active를 보도록)
    updateBlockBadge(el, vi + 1, variants.length);
    setBlockMeta(() => { saveBlockMeta(nMeta); return nMeta; });
    onInput();
    flash(`${vi + 1}안으로 전환`);
  };
  // 블럭 시작 배지 (▤²) 갱신
  const updateBlockBadge = (el, cur, total) => {
    let badge = el.querySelector(":scope > .blk-badge");
    if (total > 1) {
      if (!badge) {
        badge = document.createElement("span");
        badge.className = "blk-badge";
        badge.setAttribute("contenteditable", "false");
      }
      // 톱니·접기 핸들 뒤, 본문 앞에 위치
      const fold = el.querySelector(":scope > .blk-fold");
      if (fold && fold.nextSibling !== badge) el.insertBefore(badge, fold.nextSibling);
      else if (!fold && el.firstChild !== badge) el.insertBefore(badge, el.firstChild);
      // 안별 칩 (1 2 3…) — 현재 안 강조, 눌러서 전환
      badge.innerHTML = Array.from({ length: total }, (_, i) => `<span class="blk-vchip${i + 1 === cur ? " on" : ""}" data-vi="${i}">${i + 1}안</span>`).join("");
    } else if (badge) badge.remove();
  };

  // ── 태그/사람 더보기 (메타) ──────────────────────────
  const openMeta = (type, label) => {
    const meta = type === "tag" ? (tagMeta[label] || {}) : (() => {
      const p = people.find((x) => x.name === label);
      return p ? { desc: p.fields?.["메모"] || "", fields: p.fields || {}, _pid: p.id, _kind: p.kind } : {};
    })();
    const created = meta.created || nowStamp();
    const count = index.filter((a) => a.type === type && a.label === label).length;
    setMetaEditor({ type, label, desc: meta.desc || "", fields: meta.fields || {}, created, lastUsed: meta.lastUsed || nowStamp(), count, relations: meta.relations || [], _pid: meta._pid, _kind: meta._kind });
  };
  const saveMeta = (data) => {
    if (data.type === "tag") {
      // 이름 변경(일괄) 먼저
      const finalLabel = (data.newLabel || data.label).trim();
      if (finalLabel && finalLabel !== data.label) renameTag(data.label, finalLabel);
      setTagMeta((m) => { const n = { ...m, [finalLabel]: { ...(m[finalLabel] || {}), desc: data.desc, fields: data.fields, created: data.created, lastUsed: nowStamp(), relations: data.relations || [] } }; saveTagMeta(n); return n; });
    } else {
      setPeople((ps) => {
        const n = ps.map((p) => p.name === data.label ? { ...p, fields: { ...p.fields, ...data.fields, 메모: data.desc } } : p);
        savePeople(n); return n;
      });
    }
    setMetaEditor(null);
    flash("저장됨");
  };

  // ── 백링크 ───────────────────────────────────────────
  const backlinks = (() => {
    const map = {};
    index.forEach((a) => { if (a.type === "tag" || a.type === "person") { const key = a.type + ":" + a.label; (map[key] ||= []).push(a); } });
    return Object.entries(map).filter(([, v]) => v.length > 1);
  })();

  // 태그/인물 고유 목록 (라벨 → 카운트)
  // 형광 메모·무드에 붙인 태그도 태그로 셈 (본문엔 안 보이는 분류 태그)
  const noteTagItems = (() => {
    const out = []; const root = ed.current; if (!root) return out;
    root.querySelectorAll("[data-hl][data-id]").forEach((n) => { const id = n.getAttribute("data-id"); const m = hlMeta[id]; if (!m || !(m.tags || []).length) return; const t = (n.textContent || "").replace(/\s+/g, " ").trim(); [...new Set(m.tags)].forEach((tg) => out.push({ id, type: "tag", label: tg, order: "✎", note: `「${t.slice(0, 40)}」${m.note ? " " + m.note.replace(/\s+/g, " ").slice(0, 60) : ""}`, src: "형광" })); });
    root.querySelectorAll('[data-anchor="mood"][data-id]').forEach((n) => { const id = n.getAttribute("data-id"); const l = n.getAttribute("data-label") || ""; const dy = moodMeta[id]?.diary || ""; const tk = noteTokens(l + " " + dy); [...new Set(tk.tags)].forEach((tg) => out.push({ id, type: "tag", label: tg, order: "☺", note: (l + (dy ? " · " + dy : "")).replace(/\s+/g, " ").slice(0, 80), src: "무드" })); [...new Set(tk.ppl)].forEach((pp) => out.push({ id, type: "person", label: pp, order: "☺", note: (l + (dy ? " · " + dy : "")).replace(/\s+/g, " ").slice(0, 80), src: "무드" })); });
    return out;
  })();
  // 지난 판 보기(본문 자리에서 열람 전용) · 판 이름 · 탭 안 태그 합산
  const [arcMain, setArcMain] = useState(null);
  const [curStart, setCurStart] = useState("");
  const [panOpen, setPanOpen] = useState(false);
  const tabNameOf = (id) => (tabs.list.find((t) => t.id === (id || "t0")) || tabs.list[0] || {}).name || "판";
  const lineage = archives.filter((a) => (a.tab || "t0") === tabs.active);
  const boardOf = (a) => boardName(tabNameOf(a.tab), a.start);
  const curBoard = boardName(tabNameOf(tabs.active), curStart);
  useEffect(() => { if (!ready || !ed.current) return; const t = setTimeout(() => { try { let st = ""; try { st = localStorage.getItem("mmm:boardStart:" + tabs.active) || ""; } catch {} setCurStart(st || panRange().start); } catch {} }, 300); return () => clearTimeout(t); }, [ready, tabs.active]); // eslint-disable-line
  useEffect(() => { if (arcMain && (arcMain.tab || "t0") !== tabs.active) setArcMain(null); }, [tabs.active]); // eslint-disable-line
  const arcCache = useRef(new Map());
  const [arcTags, setArcTags] = useState({}); // label → [{arc, text, when}]
  useEffect(() => {
    let alive = true;
    (async () => {
      const out = {}; const idx = tabs.list.findIndex((t) => t.id === tabs.active);
      for (const a of lineage) {
        let lines = arcCache.current.get(a.id);
        if (!lines) { const arc = await loadArchive(a.id); if (!arc) continue; const h = document.createElement("div"); h.innerHTML = arc.html || ""; h.querySelectorAll('[data-anchor="block"][data-label^="🗺"]').forEach((b) => b.remove()); h.querySelectorAll('[data-anchor="tag"][data-lv]').forEach((c) => { const lv = +c.getAttribute("data-lv"); if (lv > 1 && !(idx === lv - 1 || (idx === 0 && scopedMainRef.current))) c.remove(); }); const day = (n) => { let x = n; while (x && x.parentNode !== h) x = x.parentNode; while (x) { if (x.nodeType === 1 && x.classList?.contains("daybreak")) return (x.getAttribute("data-date") || "").replace(/^(\d{4})(\d{2})(\d{2}).*/, "$1-$2-$3").slice(0, 10); x = x.previousSibling; } return ""; };
          const seenT = new Set(); lines = [];
          h.querySelectorAll('[data-anchor="tag"], [data-anchor="person"]').forEach((c) => { const t = (c.getAttribute("data-anchor") === "person" ? "@" : "") + c.getAttribute("data-label"); const tg = tagTarget(c, h, arc.hlMeta); const key = t + "|" + (tg.fold ? "f" + (tg.fold.__k || (tg.fold.__k = Math.random().toString(36).slice(2))) : tg.full); if (seenT.has(key)) return; seenT.add(key); lines.push({ tags: [t], text: tg.title, full: tg.full, when: tg.when || day(c) }); });
          arcCache.current.set(a.id, lines); }
        lines.forEach((l) => l.tags.forEach((t) => { (out[t] = out[t] || []).push({ arc: a, text: l.text, full: l.full, when: l.when }); }));
      }
      if (alive) setArcTags(out);
    })();
    return () => { alive = false; };
  }, [archives, tabs.active, scopedMain]); // eslint-disable-line
  const tagList = (() => { const m = {}; [...index.filter((a) => a.type === "tag"), ...noteTagItems.filter((a) => a.type === "tag")].forEach((a) => (m[a.label] = (m[a.label] || 0) + 1)); Object.entries(arcTags).forEach(([l, L]) => { if (l[0] === "@") return; m[l] = (m[l] || 0) + L.length; }); return Object.entries(m).sort((a, b) => b[1] - a[1]); })();
  const tagListAll = tagList;
  ALL_TAGS = tagList.filter(([l]) => visTab(tagMeta[l]?.vis)).map(([l]) => l);
  const personMentions = (() => { const m = {}; index.filter((a) => a.type === "person").forEach((a) => (m[a.label] = (m[a.label] || 0) + 1)); return m; })();
  // 무드 빈도 (라벨별)
  const moodFreq = (() => { const m = {}; index.filter((a) => a.type === "mood").forEach((a) => (m[a.label] = (m[a.label] || 0) + 1)); return Object.entries(m).sort((a, b) => b[1] - a[1]); })();
  // 날짜별 무드 (캘린더용): day → [{scale,label,id}]
  const moodsByDay = (() => { const m = {}; index.filter((a) => a.type === "mood").forEach((a) => { if (a.day) (m[a.day] ||= []).push(a); }); return m; })();

  // ── 직렬화 ───────────────────────────────────────────
  // 평문에 들어있는 마커 문자(* _ ~ \)를 이스케이프 — 왕복 시 서식으로 오인 방지
  // 평문 속 마크다운 기호를 역슬래시로 보호 (다시 불러올 때 서식으로 오인되지 않게)
  const escMarkers = (t) => t
    .replace(/([\\*_~\[\]])/g, "\\$1")
    .replace(/==/g, "\\=\\=")
    .replace(/\|\|/g, "\\|\\|")
    .replace(/`/g, "\\`")
    .replace(/(^|[\s(\u00A0])([#@])(?=[^\s])/g, "$1\\$2");
  // 블럭 대안 함께 내보내기: {activeHead, others:[{i,html,head}]} 또는 null
  const altsOf = (blk) => {
    const bm = (blockMetaRef.current || {})[blk.getAttribute("data-label") || ""];
    if (!bm || !bm.exportAll || !(bm.variants && bm.variants.length > 1)) return null;
    const act = bm.activeVariant ?? 0; const T = bm.vTitles || [];
    const hd = (i) => `${i + 1}안${T[i] ? " · " + T[i] : ""}`;
    return { activeHead: hd(act), others: bm.variants.map((h, i) => ({ i, html: h, head: hd(i) })).filter((x) => x.i !== act) };
  };
  const fnCtx = useRef(null); // 내보내기 중 형광 각주 수집
  const parseInfo = useRef({ meta: null, hl: {} }); // 불러오기 때 읽어낸 메타·각주
  const WORDCH = /[\p{L}\p{N}_]/u;
  // 짧은 문법(#이름, @이름)은 뒤에 공백·문장부호·줄끝이 올 때만. 아니면 #[이름]으로 경계를 확실히
  const needBracket = (n, label) => /[^\p{L}\p{N}_]/u.test(label) || !/^($|[\s.,!?;:)\]\u00A0])/.test(nextCharOf(n));
  const nextCharOf = (n) => { let x = n.nextSibling; while (x && x.nodeType === 1 && x.matches && x.matches(EXPORT_SKIP)) x = x.nextSibling; if (!x) return ""; return (x.textContent || "").charAt(0); };
  const serialize = (node) => {
    let out = "";
    node.childNodes.forEach((n) => {
      if (n.nodeType === 3) { out += escMarkers(n.nodeValue.replace(/​/g, "")); return; }
      if (n.nodeType !== 1) return;
      if (n.classList?.contains("blk-badge") || n.classList?.contains("blk-fold") || n.classList?.contains("blk-gear") || n.classList?.contains("blk-desctag") || n.classList?.contains("bm-desctail") || n.classList?.contains("blk-status")) return; // 배지·접기핸들 제외
      if (n.classList?.contains("blk-desc")) { out += "> " + serialize(n); return; }
      const tag = n.tagName;
      const anchor = n.getAttribute?.("data-anchor");
      const label = n.getAttribute?.("data-label") || "";
      if (anchor === "ts") { out += n.getAttribute("data-role") === "close" ? `⟦◷/${label}⟧` : `⟦◷${label}⟧`; return; }
      if (anchor === "mood") { out += `⟦☺${label}⟧`; return; }
      if (anchor === "link") { const u = (n.getAttribute("data-url") || "").replace(/==/g, "%3D%3D").replace(/\)/g, "%29"); out += `[${label.replace(/([\[\]\\])/g, "\\$1")}](${u})`; return; }
      if (anchor === "check") { const done = n.getAttribute("data-done") === "1"; const mv = !done && n.getAttribute("data-moved"); const c = n.getAttribute("data-created") || ""; const k = done ? (n.getAttribute("data-checked") || "") : (mv || ""); const du = n.getAttribute("data-due") || ""; const kd = ckMark[n.getAttribute("data-ck") || ""] || ""; const dr = !done && mv && n.getAttribute("data-dropped") === "1"; const why = dr ? (n.getAttribute("data-why") || "").replace(/[{}\n>]/g, " ").trim() : ""; const dno = !dr ? (n.getAttribute("data-dnote") || "").replace(/[{}\n>]/g, " ").trim() : ""; out += `[${done ? "x" : dr ? "-" : mv ? ">" : " "}]{${kd}${c}${du ? " ⏰" + du : ""}${k ? ">" + k : ""}${why ? " ✕" + why : ""}${dno ? " ✎" + dno : ""}}`; return; }
      if (anchor === "period") { out += `⟦▦${n.getAttribute("data-start") || ""}|${n.getAttribute("data-end") || ""}⟧`; return; }
      if (anchor === "sig") { out += `⟦✦${n.getAttribute("data-sig") || "star"}⟧`; return; }
      if (anchor === "wikilink") { out += `[[${label.replace(/\]/g, "")}]]`; return; }
      if (anchor === "dice") { const r = diceRolls(n); out += "`주사위 " + (n.getAttribute("data-sides") || "") + "`" + (r.length ? " → " + r.join(" → ") : ""); return; }
      if (n.classList?.contains("kimchil")) { const u = n.getAttribute("data-until"); out += `${u ? "⏳" + u : ""}||${serialize(n)}||`; return; }
      if (n.classList?.contains("scrap-note")) return;
      if (n.classList?.contains("scrap")) {
        const nt = n.querySelector(":scope > .scrap-note"); const noteTxt = nt ? serialize(nt).replace(/\n+$/, "").replace(/^\n+/, "") : "";
        const t = serialize(n).replace(/\n+$/, "") + (noteTxt.trim() ? "\n" + noteTxt.split("\n").map((x) => "💬 " + x).join("\n") : "");
        out += (out && !out.endsWith("\n") ? "\n" : "") + `> [!quote]${n.getAttribute("data-folded") === "1" ? "-" : "+"} ${n.getAttribute("data-title") || "스크랩"}${n.getAttribute("data-date") ? " · " + n.getAttribute("data-date") : ""}\n` + t.split("\n").map((x) => "> " + x).join("\n") + "\n"; return;
      }
      if (n.classList?.contains("wave-log")) { out += `〰 ${n.getAttribute("data-log") || ""}`; return; }
      if (n.classList?.contains("amend")) { out += `↻ ${n.getAttribute("data-txt") || ""}`; return; }
      if (n.classList?.contains("move-stub")) { out += `▷ ${n.getAttribute("data-txt") || ""}`; return; }
      if (n.classList?.contains("move-from")) { out += `⟵ ${n.getAttribute("data-txt") || ""}`; return; }
      if (n.classList?.contains("sec-wrap")) { out += serialize(n); return; }
      const inner = serialize(n);
      if (anchor === "block") {
        out += `⟦Block:${label}⟧${inner}⟦/B⟧`;
        const al = altsOf(n);
        if (al) al.others.forEach((o) => { const h = document.createElement("div"); h.innerHTML = o.html; h.querySelectorAll("[data-hl]").forEach((x) => { x.removeAttribute("data-id"); }); out += `
⟦Alt:${o.head.replace(/⟧/g, "")}⟧${serialize(h)}⟦/A⟧`; });
        return;
      }
      if (anchor === "tag") {
        const simple = n.children.length === 0 && (n.textContent || "") === label && label && !/[\s\[\]#@⟦⟧]/.test(label);
        const hs = "#".repeat(Math.min(3, Math.max(1, +n.getAttribute("data-lv") || 1)));
        if (simple) { out += needBracket(n, label) ? `${hs}[${label}]` : `${hs}${label}`; return; }
        out += `⟦#${label}⟧${inner}⟦/#⟧`; return;
      }
      if (anchor === "bookmark") { out += `⟦★${label}⟧${inner}⟦/★⟧`; return; }
      if (anchor === "person") {
        const k = n.getAttribute("data-kind") === "real" ? "@" : "@@";
        const simple = n.children.length === 0 && (n.textContent || "") === label && label && !/[\[\]⟦⟧]/.test(label);
        if (simple) { out += needBracket(n, label) ? `${k}[${label}]` : `${k}${label}`; return; }
        out += `⟦${k}${label}⟧${inner}⟦/P⟧`; return;
      }
      if (n.classList?.contains("daybreak")) { const st = n.getAttribute("data-stamp"); out += (out && !out.endsWith("\n") ? "\n" : "") + `⟦═${n.getAttribute("data-date") || ""}${st ? "|" + st : ""}⟧` + "\n"; return; }
      const hl = n.getAttribute?.("data-hl");
      const fc = n.getAttribute?.("data-fc");
      if (hl) {
        if (!inner) return; // 빈 형광은 버림
        let mark = "";
        const hid = n.getAttribute("data-id");
        const m = hid && hlMeta[hid];
        const sameAll = hid && ed.current ? ed.current.querySelectorAll(`[data-hl][data-id="${hid}"]`) : null;
        const notLast = sameAll && sameAll.length > 1 && sameAll[sameAll.length - 1] !== n && ed.current.contains(n);
        if (!notLast && fnCtx.current && m && ((m.note || "").trim() || (m.tags || []).length)) { const k = fnCtx.current.length + 1; fnCtx.current.push({ k, note: (m.note || "").trim(), tags: m.tags || [] }); mark = `[^${k}]`; }
        out += `==${inner}==${hl !== "h1" ? `{${hl}}` : ""}${mark}`; return;
      }
      if (fc) { out += `⟦${fc}⟧${inner}⟦/f⟧`; return; }
      if (n.classList?.contains("md-ind")) { out += "  ".repeat(+n.getAttribute("data-ind") || 0); return; }
      if (n.classList?.contains("md-mk")) { out += n.classList.contains("md-q") ? ">" : "  ".repeat(+n.getAttribute("data-ind") || 0) + "-"; return; }
      if (tag === "CODE" && n.classList?.contains("md-code")) { out += "`" + (n.textContent || "") + "`"; return; }
      if (tag === "TABLE") {
        const rows = [...n.querySelectorAll("tr")].filter((r) => r.closest("table") === n);
        const cell = (c) => (serialize(c).replace(/\n+$/, "").replace(/\n/g, "<br>").replace(/\|/g, "\\|").trim() || " ");
        const G = tableGrid(n);
        const L = G.grid.map((g, ri) => { let line = "|"; for (let c = 0; c < G.width; c++) { const o = g[c]; if (!o) { line += "   |"; continue; } const top = G.rows.indexOf(o.parentElement); const left = g.indexOf(o); if (top !== ri) line += " ^^ |"; else if (left !== c) line += "|"; else line += " " + cell(o) + " |"; } return line; });
        if (L.length) L.splice(1, 0, "| " + Array(G.width).fill("---").join(" | ") + " |");
        out += (out && !out.endsWith("\n") ? "\n" : "") + L.join("\n") + "\n"; return;
      }
      if ((tag === "B" || tag === "STRONG") && n.getAttribute("data-h")) { out += (out && !out.endsWith("\n") ? "\n" : "") + "#".repeat(+n.getAttribute("data-h") || 1) + " " + inner; return; }
      if (tag === "B" || tag === "STRONG") { out += `**${inner}**`; return; }
      if (tag === "I" || tag === "EM") { out += `*${inner}*`; return; }
      if (tag === "U") { out += `<u>${inner}</u>`; return; }
      if (tag === "S" || tag === "STRIKE" || tag === "DEL") { out += `~~${inner}~~`; return; }
      if (tag === "HR" || n.classList?.contains("hr-divider")) {
        const st = n.getAttribute("data-hrstyle") || "solid";
        const tok = st === "dashed" ? "***" : st === "bold" || st === "double" ? "___" : st === "wave" ? "- - -" : "---";
        const tags = (n.getAttribute("data-tags") || "").split(" ").filter(Boolean).map((t) => /\s/.test(t) ? `#[${t}]` : `#${t}`).join(" ");
        const tm = n.getAttribute("data-time") || "";
        const rest = [escMarkers(n.getAttribute("data-name") || ""), tags, tm ? `◷${tm}` : ""].filter(Boolean).join(" ");
        out += (out && !out.endsWith("\n") ? "\n" : "") + tok + (rest ? " " + rest : "") + "\n"; return;
      }
      if (tag === "BR") { out += "\n"; return; }
      if (tag === "DIV" || tag === "P") { out += (out && !out.endsWith("\n") ? "\n" : "") + inner + "\n"; return; }
      out += inner;
    });
    return out;
  };

  // ── EXPORT ───────────────────────────────────────────
  const buildExport = () => {
    if (!ed.current) return "";
    fnCtx.current = [];
    let body;
    try { body = serialize(ed.current).replace(/\n{3,}/g, "\n\n").trimEnd(); } finally { }
    const fns = fnCtx.current || []; fnCtx.current = null;
    const L = [body, ""];
    // 형광 메모 → 마크다운 각주 (메모 · #분류태그)
    if (fns.length) {
      fns.forEach((f) => { const tg = f.tags.length ? (f.note ? " · " : "· ") + f.tags.map((t) => "#" + t).join(" ") : ""; L.push(`[^${f.k}]: ${f.note.split("\n").join("\n    ")}${tg}`); });
      L.push("");
    }
    // 텍스트만으로 앱 상태를 되살리기 위한 정보 (마크다운 앱에서는 보이지 않는 주석)
    const moodSeq = [...(ed.current?.querySelectorAll('[data-anchor="mood"]') || [])].map((m) => [m.getAttribute("data-id") || "", m.getAttribute("data-scale") || "", m.getAttribute("data-day") || "", m.getAttribute("data-ts") || ""]);
    const meta = { v: 5, blockMeta, people, tagMeta, moodMeta, bookmarkMeta, linkGraph, templates, moodSeq, prefs: { palette, dateBoundary, hlNames } };
    L.push(`<!-- MMM:meta ${JSON.stringify(meta).replace(/--/g, "-\\u002d")} -->`, "", "");
    const section = (title, rows) => { if (rows.length) { L.push(`── ${title} ─────────────────────`); rows.forEach((r) => L.push(r)); L.push(""); } };
    const g = (t) => index.filter((a) => a.type === t);
    section("타임스탬프", g("ts").filter((a) => a.role !== "close").map((a) => `◷ ${a.label}`));
    section("북마크", g("bookmark").map((a) => `★ ${a.label}${a.note ? "  —  " + a.note : ""}`));
    section("태그", tagList.map(([l, c]) => `# ${l} (${c})`));
    section("무드", g("mood").map((a) => `☺ ${a.label}`));
    section("블럭", g("block").map((a) => {
      const bm = blockMeta[a.label] || {};
      return `▤ ${a.label}${bm.status ? " [" + bm.status + "]" : ""}${(a.desc || bm.desc) ? " — " + (a.desc || bm.desc) : ""}\n   "${a.snippet}"`;
    }));
    section("사람 언급", g("person").map((a) => `${a.kind === "real" ? "@" : "@@"}${a.label}${a.note ? "  —  " + a.note : ""}`));
    if (people.length) {
      L.push("── 사람 정보 ─────────────────────");
      people.forEach((p) => {
        L.push(`${p.kind === "real" ? "@" : "@@"}${p.name}`);
        Object.entries(p.fields || {}).forEach(([k, v]) => v && L.push(`   · ${k}: ${v}`));
      });
      L.push("");
    }
    return L.join("\n");
  };
  // 모드별 텍스트 생성
  const renderExport = (mode) => {
    if (mode === "token") return buildExport();
    if (mode === "fn") return cleanExportText(ed.current, hlMeta, true, { alts: altsOf });
    if (mode === "sel") { const holder = document.createElement("div"); holder.innerHTML = exportSelRef.current || ""; return cleanExportText(holder, hlMeta, true, { alts: altsOf }); }
    if (mode === "block") { const node = exportSelRef.current ? (() => { const h = document.createElement("div"); h.innerHTML = exportSelRef.current; return h; })() : null; return cleanExportText(node, hlMeta, true, { alts: altsOf }); }
    return "";
  };
  const setExportModeAnd = (mode) => { setExportMode(mode); setExportText(renderExport(mode)); };
  const openExport = () => {
    // 본문에 선택 구간이 있으면 '선택' 모드도 쓸 수 있게 보관
    const s = window.getSelection();
    if (s && s.rangeCount && !s.getRangeAt(0).collapsed && ed.current && ed.current.contains(s.getRangeAt(0).commonAncestorContainer)) {
      const frag = s.getRangeAt(0).cloneContents(); const h = document.createElement("div"); h.appendChild(frag); exportSelRef.current = h.innerHTML; setExportTitle("선택 구간");
      setExportMode("sel"); setExportText(renderExport("sel"));
    } else { exportSelRef.current = null; setExportTitle(""); setExportMode("token"); setExportText(buildExport()); }
    setShowExport(true);
  };
  // 블럭 한 구획만 내보내기
  const openBlockExport = (id) => {
    const el = ed.current?.querySelector(`[data-id="${id}"]`); if (!el) { flash("구획을 못 찾음"); return; }
    const clone = el.cloneNode(true);
    const titleEl = el.cloneNode(true); titleEl.querySelectorAll(EXPORT_SKIP).forEach((n) => n.remove());
    const label = el.getAttribute("data-label") || "블럭";
    exportSelRef.current = altsOf(el) ? clone.outerHTML : clone.innerHTML; setExportTitle("▤ " + label);
    setExportMode("block"); setExportText(renderExport("block")); setShowExport(true);
  };
  const exportFileName = () => {
    const base = exportMode === "block" || exportMode === "sel" ? (exportTitle || "구획").replace(/[^\p{L}\p{N} _.-]/gu, "").trim() || "구획" : "memo";
    return `${base}_${nowStamp().slice(0, 10)}`;
  };
  const downloadExport = () => {
    const ext = exportMode === "token" ? "md" : "txt";
    saveFile(`${exportFileName()}.${ext}`, exportText); flash("내보내기 완료");
  };
  const copyExport = async () => { try { await navigator.clipboard.writeText(exportText); flash("클립보드 복사됨"); } catch {} };

  // ── 전체 백업 / 복원 (버전 이사용, 무손실) ───────────
  // ── 백업 묶음 · 불판 ─────────────────────────────────────
  // json(무손실) + md(사람이 읽는 원본)을 한 번에. 폰이면 공유 창으로 바로 드라이브 등에 보냄
  const backupBundle = async (base) => {
    if (!ed.current) return false;
    const b = base || `MMM_backup_${nowStamp().slice(0, 10)}`;
    const json = JSON.stringify({ app: "MESSY_MEMORY_MAP", v: 5, exportedAt: nowStamp(), html: curTabHtml(), tabs: tabsForBundle(), people, blockMeta, tagMeta, moodMeta, bookmarkMeta, hlMeta, linkGraph, templates, prefs: { palette, dark, split, splitLocked, hlNames, lineTime, dateBoundary } }, null, 2);
    const md = buildExport();
    const files = [new File([json], b + ".json", { type: "application/json" }), new File([md], b + ".md", { type: "text/markdown" })];
    let shared = false;
    try { if (navigator.canShare && navigator.canShare({ files })) { await navigator.share({ files, title: b }); shared = true; } }
    catch (e) { if (e && e.name === "AbortError") { flash("공유를 취소했어요"); return false; } }
    if (!shared) [[b + ".json", json], [b + ".md", md]].forEach(([nm, tx], i) => setTimeout(() => saveFile(nm, tx), i * 400));
    setLastBackup(nowStamp());
    flash(shared ? "백업 묶음을 보냈어요" : "백업 묶음 저장 (.json + .md)");
    return true;
  };
  // 지금 불판의 기간: 본문 속 날짜들 중 가장 이른 날 ~ 오늘
  const panRange = () => {
    const ds = []; const today = nowStamp().slice(0, 10);
    const take = (v) => { const m = (v || "").match(/(\d{4})-?(\d{2})-?(\d{2})/); if (m) ds.push(`${m[1]}-${m[2]}-${m[3]}`); };
    if (ed.current) {
      ed.current.querySelectorAll('[data-anchor="ts"]').forEach((n) => take(n.getAttribute("data-label")));
      ed.current.querySelectorAll(".daybreak").forEach((n) => take(n.getAttribute("data-date")));
      ed.current.querySelectorAll("hr[data-time]").forEach((n) => take(n.getAttribute("data-time")));
      ed.current.querySelectorAll('[data-anchor="check"]').forEach((n) => take(n.getAttribute("data-created")));
    }
    ds.sort();
    const start = ds.find((d) => !d.startsWith("🗺")) || today;
    return { start, end: today };
  };
  const panBase = (r) => `MMM_pan_${r.start}_${r.end}`; // 파일 이름은 영문(일부 브라우저가 한글 이름을 버림)
  // 불판 지도: 블럭·구획·태그·사람·형광(+메모) 목록 — 텍스트로
  const buildPanMapHTML = (r) => {
    const L = [];
    const e = (t) => esc(t);
    L.push(`원본: 🗄 보관함 ${e(r.start)} ~ ${e(r.end)} (파일로 받았다면 ${e(panBase(r))})`);
    const blocks = [...ed.current.querySelectorAll('[data-anchor="block"]')].filter((b) => !/^(🗺|📖)/.test(b.getAttribute("data-label") || ""));
    if (blocks.length) { L.push("", "▤ 블럭"); blocks.forEach((b) => { const l = b.getAttribute("data-label") || ((extractText(b, null, null) || "").split("\n").map((x) => x.trim()).find(Boolean) || "(이름 없음)").slice(0, 30); const st = blockMeta[l]?.status; L.push(`· ${e(l)}${st ? " [" + e(st) + "]" : ""}`); }); }
    const secs = [...ed.current.querySelectorAll("hr.hr-divider[data-name]")];
    if (secs.length) { L.push("", "___ 구획"); secs.forEach((h) => L.push(`· ${e(h.getAttribute("data-name"))}${h.getAttribute("data-hrstyle") === "wave" ? " (작업중)" : ""}`)); }
    const cnt = (sel, attr) => { const c = {}; ed.current.querySelectorAll(sel).forEach((n) => { const l = n.getAttribute(attr) || ""; if (l) c[l] = (c[l] || 0) + 1; }); return Object.entries(c).sort((a, b) => b[1] - a[1]); };
    const tg = cnt('[data-anchor="tag"]', "data-label");
    if (tg.length) L.push("", "# 태그", tg.map(([l, c]) => `${e(l)} ${c}`).join(" · "));
    const pp = cnt('[data-anchor="person"]', "data-label");
    if (pp.length) L.push("", "@ 사람", pp.map(([l, c]) => `${e(l)} ${c}`).join(" · "));
    const hls = [...ed.current.querySelectorAll("[data-hl]")];
    if (hls.length) {
      L.push("", "🖍 형광");
      hls.forEach((n) => { const m = hlMeta[n.getAttribute("data-id")] || {}; const t = (n.textContent || "").replace(/\s+/g, " ").trim(); if (!t) return; L.push(`「${e(t)}」${(m.note || "").trim() ? " — " + e(m.note.trim()).replace(/\n/g, " / ") : ""}${(m.tags || []).length ? " " + m.tags.map((x) => "#" + e(x)).join(" ") : ""} (${e(hlNames[n.getAttribute("data-hl")] || HL_NAME[n.getAttribute("data-hl")] || "")})`); });
    }
    return L.join("<br>");
  };
  const lockMapBlocks = () => { ed.current?.querySelectorAll('[data-anchor="block"]').forEach((b) => { if (/^🗺 불판 지도/.test(b.getAttribute("data-label") || "")) { b.setAttribute("contenteditable", "false"); b.setAttribute("data-locked", "1"); } }); };
  // 불판 갈기: 옛 불판을 앱 안(읽기 전용)에 보관하고, 지도·범례·안 끝난 할 일만 새 불판으로
  // 치우기 미리보기: 새 불판으로 따라올 후보
  const rollPlan = () => {
    const root = ed.current; if (!root) return null; hoistLines();
    const secs = []; let cur = null;
    [...root.childNodes].forEach((c) => { if (c.nodeType === 1 && (c.classList.contains("hr-divider") || c.classList.contains("daybreak"))) { cur = c.classList.contains("hr-divider") ? { hr: c, nodes: [c] } : null; if (cur) secs.push(cur); } else if (cur) cur.nodes.push(c); });
    const pinned = secs.filter((x) => (x.hr.getAttribute("data-name") || "").startsWith("📌"));
    const wave = secs.filter((x) => x.hr.getAttribute("data-hrstyle") === "wave" && !pinned.includes(x));
    const open = [...root.querySelectorAll('[data-anchor="check"]')].filter((c) => c.getAttribute("data-done") !== "1" && !c.getAttribute("data-moved"));
    const kinds = { "": 0, o: 0, buy: 0 }; open.forEach((c) => { kinds[c.getAttribute("data-ck") || ""]++; });
    return { secs, pinned, wave, open, kinds };
  };
  const doRollover = async (opt = {}) => {
    if (!ed.current) return false;
    const o = { pinned: true, wave: true, checks: { "": true, o: true, buy: true }, recent: 0, ...opt };
    const r = panRange();
    const plan = rollPlan();
    const T = tabsRef.current; const tabObj = T.list.find((t) => t.id === T.active) || T.list[0];
    const id = "p" + dayKey() + "_" + uid();
    let md = ""; try { md = buildExport(); } catch {}
    const arc = { id, start: r.start, end: r.end, at: nowStamp(), tab: tabObj?.id || "t0", tabName: tabObj?.name || "", html: ed.current.innerHTML, md, hlMeta, blockMeta, people, tagMeta, moodMeta, bookmarkMeta, linkGraph };
    try { await window.storage.set("memo:archive:" + id, JSON.stringify(arc)); } catch { flash("보관에 실패해서 치우지 않았어요"); return false; }
    const entry = { id, start: r.start, end: r.end, at: arc.at, chars: (ed.current.innerText || "").length, tab: arc.tab, tabName: arc.tabName };
    const list = [entry, ...archives];
    uploadArchive(arc, entry);
    try { await window.storage.set(K.archives, JSON.stringify(list)); } catch { flash("목록 저장에 실패해서 불판을 갈지 않았어요"); return false; }
    setArchives(list);
    const parts = [];
    // 이전 지도들 + 범례 블럭은 그대로
    ed.current.querySelectorAll('[data-anchor="block"]').forEach((b) => { if (/^(🗺 불판 지도|📖)/.test(b.getAttribute("data-label") || "")) { const c = b.cloneNode(true); c.querySelectorAll(EXPORT_SKIP).forEach((x) => x.remove()); parts.push(c.outerHTML); } });
    // 새 지도
    const mapLabel = `🗺 불판 지도 ${r.start} ~ ${r.end}`;
    parts.push(markHTML("block", mapLabel, buildPanMapHTML(r)).replace('<span data-anchor="block"', '<span data-folded="1" data-locked="1" contenteditable="false" data-anchor="block"'));
    // 따라오는 것: 📌 고정 구획 → 〰 작업중 구획 → 안 끝난 체크 → 최근 며칠
    const carried = new Set();
    const pushSec = (sc) => { sc.nodes.forEach((n) => carried.add(n)); const h = document.createElement("div"); sc.nodes.forEach((n) => h.appendChild(n.cloneNode(true))); parts.push(h.innerHTML); if (!(sc.nodes[sc.nodes.length - 1]?.tagName === "BR")) parts.push("<br>"); };
    if (o.pinned) plan.pinned.forEach(pushSec);
    if (o.wave) plan.wave.forEach(pushSec);
    // 최근 N일: 그 날짜선부터 끝까지 (먼저 정해 두고, 그 안의 체크는 따로 안 뽑음)
    let recentStart = null;
    if (o.recent > 0) { const d = new Date(); d.setDate(d.getDate() - o.recent + 1); const cut = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, "0")}${String(d.getDate()).padStart(2, "0")}`; recentStart = [...ed.current.children].find((c) => c.classList.contains("daybreak") && (c.getAttribute("data-date") || "").replace(/\D/g, "").slice(0, 8) >= cut) || null; }
    const inRecent = (n) => { if (!recentStart) return false; let t = n; while (t && t.parentNode !== ed.current) t = t.parentNode; return !!t && !!(recentStart.compareDocumentPosition(t) & Node.DOCUMENT_POSITION_FOLLOWING || t === recentStart); };
    const inCarried = (n) => { let t = n; while (t && t.parentNode !== ed.current) t = t.parentNode; return carried.has(t); };
    const open = plan.open.filter((c) => o.checks[c.getAttribute("data-ck") || ""] && !inCarried(c) && !inRecent(c));
    if (open.length) {
      parts.push("<br>⟲ 넘어온 할 일<br>");
      const seen = new Set();
      open.forEach((c) => {
        let a = c; while (a.previousSibling && !(a.previousSibling.nodeType === 1 && (a.previousSibling.tagName === "BR" || isElemB(a.previousSibling)))) a = a.previousSibling;
        if (seen.has(a)) return; seen.add(a);
        const holder = document.createElement("div"); let x = a;
        while (x && !(x.nodeType === 1 && (x.tagName === "BR" || isElemB(x)))) { holder.appendChild(x.cloneNode(true)); x = x.nextSibling; }
        parts.push(holder.innerHTML + "<br>");
      });
    }
    if (recentStart) { const h = document.createElement("div"); for (let x = recentStart; x; x = x.nextSibling) if (!carried.has(x)) h.appendChild(x.cloneNode(true)); parts.push("<br>" + h.innerHTML); }
    parts.push("<br>");
    takeSnapshotHist(true, "불판 갈기 직전"); bigCutOk.current = true;
    ed.current.innerHTML = parts.join(""); blockCache.current = null;
    // 남은 것에 대한 메타만 유지
    const liveIds = new Set([...ed.current.querySelectorAll("[data-hl][data-id]")].map((n) => n.getAttribute("data-id")));
    const nh = {}; Object.entries(hlMeta).forEach(([k, v]) => { if (liveIds.has(k)) nh[k] = v; }); setHlMeta(nh); saveHlMeta(nh);
    const liveB = new Set([...ed.current.querySelectorAll('[data-anchor="block"]')].map((n) => n.getAttribute("data-label")));
    const nb = {}; Object.entries(blockMeta).forEach(([k, v]) => { if (liveB.has(k)) nb[k] = v; }); blockMetaRef.current = nb; setBlockMeta(nb); saveBlockMeta(nb);
    setSnaps([]); saveSnaps([]);
    lastSnapshot.current = ed.current.innerHTML;
    onInput();
    try { localStorage.setItem("mmm:boardStart:" + (tabsRef.current?.active || "t0"), dayKey().replace(/^(\d{4})(\d{2})(\d{2})$/, "$1-$2-$3")); } catch {} setCurStart(dayKey().replace(/^(\d{4})(\d{2})(\d{2})$/, "$1-$2-$3"));
    flash("치웠어요 · 지난 판은 오른쪽 위 판 칸에서 언제든 볼 수 있어요");
    return true;
  };
  // 주사위: 바로 위 1~N 번호 줄이 있으면 뽑힌 선택지를 칩에 이어 보여줌
  const diceOption = (chip) => {
    const sides = chip.getAttribute("data-sides"); if (sides === "홀짝" || !ed.current) return "";
    const N = parseInt(sides, 10); const val = parseInt(diceRolls(chip).slice(-1)[0], 10);
    if (!N || !val || N > 30) return "";
    // 칩 앞의 글을 줄 단위로 (BR·DIV 어느 쪽이든) — 바로 위 줄들에서 1~N 번호 찾기
    const scope = chip.closest('[data-anchor="block"]') || ed.current;
    const r = document.createRange(); r.setStart(scope, 0); r.setEndBefore(chip);
    const h = document.createElement("div"); h.appendChild(r.cloneContents());
    const ls = extractText(h, null, null).split("\n"); ls.pop();
    const opts = {}; let seen = 0;
    for (let i = ls.length - 1; i >= 0 && seen < N + 3; i--) {
      const l = ls[i].trim(); if (!l) { if (Object.keys(opts).length) break; continue; }
      const m = l.match(/^(\d{1,2})[.)]?\s+(.+)$/); if (!m) break;
      if (!opts[m[1]]) opts[m[1]] = m[2]; seen++;
    }
    for (let i = 1; i <= N; i++) if (!opts[String(i)]) return "";
    return (opts[String(val)] || "").slice(0, 40);
  };
  // 상단 메뉴에서 넣기: 주사위 / 김칠 / 접기 상자
  const makeDiceChip = (sides) => {
    const sd = sides === "홀짝" ? "홀짝" : String(Math.max(2, parseInt(sides, 10) || 6));
    const span = document.createElement("span");
    span.setAttribute("data-anchor", "dice"); span.setAttribute("data-id", uid()); span.setAttribute("data-label", sd === "홀짝" ? "홀짝" : "d" + sd);
    span.setAttribute("data-sides", sd); span.setAttribute("data-rolls", rollDie(sd === "홀짝" ? "홀짝" : parseInt(sd, 10)));
    span.setAttribute("contenteditable", "false"); span.className = "chip chip-dice rolling";
    span.innerHTML = `<span class="chip-txt">🎲</span>`;
    return span;
  };
  const insertDice = (sides) => {
    ed.current?.focus(); restoreSel();
    const span = makeDiceChip(sides);
    insertNodeAtCaret(span, true);
    renderDice(span, true);
    setTimeout(() => onInput(), 650);
  };
  const insertDiceN = (sides, n) => {
    ed.current?.focus(); restoreSel();
    const chips = [];
    for (let k = 0; k < n; k++) { const span = makeDiceChip(sides); chips.push(span); insertNodeAtCaret(span, true); }
    chips.forEach((c) => renderDice(c, true));
    setTimeout(() => onInput(), 650);
  };
  const makeCapsule = (date, txt) => { const span = document.createElement("span"); span.className = "kimchil"; span.setAttribute("data-open", "0"); span.setAttribute("contenteditable", "false"); span.setAttribute("data-until", date); span.textContent = txt; return span; };
  const actCapsule = () => {
    ed.current?.focus(); const r = restoreSel();
    let txt = r && !r.collapsed ? r.toString() : "";
    if (!txt) { txt = window.prompt("나중에 열릴 말 (시간 쪽지)", "") || ""; if (!txt.trim()) return; }
    const d0 = new Date(); d0.setMonth(d0.getMonth() + 1);
    const def = `${d0.getFullYear()}-${String(d0.getMonth() + 1).padStart(2, "0")}-${String(d0.getDate()).padStart(2, "0")}`;
    const v = window.prompt("언제 열릴까요? (YYYY-MM-DD)", def); if (v == null) return;
    const date = v.trim().replace(/[./]/g, "-"); if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) { flash("날짜 형식: 2027-01-01"); return; }
    const span = makeCapsule(date, txt.replace(/\n/g, " "));
    if (r && !r.collapsed) { r.deleteContents(); r.insertNode(span); caretOutAfter(span); } else insertNodeAtCaret(span, true);
    onInput(); flash(`⏳ ${date}에 열려요`);
  };
  const actKimchil = () => {
    ed.current?.focus(); const r = restoreSel();
    let txt = r && !r.collapsed ? r.toString() : "";
    if (!txt) { txt = window.prompt("가릴 말 (눌러야 보여요)", "") || ""; if (!txt.trim()) return; }
    const span = document.createElement("span"); span.className = "kimchil"; span.setAttribute("data-open", "0"); span.setAttribute("contenteditable", "false"); span.textContent = txt.replace(/\n/g, " ");
    if (r && !r.collapsed) { r.deleteContents(); r.insertNode(span); caretOutAfter(span); } else insertNodeAtCaret(span, true);
    onInput(); flash("김칠 · 누르면 보여요");
  };
  const actFoldBox = () => {
    if (viewModeRef.current !== "flow") { flash("📎 접기는 흐름 보기에서 써요 (카드·목록에선 안전하게 막아뒀어요)"); return; }
    const live = window.getSelection(); if (live?.rangeCount && !live.isCollapsed && !ed.current?.contains(live.anchorNode)) { flash("본문 안에서 고른 글만 접을 수 있어요"); return; }
    ed.current?.focus(); const r = restoreSel();
    const before = (ed.current?.textContent || "").length; const beforeHtml = ed.current?.innerHTML || "";
    if (r && !r.collapsed) takeSnapshotHist(true, "접기 직전");
    const verify = () => { const after = (ed.current?.textContent || "").length; if (before - after > 2) { ed.current.innerHTML = beforeHtml; onInput(); flash("접다가 글이 빠지는 게 보여서 되돌렸어요 (🕑 스냅샷에도 있어요)"); return false; } return true; };
    const box = document.createElement("div"); box.className = "scrap"; box.setAttribute("data-date", nowStamp());
    if (r && !r.collapsed) {
      box.appendChild(r.extractContents());
      // 접기 안에 접기는 저장했다 다시 열면 깨져서, 안쪽 접기는 "📎 제목" 줄 + 내용으로 풀어 넣음 (글은 그대로)
      box.querySelectorAll(".scrap").forEach((inner) => { const f = document.createDocumentFragment(); const pv = inner.previousSibling; if (pv && !(pv.nodeType === 1 && pv.tagName === "BR")) f.appendChild(document.createElement("br")); const t = document.createElement("b"); const tt = inner.getAttribute("data-title") || "접은 글"; t.textContent = (tt.startsWith("📎") ? "" : "📎 ") + tt + (inner.getAttribute("data-date") ? " · " + inner.getAttribute("data-date") : ""); f.appendChild(t); f.appendChild(document.createElement("br")); inner.querySelectorAll(".scrap-note").forEach((n) => { n.replaceWith(document.createTextNode("💬 " + n.textContent)); }); while (inner.firstChild) f.appendChild(inner.firstChild); f.appendChild(document.createElement("br")); inner.replaceWith(f); });
      while (box.lastChild && box.lastChild.nodeName === "BR") box.lastChild.remove();
      const first = (extractText(box, null, null) || "").split("\n").map((x) => x.trim()).find(Boolean) || "접은 글";
      box.setAttribute("data-title", window.prompt("접는 상자 제목", first.slice(0, 30)) || first.slice(0, 30));
      box.setAttribute("data-folded", "1");
      r.insertNode(box);
      const br = document.createElement("br"); box.after(br);
      if (!box.isConnected || !verify()) return;
      onInput(); flash("접었어요 · 제목 줄을 누르면 펼쳐져요"); return;
    }
    const title = window.prompt("접는 상자 제목", "접은 글"); if (title === null) return;
    box.setAttribute("data-title", title || "접은 글");
    box.appendChild(document.createElement("br"));
    insertNodeAtCaret(box, false);
    const after = document.createElement("br"); box.after(after);
    const nr = document.createRange(); nr.setStart(box, 0); nr.collapse(true); const sl = window.getSelection(); sl.removeAllRanges(); sl.addRange(nr); savedSel.current = nr.cloneRange();
    onInput(); flash("접는 상자 · 안에 쓰세요");
  };
  const renderDice = (chip, animate, recompute = animate) => {
    if (recompute) { const opt = diceOption(chip); if (opt) chip.setAttribute("data-opt", opt); else chip.removeAttribute("data-opt"); }
    const txt = chip.querySelector(".chip-txt") || chip;
    if (animate) {
      const sides = chip.getAttribute("data-sides"); let k = 0;
      const iv = setInterval(() => { txt.textContent = "🎲 " + (sides === "홀짝" ? (k % 2 ? "홀" : "짝") : "d" + sides + " → " + (cryptoInt(parseInt(sides, 10)) + 1)); if (++k > 9) { clearInterval(iv); txt.textContent = "🎲 " + diceText(chip); chip.classList.remove("rolling"); } }, 55);
    } else txt.textContent = "🎲 " + diceText(chip);
  };
  const refreshDice = () => { ed.current?.querySelectorAll('[data-anchor="dice"]').forEach((c) => { if (!c.classList.contains("rolling")) renderDice(c, false); }); };
  const rerollDice = (chip) => {
    if (!window.confirm("다시 굴릴까요? 이전 값은 흔적으로 남아요.")) return;
    const sides = chip.getAttribute("data-sides");
    chip.setAttribute("data-rolls", [...diceRolls(chip), rollDie(sides === "홀짝" ? "홀짝" : parseInt(sides, 10))].join(","));
    chip.classList.add("rolling"); renderDice(chip, true); setTimeout(() => onInput(), 650);
  };
  // 스크랩: 긴 붙여넣기를 접히는 인용 상자로
  const [foldTag, setFoldTag0] = useState(() => { try { return localStorage.getItem("mmm:foldTag") || ""; } catch { return ""; } });
  const setFoldTag = (t) => { setFoldTag0(t); try { localStorage.setItem("mmm:foldTag", t); } catch {} };
  const lastFoldRef = useRef(null);
  const wrapPastedAsScrap = (tag) => {
    const zone = pasteMark.current; setScrapAsk(false); pasteMark.current = null;
    if (!zone || !zone.isConnected || !ed.current) return;
    const box = document.createElement("div"); box.className = "scrap";
    while (zone.firstChild) box.appendChild(zone.firstChild);
    while (box.lastChild && box.lastChild.nodeName === "BR") box.lastChild.remove();
    const lines = (extractText(box, null, null) || "").split("\n").map((x) => x.trim()).filter(Boolean);
    const url = (box.textContent || "").match(/https?:\/\/[^\s]+/);
    box.setAttribute("data-title", (url ? url[0].replace(/^https?:\/\/(www\.)?/, "").split(/[/?#]/)[0] + " · " : "") + (lines[0] || "스크랩").replace(/https?:\/\/\S+/g, "").trim().slice(0, 30));
    box.setAttribute("data-date", nowStamp()); box.setAttribute("data-folded", "1");
    zone.replaceWith(box);
    const prev = box.previousSibling;
    if (prev && !(prev.nodeType === 1 && (prev.tagName === "BR" || prev.tagName === "DIV"))) box.before(document.createElement("br"));
    const br = document.createElement("br"); box.after(br);
    const nr = document.createRange(); nr.setStartAfter(br); nr.collapse(true); const sl = window.getSelection(); sl.removeAllRanges(); sl.addRange(nr); savedSel.current = nr.cloneRange();
    if (typeof tag === "string" && tag) setScrapTags(box, "#" + tag);
    lastFoldRef.current = box.getAttribute("data-sid") || (box.setAttribute("data-sid", uid()), box.getAttribute("data-sid"));
    onInput(); flash(typeof tag === "string" && tag ? `#${tag} 달고 접었어요` : "스크랩으로 접었어요 · 제목 줄을 누르면 펼쳐져요");
    openIntake(box);
  };
  const buildTweetScrap = (tw) => {
    const box = document.createElement("div"); box.className = "scrap";
    const lines = [...(tw.linkOnly ? [""] : tw.text.split("\n")), ...(tw.media.length ? ["", ...tw.media.map((u) => "🖼 " + u)] : [])];
    lines.forEach((ln, i) => { if (i) box.appendChild(document.createElement("br")); if (ln) box.appendChild(document.createTextNode(ln)); });
    if (lines.length) box.appendChild(document.createElement("br"));
    const who = tw.handle ? (tw.icon === "𝕏" || tw.icon === "🧵" ? "@" : "") + tw.handle : (tw.site || "");
    box.appendChild(document.createTextNode("출처: "));
    const lk = buildChip("link", who || defaultLinkLabel(tw.url), { "data-url": tw.url }); renderLinkChip(lk); box.appendChild(lk);
    const tail = `${tw.name ? " (" + tw.name + ")" : ""}${tw.date ? " · 작성 " + tw.date : ""}${tw.threadN ? ` · 타래 ${tw.threadN}개` : ""}`; if (tail) box.appendChild(document.createTextNode(tail));
    const first = (tw.text.split("\n").find((l) => l.trim()) || "").replace(/https?:\/\/\S+/g, "").trim();
    const ttl = (tw.title || first || (tw.linkOnly ? tw.site || "" : "")); box.setAttribute("data-title", `${tw.icon || "𝕏"} ${tw.handle || tw.site || ""}${ttl ? " · " + ttl.slice(0, 26) + (ttl.length > 26 ? "…" : "") : ""}`.replace(/\s+/g, " ").trim()); box.setAttribute("data-date", nowStamp());
    return box;
  };
  // 들어온 스크랩에 제목·태그 한 번만 권하기 (무시해도 됨)
  const [intake, setIntake] = useState(null);
  const openIntake = (box) => { try { if (window.matchMedia?.("(pointer: coarse)").matches) document.activeElement?.blur?.(); } catch {} openIntake0(box); };
  const openIntake0 = (box) => { if (!box.getAttribute("data-sid")) box.setAttribute("data-sid", uid()); const peek = (box.textContent || "").replace(/[\u200b\u2060-\u2064]/g, "").replace(/\s+/g, " ").trim().slice(0, 40); const cur = [...[...box.querySelectorAll(':scope > .scrap-tags [data-anchor="tag"]')].map((c) => c.getAttribute("data-label")), ...[...box.querySelectorAll(':scope > .scrap-tags [data-anchor="person"]')].map((c) => "@" + c.getAttribute("data-label"))]; setIntake({ sid: box.getAttribute("data-sid"), title: box.getAttribute("data-title") || "", peek, cur }); };
  const makeTagChip = (name, lv) => { const span = document.createElement("span"); span.setAttribute("data-anchor", "tag"); span.setAttribute("data-id", uid()); span.setAttribute("data-label", name); if (lv > 1) span.setAttribute("data-lv", String(lv)); span.className = "amark amark-tag"; const [bg, fg] = colorOf(name); span.style.setProperty("--lblbg", bg); span.style.setProperty("--lblfg", fg); span.textContent = name; return span; };
  const applyIntake = (title, tags) => {
    const sc = ed.current?.querySelector(`.scrap[data-sid="${intake?.sid}"]`); setIntake(null); if (!sc) return;
    if (title.trim()) sc.setAttribute("data-title", title.trim());
    if (tags.length || sc.querySelector(":scope > .scrap-tags")) { const kindOf = (n) => { const p = (people || []).find((x) => x.name === n); const chip = [...sc.querySelectorAll(':scope > .scrap-tags [data-anchor="person"]')].find((c) => c.getAttribute("data-label") === n); const k = chip?.getAttribute("data-kind") || p?.kind || "real"; return k === "real" ? "@" : "@@"; }; setScrapTags(sc, tags.map((t) => (t[0] === "@" ? kindOf(t.slice(1)) + t.slice(1) : "#" + t)).join(" ")); }
    if (tags.length && lastFoldRef.current === intake?.sid) { const ft = tags.find((t) => t[0] !== "@"); if (ft) setFoldTag(ft); }
    onInput(); scan(); flash(tags.length ? "제목·태그 달았어요" : "제목 바꿨어요");
  };
  // 폰 공유 → MMM: 주소에 실려 온 글을 오늘 맨 아래 스크랩으로 (동기화 한 번 맞춘 뒤)
  const pendingShare = useRef(null); const afterSync = useRef(null);
  const takeShare = async () => {
    const sh = pendingShare.current; if (!sh || !ed.current) return; pendingShare.current = null;
    { const only = [sh.title, sh.text, sh.url].filter(Boolean).join(" ").match(/https?:\/\/\S+/g) || []; const words = [sh.title, sh.text, sh.url].filter(Boolean).join(" ").replace(/https?:\/\/\S+/g, "").trim();
      const u = only.find((x) => snsSiteOf(x));
      if (u && snsOn(snsSiteOf(u).k) && words.length < 40) { let tw = await fetchSocial(u); if (tw) { if (tw.thread) tw = joinThread(tw, tw.thread); maybeDaybreak(); const box = buildTweetScrap(tw); const lc = ed.current.lastChild; if (lc && !(lc.nodeType === 1 && lc.tagName === "BR")) ed.current.appendChild(document.createElement("br")); ed.current.appendChild(box); ed.current.appendChild(document.createElement("br")); onInput(); setTimeout(() => box.scrollIntoView({ block: "center" }), 60); flash("📥 공유받은 엑스 글을 스크랩으로"); openIntake(box); return; } } }
    const raw = plainRules(cleanShareText([sh.title, sh.text, sh.url].filter(Boolean).filter((v, i, a) => a.indexOf(v) === i && !(i > 0 && a.slice(0, i).some((p) => p.includes(v)))).join("\n")));
    if (!raw.trim()) return;
    maybeDaybreak();
    const box = document.createElement("div"); box.className = "scrap";
    raw.split("\n").forEach((ln, i) => { if (i) box.appendChild(document.createElement("br")); if (ln) box.appendChild(document.createTextNode(ln)); });
    const lines = raw.split("\n").map((x) => x.trim()).filter(Boolean); const url = raw.match(/https?:\/\/[^\s]+/);
    box.setAttribute("data-title", (url ? url[0].replace(/^https?:\/\/(www\.)?/, "").split(/[/?#]/)[0] + " · " : "") + ((lines.find((l) => !/^https?:/.test(l)) || "공유").replace(/https?:\/\/\S+/g, "").trim().slice(0, 30)));
    box.setAttribute("data-date", nowStamp());
    const lc = ed.current.lastChild; if (lc && !(lc.nodeType === 1 && lc.tagName === "BR")) ed.current.appendChild(document.createElement("br"));
    ed.current.appendChild(box); ed.current.appendChild(document.createElement("br"));
    onInput(); setTimeout(() => { box.scrollIntoView({ block: "center" }); }, 60); flash("📥 공유로 받았어요");
    openIntake(box);
  };
  useEffect(() => {
    if (!ready) return;
    try { const q = new URLSearchParams(location.search); const sh = { title: q.get("title") || "", text: q.get("text") || "", url: q.get("url") || "" }; if (sh.title || sh.text || sh.url) { pendingShare.current = sh; history.replaceState(null, "", location.pathname); } } catch {}
    if (!pendingShare.current) return;
    afterSync.current = () => { afterSync.current = null; takeShare(); };
    const on = syncCfg.current?.on && syncCfg.current?.sess;
    const t = setTimeout(() => afterSync.current?.(), on ? 9000 : 500);
    return () => clearTimeout(t);
  }, [ready]); // eslint-disable-line
  const dropPasteMark = () => { const z = pasteMark.current; if (z && z.isConnected) { while (z.firstChild) z.parentNode.insertBefore(z.firstChild, z); z.remove(); } pasteMark.current = null; setScrapAsk(false); };
  // 날짜선 스탬프
  // 백틱 울타리 → 블럭:  ```제목  … 내용 …  ```  (닫는 ``` 에서 Enter)
  const tryFenceBlock = () => {
    const sel = window.getSelection(); if (!sel.rangeCount || !ed.current) return false;
    const r0 = sel.getRangeAt(0); if (!r0.collapsed) return false;
    let node = r0.startContainer, off = r0.startOffset;
    if (node.nodeType === 1) { const c = node.childNodes[off - 1]; if (c && c.nodeType === 3) { node = c; off = c.nodeValue.length; } else return false; }
    if (node.nodeType !== 3) return false;
    if (node.nodeValue.slice(0, off).trim() !== "```" || node.nodeValue.slice(off).trim()) return false;
    const atLineStart = (t) => { const p = t.previousSibling; return !p || (p.nodeType === 1 && (p.tagName === "BR" || isElemB(p))); };
    if (!atLineStart(node)) return false;
    // 거꾸로 올라가며 여는 ```제목 줄 찾기
    const tw = document.createTreeWalker(ed.current, NodeFilter.SHOW_TEXT); tw.currentNode = node;
    let open = null, n, hops = 0;
    while ((n = tw.previousNode()) && hops++ < 800) { const m = (n.nodeValue || "").match(/^\s*```([^`\n]*)$/); if (m && atLineStart(n)) { open = { node: n, title: m[1].trim() }; break; } }
    if (!open) return false;
    const lineBox = (t) => { const p = t.parentElement; if (p && p !== ed.current && (p.tagName === "DIV" || p.tagName === "P") && !p.getAttribute("data-anchor") && (p.textContent || "").trim() === (t.nodeValue || "").trim()) return p; return t; };
    const oBox = lineBox(open.node), cBox = lineBox(node);
    const rng = document.createRange(); rng.setStartAfter(oBox.nodeType === 3 && oBox.nextSibling && oBox.nextSibling.nodeName === "BR" ? oBox.nextSibling : oBox); rng.setEndBefore(cBox);
    const probe = rng.cloneContents();
    if (probe.querySelector && probe.querySelector("hr.hr-divider, .daybreak")) return false; // 선을 넘는 울타리는 블럭으로 안 만듦
    if (!(rng.toString() || "").trim()) return false;
    const frag = rng.extractContents();
    // 끝의 빈 줄바꿈은 블럭 밖으로
    while (frag.lastChild && frag.lastChild.nodeName === "BR") frag.lastChild.remove();
    const label = open.title || `Block_${dayKey()}_${pad(index.filter((a) => a.type === "block").length + 1)}`;
    const span = document.createElement("span");
    span.setAttribute("data-anchor", "block"); span.setAttribute("data-id", uid()); span.setAttribute("data-label", label); span.setAttribute("data-created", nowStamp());
    span.className = "amark amark-block"; span.appendChild(frag);
    const oNext = oBox.nextSibling;
    oBox.parentNode.insertBefore(span, oBox);
    if (oBox.nodeType === 3 && oNext && oNext.nodeName === "BR") oNext.remove();
    oBox.remove();
    const after = document.createElement("br");
    if (cBox.nodeType === 3) { cBox.nodeValue = ""; cBox.parentNode.insertBefore(after, cBox); cBox.remove(); } else { cBox.replaceWith(after); }
    span.after(after);
    const nr = document.createRange(); nr.setStartAfter(after); nr.collapse(true); sel.removeAllRanges(); sel.addRange(nr); savedSel.current = nr.cloneRange();
    onInput(); flash("블럭 · " + label);
    return true;
  };

  // 검색 결과로 이동: 접힌 구획·블럭을 펴고 그 줄을 선택해 보여줌
  const jumpToNode = (node) => {
    if (!node || !node.isConnected || !ed.current) { flash("그 자리를 못 찾았어요"); return; }
    const el = node.nodeType === 1 ? node : node.parentElement;
    const sw = el && el.closest(".sec-wrap"); if (sw && sw.previousSibling) toggleSection(sw.previousSibling);
    let fb = el && el.closest('[data-anchor="block"][data-folded="1"]');
    while (fb) { fb.removeAttribute("data-folded"); const fh = fb.querySelector(":scope > .blk-fold"); if (fh) fh.textContent = "▾"; fb = fb.parentElement && fb.parentElement.closest('[data-anchor="block"][data-folded="1"]'); }
    const r = document.createRange(); if (node.nodeType === 3) r.selectNodeContents(node); else r.selectNode(node);
    const s = window.getSelection(); s.removeAllRanges(); s.addRange(r);
    const rc = r.getBoundingClientRect(); const er = ed.current.getBoundingClientRect();
    ed.current.scrollTop += rc.top - er.top - er.height / 3;
    if (el && el !== ed.current) { el.classList.add("flash-target"); setTimeout(() => el.classList.remove("flash-target"), 1400); }
  };
  // 보관함 서버 칸(mmm_arch): 기기에서 암호화해서 올림. 표가 없으면 조용히 로컬만
  const [arcRemote, setArcRemote] = useState(""); // "" | "ok" | "no-table" | "off"
  const uploadArchive = async (arc, entry) => {
    const c = syncCfg.current; if (!c?.sess || !c.pass || c.arcOff === "no-table") return;
    try { const token = await sbToken(); const data = await sealText(c.pass, JSON.stringify(arc)); const meta = await sealText(c.pass, JSON.stringify(entry));
      await sbFetch("/rest/v1/mmm_arch?on_conflict=user_id,id", { method: "POST", token, body: { id: arc.id, meta, data, updated_at: new Date().toISOString() }, headers: { Prefer: "resolution=merge-duplicates,return=minimal" } }); setArcRemote("ok");
    } catch (e) { const m = String(e?.message || e); if (/mmm_arch|42P01|PGRST205|404|does not exist|schema cache/i.test(m)) { c.arcOff = "no-table"; saveSyncCfg(); setArcRemote("no-table"); } }
  };
  const syncArchives = async (retry) => {
    const c = syncCfg.current; if (!c?.sess || !c.pass) { setArcRemote("off"); return; }
    if (retry) delete c.arcOff; if (c.arcOff === "no-table") { setArcRemote("no-table"); return; }
    try {
      const token = await sbToken(); const rows = (await sbFetch("/rest/v1/mmm_arch?select=id,meta", { token })) || [];
      const have = new Set(archives.map((a) => a.id)); const add = [];
      for (const row of rows) { if (have.has(row.id)) continue; try { add.push({ ...JSON.parse(await openText(c.pass, row.meta)), remote: true }); } catch {} }
      // 이 기기에만 있는 보관분은 올려 둠
      const remoteIds = new Set(rows.map((x) => x.id));
      for (const a of archives) if (!remoteIds.has(a.id)) { const arc = await loadArchive(a.id, true); if (arc) await uploadArchive(arc, a); }
      if (add.length) { const list = [...archives, ...add].sort((a, b) => String(b.at).localeCompare(String(a.at))); setArchives(list); try { await window.storage.set(K.archives, JSON.stringify(list)); } catch {} }
      setArcRemote("ok"); if (retry) saveSyncCfg();
    } catch (e) { const m = String(e?.message || e); if (/mmm_arch|42P01|PGRST205|404|does not exist|schema cache/i.test(m)) { c.arcOff = "no-table"; saveSyncCfg(); setArcRemote("no-table"); } }
  };
  const loadArchive = async (id, localOnly) => {
    try { const v = await window.storage.get("memo:archive:" + id); if (v?.value) return JSON.parse(v.value); } catch {}
    if (localOnly) return null;
    const c = syncCfg.current; if (!c?.sess || !c.pass) return null;
    try { const token = await sbToken(); const rows = await sbFetch(`/rest/v1/mmm_arch?select=data&id=eq.${encodeURIComponent(id)}`, { token }); if (!rows?.[0]) return null; const txt = await openText(c.pass, rows[0].data); try { await window.storage.set("memo:archive:" + id, txt); } catch {} return JSON.parse(txt); } catch { return null; }
  };
  const openArchive = async (id, focus) => {
    const arc = await loadArchive(id); if (!arc) { flash("보관분을 못 찾았어요 (다른 기기 것이면 ☁ 로그인 확인)"); return; }
    if ((arc.tab || "t0") === (tabsRef.current?.active || "t0")) { setArcMain({ ...arc, _focus: focus || "", _k: Date.now() }); setPanOpen(false); setShowPan(false); }
    else setArcView({ ...arc, _focus: focus || "" });
  };
  // 옛 불판의 구간을 지금 불판 끝으로 가져옴 (↻ 수정함 표시와 함께) — 옛 불판은 그대로
  const importFromArchive = (html, arc) => {
    if (!ed.current) return;
    const tmp = document.createElement("div"); tmp.innerHTML = html;
    tmp.querySelectorAll(EXPORT_SKIP).forEach((n) => n.remove());
    tmp.querySelectorAll(".sec-wrap").forEach((w) => { while (w.firstChild) w.parentNode.insertBefore(w.firstChild, w); w.remove(); });
    tmp.querySelectorAll(".tf-wrap").forEach((w) => { while (w.firstChild) w.parentNode.insertBefore(w.firstChild, w); w.remove(); });
    tmp.querySelectorAll("[data-folded]").forEach((n) => n.removeAttribute("data-folded"));
    const add = {};
    tmp.querySelectorAll("[data-hl]").forEach((n) => { const o = n.getAttribute("data-id"); const nid = "hl_" + uid(); n.setAttribute("data-id", nid); if (o && arc.hlMeta && arc.hlMeta[o]) add[nid] = { ...arc.hlMeta[o] }; });
    tmp.querySelectorAll("[data-anchor], hr.hr-divider").forEach((n) => n.setAttribute("data-id", uid()));
    const nb = { ...blockMeta }; let bchg = false;
    tmp.querySelectorAll('[data-anchor="block"]').forEach((b) => { const l = b.getAttribute("data-label"); if (l && !nb[l] && arc.blockMeta && arc.blockMeta[l]) { nb[l] = arc.blockMeta[l]; bchg = true; } });
    const txt = `${arc.start}~${arc.end} 불판에서 · 수정함 ${nowStamp()}`;
    const last = ed.current.lastChild;
    if (last && !(last.nodeType === 1 && last.tagName === "BR")) ed.current.appendChild(document.createElement("br"));
    const am = document.createElement("span"); am.className = "amend"; am.setAttribute("contenteditable", "false"); am.setAttribute("data-txt", txt); am.textContent = "↻ " + txt;
    ed.current.appendChild(am); ed.current.appendChild(document.createElement("br"));
    while (tmp.firstChild) ed.current.appendChild(tmp.firstChild);
    ed.current.appendChild(document.createElement("br"));
    if (Object.keys(add).length) { const n = { ...hlMeta, ...add }; setHlMeta(n); saveHlMeta(n); }
    if (bchg) { blockMetaRef.current = nb; setBlockMeta(nb); saveBlockMeta(nb); }
    setArcView(null); setShowPan(false);
    onInput();
    setTimeout(() => { am.scrollIntoView({ block: "center", behavior: "smooth" }); }, 50);
    flash("가져왔어요 · 아래에서 고치면 돼요");
  };
  const fullBackup = () => {
    const data = {
      app: "MESSY_MEMORY_MAP", v: 4, exportedAt: nowStamp(),
      html: ed.current ? ed.current.innerHTML : "",
      people, blockMeta, tagMeta, moodMeta, bookmarkMeta, hlMeta, linkGraph, templates,
      prefs: { palette, dark, split, splitLocked },
    };
    saveFile(`MMM_backup_${nowStamp().slice(0, 10)}.json`, JSON.stringify(data, null, 2)); flash("전체 백업 완료 (.json)");
  };
  const fullRestore = (jsonText) => {
    let data;
    try { data = JSON.parse(jsonText); } catch { flash("백업 파일을 읽을 수 없어요"); return; }
    if (!data || data.app !== "MESSY_MEMORY_MAP") { flash("MESSY MEMORY MAP 백업이 아니에요"); return; }
    if (ed.current && typeof data.html === "string") { takeSnapshotHist(true, "불러오기 직전"); bigCutOk.current = true; if (!adoptTabs(data)) ed.current.innerHTML = data.html; put(K.html, ed.current.innerHTML); blockCache.current = null; }
    restoreMeta({ blockMeta: data.blockMeta || {}, tagMeta: data.tagMeta || {}, moodMeta: data.moodMeta || {}, bookmarkMeta: data.bookmarkMeta || {}, people: data.people || [] });
    if (data.hlMeta) { setHlMeta(data.hlMeta); saveHlMeta(data.hlMeta); }
    if (data.linkGraph) { setLinkGraph(data.linkGraph); saveLinkGraph(data.linkGraph); }
    if (data.templates) { setTemplates(data.templates); saveTemplates(data.templates); }
    if (data.prefs) { const o = data.prefs; if (o.palette) setPalette_(o.palette); if (typeof o.dark === "boolean") setDark(o.dark); if (o.split) setSplit(o.split); if (typeof o.splitLocked === "boolean") setSplitLocked(o.splitLocked); savePrefs(o); }
    lastSnapshot.current = ed.current ? ed.current.innerHTML : "";
    setTimeout(() => { ensureFoldHandles(); scan(); }, 0);
    saveHTML();
    flash("전체 복원 완료 ✓");
  };

  // ── IMPORT ───────────────────────────────────────────
  const chipHTML = (type, label, extra = "") =>
    `<span data-anchor="${type}" data-id="${uid()}" data-label="${esc(label)}" contenteditable="false" class="chip chip-${type}" ${extra}>${type === "mood" ? esc(label) : `<span class="chip-txt">${TYPE[type].mark}\u2009${esc(label)}</span>`}</span>`;
  const markHTML = (type, label, inner, lv) => {
    let style = "";
    if (type === "tag" || type === "person") { const [bg, fg] = colorOf(label); style = ` style="--lblbg:${bg};--lblfg:${fg}"`; }
    // 아토믹 라벨(내용 = 라벨)인 태그·사람은 ce=false로 (경계 입력이 안으로 빨려드는 것 방지)
    const atomic = (type === "tag" || type === "person") && inner === esc(label);
    const ce = atomic ? ` contenteditable="false"` : "";
    return `<span data-anchor="${type}" data-id="${uid()}" data-label="${esc(label)}"${lv > 1 ? ` data-lv="${lv}"` : ""} class="amark amark-${type}"${style}${ce}>${inner}</span>`;
  };
  const unesc = (t) => t.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&amp;/g, "&");
  const parseToHTML = (text) => {
    // ① 앱 정보 주석 꺼내기
    let meta = null;
    text = text.replace(/<!-- MMM:meta ([\s\S]*?) -->\n?/, (_, j) => { try { meta = JSON.parse(j); } catch {} return ""; });
    // ② 사람이 읽는 부록(── 제목 ──) 잘라내기
    const idx = text.indexOf("\n── ");
    let body = idx === -1 ? text : text.slice(0, idx);
    // ③ 각주 정의 꺼내기: [^n]: 메모 · #태그  (다음 줄 4칸 들여쓰기는 이어지는 메모)
    const fn = {};
    const srcLines = body.split("\n"); const keep = [];
    for (let i = 0; i < srcLines.length; i++) {
      const m = srcLines[i].match(/^\[\^(\d+)\]:[ \t]?(.*)$/);
      if (!m) { keep.push(srcLines[i]); continue; }
      let t = m[2];
      while (i + 1 < srcLines.length && /^ {4}/.test(srcLines[i + 1])) { t += "\n" + srcLines[i + 1].slice(4); i++; }
      let tags = [];
      const tm = t.match(/(?:^|\s)·\s((?:#[^\s#]+\s*)+)$/);
      if (tm) { tags = (tm[1].match(/#([^\s#]+)/g) || []).map((x) => x.slice(1)); t = t.slice(0, tm.index); }
      fn[m[1]] = { note: t.trim(), tags };
    }
    body = keep.join("\n").replace(/\n+$/, "");
    // 스크랩: > [!quote]- 제목 · 날짜  다음 줄들의 "> " 는 내용 → 표시 문자로 감쌌다가 나중에 상자로
    {
      const ls = body.split("\n"); const outL = [];
      for (let i = 0; i < ls.length; i++) {
        const m = ls[i].match(/^> \[!quote\]([-+]?)\s?(.*)$/);
        if (!m) { outL.push(ls[i]); continue; }
        const inner = [];
        while (i + 1 < ls.length && /^>( |$)/.test(ls[i + 1]) && !/^> \[!quote\]/.test(ls[i + 1])) { inner.push(ls[i + 1].replace(/^> ?/, "")); i++; }
        let title = m[2] || "스크랩", date = "";
        const dm = title.match(/^(.*?)\s·\s(\d{4}-\d{2}-\d{2}(?: \d{2}:\d{2})?)$/); if (dm) { title = dm[1]; date = dm[2]; }
        const note = []; while (inner.length && /^💬 ?/.test(inner[inner.length - 1])) note.unshift(inner.pop().replace(/^💬 ?/, ""));
        while (inner.length && !inner[inner.length - 1].trim() && note.length) inner.pop();
        outL.push(`⁣SS${m[1] === "-" ? "1" : "0"}⁤${title}⁤${date}⁣` + inner.join("\n") + (note.length ? "⁣SN⁣" + note.join("\n") : "") + "⁣SE⁣");
      }
      body = outL.join("\n");
    }
    const hlOut = {};
    let h = esc(body);
    // 역슬래시로 보호된 기호를 자리표시 문자로 (서식으로 오인 방지)
    const PH = { "*": "", "_": "", "~": "", "\\": "", "=": "", "#": "", "@": "", "[": "", "]": "", "|": "", "`": "" };
    h = h.replace(/\\([\\*_~=#@\[\]|`])/g, (_, c) => PH[c]);
    // 옛 백업: 구분선(***, ===) 바로 뒤에 글이 붙어 있으면 줄을 나눔 (예전엔 선 뒤 줄바꿈을 안 썼음)
    h = h.replace(/(^|\n)(\*{3,}|={3,})(?=[^\s*=])(?![^\n]*\2)/g, "$1$2\n");
    // 표: | a | b | + | --- | --- |
    h = h.replace(/(^|\n)((?:[ \t]*\|[^\n]*\|[ \t]*(?:\n|$)){2,})/g, (all, pre, blk) => {
      const rows = blk.replace(/\n$/, "").split("\n").map((r) => r.trim());
      if (!/^\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?$/.test(rows[1] || "")) return all;
      const split = (r) => r.replace(/^\|/, "").replace(/\|$/, "").split("|").map((c) => (c === "" ? null : c.trim().replace(/&lt;br&gt;/g, "<br>")));
      const head = split(rows[0]); const nc = head.length;
      const body = [head, ...rows.slice(2).map(split)];
      // 칸 모델: null = 왼쪽 칸이 이어짐(||), "^^" = 위 칸이 이어짐
      const cells = body.map((r, ri) => { const out = []; for (let ci = 0; ci < nc; ci++) { const v = r[ci]; if (v === null && ci > 0 && out.length) { const prev = [...out].reverse().find((x) => !x.skip); if (prev) { prev.cs++; out.push({ skip: true }); continue; } } if (v === "^^" && ri > 0) { out.push({ up: true, ci }); continue; } out.push({ t: ri === 0 ? "th" : "td", v: v || "", cs: 1, rs: 1, ci }); } return out; });
      cells.forEach((r, ri) => r.forEach((x) => { if (!x.up) return; for (let k = ri - 1; k >= 0; k--) { const o = cells[k].find((y) => y.ci === x.ci && !y.skip && !y.up); if (o) { o.rs++; break; } if (!cells[k].find((y) => y.ci === x.ci && y.up)) break; } x.skip = true; }));
      const td = (x) => `<${x.t}${x.cs > 1 ? ` colspan="${x.cs}"` : ""}${x.rs > 1 ? ` rowspan="${x.rs}"` : ""}>${x.v || "<br>"}</${x.t}>`;
      return pre + `<table class="md-table"><tbody>${cells.map((r) => `<tr>${r.filter((x) => !x.skip).map(td).join("")}</tr>`).join("")}</tbody></table>` + (/\n$/.test(blk) ? "\u2060TBLNL\u2060" : "");
    });
    h = h.replace(/\u2060TBLNL\u2060(?=(?:\*{3,}|={3,}|_{3,}|-{3,}|- - -|~{3,})[ \t]*(?:[^\n]*)(?:\n|$))/g, "\n").replace(/\u2060TBLNL\u2060/g, "");
    // 제목: "# " ~ "### " (태그 #이름 은 띄어쓰기 없음이라 안 겹침)
    h = h.replace(/(^|\n)(#{1,6}) ([^\n]+)/g, (_, pre, hs, t) => `${pre}<b class="md-h" data-h="${hs.length}">${t}</b>`);
    // 선: ***, ___, - - -, ---, ===  (+ 이름 #태그 ◷시각)  — 다른 변환보다 먼저
    const escA = (t) => esc(t).replace(/"/g, "&quot;");
    h = h.replace(/(^|\n)(\*{3,}|_{3,}|(?:- ){2,}-|-{3,}|={3,})(?:[ \t]+([^\n]*))?(?:\n|$)/g, (all, pre, tok, rest) => {
      const st = divStyleOf(tok);
      const a = rest ? parseLineRest(unesc(rest)) : { name: "", tags: [], time: "" };
      return `${pre}<hr class="hr-divider" data-hrstyle="${st}" data-id="${uid()}"${a.name ? ` data-name="${escA(a.name)}"` : ""}${a.tags.length ? ` data-tags="${escA(a.tags.join(" "))}"` : ""}${a.time ? ` data-time="${escA(a.time)}"` : ""} contenteditable="false">`;
    });
    // 물결선 상태 기록 줄
    h = h.replace(/(^|\n)〰 ([^\n]*)/g, (_, pre, v) => `${pre}<span class="wave-log" contenteditable="false" data-log="${escA(unesc(v))}">〰 ${v}</span>`);
    // 옛 불판에서 가져와 고친 표시
    h = h.replace(/(^|\n)▷ (「[^\n]*)/g, (_, pre, v) => `${pre}<span class="move-stub" contenteditable="false" data-txt="${escA(unesc(v))}">▷ ${v}</span>`);
    h = h.replace(/(^|\n)⟵ ([^\n]*에서 옴[^\n]*)/g, (_, pre, v) => `${pre}<span class="move-from" contenteditable="false" data-txt="${escA(unesc(v))}">⟵ ${v}</span>`);
    h = h.replace(/(^|\n)↻ ([^\n]*)/g, (_, pre, v) => `${pre}<span class="amend" contenteditable="false" data-txt="${escA(unesc(v))}">↻ ${v}</span>`);
    // 내부 링크 [[이름]]
    h = h.replace(/\[\[([^\]\n]+)\]\]/g, (_, l) => { const lb = unesc(l); return `<span data-anchor="wikilink" data-id="${uid()}" data-label="${escA(lb)}" contenteditable="false" class="chip chip-wiki"><span class="chip-txt">↪ ${esc(lb)}</span></span>`; });
    // 김칠(눌러야 보이는 가림) ||글||
    h = h.replace(/(?:⏳(\d{4}-\d{2}-\d{2}))?\|\|([^|\n]+?)\|\|/g, (_, u, t) => `<span class="kimchil" data-open="0" contenteditable="false"${u ? ` data-until="${u}"` : ""}>${t}</span>`);
    // 주사위 `주사위 N` → 값 (→ 재굴림 흔적), 값이 없으면 지금 굴림
    h = h.replace(/`주사위 (\d+|홀짝)`((?: → [^\s`<]+)*)/g, (_, sd, rs) => {
      let rolls = (rs || "").split(" → ").map((x) => x.trim()).filter(Boolean);
      const sides = sd === "홀짝" ? "홀짝" : String(Math.max(2, parseInt(sd, 10)));
      if (!rolls.length) rolls = [rollDie(sides === "홀짝" ? "홀짝" : parseInt(sides, 10))];
      return `<span data-anchor="dice" data-id="${uid()}" data-label="${sides === "홀짝" ? "홀짝" : "d" + sides}" data-sides="${sides}" data-rolls="${escA(rolls.join(","))}" contenteditable="false" class="chip chip-dice"><span class="chip-txt">🎲</span></span>`;
    });
    // ④ 형광 ==글==, ==글=={h3}, 각주 [^n]
    h = h.replace(/==([\s\S]+?)==(?:\{(h\d)\})?(?:\[\^(\d+)\])?/g, (all, inner, slot, k) => {
      if (/⟦🔗|\]\(/.test(inner)) return all;
      const sl = slot && HL.includes(slot) ? slot : "h1";
      const id = "hl_" + uid();
      if (k && fn[k]) hlOut[id] = { note: fn[k].note, tags: fn[k].tags };
      return `<span data-hl="${sl}" data-id="${id}">${inner}</span>`;
    });
    const moodHold = []; h = h.replace(/⟦☺(.+?)⟧/g, (all) => { moodHold.push(all); return "\uE030" + (moodHold.length - 1) + "\uE031"; });
    // ⑤ 태그·사람 (짧은 문법): #[이름] #이름 @@[이름] @[이름] @@이름 @이름
    const B = "(^|[\\s(\\u00A0⟧>\\u2063])"; // > : 바로 앞이 이미 변환된 선·형광 등
    const NAME = "([^\\s#@=*~⟦⟧\\[\\]()<>&.,!?;:'\"“”‘’\\uE010-\\uE01A\\u2060-\\u2064]+)";
    const tagMk = (pre, raw, lv) => { const l = unesc(raw); return pre + markHTML("tag", l, esc(l), lv); };
    const perMk = (pre, k, raw) => { const l = unesc(raw); const [bg, fg] = colorOf(l); return `${pre}<span data-anchor="person" data-id="${uid()}" data-label="${esc(l)}" data-kind="${k === "@" ? "real" : "fic"}" class="amark amark-person" style="--lblbg:${bg};--lblfg:${fg}" contenteditable="false">${esc(l)}</span>`; };
    // 붙어 있는 태그(#[가]#[나])는 한 번에 안 잡히므로 바뀌는 게 없을 때까지 반복
    for (let pass = 0, prevH = null; pass < 8 && prevH !== h; pass++) {
      prevH = h;
      h = h.replace(new RegExp(B + "(#{1,3})\\[([^\\]\\n]+)\\]", "g"), (_, pre, hs, l) => tagMk(pre, l, hs.length));
      h = h.replace(new RegExp(B + "(#{1,3})" + NAME, "g"), (all, pre, hs, l) => /^\d+$/.test(l) ? all : tagMk(pre, l, hs.length));
      h = h.replace(new RegExp(B + "(@@?)\\[([^\\]\\n]+)\\]", "g"), (_, pre, k, l) => perMk(pre, k, l));
      h = h.replace(new RegExp(B + "(@@?)" + NAME, "g"), (_, pre, k, l) => perMk(pre, k, l));
    }
    h = h.replace(/\uE030(\d+)\uE031/g, (_, i) => moodHold[+i] || "");
    // 마크다운: 그림 → 링크, 불릿·인용 표시, 인라인 코드
    h = h.replace(/!\[([^\]\n]*)\]\(((?:https?:\/\/|www\.)[^)\s]+)\)/g, (_, a, u) => `[🖼 ${a || "그림"}](${u})`);
    { const mdMarks = (c) => {
      c = c.replace(/(^|\n|<hr[^>]*>|<\/table>)([ \t]*)[-*+] (?!\[[ x]\])(?=\S)/g, (_, pre, ind) => `${pre}<span class="md-mk md-ul" data-ind="${Math.min(4, Math.floor(ind.replace(/\t/g, "  ").length / 2))}" contenteditable="false">•</span> `);
      c = c.replace(/(^|\n|<hr[^>]*>|<\/table>)((?: {2}|\t)+)(?=\S)/g, (_, pre, ind) => `${pre}<span class="md-ind" data-ind="${Math.min(6, ind.replace(/\t/g, "  ").length / 2 | 0)}" contenteditable="false"></span>`);
      c = c.replace(/(^|\n|<hr[^>]*>|<\/table>)&gt; (?!\[!)/g, (_, pre) => `${pre}<span class="md-mk md-q" contenteditable="false">▍</span> `);
      c = c.replace(/(^|[^`])`([^`\n]+)`(?!`)/g, (_, pre, c) => `${pre}<code class="md-code">${c}</code>`);
      return c; };
      const L = h.split("\n"); let inF = false; const outL = []; let buf = [];
      const flush = () => { if (buf.length) { outL.push(mdMarks(buf.join("\n"))); buf = []; } };
      L.forEach((ln) => { const isF = /^(?:\\?`){3}/.test(ln); if (isF) { if (!inF) { flush(); inF = true; outL.push(ln); } else { inF = false; outL.push(ln); } return; } if (inF) outL.push(ln); else buf.push(ln); });
      flush(); h = outL.join("\n"); }
    // ⑥ 링크 [라벨](주소)
    h = h.replace(/\[([^\]\n]*)\]\(((?:https?:\/\/|www\.)[^)\s]+)\)/g, (_, l, u) => { const url = unesc(u).replace(/%3D%3D/g, "==").replace(/%29/g, ")"); const label = unesc(l).trim() || hostOf(url); return `<span data-anchor="link" data-id="${uid()}" data-url="${esc(url)}" data-label="${esc(label)}" contenteditable="false" class="chip chip-link"><img class="lk-fav" src="${esc(faviconUrl(url))}" alt="" onerror="this.style.display='none'"><span class="chip-txt">${esc(label)}</span><span class="lk-ext">↗</span></span>`; });
    // ⑦ 체크박스 [ ]{만든시각} / [x]{만든시각>체크시각}
    h = h.replace(/\[( |x|&gt;|-)\]\{([^}]*?)(?:&gt;([^}]*))?\}/g, (_, g, created00, checked0) => { const done = g === "x"; const drop = g === "-"; const mv = g === "&gt;" || drop; const wm = drop ? (checked0 || "").match(/^(.*?)\s*✕(.*)$/) : done ? (checked0 || "").match(/^(.*?)\s*✎(.*)$/) : null; const checked = wm ? wm[1] : checked0; const why = wm && drop ? wm[2].trim() : ""; const dnote0 = wm && done ? wm[2].trim() : ""; const km = (created00 || "").match(/^([◇○])\s*/); const kd = km ? (km[1] === "◇" ? "buy" : "o") : ""; const created0a = km ? created00.slice(km[0].length) : created00; const om = !done && !drop ? (created0a || "").match(/^(.*?)\s*✎(.*)$/) : null; const created0 = om ? om[1] : created0a; const dnote = om ? om[2].trim() : dnote0; const dm = (created0 || "").match(/^(.*?)\s*⏰(\d{4}-\d{2}-\d{2})\s*$/); const created = dm ? dm[1] : created0; const due = dm ? dm[2] : ""; return `<span data-anchor="check" data-id="${uid()}" data-label="${done ? "done" : "todo"}"${kd ? ` data-ck="${kd}"` : ""} data-created="${esc(unesc(created || ""))}"${due ? ` data-due="${due}"` : ""} data-done="${done ? "1" : "0"}" data-checked="${done ? esc(unesc(checked || "")) : ""}"${mv ? ` data-moved="${esc(unesc(checked || "x"))}" title="${drop ? "폐기" : "다음 날로 넘김"}"` : ""}${drop ? ` data-dropped="1"${why ? ` data-why="${esc(unesc(why))}"` : ""}` : ""}${dnote ? ` data-dnote="${esc(unesc(dnote))}"` : ""} contenteditable="false" class="chip chip-check${done ? " ck-done" : ""}${drop ? " ck-drop" : ""}"><span class="ck-box${kd ? " ck-k-" + kd : ""}">${ckGlyph(kd, done, mv, drop)}</span>${due ? `<span class="ck-due">⏰${due.slice(5)}</span>` : ""}${done && (checked || "").length >= 16 ? `<span class="ck-at">${esc(unesc(checked)).slice(5, 16)}</span>` : ""}${drop && (checked || "").length >= 16 ? `<span class="ck-at ck-at-drop">${esc(unesc(checked)).slice(5, 16)}</span>` : ""}${(drop ? why : dnote) ? `<span class="ck-memo${drop ? " drop" : ""}">✎ ${esc(unesc(drop ? why : dnote))}</span>` : ""}</span>`; });
    // ⑧ 옛 형식 토큰 (예전 백업도 계속 읽힘)
    h = h.replace(/⟦◷\/(.+?)⟧/g, (_, l) => `<span data-anchor="ts" data-id="${uid()}" data-role="close" data-label="${esc(l)}" contenteditable="false" class="chip chip-ts chip-ts-close"><span class="chip-txt">⌟ ${esc(l)} 끝</span></span>`);
    h = h.replace(/⟦◷(.+?)⟧/g, (_, l) => `<span data-anchor="ts" data-id="${uid()}" data-role="open" data-label="${esc(l)}" contenteditable="false" class="chip chip-ts"><span class="chip-txt">◷\u2009${esc(l)}</span></span>`);
    let moodI = 0; const mSeq = Array.isArray(meta?.moodSeq) ? meta.moodSeq : [];
    h = h.replace(/⟦☺(.+?)⟧/g, (_, l) => { const [mid, sc, dy, ts] = mSeq[moodI++] || []; const id = mid || uid(); const scale = sc && MOOD_SCALE[sc] ? sc : ""; return `<span data-anchor="mood" data-id="${esc(id)}" data-label="${esc(l)}" data-scale="${scale}"${dy ? ` data-day="${esc(dy)}"` : ""}${ts ? ` data-ts="${esc(ts)}"` : ""} contenteditable="false" class="chip chip-mood"${ts ? ` title="${esc(ts)}"` : ""}>${scale ? `<span class="mood-dot" style="background:${MOOD_SCALE[scale].color}"></span>` : ""}${esc(l)}${moodAt(ts)}</span>`; });
    h = h.replace(/⟦═([^⟧|]*)(?:\|([^⟧]*))?⟧\n?/g, (_, d, st) => `<div class="daybreak" contenteditable="false" data-date="${esc(d)}"${st ? ` data-stamp="${esc(st)}"` : ""}>${esc(/^\d{8}$/.test(d) ? d.slice(0, 4) + "-" + d.slice(4, 6) + "-" + d.slice(6, 8) : d)}</div>`);
    h = h.replace(/⟦🔗([^|⟧]+)\|([\s\S]*?)⟧/g, (_, u, l) => { const url = u.trim(); const label = (l || "").trim() || hostOf(url); return `<span data-anchor="link" data-id="${uid()}" data-url="${esc(url)}" data-label="${esc(label)}" contenteditable="false" class="chip chip-link"><img class="lk-fav" src="${esc(faviconUrl(url))}" alt="" onerror="this.style.display='none'"><span class="chip-txt">${esc(label)}</span><span class="lk-ext">↗</span></span>`; });
    h = h.replace(/⟦(☐|☑)([^|⟧]*)\|([^⟧]*)⟧/g, (_, g, created, checked) => { const done = g === "☑"; return `<span data-anchor="check" data-id="${uid()}" data-label="${done ? "done" : "todo"}" data-created="${esc(created)}" data-done="${done ? "1" : "0"}" data-checked="${esc(checked)}" contenteditable="false" class="chip chip-check${done ? " ck-done" : ""}"><span class="ck-box">${done ? "☑" : "☐"}</span></span>`; });
    h = h.replace(/⟦▦([^|⟧]*)\|([^⟧]*)⟧/g, (_, s, e) => { const short = (d) => d ? d.slice(2) : ""; return `<span data-anchor="period" data-id="${uid()}" data-start="${esc(s)}" data-end="${esc(e)}" data-day="${esc(s.replace(/-/g, ""))}" data-label="${esc(s + "~" + e)}" contenteditable="false" class="chip chip-period"><span class="chip-txt">⬚ ${esc(short(s))}${e ? " ~ " + esc(short(e)) : " ~"}</span></span>`; });
    h = h.replace(/⟦✦(star|idea|q|heart)⟧/g, (_, kind) => { const S = { star: ["★", "#E0A030"], idea: ["!", "#E0506A"], q: ["?", "#4A86C8"], heart: ["♥", "#D84F8C"] }[kind] || ["★", "#E0A030"]; return `<span data-anchor="sig" data-id="${uid()}" data-sig="${kind}" contenteditable="false" class="chip chip-sig"><span class="sig-g" style="color:${S[1]}">${S[0]}</span></span>`; });
    h = h.replace(/\n?⟦Alt:([^⟧]*)⟧([\s\S]*?)⟦\/A⟧/g, (_, hd, i) => (meta && meta.blockMeta) ? "" : `\n── ${hd} ──\n${i}`);
    h = h.replace(/⟦Block:([^⟧]*)⟧([\s\S]*?)⟦\/B⟧/g, (_, l, i) => { const m = i.match(/^&gt; (?!\[!)([^\n]*)(\n|$)/); if (m) i = `<span class="blk-desc">${m[1]}</span>` + (m[2] ? "\n" : "") + i.slice(m[0].length); return markHTML("block", l, i); });
    h = h.replace(/⟦#(.+?)⟧([\s\S]*?)⟦\/#⟧/g, (_, l, i) => markHTML("tag", l, i));
    h = h.replace(/⟦★(.+?)⟧([\s\S]*?)⟦\/★⟧/g, (_, l, i) => markHTML("bookmark", l, i));
    h = h.replace(/⟦(@@?)(.+?)⟧([\s\S]*?)⟦\/P⟧/g, (_, k, l, i) => {
      const [bg, fg] = colorOf(l);
      return `<span data-anchor="person" data-id="${uid()}" data-label="${esc(l)}" data-kind="${k === "@" ? "real" : "fic"}" class="amark amark-person" style="--lblbg:${bg};--lblfg:${fg}">${i}</span>`;
    });
    HL.forEach((s) => { h = h.replace(new RegExp(`⟦${s}⟧([\\s\\S]*?)⟦/h⟧`, "g"), (_, inner) => `<span data-hl="${s}" data-id="hl_${uid()}">${inner}</span>`); });
    FC.forEach((s) => { h = h.replace(new RegExp(`⟦${s}⟧([\\s\\S]*?)⟦/f⟧`, "g"), `<span data-fc="${s}">$1</span>`); });
    // 가로 구분선: 한 줄이 통째로 ---/***/=== (볼드·이탤릭 변환 전에 처리)
    h = h.replace(/(^|\n)(-{3,}|\*{3,}|={3,})(?:\n|$)/g, (_, pre, d) => { const st = d[0] === "-" ? "solid" : d[0] === "*" ? "dashed" : "bold"; return `${pre}<hr class="hr-divider" data-hrstyle="${st}" contenteditable="false">`; });
    h = h.replace(/\*\*([\s\S]*?)\*\*/g, "<b>$1</b>");
    h = h.replace(/(^|[^*])\*(?!\*)([\s\S]*?)\*(?!\*)/g, "$1<i>$2</i>");
    h = h.replace(/&lt;u&gt;([\s\S]*?)&lt;\/u&gt;/g, "<u>$1</u>");
    h = h.replace(/__([\s\S]*?)__/g, "<u>$1</u>"); // 옛 형식 밑줄
    h = h.replace(/~~([\s\S]*?)~~/g, "<s>$1</s>");
    h = h.replace(/\n/g, "<br>");
    h = h.replace(/(<br>)?\u2063SS([01])\u2064([^\u2064]*)\u2064([^\u2063]*)\u2063/g, (_, br, f, t, d) => `<div class="scrap" data-title="${t}"${d ? ` data-date="${d}"` : ""}${f === "1" ? ' data-folded="1"' : ""}>`).replace(/(<br>)?\u2063SN\u2063([\s\S]*?)(?=\u2063SE\u2063)/g, (_, br, t) => `<div class="scrap-note">${t}</div>`).replace(/\u2063SE\u2063(<br>)?/g, "</div>");
    // 보호했던 마커를 리터럴 문자로 복원
    h = h.replace(/\uE010/g, "*").replace(/\uE011/g, "_").replace(/\uE012/g, "~").replace(/\uE013/g, "\\").replace(/\uE014/g, "=").replace(/\uE015/g, "#").replace(/\uE016/g, "@").replace(/\uE017/g, "[").replace(/\uE018/g, "]").replace(/\uE019/g, "|").replace(/\uE01A/g, "`");
    parseInfo.current = { meta, hl: hlOut };
    return h;
  };
  // 테스트용 연결 (화면·동작에 영향 없음)
  useEffect(() => { window.__mmm = { buildExport, doImport, switchTab: (id) => switchTab(id), tabs: () => tabsRef.current, bundle: () => syncBundle(), hash: () => contentHash(), parseToHTML, hlMeta, blockMeta, people, lines: () => collectLines(ed.current), scheds: () => collectScheds().map(({ node, ...r }) => r), carry: () => { lastCarryRef.current = ""; checkCarry(); } }; });
  const pasteMMMText = (text, msg, opt = {}) => {
    if (!ed.current) return false;
    let html = ""; try { html = parseToHTML(text); } catch { return false; }
    const { meta, hl } = parseInfo.current || {};
    if (hl && Object.keys(hl).length) setHlMeta((m) => { const n = { ...m, ...hl }; saveHlMeta(n); return n; });
    if (meta?.blockMeta) setBlockMeta((m) => { const n = { ...meta.blockMeta, ...m }; saveBlockMeta(n); blockMetaRef.current = n; return n; });
    if (Array.isArray(meta?.people)) setPeople((ps) => { const have = new Set(ps.map((p) => p.kind + ":" + p.name)); const add = meta.people.filter((p) => !have.has(p.kind + ":" + p.name)); if (!add.length) return ps; const n = [...ps, ...add]; savePeople(n); return n; });
    ed.current.focus(); const r = restoreSel() || (() => { const rr = document.createRange(); rr.selectNodeContents(ed.current); rr.collapse(false); return rr; })();
    if (!r.collapsed) r.deleteContents();
    const holder = document.createElement("div"); holder.innerHTML = html.replace(/(<br>)+$/, "");
    const frag = document.createDocumentFragment(); let last = null; const added = []; while (holder.firstChild) { last = holder.firstChild; added.push(last); frag.appendChild(last); }
    const inBox0 = (() => { const n = r.startContainer; return !!(n.nodeType === 1 ? n : n.parentElement)?.closest?.('.scrap, .sec-wrap, [data-anchor="block"]'); })();
    r.insertNode(frag);
    if (opt.ask && !inBox0 && added.length && (text.length > 400 || text.split("\n").length > 6) && added[0].isConnected) {
      dropPasteMark(); const zone = document.createElement("span"); zone.className = "paste-zone"; added[0].before(zone); added.forEach((n) => n.isConnected && zone.appendChild(n)); last = zone;
      pasteMark.current = zone; setScrapAsk(true); setTimeout(() => { if (pasteMark.current === zone) dropPasteMark(); }, 12000);
    }
    if (last) { const nr = document.createRange(); nr.setStartAfter(last); nr.collapse(true); const sel = window.getSelection(); sel.removeAllRanges(); sel.addRange(nr); savedSel.current = nr.cloneRange(); }
    ed.current.querySelectorAll('[data-anchor="dice"]').forEach((c) => { if (!c.querySelector(".chip-txt")) renderDice(c, false, true); });
    onInput(); setTimeout(() => { ensureFoldHandles(); scan(); }, 0);
    flash(msg || "MMM 문법으로 붙였어요 · 블럭·형광 메모 복원");
    return true;
  };
  const doImport = (text) => {
    if (!ed.current) return;
    takeSnapshotHist(true, "불러오기 직전"); bigCutOk.current = true;
    setEmptyStart(false); ed.current.innerHTML = parseToHTML(text); ensureEditableTail(); blockCache.current = null; setTimeout(() => { if (migrateBlockDescs()) onInput(); }, 50);
    const { meta, hl } = parseInfo.current || {};
    // 형광 메모: 불러온 문서의 각주로 교체
    setHlMeta(hl || {}); saveHlMeta(hl || {});
    // 앱 정보 주석이 있으면 블럭·사람·태그 설정까지 복원 (텍스트만으로 완전 복원)
    if (meta && typeof meta === "object") {
      restoreMeta({ blockMeta: meta.blockMeta || {}, tagMeta: meta.tagMeta || {}, moodMeta: meta.moodMeta || {}, bookmarkMeta: meta.bookmarkMeta || {}, people: meta.people || [] });
      if (meta.linkGraph) { setLinkGraph(meta.linkGraph); saveLinkGraph(meta.linkGraph); }
      if (meta.templates) { setTemplates(meta.templates); saveTemplates(meta.templates); }
      if (meta.prefs) { if (meta.prefs.hlNames) setHlNames(meta.prefs.hlNames); if (typeof meta.prefs.dateBoundary === "boolean") setDateBoundary(meta.prefs.dateBoundary); }
    }
    lockMapBlocks();
    ed.current.querySelectorAll('[data-anchor="dice"]').forEach((c) => renderDice(c, false, true));
    onInput();
    setTimeout(() => { ensureFoldHandles(); scan(); }, 0);
    flash(meta ? "불러오기 완료 · 메모·설정까지 복원" : "불러오기 완료 · 구조 복원");
  };

  // ── 인쇄 / PDF ───────────────────────────────────────
  const doPrint = () => {
    // 접힌 블럭 임시 펼침 (인쇄엔 다 보이게)
    const folded = ed.current ? [...ed.current.querySelectorAll('[data-folded="1"]')] : [];
    folded.forEach((el) => el.setAttribute("data-print-folded", "1"));
    folded.forEach((el) => el.removeAttribute("data-folded"));
    // visualViewport가 root에 걸어둔 인라인 높이/위치 제거 (고정뷰 스냅샷 인쇄 방지)
    const savedH = rootRef.current?.style.height || ""; const savedT = rootRef.current?.style.top || "";
    if (rootRef.current) { rootRef.current.style.height = ""; rootRef.current.style.top = ""; }
    document.body.classList.add("printing");
    let done = false;
    const restore = () => {
      if (done) return; done = true;
      document.body.classList.remove("printing");
      if (rootRef.current) { rootRef.current.style.height = savedH; rootRef.current.style.top = savedT; }
      ed.current?.querySelectorAll('[data-print-folded="1"]').forEach((el) => { el.setAttribute("data-folded", "1"); el.removeAttribute("data-print-folded"); });
      window.removeEventListener("afterprint", restore);
      window.removeEventListener("focus", restore);
    };
    printRestore.current = restore;
    const touch = window.matchMedia && window.matchMedia("(pointer: coarse)").matches;
    if (touch) {
      // 폰: 인쇄 미리보기가 늦게 만들어져서, 끝 신호를 믿지 않고 사용자가 끝낼 때까지 인쇄 모드 유지
      setPrintMode(true);
      setTimeout(() => { try { window.print(); } catch {} }, 250);
    } else {
      window.addEventListener("afterprint", restore);
      window.addEventListener("focus", restore);
      setTimeout(() => { try { window.print(); } catch {} }, 80);
      setTimeout(restore, 8000); // 최후 보루
    }
  };
  const endPrint = () => { setPrintMode(false); if (printRestore.current) printRestore.current(); printRestore.current = null; };
  const onFile = (e) => {
    const f = e.target.files?.[0]; if (!f) return;
    const r = new FileReader();
    r.onload = () => {
      const text = String(r.result);
      // .json 전체백업이면 무손실 복원, 아니면 .md 불러오기
      if (f.name.toLowerCase().endsWith(".json") || /^\s*\{[\s\S]*"app"\s*:\s*"MESSY_MEMORY_MAP"/.test(text)) fullRestore(text);
      else doImport(text);
    };
    r.readAsText(f); e.target.value = "";
  };

  // ── 클릭 위임 ────────────────────────────────────────
  const onEditorClick = (e) => {
    { const sc = e.target.closest?.(".scrap"); if (sc && sc.parentNode === ed.current && !viewOnly) { const rc = sc.getBoundingClientRect(); if (e.clientX > rc.right - 30 && e.clientY > rc.top + 20) { e.preventDefault(); openLineAfter(sc); return; } } }
    { const hl0 = e.target.closest?.("[data-hl]"); const sel0 = window.getSelection(); if (hl0 && (!sel0 || sel0.isCollapsed)) { const rc = hl0.getBoundingClientRect(); setHlTip({ at: Date.now(), id: ensureHlId(hl0), x: Math.max(8, Math.min(e.clientX - 40, window.innerWidth - 150)), y: rc.top }); } else setHlTip(null); }
    const rr = e.target.closest?.("span.res-ref");
    if (rr) { const hr = resolveRef((rr.textContent || "").slice(2), rr); if (hr) { e.preventDefault(); const prevY = ed.current.scrollTop; hr.scrollIntoView({ block: "center", behavior: "smooth" }); hr.classList.add("flash"); setTimeout(() => hr.classList.remove("flash"), 1400); setResBack({ y: prevY, from: rr.textContent }); } else flash("그 번호의 선이 없어요"); return; }
    const mv = e.target.closest?.(".move-stub,.move-from");
    if (mv) { e.preventDefault(); jumpStub(mv); return; }
    const dc = e.target.closest?.('[data-anchor="dice"]');
    if (dc) { e.preventDefault(); rerollDice(dc); return; }
    const km = e.target.closest?.(".kimchil");
    if (km) { const u = km.getAttribute("data-until"); if (u && u > nowStamp().slice(0, 10)) { const dd = Math.ceil((new Date(u) - new Date(nowStamp().slice(0, 10))) / 86400000); flash(`⏳ ${u}에 열려요 · ${dd}일 남음`); return; } km.setAttribute("data-open", km.getAttribute("data-open") === "1" ? "0" : "1"); return; }
    const sc = e.target.closest?.(".scrap");
    if (sc && (e.clientY - sc.getBoundingClientRect().top < 24 || (foldWrap && sc.getAttribute("data-folded") === "1" && !e.target.closest?.("[data-anchor]")))) { e.preventDefault(); if (sc.getAttribute("data-folded") === "1") sc.removeAttribute("data-folded"); else sc.setAttribute("data-folded", "1"); onInput(); return; }
    const db = e.target.closest?.(".daybreak");
    if (db) { e.preventDefault(); setStampFor(db.getAttribute("data-date")); return; }
    // 내부 링크 → 그 이름의 블럭이나 이름 붙은 선으로
    const wk = e.target.closest?.('[data-anchor="wikilink"]');
    if (wk) {
      e.preventDefault();
      const nm = wk.getAttribute("data-label") || "";
      const t = [...(ed.current?.querySelectorAll('[data-anchor="block"], hr.hr-divider[data-name]') || [])].find((x) => (x.getAttribute("data-label") || x.getAttribute("data-name")) === nm);
      if (t) { if (t.closest(".sec-wrap")) { const h0 = t.closest(".sec-wrap").previousSibling; if (h0) toggleSection(h0); } t.scrollIntoView({ block: "center", behavior: "smooth" }); t.classList.add("flash-target"); setTimeout(() => t.classList.remove("flash-target"), 1400); }
      else flash(`"${nm}"을(를) 지금 불판에서 못 찾았어요`);
      return;
    }
    // 선: 이름 붙은 중요선의 왼쪽 끝 = 접기, 그 외 = 선 편집
    const hrEl = e.target.closest?.("hr.hr-divider");
    if (hrEl) {
      e.preventDefault();
      const rc = hrEl.getBoundingClientRect();
      const foldable = /^(bold|double)$/.test(hrEl.getAttribute("data-hrstyle") || "") && hrEl.getAttribute("data-name");
      if (foldable && e.clientX < rc.left + 34) toggleSection(hrEl); else openLineEditor(hrEl);
      return;
    }
    // 체크박스 클릭 → 토글
    const chk = e.target.closest?.('[data-anchor="check"]');
    { const tw = e.target.closest?.(".tf-wrap"); if (tw && !tw.classList.contains("open")) { e.preventDefault(); tw.classList.add("open"); tw.removeAttribute("contenteditable"); return; } }
    if (chk && e.target.closest?.(".ck-memo")) { e.preventDefault(); editCkNote(chk.getAttribute("data-id")); return; }
    if (chk) { e.preventDefault(); if (chk.getAttribute("data-dropped") === "1" && chk.getAttribute("data-done") !== "1") { if (window.confirm("✕ 폐기한 체크를 되살릴까요?")) { ["data-dropped", "data-why", "data-moved"].forEach((a) => chk.removeAttribute(a)); renderCheckChip(chk); onInput(); flash("되살림"); } return; } if (chk.getAttribute("data-moved") && chk.getAttribute("data-done") !== "1") { jumpMovedCheck(chk); return; } toggleCheck(chk); return; }
    // 기간 스탬프 클릭 → 편집
    const per = e.target.closest?.('[data-anchor="period"]');
    if (per) { e.preventDefault(); openPeriodEdit(per.getAttribute("data-id")); return; }
    // 링크 칩 클릭 → 새 탭으로 열기
    const link = e.target.closest?.('[data-anchor="link"]');
    if (link) {
      e.preventDefault();
      const url = link.getAttribute("data-url");
      if (url) window.open(url, "_blank", "noopener");
      return;
    }
    // 접기/펼치기 핸들
    // 접힌 블럭을 아무 데나 누르면 펼치기 (제목만 보이다가 탭하면 본문 — 마크다운 details 느낌)
    const foldedBlk = e.target.closest?.('[data-anchor="block"][data-folded="1"]');
    if (foldedBlk && !e.target.closest?.(".blk-gear")) {
      e.preventDefault();
      foldedBlk.removeAttribute("data-folded");
      const fh = foldedBlk.querySelector(":scope > .blk-fold"); if (fh) fh.textContent = "▾";
      saveHTML();
      return;
    }
    // 블럭 설정(톱니) → 블럭 편집창
    const gear = e.target.closest?.(".blk-gear");
    if (gear) {
      e.preventDefault();
      const blk = gear.closest('[data-anchor="block"]');
      if (blk) openBlockEditor(blk.getAttribute("data-id"));
      return;
    }
    const fold = e.target.closest?.(".blk-fold");
    if (fold) {
      e.preventDefault();
      const blk = fold.closest('[data-anchor="block"]');
      if (blk) {
        const folded = blk.getAttribute("data-folded") === "1";
        if (folded) blk.removeAttribute("data-folded"); else blk.setAttribute("data-folded", "1");
        fold.textContent = folded ? "▾" : "▸";
        saveHTML();
      }
      return;
    }
    // 안 칩(1안/2안) 직접 클릭 → 그 안으로 전환
    const vchip = e.target.closest?.(".blk-vchip");
    if (vchip) {
      e.preventDefault();
      const blk = vchip.closest('[data-anchor="block"]');
      if (blk) { const vi = +vchip.getAttribute("data-vi"); if ((blockMetaRef.current[blk.getAttribute("data-label")]?.activeVariant ?? 0) !== vi) switchVariant(blk.getAttribute("data-id"), vi); }
      return;
    }
    const badge = e.target.closest?.(".blk-badge");
    if (badge) {
      e.preventDefault();
      const blk = badge.closest('[data-anchor="block"]');
      if (blk) {
        const label = blk.getAttribute("data-label");
        const meta = blockMeta[label] || {};
        const variants = meta.variants || [];
        if (variants.length > 1) {
          const rect = badge.getBoundingClientRect();
          setVSwitch({ id: blk.getAttribute("data-id"), label, variants, active: meta.activeVariant ?? 0, x: rect.left, y: rect.bottom + 4 });
        }
      }
    }
  };

  // 모든 블럭에 접기 핸들 보장 (scan에서 호출)
  // 📎 첫 줄이 태그·사람뿐이면 그 줄을 접기 머리 태그로 (접어도 보임)
  const wrapScrapTags = () => {
    ed.current?.querySelectorAll(".scrap").forEach((sc) => {
      if (sc.querySelector(":scope > .scrap-tags")) return;
      const line = []; let x = sc.firstChild; while (x && !(x.nodeType === 1 && x.tagName === "BR")) { line.push(x); x = x.nextSibling; }
      const chips = line.filter((n) => n.nodeType === 1 && /^(tag|person)$/.test(n.getAttribute("data-anchor") || ""));
      const ok = chips.length && line.every((n) => chips.includes(n) || (n.nodeType === 3 && !n.nodeValue.replace(/[\s\u200b,·]/g, "")));
      if (!ok) return;
      const sp = document.createElement("span"); sp.className = "scrap-tags"; sp.setAttribute("contenteditable", "false"); sc.insertBefore(sp, line[0]); line.forEach((n) => sp.appendChild(n));
    });
  };
  const setScrapTags = (sc, txt) => {
    let sp = sc.querySelector(":scope > .scrap-tags"); const names = (txt.match(/(@@?|#)[^\s#@]+/g) || []);
    if (!names.length) { if (sp) { const nb = sp.nextSibling; sp.remove(); if (nb && nb.nodeType === 1 && nb.tagName === "BR") nb.remove(); } return; }
    if (!sp) { sp = document.createElement("span"); sp.className = "scrap-tags"; sp.setAttribute("contenteditable", "false"); sc.insertBefore(document.createElement("br"), sc.firstChild); sc.insertBefore(sp, sc.firstChild); }
    sp.innerHTML = "";
    names.forEach((t, i) => { if (i) sp.appendChild(document.createTextNode(" ")); if (t[0] === "#") sp.appendChild(makeTagChip(normName(t.slice(1)))); else { const k = t.startsWith("@@") ? "@@" : "@"; const l = normName(t.slice(k.length)); const span = document.createElement("span"); span.setAttribute("data-anchor", "person"); span.setAttribute("data-id", uid()); span.setAttribute("data-label", l); span.setAttribute("data-kind", k === "@" ? "real" : "fic"); span.className = "amark amark-person"; const [bg, fg] = colorOf(l); span.style.setProperty("--lblbg", bg); span.style.setProperty("--lblfg", fg); span.textContent = l; sp.appendChild(span); } });
  };
  const freezeMoved = () => {
    ed.current?.querySelectorAll('[data-anchor="check"][data-moved]').forEach((c) => {
      if (c.getAttribute("data-done") === "1") return; const nx = c.nextSibling; if (nx && nx.nodeType === 1 && nx.classList?.contains("ck-frozen")) return;
      const w = document.createElement("span"); w.className = "ck-frozen"; let x = c.nextSibling; const take = []; while (x && !(x.nodeType === 1 && (x.tagName === "BR" || /^(DIV|P|HR|TABLE)$/.test(x.tagName) || x.getAttribute?.("data-anchor") === "check"))) { take.push(x); x = x.nextSibling; }
      if (!take.length) return; c.after(w); take.forEach((t) => w.appendChild(t));
    });
    ed.current?.querySelectorAll(".ck-frozen").forEach((w) => { const c = w.previousSibling; if (!(c && c.nodeType === 1 && c.getAttribute?.("data-moved") && c.getAttribute("data-done") !== "1")) { while (w.firstChild) w.parentNode.insertBefore(w.firstChild, w); w.remove(); } });
  };
  const ensureFoldHandles = () => {
    if (!ed.current) return;
    { let py = ""; ed.current.querySelectorAll(".daybreak").forEach((d) => { const dt = d.getAttribute("data-date") || ""; const y = dt.slice(0, 4); const isY = !!y && ((py && py !== y) || dt.slice(4) === "0101"); if (isY) { if (!d.classList.contains("yearbreak")) d.classList.add("yearbreak"); if (d.getAttribute("data-y") !== y) d.setAttribute("data-y", y); } else if (d.classList.contains("yearbreak")) d.classList.remove("yearbreak"); if (y) py = y; }); }
    ed.current.querySelectorAll(".scrap").forEach((sc) => { const nt = sc.querySelector(":scope > .scrap-note"); const has = !!(nt && (nt.textContent || "").trim()); if (has) { if (sc.getAttribute("data-cm") !== "1") sc.setAttribute("data-cm", "1"); } else if (sc.hasAttribute("data-cm")) sc.removeAttribute("data-cm"); if (nt && !(nt.textContent || "").trim() && !nt.contains(document.activeElement) && document.activeElement !== nt) nt.remove(); });
    wrapScrapTags(); freezeMoved();
    ed.current.querySelectorAll('[data-anchor="block"]').forEach((blk) => {
      let gear = blk.querySelector(":scope > .blk-gear");
      if (!gear) {
        gear = document.createElement("span");
        gear.className = "blk-gear";
        gear.setAttribute("contenteditable", "false");
        gear.textContent = "⚙";
        blk.insertBefore(gear, blk.firstChild);
      }
      let fold = blk.querySelector(":scope > .blk-fold");
      if (!fold) {
        fold = document.createElement("span");
        fold.className = "blk-fold";
        fold.setAttribute("contenteditable", "false");
        fold.textContent = blk.getAttribute("data-folded") === "1" ? "▸" : "▾";
        blk.insertBefore(fold, blk.firstChild);
      }
      // 몇 안 배지 + 설명 태그(제목 우측) 동기화 — 최신 blockMeta(ref) 기준
      const label = blk.getAttribute("data-label");
      const meta = blockMetaRef.current[label];
      updateBlockBadge(blk, (meta?.activeVariant ?? 0) + 1, meta?.variants?.length || 0);
      // 좌측 상태 라벨 (작업중/완료 등 · 선택)
      let stat = blk.querySelector(":scope > .blk-status");
      const status = (meta?.status || "").trim();
      if (status) {
        if (!stat) { stat = document.createElement("span"); stat.className = "blk-status"; stat.setAttribute("contenteditable", "false"); const fold2 = blk.querySelector(":scope > .blk-fold"); if (fold2) fold2.after(stat); else blk.insertBefore(stat, blk.firstChild); }
        stat.textContent = status; stat.style.setProperty("--stc", BLK_STATUS[status] || "var(--accent)");
      } else if (stat) stat.remove();
      let dtag = blk.querySelector(":scope > .blk-desctag");
      const desc = (meta?.desc || "").trim();
      if (desc) {
        if (!dtag) { dtag = document.createElement("span"); dtag.className = "blk-desctag"; dtag.setAttribute("contenteditable", "false"); blk.appendChild(dtag); }
        const toks = desc.match(/(@@|@|#)([^\s@#]+)/g) || [];
        if (toks.length) dtag.innerHTML = toks.map((t) => { const sym = t.startsWith("@@") ? "@@" : t[0]; const name = t.replace(/^(@@|@|#)/, ""); const [bg, fg] = colorOf(name); return `<span class="dt-pill" style="background:${bg};color:${fg}">${sym === "#" ? "#" : "@"}${esc(name)}</span>`; }).join("");
        else dtag.textContent = desc;
        if (dtag !== blk.lastChild) blk.appendChild(dtag);
      } else if (dtag) dtag.remove();
    });
    // 북마크 우측: 설명 속 태그·사람 나열 (bm-desctail, 표시 전용)
    const descToPills = (desc) => {
      const toks = (desc || "").match(/(@@|@|#)([^\s@#]+)/g) || [];
      return toks.map((t) => { const sym = t.startsWith("@@") ? "@@" : t[0]; const name = t.replace(/^(@@|@|#)/, ""); const [bg, fg] = colorOf(name); return `<span class="dt-pill" style="background:${bg};color:${fg}">${sym === "#" ? "#" : "@"}${esc(name)}</span>`; }).join("");
    };
    ed.current.querySelectorAll('[data-anchor="bookmark"]').forEach((bm) => {
      const id = bm.getAttribute("data-id");
      const desc = (bookmarkMetaRef.current[id]?.desc || "").trim();
      const pills = desc ? descToPills(desc) : "";
      let tail = bm.nextSibling && bm.nextSibling.classList?.contains("bm-desctail") ? bm.nextSibling : null;
      if (pills) {
        if (!tail) { tail = document.createElement("span"); tail.className = "bm-desctail"; tail.setAttribute("contenteditable", "false"); bm.after(tail); }
        if (tail.innerHTML !== pills) tail.innerHTML = pills;
      } else if (tail) tail.remove();
    });
  };

  // 커서 위치에서 타임스탬프 닫기 (열린 게 여러 개면 메뉴)
  const requestCloseTs = () => {
    rememberSel();
    if (!savedSel.current || !ed.current?.contains(savedSel.current.startContainer)) {
      flash("먼저 본문에 커서를 두세요"); return;
    }
    const opens = [...ed.current.querySelectorAll('[data-anchor="ts"][data-role="open"]')]
      .filter((el) => el.getAttribute("data-closed") !== "1");
    if (opens.length === 0) { flash("열린 타임스탬프가 없어요"); return; }
    if (opens.length === 1) { closeTs(opens[0].getAttribute("data-id")); return; }
    // 여러 개 → 메뉴
    setCloseMenu(opens.map((el) => ({ id: el.getAttribute("data-id"), label: el.getAttribute("data-label") })));
  };

  // ── 단축키 ───────────────────────────────────────────
  useEffect(() => {
    const h = (e) => {
      const mod = e.metaKey || e.ctrlKey;
      if (mod && e.key.toLowerCase() === "z" && !e.shiftKey) { e.preventDefault(); undo(); }
      else if (mod && (e.key.toLowerCase() === "y" || (e.key.toLowerCase() === "z" && e.shiftKey))) { e.preventDefault(); redo(); }
      else if (mod && e.key.toLowerCase() === "s") { e.preventDefault(); saveNow(); }
      else if (mod && e.key.toLowerCase() === "f") { e.preventDefault(); setFindOpen(true); }
      else if (mod && e.key.toLowerCase() === "k") { e.preventDefault(); rememberSel(); setCmd((v) => !v); setCmdQ(""); }
      else if (mod && e.key.toLowerCase() === "b") { e.preventDefault(); execFmt("bold"); }
      else if (mod && e.key.toLowerCase() === "i") { e.preventDefault(); execFmt("italic"); }
      else if (mod && e.key.toLowerCase() === "u") { e.preventDefault(); execFmt("underline"); }
      else if (e.key === "Escape") { setCmd(false); setPersonEditor(null); setShowExport(false); setBlockEditor(null); setCollect(null); setShowCheat(false); setCloseMenu(null); setMoodEditor(null); setMetaEditor(null); setFindOpen(false); setVSwitch(null); setBookmarkEditor(null); setShowDigest(false); setSideOpen(false); setAnchorMenu(null); setLinkEditor(null); setHlEditor(null); setPeriodEditor(null); setTplSave(null); setShowGraph(false); setTplEdit(null); setShowHistory(false); setShowTidy(false); setReadView(null); setShowAbout(false); }
    };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  });

  // ── 프레임 리사이즈 ──────────────────────────────────
  const dragging = useRef(false);
  const onDragStart = () => { dragging.current = true; document.body.style.cursor = "col-resize"; document.body.style.userSelect = "none"; };
  useEffect(() => {
    const move = (e) => {
      if (!dragging.current) return;
      const main = document.getElementById("mm-main");
      if (!main) return;
      const rect = main.getBoundingClientRect();
      let ratio = (e.clientX - rect.left) / rect.width;
      ratio = Math.min(0.85, Math.max(0.25, ratio));
      setSplit(ratio);
    };
    const up = () => { dragging.current = false; document.body.style.cursor = ""; document.body.style.userSelect = ""; };
    window.addEventListener("mousemove", move);
    window.addEventListener("mouseup", up);
    return () => { window.removeEventListener("mousemove", move); window.removeEventListener("mouseup", up); };
  }, []);

  const cmdItems = (() => {
    const cmds = [
      { k: "cmd", label: "타임스탬프 삽입", run: actTs },
      { k: "cmd", label: "선택구간 → 블럭", run: actBlock },
      { k: "cmd", label: "선택구간에 태그", run: actTag },
      { k: "cmd", label: "선택구간 북마크", run: actBookmark },
      { k: "cmd", label: "무드 삽입", run: actMood },
    ];
    const jumps = index.filter((a) => ["block", "tag", "bookmark", "person"].includes(a.type))
      .map((a) => ({ k: "jump", label: `${TYPE[a.type].mark} ${a.label}`, run: () => jump(a.id) }));
    const all = [...cmds, ...jumps];
    if (!cmdQ.trim()) return all;
    const q = cmdQ.toLowerCase();
    return all.filter((i) => i.label.toLowerCase().includes(q));
  })();

  const panelTabs = [["all", "전체"], ["outline", "아웃라인"], ["block", "블럭"], ["tag", "태그"], ["bookmark", "북마크"], ["ts", "시각"], ["mood", "무드"], ["person", "사람"]];
  // 아웃라인: 문서 순서의 블럭·북마크 (index는 이미 문서순)
  const outlineItems = index.filter((a) => a.type === "block" || a.type === "bookmark");
  const shown = panel === "all" ? index : index.filter((a) => a.type === panel && a.role !== "close");
  const rootCls = `memoroot pal-${palette} ${dark ? "mode-dark" : "mode-light"} tone-${tone}${foldWrap ? " fold-wrap" : ""}${mobileSplit ? " force-split" : ""}`;

  // collect 모아보기 대상
  const [colBoards, setColBoards] = useState(null); // null = 전부, 아니면 Set(id) ("now" = 지금 판)
  const colOn = (id) => !colBoards || colBoards.has(id);
  const gatherOf = (c, boards) => { const on = (id) => !boards || boards.has(id); const live = c && on("now") ? [...index.filter((a) => a.type === c.type && a.label === c.label), ...noteTagItems.filter((a) => a.type === c.type && a.label === c.label)] : []; const arc = c && (c.type === "tag" || c.type === "person") ? (arcTags[(c.type === "person" ? "@" : "") + c.label] || []).filter((x) => on(x.arc.id)) : []; return { live, arc }; };
  const { live: collectLive, arc: collectArc } = gatherOf(collect, colBoards);
  const collectItems = collectLive;
  const collectCount = collectLive.length + collectArc.length;
  const buildCollectText = (full = true, c0 = collect, boards = colBoards, head = []) => {
    const collect = c0; if (!collect) return "";
    const { live: collectLive, arc: collectArc } = gatherOf(collect, boards); const collectCount = collectLive.length + collectArc.length;
    const sym = collect.type === "tag" ? "#" : collect.type === "sig" ? (Object.values(SIG).find((v) => v.name === collect.label)?.g || "✦") + " " : "@";
    const L = [`${sym}${collect.label} · ${collectCount}곳`, ...head, ""];
    // 한 엔진·한 모양: 판마다 "## 판", 그 아래 붙은 곳(접기·블럭·줄)마다 — 제목만이면 "- [때] 제목", 본문이면 "### [때] 제목" + 본문
    const seenL = new Set(); const liveRows = [];
    collectLive.forEach((a) => { const el = ed.current?.querySelector(`[data-id="${a.id}"]`); if (el && (collect.type === "tag" || collect.type === "person")) { const tg = tagTarget(el, ed.current, hlMeta); const k = tg.fold || tg.full; if (seenL.has(k)) return; seenL.add(k); liveRows.push({ when: tg.when || a.when || "", text: tg.title || "(태그만 있는 줄)", full: tg.full }); } else liveRows.push({ when: a.when || "", text: (a.note || a.context || a.snippet || "").trim(), full: (a.note || a.context || a.snippet || "").trim() }); });
    const row = (x) => full ? `### ${x.when ? "[" + x.when + "] " : ""}${x.text}\n${(x.full || x.text).replace(new RegExp("^" + x.text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "\\n?"), "").trim()}\n` : `- ${x.when ? "[" + x.when + "] " : ""}${x.text}`;
    if (liveRows.length) { L.push(`## ● ${curBoard} (지금 판) · ${liveRows.length}곳`, ""); liveRows.forEach((x) => L.push(row(x))); L.push(""); }
    const byArc = {}; collectArc.forEach((x) => { (byArc[x.arc.id] = byArc[x.arc.id] || { a: x.arc, L: [] }).L.push(x); });
    Object.values(byArc).forEach(({ a, L: xs }) => { L.push(`## 🗄 ${boardOf(a)} (${a.start} ~ ${a.end}) · ${xs.length}곳`, ""); xs.forEach((x) => L.push(row(x))); L.push(""); });
    L[0] = `${sym}${collect.label} · ${liveRows.length + collectArc.length}곳`;
    return L.join("\n").replace(/\n{3,}/g, "\n\n").trim() + "\n";
  };
  // 합친 창: 제목만 / 본문 전환 + 전문 복사 + 파일
  const openMerged = (c, boards, head = []) => {
    const sym = c.type === "tag" ? "#" : c.type === "sig" ? "✦" : c.kind === "fic" ? "@@" : "@";
    setReadView((rv) => ({ title: `${sym}${c.label} · 합쳐 보기`, body: buildCollectText(true, c, boards, head), titles: buildCollectText(false, c, boards, head), mode: rv?.c && rv.c.label === c.label ? rv.mode : "body", file: `MMM_${c.type}_${c.label}_${dayKey()}`, c, boards, head }));
  };
  const copyText = async (text) => {
    try { await navigator.clipboard.writeText(text); flash("복사됨 ✓"); return; } catch {}
    try { const ta = document.createElement("textarea"); ta.value = text; ta.style.position = "fixed"; ta.style.opacity = "0"; document.body.appendChild(ta); ta.select(); document.execCommand("copy"); ta.remove(); flash("복사됨 ✓"); } catch { flash("복사 실패 — 길게 눌러 직접 복사"); }
  };
  const downloadText = (text, name) => {
    saveFile(name, text); flash("저장됨 (.txt)");
  };

  const nagOn = ready && !saveErr && index.length > 5 && (!lastBackup || (Date.now() - new Date(lastBackup.replace(" ", "T")).getTime()) > 7 * 864e5);
  return (
    <div className={rootCls} style={ST.app} ref={rootRef}>
      <style>{CSS}</style>

      <header className="app-chrome app-header" style={ST.header}>
        <button className="logo-btn wide-only" onClick={() => setShowAbout(true)} title="MESSY MEMORY MAP — 소개">
          <svg width="34" height="26" viewBox="0 0 34 26" aria-label="MESSY MEMORY MAP">
            <rect x="2" y="3" width="8" height="8" rx="2" fill="#FFF176" transform="rotate(-8 6 7)" />
            <rect x="12" y="2" width="8" height="8" rx="2" fill="#A7E8F0" transform="rotate(6 16 6)" />
            <rect x="22" y="4" width="8" height="8" rx="2" fill="#C5E886" transform="rotate(-5 26 8)" />
            <rect x="7" y="14" width="8" height="8" rx="2" fill="#F3B0D4" transform="rotate(7 11 18)" />
            <rect x="18" y="15" width="8" height="8" rx="2" fill="#FFCBA4" transform="rotate(-6 22 19)" />
          </svg>
        </button>
        <div className="tabseg">{tabs.list.map((t) => <button key={t.id} className={"tseg" + (t.id === tabs.active ? " on" : "")} onClick={() => switchTab(t.id)} onContextMenu={(e) => { e.preventDefault(); tabMenu(t.id); }} onDoubleClick={() => tabMenu(t.id)} title={`${t.icon} ${t.name} · 길게/두 번 누르면 이름·순서·삭제`}>{t.name}</button>)}<button className="tseg add" onClick={addTab} title="탭 추가" aria-label="탭 추가">＋</button></div>
        {lineage.length > 0 && <div className="panseg">
          <button className={"pseg" + (!arcMain ? " on" : "")} onClick={() => setArcMain(null)} title="지금 판 (쓰기)">● {curBoard}</button>
          <button className={"pseg" + (arcMain ? " on old" : "")} onClick={() => setPanOpen((v) => !v)} title="지난 판 보기 (열람 전용)" aria-expanded={panOpen}>{arcMain ? `🗄 ${boardOf(arcMain)}` : `🗄 지난 판 ${lineage.length}`} ▾</button>
          {panOpen && <div className="pan-drop" onClick={(e) => e.stopPropagation()}>
            <button className={"pan-di" + (!arcMain ? " on" : "")} onClick={() => { setArcMain(null); setPanOpen(false); }}>● {curBoard} <span className="tidy-sub">지금 판 · 쓰기</span></button>
            {lineage.map((a, i) => <button key={a.id} className={"pan-di old" + (arcMain?.id === a.id ? " on" : "")} onClick={() => openArchive(a.id)}>🗄 {boardOf(a)} <span className="tidy-sub">#{lineage.length - i} · {a.start} ~ {a.end} · {(a.chars || 0).toLocaleString()}자</span></button>)}
            <button className="pan-di" onClick={() => { setPanOpen(false); setShowPan(true); }}>⚙ 보관함 · 치우기…</button>
          </div>}
        </div>}
        <div style={ST.hBtns}>
          <div className={"palseg" + (menuOpen ? " palopen" : "")}>
            {[["pastel", ["#FFF176", "#A7E8F0", "#C5E886", "#F3B0D4", "#FFCBA4"]], ["legacy", ["#FFFF00", "#00FFFF", "#00FF00", "#F050C0", "#FF9838"]]].map(([key, cols]) => (
              <button key={key} className={"palbtn" + (palette === key ? " on" : "")} onClick={() => setPalette_(key)} title={key === "pastel" ? "mellow pastel" : "comfy legacy"}>
                {cols.map((c, i) => <span key={i} className="palpx" style={{ background: c }} />)}
              </button>
            ))}
          </div>
          <button className="ibtn" onClick={() => { setDigestTab("period"); setDigestRange("today"); setShowDigest(true); }} title="오늘 꽂은 것만 (데일리 로그)" aria-label="오늘"><svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="4" y="5" width="16" height="15" rx="2"/><path d="M4 10h16M9 3v4M15 3v4"/></svg></button>
          <button className="ibtn" onClick={() => { setDigestTab("period"); setDigestRange("7"); setShowDigest(true); }} title="갈무리 · 기간·색별 (형광 모아보기는 안의 탭)" aria-label="갈무리"><svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M6 4h12v16l-6-4-6 4z"/></svg></button>
          <button className="ibtn mobile-only" onClick={() => setSideOpen((v) => !v)} title="패널 열기/닫기" aria-label="패널"><svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 6h16M4 12h16M4 18h16"/></svg></button>
          <button className="ibtn" onClick={() => setShowSearch(true)} title="검색 · 결과 목록 (옛 불판·형광 메모까지)" aria-label="검색"><svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="11" cy="11" r="6"/><path d="M20 20l-4-4"/></svg></button>
          <button className="ibtn" onClick={() => setShowPan(true)} title="보관함 (지난 불판 · 치우기)" aria-label="보관함">🗄</button>
          <button className="ibtn" style={{ position: "relative" }} onClick={() => setMenuOpen((v) => !v)} title="메뉴 펼치기/접기" aria-label="메뉴">{menuOpen ? "✕" : <svg width="19" height="19" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="5" cy="12" r="1.7"/><circle cx="12" cy="12" r="1.7"/><circle cx="19" cy="12" r="1.7"/></svg>}{!menuOpen && nagOn && <span className="ibdot" />}</button>
          {!menuOpen && storeUse && storeUse.pct >= 70 && <span className={"storegauge" + (storeUse.pct >= 85 ? " red" : " warn")} style={{ cursor: "pointer" }} onClick={() => setShowPan(true)} title="저장 공간이 차고 있어요 — 백업 후 불판 갈기를 고려하세요">💽 {Math.round(storeUse.pct)}%</span>}
          {menuOpen && <div className="hmenu-back" onClick={() => setMenuOpen(false)} />}
          {menuOpen && <div className="hmenu" onClick={(e) => { if (e.target.closest("button")) setTimeout(() => setMenuOpen(false), 0); }}>
            <div className="hmenu-top">
              <span className="savestat" title="자동 저장됨">{saving ? "저장 중…" : lastSaved ? `자동 저장 ${pad(lastSaved.getHours())}:${pad(lastSaved.getMinutes())}` : "—"}</span>
              {storeUse && <span className={"storegauge" + (storeUse.pct >= 85 ? " red" : storeUse.pct >= 70 ? " warn" : "")} title={`저장 공간 ${(storeUse.usage / 1048576).toFixed(1)}MB / ${(storeUse.quota / 1048576).toFixed(0)}MB${storeUse.kind ? " · " + storeUse.kind : ""}`}>💽 {storeUse.pct < 1 ? "<1" : Math.round(storeUse.pct)}%</span>}
            </div>
            <button className="hm mobile-about" onClick={() => setShowAbout(true)}>ⓘ MESSY MEMORY MAP</button>
            <div className="hmenu-h">파일 · 보관</div>
            <div className="hmenu-g">
              <button className="hm" onClick={() => { const L = [...(ed.current?.querySelectorAll("hr.hr-divider") || [])].filter((h) => !h.getAttribute("data-name") && !h.getAttribute("data-time") && !h.getAttribute("data-tags")); if (!L.length) { flash("이름·시각 없는 맨 구획선이 없어요"); return; } L.forEach((h) => h.classList.add("flash")); setTimeout(() => L.forEach((h) => h.classList.remove("flash")), 1500); if (!window.confirm(`이름·시각·태그가 없는 맨 구획선 ${L.length}개를 글자 선(───────)으로 바꿀까요?\n(붙여넣기로 잘못 생긴 선 정리용 · 직접 그은 맨 선도 같이 바뀌어요 · 직전 스냅샷 저장)`)) return; takeSnapshotHist(true, "맨 구획선 → 글자 선 직전"); L.forEach((h) => { const nx = h.nextSibling; const pv = h.previousSibling; const parts = []; if (pv && !(pv.nodeType === 1 && /^(BR|DIV|HR|TABLE)$/.test(pv.tagName)) && !(pv.nodeType === 3 && /\n$/.test(pv.nodeValue))) parts.push(document.createElement("br")); parts.push(document.createTextNode("───────")); if (nx && !(nx.nodeType === 1 && /^(BR|DIV|HR|TABLE)$/.test(nx.tagName))) parts.push(document.createElement("br")); h.replaceWith(...parts); }); ensureEditableTail(); onInput(); refreshLines?.(); flash(`${L.length}개를 글자 선으로`); }} title="붙여넣기로 생긴 맨 구획선을 그냥 선으로">─ 맨 구획선 → 글자 선</button>
              <div className="hm tonepick" title="보기 방식 (카드·목록은 보기 전용)">보기 {[["flow", "흐름"], ["cards", "카드"], ["list", "목록"]].map(([k, l]) => <button key={k} className={"hm-chip" + (viewMode === k ? " on" : "")} style={{ textDecoration: "none" }} onClick={(e) => { e.stopPropagation(); setViewMode(k); setMenuOpen(false); }}>{l}</button>)}</div>
              <button className="hm" onClick={() => setFoldWrap(!foldWrap)} title="접은 글 머리(제목·태그)가 길 때: 줄바꿈해서 다 보이기 / 한 줄로 자르기">📎 접기 머리 <small>{foldWrap ? "줄바꿈" : "자르기"}</small></button>
              <button className="hm" onClick={() => setCapOn(!capOn)} title="맨 위 입력칸: 적고 Enter → 지금 보는 자리와 상관없이 문서 맨 위에 시각과 함께 들어감">📥 빠른 캡처 줄 <small>{capOn ? "보임" : "숨김"}</small></button>
              <button className="hm" onClick={() => { const order = ["both", "band", "shade", "off"]; const nx = order[(order.indexOf(bandMode) + 1) % 4]; setBandMode(nx); flash({ both: "구획: 태그색 띠 + 번갈아 바탕", band: "구획: 태그색 띠만", shade: "구획: 번갈아 바탕만", off: "구획 표시 끔" }[nx]); }} title="누를 때마다: 띠+바탕 → 띠만 → 바탕만 → 끔 (점선·중요선·물결선은 그대로)">▏구획 표시 <small>{{ both: "띠+바탕", band: "띠만", shade: "바탕만", off: "꺼짐" }[bandMode]}</small></button>
              {(bandMode === "both" || bandMode === "shade") && <div className="hm-sub">{[[2, "아주 연하게"], [4, "연하게"], [7, "보통"]].map(([v, l]) => <button key={v} className={"hm-chip" + (shadeLv === v ? " on" : "")} style={{ textDecoration: "none" }} onClick={() => setShadeLv(v)}>바탕 {l}</button>)}</div>}
              <button className="hm" onClick={(e) => { e.stopPropagation(); setSnsOpen(!snsOpen); }} aria-expanded={snsOpen} title="SNS 글 주소만 붙여도 본문을 가져와 스크랩으로 · 외부 서비스(fxtwitter, bsky 공개 API, noembed 등)에 주소만 보냄">🔗 SNS 주소 → 내용 <small>{snsOn() ? "켜짐" : "꺼짐"} {snsOpen ? "▴" : "▾"}</small></button>
              {snsOpen && <div className="hm-sub sns-in"><button className={"hm-chip" + (snsOn() ? " on" : "")} style={{ textDecoration: "none", fontWeight: 600 }} onClick={(e) => { e.stopPropagation(); const on = snsOn(); try { localStorage.setItem("mmm:snsFetch", on ? "0" : "1"); } catch {} setTick((v) => v + 1); }}>{snsOn() ? "전체 켜짐" : "전체 꺼짐"}</button>{snsOn() && snsOn("x") && <span className="hm-chip" style={{ textDecoration: "none", cursor: "default" }}>𝕏 타래: {[["ask", "묻기"], ["all", "전부"], ["one", "글 하나만"]].map(([k, l]) => <button key={k} className={"hm-chip" + (xMode() === k ? " on" : "")} style={{ textDecoration: "none", marginLeft: 3 }} onClick={(e) => { e.stopPropagation(); try { localStorage.setItem("mmm:xThread", k); } catch {} setTick((v) => v + 1); }}>{l}</button>)}<button className={"hm-chip" + ((() => { try { return localStorage.getItem("mmm:xQuote") !== "0"; } catch { return true; } })() ? " on" : "")} style={{ textDecoration: "none", marginLeft: 6 }} onClick={(e) => { e.stopPropagation(); try { localStorage.setItem("mmm:xQuote", localStorage.getItem("mmm:xQuote") === "0" ? "1" : "0"); } catch {} setTick((v) => v + 1); }} title="인용한 글 본문도 같이 가져오기">↪ 인용 본문</button></span>}{snsOn() && SNS_SITES.map((x) => <button key={x.k} className={"hm-chip" + (snsOn(x.k) ? " on" : "")} onClick={(e) => { e.stopPropagation(); snsSet(x.k, !snsOn(x.k)); setTick((v) => v + 1); }} title={x.linkOnly ? "본문은 밖에서 못 읽어요 · 출처 달린 빈 스크랩 칸 + 제목·태그 띠만" : "본문 가져오기"}>{x.label}{x.linkOnly ? " (칸만)" : ""}</button>)}</div>}
              <button className="hm" onClick={() => setShowSync(true)} title="폰·컴 동기화 (암호화)">☁ 동기화 <small>{sync.status === "off" ? "꺼짐" : sync.status === "ok" ? "켜짐" : sync.status === "busy" ? "중…" : "확인"}</small></button>
              <button className="hm" onClick={() => setShowPan(true)} title="불판: 백업·불판 갈기·옛 불판">🔥불판 <small>백업·갈기</small></button>
              <button className="hm" onClick={() => backupBundle()} title="백업 묶음: .json(무손실) + .md(읽기용) — 폰에선 공유 창으로">⤓ 백업 묶음</button>
              <button className="hm" onClick={openExport} title="내보내기 (.md)">⤴ 내보내기</button>
              <button className="hm" onClick={() => fileRef.current?.click()} title="불러오기">📂 불러오기</button>
              <button className="hm" onClick={saveNow} title="지금 저장 (⌘S)">💾 지금 저장</button>
              <button className="hm" onClick={doPrint} title="인쇄 · PDF로 저장">🖨 인쇄·PDF</button>
            </div>
            <div className="hmenu-h">돌아보기 · 정리</div>
            <div className="hmenu-g">
              <button className="hm" onClick={() => setShowCal(true)} title="캘린더 · 날짜별 모아보기">📅 캘린더</button>
              <button className="hm" onClick={() => { setDigestTab("color"); setShowDigest(true); }} title="형광·태그·체크·링크를 모아서 보고 내보내기">📦 모아보기·내보내기</button>
              <button className="hm" onClick={() => setShowHistory(true)} title="스냅샷 히스토리 · 과거 복원">🕑 예전 상태로</button>
              <button className="hm" onClick={() => setShowTidy(true)} title="정돈 센터 · 처리·청소·아카이브">🧹 정돈</button>
              <button className="hm" onClick={() => setShowTrash(true)} title="사라진 블럭 되살리기">🗑 사라진 블럭{trash.length ? ` ${trash.length}` : ""}</button>
              <button className="hm" onClick={() => setShowGraph(true)} title="연결 그래프">🧵 연결 보기</button>
              <button className="hm" onClick={() => setCmd(true)} title="어디든 점프">⌘K 바로 가기</button>
              <button className="hm" onClick={() => setShowCards(true)} title="형광 메모로 단어장 넘기기">🃏 단어장</button>
              <button className="hm" onClick={() => setShowLegend(true)} title="내가 쓰는 선·표식·색·태그 통계로 범례 초안">📖 범례 초안</button>
            </div>
            <div className="hmenu-h">화면</div>
            <div className="hmenu-g">
              <button className="hm" onClick={() => { setCopyPlain((v) => !v); flash(copyPlain ? "복사: 형광 메모를 각주로 같이" : "복사: 화면에 보이는 그대로 (굵게·색은 유지)"); }} title="복사할 때 형광 메모 각주를 붙일지">{copyPlain ? "⧉ 복사: 보이는 그대로" : "⧉ 복사: 메모 각주 포함"}</button>
              <button className="hm" onClick={() => setViewOnly((v) => !v)} title="보기 전용: 안 쓰고 읽기만 (키보드 안 뜸)">{viewOnly ? "✎ 쓰기로" : "👁 보기 전용"}</button>
              <div className="hm tonepick" title="화면 색">색 {[["base", "기본"], ["gyul", "귤"], ["ink", "먹"], ["night", "밤"]].map(([k, l]) => <button key={k} className={"hm-chip" + ((k === "night" ? dark : !dark && tone === k) ? " on" : "")} style={{ textDecoration: "none" }} onClick={(e) => { e.stopPropagation(); pickTone(k); }}>{l}</button>)}</div>
              <button className="hm" onClick={() => tidyFoldGaps()} title="접기와 접기 사이 빈 줄을 모두 없애 붙임 · 필요하면 접기 오른쪽 끝을 눌러 줄 열기">⇕ 접기 사이 빈 줄 붙이기</button>
              <button className="hm" onClick={() => setScopedMain(!scopedMain)} title="##태그는 2번째 탭, ###태그는 3번째 탭 전용. 1번 탭에서도 보일지">{scopedMain ? "☑" : "☐"} ##·### 탭 전용 태그 1번 탭에서도 보기</button>
              <span className="hm-row"><span className="hm-k">⊟ 다 접기/펴기</span><button className="gbtn" onClick={() => foldAllBlocks("block")}>블럭</button><button className="gbtn" onClick={() => foldAllBlocks("scrap")}>📎 접기</button><button className="gbtn" onClick={() => foldAllBlocks("all")}>둘 다</button></span>
              <button className="hm mobile-only" onClick={() => setMobileSplit((v) => !v)} title="좌우 동시배치 ↔ 서랍">{mobileSplit ? "⿻ 패널 서랍으로" : "⿴ 패널 나란히"}</button>
              <button className="hm" onClick={() => setShowCheat(true)} title="마크다운 설명">? 쓰는 법</button>
            </div>
          </div>}
          <input ref={fileRef} type="file" accept=".md,.txt,.json" onChange={onFile} style={{ display: "none" }} />
        </div>
      </header>

      {!viewOnly && !arcMain && viewMode === "flow" && <div className="app-chrome app-fmtbar" style={ST.fmtbar} onMouseDown={(e) => e.preventDefault()}>
        <button className="fbtn" {...holdRepeat(undo)} title="실행취소 ⌘Z · 길게 누르면 연속">↶</button>
        <button className="fbtn" {...holdRepeat(redo)} title="다시실행 ⌘⇧Z · 길게 누르면 연속">↷</button>
        <span style={ST.div} />
        <button className="fbtn tooltoggle" onClick={() => setToolsOpen((v) => !v)} title={toolsOpen ? "도구줄 접기" : "도구줄 펼치기"}>{toolsOpen ? "도구 ▴" : "도구 ▾"}</button>
        {toolsOpen && <>
        <span style={ST.div} />
        <button className="fbtn" style={{ fontWeight: 800 }} onClick={() => execFmt("bold")} title="굵게 ⌘B">B</button>
        <button className="fbtn" style={{ fontStyle: "italic" }} onClick={() => execFmt("italic")} title="이탤릭 ⌘I">I</button>
        <button className="fbtn" style={{ textDecoration: "underline" }} onClick={() => execFmt("underline")} title="밑줄 ⌘U">U</button>
        <button className="fbtn" style={{ textDecoration: "line-through" }} onClick={() => execFmt("strikeThrough")} title="취소선">S</button>
        <span style={ST.div} />
        <span style={ST.fLabel}>형광</span>
        {HL.map((s) => <button key={s} className="swatch" data-hl={s} onClick={() => wrapSlot("data-hl", s)} title={hlNames[s] ? `${hlNames[s]} (${HL_NAME[s]})` : HL_NAME[s]} />)}
        <span style={ST.div} />
        <span style={ST.fLabel}>글씨색</span>
        {FC.map((s) => <button key={s} className="swatch fcw" data-fc={s} onClick={() => wrapSlot("data-fc", s)} title={FC_NAME[s]}>가</button>)}
        <span style={ST.div} />
        <button className="fbtn clr" onClick={clearFmt} title="서식 지우기">✕서식</button>
        </>}
      </div>}

      {viewOnly && !arcMain && <div className="app-chrome viewonly-bar"><span>👁 보기 전용 — 눌러도 키보드 안 떠요 (칩·김칠·링크·접기는 그대로 눌러져요)</span><button className="gbtn primary" onClick={() => setViewOnly(false)}>✎ 쓰기</button></div>}
      {toolsOpen && !viewOnly && !arcMain && viewMode === "flow" && !insOpen && <div className="app-chrome app-anchbar ins-folded" style={ST.anchbar}><button className="abtn ins-tog" onMouseDown={(e) => e.preventDefault()} onClick={() => setInsOpen(true)} title="넣기 줄 펼치기">＋ 넣기 ▸</button></div>}
      {toolsOpen && !viewOnly && !arcMain && viewMode === "flow" && insOpen && <div className="app-chrome app-anchbar" style={ST.anchbar} onMouseDown={(e) => { if (e.target.tagName === "BUTTON") e.preventDefault(); }} onPointerOver={placeDropMenu} onPointerDown={placeDropMenu} onClick={toggleDropMenu}>
        <button className="abtn ins-tog" onClick={() => setInsOpen(false)} title="넣기 줄 접기">◂</button>
        {/* 기록: 시간·체크 */}
        <div className="drop">
          <button className="abtn" title="타임스탬프 · 기간 · 무드">◷ 시간 ▾</button>
          <div className="menu">
            <div className="menu-h">시간 기록</div>
            <button className="menu-i" onClick={actSched}>📅 일정 <span className="menu-k">이 줄을 캘린더에</span></button>
            <button className="menu-i" onClick={actTs}>◷ 타임스탬프 <span className="menu-k">지금 시각</span></button>
            <button className="menu-i" onClick={actPeriod}>⬚ 기간 <span className="menu-k">시작일~종료일</span></button>
            <div className="menu-h">그날 기분</div>
            <button className="menu-i" onClick={actMood}>☺ 무드</button>
          </div>
        </div>
        <div className="drop">
          <button className="abtn" title="체크 · 넘기기">☐ 체크 ▾</button>
          <div className="menu">
            <button className="menu-i" onClick={() => actCheck()}>☐ 할 일 넣기</button>
            <button className="menu-i ck-sub" onClick={() => actCheck("buy")}>◇ 살 것 <span className="menu-k">안 당겨짐</span></button>
            <button className="menu-i ck-sub" onClick={() => actCheck("o")}>○ 동그라미 <span className="menu-k">뜻은 자유</span></button>
            <button className="menu-i" onMouseDown={(e) => e.preventDefault()} onClick={() => { const sl = window.getSelection(); const n0 = sl?.anchorNode; if (!n0 || !ed.current?.contains(n0)) { flash("메모 달 체크 줄에 커서를 두세요"); return; } const r = sl.getRangeAt(0); const ln = r.startContainer.nodeType === 1 ? r.startContainer.childNodes[r.startOffset] || r.startContainer : r.startContainer; let x = ln; let found = null; for (let k = 0; k < 40 && x && !found; k++) { if (x.nodeType === 1 && x.matches?.('[data-anchor="check"]')) found = x; else if (x.nodeType === 1 && x.querySelector?.('[data-anchor="check"]') && x !== ed.current) found = x.querySelector('[data-anchor="check"]'); if (found) break; if (x.nodeType === 1 && x.tagName === "BR") break; x = x.previousSibling || (x.parentNode !== ed.current ? x.parentNode : null); } if (!found) { flash("이 줄엔 체크가 없어요"); return; } editCkNote(found.getAttribute("data-id")); }}>✎ 이 줄 체크에 메모 <span className="menu-k">완료 전·후 모두 · 오른쪽에 보임</span></button>
            <button className="menu-i" onClick={() => { const ids = [...(ed.current?.querySelectorAll('[data-anchor="check"]') || [])].filter((c) => c.getAttribute("data-ck") !== "buy" && c.getAttribute("data-done") !== "1" && !c.getAttribute("data-moved") && !c.closest('[data-locked="1"]')).map((c) => c.getAttribute("data-id")); if (!ids.length) flash("넘길 체크 없음"); else migrateChecks(ids); }}>⟲ 못 끝낸 것 지금 당기기 <span className="menu-k">줄째로</span></button>
            <div className="menu-h">날마다 당길 종류</div>
            <div className="menu-i ck-kindrow" role="group" aria-label="날마다 당길 종류">{CK_KINDS.map(([k, g, n]) => <button key={k || "t"} className={"chipbtn" + (carryKinds[k] ? " on" : "")} aria-pressed={!!carryKinds[k]} onClick={(e) => { e.stopPropagation(); setCarryKind(k); }}>{g} {n}</button>)}</div>
            <div className="menu-h">날짜가 바뀌면 못 끝낸 체크를</div>
            {[["ask", "물어보기"], ["auto", "자동으로 당기기"], ["off", "그냥 두기"]].map(([k, l]) => <button key={k} className="menu-i" onClick={() => setCarryMode(k)}>{carryMode === k ? "◉" : "○"} {l}</button>)}
          </div>
        </div>
        <span style={ST.div} />
        {/* 구조: 묶기·접기·가리기, 선 */}
        <div className="drop">
          <button className="abtn" title="블럭 · 접기 · 김칠">▤ 묶기 ▾</button>
          <div className="menu">
            <div className="menu-h">고른 글을 (안 고르면 빈 칸으로)</div>
            <button className="menu-i" onClick={actBlock}>▤ 블럭 <span className="menu-k">이름·대안 붙는 묶음</span></button>
            <button className="menu-i" onClick={actFoldBox}>📎 접기 상자 <span className="menu-k">제목만 보이게</span></button>
            <button className="menu-i" onClick={actTable}>▦ 표 <span className="menu-k">표 안에서 누르면 줄·칸 편집</span></button>
            <button className="menu-i" onClick={() => actList("ul")}>• 불릿 <span className="menu-k">줄 맨 앞 · 여러 줄 고르면 한꺼번에</span></button>
            <button className="menu-i" onClick={() => actList("ol")}>1. 번호 목록 <span className="menu-k">한 번 더 누르면 떼기</span></button>
            <button className="menu-i" onClick={() => actList("q")}>▍ 인용 <span className="menu-k">줄 맨 앞</span></button>
            <button className="menu-i" onClick={() => actList("code")}>` 코드 <span className="menu-k">고른 글자를 코드 글씨로</span></button>
            <button className="menu-i" onClick={() => actList("ck")}>☐ 체크 목록 <span className="menu-k">고른 줄마다 체크 · 다시 누르면 떼기</span></button>
            <button className="menu-i" onClick={() => actList("ck", "buy")}>◇ 살 것 <span className="menu-k">날마다 안 당겨짐 · 📌 살 것에 모음</span></button>
            <button className="menu-i" onClick={() => actList("ck", "o")}>○ 동그라미 <span className="menu-k">뜻은 마음대로 · 할 일처럼 이월</span></button>
            <button className="menu-i" onClick={() => indentLines(1)}>→ 들여쓰기 <span className="menu-k">불릿은 한 단계 안으로 · 여러 줄 가능</span></button>
            <button className="menu-i" onClick={() => indentLines(-1)}>← 내어쓰기</button>
            <button className="menu-i" onClick={actKimchil}>▮ 김칠 <span className="menu-k">눌러야 보임 · ||글||</span></button>
            <button className="menu-i" onClick={actCapsule}>⏳ 시간 쪽지 <span className="menu-k">그날까지 잠김 · ⏳날짜||글||</span></button>
          </div>
        </div>
        <div className="drop">
          <button className="abtn" title="가로 구분선">— 구분선 ▾</button>
          <div className="menu">
            <div className="menu-h">선 넣기 (또는 줄에 쓰고 엔터)</div>
            <button className="menu-i" onClick={() => insertDivider("dashed")}>┄┄┄  점선 · 요소 하나 <span className="menu-k">***</span></button>
            <button className="menu-i" onClick={() => insertDivider("bold")}>━━━  중요선 · 큰 구획 <span className="menu-k">___ 이름</span></button>
            <button className="menu-i" onClick={() => insertDivider("wave")}>〰〰  물결선 · 작업중 <span className="menu-k">- - -</span></button>
            <button className="menu-i" onClick={() => insertDivider("solid")}>───  실선 <span className="menu-k">---</span></button>
            <div className="menu-h">설정</div>
            <button className="menu-i" onClick={() => setLineTime((v) => !v)}>{lineTime ? "☑" : "☐"} 선을 넣을 때 시각도 기록</button>
            <button className="menu-i" onClick={() => setDateBoundary((v) => !v)}>{dateBoundary ? "☑" : "☐"} 자정이 지나면 날짜선 자동</button>
          </div>
        </div>
        <span style={ST.div} />
        {/* 분류: 태그·사람·표식·링크 */}
        <div className="drop">
          <button className="abtn" title="태그 (기존 재사용 또는 새로)"># 태그 ▾</button>
          <div className="menu">
            <div className="menu-h">기존 태그 넣기 (구간 선택 시 감싸기)</div>
            {tagList.length === 0 && <div className="menu-e">아직 태그 없음</div>}
            {tagList.slice(0, 12).map(([label]) => {
              const [bg, fg] = colorOf(label);
              return <button key={label} className="menu-i" onClick={() => insertTag(label)}><span className="rl-pill" style={{ background: bg, color: fg }}>#{label}</span></button>;
            })}
            <button className="menu-i" style={{ borderTop: "1px solid var(--line)", color: "var(--accent)" }} onClick={actTag}>+ 새 태그…</button>
          </div>
        </div>
        <div className="drop">
          <button className="abtn">@ 사람 ▾</button>
          <div className="menu">
            <div className="menu-h">태깅 (구간 선택 후)</div>
            {people.length === 0 && <div className="menu-e">등록된 사람 없음</div>}
            {people.filter((p) => visTab(p.vis)).map((p) => (
              <button key={p.id} className="menu-i" onClick={() => actPerson(p)}>
                <span className={p.kind === "real" ? "kreal" : "kfic"}>{p.kind === "real" ? "@" : "@@"}</span>{p.name}
              </button>
            ))}
            <div className="menu-d" />
            <button className="menu-i add" onClick={() => setPersonEditor({ id: uid(), kind: "real", name: "", fields: {} })}>+ 사람 @</button>
            <button className="menu-i add" onClick={() => setPersonEditor({ id: uid(), kind: "fic", name: "", fields: {} })}>+ 안사람 @@</button>
          </div>
        </div>
        <div className="drop">
          <button className="abtn" title="북마크 · 줄 앞 표식">✦ 표식 ▾</button>
          <div className="menu">
            <div className="menu-h">줄 맨 앞에 붙는 표식</div>
            {Object.entries(SIG).map(([k, s]) => <button key={k} className="menu-i" onClick={() => actSig(k)}><span style={{ color: s.color, fontWeight: 800, width: 16, display: "inline-block" }}>{s.g}</span> {s.name}</button>)}
            <div className="menu-h">찾아오기 쉽게</div>
            <button className="menu-i" onClick={actBookmark}>★ 북마크</button>
          </div>
        </div>
        <button className="abtn" onClick={actLink}>🔗 링크</button>
        <span style={ST.div} />
        {/* 도구: 템플릿·주사위 */}
        <div className="drop">
          <button className="abtn" title="템플릿 꽂기/저장">▢ 템플릿 ▾</button>
          <div className="menu">
            <div className="menu-h">템플릿 꽂기</div>
            {BUILTIN_TPL.map((t) => <button key={t.id} className="menu-i" onClick={() => insertTemplate(t)}>＋ {t.name}</button>)}
            {templates.length > 0 && <div className="menu-h">내 템플릿</div>}
            {templates.map((t) => <button key={t.id} className="menu-i tpl-i"><span onClick={() => insertTemplate(t)} style={{ flex: 1, textAlign: "left" }}>＋ {t.name}</span><span className="tpl-act" onClick={(e) => { e.stopPropagation(); openTplEdit(t); }} title="이름·내용 수정">✎ 수정</span><span className="tpl-act del" onClick={(e) => { e.stopPropagation(); if (window.confirm(`템플릿 "${t.name}" 지울까요?`)) { deleteTemplate(t.id); flash("템플릿 삭제됨"); } }} title="삭제">🗑 삭제</span></button>)}
            <div className="menu-h">만들기</div>
            <button className="menu-i" onClick={saveTemplateFromSelection}>⌯ 선택 영역을 템플릿으로 저장</button>
          </div>
        </div>
        <div className="drop">
          <button className="abtn" title="주사위 굴리기">🎲 주사위 ▾</button>
          <div className="menu">
            <div className="menu-h">굴리기 (또는 `주사위 N` 입력)</div>
            {[["6", "d6"], ["20", "d20"], ["100", "d100"], ["홀짝", "홀짝"]].map(([v, l]) => <button key={v} className="menu-i" onClick={() => insertDice(v)}>🎲 {l}</button>)}
            <button className="menu-i" onClick={() => { const v = window.prompt("몇 면 주사위? (2 이상, 홀짝도 가능)", "6"); if (!v) return; const sd = v.trim() === "홀짝" ? "홀짝" : v.trim(); if (sd !== "홀짝" && !/^\d+$/.test(sd)) return; const c = window.prompt("몇 번 던질까요?", "1"); if (c === null) return; const n = Math.min(20, Math.max(1, parseInt(c, 10) || 1)); insertDiceN(sd, n); }}>🎲 직접 정하기… <span className="menu-k">면 수 · 횟수</span></button>
            <div className="menu-e">바로 위에 1~N 번호 줄이 있으면 뽑힌 선택지가 같이 보여요</div>
          </div>
        </div>
      </div>}

      <div style={ST.main} id="mm-main">
        {sideOpen && <div className="side-backdrop" onClick={() => setSideOpen(false)} />}
        <div className="edwrap" style={{ ...ST.edWrap, flexBasis: `${split * 100}%` }}>
          {syncNote && <div className="backup-nag"><span>{syncNote.msg}</span><span className="save-err-btns">{syncNote.kind === "conflict" && <button className="gbtn" onClick={() => { setSyncNote(null); setShowHistory(true); }}>보러 가기</button>}<button className="gbtn" onClick={() => setSyncNote(null)}>확인</button></span></div>}
          {trashToast && <div className="save-err" role="alert"><span>🗑 블럭 「{trashToast.items.map((g) => g.label && !/^Block_\d/.test(g.label) ? g.label : g.title).join("」, 「")}」이(가) 통째로 사라졌어요. 일부러 지운 거면 그냥 두세요.</span><span className="save-err-btns"><button className="gbtn primary" onClick={() => { trashToast.items.forEach((g) => reviveBlock({ ...g, at: trashToast.at })); setTrashToast(null); }}>↻ 되살리기</button><button className="gbtn" onClick={() => setTrashToast(null)}>지운 거 맞아요</button></span></div>}
          {hlTip && (() => { const el = ed.current?.querySelector(`[data-hl][data-id="${hlTip.id}"]`); const rc = el?.getBoundingClientRect(); if (!rc || rc.bottom < 0 || rc.top > window.innerHeight) return null; return <button className="hl-tip" style={{ left: hlTip.x, top: Math.max(4, rc.top - 36) }} onMouseDown={(e) => e.preventDefault()} onClick={() => { const id = hlTip.id; setHlTip(null); openHlEditor(id); }}>✎ 형광 메모</button>; })()}
          {resBack && <div className="res-back"><button className="gbtn" onClick={() => { if (ed.current) ed.current.scrollTop = resBack.y; setResBack(null); }}>↩ {resBack.from} 쓴 자리로</button><button className="gbtn" onClick={() => setResBack(null)}>✕</button></div>}
          {otherTab && <div className="save-err" role="alert"><span>⚠ 이 메모가 다른 탭(창)에서도 열려 있어요. 양쪽에서 쓰면 나중에 저장한 쪽이 덮어써요 — 한쪽은 닫아주세요.</span><span className="save-err-btns"><button className="gbtn" onClick={() => setOtherTab(false)}>알겠어요</button></span></div>}
          {emptyStart && <div className="backup-nag"><span>📂 비어 있는 새 저장소예요. 새 버전 파일을 처음 연 거라면, 예전 파일의 백업(.json/.md)을 불러오면 그대로 이어져요.</span><span className="save-err-btns"><button className="gbtn primary" onClick={() => { setEmptyStart(false); fileRef.current?.click(); }}>불러오기</button><button className="gbtn" onClick={() => setEmptyStart(false)}>새로 시작</button></span></div>}
          {saveErr && (
            <div className="save-err" role="alert">
              <b>⚠ 저장 실패</b> <span>방금 쓴 내용이 저장되지 않았을 수 있어요 ({saveErr.msg}). 지금 백업해 두세요.</span>
              <span className="save-err-btns"><button className="gbtn" onClick={() => backupBundle()}>⤓ 지금 백업</button><button className="gbtn" onClick={() => doSave()}>다시 저장</button></span>
            </div>
          )}
          {nagOn && !nagHidden && (
            <div className="nagline">
              <span className="nagdot" /><span style={{ flex: 1 }}>{lastBackup ? `마지막 백업 ${Math.floor((Date.now() - new Date(lastBackup.replace(" ", "T")).getTime()) / 864e5)}일 전` : "백업한 적 없음"}</span>
              <button className="naglink" onClick={() => backupBundle()}>지금 백업</button><button className="nagx" onClick={() => setNagHidden(true)} aria-label="닫기" title="나중에 (⋯ 위 점은 남아요)">✕</button>
            </div>
          )}
          {carryAsk && (
            <div className="backup-nag carry-ask">
              {(() => { const sel = carryAsk.ids.filter((id) => carryAsk.pick[carryAsk.kindOf?.[id] || ""]); const cnt = (k) => carryAsk.ids.filter((id) => (carryAsk.kindOf?.[id] || "") === k).length; return <>
              <span>☐ 어제까지 못 끝낸 체크 — 오늘로 당길까요? <span style={{ color: "var(--muted)" }}>(앞뒤 태그째로, 원래 자리는 ▷)</span></span>
              <span className="carry-kinds">{CK_KINDS.filter(([k]) => cnt(k)).map(([k, g, nm]) => <button key={k || "t"} className={"chipbtn" + (carryAsk.pick[k] ? " on" : "")} aria-pressed={!!carryAsk.pick[k]} onClick={() => setCarryAsk((c) => ({ ...c, pick: { ...c.pick, [k]: !c.pick[k] } }))}>{g} {nm} {cnt(k)}</button>)}</span>
              <span className="save-err-btns"><button className="gbtn primary" disabled={!sel.length} onClick={() => { maybeDaybreak(); migrateChecks(sel, { auto: true }); carryDone(); }}>⟲ 당기기 {sel.length}</button><button className="gbtn" disabled={!sel.length} onClick={() => { if (dropChecks(sel)) carryDone(); }} title="끌올 대신 이 날짜에 버림 · 사유 적기">✕ 폐기 {sel.length}</button><button className="gbtn" onClick={carryDone}>오늘은 그냥</button><button className="gbtn" onClick={() => { setCarryMode("auto"); CK_KINDS.forEach(([k]) => { if (!!carryKinds[k] !== !!carryAsk.pick[k]) setCarryKind(k); }); maybeDaybreak(); migrateChecks(sel, { auto: true }); carryDone(); }} title="지금 고른 종류로 앞으로 자동">앞으로 자동</button></span>
              </>; })()}
            </div>
          )}
            {Object.keys(tagFilter).length > 0 && <div className="tfbar">🔎 필터 {Object.entries(tagFilter).map(([t, m]) => <button key={t} className={"chipbtn on"} onClick={() => cycleTF(t)}>{m === "hide" ? "⊘" : "◉"} {t[0] === "@" ? t : "#" + t}</button>)}{Object.values(tagFilter).filter((m) => m === "only").length > 1 && <button className="chipbtn" onClick={() => setTfAll(!tfAll)} title="◉ 여러 개일 때: 하나라도 붙은 것 / 모두 붙은 것">{tfAll ? "모두 붙은 것만" : "하나라도 붙은 것"}</button>}<button className="gbtn" onClick={() => setTagFilter({})}>✕ 해제</button></div>}
          {!viewOnly && capOn && <div className="capturebar">
            <span className="capture-ic">📥</span>
            <input className="capture-in" value={capture} onChange={(e) => setCapture(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && !e.isComposing) { e.preventDefault(); commitCapture(); } }} placeholder="빠른 캡처 — 일단 쏟기 (Enter로 맨 위에)" />
            {capture.trim() && tabs.list.length > 1 && <select className="capture-tab" value={capTab || tabs.active} onChange={(e) => setCapTab(e.target.value)} title="어느 탭으로">{tabs.list.map((t) => <option key={t.id} value={t.id}>{t.icon} {t.name}</option>)}</select>}
            {capture.trim() && <button className="capture-go" onClick={commitCapture}>↑ 쏟기</button>}
          </div>}
          {findOpen && (
            <div className="findwrap">
              <div className="findbar">
                <button className="findbtn" onClick={() => setShowReplace((v) => !v)} title="바꾸기 열기/닫기">{showReplace ? "▾" : "▸"}</button>
                <input autoFocus className="findin" placeholder="본문 검색…" value={findQ}
                  onChange={(e) => setFindQ(e.target.value)}
                  onKeyDown={(e) => { if (e.key === "Enter") findNext(e.shiftKey); if (e.key === "Escape") setFindOpen(false); }} />
                {findInfo.total > 0 && <span className="findcount">{findInfo.total}건</span>}
                <button className="findbtn" onClick={() => findNext(true)} title="이전">↑</button>
                <button className="findbtn" onClick={() => findNext(false)} title="다음">↓</button>
                <button className="findbtn" onClick={() => setFindOpen(false)}>✕</button>
              </div>
              {showReplace && (
                <div className="findbar">
                  <span style={{ width: 22 }} />
                  <input className="findin" placeholder="바꿀 내용…" value={replaceQ}
                    onChange={(e) => setReplaceQ(e.target.value)}
                    onKeyDown={(e) => { if (e.key === "Enter") replaceOne(); if (e.key === "Escape") setFindOpen(false); }} />
                  <button className="findbtn" onClick={replaceOne} title="하나 바꾸기">바꿈</button>
                  <button className="findbtn" onClick={replaceAll} title="전체 바꾸기">전체</button>
                </div>
              )}
            </div>
          )}
          {pins.length > 0 && <div className={"pinbar" + (pinOpen ? " open" : "")}>
            <button className="pinbar-h" onClick={() => setPinOpen(!pinOpen)} aria-expanded={pinOpen}>📌 고정 {pins.length}개 <span className="pinbar-t">{pinOpen ? "접기 ▴" : pins.map((p) => p.name).join(" · ") + " ▾"}</span></button>
            {pinOpen && <div className="pinbar-l">{pins.map((p) => <div key={p.i} className="pincard"><button className="pincard-h" onClick={() => { const h = pinEls.current[p.i]; if (h?.isConnected) jumpNode(h); }} title="그 자리로 가서 고치기"><b>{p.name}</b>{p.time && <span className="pincard-m">{p.time.slice(5, 16)}</span>}{p.tags.map((t) => <span key={t} className="pincard-m">#{t}</span>)}<span className="pincard-go">↘</span></button>{p.body && <div className="pincard-b">{p.body.split("\n").slice(0, 6).map((ln, k) => <div key={k}>{ln || "\u00a0"}</div>)}</div>}</div>)}</div>}
          </div>}
          {viewMode !== "flow" && ready && !arcMain && <SectionView viewOnly={viewOnly} hlMeta={hlMeta} foldWrap={foldWrap} ed={ed} mode={viewMode} onMode={setViewMode} onEdited={() => { onInput(); }} onGo={(n) => { setViewMode("flow"); setTimeout(() => { if (n?.isConnected) jumpNode(n); }, 80); }} />}
          <div ref={bandsRef} className="secbands" aria-hidden="true" style={viewMode !== "flow" ? { display: "none" } : null} />
          {arcMain && <ArchiveViewer inline key={arcMain._k} arc={arcMain} tabs={tabs.list} board={boardOf(arcMain)} mode={viewMode} onMode={setViewMode} foldWrap={foldWrap} onImport={(html) => { importFromArchive(html, arcMain); setArcMain(null); }} onClose={() => setArcMain(null)} />}
          <div ref={ed} className={"editor" + (viewOnly ? " view-only" : "") + (viewMode !== "flow" || arcMain ? " ed-away" : "")} contentEditable={!viewOnly} suppressContentEditableWarning
            onInput={onInput} onKeyDown={onEditorKeyDown} onBeforeInput={onBeforeInput} onKeyUp={rememberSel} onMouseDown={(e) => { if (e.target.closest?.('[data-anchor="check"]')) e.preventDefault(); }} onMouseUp={(e) => { if (e.target.closest?.('[data-anchor="check"]')) return; rememberSel(e); }} onClick={onEditorClick} onPaste={onPaste} onCopy={(e) => onCopyCut(e, false)} onCut={(e) => onCopyCut(e, true)} onScroll={onEditorScroll}
            onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerCancel={onPointerUp}
            style={{ touchAction: "manipulation" }}
            onContextMenu={(e) => { { const tc = e.target.closest?.("td,th"); if (tc && ed.current?.contains(tc)) { e.preventDefault(); tableCellRef.current = tc; setTableMenu(true); return; } } { const sc = e.target.closest?.(".scrap"); if (sc && e.clientY - sc.getBoundingClientRect().top < 26) { e.preventDefault(); openScrapMenu(sc); return; } } const t = e.target.closest?.("[data-anchor]"); if (t && t.getAttribute("data-anchor") !== "block") { e.preventDefault(); openAnchorMenu(t, { x: e.clientX, y: e.clientY }); return; } const hl = e.target.closest?.("[data-hl]"); if (hl && window.matchMedia?.("(hover: hover)").matches && window.getSelection()?.isCollapsed) { e.preventDefault(); openHlEditor(ensureHlId(hl)); } }}
            data-ph="여기에 뭉쳐 쓰세요. 구간을 드래그해 서식·블럭·태그·북마크·사람을 걸고, 커서 아무 곳에나 타임스탬프·무드를 꽂으면 됩니다. ⌘K 로 어디든 점프." />
          <div ref={dropHintRef} className="drop-hint" style={{ display: "none" }} />
          {bmMarkers.length > 0 && <div className="bm-gutter">
            {bmMarkers.filter((m) => m.vis).map((m) => (
              <button key={m.id} className="bm-dot" style={{ top: m.top }} title={"★ " + m.label + " (탭=이동, 길게=편집)"} {...bmPress(m.id)}>★</button>
            ))}
          </div>}
          <div className="editor-foot">
            <span className={(ed.current?.textContent?.length || 0) > 60000 ? "bigdoc" : ""} title={(ed.current?.textContent?.length || 0) > 60000 ? "글이 많이 길어졌어요 · 느려지면 ⋯ → 🔥불판 갈기(지금까지를 보관하고 새 판)를 추천해요" : ""}>{(ed.current?.textContent?.length || 0) > 60000 ? "⚠ " : ""}{(ed.current?.textContent || "").replace(/[\s\u200B]/g, "").length}자 · {(ed.current?.textContent || "").trim() ? (ed.current.textContent.trim().split(/\s+/).length) : 0}단어</span>
            {sync.status !== "off" && <button className={"foot-btn sync-pill s-" + sync.status} onMouseDown={(e) => e.preventDefault()} onClick={() => setShowSync(true)} title={sync.msg || ""}>{sync.status === "busy" ? "☁ …" : sync.status === "ok" ? "☁ " + (sync.at || "").slice(11, 16) : sync.status === "offline" ? "☁ 쉬는 중" : sync.status === "locked" ? "☁ 잠김" : sync.status === "error" ? "☁ !" : "☁"}</button>}
            <span className="foot-jumps">
              <button className="foot-btn" onMouseDown={(e) => e.preventDefault()} onClick={() => { if (ed.current) ed.current.scrollTop = 0; }} title="맨 위로">⤒</button>
              <button className="foot-btn" onMouseDown={(e) => e.preventDefault()} onClick={() => jumpLastEdit()} title="마지막으로 쓴 곳으로">✎ 쓰던 곳</button>
              <button className="foot-btn" onMouseDown={(e) => e.preventDefault()} onClick={startMoveHere} title="커서 있는 줄(고른 줄들·접기·블럭)을 위아래로 옮기기" aria-label="옮기기">↕</button>
              <button className="foot-btn foot-end" onMouseDown={(e) => e.preventDefault()} onClick={goEnd} title="맨 끝 빈 줄로 (접기·블럭 밖) · 거기서 바로 쓰기">↧ 끝에 쓰기</button>
            </span>
          </div>
        </div>

        {/* 리사이저 */}
        <div className={"resizer" + (splitLocked ? " locked" : "")} onMouseDown={splitLocked ? undefined : onDragStart}>
          <div className="resizer-btns" onMouseDown={(e) => e.stopPropagation()}>
            <button className="rbtn" title="왼쪽 좁게 (3:7)" disabled={splitLocked} onClick={() => setSplit(0.3)}>‹</button>
            <button className="rbtn" title="왼쪽 넓게 (7:3)" disabled={splitLocked} onClick={() => setSplit(0.7)}>›</button>
            <button className="rbtn" title="기본 5:5" disabled={splitLocked} onClick={() => setSplit(0.5)}>⊟</button>
            <button className={"rbtn" + (splitLocked ? " on" : "")} title={splitLocked ? "폭 고정 켜짐 (탭하여 해제)" : "폭 고정"} onClick={() => setSplitLocked((v) => !v)}>{splitLocked ? "■" : "□"}</button>
          </div>
        </div>

        <aside style={{ ...ST.side, flexBasis: `${(1 - split) * 100}%` }} className={"side-narrow" + (sideOpen ? " open" : "")}>
          <div style={ST.tabs}>
            {panelTabs.map(([k, l]) => <button key={k} className={"ptab" + (panel === k ? " on" : "")} onClick={() => setPanel(k)}>{l}</button>)}
          </div>
          <div style={ST.sideScroll}>
            {/* 아웃라인: 블럭·북마크 문서 순서 목차 */}
            {panel === "outline" && (
              <div style={ST.blk}>
                <div style={ST.blkH}>아웃라인 · 문서 순서</div>
                {outlineItems.length === 0 && <div style={ST.empty}>블럭·북마크를 만들면<br />여기 목차로 모여요.</div>}
                <div className="outline">
                  {outlineItems.map((a) => (
                    <button key={a.id} className={"outline-i outline-" + a.type} onClick={() => jump(a.id)}>
                      <span className="outline-m">{a.type === "block" ? "▤" : "★"}</span>
                      <span className="outline-body">
                        <span className="outline-t">{a.type === "block" ? (a.title || a.label) : a.label}{a.type === "block" && (a.desc || blockMeta[a.label]?.desc) && <span className="outline-d"> — {a.desc || blockMeta[a.label].desc}</span>}</span>
                        <span className="outline-s">{a.snippet}</span>
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* 태그 패널: 뭉치고 인라인 펼치기 */}
            {(panel === "all" || panel === "tag") && index.some((a) => a.type === "sig") && (
              <div style={ST.blk}>
                <div style={ST.blkH}>표식 · 눌러서 모아보기</div>
                <div style={{ display: "flex", flexWrap: "wrap", gap: 4, padding: "2px 0 6px" }}>
                  {Object.entries(SIG).map(([k, v]) => { const n = index.filter((a) => a.type === "sig" && a.label === v.name).length; if (!n) return null; return <button key={k} className="chipbtn" onClick={() => setCollect({ type: "sig", label: v.name })}><span style={{ color: v.color, fontWeight: 800 }}>{v.g}</span> {v.name} <span style={{ opacity: 0.6 }}>{n}</span></button>; })}
                </div>
              </div>
            )}
            {(panel === "all" || panel === "tag") && tagList.length > 0 && (
              <div style={ST.blk}>
                <div style={{ ...ST.blkH, display: "flex", alignItems: "center", gap: 4 }}><span style={{ marginRight: "auto" }}>태그 · 펼쳐서 위치 보기</span><button className="chipbtn" style={{ fontSize: 10.5, padding: "1px 6px" }} onClick={() => setShowMerge(true)} title="태그 여러 개를 하나로">🔀 합치기</button></div>
                {tagList.length > 15 && <div className="cpick-row" style={{ margin: "0 0 6px" }}><input className="pein cpick-q" value={sideTagQ} onChange={(e) => setSideTagQ(e.target.value)} placeholder="태그 찾기" aria-label="태그 찾기" /><span className="cpick-k">{tagList.length}개</span></div>}
                <div className="taglist">
                  {(() => { const q = sideTagQ.trim().toLowerCase().replace(/^#/, ""); const L = q ? tagList.filter(([l]) => l.toLowerCase().includes(q)) : sideTagAll ? tagList : tagList.slice(0, 15); return L; })().map(([label, count]) => {
                    const [bg, fg] = colorOf(label);
                    const key = "tag:" + label;
                    const open = expanded[key];
                    const items = [...index.filter((a) => a.type === "tag" && a.label === label), ...noteTagItems.filter((a) => a.type === "tag" && a.label === label)];
                    return (
                      <div key={label} className="tagitem">
                        <div className="tagrow">
                          <button className="tfbtn" style={{ opacity: 0.6 }} title="이름 바꾸기 · 다른 태그로 덮어쓰기 · 보이는 탭 · 지우기" onClick={() => setTagEdit(label)}>✎</button>
                          <button className="tfbtn" title={`#${label} 모아서 내보내기`} aria-label={`#${label} 내보내기`} onClick={() => openMerged({ type: "tag", label }, null)}>⤓</button>
                          <button className={"tfbtn" + (tagFilter[label] ? " " + tagFilter[label] : "")} title="보기 → 숨김 → 이것만" onClick={() => cycleTF(label)}>{tagFilter[label] === "hide" ? "⊘" : tagFilter[label] === "only" ? "◉" : "👁"}</button>
                          <button className="taglabel" style={{ background: bg, color: fg }} onClick={() => setExpanded((e) => ({ ...e, [key]: !e[key] }))}>
                            <span className="tgcaret">{open ? "▼" : "▶"}</span># {label} <span className="tct" title={arcTags[label] ? `지금 판 ${count - arcTags[label].length} + 지난 판 ${arcTags[label].length}` : ""}>{count}</span>
                          </button>
                          <button className="tagmore" onClick={() => setCollect({ type: "tag", label })} title="청크 리스트(저장·복사)">⋯</button>
                        </div>
                        {open && (
                          <div className="taginner">
                            {(tagMeta[label]?.relations?.length > 0) && (
                              <div className="rel-tags">{tagMeta[label].relations.map((r) => (
                                <button key={r.tag} className="rel-chip" onClick={() => setExpanded((e) => ({ ...e, ["tag:" + r.tag]: true }))}>{r.kind === "동등" ? "↔" : r.kind === "상위" ? "▲" : "▼"} #{r.tag}</button>
                              ))}</div>
                            )}
                            {items.map((a) => (
                              <button key={a.id} className="taginner-i brd-now" onClick={() => { if (arcMain) setArcMain(null); setTimeout(() => jump(a.id), arcMain ? 60 : 0); }}>
                                <span className="brd-tag now">● {curBoard}</span>
                                <span className="colnum">#{a.order}</span>
                                <span className="taginner-ctx">{(a.type === "tag" || a.type === "person") ? (a.context || a.note || a.snippet) : (a.note || a.context || a.snippet)}{a.blockLabel && <span className="colblk"> ▤{a.blockLabel}</span>}{a.co?.length > 0 && <span className="tagco">{a.co.map((t) => "#" + t).join(" ")}</span>}{a.when && <span className="tagwhen">{a.when}</span>}</span>
                              </button>
                            ))}
                            {(arcTags[label] || []).map((x, i) => (
                              <button key={"arc" + i} className="taginner-i brd-old" onClick={() => openArchive(x.arc.id, x.text)}>
                                <span className="brd-tag old">🗄 {boardOf(x.arc)}</span>
                                <span className="taginner-ctx">{x.text}{x.when && <span className="tagwhen">{x.when}</span>}</span>
                              </button>
                            ))}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
                {!sideTagQ.trim() && tagList.length > 15 && <button className="chipbtn" style={{ marginTop: 6 }} onClick={() => setSideTagAll(!sideTagAll)}>{sideTagAll ? "줄이기 ▴" : `태그 전체 ${tagList.length}개 보기 ▾`}</button>}
              </div>
            )}

            {(panel === "all" || panel === "ts") && index.some((a) => a.type === "ts" && a.role !== "close") && (
              <div style={ST.blk}>
                <div style={ST.blkH}>타임스탬프 · 시간순</div>
                <div className="taginner" style={{ margin: 0, borderLeft: "none", paddingLeft: 0 }}>
                  {index.filter((a) => a.type === "ts" && a.role !== "close").map((a) => {
                    const el = ed.current?.querySelector(`[data-id="${a.id}"]`);
                    const end = el?.getAttribute("data-end");
                    return (
                      <button key={a.id} className="taginner-i" onClick={() => jump(a.id)}>
                        <span className="tschip">◷ {a.label}{end && <span style={{ color: "var(--muted)" }}> ~ {end}</span>}</span>
                        <span className="taginner-ctx" style={{ color: "var(--muted)", fontSize: 11.5 }}>{a.note || a.context}{a.blockLabel && <span className="colblk"> ▤{a.blockLabel}</span>}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {(panel === "all" || panel === "mood") && index.some((a) => a.type === "mood") && (
              <div style={ST.blk}>
                <div style={ST.blkH}>무드 <button className="mini-btn" onClick={() => setShowCal(true)}>📅 캘린더</button></div>
                <div className="moodfreq">
                  {moodFreq.map(([label, c]) => (
                    <span key={label} className="moodpill">{label} <span className="tct">×{c}</span></span>
                  ))}
                </div>
              </div>
            )}

            {panel === "all" && backlinks.length > 0 && (
              <div style={ST.blk}>
                <div style={ST.blkH}>백링크 · 여러 곳 참조</div>
                {backlinks.map(([key, list]) => {
                  const [t, label] = key.split(":");
                  return (
                    <div key={key} className="blrow">
                      <span className="bltxt">{TYPE[t].mark} {label}</span>
                      <span className="bljs">{list.map((a, i) => <button key={a.id} className="blj" onClick={() => jump(a.id)}>{i + 1}</button>)}</span>
                    </div>
                  );
                })}
              </div>
            )}

            {(panel === "all" || panel === "person") && people.length > 0 && (
              <div style={ST.blk}>
                <div style={ST.blkH}>사람 · 안사람</div>
                {people.filter((p) => visTab(p.vis)).map((p) => {
                  const [bg, fg] = colorOf(p.name || p.id);
                  const key = "person:" + p.name;
                  const open = expanded[key];
                  const items = index.filter((a) => a.type === "person" && a.label === p.name);
                  return (
                    <div key={p.id} className="pcard">
                      <div className="pctop">
                        <button className="tfbtn" title={`@${p.name} 모아서 내보내기`} aria-label={`@${p.name} 내보내기`} onClick={() => openMerged({ type: "person", label: p.name, kind: p.kind }, null)}>⤓</button>
                        <button className={"tfbtn" + (tagFilter["@" + p.name] ? " " + tagFilter["@" + p.name] : "")} title="보기 → 숨김 → 이것만" onClick={() => cycleTF("@" + p.name)}>{tagFilter["@" + p.name] === "hide" ? "⊘" : tagFilter["@" + p.name] === "only" ? "◉" : "👁"}</button>
                        <button className="plabel" style={{ background: bg, color: fg }} onClick={() => setExpanded((e) => ({ ...e, [key]: !e[key] }))}>
                          <span className="tgcaret">{open ? "▼" : "▶"}</span>{p.kind === "real" ? "@" : "@@"}{p.name || "(이름없음)"} <span className="tct">{personMentions[p.name] || 0}</span>
                        </button>
                        <span className="pcbtn">
                          <button onClick={() => setPersonEditor({ ...p })} title="편집">✎</button>
                          <button onClick={() => exportPerson(p)} title="이 사람만 내보내기">⭳</button>
                          <button onClick={() => delPerson(p.id)} title="삭제">×</button>
                        </span>
                      </div>
                      {Object.entries(p.fields || {}).filter(([, v]) => v).map(([k, v]) => <div key={k} className="pcf"><b>{k}</b> {v}</div>)}
                      {open && (
                        <div className="taginner" style={{ marginTop: 6 }}>
                          {items.length === 0 && <div className="pcf" style={{ opacity: .6 }}>본문 언급 없음</div>}
                          {items.map((a) => (
                            <button key={a.id} className="taginner-i" onClick={() => jump(a.id)}>
                              <span className="colnum">#{a.order}</span>
                              <span className="taginner-ctx">{(a.type === "tag" || a.type === "person") ? (a.context || a.note || a.snippet) : (a.note || a.context || a.snippet)}{a.blockLabel && <span className="colblk"> ▤{a.blockLabel}</span>}{a.co?.length > 0 && <span className="tagco">{a.co.map((t) => "#" + t).join(" ")}</span>}{a.when && <span className="tagwhen">{a.when}</span>}</span>
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}

            {/* 앵커 리스트 (아웃라인 탭에선 숨김) */}
            {panel !== "outline" && <div>
              {shown.length === 0 && <div style={ST.empty}>아직 없어요.<br />구간을 선택하고 위 버튼을 눌러보세요.</div>}
              {shown.map((a) => {
                if (a.type === "mood") {
                  return (
                    <div key={a.id} className="arow" onClick={() => jump(a.id)}>
                      <span className="amk" style={{ color: a.scale ? MOOD_SCALE[a.scale].color : "var(--muted)" }}>●</span>
                      <span className="abody">
                        <span className="asn" style={{ fontSize: 11 }}>{a.ts || a.day}</span>
                        <span className="albl">{a.label}{moodMeta[a.id]?.diary && <span className="bdesc"> · 📖</span>}</span>
                        {moodMeta[a.id]?.diary && <span className="asn">{moodMeta[a.id].diary.slice(0, 40)}</span>}
                      </span>
                      <span className="aact">
                        <button onClick={(e) => { e.stopPropagation(); openMoodEdit(a); }} title="무드 수정">✎</button>
                        <button onClick={(e) => { e.stopPropagation(); removeAnchor(a.id); }}>×</button>
                      </span>
                    </div>
                  );
                }
                return (
                <div key={a.id} className="arow" onClick={() => jump(a.id)}>
                  <span className="amk">{TYPE[a.type].mark}</span>
                  <span className="abody">
                    <span className="albl">{a.type === "block" ? (a.title || a.label) : a.label}{a.type === "block" && (a.desc || blockMeta[a.label]?.desc) && <span className="bdesc"> — {a.desc || blockMeta[a.label].desc}</span>}{a.type === "bookmark" && a.ts && <span className="bdesc" style={{ fontWeight: 400 }}> · {a.ts.slice(5)}</span>}</span>
                    {(a.note || (a.snippet && a.snippet !== a.label)) && <span className="asn">{a.note || a.snippet}</span>}
                  </span>
                  <span className="aact">
                    {a.type === "block" && <button onClick={(e) => { e.stopPropagation(); openBlockEditor(a.id); }} title="블럭 정보">ⓘ</button>}
                    {(a.type === "tag" || a.type === "person") && <button onClick={(e) => { e.stopPropagation(); setCollect({ type: a.type, label: a.label }); }} title="청크 리스트(저장·복사)">⋯</button>}
                    {a.type === "bookmark" && <button onClick={(e) => { e.stopPropagation(); openBookmarkEdit(a.id); }} title="북마크 세부">⋯</button>}
                    {a.type === "tag" && <button title="일괄 이름 변경" onClick={(e) => { e.stopPropagation(); const v = prompt(`#${a.label} → 새 이름 (모든 곳 일괄 변경)`, a.label); if (v != null) renameTag(a.label, v); }}>✎</button>}
                    <button onClick={(e) => { e.stopPropagation(); removeAnchor(a.id); }}>×</button>
                  </span>
                </div>
                );
              })}
            </div>}
          </div>
        </aside>
      </div>

      {/* 커맨드 팔레트 */}
      {cmd && (
        <div style={ST.overlay} onClick={() => setCmd(false)}>
          <div className="pal" onClick={(e) => e.stopPropagation()}>
            <input autoFocus className="palin" placeholder="명령 실행 또는 점프…" value={cmdQ}
              onChange={(e) => setCmdQ(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter" && cmdItems[0]) { cmdItems[0].run(); if (cmdItems[0].k === "cmd") setCmd(false); } }} />
            <div className="pallist">
              {cmdItems.map((i, n) => (
                <button key={n} className="pali" onClick={() => { i.run(); if (i.k === "cmd") setCmd(false); }}>
                  <span className="palk">{i.k === "cmd" ? "명령" : "점프"}</span>{i.label}
                </button>
              ))}
              {cmdItems.length === 0 && <div style={ST.empty}>결과 없음</div>}
            </div>
          </div>
        </div>
      )}

      {/* 블럭 안 전환 미니 팝업 */}
      {/* 앵커 롱프레스/우클릭 메뉴 */}
      {anchorMenu && (
        <div style={ST.overlay} onClick={() => setAnchorMenu(null)}>
          <div className="anchmenu" style={{ left: Math.min(anchorMenu.x, (typeof window !== "undefined" ? window.innerWidth : 400) - 190), top: anchorMenu.y }} onClick={(e) => e.stopPropagation()}>
            <div className="anchmenu-h">{TYPE[anchorMenu.type]?.mark} {anchorMenu.label || anchorMenu.type}{anchorMenu.info ? ` · ${anchorMenu.info.count}곳` : ""}</div>
            {anchorMenu.info && (
              <div className="anchinfo">
                {anchorMenu.type === "person" && anchorMenu.info.kind && <div className="anchinfo-l">{anchorMenu.info.kind === "real" ? "실존 인물 @" : "가상 인물 @@"}</div>}
                {anchorMenu.info.desc && <div className="anchinfo-l">📝 {anchorMenu.info.desc}</div>}
                {anchorMenu.info.relations?.length > 0 && <div className="anchinfo-l">🔗 {anchorMenu.info.relations.map((r) => `${r.rel === "parent" ? "상위" : r.rel === "child" ? "하위" : "동등"}:${r.label}`).join(", ")}</div>}
                {anchorMenu.info.fields && Object.entries(anchorMenu.info.fields).filter(([, v]) => v).slice(0, 3).map(([k, v]) => <div key={k} className="anchinfo-l">· {k}: {v}</div>)}
                {anchorMenu.info.recent.length > 0 && <div className="anchinfo-recent"><div className="anchinfo-rh">최근 쓴 맥락</div>{anchorMenu.info.recent.map((t, i) => <div key={i} className="anchinfo-r">"{t.slice(0, 50)}"</div>)}</div>}
              </div>
            )}
            {(anchorMenu.type === "tag" || anchorMenu.type === "person" || anchorMenu.type === "sig") && <button className="menu-i" onClick={() => { setCollect({ type: anchorMenu.type, label: anchorMenu.label }); setAnchorMenu(null); }}>≡ {anchorMenu.type === "sig" ? "이 표식 모아보기" : "청크 모아보기"}</button>}
            {(() => { const el = ed.current?.querySelector(`[data-anchor="${anchorMenu.type}"][data-id="${anchorMenu.id}"]`); if (!el) return null; return <button className="menu-i" onClick={() => { setAnchorMenu(null); startMove(el); }}>↕ 위치 옮기기 <span className="menu-k">{anchorMenu.type === "block" ? "블럭째" : "이 줄"} 위아래로</span></button>; })()}
            {anchorMenu.type === "check" && (() => { const el0 = ed.current?.querySelector(`[data-anchor="check"][data-id="${anchorMenu.id}"]`); const k0 = el0?.getAttribute("data-ck") || ""; return <div className="menu-i ck-kindrow" role="group" aria-label="체크 종류">{CK_KINDS.map(([k, g, n]) => <button key={k || "t"} className={"chipbtn" + (k0 === k ? " on" : "")} aria-pressed={k0 === k} onClick={() => { setAnchorMenu(null); if (!el0) return; if (k) el0.setAttribute("data-ck", k); else el0.removeAttribute("data-ck"); if (k === "buy") el0.removeAttribute("data-moved"); renderCheckChip(el0); onInput(); flash(g + " " + n); }}>{g} {n}</button>)}</div>; })()}
            {anchorMenu.type === "check" && (() => { const el0 = ed.current?.querySelector(`[data-anchor="check"][data-id="${anchorMenu.id}"]`); if (!el0) return null; const dn = el0.getAttribute("data-done") === "1", dr = el0.getAttribute("data-dropped") === "1"; return <button className="menu-i" onClick={() => { setAnchorMenu(null); editCkNote(anchorMenu.id); }}>✎ {dn ? "완료 " : dr ? "폐기 " : ""}메모 <span className="menu-k">{(dr ? el0.getAttribute("data-why") : el0.getAttribute("data-dnote")) || "비어 있음"}</span></button>; })()}
            {anchorMenu.type === "check" && (() => { const el0 = ed.current?.querySelector(`[data-anchor="check"][data-id="${anchorMenu.id}"]`); if (!el0 || el0.getAttribute("data-done") === "1" || el0.getAttribute("data-moved")) return null; return <button className="menu-i" onClick={() => { setAnchorMenu(null); dropChecks([anchorMenu.id]); }}>✕ 폐기 <span className="menu-k">이 날짜에 버림 · 사유</span></button>; })()}
            {anchorMenu.type === "check" && <button className="menu-i" onClick={() => { const el = ed.current?.querySelector(`[data-anchor="check"][data-id="${anchorMenu.id}"]`); setAnchorMenu(null); if (!el) return; const cur = el.getAttribute("data-due") || ""; const v = window.prompt("마감일 (YYYY-MM-DD, 비우면 없앰)", cur || nowStamp().slice(0, 10)); if (v === null) return; const t = v.trim().replace(/[./]/g, "-"); if (!t) el.removeAttribute("data-due"); else if (/^\d{4}-\d{2}-\d{2}$/.test(t)) el.setAttribute("data-due", t); else { flash("날짜 형식: 2026-12-20"); return; } renderCheckChip(el); onInput(); flash(t ? "⏰ 마감 " + t : "마감일 없앰"); }}>⏰ 마감일 {(() => { const d = ed.current?.querySelector(`[data-anchor="check"][data-id="${anchorMenu.id}"]`)?.getAttribute("data-due"); return d ? `(${d})` : "정하기"; })()}</button>}
            <button className="menu-i" onClick={() => anchorMenuEdit(anchorMenu)}>✎ 편집·정보</button>
            {["tag", "person", "bookmark", "block"].includes(anchorMenu.type) && (
              <div className="anchmenu-conv">
                <div className="anchmenu-sub">↱ 전환</div>
                {CONV_TARGETS.filter((t) => t !== anchorMenu.type).map((t) => (
                  <button key={t} className="menu-i" onClick={() => { convertAnchor(anchorMenu.id, t); setAnchorMenu(null); }}>→ {CONV_NAME[t]}</button>
                ))}
              </div>
            )}
            <button className="menu-i danger" onClick={() => { removeAnchor(anchorMenu.id); setAnchorMenu(null); }}>× 삭제</button>
          </div>
        </div>
      )}

      {vSwitch && (
        <div style={ST.overlay} onClick={() => setVSwitch(null)}>
          <div className="vswitch" style={{ left: vSwitch.x, top: vSwitch.y }} onClick={(e) => e.stopPropagation()}>
            <div className="vswitch-h">▤ {vSwitch.label} · 안 전환</div>
            {vSwitch.variants.map((v, i) => (
              <button key={i} className={"vswitch-i" + (vSwitch.active === i ? " on" : "")} onClick={() => { switchVariant(vSwitch.id, i); setVSwitch(null); }}>
                <span className="vswitch-n">{i + 1}안</span>
                <span className="vswitch-p">{htmlPreview(v).slice(0, 50) || "(빈 안)"}</span>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* 타임스탬프 닫기 선택 */}
      {closeMenu && (
        <div style={ST.overlay} onClick={() => setCloseMenu(null)}>
          <div className="pal" onClick={(e) => e.stopPropagation()}>
            <div className="palin" style={{ borderBottom: "1px solid var(--line)" }}>어느 타임스탬프를 여기서 닫을까요?</div>
            <div className="pallist">
              {closeMenu.map((o) => (
                <button key={o.id} className="pali" onClick={() => closeTs(o.id)}>
                  <span className="palk">◷</span>{o.label}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* 모아보기 (뭉친 위치 목록 + 더보기) */}
      {collect && (
        <div style={ST.overlay} onClick={() => setCollect(null)}>
          <div className="collect" onClick={(e) => e.stopPropagation()}>
            <div className="exphead">
              <b>{collect.type === "tag" ? "#" : collect.type === "sig" ? (Object.values(SIG).find((v) => v.name === collect.label)?.g || "✦") + " " : "@"}{collect.label} · {collectCount}곳</b>
              <span style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                <button className="gbtn" onClick={() => copyText(buildCollectText(false))} title="붙은 곳 제목만 목록으로 복사">≡ 제목만 복사</button>
                <button className="gbtn primary" onClick={() => copyText(buildCollectText(true))} title="고른 판의 본문을 통째로 복사">⧉ 본문 복사</button>
                <button className="gbtn" onClick={() => openMerged(collect, colBoards)} title="합친 창으로 열기 — 전문 복사·.md·.txt">⤓ 내보내기</button>
                {collect.type !== "sig" && <button className="gbtn" onClick={() => openMeta(collect.type, collect.label)}>더보기 ⋯</button>}
                <button className="gbtn" onClick={() => setCollect(null)}>닫기</button>
              </span>
            </div>
            {(collect.type === "tag" || collect.type === "person") && lineage.length > 0 && <div className="col-boards" role="group" aria-label="판 범위">
              <span className="tidy-sub">판</span>
              <button className={"chipbtn" + (!colBoards ? " on" : "")} onClick={() => setColBoards(null)}>전부</button>
              <button className={"chipbtn brd-now-c" + (colBoards && colBoards.has("now") ? " on" : "")} onClick={() => setColBoards((b) => { const n = new Set(b || []); if (!b) { return new Set(["now"]); } n.has("now") ? n.delete("now") : n.add("now"); return n.size ? n : null; })}>● {curBoard}</button>
              {lineage.map((a) => <button key={a.id} className={"chipbtn brd-old-c" + (colBoards && colBoards.has(a.id) ? " on" : "")} onClick={() => setColBoards((b) => { if (!b) return new Set([a.id]); const n = new Set(b); n.has(a.id) ? n.delete(a.id) : n.add(a.id); return n.size ? n : null; })}>🗄 {boardOf(a)}</button>)}
              <span className="tidy-sub">· 복사·저장은 접기 내용까지 통째로</span>
            </div>}
            <div className="collist">
              {collectItems.map((a) => (
                <button key={a.id} className="colitem" onClick={() => { if (arcMain) setArcMain(null); jump(a.id); setCollect(null); }}>
                  {lineage.length > 0 && <span className="brd-tag now">● {curBoard}</span>}
                  <span className="colnum">#{a.order}</span>
                  <span className="colbody">
                    <span className="colctx">{a.note || a.context || a.snippet}</span>
                    {a.blockLabel && <span className="colblk">▤ {a.blockLabel}</span>}
                  </span>
                </button>
              ))}
              {collectArc.map((x, i) => (
                <button key={"arc" + i} className="colitem brd-old" onClick={() => { setCollect(null); openArchive(x.arc.id, x.text); }}>
                  <span className="brd-tag old">🗄 {boardOf(x.arc)}</span>
                  <span className="colbody"><span className="colctx">{x.text}</span>{x.when && <span className="colblk">{x.when}</span>}</span>
                </button>
              ))}
              {collectCount === 0 && <div style={ST.empty}>언급 없음</div>}
            </div>
          </div>
        </div>
      )}

      {bookmarkEditor && <BookmarkEditor data={bookmarkEditor} onSave={bookmarkEditor.editId ? saveBookmarkEdit : saveBookmarkNew} onCancel={() => setBookmarkEditor(null)} people={people} tags={tagList.map(([l]) => l)} />}
      {linkEditor && <LinkEditor data={linkEditor} onSave={linkEditor.editId ? saveLinkEdit : saveLinkNew} onCancel={() => setLinkEditor(null)} onFetchTitle={fetchTitle} hostOf={hostOf} defaultLabel={defaultLinkLabel} socialHandle={socialHandle} />}
      {reselectHl && (
        <div className="reselect-bar">
          <span>🖍 「{reselectHl.text}…」 형광 범위 고치기 — 새 범위를 드래그하고 확인 (메모는 그대로)</span>
          <span style={{ display: "flex", gap: 6 }}>
            <button className="gbtn" onMouseDown={(e) => e.preventDefault()} onClick={() => setReselectHl(null)}>취소</button>
            <button className="gbtn primary" onMouseDown={(e) => e.preventDefault()} onClick={confirmReselectHl}>확인</button>
          </span>
        </div>
      )}
      {periodEditor && <PeriodEditor data={periodEditor} onSave={periodEditor.editId ? savePeriodEdit : savePeriodNew} onCancel={() => setPeriodEditor(null)} />}
      {tplSave && <TemplateNameModal onSave={(name) => commitTemplate(name, tplSave.html)} onCancel={() => setTplSave(null)} />}
      {tplEdit && <TemplateEditModal data={tplEdit} onSave={saveTplEdit} onCancel={() => setTplEdit(null)} />}
      {showGraph && <GraphView linkGraph={linkGraph} ed={ed} onJump={(l) => { setShowGraph(false); jumpToLabel(l); }} onClose={() => setShowGraph(false)} />}
      {showAbout && (
        <div style={ST.overlay} onClick={() => setShowAbout(false)}>
          <div className="pedit" onClick={(e) => e.stopPropagation()} style={{ textAlign: "center" }}>
            <svg width="54" height="42" viewBox="0 0 34 26" style={{ margin: "4px auto 2px" }}>
              <rect x="2" y="3" width="8" height="8" rx="2" fill="#FFF176" transform="rotate(-8 6 7)" />
              <rect x="12" y="2" width="8" height="8" rx="2" fill="#A7E8F0" transform="rotate(6 16 6)" />
              <rect x="22" y="4" width="8" height="8" rx="2" fill="#C5E886" transform="rotate(-5 26 8)" />
              <rect x="7" y="14" width="8" height="8" rx="2" fill="#F3B0D4" transform="rotate(7 11 18)" />
              <rect x="18" y="15" width="8" height="8" rx="2" fill="#FFCBA4" transform="rotate(-6 22 19)" />
            </svg>
            <div style={{ fontWeight: 800, fontSize: 18, letterSpacing: 0.5 }}>MESSY MEMORY MAP</div>
            <div style={{ color: "var(--muted)", fontSize: 12, marginBottom: 12 }}>v{VERSION} · 빌드 {BUILD}{/\/v\/[^/]+\//.test(location.pathname) ? " · 🕰 이전 버전으로 여는 중" : ""}</div>
            <VersionList />
            <div className="pebtns" style={{ justifyContent: "center" }}><button className="gbtn primary" onClick={() => setShowAbout(false)}>닫기</button></div>
          </div>
        </div>
      )}
      {readView && (
        <div style={ST.overlay} onClick={() => setReadView(null)}>
          <div className="graphbox" style={{ width: "min(640px,95vw)" }} onClick={(e) => e.stopPropagation()}>
            <div className="pehead"><span style={{ fontWeight: 700 }}>📖 {readView.title}</span><button className="gbtn" style={{ marginLeft: "auto" }} onClick={() => copyText(readView.body != null ? (readView.mode === "titles" ? readView.titles : readView.body) : readView.text)}>⧉ 전체 복사</button>{readView.file && <><button className="gbtn" onClick={() => downloadText(readView.body != null ? (readView.mode === "titles" ? readView.titles : readView.body) : readView.text, readView.file + ".md")}>⤓ .md</button><button className="gbtn" onClick={() => downloadText(mdToPlain(readView.body != null ? (readView.mode === "titles" ? readView.titles : readView.body) : readView.text), readView.file + ".txt")}>⤓ .txt</button></>}<button className="gbtn" onClick={() => setReadView(null)}>닫기</button></div>
            {readView.body != null && <div className="rv-bar">
              <span className="arc-vm" role="group" aria-label="보기">{[["body", "본문 전체"], ["titles", "제목만"]].map(([k, l]) => <button key={k} className={"chipbtn" + (readView.mode === k ? " on" : "")} aria-pressed={readView.mode === k} onClick={() => setReadView({ ...readView, mode: k })}>{l}</button>)}</span>
              <span className="tidy-sub">{(readView.mode === "titles" ? readView.titles : readView.body).length.toLocaleString()}자</span>
            </div>}
            {readView.c && lineage.length > 0 && <div className="col-boards" role="group" aria-label="판 범위">
              <span className="tidy-sub">판</span>
              <button className={"chipbtn" + (!readView.boards ? " on" : "")} onClick={() => openMerged(readView.c, null, readView.head)}>전부 합치기</button>
              {[["now", `● ${curBoard}`], ...lineage.map((a) => [a.id, `🗄 ${boardOf(a)}`])].map(([id, lb]) => <button key={id} className={"chipbtn " + (id === "now" ? "brd-now-c" : "brd-old-c") + (readView.boards && readView.boards.has(id) ? " on" : "")} onClick={() => { const b = readView.boards; let n; if (!b) n = new Set([id]); else { n = new Set(b); n.has(id) ? n.delete(id) : n.add(id); if (!n.size) n = null; } openMerged(readView.c, n, readView.head); }}>{lb}</button>)}
            </div>}
            <div className="readview" style={{ userSelect: "text", WebkitUserSelect: "text" }} onDoubleClick={(e) => { const r = document.createRange(); r.selectNodeContents(e.currentTarget); const sl = window.getSelection(); sl.removeAllRanges(); sl.addRange(r); }}>{readView.body != null ? (readView.mode === "titles" ? readView.titles : readView.body) : readView.text}</div>
          </div>
        </div>
      )}
      {showTidy && <TidyCenter index={index} ed={ed} tagMeta={tagMeta} people={people} onJump={(id) => { setShowTidy(false); jump(id); }} onMigrate={(ids) => { migrateChecks(ids); setShowTidy(false); }} onMergeTag={renameTag} onFixSpaces={fixSpacedNames} onDeleteAnchor={deleteAnchorById} onCleanupOrphans={cleanupOrphanMeta} onFoldBlock={foldBlockById} onFoldAll={() => foldAllBlocks("block")} onClose={() => setShowTidy(false)} />}
      {showHistory && (
        <div style={ST.overlay} onClick={() => setShowHistory(false)}>
          <div className="graphbox" style={{ width: "min(520px,94vw)" }} onClick={(e) => e.stopPropagation()}>
            <div className="pehead"><span style={{ fontWeight: 700 }}>🕑 스냅샷 히스토리</span><button className="gbtn" style={{ marginLeft: "auto" }} onClick={() => takeSnapshotHist(true)}>지금 저장</button><button className="gbtn" onClick={() => setShowHistory(false)}>닫기</button></div>
            <div style={{ fontSize: 12, color: "var(--muted)", margin: "4px 0 8px" }}>5분마다 자동 저장(최근 15개). 복원하면 현재 상태도 먼저 스냅샷으로 남아요.</div>
            {snaps.length === 0 && <div style={ST.empty}>아직 스냅샷이 없어요. "지금 저장"으로 첫 스냅샷을 남겨요.</div>}
            {snaps.map((s, i) => { const d = new Date(s.t); const chars = (s.html || "").replace(/<[^>]+>/g, "").length; return (
              <div key={s.t} className="snap-row">
                <span className="snap-t">{i === 0 ? "최신 · " : ""}{d.getMonth() + 1}/{d.getDate()} {String(d.getHours()).padStart(2, "0")}:{String(d.getMinutes()).padStart(2, "0")}</span>
                <span className="snap-c">약 {chars}자{s.why ? ` · ${s.why}` : ""}</span>
                <button className="gbtn" onClick={() => { if (confirm("이 시점으로 되돌릴까요? 현재 내용은 스냅샷으로 보관됩니다.")) restoreSnap(s); }}>복원</button>
              </div>
            ); })}
          </div>
        </div>
      )}
      {metaEditor && <MetaEditor data={metaEditor} onSave={saveMeta} onCancel={() => setMetaEditor(null)} people={people} tags={tagList.map(([l]) => l)} />}

      {moodEditor && <MoodEditor init={moodEditor} tags={tagList.map(([t]) => t)} people={people} onInsert={insertMood} onCancel={() => setMoodEditor(null)} />}
      {showCal && <Calendar onToggleCk={(id) => { const el = id && ed.current?.querySelector(`[data-anchor="check"][data-id="${id}"]`); if (el) toggleCheck(el); }} month={calMonth} setMonth={setCalMonth} moodsByDay={moodsByDay} tsList={index.filter((a) => a.type === "ts" && a.role !== "close")} moodMeta={moodMeta} blockList={index.filter((a) => a.type === "block")} periodList={index.filter((a) => a.type === "period")} checkList={index.filter((a) => a.type === "check")} schedList={showCal ? collectSchedsAll() : []} onJumpNode={(it) => { setShowCal(false); setTimeout(() => jumpSched(it), 30); }} ed={ed} onJump={(id) => { jump(id); setShowCal(false); }} onClose={() => setShowCal(false)} />}
      {showDigest && <DigestModal curBoard={curBoard} archives={archives} loadArchive={loadArchive} onOpenArchive={(id, text) => { setShowDigest(false); openArchive(id, text); }} tabs={tabs.list} activeTab={tabs.active} onJumpNode={(n) => { setShowDigest(false); setTimeout(() => { if (n?.isConnected) jumpNode(n); }, 80); }} key={digestKey} initialTags={digestTags} index={index} ed={ed} moodMeta={moodMeta} bookmarkMeta={bookmarkMeta} hlMeta={hlMeta} blockMeta={blockMeta} hlNames={hlNames} onRenameHl={(slot, name) => setHlNames((o) => { const n = { ...o }; if (name) n[slot] = name; else delete n[slot]; return n; })} initialTab={digestTab} initialRange={digestRange} onMigrate={migrateChecks} onDrop={(ids) => { setShowDigest(false); setTimeout(() => dropChecks(ids), 50); }} onGatherBuy={() => { setShowDigest(false); setTimeout(gatherBuy, 50); }} onClearBought={() => { setShowDigest(false); setTimeout(clearBought, 50); }} onJump={(id) => { setShowDigest(false); jump(id); }} onHlTidy={(mode) => setHlTidy({ mode, text: exportHlTidy() })} onRecolorHl={(id, slot) => { ed.current?.querySelectorAll(`[data-hl][data-id="${id}"]`).forEach((x) => x.setAttribute("data-hl", slot)); onInput(); flash("색 바꿈"); }} onEditHl={(id) => openHlEditor(id)} onJumpHl={jumpHighlight} onOpenLink={(u) => window.open(u, "_blank", "noopener")} onClose={() => setShowDigest(false)} />}
      {hlEditor && <HlEditor data={hlEditor} hlNames={hlNames} onSave={saveHl} onCancel={() => setHlEditor(null)} onReselect={(d) => { saveHl({ ...d, slot: undefined }); const el = ed.current?.querySelector(`[data-hl][data-id="${d.id}"]`); setReselectHl({ id: d.id, slot: el?.getAttribute("data-hl") || "h1", text: (el?.textContent || "").slice(0, 20) }); setHlEditor(null); flash("새 범위를 드래그하고 확인을 누르세요"); }} />}
      {personEditor && <PersonEditor person={personEditor} tabs={tabs.list} onSave={savePerson} onCancel={() => setPersonEditor(null)} />}
      {printMode && <div className="print-exit"><span>인쇄 모드 · 다 됐으면</span><button className="gbtn" onClick={() => { try { window.print(); } catch {} }}>🖨 다시</button><button className="gbtn primary" onClick={endPrint}>✕ 인쇄 끝내기</button></div>}
      {scrapAsk && <div className="scrap-ask"><span>긴 글을 붙였어요. 스크랩(남의 글)으로 접을까요?</span><button className="gbtn primary" onClick={() => wrapPastedAsScrap()}>📎 접기</button>{foldTag && <button className="gbtn" onClick={() => wrapPastedAsScrap(foldTag)} title="지난번 접을 때 단 태그 · 접고 나서 태그를 바꾸면 다음부터 그걸로">📎 접기 + #{foldTag}</button>}<button className="gbtn" onClick={dropPasteMark}>그냥 두기</button></div>}
      {stampFor && <StampPicker date={stampFor} current={ed.current?.querySelector(`.daybreak[data-date="${stampFor}"]`)?.getAttribute("data-stamp") || ""} stamps={stamps}
        onPick={(st) => { const db = ed.current?.querySelector(`.daybreak[data-date="${stampFor}"]`); if (db) { if (st) db.setAttribute("data-stamp", st); else db.removeAttribute("data-stamp"); } setStampFor(null); onInput(); }}
        onAdd={(st) => setStamps((o) => o.includes(st) ? o : [...o, st])} onRemove={(st) => setStamps((o) => o.filter((x) => x !== st))} onClose={() => setStampFor(null)} />}
      {showSearch && <SearchModal otherTabs={tabs.list.filter((t) => t.id !== tabs.active)} onJumpTab={(tid, text) => { setShowSearch(false); switchTab(tid); setTimeout(() => { const key = (text || "").slice(0, 16); const tw = document.createTreeWalker(ed.current, NodeFilter.SHOW_TEXT); let n; while ((n = tw.nextNode())) if (key && (n.nodeValue || "").includes(key.slice(0, 8))) { jumpNode(n); break; } }, 150); }} ed={ed} hlMeta={hlMeta} people={people} archives={archives} loadArchive={loadArchive} hlNames={hlNames} onJump={(n) => { setShowSearch(false); setTimeout(() => jumpToNode(n), 30); }} onOpenArchive={(id, text) => { setShowSearch(false); openArchive(id, text); }} tabs={tabs.list} activeTab={tabs.active} onClose={() => setShowSearch(false)} />}
      {showPan && <PanCenter range={panRange()} chars={(ed.current?.innerText || "").length} storeUse={storeUse} lastBackup={lastBackup} archives={archives} onBackup={(r) => backupBundle(panBase(r))} onBackupNow={() => backupBundle()} onRollover={doRollover} plan={showPan ? rollPlan() : null} tabs={tabs.list} activeTab={tabs.active} carryKinds={carryKinds} arcRemote={arcRemote} onSyncArc={syncArchives} onOpen={openArchive} onClose={() => setShowPan(false)} />}
      {arcView && <ArchiveViewer arc={arcView} tabs={tabs.list} onImport={(html) => importFromArchive(html, arcView)} onClose={() => setArcView(null)} />}
      {showTrash && (
        <div className="overlay" onClick={() => setShowTrash(false)}>
          <div className="peditor" style={{ maxWidth: 520, width: "min(520px,95vw)" }} onClick={(e) => e.stopPropagation()}>
            <div className="pehead"><b>🗑 사라진 블럭</b><span style={{ fontSize: 11, color: "var(--muted)" }}>통째로 없어진 블럭을 30개까지 담아둬요</span></div>
            <div className="pebody">
              {trash.length === 0 && <div className="tidy-sub">비어 있어요.</div>}
              {trash.map((g, i) => (
                <div key={g.id + g.at + i} className="digest-i" style={{ cursor: "default", alignItems: "center" }}>
                  <span className="digest-m">▤</span>
                  <span className="digest-t">{g.label && !/^Block_\d/.test(g.label) ? g.label : g.title}<span className="digest-c"> · {g.len}자 · {g.at?.slice(5)} 사라짐</span></span>
                  <button className="gbtn" style={{ fontSize: 12 }} onClick={() => reviveBlock(g)}>↻ 되살리기</button>
                </div>
              ))}
            </div>
            <div className="pefoot">
              {trash.length > 0 && <button className="gbtn" style={{ marginRight: "auto" }} onClick={() => { if (window.confirm("휴지통을 비울까요?")) { setTrash([]); put("memo:trash", "[]"); } }}>비우기</button>}
              <button className="gbtn" onClick={() => setShowTrash(false)}>닫기</button>
            </div>
          </div>
        </div>
      )}
      {showSync && <SyncPanel onListSnaps={listServerSnaps} onRestoreSnap={(d) => restoreServerSnap(d).catch((e) => flash("되돌리기 실패: " + (e?.message || e)))} cfg={syncCfg.current} sync={sync} cryptoOK={cryptoOK()} onClose={() => setShowSync(false)} onPull={() => { if (window.confirm("서버에 있는 다른 기기 버전으로 이 기기 글을 바꿀까요?\n(이 기기 글은 🕑 예전 상태로에 보관돼요)")) doSync("pull", "pull"); }} onPush={() => { if (window.confirm("이 기기 글로 서버를 덮을까요?\n다른 기기는 다음에 열 때 이걸 받아요. (서버에 있던 건 🕑 예전 상태로에 보관)")) doSync("push", "push"); }}
        onLogin={async ({ email, password, pass, device, signup }) => {
          const j = await sbLogin(email.trim(), password, signup);
          if (!j?.access_token) throw new Error("가입은 됐는데 바로 로그인이 안 돼요. 수파베이스에서 Confirm email이 꺼져 있는지 확인해 주세요.");
          syncCfg.current = { ...(syncCfg.current || {}), email: email.trim(), sess: { at: j.access_token, rt: j.refresh_token, exp: j.expires_at || Math.floor(Date.now() / 1000) + (j.expires_in || 3600), uid: j.user?.id }, pass, device, on: true, ver: syncCfg.current?.email === email.trim() ? syncCfg.current?.ver : null, hash: syncCfg.current?.email === email.trim() ? syncCfg.current?.hash : null };
          saveSyncCfg(); setSync({ status: "idle" }); await doSync("login");
        }}
        onUnlock={async (pass) => { syncCfg.current.pass = pass; saveSyncCfg(); await doSync("unlock"); }}
        onSyncNow={() => doSync("manual")}
        onDevice={(d) => { syncCfg.current.device = d; saveSyncCfg(); }}
        onOff={() => { if (!syncCfg.current) return; syncCfg.current.on = false; saveSyncCfg(); setSync({ status: "off" }); }}
        onOn={() => { if (!syncCfg.current) return; syncCfg.current.on = true; saveSyncCfg(); setSync({ status: "idle" }); doSync("on"); }}
        onLogout={() => { syncCfg.current = { device: syncCfg.current?.device }; saveSyncCfg(); setSync({ status: "off" }); }} />}
      {showCards && <CardDeck ed={ed} hlMeta={hlMeta} hlNames={hlNames} onReview={(id, ok) => setHlMeta((m) => { const cur = m[id] || {}; const rv = cur.rv || { ok: 0, ng: 0 }; const box = ok ? Math.min((rv.box || 0) + 1, 5) : 0; const gap = [0, 1, 3, 7, 14, 30][box]; const d = new Date(); d.setDate(d.getDate() + gap); const due = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; const n = { ...m, [id]: { ...cur, rv: { ...rv, ok: rv.ok + (ok ? 1 : 0), ng: rv.ng + (ok ? 0 : 1), last: nowStamp().slice(0, 10), box, due, star: ok ? (rv.star ? false : rv.star) : true } } }; saveHlMeta(n); return n; })} onMark={(id, patch) => setHlMeta((m) => { const cur = m[id] || {}; const n = { ...m, [id]: { ...cur, rv: { ok: 0, ng: 0, ...(cur.rv || {}), ...patch } } }; saveHlMeta(n); return n; })} onJump={(id) => { setShowCards(false); const el = ed.current?.querySelector(`[data-id="${id}"]`); if (el) { el.scrollIntoView({ block: "center" }); el.classList.add("flash"); setTimeout(() => el.classList.remove("flash"), 1200); } }} onClose={() => setShowCards(false)} />}
      {showLegend && <LegendDraft ed={ed} index={index} hlNames={hlNames} stamps={stamps} onInsert={(txt) => { setShowLegend(false); const blkHTML = markHTML("block", "📖 범례", esc(txt).replace(/\n/g, "<br>")); const holder = document.createElement("div"); holder.innerHTML = blkHTML; const node = holder.firstChild; ed.current.insertBefore(node, ed.current.firstChild); node.after(document.createElement("br")); onInput(); ed.current.scrollTop = 0; flash("📖 범례를 맨 위에 넣었어요"); }} onClose={() => setShowLegend(false)} />}
      {lineEditor && <LineEditor data={lineEditor} onSave={saveLineEdit} onDelete={deleteLine} onMove={(tid, mode) => { const id = lineEditor.id; setLineEditor(null); moveSection(id, tid, mode); }} onShift={(d) => shiftSection(lineEditor.id, d)} onGrab={(how) => { const id = lineEditor.id; setLineEditor(null); grabSection(id, how); }} otherTabs={tabs.list.filter((t) => t.id !== tabs.active)} onToTab={(tid) => { const id = lineEditor.id; setLineEditor(null); moveSectionToTab(id, tid); }} onCancel={() => setLineEditor(null)} />}
      {tagEdit && <TagEdit label={tagEdit} tabs={tabs.list} vis={tagMeta[tagEdit]?.vis || "all"} onVis={(v) => { setTagMeta((m) => { const n = { ...m, [tagEdit]: { ...(m[tagEdit] || {}), vis: v === "all" ? undefined : v } }; saveTagMeta(n); return n; }); flash(v === "all" ? "모든 탭에서 보여요" : "그 탭에서만 보여요"); }} tags={tagList} onRename={(v) => { const to = normName(v); if (!to || to === tagEdit) { setTagEdit(null); return; } const exists = tagList.some(([l]) => l === to); takeSnapshotHist(true, `#${tagEdit} → #${to} 직전`); renameTag(tagEdit, to); setTagEdit(null); if (exists) flash(`#${tagEdit}를 #${to}에 덮어써서 합쳤어요 · 🕑 직전 스냅샷`); }} onDelete={() => removeTagAll(tagEdit)} onCancel={() => setTagEdit(null)} />}
      {hlTidy && <HlTidy data={hlTidy} onPreview={tidyPreview} onApply={(rows) => { const n = applyHlTidy(rows); setHlTidy(null); flash(n ? `형광 ${n}개 정리 적용 · 🕑 직전 스냅샷` : "바뀐 게 없어요"); }} onCopy={(t) => copyText(t)} onCancel={() => setHlTidy(null)} />}
      {showMerge && <MergeTags tags={tagList} onOk={mergeTags} onCancel={() => setShowMerge(false)} />}
      {ac && <div className="acpop" style={{ left: Math.max(6, ac.x), top: ac.y }}>{ac.items.map((it, i) => <button key={it.label} className={"acpop-i" + (i === ac.idx ? " on" : "")} onMouseDown={(e) => { e.preventDefault(); pickAc(it); }}>{ac.k === "#" ? "#" : it.p?.kind === "real" ? "@" : "@@"}{it.label}</button>)}</div>}
      {tablePick && <TablePick onOk={makeTable} onCancel={() => setTablePick(false)} />}
      {tableMenu && <div className="overlay" onClick={() => setTableMenu(false)}><div className="peditor" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 360 }}>
        <div className="pehead"><b>▦ 표</b><span style={{ fontSize: 11, color: "var(--muted)" }}>누른 칸 기준</span></div>
        <div className="pebody"><div style={{ display: "flex", flexWrap: "wrap", gap: 5 }}>
          {[["rowBelow", "＋ 아래에 줄"], ["rowAbove", "＋ 위에 줄"], ["colRight", "＋ 오른쪽에 칸"], ["mergeRight", "⇥ 오른쪽 칸과 합치기"], ["mergeDown", "⤓ 아래 칸과 합치기"], ["split", "⊞ 합친 칸 나누기"], ["delRow", "− 이 줄 지우기"], ["delCol", "− 이 칸(세로) 지우기"], ["copy", "⧉ 마크다운으로 복사"], ["delTable", "✕ 표 지우기"]].map(([k, l]) => <button key={k} className="gbtn" onClick={() => tableAct(tableCellRef.current, k)}>{l}</button>)}
        </div><div className="tidy-sub" style={{ marginTop: 8 }}>칸 안에선 Tab = 다음 칸, Enter = 칸 안 줄바꿈</div></div>
        <div className="pefoot"><button className="gbtn" onClick={() => setTableMenu(false)}>닫기</button></div>
      </div></div>}
      {ckNote && <div className="ck-snack app-chrome"><span>완료 ✓</span><button className="gbtn primary" onMouseDown={(e) => e.preventDefault()} onClick={() => editCkNote(ckNote.id)}>✎ 메모 남기기</button><button className="gbtn" onClick={() => setCkNote(null)} aria-label="닫기">✕</button></div>}
      {mv && mvBox && <div className="mv-box" style={{ top: mvBox.top - 3, left: mvBox.left - 4, width: mvBox.w + 8, height: mvBox.h + 6 }} aria-hidden="true" />}
      {mv && <div className="mv-bar app-chrome" role="toolbar" aria-label="옮기기">
        <div className="mv-row"><b>↕ 옮기기</b><span className="mv-k">한 칸씩 · ⤒⤓는 선·날짜선 하나 넘을 때까지</span><button className="gbtn primary" style={{ marginLeft: "auto" }} onClick={() => { setMv(null); flash("옮기기 끝"); }}>✓ 끝</button></div>
        <div className="mv-row"><button className="gbtn mv-big" onClick={() => mvStep(-1)} aria-label="한 칸 위로">↑</button><button className="gbtn mv-big" onClick={() => mvStep(1)} aria-label="한 칸 아래로">↓</button><button className="gbtn" onClick={() => mvStep(-1, true)} title="위쪽 선·날짜선 하나 넘을 때까지">⤒ 선 넘어 위</button><button className="gbtn" onClick={() => mvStep(1, true)} title="아래쪽 선·날짜선 하나 넘을 때까지">⤓ 선 넘어 아래</button><button className="gbtn" onClick={() => mvStep(1, "all")} title="문서 맨 끝으로">⇊ 맨 끝</button><button className="gbtn" onClick={() => mvStep(-1, "all")} title="문서 맨 위로">⇈ 맨 위</button></div>
        <div className="mv-row mv-sm"><span className="mv-k">묶음</span><button className="chipbtn" onClick={() => mvGrow("up+")}>＋위 줄</button><button className="chipbtn" onClick={() => mvGrow("dn+")}>＋아래 줄</button><button className="chipbtn" onClick={mvToSecEnd} title="다음 선·날짜선 앞까지">구획 끝까지</button><button className="chipbtn" onClick={() => mvGrow("up-")}>－위</button><button className="chipbtn" onClick={() => mvGrow("dn-")}>－아래</button><button className="chipbtn" onClick={() => mvPickEdge(-1)} title="위쪽 가장 가까운 선·날짜선만 고르기">▲ 위 선 고르기</button><button className="chipbtn" onClick={() => mvPickEdge(1)}>▼ 아래 선 고르기</button></div>
      </div>}
      {intake && <IntakeBar key={intake.sid} data={intake} tags={[...tagList.slice().sort((a, b) => b[1] - a[1]).slice(0, 10).map(([l]) => l), ...(() => { const c = {}; index.forEach((a) => { if (a.type === "person") c[a.label] = (c[a.label] || 0) + 1; }); return Object.entries(c).filter(([n]) => { const p = (people || []).find((x) => x.name === n); return !p || visTab(p.vis); }).sort((a, b) => b[1] - a[1]).slice(0, 4).map(([n]) => "@" + n); })()]} onOk={applyIntake} onSkip={() => setIntake(null)} />}
      {schedAsk && <SchedPick data={schedAsk} onOk={insertSched} onCancel={() => setSchedAsk(null)} />}
      {yearEgg && <YearEgg year={yearEgg} onDone={() => { try { localStorage.setItem("mmm:yearEgg", yearEgg); } catch {} setYearEgg(null); }} />}
      {threadPick && <ThreadPick data={threadPick} onOk={confirmThread} onCancel={() => setThreadPick(null)} />}
      {scrapMenu && <ScrapMenu data={scrapMenu} onAct={(a, v) => scrapAct(scrapMenu.sid, a, v)} onCancel={() => setScrapMenu(null)} />}
      {titlePick && <TitlePick data={titlePick} onPick={(ch) => applyTitle(titlePick.id, ch)} onCancel={() => setTitlePick(null)} />}
      {blockEditor && <BlockEditor data={blockEditor} onToScrap={() => { const id = blockEditor.id; setBlockEditor(null); blockToScrap(id); }} onPickTitle={() => { const b = ed.current?.querySelector(`[data-anchor="block"][data-id="${blockEditor.id}"]`); setBlockEditor(null); if (b) openTitlePick(b); }} onAddDesc={() => { const id = blockEditor.id; setBlockEditor(null); setTimeout(() => addDescLine(id), 0); }} onSave={saveBlock} onCancel={() => setBlockEditor(null)} onJump={() => { jump(blockEditor.id); setBlockEditor(null); }} onReselect={() => startReselectBlock(blockEditor.id)} onDissolve={(keep) => { dissolveBlock(blockEditor.id, keep); setBlockEditor(null); }} onFold={() => toggleFold(blockEditor.id)} onConvert={(to) => { convertAnchor(blockEditor.id, to); setBlockEditor(null); }} onAddLink={(tgt) => addBlockLink(blockEditor.label, tgt)} onRemoveLink={(tgt) => removeBlockLink(blockEditor.label, tgt)} onJumpLabel={(l) => { jumpToLabel(l); setBlockEditor(null); }} onRead={() => { openReadBlock(blockEditor.id); setBlockEditor(null); }} onExport={() => { openBlockExport(blockEditor.id); setBlockEditor(null); }} people={people} tags={tagList.map(([l]) => l)} />}

      {/* 블럭 범위 재지정 바 */}
      {reselectBlock && (
        <div className="reselect-bar">
          <span>▤ <b>{reselectBlock.label}</b> 범위 재지정 — 본문에서 새 범위를 드래그하고 확인하세요</span>
          <span style={{ display: "flex", gap: 6 }}>
            <button className="gbtn" onClick={() => setReselectBlock(null)}>취소</button>
            <button className="gbtn primary" onClick={confirmReselectBlock}>확인</button>
          </span>
        </div>
      )}

      {/* 치트시트 */}
      {showCheat && (
        <div style={ST.overlay} onClick={() => setShowCheat(false)}>
          <div className="cheat" onClick={(e) => e.stopPropagation()}>
            <div className="exphead"><b>마크다운 · 기호 설명</b><button className="gbtn" onClick={() => setShowCheat(false)}>닫기</button></div>
            <div className="cheatbody">
              <div className="cheatsec">바꿔도 되는 표준 서식</div>
              <table className="cheattab"><tbody>
                <tr><td><code>**굵게**</code></td><td>볼드 (⌘B)</td></tr>
                <tr><td><code>*기울임*</code></td><td>이탤릭 (⌘I)</td></tr>
                <tr><td><code>__밑줄__</code></td><td>밑줄 (⌘U)</td></tr>
                <tr><td><code>~~취소선~~</code></td><td>취소선</td></tr>
                <tr><td><code>--- + 엔터</code></td><td>실선 구분선</td></tr>
                <tr><td><code>*** + 엔터</code></td><td>점선 구분선</td></tr>
                <tr><td><code>=== + 엔터</code></td><td>이중선 구분선</td></tr>
                <tr><td><code>#태그 @사람 @@안사람</code></td><td>+ 스페이스 → 자동 생성</td></tr>
              </tbody></table>
              <div className="cheatsec">딸린 메모 (모아보기에 같이 나옴)</div>
              <div className="cheatnote">태그·사람·북마크·타임스탬프 <b>뒤에 같은 줄로 쓴 설명</b>은 그 앵커에 딸려서 모아보기·내보내기에 함께 나와요. 예: <code>#늘보 특징: 영원히 드러누움</code> → 태그 모아보기에 설명까지 표시. 줄바꿈(엔터)·구분선·다음 앵커를 만나면 끊겨요. 타임스탬프는 <b>닫기</b>까지의 내용을 데려와요.</div>
              <div className="cheatsec">앱 전용 토큰 · 왕복 복원용 (변경 주의)</div>
              <table className="cheattab"><tbody>
                <tr><td><code>⟦h1⟧…⟦/h⟧</code></td><td>형광 슬롯 h1~h5</td></tr>
                <tr><td><code>⟦f1⟧…⟦/f⟧</code></td><td>글씨색 슬롯 f1~f5</td></tr>
                <tr><td><code>⟦◷시각⟧ / ⟦◷/시각⟧</code></td><td>타임스탬프 열기 / 닫기</td></tr>
                <tr><td><code>⟦☺기분⟧</code></td><td>무드</td></tr>
                <tr><td><code>⟦Block:이름⟧…⟦/B⟧</code></td><td>블럭</td></tr>
                <tr><td><code>⟦#태그⟧…⟦/#⟧</code></td><td>태그</td></tr>
                <tr><td><code>⟦★북마크⟧…⟦/★⟧</code></td><td>북마크</td></tr>
                <tr><td><code>⟦@이름⟧ / ⟦@@이름⟧…⟦/P⟧</code></td><td>사람 / 안사람</td></tr>
              </tbody></table>
              <div className="cheatnote">표준 서식 기호는 자유롭게 바꿔도 되지만, <code>⟦ ⟧</code> 토큰은 불러오기 복원에 쓰이니 그대로 두는 걸 권장해요.</div>
            </div>
          </div>
        </div>
      )}

      {/* 내보내기 */}
      {showExport && (
        <div style={ST.overlay} onClick={() => setShowExport(false)}>
          <div className="expbox" onClick={(e) => e.stopPropagation()}>
            <div className="exphead">
              <b>내보내기 미리보기{exportTitle && exportMode !== "token" && exportMode !== "fn" ? ` · ${exportTitle}` : ""}</b>
              <span style={{ display: "flex", gap: 6 }}>
                <button className="gbtn" onClick={copyExport}>복사</button>
                <button className="gbtn" onClick={downloadExport}>{exportMode === "token" ? ".md" : ".txt"} 저장</button>
                <button className="gbtn" onClick={() => setShowExport(false)}>닫기</button>
              </span>
            </div>
            <div className="digest-range" style={{ padding: "8px 14px 0" }}>
              <button className={"chipbtn" + (exportMode === "token" ? " on" : "")} onClick={() => setExportModeAnd("token")}>전체(토큰)</button>
              <button className={"chipbtn" + (exportMode === "fn" ? " on" : "")} onClick={() => setExportModeAnd("fn")}>전체(각주)</button>
              {exportMode === "block" && <button className="chipbtn on">▤ 이 구획(각주)</button>}
              {(exportMode === "sel" || exportSelRef.current) && exportMode !== "block" && <button className={"chipbtn" + (exportMode === "sel" ? " on" : "")} onClick={() => setExportModeAnd("sel")}>선택 구간(각주)</button>}
            </div>
            <textarea className="exparea" value={exportText} readOnly spellCheck={false} />
            <div className="expnote">{exportMode === "token" ? <>평문으로 읽히되 <code>⟦◷⟧ ⟦#⟧ ⟦h1⟧ ⟦Block:⟧</code> 단서가 남아, 다시 불러오면 서식·앵커가 복원됩니다.</> : <>하이라이트 구간엔 각주 번호가 붙고, 아래에 달아둔 메모가 순서대로 나열됩니다. 칩·마커는 빠진 깨끗한 글이에요.</>}</div>
          </div>
        </div>
      )}

      {toast && <div className="toast">{toast}</div>}
    </div>
  );
}

// ── 사람 편집기 ──────────────────────────────────────────
function PersonEditor({ person, tabs = [], onSave, onCancel }) {
  const [name, setName] = useState(person.name || ""); const [vis, setVis] = useState(person.vis || "all");
  const [fields, setFields] = useState(person.fields || {});
  const [nk, setNk] = useState(""); const [nv, setNv] = useState("");
  const real = person.kind === "real";
  const preset = real ? ["관계", "소속", "이메일", "전화", "메모"] : ["속성", "출처", "한 줄 소개", "관계", "떡밥"];
  const setF = (k, v) => setFields((f) => ({ ...f, [k]: v }));
  const addF = () => { if (nk.trim()) { setF(nk.trim(), nv); setNk(""); setNv(""); } };
  return (
    <div style={ST.overlay} onClick={onCancel}>
      <div className="pedit" onClick={(e) => e.stopPropagation()}>
        <div className="pehead"><span className={real ? "kreal" : "kfic"} style={{ fontWeight: 700 }}>{real ? "@ 사람 (실존)" : "@@ 안사람 (가상)"}</span></div>
        <input className="pein" placeholder="이름" value={name} onChange={(e) => setName(e.target.value)} autoFocus />
        {tabs.length > 1 && <div className="perow" style={{ gap: 4, flexWrap: "wrap" }}><label className="pelbl">보이는 탭</label><button className={"chipbtn" + (vis === "all" ? " on" : "")} onClick={() => setVis("all")}>전체</button>{tabs.map((t) => <button key={t.id} className={"chipbtn" + (vis === t.id ? " on" : "")} onClick={() => setVis(t.id)}>{t.icon} {t.name}만</button>)}</div>}
        {preset.map((k) => <div key={k} className="perow"><label className="pelbl">{k}</label><input className="pefield" value={fields[k] || ""} onChange={(e) => setF(k, e.target.value)} /></div>)}
        {Object.keys(fields).filter((k) => !preset.includes(k)).map((k) => <div key={k} className="perow"><label className="pelbl">{k}</label><input className="pefield" value={fields[k]} onChange={(e) => setF(k, e.target.value)} /></div>)}
        <div className="perow" style={{ gap: 6 }}>
          <input className="pefield" style={{ maxWidth: 80 }} placeholder="필드" value={nk} onChange={(e) => setNk(e.target.value)} />
          <input className="pefield" placeholder="값" value={nv} onChange={(e) => setNv(e.target.value)} />
          <button className="gbtn" onClick={addF}>+</button>
        </div>
        <div className="pebtns">
          <button className="gbtn" onClick={onCancel}>취소</button>
          <button className="gbtn primary" onClick={() => onSave({ ...person, name: name.trim(), fields, vis: vis === "all" ? undefined : vis })}>저장</button>
        </div>
      </div>
    </div>
  );
}

// HTML 조각에서 미리보기 텍스트 뽑기
function htmlPreview(html) {
  if (typeof document === "undefined") return (html || "").replace(/<[^>]+>/g, "");
  const d = document.createElement("div"); d.innerHTML = html || "";
  d.querySelectorAll(".blk-badge,.blk-fold,.blk-gear,.blk-desctag,.blk-status").forEach((b) => b.remove());
  return (d.textContent || "").trim();
}

// ── 날짜선 스탬프 ───────────────────────────────────────
function StampPicker({ date, current, stamps, onPick, onAdd, onRemove, onClose }) {
  const [nw, setNw] = useState("");
  const d = /^\d{8}$/.test(date) ? `${date.slice(0, 4)}-${date.slice(4, 6)}-${date.slice(6, 8)}` : date;
  return (
    <div className="overlay" onClick={onClose}>
      <div className="peditor" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 380 }}>
        <div className="pehead"><b>🔖 {d} 스탬프</b></div>
        <div className="pebody">
          <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
            {stamps.map((st) => <span key={st} style={{ display: "inline-flex", gap: 2 }}><button className={"chipbtn" + (current === st ? " on" : "")} onClick={() => onPick(st)}>{st}</button><button className="tpl-x" title="목록에서 빼기" onClick={() => onRemove(st)}>✕</button></span>)}
          </div>
          <div style={{ display: "flex", gap: 5, marginTop: 10 }}>
            <input className="pein" value={nw} onChange={(e) => setNw(e.target.value)} placeholder="새 스탬프 (예: 오늘은 잘 버팀)" />
            <button className="gbtn" disabled={!nw.trim()} onClick={() => { onAdd(nw.trim()); onPick(nw.trim()); }}>찍기</button>
          </div>
        </div>
        <div className="pefoot">{current && <button className="gbtn" style={{ marginRight: "auto" }} onClick={() => onPick("")}>스탬프 떼기</button>}<button className="gbtn" onClick={onClose}>닫기</button></div>
      </div>
    </div>
  );
}

// ── 검색 (결과 목록) ─────────────────────────────────────
function SearchModal({ ed, hlMeta, people, archives, loadArchive, hlNames, otherTabs = [], onJumpTab, onJump, onOpenArchive, onClose, tabs = [], activeTab }) {
  const [arcScope, setArcScope] = useState("all"); // all | mine
  const arcLabel = (a) => { const t = tabs.find((x) => x.id === (a.tab || "t0")) || tabs[0]; return `🗄 ${boardName(t?.name, a.start)}`; };
  const [q, setQ] = useState("");
  const [tag, setTag] = useState(""); const [per, setPer] = useState(""); const [slot, setSlot] = useState("");
  const [from, setFrom] = useState(""); const [to, setTo] = useState("");
  const [useArc, setUseArc] = useState(true);
  const [arcData, setArcData] = useState(null); // [{arc, items}]
  // 지금 불판의 줄 + 형광 메모 + 사람 메모
  const live = useMemo(() => {
    if (!ed.current) return [];
    const lines = collectLines(ed.current).map((l) => ({ ...l, src: l.scrap ? "스크랩" : "본문" }));
    const dateOfHl = {}; lines.forEach((l) => l.hlIds.forEach((id) => { dateOfHl[id] = l.date; }));
    const notes = [...ed.current.querySelectorAll("[data-hl][data-id]")].map((n) => { const id = n.getAttribute("data-id"); const m = hlMeta[id]; if (!m || !((m.note || "").trim() || (m.tags || []).length)) return null; return { text: `「${(n.textContent || "").trim()}」 ${m.note || ""}`.trim(), tags: m.tags || [], ltags: [], people: [], slots: [n.getAttribute("data-hl")], date: dateOfHl[id] || "", node: n, src: "형광 메모" }; }).filter(Boolean);
    const pm = (people || []).flatMap((p) => Object.entries(p.fields || {}).filter(([, v]) => v).map(([k, v]) => ({ text: `${p.kind === "real" ? "@" : "@@"}${p.name} · ${k}: ${v}`, tags: [], ltags: [], people: [p.name], slots: [], date: "", node: null, src: "사람 메모" })));
    const others = otherTabs.flatMap((t) => { const holder = document.createElement("div"); holder.innerHTML = t.html || ""; return collectLines(holder).map((l) => ({ ...l, src: `${t.icon} ${t.name}`, node: null, tab: t.id })); });
    return [...lines, ...notes, ...pm, ...others];
  }, [ed, hlMeta, people, otherTabs]);
  // 옛 불판 (한 번만 읽음)
  useEffect(() => {
    if (!useArc || arcData || !archives.length) return;
    let alive = true;
    (async () => {
      const out = [];
      for (const a of archives) {
        const arc = await loadArchive(a.id); if (!arc) continue;
        const holder = document.createElement("div"); holder.innerHTML = arc.html || "";
        const lines = collectLines(holder).map((l) => ({ ...l, src: arcLabel(a), node: null, arc: a }));
        const notes = Object.entries(arc.hlMeta || {}).map(([id, m]) => { const n = holder.querySelector(`[data-hl][data-id="${id}"]`); if (!n || !((m.note || "").trim() || (m.tags || []).length)) return null; return { text: `「${(n.textContent || "").trim()}」 ${m.note || ""}`.trim(), tags: m.tags || [], ltags: [], people: [], slots: [n.getAttribute("data-hl")], date: "", node: null, arcLbl: true, src: "옛 형광 메모", arc: a }; }).filter(Boolean);
        out.push(...lines, ...notes);
      }
      if (alive) setArcData(out);
    })();
    return () => { alive = false; };
  }, [useArc, archives]); // eslint-disable-line
  const pool = useArc && arcData ? [...live, ...arcData.filter((l) => arcScope === "all" || (l.arc?.tab || "t0") === (activeTab || "t0"))] : live;
  const allTags = useMemo(() => [...new Set(pool.flatMap((l) => [...l.tags, ...(l.ltags || [])]))].sort(), [pool]);
  const allPeople = useMemo(() => [...new Set(pool.flatMap((l) => l.people))].sort(), [pool]);
  const pq = parseQuery(q);
  const active = !pq.empty || tag || per || slot || from || to;
  const results = !active ? [] : pool.filter((l) => {
    if (!pq.empty && !matchQuery(l.text + " " + [...(l.tags || []), ...(l.ltags || [])].map((t) => "#" + t).join(" ") + " " + (l.people || []).map((p) => "@" + p).join(" "), pq)) return false;
    if (tag && !l.tags.includes(tag) && !(l.ltags || []).includes(tag)) return false;
    if (per && !l.people.includes(per)) return false;
    if (slot && !l.slots.includes(slot)) return false;
    if (from && (!l.date || l.date < from)) return false;
    if (to && (!l.date || l.date > to)) return false;
    return true;
  });
  const shown = results.slice(0, 300);
  const firstWord = pq.pos[0] || (pq.ors[0] && pq.ors[0][0]) || "";
  const snip = (t) => {
    if (!firstWord) return t.slice(0, 140);
    const i = t.toLowerCase().indexOf(firstWord); if (i < 0) return t.slice(0, 140);
    const a = Math.max(0, i - 40); const pre = (a ? "…" : "") + t.slice(a, i);
    return <>{pre}<mark>{t.slice(i, i + firstWord.length)}</mark>{t.slice(i + firstWord.length, i + firstWord.length + 90)}</>;
  };
  const [copied, setCopied] = useState(false);
  const dump = () => {
    const head = "# 모아보기 " + [q, tag && "#" + tag, per && "@" + per, slot && (hlNames[slot] || HL_NAME[slot]), (from || to) && `${from || "…"}~${to || "…"}`].filter(Boolean).join(" ") + ` (${results.length}건)`;
    const sorted = [...results].sort((a, b) => (a.date || "9999").localeCompare(b.date || "9999"));
    const L = [head, ""]; let cur = null;
    sorted.forEach((l) => {
      const d = l.date || "날짜 없음";
      if (d !== cur) { if (cur !== null) L.push(""); L.push("## " + d); cur = d; }
      const tg = [...new Set([...l.tags, ...(l.ltags || [])])].filter((t) => !l.text.includes("#" + t)).map((t) => "#" + t).join(" ");
      L.push(`- ${l.src !== "본문" ? "[" + l.src + (l.arc ? " " + l.arc.start + "~" + l.arc.end : "") + "] " : ""}${l.text}${tg ? " " + tg : ""}`);
    });
    return L.join("\n") + "\n";
  };
  const copy = async () => { const t = dump(); let ok = false; try { await navigator.clipboard.writeText(t); ok = true; } catch {} if (!ok) { try { const ta = document.createElement("textarea"); ta.value = t; document.body.appendChild(ta); ta.select(); ok = document.execCommand("copy"); ta.remove(); } catch {} } setCopied(ok ? "복사됨 ✓" : "복사 실패"); setTimeout(() => setCopied(false), 1500); };
  return (
    <div className="overlay" onClick={onClose}>
      <div className="peditor search-modal" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 680, width: "94vw" }}>
        <div className="pehead"><b>🔎 검색</b><span style={{ fontSize: 11, color: "var(--muted)" }}>"가" "나" 둘 다 · -"다" 빼기 · ("가" | "나") 하나라도</span></div>
        <div className="pebody">
          <input className="pein" autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder='예: "blow" -"늘보"  또는  ("영어" | "중국어")' />
          <div className="search-filters">
            <select className="pefield" value={tag} onChange={(e) => setTag(e.target.value)}><option value="">태그 전체</option>{allTags.map((t) => <option key={t} value={t}>#{t}</option>)}</select>
            <select className="pefield" value={per} onChange={(e) => setPer(e.target.value)}><option value="">사람 전체</option>{allPeople.map((t) => <option key={t} value={t}>@{t}</option>)}</select>
            <select className="pefield" value={slot} onChange={(e) => setSlot(e.target.value)}><option value="">형광 전체</option>{HL.map((h) => <option key={h} value={h}>{hlNames[h] || HL_NAME[h]}</option>)}</select>
            <input className="pefield" type="date" value={from} onChange={(e) => setFrom(e.target.value)} title="부터" />
            <input className="pefield" type="date" value={to} onChange={(e) => setTo(e.target.value)} title="까지" />
            {archives.length > 0 && <label className="search-arc"><input type="checkbox" checked={useArc} onChange={(e) => setUseArc(e.target.checked)} /> 🗄 보관함 포함{useArc && !arcData ? " (읽는 중…)" : ""}</label>}{archives.length > 0 && useArc && <button className={"chipbtn" + (arcScope === "mine" ? " on" : "")} style={{ fontSize: 11 }} onClick={() => setArcScope(arcScope === "mine" ? "all" : "mine")} title="보관함 중 지금 탭 계보만">{arcScope === "mine" ? "이 탭 계보만" : "모든 탭 보관분"}</button>}
          </div>
          <div className="digest-sum" style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
            <span>{active ? `${results.length}건${results.length > shown.length ? ` (앞 ${shown.length}건 표시)` : ""}` : "검색어를 넣거나 거르기를 고르세요"}</span>
            {results.length > 0 && <span style={{ display: "flex", gap: 6 }}><button className="gbtn" onClick={copy}>{copied || "⧉ 복사"}</button><button className="gbtn" onClick={() => saveFile(`MMM_moa_${[tag, per].filter(Boolean).join("_").replace(/[^A-Za-z0-9_-]/g, "") || (tag || per ? "filter" : "search")}_${new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10)}.md`, dump())}>⤓ 내보내기</button></span>}
          </div>
          <div className="search-list">
            {shown.map((l, i) => (
              <div key={i} className="search-i" onClick={() => { if (l.arc) onOpenArchive(l.arc.id, l.text); else if (l.tab) onJumpTab?.(l.tab, l.text); else if (l.node) onJump(l.node); }}>
                <div className="search-meta"><span>{l.date ? l.date.slice(5) : "—"}</span><span className={"search-src" + (l.arc ? " arc" : "")}>{l.src}{l.arc ? ` ${l.arc.start.slice(5)}~${l.arc.end.slice(5)}` : ""}</span>{[...l.tags, ...(l.ltags || [])].slice(0, 4).map((t, k) => <span key={k} className="search-tag">#{t}</span>)}</div>
                <div className="search-t">{snip(l.text)}</div>
              </div>
            ))}
          </div>
        </div>
        <div className="pefoot"><button className="gbtn" onClick={onClose}>닫기</button></div>
      </div>
    </div>
  );
}

// ── 불판 센터 ──────────────────────────────────────────
function PanCenter({ range, chars, storeUse, lastBackup, archives, onBackup, onBackupNow, onRollover, onOpen, onClose, plan, tabs = [], activeTab, carryKinds = {}, arcRemote, onSyncArc }) {
  const [step, setStep] = useState(0); // 0 처음, 1 내보냄, 2 진행중
  const big = chars > 60000 || (storeUse && storeUse.pct >= 70);
  const [prep, setPrep] = useState(false);
  const [o, setO] = useState(() => ({ pinned: true, wave: true, checks: { "": carryKinds[""] !== false, o: carryKinds.o !== false, buy: true }, recent: 0 }));
  useEffect(() => { onSyncArc?.(); }, []); // eslint-disable-line
  const tabName = (id) => { const t = tabs.find((x) => x.id === (id || "t0")) || tabs[0]; return t ? `${t.icon || ""} ${t.name}` : "탭"; };
  const groups = (() => { const m = {}; archives.forEach((a) => { const k = a.tab || "t0"; (m[k] = m[k] || []).push(a); }); const ks = Object.keys(m).sort((a, b) => (a === activeTab ? -1 : b === activeTab ? 1 : tabs.findIndex((t) => t.id === a) - tabs.findIndex((t) => t.id === b))); return ks.map((k) => [k, m[k]]); })();
  const secTitle = (sc) => (sc.hr.getAttribute("data-name") || "").trim() || "(이름 없는 구획)";
  if (prep && plan) return (
    <div className="overlay" onClick={onClose}>
      <div className="peditor" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 520 }}>
        <div className="pehead"><b>🗄 치우기 미리보기</b><span style={{ fontSize: 11, color: "var(--muted)" }}>{tabName(activeTab)} · {range.start} ~ {range.end}</span></div>
        <div className="pebody">
          <div className="tidy-sub">지금 불판 전체는 그대로 보관함에 들어가요(열람 전용 · 검색 가능). 새 불판에는 아래에서 고른 것만 이 순서로 따라와요.</div>
          <div className="tidy-sec">
            <label className="roll-o"><input type="checkbox" checked={o.pinned} onChange={(e) => setO({ ...o, pinned: e.target.checked })} /> <b>① 📌 고정 구획</b> <span className="tidy-sub">{plan.pinned.length}개</span></label>
            {o.pinned && plan.pinned.length > 0 && <div className="roll-l">{plan.pinned.map((sc, i) => <span key={i}>{secTitle(sc)}</span>)}</div>}
            <label className="roll-o"><input type="checkbox" checked={o.wave} onChange={(e) => setO({ ...o, wave: e.target.checked })} /> <b>② 〰 작업중 구획</b> <span className="tidy-sub">{plan.wave.length}개</span></label>
            {o.wave && plan.wave.length > 0 && <div className="roll-l">{plan.wave.map((sc, i) => <span key={i}>{secTitle(sc)}</span>)}</div>}
            <div className="roll-o"><b>③ 안 끝난 체크</b> {CK_KINDS.map(([k, g, n]) => <label key={k || "t"} className="roll-k"><input type="checkbox" checked={!!o.checks[k]} onChange={(e) => setO({ ...o, checks: { ...o.checks, [k]: e.target.checked } })} /> {g} {n} {plan.kinds[k]}</label>)}</div>
            <div className="roll-o"><b>④ 최근 내용</b> <select className="pein" style={{ width: "auto" }} value={o.recent} onChange={(e) => setO({ ...o, recent: +e.target.value })}><option value={0}>안 남김</option><option value={1}>오늘</option><option value={3}>최근 3일</option><option value={7}>최근 7일</option><option value={14}>최근 14일</option></select> <span className="tidy-sub">날짜선부터 통째로</span></div>
          </div>
          <div className="tidy-sub">맨 위엔 지도(블럭·구획·태그·사람·형광 메모 목록)와 범례 블럭이 남아요. 실행취소 기록에도 직전 상태가 남아요.</div>
        </div>
        <div className="pefoot"><button className="gbtn" onClick={() => setPrep(false)}>뒤로</button><button className="gbtn primary" disabled={step === 2} onClick={async () => { setStep(2); const ok = await onRollover(o); if (ok) onClose(); else setStep(0); }}>🗄 치우기</button></div>
      </div>
    </div>
  );
  return (
    <div className="overlay" onClick={onClose}>
      <div className="peditor" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 480 }}>
        <div className="pehead"><b>🗄 보관함 · 불판</b><span style={{ fontSize: 11, color: "var(--muted)" }}>Mess는 보관함으로, meaning은 남긴다</span></div>
        <div className="pebody">
          <div className="tidy-sec">
            <div className="tidy-h">지금 불판</div>
            <div className="tidy-sub">{range.start} ~ {range.end} · {chars.toLocaleString()}자{storeUse ? ` · 저장 공간 ${storeUse.pct < 1 ? "<1" : Math.round(storeUse.pct)}%` : ""}</div>
            <div className="tidy-sub">마지막 백업: {lastBackup || "없음"}</div>
            <div style={{ marginTop: 6 }}><button className="gbtn" onClick={onBackupNow}>⤓ 백업 묶음 받기 (.json + .md)</button></div>
          </div>
          <div className="tidy-sec">
            <div className="tidy-h">치우기 {big && <span className="storegauge warn" style={{ marginLeft: 6 }}>치울 때가 됐어요</span>}</div>
            <div className="tidy-sub">지금 불판은 통째로 보관함(열람 전용 · 검색됨)에 넣고, 고른 것만 새 불판으로 데려와요. 버리는 게 아니에요.</div>
            <div className="pan-steps" style={{ display: "flex", gap: 6, flexWrap: "wrap", marginTop: 6 }}>
              <button className="gbtn" onClick={async () => { if (await onBackup(range)) setStep(1); }}>{step >= 1 ? "✓ " : ""}파일로도 받아두기 (선택)</button>
              <button className="gbtn primary" onClick={() => setPrep(true)}>🗄 치우기 미리보기…</button>
            </div>
          </div>
          <div className="tidy-sec">
            <div className="tidy-h">보관함 {archives.length} <span className="tidy-sub" style={{ fontWeight: 400 }}>{arcRemote === "ok" ? "☁ 폰·PC 같이 봄" : arcRemote === "no-table" ? "☁ 서버 칸 없음 — 이 기기에만" : arcRemote === "off" ? "이 기기에만 (동기화 꺼짐)" : ""}</span>{arcRemote === "no-table" && <button className="gbtn" style={{ fontSize: 11, marginLeft: 6 }} onClick={() => onSyncArc?.(true)}>표 만들었어요 · 다시 확인</button>}</div>
            {archives.length === 0 && <div className="tidy-e">아직 없어요</div>}
            {groups.map(([k, L]) => <div key={k} className="arc-g"><div className="arc-gh">{tabName(k)} <span className="tidy-sub">{L.length}판</span></div>
              {L.map((a, i) => <div key={a.id} className="digest-i"><span className="digest-m">{i === 0 ? "🗄" : "🗂"}</span><span className="digest-t" style={{ cursor: "pointer" }} onClick={() => onOpen(a.id)}>{a.start} ~ {a.end}</span><span className="digest-c">{(a.chars || 0).toLocaleString()}자{a.remote ? " · ☁" : ""}</span><button className="gbtn" style={{ fontSize: 11 }} onClick={() => onOpen(a.id)}>열기</button></div>)}
            </div>)}
          </div>
        </div>
        <div className="pefoot"><button className="gbtn" onClick={onClose}>닫기</button></div>
      </div>
    </div>
  );
}

// ── 옛 불판 보기 (읽기 전용) ────────────────────────────────
// 한 번 탭: 요소(점선 사이) · 한 번 더: 구획(중요선·날짜선 사이) → 가져오기
// 되돌리기: 배포할 때마다 v/버전/ 에 남는 이전 앱 (데이터는 같이 씀)
function VersionList() {
  const [list, setList] = useState(null); const [open, setOpen] = useState(false);
  const root = (() => { const m = location.pathname.match(/^(.*?\/)v\/[^/]+\//); return m ? m[1] : location.pathname.replace(/[^/]*$/, ""); })();
  useEffect(() => { if (!open || list) return; fetch(root + "versions.json", { cache: "no-store" }).then((r) => r.ok ? r.json() : []).then((L) => setList(Array.isArray(L) ? L : [])).catch(() => setList([])); }, [open]); // eslint-disable-line
  if (location.protocol === "file:") return null;
  return (
    <div style={{ textAlign: "left", margin: "0 0 10px", fontSize: 12.5 }}>
      <button className="gbtn" onClick={() => setOpen(!open)}>🕰 이전 버전으로 열기 {open ? "▴" : "▾"}</button>
      {open && <div style={{ marginTop: 6 }}>
        <div className="tidy-sub" style={{ marginBottom: 4 }}>새 버전이 이상할 때 잠깐 쓰는 용도예요. 글은 그대로 보이지만, 이전 버전에서 고치면 그 뒤에 생긴 표시(새 체크 기호 등)가 빠질 수 있어요.</div>
        <a className="gbtn" style={{ display: "inline-block", marginRight: 4, textDecoration: "none" }} href={root}>● 최신</a>
        {list === null ? <span className="tidy-sub">불러오는 중…</span> : list.length === 0 ? <span className="tidy-sub">보관본 없음</span> : list.map((v) => <a key={v} className="gbtn" style={{ display: "inline-block", margin: "2px 4px 2px 0", textDecoration: "none", fontWeight: v === VERSION ? 700 : 400 }} href={`${root}v/${v}/`}>v{v}{v === VERSION ? " (지금)" : ""}</a>)}
      </div>}
    </div>
  );
}
function ArchiveViewer({ arc, onImport, onClose, tabs = [], inline, board, mode: vmode = "flow", onMode, foldWrap }) {
  const [barMin, setBarMin] = useState(false); const [findOpen, setFindOpen] = useState(false);
  const ref = useRef(null);
  const [aq, setAq] = useState(""); const [hitN, setHitN] = useState(0);
  const findIn = (key, nth = 0) => {
    const root = ref.current; if (!root || !key) return 0; const k = key.toLowerCase(); const hits = [];
    const tw = document.createTreeWalker(root, NodeFilter.SHOW_TEXT); let n; while ((n = tw.nextNode())) { const v = (n.nodeValue || "").toLowerCase(); let i = v.indexOf(k); while (i >= 0) { hits.push([n, i]); i = v.indexOf(k, i + k.length); } }
    if (!hits.length) return 0; const [hn, hi] = hits[((nth % hits.length) + hits.length) % hits.length];
    let f = hn.parentElement; while (f && f !== root) { if (f.getAttribute?.("data-folded") === "1") f.setAttribute("data-folded", "0"); f = f.parentElement; }
    const r = document.createRange(); r.setStart(hn, hi); r.setEnd(hn, Math.min(hn.nodeValue.length, hi + key.length)); const sl = window.getSelection(); sl.removeAllRanges(); sl.addRange(r);
    try { (hn.parentElement).scrollIntoView({ block: "center" }); } catch {}
    return hits.length;
  };
  useEffect(() => { if (!arc._focus) return; const t = setTimeout(() => { const base = arc._focus.replace(/[#@]{1,3}\S+/g, " ").replace(/\s+/g, " ").trim(); const key = base.slice(0, 24); if (!findIn(key)) if (!findIn(key.slice(0, 10))) findIn(base.split(" ").sort((x, y) => y.length - x.length)[0] || ""); }, 80); return () => clearTimeout(t); }, [arc]); // eslint-disable-line
  const tabT = tabs.find((x) => x.id === (arc.tab || "t0")) || tabs[0];
  const lastPick = useRef(null); // {range, mode, text}
  const [mode, setMode] = useState("");
  const inner = useMemo(() => { const t = document.createElement("div"); t.innerHTML = arc.html || ""; t.querySelectorAll(".sec-wrap").forEach((w) => { while (w.firstChild) w.parentNode.insertBefore(w.firstChild, w); w.remove(); }); t.querySelectorAll("[data-folded]").forEach((n) => n.removeAttribute("data-folded")); t.querySelectorAll(".blk-fold,.blk-gear").forEach((n) => n.remove()); return { __html: t.innerHTML }; }, [arc]);
  const pick = (e) => {
    const root = ref.current; if (!root) return;
    const sel = window.getSelection();
    // 직접 드래그해서 고른 선택은 그대로 둠
    if (sel.rangeCount && !sel.isCollapsed && (!lastPick.current || sel.toString() !== lastPick.current.text)) { lastPick.current = null; setMode("drag"); return; }
    let n = e.target;
    if (n === root || n.nodeType !== 1 || !root.contains(n)) { const cr = document.caretRangeFromPoint ? document.caretRangeFromPoint(e.clientX, e.clientY) : null; n = cr ? cr.startContainer : n; }
    while (n && n.parentNode !== root) n = n.parentNode; if (!n) return;
    const prev = lastPick.current;
    const expand = prev && prev.mode === "elem" && prev.range.intersectsNode(n);
    const isB = expand ? isSecB : isElemB;
    let s0 = n; if (!isB(n)) while (s0.previousSibling && !isB(s0.previousSibling)) s0 = s0.previousSibling;
    if (expand && !isB(s0) && s0.previousSibling && isSecB(s0.previousSibling)) s0 = s0.previousSibling;
    let e0 = n; while (e0.nextSibling && !isB(e0.nextSibling)) e0 = e0.nextSibling;
    const r = document.createRange(); r.setStartBefore(s0); r.setEndAfter(e0);
    sel.removeAllRanges(); sel.addRange(r);
    const m = expand ? "sec" : "elem";
    lastPick.current = { range: r.cloneRange(), mode: m, text: sel.toString() };
    setMode(m);
  };
  const take = () => {
    const sel = window.getSelection();
    if (!sel.rangeCount || sel.isCollapsed || !ref.current.contains(sel.getRangeAt(0).commonAncestorContainer)) { return; }
    const h = document.createElement("div"); h.appendChild(sel.getRangeAt(0).cloneContents());
    onImport(h.innerHTML);
  };
  const copySel = () => { const sel = window.getSelection(); const t = sel && !sel.isCollapsed && ref.current?.contains(sel.anchorNode) ? sel.toString() : ref.current?.innerText || ""; try { navigator.clipboard.writeText(t); } catch {} setCopied(true); setTimeout(() => setCopied(false), 1200); };
  const [copied, setCopied] = useState(false);
  const [svTick, setSvTick] = useState(0); useEffect(() => { setSvTick((t) => t + 1); }, [arc]);
  if (inline) return (
    <div className={"arc-inline" + (barMin ? " min" : "")}>
      <div className="arc-ibar app-chrome">
        <b className="arc-bn">🗄 {board}</b>{!barMin && <span className="tidy-sub">{arc.start} ~ {arc.end} · 보기 전용</span>}
        <span className="arc-vm" role="group" aria-label="보기">{[["flow", "흐름"], ["list", "목록"], ["cards", "카드"]].map(([k, l]) => <button key={k} className={"chipbtn" + (vmode === k ? " on" : "")} aria-pressed={vmode === k} onClick={() => onMode?.(k)}>{l}</button>)}</span>
        <button className="gbtn" onClick={() => setFindOpen((v) => !v)} aria-label="이 판에서 찾기" title="이 판에서 찾기">🔍</button>
        <button className="gbtn" onClick={copySel} title="고른 부분(없으면 전체) 복사">{copied ? "✓" : "⧉"}{barMin ? "" : " 복사"}</button>
        <button className="gbtn" onClick={take} title="고른 부분을 지금 판 끝으로">↩{barMin ? "" : " 꺼내오기"}</button>
        <button className="gbtn primary" onClick={onClose} title="지금 판으로">●{barMin ? "" : " 지금 판"}</button>
        <button className="gbtn" onClick={() => setBarMin((v) => !v)} aria-label={barMin ? "막대 펴기" : "막대 접기"} title={barMin ? "펴기" : "접기"}>{barMin ? "▾" : "▴"}</button>
        {findOpen && <input className="pein arc-q" autoFocus value={aq} onChange={(e) => setAq(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); if (vmode !== "flow") onMode?.("flow"); const n = hitN + (e.shiftKey ? -1 : 1); setHitN(n); setTimeout(() => findIn(aq, n), vmode !== "flow" ? 120 : 0); } }} placeholder="이 판에서 찾기 (Enter: 다음)" aria-label="이 판에서 찾기" />}
      </div>
      {!barMin && vmode === "flow" && <div className="tidy-sub" style={{ padding: "2px 4px" }}>한 번 탭: 요소 · 한 번 더: 구획 · 드래그로 직접 · {mode ? (mode === "elem" ? "요소 선택됨" : mode === "sec" ? "구획 선택됨" : "직접 고름") : ""}</div>}
      <div ref={ref} className={"editor arc-view" + (vmode !== "flow" ? " ed-away" : "")} onClick={pick} dangerouslySetInnerHTML={inner} />
      {vmode !== "flow" && <SectionView key={svTick} viewOnly ed={ref} mode={vmode} onMode={onMode} hlMeta={arc.hlMeta || {}} foldWrap={foldWrap} onEdited={() => {}} onGo={(n) => { onMode?.("flow"); setTimeout(() => { try { let f = n?.parentElement; while (f && f !== ref.current) { if (f.getAttribute?.("data-folded") === "1") f.setAttribute("data-folded", "0"); f = f.parentElement; } (n.nodeType === 1 ? n : n.parentElement).scrollIntoView({ block: "center" }); } catch {} }, 100); }} />}
    </div>
  );
  return (
    <div className="overlay" onClick={onClose}>
      <div className="peditor" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 760, width: "94vw" }}>
        <div className="pehead"><b>🗄 {tabT ? `${tabT.icon || ""} ${tabT.name} · ` : ""}{arc.start} ~ {arc.end}</b><span style={{ fontSize: 11, color: "var(--muted)" }}>열람 전용 · 고칠 건 꺼내와서</span></div>
        <div className="arc-find"><input className="pein" value={aq} onChange={(e) => setAq(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); const n = hitN + (e.shiftKey ? -1 : 1); setHitN(n); findIn(aq, n); } }} placeholder="이 보관분 안에서 찾기 (Enter: 다음)" aria-label="보관분 안에서 찾기" /><button className="gbtn" onClick={() => { const n = hitN + 1; setHitN(n); const c = findIn(aq, n); if (!c) setHitN(0); }}>찾기</button></div>
        <div className="tidy-sub" style={{ padding: "4px 14px" }}>한 번 탭: 요소 · 한 번 더 탭: 구획 · 드래그로 직접 골라도 돼요 {mode && <b> — {mode === "elem" ? "요소" : mode === "sec" ? "구획" : "직접 고른 부분"} 선택됨</b>}</div>
        <div ref={ref} className="editor arc-view" onClick={pick} dangerouslySetInnerHTML={inner} />
        <div className="pefoot">
          <button className="gbtn" onClick={onClose}>닫기</button>
          <button className="gbtn primary" onClick={take}>↩ 지금 불판으로 꺼내오기</button>
        </div>
      </div>
    </div>
  );
}

// ── 선 편집기 ──────────────────────────────────────────
function LineEditor({ data, onSave, onDelete, onMove, onShift, onGrab, otherTabs = [], onToTab, onCancel }) {
  const [moveTo, setMoveTo] = useState("");
  const [mvMode, setMvMode] = useState("move");
  const [style, setStyle] = useState(data.style === "double" ? "bold" : data.style);
  const [name, setName] = useState(data.name);
  const [tags, setTags] = useState(data.tags);
  const [time, setTime] = useState(data.time);
  const KINDS = [["dashed", "*** 점선", "요소 하나"], ["bold", "___ 중요선", "큰 구획"], ["wave", "- - - 물결선", "작업중"], ["solid", "--- 실선", "예전 선"]];
  const stamp = () => { const d = new Date(); const p = (n) => String(n).padStart(2, "0"); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`; };
  return (
    <div className="overlay" onClick={onCancel}>
      <div className="peditor" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 420 }}>
        <div className="pehead"><b>선</b><span style={{ fontSize: 11, color: "var(--muted)" }}>선은 아래 구간을 설명해요</span></div>
        <div className="pebody">
          <div className="lift-row">
            <span className="lift-k">⇡ 오늘 맨 아래로 끌올</span>
            <button className="gbtn primary" onClick={() => onMove(null, "move")} title="통째로 옮기고 원래 자리엔 ▷ 이사 표시">이사</button>
            <button className="gbtn" onClick={() => onMove(null, "copy")} title="원래 구간은 그대로 두고 사본을 아래에서 이어 쓰기 · 서로 링크">남기고 이어쓰기</button>
          </div>
          {otherTabs.length > 0 && <div className="lift-row">
            <span className="lift-k">⇄ 다른 탭으로 이사</span>
            {otherTabs.map((t) => <button key={t.id} className="gbtn" onClick={() => onToTab(t.id)}>{t.icon} {t.name}</button>)}
          </div>}
          <div className="lift-row">
            <span className="lift-k">⧉ 이 구간 통째로</span>
            <button className="gbtn" onClick={() => onGrab("select")}>선택</button>
            <button className="gbtn" onClick={() => onGrab("copy")}>복사 창</button>
          </div>
          <div className="lift-row">
            <span className="lift-k">↕ 자리 바꾸기</span>
            <button className="gbtn" onClick={() => onShift(-1)}>↑ 위로</button>
            <button className="gbtn" onClick={() => onShift(1)}>↓ 아래로</button>
          </div>
          <div className="pefl">종류</div>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 5, marginBottom: 8 }}>
            {KINDS.map(([k, l, d]) => <button key={k} className={"chipbtn" + (style === k ? " on" : "")} onClick={() => setStyle(k)} title={d}>{l}</button>)}
          </div>
          {data.style === "wave" && style === "dashed" && <div className="tidy-sub" style={{ marginBottom: 6 }}>물결 → 점선: 완료로 기록돼요</div>}
          <div className="pefl">이름 {style === "bold" && <span style={{ color: "var(--muted)", fontWeight: 400 }}>(이름 붙은 중요선은 왼쪽 끝을 눌러 접기)</span>}</div>
          <input className="pein" value={name} onChange={(e) => setName(e.target.value)} placeholder="예: 늘보 설화 — [[이름]]으로 링크 가능" />
          <button className={"gbtn" + (name.startsWith("📌") ? " primary" : "")} style={{ marginTop: 6 }} onClick={() => setName(name.startsWith("📌") ? name.replace(/^📌\s*/, "") : "📌 " + (name || "고정"))} title="이 구획을 화면 맨 위 고정 띠에 보이게 (이름 앞 📌로 저장)">{name.startsWith("📌") ? "📌 고정 풀기" : "📌 맨 위에 고정"}</button>
          <div className="pefl">태그 <span style={{ color: "var(--muted)", fontWeight: 400 }}>(아래 요소 전체에 적용)</span></div>
          <input className="pein" value={tags} onChange={(e) => setTags(e.target.value)} placeholder="영어 표현 (공백으로 구분)" />
          <TagHint value={tags} onPick={setTags} />
          <div className="pefl">시각</div>
          <div style={{ display: "flex", gap: 5 }}>
            <input className="pein" value={time} onChange={(e) => setTime(e.target.value)} placeholder="YYYY-MM-DD HH:MM" />
            <button className="gbtn" onClick={() => setTime(stamp())}>지금</button>
            {time && <button className="gbtn" onClick={() => setTime("")}>✕</button>}
          </div>
          {data.log && <><div className="pefl">상태 이력</div><div className="tidy-sub">〰 {data.log}</div></>}
          <div className="pefl" style={{ marginTop: 10 }}>⟲ 다른 선 아래로 <span style={{ color: "var(--muted)", fontWeight: 400 }}>(「{data.title}」)</span></div>
          <div style={{ display: "flex", gap: 5, marginBottom: 5 }}>
            <button className={"chipbtn" + (mvMode === "move" ? " on" : "")} onClick={() => setMvMode("move")}>이사</button>
            <button className={"chipbtn" + (mvMode === "copy" ? " on" : "")} onClick={() => setMvMode("copy")}>남기고 사본</button>
          </div>
          <div style={{ display: "flex", gap: 5 }}>
            <select className="pefield" style={{ flex: 1, minWidth: 0 }} value={moveTo} onChange={(e) => setMoveTo(e.target.value)}>
              <option value="">맨 아래 (오늘 쓰는 곳)</option>
              {(data.lines || []).map((l) => <option key={l.id} value={l.id}>{l.label} 아래</option>)}
            </select>
            <button className="gbtn primary" onClick={() => onMove(moveTo || null, mvMode)}>옮기기</button>
          </div>
        </div>
        <div className="pefoot">
          <button className="gbtn" onClick={onDelete} style={{ marginRight: "auto" }}>선 지우기</button>
          <button className="gbtn" onClick={onCancel}>취소</button>
          <button className="gbtn primary" onClick={() => onSave({ style, name, tags, time })}>저장</button>
        </div>
      </div>
    </div>
  );
}

function TagEdit({ label, tags, tabs = [], vis = "all", onVis, onRename, onDelete, onCancel }) {
  const [v, setV] = useState(label); const [q, setQ] = useState("");
  const others = tags.filter(([l]) => l !== label && (!q || l.toLowerCase().includes(q.toLowerCase())));
  const n = (tags.find(([l]) => l === label) || [])[1] || 0;
  return (
    <div className="overlay" onClick={onCancel}>
      <div className="peditor" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 440 }}>
        <div className="pehead"><b>✎ #{label}</b><span style={{ fontSize: 11, color: "var(--muted)" }}>{n}곳 · 본문·선·형광 메모·블럭 설명·📎 제목 전부</span></div>
        <div className="pebody">
          <div className="pefl">이름 바꾸기 (전체 수정)</div>
          <div style={{ display: "flex", gap: 5 }}><input className="pein" value={v} onChange={(e) => setV(e.target.value.replace(/^#/, ""))} onKeyDown={(e) => { if (e.key === "Enter") onRename(v); }} /><button className="gbtn primary" onClick={() => onRename(v)}>바꾸기</button></div>
          <div className="pefl" style={{ marginTop: 12 }}>다른 태그로 덮어쓰기 <span style={{ color: "var(--muted)", fontWeight: 400 }}>(누르면 #{label} → 그 태그로 합침)</span></div>
          <input className="pein" value={q} onChange={(e) => setQ(e.target.value)} placeholder="태그 찾기" />
          <div style={{ display: "flex", flexWrap: "wrap", gap: 4, maxHeight: 180, overflow: "auto", marginTop: 6 }}>{others.map(([l, c]) => <button key={l} className="chipbtn" onClick={() => { if (window.confirm(`#${label} ${n}곳을 전부 #${l}(으)로 바꿀까요?`)) onRename(l); }}>#{l} <small>{c}</small></button>)}</div>
          {tabs.length > 1 && onVis && <><div className="pefl" style={{ marginTop: 12 }}>보이는 탭 <span style={{ color: "var(--muted)", fontWeight: 400 }}>(다른 탭 목록·자동완성에서 숨김)</span></div><div style={{ display: "flex", gap: 4, flexWrap: "wrap" }}><button className={"chipbtn" + (vis === "all" ? " on" : "")} onClick={() => onVis("all")}>전체</button>{tabs.map((t) => <button key={t.id} className={"chipbtn" + (vis === t.id ? " on" : "")} onClick={() => onVis(t.id)}>{t.icon} {t.name}만</button>)}</div></>}
          <div className="pefl" style={{ marginTop: 12 }}>지우기</div>
          <button className="gbtn" onClick={() => { if (window.confirm(`#${label} 태그를 모든 곳에서 뺄까요? (글자는 그대로 남아요)`)) onDelete(); }}>✕ 이 태그 전부 빼기</button>
        </div>
        <div className="pefoot"><button className="gbtn" onClick={onCancel}>닫기</button></div>
      </div>
    </div>
  );
}

function HlTidy({ data, onPreview, onApply, onCopy, onCancel }) {
  const [tab, setTab] = useState(data.mode || "out"); const [txt, setTxt] = useState(""); const [pv, setPv] = useState(null);
  return (
    <div className="overlay" onClick={onCancel}>
      <div className="peditor" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 620, width: "min(620px,96vw)" }}>
        <div className="pehead"><b>📝 형광 정리</b><span style={{ fontSize: 11, color: "var(--muted)" }}>원문은 그대로 · 메모·태그·색만 바뀌어요</span></div>
        <div className="pebody">
          <div style={{ display: "flex", gap: 4, marginBottom: 8 }}><button className={"chipbtn" + (tab === "out" ? " on" : "")} onClick={() => setTab("out")}>① 꺼내기</button><button className={"chipbtn" + (tab === "in" ? " on" : "")} onClick={() => { setTab("in"); setPv(null); }}>② 정리본 붓기</button></div>
          {tab === "out" && <>
            <div className="tidy-sub">복사해서 메모장이나 Claude에서 손본 뒤 ②에 붙여넣으세요. 줄을 다른 <code>## 색</code> 아래로 옮기면 재분류, <code>## 빼기</code> 아래로 옮기면 형광 빼기.</div>
            <textarea className="pein" readOnly value={data.text} style={{ width: "100%", height: 300, fontFamily: "var(--mono, monospace)", fontSize: 12, marginTop: 6 }} />
          </>}
          {tab === "in" && !pv && <>
            <textarea className="pein" value={txt} onChange={(e) => setTxt(e.target.value)} placeholder="손본 정리본을 통째로 붙여넣기" style={{ width: "100%", height: 300, fontFamily: "var(--mono, monospace)", fontSize: 12 }} />
          </>}
          {tab === "in" && pv && <>
            <div className="tidy-sub">바뀜 {pv.rows.filter((r) => r.kind === "change").length} · 그대로 {pv.rows.filter((r) => r.kind === "same").length}{pv.rows.some((r) => r.kind === "missing") ? ` · 못 찾음 ${pv.rows.filter((r) => r.kind === "missing").length}` : ""}{pv.unknown.length ? ` · 모르는 색 이름: ${pv.unknown.join(", ")} (그 아래 줄은 색 안 바꿈)` : ""}</div>
            <div style={{ maxHeight: 320, overflow: "auto", marginTop: 6 }}>{pv.rows.filter((r) => r.kind === "change").map((r, i) => <label key={r.id} style={{ display: "flex", gap: 6, alignItems: "flex-start", fontSize: 13, padding: "4px 0", borderBottom: "1px solid var(--line)" }}><input type="checkbox" checked={r.on !== false} onChange={(e) => setPv((p) => ({ ...p, rows: p.rows.map((x) => x.id === r.id ? { ...x, on: e.target.checked } : x) }))} /><span style={{ flex: 1 }}><b>{r.txt}</b> <span style={{ color: "var(--accent)" }}>{r.ch.join(" · ")}</span>{r.slot !== "__rm" && <div className="tidy-sub" style={{ whiteSpace: "pre-wrap" }}>{r.note}{r.tags.length ? "  " + r.tags.map((t) => "#" + t).join(" ") : ""}</div>}</span></label>)}</div>
          </>}
        </div>
        <div className="pefoot">
          <button className="gbtn" onClick={onCancel}>닫기</button>
          {tab === "out" && <button className="gbtn primary" onClick={() => onCopy(data.text)}>복사</button>}
          {tab === "in" && !pv && <button className="gbtn primary" disabled={!txt.trim()} onClick={() => setPv(onPreview(txt))}>미리보기</button>}
          {tab === "in" && pv && <><button className="gbtn" onClick={() => setPv(null)}>다시 붙이기</button><button className="gbtn primary" onClick={() => onApply(pv.rows)}>적용</button></>}
        </div>
      </div>
    </div>
  );
}

function MergeTags({ tags, onOk, onCancel }) {
  const [sel, setSel] = useState([]); const [to, setTo] = useState(""); const [q, setQ] = useState("");
  const list = tags.filter(([l]) => !q || l.toLowerCase().includes(q.toLowerCase()));
  const tog = (l) => { setSel((s) => s.includes(l) ? s.filter((x) => x !== l) : [...s, l]); if (!to) setTo(l); };
  return (
    <div className="overlay" onClick={onCancel}>
      <div className="peditor" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 460 }}>
        <div className="pehead"><b>🔀 태그 합치기</b><span style={{ fontSize: 11, color: "var(--muted)" }}>본문·선·형광 메모·블럭 설명·📎 제목까지</span></div>
        <div className="pebody">
          <input className="pein" value={q} onChange={(e) => setQ(e.target.value)} placeholder="태그 찾기" />
          <div style={{ display: "flex", flexWrap: "wrap", gap: 4, maxHeight: 220, overflow: "auto", margin: "6px 0" }}>{list.map(([l, n]) => <button key={l} className={"chipbtn" + (sel.includes(l) ? " on" : "")} onClick={() => tog(l)}>#{l} <small>{n}</small></button>)}</div>
          <div className="pefl">합칠 이름 <span style={{ color: "var(--muted)", fontWeight: 400 }}>(고른 것 중 하나 누르거나 새로 쓰기)</span></div>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 4, marginBottom: 4 }}>{sel.map((l) => <button key={l} className={"chipbtn" + (to === l ? " on" : "")} onClick={() => setTo(l)}>#{l}</button>)}</div>
          <input className="pein" value={to} onChange={(e) => setTo(e.target.value.replace(/^#/, ""))} placeholder="예: 영어" />
          <TagHint value={to} onPick={(v) => setTo(v.trim().replace(/^#/, ""))} />
          {sel.length > 0 && to && <div className="tidy-sub">{sel.filter((x) => x !== to).map((x) => "#" + x).join(" ")} → #{to}</div>}
        </div>
        <div className="pefoot"><button className="gbtn" onClick={onCancel}>취소</button><button className="gbtn primary" disabled={!to || !sel.filter((x) => x !== to).length} onClick={() => onOk(sel, to)}>합치기</button></div>
      </div>
    </div>
  );
}

function TablePick({ onOk, onCancel }) {
  const [c, setC] = useState(3); const [r, setR] = useState(3);
  const step = (v, set, d, lo, hi) => set(Math.min(hi, Math.max(lo, v + d)));
  const Row = ({ label, v, set, lo, hi }) => <div style={{ display: "flex", alignItems: "center", gap: 8, margin: "6px 0" }}><span style={{ width: 70 }}>{label}</span><button className="gbtn" onClick={() => step(v, set, -1, lo, hi)}>−</button><b style={{ minWidth: 24, textAlign: "center" }}>{v}</b><button className="gbtn" onClick={() => step(v, set, 1, lo, hi)}>＋</button></div>;
  return (
    <div className="overlay" onClick={onCancel}>
      <div className="peditor" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 320 }}>
        <div className="pehead"><b>▦ 표 만들기</b><span style={{ fontSize: 11, color: "var(--muted)" }}>첫 줄은 머리줄</span></div>
        <div className="pebody">
          <Row label="칸 (가로)" v={c} set={setC} lo={1} hi={10} />
          <Row label="줄 (세로)" v={r} set={setR} lo={2} hi={30} />
          <div className="md-table" style={{ display: "table", margin: "8px 0", pointerEvents: "none", fontSize: 10 }}><div style={{ display: "table-row-group" }}>{Array.from({ length: Math.min(r, 6) }, (_, i) => <div key={i} style={{ display: "table-row" }}>{Array.from({ length: Math.min(c, 8) }, (_, j) => <div key={j} style={{ display: "table-cell", border: "1px solid var(--line)", width: 18, height: 10, background: i ? "none" : "var(--bar2)" }} />)}</div>)}</div></div>
          <div className="tidy-sub">너비는 글에 맞춰 저절로 · 나중에 칸 길게 눌러 줄·칸 추가/삭제</div>
        </div>
        <div className="pefoot"><button className="gbtn" onClick={onCancel}>취소</button><button className="gbtn primary" onClick={() => onOk(c, r)}>넣기</button></div>
      </div>
    </div>
  );
}

function IntakeBar({ data, tags, onOk, onSkip }) {
  const [t, setT] = useState(data.title); const [sel, setSel] = useState(data.cur || []); const [extra, setExtra] = useState("");
  const all = [...sel.filter((x) => !tags.includes(x)), ...tags];
  const add = () => { const raw = extra.trim(); const v = raw[0] === "@" ? "@" + raw.slice(1).replace(/^@/, "").replace(/\s+/g, "_") : raw.replace(/^#/, "").replace(/\s+/g, "_"); if (v && !sel.includes(v)) setSel([...sel, v]); setExtra(""); };
  return (
    <div className="intake">
      <div className="intake-h">📥 들어온 스크랩 — 태그·제목? <span className="intake-k">안 해도 그대로 들어가 있어요</span></div>
      {data.peek && <div className="intake-k" style={{ margin: "-2px 0 6px", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>「{data.peek}…」</div>}
      <input className="pein" value={t} onChange={(e) => setT(e.target.value)} placeholder="제목 (접었을 때 보이는 줄)" />
      <div className="intake-tags">{all.map((x) => <button key={x} className={"chipbtn" + (sel.includes(x) ? " on" : "") + (x[0] === "@" ? " intake-p" : "")} onClick={() => setSel(sel.includes(x) ? sel.filter((y) => y !== x) : [...sel, x])}>{x[0] === "@" ? x : "#" + x}</button>)}
        <input className="pein intake-new" value={extra} onChange={(e) => setExtra(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); add(); } }} onBlur={add} placeholder="+ 새 태그" /></div>
      <div className="intake-f"><button className="gbtn" onClick={onSkip}>건너뛰기</button><button className="gbtn primary" onClick={() => onOk(t, sel)}>달기</button></div>
    </div>
  );
}

function SchedPick({ data, onOk, onCancel }) {
  const [d, setD] = useState(data.date); const [t, setT] = useState(data.time); const [e2, setE] = useState(data.end);
  return (
    <div className="overlay" onClick={onCancel}>
      <div className="peditor" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 380 }}>
        <div className="pehead"><b>📅 일정</b><span style={{ fontSize: 11, color: "var(--muted)" }}>줄 앞에 📅날짜가 붙어요 · 직접 쳐도 돼요</span></div>
        <div className="pebody">
          <div className="pefl">날짜</div><input className="pein" type="date" value={d} onChange={(e) => setD(e.target.value)} />
          <div className="pefl">시간 <span style={{ color: "var(--muted)", fontWeight: 400 }}>(없어도 됨)</span></div>
          <div style={{ display: "flex", gap: 5 }}><input className="pein" type="time" value={t} onChange={(e) => setT(e.target.value)} />{t && <button className="gbtn" onClick={() => setT("")}>✕</button>}</div>
          <div className="pefl">끝나는 날 <span style={{ color: "var(--muted)", fontWeight: 400 }}>(기간일 때만)</span></div>
          <div style={{ display: "flex", gap: 5 }}><input className="pein" type="date" value={e2} min={d} onChange={(e) => setE(e.target.value)} />{e2 && <button className="gbtn" onClick={() => setE("")}>✕</button>}</div>
          <div className="tidy-sub" style={{ marginTop: 8 }}>모양: 📅{d}{t ? " " + t : ""}{e2 && e2 > d ? "~" + e2.slice(5) : ""}</div>
        </div>
        <div className="pefoot"><button className="gbtn" onClick={onCancel}>취소</button><button className="gbtn primary" onClick={() => onOk({ date: d, time: t, end: e2 })}>넣기</button></div>
      </div>
    </div>
  );
}

// 태그·사람이 많아도 화면을 안 덮는 고르기: 고른 것 → 찾기 → 자주 쓰는 몇 개 → 전체(높이 제한 스크롤) / 접기
function ChipPicker({ items, selected = [], onToggle, onClear, label = "필터", top = 6, single = false, allLabel }) {
  const [q, setQ] = useState(""); const [more, setMore] = useState(false); const [open, setOpen] = useState(true);
  const sel = new Set(selected); const ql = q.trim().toLowerCase().replace(/^[#@]/, "");
  const rest = items.filter((it) => !sel.has(it.key) && (!ql || it.text.toLowerCase().replace(/^[#@]/, "").includes(ql)));
  const shown = more || ql ? rest : rest.slice(0, top);
  const chip = (it, on) => <button key={it.key} className={"chipbtn" + (on ? " on" : "")} aria-pressed={on} onClick={() => onToggle(it.key)}>{it.text}{it.count != null && <small> {it.count}</small>}{on && !single ? " ✕" : ""}</button>;
  return <div className="cpick">
    <div className="cpick-h"><button className="cpick-t" onClick={() => setOpen(!open)} aria-expanded={open}>{label} {open ? "▾" : "▸"}</button>
      {allLabel && <button className={"chipbtn" + (!selected.length ? " on" : "")} onClick={() => onClear?.()}>{allLabel}</button>}
      {items.filter((it) => sel.has(it.key)).map((it) => chip(it, true))}
      {!allLabel && selected.length > 0 && <button className="chipbtn" onClick={() => onClear?.()}>해제</button>}
      {!open && rest.length > 0 && <span className="cpick-k">{items.length}개 중 고르기</span>}
    </div>
    {open && <>
      <div className="cpick-row"><input className="pein cpick-q" value={q} onChange={(e) => setQ(e.target.value)} placeholder="찾기" aria-label={label + " 찾기"} />{shown.map((it) => chip(it, false))}{!ql && rest.length > top && <button className="chipbtn" onClick={() => setMore(!more)}>{more ? "줄이기 ▴" : `전체 ${rest.length}개 ▾`}</button>}{ql && !rest.length && <span className="cpick-k">없어요</span>}</div>
    </>}
  </div>;
}
function YearEgg({ year, onDone }) {
  const still = typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  const C = ["#FFF176", "#A7E8F0", "#C5E886", "#F3B0D4", "#FFCFA8"];
  const bits = useMemo(() => Array.from({ length: still ? 0 : 70 }, (_, i) => ({ l: Math.random() * 100, d: Math.random() * 2.2, t: 2.6 + Math.random() * 2.2, s: 8 + Math.random() * 12, r: Math.random() * 360, c: C[i % 5] })), []); // eslint-disable-line
  useEffect(() => { const t = setTimeout(onDone, still ? 6000 : 7500); return () => clearTimeout(t); }, []); // eslint-disable-line
  return <div className="yegg" onClick={onDone} role="dialog" aria-label={`${year}년`}>
    {bits.map((b, i) => <span key={i} className="yegg-b" style={{ left: b.l + "%", width: b.s, height: b.s * 0.82, background: b.c, animationDelay: b.d + "s", animationDuration: b.t + "s", transform: `rotate(${b.r}deg)` }} />)}
    <div className="yegg-card"><div className="yegg-y">{year}</div><div className="yegg-t">한 판 더 지저분하게.</div><div className="yegg-s">Mess now, meaning later.</div></div>
  </div>;
}
function ThreadPick({ data, onOk, onCancel }) {
  const list = data.tw.thread || []; const fi = Math.max(0, list.findIndex((p) => p.id === data.tw.focalId));
  const [sel, setSel] = useState(() => new Set(list.map((_, i) => i)));
  const tog = (i) => { const n = new Set(sel); n.has(i) ? n.delete(i) : n.add(i); setSel(n); };
  const range = (a, b) => setSel(new Set(list.map((_, i) => i).filter((i) => i >= a && i <= b)));
  const picked = list.filter((_, i) => sel.has(i));
  return (
    <div className="overlay" onClick={onCancel}>
      <div className="peditor" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 520, width: "min(520px,95vw)" }}>
        <div className="pehead"><b>𝕏 타래 {list.length}개</b><span style={{ fontSize: 11, color: "var(--muted)" }}>@{data.tw.handle} 본인이 이어 단 글 · 고른 것만 스크랩 하나로</span></div>
        <div className="pebody">
          <div style={{ display: "flex", gap: 4, flexWrap: "wrap", marginBottom: 6 }}>
            <button className="chipbtn" onClick={() => range(0, list.length - 1)}>전부</button>
            <button className="chipbtn" onClick={() => range(fi, fi)}>붙인 글만</button>
            <button className="chipbtn" onClick={() => range(0, fi)}>처음~붙인 글</button>
            <button className="chipbtn" onClick={() => range(fi, list.length - 1)}>붙인 글~끝</button>
            <button className="chipbtn" onClick={() => setSel(new Set())}>다 빼기</button>
          </div>
          <div className="thr-list">{list.map((p, i) => <label key={p.id || i} className={"thr-i" + (sel.has(i) ? "" : " off") + (i === fi ? " focal" : "")}><input type="checkbox" checked={sel.has(i)} onChange={() => tog(i)} /><span className="thr-n">{i + 1}</span><span className="thr-t">{p.text || "(사진만)"}{p.media.length ? <span className="thr-m"> 🖼×{p.media.length}</span> : null}</span></label>)}</div>
          <div className="intake-k" style={{ marginTop: 6 }}>⋯ → 🔗 SNS 설정에서 "타래: 묻기 / 전부 / 글 하나만"을 바꿀 수 있어요</div>
        </div>
        <div className="pefoot"><button className="gbtn" onClick={onCancel}>취소</button><button className="gbtn primary" disabled={!picked.length} onClick={() => onOk(picked)}>{picked.length}개 스크랩</button></div>
      </div>
    </div>
  );
}
function ScrapMenu({ data, onAct, onCancel }) {
  const [t, setT] = useState(data.title); const [tg, setTg] = useState(data.tags || ""); const [nt, setNt] = useState(data.note || "");
  return (
    <div className="overlay" onClick={onCancel}>
      <div className="peditor" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 440 }}>
        <div className="pehead"><b>📎 접기</b><span style={{ fontSize: 11, color: "var(--muted)" }}>제목 줄 길게 누르면 이 창</span></div>
        <div className="pebody">
          <div className="pefl">제목</div>
          <div style={{ display: "flex", gap: 5 }}><input className="pein" value={t} onChange={(e) => setT(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") onAct("title", t); }} /><button className="gbtn primary" onClick={() => onAct("title", t)}>바꾸기</button></div>
          {data.lines.length > 0 && <div style={{ display: "flex", flexWrap: "wrap", gap: 4, marginTop: 6 }}>{data.lines.map((l, i) => <button key={i} className="chipbtn" style={{ whiteSpace: "normal", textAlign: "left" }} onClick={() => setT(l)}>{l}</button>)}</div>}
          <div className="pefl" style={{ marginTop: 10 }}>태그·사람 <span style={{ color: "var(--muted)", fontWeight: 400 }}>(접기 머리에 붙어 같이 다녀요)</span></div>
          <div style={{ display: "flex", gap: 5 }}><input className="pein" value={tg} onChange={(e) => setTg(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") onAct("tags", tg); }} placeholder="#twitter #여행 @늘보" /><button className="gbtn primary" onClick={() => onAct("tags", tg)}>바꾸기</button></div>
          <TagHint value={tg} onPick={setTg} />
          <div className="pefl" style={{ marginTop: 10 }}>💬 코멘트 <span style={{ color: "var(--muted)", fontWeight: 400 }}>(내 생각·메모 · 펼치면 맨 아래 상자, 접으면 머리에 💬)</span></div>
          <textarea className="pein" rows={3} value={nt} onChange={(e) => setNt(e.target.value)} placeholder="이 글에 대한 내 메모" style={{ resize: "vertical", fontFamily: "inherit" }} />
          <div style={{ display: "flex", gap: 5, marginTop: 4 }}><button className="gbtn primary" onClick={() => onAct("note", nt)}>{data.note ? "코멘트 고치기" : "코멘트 달기"}</button>{data.note && <button className="gbtn" onClick={() => onAct("note", "")}>지우기</button>}</div>
          <div className="pefl" style={{ marginTop: 12 }}>하기</div>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 5 }}>
            <button className="gbtn" onClick={() => onAct("unwrap")} title="상자만 없애고 글은 그 자리에 · 제목은 굵은 첫 줄로">⤓ 접기 풀기</button>
            <button className="gbtn" onClick={() => onAct("block")} title="이름·대안·상태가 붙는 블럭으로">▤ 블럭으로 키우기</button>
            <button className="gbtn" onClick={() => onAct("copy")}>⧉ 복사 창</button>
            <button className="gbtn" onClick={() => onAct("merge")} title="쪼개진 접기 복구: 바로 아래 이어진 같은 제목 접기들을 하나로">⇊ 아래 같은 제목 합치기</button>
            <button className="gbtn" onClick={() => onAct("lift")}>⇡ 오늘 맨 아래로</button>
            <button className="gbtn" onClick={() => onAct("move")} title="한 칸씩 위아래로 · 선·날짜선 넘기">↕ 위치 옮기기</button>
            <button className="gbtn" onClick={() => onAct("openline")} title="이 접기 바로 아래에 빈 줄 열기">↵ 아래에 줄</button>
            <button className="gbtn" onClick={() => onAct("del")} style={{ marginLeft: "auto" }}>✕ 통째로 지우기</button>
          </div>
        </div>
        <div className="pefoot"><button className="gbtn" onClick={onCancel}>닫기</button></div>
      </div>
    </div>
  );
}

function TitlePick({ data, onPick, onCancel }) {
  const [txt, setTxt] = useState("");
  return (
    <div className="overlay" onClick={onCancel}>
      <div className="peditor" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 440 }}>
        <div className="pehead"><b>🏷 블럭 제목</b><span style={{ fontSize: 11, color: "var(--muted)" }}>맨 위 › 줄 · 접어도 이 줄은 보여요</span></div>
        <div className="pebody">
          <div className="pefl">새로 쓰기</div>
          <div style={{ display: "flex", gap: 5 }}>
            <input className="pein" value={txt} onChange={(e) => setTxt(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && txt.trim()) onPick({ text: txt.trim() }); }} placeholder="예: 마담 비어딤 탄생설화" />
            <button className="gbtn primary" disabled={!txt.trim()} onClick={() => onPick({ text: txt.trim() })}>달기</button>
          </div>
          {data.lines.length > 0 && <>
            <div className="pefl" style={{ marginTop: 10 }}>본문 줄을 제목으로 <span style={{ color: "var(--muted)", fontWeight: 400 }}>(누른 줄이 맨 위로 올라가요 · 선 이름은 복사만)</span></div>
            <div style={{ display: "flex", flexDirection: "column", gap: 4, maxHeight: 260, overflow: "auto" }}>
              {data.lines.map((l, i) => <button key={i} className="gbtn" style={{ textAlign: "left", whiteSpace: "normal" }} onClick={() => onPick({ idx: i })}>{l.hr ? "━ " : ""}{l.text}</button>)}
            </div>
          </>}
        </div>
        <div className="pefoot"><button className="gbtn" onClick={onCancel}>{data.has ? "그대로 두기" : "제목 없이"}</button></div>
      </div>
    </div>
  );
}

// ── 블럭 편집기 (정보 + 대안 스택) ──────────────────────
function BlockEditor({ data, onSave, onCancel, onJump, onReselect, onDissolve, onFold, onConvert, onAddLink, onRemoveLink, onJumpLabel, onRead, onExport, onAddDesc, onPickTitle, onToScrap, people, tags }) {
  const [label, setLabel] = useState(data.label);
  const [desc, setDesc] = useState(data.desc || "");
  const [status, setStatus] = useState(data.status || "");
  const [useDesc, setUseDesc] = useState(!!(data.desc || "").trim());
  const [variants, setVariants] = useState(data.variants || [""]);
  const [vTitles, setVTitles] = useState(data.vTitles || []);
  const [exportAll, setExportAll] = useState(!!data.exportAll);
  const vChars = (h) => { const d = document.createElement("div"); d.innerHTML = h || ""; d.querySelectorAll(EXPORT_SKIP).forEach((n) => n.remove()); return (d.textContent || "").replace(/[\s\u200B]/g, "").length; };
  const setVT = (i, v) => setVTitles((t) => { const n = [...t]; while (n.length <= i) n.push(""); n[i] = v; return n; });
  const [active, setActive] = useState(data.active || 0);
  const [dissolveMode, setDissolveMode] = useState(false);
  const [keepSet, setKeepSet] = useState(() => new Set([data.active || 0]));
  const [links, setLinks] = useState(data.links || []);
  const [pick, setPick] = useState("");
  const addLink = () => { if (pick && !links.includes(pick)) { setLinks((l) => [...l, pick]); onAddLink?.(pick); setPick(""); } };
  const rmLink = (t) => { setLinks((l) => l.filter((x) => x !== t)); onRemoveLink?.(t); };

  const addVCopy = () => { setVariants((vs) => [...vs, vs[active] || ""]); setActive(variants.length); };
  const addVBlank = () => { setVariants((vs) => [...vs, ""]); setActive(variants.length); };
  const delV = (i) => { if (variants.length <= 1) return; setVariants((vs) => vs.filter((_, n) => n !== i)); setVTitles((t) => t.filter((_, n) => n !== i)); setActive((a) => (a >= i ? Math.max(0, a - 1) : a)); };
  const toggleKeep = (i) => setKeepSet((s) => { const n = new Set(s); n.has(i) ? n.delete(i) : n.add(i); return n; });
  const sup = (k) => ["⁰", "¹", "²", "³", "⁴", "⁵", "⁶", "⁷", "⁸", "⁹"][k] || k;
  return (
    <div style={ST.overlay} onClick={onCancel}>
      <div className="bedit" onClick={(e) => e.stopPropagation()}>
        <div className="pehead"><span style={{ fontWeight: 700 }}>▤ 블럭 정보</span><span style={{ float: "right", display: "flex", gap: 6, flexWrap: "wrap" }}><button className="gbtn" onClick={onFold} title="접기/펼치기">접기 ▸</button><button className="gbtn" onClick={onRead} title="칩·마커 없이 깨끗한 글로">📖 읽기</button><button className="gbtn" onClick={onExport} title="이 구획만 각주 포함 텍스트로 내보내기">⤓ 이 구획</button><button className="gbtn" onClick={onJump}>본문에서 →</button></span></div>
        <label className="pelbl2">블럭 이름 <span style={{ color: "var(--muted)", fontWeight: 400 }}>(접었을 때 안 보이면 첫 줄이 제목으로 쓰여요)</span></label>
        <input className="pein" value={label} onChange={(e) => setLabel(e.target.value)} />
        <label className="pelbl2">좌측 상태 라벨 <span style={{ color: "var(--muted)", fontWeight: 400 }}>(선택)</span></label>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 5, alignItems: "center" }}>
          {Object.keys(BLK_STATUS).map((s) => <button key={s} className={"chipbtn" + (status === s ? " on" : "")} onClick={() => setStatus(status === s ? "" : s)}>{s}</button>)}
          <input className="pein" style={{ maxWidth: 110 }} value={BLK_STATUS[status] ? "" : status} onChange={(e) => setStatus(e.target.value)} placeholder="직접 입력" />
          {status && <button className="gbtn" onClick={() => setStatus("")}>✕</button>}
        </div>
        <label className="pelbl2">설명 줄 <span style={{ color: "var(--muted)", fontWeight: 400 }}>(블럭 첫 줄 › — 본문에서 바로 써요, #태그·@사람 그대로)</span></label>
        <div style={{ display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap", marginBottom: 6 }}>{data.descLine ? <span className="tidy-sub">› {data.descLine}</span> : <button className="gbtn" onClick={() => onAddDesc?.()}>＋ 설명 줄 넣기</button>}<button className="gbtn" onClick={() => onPickTitle?.()}>🏷 제목 {data.descLine ? "바꾸기" : "고르기"}</button><button className="gbtn" onClick={() => onToScrap?.()} title="블럭을 가벼운 📎 접기로">📎 접기로 줄이기</button></div>

        <label className="pelbl2">🧵 실 잇기 (연결) <span style={{ color: "var(--muted)", fontWeight: 400 }}>· 다른 블럭과 엮기</span></label>
        <div className="linkbox">
          {links.length === 0 && <div className="menu-e" style={{ padding: "2px 0" }}>연결된 블럭 없음</div>}
          {links.map((t) => (
            <span key={t} className="linkchip"><button className="linkchip-j" onClick={() => onJumpLabel?.(t)} title="이 블럭으로">▤ {t}</button><button className="linkchip-x" onClick={() => rmLink(t)}>✕</button></span>
          ))}
          {data.allBlocks.length > 0 && (
            <span style={{ display: "inline-flex", gap: 4 }}>
              <select className="pefield" style={{ maxWidth: 160 }} value={pick} onChange={(e) => setPick(e.target.value)}>
                <option value="">+ 블럭 선택…</option>
                {data.allBlocks.filter((l) => !links.includes(l)).map((l) => <option key={l} value={l}>{l}</option>)}
              </select>
              <button className="gbtn" onClick={addLink} disabled={!pick}>잇기</button>
            </span>
          )}
        </div>
        {data.backlinks.length > 0 && (
          <div className="backlinks">← 역참조: {data.backlinks.map((bl) => <button key={bl} className="bl-chip" onClick={() => onJumpLabel?.(bl)}>▤ {bl}</button>)}</div>
        )}

        <label className="pelbl2">대안 스택 <span style={{ color: "var(--muted)", fontWeight: 400 }}>· 현재 본문: <b style={{ color: "var(--accent)" }}>{active + 1}안</b> (▤{sup(variants.length > 1 ? active + 1 : 0)})</span></label>
        <div className="vtabs">
          {variants.map((_, i) => (
            <button key={i} className={"vtab" + (active === i ? " on" : "")} onClick={() => setActive(i)}>{i + 1}안{vTitles[i] ? " · " + vTitles[i] : ""} <small style={{ opacity: 0.7 }}>{vChars(variants[i])}자</small>{active === i ? " ●" : ""}</button>
          ))}
          <button className="vtab add" onClick={addVCopy} title="지금 안을 그대로 복사해서 새 안">+ 복사 안</button>
          <button className="vtab add" onClick={addVBlank} title="빈 새 안 — 처음부터">+ 빈 안</button>
        </div>
        <div className="vedit">
          <div className="vedit-head">
            <span>{active + 1}안 · {vChars(variants[active])}자 {active === (data.active || 0) ? "· 현재 본문에 표시 중" : "· 미리보기"}</span>
            {variants.length > 1 && <button className="mini-link" onClick={() => delV(active)}>이 안 삭제</button>}
          </div>
          <input className="pefield" style={{ width: "100%", margin: "4px 0" }} value={vTitles[active] || ""} onChange={(e) => setVT(active, e.target.value)} placeholder={`${active + 1}안 제목 (선택) — 예: 짧게 / 정중하게`} />
          <div className="vpreview">{htmlPreview(variants[active]) || <span style={{ color: "var(--muted)" }}>(빈 안 — 저장·전환 후 본문에서 내용을 쓰세요)</span>}</div>
        </div>
        {variants.length > 1 && <label className="pelbl2" style={{ display: "flex", alignItems: "center", gap: 7, cursor: "pointer", fontWeight: 400 }}><input type="checkbox" checked={exportAll} onChange={(e) => setExportAll(e.target.checked)} /> 내보낼 때 {variants.map((_, i) => i + 1).join("·")}안 모두 함께 (안마다 제목 붙음)</label>}

        <div className="binfo">
          <div><b>생성</b> {data.created}</div>
          <div><b>편집</b> {data.edited}</div>
          <div><b>분량</b> {data.chars}자 · {data.words}단어</div>
          {data.tags.length > 0 && <div><b>포함 태그</b> {data.tags.map((t) => "#" + t).join(" ")}</div>}
          {data.people.length > 0 && <div><b>포함 사람</b> {data.people.map((t) => "@" + t).join(" ")}</div>}
        </div>

        {/* 범위 재설정 / 해제 / 전환 */}
        {!dissolveMode ? (
          <div className="brow-actions">
            <button className="gbtn" onClick={onReselect} title="덮는 범위를 다시 지정">⤢ 범위 재설정</button>
            <button className="gbtn" onClick={() => setDissolveMode(true)} title="블럭 껍데기를 벗김">⊟ 블럭 해제</button>
            <span className="conv-wrap">
              <button className="gbtn">↱ 전환 ▾</button>
              <span className="conv-menu">
                {CONV_TARGETS.filter((t) => t !== "block").map((t) => <button key={t} className="menu-i" onClick={() => onConvert(t)}>→ {CONV_NAME[t]}(으)로</button>)}
              </span>
            </span>
          </div>
        ) : (
          <div className="dissolve-box">
            <div className="dissolve-h">해제하면서 본문에 남길 안을 고르세요 {variants.length > 1 ? "(복수 선택 가능)" : ""}</div>
            {variants.map((v, i) => (
              <label key={i} className="dissolve-i">
                <input type="checkbox" checked={keepSet.has(i)} onChange={() => toggleKeep(i)} />
                <b>{i + 1}안</b> <span style={{ color: "var(--muted)" }}>{htmlPreview(v).slice(0, 40) || "(빈 안)"}</span>
              </label>
            ))}
            <div className="pebtns">
              <button className="gbtn" onClick={() => setDissolveMode(false)}>취소</button>
              <button className="gbtn primary" onClick={() => onDissolve([...keepSet].sort((a, b) => a - b))}>해제 · {keepSet.size}개 남기기</button>
            </div>
          </div>
        )}

        <div className="pebtns">
          <button className="gbtn" onClick={onCancel}>닫기</button>
          <button className="gbtn primary" onClick={() => onSave({ id: data.id, label: label.trim(), desc: "", status, variants, active, vTitles: variants.map((_, i) => (vTitles[i] || "").trim()), exportAll })}>저장 · {active + 1}안 적용</button>
        </div>
      </div>
    </div>
  );
}

// #태그 @사람 을 인식해 라벨 pill로 보여주는 한 줄 입력 (설명용)
function RichLine({ value, onChange, people, tags, placeholder }) {
  // 간단 구현: 텍스트 input + 아래에 인식된 태그/사람 미리보기
  const found = [];
  (value.match(/(@@|@|#)([^\s@#]+)/g) || []).forEach((tok) => {
    const sym = tok.startsWith("@@") ? "@@" : tok[0];
    const name = tok.replace(/^(@@|@|#)/, "");
    found.push({ sym, name });
  });
  return (
    <div>
      <input className="pein" value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} style={{ marginBottom: found.length ? 4 : 10 }} />
      {found.length > 0 && (
        <div style={{ display: "flex", flexWrap: "wrap", gap: 4, marginBottom: 10 }}>
          {found.map((f, i) => {
            const [bg, fg] = colorOf(f.name);
            return <span key={i} className="rl-pill" style={{ background: bg, color: fg }}>{f.sym === "#" ? "#" : "@"}{f.name}</span>;
          })}
        </div>
      )}
    </div>
  );
}

// ── 북마크 편집기 ────────────────────────────────────────
function BookmarkEditor({ data, onSave, onCancel, people, tags }) {
  const [name, setName] = useState(data.name || "");
  const [desc, setDesc] = useState(data.desc || "");
  const [fields, setFields] = useState(data.fields || {});
  const [nk, setNk] = useState(""); const [nv, setNv] = useState("");
  const addF = () => { if (nk.trim()) { setFields((f) => ({ ...f, [nk.trim()]: nv })); setNk(""); setNv(""); } };
  return (
    <div style={ST.overlay} onClick={onCancel}>
      <div className="pedit" onClick={(e) => e.stopPropagation()}>
        <div className="pehead"><span style={{ fontWeight: 700 }}>★ 북마크 {data.editId ? "세부" : ""}</span></div>
        {data.created && <div className="binfo" style={{ gridTemplateColumns: "1fr" }}><div><b>표시한 시각</b> ◷ {data.created}</div></div>}
        <label className="pelbl2">이름 <span style={{ color: "var(--muted)", fontWeight: 400 }}>(선택 구간이 있으면 자동)</span></label>
        <input className="pein" value={name} onChange={(e) => setName(e.target.value)} placeholder="북마크 이름…" autoFocus />
        <label className="pelbl2">설명 <span style={{ color: "var(--muted)", fontWeight: 400 }}>(#태그·@사람 인식됨, 선택)</span></label>
        <RichLine value={desc} onChange={setDesc} people={people} tags={tags} placeholder="왜 표시해뒀는지… #태그 @사람 가능" />
        {Object.keys(fields).map((k) => (
          <div key={k} className="perow"><label className="pelbl">{k}</label><input className="pefield" value={fields[k]} onChange={(e) => setFields((f) => ({ ...f, [k]: e.target.value }))} /></div>
        ))}
        <div className="perow" style={{ gap: 6 }}>
          <input className="pefield" style={{ maxWidth: 80 }} placeholder="필드 추가" value={nk} onChange={(e) => setNk(e.target.value)} />
          <input className="pefield" placeholder="값" value={nv} onChange={(e) => setNv(e.target.value)} />
          <button className="gbtn" onClick={addF}>+</button>
        </div>
        <div className="pebtns">
          <button className="gbtn" onClick={onCancel}>취소</button>
          <button className="gbtn primary" onClick={() => onSave({ ...data, name, desc: desc.trim(), fields })}>{data.editId ? "저장" : "북마크"}</button>
        </div>
      </div>
    </div>
  );
}

// ── 형광 구간 설명 편집기 ────────────────────────────────
function HlEditor({ data, onSave, onCancel, onReselect, hlNames }) {
  const [note, setNote] = useState(data.note || "");
  const [tags, setTags] = useState(data.tags || "");
  const [slot, setSlot] = useState(data.slot || "h1");
  return (
    <div style={ST.overlay} onClick={onCancel}>
      <div className="pedit" onClick={(e) => e.stopPropagation()}>
        <div className="pehead"><span style={{ fontWeight: 700 }}>🖍 형광 구간 메모</span></div>
        <label className="pelbl2">색 <span style={{ color: "var(--muted)", fontWeight: 400 }}>(바꾸면 이 형광 전체가 바뀜)</span></label>
        <div className="hl-slots">{HL.map((k) => <button key={k} className={"swatch" + (slot === k ? " on" : "")} data-hl={k} onClick={() => setSlot(k)} title={(hlNames && hlNames[k]) || HL_NAME[k]}><span className="hl-slot-n">{(hlNames && hlNames[k] && hlNames[k] !== HL_NAME[k]) ? hlNames[k] : ""}</span></button>)}</div>
        <label className="pelbl2">설명 <span style={{ color: "var(--muted)", fontWeight: 400 }}>(이 형광에 붙는 메모 · 선택)</span></label>
        <textarea className="bcontent" style={{ minHeight: 64 }} value={note} onChange={(e) => setNote(e.target.value)} placeholder="떠올리지 못한 표현, 뜻, 뉘앙스…" autoFocus spellCheck={false} />
        <label className="pelbl2">분류 태그 <span style={{ color: "var(--muted)", fontWeight: 400 }}>(화면엔 안 보이고 분류·모아보기용 · 공백/＃로 구분)</span></label>
        <input className="pein" value={tags} onChange={(e) => setTags(e.target.value)} placeholder="예: 영어 표현 어휘" />
        <TagHint value={tags} onPick={setTags} />
        <div className="pebtns">
          {onReselect && <button className="gbtn" style={{ marginRight: "auto" }} onClick={() => onReselect({ id: data.id, note, tags })} title="형광 칠한 범위를 다시 잡기 (메모·태그 유지)">⤢ 범위 고치기</button>}
          <button className="gbtn" onClick={onCancel}>취소</button>
          <button className="gbtn" onClick={() => { if (window.confirm("이 형광을 뺄까요? (메모도 같이 지워져요)")) onSave({ id: data.id, remove: true }); }} title="형광 빼기">형광 빼기</button>
          <button className="gbtn primary" onClick={() => onSave({ id: data.id, note, tags, slot })}>저장</button>
        </div>
      </div>
    </div>
  );
}

// ── 템플릿 수정 모달 ──────────────────────────────────────
function TemplateEditModal({ data, onSave, onCancel }) {
  const [name, setName] = useState(data.name || "");
  const [text, setText] = useState(data.text || "");
  return (
    <div style={ST.overlay} onClick={onCancel}>
      <div className="pedit" onClick={(e) => e.stopPropagation()}>
        <div className="pehead"><span style={{ fontWeight: 700 }}>✎ 템플릿 수정</span></div>
        <label className="pelbl2">이름</label>
        <input className="pein" value={name} onChange={(e) => setName(e.target.value)} autoFocus />
        <label className="pelbl2">내용</label>
        <textarea className="bcontent" style={{ minHeight: 120 }} value={text} onChange={(e) => setText(e.target.value)} spellCheck={false} />
        {data.hadHtml && <div style={{ fontSize: 11, color: "var(--muted)", marginTop: 4 }}>※ 내용을 고치면 칩·서식은 일반 텍스트로 바뀝니다(이름만 바꾸면 그대로 유지).</div>}
        <div className="pebtns"><button className="gbtn" onClick={onCancel}>취소</button><button className="gbtn primary" onClick={() => onSave({ id: data.id, name, text })}>저장</button></div>
      </div>
    </div>
  );
}

// ── 정돈 센터 (처리·청소·아카이브) ─────────────────────────
function TidyCenter({ index, ed, tagMeta, people, onJump, onMigrate, onMergeTag, onFixSpaces, onDeleteAnchor, onCleanupOrphans, onFoldBlock, onFoldAll, onClose }) {
  const spaced = [...new Set(index.filter((a) => a.type === "tag" && /\s/.test(a.label)).map((a) => "#" + a.label)), ...(people || []).filter((p) => /\s/.test(p.name)).map((p) => (p.kind === "fic" ? "@@" : "@") + p.name)];
  const [tab, setTab] = useState("process");
  const [mergeFrom, setMergeFrom] = useState("");
  const [mergeTo, setMergeTo] = useState("");
  const [, force] = useState(0);
  // 같은 줄 태그 연관 (ts 미분류 판정용)
  const lineHasTag = (id) => {
    const el = ed?.current?.querySelector(`[data-id="${id}"]`); if (!el) return true;
    let n = el; const seen = [];
    const scan = (dir) => { let x = el; while ((x = dir < 0 ? x.previousSibling : x.nextSibling)) { if (x.nodeType === 1) { if (x.tagName === "BR" || x.classList?.contains("hr-divider") || x.classList?.contains("daybreak")) break; const a = x.getAttribute?.("data-anchor"); if (a === "tag" || a === "person" || a === "block") return true; } } return false; };
    if (el.closest('[data-anchor="block"]')) return true;
    return scan(-1) || scan(1);
  };
  const checks = index.filter((a) => a.type === "check");
  const openChecks = checks.filter((c) => !c.done);
  const rawTs = index.filter((a) => a.type === "ts" && a.role !== "close" && !lineHasTag(a.id));
  const questions = index.filter((a) => a.type === "sig" && a.sig === "q");
  // 내용 없이 찍힌 시각 (같은 줄에 글이 없는 타임스탬프)
  const emptyTs = index.filter((a) => a.type === "ts" && a.role !== "close" && !(a.note || "").trim());
  // 태그 통계
  const tagCount = {}; index.filter((a) => a.type === "tag").forEach((a) => { tagCount[a.label] = (tagCount[a.label] || 0) + 1; });
  const allTags = Object.keys(tagCount).sort();
  const onceTags = allTags.filter((t) => tagCount[t] === 1);
  const orphanTagMeta = Object.keys(tagMeta || {}).filter((t) => !tagCount[t]);
  const pplCount = {}; index.filter((a) => a.type === "person").forEach((a) => { pplCount[a.label] = (pplCount[a.label] || 0) + 1; });
  const orphanPpl = (people || []).map((p) => p.name).filter((nm) => !pplCount[nm]);
  // 비슷한 태그 쌍 (한쪽이 다른쪽을 포함)
  const similar = [];
  for (let i = 0; i < allTags.length; i++) for (let j = 0; j < allTags.length; j++) if (i !== j) { const a = allTags[i], b = allTags[j]; if (a.length >= 2 && b.includes(a) && b !== a) similar.push([a, b]); }
  const blocks = index.filter((a) => a.type === "block");
  const blockEl = (id) => ed?.current?.querySelector(`[data-id="${id}"]`);
  return (
    <div style={ST.overlay} onClick={onClose}>
      <div className="graphbox" style={{ width: "min(560px,95vw)" }} onClick={(e) => e.stopPropagation()}>
        <div className="pehead" style={{ display: "flex", alignItems: "center", gap: 6 }}>
          <span style={{ fontWeight: 700 }}>🧹 정돈 센터</span>
          <span className="vtabs" style={{ marginLeft: 6 }}>
            <button className={"vtab" + (tab === "process" ? " on" : "")} onClick={() => setTab("process")}>처리</button>
            <button className={"vtab" + (tab === "clean" ? " on" : "")} onClick={() => setTab("clean")}>청소</button>
            <button className={"vtab" + (tab === "archive" ? " on" : "")} onClick={() => setTab("archive")}>아카이브</button>
          </span>
          <button className="gbtn" style={{ marginLeft: "auto" }} onClick={onClose}>닫기</button>
        </div>
        {spaced.length > 0 && <div className="tidy-sub" style={{ display: "flex", gap: 8, alignItems: "center", margin: "6px 0", padding: "6px 8px", border: "1px dashed var(--line)", borderRadius: 8 }}>
          <span style={{ flex: 1 }}>띄어쓰기가 든 이름 {spaced.length}개 — {spaced.slice(0, 4).join(", ")}{spaced.length > 4 ? " …" : ""}<br />글 속에서 태그하기 어려워요. 빈칸을 _ 로 바꾸면 메모·설명·무드 속 글자까지 같이 바뀌어요.</span>
          <button className="gbtn primary" onClick={onFixSpaces}>_ 로 일괄</button>
        </div>}

        {tab === "process" && (
          <div className="digest-body">
            <div className="digest-sum">끝맺지 못한 것들을 한곳에서 처리해요.</div>
            <div className="tidy-sec"><div className="tidy-h">☐ 미완료 체크박스 {openChecks.length}{openChecks.length > 0 && <button className="gbtn" style={{ fontSize: 11, marginLeft: 8 }} onClick={() => onMigrate(openChecks.map((c) => c.id))}>⟲ 오늘로 당기기</button>}</div>
              {openChecks.slice(0, 20).map((a) => <button key={a.id} className="digest-i" onClick={() => onJump(a.id)}><span className="digest-m">☐</span><span className="digest-t">{a.note || "(내용 없음)"}</span></button>)}
            </div>
            <div className="tidy-sec"><div className="tidy-h">? 의문 표식 {questions.length}</div>
              {questions.slice(0, 20).map((a) => <button key={a.id} className="digest-i" onClick={() => onJump(a.id)}><span className="digest-m" style={{ color: "#4A86C8" }}>?</span><span className="digest-t">{a.note || a.context || "(줄)"}</span></button>)}
              {questions.length === 0 && <div className="tidy-e">없음</div>}
            </div>
            <div className="tidy-sec"><div className="tidy-h">◷ 미분류 캡처 {rawTs.length} <span className="tidy-sub">(태그·블럭 없는 타임스탬프)</span></div>
              {rawTs.slice(0, 20).map((a) => <div key={a.id} className="digest-i"><span className="digest-m">◷</span><span className="digest-t" style={{ cursor: "pointer" }} onClick={() => onJump(a.id)}>{a.label} {(a.note || "").slice(0, 30)}</span><button className="tpl-x" onClick={() => onDeleteAnchor(a.id)}>✕</button></div>)}
              {rawTs.length === 0 && <div className="tidy-e">없음 — 깔끔해요</div>}
            </div>
          </div>
        )}

        {tab === "clean" && (
          <div className="digest-body">
            <div className="digest-sum">중복·고아·미사용을 정리해요.</div>
            <div className="tidy-sec"><div className="tidy-h">🔀 태그 병합</div>
              <div style={{ display: "flex", gap: 5, flexWrap: "wrap", alignItems: "center" }}>
                <select className="pefield" style={{ maxWidth: 130 }} value={mergeFrom} onChange={(e) => setMergeFrom(e.target.value)}><option value="">합칠 태그</option>{allTags.map((t) => <option key={t} value={t}>#{t} ({tagCount[t]})</option>)}</select>
                <span>→</span>
                <select className="pefield" style={{ maxWidth: 130 }} value={mergeTo} onChange={(e) => setMergeTo(e.target.value)}><option value="">남길 태그</option>{allTags.filter((t) => t !== mergeFrom).map((t) => <option key={t} value={t}>#{t} ({tagCount[t]})</option>)}</select>
                <button className="gbtn" disabled={!mergeFrom || !mergeTo} onClick={() => { onMergeTag(mergeFrom, mergeTo); setMergeFrom(""); setMergeTo(""); }}>병합</button>
              </div>
              {similar.length > 0 && <div className="tidy-sub" style={{ marginTop: 5 }}>비슷한 쌍 추천: {similar.slice(0, 5).map(([a, b], i) => <button key={i} className="bl-chip" style={{ marginRight: 4 }} onClick={() => { setMergeFrom(a); setMergeTo(b); }}>#{a}→#{b}</button>)}</div>}
            </div>
            <div className="tidy-sec"><div className="tidy-h">◷ 빈 타임스탬프 {emptyTs.length}{emptyTs.length > 1 && <button className="gbtn" style={{ fontSize: 11, marginLeft: 6 }} onClick={() => { if (window.confirm(`같은 줄에 글이 없는 시각 ${emptyTs.length}개를 지울까요?`)) { emptyTs.forEach((a) => onDeleteAnchor(a.id)); force((x) => x + 1); } }}>모두 지우기</button>}</div>
              <div className="tidy-sub">같은 줄에 글 없이 찍힌 시각이에요. 바로 아랫줄에 내용이 이어지는 경우도 있으니 눌러서 확인하고 지우세요.</div>
              {emptyTs.slice(0, 30).map((a) => <div key={a.id} className="digest-i"><span className="digest-m">◷</span><span className="digest-t" style={{ cursor: "pointer" }} onClick={() => onJump(a.id)}>{a.label}</span><button className="tpl-x" onClick={() => { onDeleteAnchor(a.id); force((x) => x + 1); }}>✕</button></div>)}
              {emptyTs.length === 0 && <span className="tidy-e">없음</span>}
            </div>
            <div className="tidy-sec"><div className="tidy-h">① 1회성 태그 {onceTags.length}</div>
              <div className="tidy-chips">{onceTags.map((t) => <span key={t} className="bl-chip">#{t}</span>)}{onceTags.length === 0 && <span className="tidy-e">없음</span>}</div>
            </div>
            <div className="tidy-sec"><div className="tidy-h">🗑 미사용 정보 {orphanTagMeta.length + orphanPpl.length}{(orphanTagMeta.length + orphanPpl.length) > 0 && <button className="gbtn" style={{ fontSize: 11, marginLeft: 8 }} onClick={onCleanupOrphans}>정리</button>}</div>
              <div className="tidy-sub">본문엔 없는데 설정만 남은 태그·사람: {[...orphanTagMeta.map((t) => "#" + t), ...orphanPpl.map((p) => "@" + p)].join(", ") || "없음"}</div>
            </div>
          </div>
        )}

        {tab === "archive" && (
          <div className="digest-body">
            <div className="digest-sum">오래된 구간을 접어 치워요. <button className="gbtn" style={{ fontSize: 11, marginLeft: 6 }} onClick={onFoldAll}>전체 접기/펼치기</button></div>
            {blocks.length === 0 && <div className="tidy-e">블럭이 없어요.</div>}
            {blocks.map((a) => { const el = blockEl(a.id); const folded = el?.getAttribute("data-folded") === "1"; const created = el?.getAttribute("data-created") || ""; return (
              <div key={a.id} className="digest-i">
                <span className="digest-m">▤</span>
                <span className="digest-t" style={{ cursor: "pointer" }} onClick={() => onJump(a.id)}>{a.title || a.label}</span>
                <span className="digest-c">{created.slice(5, 10)}</span>
                <button className="gbtn" style={{ fontSize: 11 }} onClick={() => { onFoldBlock(a.id, !folded); force((x) => x + 1); }}>{folded ? "펼치기" : "접기"}</button>
              </div>
            ); })}
          </div>
        )}
      </div>
    </div>
  );
}

// ── 연결 그래프 뷰 ────────────────────────────────────────
function GraphView({ linkGraph, ed, onJump, onClose }) {
  const titleOf = (label) => {
    const el = ed?.current?.querySelector(`[data-anchor="block"][data-label="${(label || "").replace(/"/g, '\\"')}"]`);
    if (!el) return label;
    const c = el.cloneNode(true); c.querySelectorAll(".blk-badge,.blk-fold,.blk-gear,.blk-desctag,.blk-status").forEach((n) => n.remove());
    const first = (c.innerHTML.split(/<br\s*\/?>/i)[0] || ""); const tmp = document.createElement("div"); tmp.innerHTML = first;
    const t = (tmp.textContent || "").trim(); return t || label;
  };
  const blocks = ed?.current ? [...ed.current.querySelectorAll('[data-anchor="block"]')].map((b) => b.getAttribute("data-label")).filter(Boolean) : [];
  const nodes = [...new Set([...blocks, ...Object.keys(linkGraph), ...Object.values(linkGraph).flat()])].filter(Boolean);
  const edges = []; Object.entries(linkGraph).forEach(([s, ts]) => (ts || []).forEach((t) => { if (nodes.includes(s) && nodes.includes(t)) edges.push([s, t]); }));
  const W = 640, H = 460, cx = W / 2, cy = H / 2, R = Math.min(cx, cy) - 70;
  const pos = {}; nodes.forEach((n, i) => { const a = (i / Math.max(1, nodes.length)) * 2 * Math.PI - Math.PI / 2; pos[n] = { x: cx + R * Math.cos(a), y: cy + R * Math.sin(a) }; });
  const degree = {}; edges.forEach(([s, t]) => { degree[s] = (degree[s] || 0) + 1; degree[t] = (degree[t] || 0) + 1; });
  return (
    <div style={ST.overlay} onClick={onClose}>
      <div className="graphbox" onClick={(e) => e.stopPropagation()}>
        <div className="pehead"><span style={{ fontWeight: 700 }}>🧵 연결 그래프</span><button className="gbtn" style={{ marginLeft: "auto" }} onClick={onClose}>닫기</button></div>
        {nodes.length === 0 ? <div style={ST.empty}>블럭이 없어요.</div> : edges.length === 0 ? <div style={ST.empty}>아직 실 잇기(연결)가 없어요. 블럭 ⚙ → 🧵 실 잇기로 엮어보세요.</div> : (
          <svg viewBox={`0 0 ${W} ${H}`} className="graphsvg">
            <defs><marker id="g-arrow" markerWidth="9" markerHeight="9" refX="8" refY="3" orient="auto"><path d="M0,0 L8,3 L0,6 Z" className="g-arrow" /></marker></defs>
            {edges.map(([s, t], i) => pos[s] && pos[t] && <line key={i} x1={pos[s].x} y1={pos[s].y} x2={pos[t].x} y2={pos[t].y} className="g-edge" markerEnd="url(#g-arrow)" />)}
            {nodes.map((n) => pos[n] && (
              <g key={n} className="g-node" onClick={() => onJump(n)} transform={`translate(${pos[n].x},${pos[n].y})`}>
                <circle r={9 + Math.min(12, (degree[n] || 0) * 2)} className="g-circ" />
                <text y={-16} textAnchor="middle" className="g-label">{(() => { const t = titleOf(n); return t.length > 12 ? t.slice(0, 12) + "…" : t; })()}</text>
              </g>
            ))}
          </svg>
        )}
        <div style={{ fontSize: 12, color: "var(--muted)", marginTop: 6 }}>노드를 누르면 그 블럭으로 이동 · 화살표 = 참조 방향 · 크기 = 연결 수</div>
      </div>
    </div>
  );
}

// ── 템플릿 이름 모달 ──────────────────────────────────────
function TemplateNameModal({ onSave, onCancel }) {
  const [name, setName] = useState("");
  return (
    <div style={ST.overlay} onClick={onCancel}>
      <div className="pedit" onClick={(e) => e.stopPropagation()}>
        <div className="pehead"><span style={{ fontWeight: 700 }}>▢ 템플릿으로 저장</span></div>
        <label className="pelbl2">템플릿 이름</label>
        <input className="pein" value={name} onChange={(e) => setName(e.target.value)} placeholder="예: 표현 노트" autoFocus onKeyDown={(e) => { if (e.key === "Enter") onSave(name); }} />
        <div className="pebtns"><button className="gbtn" onClick={onCancel}>취소</button><button className="gbtn primary" onClick={() => onSave(name)}>저장</button></div>
      </div>
    </div>
  );
}

// ── 기간 스탬프 편집기 ────────────────────────────────────
function PeriodEditor({ data, onSave, onCancel }) {
  const hasT = (v) => (v || "").includes("T");
  const [withTime, setWithTime] = useState(hasT(data.start) || hasT(data.end));
  const [start, setStart] = useState(data.start || "");
  const [end, setEnd] = useState(data.end || "");
  // 시간 포함 ↔ 날짜만 전환 시 값 보정
  const toggleTime = (on) => {
    setWithTime(on);
    const fix = (v) => { if (!v) return v; if (on) return v.includes("T") ? v : v + "T09:00"; return v.slice(0, 10); };
    setStart((v) => fix(v)); setEnd((v) => fix(v));
  };
  const itype = withTime ? "datetime-local" : "date";
  return (
    <div style={ST.overlay} onClick={onCancel}>
      <div className="pedit" onClick={(e) => e.stopPropagation()}>
        <div className="pehead"><span style={{ fontWeight: 700 }}>⬚ 기간 스탬프</span></div>
        <label className="pelbl2" style={{ display: "flex", alignItems: "center", gap: 7, cursor: "pointer" }}>
          <input type="checkbox" checked={withTime} onChange={(e) => toggleTime(e.target.checked)} /> 시간까지 포함 <span style={{ color: "var(--muted)", fontWeight: 400 }}>(끄면 날짜만)</span>
        </label>
        <label className="pelbl2">시작{withTime ? "일시" : "일"}</label>
        <input className="pein" type={itype} value={start} onChange={(e) => setStart(e.target.value)} autoFocus />
        <label className="pelbl2">종료{withTime ? "일시" : "일"} <span style={{ color: "var(--muted)", fontWeight: 400 }}>(비우면 진행중)</span></label>
        <input className="pein" type={itype} value={end} onChange={(e) => setEnd(e.target.value)} />
        <div className="binfo" style={{ gridTemplateColumns: "1fr", marginTop: 8 }}><div style={{ color: "var(--muted)", fontSize: 12 }}>캘린더에서 이 기간의 모든 날에 표시되고, 날짜별 모아보기에 들어갑니다. 스탬프 뒤에 쓴 내용·태그가 딸려요.</div></div>
        <div className="pebtns">
          <button className="gbtn" onClick={onCancel}>취소</button>
          <button className="gbtn primary" onClick={() => onSave({ ...data, start, end })}>{data.editId ? "저장" : "꽂기"}</button>
        </div>
      </div>
    </div>
  );
}

// ── 하이퍼링크(스크랩) 편집기 ────────────────────────────
function LinkEditor({ data, onSave, onCancel, onFetchTitle, hostOf, defaultLabel, socialHandle }) {
  const [url, setUrl] = useState(data.url || "");
  const [label, setLabel] = useState(data.label || "");
  const [note, setNote] = useState(data.note || "");
  const [busy, setBusy] = useState(false);
  const handle = url.trim() ? socialHandle(url) : null;
  const grabTitle = async () => {
    if (!url.trim()) return;
    setBusy(true);
    const t = await onFetchTitle(url);
    setBusy(false);
    if (t) setLabel(t);
    else { setLabel((l) => l || defaultLabel(url)); }
  };
  return (
    <div style={ST.overlay} onClick={onCancel}>
      <div className="pedit" onClick={(e) => e.stopPropagation()}>
        <div className="pehead"><span style={{ fontWeight: 700 }}>🔗 링크 {data.editId ? "수정" : "스크랩"}</span></div>
        <label className="pelbl2">주소(URL)</label>
        <input className="pein" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://…" autoFocus inputMode="url" />
        <label className="pelbl2" style={{ display: "flex", alignItems: "center", gap: 8 }}>
          제목 <span style={{ color: "var(--muted)", fontWeight: 400 }}>(비우면 {handle ? "계정명" : "풀주소"})</span>
          {handle && <button className="gbtn" style={{ padding: "2px 8px", fontSize: 12 }} onClick={() => setLabel(handle)} title="소셜 계정명으로">{handle}</button>}
          <button className="gbtn" style={{ marginLeft: "auto", padding: "2px 8px", fontSize: 12 }} onClick={grabTitle} disabled={busy || !url.trim()}>{busy ? "가져오는 중…" : "제목 가져오기"}</button>
        </label>
        <input className="pein" value={label} onChange={(e) => setLabel(e.target.value)} placeholder={url ? (handle || hostOf(url)) : "페이지 제목…"} />
        <label className="pelbl2">메모 <span style={{ color: "var(--muted)", fontWeight: 400 }}>(선택)</span></label>
        <input className="pein" value={note} onChange={(e) => setNote(e.target.value)} placeholder="왜 스크랩했는지…" />
        <div className="binfo" style={{ gridTemplateColumns: "1fr", marginTop: 8 }}><div style={{ color: "var(--muted)", fontSize: 12 }}>※ 제목 자동 읽기는 인터넷 연결이 있을 때만 작동하며, 사이트에 따라 실패할 수 있어요. 그땐 직접 입력하면 됩니다.</div></div>
        <div className="pebtns">
          <button className="gbtn" onClick={onCancel}>취소</button>
          <button className="gbtn primary" onClick={() => onSave({ ...data, url, label, note })}>{data.editId ? "저장" : "스크랩"}</button>
        </div>
      </div>
    </div>
  );
}

// ── 태그/사람 더보기 편집기 ──────────────────────────────
function MetaEditor({ data, onSave, onCancel, people, tags }) {
  const [desc, setDesc] = useState(data.desc || "");
  const [fields, setFields] = useState(data.fields || {});
  const [nk, setNk] = useState(""); const [nv, setNv] = useState("");
  const [newLabel, setNewLabel] = useState(data.label);
  const [relations, setRelations] = useState(data.relations || []);
  const [relTag, setRelTag] = useState(""); const [relKind, setRelKind] = useState("동등");
  const setF = (k, v) => setFields((f) => ({ ...f, [k]: v }));
  const addF = () => { if (nk.trim()) { setF(nk.trim(), nv); setNk(""); setNv(""); } };
  const addRel = () => { if (relTag && relTag !== data.label && !relations.some((r) => r.tag === relTag)) { setRelations((rs) => [...rs, { tag: relTag, kind: relKind }]); setRelTag(""); } };
  const delRel = (t) => setRelations((rs) => rs.filter((r) => r.tag !== t));
  const isTag = data.type === "tag";
  const [bg, fg] = colorOf(data.label);
  const skip = isTag ? [] : ["메모", "분류"];
  const setRel = (v) => setFields((f) => ({ ...f, "분류": v }));
  const relLabel = { 동등: "동등(연관)", 상위: "상위(이게 상위)", 하위: "하위(이게 하위)" };
  return (
    <div style={ST.overlay} onClick={onCancel}>
      <div className="pedit" onClick={(e) => e.stopPropagation()}>
        <div className="pehead">
          <span className="rl-pill" style={{ background: bg, color: fg, fontWeight: 700 }}>{isTag ? "#" : "@"}{data.label}</span>
        </div>
        <div className="binfo" style={{ gridTemplateColumns: "1fr 1fr" }}>
          <div><b>생성</b> {data.created}</div>
          <div><b>최근 사용</b> {data.lastUsed}</div>
          <div><b>사용</b> {data.count}회</div>
        </div>
        {isTag && (
          <>
            <label className="pelbl2">이름 <span style={{ color: "var(--muted)", fontWeight: 400 }}>(바꾸면 모든 곳 일괄 변경)</span></label>
            <input className="pein" value={newLabel} onChange={(e) => setNewLabel(e.target.value)} />
          </>
        )}
        <label className="pelbl2">설명 <span style={{ color: "var(--muted)", fontWeight: 400 }}>(#태그·@사람 인식됨)</span></label>
        <RichLine value={desc} onChange={setDesc} people={people} tags={tags} placeholder="설명… #태그 @사람 가능" />
        {isTag && (
          <>
            <label className="pelbl2">연관 태그 <span style={{ color: "var(--muted)", fontWeight: 400 }}>(동등 또는 상위·하위)</span></label>
            {relations.length > 0 && <div className="rel-list">{relations.map((r) => {
              const [rb, rf] = colorOf(r.tag);
              return <span key={r.tag} className="rel-pill"><span className="rel-kind">{r.kind === "동등" ? "↔" : r.kind === "상위" ? "▲" : "▼"}</span><span className="rl-pill" style={{ background: rb, color: rf }}>#{r.tag}</span><button className="rel-x" onClick={() => delRel(r.tag)}>×</button></span>;
            })}</div>}
            <div className="perow" style={{ gap: 5 }}>
              <select className="pefield" value={relKind} onChange={(e) => setRelKind(e.target.value)} style={{ maxWidth: 110 }}>
                {Object.keys(relLabel).map((k) => <option key={k} value={k}>{relLabel[k]}</option>)}
              </select>
              <select className="pefield" value={relTag} onChange={(e) => setRelTag(e.target.value)}>
                <option value="">태그 선택…</option>
                {tags.filter((t) => t !== data.label && !relations.some((r) => r.tag === t)).map((t) => <option key={t} value={t}>#{t}</option>)}
              </select>
              <button className="gbtn" onClick={addRel}>+</button>
            </div>
          </>
        )}
        {!isTag && (
          <>
            <label className="pelbl2">분류·관계 <span style={{ color: "var(--muted)", fontWeight: 400 }}>(#태그로 분류, @사람으로 관계 연결)</span></label>
            <RichLine value={fields["분류"] || ""} onChange={setRel} people={people} tags={tags} placeholder="예: #제네바 #전TPM @앤디(상사)" />
          </>
        )}
        {Object.keys(fields).filter((k) => !skip.includes(k)).map((k) => (
          <div key={k} className="perow"><label className="pelbl">{k}</label><input className="pefield" value={fields[k]} onChange={(e) => setF(k, e.target.value)} /></div>
        ))}
        <div className="perow" style={{ gap: 6 }}>
          <input className="pefield" style={{ maxWidth: 80 }} placeholder="필드" value={nk} onChange={(e) => setNk(e.target.value)} />
          <input className="pefield" placeholder="값" value={nv} onChange={(e) => setNv(e.target.value)} />
          <button className="gbtn" onClick={addF}>+</button>
        </div>
        <div className="pebtns">
          <button className="gbtn" onClick={onCancel}>취소</button>
          <button className="gbtn primary" onClick={() => onSave({ ...data, newLabel, relations, desc: desc.trim(), fields })}>저장</button>
        </div>
      </div>
    </div>
  );
}

// ── 무드 편집기 ──────────────────────────────────────────
function MoodEditor({ init, tags = [], people = [], onInsert, onCancel }) {
  const lastField = useRef("note");
  const noteRef = useRef(null), diaryRef = useRef(null);
  const addTok = (tok) => {
    const f = lastField.current; const el = f === "diary" ? diaryRef.current : noteRef.current;
    const get = f === "diary" ? diary : note; const set = f === "diary" ? setDiary : setNote;
    const pos = el && typeof el.selectionStart === "number" ? el.selectionStart : get.length;
    const pre = get.slice(0, pos), post = get.slice(pos);
    const ins = (pre && !/\s$/.test(pre) ? " " : "") + tok + " ";
    set(pre + ins + post.replace(/^\s/, ""));
    setTimeout(() => { if (el) { el.focus(); const q = (pre + ins).length; try { el.setSelectionRange(q, q); } catch {} } }, 0);
  };
  const [scale, setScale] = useState(init?.scale || 0);
  const [emoji, setEmoji] = useState(init?.emoji || "");
  const [note, setNote] = useState(init?.note || "");
  const [diary, setDiary] = useState(init?.diary || "");
  const [expand, setExpand] = useState(!!init?.diary);
  const quick = ["😊", "😌", "🔥", "😤", "😑", "✨", "😭", "🫠", "🧊", "💢"];
  const editing = !!init?.edit;
  return (
    <div style={ST.overlay} onClick={onCancel}>
      <div className="medit" onClick={(e) => e.stopPropagation()}>
        <div className="pehead"><span style={{ fontWeight: 700 }}>☺ {editing ? "무드 수정" : "지금 기분"}</span></div>
        <label className="pelbl2">기분 척도 <span style={{ color: "var(--muted)", fontWeight: 400 }}>(캘린더 색칠용)</span></label>
        <div className="scalerow">
          {[5, 4, 3, 2, 1].map((n) => (
            <button key={n} className={"scalebtn" + (scale === n ? " on" : "")} style={{ "--sc": MOOD_SCALE[n].color }}
              onClick={() => setScale(scale === n ? 0 : n)} title={MOOD_SCALE[n].name}>
              <span className="scaledot" style={{ background: MOOD_SCALE[n].color }} />{MOOD_SCALE[n].emoji}
            </button>
          ))}
          <button className={"scalebtn none" + (scale === 0 ? " on" : "")} onClick={() => setScale(0)} title="선택 안 함">
            <span className="scaledot" style={{ background: "var(--line)" }} />—
          </button>
        </div>
        <label className="pelbl2">이모지</label>
        <div className="emojirow">
          {quick.map((em) => <button key={em} className={"emojibtn" + (emoji === em ? " on" : "")} onClick={() => setEmoji(emoji === em ? "" : em)}>{em}</button>)}
          <input className="pefield" style={{ maxWidth: 70 }} placeholder="직접" value={emoji} onChange={(e) => setEmoji(e.target.value)} />
        </div>
        <label className="pelbl2">짧은 멘트 <span style={{ color: "var(--muted)", fontWeight: 400 }}>(칩에 표시됨)</span></label>
        <input ref={noteRef} className="pein" value={note} onFocus={() => (lastField.current = "note")} onChange={(e) => setNote(e.target.value)} placeholder="한 마디… (#태그 @사람 써도 됨)" autoFocus />
        <button className="mini-link" onClick={() => setExpand((v) => !v)}>{expand ? "− 일기 접기" : "+ 일기처럼 길게 쓰기"}</button>
        {expand && <textarea ref={diaryRef} className="bcontent" style={{ minHeight: 90 }} value={diary} onFocus={() => (lastField.current = "diary")} onChange={(e) => setDiary(e.target.value)} placeholder="오늘 왜 이런 기분인지… #태그 @사람" spellCheck={false} />}
        {(tags.length > 0 || people.length > 0) && <div className="mood-toks">{tags.slice(0, 20).map((t) => <button key={"t" + t} className="chipbtn" onMouseDown={(e) => e.preventDefault()} onClick={() => addTok("#" + (/[\s]/.test(t) ? "[" + t + "]" : t))}>#{t}</button>)}{people.slice(0, 20).map((p) => <button key={"p" + p.id} className="chipbtn" onMouseDown={(e) => e.preventDefault()} onClick={() => addTok((p.kind === "real" ? "@" : "@@") + (/[\s]/.test(p.name) ? "[" + p.name + "]" : p.name))}>{p.kind === "real" ? "@" : "@@"}{p.name}</button>)}</div>}
        <div className="pebtns">
          <button className="gbtn" onClick={onCancel}>취소</button>
          <button className="gbtn primary" onClick={() => onInsert({ scale: scale || null, emoji, note: note.trim(), diary: diary.trim() })}>{editing ? "수정" : "꽂기"}</button>
        </div>
      </div>
    </div>
  );
}

// ── 캘린더 ───────────────────────────────────────────────
// ── 갈무리 허브 (기간별 · 색별) ──────────────────────────
function DigestModal({ archives = [], loadArchive, onOpenArchive, tabs = [], activeTab, curBoard = "", onJumpNode, initialTags, index, ed, moodMeta, bookmarkMeta, hlMeta, blockMeta, hlNames = {}, onRenameHl, onRecolorHl, onEditHl, onHlTidy, initialTab, initialRange, onMigrate, onDrop, onGatherBuy, onClearBought, onJump, onJumpHl, onOpenLink, onClose }) {
  const [tab, setTab] = useState(initialTab || "period");
  const [range, setRange] = useState(initialRange || "7"); // today | 7 | 30 | all | month | custom
  const [fTags, setFTags] = useState([]); // 선택된 필터 ["tag:라벨","person:라벨"]
  const [ckGroup, setCkGroup] = useState("chunk"); // 체크 모아보기 분류: chunk|date|tag|none
  const [bulkMode, setBulkMode] = useState("block"); // 뭉치: block|tag|person|search
  const [bulkQuery, setBulkQuery] = useState("");
  const [bulkFn, setBulkFn] = useState(true); // 하이라이트 각주 포함
  const [bulkScrap, setBulkScrap] = useState(false); // 스크랩(남의 글) 포함
  const [ckStatus, setCkStatus] = useState("all"); // (예전) all|open|done|moved
  const [expFmt, setExpFmt0] = useState(() => { try { return localStorage.getItem("mmm:expFmt") || "md"; } catch { return "md"; } });
  const setExpFmt = (v) => { setExpFmt0(v); try { localStorage.setItem("mmm:expFmt", v); } catch {} };
  const fmtText = (t) => (expFmt === "txt" ? mdToPlain(t) : t);
  const [ckShow, setCkShow0] = useState(() => { try { return JSON.parse(localStorage.getItem("mmm:ckShow")) || { open: true, done: true, moved: false }; } catch { return { open: true, done: true, moved: false }; } });
  const [ckType, setCkType0] = useState(() => { try { return localStorage.getItem("mmm:ckType") ?? ""; } catch { return ""; } });
  const setCkType = (k) => { setCkType0(k); try { localStorage.setItem("mmm:ckType", k); } catch {} };
  const setCkShow = (k) => { const n = { ...ckShow, [k]: !ckShow[k] }; setCkShow0(n); try { localStorage.setItem("mmm:ckShow", JSON.stringify(n)); } catch {} };
  // 태그 내보내기
  // 보관함 포함 태그 모아보기
  const [tgArc, setTgArc0] = useState(() => { try { return localStorage.getItem("mmm:tgArc") !== "0"; } catch { return true; } });
  const setTgArc = (v) => { setTgArc0(v); try { localStorage.setItem("mmm:tgArc", v ? "1" : "0"); } catch {} };
  const [tgArcAll, setTgArcAll] = useState(false);
  const [tgBoards, setTgBoards] = useState(null); // null = 전부
  const myArcs = archives.filter((a) => tgArcAll || (a.tab || "t0") === (activeTab || "t0"));
  const [arcLines, setArcLines] = useState(null);
  useEffect(() => {
    if (!tgArc || arcLines || !archives.length || !loadArchive) return; let alive = true;
    (async () => { const out = []; for (const a of archives) { const arc = await loadArchive(a.id); if (!arc) continue; const h = document.createElement("div"); h.innerHTML = arc.html || ""; h.querySelectorAll('[data-anchor="tag"][data-lv]').forEach((c) => { const lv = +c.getAttribute("data-lv"); const idx = tabs.findIndex((t) => t.id === (a.tab || "t0")); if (lv > 1 && idx !== lv - 1) c.remove(); }); h.querySelectorAll('[data-anchor="block"][data-label^="🗺"]').forEach((b) => b.remove());
      const dayOf = (n) => { let x = n; while (x && x.parentNode !== h) x = x.parentNode; while (x) { if (x.nodeType === 1 && x.classList?.contains("daybreak")) return (x.getAttribute("data-date") || "").replace(/^(\d{4})(\d{2})(\d{2}).*/, "$1-$2-$3").slice(0, 10); x = x.previousSibling; } return ""; };
      const seenK = new Set(); h.querySelectorAll('[data-anchor="tag"], [data-anchor="person"]').forEach((c) => { const isP = c.getAttribute("data-anchor") === "person"; const lb = c.getAttribute("data-label"); const tg = tagTarget(c, h, arc.hlMeta); const k = (isP ? "@" : "#") + lb + "|" + (tg.fold ? "f" + (tg.fold.__k || (tg.fold.__k = Math.random().toString(36).slice(2))) : tg.full); if (seenK.has(k)) return; seenK.add(k); out.push({ text: tg.title, full: tg.full, date: tg.when || dayOf(c), tags: isP ? [] : [lb], ltags: [], people: isP ? [lb] : [], node: null, arc: a }); }); } if (alive) setArcLines((cur) => cur || out); })();
    return () => { alive = false; };
  }, [tgArc, archives]); // eslint-disable-line
  const [tgCopied, setTgCopied] = useState(""); const [tgOpen, setTgOpen] = useState(() => new Set()); const [tgShut, setTgShut] = useState(() => new Set()); const [tgMore, setTgMore] = useState(false); const [tgSel, setTgSel] = useState(() => initialTags || []); const [tgAll, setTgAll] = useState(false); const [tgScope, setTgScope] = useState("line"); const [tgOff, setTgOff] = useState(() => new Set()); const [tgQ, setTgQ] = useState("");
  const [ckBasis, setCkBasis] = useState("created"); // created|done|due
  const [ckRange, setCkRange] = useState("all");
  const [lkDom, setLkDom] = useState(""); const [lkQ, setLkQ] = useState("");
  const [copied, setCopied] = useState("");
  const [preview, setPreview] = useState(null); // {text}
  const now = new Date();
  const pad = (n) => String(n).padStart(2, "0");
  const [monthVal, setMonthVal] = useState(`${now.getFullYear()}-${pad(now.getMonth() + 1)}`);
  const [cStart, setCStart] = useState("");
  const [cEnd, setCEnd] = useState("");
  const dayOf = (s) => s ? new Date(+s.slice(0, 4), +s.slice(4, 6) - 1, +s.slice(6, 8)) : null;
  const inRange = (dayStr, rg = range) => {
    const range = rg;
    if (range === "all") return true;
    if (!dayStr) return false;
    if (range === "month") return dayStr.slice(0, 6) === monthVal.replace("-", "");
    if (range === "custom") { const s = cStart.replace(/-/g, ""); const e = cEnd.replace(/-/g, ""); if (s && dayStr < s) return false; if (e && dayStr > e) return false; return !!(s || e); }
    const d = dayOf(dayStr); if (!d) return false;
    if (range === "today") return d.toDateString() === now.toDateString();
    const diff = (now - d) / 86400000; return diff <= Number(range) && diff >= -1;
  };
  // 같은 줄(BR/구분선/블럭경계로 구분) 기준 태그·사람 연관 맵: id -> Set("tag:라벨")
  const lineMap = (() => {
    const map = {};
    if (!ed?.current) return map;
    const walker = document.createTreeWalker(ed.current, NodeFilter.SHOW_ELEMENT);
    let line = []; const lines = [];
    const flush = () => { if (line.length) lines.push(line); line = []; };
    let node;
    while ((node = walker.nextNode())) {
      if (node.tagName === "BR" || node.tagName === "DIV" || node.tagName === "P" || node.classList?.contains("hr-divider")) { flush(); continue; }
      const a = node.getAttribute("data-anchor");
      if (a) line.push(node);
    }
    flush();
    lines.forEach((ln) => {
      const keys = ln.filter((n) => ["tag", "person"].includes(n.getAttribute("data-anchor"))).map((n) => n.getAttribute("data-anchor") + ":" + n.getAttribute("data-label"));
      ln.forEach((n) => { const id = n.getAttribute("data-id"); map[id] = new Set([...(map[id] || []), ...keys]); });
    });
    return map;
  })();
  const passFilter = (a) => { if (fTags.length === 0) return true; const s = lineMap[a.id]; if (!s) return false; return fTags.some((k) => s.has(k)); };
  const allTags = [...new Set(index.filter((a) => a.type === "tag").map((a) => a.label))];
  const tagCnt = {}; index.forEach((a) => { if (a.type === "tag" || a.type === "person") { const k = (a.type === "tag" ? "tag:" : "person:") + a.label; tagCnt[k] = (tagCnt[k] || 0) + 1; } });
  const allPeople = [...new Set(index.filter((a) => a.type === "person").map((a) => a.label))];
  const toggleF = (k) => setFTags((f) => f.includes(k) ? f.filter((x) => x !== k) : [...f, k]);
  const blockDay = (a) => { const el = ed?.current?.querySelector(`[data-id="${a.id}"]`); const c = el?.getAttribute("data-created") || ""; const m = c.match(/^(\d{4})-(\d{2})-(\d{2})/); return m ? m[1] + m[2] + m[3] : ""; };
  const bmDay = (a) => { const m = (a.ts || "").match(/^(\d{4})-(\d{2})-(\d{2})/); return m ? m[1] + m[2] + m[3] : ""; };
  const ckDay = (a) => { const m = (a.created || "").match(/^(\d{4})-(\d{2})-(\d{2})/); return m ? m[1] + m[2] + m[3] : ""; };
  const moods = index.filter((a) => a.type === "mood" && inRange(a.day) && passFilter(a));
  const tss = index.filter((a) => a.type === "ts" && a.role !== "close" && inRange(a.day) && passFilter(a));
  const blks = index.filter((a) => a.type === "block" && inRange(blockDay(a)) && passFilter(a));
  const bms = index.filter((a) => a.type === "bookmark" && inRange(bmDay(a)) && passFilter(a));
  const ckBasisDay = (a) => { const v = ckBasis === "done" ? (a.done ? a.checked : "") : ckBasis === "due" ? a.due : a.created; const m = (v || "").match(/^(\d{4})-(\d{2})-(\d{2})/); return m ? m[1] + m[2] + m[3] : ""; };
  const checksAll = index.filter((a) => a.type === "check" && passFilter(a));
  const ckKind = (a) => (a.done ? "done" : a.dropped ? "drop" : a.moved ? "moved" : "open");
  const ckTypeN = { "": checksAll.filter((a) => !a.ck).length, buy: checksAll.filter((a) => a.ck === "buy").length, o: checksAll.filter((a) => a.ck === "o").length };
  // 살 것 남은 건 날짜 상관없이 늘 보임
  const checks = checksAll.filter((a) => (ckType === "all" || (a.ck || "") === ckType) && ckShow[ckKind(a)] && (a.ck === "buy" && !a.done && !a.moved ? true : ckBasis !== "created" && !ckBasisDay(a) ? false : ckRange === "all" ? true : inRange(ckBasisDay(a), ckRange)));
  const DOM_ALIAS = { "youtu.be": "youtube.com", "m.youtube.com": "youtube.com", "x.com": "twitter.com", "mobile.twitter.com": "twitter.com", "m.blog.naver.com": "blog.naver.com", "n.news.naver.com": "news.naver.com", "m.news.naver.com": "news.naver.com" };
  const domOf = (u) => { const d = (u || "").replace(/^https?:\/\//, "").replace(/^www\./, "").split(/[/?#]/)[0].toLowerCase(); return DOM_ALIAS[d] || d.replace(/^m\./, ""); };
  const linksAll = index.filter((a) => a.type === "link" && passFilter(a));
  const domCount = {}; linksAll.forEach((a) => { const d = domOf(a.url); if (d) domCount[d] = (domCount[d] || 0) + 1; });
  const linksF = linksAll.filter((a) => (!lkDom || domOf(a.url) === lkDom) && (!lkQ.trim() || ((a.label || "") + " " + (a.url || "") + " " + (bookmarkMeta?.["lk_" + a.id]?.note || "")).toLowerCase().includes(lkQ.trim().toLowerCase())));
  const links = linksF;
  const total = moods.length + tss.length + blks.length + bms.length;
  // 색-의미 그룹
  const HLC = { h1: "#E8D24A", h2: "#5CC5D6", h3: "#9FD14F", h4: "#E57FBE", h5: "#F0A050" };
  const [, bump] = useState(0);
  const colorGroups = HL.map((slot) => {
    const spans = ed?.current ? [...ed.current.querySelectorAll(`[data-hl="${slot}"]`)] : [];
    return { slot, items: spans.map((s) => { const m = hlMeta?.[s.getAttribute("data-id")] || {}; return { id: s.getAttribute("data-id"), text: (s.textContent || "").replace(/\s+/g, " ").trim(), note: m.note || "", tags: m.tags || [] }; }).filter((x) => x.text) };
  }).filter((g) => g.items.length);
  const rangeLabel = { today: "오늘", "7": "최근 7일", "30": "최근 30일", all: "전체", month: "월별", custom: "기간" };
  const rangeDesc = () => range === "month" ? monthVal : range === "custom" ? `${cStart || "…"} ~ ${cEnd || "…"}` : rangeLabel[range];
  // 현재 탭에 보이는 것들을 텍스트로
  // 앵커가 속한 "줄"(BR/블럭 경계 기준) 텍스트
  const lineTextOfEl = (el) => {
    const parent = el.parentElement; if (!parent) return "";
    const kids = [...parent.childNodes]; const i = kids.indexOf(el); if (i < 0) return (el.textContent || "").trim();
    const isBr = (n) => n && n.nodeType === 1 && n.tagName === "BR";
    let s = i; while (s > 0 && !isBr(kids[s - 1])) s--;
    let e = i; while (e < kids.length - 1 && !isBr(kids[e + 1])) e++;
    const holder = document.createElement("div");
    for (let k = s; k <= e; k++) holder.appendChild(kids[k].cloneNode(true));
    return cleanExportText(holder, hlMeta, false).replace(/\s+/g, " ").trim();
  };
  const buildBulk = () => {
    if (!ed?.current) return "";
    const L = [];
    if (bulkMode === "block") {
      const blocks = [...ed.current.querySelectorAll('[data-anchor="block"]')];
      L.push(`[블럭별 뭉치 · ${blocks.length}구획]`, "");
      blocks.forEach((b) => {
        const label = b.getAttribute("data-label") || "블럭";
        const meta = blockMeta?.[label];
        L.push(`## ▤ ${label}${meta?.status ? ` (${meta.status})` : ""}${meta?.desc ? " — " + meta.desc : ""}`);
        L.push(cleanExportText(b, hlMeta, bulkFn)); L.push("");
      });
    } else if (bulkMode === "tag" || bulkMode === "person") {
      const kindLabel = bulkMode === "tag" ? "태그" : "사람";
      const prefix = bulkMode === "tag" ? "#" : "@";
      const labels = bulkMode === "tag" ? allTags : allPeople;
      L.push(`[${kindLabel}별 뭉치 · ${labels.length}개]`, "");
      labels.forEach((lab) => {
        const spans = [...ed.current.querySelectorAll(`[data-anchor="${bulkMode}"]`)].filter((n) => n.getAttribute("data-label") === lab && (bulkScrap || !n.closest(".scrap")));
        // 선에 건 태그(*** #태그): 아래 요소 통째로
        const lines = bulkMode === "tag" ? [...ed.current.querySelectorAll("hr.hr-divider[data-tags]")].filter((h) => (h.getAttribute("data-tags") || "").split(" ").includes(lab)) : [];
        if (!spans.length && !lines.length) return;
        L.push(`## ${prefix}${lab} · ${spans.length + lines.length}곳`);
        const seen = new Set();
        lines.forEach((hr) => {
          const holder = document.createElement("div"); let x = hr.nextSibling;
          while (x && !(x.nodeType === 1 && (x.classList?.contains("hr-divider") || x.classList?.contains("daybreak")))) { holder.appendChild(x.cloneNode(true)); x = x.nextSibling; }
          const t = cleanExportText(holder, hlMeta, false);
          if (t && !seen.has(t)) { seen.add(t); L.push(`${hr.getAttribute("data-name") ? "▸ " + hr.getAttribute("data-name") + "\n" : ""}${t}`); L.push(""); }
        });
        spans.forEach((sp) => { const t = lineTextOfEl(sp); if (t && !seen.has(t)) { seen.add(t); L.push(`- ${t}`); } });
        L.push("");
      });
    } else if (bulkMode === "search") {
      const q = bulkQuery.trim();
      L.push(`[검색 뭉치 · "${q}"]`, "");
      if (q) {
        const src = ed.current.cloneNode(true); if (!bulkScrap) src.querySelectorAll(".scrap").forEach((x) => x.remove());
        const full = cleanExportText(src, hlMeta, false);
        const hits = full.split("\n").map((x) => x.trim()).filter((x) => x && x.toLowerCase().includes(q.toLowerCase()));
        if (hits.length) hits.forEach((h) => L.push(`- ${h}`)); else L.push("(일치하는 줄 없음)");
      } else L.push("(검색어를 입력하세요)");
    }
    return L.join("\n").trim();
  };
  const buildExportText = () => {
    const L = [];
    if (tab === "bulk") { return buildBulk(); }
    if (tab === "period") {
      L.push(`[기간별 · ${rangeDesc()}]`, "");
      if (moods.length) { L.push("# 무드"); moods.forEach((a) => L.push(`- ${a.day?.slice(4, 6)}/${a.day?.slice(6, 8)} ${a.label}${moodMeta[a.id]?.diary ? " · " + moodMeta[a.id].diary : ""}`)); L.push(""); }
      if (tss.length) { L.push("# 타임스탬프"); tss.forEach((a) => L.push(`- ${a.label}  ${(a.note || a.context || "").trim()}`)); L.push(""); }
      if (blks.length) { L.push("# 블럭"); blks.forEach((a) => L.push(`- ${a.title || a.label}  ${(a.snippet || "").trim()}`)); L.push(""); }
      if (bms.length) { L.push("# 북마크"); bms.forEach((a) => L.push(`- ${a.label}  ${(a.note || "").trim()}`)); }
    } else if (tab === "check") {
      L.push(`[체크리스트 · ${[ckShow.open && "남음", ckShow.done && "완료", ckShow.moved && "넘김"].filter(Boolean).join("+") || "없음"} · ${{ created: "만든 날", done: "완료한 날", due: "마감일" }[ckBasis]} 기준 ${ckRange === "all" ? "전체" : ckRange === "month" ? monthVal : ckRange === "custom" ? `${cStart || "…"}~${cEnd || "…"}` : rangeLabel[ckRange]} · ${checks.length}개]`, "");
      checks.forEach((a) => L.push(`- [${a.done ? "x" : a.moved ? ">" : " "}] ${a.note || ""}  (만듦 ${a.created ? a.created.slice(5) : "—"}${a.due ? ", ⏰" + a.due.slice(5) : ""}${a.done && a.checked ? ", 완료 " + a.checked.slice(5) : ""})`));
    } else if (tab === "link") {
      L.push(`[링크${lkDom ? " · " + lkDom : ""}${lkQ.trim() ? ` · "${lkQ.trim()}"` : ""} · ${links.length}개]`, "");
      links.forEach((a) => { const nt = bookmarkMeta?.["lk_" + a.id]?.note; L.push(`- [${a.label}](${a.url})${nt ? "  — " + nt : ""}`); });
    } else if (tab === "color") {
      L.push("[색별(형광)]", "");
      colorGroups.forEach((g) => { L.push(colorText(g)); L.push(""); });
    }
    return L.join("\n").trim();
  };
  const copyText = (t, key = "all") => {
    let ok = false;
    try { const ta = document.createElement("textarea"); ta.value = t; ta.setAttribute("readonly", ""); ta.style.position = "fixed"; ta.style.opacity = "0"; document.body.appendChild(ta); ta.select(); ta.setSelectionRange(0, t.length); ok = document.execCommand("copy"); ta.remove(); } catch {}
    if (!ok) { try { navigator.clipboard.writeText(t).then(() => setCopied(key)).catch(() => setPreview({ text: t })); } catch { setPreview({ text: t }); } }
    else setCopied(key);
    setTimeout(() => setCopied((c) => (c === key ? "" : c)), 1600);
  };
  const copyExport = () => copyText(fmtText(buildExportText()), "all");
  const fileName = () => `MMM_${{ period: "period", color: "color", check: "check", link: "link", bulk: "bulk" }[tab] || tab}_${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}.${expFmt === "txt" ? "txt" : "md"}`;
  const downloadExport = () => saveFile(fileName(), fmtText(buildExportText()));
  const ExportBar = () => (<div className="export-bar"><button className="gbtn" onClick={copyExport} title="지금 조건으로 모은 것 바로 복사">{copied === "all" ? "복사됨 ✓" : "⧉ 복사"}</button><button className="gbtn" onClick={() => setPreview({ text: buildExportText() })} title="보면서 빼고·덧붙이고 복사">👁 골라 복사</button><button className="gbtn" onClick={downloadExport} title="파일로 내보내기">⤓ .{expFmt === "txt" ? "txt" : "md"}</button><FmtPick /></div>);
  const FmtPick = () => <span className="fmtpick" title="마크다운: 제목·목록·굵게 표시 유지 / 일반 글: 표시를 걷어낸 글">{[["md", "마크다운"], ["txt", "일반 글"]].map(([k, l]) => <button key={k} className={"chipbtn" + (expFmt === k ? " on" : "")} aria-pressed={expFmt === k} onClick={() => setExpFmt(k)}>{l}</button>)}</span>;
  const colorText = (g) => [`## ${hlNames[g.slot] || HL_NAME[g.slot] || g.slot}`, ...g.items.map((it) => `- ${it.text}${it.note ? "  — " + it.note : ""}${it.tags?.length ? "  " + it.tags.map((t) => "#" + t).join(" ") : ""}`)].join("\n");
  return (
    <div style={ST.overlay} onClick={onClose}>
      <div className="digest" onClick={(e) => e.stopPropagation()}>
        <div className="exphead">
          <span style={{ display: "flex", gap: 6 }}>
            <button className={"vtab" + (tab === "period" ? " on" : "")} onClick={() => setTab("period")}>기간별</button>
            <button className={"vtab" + (tab === "color" ? " on" : "")} onClick={() => setTab("color")}>색별(의미)</button>
            <button className={"vtab" + (tab === "check" ? " on" : "")} onClick={() => setTab("check")}>☑ 체크</button>
            <button className={"vtab" + (tab === "link" ? " on" : "")} onClick={() => setTab("link")}>🔗 링크</button>
            <button className={"vtab" + (tab === "tagx" ? " on" : "")} onClick={() => setTab("tagx")}># 태그</button>
            <button className={"vtab" + (tab === "bulk" ? " on" : "")} onClick={() => setTab("bulk")}>⇒ 뭉치</button>
          </span>
          <button className="gbtn" onClick={onClose}>닫기</button>
        </div>
        {(allTags.length > 0 || allPeople.length > 0) && tab !== "color" && tab !== "bulk" && (
          <div className="digest-filter"><ChipPicker label="필터" items={[...allTags.map((l) => ({ key: "tag:" + l, text: "#" + l, count: tagCnt["tag:" + l] })), ...allPeople.map((l) => ({ key: "person:" + l, text: "@" + l, count: tagCnt["person:" + l] }))].sort((a, b) => (b.count || 0) - (a.count || 0))} selected={fTags} onToggle={toggleF} onClear={() => setFTags([])} /></div>
        )}

        {tab === "period" && (
          <div className="digest-body">
            <div className="digest-range">
              {["today", "7", "30", "month", "custom", "all"].map((r) => <button key={r} className={"chipbtn" + (range === r ? " on" : "")} onClick={() => setRange(r)}>{rangeLabel[r]}</button>)}
            </div>
            {range === "month" && <div className="digest-range"><input className="pein" style={{ maxWidth: 160 }} type="month" value={monthVal} onChange={(e) => setMonthVal(e.target.value)} /></div>}
            {range === "custom" && <div className="digest-range"><input className="pein" style={{ maxWidth: 150 }} type="date" value={cStart} onChange={(e) => setCStart(e.target.value)} /><span style={{ alignSelf: "center" }}>~</span><input className="pein" style={{ maxWidth: 150 }} type="date" value={cEnd} onChange={(e) => setCEnd(e.target.value)} /></div>}
            <div className="digest-sum" style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, flexWrap: "wrap" }}><span>{rangeDesc()} · 무드 {moods.length} · 타임스탬프 {tss.length} · 블럭 {blks.length} · 북마크 {bms.length}</span><ExportBar /></div>
            {total === 0 && <div style={ST.empty}>이 기간 기록이 없어요.</div>}
            {moods.length > 0 && <div className="digest-sec"><div className="digest-h">☺ 무드</div>{moods.map((a) => (
              <button key={a.id} className="digest-i" onClick={() => onJump(a.id)}><span className="digest-m" style={{ color: a.scale ? MOOD_SCALE[a.scale].color : "var(--muted)" }}>●</span><span className="digest-t">{a.day?.slice(4, 6)}/{a.day?.slice(6, 8)} {a.label}</span>{moodMeta[a.id]?.diary && <span className="digest-c">📖 {moodMeta[a.id].diary.slice(0, 40)}</span>}</button>
            ))}</div>}
            {tss.length > 0 && <div className="digest-sec"><div className="digest-h">◷ 타임스탬프</div>{tss.map((a) => (
              <button key={a.id} className="digest-i" onClick={() => onJump(a.id)}><span className="digest-m">◷</span><span className="digest-t">{a.label}</span><span className="digest-c">{a.note || a.context}</span></button>
            ))}</div>}
            {blks.length > 0 && <div className="digest-sec"><div className="digest-h">▤ 만든 블럭</div>{blks.map((a) => (
              <button key={a.id} className="digest-i" onClick={() => onJump(a.id)}><span className="digest-m">▤</span><span className="digest-t">{a.title || a.label}</span><span className="digest-c">{a.snippet}</span></button>
            ))}</div>}
            {bms.length > 0 && <div className="digest-sec"><div className="digest-h">★ 북마크</div>{bms.map((a) => (
              <button key={a.id} className="digest-i" onClick={() => onJump(a.id)}><span className="digest-m" style={{ color: "#C99A3A" }}>★</span><span className="digest-t">{a.label}</span><span className="digest-c">{a.note}</span></button>
            ))}</div>}
          </div>
        )}

        {tab === "check" && (() => {
          // 분류(그룹) 계산
          const groups = {}; const order = [];
          const put = (key, a) => { if (!groups[key]) { groups[key] = []; order.push(key); } groups[key].push(a); };
          checks.forEach((a) => {
            if (ckGroup === "chunk") put(a.blockLabel ? "▤ " + a.blockLabel : "자유 메모", a);
            else if (ckGroup === "date") put(a.created ? a.created.slice(0, 10) : "날짜 없음", a);
            else if (ckGroup === "tag") { const keys = [...(lineMap[a.id] || [])].filter((k) => k.startsWith("tag:")).map((k) => "#" + k.slice(4)); if (keys.length) keys.forEach((k) => put(k, a)); else put("태그 없음", a); }
            else put("", a);
          });
          order.sort((x, y) => ckGroup === "date" ? y.localeCompare(x) : 0);
          const row = (a) => (
            <button key={a.id} className="digest-i" onClick={() => onJump(a.id)}>
              <span className="digest-m" style={{ color: a.done ? "#3B8B5A" : "var(--muted)" }}>{ckGlyph(a.ck, a.done, a.moved, a.dropped)}</span>
              <span className="digest-t" style={a.done ? { textDecoration: "line-through", opacity: 0.6 } : null}>{a.note || "(내용 없음)"}</span>
              <span className="digest-c">만듦 {a.created ? a.created.slice(5) : "—"}{a.due ? ` · ⏰${a.due.slice(5)}` : ""}{a.done && a.checked ? ` · 완료 ${a.checked.slice(5)}` : ""}{a.dnote ? ` · ✎${a.dnote}` : ""}{a.dropped ? ` · ✕폐기 ${String(a.moved).slice(5)}${a.why ? " " + a.why : ""}` : ""}</span>
            </button>
          );
          return (
            <div className="digest-body">
              <div className="digest-title">✓ 체크리스트</div>
              <div className="digest-sum" style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                <span>총 {checks.length} · 완료 {checks.filter((c) => c.done).length} / 남음 {checks.filter((c) => !c.done && !c.moved).length}{checks.some((c) => c.moved) ? ` · 넘김 ${checks.filter((c) => c.moved && !c.done).length}` : ""}</span>
                {checks.filter((c) => !c.done && !c.moved).length > 0 && <button className="gbtn" style={{ fontSize: 12 }} onClick={() => onDrop?.(checks.filter((c) => !c.done && !c.moved).map((c) => c.id))} title="보이는 남은 체크를 끌올 대신 폐기 · 사유">✕ 남은 것 폐기</button>}
                {checks.filter((c) => !c.done && !c.moved).length > 0 && <button className="gbtn" style={{ fontSize: 12 }} onClick={() => { const ids = checks.filter((c) => !c.done && !c.moved).map((c) => c.id); onMigrate?.(ids); onClose(); }} title="미완료를 오늘 날짜로 복제">⟲ 오늘로 당기기</button>}
                <ExportBar />
              </div>
              <div className="ckgroup-row ck-typerow">
                <span className="digest-fl">종류</span>
                {CK_KINDS.map(([k, g, n]) => <button key={k || "t"} className={"chipbtn" + (ckType === k ? " on" : "") + (k ? " ck-minor" : "")} aria-pressed={ckType === k} onClick={() => setCkType(k)}>{g} {n} <span className="ck-n">{ckTypeN[k]}</span></button>)}
                <button className={"chipbtn ck-minor" + (ckType === "all" ? " on" : "")} aria-pressed={ckType === "all"} onClick={() => setCkType("all")}>전부</button>
              </div>
              {ckType === "buy" && <div className="ckgroup-row">
                <span className="digest-fl">살 것</span>
                <button className="gbtn" style={{ fontSize: 12 }} onClick={() => onGatherBuy?.()} title="여기저기 적은 ◇를 📌 살 것 칸으로 옮겨 모음">📌 한 곳에 모으기</button>
                <button className="gbtn" style={{ fontSize: 12 }} onClick={() => { const t = checks.filter((c) => c.ck === "buy" && !c.done).map((c) => "◇ " + (c.note || "")).join("\n"); if (!t) return; try { navigator.clipboard.writeText(t); } catch {} setCopied?.("장보기 목록 복사됨"); }}>⧉ 장보기 목록 복사</button>
                <button className="gbtn" style={{ fontSize: 12 }} onClick={() => onClearBought?.()} title="📌 살 것 칸의 ◆ 산 것만 지움">◆ 산 것 비우기</button>
              </div>}
              <div className="ckgroup-row">
                <span className="digest-fl">상태</span>
                {[["open", "☐ 남음"], ["done", "☑ 완료"], ["moved", "▷ 넘긴 것(당긴 원래 자리)"], ["drop", "✕ 폐기"]].map(([k, n]) => <button key={k} className={"chipbtn" + (ckShow[k] ? " on" : "")} aria-pressed={!!ckShow[k]} onClick={() => setCkShow(k)} title={ckShow[k] ? "포함 중 · 누르면 빼기" : "빠짐 · 누르면 넣기"}>{ckShow[k] ? "✓ " : "✕ "}{n} {checksAll.filter((c) => ckKind(c) === k).length}</button>)}
              </div>
              <div className="ckgroup-row">
                <span className="digest-fl">날짜</span>
                {[["created", "만든 날"], ["done", "완료한 날"], ["due", "마감일 ⏰"]].map(([k, n]) => <button key={k} className={"chipbtn" + (ckBasis === k ? " on" : "")} onClick={() => setCkBasis(k)}>{n}</button>)}
                <span style={{ width: 6 }} />
                {["all", "today", "7", "30", "month", "custom"].map((r) => <button key={r} className={"chipbtn" + (ckRange === r ? " on" : "")} onClick={() => setCkRange(r)}>{rangeLabel[r]}</button>)}
              </div>
              {ckRange === "month" && <div className="digest-range"><input className="pein" style={{ maxWidth: 160 }} type="month" value={monthVal} onChange={(e) => setMonthVal(e.target.value)} /></div>}
              {ckRange === "custom" && <div className="digest-range"><input className="pein" style={{ maxWidth: 150 }} type="date" value={cStart} onChange={(e) => setCStart(e.target.value)} /><span style={{ alignSelf: "center" }}>~</span><input className="pein" style={{ maxWidth: 150 }} type="date" value={cEnd} onChange={(e) => setCEnd(e.target.value)} /></div>}
              {ckBasis === "due" && checksAll.every((c) => !c.due) && <div className="tidy-sub">마감일 있는 체크가 없어요. 본문의 체크를 길게 눌러 "⏰ 마감일"을 정해요.</div>}
              <div className="ckgroup-row">
                <span className="digest-fl">분류</span>
                {[["chunk", "청크별"], ["date", "날짜별"], ["tag", "태그별"], ["none", "안함"]].map(([k, n]) => <button key={k} className={"chipbtn" + (ckGroup === k ? " on" : "")} onClick={() => setCkGroup(k)}>{n}</button>)}
              </div>
              {checks.length === 0 && <div style={ST.empty}>체크박스가 없어요. 도구줄의 ☐ 체크로 만들어요.</div>}
              {ckGroup === "none" ? checks.map(row) : order.map((key) => (
                <div key={key} className="ckgrp">
                  <div className="ckgrp-h">{key} <span className="ckgrp-n">{groups[key].filter((c) => !c.done).length}/{groups[key].length}</span></div>
                  {groups[key].map(row)}
                </div>
              ))}
            </div>
          );
        })()}

        {tab === "link" && (
          <div className="digest-body">
            {Object.keys(domCount).length > 0 && <div className="ckgroup-row" style={{ flexWrap: "wrap" }}>
              <span className="digest-fl">매체</span>
              <button className={"chipbtn" + (!lkDom ? " on" : "")} onClick={() => setLkDom("")}>전체 {linksAll.length}</button>
              {Object.entries(domCount).sort((a, b) => b[1] - a[1]).map(([d, n]) => <button key={d} className={"chipbtn" + (lkDom === d ? " on" : "")} onClick={() => setLkDom(lkDom === d ? "" : d)}>{d.replace(/\.(com|co\.kr|net|org|kr)$/, "")} {n}</button>)}
            </div>}
            <div className="digest-range"><input className="pein" style={{ maxWidth: 260 }} value={lkQ} onChange={(e) => setLkQ(e.target.value)} placeholder="링크 이름·주소·메모에서 찾기…" /></div>
            <div className="digest-sum" style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, flexWrap: "wrap" }}><span>링크 {links.length}개{lkDom ? " · " + lkDom : ""}</span><ExportBar /></div>
            {links.length === 0 && <div style={ST.empty}>스크랩한 링크가 없어요. 도구줄의 🔗 링크 또는 URL 붙여넣기로 모아요.</div>}
            {links.map((a) => (
              <div key={a.id} className="digest-i" style={{ cursor: "default" }}>
                <img className="lk-fav" src={`https://www.google.com/s2/favicons?domain=${encodeURIComponent((a.url || "").replace(/^https?:\/\//, "").replace(/^www\./, "").split("/")[0])}&sz=32`} alt="" onError={(e) => { e.target.style.display = "none"; }} style={{ width: 15, height: 15, marginRight: 2 }} />
                <span className="digest-t" style={{ cursor: "pointer" }} onClick={() => onOpenLink(a.url)}>{a.label}</span>
                <span className="digest-c">{bookmarkMeta?.["lk_" + a.id]?.note || (a.url || "").replace(/^https?:\/\//, "").slice(0, 40)}</span>
                <button className="mini-link" style={{ marginLeft: 6 }} onClick={() => onJump(a.id)}>본문</button>
              </div>
            ))}
          </div>
        )}

        {tab === "color" && (
          <div className="digest-body">
            <div className="digest-sum" style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}><span>형광색(의미)별로 표시한 구간. 색에 부여한 뜻대로 소집돼요.</span><ExportBar /></div>
            {colorGroups.length > 0 && onHlTidy && <div style={{ display: "flex", gap: 6, margin: "6px 0 10px", flexWrap: "wrap" }}><button className="gbtn" onClick={() => onHlTidy("out")} title="메모·태그·색을 글로 꺼내서 손보기">📝 정리용으로 꺼내기</button><button className="gbtn" onClick={() => onHlTidy("in")} title="손본 정리본을 붙여서 한꺼번에 적용">📥 정리본 붓기</button></div>}
            {colorGroups.length === 0 && <div style={ST.empty}>형광으로 표시한 구간이 없어요.</div>}
            {colorGroups.map((g) => (
              <div key={g.slot} className="digest-sec">
                <div className="digest-h"><span className="digest-sw" style={{ background: HLC[g.slot] }} />{hlNames[g.slot] || HL_NAME[g.slot]} · {g.items.length}곳
                  <button className="gbtn" style={{ fontSize: 11, marginLeft: 6, padding: "0 6px" }} title="이 색만 복사" onClick={() => copyText(colorText(g), g.slot)}>{copied === g.slot ? "복사됨 ✓" : "⧉ 이 색만"}</button>
                  {onRenameHl && <button className="gbtn" style={{ fontSize: 11, marginLeft: 6, padding: "0 6px" }} title="이 색의 뜻 이름 정하기 (범례)" onClick={() => { const v = window.prompt(`${HL_NAME[g.slot]} 형광의 뜻 (비우면 색 이름으로)`, hlNames[g.slot] || ""); if (v !== null) onRenameHl(g.slot, v.trim()); }}>✎</button>}</div>
                {g.items.map((it, i) => (
                  <div key={i} className="digest-irow">
                    <button className="digest-i" onClick={() => onJumpHl(g.slot, i)} onContextMenu={(e) => { if (it.id && onEditHl) { e.preventDefault(); onEditHl(it.id); } }}><span className="digest-mk" style={{ background: HLC[g.slot] }}>{it.text}</span>{it.note && <span className="digest-c">✎ {it.note}</span>}{it.tags?.length > 0 && <span className="digest-c" style={{ color: "var(--accent)" }}>{it.tags.map((t) => "#" + t).join(" ")}</span>}</button>
                    {it.id && onRecolorHl && <span className="digest-tools">{HL.filter((k) => k !== g.slot).map((k) => <button key={k} className="digest-dot" style={{ background: HLC[k] }} title={(hlNames[k] || HL_NAME[k]) + "(으)로"} onClick={() => { onRecolorHl(it.id, k); bump((x) => x + 1); }} />)}<button className="digest-ed" title="메모·태그·색 편집" onClick={() => onEditHl(it.id)}>✎</button></span>}
                  </div>
                ))}
              </div>
            ))}
          </div>
        )}

        {tab === "tagx" && (() => {
          const root = ed?.current; if (!root) return null;
          const L0 = collectLines(root).filter((l) => l.text.trim() && !(l.node && (l.node.nodeType === 1 ? l.node : l.node.parentElement)?.closest?.('[data-anchor="block"][data-label^="🗺"]')));
          const AL = tgArc && arcLines ? arcLines.filter((l) => (tgArcAll || (l.arc.tab || "t0") === (activeTab || "t0")) && (!tgBoards || tgBoards.has(l.arc.id))) : [];
          const L0on = !tgBoards || tgBoards.has("now");
          const L = [...L0, ...AL];
          const acnt = {}; AL.forEach((l) => new Set([...(l.tags || []), ...(l.ltags || []), ...(l.people || []).map((p) => "@" + p)]).forEach((t) => { acnt[t] = (acnt[t] || 0) + 1; }));
          const cnt = {}; L.forEach((l) => new Set([...(l.tags || []), ...(l.ltags || []), ...(l.people || []).map((p) => "@" + p)]).forEach((t) => { cnt[t] = (cnt[t] || 0) + 1; }));
          const keysAll = Object.keys(cnt).sort((a, b) => cnt[b] - cnt[a]);
          const hasT = (l, t) => (t[0] === "@" ? (l.people || []).includes(t.slice(1)) : (l.tags || []).includes(t) || (l.ltags || []).includes(t));
          const secOf = (n) => { if (!n) return null; let top = n; while (top.parentNode && top.parentNode !== root) top = top.parentNode; let a = top; while (a.previousSibling && !(a.previousSibling.nodeType === 1 && (a.previousSibling.classList?.contains("hr-divider") || a.previousSibling.classList?.contains("daybreak")))) a = a.previousSibling; const head = a.previousSibling || null; const box = document.createElement("div"); for (let x = a; x && !(x.nodeType === 1 && x !== a && (x.classList?.contains("hr-divider") || x.classList?.contains("daybreak"))); x = x.nextSibling) box.appendChild(x.cloneNode(true)); return { head, box }; };
          const arcRow = (l) => ({ title: `🗄 ${boardName((tabs.find((t) => t.id === (l.arc.tab || "t0")) || tabs[0] || {}).name, l.arc.start)}${l.date ? " · " + l.date : ""}`, text: ((tgScope === "line" ? l.text : l.full || l.text).trim().replace(/^[•◦▪▫‣▍]\s*/, "")) || "(태그만 있는 줄)", full: l.full || l.text, node: null, arc: l.arc });
          const groupOf = (t) => { const hit = L0on ? L0.filter((l) => hasT(l, t)) : []; const ahit = AL.filter((l) => hasT(l, t)).map(arcRow); if (tgScope === "line") { // 지금 판도 지난 판처럼: 태그가 붙은 접기·줄 단위로
            const sel = t[0] === "@" ? `[data-anchor="person"][data-label="${t.slice(1).replace(/["\\]/g, "\\$&")}"]` : `[data-anchor="tag"][data-label="${t.replace(/["\\]/g, "\\$&")}"]:not(.t-blind)`;
            const seen = new Set(); const live = !L0on ? [] : [...root.querySelectorAll(sel)].filter((c) => !c.closest('[data-anchor="block"][data-label^="🗺"]')).map((c) => { const tg = tagTarget(c, root, hlMeta); const k = tg.fold || tg.full; if (seen.has(k)) return null; seen.add(k); return { title: `● ${curBoard}${tg.when ? " · " + tg.when : ""}`, text: tg.title || "(태그만 있는 줄)", full: tg.full, node: c }; }).filter(Boolean);
            return [...live, ...ahit]; } return [...groupOfSec(t, hit), ...ahit]; };
          const groupOfSec = (t, hit) => { const seen = new Map(); hit.forEach((l) => { const s0 = secOf(l.node); if (!s0) return; const key = s0.head || "top"; if (seen.has(key)) return; const nm = s0.head?.getAttribute?.("data-name") || ""; const tm = s0.head?.getAttribute?.("data-time") || l.date || ""; seen.set(key, { title: [s0.head?.getAttribute?.("data-no") ? "№" + s0.head.getAttribute("data-no") : "", nm, tm.slice(0, 16)].filter(Boolean).join(" · "), text: cleanExportText(s0.box, hlMeta || {}, false, { chips: true }).replace(/\n{3,}/g, "\n\n").trim(), node: l.node }); }); return [...seen.values()]; };
          const keys = tgSel.length ? keysAll.filter((t) => tgSel.includes(t)) : keysAll;
          const groups = keys.map((t) => ({ t, items: groupOf(t) })).filter((g) => g.items.length);
          const tName = (t) => (t[0] === "@" ? t : "#" + t);
          const gText = (g) => tgScope === "line" ? [`## ${tName(g.t)} (${g.items.length})`, "", ...g.items.map((it) => `### ${it.title || ""}\n${(it.full || it.text || "").trim()}\n`)].join("\n") : [`## ${tName(g.t)} (${g.items.length})`, ...g.items.map((it) => `### ${it.title || "구획"}\n${it.text}\n`)].join("\n");
          const allText = () => groups.map(gText).join("\n\n") + "\n";
          const titlesText = () => groups.map((g) => [`## ${tName(g.t)} (${g.items.length})`, ...g.items.map((it) => `- ${it.title ? "[" + it.title + "] " : ""}${it.text.split("\n")[0].slice(0, 120)}`)].join("\n")).join("\n\n") + "\n";
          const copy = (t, k) => { const v = fmtText(t); let ok = false; try { const ta = document.createElement("textarea"); ta.value = v; document.body.appendChild(ta); ta.select(); ok = document.execCommand("copy"); ta.remove(); } catch {} if (!ok) navigator.clipboard?.writeText(v); setTgCopied(k); setTimeout(() => setTgCopied(""), 1400); };
          const ext = expFmt === "txt" ? "txt" : "md";
          const isOpen = (t) => tgOpen.has(t) || (groups.length <= 3 && !tgShut.has(t));
          const toggleG = (t) => { if (isOpen(t)) { const a = new Set(tgOpen); a.delete(t); setTgOpen(a); const b = new Set(tgShut); b.add(t); setTgShut(b); } else { const a = new Set(tgOpen); a.add(t); setTgOpen(a); const b = new Set(tgShut); b.delete(t); setTgShut(b); } };
          return <div className="digest-body">
            <div className="tgx-pick"><ChipPicker label="태그·사람" items={keysAll.map((t) => ({ key: t, text: tName(t), count: cnt[t] }))} selected={tgSel} onToggle={(k) => setTgSel(tgSel.includes(k) ? tgSel.filter((x) => x !== k) : [...tgSel, k])} onClear={() => setTgSel([])} top={8} /></div>
            <div className="digest-sum" style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
              <span>{[["line", "붙은 곳 본문"], ["sec", "구획 전문"]].map(([k, n]) => <button key={k} className={"chipbtn" + (tgScope === k ? " on" : "")} onClick={() => setTgScope(k)}>{n}</button>)} <span style={{ marginLeft: 6 }}>{groups.length}개 태그 · {groups.reduce((a, g) => a + g.items.length, 0)}곳</span>{archives.length > 0 && <><button className={"chipbtn" + (tgArc ? " on" : "")} style={{ marginLeft: 6 }} onClick={() => setTgArc(!tgArc)} title="지난 불판(보관함)도 같이 세기">🗄 보관함 포함{tgArc && !arcLines ? " …" : ""}</button>{tgArc && <button className={"chipbtn" + (tgArcAll ? " on" : "")} style={{ fontSize: 11 }} onClick={() => setTgArcAll(!tgArcAll)}>{tgArcAll ? "모든 탭 보관분" : "이 탭 계보만"}</button>}</>}</span>
                {tgArc && myArcs.length > 0 && <div className="col-boards" role="group" aria-label="판 범위" style={{ padding: "4px 0", border: 0 }}>
                  <span className="tidy-sub">판</span>
                  <button className={"chipbtn" + (!tgBoards ? " on" : "")} onClick={() => setTgBoards(null)}>전부</button>
                  <button className={"chipbtn brd-now-c" + (tgBoards && tgBoards.has("now") ? " on" : "")} onClick={() => setTgBoards((b) => { if (!b) return new Set(["now"]); const n = new Set(b); n.has("now") ? n.delete("now") : n.add("now"); return n.size ? n : null; })}>● {curBoard || "지금 판"}</button>
                  {myArcs.map((a) => <button key={a.id} className={"chipbtn brd-old-c" + (tgBoards && tgBoards.has(a.id) ? " on" : "")} onClick={() => setTgBoards((b) => { if (!b) return new Set([a.id]); const n = new Set(b); n.has(a.id) ? n.delete(a.id) : n.add(a.id); return n.size ? n : null; })}>🗄 {boardName((tabs.find((t) => t.id === (a.tab || "t0")) || tabs[0] || {}).name, a.start)}</button>)}
                </div>}
              <div className="export-bar"><button className="gbtn" onClick={() => copy(titlesText(), "titles")} title="붙은 곳 제목만 목록으로">{tgCopied === "titles" ? "복사됨 ✓" : "≡ 제목만 복사"}</button><button className="gbtn primary" onClick={() => copy(allText(), "all")} title="본문 통째로">{tgCopied === "all" ? "복사됨 ✓" : "⧉ 본문 복사"}</button><button className="gbtn" onClick={() => setPreview({ text: fmtText(allText()) })} title="보면서 빼고·덧붙이고 복사">👁 골라 복사</button><button className="gbtn" onClick={() => saveFile(`태그_${tgSel.length ? tgSel.join("_").replace(/@/g, "") : "전체"}_${tk}.${ext}`, fmtText(allText()))}>⤓ .{ext}</button><FmtPick /></div>
            </div>
            {groups.length > 3 && <div style={{ display: "flex", gap: 6, margin: "4px 0" }}><button className="gbtn" onClick={() => { setTgOpen(new Set(groups.map((g) => g.t))); setTgShut(new Set()); }}>모두 펴기</button><button className="gbtn" onClick={() => { setTgOpen(new Set()); setTgShut(new Set(groups.map((g) => g.t))); }}>모두 접기</button></div>}
            {groups.length === 0 && <div style={ST.empty}>태그가 달린 줄이 없어요.</div>}
            {groups.map((g) => (
              <div key={g.t} className="digest-sec">
                <div className="digest-h"><button className="tgx-gh" onClick={() => toggleG(g.t)} aria-expanded={isOpen(g.t)}>{isOpen(g.t) ? "▾" : "▸"} {tName(g.t)} · {g.items.length}곳{acnt[g.t] ? <span className="tidy-sub"> (🗄 {g.items.filter((x) => x.arc).length})</span> : null}</button>
                  <button className="gbtn" style={{ fontSize: 11, marginLeft: 6, padding: "0 6px" }} onClick={() => copy(gText(g), g.t)}>{tgCopied === g.t ? "복사됨 ✓" : "⧉ 이 태그만"}</button>
                  <button className="gbtn" style={{ fontSize: 11, marginLeft: 4, padding: "0 6px" }} onClick={() => setPreview({ text: fmtText(gText(g)) })}>👁 골라</button></div>
                {isOpen(g.t) && g.items.map((it, i) => (
                  <div key={i} className={"digest-irow" + (it.arc ? " from-arc" : "")}><button className="digest-i" onClick={() => { if (it.arc) onOpenArchive?.(it.arc.id, it.text); else if (it.node) onJumpNode?.(it.node); }} title={it.arc ? "보관함의 그 자리로" : "그 자리로"}>{it.title && <span className="digest-c" style={{ display: "block" }}>{it.title}</span>}<span className="tgx-t">{it.text}</span></button></div>
                ))}
              </div>
            ))}
          </div>;
        })()}
        {tab === "bulk" && (
          <div className="digest-body">
            <div className="ckgroup-row">
              <span className="digest-fl">기준</span>
              {[["block", "블럭별"], ["tag", "태그별"], ["person", "사람별"], ["search", "검색"]].map(([k, n]) => <button key={k} className={"chipbtn" + (bulkMode === k ? " on" : "")} onClick={() => setBulkMode(k)}>{n}</button>)}
              <button className={"chipbtn" + (bulkFn ? " on" : "")} onClick={() => setBulkFn((v) => !v)} title="하이라이트 구간에 각주 번호를 달고 메모를 아래에 나열">¹² 각주</button>
              <button className={"chipbtn" + (bulkScrap ? " on" : "")} onClick={() => setBulkScrap((v) => !v)} title="스크랩(남의 글)도 함께 이어붙이기">📎 스크랩 포함</button>
            </div>
            {bulkMode === "search" && (
              <div className="digest-range"><input className="pein" style={{ maxWidth: 260 }} value={bulkQuery} onChange={(e) => setBulkQuery(e.target.value)} placeholder="본문에서 찾을 말…" /></div>
            )}
            <div className="digest-sum" style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
              <span>{bulkMode === "block" ? "블럭마다 구획 전체를 이어붙여요." : bulkMode === "tag" ? "태그가 달린 줄들을 태그별로 모아요." : bulkMode === "person" ? "사람이 언급된 줄들을 사람별로 모아요." : "검색어가 든 줄만 이어붙여요."} 한 덩어리로 복사·저장돼요.</span>
              <ExportBar />
            </div>
            <textarea className="exparea" style={{ minHeight: 280, width: "100%", border: "1px solid var(--line)", borderRadius: 8 }} value={buildExportText()} readOnly spellCheck={false} />
          </div>
        )}
      </div>
      {preview && <PickCopy text={preview.text} ed={ed} hlMeta={hlMeta} fileName={fileName()} onClose={() => setPreview(null)} />}
    </div>
  );
}

// 모은 목록에서 빼고 · 찾아 덧붙이고 · 복사 (1회성)
function PickCopy({ text, ed, hlMeta, fileName, onClose }) {
  const lines = useMemo(() => text.split("\n"), [text]);
  const [off, setOff] = useState(() => new Set());
  const [extra, setExtra] = useState([]);
  const [q, setQ] = useState("");
  const [done, setDone] = useState("");
  const pool = useMemo(() => { if (!ed?.current) return []; const src = ed.current.cloneNode(true); return cleanExportText(src, hlMeta || {}, false).split("\n").map((x) => x.trim()).filter(Boolean); }, [ed, hlMeta]);
  const hits = q.trim().length >= 1 ? pool.filter((x) => x.toLowerCase().includes(q.trim().toLowerCase()) && !extra.includes(x)).slice(0, 30) : [];
  const final = () => { const keep = lines.filter((l, i) => !off.has(i)); const add = extra.length ? ["", "## 덧붙임", ...extra.map((x) => "- " + x)] : []; return [...keep, ...add].join("\n").replace(/\n{3,}/g, "\n\n").trim(); };
  const doCopy = () => { const t = final(); let ok = false; try { const ta = document.createElement("textarea"); ta.value = t; document.body.appendChild(ta); ta.select(); ok = document.execCommand("copy"); ta.remove(); } catch {} if (!ok) { try { navigator.clipboard.writeText(t); ok = true; } catch {} } setDone(ok ? "복사됨 ✓" : "복사 실패 — 아래 글을 길게 눌러 복사"); setTimeout(() => setDone(""), 1800); };
  const isItem = (l) => /^\s*-\s/.test(l);
  return (
    <div className="overlay" style={{ zIndex: 60 }} onClick={onClose}>
      <div className="peditor" style={{ maxWidth: 560, width: "min(560px,95vw)" }} onClick={(e) => e.stopPropagation()}>
        <div className="pehead"><b>👁 골라 복사</b><span style={{ fontSize: 11, color: "var(--muted)" }}>눌러서 빼기 · 아래에서 찾아 덧붙이기 (이번 한 번만)</span></div>
        <div className="pebody">
          <div className="pick-list">
            {lines.map((l, i) => isItem(l)
              ? <label key={i} className={"pick-i" + (off.has(i) ? " off" : "")}><input type="checkbox" checked={!off.has(i)} onChange={() => setOff((s) => { const n = new Set(s); n.has(i) ? n.delete(i) : n.add(i); return n; })} /> <span>{l.replace(/^\s*-\s/, "")}</span></label>
              : l.trim() ? <div key={i} className="pick-h">{l}</div> : null)}
            {extra.map((x, i) => <label key={"x" + i} className="pick-i add"><input type="checkbox" checked onChange={() => setExtra((e) => e.filter((_, k) => k !== i))} /> <span>＋ {x}</span></label>)}
          </div>
          <div className="pefl" style={{ marginTop: 8 }}>＋ 덧붙이기 <span style={{ color: "var(--muted)", fontWeight: 400 }}>(본문에서 찾아 눌러 추가)</span></div>
          <input className="pein" value={q} onChange={(e) => setQ(e.target.value)} placeholder="찾을 말…" />
          {hits.length > 0 && <div className="pick-hits">{hits.map((h, i) => <button key={i} className="digest-i" onClick={() => setExtra((e) => [...e, h])}><span className="digest-m">＋</span><span className="digest-t">{h.length > 90 ? h.slice(0, 90) + "…" : h}</span></button>)}</div>}
        </div>
        <div className="pefoot">
          <span style={{ marginRight: "auto", fontSize: 12, color: "var(--muted)" }}>{lines.filter((l, i) => isItem(l) && !off.has(i)).length + extra.length}개 담김</span>
          <button className="gbtn" onClick={onClose}>닫기</button>
          <button className="gbtn" onClick={() => saveFile(fileName, final())}>⤓ 파일</button>
          <button className="gbtn primary" onClick={doCopy}>{done || "⧉ 복사"}</button>
        </div>
      </div>
    </div>
  );
}

// ── 동기화 창 ─────────────────────────────────────────
// 카드 본문: 내용은 처음 한 번만 넣고(포커스 중엔 안 건드림) React가 다시 쓰지 않게
function SvBody({ html, ...rest }) {
  const ref = useRef(null);
  useEffect(() => { const el = ref.current; if (!el) return; if (el.__html === html) return; if (document.activeElement === el) return; el.innerHTML = html; el.__html = html; }, [html]);
  return <div ref={ref} {...rest} />;
}
// 보기 전용 화면: 구획을 카드 / 목록으로 (글은 그대로, 누르면 흐름 보기 그 자리로)
function SectionView({ ed, mode, onGo, onMode, onEdited, hlMeta, foldWrap, viewOnly }) {
  const [open, setOpen] = useState(() => new Set());
  const LS = (k, d) => { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch { return d; } };
  const [asc, setAsc0] = useState(() => LS("mmm:svAsc", false)); const setAsc = (v) => { setAsc0(v); try { localStorage.setItem("mmm:svAsc", JSON.stringify(v)); } catch {} };
  const [fOpen, setFOpen] = useState(false); const [fSel, setFSel] = useState([]); const [fEx, setFEx] = useState([]); const [fMode, setFMode] = useState("in");
  const [fTagOpen, setFTagOpen0] = useState(() => { try { return localStorage.getItem("mmm:svTagOpen") !== "0"; } catch { return true; } });
  const setFTagOpen = (v) => { setFTagOpen0(v); try { localStorage.setItem("mmm:svTagOpen", v ? "1" : "0"); } catch {} }; const [fAll, setFAll] = useState(false); const [fRange, setFRange] = useState("all"); const [fFrom, setFFrom] = useState(""); const [fTo, setFTo] = useState(""); const [fMore, setFMore] = useState(false); const [fQ, setFQ] = useState("");
  const [pick, setPick] = useState(() => new Set()); const [fmt, setFmt0] = useState(() => LS("mmm:expFmt2", "md")); const setFmt = (v) => { setFmt0(v); try { localStorage.setItem("mmm:expFmt2", JSON.stringify(v)); } catch {} }; const [copied, setCopied] = useState(false);
  const secs = useMemo(() => {
    const root = ed?.current; if (!root) return [];
    // 선·날짜선을 문서 깊이와 상관없이 순서대로 (접힌 구획·필터 안에 든 것도)
    const heads = [...root.querySelectorAll(".daybreak, hr.hr-divider")].filter((h) => !h.closest(".scrap, td, th"));
    const out = []; let day = "";
    const mk = (head, next) => () => { const r = document.createRange(); if (head && head.isConnected) r.setStartAfter(head); else r.setStart(root, 0); if (next && next.isConnected) r.setEndBefore(next); else r.setEnd(root, root.childNodes.length); return r; };
    for (let k = 0; k <= heads.length; k++) {
      const head = k ? heads[k - 1] : null, next = heads[k] || null;
      if (head?.classList.contains("daybreak")) day = (head.getAttribute("data-date") || "").replace(/^(\d{4})(\d{2})(\d{2})$/, "$1-$2-$3");
      const range = mk(head, next); const r0 = range(); const box = document.createElement("div"); box.appendChild(r0.cloneContents());
      box.querySelectorAll(".tf-wrap").forEach((w) => { while (w.firstChild) w.parentNode.insertBefore(w.firstChild, w); w.remove(); });
      const t2 = box.cloneNode(true); t2.querySelectorAll("br").forEach((x) => x.replaceWith("\n")); const txt = (t2.textContent || "").replace(/[\u200b\u2060-\u2064]/g, "").replace(/\n{2,}/g, "\n").trim();
      const isLine = head?.classList.contains("hr-divider");
      if (!txt && !isLine) continue;
      const ts = new Set((isLine ? head.getAttribute("data-tags") || "" : "").split(" ").filter(Boolean)); box.querySelectorAll('[data-anchor="tag"]:not(.t-blind)').forEach((c) => ts.add(c.getAttribute("data-label"))); const ps = new Set(); box.querySelectorAll('[data-anchor="person"]').forEach((c) => ps.add("@" + c.getAttribute("data-label")));
      while (box.lastChild && ((box.lastChild.nodeType === 1 && box.lastChild.tagName === "BR") || (box.lastChild.nodeType === 3 && !box.lastChild.nodeValue.replace(/[\s\u200b]/g, "")))) box.lastChild.remove();
      while (box.firstChild && ((box.firstChild.nodeType === 1 && box.firstChild.tagName === "BR") || (box.firstChild.nodeType === 3 && !box.firstChild.nodeValue.replace(/[\s\u200b]/g, "")))) box.firstChild.remove();
      const b2 = box.cloneNode(true); b2.querySelectorAll('[data-anchor="tag"],[data-anchor="person"],.scrap-tags,[data-anchor="check"]').forEach((x) => x.remove()); b2.querySelectorAll("br").forEach((x) => x.replaceWith("\n")); const ttl = (b2.textContent || "").replace(/[\u200b\u2060-\u2064]/g, "").split("\n").map((x) => x.trim()).find(Boolean) || "";
      const lockedIn = (c) => { const el = c.nodeType === 1 ? c : c.parentElement; return !!el?.closest?.('.scrap, .sec-wrap, [contenteditable="false"], td, th') && el !== root && root.contains(el); };
      const editable = !lockedIn(r0.startContainer) && !lockedIn(r0.endContainer);
      out.push({ i: out.length, head: isLine ? head : null, first: isLine ? head : (r0.startContainer.childNodes[r0.startOffset] || head || root.firstChild), range, editable, day, ttl, no: isLine ? head.getAttribute("data-no") || "" : "", name: isLine ? head.getAttribute("data-name") || "" : "", time: isLine ? head.getAttribute("data-time") || "" : "", style: isLine ? head.getAttribute("data-hrstyle") || "" : "", tags: [...ts], people: [...ps], when: ((isLine ? head.getAttribute("data-time") || "" : "") || day || "").slice(0, 10), text: txt, html: box.innerHTML, html0: box.innerHTML, trimmed: true });
    }
    return out;
  }, [ed, mode]); // eslint-disable-line
  const go = (sc) => onGo(sc.head || sc.first);
  const today = (() => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; })();
  const ago = (n) => { const d = new Date(); d.setDate(d.getDate() - n); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
  const cnt = {}; secs.forEach((sc) => [...sc.tags, ...sc.people].forEach((t) => { cnt[t] = (cnt[t] || 0) + 1; }));
  const keys = Object.keys(cnt).sort((a, b) => cnt[b] - cnt[a]);
  const inDate = (sc) => { if (fRange === "all") return true; const w = sc.when; if (!w) return false; if (fRange === "today") return w === today; if (fRange === "7") return w >= ago(6); if (fRange === "30") return w >= ago(29); if (fRange === "custom") return (!fFrom || w >= fFrom) && (!fTo || w <= fTo); return true; };
  const has = (sc, t) => sc.tags.includes(t) || sc.people.includes(t);
  const vis = secs.filter((sc) => inDate(sc) && !fEx.some((t) => has(sc, t)) && (!fSel.length || (fAll ? fSel.every((t) => has(sc, t)) : fSel.some((t) => has(sc, t)))));
  const ordered = asc ? vis : vis.slice().reverse();
  const nFilter = fSel.length + fEx.length + (fRange !== "all" ? 1 : 0);
  const togglePick = (i) => { const n = new Set(pick); n.has(i) ? n.delete(i) : n.add(i); setPick(n); };
  const picked = ordered.filter((sc) => pick.has(sc.i));
  const expText = () => { const L = picked.map((sc) => { const box = document.createElement("div"); box.innerHTML = sc.html; const body = cleanExportText(box, hlMeta || {}, false, { chips: true }).trim(); const head = [sc.no && "№" + sc.no, sc.name, sc.time ? sc.time.slice(0, 16) : sc.day].filter(Boolean).join(" · "); return `## ${head || "구획"}\n${body}\n`; }); const t = L.join("\n").trim() + "\n"; return fmt === "txt" ? mdToPlain(t) : t; };
  const doCopy = () => { const t = expText(); let ok = false; try { const ta = document.createElement("textarea"); ta.value = t; document.body.appendChild(ta); ta.select(); ok = document.execCommand("copy"); ta.remove(); } catch {} if (!ok) navigator.clipboard?.writeText(t); setCopied(true); setTimeout(() => setCopied(false), 1400); };
  const onViewClick = (e) => { const scr = e.target.closest?.(".sv-body .scrap"); if (!scr) return; const top = e.clientY - scr.getBoundingClientRect().top; const folded = scr.getAttribute("data-folded") === "1"; if (top < 24 || (foldWrap && folded && !e.target.closest?.("[data-anchor]"))) { e.preventDefault(); if (folded) scr.removeAttribute("data-folded"); else scr.setAttribute("data-folded", "1"); } };
  const toggle = (i) => { const n = new Set(open); n.has(i) ? n.delete(i) : n.add(i); setOpen(n); };
  const commit = (sc, el) => {
    if (!el || el.innerHTML === sc.html) return;
    if (!sc.editable) { el.innerHTML = sc.html; return; }
    const r = sc.range();
    // 안전장치: 카드를 연 뒤 본문 쪽이 바뀌었으면 덮어쓰지 않음
    { const h = document.createElement("div"); h.appendChild(r.cloneContents()); const norm = (x) => x.replace(/(<br>)+$/g, "").replace(/\s+/g, " ").trim(); if (sc.html0 != null && norm(h.innerHTML) !== norm(sc.html0)) { el.innerHTML = h.innerHTML; sc.html = h.innerHTML; sc.html0 = h.innerHTML; el.__html = sc.html; window.dispatchEvent(new CustomEvent("mmm-flash", { detail: "다른 쪽에서 이 구획이 바뀌어서 카드 수정은 덮어쓰지 않았어요 · 다시 고쳐주세요" })); return; } }
    r.deleteContents(); const frag = document.createDocumentFragment(); [...el.childNodes].forEach((n) => frag.appendChild(n.cloneNode(true)));
    if (r.endContainer.childNodes[r.endOffset] && !(frag.lastChild && frag.lastChild.nodeType === 1 && frag.lastChild.tagName === "BR")) frag.appendChild(document.createElement("br"));
    r.insertNode(frag); sc.html = el.innerHTML; el.__html = sc.html;
    { const h2 = document.createElement("div"); h2.appendChild(sc.range().cloneContents()); sc.html0 = h2.innerHTML; }
    onEdited?.();
  };
  // 칸 자체에 커서가 걸리면(글자 사이가 아니라) 폰에서 입력이 안 먹음 → 가까운 글자 끝으로
  const fixCaret = (el) => { setTimeout(() => { const sl = window.getSelection(); if (!sl?.rangeCount || !el?.isConnected || !sl.isCollapsed) return; const n = sl.anchorNode; if (n !== el) return; const o = sl.anchorOffset; let t = null; for (let i = Math.min(o, el.childNodes.length) - 1; i >= 0; i--) { const c = el.childNodes[i]; if (c.nodeType === 3) { t = c; break; } if (c.nodeType === 1 && c.tagName === "BR") break; } const r = document.createRange(); if (t) { r.setStart(t, t.nodeValue.length); } else { const tn = document.createTextNode("\u200b"); const ref = el.childNodes[o] || null; el.insertBefore(tn, ref); r.setStart(tn, 1); } r.collapse(true); sl.removeAllRanges(); sl.addRange(r); }, 0); };
  const bodyProps = (sc, full) => ({ className: "sv-body" + (full ? " full" : "") + (sc.editable && !viewOnly ? " sv-edit" : ""), contentEditable: !!sc.editable && !viewOnly, inputMode: viewOnly ? "none" : undefined, suppressContentEditableWarning: true, spellCheck: false, html: sc.html, onBlur: (e) => commit(sc, e.currentTarget), onPointerUp: (e) => fixCaret(e.currentTarget), onFocus: (e) => setTimeout(() => fixCaret(e.target), 0), onKeyDown: (e) => { if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); document.execCommand("insertLineBreak"); } }, title: sc.editable ? "여기서 바로 고쳐도 돼요 (밖을 누르면 반영)" : "접힌 구획 안이라 흐름 보기에서 고쳐요" });
  let lastDay = null;
  return (
    <div className={"secview svm-" + mode}>
      <div className="sv-bar"><b>{mode === "cards" ? "카드 보기" : "목록 보기"}</b><span className="sv-k">구획 {vis.length}{vis.length !== secs.length ? ` / ${secs.length}` : ""}개{viewOnly ? " · 👁 보기 전용" : " · 바로 고쳐도 돼요"}</span><span style={{ flex: 1 }} />
        <button className="gbtn" onClick={() => setAsc(!asc)} title="날짜 순서">{asc ? "↑ 오래된 먼저" : "↓ 최신 먼저"}</button>
        <button className={"gbtn" + (nFilter ? " primary" : "")} onClick={() => setFOpen(!fOpen)} aria-expanded={fOpen}>필터{nFilter ? ` ${nFilter}` : ""} {fOpen ? "▴" : "▾"}</button>
        <button className="gbtn" onClick={() => onMode(mode === "cards" ? "list" : "cards")}>{mode === "cards" ? "☰ 목록" : "▦ 카드"}</button><button className="gbtn primary" onClick={() => { document.activeElement?.blur?.(); onMode("flow"); }}>✕ 흐름으로</button>
        {fOpen && <div className="sv-filter">
          <div className="sv-frow"><span className="digest-fl">날짜</span>{[["all", "전체"], ["today", "오늘"], ["7", "7일"], ["30", "30일"], ["custom", "직접"]].map(([k, l]) => <button key={k} className={"chipbtn" + (fRange === k ? " on" : "")} onClick={() => setFRange(k)}>{l}</button>)}{fRange === "custom" && <><input type="date" className="pein sv-date" value={fFrom} onChange={(e) => setFFrom(e.target.value)} aria-label="시작 날짜" /><span>~</span><input type="date" className="pein sv-date" value={fTo} onChange={(e) => setFTo(e.target.value)} aria-label="끝 날짜" /></>}</div>
          <div className="sv-frow"><button className="chipbtn sv-tagtog" aria-expanded={fTagOpen} onClick={() => setFTagOpen(!fTagOpen)} title="태그·사람 고르는 칸 접기/펴기">{fTagOpen ? "▾" : "▸"} 태그·사람{!fTagOpen ? ` ${keys.length}` : ""}</button>{fTagOpen && <><input className="pein sv-q" value={fQ} onChange={(e) => setFQ(e.target.value)} placeholder="태그·사람 찾기" aria-label="태그·사람 찾기" /><span className="sv-mode" role="group" aria-label="고르면"><button className={"chipbtn" + (fMode === "in" ? " on" : "")} aria-pressed={fMode === "in"} onClick={() => setFMode("in")}>＋ 이것만</button><button className={"chipbtn" + (fMode === "ex" ? " on ex" : "")} aria-pressed={fMode === "ex"} onClick={() => setFMode("ex")}>－ 빼고</button></span></>}{fSel.map((t) => <button key={"s" + t} className="chipbtn on" onClick={() => setFSel(fSel.filter((x) => x !== t))} title="빼기">{t[0] === "@" ? t : "#" + t} ✕</button>)}{fEx.map((t) => <button key={"e" + t} className="chipbtn on ex" onClick={() => setFEx(fEx.filter((x) => x !== t))} title="다시 보이기">－{t[0] === "@" ? t : "#" + t} ✕</button>)}</div>
          {fTagOpen && <div className={"sv-frow sv-keys" + (fMore ? " more" : "")}>{(() => { const q = fQ.trim().toLowerCase().replace(/^[#@]/, ""); const pool = keys.filter((t) => !fSel.includes(t) && !fEx.includes(t) && (!q || t.toLowerCase().replace(/^@/, "").includes(q))); return (fMore || q ? pool : pool.slice(0, 12)); })().map((t) => <button key={t} className={"chipbtn" + (fSel.includes(t) ? " on" : "")} aria-pressed={fSel.includes(t)} onClick={() => { if (fMode === "ex") setFEx([...fEx, t]); else setFSel(fSel.includes(t) ? fSel.filter((x) => x !== t) : [...fSel, t]); }}>{fMode === "ex" ? "－" : ""}{t[0] === "@" ? t : "#" + t} <small>{cnt[t]}</small></button>)}{!fQ.trim() && keys.length > 12 && <button className="chipbtn" onClick={() => setFMore(!fMore)}>{fMore ? "접기 ▴" : `전체 ${keys.length}개 ▾`}</button>}</div>}
          <div className="sv-frow">{fSel.length > 1 && <button className="chipbtn on" onClick={() => setFAll(!fAll)}>{fAll ? "모두 붙은 것" : "하나라도 붙은 것"}</button>}{nFilter > 0 && <button className="gbtn" onClick={() => { setFSel([]); setFEx([]); setFRange("all"); }}>필터 해제</button>}<button className="gbtn primary" style={{ marginLeft: "auto" }} onClick={() => setFOpen(false)}>✓ 접기</button></div>
        </div>}
        {!fOpen && nFilter > 0 && <div className="sv-fsum">{fRange !== "all" && <button className="chipbtn on" onClick={() => setFRange("all")} title="빼기">{({ today: "오늘", "7": "7일", "30": "30일", custom: "직접" })[fRange] || fRange} ✕</button>}{fSel.map((t) => <button key={"q" + t} className="chipbtn on" onClick={() => setFSel(fSel.filter((x) => x !== t))} title="빼기">{t[0] === "@" ? t : "#" + t} ✕</button>)}{fEx.map((t) => <button key={"x" + t} className="chipbtn on ex" onClick={() => setFEx(fEx.filter((x) => x !== t))} title="다시 보이기">－{t[0] === "@" ? t : "#" + t} ✕</button>)}</div>}
        {pick.size > 0 ? <div className="sv-exp-bar"><b>{picked.length}개 고름</b><button className="gbtn primary" onClick={doCopy}>{copied ? "복사됨" : "⧉ 복사"}</button><button className="gbtn" onClick={() => saveFile(`MMM_구획_${today}.${fmt === "txt" ? "txt" : "md"}`, expText())}>⤓ .{fmt === "txt" ? "txt" : "md"}</button><span className="fmtpick">{[["md", "마크다운"], ["txt", "일반 글"]].map(([k, l]) => <button key={k} className={"chipbtn" + (fmt === k ? " on" : "")} onClick={() => setFmt(k)}>{l}</button>)}</span><button className="gbtn" onClick={() => setPick(new Set(ordered.map((x) => x.i)))}>보이는 것 전부</button><button className="gbtn" onClick={() => setPick(new Set())}>해제</button></div> : (!fOpen && nFilter === 0 && <div className="sv-exp-bar sv-hint">☐를 눌러 고르면 골라서 복사·내보내기</div>)}
      </div>
      <div className={mode === "cards" ? "sv-cards" : "sv-list"} onClick={onViewClick}>
        {ordered.length === 0 && <div style={{ color: "var(--muted)", padding: 20, fontSize: 13 }}>조건에 맞는 구획이 없어요</div>}
        {ordered.map((sc) => { const dayHead = sc.day !== lastDay ? (lastDay = sc.day, <div key={"d" + sc.i} className="sv-day">{sc.day || "날짜 전"}</div>) : null; const title = sc.name || sc.ttl || "(빈 구획)";
          return <Fragment key={sc.i}>{dayHead}{mode === "cards"
            ? <div className={"sv-card" + (sc.style === "bold" || sc.style === "double" ? " big" : "") + (pick.has(sc.i) ? " picked" : "")}><div className="sv-hw"><input type="checkbox" className="sv-ck" checked={pick.has(sc.i)} onChange={() => togglePick(sc.i)} aria-label="내보내기에 고르기" /><button className="sv-h" onClick={() => go(sc)} title="흐름 보기 그 자리로">{sc.no && <span className="sv-no">№{sc.no}</span>}<b>{sc.name || ""}</b>{sc.time && <span className="sv-m">{sc.time.slice(5, 16)}</span>}{sc.tags.slice(0, 4).map((t) => <span key={t} className="sv-m">#{t}</span>)}<span className="sv-go">↘</span></button></div><SvBody {...bodyProps(sc, open.has(sc.i))} />{!sc.editable && <div className="sv-lock">🔒 접힌 구획 안이라 ↘ 흐름 보기에서 고쳐요</div>}{sc.text.length > 220 && <button className="sv-more" onClick={() => toggle(sc.i)}>{open.has(sc.i) ? "접기 ▴" : "더 보기 ▾"}</button>}</div>
            : <div className={"sv-row" + (pick.has(sc.i) ? " picked" : "")}><div className="sv-hw"><input type="checkbox" className="sv-ck" checked={pick.has(sc.i)} onChange={() => togglePick(sc.i)} aria-label="내보내기에 고르기" /><button className="sv-rh" onClick={() => toggle(sc.i)} aria-expanded={open.has(sc.i)}><span className="sv-ar">{open.has(sc.i) ? "▾" : "▸"}</span>{sc.no && <span className="sv-no">№{sc.no}</span>}<span className="sv-tt">{title}</span>{sc.tags.slice(0, 3).map((t) => <span key={t} className="sv-m">#{t}</span>)}{sc.time && <span className="sv-m">{sc.time.slice(11, 16)}</span>}</button></div>{open.has(sc.i) && <div className="sv-exp"><SvBody {...bodyProps(sc, true)} /><button className="gbtn" onClick={() => go(sc)}>↘ 흐름 보기 그 자리로</button></div>}</div>}</Fragment>; })}
      </div>
    </div>
  );
}
function ServerSnaps({ cfg, onList, onRestore }) {
  const [list, setList] = useState(null); const [err, setErr] = useState("");
  const [, force] = useState(0);
  if (cfg?.snapOff === "no-table" && !list) return <div className="sync-note" style={{ fontSize: 12, color: "var(--muted)", marginTop: 8 }}>🗄 서버 사본(7일)은 꺼져 있어요 · Supabase에 표 하나를 더 만들면 켜져요 (설정 기록 md의 "서버 사본" 칸) <button className="gbtn" onClick={async () => { setErr(""); try { setList(await onList()); force((v) => v + 1); } catch (e) { setErr("아직 표가 없어요: " + String(e?.message || e)); } }}>표 만들었어요 · 다시 확인</button>{err && <div style={{ color: "#B4593A" }}>{err}</div>}</div>;
  return <div style={{ marginTop: 8 }}>
    <button className="gbtn" onClick={async () => { setErr(""); try { setList(await onList()); } catch (e) { setErr(String(e?.message || e)); } }} title="하루 1개씩 7일치, 암호화된 채로 서버에 보관">🗄 서버 사본 (7일)</button>
    {err && <div style={{ fontSize: 12, color: "#B4593A" }}>{err}</div>}
    {list && (list.length ? <div className="snaplist">{list.map((r) => <div key={r.day} className="snaprow"><span>{r.day}</span><span style={{ color: "var(--muted)", fontSize: 12 }}>{r.device || "?"} · {(r.updated_at || "").slice(11, 16)} 기준</span><button className="gbtn" onClick={() => { if (window.confirm(`${r.day} 서버 사본으로 이 기기 글을 되돌릴까요?\n(지금 글은 🕑 예전 상태로에 보관 · 서버는 그대로)`)) onRestore(r.day); }}>되돌리기</button></div>)}</div> : <div style={{ fontSize: 12, color: "var(--muted)" }}>아직 서버 사본이 없어요 (오늘 한 번 올리면 생겨요)</div>)}
  </div>;
}
function SyncPanel({ onListSnaps, onRestoreSnap, cfg, sync, cryptoOK, onClose, onLogin, onUnlock, onSyncNow, onPull, onPush, onDevice, onOff, onOn, onLogout }) {
  const logged = !!cfg?.sess;
  const [email, setEmail] = useState(cfg?.email || "");
  const [pw, setPw] = useState("");
  const [pass, setPass] = useState("");
  const [pass2, setPass2] = useState("");
  const [device, setDevice] = useState(cfg?.device || (/Android|iPhone|iPad/i.test(navigator.userAgent) ? "폰" : "컴"));
  const [signup, setSignup] = useState(!cfg?.email);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const go = async () => {
    setErr("");
    if (!email.includes("@") || pw.length < 8) { setErr("이메일과 8자 이상 비밀번호를 넣어 주세요"); return; }
    if (pass.length < 6) { setErr("암호화 문구는 6자 이상으로 (길수록 안전)"); return; }
    if (signup && pass !== pass2) { setErr("암호화 문구 두 칸이 달라요"); return; }
    setBusy(true); try { await onLogin({ email, password: pw, pass, device, signup }); setPw(""); } catch (e) { setErr(/already|registered/i.test(e.message) ? "이미 가입된 이메일이에요. '로그인'으로 바꿔서 해 주세요." : /invalid/i.test(e.message) ? "이메일이나 비밀번호가 틀렸어요" : e.message); } finally { setBusy(false); }
  };
  const st = { off: "꺼짐", idle: "대기", busy: "맞추는 중…", ok: "맞춤 완료", error: "문제 있음", offline: "연결 안 됨 · 로컬에 저장 중", locked: "잠김 · 암호화 문구 필요" }[sync.status] || sync.status;
  return (
    <div className="overlay" onClick={onClose}>
      <div className="peditor" style={{ maxWidth: 440, width: "min(440px,95vw)" }} onClick={(e) => e.stopPropagation()}>
        <div className="pehead"><b>☁ 동기화</b><span style={{ fontSize: 11, color: "var(--muted)" }}>원본은 이 기기 · 서버엔 암호화된 사본만</span></div>
        <div className="pebody">
          {!cryptoOK && <div className="save-err" style={{ position: "static" }}><span>이 화면에선 브라우저 암호화 기능을 못 써서 동기화를 켤 수 없어요. 글은 그대로 안전해요.</span></div>}
          {!logged && <>
            <div style={{ display: "flex", gap: 4, marginBottom: 6 }}><button className={"chipbtn" + (signup ? " on" : "")} onClick={() => setSignup(true)}>처음 (가입)</button><button className={"chipbtn" + (!signup ? " on" : "")} onClick={() => setSignup(false)}>로그인</button></div>
            <div className="pefl">이메일</div><input className="pein" type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="username" />
            <div className="pefl">비밀번호 <span style={{ color: "var(--muted)", fontWeight: 400 }}>(8자 이상 · 수파베이스 로그인용)</span></div><input className="pein" type="password" value={pw} onChange={(e) => setPw(e.target.value)} autoComplete={signup ? "new-password" : "current-password"} />
            <div className="pefl">암호화 문구 <span style={{ color: "var(--muted)", fontWeight: 400 }}>(메모를 잠그는 열쇠 · 기기마다 같은 것 · 잊으면 서버 사본은 못 열어요)</span></div><input className="pein" type="password" value={pass} onChange={(e) => setPass(e.target.value)} autoComplete="off" />
            {signup && <><div className="pefl">암호화 문구 한 번 더</div><input className="pein" type="password" value={pass2} onChange={(e) => setPass2(e.target.value)} autoComplete="off" /></>}
            <div className="pefl">이 기기 이름</div><input className="pein" value={device} onChange={(e) => setDevice(e.target.value)} />
            {err && <div className="tidy-sub" style={{ color: "#B4493C" }}>{err}</div>}
            <div className="tidy-sub" style={{ marginTop: 8 }}>두 번째 기기에서는 "로그인"으로 같은 이메일·비밀번호·암호화 문구를 넣으면 서버 사본을 받아와요. 그 기기에 이미 글이 있으면 덮어쓰기 전에 스냅샷을 남겨요.</div>
          </>}
          {logged && <>
            <div className="tidy-sub">계정 {cfg.email} · 이 기기 「{cfg.device}」</div>
            <div style={{ margin: "8px 0", fontSize: 14 }}>상태: <b>{st}</b>{sync.at ? ` · 마지막 ${sync.at.slice(5, 16)}` : ""}</div>
            {sync.msg && <div className="tidy-sub">{sync.msg}</div>}
            {sync.status === "locked" && <><div className="pefl">암호화 문구</div><input className="pein" type="password" value={pass} onChange={(e) => setPass(e.target.value)} /><button className="gbtn primary" style={{ marginTop: 6 }} onClick={() => onUnlock(pass)}>열기</button></>}
            {cfg.on && <><div className="pefl" style={{ marginTop: 10 }}>한쪽으로 맞추기 <span style={{ color: "var(--muted)", fontWeight: 400 }}>(바뀌는 쪽 글은 🕑 예전 상태로에 보관)</span></div>
            <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}><button className="gbtn" onClick={onPull} title="다른 기기에서 쓴 최신본을 받아서 이 기기 글을 바꿔요">⬇ 다른 기기 걸로 이 기기 바꾸기</button><button className="gbtn" onClick={onPush} title="이 기기 글을 서버 정본으로">⬆ 이 기기 걸로 서버 덮기</button></div>
            <ServerSnaps cfg={cfg} onList={onListSnaps} onRestore={onRestoreSnap} /></>}
            <div className="pefl" style={{ marginTop: 10 }}>이 기기 이름</div>
            <div style={{ display: "flex", gap: 6 }}><input className="pein" value={device} onChange={(e) => setDevice(e.target.value)} /><button className="gbtn" onClick={() => onDevice(device)}>저장</button></div>
            <div className="tidy-sub" style={{ marginTop: 10 }}>열 때, 앱으로 돌아올 때, 쓰다가 20초 쉬면 맞춰요. 끊겨도 이 기기에 계속 저장되고, 연결되면 다시 맞춰요. 두 기기에서 따로 고쳤으면 한쪽은 🕑 예전 상태로에 보관돼요.</div>
          </>}
        </div>
        <div className="pefoot">
          {logged && <button className="gbtn" style={{ marginRight: "auto" }} onClick={() => { if (window.confirm("이 기기에서 로그아웃할까요? (글은 그대로 남아요)")) onLogout(); }}>로그아웃</button>}
          {logged && (cfg.on ? <button className="gbtn" onClick={onOff}>동기화 끄기</button> : <button className="gbtn" onClick={onOn}>동기화 켜기</button>)}
          <button className="gbtn" onClick={onClose}>닫기</button>
          {!logged && <button className="gbtn primary" disabled={busy || !cryptoOK} onClick={go}>{busy ? "…" : signup ? "가입하고 켜기" : "로그인하고 켜기"}</button>}
          {logged && cfg.on && <button className="gbtn primary" onClick={onSyncNow}>지금 맞추기</button>}
        </div>
      </div>
    </div>
  );
}

// ── 단어장: 형광(+메모)을 카드로 ─────────────────────
function CardDeck({ ed, hlMeta, hlNames, onReview, onMark, onJump, onClose }) {
  const [dex, setDex] = useState(false); const [dexF, setDexF] = useState("all"); const [loc, setLoc] = useState({}); // 이번에 바꾼 표시
  const [missed, setMissed] = useState([]); const [pass, setPass] = useState(1);
  const stageOf = (c) => { const r = { ...c.rv, ...(loc[c.id] || {}) }; return r.used ? 3 : r.ok > 0 ? 2 : (r.ok + r.ng > 0 ? 1 : 0); };
  const STG = [["0", "○ 아직", "#999"], ["1", "◔ 봤다", "#B7791F"], ["2", "◑ 가리고 맞혔다", "#3B8B5A"], ["3", "● 실제로 썼다", "#2D49B0"]];
  const mark = (c, patch) => { setLoc((l) => ({ ...l, [c.id]: { ...(l[c.id] || {}), ...patch } })); onMark?.(c.id, patch); };
  const all = useMemo(() => {
    if (!ed?.current) return [];
    return [...ed.current.querySelectorAll("[data-hl][data-id]")].map((n) => { const id = n.getAttribute("data-id"); const m = hlMeta?.[id] || {}; const front = (n.textContent || "").replace(/\s+/g, " ").trim(); const back = (m.note || "").trim();
      // 같은 줄 문장 (빈칸용)
      let ctx = ""; { const stop = (x) => x.nodeType === 1 && (x.tagName === "BR" || /^(DIV|P|HR)$/.test(x.tagName)); let top = n; while (top.parentNode && top.parentNode !== ed.current && !/^(DIV|P)$/.test(top.parentNode.tagName)) top = top.parentNode; const parts = [top]; let x = top.previousSibling; while (x && !stop(x)) { parts.unshift(x); x = x.previousSibling; } x = top.nextSibling; while (x && !stop(x)) { parts.push(x); x = x.nextSibling; } const full = parts.map((y) => y.textContent || "").join("").replace(/\s+/g, " ").trim(); if (full.length > front.length + 3 && full.includes(front)) ctx = full.replace(front, " ＿＿＿＿ "); }
      return { id, slot: n.getAttribute("data-hl"), front, back, mean: back.split("\n")[0].trim(), ctx, tags: m.tags || [], rv: m.rv || { ok: 0, ng: 0 } }; }).filter((c, i, a) => c.front && a.findIndex((y) => y.id === c.id) === i);
    // eslint-disable-next-line
  }, []);
  const tagSet = [...new Set(all.flatMap((c) => c.tags))];
  const slots = [...new Set(all.map((c) => c.slot))];
  const [ft, setFt] = useState(tagSet.includes("일본어") ? "일본어" : "");
  const [fs, setFs] = useState("");
  const [onlyNote, setOnlyNote] = useState(true);
  const [order, setOrder] = useState("due");
  const [mode, setMode] = useState("mix");
  const [typed, setTyped] = useState("");
  const today = new Date(); const tk = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}`;
  const isDue = (c) => !c.rv.due || c.rv.due <= tk;
  const [deck, setDeck] = useState(null);
  const [i, setI] = useState(0);
  const [flip, setFlip] = useState(false);
  const [score, setScore] = useState({ ok: 0, ng: 0 });
  const can = (c, m) => m === "fwd" ? true : m === "rev" ? !!c.mean : m === "cloze" ? !!c.ctx : true;
  const isStar = (c) => !!({ ...c.rv, ...(loc[c.id] || {}) }).star;
  const pool = all.filter((c) => (!ft || c.tags.includes(ft)) && (!fs || c.slot === fs) && (!onlyNote || c.back) && (mode === "mix" || can(c, mode)) && (order !== "due" || isDue(c)) && (order !== "star" || isStar(c)));
  const start = () => {
    let d = [...pool];
    if (order === "weak" || order === "due") d.sort((a, b) => (b.rv.ng - b.rv.ok) - (a.rv.ng - a.rv.ok) || Math.random() - 0.5); else d.sort(() => Math.random() - 0.5);
    d = d.map((c) => { let m = mode; if (m === "mix") { const opts = ["fwd", c.mean && "rev", c.ctx && "cloze"].filter(Boolean); m = opts[Math.floor(Math.random() * opts.length)]; } return { ...c, m }; });
    setDeck(d); setI(0); setFlip(false); setTyped(""); setScore({ ok: 0, ng: 0 }); setMissed([]); setPass(1);
  };
  const retry = () => { const d = missed.map((c) => ({ ...c, m: c.mean ? "rev" : c.m })); setDeck(d); setI(0); setFlip(false); setTyped(""); setScore({ ok: 0, ng: 0 }); setMissed([]); setPass((p) => p + 1); };
  const ans = (ok) => { const c = deck[i]; onReview(c.id, ok); setLoc((l) => ({ ...l, [c.id]: { ...(l[c.id] || {}), ok: (({ ...c.rv, ...(l[c.id] || {}) }).ok || 0) + (ok ? 1 : 0), ng: (({ ...c.rv, ...(l[c.id] || {}) }).ng || 0) + (ok ? 0 : 1), star: !ok } })); if (!ok) setMissed((m) => [...m, c]); setScore((s) => ({ ok: s.ok + (ok ? 1 : 0), ng: s.ng + (ok ? 0 : 1) })); setFlip(false); setTyped(""); setI((k) => k + 1); };
  const norm = (t) => (t || "").toLowerCase().replace(/[\s.,!?'"“”‘’()\-—…·]/g, "");
  const HLC = { h1: "#E8D24A", h2: "#5CC5D6", h3: "#9FD14F", h4: "#E57FBE", h5: "#F0A050" };
  const c = deck && deck[i];
  return (
    <div className="overlay" onClick={onClose}>
      <div className="peditor" style={{ maxWidth: 460, width: "min(460px,95vw)" }} onClick={(e) => e.stopPropagation()}>
        <div className="pehead"><b>🃏 단어장</b><span style={{ fontSize: 11, color: "var(--muted)" }}>형광 = 앞면 · 메모 = 뒷면</span></div>
        {!deck && !dex && <div className="pebody">
          {tagSet.length > 0 && <ChipPicker label="태그" single allLabel="전체" items={tagSet.map((t) => ({ key: t, text: "#" + t }))} selected={ft ? [ft] : []} onToggle={(k) => setFt(ft === k ? "" : k)} onClear={() => setFt("")} top={8} />}
          <div className="pefl">색</div>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 4 }}><button className={"chipbtn" + (!fs ? " on" : "")} onClick={() => setFs("")}>전체</button>{slots.map((sl) => <button key={sl} className={"chipbtn" + (fs === sl ? " on" : "")} onClick={() => setFs(sl)}><span className="digest-sw" style={{ background: HLC[sl] }} />{hlNames?.[sl] || HL_NAME[sl]}</button>)}</div>
          <div className="pefl">방식</div>
          <div style={{ display: "flex", gap: 4, flexWrap: "wrap" }}>{[["mix", "섞기"], ["fwd", "표현 → 뜻"], ["rev", "뜻 → 표현"], ["cloze", "문장 속 빈칸"]].map(([k, l]) => <button key={k} className={"chipbtn" + (mode === k ? " on" : "")} onClick={() => setMode(k)}>{l}</button>)}</div>
          <div className="pefl">순서</div>
          <div style={{ display: "flex", gap: 4, flexWrap: "wrap" }}><button className={"chipbtn" + (order === "due" ? " on" : "")} onClick={() => setOrder("due")}>오늘 볼 것 ({all.filter(isDue).length})</button><button className={"chipbtn" + (order === "star" ? " on" : "")} onClick={() => setOrder("star")}>☆ 막힌 것만 ({all.filter(isStar).length})</button><button className={"chipbtn" + (order === "weak" ? " on" : "")} onClick={() => setOrder("weak")}>자주 틀린 것 먼저</button><button className={"chipbtn" + (order === "rand" ? " on" : "")} onClick={() => setOrder("rand")}>섞기</button><button className={"chipbtn" + (onlyNote ? " on" : "")} onClick={() => setOnlyNote((v) => !v)}>메모 있는 것만</button></div>
          <div className="tidy-sub" style={{ marginTop: 8 }}>{pool.length}장 · 맞힘/틀림 기록은 형광 메모에 같이 저장돼요</div>
        </div>}
        {deck && c && <div className="pebody">
          <div className="tidy-sub">{pass > 1 ? `☆ ${pass}번째 통과 · ` : ""}{i + 1} / {deck.length} · ✓{score.ok} ✗{score.ng}{c.rv.ok + c.rv.ng ? ` · 이 카드 지난 기록 ✓${c.rv.ok} ✗${c.rv.ng}` : ""}</div>
          <div className="card-mode">{c.m === "rev" ? "뜻 → 표현 떠올리기" : c.m === "cloze" ? "빈칸 채우기" : "표현 → 뜻"}</div>
          <div className={"card" + (flip ? " flip" : "")} onClick={() => setFlip((f) => !f)} style={{ borderColor: HLC[c.slot] }}>
            <div className="card-front" style={{ background: `color-mix(in srgb, ${HLC[c.slot]} 22%, var(--paper))` }}>{c.m === "rev" ? c.mean : c.m === "cloze" ? c.ctx : c.front}</div>
            {flip && <div className="card-back">{c.m === "fwd" ? (c.back || <span style={{ color: "var(--muted)" }}>(메모 없음)</span>) : <><b>{c.front}</b>{typed && <div className="card-typed" style={{ color: norm(typed) === norm(c.front) ? "#3B6D11" : "#A32D2D" }}>{norm(typed) === norm(c.front) ? "✓ 그대로 맞음" : "내 답: " + typed}</div>}{c.back && <div style={{ marginTop: 6, whiteSpace: "pre-wrap", fontSize: "0.92em" }}>{c.back}</div>}</>}{c.tags.length > 0 && <div className="card-tags">{c.tags.map((t) => "#" + t).join(" ")}</div>}</div>}
            {!flip && <div className="card-hint">눌러서 뒤집기</div>}
          </div>
          {!flip && c.m !== "fwd" && <input className="pein" style={{ marginTop: 6 }} value={typed} onChange={(e) => setTyped(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") setFlip(true); }} placeholder="떠오르면 쳐보기 (안 쳐도 돼요) · Enter로 뒤집기" />}
          <div className="card-ans">
            <button className="gbtn" onClick={() => ans(false)}>☆ 막힘</button>
            {!flip ? <button className="gbtn" onClick={() => setFlip(true)}>뒤집기</button> : <button className={"gbtn" + (stageOf(c) === 3 ? " primary" : "")} onClick={() => mark(c, { used: stageOf(c) === 3 ? "" : tk })} title="실제 대화·글에서 써봤으면 표시">{stageOf(c) === 3 ? "● 써봤음" : "○ 써봤다"}</button>}
            <button className="gbtn primary" onClick={() => ans(true)}>✓ 뚫음</button>
          </div>
        </div>}
        {deck && !c && <div className="pebody"><div style={{ textAlign: "center", padding: 20 }}>끝! ✓{score.ok} ☆{score.ng}
          {missed.length > 0 ? <div style={{ marginTop: 12 }}><div className="tidy-sub" style={{ marginBottom: 8 }}>막힌 {missed.length}장만 한 번 더 — 이번엔 입으로(속삭여도 돼요). 정착은 막혔다 뚫을 때 와요.</div><button className="gbtn primary" style={{ padding: "10px 18px" }} onClick={retry}>☆ {missed.length}장 다시</button></div> : <div className="tidy-sub" style={{ marginTop: 8 }}>막힌 것 없음</div>}
        </div></div>}
        {dex && !deck && <div className="pebody dex">
          <div className="tidy-sub">수집 대비 실행을 보는 곳. "● 실제로 썼다"는 직접 눌러요.</div>
          <div className="dex-bar">{STG.map(([k, l, col]) => { const n = all.filter((x) => String(stageOf(x)) === k).length; return <button key={k} className={"chipbtn" + (dexF === k ? " on" : "")} onClick={() => setDexF(dexF === k ? "all" : k)}><span style={{ color: dexF === k ? "inherit" : col }}>{l}</span> {n}</button>; })}</div>
          <div className="dex-meter" aria-hidden="true">{STG.map(([k, , col]) => { const n = all.filter((x) => String(stageOf(x)) === k).length; return n ? <span key={k} style={{ flex: n, background: col }} /> : null; })}</div>
          <div className="dex-list">{all.filter((x) => dexF === "all" || String(stageOf(x)) === dexF).map((x) => { const st = stageOf(x); const r = { ...x.rv, ...(loc[x.id] || {}) }; return <div key={x.id} className="dex-i"><span className="dex-s" style={{ color: STG[st][2] }}>{STG[st][1].split(" ")[0]}</span><button className="dex-t" onClick={() => onJump(x.id)} title="본문에서 보기"><b>{x.front}</b>{x.mean && <span> — {x.mean}</span>}<small>{r.star ? " ☆" : ""}{r.ok + r.ng ? ` ✓${r.ok} ☆${r.ng}` : ""}{r.used ? ` · 썼다 ${r.used.slice(5)}` : ""}</small></button><button className={"chipbtn" + (st === 3 ? " on" : "")} onClick={() => mark(x, { used: st === 3 ? "" : tk })}>{st === 3 ? "● 썼다" : "○ 썼다"}</button></div>; })}</div>
        </div>}
        <div className="pefoot">
          {deck && c && <button className="gbtn" style={{ marginRight: "auto" }} onClick={() => onJump(c.id)}>본문에서 보기</button>}
          {!deck && <button className="gbtn" style={{ marginRight: "auto" }} onClick={() => setDex(!dex)}>{dex ? "← 복습 설정" : `📖 도감 (${all.filter((x) => stageOf(x) === 3).length}/${all.length})`}</button>}
          {deck && <button className="gbtn" onClick={() => setDeck(null)}>처음으로</button>}
          <button className="gbtn" onClick={onClose}>닫기</button>
          {!deck && !dex && <button className="gbtn primary" disabled={!pool.length} onClick={start}>시작</button>}
        </div>
      </div>
    </div>
  );
}

// ── 범례 초안: 실제로 쓴 것을 세서 ─────────────────────
function LegendDraft({ ed, index, hlNames, stamps, onInsert, onClose }) {
  const text = useMemo(() => {
    const root = ed?.current; if (!root) return "";
    const cnt = (sel) => root.querySelectorAll(sel).length;
    const L = ["📖 범례 (초안 · " + nowStamp().slice(0, 10) + ")", "", "선 — 선은 항상 아래를 설명한다"];
    const lines = [["dashed", "*** 점선", "요소 하나"], ["bold", "___ 중요선", "큰 구획"], ["wave", "- - - 물결선", "작업중"], ["solid", "--- 실선", "예전 선"]];
    lines.forEach(([k, m, d]) => { const n = cnt(`hr.hr-divider[data-hrstyle="${k}"]`) + (k === "bold" ? cnt('hr.hr-divider[data-hrstyle="double"]') : 0); if (n) L.push(`  ${m} = ${d}   (${n}번)`); });
    const db = cnt(".daybreak"); if (db) L.push(`  ═ 날짜선   (${db}일)`);
    const sigN = {}; root.querySelectorAll('[data-anchor="sig"]').forEach((x) => { const k = x.getAttribute("data-sig"); sigN[k] = (sigN[k] || 0) + 1; });
    if (Object.keys(sigN).length) { L.push("", "표식"); Object.entries(SIG).forEach(([k, v]) => { if (sigN[k]) L.push(`  ${v.g} ${v.name}   (${sigN[k]}번)`); }); }
    const hlN = {}; root.querySelectorAll("[data-hl]").forEach((x) => { const k = x.getAttribute("data-hl"); hlN[k] = (hlN[k] || 0) + 1; });
    if (Object.keys(hlN).length) { L.push("", "형광"); HL.forEach((k) => { if (hlN[k]) L.push(`  ${HL_NAME[k]} = ${hlNames?.[k] && hlNames[k] !== HL_NAME[k] ? hlNames[k] : "(뜻 정하기)"}   (${hlN[k]}곳)`); }); }
    const ck = index.filter((a) => a.type === "check");
    if (ck.length) { L.push("", "체크"); L.push(`  ☐ 할 일 · ☑ 끝 · ▷ 넘김 · ⏰ 마감   (전체 ${ck.length} · 끝 ${ck.filter((c) => c.done).length} · 넘김 ${ck.filter((c) => c.moved).length})`); }
    const tagN = {}; index.filter((a) => a.type === "tag").forEach((a) => (tagN[a.label] = (tagN[a.label] || 0) + 1));
    const topT = Object.entries(tagN).sort((a, b) => b[1] - a[1]).slice(0, 12);
    if (topT.length) { L.push("", "자주 쓴 태그"); L.push("  " + topT.map(([t, n]) => `#${t}(${n})`).join(" ")); }
    const pN = {}; index.filter((a) => a.type === "person").forEach((a) => (pN[a.label] = (pN[a.label] || 0) + 1));
    const topP = Object.entries(pN).sort((a, b) => b[1] - a[1]).slice(0, 8);
    if (topP.length) { L.push("", "자주 나온 사람"); L.push("  " + topP.map(([t, n]) => `@${t}(${n})`).join(" ")); }
    const stN = {}; root.querySelectorAll(".daybreak[data-stamp]").forEach((x) => { const k = x.getAttribute("data-stamp"); stN[k] = (stN[k] || 0) + 1; });
    if (Object.keys(stN).length) { L.push("", "날짜 스탬프"); Object.entries(stN).forEach(([k, n]) => L.push(`  🔖 ${k}   (${n}일)`)); }
    const other = [["blk", '[data-anchor="block"]', "▤ 블럭"], ["dice", '[data-anchor="dice"]', "🎲 주사위"], ["kim", ".kimchil:not([data-until])", "▮ 김칠 ||글||"], ["cap", ".kimchil[data-until]", "⏳ 시간 쪽지"], ["scrap", ".scrap", "📎 접기"], ["ref", "span.res-ref", ">>N 앵커"]].map(([, sel, nm]) => [nm, cnt(sel)]).filter(([, n]) => n);
    if (other.length) { L.push("", "그 밖에"); other.forEach(([nm, n]) => L.push(`  ${nm}   (${n})`)); }
    L.push("", "(숫자는 지금 불판 기준. 뜻은 내가 고쳐 쓰기)");
    return L.join("\n");
    // eslint-disable-next-line
  }, []);
  const [t, setT] = useState(text);
  const [done, setDone] = useState("");
  const copy = () => { let ok = false; try { const ta = document.createElement("textarea"); ta.value = t; document.body.appendChild(ta); ta.select(); ok = document.execCommand("copy"); ta.remove(); } catch {} setDone(ok ? "복사됨 ✓" : "복사 실패"); setTimeout(() => setDone(""), 1500); };
  return (
    <div className="overlay" onClick={onClose}>
      <div className="peditor" style={{ maxWidth: 520, width: "min(520px,95vw)" }} onClick={(e) => e.stopPropagation()}>
        <div className="pehead"><b>📖 범례 초안</b><span style={{ fontSize: 11, color: "var(--muted)" }}>실제로 쓴 것을 셌어요 · 뜻은 고쳐 쓰기</span></div>
        <div className="pebody"><textarea className="exparea" style={{ width: "100%", minHeight: 320, border: "1px solid var(--line)", borderRadius: 8, fontSize: 13 }} value={t} onChange={(e) => setT(e.target.value)} spellCheck={false} /></div>
        <div className="pefoot">
          <button className="gbtn" onClick={onClose} style={{ marginRight: "auto" }}>닫기</button>
          <button className="gbtn" onClick={copy}>{done || "⧉ 복사"}</button>
          <button className="gbtn primary" onClick={() => onInsert(t)}>맨 위에 블럭으로 넣기</button>
        </div>
      </div>
    </div>
  );
}

function Calendar({ month, setMonth, moodsByDay: moodsByDay0, tsList: tsList0, moodMeta, blockList: blockList0, periodList: periodList0, checkList, schedList = [], onJumpNode, onToggleCk, ed, onJump, onClose }) {
  const { y, m } = month;
  const [selDay, setSelDay] = useState(null); // 선택한 날짜 키
  const [show, setShow0] = useState(() => { try { return JSON.parse(localStorage.getItem("mmm:calShow")) || { sched: true, todo: true, rec: false }; } catch { return { sched: true, todo: true, rec: false }; } });
  const setShow = (k) => setShow0((o) => { const n = { ...o, [k]: !o[k] }; try { localStorage.setItem("mmm:calShow", JSON.stringify(n)); } catch {} return n; });
  const moodsByDay = show.rec ? moodsByDay0 : {}; const tsList = show.rec ? tsList0 : []; const blockList = show.rec ? blockList0 : []; const periodList = show.rec ? periodList0 : [];
  const first = new Date(y, m, 1);
  const startDow = first.getDay();
  const daysIn = new Date(y, m + 1, 0).getDate();
  const pad = (n) => String(n).padStart(2, "0");
  const keyOf = (d) => `${y}${pad(m + 1)}${pad(d)}`;
  const tsByDay = {};
  tsList.forEach((a) => { if (a.day) (tsByDay[a.day] ||= []).push(a); });
  // 블럭: data-created의 날짜(YYYY-MM-DD HH:MM → YYYYMMDD)로 그룹
  const blocksByDay = {};
  blockList.forEach((a) => {
    const el = ed?.current?.querySelector(`[data-id="${a.id}"]`);
    const created = el?.getAttribute("data-created") || "";
    const mt = created.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (mt) { const dk = mt[1] + mt[2] + mt[3]; (blocksByDay[dk] ||= []).push(a); }
  });
  // 기간 스탬프: 시작~종료 범위의 모든 날에 표시 (최대 400일)
  const periodsByDay = {};
  (periodList || []).forEach((a) => {
    if (!a.start) return;
    const sd = new Date(a.start); const ed2 = a.end ? new Date(a.end) : sd;
    if (isNaN(sd)) return;
    let cnt = 0;
    for (let d = new Date(sd); d <= ed2 && cnt < 400; d.setDate(d.getDate() + 1), cnt++) {
      const dk = `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}`;
      (periodsByDay[dk] ||= []).push(a);
    }
  });
  // 체크박스: 생성일(data-created) 기준 그룹
  const checksByDay = {};
  (checkList || []).forEach((a) => {
    const add = (dk, extra) => { const L = (checksByDay[dk] ||= []); if (!L.some((x) => x.id === a.id)) L.push({ ...a, ...extra }); };
    const mt = (a.created || "").match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (show.rec && mt) add(mt[1] + mt[2] + mt[3]);
    if (show.todo) { if (a.due) add(a.due.replace(/-/g, ""), { _due: true }); const dn = a.done && (a.checked || "").match(/^(\d{4})-(\d{2})-(\d{2})/); if (dn) add(dn[1] + dn[2] + dn[3], { _doneDay: true }); }
  });
  // 📅 일정 (기간이면 그 사이 날 전부, 최대 120일)
  const schedByDay = {};
  if (show.sched) schedList.forEach((a) => { const sd = new Date(a.date + "T00:00"); const e0 = a.end ? new Date(a.end + "T00:00") : sd; if (isNaN(sd)) return; const total = Math.min(120, Math.round((e0 - sd) / 86400000) + 1); let c = 0; for (let d = new Date(sd); d <= e0 && c < 120; d.setDate(d.getDate() + 1), c++) { const dk = `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}`; (schedByDay[dk] ||= []).push({ ...a, _first: c === 0, _span: !!a.end && total > 1, _k: c + 1, _n: total, _last: c + 1 === total, _dow: d.getDay(), _dom: d.getDate(), _mlast: new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate() === d.getDate() }); } });
  Object.values(schedByDay).forEach((L) => L.sort((x, y) => (x.date + (x.end || "")).localeCompare(y.date + (y.end || "")) || (x.id > y.id ? 1 : -1)));
  const schLab = (a) => { if (!a._span) return a.text; const head = a._first || a._dow === 0 || a._dom === 1; let t = head ? (a._first ? "" : "◂ ") + a.text : ""; if (!a._last && a._mlast) t += (t ? " " : "") + `▸ ${a.end.slice(5).replace("-", "/")}까지`; else if (!a._last && a._dow === 6) t += (t ? " " : "") + "▸"; return t || "\u00a0"; };
  const todayK = (() => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; })();
  const soonEnd = (() => { const d = new Date(); d.setDate(d.getDate() + 14); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; })();
  const upcoming = show.sched ? schedList.filter((a) => (a.end || a.date) >= todayK && a.date <= soonEnd && !a.done).sort((x, y) => (x.date + (x.time || "99")).localeCompare(y.date + (y.time || "99"))).slice(0, 6) : [];
  const cells = [];
  for (let i = 0; i < startDow; i++) cells.push(null);
  for (let d = 1; d <= daysIn; d++) cells.push(d);
  const prev = () => { setMonth(m === 0 ? { y: y - 1, m: 11 } : { y, m: m - 1 }); setSelDay(null); };
  const next = () => { setMonth(m === 11 ? { y: y + 1, m: 0 } : { y, m: m + 1 }); setSelDay(null); };
  const today = new Date();
  const todayKey = `${today.getFullYear()}${pad(today.getMonth() + 1)}${pad(today.getDate())}`;
  // 선택한 날의 작성분 모음
  const dayItems = selDay ? [
    ...(schedByDay[selDay] || []).slice().sort((a, b) => (a.time || "99").localeCompare(b.time || "99")).map((a) => ({ ...a, _kind: "sched" })),
    ...(tsByDay[selDay] || []).map((a) => ({ ...a, _kind: "ts" })),
    ...(periodsByDay[selDay] || []).map((a) => ({ ...a, _kind: "period" })),
    ...(checksByDay[selDay] || []).map((a) => ({ ...a, _kind: "check" })),
    ...(moodsByDay[selDay] || []).map((a) => ({ ...a, _kind: "mood" })),
    ...(blocksByDay[selDay] || []).map((a) => ({ ...a, _kind: "block" })),
  ] : [];
  const fmtDay = (k) => k ? `${k.slice(0, 4)}.${k.slice(4, 6)}.${k.slice(6, 8)}` : "";
  const calDump = () => {
    const L = [`# ${fmtDay(selDay)} (${dayItems.length}건)`, ""];
    dayItems.forEach((it) => {
      if (it._kind === "sched") { L.push(`- 📅 ${it.time ? it.time + " " : ""}${it.text}${it.end ? ` (${it.date.slice(5)}~${it.end.slice(5)})` : ""}${it.done === true ? " ✓" : ""}`); return; }
      const mk = it._kind === "ts" ? "◷" : it._kind === "period" ? "⬚" : it._kind === "check" ? (it.done ? "[x]" : "[ ]") : it._kind === "mood" ? "☺" : "▤";
      const main = it._kind === "block" ? (it.title || it.label) : it._kind === "period" ? `${it.start || ""} ~ ${it.end || "진행중"}` : it._kind === "check" ? (it.note || "(체크)") : it.label;
      const sub = it._kind === "ts" || it._kind === "period" ? (it.note || it.context) : it._kind === "check" ? [it.created && "작성 " + it.created.slice(5, 16), it.done && it.checked && "완료 " + it.checked.slice(5, 16), !it.dropped && it.dnote && "✎" + it.dnote, it.dropped && "✕폐기 " + String(it.moved).slice(5, 16) + (it.why ? " ✎" + it.why : "")].filter(Boolean).join(" · ") : (it.context || it.snippet);
      const dy = it._kind === "mood" ? (moodMeta[it.id]?.diary || "") : "";
      L.push(`- ${mk} ${main || ""}${sub ? " — " + String(sub).replace(/\s+/g, " ").trim() : ""}`);
      if (dy) L.push("    " + dy.replace(/\n/g, "\n    "));
    });
    return L.join("\n") + "\n";
  };
  return (
    <div style={ST.overlay} onClick={onClose}>
      <div className="cal" onClick={(e) => e.stopPropagation()}>
        <div className="exphead">
          <span className="calnav"><button className="gbtn" onClick={prev}>‹</button><b>{y}년 {m + 1}월</b><button className="gbtn" onClick={next}>›</button></span>
          <button className="gbtn" onClick={onClose}>닫기</button>
        </div>
        {upcoming.length > 0 && <div className="calsoon"><span className="calsoon-h">다가오는 2주</span>{upcoming.map((a) => <button key={a.id} className="calsoon-i" onClick={() => onJumpNode?.(a)}><b>{a.date.slice(5).replace("-", "/")}{a.end ? "~" + a.end.slice(5).replace("-", "/") : ""}</b> {a.tabIcon || ""}{a.time ? a.time + " " : ""}{a.text}</button>)}</div>}
        <div className="calshow">{[["sched", "📅 일정"], ["todo", "☑ 할 일"], ["rec", "✎ 기록"]].map(([k, l]) => <button key={k} className={"chipbtn" + (show[k] ? " on" : "")} onClick={() => setShow(k)}>{l}</button>)}</div>
        <div className="calgrid calhead">{["일", "월", "화", "수", "목", "금", "토"].map((d) => <div key={d} className="caldow">{d}</div>)}</div>
        <div className="calgrid">
          {cells.map((d, i) => {
            if (!d) return <div key={i} className="calcell empty" />;
            const k = keyOf(d);
            const moods = moodsByDay[k] || [];
            const tss = tsByDay[k] || [];
            const blks = blocksByDay[k] || [];
            const pers = periodsByDay[k] || [];
            const cks = checksByDay[k] || [];
            const sch = schedByDay[k] || [];
            const isToday = k === todayKey;
            const stamp = ed?.current?.querySelector(`.daybreak[data-date="${k}"]`)?.getAttribute("data-stamp") || "";
            const hasAny = moods.length || tss.length || blks.length || pers.length || cks.length || sch.length;
            return (
              <div key={i} className={"calcell" + (isToday ? " today" : "") + (selDay === k ? " sel" : "") + (hasAny ? " has" : "")}
                onClick={() => setSelDay(selDay === k ? null : k)}>
                <div className="caldnum">{d}{stamp && <span className="cal-stamp" title={stamp}>🔖</span>}</div>
                <div className="caldots">
                  {moods.slice(0, 6).map((mo) => (
                    <span key={mo.id} className="caldot" title={mo.label}
                      style={{ background: mo.scale ? MOOD_SCALE[mo.scale].color : "var(--muted)" }} />
                  ))}
                </div>
                {sch.length > 0 && <div className="calsched">{sch.slice(0, 2).map((a, j) => <span key={j} title={a.text + (a.end ? ` (${a.date.slice(5)}~${a.end.slice(5)})` : "")} className={"calsch" + (a._span ? " span" + (a._first ? " s" : "") + (a._last ? " e" : "") : "") + (a.done ? " done" : "") + (a.date <= todayK && (a.end || a.date) >= todayK && a._span ? " now" : "")}>{schLab(a)}</span>)}{sch.length > 2 && <span className="calsch more">+{sch.length - 2}</span>}</div>}
                <div className="calbadges">
                  {tss.length > 0 && <span className="caltsbadge">◷{tss.length}</span>}
                  {pers.length > 0 && <span className="calperbadge">⬚{pers.length}</span>}
                  {cks.length > 0 && <span className="calckbadge">{cks.some((c) => !c.done) ? "☐" : "☑"}{cks.length}</span>}
                  {blks.length > 0 && <span className="calblkbadge">▤{blks.length}</span>}
                </div>
              </div>
            );
          })}
        </div>
        {selDay ? (
          <div className="caldetail">
            <div className="caldetail-h" style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 6 }}><span>{fmtDay(selDay)} · {dayItems.length}건</span>{dayItems.length > 0 && <span style={{ display: "flex", gap: 4 }}><button className="gbtn" style={{ fontSize: 12 }} onClick={() => { const t = calDump(); try { navigator.clipboard.writeText(t); } catch {} }}>⧉ 복사</button><button className="gbtn" style={{ fontSize: 12 }} onClick={() => saveFile(`MMM_day_${String(selDay).replace(/(\d{4})(\d{2})(\d{2})/, "$1-$2-$3")}.md`, calDump())}>⤓ 내보내기</button></span>}</div>
            {dayItems.length === 0 && <div style={{ color: "var(--muted)", fontSize: 12, padding: "8px 0" }}>이 날 작성분이 없어요.</div>}
            {dayItems.map((it) => it._kind === "sched" ? (
              <button key={it.id} className="caldetail-i" onClick={() => onJumpNode?.(it)}>
                <span className="caldetail-m" style={it.done !== null && !it.tab && !it.moved ? { cursor: "pointer" } : null} title={it.done !== null && !it.tab ? "눌러서 체크" : ""} onClick={(e) => { if (it.done === null || it.tab || it.moved || !onToggleCk) return; e.stopPropagation(); onToggleCk(it.ckId); }}>{it.done === true ? "☑" : it.done === false ? "☐" : "📅"}</span>
                <span className="caldetail-t" style={it.done ? { textDecoration: "line-through", opacity: 0.6 } : null}>{it.tabIcon && <span style={{ marginRight: 4 }}>{it.tabIcon}</span>}{it.time && <b>{it.time} </b>}{it.text}{it.tags?.length > 0 && <span className="caltags">{it.tags.map((t) => "#" + t).join(" ")}</span>}</span>
                <span className="caldetail-c">{it.end ? `${it.date.slice(5)} ~ ${it.end.slice(5)}${it._n > 1 ? ` · ${it._n}일 중 ${it._k}일째` : ""}` : ""}</span>
              </button>
            ) : (
              <button key={it.id} className="caldetail-i" onClick={() => onJump(it.id)}>
                <span className="caldetail-m" style={it._kind === "check" && it.done ? { color: "#3B8B5A" } : null}>{it._kind === "ts" ? "◷" : it._kind === "period" ? "⬚" : it._kind === "check" ? (it.done ? "☑" : "☐") : it._kind === "mood" ? (it.scale ? "●" : "☺") : "▤"}</span>
                <span className="caldetail-t" style={it._kind === "check" && it.done ? { textDecoration: "line-through", opacity: 0.6 } : null}>
                  {it._kind === "block" ? (it.title || it.label) : it._kind === "period" ? `${it.start || ""} ~ ${it.end || "진행중"}` : it._kind === "check" ? (it.note || "(체크)") : it.label}
                  {it._kind === "mood" && moodMeta[it.id]?.diary && <span style={{ color: "var(--muted)" }}> · 📖</span>}
                </span>
                <span className="caldetail-c">{it._kind === "ts" || it._kind === "period" ? (it.note || it.context) : it._kind === "check" ? [it.created && "작성 " + it.created.slice(5, 16), it.done && it.checked && "완료 " + it.checked.slice(5, 16), !it.dropped && it.dnote && "✎" + it.dnote, it.dropped && "✕폐기 " + String(it.moved).slice(5, 16) + (it.why ? " ✎" + it.why : "")].filter(Boolean).join(" · ") : (it.context || it.snippet)}</span>
              </button>
            ))}
          </div>
        ) : (
          <div className="callegend">
            {[5, 4, 3, 2, 1].map((n) => <span key={n} className="leg"><span className="caldot" style={{ background: MOOD_SCALE[n].color }} />{MOOD_SCALE[n].name}</span>)}
            <span className="leg" style={{ marginLeft: "auto", color: "var(--muted)" }}>날짜 클릭 → 그날 작성분</span>
          </div>
        )}
      </div>
    </div>
  );
}

const ST = {
  app: { position: "fixed", left: 0, right: 0, top: 0, height: "100dvh", display: "flex", flexDirection: "column", overflow: "hidden" },
  header: { position: "relative", display: "flex", justifyContent: "space-between", alignItems: "center", padding: "6px 12px", borderBottom: "1px solid var(--line)", background: "var(--bar)", flexWrap: "wrap", gap: 8 },
  brand: { display: "flex", flexDirection: "column", gap: 1 },
  bName: { fontSize: 17, fontWeight: 800, letterSpacing: "0.06em", color: "var(--ink)", fontFamily: "'Iowan Old Style',Georgia,serif" },
  bSub: { fontSize: 11.5, color: "var(--muted)", fontStyle: "italic" },
  hBtns: { display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap" },
  fmtbar: { display: "flex", alignItems: "center", gap: 3, padding: "3px 10px", borderBottom: "1px solid var(--line)", background: "var(--bar)", flexWrap: "wrap" },
  anchbar: { display: "flex", alignItems: "center", gap: 2, padding: "3px 10px", borderBottom: "1px solid var(--line)", background: "var(--bar2)", flexWrap: "wrap" },
  div: { width: 1, height: 18, background: "var(--line)", margin: "0 5px" },
  fLabel: { fontSize: 11, color: "var(--muted)", marginRight: 2 },
  main: { flex: 1, display: "flex", minHeight: 0 },
  edWrap: { position: "relative", display: "flex", flexDirection: "column", minWidth: 0, overflow: "hidden", flexGrow: 0, flexShrink: 0 },
  side: { display: "flex", flexDirection: "column", background: "var(--bar)", minHeight: 0, flexGrow: 0, flexShrink: 0 },
  tabs: { display: "flex", gap: 4, padding: "8px 10px", borderBottom: "1px solid var(--line)", flexWrap: "wrap" },
  sideScroll: { flex: 1, overflowY: "auto" },
  blk: { borderBottom: "1px solid var(--line)", padding: "8px 12px" },
  blkH: { fontSize: 11, fontWeight: 700, color: "var(--muted)", textTransform: "uppercase", letterSpacing: "0.07em", marginBottom: 6 },
  empty: { padding: "26px 16px", textAlign: "center", color: "var(--muted)", fontSize: 13, lineHeight: 1.6 },
  overlay: { position: "fixed", inset: 0, background: "rgba(20,17,14,0.4)", display: "flex", alignItems: "flex-start", justifyContent: "center", paddingTop: "6vh", paddingBottom: "12vh", zIndex: 50, backdropFilter: "blur(2px)", overflowY: "auto", WebkitOverflowScrolling: "touch", overscrollBehavior: "contain" },
};

const CSS = `
* { box-sizing: border-box; }
.memoroot { --accent:#C4785A; font-family:'Iowan Old Style','Apple SD Gothic Neo','Noto Serif KR',Georgia,serif; }
.memoroot.mode-light { --paper:#F6F3EC; --bar:#FBF9F3; --bar2:#F1ECE0; --ink:#2A2724; --muted:#8A8172; --line:#DDD6C7; --chip-bg:#EFE7D6; --field:#ffffff; }
.memoroot.mode-light.tone-ink { --paper:#FDFDFB; --bar:#F2F4F8; --bar2:#E4E8F0; --ink:#141925; --muted:#5A6172; --line:#CDD3DE; --chip-bg:#E8ECF4; --field:#ffffff; --accent:#2D49B0; }
.mode-light.tone-ink .editor{ color:#1A2030; }
.memoroot.mode-light.tone-gyul { --paper:#FFF4EE; --bar:#FFFAF7; --bar2:#FFE4D6; --ink:#2E1A12; --muted:#8E5F4B; --line:#F4CDB9; --chip-bg:#FFE1CF; --field:#ffffff; --accent:#EE5A24; }
.mode-light.tone-gyul .editor{ color:#2E1A12; }
.mode-light.tone-gyul .scrap{ background:#FFEADF; }
.mode-light.tone-ink .hm, .mode-light.tone-ink .gbtn{ color:#1A2030; }
.memoroot.mode-dark { --accent:#E39A6C; }
.tonepick{ display:flex; align-items:center; gap:4px; cursor:default; flex-wrap:wrap; }
.hm-sub, .hm-mini, .tonepick{ grid-column:1 / -1; }
.hm-mini{ justify-self:start; }
.memoroot.mode-dark { --paper:#1E1B18; --bar:#26221E; --bar2:#221E1A; --ink:#E7E0D4; --muted:#9A9182; --line:#3A342D; --chip-bg:#332D26; --field:#2A2622; }
.pal-pastel { --h1:#FFF176; --h2:#A7E8F0; --h3:#C5E886; --h4:#F3B0D4; --h5:#FFCBA4; --f1:#2A2724; --f2:#C0392B; --f3:#2E7D4F; --f4:#2662B0; --f5:#7E3F98; --f1ink:#2A2724; --f2ink:#C0392B; --f3ink:#2E7D4F; --f4ink:#2662B0; --f5ink:#7E3F98; }
.pal-pastel.mode-dark { --f1:#E7E0D4; --f2:#F0837A; --f3:#7ECCA0; --f4:#7FB4EC; --f5:#C79BDD; }
.pal-legacy { --h1:#FFFF00; --h2:#00FFFF; --h3:#00FF00; --h4:#F050C0; --h5:#FF9838; --f1:#000000; --f2:#E01B00; --f3:#00A000; --f4:#0040E0; --f5:#9000C0; --f1ink:#000000; --f2ink:#E01B00; --f3ink:#00A000; --f4ink:#0040E0; --f5ink:#9000C0; }
.pal-legacy.mode-dark { --f1:#EDE7DA; --f2:#FF6A55; --f3:#4FD07F; --f4:#5B9BFF; --f5:#C77BEA; }
.memoroot { background:var(--paper); color:var(--ink); }

.editor [data-hl="h1"]{background:var(--h1);} .editor [data-hl="h2"]{background:var(--h2);}
.editor [data-hl="h3"]{background:var(--h3);} .editor [data-hl="h4"]{background:var(--h4);} .editor [data-hl="h5"]{background:var(--h5);}
.editor [data-hl]{ border-radius:2px; padding:0 1px; box-decoration-break:clone; -webkit-box-decoration-break:clone; color:var(--f1ink); }
.editor [data-hl][data-hlnote]{ border-bottom:2px dotted rgba(0,0,0,0.45); }
.editor [data-hl][data-hlnote]::after{ content:"✎"; font-size:0.65em; vertical-align:super; margin-left:1px; opacity:0.6; }
.editor [data-fc="f1"]{color:var(--f1);} .editor [data-fc="f2"]{color:var(--f2);} .editor [data-fc="f3"]{color:var(--f3);}
.editor [data-fc="f4"]{color:var(--f4);} .editor [data-fc="f5"]{color:var(--f5);}
.editor [data-hl] [data-fc="f1"],.editor [data-hl][data-fc="f1"]{color:var(--f1ink);}
.editor [data-hl] [data-fc="f2"],.editor [data-hl][data-fc="f2"]{color:var(--f2ink);}
.editor [data-hl] [data-fc="f3"],.editor [data-hl][data-fc="f3"]{color:var(--f3ink);}
.editor [data-hl] [data-fc="f4"],.editor [data-hl][data-fc="f4"]{color:var(--f4ink);}
.editor [data-hl] [data-fc="f5"],.editor [data-hl][data-fc="f5"]{color:var(--f5ink);}

.editor { flex:1; overflow-y:auto; padding:24px 30px; font-size:16px; line-height:1.85; outline:none; color:var(--ink); caret-color:var(--accent); min-height:0; }
.editor:empty:before { content:attr(data-ph); color:var(--muted); font-style:italic; }
::selection { background:#E8C9A0; color:#2A2724; }
.mode-dark ::selection { background:#5A4B36; color:#F6F3EC; }

.chip { display:inline; font-size:0.8em; padding:1px 6px; border-radius:11px; background:var(--chip-bg); border:1px solid var(--line); white-space:nowrap; cursor:default; user-select:none; margin:0 1px; font-family:'Apple SD Gothic Neo',sans-serif; }
.chip-ts{ color:#5A6BC4; } .mode-dark .chip-ts{ color:#9AA6E8; }
.chip-ts .ts-close{ margin-left:5px; color:var(--muted); cursor:pointer; opacity:.45; font-weight:700; }
.chip-ts .ts-close:hover{ opacity:1; color:var(--accent); }
.chip-ts-close{ color:#9A6BC4; opacity:.85; font-size:0.72em; padding:0 4px; margin-left:-2px; }
.chip-mood{ background:transparent; border-color:transparent; font-size:1em; padding:0 2px; }
.chip-link{ color:#2C7A7B; cursor:pointer; } .mode-dark .chip-link{ color:#6FD0D1; }
.chip-link:hover{ background:var(--bar2); border-color:var(--accent); }
.chip-link .lk-fav{ width:13px; height:13px; vertical-align:-2px; margin-right:3px; border-radius:2px; }
.chip-link .lk-ext{ margin-left:3px; opacity:.5; font-size:.85em; }
.chip-check{ background:transparent; border-color:transparent; padding:0 3px; cursor:pointer; font-size:1em; }
.chip-check .ck-box{ font-size:1.05em; color:var(--muted); }
.chip-check.ck-done .ck-box{ color:#3B8B5A; }
.chip-check .ck-box.ck-k-buy{ color:#B7791F; }
.chip-check.ck-done .ck-box.ck-k-buy{ color:#B7791F; opacity:.75; }
.chip-check .ck-box.ck-k-o{ color:#6B7A99; }
.ck-kindrow{ display:flex; gap:6px; flex-wrap:wrap; cursor:default; }
.ck-typerow .chipbtn.ck-minor{ font-size:11.5px; opacity:.85; }
.ck-typerow .chipbtn.ck-minor.on{ opacity:1; }
.menu-i.ck-sub{ font-size:.92em; padding-left:22px; opacity:.9; }
.chip-check.ck-drop .ck-box{ color:#B0484E; }
.ck-droplog{ font-size:11.5px; color:var(--muted); }
.carry-kinds{ display:flex; gap:6px; flex-wrap:wrap; margin:4px 0; }
.ck-at.ck-at-drop{ color:#B0484E; }
.chip-check .ck-memo{ cursor:pointer; float:right; margin-left:10px; max-width:46%; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; font-size:11.5px; line-height:inherit; color:var(--muted); font-style:italic; }
.chip-check .ck-memo.drop{ color:#B0484E; }
.ck-snack{ position:fixed; left:50%; transform:translateX(-50%); bottom:calc(64px + var(--kb, 0px)); z-index:71; display:flex; gap:6px; align-items:center; background:var(--paper); border:1px solid var(--line); border-radius:999px; padding:5px 6px 5px 14px; box-shadow:0 6px 20px rgba(20,25,37,.16); font-size:13px; }
.mv-box{ position:fixed; z-index:60; pointer-events:none; border:2px solid var(--accent); border-radius:6px; background:color-mix(in srgb, var(--accent) 8%, transparent); transition:top .12s ease, height .12s ease; }
.mv-bar{ position:fixed; left:8px; right:8px; bottom:calc(8px + var(--kb, 0px)); z-index:70; background:var(--paper); border:1px solid var(--line); border-radius:12px; box-shadow:0 6px 24px rgba(20,25,37,.18); padding:8px; display:flex; flex-direction:column; gap:6px; max-width:640px; margin:0 auto; }
.mv-row{ display:flex; gap:6px; align-items:center; overflow-x:auto; scrollbar-width:none; }
.mv-row > *{ flex:0 0 auto; }
.mv-k{ font-size:11.5px; color:var(--muted); }
.mv-big{ min-width:52px; font-size:18px; }
.mv-sm .chipbtn{ font-size:12px; }
@media (prefers-reduced-motion: reduce){ .mv-box{ transition:none; } }
.ck-n{ opacity:.6; font-size:.9em; margin-left:2px; }
.chip-period{ color:#7A5CC4; cursor:pointer; } .mode-dark .chip-period{ color:#B49AE8; }
.chip-period:hover{ background:var(--bar2); border-color:var(--accent); }
.chip-sig{ background:transparent; border-color:transparent; padding:0 2px; font-weight:800; }
.chip-sig .sig-g{ font-size:1.05em; }
.linkbox{ display:flex; flex-wrap:wrap; gap:6px; align-items:center; margin-bottom:6px; }
.linkchip{ display:inline-flex; align-items:center; border:1px solid var(--line); border-radius:12px; overflow:hidden; background:var(--field); }
.linkchip-j{ border:none; background:transparent; color:var(--accent); font-size:12px; padding:2px 6px; cursor:pointer; font-family:inherit; }
.linkchip-x{ border:none; background:transparent; color:var(--muted); font-size:11px; padding:2px 6px; cursor:pointer; }
.backlinks{ font-size:12px; color:var(--muted); margin-bottom:8px; display:flex; flex-wrap:wrap; gap:4px; align-items:center; }
.bl-chip{ border:1px solid var(--line); background:var(--bar2); color:var(--accent); border-radius:10px; font-size:11.5px; padding:1px 7px; cursor:pointer; font-family:inherit; }
.anchinfo{ padding:6px 10px; border-bottom:1px solid var(--line); font-size:12px; color:var(--muted); max-width:240px; }
.anchinfo-l{ margin-bottom:2px; }
.anchinfo-recent{ margin-top:4px; }
.anchinfo-rh{ font-weight:700; font-size:10.5px; opacity:.7; margin-bottom:2px; }
.anchinfo-r{ font-size:11.5px; line-height:1.4; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; opacity:.85; }
.editor.reordering{ touch-action:none; }
.amark.re-drag{ outline:2px solid var(--accent); outline-offset:1px; opacity:.75; border-radius:3px; }
.drop-hint{ position:absolute; width:2px; background:var(--accent); z-index:7; pointer-events:none; border-radius:1px; box-shadow:0 0 3px var(--accent); }

.amark{ border-radius:2px; }
.amark-block{ display:block; position:relative; border:1px solid var(--line); border-radius:6px; padding:6px 10px; margin:4px 0; background:linear-gradient(transparent 82%, rgba(196,120,90,0.10) 0); }
.mode-dark .amark-block{ border-color:#4A443B; }
.blk-desctag{ position:absolute; top:3px; right:8px; display:inline-flex; gap:3px; flex-wrap:wrap; justify-content:flex-end; max-width:55%; user-select:none; pointer-events:none; }
.blk-desctag .dt-pill{ font-size:10.5px; font-weight:600; padding:0 5px; border-radius:8px; }
.bm-desctail{ display:inline-flex; gap:3px; margin-left:4px; vertical-align:baseline; user-select:none; }
.bm-desctail .dt-pill{ font-size:10px; font-weight:600; padding:0 5px; border-radius:8px; }
.amark-block[data-folded="1"] .blk-desctag{ top:50%; transform:translateY(-50%); }
.amark-tag{ background:var(--lblbg); color:var(--lblfg); border-radius:3px; padding:0 4px 0 2px; }
.amark-tag::before{ content:"#"; opacity:.55; font-weight:700; margin-right:1px; }
.amark-tag[data-lv="2"]::before{ content:"##"; }
.amark-tag[data-lv="3"]::before{ content:"###"; }
.amark-tag[data-lv]{ outline:1px dashed color-mix(in srgb, var(--lblfg, #888) 45%, transparent); outline-offset:-1px; }
.amark-tag.t-blind{ font-size:0 !important; padding:0 3px !important; background:transparent !important; outline:none; }
.amark-tag.t-blind::before{ content:"#·"; font-size:11px; opacity:.35; }
.amark-bookmark{ background:rgba(214,169,78,0.16); box-shadow:inset 0 -2px 0 rgba(214,169,78,0.95); border-radius:2px; padding:0 1px; }
.amark-bookmark::before{ content:"★"; font-size:0.72em; color:#C99A3A; margin-right:1px; vertical-align:baseline; }
.editor{ padding-left:34px !important; }
.bm-gutter{ position:absolute; left:0; top:0; width:26px; pointer-events:none; z-index:6; }
.bm-dot{ position:absolute; left:4px; width:18px; height:18px; margin-top:-2px; border:none; background:transparent; color:#C99A3A; font-size:14px; line-height:18px; text-align:center; cursor:pointer; pointer-events:auto; padding:0; border-radius:50%; }
.bm-dot:hover{ background:rgba(201,154,58,0.18); }
.bm-dot:active{ background:rgba(201,154,58,0.3); }
.amark-person{ background:var(--lblbg); color:var(--lblfg); border-radius:3px; padding:0 4px 0 2px; }
.mode-dark .amark-tag, .mode-dark .amark-person{ background:color-mix(in srgb, var(--lblbg) 26%, #1E1B18); color:color-mix(in srgb, var(--lblbg) 70%, #ffffff); }
.bigdoc{ color:#B4593A; cursor:help; }
.amark-person::before{ content:"@"; opacity:.55; font-weight:700; margin-right:1px; }
.amark-person[data-kind="fic"]::before{ content:"@@"; letter-spacing:-2px; padding-right:2px; }
[data-anchor].flash{ animation:fl 1.2s ease; }
@keyframes fl{ 0%,100%{background-color:transparent;} 30%{background-color:rgba(196,120,90,0.35);} }

.gbtn{ border:1px solid var(--line); background:var(--field); color:var(--ink); padding:5px 11px; border-radius:6px; font-size:13px; cursor:pointer; font-family:inherit; }
.gbtn:hover{ background:var(--accent); color:#fff; border-color:var(--accent); }
.gbtn.primary{ background:var(--accent); color:#fff; border-color:var(--accent); }
.seg{ display:flex; border:1px solid var(--line); border-radius:7px; overflow:hidden; }
.segb{ border:none; background:var(--field); color:var(--muted); padding:5px 10px; font-size:12px; cursor:pointer; font-family:inherit; }
.segb.on{ background:var(--accent); color:#fff; }
.fbtn{ min-width:28px; height:28px; border:1px solid transparent; background:transparent; color:var(--ink); border-radius:6px; font-size:14px; cursor:pointer; font-family:Georgia,serif; }
.fbtn:hover{ background:var(--bar2); }
.fbtn.clr{ font-size:11px; color:var(--muted); min-width:auto; padding:0 8px; }
.abtn{ border:1px solid transparent; background:transparent; color:var(--ink); padding:5px 9px; border-radius:6px; font-size:13px; cursor:pointer; font-family:inherit; }
.abtn:hover{ background:var(--bar2); }
.swatch{ width:22px; height:22px; border:1px solid rgba(0,0,0,0.15); border-radius:5px; cursor:pointer; padding:0; transition:transform .1s; }
.swatch[data-hl="h1"]{background:var(--h1);} .swatch[data-hl="h2"]{background:var(--h2);} .swatch[data-hl="h3"]{background:var(--h3);}
.swatch[data-hl="h4"]{background:var(--h4);} .swatch[data-hl="h5"]{background:var(--h5);}
.swatch.fcw{ background:var(--field); font-size:12px; line-height:1; font-weight:700; }
.swatch.fcw[data-fc="f1"]{color:var(--f1);} .swatch.fcw[data-fc="f2"]{color:var(--f2);} .swatch.fcw[data-fc="f3"]{color:var(--f3);}
.swatch.fcw[data-fc="f4"]{color:var(--f4);} .swatch.fcw[data-fc="f5"]{color:var(--f5);}
.swatch:hover{ transform:scale(1.12); }
.kreal{ color:#4B93B8; } .kfic{ color:#B96FB0; }

.drop{ position:relative; }
.drop .menu{ display:none; position:absolute; top:100%; left:0; margin-top:4px; background:var(--bar); border:1px solid var(--line); border-radius:8px; box-shadow:0 12px 30px rgba(0,0,0,0.18); min-width:210px; padding:6px; z-index:20; }
.drop:hover .menu, .drop.open .menu{ display:block; }
@media (hover: none){ .drop:hover .menu{ display:none; } .drop.open .menu{ display:block; } }
.menu-h{ font-size:11px; color:var(--muted); padding:4px 8px; text-transform:uppercase; letter-spacing:.05em; }
.menu-e{ font-size:12px; color:var(--muted); padding:4px 8px; }
.menu-k{ float:right; color:var(--muted); font-size:11.5px; font-family:monospace; }
.menu-i{ display:block; width:100%; text-align:left; border:none; background:transparent; padding:7px 8px; border-radius:5px; font-size:14px; cursor:pointer; font-family:inherit; color:var(--ink); }
.menu-i:hover{ background:var(--bar2); }
.menu-i.add{ color:var(--accent); }
.menu-d{ height:1px; background:var(--line); margin:5px 0; }

/* 리사이저 */
.resizer{ width:8px; flex:0 0 8px; cursor:col-resize; background:var(--line); position:relative; display:flex; align-items:center; justify-content:center; }
.resizer:hover{ background:var(--accent); }
.savestat{ font-size:11px; color:var(--muted); padding:0 4px; white-space:nowrap; }
.storegauge{ font-size:11px; color:var(--muted); padding:1px 6px; border-radius:10px; white-space:nowrap; border:1px solid var(--line); }
.storegauge.warn{ color:#8a5a00; background:#FFF3C4; border-color:#E8C55A; }
.storegauge.red{ color:#fff; background:#D84F5C; border-color:#D84F5C; font-weight:700; }
.save-err{ display:flex; flex-wrap:wrap; align-items:center; gap:6px 10px; margin:6px 10px 0; padding:8px 12px; border-radius:8px; background:#FDE2E4; color:#7a1020; border:1px solid #D84F5C; font-size:13px; }
.save-err b{ color:#B3122A; }
.save-err-btns{ display:flex; gap:6px; margin-left:auto; }
.findbar{ display:flex; align-items:center; gap:4px; padding:6px 10px; border-bottom:1px solid var(--line); background:var(--bar); }
.findin{ flex:1; border:1px solid var(--line); border-radius:6px; padding:5px 10px; font-size:13px; background:var(--field); color:var(--ink); font-family:inherit; outline:none; }
.findcount{ font-size:11px; color:var(--muted); white-space:nowrap; }
.findbtn{ border:1px solid var(--line); background:var(--field); color:var(--ink); border-radius:5px; padding:4px 8px; font-size:12px; cursor:pointer; }
.findbtn:hover{ background:var(--accent); color:#fff; }
.editor-foot{ padding:4px 30px; font-size:11px; color:var(--muted); border-top:1px solid var(--line); background:var(--bar); flex-shrink:0; }
.resizer.locked{ cursor:default; background:var(--line); }
.rbtn:disabled{ opacity:.35; cursor:default; }
.rbtn.on{ background:var(--accent); color:#fff; }
.resizer-btns{ position:absolute; display:flex; flex-direction:column; gap:3px; z-index:5; }
.rbtn{ width:18px; height:18px; border:1px solid var(--line); background:var(--bar); color:var(--ink); border-radius:4px; font-size:10px; cursor:pointer; padding:0; line-height:1; display:flex; align-items:center; justify-content:center; }
.rbtn:hover{ background:var(--accent); color:#fff; }

.ptab{ border:1px solid var(--line); background:var(--field); color:var(--muted); padding:4px 10px; border-radius:14px; font-size:12px; cursor:pointer; font-family:inherit; }
.ptab.on{ background:var(--ink); color:var(--paper); border-color:var(--ink); }
.arow{ display:flex; align-items:flex-start; gap:8px; padding:8px 12px; cursor:pointer; border-bottom:1px solid var(--line); }
.arow:hover{ background:var(--bar2); }
.amk{ flex-shrink:0; font-size:14px; width:16px; color:var(--accent); }
.abody{ flex:1; min-width:0; display:flex; flex-direction:column; }
.albl{ font-size:14px; font-weight:600; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.bdesc{ font-weight:400; color:var(--muted); font-size:12.5px; }
.asn{ font-size:12px; color:var(--muted); overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.aact{ display:flex; gap:2px; opacity:0; transition:.1s; }
.arow:hover .aact{ opacity:1; }
.aact button{ border:none; background:transparent; color:var(--muted); cursor:pointer; font-size:14px; padding:2px 5px; border-radius:4px; }
.aact button:hover{ background:var(--line); color:var(--ink); }
.blrow{ display:flex; justify-content:space-between; align-items:center; font-size:13px; padding:3px 0; }
.bltxt{ color:var(--accent); overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.bljs{ display:flex; gap:3px; flex-shrink:0; }
.blj{ border:1px solid var(--line); background:var(--field); width:20px; height:20px; border-radius:4px; font-size:11px; cursor:pointer; color:var(--ink); }
.blj:hover{ background:var(--accent); color:#fff; }

.outline{ display:flex; flex-direction:column; gap:1px; }
.outline-i{ display:flex; gap:8px; align-items:flex-start; width:100%; text-align:left; border:none; background:transparent; padding:7px 8px; border-radius:6px; cursor:pointer; font-family:inherit; color:var(--ink); }
.outline-i:hover{ background:var(--bar2); }
.outline-m{ flex-shrink:0; font-size:12px; color:var(--muted); margin-top:1px; }
.outline-bookmark .outline-m{ color:#C99A3A; }
.outline-body{ flex:1; min-width:0; display:flex; flex-direction:column; gap:1px; }
.outline-t{ font-size:13.5px; font-weight:600; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.outline-d{ font-weight:400; color:var(--muted); }
.outline-s{ font-size:11.5px; color:var(--muted); overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.taglist{ display:flex; flex-direction:column; gap:4px; }
.tagitem{ }
.tagrow{ display:flex; align-items:center; gap:4px; }
.taglist .taglabel{ flex:1; text-align:left; display:flex; align-items:center; gap:4px; }
.tgcaret{ font-size:9px; opacity:.6; }
.tagmore{ border:1px solid var(--line); background:var(--field); color:var(--muted); border-radius:5px; padding:2px 7px; font-size:13px; cursor:pointer; }
.tagmore:hover{ background:var(--accent); color:#fff; }
.taginner{ margin:3px 0 3px 8px; border-left:2px solid var(--line); padding-left:6px; display:flex; flex-direction:column; gap:2px; }
.taginner-i{ display:flex; gap:7px; align-items:flex-start; text-align:left; border:none; background:transparent; padding:5px 6px; border-radius:5px; cursor:pointer; font-family:inherit; color:var(--ink); }
.taginner-i:hover{ background:var(--bar2); }
.taginner-ctx{ font-size:12.5px; line-height:1.4; }
.taglabels{ display:flex; flex-wrap:wrap; gap:5px; }
.taglabel{ border:none; border-radius:4px; padding:3px 9px; font-size:12.5px; cursor:pointer; font-family:inherit; font-weight:600; }
.taglabel:hover{ filter:brightness(0.95); }
.tct{ opacity:.6; font-size:11px; font-weight:400; }

.pcard{ border:1px solid var(--line); border-radius:7px; padding:8px 10px; margin-bottom:6px; background:var(--field); }
.pctop{ display:flex; justify-content:space-between; align-items:center; gap:6px; }
.plabel{ border:none; border-radius:4px; padding:3px 9px; font-size:13px; cursor:pointer; font-family:inherit; font-weight:700; min-width:0; overflow:hidden; text-overflow:ellipsis; }
.plabel:hover{ filter:brightness(0.95); }
.pcbtn{ display:flex; gap:1px; flex-shrink:0; }
.pcbtn button{ border:none; background:transparent; color:var(--muted); font-size:13px; cursor:pointer; padding:2px 4px; border-radius:4px; }
.pcbtn button:hover{ color:var(--accent); background:var(--bar2); }
.pcf{ font-size:12px; color:var(--ink); opacity:.8; margin-top:3px; }
.pcf b{ color:var(--muted); font-weight:600; margin-right:4px; }

.pal{ width:min(560px,92vw); background:var(--bar); border:1px solid var(--line); border-radius:10px; box-shadow:0 18px 50px rgba(0,0,0,0.28); overflow:hidden; }
.palin{ width:100%; border:none; outline:none; padding:15px 18px; font-size:16px; background:transparent; color:var(--ink); font-family:inherit; border-bottom:1px solid var(--line); }
.pallist{ max-height:48vh; overflow-y:auto; padding:6px; }
.pali{ display:flex; align-items:center; gap:10px; width:100%; text-align:left; border:none; background:transparent; padding:9px 12px; border-radius:6px; font-size:14px; cursor:pointer; font-family:inherit; color:var(--ink); }
.pali:hover{ background:var(--bar2); }
.palk{ font-size:10px; color:var(--muted); border:1px solid var(--line); padding:1px 6px; border-radius:10px; flex-shrink:0; }

.collect{ width:min(560px,92vw); background:var(--bar); border:1px solid var(--line); border-radius:10px; box-shadow:0 18px 50px rgba(0,0,0,0.28); display:flex; flex-direction:column; max-height:70vh; }
.collist{ overflow-y:auto; padding:6px; }
.colitem{ display:block; width:100%; text-align:left; border:none; background:transparent; padding:9px 12px; border-radius:6px; cursor:pointer; font-family:inherit; color:var(--ink); border-bottom:1px solid var(--line); }
.colitem:hover{ background:var(--bar2); }
.colsn{ font-size:13.5px; }

.overlay{ position:fixed; inset:0; background:rgba(20,17,14,0.4); display:flex; align-items:flex-start; justify-content:center; padding:6vh 8px 10vh; z-index:50; overflow-y:auto; -webkit-overflow-scrolling:touch; backdrop-filter:blur(2px); }
.peditor{ width:min(600px,94vw); background:var(--paper); border:1px solid var(--line); border-radius:10px; box-shadow:0 18px 50px rgba(0,0,0,0.28); padding:16px; margin:0 auto; flex:none; }
.peditor .pehead{ display:flex; flex-wrap:wrap; gap:4px 10px; align-items:baseline; }
.pebody{ display:block; }
.pefl{ font-size:12px; font-weight:600; color:var(--muted); margin:8px 0 4px; }
.pefoot{ display:flex; flex-wrap:wrap; gap:6px; justify-content:flex-end; margin-top:14px; position:sticky; bottom:-16px; background:var(--paper); padding:8px 0 2px; }
.pedit,.bedit{ width:min(480px,92vw); background:var(--bar); border:1px solid var(--line); border-radius:10px; box-shadow:0 18px 50px rgba(0,0,0,0.28); padding:18px; }
.bedit{ width:min(600px,94vw); }
.pehead{ margin-bottom:12px; font-size:15px; }
.pein{ width:100%; padding:10px 12px; font-size:15px; border:1px solid var(--line); border-radius:6px; margin-bottom:10px; font-family:inherit; background:var(--field); color:var(--ink); }
.pelbl2{ display:block; font-size:12px; color:var(--ink); font-weight:700; margin:4px 0; }
.perow{ display:flex; align-items:center; gap:8px; margin-bottom:6px; }
.pelbl{ width:74px; font-size:13px; color:var(--muted); flex-shrink:0; }
.pefield{ flex:1; padding:7px 10px; font-size:14px; border:1px solid var(--line); border-radius:6px; font-family:inherit; background:var(--field); color:var(--ink); min-width:0; }
.pebtns{ display:flex; justify-content:flex-end; gap:8px; margin-top:14px; }
.binfo{ display:grid; grid-template-columns:1fr 1fr; gap:2px 14px; padding:8px 10px; margin-bottom:10px; background:var(--bar2); border-radius:6px; font-size:12px; color:var(--ink); }
.binfo b{ color:var(--muted); font-weight:600; margin-right:5px; }
.bcontent{ width:100%; min-height:160px; padding:10px 12px; font-size:14px; line-height:1.6; border:1px solid var(--line); border-radius:6px; font-family:inherit; background:var(--field); color:var(--ink); resize:vertical; }

.cheat{ width:min(560px,92vw); background:var(--bar); border:1px solid var(--line); border-radius:10px; box-shadow:0 18px 50px rgba(0,0,0,0.28); max-height:80vh; display:flex; flex-direction:column; }
.cheatbody{ overflow-y:auto; padding:16px; }
.cheatsec{ font-size:11px; font-weight:700; color:var(--muted); text-transform:uppercase; letter-spacing:.06em; margin:12px 0 6px; }
.cheatsec:first-child{ margin-top:0; }
.cheattab{ width:100%; border-collapse:collapse; }
.cheattab td{ padding:5px 8px; font-size:13px; border-bottom:1px solid var(--line); }
.cheattab td:first-child{ white-space:nowrap; width:1%; }
.cheatnote{ margin-top:14px; font-size:12px; color:var(--muted); line-height:1.6; }

.expbox{ width:min(680px,94vw); background:var(--bar); border:1px solid var(--line); border-radius:10px; box-shadow:0 18px 50px rgba(0,0,0,0.28); display:flex; flex-direction:column; max-height:80vh; }
.exphead{ display:flex; justify-content:space-between; align-items:center; padding:12px 16px; border-bottom:1px solid var(--line); }
.exparea{ flex:1; min-height:320px; border:none; outline:none; padding:16px; font-size:13px; line-height:1.6; font-family:'SF Mono',Menlo,monospace; background:var(--field); resize:none; color:var(--ink); }
.expnote{ padding:10px 16px; font-size:12px; color:var(--muted); border-top:1px solid var(--line); }
code{ background:var(--bar2); padding:1px 5px; border-radius:4px; font-size:12px; font-family:'SF Mono',Menlo,monospace; }

.chip-mood .mood-dot{ display:inline-block; width:8px; height:8px; border-radius:50%; margin-right:3px; vertical-align:middle; }
.mini-btn{ border:1px solid var(--line); background:var(--field); color:var(--ink); font-size:11px; padding:1px 7px; border-radius:10px; cursor:pointer; font-family:inherit; float:right; }
.mini-btn:hover{ background:var(--accent); color:#fff; }
.moodfreq{ display:flex; flex-wrap:wrap; gap:5px; }
.moodpill{ background:var(--bar2); border:1px solid var(--line); border-radius:12px; padding:2px 9px; font-size:13px; }

.medit{ width:min(440px,92vw); background:var(--bar); border:1px solid var(--line); border-radius:10px; box-shadow:0 18px 50px rgba(0,0,0,0.28); padding:18px; }
.scalerow{ display:flex; gap:6px; margin-bottom:10px; }
.scalebtn{ flex:1; display:flex; flex-direction:column; align-items:center; gap:3px; padding:7px 0; border:1px solid var(--line); border-radius:8px; background:var(--field); cursor:pointer; font-size:18px; }
.scalebtn.on{ border-color:var(--sc); box-shadow:inset 0 0 0 2px var(--sc); }
.scaledot{ width:12px; height:12px; border-radius:50%; }
.emojirow{ display:flex; flex-wrap:wrap; gap:5px; margin-bottom:10px; align-items:center; }
.emojibtn{ width:32px; height:32px; border:1px solid var(--line); border-radius:7px; background:var(--field); cursor:pointer; font-size:17px; }
.emojibtn.on{ border-color:var(--accent); box-shadow:inset 0 0 0 2px var(--accent); }

.cal{ width:min(560px,94vw); background:var(--bar); border:1px solid var(--line); border-radius:10px; box-shadow:0 18px 50px rgba(0,0,0,0.28); display:flex; flex-direction:column; max-height:86vh; }
.calnav{ display:flex; align-items:center; gap:10px; }
.calgrid{ display:grid; grid-template-columns:repeat(7,1fr); gap:3px; padding:0 12px; }
.calhead{ padding-top:8px; }
.caldow{ text-align:center; font-size:11px; color:var(--muted); font-weight:700; padding:2px 0; }
.calcell{ min-height:56px; border:1px solid var(--line); border-radius:6px; padding:3px 4px; position:relative; background:var(--field); cursor:pointer; }
.calcell.has:hover{ background:var(--bar2); }
.calcell.empty{ border:none; background:transparent; cursor:default; }
.calcell.today{ border-color:var(--accent); box-shadow:inset 0 0 0 1px var(--accent); }
.calcell.sel{ background:var(--accent); }
.calcell.sel .caldnum, .calcell.sel .caltsbadge, .calcell.sel .calblkbadge{ color:#fff; }
.caldnum{ font-size:11px; color:var(--muted); }
.caldots{ display:flex; flex-wrap:wrap; gap:2px; margin-top:2px; }
.caldot{ width:9px; height:9px; border-radius:50%; border:none; padding:0; }
.calbadges{ position:absolute; bottom:2px; right:3px; display:flex; gap:3px; }
.caltsbadge{ font-size:9px; color:#5A6BC4; }
.calblkbadge{ font-size:9px; color:var(--accent); }
.calperbadge{ font-size:9px; color:#7A5CC4; }
.calckbadge{ font-size:9px; color:#3B8B5A; }
.callegend{ display:flex; flex-wrap:wrap; gap:10px; padding:12px; border-top:1px solid var(--line); margin-top:8px; align-items:center; }
.leg{ display:flex; align-items:center; gap:4px; font-size:11px; color:var(--muted); }
.caldetail{ border-top:1px solid var(--line); margin-top:8px; padding:10px 12px; max-height:200px; overflow-y:auto; }
.caldetail-h{ font-size:12px; font-weight:700; color:var(--ink); margin-bottom:6px; }
.caldetail-i{ display:flex; gap:8px; align-items:baseline; width:100%; text-align:left; border:none; background:transparent; padding:6px 6px; border-radius:5px; cursor:pointer; font-family:inherit; color:var(--ink); border-bottom:1px solid var(--line); }
.caldetail-i:hover{ background:var(--bar2); }
.caldetail-m{ flex-shrink:0; width:14px; }
.caldetail-t{ flex-shrink:0; font-size:13px; max-width:140px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.caldetail-c{ flex:1; font-size:11.5px; color:var(--muted); overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }

.colitem{ display:flex; gap:10px; align-items:flex-start; width:100%; text-align:left; border:none; background:transparent; padding:9px 12px; border-radius:6px; cursor:pointer; font-family:inherit; color:var(--ink); border-bottom:1px solid var(--line); }
.colitem:hover{ background:var(--bar2); }
.colnum{ font-size:11px; color:var(--muted); border:1px solid var(--line); border-radius:10px; padding:1px 7px; flex-shrink:0; margin-top:1px; }
.colbody{ flex:1; min-width:0; display:flex; flex-direction:column; gap:2px; }
.colctx{ font-size:13.5px; line-height:1.4; }
.colblk{ font-size:11px; color:var(--accent); }
.rl-pill{ border-radius:4px; padding:1px 7px; font-size:12.5px; font-weight:600; }
.bnote{ font-size:12px; color:var(--muted); background:var(--bar2); border-radius:6px; padding:8px 10px; margin:6px 0 4px; line-height:1.5; }
.bnote b{ color:var(--ink); }
.mini-link{ border:none; background:transparent; color:var(--accent); font-size:12px; cursor:pointer; padding:4px 0; font-family:inherit; }
.mini-link:hover{ text-decoration:underline; }
.scalebtn.none{ font-size:14px; color:var(--muted); }
.vtabs{ display:flex; flex-wrap:wrap; gap:4px; margin-bottom:6px; }
.vtab{ border:1px solid var(--line); background:var(--field); color:var(--muted); border-radius:6px; padding:4px 11px; font-size:12.5px; cursor:pointer; font-family:inherit; }
.vtab.on{ background:var(--ink); color:var(--paper); border-color:var(--ink); }
.vtab.add{ color:var(--accent); }
.vedit{ margin-bottom:10px; }
.vedit-head{ display:flex; justify-content:space-between; align-items:center; font-size:12px; color:var(--muted); margin-bottom:4px; }
.vswitch{ position:fixed; z-index:70; background:var(--bar); border:1px solid var(--line); border-radius:8px; box-shadow:0 10px 30px rgba(0,0,0,0.25); padding:5px; min-width:200px; max-width:280px; }
.vswitch-h{ font-size:11px; color:var(--muted); padding:4px 8px; }
.vswitch-i{ display:flex; gap:8px; align-items:center; width:100%; text-align:left; border:none; background:transparent; padding:7px 8px; border-radius:5px; cursor:pointer; font-family:inherit; color:var(--ink); }
.vswitch-i:hover{ background:var(--bar2); }
.vswitch-i.on{ background:var(--accent); color:#fff; }
.vswitch-n{ font-size:11px; border:1px solid var(--line); border-radius:8px; padding:1px 6px; flex-shrink:0; }
.vswitch-i.on .vswitch-n{ border-color:rgba(255,255,255,0.5); }
.vswitch-p{ font-size:12.5px; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
.rel-list{ display:flex; flex-wrap:wrap; gap:5px; margin-bottom:6px; }
.rel-pill{ display:inline-flex; align-items:center; gap:3px; background:var(--bar2); border:1px solid var(--line); border-radius:12px; padding:1px 3px 1px 6px; }
.rel-kind{ font-size:11px; color:var(--accent); }
.rel-x{ border:none; background:transparent; color:var(--muted); cursor:pointer; font-size:14px; line-height:1; padding:0 2px; }
.rel-tags{ display:flex; flex-wrap:wrap; gap:4px; margin-top:3px; }
.rel-chip{ font-size:11px; color:var(--muted); background:var(--bar2); border-radius:8px; padding:1px 6px; }
.anchmenu{ position:fixed; z-index:70; background:var(--bar); border:1px solid var(--line); border-radius:10px; box-shadow:0 10px 30px rgba(0,0,0,0.28); padding:5px; min-width:170px; max-width:220px; }
.anchmenu-h{ font-size:12px; color:var(--muted); padding:5px 8px; border-bottom:1px solid var(--line); margin-bottom:3px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.anchmenu-sub{ font-size:11px; color:var(--muted); padding:4px 8px 2px; }
.anchmenu-conv{ border-top:1px solid var(--line); border-bottom:1px solid var(--line); margin:3px 0; padding:2px 0; display:flex; flex-wrap:wrap; }
.anchmenu-conv .menu-i{ flex:0 0 auto; }
.menu-i.danger{ color:#C0392B; }
.brow-actions{ display:flex; gap:6px; flex-wrap:wrap; margin:10px 0 4px; }
.conv-wrap{ position:relative; display:inline-block; }
.conv-menu{ display:none; position:absolute; bottom:100%; left:0; margin-bottom:4px; background:var(--bar); border:1px solid var(--line); border-radius:8px; box-shadow:0 8px 24px rgba(0,0,0,0.2); z-index:5; min-width:150px; padding:4px; }
.conv-wrap:hover .conv-menu{ display:block; }
.dissolve-box{ border:1px solid var(--accent); border-radius:8px; padding:10px; margin:10px 0; background:var(--bar2); }
.dissolve-h{ font-size:12.5px; color:var(--ink); margin-bottom:8px; font-weight:600; }
.dissolve-i{ display:flex; align-items:center; gap:7px; font-size:13px; padding:5px 2px; cursor:pointer; }
.dissolve-i input{ width:16px; height:16px; }
.conv-row{ display:flex; gap:5px; flex-wrap:wrap; align-items:center; margin:8px 0 2px; }
.conv-row .gbtn{ font-size:12px; }
.vpreview{ min-height:70px; max-height:200px; overflow-y:auto; border:1px solid var(--line); border-radius:6px; padding:10px 12px; background:var(--bar2); font-size:13.5px; line-height:1.6; white-space:pre-wrap; color:var(--ink); }
.blk-badge{ display:inline-flex; gap:2px; margin-right:4px; user-select:none; vertical-align:middle; white-space:nowrap; }
.blk-vchip{ font-size:0.62em; font-weight:700; color:var(--muted); background:var(--bar2); border:1px solid var(--line); border-radius:7px; padding:1px 5px; cursor:pointer; }
.blk-vchip.on{ color:#fff; background:var(--accent); border-color:var(--accent); }
.blk-badge:hover{ background:var(--accent); color:#fff; }
.hr-divider{ border:none; height:0; margin:14px 0; border-top:2px solid var(--line); position:relative; overflow:visible; cursor:pointer; }
.hr-divider[data-hrstyle="dashed"]{ border-top:2px dotted var(--muted); }
.hr-divider[data-hrstyle="bold"], .hr-divider[data-hrstyle="double"]{ border-top:4px solid var(--ink, #333); margin:18px 0; }
.hr-divider[data-hrstyle="wave"]{ border-top:none; height:8px; margin:12px 0; background:url("data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='16' height='8'><path d='M0 4 Q4 0 8 4 T16 4' fill='none' stroke='%23E0A030' stroke-width='2'/></svg>") repeat-x center; }
.hr-divider[data-lbl]::after{ content:attr(data-lbl); position:absolute; left:50%; top:0; transform:translate(-50%,-55%); background:var(--paper); color:var(--muted); font-size:11px; padding:0 8px; white-space:nowrap; max-width:86%; overflow:hidden; text-overflow:ellipsis; }
.hr-divider[data-hrstyle="bold"][data-lbl]::after, .hr-divider[data-hrstyle="double"][data-lbl]::after{ color:var(--ink, #333); font-weight:700; font-size:12px; }
.hr-divider[data-hrstyle="wave"][data-lbl]::after{ top:4px; color:#B07A10; }
.hr-divider[data-hrstyle="bold"][data-name]::before, .hr-divider[data-hrstyle="double"][data-name]::before{ content:"▾"; position:absolute; left:0; top:0; transform:translateY(-60%); background:var(--paper); padding:0 4px 0 0; font-size:13px; color:var(--ink, #333); }
.hr-divider[data-folded="1"]::before{ content:"▸" !important; }
.sec-wrap[data-secfold="1"]{ display:none; }
.chip-dice{ background:#F1ECFF; border:1px solid #C9B8F5; border-radius:7px; padding:0 6px; cursor:pointer; font-variant-numeric:tabular-nums; }
.chip-dice.rolling{ background:#FFF3C4; }
.kimchil{ background:var(--ink, #333); color:transparent; border-radius:3px; cursor:pointer; transition:color 0.15s, background 0.15s; }
.kimchil[data-until]{ position:relative; min-width:4.5em; display:inline-block; }
.kimchil[data-until][data-open="0"]::before{ content:"⏳" attr(data-until); position:absolute; inset:0; display:flex; align-items:center; justify-content:center; color:var(--paper); font-size:10.5px; white-space:nowrap; overflow:hidden; }
.kimchil[data-open="1"]{ background:var(--bar2); color:inherit; }
.scrap{ display:block; position:relative; margin:6px 0; padding:24px 10px 6px 12px; border-left:3px solid var(--accent); background:var(--bar2); border-radius:6px; font-size:0.94em; }
.scrap::after{ content:"↵"; position:absolute; right:6px; bottom:3px; font-size:11px; color:var(--muted); opacity:.35; pointer-events:none; }
.scrap:hover::after{ opacity:.8; }
.scrap::before{ content:"📎 " attr(data-title) "  " attr(data-date); position:absolute; top:4px; left:12px; right:10px; font-size:11.5px; color:var(--muted); cursor:pointer; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
.scrap[data-folded="1"]{ height:0; padding-top:22px; padding-bottom:0; overflow:hidden; }
.scrap[data-folded="1"]::before{ content:"▸ 📎 " attr(data-title) "  " attr(data-date); }
.scrap[data-cm="1"]::before{ content:"📎 " attr(data-title) "  " attr(data-date) "  💬"; }
.scrap[data-cm="1"][data-folded="1"]::before{ content:"▸ 📎 " attr(data-title) "  " attr(data-date) "  💬"; }
.scrap-note{ display:block; margin:10px 0 2px; padding:8px 10px 8px 32px; border:1.5px dashed color-mix(in srgb, var(--accent) 65%, transparent); border-radius:6px; background:color-mix(in srgb, var(--accent) 8%, transparent); position:relative; font-size:0.93em; line-height:1.6; }
.scrap-note::before{ content:"💬"; position:absolute; left:9px; top:8px; font-size:13px; }
.scrap-ask{ position:fixed; left:50%; bottom:22px; transform:translateX(-50%); z-index:60; display:flex; gap:8px; align-items:center; background:var(--paper); border:1px solid var(--line); box-shadow:0 4px 18px rgba(0,0,0,0.15); border-radius:10px; padding:8px 12px; font-size:13px; max-width:94vw; flex-wrap:wrap; }
.paste-mark{ display:inline; }
.daybreak{ cursor:pointer; }
.daybreak[data-stamp]::after{ content:"  🔖 " attr(data-stamp); color:var(--accent); font-weight:600; }
.cal-stamp{ font-size:10px; margin-left:2px; }
.search-filters{ display:flex; flex-wrap:wrap; gap:5px; margin:8px 0; align-items:center; }
.search-filters .pefield{ max-width:140px; }
.search-arc{ font-size:12px; color:var(--muted); display:flex; align-items:center; gap:3px; }
.search-list{ max-height:52vh; overflow:auto; display:flex; flex-direction:column; gap:2px; }
.search-i{ padding:6px 8px; border-radius:6px; cursor:pointer; border-bottom:1px solid var(--line); }
.search-i:hover{ background:var(--bar2); }
.search-meta{ display:flex; gap:6px; font-size:11px; color:var(--muted); align-items:center; flex-wrap:wrap; }
.search-src{ background:var(--bar2); border-radius:5px; padding:0 5px; }
.search-src.arc{ background:#FFF3C4; color:#8a5a00; }
.search-tag{ color:var(--accent); }
.search-t{ font-size:13px; line-height:1.45; word-break:break-word; }
.search-t mark{ background:#FFF176; padding:0 1px; }
.editor-foot{ display:flex !important; justify-content:space-between; align-items:center; gap:8px; }
.foot-jumps{ display:inline-flex; gap:4px; }
.foot-btn{ font-size:12px; padding:3px 9px; border:1px solid var(--line); border-radius:12px; background:var(--paper); color:var(--ink); cursor:pointer; }
body.printing .foot-jumps{ display:none !important; }
/* 긴 팝업도 스크롤 */
.pedit,.bedit,.medit,.peditor{ flex-shrink:0; margin-bottom:24px; }
.collect{ max-height:82vh; }
.collist{ overflow-y:auto; -webkit-overflow-scrolling:touch; }
.anchmenu{ max-height:78vh; overflow-y:auto; overscroll-behavior:contain; }
.drop .menu{ max-height:min(60vh,420px); overflow-y:auto; overscroll-behavior:contain; -webkit-overflow-scrolling:touch; }
.hmenu-back{ position:fixed; inset:0; z-index:39; }
.hmenu{ position:absolute; right:8px; top:100%; margin-top:4px; z-index:40; width:min(340px,94vw); max-height:78vh; overflow-y:auto; overscroll-behavior:contain; background:var(--paper); border:1px solid var(--line); border-radius:12px; box-shadow:0 14px 40px rgba(0,0,0,.25); padding:10px; }
.hmenu-top{ display:flex; justify-content:space-between; align-items:center; gap:8px; font-size:12px; color:var(--muted); padding:0 2px 6px; border-bottom:1px solid var(--line); }
.hmenu-h{ font-size:11px; color:var(--muted); margin:10px 2px 5px; font-weight:700; }
.hmenu-g{ display:grid; grid-template-columns:1fr 1fr; gap:5px; }
.hm{ text-align:left; font-size:13px; padding:8px 9px; border:1px solid var(--line); border-radius:8px; background:var(--bar); color:var(--ink); cursor:pointer; line-height:1.25; }
.hm small{ color:var(--muted); font-size:11px; margin-left:2px; }
.hm:active{ background:var(--bar2); }
.hm.mobile-only{ display:none; }
@media (max-width: 820px){ .hm.mobile-only{ display:block; } }
.app-anchbar .abtn{ padding:3px 7px; font-size:12.5px; }
.viewonly-bar{ display:flex; align-items:center; justify-content:space-between; gap:8px; padding:4px 10px; font-size:12px; color:var(--muted); background:var(--bar2); border-bottom:1px solid var(--line); }
.editor.view-only{ caret-color:transparent; }
@media (max-width: 820px){
  .app-header .gbtn{ padding:4px 9px; font-size:13px; }
  .app-fmtbar, .app-anchbar:not(.ins-folded){ flex-wrap:nowrap !important; overflow-x:auto; overflow-y:hidden; scrollbar-width:none; -webkit-overflow-scrolling:touch; }
  .app-fmtbar::-webkit-scrollbar, .app-anchbar::-webkit-scrollbar{ display:none; }
  .app-fmtbar > *, .app-anchbar > *{ flex-shrink:0; }
  .app-anchbar .drop{ position:static; }
  .app-anchbar .drop .menu{ position:fixed; top:var(--my, 140px); left:var(--mx, 8px); margin-top:0; max-width:calc(100vw - 16px); }
  .app-fmtbar .gbtn, .app-fmtbar button{ padding:3px 7px; }
  .capturebar{ padding-top:2px !important; padding-bottom:2px !important; }
}
.app-anchbar .ins-tog{ color:var(--muted); padding:3px 6px; }
.app-anchbar.ins-folded{ padding-top:1px !important; padding-bottom:1px !important; }
@media (max-width: 820px){ .app-anchbar > span[style]{ display:none; } .app-anchbar .abtn{ padding:3px 6px; font-size:12px; } }
.carry-ask{ background:color-mix(in srgb, var(--accent) 10%, var(--bar2)); }
.backup-nag{ display:flex; flex-wrap:wrap; align-items:center; gap:6px 10px; margin:6px 10px 0; padding:6px 12px; border-radius:8px; background:var(--bar2); border:1px solid var(--line); font-size:12.5px; }
.pick-list{ max-height:46vh; overflow-y:auto; border:1px solid var(--line); border-radius:8px; padding:4px 6px; background:var(--field); }
.pick-i{ display:flex; gap:6px; align-items:flex-start; font-size:13px; padding:4px 2px; border-bottom:1px dashed var(--line); cursor:pointer; }
.pick-i.off span{ text-decoration:line-through; opacity:.45; }
.pick-i.add span{ color:var(--accent); }
.pick-h{ font-size:12px; font-weight:700; color:var(--muted); padding:6px 2px 2px; }
.pick-hits{ max-height:30vh; overflow-y:auto; margin-top:4px; }
.card-ans{ display:grid; grid-template-columns:1fr 1fr 1fr; gap:8px; margin-top:12px; }
.card-ans .gbtn{ padding:14px 4px; font-size:15px; }
.dex-bar{ display:flex; gap:4px; flex-wrap:wrap; margin:6px 0; }
.dex-meter{ display:flex; height:6px; border-radius:3px; overflow:hidden; gap:1px; margin-bottom:8px; }
.dex-list{ max-height:52vh; overflow-y:auto; }
.dex-i{ display:flex; gap:6px; align-items:center; padding:5px 0; border-bottom:1px dashed var(--line); }
.dex-s{ flex:0 0 auto; font-size:15px; }
.dex-t{ flex:1; min-width:0; text-align:left; border:0; background:none; color:var(--ink); font-size:13px; cursor:pointer; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.dex-t small{ color:var(--muted); }
.dex-i .chipbtn{ flex:0 0 auto; font-size:11.5px; }
.card{ margin-top:8px; border:2px solid var(--line); border-radius:12px; min-height:180px; cursor:pointer; overflow:hidden; background:var(--paper); display:flex; flex-direction:column; }
.card-front{ padding:22px 16px; font-size:20px; text-align:center; line-height:1.5; }
.card-back{ padding:14px 16px; font-size:15px; border-top:1px dashed var(--line); white-space:pre-wrap; line-height:1.5; }
.card-tags{ margin-top:8px; font-size:12px; color:var(--accent); }
.card-hint{ margin-top:auto; padding:8px; text-align:center; font-size:11px; color:var(--muted); }
.sync-pill.s-ok{ color:#3B8B5A; } .sync-pill.s-error, .sync-pill.s-locked{ color:#B4493C; } .sync-pill.s-offline{ color:var(--muted); }
.hl-slots{ display:flex; gap:6px; margin:2px 0 8px; flex-wrap:wrap; }
.hl-slots .swatch{ width:34px; height:28px; position:relative; }
.hl-slots .swatch.on{ outline:2px solid var(--ink); outline-offset:2px; }
.hl-slot-n{ position:absolute; left:0; right:0; bottom:-15px; font-size:9.5px; color:var(--muted); white-space:nowrap; overflow:hidden; }
.hl-tip{ position:fixed; z-index:45; font-size:12px; padding:4px 10px; border-radius:14px; border:1px solid var(--line); background:var(--paper); color:var(--ink); box-shadow:0 4px 14px rgba(0,0,0,.18); }
.res-ref{ color:var(--accent); text-decoration:underline dotted; cursor:pointer; font-weight:600; }
.res-ref[data-broken]{ color:var(--muted); text-decoration:line-through dotted; }
.res-back{ position:sticky; top:0; z-index:5; display:flex; gap:6px; justify-content:center; padding:4px; background:color-mix(in srgb, var(--paper) 85%, transparent); }
hr.hr-divider[data-age="2"]::after{ color:#C9822E !important; }
hr.hr-divider[data-age="3"]::after{ color:#B4493C !important; font-weight:700; }
.blk-desc{ color:var(--muted); font-style:italic; font-size:.95em; }
.blk-desc::before{ content:"› "; color:var(--accent); font-style:normal; }
.blk-desc:empty::after{ content:"설명 한 줄…"; opacity:.5; }
.mood-at{ font-size:.82em; color:var(--muted); margin-left:5px; font-variant-numeric:tabular-nums; }
.ck-at{ font-size:10px; color:#3B8B5A; margin-left:3px; opacity:.8; font-variant-numeric:tabular-nums; }
.ck-due{ font-size:10.5px; color:#B4493C; margin-left:2px; font-weight:700; }
.digest-irow{ display:flex; align-items:flex-start; gap:4px; }
.digest-irow .digest-i{ flex:1; min-width:0; }
.digest-tools{ display:flex; align-items:center; gap:3px; padding-top:6px; flex-shrink:0; }
.digest-dot{ width:14px; height:14px; border-radius:50%; border:1px solid rgba(0,0,0,0.15); padding:0; cursor:pointer; }
.digest-ed{ border:none; background:none; cursor:pointer; font-size:13px; color:var(--muted); padding:0 3px; }
.overlay.top{ z-index:400; }
.taghint{ display:flex; flex-wrap:wrap; gap:4px; margin:4px 0 6px; }
.taghint .chipbtn{ font-size:11.5px; padding:2px 8px; }
.calsch.span{ border-radius:0; margin-left:-6px; margin-right:-6px; padding-left:8px; }
.calsch.span.s{ margin-left:0; padding-left:3px; border-radius:3px 0 0 3px; }
.calsch.span.e{ margin-right:0; border-radius:0 3px 3px 0; }
.calsch.span.s.e{ border-radius:3px; }
.calsch.now{ box-shadow:inset 0 -2px 0 color-mix(in srgb, var(--accent) 70%, transparent); }
.ck-frozen{ opacity:0.5; }
.p-blind{ color:transparent !important; background:color-mix(in srgb, var(--muted) 18%, transparent) !important; position:relative; }
.p-blind::after{ content:"@···"; position:absolute; left:4px; top:0; color:var(--muted); }
.acpop{ position:fixed; z-index:90; background:var(--paper); border:1px solid var(--line); border-radius:8px; box-shadow:0 6px 20px rgba(0,0,0,0.18); padding:3px; display:flex; flex-direction:column; min-width:140px; max-width:240px; }
.acpop-i{ text-align:left; border:none; background:transparent; padding:5px 9px; font-size:13px; border-radius:5px; cursor:pointer; font-family:inherit; color:var(--ink); }
.acpop-i.on, .acpop-i:hover{ background:color-mix(in srgb, var(--accent) 15%, transparent); }
.capture-tab{ font-size:12px; border:1px solid var(--line); border-radius:6px; background:transparent; color:var(--ink); padding:2px 4px; }
.hm-sub{ display:flex; flex-wrap:wrap; gap:4px; padding:2px 10px 6px 28px; }
.hm-chip{ border:1px solid var(--line); background:transparent; border-radius:10px; padding:1px 7px; font-size:11.5px; cursor:pointer; color:var(--muted); font-family:inherit; text-decoration:line-through; }
.hm-chip.on{ color:var(--ink); text-decoration:none; background:color-mix(in srgb, var(--accent) 12%, transparent); }
.pinbar{ position:sticky; top:0; z-index:5; margin:0 0 6px; background:var(--bar); border-bottom:1px solid var(--line); }
.pinbar-h{ width:100%; text-align:left; border:none; background:transparent; padding:6px 14px; font-size:12.5px; color:var(--ink); cursor:pointer; font-family:inherit; display:flex; gap:8px; align-items:baseline; }
.pinbar-t{ color:var(--muted); overflow:hidden; text-overflow:ellipsis; white-space:nowrap; flex:1; }
.pinbar-l{ display:flex; gap:8px; overflow-x:auto; padding:0 12px 10px; scrollbar-width:thin; }
.pincard{ flex:0 0 min(260px, 78vw); border:1px solid var(--line); border-radius:8px; background:var(--paper); max-height:170px; overflow:hidden; }
.pincard-h{ width:100%; display:flex; gap:6px; align-items:baseline; flex-wrap:wrap; border:none; border-bottom:1px solid var(--line); background:transparent; padding:6px 10px; font-size:13px; text-align:left; cursor:pointer; font-family:inherit; color:var(--ink); }
.pincard-m{ font-size:11px; color:var(--muted); }
.pincard-go{ margin-left:auto; color:var(--muted); }
.pincard-b{ padding:6px 10px; font-size:13px; line-height:1.55; color:var(--ink); white-space:pre-wrap; overflow:hidden; }
.snaplist{ display:flex; flex-direction:column; gap:4px; margin-top:6px; }
.snaprow{ display:flex; gap:8px; align-items:center; font-size:13px; } .snaprow .gbtn{ margin-left:auto; }
.tgx-tags{ display:flex; flex-wrap:wrap; gap:4px; max-height:120px; overflow:auto; padding:2px 0 6px; }
.tgx-list{ display:flex; flex-direction:column; gap:2px; max-height:46vh; overflow:auto; border-top:1px solid var(--line); padding-top:4px; }
.tgx-i{ display:flex; gap:8px; align-items:flex-start; padding:6px 4px; border-bottom:1px solid var(--line); cursor:pointer; font-size:13px; }
.tgx-i.off{ opacity:0.45; }
.tgx-b{ display:flex; flex-direction:column; gap:2px; min-width:0; }
.tgx-t{ white-space:pre-wrap; word-break:break-word; line-height:1.5; max-height:9em; overflow:hidden; }
.editor.ed-away{ display:none !important; }
.secview{ padding:0 0 40px; flex:1; min-height:0; overflow:auto; }
.sv-bar{ position:sticky; top:0; z-index:4; display:flex; gap:8px; align-items:center; flex-wrap:wrap; padding:8px 14px; background:var(--bar); border-bottom:1px solid var(--line); font-size:13px; }
.sv-k{ color:var(--muted); font-size:12px; }
.sv-day{ font-size:12px; font-weight:600; color:var(--accent); letter-spacing:0.5px; padding:14px 16px 4px; border-bottom:2px solid color-mix(in srgb, var(--accent) 50%, transparent); grid-column:1 / -1; }
.sv-cards{ display:grid; grid-template-columns:repeat(auto-fill, minmax(260px, 1fr)); gap:10px; padding:6px 14px; }
.sv-card{ border:1px solid var(--line); border-radius:8px; background:var(--bar); overflow:hidden; display:flex; flex-direction:column; }
.sv-card.big{ border-color:color-mix(in srgb, var(--ink) 45%, transparent); }
.sv-h, .sv-rh{ display:flex; gap:6px; align-items:baseline; flex-wrap:wrap; width:100%; border:none; background:transparent; padding:7px 10px; font-size:13px; text-align:left; cursor:pointer; font-family:inherit; color:var(--ink); }
.sv-h{ border-bottom:1px solid var(--line); }
.sv-no{ font-size:11px; color:var(--muted); }
.sv-m{ font-size:11px; color:var(--muted); }
.sv-go{ margin-left:auto; color:var(--muted); }
.sv-body{ padding:8px 12px; font-size:14px; line-height:1.65; max-height:13em; overflow:hidden; white-space:normal; word-break:break-word; }
.sv-body.full, .sv-body:focus{ max-height:none; }
.sv-edit{ outline:none; cursor:text; }
.sv-edit:focus{ background:var(--paper); box-shadow:inset 0 0 0 2px color-mix(in srgb, var(--accent) 40%, transparent); }
.sv-body .scrap{ margin:4px 0; }
.sv-more{ border:none; background:none; color:var(--muted); font-size:12px; padding:2px 12px 8px; text-align:left; cursor:pointer; font-family:inherit; }
.sv-list{ padding:0 8px; }
.sv-row{ border-bottom:1px solid var(--line); }
.sv-rh{ flex-wrap:nowrap; }
.sv-ar{ color:var(--muted); width:1em; }
.sv-tt{ flex:1; min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.sv-exp{ padding:0 8px 10px 28px; }
.fmtpick{ display:inline-flex; gap:3px; margin-left:4px; }
.sns-in{ border:1px solid var(--line); border-radius:8px; padding:6px 8px !important; margin:0 4px 4px; background:var(--paper); }
.sv-filter, .sv-exp-bar{ flex-basis:100%; display:flex; flex-direction:column; gap:4px; }
.sv-exp-bar{ flex-direction:row; flex-wrap:wrap; align-items:center; gap:6px; font-size:12.5px; }
.sv-hint{ color:var(--muted); font-size:11.5px; }
.sv-filter{ min-width:0; max-width:100%; }
.sv-frow{ min-width:0; max-width:100%; display:flex; flex-wrap:nowrap; gap:4px; align-items:center; overflow-x:auto; scrollbar-width:none; }
.sv-frow::-webkit-scrollbar{ display:none; }
.sv-frow > *{ flex:0 0 auto; }
.sv-keys.more{ flex-wrap:wrap; max-height:18vh; overflow-y:auto; }
.roll-o{ display:flex; gap:6px; align-items:center; flex-wrap:wrap; padding:6px 0; border-top:1px dashed var(--line); }
.roll-o:first-child{ border-top:0; }
.roll-k{ font-size:12px; display:inline-flex; gap:3px; align-items:center; }
.roll-l{ display:flex; flex-wrap:wrap; gap:4px; padding:0 0 4px 24px; }
.roll-l span{ font-size:11.5px; background:var(--chip-bg); border-radius:6px; padding:1px 6px; }
.arc-g{ margin-top:6px; }
.panseg{ display:flex; gap:2px; align-items:center; position:relative; margin-left:auto; margin-right:6px; background:var(--bar2); border-radius:10px; padding:2px; max-width:46vw; }
.pseg{ border:0; background:transparent; border-radius:8px; padding:3px 8px; font-size:12px; color:var(--muted); white-space:nowrap; cursor:pointer; overflow:hidden; text-overflow:ellipsis; max-width:24vw; }
.pseg.on{ background:var(--paper); color:var(--ink); box-shadow:0 1px 2px rgba(0,0,0,.08); }
.pseg.on.old{ color:#7A6A3A; background:#F6EFD9; }
.pan-drop{ position:absolute; right:0; top:calc(100% + 4px); z-index:80; background:var(--paper); border:1px solid var(--line); border-radius:10px; box-shadow:0 8px 24px rgba(20,25,37,.16); padding:4px; min-width:260px; max-height:60vh; overflow-y:auto; display:flex; flex-direction:column; }
.pan-di{ text-align:left; border:0; background:transparent; padding:7px 10px; border-radius:7px; font-size:13px; cursor:pointer; display:flex; flex-direction:column; gap:1px; }
.pan-di:hover, .pan-di.on{ background:var(--bar2); }
.pan-di.old{ color:#6B5D33; }
.arc-inline{ border:2px dashed #D9C98F; border-radius:10px; padding:4px 10px 10px; background:color-mix(in srgb, #F6EFD9 45%, var(--paper)); }
.arc-ibar{ position:sticky; top:0; z-index:5; display:flex; gap:6px; align-items:center; flex-wrap:wrap; padding:6px 0; background:inherit; }
.arc-ibar .pein.arc-q{ flex:1 1 100%; min-width:120px; }
.arc-ibar .gbtn{ padding:4px 8px; }
.arc-vm{ display:inline-flex; gap:2px; flex:0 0 auto; }
.arc-vm .chipbtn, .arc-ibar .gbtn{ white-space:nowrap; flex:0 0 auto; }
.arc-inline.min .arc-ibar{ flex-wrap:nowrap; overflow-x:auto; scrollbar-width:none; }
.arc-inline.min .tidy-sub{ display:none; }
.arc-bn{ white-space:nowrap; }
.brd-tag{ font-size:10.5px; border-radius:5px; padding:0 5px; margin-right:5px; white-space:nowrap; }
.brd-tag.now{ color:var(--accent); background:color-mix(in srgb, var(--accent) 12%, transparent); }
.brd-tag.old{ color:#6B5D33; background:#F2E9C9; }
.taginner-i.brd-old{ opacity:.88; }
.rv-bar{ display:flex; gap:8px; align-items:center; padding:6px 14px; border-bottom:1px solid var(--line); }
.col-boards{ display:flex; gap:4px; flex-wrap:wrap; align-items:center; padding:6px 12px; border-bottom:1px solid var(--line); }
.chipbtn.brd-now-c.on{ background:var(--accent); border-color:var(--accent); color:#fff; }
.chipbtn.brd-old-c.on{ background:#E2D29A; border-color:#D9C98F; color:#4A3F1C; }
.colitem.brd-old{ background:color-mix(in srgb, #F6EFD9 45%, transparent); }
.digest-irow.from-arc .digest-i{ opacity:.9; border-left:3px solid #E2D29A; background:color-mix(in srgb, #F6EFD9 40%, transparent); }
.digest-irow:not(.from-arc) .digest-i .digest-c{ color:var(--accent); }
.arc-gh{ font-size:12px; font-weight:700; margin:4px 0 2px; }
.arc-find{ display:flex; gap:6px; padding:4px 14px; }
.arc-find .gbtn{ white-space:nowrap; flex:0 0 auto; }
.chipbtn.on.ex{ background:#B0484E; border-color:#B0484E; color:#fff; }
.sv-tagtog{ font-weight:600; border-style:dashed; }
.sv-mode{ display:inline-flex; gap:2px; }
.sv-fsum{ flex-basis:100%; display:flex; gap:4px; overflow-x:auto; scrollbar-width:none; }
.sv-fsum > *{ flex:0 0 auto; }
.sv-q{ width:9em; padding:2px 8px; font-size:12.5px; }
.sv-bar{ max-height:42vh; overflow-y:auto; }
.sv-lock{ font-size:11px; color:var(--muted); padding:0 12px 6px; }
.sv-date{ width:auto; padding:2px 6px; font-size:12px; }
.sv-hw{ display:flex; align-items:center; }
.sv-card > .sv-hw{ border-bottom:1px solid var(--line); } .sv-card .sv-h{ border-bottom:none; }
.sv-ck{ margin:0 0 0 10px; width:16px; height:16px; flex:0 0 auto; accent-color:var(--accent); }
.sv-card.picked, .sv-row.picked{ box-shadow:inset 3px 0 0 var(--accent); }
.digest .exphead{ flex-wrap:nowrap; gap:6px; }
.digest .exphead > span:first-child{ overflow-x:auto; flex:1; min-width:0; scrollbar-width:none; }
.digest .vtab{ white-space:nowrap; flex:0 0 auto; }
.tgx-gh{ border:none; background:none; font:inherit; font-weight:600; color:var(--ink); cursor:pointer; padding:0; text-align:left; }
.tgx-pick{ margin-bottom:6px; }
.foot-end{ font-weight:600; }
.daybreak.yearbreak{ padding-top:22px; position:relative; }
.daybreak.yearbreak::before{ content:attr(data-y); position:absolute; left:0; right:0; top:-2px; text-align:center; font-size:20px; font-weight:700; letter-spacing:6px; background:linear-gradient(90deg,#E6C200,#38B8C8,#7CB342,#D45C9E,#F08A3C); -webkit-background-clip:text; background-clip:text; color:transparent; }
.yegg{ position:fixed; inset:0; z-index:200; overflow:hidden; background:color-mix(in srgb, var(--paper) 55%, transparent); display:flex; align-items:center; justify-content:center; cursor:pointer; animation:yeggIn .4s ease-out; }
.yegg-b{ position:absolute; top:-30px; border-radius:3px; animation-name:yeggFall; animation-timing-function:cubic-bezier(.3,.1,.6,1); animation-fill-mode:forwards; opacity:.95; }
.yegg-card{ background:var(--paper); border:1px solid var(--line); border-radius:14px; padding:22px 34px; text-align:center; box-shadow:0 12px 40px rgba(0,0,0,.18); animation:yeggPop .7s cubic-bezier(.2,1.4,.4,1) .3s both; }
.yegg-y{ font-size:56px; font-weight:800; letter-spacing:4px; line-height:1.1; background:linear-gradient(90deg,#E6C200,#38B8C8,#7CB342,#D45C9E,#F08A3C); -webkit-background-clip:text; background-clip:text; color:transparent; }
.yegg-t{ font-size:16px; margin-top:6px; color:var(--ink); }
.yegg-s{ font-size:12px; margin-top:4px; color:var(--muted); font-style:italic; }
@keyframes yeggFall{ to{ transform:translateY(110vh) rotate(540deg); } }
@keyframes yeggIn{ from{ opacity:0; } }
@keyframes yeggPop{ from{ transform:scale(.6); opacity:0; } }
@media (prefers-reduced-motion: reduce){ .yegg, .yegg-card{ animation:none; } }
.intake-p{ color:#2F5A8A; }
.cpick{ display:flex; flex-direction:column; gap:4px; width:100%; }
.cpick-h, .cpick-row{ display:flex; flex-wrap:wrap; gap:4px; align-items:center; }
.cpick-row{ max-height:28vh; overflow-y:auto; }
.cpick-t{ border:none; background:none; font:600 12px inherit; color:var(--muted); cursor:pointer; padding:2px 4px; font-family:inherit; }
.cpick-q{ width:7.5em; padding:2px 8px; font-size:12.5px; }
.cpick-k{ font-size:11.5px; color:var(--muted); }
.thr-list{ display:flex; flex-direction:column; gap:2px; max-height:52vh; overflow-y:auto; border-top:1px solid var(--line); }
.thr-i{ display:flex; gap:8px; align-items:flex-start; padding:7px 4px; border-bottom:1px solid var(--line); font-size:13px; cursor:pointer; }
.thr-i.off{ opacity:0.45; }
.thr-i.focal{ background:color-mix(in srgb, var(--accent) 8%, transparent); }
.thr-n{ color:var(--muted); font-size:11px; min-width:1.4em; text-align:right; padding-top:2px; }
.thr-t{ white-space:pre-wrap; word-break:break-word; line-height:1.5; max-height:8em; overflow:hidden; }
.thr-m{ color:var(--muted); font-size:11px; }
.calsoon{ display:flex; gap:4px; flex-wrap:wrap; align-items:center; padding:2px 2px 6px; font-size:12px; }
.calsoon-h{ color:var(--muted); margin-right:2px; }
.calsoon-i{ border:1px solid var(--line); background:transparent; border-radius:10px; padding:1px 8px; font-size:11.5px; cursor:pointer; color:var(--ink); font-family:inherit; }
.caltags{ font-size:11px; color:var(--accent); margin-left:6px; }
.calshow{ display:flex; gap:5px; padding:4px 2px 8px; flex-wrap:wrap; }
.calsched{ display:flex; flex-direction:column; gap:1px; margin-top:2px; overflow:hidden; }
.calsch{ font-size:9.5px; line-height:1.3; background:color-mix(in srgb, var(--accent) 18%, transparent); color:var(--ink); border-radius:3px; padding:0 3px; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
.calsch.span{ background:color-mix(in srgb, var(--accent) 32%, transparent); }
.calsch.done{ text-decoration:line-through; opacity:0.55; }
.calsch.more{ background:none; color:var(--muted); }
.intake{ position:fixed; left:50%; bottom:calc(env(safe-area-inset-bottom, 0px) + 14px + var(--kb, 0px)); max-height:calc(100vh - var(--kb, 0px) - 30px); overflow-y:auto; transform:translateX(-50%); z-index:70; width:min(560px, 94vw); background:var(--paper); border:1px solid var(--line); border-radius:12px; box-shadow:0 10px 30px rgba(0,0,0,0.25); padding:10px 12px; display:flex; flex-direction:column; gap:6px; }
.intake-h{ font-size:13px; font-weight:600; }
.intake-k{ font-weight:400; font-size:11px; color:var(--muted); margin-left:4px; }
.intake-tags{ display:flex; flex-wrap:wrap; gap:4px; align-items:center; max-height:96px; overflow:auto; }
.intake-tags .chipbtn{ font-size:12px; padding:2px 8px; }
.intake-new{ width:110px !important; padding:3px 6px !important; font-size:12px !important; }
.intake-f{ display:flex; justify-content:flex-end; gap:6px; }
.md-table{ border-collapse:collapse; margin:6px 0; font-size:0.95em; max-width:100%; display:block; overflow-x:auto; }
.md-table th, .md-table td{ border:1px solid var(--line); padding:4px 8px; min-width:3em; vertical-align:top; text-align:left; }
.md-table th{ background:var(--bar2); font-weight:700; }
b.md-h{ display:inline-block; margin:4px 0 2px; }
b.md-h[data-h="1"]{ font-size:1.3em; }
b.md-h[data-h="2"]{ font-size:1.18em; }
b.md-h[data-h="3"]{ font-size:1.06em; }
.tf-wrap{ display:block; position:relative; height:1.55em; overflow:hidden; margin:2px 0; cursor:pointer; border-radius:6px; }
.tf-wrap::before{ content:attr(data-tfnote); position:absolute; inset:0; z-index:2; background:color-mix(in srgb, var(--muted) 10%, var(--paper)); color:var(--muted); font-size:12px; line-height:1.55em; padding:0 10px; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
.tf-wrap.open{ height:auto; overflow:visible; cursor:auto; border-left:3px dashed color-mix(in srgb, var(--muted) 40%, transparent); padding-left:6px; }
.tf-wrap.open::before{ display:none; }
.tfbtn{ border:none; background:none; cursor:pointer; font-size:12px; padding:0 3px; opacity:0.45; flex-shrink:0; }
.tfbtn.hide, .tfbtn.only{ opacity:1; }
.tfbar{ display:flex; align-items:center; gap:4px; flex-wrap:wrap; padding:4px 10px; font-size:12px; background:color-mix(in srgb, var(--accent) 10%, var(--paper)); border-bottom:1px solid var(--line); }
.tfbar .chipbtn{ font-size:11.5px; padding:1px 7px; }
.scrap{ position:relative; }
.scrap-tags{ display:inline; }
.fold-wrap .scrap[data-folded="1"]{ height:auto; padding:5px 10px 5px 12px; font-size:0; line-height:0; }
.fold-wrap .scrap[data-folded="1"] > :not(.scrap-tags){ display:none !important; }
.fold-wrap .scrap[data-folded="1"]::before{ position:static; display:inline; white-space:normal; overflow:visible; font-size:11.5px; line-height:1.6; word-break:break-all; }
.fold-wrap .scrap[data-folded="1"] > .scrap-tags{ position:static !important; display:inline !important; white-space:normal !important; max-width:none !important; overflow:visible !important; font-size:11.5px !important; line-height:1.6; margin-left:6px; }
.hm-mini{ border:none; background:none; color:var(--muted); font-size:11.5px; cursor:pointer; padding:0 10px 4px 28px; font-family:inherit; text-align:left; }
.scrap[data-folded="1"] > .scrap-tags{ position:absolute; top:2px; right:8px; max-width:45%; white-space:nowrap; overflow:hidden; font-size:0.8em; }
.tagco{ font-size:10.5px; color:var(--accent); margin-left:6px; opacity:0.85; }
.tagwhen{ font-size:10px; color:var(--muted); margin-left:6px; white-space:nowrap; opacity:0.8; }
.edwrap{ position:relative; }
.secbands{ position:absolute; pointer-events:none; overflow:hidden; z-index:1; }
.secbands .ss{ position:absolute; left:0; right:0; border-radius:4px; }
.secbands .sb{ position:absolute; left:14px; width:2px; border-radius:0; background:color-mix(in srgb, var(--muted) 28%, transparent); }
.secbands .sb-big{ width:3px; left:13px; background:color-mix(in srgb, var(--ink) 38%, transparent); }
.secbands .sb-wave{ background:none; border-left:2px dashed color-mix(in srgb, var(--accent) 55%, transparent); }
@media (max-width: 700px){ .secbands .sb{ left:8px; } .secbands .sb-big{ left:7px; } }
.card-mode{ font-size:11px; color:var(--muted); text-align:center; margin:4px 0 2px; }
.card-typed{ font-size:13px; margin-top:4px; }
.tabseg{ display:flex; gap:2px; background:var(--bar2); border-radius:9px; padding:3px; margin:0 auto 0 6px; overflow-x:auto; scrollbar-width:none; max-width:56vw; }
.tseg{ border:none; background:transparent; color:var(--muted); border-radius:7px; padding:5px 13px; font-size:13px; font-family:inherit; cursor:pointer; white-space:nowrap; }
.tseg.on{ background:var(--paper); color:var(--ink); font-weight:600; box-shadow:0 0 0 1px var(--line); }
.tseg.add{ padding:5px 9px; }
.ibtn{ width:36px; height:36px; border:none; background:transparent; color:var(--ink); border-radius:8px; display:inline-flex; align-items:center; justify-content:center; cursor:pointer; padding:0; font-size:16px; }
.ibtn:hover{ background:color-mix(in srgb, var(--ink) 7%, transparent); }
.ibdot{ position:absolute; top:7px; right:6px; width:7px; height:7px; border-radius:50%; background:var(--accent); }
.nagline{ display:flex; align-items:center; gap:8px; padding:3px 6px 3px 14px; font-size:12px; color:var(--muted); border-bottom:1px solid var(--line); }
.nagdot{ width:6px; height:6px; border-radius:50%; background:var(--accent); }
.naglink{ border:none; background:none; color:var(--accent); font-weight:600; font-size:12px; cursor:pointer; font-family:inherit; padding:4px 6px; }
.nagx{ border:none; background:none; color:var(--muted); cursor:pointer; font-size:12px; width:28px; height:28px; }
.mobile-about{ display:none; }
@media (max-width: 700px){ .wide-only{ display:none !important; } .mobile-about{ display:block; } }
.tabbar{ display:flex; gap:4px; padding:4px 10px 0; overflow-x:auto; scrollbar-width:none; border-bottom:1px solid var(--line); }
.tabbar::-webkit-scrollbar{ display:none; }
.tabb{ border:1px solid var(--line); border-bottom:none; background:transparent; color:var(--muted); font-size:12.5px; padding:4px 12px; border-radius:8px 8px 0 0; cursor:pointer; white-space:nowrap; font-family:inherit; }
.tabb.on{ background:var(--paper); color:var(--ink); font-weight:600; border-color:var(--line); position:relative; top:1px; }
.tabb.add{ border-style:dashed; border-bottom:none; padding:4px 9px; }
.md-ind{ display:inline-block; user-select:none; }
.md-ind[data-ind="1"]{ width:1.2em; } .md-ind[data-ind="2"]{ width:2.4em; } .md-ind[data-ind="3"]{ width:3.6em; } .md-ind[data-ind="4"]{ width:4.8em; } .md-ind[data-ind="5"]{ width:6em; } .md-ind[data-ind="6"]{ width:7.2em; }
.md-mk{ display:inline-block; user-select:none; color:var(--muted); }
.md-ul{ width:1.1em; text-align:center; font-weight:700; position:relative; color:transparent !important; }
.md-ul::before{ content:"•"; position:absolute; left:0; right:0; top:0; text-align:center; color:var(--ink); }
.md-ul[data-ind="1"]::before{ content:"◦"; } .md-ul[data-ind="2"]::before{ content:"▪"; font-size:0.75em; top:0.2em; } .md-ul[data-ind="3"]::before{ content:"▫"; font-size:0.8em; top:0.15em; } .md-ul[data-ind="4"]::before{ content:"‣"; }
.md-ul[data-ind="1"]{ margin-left:1.2em; } .md-ul[data-ind="2"]{ margin-left:2.4em; } .md-ul[data-ind="3"]{ margin-left:3.6em; } .md-ul[data-ind="4"]{ margin-left:4.8em; }
.md-q{ color:color-mix(in srgb, var(--accent) 60%, transparent); width:0.8em; }
code.md-code{ font-family:var(--mono, ui-monospace, monospace); font-size:0.88em; background:color-mix(in srgb, var(--muted) 14%, transparent); padding:0 4px; border-radius:4px; }
hr.hr-divider + br + .scrap, .daybreak + br + .scrap, hr.hr-divider + br + table.md-table{ margin-top:-0.9em; }
.scrap + br + hr.hr-divider, table.md-table + br + hr.hr-divider{ margin-top:-0.6em; }
.hm-row{ display:flex; align-items:center; gap:4px; padding:4px 10px; flex-wrap:wrap; }
.hm-row .gbtn{ font-size:11.5px; padding:2px 7px; }
.hm-k{ font-size:12.5px; margin-right:auto; }
.lift-row{ display:flex; align-items:center; gap:5px; flex-wrap:wrap; margin-bottom:6px; }
.lift-k{ font-size:12px; font-weight:600; margin-right:auto; }
.move-stub,.move-from{ display:inline-block; font-size:11.5px; border-radius:6px; padding:0 6px; margin:2px 0; cursor:pointer; }
.move-stub{ color:var(--muted); border:1px dashed var(--line); }
.move-from{ color:var(--accent); border:1px solid color-mix(in srgb, var(--accent) 40%, transparent); }
.amend{ display:inline-block; font-size:11.5px; color:var(--accent); border:1px dashed var(--accent); border-radius:6px; padding:0 6px; margin:2px 0; }
.arc-view{ max-height:62vh; overflow:auto; padding:10px 14px; border-top:1px solid var(--line); border-bottom:1px solid var(--line); cursor:pointer; user-select:text; }
.arc-view .sec-wrap{ display:block !important; }
.pan-steps{ margin:8px 0 0 18px; padding:0; display:flex; flex-direction:column; gap:6px; }
.pan-steps li.done::marker{ color:var(--accent); }
.wave-log{ font-size:11px; color:#B07A10; opacity:0.85; user-select:text; }
.chip-wiki{ background:var(--bar2); border:1px solid var(--line); border-radius:7px; padding:0 5px; cursor:pointer; font-size:0.9em; }
.flash-target{ outline:2px solid var(--accent); outline-offset:2px; transition:outline 0.3s; }
.blk-fold{ display:inline-block; min-width:24px; padding:2px 4px; font-size:0.95em; color:var(--muted); cursor:pointer; user-select:none; margin-right:1px; text-align:center; vertical-align:baseline; border-radius:5px; }
.blk-fold:active{ background:var(--bar2); }
.blk-gear{ display:inline-block; min-width:24px; padding:2px 4px; font-size:0.9em; color:var(--muted); cursor:pointer; user-select:none; margin-right:1px; text-align:center; vertical-align:baseline; border-radius:5px; opacity:.75; }
.blk-gear:active{ background:var(--bar2); } .blk-gear:hover{ opacity:1; color:var(--accent); }
.blk-fold:hover{ color:var(--accent); }
/* 접힌 블럭: 첫 줄만 남기고 숨김 */
.amark-block[data-folded="1"]{ max-height:1.9em; overflow:hidden; position:relative; opacity:0.85; }
.amark-block[data-folded="1"]::after{ content:"⋯ 접힘"; position:absolute; right:8px; top:4px; font-size:11px; color:var(--muted); background:var(--bar2); padding:0 5px; border-radius:8px; }
.tschip{ font-size:12px; color:#5A6BC4; white-space:nowrap; flex-shrink:0; }
.mode-dark .tschip{ color:#9AA6E8; }
.digest{ width:min(560px,94vw); max-height:86vh; background:var(--bar); border:1px solid var(--line); border-radius:10px; box-shadow:0 18px 50px rgba(0,0,0,0.28); display:flex; flex-direction:column; }
.digest-body{ overflow-y:auto; padding:12px 14px; }
.digest-range{ display:flex; gap:5px; margin-bottom:8px; flex-wrap:wrap; }
.export-bar{ display:inline-flex; gap:5px; }
.tpl-i{ display:flex !important; align-items:center; gap:6px; }
.tpl-act{ font-size:12px; color:var(--muted); border:1px solid var(--line); border-radius:6px; padding:3px 7px; white-space:nowrap; background:var(--paper); }
.tpl-act.del{ color:#b4493c; }
.mood-toks{ display:flex; flex-wrap:wrap; gap:4px; margin:6px 0; max-height:84px; overflow-y:auto; } .tpl-x{ color:var(--muted); font-size:11px; padding:0 3px; }
.graphbox{ position:fixed; left:50%; top:50%; transform:translate(-50%,-50%); width:min(680px,94vw); max-height:88vh; overflow:auto; background:var(--paper); border:1px solid var(--line); border-radius:12px; padding:14px; box-shadow:0 10px 40px rgba(0,0,0,.3); z-index:60; }
.graphsvg{ width:100%; height:auto; background:var(--field); border-radius:8px; }
.g-edge{ stroke:var(--muted); stroke-width:1.2; opacity:.5; }
.g-arrow{ fill:var(--muted); opacity:.6; }
.g-node{ cursor:pointer; }
.g-circ{ fill:var(--accent); opacity:.85; stroke:var(--paper); stroke-width:2; }
.g-node:hover .g-circ{ opacity:1; }
.g-label{ fill:var(--ink); font-size:12px; font-weight:600; }
.snap-row{ display:flex; align-items:center; gap:10px; padding:7px 4px; border-bottom:1px solid var(--line); }
.snap-t{ font-weight:600; font-size:13px; }
.snap-c{ color:var(--muted); font-size:12px; margin-left:auto; }
.tidy-sec{ margin-bottom:12px; padding-bottom:8px; border-bottom:1px dashed var(--line); }
.tidy-h{ font-size:13px; font-weight:700; margin-bottom:4px; display:flex; align-items:center; }
.tidy-sub{ font-size:11.5px; color:var(--muted); font-weight:400; }
.tidy-e{ font-size:12px; color:var(--muted); padding:2px 0; }
.tidy-chips{ display:flex; flex-wrap:wrap; gap:4px; }
.capturebar{ display:flex; align-items:center; gap:6px; padding:6px 10px; border-bottom:1px solid var(--line); background:var(--bar); flex:none; }
.capture-ic{ font-size:14px; opacity:.7; }
.capture-in{ flex:1; border:none; background:transparent; color:var(--ink); font-size:14px; font-family:inherit; outline:none; padding:3px 2px; }
.capture-go{ border:1px solid var(--accent); background:var(--accent); color:#fff; border-radius:7px; font-size:12px; padding:3px 9px; cursor:pointer; white-space:nowrap; }
.readview{ white-space:pre-wrap; line-height:1.75; font-size:15px; padding:12px 4px; max-height:68vh; overflow:auto; color:var(--ink); }
.logo-btn{ border:none; background:transparent; cursor:pointer; padding:2px 4px; display:flex; align-items:center; border-radius:7px; }
.logo-btn:hover{ background:var(--bar2); }
.blk-status{ display:inline-block; font-size:10px; font-weight:800; color:#fff; background:var(--stc,var(--accent)); border-radius:7px; padding:1px 6px; margin-right:5px; vertical-align:middle; user-select:none; letter-spacing:.3px; }
.daybreak{ text-align:center; font-size:12px; font-weight:800; color:var(--accent); letter-spacing:1px; margin:14px 0 10px; padding:5px 0; border-top:3px double var(--accent); border-bottom:3px double var(--accent); user-select:none; }
.gbtn.on{ background:var(--accent); color:#fff; border-color:var(--accent); }
.export-bar .gbtn{ font-size:12px; padding:3px 9px; }
.chipbtn{ border:1px solid var(--line); background:var(--field); color:var(--muted); border-radius:14px; padding:4px 12px; font-size:12.5px; cursor:pointer; font-family:inherit; }
.chipbtn.on{ background:var(--ink); color:var(--paper); border-color:var(--ink); }
.digest-sum{ font-size:12px; color:var(--muted); margin-bottom:10px; line-height:1.5; }
.digest-filter{ display:flex; gap:5px; flex-wrap:wrap; align-items:center; padding:8px 0; border-bottom:1px solid var(--line); margin-bottom:8px; }
.digest-title{ font-size:17px; font-weight:800; margin-bottom:4px; }
.ckgroup-row{ display:flex; gap:5px; flex-wrap:wrap; align-items:center; margin-bottom:8px; }
.ckgrp{ margin-bottom:10px; }
.ckgrp-h{ font-size:12.5px; font-weight:700; color:var(--accent); padding:4px 0 2px; border-bottom:1px dashed var(--line); margin-bottom:3px; }
.ckgrp-n{ color:var(--muted); font-weight:500; font-size:11px; }
.digest-fl{ font-size:11px; color:var(--muted); font-weight:700; margin-right:2px; }
.digest-sec{ margin-bottom:14px; }
.digest-h{ font-size:12.5px; font-weight:700; color:var(--ink); margin-bottom:5px; display:flex; align-items:center; gap:6px; }
.digest-sw{ width:12px; height:12px; border-radius:3px; display:inline-block; }
.digest-i{ display:flex; gap:8px; align-items:baseline; width:100%; text-align:left; border:none; background:transparent; padding:6px 6px; border-radius:6px; cursor:pointer; font-family:inherit; color:var(--ink); border-bottom:1px solid var(--line); }
.digest-i:hover{ background:var(--bar2); }
.digest-m{ flex-shrink:0; width:16px; }
.digest-t{ flex-shrink:0; font-size:13px; font-weight:600; max-width:150px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.digest-c{ flex:1; font-size:11.5px; color:var(--muted); overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.digest-mk{ font-size:13px; padding:2px 7px; border-radius:4px; color:#2A2724; line-height:1.5; }
.chip-check[data-moved]:not(.ck-done), [data-anchor="check"][data-moved]:not(.ck-done){ opacity:0.45; filter:grayscale(1); }
.reselect-bar{ position:fixed; bottom:20px; left:50%; transform:translateX(-50%); display:flex; align-items:center; gap:16px; background:var(--accent); color:#fff; padding:10px 16px; border-radius:12px; font-size:13px; z-index:65; box-shadow:0 8px 28px rgba(0,0,0,0.35); max-width:92vw; }
@media (pointer:coarse){ .reselect-bar{ bottom:auto; top:calc(env(safe-area-inset-top, 0px) + 8px); } }
.reselect-bar .gbtn{ background:rgba(255,255,255,0.18); border-color:rgba(255,255,255,0.3); color:#fff; }
.reselect-bar .gbtn.primary{ background:#fff; color:var(--accent); }
.toast{ position:fixed; bottom:22px; left:50%; transform:translateX(-50%); background:var(--ink); color:var(--paper); padding:9px 18px; border-radius:20px; font-size:13px; z-index:60; box-shadow:0 6px 20px rgba(0,0,0,0.3); }

.mobile-only{ display:none; }
@media (max-width:820px){
  .resizer{ display:none; }
  .edwrap{ flex-basis:100% !important; width:100%; }
  .side-narrow{ position:fixed; top:0; right:0; height:100%; width:min(88vw,380px); flex-basis:auto !important; transform:translateX(100%); transition:transform .22s ease; z-index:55; box-shadow:-10px 0 30px rgba(0,0,0,0.28); border-left:1px solid var(--line); }
  .side-narrow.open{ transform:translateX(0); }
  .side-backdrop{ position:fixed; inset:0; background:rgba(0,0,0,0.3); z-index:54; }
  .mobile-only{ display:inline-flex; }
  /* 좌우 동시배치 모드: 모바일에서도 분할 유지 */
  .force-split .edwrap{ flex-basis:55% !important; }
  .force-split .side-narrow{ position:static !important; transform:none !important; height:auto; width:auto; flex-basis:45% !important; box-shadow:none; z-index:auto; }
  .force-split .side-backdrop{ display:none; }
}

/* ── 인쇄 / PDF ── */
/* 인쇄: body.printing 동안엔 화면·인쇄 모두에서 레이아웃을 펼쳐 본문만 보이게 (모바일이 print 미디어를 무시해도 동작) */
body.printing .app-chrome,
body.printing .app-header,
body.printing .app-fmtbar,
body.printing .app-anchbar,
body.printing .side,
body.printing .side-narrow,
body.printing .side-backdrop,
body.printing .editor-foot,
body.printing .bm-gutter,
body.printing .findwrap,
body.printing .capturebar,
body.printing .save-err,
body.printing .backup-nag,
body.printing .scrap-ask,
body.printing .storegauge{ display:none !important; }
.print-exit{ position:fixed; left:50%; bottom:18px; transform:translateX(-50%); z-index:80; display:flex; gap:8px; align-items:center; background:var(--paper); border:1px solid var(--line); box-shadow:0 4px 18px rgba(0,0,0,0.2); border-radius:10px; padding:8px 12px; font-size:13px; }
@media print { .print-exit{ display:none !important; } }
body.printing .memoroot{ position:static !important; inset:auto !important; top:auto !important; left:auto !important; overflow:visible !important; height:auto !important; min-height:0 !important; display:block !important; background:#fff !important; }
body.printing #mm-main{ display:block !important; overflow:visible !important; height:auto !important; }
body.printing .edwrap{ display:block !important; overflow:visible !important; flex-basis:100% !important; height:auto !important; }
body.printing .editor{
  position:static !important; left:auto !important; top:auto !important; width:100% !important; max-width:100% !important;
  padding:0 !important; margin:0 !important; border:none !important; overflow:visible !important; height:auto !important; flex:none !important;
  color:#000 !important; background:#fff !important;
  font-size:11pt; line-height:1.6;
}
body.printing .amark-block[data-folded]{ max-height:none !important; overflow:visible !important; }
body.printing .amark-block[data-folded]::after{ display:none; }
body.printing .blk-fold, body.printing .blk-gear{ display:none !important; }
body.printing .blk-badge{ color:#666 !important; background:transparent !important; }
@media print { @page { margin:16mm 14mm; } }
@media (max-width: 760px){ .app-sub{ display:none; } }
.fbtn.tooltoggle{ font-size:12px; padding:3px 8px; color:var(--accent); font-weight:700; width:auto; }
.palseg{ display:flex; gap:5px; }
.palbtn{ display:inline-flex; gap:1px; padding:3px; border:1px solid var(--line); border-radius:6px; background:var(--field); cursor:pointer; align-items:center; }
.palbtn.on{ border-color:var(--accent); box-shadow:0 0 0 1px var(--accent); }
@media (max-width: 520px){ .palseg:not(.palopen){ display:none !important; } } /* 좁은 화면: 팔레트는 ⋯ 메뉴를 펼쳤을 때만 */
.palpx{ width:7px; height:15px; border-radius:1px; display:block; }
.amark-block[data-folded="1"]{ cursor:pointer; }
`;
