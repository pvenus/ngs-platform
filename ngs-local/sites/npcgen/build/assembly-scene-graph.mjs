import {validAssemblySceneState} from './assembly-contract.mjs';

const events = {
  'prop.state': '프랍 상태가 바뀌면',
  'puzzle.completed': '퍼즐을 완료하면',
  'story.completed': '스토리 연출을 끝내면',
  'region.enter': '맵 구역에 도착하면',
  'area.enter': '맵 좌표에 접근하면',
};
const identifier = /^[a-z][a-z0-9-]{0,63}$/u;
const label = (item, fallback) => item?.name || item?.label || item?.title || fallback;
const tuple = item => Array.isArray(item) ? item : [item.id, label(item, item.id)];
const parseFlags = value => value.split(/[,\s]+/u).filter(Boolean);
const unique = pairs => [...new Map(pairs).entries()];
const wellTransitions = {bowl:['carried-empty','carried-filled','altar-filled'],lid:['open']};

export function mountAssemblySceneGraph(host, {
  flow, graph, story, puzzles = [], canEdit = false, onChange, signal, onSelectTrigger,
} = {}) {
  if (signal?.aborted) return;
  const doc = host.ownerDocument;
  const make = (tag, text, cls) => {
    const node = doc.createElement(tag);
    if (text != null) node.textContent = text;
    if (cls) node.className = cls;
    return node;
  };
  const node = make('section', null, 'ngs-scene-graph');
  node.setAttribute('aria-label', '씬 진행 그래프');
  const css = make('link');
  css.rel = 'stylesheet';
  css.href = new URL('./assembly-scene-graph.css',import.meta.url).href;
  const body = make('div');
  node.append(css,make('h3','씬 진행 그래프'),body);
  host.replaceChildren(node);

  const canChange = Boolean(canEdit && typeof onChange === 'function');
  let data = structuredClone(flow?.sceneState ?? {rules: [], waypoints: []});
  let selection = null;
  const regions = new Map((graph?.regions ?? []).map(tuple));
  const edges = (graph?.connections ?? []).map(edge => [edge.id, label(edge, edge.id) +
    (edge.from && edge.to ? ' · ' + (regions.get(edge.from) ?? edge.from) + ' → ' + (regions.get(edge.to) ?? edge.to) : '')]);
  const edgeNames = new Map(edges);
  const beats = new Map((story?.script?.beats ?? []).map(beat => [
    beat.id, (beat.text || beat.direction || beat.id).slice(0, 60),
  ]));
  const completion = unique(puzzles.flatMap(p => {
    if (Array.isArray(p)) return [p];
    return [[p.id,label(p,p.id)], ...(p.sprinkle?.id ? [[p.sprinkle.id,'물 뿌리기 · '+p.sprinkle.id]] : []),
      ...(p.trail?.points?.length ? [[p.trail.points.at(-1).id,'마지막 흔적 · '+p.trail.points.at(-1).id]] : []),
      ...(p.trail?.epilogue ? [[p.trail.epilogue.id,'마지막 조사 · '+p.trail.epilogue.id]] : [])];
  }));
  const propStates = new Map();
  const props = unique(puzzles.flatMap(p => {
    if (Array.isArray(p)) return [];
    const transitions = new Map();
    for (const rule of p.definition?.rules ?? []) {
      if (!rule?.to?.role || !rule.to.state) continue;
      const previous = transitions.get(rule.to.role) ?? [];
      transitions.set(rule.to.role,[...new Set([...previous,rule.to.state])]);
    }
    if (!transitions.size && p.type === 'binari.ritual-well-water-demo')
      for (const [role,states] of Object.entries(wellTransitions)) transitions.set(role,states);
    return [...transitions].map(([role,states]) => {
      const id = p.id+':'+role;
      propStates.set(id,states);
      return [id,label(p,p.id)+' · '+role];
    });
  }));
  const triggers = flow?.triggers ?? [];
  const triggerOptions = triggers.map((trigger,i)=>[trigger.id,'트리거 '+(i+1)+' · '+(trigger.fromBeatId ?? '')]);
  const eventOptions = Object.entries(events).slice(0,3);
  function targetsFor(event) {
    if (event === 'prop.state') return props;
    if (event === 'puzzle.completed') return completion;
    return triggerOptions;
  }
  const targetLabel = (event,id) => (event==='region.enter'||event==='area.enter'?regions:new Map(targetsFor(event))).get(id) ?? id;
  const summary = rule => (events[rule.event] ?? rule.event)+' · '+targetLabel(rule.event,rule.targetId)+(rule.state?' · '+rule.state:'');
  function button(text, action, cls) {
    const b = make('button',text,cls);
    b.type = 'button';
    b.addEventListener('click',action);
    return b;
  }
  function field(text, control) {
    const l = make('label',null,'sg-field');
    l.append(make('span',text),control);
    return l;
  }
  function select(options,value) {
    const s = make('select');
    const available = options.some(([v])=>v===value);
    for (const [id,name] of [['','선택'],...options,...(value&&!available?[[value,'현재 값 · '+value]]:[])]) {
      const o = make('option',name);
      o.value = id;
      s.append(o);
    }
    s.value = value ?? '';
    s.disabled = !canChange;
    return s;
  }
  function input(value) {
    const i = make('input');
    i.type='text';
    i.value=value;
    i.disabled=!canChange;
    return i;
  }
  const status = make('p',null,'sg-error');
  status.setAttribute('role','status');
  const invalid = message => {status.textContent=message; return false;};
  function validFlags(flags) {
    return flags.length>=1 && flags.length<=16 && new Set(flags).size===flags.length && flags.every(f=>identifier.test(f));
  }
  function save(next, nextSelection) {
    if (signal?.aborted || !canChange) return;
    const flags = new Set(next.rules.flatMap(r=>r.set));
    const missing = [...new Set(next.waypoints.flatMap(w=>w.requires).filter(f=>!flags.has(f)))];
    if (missing.length) return invalid('웨이포인트에 쓰이는 상태를 먼저 수정하세요: '+missing.join(', '));
    if (!validAssemblySceneState(next,triggers)) return invalid('중복 이벤트 또는 유효하지 않은 조건이 있습니다.');
    data = next;
    selection = nextSelection;
    render();
    onChange(structuredClone(data));
  }
  function choose(kind,i) {
    selection={kind,i};
    render();
    body.querySelector('.sg-edit :is(select,input,button):not([disabled])')?.focus();
  }
  function edit(root) {
    if (!selection) return;
    const {kind,i}=selection;
    if (kind==='trigger') return;
    const draft = i<0 ? null : data[kind][i];
    if(i>=0 && !draft) return;
    const form = make('form',null,'sg-edit');
    form.append(make('h4',kind==='rules'?'씬 상태 규칙':'웨이포인트 활성 조건'));
    let read;
    if (kind==='rules') {
      const event=select(eventOptions,draft?.event ?? 'prop.state');
      const variable=make('div',null,'sg-field');
      const flags=input(draft?.set.join(', ') ?? '');
      let target,state;
      const setup=(targetId='',stateValue='')=>{
        variable.replaceChildren();
        target=select(targetsFor(event.value),targetId);
        variable.append(field('대상',target));
        const showState=(value='')=>{
          state?.closest('label')?.remove();
          state=null;
          if(event.value!=='prop.state') return;
          const options=propStates.get(target.value);
          state=options?select(options.map(x=>[x,x]),value):input(value);
          variable.append(field('도달한 프랍 상태',state));
        };
        if(!targetsFor(event.value).length) variable.append(make('small','이 이벤트에 연결할 대상이 없습니다.'));
        showState(stateValue);
        target.addEventListener('change',()=>showState());
      };
      setup(draft?.targetId,draft?.state);
      event.addEventListener('change',()=>setup());
      form.append(field('진행 상태가 바뀌는 조건',event),variable,field('설정할 상태 이름 (쉼표로 구분)',flags));
      read=()=>{
        const set=parseFlags(flags.value);
        if (!target.value || !targetsFor(event.value).some(([id])=>id===target.value)) return invalid('목록에서 이벤트 대상을 선택하세요.');
        if (event.value==='prop.state' && !identifier.test(state?.value.trim() ?? '')) return invalid('프랍 상태 이름을 지정하세요.');
        if (!validFlags(set)) return invalid('상태 이름은 중복 없이 1~16개 입력하세요. 영문 소문자로 시작하고 소문자·숫자·하이픈만 쓸 수 있어요.');
        return {event:event.value,targetId:target.value,...(state?{state:state.value.trim()}:{}),set};
      };
    } else {
      const available = edges.filter(([id])=>!data.waypoints.some((w,j)=>j!==i&&w.portalId===id));
      const portal=select(available,draft?.portalId);
      const known=[...new Set(data.rules.flatMap(r=>r.set))];
      const checks=make('fieldset');
      checks.append(make('legend','모두 충족해야 하는 씬 상태'));
      const flags=known.map(flag=>{
        const c=make('input');
        c.type='checkbox';c.value=flag;c.checked=draft?.requires.includes(flag)??false;c.disabled=!canChange;
        const l=make('label',null,'sg-chipline');l.append(c,doc.createTextNode(flag));
        checks.append(l);
        return c;
      });
      if (!known.length) checks.append(make('p','씬 상태 규칙을 먼저 추가하세요.'));
      form.append(field('맵 웨이포인트 연결',portal),checks);
      read=()=>{
        const requires=flags.filter(c=>c.checked).map(c=>c.value);
        if (!edgeNames.has(portal.value)||!available.some(([id])=>id===portal.value)) return invalid('아직 조건이 없는 맵 연결을 선택하세요.');
        if (!validFlags(requires)) return invalid('웨이포인트에 필요한 상태를 1~16개 선택하세요.');
        return {portalId:portal.value,requires};
      };
    }
    if(canChange){
      const actions=make('div',null,'sg-chipline');
      const apply=make('button','초안에 적용');apply.type='submit';
      actions.append(apply);
      if (draft) actions.append(button('이 조건 삭제',()=>{
        const next=structuredClone(data);
        next[kind].splice(i,1);
        save(next,null);
      }));
      actions.append(button('닫기',()=>{selection=null;render();}));
      form.append(actions);
    }
    form.addEventListener('submit',ev=>{
      ev.preventDefault();
      if(!canChange || signal?.aborted) return;
      const row=read();
      if(!row)return;
      const next=structuredClone(data);
      if(i<0) next[kind].push(row);
      else next[kind][i]=row;
      save(next,{kind,i:i<0?next[kind].length-1:i});
    });
    root.append(form);
  }
  function render() {
    status.textContent='';
    const root = make('div');
    root.append(make('h4','스토리 연출 순서'));
    const lane=make('ol',null,'sg-lane');
    triggers.forEach((t,i)=>{
      const li=make('li');
      if(i){const arrow=make('span','→');arrow.setAttribute('aria-hidden','true');li.append(arrow);}
      const b=button('',()=>{
        selection={kind:'trigger',i};
        render();
        onSelectTrigger?.(i);
      },'sg-card');
      b.disabled=typeof onSelectTrigger!=='function';
      b.setAttribute('aria-pressed',String(selection?.kind==='trigger'&&selection.i===i));
      b.append(make('strong',(i+1)+'. '+(events[t.kind]??t.kind)),
        make('span',targetLabel(t.kind,t.targetId)??'대상 미지정'),
        make('small',(beats.get(t.fromBeatId)??t.fromBeatId??'미지정')+' → '+(beats.get(t.toBeatId)??t.toBeatId??'미지정')));
      if(t.area) b.append(make('small',`좌표 ${t.area.x}%, ${t.area.y}% · 범위 ${t.area.radius}%`));
      if(t.warp) b.append(make('small',`워프: ${regions.get(t.warp.regionId)??t.warp.regionId} · ${t.warp.x}%, ${t.warp.y}% · ${t.warp.facing}`));
      if(t.lockControls || t.playbackRate) b.append(make('small',[t.lockControls?'조작 잠금':null,t.playbackRate?t.playbackRate+'배속':null].filter(Boolean).join(' · ')));
      li.append(b);lane.append(li);
    });
    root.append(triggers.length?lane:make('p','등록된 스토리 트리거가 없습니다.'));
    const heading=make('div',null,'sg-chipline');
    heading.append(make('h4','이벤트 → 씬 상태 → 맵 웨이포인트'));
    if(canChange){
      const addRule=button('상태 규칙 추가',()=>choose('rules',-1));
      addRule.disabled=data.rules.length>=64;
      const addWaypoint=button('웨이포인트 조건 추가',()=>choose('waypoints',-1));
      addWaypoint.disabled=data.waypoints.length>=32||!edges.some(([id])=>!data.waypoints.some(w=>w.portalId===id));
      heading.append(addRule,addWaypoint);
    }
    root.append(heading);
    const deps=make('ul',null,'sg-deps');
    const active=(b,kind,i)=>b.setAttribute('aria-pressed',String(selection?.kind===kind&&selection.i===i));
    data.rules.forEach((r,i)=>{
      const li=make('li');
      const b=button(summary(r),()=>choose('rules',i));active(b,'rules',i);
      li.append(b,make('span','→'),make('code',r.set.join(' + ')));
      deps.append(li);
    });
    data.waypoints.forEach((w,i)=>{
      const li=make('li');
      const b=button(edgeNames.get(w.portalId)??w.portalId,()=>choose('waypoints',i));active(b,'waypoints',i);
      li.append(make('code',w.requires.join(' + ')),make('span','→'),b);
      deps.append(li);
    });
    root.append(deps);
    if(!data.rules.length&&!data.waypoints.length) root.append(make('p','저장할 씬 상태나 조건이 지정된 웨이포인트가 없습니다.'));
    edit(root);
    root.append(status);
    body.replaceChildren(root);
  }
  render();
  return node;
}
