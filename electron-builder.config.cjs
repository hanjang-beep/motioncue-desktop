const target = process.env.MOTIONCUE_TARGET || process.platform;
const isWin = target === "win" || target === "win32";

module.exports = {
  appId: isWin ? "local.motioncue.windows" : "local.motioncue.mac",
  productName: isWin ? "MotionCue Windows" : "MotionCue Mac",
  files: [
    "assets/**/*",
    "src/**/*",
    "package.json"
  ],
  mac: {
    category: "public.app-category.healthcare-fitness",
    icon: "build/icon.icns",
    target: [
      "dmg",
      "zip"
    ]
  },
  win: {
    icon: "build/icon.ico",
    target: [
      "portable",
      "zip"
    ]
  }
};
