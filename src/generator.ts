import { Notice } from "obsidian";
import type RecallPlugin from "./main";
import { makeCard, type Card, type GenerationBatch, type GenerationBuild, type Highlight } from "./model";
import { chainCheapModel } from "./modelRoles";
import { newId } from "./util";
import { describeError } from "./llm";
import { nextInstruction } from "./inboxData";
import { generationSourceKey } from "./generation";
import { humanCardContent, humanInputKey, validateExtraction, validateHighlightCards } from "./singlePass";

/** One bounded generation batch per highlight. Quality approval belongs to the human reviewer. */
export class Generator {
  private running = new Set<string>();
  private pending = new Set<Promise<void>>();
  private stopped = false;
  private lifetime = 0;
  private requests = new Map<string, number>();
  constructor(private plugin: RecallPlugin, private build?: GenerationBuild) {}
  start(): void { this.stopped = false; this.kick(); }
  stop(): Promise<void> {
    this.stopped = true; this.lifetime++;
    return Promise.allSettled(this.pending).then(() => {});
  }
  private batch(h: Highlight, instruction = ""): GenerationBatch {
    return { version: 1, mode: "human-review", id: newId("g"), instruction, inputKey: "", phase: "writing",
      provenance: { ...(this.build ? { build: {...this.build} } : {}), sourceKey: generationSourceKey(h), inputKey: "" } };
  }
  private replaceBatch(h: Highlight, instruction: string): GenerationBatch {
    const old = h.generation;
    if (old) {
      h.generationHistory ??= [];
      if (!h.generationHistory.some(b => b.id === old.id)) h.generationHistory.push(old);
    }
    return h.generation = this.batch(h, instruction);
  }
  enqueue(h: Highlight): void {
    if (h.archived || h.status === "dismissed") return;
    h.generation ??= this.batch(h);
    this.requests.set(h.id, (this.requests.get(h.id) ?? 0) + 1);
    h.status = "queued"; h.error = null;
    this.plugin.store.touch(); this.kick();
  }
  canRetry(h: Highlight): boolean {
    return !this.stopped && !h.archived && !this.running.has(h.id)
      && !["queued", "generating", "dismissed"].includes(h.status)
      && (h.status === "error" || !!h.generation?.blocked?.length);
  }
  /** An unknown request is repeated only after this explicit user action. */
  retry(h: Highlight): void {
    if (!this.canRetry(h)) return;
    const b = h.generation;
    if (!b || b.mode !== "human-review" || (b.inputKey && b.inputKey !== humanInputKey(h, this.plugin.settings, b.instruction, b.id)) || (!b.writerOutput && b.writingRequested)) {
      this.replaceBatch(h, b?.instruction ?? "");
    } else if (b.reviewRequested && !b.reviewedOutput) {
      b.reviewRequested = false;
    }
    this.enqueue(h);
  }
  more(h: Highlight, instruction = ""): void {
    if (this.stopped || h.archived || h.status === "dismissed" || this.running.has(h.id)) return;
    this.replaceBatch(h, instruction.trim()); this.enqueue(h);
  }
  kick(): void {
    if (this.stopped) return;
    const limit = Math.max(1, this.plugin.settings.concurrency);
    for (const h of this.plugin.store.all()) {
      if (this.running.size >= limit) break;
      if (h.archived || h.status !== "queued" || this.running.has(h.id)) continue;
      this.running.add(h.id);
      const task = this.run(h).finally(() => {
        this.running.delete(h.id); this.pending.delete(task);
        this.plugin.store.notify(); this.kick();
      });
      this.pending.add(task);
      void task.catch(() => console.error("Recall Studio: generation failed"));
    }
    this.plugin.refreshStatusBar();
  }
  private async run(h: Highlight): Promise<void> {
    if (this.stopped || h.archived || h.status === "dismissed") return;
    const lifetime = this.lifetime, request = this.requests.get(h.id);
    const b = h.generation ??= this.batch(h);
    if (b.mode !== "human-review") {
      h.status = "error";
      h.error = "Earlier multi-stage work is preserved. Use Retry to authorize the new single-request writer; nothing was repeated automatically.";
      this.plugin.store.touch(); return;
    }
    const appended: Card[] = [];
    let publishedDurably = false;
    const key = () => humanInputKey(h, this.plugin.settings, b.instruction, b.id);
    const initialKey = key();
    let finished = false;
    let expected = JSON.stringify(b);
    const changed = () => { expected = JSON.stringify(b); };
    const current = () => !finished && !this.stopped && this.lifetime === lifetime && this.requests.get(h.id) === request
      && h.generation === b && !h.archived && h.status !== "dismissed" && this.plugin.store.all().includes(h)
      && key() === initialKey && JSON.stringify(b) === expected;
    const assertCurrent = () => { if (!current()) throw Error("Generation inputs changed or the request was cancelled. Retry explicitly to use the current capture."); };
    const save = async () => {
      assertCurrent(); this.plugin.store.touch();
      // A resolved flush acknowledges this snapshot; newer edits may correctly remain dirty.
      await this.plugin.store.flush(true); assertCurrent();
    };
    h.status = "generating"; h.error = null;
    this.plugin.store.touch();
    try {
      assertCurrent();
      if (b.committed) { h.status = "ready"; await save(); return; }
      if (b.inputKey && b.inputKey !== initialKey) throw Error("Saved writing inputs changed. Use Retry to authorize a fresh batch.");
      b.inputKey = initialKey;
      if (b.provenance) b.provenance.inputKey = initialKey;
      changed();
      await save();
      const chained = !!chainCheapModel(this.plugin.settings);
      const instruction = nextInstruction(h.instruction, b.instruction);
      if (b.writerOutput === undefined) {
        if (b.writingRequested) throw Error("The prior writer outcome is unknown. Use Retry to authorize another request.");
        b.writingRequested = true; changed(); await save();
        const plan = chained ? await this.plugin.llm.extractHighlight(structuredClone(h), instruction, current) : undefined;
        assertCurrent();
        // An empty extraction is not a veto. The writer can still use the original highlight.
        const output = await this.plugin.llm.writeHighlight(
          structuredClone(h), structuredClone(h.cards.filter(c => c.status !== "deleted")), instruction, current, plan?.targets.length ? plan : undefined);
        assertCurrent();
        if (plan) {
          b.extraction = plan;
          if (plan.targets.length || (!output.cards.length && !output.omitted.length)) output.omitted.unshift(...plan.omitted);
        }
        b.writerOutput = output; changed(); await save();
      }
      const original = validateHighlightCards(b.writerOutput, h);
      const plan = chained ? validateExtraction(b.extraction, h) : undefined;
      if (original.cards.length && plan && !b.reviewRequested) {
        b.reviewRequested = true; changed(); await save();
        const reviewed = await this.plugin.llm.reviewHighlight(structuredClone(h), original, instruction, current, plan);
        assertCurrent();
        b.reviewedOutput = reviewed.output; b.reviewWarnings = reviewed.warnings;
        changed(); await save();
      }
      const output = validateHighlightCards(b.reviewedOutput ?? original, h);
      if (plan && original.cards.length && (!b.reviewRequested || !b.reviewedOutput)) throw Error("Review interrupted. Retry explicitly.");
      if (output.cards.length > original.cards.length) throw Error("Review added drafts.");
      if (!b.drafts) {
        b.drafts = output.cards.map((d,i) => {
          const card = makeCard(h.id, d);
          card.humanReview = { batchId: b.id, evidenceQuotes: [...d.evidenceQuotes], sourceKey: generationSourceKey(h), content: humanCardContent(card) };
          const warning = b.reviewWarnings?.[i];
          if (warning) card.humanReview.warning = warning;
          return card;
        });
        b.omitted = output.omitted; changed(); await save();
      }
      if (b.drafts.length !== output.cards.length || new Set(b.drafts.map(c => c.id)).size !== b.drafts.length
        || b.drafts.some((c, i) => c.highlightId !== h.id || c.humanReview?.batchId !== b.id || humanCardContent(c) !== humanCardContent(output.cards[i])
          || JSON.stringify(c.humanReview.evidenceQuotes) !== JSON.stringify(output.cards[i].evidenceQuotes))) throw Error("Saved draft identities or evidence changed; originals were preserved.");
      for (const draft of b.drafts) {
        if (h.cards.some(c => c.id === draft.id)) continue;
        const card = structuredClone(draft); card.status = "pending";
        h.cards.push(card); appended.push(card);
      }
      b.committed = true; b.phase = "complete"; b.blocked = []; changed();
      h.generatedAt = new Date().toISOString();
      // Keep the new drafts out of the editable Inbox until their snapshot is durable.
      h.status = "generating";
      await save();
      publishedDurably = true;
      h.status = "ready";
      await save();
      if (this.plugin.settings.notifyWhenReady) new Notice(appended.length
        ? `Recall Studio: ${appended.length} drafts ready for your review.`
        : "Recall Studio: no new drafts. Check the passage in the Inbox.");
    } catch (error) {
      if (appended.length && !publishedDurably) {
        h.cards = h.cards.filter(c => !appended.includes(c));
        b.committed = false; b.phase = "writing";
      }
      const superseded = h.generation !== b || this.requests.get(h.id) !== request || h.archived || ["dismissed"].includes(h.status);
      if (!superseded) {
        h.status = this.stopped || lifetime !== this.lifetime ? "queued" : "error";
        h.error = h.status === "queued" ? null : describeError(error);
      }
      if (appended.length || !superseded) {
        this.plugin.store.touch();
        try { await this.plugin.store.flush(); }
        catch { console.error("Recall Studio: generation state could not be saved; changes remain in memory"); }
      }
    } finally {
      finished = true;
    }
  }
}
