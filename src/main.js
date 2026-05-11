const { app, BrowserWindow, ipcMain, Menu, Tray, nativeImage, screen, shell } = require("electron");
const { execFileSync } = require("child_process");
const { createHash, randomBytes, randomUUID } = require("crypto");
const fs = require("fs");
const http = require("http");
const https = require("https");
const forge = require("node-forge");
const os = require("os");
const path = require("path");
const QRCode = require("qrcode");
const WebSocket = require("ws");

const SENSOR_PORT_START = 38741;
const SENSOR_HTTPS_PORT_START = 38742;

const defaultConfig = {
  overlayEnabled: true,
  simulationEnabled: true,
  sensorPlatform: "android",
  sensitivity: 12,
  damping: 0.1,
  dotSize: 9,
  dotCount: 14,
  opacity: 0.62,
  color: "#111827",
  pattern: "paired",
  edgeInset: 30
};

let controlWindow;
let overlayWindow;
let tray;
let httpServer;
let httpsServer;
let webSocketServer;
let bridgePort = SENSOR_PORT_START;
let bridgeHttpsPort = SENSOR_HTTPS_PORT_START;
let bridgeState = { url: "", qr: "", candidates: [], mode: "starting" };
let certState = { ready: false, caProfileUrl: "", caCerUrl: "", error: "" };
let config = { ...defaultConfig };
let baseline = { lateral: 0, longitudinal: 0 };
let latestRaw = { lateral: 0, longitudinal: 0, z: 0, source: "simulator", receivedAt: Date.now() };
let vector = { x: 0, y: 0, z: 0, lateral: 0, longitudinal: 0, source: "simulator", magnitude: 0, receivedAt: Date.now() };
let connectedSensors = 0;
let simulatorPhase = 0;
let simulatorTimer;
let isQuitting = false;

function isMac() {
  return process.platform === "darwin";
}

function isWindows() {
  return process.platform === "win32";
}

function appDisplayName() {
  return isWindows() ? "MotionCue Windows" : "MotionCue Mac";
}

function pairingAssetKind() {
  return config.sensorPlatform === "ios" ? "profile" : "certificate";
}

function configPath() {
  return path.join(app.getPath("userData"), "settings.json");
}

function appIconPath() {
  return path.join(__dirname, "..", "assets", "icon.png");
}

function trayIconPath() {
  return isWindows()
    ? path.join(__dirname, "..", "assets", "icon.png")
    : path.join(__dirname, "..", "assets", "trayTemplate.png");
}

function loadConfig() {
  try {
    const saved = JSON.parse(fs.readFileSync(configPath(), "utf8"));
    if (saved.color === "#d8f3ff") {
      saved.color = defaultConfig.color;
    }
    if (saved.sensitivity === 38 || saved.sensitivity === 24 || saved.sensitivity === 16) {
      saved.sensitivity = defaultConfig.sensitivity;
    }
    if (saved.damping === 0.16 || saved.damping === 0.12) {
      saved.damping = defaultConfig.damping;
    }
    config = { ...defaultConfig, ...saved };
  } catch {
    config = { ...defaultConfig };
  }
}

function saveConfig() {
  fs.mkdirSync(path.dirname(configPath()), { recursive: true });
  fs.writeFileSync(configPath(), JSON.stringify(config, null, 2));
}

function defaultNetworkInterface() {
  try {
    if (isWindows()) {
      return execFileSync("powershell", [
        "-NoProfile",
        "-Command",
        "(Get-NetRoute -DestinationPrefix '0.0.0.0/0' | Sort-Object RouteMetric,InterfaceMetric | Select-Object -First 1).InterfaceAlias"
      ], { encoding: "utf8" }).trim();
    }

    const route = execFileSync("/sbin/route", ["-n", "get", "default"], { encoding: "utf8" });
    const match = route.match(/interface:\s*(\S+)/);
    return match ? match[1] : "";
  } catch {
    return "";
  }
}

function isPrivateIPv4(address) {
  const parts = address.split(".").map(Number);
  return (
    parts[0] === 10 ||
    (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) ||
    (parts[0] === 192 && parts[1] === 168)
  );
}

