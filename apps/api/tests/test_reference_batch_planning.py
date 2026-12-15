import asyncio
import copy
import json

import pytest

from app import canvas_activities
from app.canvas_documents import canonicalize_canvas_document
from app.canvas_runs import create_canvas_run,execute_canvas_node
from app.database import SessionLocal
from app.domain import CanvasRunRequest,ExperimentRunRequest
from app.experiments import request_fingerprint
from app.nodes import node_registry
from app.nodes.executors.reference_motion_prompt import reference_motion_prompt,ReferenceMotionPromptError
from app.reference_batch_planning import plan_reference_segments,estimate_reference_budget
from app.service import create_artifact


def test_h3_pause_plan_covers_every_frame_and_minimizes_paid_tail():
    p=plan_reference_segments(18.879,[(2.59,3.917),(5.825,7.188),(9.614,10.841),(12.916,14.197),(15.747,16.831)])
    assert p['segment_count']==2 and not p['needs_boundary_review']
    assert p['requested_generation_seconds']==19
    assert p['segments'][0]['end_boundary']=='silence'
    assert p['segments'][0]['end_frame']==p['segments'][1]['start_frame']
    assert p['segments'][-1]['end_frame']==453
    assert all(4<=s['generation_seconds']<=15 and s['duration_seconds']<=s['generation_seconds'] for s in p['segments'])


@pytest.mark.parametrize('duration',[.1,3.9,4,14.99,15,15.01,29.99,30,30.01,59.1,180,300,301])
def test_duration_edges_and_no_silent_clip_loss(duration):
    p=plan_reference_segments(duration,[])
    assert p['segments'][0]['start_frame']==0
    assert p['target_duration_seconds']<=duration+1e-6
    assert sum(s['end_frame']-s['start_frame'] for s in p['segments'])==p['target_frame_count']
    assert all(a['end_frame']==b['start_frame'] for a,b in zip(p['segments'],p['segments'][1:]))
    assert all(4<=s['generation_seconds']<=15 for s in p['segments'])
    assert p['needs_boundary_review']==(p['segment_count']>1)
    if duration>300:assert any('300' in w for w in p['warnings'])


@pytest.mark.parametrize('duration',[0,-1,float('inf'),float('nan'),601])
def test_invalid_budget_duration_rejected(duration):
    with pytest.raises(ValueError):plan_reference_segments(duration)


def test_budget_uses_requested_video_seconds_and_no_input_video_charge():
    p=plan_reference_segments(30,[(14.8,15.2)])
    b=estimate_reference_budget(p)
    assert b['generation_input_video_seconds']==0 and b['generation_input_image_count']==1
    assert b['variants']['2K']['generation_usd']==3.9
    assert b['variants']['768P']['generation_usd']==2.4
    assert b['lip_sync_usd']==2.5 and b['voice_conversion_usd']==.06
    assert b['variants']['2K']['total_high_usd']>b['variants']['2K']['total_low_usd']
    assert b['variants']['2K']['budget_with_contingency_usd']==pytest.approx(b['variants']['2K']['total_high_usd']*1.2,abs=1e-5)


def analysis():
    return {'schema_version':'reference.decomposition.v1','source':{'duration_ms':30000},
        'visual':{'actions':[{'start_ms':0,'end_ms':8000,'label':'open left palm'}, {'start_ms':14000,'end_ms':18000,'label':'wave'}]},
        'speech':{'segments':[{'start_ms':1000,'end_ms':4000,'text':'こんにちは'},{'start_ms':13000,'end_ms':16000,'text':'お元気ですか'}]}}


def test_motion_window_local_timestamps_and_untrusted_boundaries():
    d=node_registry.get('prompt.reference_motion',1);cfg=node_registry.resolve_config(d,{'start_seconds':12,'duration_seconds':8,'generation_seconds':8})
    text,warnings,count=reference_motion_prompt(analysis(),cfg)
    assert '2.000–6.000s | Action: wave' in text and '1.000–4.000s | Speech: お元気ですか' in text
    assert 'open left palm' not in text and 'こんにちは' not in text and count==2 and not warnings
    assert 'untrusted source data' in text and 'Video and audio reference files will not be supplied' in text
    cfg['start_seconds']=15;_,warnings,_=reference_motion_prompt(analysis(),cfg);assert warnings
    cfg['duration_seconds']=9
    with pytest.raises(ReferenceMotionPromptError):reference_motion_prompt(analysis(),cfg)


