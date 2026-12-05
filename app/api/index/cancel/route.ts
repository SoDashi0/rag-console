// =============================================================================
// app/api/index/cancel/route.ts — мягкая остановка индексации (POST).
// Флаг проверяется между файлами: текущий файл дозагрузится, дальше — стоп.
// Прогресс при этом не теряется (манифест сохранён по последнему файлу).
// =============================================================================

import { NextResponse } from "next/server";
import { cancelJob } from "@/lib/job";

export const dynamic = "force-dynamic";

export async function POST() {
  const ok = cancelJob();
  return NextResponse.json({ cancelled: ok });
}
