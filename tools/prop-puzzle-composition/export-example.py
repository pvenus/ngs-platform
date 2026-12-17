"""Read a published assembly export; generate an isolated composition proof, not an NGS write."""
import json
import sys

source = json.load(open(sys.argv[1]))
data = source['content']
market = next(a for a in data['playback']['actions'] if a['type']=='memory')
params=market['params']
pit = next(p for p in data['playback']['propRecipes'] if p['params'].get('dig'))
placements={p['id']:p for p in data['mapObjects']['props']}
def c(child,state): return dict(child=child,state=state)
def slot(id,prop_id,kind,initial,*states):
    if prop_id is not None: assert prop_id in placements
    return dict(id=id,propId=prop_id,type=kind,initial=initial,states=[initial,*states])
def rule(id,child,to,*,only=(),assign=(),output=None):
    return dict(id=id,triggerChild=child,to=to,all=list(only),assign=list(assign),output=output)
children=[slot('market',None,'composite','examining','offer','complete')]
rules=[]
checked=[]
types=[]
soft_id=None
for p in params['props']:
    kind=p['material']
    key=p['id']
    if kind=='soft': soft_id=key
    rub=next(x for x in p['puzzles'] if x['type']=='rub')
    types.append(dict(child=key+'/rub',distance=rub['distance'],minSeconds=rub['minRubSeconds'],
                      cursorGauge='radial',motionParticle='air' if kind=='soft' else 'sparks'))
    children.extend([
        slot(key+'/rub',key,'drag-distance','ready','running','complete'),
        slot(key+'/buy',key,'purchase','consider','disabled','offer','purchased'),
        slot(key+'/put',key,'detail-button','enabled','disabled','closed')])
    checked.append(c(key+'/rub','complete'))
    if kind=='rough':
        rules.append(rule(key+'/rough-checked',key+'/rub','complete',assign=[c(key+'/buy','disabled')]))
assert soft_id
for state in checked:
    rules.append(rule(state['child']+'/all',state['child'],'complete',
        only=[c('market','examining'),*checked],
        assign=[c('market','offer'),c(soft_id+'/buy','offer'),c(soft_id+'/put','disabled')]))
rules.append(rule('finish-market',soft_id+'/buy','purchased',
    only=[c('market','offer')],assign=[c('market','complete')],output='market-completed'))
dig=pit['params']['dig']
buried=next(p['id'] for p in placements.values() if p['title']=='땅에 묻힌 온이의 태항아리')
result=dict(
    sourceRevision=source['revision'],
    market=dict(id=params['id'],children=children,rules=rules),
    dig=dict(id='oni-burial-dig',children=[
        slot('dig',pit['propId'],'drag-interval','ready','digging','complete'),
        slot('reward',buried,'prop-visibility','hidden','exposed')],
        rules=[rule('dig-finished','dig','complete',assign=[c('reward','exposed')],output='buried-jar-uncovered')]),
    bindings=dict(market=dict(triggerProp=params['triggerProp'],startState=market['stateId'],
        entryState=params['entryStateId'],exitState=params['completionStateId']),
        dig=dict(triggerProp=pit['propId'],startState=placements[pit['propId']]['activationStateId'],
                 rewardProp=buried,rewardState=placements[buried]['activationStateId'])),
    settings=dict(dragRub=types,dig=dict(cursorGauge='radial',motionParticle='soil',
        scoopSeconds=dig['surface']['scoopSeconds'],brushRadius=dig['surface']['brushRadius'],
        clearDepth=dig['find']['clearDepth'],clearFraction=dig['find']['clearFraction'])))
print(json.dumps(result,ensure_ascii=False,indent=2))
