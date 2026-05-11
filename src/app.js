const fields = {
  statusPill: document.querySelector("#statusPill"),
  qr: document.querySelector("#qr"),
  caQr: document.querySelector("#caQr"),
  qrEmpty: document.querySelector("#qrEmpty"),
  caQrEmpty: document.querySelector("#caQrEmpty"),
  bridgeHint: document.querySelector("#bridgeHint"),
  sensorUrl: document.querySelector("#sensorUrl"),
  caProfileUrl: document.querySelector("#caProfileUrl"),
  pairingSummary: document.querySelector("#pairingSummary"),
  pairingStepsTitle: document.querySelector("#pairingStepsTitle"),
  pairingStep1: document.querySelector("#pairingStep1"),
  pairingStep2: document.querySelector("#pairingStep2"),
  pairingStep3: document.querySelector("#pairingStep3"),
  pairingCardLabel: document.querySelector("#pairingCardLabel"),
  pairingUrlLabel: document.querySelector("#pairingUrlLabel"),
  sensorSummary: document.querySelector("#sensorSummary"),
  sensorFlowTitle: document.querySelector("#sensorFlowTitle"),
  sensorStep1: document.querySelector("#sensorStep1"),
  sensorStep2: document.querySelector("#sensorStep2"),
  sensorStep3: document.querySelector("#sensorStep3"),
  candidateList: document.querySelector("#candidateList"),
  refreshBridge: document.querySelector("#refreshBridge"),
  openProfile: document.querySelector("#openProfile"),
  openSensor: document.querySelector("#openSensor"),
  platformAndroid: document.querySelector("#platformAndroid"),
  platformIos: document.querySelector("#platformIos"),
  toggleOverlay: document.querySelector("#toggleOverlay"),
  calibrate: document.querySelector("#calibrate"),
  simulation: document.querySelector("#simulation"),
  sensitivity: document.querySelector("#sensitivity"),
  sensitivityValue: document.querySelector("#sensitivityValue"),
  dotCount: document.querySelector("#dotCount"),
  dotCountValue: document.querySelector("#dotCountValue"),
  dotSize: document.querySelector("#dotSize"),
  dotSizeValue: document.querySelector("#dotSizeValue"),
  opacity: document.querySelector("#opacity"),
  opacityValue: document.querySelector("#opacityValue"),
  pattern: document.querySelector("#pattern"),
  color: document.querySelector("#color"),
  telemetrySource: document.querySelector("#telemetrySource"),
  meterX: document.querySelector("#meterX"),
  meterY: document.querySelector("#meterY"),
  meterZ: document.querySelector("#meterZ"),
  slides: Array.from(document.querySelectorAll(".slide")),
  stepDots: Array.from(document.querySelectorAll(".step-dot")),
  prevStep: document.querySelector("#prevStep"),
  nextStep: document.querySelector("#nextStep"),
  stepProgress: document.querySelector("#stepProgress"),
  inlineNextButtons: Array.from(document.querySelectorAll("[data-next-step]"))
};

let config = {};
let currentBridge = {};
let activeStep = 0;

function sensorPlatform() {
  return config.sensorPlatform === "ios" ? "ios" : "android";
}

