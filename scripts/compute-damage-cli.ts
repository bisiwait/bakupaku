/**
 * Python や CI から被害額試算を呼ぶための CLI。
 * 標準入力: { "text": string, "trapTypes"?: TrapType[] }
 * 標準出力: { "damage": number }
 */
import { readFileSync } from "node:fs";
import { estimateDamageFromText } from "../src/lib/estimate-damage-from-text";
import { TRAP_TYPES, type TrapType } from "../src/lib/types";

function asTraps(value: unknown): TrapType[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const allowed = new Set<string>(TRAP_TYPES);
  return value.filter((item): item is TrapType => typeof item === "string" && allowed.has(item));
}

function main() {
  const raw = readFileSync(0, "utf8").trim();
  if (!raw) {
    process.stdout.write(JSON.stringify({ damage: 0 }));
    return;
  }
  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    process.stderr.write("invalid json\n");
    process.exitCode = 1;
    return;
  }
  const text = typeof body === "object" && body !== null && "text" in body ? String(body.text) : "";
  const trapTypes = typeof body === "object" && body !== null ? asTraps((body as { trapTypes?: unknown }).trapTypes) : undefined;
  const damage = estimateDamageFromText(text, trapTypes);
  process.stdout.write(JSON.stringify({ damage }));
}

main();
