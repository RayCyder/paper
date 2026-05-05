import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const scriptDir = dirname(fileURLToPath(import.meta.url));
const projectRoot = resolve(scriptDir, "..");
const args = new Set(process.argv.slice(2));
const skipInstall = args.has("--skip-install");
const skipBuild = args.has("--skip-build");
const checkOnly = args.has("--check");
const npmCommand = process.platform === "win32" ? "npm.cmd" : "npm";

function run(command, commandArgs) {
  execFileSync(command, commandArgs, {
    cwd: projectRoot,
    stdio: "inherit"
  });
}

function readJson(path) {
  return JSON.parse(readFileSync(resolve(projectRoot, path), "utf8"));
}

function ensureNodeVersion() {
  const major = Number(process.versions.node.split(".")[0]);
  if (!Number.isFinite(major) || major < 20) {
    throw new Error(`Node.js >=20 is required, current version is ${process.version}`);
  }
}

function ensureManifest() {
  const pkg = readJson("package.json");
  const requiredDependencies = ["react", "react-dom", "vite", "typescript", "@vitejs/plugin-react"];
  const requiredDevDependencies = ["@types/react", "@types/react-dom"];
  const missing = [
    ...requiredDependencies.filter((name) => !pkg.dependencies?.[name]),
    ...requiredDevDependencies.filter((name) => !pkg.devDependencies?.[name])
  ];
  if (missing.length) {
    throw new Error(`Missing package.json dependencies: ${missing.join(", ")}`);
  }
  if (!existsSync(resolve(projectRoot, "package-lock.json"))) {
    throw new Error("package-lock.json is required for reproducible npm installs");
  }
}

function main() {
  ensureNodeVersion();
  ensureManifest();

  if (checkOnly) {
    console.log("Frontend setup checks passed.");
    return;
  }

  if (!skipInstall) {
    run(npmCommand, ["install"]);
  }

  if (!skipBuild) {
    run(npmCommand, ["run", "build"]);
  }
}

main();