function renderPlatformCopy() {
  const ios = sensorPlatform() === "ios";

  fields.platformAndroid.classList.toggle("active", !ios);
  fields.platformIos.classList.toggle("active", ios);

  fields.pairingSummary.textContent = ios
    ? "첫 사용 때만 iPhone에 신뢰 프로필을 설치합니다."
    : "첫 사용 때만 Android 폰에 인증서(.cer)를 설치합니다.";
  fields.pairingStepsTitle.textContent = ios ? "iPhone에서 해야 할 일" : "Android에서 해야 할 일";
  fields.pairingStep1.innerHTML = ios
    ? "QR 또는 주소로 <b>프로필</b>을 열고 설치를 진행합니다."
    : "QR 또는 주소로 <b>인증서(.cer)</b>를 열어 설치합니다.";
  fields.pairingStep2.innerHTML = ios
    ? "<b>설정 > 일반 > VPN 및 기기 관리</b>에서 프로필을 설치하고 완료합니다."
    : "보안 설정에서 <b>MotionCue Local CA</b> 인증서를 신뢰합니다.";
  fields.pairingStep3.innerHTML = ios
    ? "<b>설정 > 일반 > 정보 > 인증서 신뢰 설정</b>에서 MotionCue Local CA를 신뢰한 뒤 센서 QR을 다시 엽니다."
    : "설치가 끝나면 센서 QR을 다시 열어 연결합니다.";
  fields.pairingCardLabel.textContent = ios ? "프로필" : "인증서";
  fields.openProfile.textContent = ios ? "프로필 열기" : "인증서 열기";
  fields.pairingUrlLabel.textContent = ios ? "프로필 주소" : "인증서 주소";

  fields.sensorSummary.textContent = ios
    ? "센서 QR을 스캔한 뒤 iPhone Safari에서 모션 센서를 시작합니다."
    : "센서 QR을 스캔한 뒤 Android 브라우저에서 모션 센서를 시작합니다.";
  fields.sensorFlowTitle.textContent = ios ? "iPhone QR 접속 후 진행" : "Android QR 접속 후 진행";
  fields.sensorStep1.innerHTML = ios
    ? "QR 접속 후 <b>연결된 네트워크가 비공개가 아님</b> 창이 뜨면 <b>세부사항 보기</b>를 누릅니다."
    : "QR 접속 후 센서 페이지를 열고, 필요하면 <b>이 사이트를 계속 사용</b> 또는 유사한 보안 예외를 허용합니다.";
  fields.sensorStep2.innerHTML = ios
    ? "이어서 <b>이 웹사이트 방문</b>을 눌러 센서 페이지를 엽니다."
    : "브라우저의 <b>모션 센서</b> 또는 <b>동작 및 방향</b> 권한이 뜨면 허용합니다.";
  fields.sensorStep3.innerHTML = "접속이 완료되면 <b>모션 센서 시작</b>을 누릅니다.";
}

function setControlValues(nextConfig) {
  config = { ...config, ...nextConfig };
  fields.simulation.checked = Boolean(config.simulationEnabled);
  fields.sensitivity.value = config.sensitivity;
  fields.sensitivityValue.value = config.sensitivity;
  fields.dotCount.value = config.dotCount;
  fields.dotCountValue.value = config.dotCount;
  fields.dotSize.value = config.dotSize;
  fields.dotSizeValue.value = config.dotSize;
  fields.opacity.value = config.opacity;
  fields.opacityValue.value = `${Math.round(config.opacity * 100)}%`;
  fields.pattern.value = config.pattern;
  fields.color.value = config.color;
  fields.toggleOverlay.textContent = config.overlayEnabled ? "오버레이 숨기기" : "오버레이 보이기";
  renderPlatformCopy();
}

function updateStatus(status) {
  const live = status.sensorActive;
  fields.statusPill.textContent = live ? "센서 연결됨" : status.simulationEnabled ? "시뮬레이션" : "대기 중";
  fields.statusPill.classList.toggle("live", live);
}

function updateTelemetry(motion) {
  const vector = motion.vector || { x: 0, y: 0, z: 0, source: "unknown" };
  fields.meterX.textContent = vector.x.toFixed(2);
  fields.meterY.textContent = vector.y.toFixed(2);
  fields.meterZ.textContent = vector.z.toFixed(2);
  const source = vector.source === "phone" ? "휴대폰 센서" : "시뮬레이션";
  fields.telemetrySource.textContent = `${source} · 움직임 강도 ${vector.magnitude.toFixed(2)}`;
  if (motion.config) {
    setControlValues(motion.config);
  }
  if (motion.status) {
    updateStatus(motion.status);
  }
}

