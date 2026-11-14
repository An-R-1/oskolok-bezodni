#!/bin/sh
# Збірка шутера: dist/index.html — повністю автономний файл (three.js вбудовано)
set -e
mkdir -p dist
npx esbuild src/main.js --bundle --minify --format=iife --target=es2020 --outfile=dist/game.js --log-level=warning
node -e "
const fs=require('fs');
const t=fs.readFileSync('template.html','utf8');
const js=fs.readFileSync('dist/game.js','utf8').replace(/<\/script/g,'<\\\\/script');
fs.writeFileSync('dist/index.html', t.replace('/*GAME_JS*/', ()=>js));
console.log('dist/index.html', (fs.statSync('dist/index.html').size/1024).toFixed(0)+' KB');
"
