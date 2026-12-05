// =============================================================================
// app/api/opencode-cleanup/route.ts — что лежит в папках кэша OpenCodeRAG.
// GET -> { enabled, targets: [{ path, exists, files, bytes, error? }] }
//
// Нужен предупреждению на вкладке «Индексация»: перед удалением показываем
// честно, какие папки и сколько в них файлов/мегабайт. Само удаление запускает
// POST /api/index { fullRebuild: true, cleanOpenCode: true }.
// =============================================================================

import { NextResponse } from "next/server";
import { loadConfig } from "@/lib/config";
import { inspectCleanupTargets } from "@/lib/opencode-cleanup";

export const dynamic = "force-dynamic";

export async function GET() {
  const config = await loadConfig();
  const targets = await inspectCleanupTargets(config.opencodeCleanup.paths);
  return NextResponse.json({
    enabled: config.opencodeCleanup.enabled,
    targets,
  });
}
