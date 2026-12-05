// =============================================================================
// app/api/auto-index/route.ts — статус автоиндексации для вкладки «Авто».
// GET -> { enabled, running, watchedPaths, pendingChanges, debounceMs,
//          lastTriggeredAt, error }
//
// Сам вотчер живёт в lib/watcher.ts (стартует из instrumentation.ts),
// а включение/выключение и пауза меняются через обычный PUT /api/config.
// =============================================================================

import { NextResponse } from "next/server";
import { getAutoIndexStatus } from "@/lib/watcher";

export const dynamic = "force-dynamic";

export async function GET() {
  return NextResponse.json(getAutoIndexStatus());
}