function isLikelyPhoneHotspotIPv4(address) {
  return address.startsWith("172.20.10.") ||
    address.startsWith("192.168.43.") ||
    address.startsWith("192.168.42.") ||
    address.startsWith("192.168.44.") ||
    address.startsWith("192.168.137.") ||
    address.startsWith("192.168.232.");
}

function isUnusableIPv4(address) {
  return address.startsWith("127.") ||
    address.startsWith("169.254.") ||
    address.startsWith("192.0.0.") ||
    address === "0.0.0.0";
}

function isUsableGlobalIPv6(address) {
  const normalized = address.toLowerCase();
  return !normalized.startsWith("fe80:") &&
    !normalized.startsWith("::1") &&
    !normalized.startsWith("fd") &&
    !normalized.startsWith("fc");
}

function formatUrlHost(address, family) {
  return family === "IPv6" ? `[${address}]` : address;
}

function urlForCandidate(address, family, secure = true) {
  const protocol = secure ? "https" : "http";
  const port = secure ? bridgeHttpsPort : bridgePort;
  return `${protocol}://${formatUrlHost(address, family)}:${port}/sensor`;
}

function localNetworkCandidates() {
  const interfaces = os.networkInterfaces();
  const defaultInterface = defaultNetworkInterface();
  const candidates = [];

  for (const [name, entries] of Object.entries(interfaces)) {
    for (const entry of entries || []) {
      if (entry.internal || !entry.address) {
        continue;
      }

      if (entry.family === "IPv4" && isUnusableIPv4(entry.address)) {
        continue;
      }

      if (entry.family === "IPv6" && !isUsableGlobalIPv6(entry.address)) {
        continue;
      }

      const hotspot = entry.family === "IPv4" && isLikelyPhoneHotspotIPv4(entry.address);
      const privateLan = entry.family === "IPv4" && isPrivateIPv4(entry.address);
      const defaultRoute = name === defaultInterface;
      const ipv6 = entry.family === "IPv6";
      let score = 0;

      if (hotspot) score += 100;
      if (defaultRoute) score += 45;
      if (privateLan) score += 35;
      if (ipv6) score += 25;
      if (name === "en0") score += 10;
      if (entry.temporary) score -= 12;

      candidates.push({
        address: entry.address,
        family: entry.family,
        interface: name,
        defaultRoute,
        hotspot,
        privateLan,
        score,
        label: hotspot
          ? "휴대폰 핫스팟"
          : defaultRoute
            ? "현재 네트워크"
            : ipv6
              ? "IPv6 네트워크"
              : "로컬 네트워크",
        url: urlForCandidate(entry.address, entry.family, true),
        httpUrl: urlForCandidate(entry.address, entry.family, false)
      });
    }
  }

  candidates.sort((a, b) => b.score - a.score || a.interface.localeCompare(b.interface));

  if (candidates.length === 0) {
    candidates.push({
      address: "127.0.0.1",
      family: "IPv4",
      interface: "loopback",
      defaultRoute: false,
      hotspot: false,
      privateLan: false,
      score: 0,
      label: "이 노트북에서만",
      url: urlForCandidate("127.0.0.1", "IPv4", true),
      httpUrl: urlForCandidate("127.0.0.1", "IPv4", false)
    });
  }

  return candidates;
}

function bridgeMode(candidates) {
  if (candidates.some((candidate) => candidate.hotspot)) {
    return "phone-hotspot";
  }

  if (candidates[0]?.family === "IPv6") {
    return "ipv6-hotspot";
  }

  if (candidates.some((candidate) => candidate.privateLan)) {
    return "wifi";
  }

  return "manual";
}

