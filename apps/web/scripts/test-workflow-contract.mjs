import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { renameWorkflowInput, bindingValue, workflowOutputOptions, workflowTargets, outputReachability } from '../src/features/workflows/draft-contract.ts';
import { migrateStoredGraph } from '../src/features/nodes/legacy-canvas-loader.ts';
import { latestNodeTemplates, nodeTemplateFromDefinition } from '../src/features/nodes/contracts.ts';

const root = new URL('../../api/app/nodes/', import.meta.url);
const definitions = readdirSync(new URL('definitions/', root)).filter(name => name.endsWith('.json')).flatMap(name => JSON.parse(readFileSync(new URL(`definitions/${name}`, root))));
const ports = JSON.parse(readFileSync(new URL('port_types.v1.json', root)));
const contract = { schema_version: 'workflow.contract.draft.v1', inputs: [{key:'topic', type:'prompt'}, {key:'place', type:'string'}], bindings: [
  {target:{node_id:'a',path:'/config/text'},value:{kind:'template',template:'{{topic}} / {{topic}} at {{place}}',input_keys:['topic','place']}},
  {target:{node_id:'b',path:'/config/text'},value:{kind:'input',key:'topic'}},
], outputs: [] };
const renamed = renameWorkflowInput(contract,0,{key:'subject'});
assert.equal(renamed.bindings[0].value.template, '{{subject}} / {{subject}} at {{place}}');
assert.deepEqual(renamed.bindings[0].value.input_keys,['subject','place']);
assert.equal(renamed.bindings[1].value.key,'subject');
assert.equal(contract.inputs[0].key,'topic');
assert.deepEqual(bindingValue('template','{{a}} {{b}} {{a}}').input_keys,['a','b']);
const templates = definitions.map(definition => nodeTemplateFromDefinition(definition, ports));
const saved = {nodes:[{id:'old',position:{x:5,y:8},data:{key:'image.motion',contractVersion:1,config:{duration_seconds:8}}}, {id:'unknown',position:{x:8,y:9},data:{key:'video.future_frame_extract',config:{opaque:true}}}], edges:[{id:'edge',source:'unknown',target:'old',sourceHandle:'future-output',targetHandle:'future-input'}]};
const loaded = migrateStoredGraph(saved,templates);
assert.equal(loaded.nodes.length,2);
assert.equal(loaded.nodes[0].data.contractVersion,1);
assert.equal(loaded.nodes[0].data.config.duration_seconds,8);
assert.deepEqual(loaded.nodes[1].data.config,{opaque:true});
assert.equal(loaded.nodes[1].data.executable,false);
assert.equal(loaded.edges[0].sourceHandle,'future-output');
assert.equal(loaded.edges[0].targetHandle,'future-input');
assert.ok(latestNodeTemplates(definitions,ports).every(template => definitions.some(definition => definition.type_key===template.data.key && definition.contract_version===template.data.contractVersion && definition.lifecycle==='ACTIVE')));
const prompt = {id:'prompt',data:{...templates.find(item=>item.data.key==='prompt.input').data}};
assert.ok(workflowTargets([prompt],definitions).some(target=>target.path==='/config/text'));
const options = workflowOutputOptions([prompt],definitions);
assert.equal(options[0].portType,'prompt.text.v1');
assert.deepEqual([...outputReachability([{node_id:'a'},{node_id:'b'}],[{source:'root',target:'a'},{source:'root',target:'b'},{source:'unused',target:'unused'}])].sort(),['a','b','root']);
console.log('Workflow authoring: shared inputs, token rename, typed outputs, reachability, pinned versions and lossless unknown graph load passed.');
const {workflowVersionDiff}=await import('../src/features/workflows/version-diff.ts');
const before={graph:{nodes:[{id:'a',config:{text:'old'}}],edges:[]}, input_schema:{inputs:[]},bindings:{bindings:[]},output_schema:{outputs:[]}};
const after=structuredClone(before);after.graph.nodes[0].config.text='new';
assert.deepEqual(workflowVersionDiff(before,after),[{path:'nodes.a.config.text',before:'old',after:'new'}]);
assert.deepEqual(workflowVersionDiff(before,structuredClone(before)),[]);
console.log('Frozen version diff compares stored configs without consulting registry defaults.');
const {inputPortMatches}=await import('../src/lib/canvas-model.ts');
const modelNode={id:'model',data:templates.find(item=>item.data.key==='character.auto_rig' && item.data.contractVersion===1).data};
assert.equal(modelNode.data.outputPorts.length,2);
assert.ok(inputPortMatches(modelNode,modelNode.data.inputPorts[0].key,0));
assert.ok(inputPortMatches(modelNode,`input-${modelNode.data.inputTypes[0]}-0`,0));
assert.ok(!inputPortMatches(modelNode,'missing',0));
const imageGenerator={id:'image',data:templates.find(item=>item.data.key==='image.generate').data};
assert.ok(inputPortMatches(imageGenerator,'prompt',0));
assert.ok(inputPortMatches(imageGenerator,'input-Prompt-0',0));
console.log('Manifest port metadata includes all outputs and supports canonical/legacy input handles.');
for (const key of ['video.frame_extract','video.animate_image']) {
  const definition = definitions.find(d=>d.type_key===key);
  const template = templates.find(t=>t.data.key===key);
  assert.equal(definition.editor.kind,'generic');
  assert.ok(template.data.executable);
  assert.equal(template.data.outputPorts.length,1);
  assert.ok(workflowTargets([{id:key,data:template.data}],definitions).length>0);
}
assert.equal(templates.find(t=>t.data.key==='video.frame_extract').data.outputPorts[0].type,'media.image.v1');
assert.equal(templates.find(t=>t.data.key==='video.animate_image').data.inputPorts.find(p=>p.key==='image').required,true);
const {nodeHumanGateMode}=await import('../src/features/nodes/contracts.ts');
assert.equal(nodeHumanGateMode(definitions.find(d=>d.type_key==='candidate.select')),'select_artifact');
assert.equal(nodeHumanGateMode(definitions.find(d=>d.type_key==='timeline.compose' && d.contract_version===1)),'approve');
assert.equal(nodeHumanGateMode(definitions.find(d=>d.type_key==='image.generate')),undefined);
console.log('Manifest human gate policy preserves legacy approval and candidate-selection semantics.');
const imageDescription = definitions.find(d => d.type_key === 'image.describe' && d.contract_version === 1);
const imageDescriptionTemplate = nodeTemplateFromDefinition(imageDescription, ports);
assert.equal(imageDescription.editor.kind, 'generic');
assert.equal(imageDescriptionTemplate.data.inputPorts.find(p => p.key === 'image').type, 'media.image.v1');
assert.equal(imageDescriptionTemplate.data.outputPorts[0].type, 'prompt.text.v1');
assert.ok(workflowTargets([{id:'describe',data:imageDescriptionTemplate.data}],definitions).some(t => t.path === '/config/instructions'));
const descriptionRoundTrip = migrateStoredGraph({nodes:[{id:'describe',position:{x:20,y:30},data:{...imageDescriptionTemplate.data,config:{instructions:'Describe visible action only.',image_detail:'high',max_output_tokens:2400}}}],edges:[]},templates);
assert.equal(descriptionRoundTrip.nodes[0].data.config.instructions, 'Describe visible action only.');
console.log('Image description: Registry library, generic editor, image/prompt ports and workflow-input exposure passed.');
for (const key of ['prompt.extract_section', 'prompt.combine']) {
  const definition = definitions.find(d => d.type_key === key && d.contract_version === 1);
  const template = nodeTemplateFromDefinition(definition, ports);
  assert.equal(definition.editor.kind, 'generic');
  assert.equal(template.data.outputPorts[0].type, 'prompt.text.v1');
  assert.ok(template.data.inputPorts.every(port => port.type === 'prompt.text.v1'));
  assert.ok(template.data.executable);
}
assert.ok(workflowTargets([{id:'section',data:templates.find(t=>t.data.key==='prompt.extract_section').data}],definitions).some(t=>t.path==='/config/heading'));
assert.equal(templates.find(t=>t.data.key==='prompt.combine').data.inputPorts.length,2);
console.log('Prompt composition: registered generic editors, two distinct typed inputs and section-heading binding passed.');

