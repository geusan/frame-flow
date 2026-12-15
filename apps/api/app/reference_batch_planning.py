"""Local authoring planner and estimate math; never submits provider requests."""
from __future__ import annotations

import math
from bisect import bisect_left
from decimal import Decimal


def plan_reference_segments(duration_seconds: float, silences=(), *, fps=24, maximum_seconds=15):
    if not math.isfinite(duration_seconds) or not 0 < duration_seconds <= 600:
        raise ValueError('Reference duration must be positive and no greater than 600 seconds')
    if fps != 24 or maximum_seconds != 15:
        raise ValueError('This H3 authoring plan uses 24fps and a 15-second generation limit')
    total = math.floor(duration_seconds * fps + 1e-6)
    if total < 1:raise ValueError('Reference is shorter than one output frame')
    maximum=15*fps;minimum=4*fps
    pauses=[]
    for start,end in silences:
        if not all(math.isfinite(float(x)) for x in [start,end]):raise ValueError('Invalid silence interval')
        lo=max(1,math.ceil((float(start)+.05)*fps));hi=min(total-1,math.floor((float(end)-.05)*fps))
        if lo<=hi:pauses.append((lo,hi))
    def quiet(frame):return any(lo<=frame<=hi for lo,hi in pauses)
    candidates={0,total,*range(fps,total,fps)}
    for lo,hi in pauses:
        candidates.update([lo,hi,(lo+hi)//2])
    minimum_count=math.ceil(total/maximum)
    for count in range(minimum_count,minimum_count+4):
        candidates.update(round(total*i/count) for i in range(1,count))
    points=sorted(candidates)
    # Lexicographic objective: avoid speech cuts, minimize generations, then
    # billed whole seconds and imbalance. Extra cuts must have a concrete reason.
    best={0:((0,0,0,0),[])}
    for end in points[1:]:
        candidates_for_end=[]
        for start in points[bisect_left(points,end-maximum):bisect_left(points,end)]:
            length=end-start
            if start not in best or (length<minimum and not (start==0 and end==total)):continue
            previous,path=best[start]
            forced=int(end<total and not quiet(end))
            request=max(4,math.ceil(length/fps-1e-9))
            score=(previous[0]+forced,previous[1]+1,previous[2]+request,previous[3]+length*length)
            candidates_for_end.append((score,path+[(start,end,request,forced)]))
        if candidates_for_end:best[end]=min(candidates_for_end,key=lambda item:item[0])
    if total not in best:raise ValueError('Unable to form a valid H3 segment plan')
    score,path=best[total]
    segments=[{'index':i,'start_frame':start,'end_frame':end,'start_seconds':start/fps,
        'duration_seconds':(end-start)/fps,'generation_seconds':request,
        'end_boundary':'end' if end==total else 'silence' if not forced else 'speech_cut_review_required'}
        for i,(start,end,request,forced) in enumerate(path,1)]
    warnings=[]
    if score[0]:warnings.append(f'{score[0]} boundary/ boundaries have no measured pause; review before generation')
    if duration_seconds>300:warnings.append('Voice conversion currently requires audio chunks no longer than 300 seconds')
    return {'schema_version':'reference.batch_plan.v1','source_duration_seconds':duration_seconds,'fps':fps,
        'target_frame_count':total,'target_duration_seconds':total/fps,'segment_count':len(segments),
        'requested_generation_seconds':sum(s['generation_seconds'] for s in segments),
        'segments':segments,'warnings':warnings,'needs_boundary_review':bool(score[0])}


def estimate_reference_budget(plan: dict, *, speech_seconds=None, contingency=.2):
    duration=Decimal(str(plan['source_duration_seconds']))
    speech=duration if speech_seconds is None else Decimal(str(speech_seconds))
    requested=Decimal(plan['requested_generation_seconds'])
    lip_seconds=sum(math.ceil(s['duration_seconds']-1e-9) for s in plan['segments'])
    frames=min(120,math.ceil(float(duration)/2))
    # Explicit planning assumptions; token usage is unknown until analysis runs.
    visual_low=(Decimal(1500+frames*500)*Decimal('5')+Decimal(2000)*Decimal('30'))/Decimal(1000000)
    visual_high=(Decimal(3000+frames*1500)*Decimal('5')+Decimal(8000)*Decimal('30'))/Decimal(1000000)
    audio_low=(duration*20*Decimal('32')+Decimal(math.ceil(float(duration)/45)*1000)*Decimal('10'))/Decimal(1000000)
    audio_high=(duration*50*Decimal('32')+Decimal(math.ceil(float(duration)/45)*3000)*Decimal('10'))/Decimal(1000000)
    transcription=duration*Decimal('.006')/60
    prompt_low=Decimal(plan['segment_count'])*Decimal('.006')
    prompt_high=Decimal(plan['segment_count'])*Decimal('.030')
    voice=speech*Decimal('.12')/60
    lips=Decimal(lip_seconds)*Decimal('5')/60
    base={'voice_conversion_usd':voice,'lip_sync_usd':lips,'analysis_low_usd':visual_low+audio_low+transcription,
        'analysis_high_usd':visual_high+audio_high+transcription,'motion_prompt_low_usd':prompt_low,'motion_prompt_high_usd':prompt_high}
    variants={}
    for resolution,rate in [('2K',Decimal('.13')),('768P',Decimal('.08'))]:
        generation=requested*rate
        low=generation+voice+lips+base['analysis_low_usd']+prompt_low
        high=generation+voice+lips+base['analysis_high_usd']+prompt_high
        variants[resolution]={'generation_usd':generation,'total_low_usd':low,'total_high_usd':high,
            'budget_with_contingency_usd':high*(1+Decimal(str(contingency)))}
    def money(x):return round(float(x),6)
    return {'schema_version':'reference.budget_estimate.v1','currency':'USD','price_checked_on':'2026-10-04',
        'generation_input_video_seconds':0,'generation_input_image_count':1,
        'analysis_sample_frames':frames,'lip_sync_budget_seconds':lip_seconds,'contingency_fraction':contingency,
        **{k:money(v) for k,v in base.items()},'variants':{k:{field:money(v) for field,v in row.items()} for k,row in variants.items()},
        'basis':'List-price estimate; analysis tokens and retries are assumptions, not incurred cost; excludes tax, subscriptions and storage'}
