export type GeminiUsageSource =
  | "signboard_crawl"
  | "signboard_auto_ocr"
  | "admin_kanban"
  | "admin_report"
  | "user_report_approve"
  | "admin_import"
  | "classify_external";

const SOURCE_LABEL: Record<GeminiUsageSource, string> = {
  signboard_crawl: "看板巡回（看板判定）",
  signboard_auto_ocr: "看板OCR（保存後・自動）",
  admin_kanban: "看板読み取り（手動）",
  admin_report: "報告の再解析",
  user_report_approve: "ユーザー看板の承認",
  admin_import: "看板一括読み取り（管理）",
  classify_external: "外部取り込み（Gemini）",
};

export function geminiSourceLabel(source: string): string {
  return SOURCE_LABEL[source as GeminiUsageSource] ?? source;
}