const motionBrief = latestNodeTemplates(definitions, ports).find(t => t.data.key === 'prompt.reference_motion');
assert.ok(motionBrief?.data.executable);
assert.equal(definitions.find(d => d.type_key === 'prompt.reference_motion' && d.contract_version === 1).editor.kind, 'generic');
assert.equal(motionBrief.data.inputPorts[0].type, 'data.reference_analysis.v1');
assert.equal(motionBrief.data.outputPorts[0].type, 'prompt.text.v1');
assert.ok(workflowTargets([{id:'brief', data:motionBrief.data}], definitions).some(t => t.path === '/config/start_seconds'));

const registeredTemplates = latestNodeTemplates(definitions, ports);
function genericContract(key) {
  const template = registeredTemplates.find(t => t.data.key === key);
  assert.ok(template?.data.executable);
  const definition = definitions.find(d => d.type_key === key && d.contract_version === 1);
  assert.equal(definition.editor.kind, 'generic');
  return template.data;
}
const narration = genericContract('audio.narrate');
const rig = genericContract('avatar.prepare');
const performance = genericContract('avatar.motion');
const renderer = genericContract('avatar.render');
const overlay = genericContract('video.avatar_overlay');
assert.equal(narration.inputPorts[0].type, 'prompt.text.v1');
assert.equal(narration.outputPorts[0].type, performance.inputPorts[0].type);
assert.equal(narration.config.voice_id, '5n5gqmaQi9Ewevrz7bOS');
assert.ok(workflowTargets([{id:'speech',data:narration}], definitions).some(t => t.path === '/config/voice_id'));
assert.deepEqual(renderer.inputPorts.map(p => p.type),[rig.outputPorts[0].type,performance.outputPorts[0].type]);
assert.equal(overlay.inputPorts[1].type, renderer.outputPorts[0].type);
assert.deepEqual(overlay.inputPorts.map(p => p.key), ['background', 'avatar']);
assert.equal(overlay.outputPorts[0].type, 'media.video.v1');
const photos = genericContract('video.photo_overlay');
assert.deepEqual(photos.inputPorts.map(p => [p.key, p.type]), [
  ['background', 'media.video.v1'], ['badge', 'media.image.v1'], ['detail', 'media.image.v1'],
]);
assert.equal(photos.outputPorts[0].type, overlay.outputPorts[0].type);
assert.equal(photos.config.upper_segments, '');
assert.ok(workflowTargets([{id:'photos', data:photos}], definitions).some(t => t.path === '/config/upper_segments'));
console.log('Avatar and narration contracts passed.');