async function refreshBridgeState() {
  const candidates = localNetworkCandidates();
  if (certState.ready) {
    const certPathsForServer = ensureLocalCertificate(candidates);
    if (httpsServer && typeof httpsServer.setSecureContext === "function") {
      httpsServer.setSecureContext({
        key: fs.readFileSync(certPathsForServer.serverKey),
        cert: fs.readFileSync(certPathsForServer.serverCert)
      });
    }
  }

  const primary = candidates[0];
  certState.caProfileUrl = `http://${formatUrlHost(primary.address, primary.family)}:${bridgePort}/motioncue-ca.mobileconfig`;
  certState.caCerUrl = `http://${formatUrlHost(primary.address, primary.family)}:${bridgePort}/motioncue-ca.cer`;
  const primaryUrl = certState.ready ? primary.url : primary.httpUrl;
  const pairingUrl = certState.ready
    ? pairingAssetKind() === "certificate" ? certState.caCerUrl : certState.caProfileUrl
    : "";
  bridgeState = {
    url: primaryUrl,
    qr: await QRCode.toDataURL(primaryUrl, { margin: 1, width: 220 }),
    caProfileUrl: certState.caProfileUrl,
    caCerUrl: certState.caCerUrl,
    pairingUrl,
    caQr: pairingUrl ? await QRCode.toDataURL(pairingUrl, { margin: 1, width: 180 }) : "",
    candidates,
    mode: certState.ready ? bridgeMode(candidates) : "certificate-error",
    port: bridgePort,
    httpsPort: bridgeHttpsPort,
    certificateReady: certState.ready,
    certificateError: certState.error,
    pairingKind: pairingAssetKind(),
    secureAvailable: certState.ready
  };

  if (controlWindow && !controlWindow.isDestroyed()) {
    controlWindow.webContents.send("bridge", bridgeState);
  }

  return bridgeState;
}

async function bridgeInfo() {
  if (!bridgeState.url) {
    await refreshBridgeState();
  }
  return bridgeState;
}

function openSensorUrl(url) {
  if (url && /^https?:\/\//.test(url)) {
    shell.openExternal(url);
    return;
  }

  if (bridgeState.url) {
    shell.openExternal(bridgeState.url);
  }
}

function legacyAddressList() {
  return bridgeState.candidates.map((candidate) => candidate.address);
}

function certDirectory() {
  return path.join(app.getPath("userData"), "certs");
}

function certPaths() {
  const dir = certDirectory();
  return {
    dir,
    rootKey: path.join(dir, "motioncue-root-ca.key"),
    rootPem: path.join(dir, "motioncue-root-ca.pem"),
    rootDer: path.join(dir, "motioncue-root-ca.der"),
    serverKey: path.join(dir, "motioncue-server.key"),
    serverCert: path.join(dir, "motioncue-server.crt"),
    serverMeta: path.join(dir, "motioncue-server-meta.json")
  };
}

function randomSerialNumber() {
  const bytes = randomBytes(16);
  bytes[0] &= 0x7f;
  return bytes.toString("hex");
}

function certAddresses(candidates) {
  const addresses = new Map();
  addresses.set("127.0.0.1", "IPv4");
  addresses.set("::1", "IPv6");

  for (const candidate of candidates) {
    addresses.set(candidate.address, candidate.family);
  }

  return Array.from(addresses.entries()).map(([address, family]) => ({ address, family }));
}

function certificateFingerprint(addresses) {
  return createHash("sha256")
    .update(JSON.stringify(addresses))
    .digest("hex");
}

function pemToDerBuffer(pem) {
  const cert = forge.pki.certificateFromPem(pem);
  const asn1 = forge.pki.certificateToAsn1(cert);
  const der = forge.asn1.toDer(asn1).getBytes();
  return Buffer.from(der, "binary");
}

function writePem(filePath, value) {
  fs.writeFileSync(filePath, value, "utf8");
}

function createRootCertificate(paths) {
  const keys = forge.pki.rsa.generateKeyPair(2048);
  const cert = forge.pki.createCertificate();
  const attrs = [
    { name: "commonName", value: "MotionCue Local CA" },
    { name: "organizationName", value: "MotionCue" }
  ];

  cert.publicKey = keys.publicKey;
  cert.serialNumber = randomSerialNumber();
  cert.validity.notBefore = new Date(Date.now() - 60 * 1000);
  cert.validity.notAfter = new Date(Date.now() + 3650 * 24 * 60 * 60 * 1000);
  cert.setSubject(attrs);
  cert.setIssuer(attrs);
  cert.setExtensions([
    { name: "basicConstraints", cA: true },
    { name: "keyUsage", keyCertSign: true, cRLSign: true, digitalSignature: true },
    { name: "subjectKeyIdentifier" }
  ]);
  cert.sign(keys.privateKey, forge.md.sha256.create());

  const rootKeyPem = forge.pki.privateKeyToPem(keys.privateKey);
  const rootCertPem = forge.pki.certificateToPem(cert);
  writePem(paths.rootKey, rootKeyPem);
  writePem(paths.rootPem, rootCertPem);
  fs.writeFileSync(paths.rootDer, pemToDerBuffer(rootCertPem));
}