function setActiveStep(step) {
  activeStep = Math.max(0, Math.min(fields.slides.length - 1, step));

  fields.slides.forEach((slide, index) => {
    slide.classList.toggle("active", index === activeStep);
  });

  fields.stepDots.forEach((dot, index) => {
    dot.classList.toggle("active", index === activeStep);
  });

  fields.prevStep.disabled = activeStep === 0;
  fields.nextStep.textContent = activeStep === fields.slides.length - 1 ? "완료" : "다음";
  fields.stepProgress.style.width = `${((activeStep + 1) / fields.slides.length) * 100}%`;
}

function bridgeHint(mode) {
  const ios = sensorPlatform() === "ios";
  if (mode === "certificate-error") {
    return ios
      ? "HTTPS 프로필을 준비하지 못했습니다. 앱을 다시 실행한 뒤 프로필 QR을 다시 열어보세요."
      : "HTTPS 인증서를 준비하지 못했습니다. 앱을 다시 실행한 뒤 인증서 QR을 다시 열어보세요.";
  }
  if (mode === "phone-hotspot") {
    return ios
      ? "iPhone 핫스팟 또는 동일 네트워크를 감지했습니다. 프로필 설치 후 센서 QR을 스캔하세요."
      : "휴대폰 핫스팟 대역을 감지했습니다. QR을 스캔한 뒤 센서를 시작하세요.";
  }
  if (mode === "ipv6-hotspot") {
    return ios
      ? "현재 iPhone 네트워크가 IPv6 중심으로 보입니다. 긴 QR 주소가 정상일 수 있으니 프로필 설치 후 연결하세요."
      : "현재 핫스팟/셀룰러 네트워크가 IPv6 중심으로 보입니다. QR이 긴 IPv6 주소를 사용합니다.";
  }
  if (mode === "wifi") {
    return ios
      ? "같은 Wi-Fi에 연결된 iPhone에서 프로필 설치 후 센서 QR을 스캔하세요."
      : "같은 Wi-Fi에 연결된 휴대폰에서 QR을 스캔하세요.";
  }
  return ios
    ? "QR이 안 열리면 아래 후보 주소를 하나씩 시도하거나, iPhone과 Windows 노트북을 같은 네트워크에 다시 연결한 뒤 새로고침을 누르세요."
    : "QR이 안 열리면 아래 후보 주소를 하나씩 시도하거나 노트북을 휴대폰 핫스팟에 다시 연결한 뒤 새로고침을 누르세요.";
}

function renderBridge(bridge) {
  currentBridge = bridge;
  const ios = sensorPlatform() === "ios";
  const pairingEmptyText = ios
    ? "프로필 QR을 준비하는 중입니다.\n네트워크 새로고침을 눌러보세요."
    : "인증서 QR을 준비하는 중입니다.\n네트워크 새로고침을 눌러보세요.";
  const sensorEmptyText = "센서 QR을 준비하는 중입니다.\n네트워크 새로고침을 눌러보세요.";

  if (bridge.qr) {
    fields.qr.src = bridge.qr;
    fields.qr.hidden = false;
    fields.qrEmpty.hidden = true;
  } else {
    fields.qr.removeAttribute("src");
    fields.qr.hidden = true;
    fields.qrEmpty.hidden = false;
    fields.qrEmpty.textContent = sensorEmptyText;
  }

  if (bridge.caQr) {
    fields.caQr.src = bridge.caQr;
    fields.caQr.hidden = false;
    fields.caQrEmpty.hidden = true;
  } else {
    fields.caQr.removeAttribute("src");
    fields.caQr.hidden = true;
    fields.caQrEmpty.hidden = false;
    fields.caQrEmpty.textContent = pairingEmptyText;
  }

  fields.sensorUrl.value = bridge.url || "";
  fields.caProfileUrl.value = bridge.pairingUrl || "";
  fields.bridgeHint.textContent = bridgeHint(bridge.mode);
  fields.openSensor.disabled = !bridge.url;
  fields.openProfile.disabled = !bridge.pairingUrl;
  fields.candidateList.replaceChildren();

  for (const candidate of bridge.candidates || []) {
    const row = document.createElement("div");
    row.className = "candidate";
    const candidateUrl = bridge.secureAvailable ? candidate.url : candidate.httpUrl;

    const copy = document.createElement("div");
    const title = document.createElement("strong");
    title.textContent = `${candidate.label} · ${candidate.interface} · ${candidate.family}`;
    const url = document.createElement("span");
    url.textContent = candidateUrl;
    copy.append(title, url);

    const button = document.createElement("button");
    button.type = "button";
    button.textContent = "열기";
    button.addEventListener("click", () => {
      window.motionCue.openSensorUrl(candidateUrl);
    });

    row.append(copy, button);
    fields.candidateList.append(row);
  }
}

