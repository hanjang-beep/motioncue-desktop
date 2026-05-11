const fs = require("fs");
const path = require("path");

const root = path.resolve(__dirname, "..");
const required = [
  "src/main.js",
  "src/preload.js",
  "src/app.html",
  "src/app.css",
  "src/app.js",
  "src/overlay.html",
  "src/overlay.css",
  "src/overlay.js",
  "src/sensor.html",
  "src/sensor.js"
];

for (const file of required) {
  const fullPath = path.join(root, file);
  if (!fs.existsSync(fullPath)) {
    throw new Error(`Missing required file: ${file}`);
  }
}

const packageJson = require(path.join(root, "package.json"));
for (const dep of ["ws", "qrcode", "electron-store", "node-forge"]) {
  if (!packageJson.dependencies[dep]) {
    throw new Error(`Missing dependency: ${dep}`);
  }
}

console.log("Smoke checks passed.");
