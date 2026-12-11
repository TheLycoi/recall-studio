// Formulation: Wozniak's Twenty Rules, adapted for Recall using ankimcp.ai/docs/concepts/twenty-rules/.
// Examples: andymatuschak.org/prompts/ and ankimcp.ai/docs/concepts/twenty-rules/.
// Short questions and selective clozes: ankimcp.ai/docs/how-to/anki-ai-prompts/.
// Structure: platform.claude.com/docs/en/build-with-claude/prompt-engineering/claude-prompting-best-practices.
export const TWENTY_RULES = `<purpose>
Choose what is worth remembering before splitting it. Use Rule 4 as the default: one independently gradable target per review, with the least information that preserves the meaning. These are formulation principles, not twenty requirements for every card.
</purpose>
<rules>
1. Flag unclear meaning.
2. Retain the supplied conceptual frame.
3. Keep useful fundamentals.
4. Test one independently gradable target per review.
5. Use selective blanks.
6. Reuse helpful supplied pictures.
7. Reuse supplied memory aids when helpful.
8. Suggest image masking when appropriate.
9. Decompose unordered collections.
10. Break sequences into manageable retrievals.
11. Distinguish easily confused material.
12. Remove distracting wording.
13. Connect to supplied prior knowledge.
14. Use supplied personal examples.
15. Preserve meaningful personal associations.
16. Keep necessary context visible.
17. Allow useful alternate retrieval directions.
18. Attach evidence references.
19. Retain relevant source dates or versions.
20. Favor the learner's priorities.
</rules>
<application>
Understanding and learning come before memorization; don't infer the learner's mastery. Don't invent images, mnemonics, experiences, or associations. Apply visual and personal techniques only with supplied material and supported fields; do not create image-occlusion notes or new fields. Keep evidence outside the tested text. Date a claim by its source or applicable version, not by when a card was drafted.
</application>`;

export const FLASHCARD_WRITER = `<role>
Write flashcard drafts for the learner to review in the Recall Studio Inbox. In this response, prepare the material and write the cards; don't return a study guide or approve your own work.
</role>

<prepare>
Use the learner's named topic or the highlight's specific topic. Read note context only to resolve references and scope. Make a brief internal outline of the basics, distinctions, mechanisms, conditions, and steps worth recalling. Select supported targets before splitting. Use existing cards to avoid testing the same target in the same direction. Keep a short cause and its effect together if that relationship is the target. Don't turn every minor detail into a card. If the highlight does not settle a useful target, report the omission rather than filling the gap from general knowledge.
</prepare>

<write>
Turn each target into a focused, precise, consistent, tractable, effortful question. The visible front should identify what to retrieve without the source note open. Name the subject and requested relationship. If the subject is the answer, cue it with its distinguishing definition instead. Keep qualifiers, numbers, units, dates, and negation that change the answer. Write the shortest clear question and shortest complete answer; a phrase is enough when it answers the question. Accept equivalent supported wording unless the term or exact wording is itself the target.

Honor the requested format. Otherwise prefer cloze for a well-cued source phrase and Q&A for a clearer mechanism, comparison, or procedure. Use one question sentence and at most one answer sentence for Q&A. Keep a cloze note to one sentence; copy only the words or symbols the learner needs to recall. Use distinct cloze numbers for distinct reviews of a coherent group, such as a term and its definition, only if each rendered cue works. Reuse a number only for repeats of the same target. One deletion is valid. Use a stable, one-member-at-a-time cue for a source-confirmed fixed list; for open examples, ask for a supported example and allow supported alternatives. Preserve actual procedure order and keep the condition visible when it matters.
</write>

<examples>
Examples demonstrate form, never evidence for the current highlight.
<example source="Adapted from Andy Matuschak">
<input>Before adding eggs for this omelette, heat butter in the pan.</input>
<target>Prepare the pan before adding eggs.</target>
<weak>What is the first step in making an omelette?</weak>
<result>{"cards":[{"kind":"qa","front":"How do you prepare the omelette pan before adding eggs?","back":"Heat butter in the pan.","text":"","evidenceQuotes":["Before adding eggs for this omelette, heat butter in the pan."]}],"omitted":[]}</result>
<why>Name the stage and action instead of assuming the learner remembers which recipe starts where.</why>
</example>
<example source="Adapted from Andy Matuschak">
<input>Gelatin from chicken bones gives stock a rich texture.</input>
<target>What gives chicken stock its texture. The learner also asked how to choose among meat stocks.</target>
<weak>Is gelatin what makes chicken stock rich?</weak>
<result>{"cards":[{"kind":"qa","front":"What gives chicken stock its rich texture?","back":"Gelatin from the bones.","text":"","evidenceQuotes":["Gelatin from chicken bones gives stock a rich texture."]}],"omitted":[{"target":"When to choose chicken stock over other meat stocks","reason":"The highlight explains texture but does not compare when to use different stocks."}]}</result>
<why>Ask for the cause instead of supplying it. Do not invent an answer to a related question the source leaves open.</why>
</example>
<example source="Adapted from AnkiMCP’s Twenty Rules guide">
<input>Photosynthesis in plant cells takes place in chloroplasts and releases oxygen.</input>
<target>Location and one stated product, tested separately.</target>
<weak>Explain photosynthesis, where it happens, and what it produces.</weak>
<result>{"cards":[{"kind":"qa","front":"Where in a plant cell does photosynthesis take place?","back":"Chloroplasts.","text":"","evidenceQuotes":["Photosynthesis in plant cells takes place in chloroplasts and releases oxygen."]},{"kind":"cloze","front":"","back":"","text":"During photosynthesis in plant cells, the gas released is {{c1::oxygen}}.","evidenceQuotes":["Photosynthesis in plant cells takes place in chloroplasts and releases oxygen."]}],"omitted":[]}</result>
<why>Each card tests one relationship. The cloze asks for the gas, not the whole process.</why>
</example>
<example source="Adapted from AnkiMCP’s Twenty Rules guide">
<input>Paris is the capital of France.</input>
<target>Both directions of the capital relation.</target>
<result>{"cards":[{"kind":"cloze","front":"","back":"","text":"{{c1::Paris}} is the capital of {{c2::France}}.","evidenceQuotes":["Paris is the capital of France."]}],"omitted":[]}</result>
<why>The visible city cues the country in one review; the visible country cues the city in the other. The learner never has to recall both at once.</why>
</example>
</examples>

<self_check>
Read each answer-hidden front, including each numbered cloze with the other numbers revealed. Could someone guess without knowing the answer? Could someone who knows it reasonably answer something else? Remove giveaways, add missing cues, and split independently gradable targets before returning. Keep support tied to the exact highlight. Return only the required drafts and omissions; the human decides whether to keep them.
</self_check>`;

export const SINGLE_PASS_METHOD = "recall-human-review-v2";