function ensureRootCertificate(paths) {
  if (fs.existsSync(paths.rootKey) && fs.existsSync(paths.rootPem) && fs.existsSync(paths.rootDer)) {
    return;
  }

  createRootCertificate(paths);
}

function loadRootAuthority(paths) {
  return {
    key: forge.pki.privateKeyFromPem(fs.readFileSync(paths.rootKey, "utf8")),
    cert: forge.pki.certificateFromPem(fs.readFileSync(paths.rootPem, "utf8"))
  };
}

function createServerCertificate(paths, candidates) {
  const { key: rootKey, cert: rootCert } = loadRootAuthority(paths);
  const serverKeys = forge.pki.rsa.generateKeyPair(2048);
  const serverCert = forge.pki.createCertificate();
  const addresses = certAddresses(candidates);
  const altNames = [{ type: 2, value: "localhost" }];

  for (const { address } of addresses) {
    altNames.push({ type: 7, ip: address });
  }

  serverCert.publicKey = serverKeys.publicKey;
  serverCert.serialNumber = randomSerialNumber();
  serverCert.validity.notBefore = new Date(Date.now() - 60 * 1000);
  serverCert.validity.notAfter = new Date(Date.now() + 825 * 24 * 60 * 60 * 1000);
  serverCert.setSubject([
    { name: "commonName", value: "MotionCue Sensor" },
    { name: "organizationName", value: "MotionCue" }
  ]);
  serverCert.setIssuer(rootCert.subject.attributes);
  serverCert.setExtensions([
    { name: "basicConstraints", cA: false },
    { name: "keyUsage", digitalSignature: true, keyEncipherment: true },
    { name: "extKeyUsage", serverAuth: true },
    { name: "subjectAltName", altNames },
    { name: "subjectKeyIdentifier" },
    { name: "authorityKeyIdentifier", keyIdentifier: true, authorityCertIssuer: true, serialNumber: rootCert.serialNumber }
  ]);
  serverCert.sign(rootKey, forge.md.sha256.create());

  writePem(paths.serverKey, forge.pki.privateKeyToPem(serverKeys.privateKey));
  writePem(paths.serverCert, forge.pki.certificateToPem(serverCert));
  fs.writeFileSync(paths.serverMeta, JSON.stringify({
    fingerprint: certificateFingerprint(addresses),
    addresses
  }, null, 2));
}

function ensureServerCertificate(paths, candidates) {
  const addresses = certAddresses(candidates);
  const fingerprint = certificateFingerprint(addresses);

  if (
    fs.existsSync(paths.serverKey) &&
    fs.existsSync(paths.serverCert) &&
    fs.existsSync(paths.serverMeta)
  ) {
    try {
      const saved = JSON.parse(fs.readFileSync(paths.serverMeta, "utf8"));
      if (saved.fingerprint === fingerprint) {
        return;
      }
    } catch {
      // Rebuild the certificate if the metadata cannot be read.
    }
  }

  createServerCertificate(paths, candidates);
}

function ensureLocalCertificate(candidates) {
  const paths = certPaths();
  fs.mkdirSync(paths.dir, { recursive: true });
  ensureRootCertificate(paths);
  ensureServerCertificate(paths, candidates);

  certState.ready = true;
  certState.error = "";
  certState.paths = paths;
  return paths;
}

