const $=id=>document.getElementById(id);
const csrf=document.querySelector('meta[name=design-csrf]').content;
async function send(path,data){
 const res=await fetch(path,{method:data===undefined?'GET':'POST',headers:{'x-design-csrf':csrf,...(data===undefined?{}:{'content-type':'application/json'})},...(data===undefined?{}:{body:JSON.stringify(data)})});
 if(!res.ok)throw Error('관리 요청을 완료하지 못했어요.');
 return res.json();
}
async function status(){
 try{const s=await send('/api/status?refresh=1');$('connection').textContent=s.connected?'연결됨 · 내 ChatGPT 계정':'연결되지 않음';}
 catch{$('connection').textContent='상태 확인 실패';}
}
function rows(id,values){$(id).replaceChildren(...values.map(v=>{const li=document.createElement('li');li.textContent=v;return li;}));}
async function dashboard(init=false){
 const data=await send('/api/manage');
 if(init)$('preferences').value=data.preferences;
 $('stats').textContent='원본 추천 '+data.batches+'회 · 선택 '+data.selected+'회. 최근 '+data.retention.minimumHot+'회와 유형별 최소 '+data.retention.keepPerScope+'회는 유지하며, 오래된 비교를 요약합니다.';
 $('tags').textContent=data.tags.length?'누적 태그: '+data.tags.join(' · '):'아직 쌓인 태그가 없습니다.';
 rows('history',data.hot.map(r=>new Date(r.createdAt).toLocaleString()+' · '+r.requestType+' · '+r.selected+'/'+r.candidates+' 선택'+(r.tags.length?' · '+r.tags.join(', '):'')));
 rows('profile',data.profile.map(r=>r.trait+(r.context.length?' · '+r.context.join(', '):'')+' · 비교 '+r.shownAlternatives+'건'));
}
const error=e=>{$('message').textContent=e.message;};
$('refresh').onclick=status;
$('save').onclick=async()=>{try{await send('/api/manage/preferences',{value:$('preferences').value});$('message').textContent='저장했어요.';}catch(e){error(e);}};
$('clear').onclick=async()=>{if(!confirm('누적 추천, 태그와 선택 기록을 지울까요?'))return;try{await send('/api/manage/clear',{confirm:'clear'});await dashboard();$('message').textContent='기록을 지웠어요.';}catch(e){error(e);}};
void status();dashboard(true).catch(error);
