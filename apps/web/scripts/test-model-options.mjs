import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { registryModelOptions } from '../src/lib/model-options.ts';
import { modelOptionsForDefinition } from '../src/features/nodes/model-options.ts';

const root = new URL('../../api/app/nodes/definitions/', import.meta.url);
const definitions = readdirSync(root).filter(name => name.endsWith('.json')).flatMap(name => JSON.parse(readFileSync(new URL(name, root))));
const textVersions = ['6.3-astra', '6.2-astra', '6.2-sol', '6.1-terra', '6-luna'];
const imageVersions = ['2.6-sunburst', '2.6-flare'];
const models = [
  ...textVersions.map(version => ({ logical_alias: `openai.text.${version}`, exact_model_id: `gpt-${version}`, modality: 'text', configured: true })),
  ...textVersions.map(version => ({ logical_alias: `chatgpt.local.${version}`, exact_model_id: `gpt-${version}`, modality: 'text', configured: true })),
  ...imageVersions.map(version => ({ logical_alias: `openai.image.${version}`, exact_model_id: `gpt-image-${version}`, modality: 'image', configured: true })),
  { logical_alias: 'openai.chat.latest', exact_model_id: 'chat-latest', modality: 'chat', configured: true },
  { logical_alias: 'openai.tts.default', exact_model_id: 'gpt-4o-mini-tts', modality: 'tts', configured: true },
];
assert.equal(registryModelOptions(models, 'openai', ['text', 'chat']).length, 6);
assert.deepEqual(registryModelOptions(models, 'openai', ['image']).map(model => model.label), imageVersions.map(version => `gpt-image-${version}`));
assert.deepEqual(registryModelOptions([], 'openai', ['text']), []);
const discovered = { logical_alias: 'openai.text.future-test', exact_model_id: 'gpt-future-test', modality: 'text', configured: true, enabled: true };
assert.ok(registryModelOptions([...models, discovered], 'openai', ['text']).some(model => model.value === discovered.logical_alias));
assert.ok(!registryModelOptions([{ ...discovered, enabled: false }], 'openai', ['text']).length);
for (const [key, version, prefix, expected] of [
  ['llm.assistant', 1, 'openai.text.', textVersions],
  ['llm.assistant', 2, 'openai.text.', textVersions],
  ['image.describe', 1, 'openai.text.', textVersions],
  ['reference.decompose', 2, 'openai.text.', textVersions],
  ['agent.execute', 1, 'chatgpt.local.', textVersions],
  ['image.generate', 1, 'openai.image.', imageVersions],
  ['character.generate', 2, 'openai.image.', imageVersions],
  ['character.generate', 3, 'openai.image.', imageVersions],
]) {
  const definition = definitions.find(item => item.type_key === key && item.contract_version === version);
  assert.ok(definition, `${key}@${version}`);
  const options = modelOptionsForDefinition(definition, models);
  for (const model of expected) assert.ok(options.some(option => option.value === `${prefix}${model}` && option.configured), `${key}@${version}: ${prefix}${model}`);
  assert.ok(!options.some(option => option.value === 'openai.tts.default'));
}
console.log('Registry model options: latest text/image/subscription models, capability filtering and existing contracts passed.');
