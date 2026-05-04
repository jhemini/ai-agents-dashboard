import { NextRequest, NextResponse } from 'next/server';
import { writeFile, mkdir } from 'fs/promises';
import { join, dirname, resolve, normalize } from 'path';
import { spawnSync } from 'child_process';

interface FileWrite {
  relativePath: string;
  content: string;
}

interface RequestBody {
  projectFolder: string;
  files: FileWrite[];
  taskTitle: string;
}

export async function POST(req: NextRequest) {
  const { projectFolder, files, taskTitle }: RequestBody = await req.json();

  if (!projectFolder || !files?.length) {
    return NextResponse.json({ error: 'Missing projectFolder or files' }, { status: 400 });
  }

  const root = resolve(projectFolder);
  const written: string[] = [];

  for (const file of files) {
    // Strip any path traversal attempts, keep path within root
    const safe = normalize(file.relativePath).replace(/^(\.\.[/\\])+/, '');
    const abs = join(root, safe);
    if (!abs.startsWith(root + '/') && abs !== root) {
      return NextResponse.json({ error: `Unsafe path: ${file.relativePath}` }, { status: 400 });
    }
    await mkdir(dirname(abs), { recursive: true });
    await writeFile(abs, file.content, 'utf-8');
    written.push(safe);
  }

  // One compact git commit for the whole task — non-fatal if it fails
  try {
    spawnSync('git', ['-C', root, 'add', ...written], { stdio: 'pipe' });
    const message = `dev: ${taskTitle.replace(/\.$/, '').toLowerCase()}`;
    spawnSync('git', ['-C', root, 'commit', '-m', message], { stdio: 'pipe' });
  } catch {
    // git not available or nothing to commit — files are still written
  }

  return NextResponse.json({ written });
}
