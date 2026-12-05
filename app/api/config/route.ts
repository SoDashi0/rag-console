// =============================================================================
// app/api/config/route.ts — чтение и сохранение конфигурации.
// GET  -> маскированный конфиг (ключ API не уходит из сервера)
// PUT  -> merge присланного патча; apiKeyUpdate undefined = «ключ не трогать»
// =============================================================================

import { NextResponse } from "next/server";
import { loadConfig, saveConfig, mergeConfig, maskConfig } from "@/lib/config";

export const dynamic = "force-dynamic";

export async function GET() {
  const config = await loadConfig();
  return NextResponse.json(maskConfig(config));
}

export async function PUT(req: Request) {
  const patch = await req.json();
  const current = await loadConfig();
  const next = mergeConfig(current, patch);
  await saveConfig(next);
  return NextResponse.json(maskConfig(next));
}
