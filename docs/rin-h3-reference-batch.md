# Rin Japanese H3 reference batch

2026-10-04. This is a budget-first authoring workflow. Download/import, local
duration/pause measurement, quote generation and workflow publication do not
submit paid analysis, image/video generation, voice conversion or lip-sync jobs.

## Scope and source inventory

The authenticated `rin_japanese_` Reels tab was traversed to its end. It exposed
231 distinct reel shortcodes while the profile displayed 232 total posts. The
231 video files have distinct SHA-256 values. The source snapshot excludes posts
not present on the Reels tab, stories and highlights.

`output/rin-h3-budget-2026-10-04/` records observed shortcodes, per-source download
logs, measurements, price evidence, estimates, imported artifact/reference IDs,
templates and prepared batch inputs. Original files are staged under
`imports/rin_japanese_2026-10-04/` for container access; the output folder links to
that directory. Two sources required authenticated browser-observed media URLs;
video/audio objects were paired against the visible player duration and remuxed
without transcoding. Session cookies were not exported or stored.

The library import uses existing artifact/storage services and immutable
ReferenceOriginal, ProxyVideo, Thumbnail and typed Video authoring assets. It
records owner, source URL, shortcode, content hash and reference ID. References
are marked analysis-only and source footage is never directly used in H3 or in
the final render. The typed Video is used for analysis and audio preparation.
Import resumes by canonical URL rather than duplicating completed records.

## Local authoring planner

`app.reference_batch_planning` is an authoring/planning service, **not a Workflow
Node** and not a runtime graph mutation feature. It uses ffprobe metadata and
decoded PCM sample duration (excluding AAC container padding), plus measured
silences. The final clock is floored to 24fps so audio segments cannot overrun
their decoded source.

Candidate boundaries include measured quiet intervals (-32dB, at least 200ms),
whole seconds and balanced fallback cuts. Dynamic programming minimizes speech
cuts first, generation count second, requested whole-second billing third, and
length imbalance last. Requested H3 durations are integers 4–15 seconds. A
standalone shorter clip uses a four-second generation and a separate trim.

The current inventory uses 418 H3 calls across 1/2/3/4/5/8/12-clip plans. Nine
source videos have unconfirmed speech boundaries and require review with the
subsequent transcript. Silence is evidence for a candidate boundary, not proof
of a semantic sentence ending. Local planning never claims it has performed
paid semantic/visual analysis.

## New atomic node

`prompt.reference_motion@1` converts one `data.reference_analysis.v1` Artifact
and an explicit source interval into a `prompt.text.v1` timed motion brief.
Its immutable Text schema is `prompt.reference_motion.v1`; lineage role is
`source_performance_analysis`. It does not read raw video, generate video, call
an LLM or perform timeline editing.

Config: `start_seconds`, `duration_seconds` (at most 15),
`generation_seconds` (integer 4–15), and `identity_lock`. All four fields are
declared as workflow-exposable in the schema. It rejects an empty observation
window and out-of-bounds source/generated duration; transcript spans crossing a
boundary generate an explicit warning. Source text is treated as untrusted
observations and is never executed as code or binding expressions.

The common Registry dispatches the same native executor locally and through
Temporal. Its generic inspector requires no custom UI key branches. The output
records definition/executor revision, normalized config, source lineage,
observation count and warnings. It is a local no-charge operation, with
non-retryable validation errors and the standard NodeExecutionResult envelope.
No existing contract is overwritten or automatically migrated.

## Reusable workflow templates

The runtime freezes node counts in a published version. The authoring planner
therefore chooses a reusable template by clip count and supplies flattened
start/duration/generation inputs for that reference. It does not infer new
nodes inside an existing immutable run. There are seven templates for this
inventory, and a prepared job mapping for every source.

Each template connects these separate responsibilities:

1. Reference video → audiovisual analysis.
2. Analysis → interval motion brief → NOTTALGGAK skill → English master section.
3. Exactly one shared avatar Image + master Prompt → H3 generation.
4. Raw generation → exact interval trim.
5. Source audio extraction → whole-video Tsuki conversion → matching audio cuts.
6. Matched clip/audio → lip sync → ordered concatenation → final frame clock.
7. Prepared video + original caption analysis → caption render → full converted
   audio mux.

H3 has no video/audio input edges. The source video informs generation only
through the analysis-to-text adapter. The supplied image fixes character face,
body, white/pink bob, wardrobe, shadows and eye reflections. Voice ID remains
`IbNtK9ck5SyXyxyjqHEN`. No new avatar-image generation is budgeted.

The published graph has one declared primary final-video output. Every execution
node is reverse-reachable from it. Guidance and budget notes are annotations,
excluded from version hashes, runtime payloads and costs. Published versions
are immutable; drafts remain editable. A different reference requires its
prepared batch inputs, not just replacing the video while retaining old cuts.

## Budget semantics

The quote is gross public-list-price consumption, not an invoice or the marginal
charge after subscription credits. H3 uses requested whole seconds at $0.13
(2K) or $0.08 (768P), one free image reference, and zero video-reference seconds.
Actual usage remains the billing source of truth at execution. fal Sync v2 Pro
was queried read-only at $5/minute, conservatively rounding each segment to
whole seconds based on prior observed billing. ElevenAPI Voice Changer is
quoted at $0.12/minute.

Analysis token counts, prompt-refinement cost and retry needs are explicitly
estimated ranges. A separate 20% contingency is added to the upper estimate.
Storage/server operation, tax, subscription fees and account discounts are
excluded. Source/date evidence and numerical assumptions are stored with the
quote. No provider usage is fabricated and no estimate is inserted into an
actual-cost ledger.

## Verification

`test_reference_batch_planning.py` covers frame-contiguous plans, 15-second
limits, four-second minimum generation, pause priority, duration edge cases,
invalid inputs, cost rounding, zero H3 source-video fees, prompt windowing,
untrusted-observation handling, config/default/binding validation, request
hashes, artifacts/lineage, local/Temporal parity, cache reuse, output
reachability and annotation exclusion. The registry digest snapshot and
registry-derived Web architecture checks include the new contract.

The live publication path validates each concrete template; prepared input maps
are resolved without starting a run. Paid provider quality is intentionally
not verified during budget preparation.
