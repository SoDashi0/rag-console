// =============================================================================
// app/api/fs/route.ts — браузер файловой системы для выбора папок.
//
// Зачем: браузер физически не умеет отдавать веб-странице произвольный путь
// с диска (E:\TAVERN_LORE_FILE и т.п.). Поэтому навигацию по дискам делает
// сервер, а UI рисует список папок. Это локальный инструмент на твоей машине,
// поэтому отдельной «защиты» от просмотра дисков здесь не нужно и не делается.
// =============================================================================

import { NextResponse } from "next/server";
import { promises as fs } from "fs";
import path from "path";

export const dynamic = "force-dynamic";

const IS_WINDOWS = process.platform === "win32";

/** На Windows показываем все подключённые диски (C:\, E:\, ...). */
async function windowsDrives(): Promise<string[]> {
  const letters = "ABCDEFGHIJKLMNOPQRSTUVWXYZ".split("");
  const drives: string[] = [];
  await Promise.all(
    letters.map(async (letter) => {
      const root = `${letter}:\\`;
      try {
        await fs.access(root);
        drives.push(root);
      } catch {
        // Диска нет — молча пропускаем.
      }
    }),
  );
  return drives.sort();
}

export async function GET(req: Request) {
  const { searchParams } = new URL(req.url);
  const requested = searchParams.get("path") ?? "";

  try {
    // Без пути: отдаём «корни» — диски на Windows, "/" на Linux/macOS.
    if (!requested) {
      if (IS_WINDOWS) {
        const drives = await windowsDrives();
        return NextResponse.json({ path: "", parent: null, entries: [], drives });
      }
      const entries = await readDir("/");
      return NextResponse.json({ path: "/", parent: null, entries, drives: [] });
    }

    const dir = path.resolve(requested);
    const entries = await readDir(dir);
    const parent = path.dirname(dir) === dir ? null : path.dirname(dir);
    const drives = IS_WINDOWS && /^[A-Z]:\\?$/i.test(dir) ? await windowsDrives() : [];
    return NextResponse.json({ path: dir, parent, entries, drives });
  } catch (err) {
    return NextResponse.json(
      { error: `Не удалось открыть «${requested}»: ${(err as Error).message}` },
      { status: 400 },
    );
  }
}

/** Только папки, отсортированные по имени; ошибки доступа пропускаем. */
async function readDir(dir: string) {
  const items = await fs.readdir(dir, { withFileTypes: true });
  return items
    .filter((item) => item.isDirectory())
    .map((item) => ({
      name: item.name,
      path: path.join(dir, item.name),
    }))
    .sort((a, b) => a.name.localeCompare(b.name));
}
