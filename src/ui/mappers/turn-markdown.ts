/**
 * Formats a conversation turn's content blocks cleanly as Markdown for one-click turn copy.
 */
export function turnPartsToMarkdown(
  textBlocks: string[],
  codeBlocks: Array<{ language?: string; code: string }>,
  codeResults: Array<{ outcome?: string; output: string }>
): string {
  const sections: string[] = [];

  for (const t of textBlocks) {
    if (t.trim()) sections.push(t.trim());
  }

  for (const cb of codeBlocks) {
    const lang = (cb.language || '').trim();
    sections.push(`\`\`\`${lang}\n${cb.code}\n\`\`\``);
  }

  for (const cr of codeResults) {
    const label = cr.outcome ? `text (${cr.outcome})` : 'text';
    sections.push(`\`\`\`${label}\n${cr.output}\n\`\`\``);
  }

  return sections.join('\n\n');
}

export interface ConversationMatch {
  turnId: string;
  turnIndex: number;
  occurrenceInTurn: number;
  globalIndex: number;
}

/**
 * Counts and locates every case-insensitive match of `query` across a list of turn texts
 * so Find-in-Conversation can display an exact counter and jump to next/previous matches.
 */
export function findMatchesInTurns(
  turns: Array<{ id: string; index: number; searchableText: string }>,
  query: string
): ConversationMatch[] {
  const q = query.trim().toLowerCase();
  if (!q) return [];

  const matches: ConversationMatch[] = [];
  let globalIndex = 0;

  for (const turn of turns) {
    const hay = turn.searchableText.toLowerCase();
    let pos = 0;
    let occ = 0;
    while (pos <= hay.length - q.length) {
      const idx = hay.indexOf(q, pos);
      if (idx === -1) break;
      matches.push({
        turnId: turn.id,
        turnIndex: turn.index,
        occurrenceInTurn: occ,
        globalIndex,
      });
      occ++;
      globalIndex++;
      pos = idx + q.length;
    }
  }

  return matches;
}

export interface ViewerUrlState {
  mode?: 'antigravity' | 'aistudio';
  convId?: string;
  turnIndex?: number;
  theme?: 'dark' | 'light';
  lang?: 'tr' | 'en';
}

export function parseViewerUrlState(search: string): ViewerUrlState {
  const params = new URLSearchParams(search);
  const modeRaw = params.get('mode');
  const themeRaw = params.get('theme');
  const langRaw = params.get('lang');
  const convId = params.get('conv') || undefined;
  const turnRaw = params.get('turn');
  const parsedTurn = turnRaw !== null && turnRaw !== '' ? Number.parseInt(turnRaw, 10) : NaN;

  return {
    mode: modeRaw === 'antigravity' || modeRaw === 'aistudio' ? modeRaw : undefined,
    convId,
    turnIndex: Number.isFinite(parsedTurn) && parsedTurn >= 0 ? parsedTurn : undefined,
    theme: themeRaw === 'dark' || themeRaw === 'light' ? themeRaw : undefined,
    lang: langRaw === 'tr' || langRaw === 'en' ? langRaw : undefined,
  };
}

export function buildViewerUrl(
  pathname: string,
  state: { mode: 'antigravity' | 'aistudio'; convId?: string; turnIndex?: number }
): string {
  const params = new URLSearchParams();
  params.set('mode', state.mode);
  if (state.convId) params.set('conv', state.convId);
  if (state.convId && typeof state.turnIndex === 'number' && state.turnIndex >= 0) {
    params.set('turn', String(state.turnIndex));
  }
  return `${pathname}?${params.toString()}`;
}