const textRegion = genericContract('image.text_region');
const placedImage = genericContract('image.place_region');
const layers = genericContract('video.overlay_layers');
assert.equal(textRegion.config.visible, true);
assert.equal(textRegion.config.content, '');
assert.equal(textRegion.config.center_y, 1353);
assert.equal(layers.inputPorts[1].multiple, true);
assert.deepEqual(layers.inputPorts.map(p => [p.key, p.type]), [
  ['background', 'media.video.v1'], ['layers', textRegion.outputPorts[0].type],
]);
assert.equal(layers.outputPorts[0].type, 'media.video.v1');
assert.equal(placedImage.inputPorts[0].key, 'graphic');
assert.equal(placedImage.inputPorts[0].type, 'media.image.v1');
assert.equal(placedImage.outputPorts[0].type, layers.inputPorts[1].type);
assert.equal(placedImage.config.scale_percent, 100);
const regions = ['headline', 'support'].map((id, i) => ({
  id, position: {x: 0, y: i * 400},
  data: {...textRegion, config: {...textRegion.config, content: i ? '001-002' : 'Title', visible: !i}},
}));
const fields = workflowTargets(regions, definitions);
for (const key of ['prefix','heading','content','color','font_size','center_y','visible']) {
  assert.equal(fields.filter(t => t.path === '/config/'+key).length, 2);
}
assert.ok(!fields.some(t => t.path === '/config/font_artifact_id'));
const avatar = {
  id: 'avatar', position: {x: 400, y: 800},
  data: {...placedImage, config: {...placedImage.config, center_x: 144, center_y: 1750, scale_percent: 60}},
};
assert.deepEqual(workflowTargets([avatar], definitions).map(t => t.path).sort(), [
  '/config/center_x', '/config/center_y', '/config/scale_percent', '/config/visible',
]);
regions.push(avatar);
const restored = migrateStoredGraph({nodes:regions, edges:[]}, templates);
assert.equal(restored.nodes[1].data.config.content, '001-002');
assert.equal(restored.nodes[1].data.config.visible, false);
assert.equal(restored.nodes[0].data.config.content, 'Title');
assert.deepEqual(restored.nodes[2].data.config, avatar.data.config);
console.log('Template regions: typed layer stack, independent fields and draft round-trip passed.');

const poseReview = definitions.find(d => d.type_key === "image.pose_review" && d.contract_version === 1);
const reviewTemplate = nodeTemplateFromDefinition(poseReview,ports);
assert.equal(poseReview.editor.kind,"generic");
assert.ok(templates.some(template => template.id === reviewTemplate.id));
assert.deepEqual(reviewTemplate.data.inputPorts.map(p=>p.key), ["result","pose","appearance"]);
assert.ok(reviewTemplate.data.inputPorts.every(p=>p.type==="media.image.v1" && p.required && !p.multiple));
assert.equal(reviewTemplate.data.outputPorts[0].type, "data.text.v1");
assert.equal(reviewTemplate.data.config.image_detail, "high");
assert.ok(workflowTargets([{id:"review",data:reviewTemplate.data}],definitions).some(t=>t.path==="/config/instructions"));
console.log("Registry pose review library, typed ports, generic editor and binding passed.");

for (const [key, field, value] of [['video.excerpt','start_ms',0], ['video.reframe','zoom',1], ['image.text_region','outline',0]]) {
  const data = genericContract(key);
  assert.equal(data.config[field], value);
  assert.ok(workflowTargets([{id:'clip',data}], definitions).some(t => t.path === '/config/'+field));
}
assert.equal(textRegion.contractVersion, 2);
assert.equal(genericContract('video.excerpt').outputPorts[0].type, genericContract('video.reframe').inputPorts[0].type);
