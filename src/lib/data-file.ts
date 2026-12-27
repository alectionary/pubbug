import { closeSync, openSync, readFileSync, readSync } from "node:fs";
import { join } from "node:path";

function fallbackDataPath(fileName: string): string | null {
  const dir = process.env.PUBBUG_DATA_DIR;
  return dir ? join(dir, fileName) : null;
}

export function readFallbackDataText(fileName: string, error: unknown): string {
  const fallback = fallbackDataPath(fileName);
  if ((error as NodeJS.ErrnoException | null)?.code === "ENOENT" && fallback) {
    return readFileSync(fallback, "utf8");
  }
  throw error;
}

export function readHeadFromDataFile(
  primaryPath: string,
  fileName: string,
  size: number,
): string | null {
  let fd: number | undefined;
  try {
    try {
      fd = openSync(primaryPath, "r");
    } catch (error) {
      const fallback = fallbackDataPath(fileName);
      if ((error as NodeJS.ErrnoException | null)?.code === "ENOENT" && fallback) {
        fd = openSync(fallback, "r");
      } else {
        throw error;
      }
    }
    const buf = Buffer.alloc(size);
    const bytes = readSync(fd, buf, 0, buf.length, 0);
    return buf.toString("utf8", 0, bytes);
  } catch {
    return null;
  } finally {
    if (fd !== undefined) closeSync(fd);
  }
}
