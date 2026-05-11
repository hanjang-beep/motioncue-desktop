const { spawnSync } = require("child_process");

const target = process.argv[2];
const cli = process.platform === "win32" ? "npx.cmd" : "npx";
const args = ["electron-builder", "--config", "electron-builder.config.cjs"];

if (target === "mac") {
  args.push("--mac");
} else if (target === "win") {
  args.push("--win");
  args.push("--x64");
}

const result = spawnSync(cli, args, {
  stdio: "inherit",
  env: {
    ...process.env,
    MOTIONCUE_TARGET: target || process.env.MOTIONCUE_TARGET || process.platform
  }
});

if (result.error) {
  throw result.error;
}

process.exit(result.status ?? 0);
