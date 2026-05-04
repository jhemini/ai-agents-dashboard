import { NextRequest, NextResponse } from 'next/server';
import OpenAI from 'openai';
import Anthropic from '@anthropic-ai/sdk';
import { AGENTS } from '@/lib/agents';
import { AgentId } from '@/types';

interface FileEntry {
  relativePath: string;
  content: string;
}

interface RequestBody {
  agentId: AgentId;
  title: string;
  description?: string;
  // Developer context
  projectFolder?: string;
  projectPaths?: string[];
  figmaUrl?: string;
  figmaToken?: string;
  // API keys + priority from client settings
  anthropicApiKey?: string;
  openaiApiKey?: string;
  primaryProvider?: 'anthropic' | 'openai';
}

async function fetchFileContext(paths: string[], baseUrl: string): Promise<{ files: FileEntry[]; tree: string } | null> {
  try {
    const res = await fetch(`${baseUrl}/api/context/files`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ paths }),
    });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  }
}

async function fetchFigmaContext(url: string, token: string, baseUrl: string): Promise<{ summary: string; imageUrl?: string } | null> {
  try {
    const res = await fetch(`${baseUrl}/api/context/figma`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url, token }),
    });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  }
}

interface ParsedFile {
  relativePath: string;
  content: string;
}

function parseWriteFiles(text: string): { files: ParsedFile[]; cleanOutput: string } {
  const files: ParsedFile[] = [];
  const regex = /<write_file path="([^"]+)">([\s\S]*?)<\/write_file>/g;
  const cleanOutput = text.replace(regex, (_match, filePath: string, content: string) => {
    files.push({ relativePath: filePath.trim(), content: content.trimStart() });
    return `[wrote: ${filePath.trim()}]`;
  });
  return { files, cleanOutput };
}

async function writeFilesToProject(
  files: ParsedFile[],
  projectFolder: string,
  taskTitle: string,
  baseUrl: string
): Promise<string[]> {
  try {
    const res = await fetch(`${baseUrl}/api/files/write`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ projectFolder, files, taskTitle }),
    });
    if (!res.ok) return [];
    const data = await res.json() as { written: string[] };
    return data.written ?? [];
  } catch {
    return [];
  }
}

function buildContextBlock(files: FileEntry[], tree: string, figmaSummary?: string): string {
  const parts: string[] = [];

  if (tree) {
    parts.push(`=== PROJECT FILE TREE ===\n${tree}`);
  }

  if (files.length) {
    const fileBlock = files
      .map((f) => `--- ${f.relativePath} ---\n${f.content}`)
      .join('\n\n');
    parts.push(`=== PROJECT FILES (${files.length}) ===\n${fileBlock}`);
  }

  if (figmaSummary) {
    parts.push(figmaSummary);
  }

  return parts.join('\n\n');
}

function isRateLimitOrQuotaError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const status = (err as { status?: number }).status;
  // 429 = rate limit / quota exceeded; 529 = Anthropic overloaded
  return status === 429 || status === 529;
}

type AnthropicContent =
  | { type: 'text'; text: string }
  | { type: 'image'; source: { type: 'url'; url: string } };

async function callAnthropic(
  apiKey: string,
  systemPrompt: string,
  userContent: string,
  figmaImageUrl?: string
): Promise<string> {
  const anthropic = new Anthropic({ apiKey });
  const userBlock: AnthropicContent[] = figmaImageUrl
    ? [
        { type: 'text', text: userContent },
        { type: 'image', source: { type: 'url', url: figmaImageUrl } },
      ]
    : [{ type: 'text', text: userContent }];

  const response = await anthropic.messages.create({
    model: 'claude-opus-4-7',
    max_tokens: 8192,
    thinking: { type: 'adaptive' },
    system: systemPrompt,
    messages: [{ role: 'user', content: userBlock }],
  });

  return response.content
    .filter((block) => block.type === 'text')
    .map((block) => (block as { type: 'text'; text: string }).text)
    .join('');
}

type OaiContent = string | Array<{ type: string; text?: string; image_url?: { url: string } }>;

async function callOpenAI(
  apiKey: string,
  systemPrompt: string,
  userContent: string,
  figmaImageUrl?: string
): Promise<string> {
  const openai = new OpenAI({ apiKey });
  const model = figmaImageUrl ? 'gpt-4o' : 'gpt-4o-mini';
  const userMessageContent: OaiContent = figmaImageUrl
    ? [
        { type: 'text', text: userContent },
        { type: 'image_url', image_url: { url: figmaImageUrl } },
      ]
    : userContent;

  const completion = await openai.chat.completions.create({
    model,
    messages: [
      { role: 'system', content: systemPrompt },
      { role: 'user', content: userMessageContent as string },
    ],
    max_tokens: 4000,
    temperature: 0.7,
  });

  return completion.choices[0]?.message?.content ?? 'No response generated.';
}

