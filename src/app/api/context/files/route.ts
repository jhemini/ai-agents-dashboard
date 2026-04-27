import { NextRequest, NextResponse } from 'next/server';
import fs from 'fs';
import path from 'path';

const ALLOWED_EXTENSIONS = new Set(['.liquid', '.js', '.ts', '.tsx', '.css', '.scss', '.json', '.toml']);
const SKIP_DIRS = new Set(['node_modules', '.git', '.next', 'dist', 'build', '.turbo', 'coverage']);
// Patterns that indicate minified or auto-generated files to skip
const SKIP_FILE_PATTERNS = /\.(min\.js|min\.css|map)$/;
const MAX_FILE_BYTES = 12_000;   // 12KB per file
const MAX_TOTAL_BYTES = 80_000;  // 80KB total context budget
const MAX_FILES = 40;

interface FileEntry {
  relativePath: string;
  content: string;
}

function collectFiles(dirPath: string, rootPath: string, results: FileEntry[], totalBytes: { value: number }) {
  if (results.length >= MAX_FILES || totalBytes.value >= MAX_TOTAL_BYTES) return;

  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(dirPath, { withFileTypes: true });
  } catch {
    return;
  }

  // Prioritise Shopify-relevant folders first
  const priority = ['sections', 'snippets', 'layout', 'templates', 'extensions', 'app', 'assets', 'config', 'locales'];
  entries.sort((a, b) => {
    const ai = priority.indexOf(a.name);
    const bi = priority.indexOf(b.name);
    if (ai !== -1 && bi !== -1) return ai - bi;
    if (ai !== -1) return -1;
    if (bi !== -1) return 1;
    return 0;
  });

  for (const entry of entries) {
    if (results.length >= MAX_FILES || totalBytes.value >= MAX_TOTAL_BYTES) break;
    const fullPath = path.join(dirPath, entry.name);

    if (entry.isDirectory()) {
      if (!SKIP_DIRS.has(entry.name)) {
        collectFiles(fullPath, rootPath, results, totalBytes);
      }
    } else if (entry.isFile()) {
      const ext = path.extname(entry.name).toLowerCase();
      if (!ALLOWED_EXTENSIONS.has(ext)) continue;
      if (SKIP_FILE_PATTERNS.test(entry.name)) continue;

      try {
        const stats = fs.statSync(fullPath);
        if (stats.size > MAX_FILE_BYTES * 3) continue; // skip very large files entirely

        let content = fs.readFileSync(fullPath, 'utf-8');
        if (Buffer.byteLength(content) > MAX_FILE_BYTES) {
          content = content.slice(0, MAX_FILE_BYTES) + '\n… [truncated]';
        }

        const relativePath = path.relative(rootPath, fullPath);
        totalBytes.value += Buffer.byteLength(content);
        results.push({ relativePath, content });
      } catch {
        // Skip unreadable files
      }
    }
  }
}

function buildFileTree(dirPath: string, prefix = '', depth = 0): string {
  if (depth > 3) return '';
  let tree = '';
  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(dirPath, { withFileTypes: true });
  } catch {
    return '';
  }

  for (const entry of entries) {
    if (SKIP_DIRS.has(entry.name)) continue;
    const ext = path.extname(entry.name).toLowerCase();
    if (entry.isFile() && !ALLOWED_EXTENSIONS.has(ext)) continue;

    tree += `${prefix}${entry.isDirectory() ? '📁' : '📄'} ${entry.name}\n`;
    if (entry.isDirectory()) {
      tree += buildFileTree(path.join(dirPath, entry.name), prefix + '  ', depth + 1);
    }
  }
  return tree;
}

export async function POST(req: NextRequest) {
  const { paths } = await req.json() as { paths: string[] };

  if (!paths?.length) {
    return NextResponse.json({ files: [], tree: '' });
  }

  const files: FileEntry[] = [];
  const totalBytes = { value: 0 };
  const treeParts: string[] = [];

  for (const rawPath of paths) {
    // Resolve and validate — must be absolute and must exist
    const resolvedPath = path.resolve(rawPath);
    if (!fs.existsSync(resolvedPath)) {
      treeParts.push(`⚠ Path not found: ${resolvedPath}`);
      continue;
    }
    const stat = fs.statSync(resolvedPath);
    if (!stat.isDirectory()) continue;

    treeParts.push(`📁 ${path.basename(resolvedPath)} (${resolvedPath})\n` + buildFileTree(resolvedPath, '  '));
    collectFiles(resolvedPath, resolvedPath, files, totalBytes);
  }

  return NextResponse.json({ files, tree: treeParts.join('\n\n') });
}
