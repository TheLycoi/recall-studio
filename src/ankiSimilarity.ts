import { cardIdentityTag, type AnkiClient, type AnkiNoteInfo } from "./anki";
import type { ExportItem } from "./cardActions";
import type { ExportSummary } from "./exportSummary";
import type { RecallSettings } from "./settings";
import { clozeToDisplay, normalizePlain, plainText } from "./util";

// Compare cues, not shared answers, tags, or source passages embedded in Extra.
const filler = new Set("a an the what which who when where why how is are was were do does did in of to for on at by and or".split(" "));
function cue(raw: string) {
  const text = plainText(clozeToDisplay(raw.replace(/<[^>]*>/g, " ").replace(/&(?:nbsp|amp|lt|gt|quot|#39);/gi, " ")));
  const key = normalizePlain(text);
  const words = new Set(key.split(" ").filter(word => word && !filler.has(word)));
  return {text, key, words};
}
function similar(a: ReturnType<typeof cue>, b: ReturnType<typeof cue>): boolean {
  if (a.key && a.key === b.key) return true;
  let shared = 0;
  for (const word of a.words) if (b.words.has(word)) shared++;
  return shared >= 2 && 2 * shared >= 0.8 * (a.words.size + b.words.size);
}
function question(note: AnkiNoteInfo, s: RecallSettings) {
  const fields = note.fields;
  const name = note.modelName === s.clozeModel ? s.clozeTextField : note.modelName === s.basicModel ? s.basicFrontField : "";
  const field = fields && (fields[name] ?? fields.Front ?? fields.Text ?? fields.Question ?? Object.values(fields).find(f => f.order === 0));
  if (typeof field?.value !== "string") throw Error("Anki returned incomplete question fields. Check the collection and retry.");
  return cue(field.value);
}

/** Read only. Do not persist the content of other Anki notes in the vault. */
export async function ankiWarnings(anki: AnkiClient, items: ExportItem[], settings: RecallSettings,
  vault: string, check: () => void): Promise<ExportSummary["warnings"]> {
  const warnings: ExportSummary["warnings"] = [];
  for (let i = 0; i < items.length; i += 10) {
    const rows = items.slice(i, i + 10).map(({card, highlight}) => {
      const front = cue(card.kind === "qa" ? card.front : card.text);
      const terms = [...front.words].sort((a,b) => b.length - a.length).slice(0, 2);
      return { cardId: card.id, source: highlight.sourceTitle, identity: cardIdentityTag(vault, card.id),
        front, terms, reasons: [] as string[] };
    });
    const words = new Set(rows.flatMap(row => row.terms));
    // Only normalized letters and numbers enter Anki search syntax.
    const query = [...words].map(word => `"${word.slice(0, 80)}"`).join(" or ");
    check();
    const ids = query ? await anki.findNotes(query) : [];
    check();
    for (let offset = 0; offset < Math.min(ids.length, 1000); offset += 100) {
      const batch = ids.slice(offset, offset + 100);
      const notes = await anki.notesInfo(batch);
      check();
      const pending = new Set(batch);
      if (!Array.isArray(notes) || notes.length !== batch.length || notes.some(n => !n || !pending.delete(n.noteId)))
        throw Error("Incomplete similarity check. Check Anki and retry.");
      for (const note of notes) {
        const other = question(note, settings);
        for (const row of rows) {
          if (row.reasons.length >= 3 || note.tags?.includes(row.identity)) continue;
          if (similar(row.front, other)) row.reasons.push(`Similar in Anki (nid:${note.noteId}): ${other.text.slice(0, 300)}`);
        }
      }
    }
    for (const {cardId, source, terms, reasons} of rows) {
      if (!terms.length) reasons.push("No searchable question words. Check Anki manually.");
      else if (ids.length > 1000) reasons.push("Broad search: only the first 1,000 candidates were checked. Review before exporting.");
      if (reasons.length) warnings.push({cardId, source, reasons});
    }
  }
  return warnings;
}