export async function POST(req: NextRequest) {
  const body = await req.json() as RequestBody;
  const { agentId, title, description, projectFolder, projectPaths, figmaUrl, figmaToken, anthropicApiKey, openaiApiKey, primaryProvider } = body;

  const agent = AGENTS[agentId];
  if (!agent) {
    return NextResponse.json({ error: 'Unknown agent' }, { status: 400 });
  }

  // Resolve keys: client settings override env vars
  const anthropicKey = anthropicApiKey || process.env.ANTHROPIC_API_KEY || '';
  const openaiKey = openaiApiKey || process.env.OPENAI_API_KEY || '';

  if (!anthropicKey && !openaiKey) {
    return NextResponse.json({
      output: `[Demo mode — no API key configured]\n\n${agent.name} here. I've received the task: "${title}". Add an Anthropic or OpenAI API key in Settings to enable real AI responses.`,
    });
  }

  // Build provider order from user preference; skip providers with no key
  const preferredOrder = (primaryProvider ?? 'anthropic') === 'openai'
    ? ['openai', 'anthropic'] as const
    : ['anthropic', 'openai'] as const;

  const providerOrder = preferredOrder.filter((p) => (p === 'anthropic' ? anthropicKey : openaiKey));

  // Gather developer context only when Dev agent is running
  let contextBlock = '';
  let figmaImageUrl: string | undefined;
  const isDeveloper = agentId === 'developer';
  let baseUrl = 'http://localhost:3000';

  if (isDeveloper) {
    const origin = req.headers.get('origin') ?? req.headers.get('referer') ?? 'http://localhost:3000';
    baseUrl = new URL(origin).origin;

    const allPaths = [
      ...(projectFolder ? [projectFolder] : []),
      ...(projectPaths ?? []),
    ].filter(Boolean);

    const [fileCtx, figmaCtx] = await Promise.all([
      allPaths.length ? fetchFileContext(allPaths, baseUrl) : null,
      figmaUrl && figmaToken ? fetchFigmaContext(figmaUrl, figmaToken, baseUrl) : null,
    ]);

    contextBlock = buildContextBlock(
      fileCtx?.files ?? [],
      fileCtx?.tree ?? '',
      figmaCtx?.summary
    );
    figmaImageUrl = figmaCtx?.imageUrl;
  }

  const userContent = [
    `Task: ${title}`,
    description ? `\nContext provided by user:\n${description}` : '',
    contextBlock ? `\n\n${contextBlock}` : '',
  ].join('').trim();

  // Try each provider in priority order, falling back on rate/quota errors
  let rawOutput: string | undefined;
  let lastError: unknown;

  for (const provider of providerOrder) {
    try {
      if (provider === 'anthropic') {
        rawOutput = await callAnthropic(anthropicKey, agent.systemPrompt, userContent, figmaImageUrl);
      } else {
        rawOutput = await callOpenAI(openaiKey, agent.systemPrompt, userContent, figmaImageUrl);
      }
      break; // success — stop trying
    } catch (err) {
      if (isRateLimitOrQuotaError(err)) {
        console.warn(`[agent] ${provider} rate/quota error — trying next provider`);
        lastError = err;
        continue;
      }
      console.error(`[agent] ${provider} error:`, err);
      return NextResponse.json({ error: 'AI request failed' }, { status: 500 });
    }
  }

  if (!rawOutput) {
    console.error('[agent] all providers exhausted:', lastError);
    return NextResponse.json({ error: 'All AI providers are currently unavailable (rate limit or quota exceeded). Try again later.' }, { status: 429 });
  }

  // For Dev tasks with a project folder, parse and write any file blocks
  if (isDeveloper && projectFolder) {
    const { files, cleanOutput } = parseWriteFiles(rawOutput);
    if (files.length) {
      const written = await writeFilesToProject(files, projectFolder, title, baseUrl);
      const summary = written.length
        ? `\n\n--- Files written (${written.length}) ---\n${written.map((f) => `  ${f}`).join('\n')}`
        : '';
      return NextResponse.json({ output: cleanOutput.trim() + summary, filesWritten: written });
    }
    return NextResponse.json({ output: cleanOutput.trim() });
  }

  return NextResponse.json({ output: rawOutput });
}
