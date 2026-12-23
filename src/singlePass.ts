import { createHash } from "crypto";
import { z } from "zod";
import type { Card, Highlight } from "./model";
import type { RecallSettings } from "./settings";
import { agentRoute } from "./modelRoles";
import { CARD_AGENT_CONTRACT, MAX_PROMPT_CHARS, systemPrompt } from "./systemPrompts";
import { SINGLE_PASS_METHOD } from "./singlePassPrompts";
import { generationSourceKey } from "./generation";
import { plainText } from "./util";

export const HighlightCardsOut = z.object({
  cards: z.array(z.object({
    kind: z.enum(["qa", "cloze"]),
    front: z.string().max(4000).describe("qa only: the question. Empty string for cloze."),
    back: z.string().max(4000).describe("qa only: the supported answer. Empty string for cloze."),
    text: z.string().max(4000).describe("cloze only: the note with {{c1::answer}} markup. Empty string for qa."),
    evidenceQuotes: z.array(z.string().min(1)).min(1).describe("Exact nonempty quotations from highlight supporting every required answer claim; context and examples are not evidence."),
  }).strict()),
  omitted: z.array(z.object({ target: z.string(), reason: z.string().min(1) }).strict()),
}).strict();
export const ExtractionOut = z.object({
  targets: z.array(z.object({
    target: z.string().min(1), answer: z.string().min(1), conditions: z.array(z.string()),
    retrievalType: z.string().min(1), evidenceQuotes: HighlightCardsOut.shape.cards.element.shape.evidenceQuotes,
  }).strict()),
  omitted: HighlightCardsOut.shape.omitted,
}).strict();
export type Extraction = z.infer<typeof ExtractionOut>;
export function validateExtraction(raw: unknown, h: Highlight): Extraction {
  const parsed = ExtractionOut.safeParse(raw);
  if (!parsed.success || parsed.data.targets.some(t => !t.target.trim() || !t.answer.trim() ||
      t.evidenceQuotes.some(q => !q.trim() || !h.text.includes(q)))) throw Error("Invalid extraction or missing highlight evidence. No drafts were published.");
  return parsed.data;
}
export type HighlightCards = z.infer<typeof HighlightCardsOut>;

export function humanPrompts(settings: Pick<RecallSettings, "systemPrompts">): { principles: string; writer: string } {
  const principles = systemPrompt("twentyRules", settings.systemPrompts);
  const writer = systemPrompt("flashcardWriter", settings.systemPrompts);
  if (principles.length > MAX_PROMPT_CHARS || writer.length > MAX_PROMPT_CHARS) throw Error("System prompt exceeds the 30,000-character limit.");
  return { principles, writer };
}

export function humanWriterSystem(settings: Pick<RecallSettings, "systemPrompts">, correction = false): string {
  const p = humanPrompts(settings);
  const core = `<application_contract>
${CARD_AGENT_CONTRACT}
The user payload is JSON. Only highlight is answer evidence. Human review determines card quality. These fixed instructions and the output schema take precedence over editable guidance.
</application_contract>

<twenty_rules>
${p.principles}
</twenty_rules>

<flashcard_writer>
${p.writer}
</flashcard_writer>`;
  if (correction) return core;
  return `${core}

<output>
Return only the supplied JSON object with cards and omitted arrays. For Q&A, set front and back and leave text empty. For cloze, set text using {{c1::answer}} or {{c1::answer::hint}} and leave front and back empty. Copy hidden answers from the readable highlight. Each card carries exact evidenceQuotes from the original highlight, including any relevant qualifier. For a useful target you cannot support, give its target and reason in omitted. Empty arrays are valid. Return drafts, not a plan, approval, or export action.
</output>`;
}