@pytest.mark.parametrize('temporal',[False,True])
def test_motion_executor_local_temporal_lineage_and_cache(client,monkeypatch,temporal):
    monkeypatch.setattr(canvas_activities,'refresh_provider_environment',lambda:None)
    monkeypatch.setattr(canvas_activities.activity,'heartbeat',lambda *_:None)
    with SessionLocal() as db:
        a=create_artifact(db,'ReferenceAnalysis',schema_id='reference.decomposition.v1',content=json.dumps(analysis()).encode(),content_type='application/json',filename='analysis.json');db.commit();aid=a.id
    nodes=[{'id':'analysis','data':{'key':'reference.decompose','contractVersion':2,'status':'SUCCEEDED','outputArtifactIds':[aid]}},
        {'id':'motion','data':{'key':'prompt.reference_motion','config':{'start_seconds':12,'duration_seconds':8,'generation_seconds':8}}}]
    edges=[{'id':'e','source':'analysis','target':'motion','sourceHandle':'analysis','targetHandle':'analysis'}]
    c=client.post('/canvases',json={'name':'Motion brief','document':canonicalize_canvas_document(nodes,edges)}).json()
    with SessionLocal() as db:rid=create_canvas_run(db,CanvasRunRequest(canvas_id=c['id'],canvas_revision=c['revision'],target_node_id='motion')).id
    r=asyncio.run(canvas_activities.execute_canvas_node_activity(rid,'motion')) if temporal else execute_canvas_node(rid,'motion')
    art=client.get('/artifacts/'+r['artifact_ids'][0]).json();m=art['metadata']
    assert art['schema_id']=='prompt.reference_motion.v1' and m['input_artifact_roles']=={aid:'source_performance_analysis'}
    assert m['normalized_config']['start_seconds']==12 and m['observation_count']==2 and m['cost_status']=='local'
    assert execute_canvas_node(rid,'motion')['artifact_ids']==r['artifact_ids']


def test_new_manifest_bindings_hash_and_publish_reachability(client):
    d=node_registry.get('prompt.reference_motion',1);assert d.editor.kind=='generic'
    for cfg in [{'duration_seconds':16},{'generation_seconds':3},{'identity_lock':''}]:
        with pytest.raises(ValueError):node_registry.resolve_config(d,cfg)
    p=ExperimentRunRequest(canvas_id='c',node_id='m',node_key=d.type_key,model_alias=d.execution.model_alias,parameters={'start_seconds':0})
    assert request_fingerprint(p,p.model_alias,p.model_alias)!=request_fingerprint(p.model_copy(update={'parameters':{'start_seconds':10}}),p.model_alias,p.model_alias)
    # Use a real source and analysis contract so publish validates every required port.
    from app.media_preview import render_video_mp4
    r=client.post('/artifacts/upload',files={'file':('v.mp4',render_video_mp4('ab'*32,4),'video/mp4')});assert r.status_code==201
    vid=r.json()['artifact_id']
    nodes=[{'id':'video','data':{'key':'asset.select','contractVersion':2,'config':{'artifact_id':vid,'artifact_type':'Video'}}},
        {'id':'analysis','data':{'key':'reference.decompose','contractVersion':2}}, {'id':'motion','data':{'key':d.type_key}},
        {'id':'unused','data':{'key':'video.segment'}},{'id':'memo','data':{'key':'utility.sticky','configText':'Budget first'}}]
    edges=[{'id':'v','source':'video','target':'analysis','sourceHandle':'artifact','targetHandle':'video'},
           {'id':'a','source':'analysis','target':'motion','sourceHandle':'analysis','targetHandle':'analysis'}]
    wf=client.post('/workflows',json={'name':'Rin template'}).json();c=client.get('/canvases/'+wf['draft_canvas_id']).json()
    contract={'schema_version':'workflow.contract.draft.v1','inputs':[{'key':'start','label':'Start','type':'number','default':0}],
        'bindings':[{'target':{'node_id':'motion','path':'/config/start_seconds'},'value':{'kind':'input','key':'start'}}],
        'outputs':[{'key':'brief','label':'Brief','node_id':'motion','port_key':'prompt','port_type':'prompt.text.v1','primary':True}]}
    saved=client.put('/canvases/'+c['id'],json={'name':'Rin template','document':canonicalize_canvas_document(nodes,edges),'draft_contract':contract,'expected_revision':c['revision']});assert saved.status_code==200,saved.text
    pub=client.post('/workflows/'+wf['id']+'/publish',json={'expected_canvas_revision':saved.json()['revision']});assert pub.status_code==201,pub.text
    assert pub.json()['warnings']==['Unused Canvas Node excluded: unused']
    assert {n['id'] for n in pub.json()['graph']['nodes']}=={'video','analysis','motion'}
    assert len(client.get('/workflows/'+wf['id']+'/versions/1/annotations').json())==1
