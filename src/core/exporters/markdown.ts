import { ConversationDocument, ExportOptions } from '../schema';
import { filterConversation } from './filter';

function escapeYaml(str: string): string {
  return JSON.stringify(str);
}

export function exportMarkdown(doc: ConversationDocument, options: ExportOptions): string {
  const filtered = filterConversation(doc, options);
  const isObsidian = options.markdownStyle === 'obsidian';
  const isTr = options.locale === 'tr';
  const lines: string[] = [];

  if (isObsidian) {
    lines.push('---');
    lines.push(`title: ${escapeYaml(filtered.title)}`);
    lines.push(`source: "Google AI Studio"`);
    if (filtered.runSettings?.model) {
      lines.push(`model: ${escapeYaml(filtered.runSettings.model)}`);
    }
    if (options.includeMetadata) {
      lines.push(`exported: ${escapeYaml(filtered.exportedAt)}`);
      if (filtered.sourceUrl) lines.push(`url: ${escapeYaml(filtered.sourceUrl)}`);
    }
    lines.push(`messages: ${filtered.messages.length}`);
    lines.push('tags:');
    lines.push('  - ai-studio');
    lines.push('  - gemini');
    lines.push('---');
    lines.push('');
  }

  lines.push(`# ${filtered.title}`);
  lines.push('');

  if (filtered.runSettings) {
    const rs = filtered.runSettings;
    const rows: Array<[string, string]> = [];
    if (rs.model) rows.push([isTr ? 'Model' : 'Model', `\`${rs.model}\``]);
    if (rs.temperature !== undefined) rows.push(['Temperature', String(rs.temperature)]);
    if (rs.topP !== undefined) rows.push(['Top-P', String(rs.topP)]);
    if (rs.topK !== undefined) rows.push(['Top-K', String(rs.topK)]);
    if (rs.maxOutputTokens !== undefined) rows.push(['Max Output Tokens', String(rs.maxOutputTokens)]);
    if (rs.thinkingBudget !== undefined) rows.push(['Thinking Budget', String(rs.thinkingBudget)]);
    if (rs.thinkingLevel) rows.push(['Thinking Level', rs.thinkingLevel]);
    if (options.includeMetadata) {
      rows.push([isTr ? 'Dışa Aktarma' : 'Exported', filtered.exportedAt]);
    }

    if (rows.length > 0) {
      lines.push(`| ${isTr ? 'Parametre' : 'Parameter'} | ${isTr ? 'Değer' : 'Value'} |`);
      lines.push('| --- | --- |');
      for (const [k, v] of rows) {
        lines.push(`| ${k} | ${v} |`);
      }
      lines.push('');
    }
  }

  if (filtered.systemInstruction) {
    lines.push(`## ${isTr ? 'Sistem Talimatı' : 'System Instruction'}`);
    lines.push('');
    if (isObsidian) {
      lines.push('> [!info] System Instruction');
      for (const l of filtered.systemInstruction.split(/\r?\n/)) {
        lines.push(`> ${l}`);
      }
    } else {
      lines.push(filtered.systemInstruction);
    }
    lines.push('');
    lines.push('---');
    lines.push('');
  }

  for (const msg of filtered.messages) {
    const headingRole =
      msg.role === 'user'
        ? isTr
          ? 'Kullanıcı'
          : 'User'
        : msg.role === 'system'
          ? 'System'
          : 'Model';

    const metaParts: string[] = [];
    if (msg.timestamp) metaParts.push(msg.timestamp);
    if (msg.tokenCount !== undefined) metaParts.push(`${msg.tokenCount} tokens`);
    const metaText = metaParts.length > 0 ? ` — _${metaParts.join(' · ')}_` : '';

    lines.push(`## ${headingRole}${metaText}`);
    lines.push('');

    for (const part of msg.parts) {
      if (part.type === 'thought') {
        const thoughtLabel = isTr ? 'Düşünme Süreci' : 'Thinking Process';
        if (isObsidian) {
          lines.push(`> [!thought]- ${thoughtLabel}`);
          for (const l of part.text.trim().split(/\r?\n/)) {
            lines.push(`> ${l}`);
          }
        } else {
          lines.push('<details>');
          lines.push(`<summary>${thoughtLabel}</summary>`);
          lines.push('');
          lines.push(part.text.trim());
          lines.push('');
          lines.push('</details>');
        }
        lines.push('');
      } else if (part.type === 'text') {
        lines.push(part.text.trim());
        lines.push('');
      } else if (part.type === 'code') {
        lines.push(`\`\`\`${part.language || ''}`);
        lines.push(part.code);
        lines.push('```');
        lines.push('');
      } else if (part.type === 'code_result') {
        lines.push(`**${isTr ? 'Kod Çıktısı' : 'Code Execution Result'}:**`);
        lines.push('');
        lines.push('```text');
        lines.push(part.output);
        lines.push('```');
        lines.push('');
      } else if (part.type === 'attachment') {
        if (part.dataBase64 && part.mimeType.startsWith('image/')) {
          lines.push(`![${part.name || 'image'}](data:${part.mimeType};base64,${part.dataBase64})`);
        } else {
          const ref = part.driveFileId
            ? `Drive ID: \`${part.driveFileId}\``
            : part.sourceUrl || part.mimeType;
          lines.push(`> 📎 **${part.name || part.mimeType}** (${ref})`);
        }
        lines.push('');
      }
    }

    lines.push('---');
    lines.push('');
  }

  return lines.join('\n').replace(/\n{3,}/g, '\n\n').trim() + '\n';
}
