# Database model catalog — 2026-12-14

`model_catalog` owns provider aliases, exact IDs, capabilities, enabled state,
provider properties, and verified OpenAI text/image pricing. API, MCP and Temporal
read it at use time; there is no process-local model cache. `providers.py` keeps
read-only compatibility mappings backed by this table.

`app/fixtures/models.v1.json` initializes the catalog once per database. A unique
`model_catalog_seeds` marker and conflict-safe inserts make simultaneous API and
worker startup safe. The marker and initial models commit together. Subsequent
starts do not overwrite edits, re-enable disabled entries, or re-add removed
entries. Updating the fixture alone does not update an existing installation.

In **Settings → Model Registry**, use **OpenAI 모델 동기화** to query the configured
account's model list. Supported GPT text/image families are added to the DB and
immediately become selectable; existing aliases, prices and enabled state are
preserved. Absence from one account's list never deletes an existing model.
Unknown/specialized naming families are excluded because `/v1/models` supplies
IDs, not a complete capability contract. Use **모델 직접 추가** for a known compatible
model, or the equivalent API:

```text
POST  /models                    Register an alias/provider/capability/model ID
PATCH /models/{alias}            Enable or disable a model
POST  /models/sync/openai        Add models from the configured OpenAI account
GET   /models                   Read DB models and provider/usage status
```

An existing alias cannot be remapped through this API; register a new alias to
change the model. Disabled entries remain visible in the management screen and
past artifacts retain their recorded exact model. They are excluded from new
model selections and provider dispatch. No historical records are rewritten.
The API sync does not grant or infer ChatGPT subscription access; subscription
model routes can be registered independently.

### Model availability

The database keeps the operator's enable switch. `GET /models` reports the
effective `enabled` value after applying known provider restrictions. A model
also needs a configured provider for its `status` to be `active` in the picker.
The **Disabled** filter shows unavailable entries and their reasons.

For Vertex AI, `app/model_catalog.py` checks the exact model ID against the
[retirement schedule](https://docs.cloud.google.com/gemini/platform/models/model-versions)
and the supported locations on the model cards. For example,
[`gemini-3.1-flash-image`](https://docs.cloud.google.com/gemini/platform/models/gemini/3-1-flash-image)
supports `global`, `us` and `eu`. A model-specific location takes precedence over
the provider location. A restricted entry has an `unavailable_reason` and
cannot be enabled while the restriction applies. Switching to a supported
location preserves manual disables. An individual request failure never
changes catalog settings. Use the manual switch for other unavailable aliases.

New nodes prefer an available model from the same provider when their default
is unavailable. Existing drafts keep their selection and require an explicit
replacement before running. For a published workflow with a fixed unavailable
model, edit the draft and publish a new version.

### OpenAI models

The server Model Registry now exposes these explicit aliases:

| API alias | Exact model ID |
| --- | --- |
| `openai.text.6.3-astra` | `gpt-6.3-astra` |
| `openai.text.6.2-astra` | `gpt-6.2-astra` |
| `openai.text.6.2-sol` | `gpt-6.2-sol` |
| `openai.text.6.1-terra` | `gpt-6.1-terra` |
| `openai.text.6-luna` | `gpt-6-luna` |
| `openai.image.2.6-sunburst` | `gpt-image-2.6-sunburst` |
| `openai.image.2.6-flare` | `gpt-image-2.6-flare` |

The five text models also have `chatgpt.local.<version>` aliases for the existing
Codex CLI executor. Account model access and an up-to-date Codex CLI are required;
provider configuration status does not verify entitlement to each model.

Select **OpenAI** and an exact model in the Canvas inspector. Text generation,
skills, image description, reference analysis, and scene search use the existing
Responses API capability. Image generation, editing, and character generation
use the Images API with PNG output and the existing quality/aspect settings.
The standalone scene search and image editor now fetch `/models` too, so future
registry additions appear without a second frontend model list.

This is an additive provider catalog change. No Node manifest, config default,
port, definition digest, or published WorkflowVersion changes. Existing aliases
continue to resolve to their previous model. Choose a new alias in a Draft and
publish a new Version to upgrade a saved workflow. The shared Local/Temporal
executor snapshots the selected exact model in new runs and artifacts.

The fixture includes verified rates under `public-rates.2026-12-14.openai-gpt6-image26`
snapshot, valid until 2027-01-14. Text pricing includes cached inputs, 30-minute
cache writes, and the documented >272K long-context adjustment. Other service
tiers, unsupported modalities/cache breakdowns and custom endpoints remain
unresolved. Old tariffs retain their previous expiry; existing receipts are not
rewritten. Calculated public prices are not provider-confirmed charges.
Sync does not invent prices: new entries without a verified `pricing` record
record usage with an unresolved amount. A verified pricing record can be updated
in the DB without a code release. Receipt snapshots keep the tariff used when
the charge was calculated. Other providers' existing tariff catalogs are unchanged.

Official sources checked on 2026-12-14:

- [API model catalog](https://developers.openai.com/api/docs/models)
- [GPT-6.3 migration guide](https://developers.openai.com/api/docs/guides/latest-model)
- [GPT-6.2 Astra](https://developers.openai.com/api/docs/models/gpt-6.2-astra)
- [API pricing](https://developers.openai.com/api/docs/pricing)
- [Image generation](https://developers.openai.com/api/docs/guides/image-generation)
- [Codex models](https://learn.chatgpt.com/docs/models)

Validation: `tests/test_model_catalog.py`, `tests/test_openai_model_catalog.py`, OpenAI provider, scene search,
local subscription agent, billing, Node Registry tests, and `npm run test:models
--workspace apps/web`. SDK and CLI calls in tests use fakes; no paid model canary
is included. The configured OpenAI account's model-list endpoint confirmed access
to all seven newly seeded API models. Apply migration `0016`, restart API/Temporal
workers and rebuild the web app for this initial deployment. Later DB catalog
updates require neither a restart nor a rebuild.