function mobileConfigXml() {
  const paths = certPaths();
  const der = fs.readFileSync(paths.rootDer).toString("base64");
  const certPayloadUuid = randomUUID().toUpperCase();
  const profileUuid = randomUUID().toUpperCase();

  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>PayloadContent</key>
  <array>
    <dict>
      <key>PayloadCertificateFileName</key>
      <string>MotionCue Local CA.cer</string>
      <key>PayloadContent</key>
      <data>${der}</data>
      <key>PayloadDescription</key>
      <string>Trusts the local MotionCue HTTPS sensor bridge.</string>
      <key>PayloadDisplayName</key>
      <string>MotionCue Local CA</string>
      <key>PayloadIdentifier</key>
      <string>local.motioncue.mobile.ca.certificate</string>
      <key>PayloadType</key>
      <string>com.apple.security.root</string>
      <key>PayloadUUID</key>
      <string>${certPayloadUuid}</string>
      <key>PayloadVersion</key>
      <integer>1</integer>
    </dict>
  </array>
  <key>PayloadDescription</key>
  <string>Install and fully trust this profile to allow mobile browser motion sensor access over the local MotionCue HTTPS bridge.</string>
  <key>PayloadDisplayName</key>
  <string>MotionCue Local CA</string>
  <key>PayloadIdentifier</key>
  <string>local.motioncue.mobile.ca.profile</string>
  <key>PayloadOrganization</key>
  <string>MotionCue</string>
  <key>PayloadRemovalDisallowed</key>
  <false/>
  <key>PayloadType</key>
  <string>Configuration</string>
  <key>PayloadUUID</key>
  <string>${profileUuid}</string>
  <key>PayloadVersion</key>
  <integer>1</integer>
</dict>
</plist>`;
}

function fileResponse(res, fileName, contentType) {
  const filePath = path.join(__dirname, fileName);
  fs.readFile(filePath, (error, data) => {
    if (error) {
      res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
      res.end("Not found");
      return;
    }

    res.writeHead(200, {
      "Content-Type": contentType,
      "Cache-Control": "no-store"
    });
    res.end(data);
  });
}

function sensorRequestHandler(req, res) {
  const url = new URL(req.url, `http://localhost:${bridgePort}`);

  if (url.pathname === "/" || url.pathname === "/sensor") {
    fileResponse(res, "sensor.html", "text/html; charset=utf-8");
    return;
  }

  if (url.pathname === "/sensor.js") {
    fileResponse(res, "sensor.js", "application/javascript; charset=utf-8");
    return;
  }

  if (url.pathname === "/motioncue-ca.mobileconfig") {
    res.writeHead(200, {
      "Content-Type": "application/x-apple-aspen-config",
      "Content-Disposition": "attachment; filename=\"MotionCue-Local-CA.mobileconfig\"",
      "Cache-Control": "no-store"
    });
    res.end(mobileConfigXml());
    return;
  }

  if (url.pathname === "/motioncue-ca.cer") {
    const paths = certPaths();
    res.writeHead(200, {
      "Content-Type": "application/x-x509-ca-cert",
      "Content-Disposition": "attachment; filename=\"MotionCue-Local-CA.cer\"",
      "Cache-Control": "no-store"
    });
    fs.createReadStream(paths.rootDer).pipe(res);
    return;
  }

  if (url.pathname === "/health") {
    res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
    res.end(JSON.stringify({
      ok: true,
      connectedSensors,
      httpPort: bridgePort,
      httpsPort: bridgeHttpsPort,
      secure: Boolean(req.socket.encrypted)
    }));
    return;
  }

  res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
  res.end("Not found");
}

function listenWithFallback(serverToListen, startPort, maxPort, onPort) {
  return new Promise((resolve, reject) => {
    const tryListen = (port) => {
      serverToListen.once("error", (error) => {
        if (error.code === "EADDRINUSE" && port < maxPort) {
          serverToListen.close();
          tryListen(port + 1);
          return;
        }
        reject(error);
      });

      serverToListen.listen(port, () => {
        onPort(port);
        resolve();
      });
    };

    tryListen(startPort);
  });
}

