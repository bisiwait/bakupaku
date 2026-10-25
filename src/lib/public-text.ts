const SLUR = /ぼったくり|ぼったく|詐欺|悪質|悪徳|極悪/g;

export function sanitizePublicText(value: string): string {
  return value.replace(SLUR, "").replace(/\s+/g, " ").trim();
}
