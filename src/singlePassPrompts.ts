// Formulation: Wozniak's Twenty Rules, adapted for Recall using ankimcp.ai/docs/concepts/twenty-rules/.
// Examples: andymatuschak.org/prompts/ and ankimcp.ai/docs/concepts/twenty-rules/.
// Short questions and selective clozes: ankimcp.ai/docs/how-to/anki-ai-prompts/.
// Structure: platform.claude.com/docs/en/build-with-claude/prompt-engineering/claude-prompting-best-practices.
export const TWENTY_RULES = `<purpose>
Choose what is worth remembering before splitting the material. Apply Rule 4 by default. Use the other rules only when they improve the card.
</purpose>

<card_rules>
4. Test one independently gradable target per review: a fact, distinction, relationship, or step. If the learner could get one part right and another wrong, split the card. Keep both sides of a comparison or cause-and-effect pair when the relationship itself is the target.
5. Use cloze when the visible sentence clearly cues a short answer. One blank is enough. Use different numbers for different targets in one note only if each front works with the other answers visible. Use a direct question when it gives a clearer cue.
7. Use a supplied mnemonic as a cue only if it helps without giving away the answer.
9. For an unordered set, cue one member by a distinguishing feature from the source. For an open category, ask for one example and allow supported alternatives.
10. For a sequence, name the procedure and cue one step by its position or a neighboring step. Make it clear whether you are asking what comes before or after.
11. When two answers are easy to confuse, name the condition or distinction that makes the intended answer correct.
12. Use the shortest clear question and shortest complete answer. A phrase is enough. Keep qualifiers, negations, numbers, and units that change the meaning.
16. Make the front clear without the source note. Name the subject unless it is the answer; in that case, cue it with a defining feature. Include a condition or source version when it changes the answer.
17. Test the reverse direction or a different angle only if it adds useful recall. Skip rewordings of the same question.
</card_rules>

<examples>
Use these examples for form, not as facts for new cards.
<example skill="split_targets">
Sample source: In plants, photosynthesis uses carbon dioxide and releases oxygen.
Before: In plants, which gas does photosynthesis use and which gas does it release?
After: In plants, which gas does photosynthesis use? Answer: Carbon dioxide.
After: In plants, which gas does photosynthesis release? Answer: Oxygen.
</example>
<example skill="group_independent_clozes">
The sample relay has a delay of {{c1::12 ms}} in bench mode and {{c2::25 ms}} in field mode.
Each review tests one delay and keeps its mode visible.
</example>
<example skill="cue_one_step">
Sample procedure: Rinse the plate, dry it, then ink it.
Before: What are all the steps in the sample printmaking routine?
After: In the sample printmaking routine, what comes right before inking the plate? Answer: Dry the plate.
</example>
</examples>

<card_check>
Read each front with its answer hidden. Add a cue if someone who knows the material could reasonably give a different answer. Remove cues that give away the answer. Split any remaining targets that can be graded separately.
</card_check>`;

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

<self_check name="Quality criteria">
Review each card as the learner will see it, with the
answer hidden. Check each cloze and reverse review
independently.

False positive: How might a learner produce the correct
answer without actually knowing the intended information?

False negative: How might a learner know the intended
information but still fail to produce the expected answer?

Attempt to find a concrete example of each failure.
If either exists, revise the card and repeat both tests.

Preserve useful cues. Remove giveaways and unnecessary
words. Include enough context to distinguish the intended
answer from reasonable alternatives.

Verify that the highlight supports the relationship
itself, not just the terms.

The learner decides what to keep.
</self_check>`;

export const FLASHCARD_REVIEWER = `<task>
Independently check each flashcard for misleading
review results. Do not rewrite cards.
</task>

<context>
You receive the original highlight and generated cards.
Evaluate each front as a learner encountering it months
later. Check each cloze and reverse review separately.
</context>

<quality_criteria>
False positive: How could someone answer correctly
without knowing the intended information?

False negative: How could someone know the intended
information but still fail to answer correctly?

Try to demonstrate each failure with a specific shortcut,
alternative answer or interpretation.

Check that the card tests one meaningful retrieval,
uses clear and concise wording, and is supported by
the highlight.
</quality_criteria>

<constraints>
Use no outside knowledge.
Do not confuse useful cues with giveaways.
Do not flag equivalent wording or personal preferences.
Only flag concrete problems.
</constraints>

<output_format>
Return one verdict per review:

PASS: No concrete problem found.
FAIL: Identify the problem and briefly demonstrate it.
UNSUPPORTED: Identify the claim missing source support.

Do not explain passing cards.
</output_format>`;

export const SINGLE_PASS_METHOD = "recall-human-review-v2";
