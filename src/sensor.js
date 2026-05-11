const startButton = document.querySelector("#start");
const statusBox = document.querySelector("#status");
const intro = document.querySelector("#intro");
const profileLink = document.querySelector("#profileLink");
const readout = {
  x: document.querySelector("#x"),
  y: document.querySelector("#y"),
  z: document.querySelector("#z")
};
const secureHint = document.querySelector("#secureHint");

let socket;
let lastSentAt = 0;
let wakeLock;
const userAgent = navigator.userAgent || "";
const isAndroid = /Android/i.test(userAgent);
const isIPhone = /iPhone|iPad|iPod/i.test(userAgent);

if (intro) {
  intro.textContent = isAndroid
    ? "Android 폰을 차량과 함께 움직이는 안정적인 위치에 두고 센서를 시작하세요. 이 페이지는 같은 로컬 네트워크의 Windows 노트북 앱으로만 움직임을 보냅니다."
    : "휴대폰을 차량과 함께 움직이는 안정적인 위치에 두고 센서를 시작하세요. 이 페이지는 같은 로컬 네트워크의 노트북 앱으로만 움직임을 보냅니다.";
}

if (profileLink) {
  if (isIPhone) {
    profileLink.href = "/motioncue-ca.mobileconfig";
    profileLink.textContent = "HTTPS 프로필 설치";
  } else {
    profileLink.href = "/motioncue-ca.cer";
    profileLink.textContent = "HTTPS 인증서 설치";
  }
}

if (!window.isSecureContext && secureHint) {
  secureHint.hidden = false;
  setStatus("먼저 HTTPS 인증서 또는 프로필을 설치하고 신뢰한 뒤, https 센서 QR을 다시 열어주세요.");
}

function setStatus(message) {
  statusBox.textContent = message;
}

function connectSocket() {
  const protocol = location.protocol === "https:" ? "wss:" : "ws:";
  socket = new WebSocket(`${protocol}//${location.host}`);

  socket.addEventListener("open", () => {
    setStatus("노트북에 연결되었습니다. 움직임을 기다리는 중입니다.");
  });

  socket.addEventListener("close", () => {
    setStatus("연결이 끊겼습니다. 다시 연결 중입니다.");
    setTimeout(connectSocket, 800);
  });

  socket.addEventListener("error", () => {
    setStatus("연결 오류입니다. 휴대폰과 노트북이 같은 네트워크에 있는지 확인하세요.");
  });
}

async function keepScreenAwake() {
  if (!("wakeLock" in navigator)) {
    return;
  }

  try {
    wakeLock = await navigator.wakeLock.request("screen");
  } catch {
    wakeLock = null;
  }
}

function motionVector(source) {
  return {
    x: Number(source?.x || 0),
    y: Number(source?.y || 0),
    z: Number(source?.z || 0)
  };
}

async function requestMotionPermission() {
  if (typeof DeviceMotionEvent === "undefined") {
    throw new Error("이 브라우저에서는 DeviceMotion을 사용할 수 없습니다.");
  }

  if (typeof DeviceMotionEvent.requestPermission === "function") {
    const permission = await DeviceMotionEvent.requestPermission();
    if (permission !== "granted") {
      throw new Error("모션 권한이 허용되지 않았습니다.");
    }
  }
}

function sendMotion(event) {
  const now = performance.now();
  if (now - lastSentAt < 33) {
    return;
  }
  lastSentAt = now;

  const payload = {
    type: "motion",
    interval: event.interval,
    acceleration: motionVector(event.acceleration),
    accelerationIncludingGravity: motionVector(event.accelerationIncludingGravity),
    rotationRate: {
      alpha: Number(event.rotationRate?.alpha || 0),
      beta: Number(event.rotationRate?.beta || 0),
      gamma: Number(event.rotationRate?.gamma || 0)
    },
    sentAt: Date.now()
  };

  const values = payload.acceleration || payload.accelerationIncludingGravity || {};
  readout.x.textContent = Number(values.x || 0).toFixed(2);
  readout.y.textContent = Number(values.y || 0).toFixed(2);
  readout.z.textContent = Number(values.z || 0).toFixed(2);

  if (socket && socket.readyState === WebSocket.OPEN) {
    socket.send(JSON.stringify(payload));
    setStatus("노트북으로 모션 데이터를 보내는 중입니다.");
  }
}

startButton.addEventListener("click", async () => {
  try {
    await requestMotionPermission();
    await keepScreenAwake();
    connectSocket();
    window.addEventListener("devicemotion", sendMotion, { passive: true });
    startButton.disabled = true;
    startButton.textContent = "센서 실행 중";
  } catch (error) {
    if (!window.isSecureContext) {
      setStatus("신뢰된 HTTPS 페이지가 아니라서 모션 권한이 차단되었습니다.");
      return;
    }
    const permissionHint = isAndroid
      ? "Android 브라우저의 모션 센서 권한과 사이트 권한을 확인하세요."
      : "iPhone 설정 > Safari > 모션 및 방향 접근을 확인하세요.";
    setStatus(`${error.message} ${permissionHint}`);
  }
});

document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible" && startButton.disabled) {
    keepScreenAwake();
  }
});
