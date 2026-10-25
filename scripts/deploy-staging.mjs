import { spawn } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const vercelJs = resolve(root, "node_modules/vercel/dist/vc.js");
const secretKeys = new Set(["SUPABASE_SERVICE_ROLE_KEY", "BASIC_AUTH_PASS", "GEMINI_API_KEY"]);
const requiredKeys = [
  "NEXT_PUBLIC_SUPABASE_URL",
  "NEXT_PUBLIC_SUPABASE_ANON_KEY",
  "SUPABASE_SERVICE_ROLE_KEY",
  "ENABLE_BASIC_AUTH",
  "BASIC_AUTH_USER",
  "BASIC_AUTH_PASS",
];

function parseEnv(text) {
  const values = new Map();
  for (const line of text.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const separator = trimmed.indexOf("=");
    if (separator <= 0) continue;
    const key = trimmed.slice(0, separator).trim();
    let value = trimmed.slice(separator + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) continue;
    values.set(key, value);
  }
  return values;
}

const env = parseEnv(readFileSync(resolve(root, ".env.local"), "utf8"));
const missing = requiredKeys.filter((key) => !env.get(key));
if (missing.length > 0) {
  console.error(`次の値が .env.local にありません: ${missing.join(", ")}`);
  process.exit(1);
}

const skipKeys = new Set(["VERCEL_OIDC_TOKEN"]);
const synced = [...env.entries()].filter(([key, value]) => value !== "" && !skipKeys.has(key));

function redact(text) {
  let output = text;
  for (const value of env.values()) {
    if (value.length >= 6) output = output.split(value).join("[redacted]");
  }
  return output;
}

function run(args) {
  return new Promise((resolvePromise, reject) => {
    const child = spawn(process.execPath, [vercelJs, ...args], {
      cwd: root,
      shell: false,
      stdio: ["ignore", "pipe", "pipe"],
      env: { ...process.env, VERCEL_TELEMETRY_DISABLED: "1" },
    });
    let output = "";
    const onData = (chunk) => {
      const text = chunk.toString();
      output += text;
      process.stdout.write(redact(text));
    };
    child.stdout.on("data", onData);
    child.stderr.on("data", onData);
    child.on("error", reject);
    child.on("exit", (code) => {
      if (code === 0) resolvePromise(output);
      else reject(new Error(`vercel ${args[0] ?? ""} が失敗しました (exit ${code})`));
    });
  });
}

function deploymentUrl(output) {
  const lines = output
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  for (let index = lines.length - 1; index >= 0; index -= 1) {
    if (!lines[index].startsWith("{")) continue;
    try {
      const parsed = JSON.parse(lines[index]);
      const url = parsed.url || parsed.deployment?.url;
      if (typeof url === "string" && url.length > 0) {
        return url.startsWith("http") ? url : `https://${url}`;
      }
    } catch {
      // ログ行は JSON ではない。
    }
  }
  const matches = [...output.matchAll(/https:\/\/[a-z0-9.-]+\.vercel\.app/gi)];
  return matches.at(-1)?.[0] ?? "";
}

async function loggedIn() {
  try {
    await run(["whoami"]);
    return true;
  } catch {
    return false;
  }
}

console.log(`Vercel へ同期する設定: ${synced.map(([key]) => key).join(", ")}`);

let output;
if (await loggedIn()) {
  if (!existsSync(resolve(root, ".vercel/project.json"))) {
    await run(["link", "--yes", "--project", "bakupaku"]);
  }
  for (const [key, value] of synced) {
    await run([
      "env",
      "add",
      key,
      "--environment",
      "preview,production",
      secretKeys.has(key) ? "--sensitive" : "--no-sensitive",
      "--value",
      value,
      "--yes",
      "--force",
    ]);
  }
  output = await run([
    "deploy",
    "--yes",
    "--create-if-missing",
    "--project",
    "bakupaku",
    "--prod",
    "--archive",
    "tgz",
    "--json",
  ]);
} else {
  console.log("Vercel に未ログインのため、環境変数をこのデプロイへ直接載せて一時ステージング URL を発行します。");
  const inline = synced.flatMap(([key, value]) => ["--build-env", `${key}=${value}`, "--env", `${key}=${value}`]);
  output = await run(["deploy", "--temporary", "--yes", "--archive", "tgz", "--json", ...inline]);
}

const url = deploymentUrl(output);
if (!url) {
  console.error("デプロイ出力からステージング URL を読めませんでした。");
  process.exit(1);
}

function lastStatus(output) {
  const matches = [...output.matchAll(/HTTP\/\d(?:\.\d)?\s+(\d+)/g)];
  return matches.at(-1)?.[1] ?? "";
}

const token = Buffer.from(`${env.get("BASIC_AUTH_USER")}:${env.get("BASIC_AUTH_PASS")}`).toString("base64");
const curlArgs = ["curl", url, "--deployment", url, "--yes", "--", "--ssl-no-revoke", "-sS", "-D", "-", "-o", "NUL"];
const denied = await run(curlArgs);
const allowed = await run([...curlArgs, "-H", `Authorization: Basic ${token}`]);
const deniedStatus = lastStatus(denied);
const allowedStatus = lastStatus(allowed);
const realm = denied.match(/www-authenticate:\s*([^\r\n]+)/i)?.[1] ?? "";

console.log("\n固定 URL: https://bakupaku.vercel.app");
console.log(`この回のデプロイ: ${url}`);
console.log(`認証なし: ${deniedStatus} ${realm}`);
console.log(`認証あり: ${allowedStatus}`);
if (deniedStatus !== "401" || realm !== 'Basic realm="Secure Staging"' || Number(allowedStatus) >= 400) {
  process.exit(1);
}
