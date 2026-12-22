import fs from "fs";
const appJs=fs.readFileSync("standalone/app.js","utf8");
const iconSVG=`<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 512 512"><rect width="512" height="512" rx="96" fill="#2A2724"/><rect x="118" y="150" width="200" height="70" rx="12" fill="#FFF176"/><rect x="150" y="235" width="240" height="70" rx="12" fill="#A7E8F0"/><rect x="118" y="320" width="180" height="70" rx="12" fill="#F3B0D4"/><circle cx="380" cy="185" r="26" fill="#C5E886"/></svg>`;
const icon="data:image/svg+xml;base64,"+Buffer.from(iconSVG).toString("base64");
const manifest={name:"MESSY MEMORY MAP",short_name:"MESSY MAP",description:"Mess now, meaning later.",start_url:".",display:"standalone",background_color:"#FBF8F2",theme_color:"#2A2724",orientation:"any",icons:[{src:icon,sizes:"512x512",type:"image/svg+xml",purpose:"any maskable"}]};
const man="data:application/manifest+json;base64,"+Buffer.from(JSON.stringify(manifest)).toString("base64");
const sw=`self.addEventListener("install",e=>self.skipWaiting());self.addEventListener("activate",e=>self.clients.claim());self.addEventListener("fetch",e=>{});`;
const html=`<!doctype html>
<html lang="ko"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1, viewport-fit=cover">
<meta name="theme-color" content="#2A2724"><meta name="apple-mobile-web-app-capable" content="yes"><meta name="apple-mobile-web-app-status-bar-style" content="black-translucent"><meta name="apple-mobile-web-app-title" content="MESSY MAP">
<link rel="apple-touch-icon" href="${icon}"><link rel="icon" href="${icon}"><link rel="manifest" href="${man}">
<title>MESSY MEMORY MAP</title>
<style>html,body{margin:0;padding:0;height:100%;overscroll-behavior:none;}#root{height:100%;}</style>
</head><body><div id="root"></div>
<script>if("serviceWorker" in navigator){try{const b=new Blob([${JSON.stringify(sw)}],{type:"text/javascript"});navigator.serviceWorker.register(URL.createObjectURL(b)).catch(()=>{});}catch(e){}}</script>
<script>${appJs}</script></body></html>`;
fs.writeFileSync("standalone/MESSY_MEMORY_MAP.html",html);
console.log("HTML:",(html.length/1024).toFixed(0)+"KB");