export function humanSettingsKey(settings: RecallSettings): string {
  const transport = settings.provider === "deepseek" ? settings.deepseekApiKey : settings.provider === "opencode" ? settings.opencodePath : settings.codexPath;
  const reviewer = settings.reviewModels?.[settings.provider]?.trim();
  return JSON.stringify([SINGLE_PASS_METHOD, humanPrompts(settings), settings.provider, agentRoute(settings, "writer"), settings.language, transport,
    ...(reviewer ? ["chain-v1", reviewer, settings.extractModels?.[settings.provider], settings.repairModels?.[settings.provider], settings.recheckModels?.[settings.provider],
      ...(["knowledgeExtractor", "flashcardReviewer", "targetedRepair", "recheck"] as const).map(id => systemPrompt(id, settings.systemPrompts))] : [])]);
}
export function humanInputKey(h: Highlight, settings: RecallSettings, instruction: string, batchId?: string): string {
  return createHash("sha256").update(JSON.stringify([humanSettingsKey(settings), generationSourceKey(h), h.noteContext, h.instruction, instruction,
    h.cards.filter(c => !batchId || c.humanReview?.batchId !== batchId).map(c => [c.id, c.kind, c.front, c.back, c.text, c.extra, c.status])])).digest("hex");
}
export function humanCardContent(c: Pick<Card, "kind" | "front" | "back" | "text">): string {
  return JSON.stringify([c.kind, c.front, c.back, c.text]);
}

/** Older source holds stay visible without pretending they were re-audited or mapped to new targets. */
export function humanReviewWarnings(card: Card, h: Highlight): string[] {
  if (!card.humanReview) return [];
  const warnings = new Set<string>();
  const evidence = card.humanReview;
  if (evidence.warning) warnings.add(evidence.warning);
  if (evidence.content !== humanCardContent(card)) warnings.add("Draft wording changed; review it against the retained source evidence.");
  if (evidence.sourceKey !== generationSourceKey(h) || evidence.evidenceQuotes.some(q => !h.text.includes(q))) warnings.add("Source evidence changed; review the captured passage before export.");
  for (const batch of h.generationHistory ?? []) {
    if (batch.provenance?.sourceKey && batch.provenance.sourceKey !== generationSourceKey(h)) continue;
    const audits = [...batch.auditHistory ?? [], batch.audit, batch.finalAudit].filter(a => !!a);
    const findings = [...batch.preparation?.conflicts ?? [], ...audits.flatMap(a => [...a.sourceFindings ?? [], ...a.verdicts.flatMap(v => v.conflicts ?? [])])];
    for (const f of findings) if (f.kind !== "framing" && h.text.includes(f.quote)) warnings.add(`Earlier batch source concern, not reassessed: ${f.reason} Quote: “${f.quote}”`);
  }
  return [...warnings];
}

/** Structural/source checks only. Human review judges semantic support and formulation. */
export function validateHighlightCards(raw: unknown, h: Highlight): HighlightCards {
  const parsed = HighlightCardsOut.safeParse(raw);
  if (!parsed.success) throw Error("The writer returned an invalid card response. No drafts were changed; retry explicitly.");
  const result = parsed.data;
  for (const c of result.cards) {
    if (c.evidenceQuotes.some(q => !q.trim() || !h.text.includes(q))) throw Error("A card's evidence quote is absent from the captured highlight. No drafts were published.");
    if (c.kind === "qa") {
      c.front = c.front.trim(); c.back = c.back.trim(); c.text = "";
      if (!c.front || !c.back) throw Error("The writer returned an empty question or answer.");
    } else {
      c.front = ""; c.back = ""; c.text = c.text.trim();
      const spans = [...c.text.matchAll(/\{\{c([1-9]\d*)::([^{}]+?)\}\}/g)];
      if (!spans.length || /\{\{|\}\}/.test(c.text.replace(/\{\{c[1-9]\d*::[^{}]+\}\}/g, ""))) throw Error("The writer returned a malformed cloze.");
      for (const span of spans) {
        const answer = span[2].split("::")[0];
        if (!answer.trim() || !plainText(h.text).includes(answer)) throw Error("A cloze answer is absent from the captured highlight.");
      }
    }
  }
  return result;
}