async function startSensorServer() {
  httpServer = http.createServer(sensorRequestHandler);
  await listenWithFallback(httpServer, SENSOR_PORT_START, SENSOR_PORT_START + 20, (port) => {
    bridgePort = port;
  });

  const initialCandidates = localNetworkCandidates();
  try {
    certState.error = "";
    const certPathsForServer = ensureLocalCertificate(initialCandidates);
    httpsServer = https.createServer({
      key: fs.readFileSync(certPathsForServer.serverKey),
      cert: fs.readFileSync(certPathsForServer.serverCert)
    }, sensorRequestHandler);

    await listenWithFallback(httpsServer, SENSOR_HTTPS_PORT_START, SENSOR_HTTPS_PORT_START + 20, (port) => {
      bridgeHttpsPort = port;
    });
  } catch (error) {
    certState.ready = false;
    certState.error = error.message;
    bridgeHttpsPort = 0;
    httpsServer = null;
  }

  const firstCandidate = localNetworkCandidates()[0];
  const caHost = firstCandidate || {
    address: "127.0.0.1",
    family: "IPv4"
  };
  certState.caProfileUrl = `http://${formatUrlHost(caHost.address, caHost.family)}:${bridgePort}/motioncue-ca.mobileconfig`;
  certState.caCerUrl = `http://${formatUrlHost(caHost.address, caHost.family)}:${bridgePort}/motioncue-ca.cer`;

  webSocketServer = new WebSocket.Server({ server: httpsServer || httpServer });
  webSocketServer.on("connection", handleSensorConnection);
  await refreshBridgeState();
}

function handleSensorConnection(socket) {
  connectedSensors += 1;
  broadcastStatus();

  socket.on("message", (message) => {
    try {
      const payload = JSON.parse(message.toString());
      ingestSensorPayload(payload);
    } catch {
      socket.send(JSON.stringify({ type: "error", message: "Invalid motion payload" }));
    }
  });

  socket.on("close", () => {
    connectedSensors = Math.max(0, connectedSensors - 1);
    broadcastStatus();
  });
}

function ingestSensorPayload(payload) {
  const acceleration = payload.acceleration || {};
  // Default placement: phone screen facing up, portrait, top edge toward the front of the car.
  // Use gravity-free acceleration only: x = lateral acceleration, y = longitudinal acceleration.
  const lateral = numberOr(acceleration.x, 0);
  const longitudinal = numberOr(acceleration.y, 0);
  const z = numberOr(acceleration.z, 0);

  latestRaw = {
    lateral,
    longitudinal,
    x: lateral,
    y: longitudinal,
    z,
    alpha: numberOr(payload.alpha, 0),
    beta: numberOr(payload.beta, 0),
    gamma: numberOr(payload.gamma, 0),
    source: "phone",
    receivedAt: Date.now()
  };

  updateMotionVector(latestRaw);
}

function numberOr(...values) {
  for (const value of values) {
    if (Number.isFinite(value)) {
      return value;
    }
  }
  return 0;
}

function updateMotionVector(raw) {
  const corrected = {
    lateral: raw.lateral - baseline.lateral,
    longitudinal: raw.longitudinal - baseline.longitudinal
  };
  const smoothing = 0.1;
  const nextLateral = vector.lateral + (corrected.lateral - vector.lateral) * smoothing;
  const nextLongitudinal = vector.longitudinal + (corrected.longitudinal - vector.longitudinal) * smoothing;

  vector = {
    x: nextLateral,
    y: nextLongitudinal,
    z: 0,
    lateral: nextLateral,
    longitudinal: nextLongitudinal,
    source: raw.source,
    magnitude: Math.hypot(nextLateral, nextLongitudinal),
    receivedAt: raw.receivedAt
  };

  broadcastMotion();
}

function closeRuntime() {
  if (simulatorTimer) {
    clearInterval(simulatorTimer);
    simulatorTimer = null;
  }

  if (webSocketServer) {
    for (const client of webSocketServer.clients || []) {
      client.terminate();
    }
    webSocketServer.close();
    webSocketServer = null;
  }

  if (httpsServer) {
    httpsServer.close();
    httpsServer = null;
  }

  if (httpServer) {
    httpServer.close();
    httpServer = null;
  }
}

function closeOverlayWindow() {
  if (overlayWindow && !overlayWindow.isDestroyed()) {
    overlayWindow.close();
  }
}

