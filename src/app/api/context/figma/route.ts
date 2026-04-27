import { NextRequest, NextResponse } from 'next/server';

interface FigmaColor {
  r: number;
  g: number;
  b: number;
  a: number;
}

interface FigmaNode {
  id: string;
  name: string;
  type: string;
  characters?: string;
  style?: {
    fontFamily?: string;
    fontSize?: number;
    fontWeight?: number;
    textAlignHorizontal?: string;
    lineHeightPx?: number;
    letterSpacing?: number;
  };
  fills?: Array<{ type: string; color?: FigmaColor; imageRef?: string }>;
  strokes?: Array<{ type: string; color?: FigmaColor }>;
  absoluteBoundingBox?: { x: number; y: number; width: number; height: number };
  paddingLeft?: number;
  paddingRight?: number;
  paddingTop?: number;
  paddingBottom?: number;
  itemSpacing?: number;
  layoutMode?: string;
  primaryAxisAlignItems?: string;
  counterAxisAlignItems?: string;
  children?: FigmaNode[];
  cornerRadius?: number;
  opacity?: number;
}

function rgbaToHex({ r, g, b, a }: FigmaColor): string {
  const toHex = (v: number) => Math.round(v * 255).toString(16).padStart(2, '0');
  return a < 1 ? `rgba(${Math.round(r*255)},${Math.round(g*255)},${Math.round(b*255)},${a.toFixed(2)})` : `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

function parseFigmaUrl(url: string): { fileKey: string; nodeId?: string } | null {
  try {
    const u = new URL(url);
    const parts = u.pathname.split('/');
    const typeIdx = parts.findIndex((p) => ['file', 'design', 'proto'].includes(p));
    if (typeIdx === -1 || !parts[typeIdx + 1]) return null;
    const fileKey = parts[typeIdx + 1];
    const rawNodeId = u.searchParams.get('node-id');
    const nodeId = rawNodeId ? rawNodeId.replace(/-/g, ':') : undefined;
    return { fileKey, nodeId };
  } catch {
    return null;
  }
}

function summariseNode(node: FigmaNode, depth = 0): string {
  const indent = '  '.repeat(depth);
  const lines: string[] = [];

  const box = node.absoluteBoundingBox;
  const dims = box ? ` (${Math.round(box.width)}×${Math.round(box.height)}px)` : '';
  lines.push(`${indent}[${node.type}] "${node.name}"${dims}`);

  if (node.characters) {
    lines.push(`${indent}  text: "${node.characters.slice(0, 120)}${node.characters.length > 120 ? '…' : ''}"`);
  }

  if (node.style) {
    const s = node.style;
    const parts = [];
    if (s.fontFamily) parts.push(s.fontFamily);
    if (s.fontSize) parts.push(`${s.fontSize}px`);
    if (s.fontWeight) parts.push(`weight ${s.fontWeight}`);
    if (s.textAlignHorizontal) parts.push(`align:${s.textAlignHorizontal}`);
    if (parts.length) lines.push(`${indent}  font: ${parts.join(', ')}`);
  }

  if (node.fills?.length) {
    for (const fill of node.fills) {
      if (fill.type === 'SOLID' && fill.color) {
        lines.push(`${indent}  fill: ${rgbaToHex(fill.color)}`);
      } else if (fill.type === 'IMAGE') {
        lines.push(`${indent}  fill: IMAGE`);
      }
    }
  }

  if (node.layoutMode) {
    const layout = [`layout:${node.layoutMode}`];
    if (node.itemSpacing) layout.push(`gap:${node.itemSpacing}px`);
    if (node.paddingTop || node.paddingLeft) {
      layout.push(`padding:${node.paddingTop ?? 0}px ${node.paddingRight ?? 0}px ${node.paddingBottom ?? 0}px ${node.paddingLeft ?? 0}px`);
    }
    if (node.primaryAxisAlignItems) layout.push(`main:${node.primaryAxisAlignItems}`);
    if (node.counterAxisAlignItems) layout.push(`cross:${node.counterAxisAlignItems}`);
    lines.push(`${indent}  ${layout.join(', ')}`);
  }

  if (node.cornerRadius) {
    lines.push(`${indent}  border-radius: ${node.cornerRadius}px`);
  }

  if (node.children && depth < 4) {
    for (const child of node.children.slice(0, 20)) {
      lines.push(summariseNode(child, depth + 1));
    }
    if (node.children.length > 20) {
      lines.push(`${indent}  … and ${node.children.length - 20} more children`);
    }
  }

  return lines.join('\n');
}

function collectColors(node: FigmaNode, colors = new Set<string>()): Set<string> {
  for (const fill of node.fills ?? []) {
    if (fill.type === 'SOLID' && fill.color) colors.add(rgbaToHex(fill.color));
  }
  for (const stroke of node.strokes ?? []) {
    if (stroke.type === 'SOLID' && stroke.color) colors.add(rgbaToHex(stroke.color));
  }
  for (const child of node.children ?? []) collectColors(child, colors);
  return colors;
}

function collectFonts(node: FigmaNode, fonts = new Set<string>()): Set<string> {
  if (node.style?.fontFamily) {
    fonts.add(`${node.style.fontFamily} ${node.style.fontWeight ?? ''} ${node.style.fontSize ?? ''}px`.trim());
  }
  for (const child of node.children ?? []) collectFonts(child, fonts);
  return fonts;
}

export async function POST(req: NextRequest) {
  const { url, token } = await req.json() as { url: string; token: string };

  if (!url || !token) {
    return NextResponse.json({ error: 'url and token are required' }, { status: 400 });
  }

  const parsed = parseFigmaUrl(url);
  if (!parsed) {
    return NextResponse.json({ error: 'Could not parse Figma URL' }, { status: 400 });
  }

  const { fileKey, nodeId } = parsed;
  const headers = { 'X-Figma-Token': token };

  try {
    // Fetch the node(s)
    const apiUrl = nodeId
      ? `https://api.figma.com/v1/files/${fileKey}/nodes?ids=${encodeURIComponent(nodeId)}`
      : `https://api.figma.com/v1/files/${fileKey}`;

    const figmaRes = await fetch(apiUrl, { headers });
    if (!figmaRes.ok) {
      const text = await figmaRes.text();
      return NextResponse.json({ error: `Figma API error ${figmaRes.status}: ${text}` }, { status: 502 });
    }

    const figmaData = await figmaRes.json();

    // Extract the root node(s) to summarise
    let rootNodes: FigmaNode[] = [];
    if (nodeId && figmaData.nodes) {
      rootNodes = Object.values(figmaData.nodes).map((n: unknown) => (n as { document: FigmaNode }).document);
    } else if (figmaData.document) {
      rootNodes = [figmaData.document];
    }

    const summaryParts = rootNodes.map((n) => summariseNode(n));
    const allColors = new Set<string>();
    const allFonts = new Set<string>();
    rootNodes.forEach((n) => { collectColors(n, allColors); collectFonts(n, allFonts); });

    const summary =
      `=== Figma Design Summary ===\n` +
      `File: ${figmaData.name ?? fileKey}\n` +
      (nodeId ? `Node: ${nodeId}\n` : '') +
      `\nColor palette:\n${[...allColors].map((c) => `  ${c}`).join('\n')}\n` +
      `\nTypography:\n${[...allFonts].map((f) => `  ${f}`).join('\n')}\n` +
      `\nLayer structure:\n${summaryParts.join('\n')}`;

    // Fetch a rendered image of the node (if specific node selected)
    let imageUrl: string | undefined;
    if (nodeId) {
      const imgRes = await fetch(
        `https://api.figma.com/v1/images/${fileKey}?ids=${encodeURIComponent(nodeId)}&format=png&scale=1.5`,
        { headers }
      );
      if (imgRes.ok) {
        const imgData = await imgRes.json();
        imageUrl = imgData.images?.[nodeId.replace(':', '-')] ?? imgData.images?.[nodeId];
      }
    }

    return NextResponse.json({ summary, imageUrl });
  } catch (err) {
    console.error('Figma context error:', err);
    return NextResponse.json({ error: 'Failed to fetch Figma data' }, { status: 500 });
  }
}
