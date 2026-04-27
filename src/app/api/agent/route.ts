import { NextRequest, NextResponse } from 'next/server';
import OpenAI from 'openai';
import { AGENTS } from '@/lib/agents';
import { AgentId } from '@/types';

const openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });

interface FileEntry {
  relativePath: string;
  content: string;
}

interface RequestBody {
  agentId: AgentId;
  title: string;
  description?: string;
  // Developer context
  projectPaths?: string[];     // active local folder paths
  figmaUrl?: string;
  figmaToken?: string;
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

export async function POST(req: NextRequest) {
  const body = await req.json() as RequestBody;
  const { agentId, title, description, projectPaths, figmaUrl, figmaToken } = body;

  const agent = AGENTS[agentId];
  if (!agent) {
    return NextResponse.json({ error: 'Unknown agent' }, { status: 400 });
  }

  if (!process.env.OPENAI_API_KEY) {
    return NextResponse.json({
      output: `[Demo mode — no API key set]\n\n${agent.name} here. I've received the task: "${title}". To see real AI responses, add your OPENAI_API_KEY to .env.local.`,
    });
  }

  // Gather developer context only when Dev agent is running
  let contextBlock = '';
  let figmaImageUrl: string | undefined;
  const isDeveloper = agentId === 'developer';

  if (isDeveloper) {
    const origin = req.headers.get('origin') ?? req.headers.get('referer') ?? 'http://localhost:3000';
    const baseUrl = new URL(origin).origin;

    const [fileCtx, figmaCtx] = await Promise.all([
      projectPaths?.length ? fetchFileContext(projectPaths, baseUrl) : null,
      figmaUrl && figmaToken ? fetchFigmaContext(figmaUrl, figmaToken, baseUrl) : null,
    ]);

    contextBlock = buildContextBlock(
      fileCtx?.files ?? [],
      fileCtx?.tree ?? '',
      figmaCtx?.summary
    );
    figmaImageUrl = figmaCtx?.imageUrl;
  }

  try {
    const userContent = [
      `Task: ${title}`,
      description ? `\nContext provided by user:\n${description}` : '',
      contextBlock ? `\n\n${contextBlock}` : '',
    ].join('').trim();

    // Use vision-capable model when a Figma frame image is available
    const model = figmaImageUrl ? 'gpt-4o' : 'gpt-4o-mini';

    type MessageContent = string | Array<{ type: string; text?: string; image_url?: { url: string } }>;

    const userMessageContent: MessageContent = figmaImageUrl
      ? [
          { type: 'text', text: userContent },
          { type: 'image_url', image_url: { url: figmaImageUrl } },
        ]
      : userContent;

    const completion = await openai.chat.completions.create({
      model,
      messages: [
        { role: 'system', content: agent.systemPrompt },
        { role: 'user', content: userMessageContent as string },
      ],
      max_tokens: 1500,
      temperature: 0.7,
    });

    const output = completion.choices[0]?.message?.content ?? 'No response generated.';
    return NextResponse.json({ output });
  } catch (err) {
    console.error('OpenAI error:', err);
    return NextResponse.json({ error: 'AI request failed' }, { status: 500 });
  }
}
