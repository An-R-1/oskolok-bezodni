#!/bin/sh
# Збірка гри.
#   dist/index.html  — повністю автономний файл (three.js вбудовано), для GitHub Pages чи офлайн
#   dist/web.html    — легка версія: three.js підвантажується з CDN jsDelivr
set -e
mkdir -p dist
npx esbuild src/main.js --bundle --minify --format=iife --target=es2020 --outfile=dist/game.js --log-level=warning
npx esbuild src/main.js --bundle --minify --format=esm --target=es2020 --external:three --external:'three/addons/*' --outfile=dist/game.esm.js --log-level=warning
node -e "
const fs=require('fs');
const t=fs.readFileSync('template.html','utf8');
const esc=(s)=>s.replace(/<\/script/g,'<\\\\/script');
const full='<script>\n'+esc(fs.readFileSync('dist/game.js','utf8'))+'\n</script>';
const map={imports:{three:'https://cdn.jsdelivr.net/npm/three@0.187.0/build/three.module.js','three/addons/':'https://cdn.jsdelivr.net/npm/three@0.187.0/examples/jsm/'}};
const web='<script type=\"importmap\">'+JSON.stringify(map)+'</script>\n<script type=\"module\">\n'+esc(fs.readFileSync('dist/game.esm.js','utf8'))+'\n</script>';
fs.writeFileSync('dist/index.html', t.replace('<!--GAME_SCRIPTS-->', ()=>full));
fs.writeFileSync('dist/web.html', t.replace('<!--GAME_SCRIPTS-->', ()=>web));
for (const f of ['dist/index.html','dist/web.html']) console.log(f, (fs.statSync(f).size/1024).toFixed(0)+' KB');
"
