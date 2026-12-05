// =============================================================================
// app/api/index/route.ts — запуск индексации (POST).
// Индексация фоновая: сразу возвращаем статус, прогресс смотрим в /api/index/status.
// =============================================================================

import { NextResponse } from "next/server";
import { loadConfig } from "@/lib/config";
import { startIndexJob } from "@/lib/job";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const body = (await req.json().catch(() => ({}))) as {
    fullRebuild?: boolean;
    cleanOpenCode?: boolean;
  };
  const config = await loadConfig();

  if (!config.sources.length) {
    return NextResponse.json(
      { error: "Не выбрана ни одна папка. Добавь источник на вкладке «Папки»." },
      { status: 400 },
    );
  }

  const fullRebuild = Boolean(body.fullRebuild);
  // Чистка кэша opencode имеет смысл только при полной пересборке.
  const cleanOpenCode = fullRebuild && Boolean(body.cleanOpenCode);
  const result = startIndexJob(config, { fullRebuild, cleanOpenCode });
  if (!result.started) {
    return NextResponse.json({ error: result.error }, { status: 409 });
  }
  return NextResponse.json({ started: true, fullRebuild, cleanOpenCode });
}
