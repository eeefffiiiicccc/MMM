import fs from "fs";
const appJs=fs.readFileSync("standalone/app.js","utf8");
const ver=(fs.readFileSync("memo.jsx","utf8").match(/const VERSION = "([^"]+)"/)||[])[1]||"x";
fs.mkdirSync("site",{recursive:true});
const manifest={name:"MESSY MEMORY MAP",short_name:"MESSY MAP",description:"Mess now, meaning later.",start_url:"./",scope:"./",share_target:{action:"./",method:"GET",params:{title:"title",text:"text",url:"url"}},display:"standalone",background_color:"#FBF8F2",theme_color:"#2A2724",icons:[{src:"icon-192.png",sizes:"192x192",type:"image/png"},{src:"icon-512.png",sizes:"512x512",type:"image/png"},{src:"icon-512.png",sizes:"512x512",type:"image/png",purpose:"maskable"}]};
fs.writeFileSync("site/manifest.webmanifest",JSON.stringify(manifest,null,1));
// 오프라인: 앱 파일을 캐시, 온라인이면 새 버전 먼저(네트워크 우선)
const sw=`const C="mmm-shell";const F=["./","index.html","manifest.webmanifest","icon-192.png","icon-512.png"];
self.addEventListener("install",e=>{e.waitUntil(caches.open(C).then(c=>c.addAll(F)));self.skipWaiting();});
self.addEventListener("activate",e=>{e.waitUntil(caches.keys().then(ks=>Promise.all(ks.filter(k=>k!==C).map(k=>caches.delete(k)))));self.clients.claim();});
self.addEventListener("fetch",e=>{const u=new URL(e.request.url);if(e.request.method!=="GET"||u.origin!==location.origin)return;
const nav=e.request.mode==="navigate"||/\\/(index\\.html)?$/.test(u.pathname);e.respondWith((nav?fetch(u.href,{cache:"no-cache"}):fetch(e.request)).then(r=>{const cp=r.clone();caches.open(C).then(c=>c.put(e.request,cp));return r;}).catch(()=>caches.match(e.request,{ignoreSearch:true}).then(r=>r||caches.match("index.html"))));});`;
fs.writeFileSync("site/sw.js",sw);
const html=`<!doctype html>
<html lang="ko"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1, viewport-fit=cover">
<meta name="theme-color" content="#2A2724"><meta name="apple-mobile-web-app-capable" content="yes"><meta name="apple-mobile-web-app-title" content="MESSY MAP">
<link rel="apple-touch-icon" href="icon-192.png"><link rel="icon" href="icon-192.png"><link rel="manifest" href="manifest.webmanifest">
<title>MESSY MEMORY MAP</title>
<style>html,body{margin:0;padding:0;height:100%;overscroll-behavior:none;}#root{height:100%;}</style>
</head><body><div id="root"></div>
<script>if("serviceWorker" in navigator){navigator.serviceWorker.register("sw.js").catch(()=>{});}</script>
<script>${appJs}</script></body></html>`;
fs.writeFileSync("site/index.html",html);
const svg=fs.readFileSync("standalone/build_html.mjs","utf8").match(/const iconSVG=`([^`]+)`/)[1];
fs.writeFileSync("site/icon.svg",svg);
console.log("site ok",ver);
