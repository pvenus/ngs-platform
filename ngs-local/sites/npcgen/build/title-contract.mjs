/** Portable title metadata. Asset locations and machine-specific scene paths are not author inputs. */
export const titlePath='/api/title-workspace';
export const titleType='title.generate';
export const titleGenerateSchema='ngs.title-generate.v1';
export const titleSchema='ngs.title-meta.v1';
export const titleGroup='ui/titles';
export const titleUpdateRoot='canonical-files/binari/'+titleGroup;
export const officialTitleId=v=>typeof v==='string'&&v.length===81&&/^request\.official\.[a-f0-9]{64}$/u.test(v);
const audioId=v=>officialTitleId(v)||typeof v==='string'&&v.length===77&&/^audio\.import\.[a-f0-9]{64}$/u.test(v);
export const titleHash=v=>typeof v==='string'&&v.length===64&&/^[a-f0-9]{64}$/u.test(v);
const object=(v,keys)=>v!==null&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
const text=(v,max,min=1)=>typeof v==='string'&&[...v].length>=min&&[...v].length<=max&&v.isWellFormed()&&v===v.trim()&&!/[\u0000-\u001f\u007f-\u009f\u2028\u2029]/u.test(v);
const number=(v,min,max)=>typeof v==='number'&&Number.isFinite(v)&&v>=min&&v<=max;
const integer=(v,min,max)=>Number.isSafeInteger(v)&&number(v,min,max);
const checkEnum=(v,...values)=>values.includes(v);
const ease=v=>checkEnum(v,'linear','smooth');
const fit=v=>checkEnum(v,'cover','contain');
const pin=(v,check=officialTitleId)=>object(v,['id','sha256'])&&check(v.id)&&titleHash(v.sha256);
const opt=(v,p)=>v===null||p(v);
const typography=(v,max=200)=>object(v,['mode','fontSize','color','letterSpacing','alignment'])&&
 checkEnum(v.mode,'image','text','overlay')&&integer(v.fontSize,1,max)&&typeof v.color==='string'&&
 /^#[a-fA-F0-9]{6}(?:[a-fA-F0-9]{2})?$/u.test(v.color)&&[7,9].includes(v.color.length)&&
 number(v.letterSpacing,-20,50)&&checkEnum(v.alignment,'left','center','right');
const limits={
 leftRatio:[0,1],topRatio:[0,1],logoWidthRatio:[0,1],buttonWidthRatio:[0,1],
 maxLogoWidth:[0,4096],fallbackLogoHeight:[0,1024],minButtonWidth:[0,4096],maxButtonWidth:[0,4096],
 buttonHeightRatio:[0,5],buttonSpacing:[0,512],logoSpacing:[0,512],leftSafePadding:[0,512],topSafePadding:[0,512],
 bottomSafePadding:[0,512],revealRisePixels:[0,512],replayWidth:[0,2048],replayHeight:[0,1024],replayBottom:[0,1024],
};
const layoutKeys=Object.keys(limits);
const layout=v=>object(v,layoutKeys)&&layoutKeys.every(k=>number(v[k],...limits[k]))&&
 ['logoWidthRatio','buttonWidthRatio','maxLogoWidth','maxButtonWidth','buttonHeightRatio'].every(k=>v[k]>0)&&v.maxButtonWidth>=v.minButtonWidth;
