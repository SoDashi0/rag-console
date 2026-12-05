// =============================================================================
// app/api/index/status/route.ts — опрос прогресса индексации (GET).
// UI дергает этот роут раз в полторы секунды, пока задача running.
// =============================================================================

import { NextResponse } from "next/server";
import { getJob } from "@/lib/job";

export const dynamic = "force-dynamic";

export async function GET() {
  const job = getJob();
  return NextResponse.json({
    status: job.status,
    phase: job.phase,
    current: job.current,
    filesDone: job.filesDone,
    filesTotal: job.filesTotal,
    chunksIndexed: job.chunksIndexed,
    log: job.log.slice(-120), // последние строки лога для «терминала» в UI
    report: job.report ?? null,
    error: job.error ?? null,
    startedAt: job.startedAt ?? null,
    finishedAt: job.finishedAt ?? null,
  });
}