function showControlWindow() {
  if (!controlWindow || controlWindow.isDestroyed()) {
    createControlWindow();
    return;
  }

  if (controlWindow.isMinimized()) {
    controlWindow.restore();
  }
  controlWindow.show();
  controlWindow.focus();
}

function createControlWindow() {
  controlWindow = new BrowserWindow({
    width: 900,
    height: 720,
    minWidth: 760,
    minHeight: 620,
    title: appDisplayName(),
    backgroundColor: "#f7f8fa",
    ...(isMac() ? { titleBarStyle: "hiddenInset" } : {}),
    icon: appIconPath(),
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false
    }
  });

  controlWindow.loadFile(path.join(__dirname, "app.html"));
  controlWindow.on("close", () => {
    if (!isQuitting) {
      app.quit();
    }
  });
  controlWindow.on("closed", () => {
    controlWindow = null;
  });
}

function calibrateCurrentMotion() {
  baseline = { lateral: latestRaw.lateral, longitudinal: latestRaw.longitudinal };
  vector = { ...vector, x: 0, y: 0, z: 0, magnitude: 0, receivedAt: Date.now() };
  broadcastMotion();
  return baseline;
}

function updateTrayMenu() {
  if (!tray) {
    return;
  }

  const overlayLabel = config.overlayEnabled ? "Dots 끄기" : "Dots 켜기";
  const contextMenu = Menu.buildFromTemplate([
    {
      label: overlayLabel,
      click: () => applyConfig({ overlayEnabled: !config.overlayEnabled })
    },
    {
      label: "설정 창 열기",
      click: showControlWindow
    },
    {
      label: "현재 자세 보정",
      click: calibrateCurrentMotion
    },
    { type: "separator" },
    { role: "quit", label: "MotionCue 종료" }
  ]);

  tray.setToolTip(`${appDisplayName()} · ${config.overlayEnabled ? "Dots 켜짐" : "Dots 꺼짐"}`);
  tray.setContextMenu(contextMenu);
}

function createTray() {
  if (tray) {
    updateTrayMenu();
    return;
  }

  const icon = nativeImage.createFromPath(trayIconPath());
  if (isMac()) {
    icon.setTemplateImage(true);
  }
  tray = new Tray(icon);
  tray.on("click", () => {
    applyConfig({ overlayEnabled: !config.overlayEnabled });
  });
  updateTrayMenu();
}

function createOverlayWindow() {
  const display = screen.getPrimaryDisplay();
  overlayWindow = new BrowserWindow({
    x: display.bounds.x,
    y: display.bounds.y,
    width: display.bounds.width,
    height: display.bounds.height,
    frame: false,
    transparent: true,
    resizable: false,
    movable: false,
    focusable: false,
    skipTaskbar: true,
    fullscreenable: false,
    hasShadow: false,
    alwaysOnTop: true,
    backgroundColor: "#00000000",
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false
    }
  });

  if (isMac()) {
    overlayWindow.setAlwaysOnTop(true, "screen-saver");
    overlayWindow.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  } else {
    overlayWindow.setAlwaysOnTop(true);
  }
  overlayWindow.setIgnoreMouseEvents(true, { forward: true });
  overlayWindow.loadFile(path.join(__dirname, "overlay.html"));
  overlayWindow.once("ready-to-show", () => {
    if (config.overlayEnabled) {
      overlayWindow.showInactive();
    }
  });
  overlayWindow.on("closed", () => {
    overlayWindow = null;
  });
}

function resizeOverlay() {
  if (!overlayWindow) {
    return;
  }
  const display = screen.getPrimaryDisplay();
  overlayWindow.setBounds(display.bounds);
}

function broadcastToRenderers(channel, payload) {
  for (const target of [controlWindow, overlayWindow]) {
    if (target && !target.isDestroyed()) {
      target.webContents.send(channel, payload);
    }
  }
}

function statusInfo() {
  const ageMs = Date.now() - vector.receivedAt;
  return {
    connectedSensors,
    sensorActive: connectedSensors > 0 && ageMs < 2500,
    simulationEnabled: config.simulationEnabled,
    vectorAgeMs: ageMs,
    source: vector.source
  };
}

