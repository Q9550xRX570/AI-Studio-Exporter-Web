import { ConversationDocument, ExportOptions } from '../schema';
import { filterConversation } from './filter';

export function exportPlainText(doc: ConversationDocument, options: ExportOptions): string {
  const filtered = filterConversation(doc, options);
  const isTr = options.locale === 'tr';
  const lines: string[] = [];

  lines.push(filtered.title);
  lines.push('='.repeat(Math.min(72, Math.max(20, filtered.title.length))));
  lines.push('');

  if (options.includeMetadata) {
    lines.push(`${isTr ? 'Dışa Aktarma Tarihi' : 'Exported At'}: ${filtered.exportedAt}`);
    if (filtered.sourceUrl) {
      lines.push(`URL: ${filtered.sourceUrl}`);
    }
  }

  if (filtered.runSettings) {
    const rs = filtered.runSettings;
    const summary: string[] = [];
    if (rs.model) summary.push(`model=${rs.model}`);
    if (rs.temperature !== undefined) summary.push(`temperature=${rs.temperature}`);
    if (rs.topP !== undefined) summary.push(`topP=${rs.topP}`);
    if (rs.topK !== undefined) summary.push(`topK=${rs.topK}`);
    if (rs.maxOutputTokens !== undefined) summary.push(`maxOutputTokens=${rs.maxOutputTokens}`);
    if (rs.thinkingBudget !== undefined) summary.push(`thinkingBudget=${rs.thinkingBudget}`);
    if (rs.thinkingLevel) summary.push(`thinkingLevel=${rs.thinkingLevel}`);
    if (summary.length > 0) {
      lines.push(`${isTr ? 'Model Ayarları' : 'Model Settings'}: ${summary.join(', ')}`);
    }
  }

  if (lines[lines.length - 1] !== '') lines.push('');

  if (filtered.systemInstruction) {
    lines.push(`=== ${isTr ? 'SİSTEM TALİMATI' : 'SYSTEM INSTRUCTION'} ===`);
    lines.push(filtered.systemInstruction);
    lines.push('');
  }

  for (const msg of filtered.messages) {
    const roleLabel =
      msg.role === 'user'
        ? isTr
          ? 'KULLANICI'
          : 'USER'
        : msg.role === 'system'
          ? 'SYSTEM'
          : 'MODEL';

    const metaBits: string[] = [];
    if (msg.timestamp) metaBits.push(msg.timestamp);
    if (msg.tokenCount !== undefined) metaBits.push(`${msg.tokenCount} tokens`);
    const metaSuffix = metaBits.length > 0 ? ` (${metaBits.join(' | ')})` : '';

    lines.push(`=== ${roleLabel}${metaSuffix} ===`);

    for (const part of msg.parts) {
      if (part.type === 'thought') {
        lines.push(`[${isTr ? 'DÜŞÜNME' : 'THINKING'}]`);
        lines.push(part.text.trim());
        lines.push(`[/${isTr ? 'DÜŞÜNME' : 'THINKING'}]`);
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
        lines.push(`[${isTr ? 'KOD ÇIKTISI' : 'CODE OUTPUT'}${part.outcome ? ` - ${part.outcome}` : ''}]`);
        lines.push(part.output);
        lines.push('');
      } else if (part.type === 'attachment') {
        const ref = part.driveFileId
          ? `Drive ID: ${part.driveFileId}`
          : part.sourceUrl || part.mimeType;
        lines.push(`[${isTr ? 'EK DOSYA' : 'ATTACHMENT'}: ${part.name || part.mimeType} (${ref})]`);
        lines.push('');
      }
    }
  }

  return lines.join('\n').replace(/\n{3,}/g, '\n\n').trim() + '\n';
}