function bindRange(input, output, configKey, formatter = (value) => value) {
  input.addEventListener("input", () => {
    const value = Number(input.value);
    output.value = formatter(value);
    window.motionCue.setConfig({ [configKey]: value });
  });
}

function bindControls() {
  fields.stepDots.forEach((dot) => {
    dot.addEventListener("click", () => {
      setActiveStep(Number(dot.dataset.stepTarget));
    });
  });

  fields.prevStep.addEventListener("click", () => {
    setActiveStep(activeStep - 1);
  });

  fields.nextStep.addEventListener("click", () => {
    setActiveStep(activeStep === fields.slides.length - 1 ? 0 : activeStep + 1);
  });

  fields.inlineNextButtons.forEach((button) => {
    button.addEventListener("click", () => {
      setActiveStep(activeStep + 1);
    });
  });

  fields.openSensor.addEventListener("click", () => {
    window.motionCue.openSensorUrl(currentBridge.url);
  });

  fields.openProfile.addEventListener("click", () => {
      window.motionCue.openSensorUrl(currentBridge.pairingUrl || currentBridge.caProfileUrl || currentBridge.caCerUrl);
  });

  fields.refreshBridge.addEventListener("click", async () => {
    fields.refreshBridge.disabled = true;
    try {
      renderBridge(await window.motionCue.refreshBridge());
    } finally {
      fields.refreshBridge.disabled = false;
    }
  });

  fields.platformAndroid.addEventListener("click", async () => {
    await window.motionCue.setConfig({ sensorPlatform: "android" });
  });

  fields.platformIos.addEventListener("click", async () => {
    await window.motionCue.setConfig({ sensorPlatform: "ios" });
  });

  fields.toggleOverlay.addEventListener("click", async () => {
    await window.motionCue.setConfig({ overlayEnabled: !config.overlayEnabled });
  });

  fields.calibrate.addEventListener("click", () => {
    window.motionCue.calibrate();
  });

  fields.simulation.addEventListener("change", () => {
    window.motionCue.setConfig({ simulationEnabled: fields.simulation.checked });
  });

  bindRange(fields.sensitivity, fields.sensitivityValue, "sensitivity");
  bindRange(fields.dotCount, fields.dotCountValue, "dotCount");
  bindRange(fields.dotSize, fields.dotSizeValue, "dotSize");
  bindRange(fields.opacity, fields.opacityValue, "opacity", (value) => `${Math.round(value * 100)}%`);

  fields.pattern.addEventListener("change", () => {
    window.motionCue.setConfig({ pattern: fields.pattern.value });
  });

  fields.color.addEventListener("input", () => {
    window.motionCue.setConfig({ color: fields.color.value });
  });
}

async function boot() {
  bindControls();
  setActiveStep(0);
  const state = await window.motionCue.getInitialState();
  setControlValues(state.config);
  updateStatus(state.status);
  updateTelemetry({ ...state.motion, config: state.config, status: state.status });
  renderBridge(state.bridge);

  window.motionCue.onConfig(setControlValues);
  window.motionCue.onStatus(updateStatus);
  window.motionCue.onMotion(updateTelemetry);
  window.motionCue.onBridge(renderBridge);
}

boot();