function broadcastStatus() {
  broadcastToRenderers("status", statusInfo());
}

function broadcastMotion() {
  broadcastToRenderers("motion", {
    raw: latestRaw,
    vector,
    config,
    status: statusInfo()
  });
}

async function applyConfig(nextConfig) {
  const previousPlatform = config.sensorPlatform;
  config = { ...config, ...nextConfig };
  saveConfig();

  if (overlayWindow && !overlayWindow.isDestroyed()) {
    if (config.overlayEnabled) {
      overlayWindow.showInactive();
    } else {
      overlayWindow.hide();
    }
  }

  updateTrayMenu();
  broadcastToRenderers("config", config);
  broadcastStatus();
  broadcastMotion();

  if (nextConfig.sensorPlatform && nextConfig.sensorPlatform !== previousPlatform) {
    await refreshBridgeState();
  }
}

function startSimulator() {
  simulatorTimer = setInterval(() => {
    const sensorRecentlyActive = connectedSensors > 0 && Date.now() - latestRaw.receivedAt < 1800;
    if (!config.simulationEnabled || sensorRecentlyActive) {
      return;
    }

    simulatorPhase += 0.035;
    const raw = {
      lateral: Math.sin(simulatorPhase * 0.9) * 0.36 + Math.sin(simulatorPhase * 2.1) * 0.08,
      longitudinal: Math.cos(simulatorPhase * 0.7) * 0.24,
      z: 0,
      source: "simulator",
      receivedAt: Date.now()
    };
    raw.x = raw.lateral;
    raw.y = raw.longitudinal;
    latestRaw = raw;
    updateMotionVector(raw);
  }, 33);
}

function registerIpc() {
  ipcMain.handle("get-initial-state", async () => ({
    config,
    bridge: await bridgeInfo(),
    status: statusInfo(),
    motion: { raw: latestRaw, vector }
  }));

  ipcMain.handle("set-config", async (_event, nextConfig) => {
    await applyConfig(nextConfig || {});
    return config;
  });

  ipcMain.handle("calibrate", () => {
    return calibrateCurrentMotion();
  });

  ipcMain.handle("open-sensor-url", (_event, url) => {
    openSensorUrl(url);
  });

  ipcMain.handle("refresh-bridge", async () => {
    return refreshBridgeState();
  });

  ipcMain.handle("show-overlay", async () => {
    await applyConfig({ overlayEnabled: true });
  });

  ipcMain.handle("hide-overlay", async () => {
    await applyConfig({ overlayEnabled: false });
  });
}

function buildMenu() {
  const template = [
    {
      label: appDisplayName(),
      submenu: [
        { role: "about" },
        { type: "separator" },
        {
          label: "Dots 켜기/끄기",
          accelerator: "CommandOrControl+Shift+M",
          click: () => applyConfig({ overlayEnabled: !config.overlayEnabled })
        },
        {
          label: "현재 자세 보정",
          accelerator: "CommandOrControl+Shift+C",
          click: calibrateCurrentMotion
        },
        { type: "separator" },
        { role: "quit" }
      ]
    },
    {
      label: "View",
      submenu: [
        { role: "reload" },
        { role: "toggleDevTools" },
        { type: "separator" },
        { role: "resetZoom" },
        { role: "zoomIn" },
        { role: "zoomOut" }
      ]
    }
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

app.whenReady().then(async () => {
  loadConfig();
  if (isMac()) {
    app.dock.setIcon(appIconPath());
  }
  registerIpc();
  buildMenu();
  createTray();
  await startSensorServer();
  createOverlayWindow();
  createControlWindow();
  startSimulator();

  screen.on("display-metrics-changed", resizeOverlay);
  screen.on("display-added", resizeOverlay);
  screen.on("display-removed", resizeOverlay);

  app.on("activate", () => {
    if (!controlWindow) {
      createControlWindow();
    }
  });
});

app.on("window-all-closed", () => {
  app.quit();
});

app.on("before-quit", () => {
  isQuitting = true;
  if (tray) {
    tray.destroy();
    tray = null;
  }
  closeRuntime();
  closeOverlayWindow();
});