export function validTitleMeta(v){
 if(!object(v,['schemaVersion','displayName','logo','background','bgm','buttons','titleTypography','opening','closing','layout'])||
    v.schemaVersion!==titleSchema||!text(v.displayName,80)||!opt(v.logo,pin)||!typography(v.titleTypography)||
    !layout(v.layout))return false;
 const {background:b,opening:o,closing:c,bgm:m,buttons}=v;
 return object(b,['sequence','fit','entryFit','entryFitSeconds','entryFitCurve','loopMode','framePercent','loopSpeed','fadeSeconds'])&&
  pin(b.sequence)&&fit(b.fit)&&fit(b.entryFit)&&number(b.entryFitSeconds,0,20)&&ease(b.entryFitCurve)&&
  checkEnum(b.loopMode,'loop','pingpong')&&integer(b.framePercent,0,100)&&number(b.loopSpeed,.05,8)&&number(b.fadeSeconds,0,20)&&
  object(o,['fadeSeconds','hudRevealSeconds','fadeCurve','hudRevealCurve'])&&number(o.fadeSeconds,0,20)&&number(o.hudRevealSeconds,0,10)&&ease(o.fadeCurve)&&ease(o.hudRevealCurve)&&
  object(c,['hudHideSeconds','hudHideCurve','fadeCurve','replayText'])&&number(c.hudHideSeconds,0,10)&&ease(c.hudHideCurve)&&ease(c.fadeCurve)&&text(c.replayText,50,0)&&
  opt(m,m=>object(m,['asset','volume','loopMode'])&&pin(m.asset,audioId)&&number(m.volume,0,1)&&checkEnum(m.loopMode,'loop','once'))&&
  Array.isArray(buttons)&&buttons.length>=1&&buttons.length<=2&&buttons[0]?.action==='enter'&&
  (buttons.length===1||buttons[1]?.action==='quit')&&
  buttons.every(button=>object(button,Object.hasOwn(button??{},'sound')?['action','text','asset','typography','sound']:['action','text','asset','typography'])&&
   text(button.text,50)&&opt(button.asset,pin)&&typography(button.typography)&&
   (!Object.hasOwn(button,'sound')||object(button.sound,['asset','volume'])&&pin(button.sound.asset)&&number(button.sound.volume,0,1)));

}
export function validTitleGenerate(v){
 return object(v,['schemaVersion','projectId','title','intent','content'])&&v.schemaVersion===titleGenerateSchema&&v.projectId==='binari'&&
  text(v.title,80)&&text(v.intent,1200)&&validTitleMeta(v.content)&&v.title===v.content.displayName;
}
export function validTitlePublication(v,id){
 return object(v,['id','revision','officialRequestId','content'])&&
  v.id===id&&officialTitleId(v.id)&&
  integer(v.revision,1,Number.MAX_SAFE_INTEGER-1)&&officialTitleId(v.officialRequestId)&&validTitleMeta(v.content);
}
const defaultType=(fontSize=28,alignment='center')=>({mode:'text',fontSize,color:'#FFF4DC',letterSpacing:0,alignment});
export function titleDefaults(){
 return {schemaVersion:titleSchema,displayName:'',logo:null,background:{sequence:null,fit:'cover',entryFit:'contain',entryFitSeconds:3,
  entryFitCurve:'smooth',loopMode:'pingpong',framePercent:100,loopSpeed:1,fadeSeconds:3},bgm:null,
  buttons:[{action:'enter',text:'들어가기',asset:null,typography:defaultType()},{action:'quit',text:'끄기',asset:null,typography:defaultType()}],
  titleTypography:defaultType(48,'left'),opening:{fadeSeconds:5,hudRevealSeconds:1.2,fadeCurve:'smooth',hudRevealCurve:'smooth'},
  closing:{hudHideSeconds:1.65,hudHideCurve:'smooth',fadeCurve:'linear',replayText:'다시 보기'},
  layout:{leftRatio:.1,topRatio:.3,logoWidthRatio:.56,buttonWidthRatio:.16,maxLogoWidth:390,fallbackLogoHeight:54,
   minButtonWidth:128,maxButtonWidth:190,buttonHeightRatio:.47,buttonSpacing:9,logoSpacing:14,
   leftSafePadding:18,topSafePadding:12,bottomSafePadding:20,revealRisePixels:10,replayWidth:110,replayHeight:39,replayBottom:68}};
}
/** Same ordered unique-frame selection as Ngs.Title.Core.LoopFrameSelection. */
export function titleFrameTicks(input,count,percent){
 if(!Array.isArray(input)||!input.length||!integer(count,1,2000)||!integer(percent,0,100)||
    input.some(i=>!integer(i,0,count-1))||percent>0&&count>1&&input.length<2)throw Error('TITLE_FRAME_TIMING_INVALID');
 const ticks=input.map((v,i)=>percent===0||i===0?0:i===input.length-1?count-1:v);
 const visible=[...new Set(ticks)];
 if(percent===0||percent===100||visible.length<2)return ticks;
 const keep=Math.max(2,Math.ceil(visible.length*percent/100));
 if(keep===visible.length)return ticks;
 const chosen=new Set([ticks[0],ticks.at(-1)]),middle=visible.filter(f=>!chosen.has(f)),slots=keep-chosen.size;
 for(let i=0;i<slots;i++)chosen.add(middle[Math.floor(((i+1)*(middle.length+1)+Math.floor((slots+1)/2))/(slots+1))-1]);
 let last=ticks[0];return ticks.map(f=>chosen.has(f)?last=f:last);
}

/** Entry framing is immediate when a different fit is configured for zero seconds. */
export function titleEntryFraming({fit,entryFit=fit,entryFitSeconds=0,entryFitCurve},elapsedSeconds,entered){
 if(!entered||entryFit===fit)return {ratio:0,waiting:false};
 if(entryFitSeconds===0)return {ratio:1,waiting:false};
 const x=Math.max(0,Math.min(1,elapsedSeconds/entryFitSeconds));
 return {ratio:entryFitCurve==='smooth'?x*x*(3-2*x):x,waiting:x<1};
}
