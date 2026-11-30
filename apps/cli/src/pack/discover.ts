import { lstat, readdir, stat } from "node:fs/promises";
import path from "node:path";

export interface DiscoveredEntry {
  /** Absolute file path on disk. */
  source: string;
  /** POSIX-style path relative to inputDir (e.g. "a/cat.png"). */
  relativePath: string;
  /** POSIX-style directory key relative to inputDir ("" for root). */
  dirKey: string;
  /** File basename on disk. */
  name: string;
  /** File size in bytes from stat. */
  byteSize: number;
  /** Non-null when this path is skipped before classification (e.g. duplicate hard link, empty stem). */
  preSkipCode?: "duplicate" | "ignored-name";
}

export interface DiscoveryResult {
  inputDir: string;
  candidates: DiscoveredEntry[];
  truncatedDepth: number;
}

export interface DiscoverOptions {
  recursive?: boolean;
  maxDepth?: number;
}

function toPosixRelative(rel: string): string {
  return rel.split(path.sep).join("/");
}

function compareByteWise(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function hasEmptyStem(fileName: string): boolean {
  const dot = fileName.lastIndexOf(".");
  return dot === 0;
}

/**
 * Walks `inputDir` using directory entries without loading file bytes.
 * Skips hidden files/folders (starting with `.`), all symlinks/junctions, and
 * non-regular files. Returns candidates sorted deterministically by relative path.
 */
export async function discoverPackCandidates(
  inputDir: string,
  options: DiscoverOptions = {}
): Promise<DiscoveryResult> {
  const recursive = Boolean(options.recursive);
  const maxDepth = recursive ? (options.maxDepth ?? 4) : 0;
  const raw: DiscoveredEntry[] = [];
  const seenInodes = new Set<string>();
  let truncatedDepth = 0;

  async function walk(currentDir: string, depth: number): Promise<void> {
    const dirents = await readdir(currentDir, { withFileTypes: true });
    // Sort names deterministically before inode deduplication so first path wins consistently.
    dirents.sort((a, b) => compareByteWise(a.name, b.name));

    for (const dirent of dirents) {
      if (dirent.name.startsWith(".")) {
        if (!dirent.isDirectory() && !dirent.isSymbolicLink() && hasEmptyStem(dirent.name)) {
          // Hidden dotfile with empty stem (e.g. ".png") is ignored silently like other dotfiles.
        }
        continue;
      }
      if (dirent.isSymbolicLink()) {
        continue;
      }

      const fullPath = path.join(currentDir, dirent.name);
      if (dirent.isDirectory()) {
        if (recursive && depth < maxDepth) {
          await walk(fullPath, depth + 1);
        } else if (recursive && depth >= maxDepth) {
          truncatedDepth += await countRegularFilesBeyondDepth(fullPath);
        }
        continue;
      }

      if (!dirent.isFile()) {
        continue;
      }

      // Re-verify via lstat so junctions/special files are never misclassified.
      let info;
      try {
        info = await lstat(fullPath);
      } catch {
        continue;
      }
      if (info.isSymbolicLink() || !info.isFile()) {
        continue;
      }

      const rel = toPosixRelative(path.relative(inputDir, fullPath));
      const slash = rel.lastIndexOf("/");
      const dirKey = slash === -1 ? "" : rel.slice(0, slash);

      let preSkipCode: DiscoveredEntry["preSkipCode"];
      if (info.ino > 0) {
        const inodeKey = `${info.dev}:${info.ino}`;
        if (seenInodes.has(inodeKey)) {
          preSkipCode = "duplicate";
        } else {
          seenInodes.add(inodeKey);
        }
      }

      raw.push({
        source: fullPath,
        relativePath: rel,
        dirKey,
        name: dirent.name,
        byteSize: info.size,
        ...(preSkipCode ? { preSkipCode } : {})
      });
    }
  }

  async function countRegularFilesBeyondDepth(dir: string): Promise<number> {
    let count = 0;
    let dirents;
    try {
      dirents = await readdir(dir, { withFileTypes: true });
    } catch {
      return 0;
    }
    for (const dirent of dirents) {
      if (dirent.name.startsWith(".") || dirent.isSymbolicLink()) continue;
      const fullPath = path.join(dir, dirent.name);
      if (dirent.isDirectory()) {
        count += await countRegularFilesBeyondDepth(fullPath);
      } else if (dirent.isFile()) {
        try {
          const info = await stat(fullPath);
          if (info.isFile()) count += 1;
        } catch {
          // Ignore unreadable entries during depth counting
        }
      }
    }
    return count;
  }

  await walk(inputDir, 0);
  raw.sort((a, b) => compareByteWise(a.relativePath, b.relativePath));

  return {
    inputDir,
    candidates: raw,
    truncatedDepth
  };
}
