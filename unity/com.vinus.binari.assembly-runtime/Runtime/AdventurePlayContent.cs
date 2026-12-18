using System;
using System.Collections.Generic;
using System.IO;
using System.Globalization;
using System.Linq;
using System.Security.Cryptography;
using UnityEngine;

namespace Vinus.Binari.Runtime.Internal
{
    internal sealed class AdventureDialogueReveal
    {
        const double CharactersPerSecond=26;
        string full="";
        int[] starts=Array.Empty<int>();
        int shown;
        double started;
        internal bool Complete=>shown>=starts.Length;
        internal string Visible { get; private set; }="";
        internal void Begin(string content,double now)
        {
            full=content??"";
            starts=StringInfo.ParseCombiningCharacters(full);
            started=now;shown=0;Visible="";
            Tick(now);
        }
        internal void Tick(double now)
        {
            if(Complete)return;
            var elapsed=Math.Max(0,now-started);
            SetCount(1+(int)Math.Min(starts.Length,Math.Floor(elapsed*CharactersPerSecond)));
        }
        internal void Finish()=>SetCount(starts.Length);
        void SetCount(int count)
        {
            count=Math.Min(starts.Length,count);
            if(count==shown)return;
            shown=count;
            Visible=Complete?full:full[..starts[shown]];
        }
    }

    [Serializable] internal sealed class AdventurePlayContent
    {
        [Serializable] internal sealed class Line { public string id, roleId, text, emotion, presentation, billboardAnchor, portraitId; public bool IsBillboard=>presentation=="billboard"; }
        [Serializable] internal sealed class Portrait { public string id, path, sha256; }
        [Serializable] internal sealed class Expression { public string emotion, portraitId; }
        [Serializable] internal sealed class Actor
        {
            public string id,npcId,officialRequestId,defaultPortraitId;
            public int revision;
            public Portrait[] portraits;
            public Expression[] expressions;
            readonly Dictionary<string, Portrait> byPortrait=new(StringComparer.Ordinal);
            readonly Dictionary<string, string> byEmotion=new(StringComparer.Ordinal);
            internal void Index()
            {
                foreach(var p in portraits??Array.Empty<Portrait>())
                    if(p==null||string.IsNullOrEmpty(p.id)||!ImagePin(p.path,p.sha256)||!byPortrait.TryAdd(p.id,p))
                        throw new InvalidDataException("Invalid or duplicate Actor portrait: "+id);
                foreach(var e in expressions??Array.Empty<Expression>())
                    if(e==null||string.IsNullOrEmpty(e.emotion)||string.IsNullOrEmpty(e.portraitId)||
                       !byPortrait.ContainsKey(e.portraitId)||!byEmotion.TryAdd(e.emotion,e.portraitId))
                        throw new InvalidDataException("Invalid or duplicate Actor expression: "+id);
                if(!string.IsNullOrEmpty(defaultPortraitId)&&!byPortrait.ContainsKey(defaultPortraitId))
                    throw new InvalidDataException("Default portrait is not owned by Actor: "+id);
            }
            internal Portrait Resolve(string emotion,string explicitId)
            {
                if(!string.IsNullOrEmpty(explicitId))
                    return byPortrait.TryGetValue(explicitId,out var exact)?exact:null;
                if(!string.IsNullOrEmpty(emotion)&&byEmotion.TryGetValue(emotion,out var portraitId))
                    return byPortrait[portraitId];
                return !string.IsNullOrEmpty(defaultPortraitId)?byPortrait[defaultPortraitId]:null;
            }
        }
        [Serializable] internal sealed class Player { public string actorId,officialRequestId; public int revision; }
        [Serializable] internal sealed class Role { public string id, label, actorId, portraitSide; }
        [Serializable] internal sealed class Talk { public string mapId, label; public float x, y; }
        [Serializable] internal sealed class Placement { public float x,y,width,height; }
        [Serializable] internal sealed class Discovery { public string propId,label,path,sha256; public int revision; }
        [Serializable] internal sealed class Dig
        {
            public string id,type,onSolvedEvent;
            public float scoopSeconds,requiredClearDepth;
            public float targetX,targetY,targetWidth,targetHeight,brushRadius,revealThreshold,depthLayers,artifactAtDepth;
            public Discovery discovery;
            public DigLook look;

        }
        [Serializable] internal sealed class Prop
        {
            public string mapId,layerId,label,description,path,sha256;
            public Placement placement;
            public int heightMm;
            public bool collisionDisabled;
            public Dig effect;
            public PropMachine stateMachine;
            public InspectionPuzzlePlan inspectionPuzzles;
            public string approachPropId;
            public string[] enableOnSceneStates,disableOnSceneStates;
            internal bool HasSceneScope=>enableOnSceneStates?.Length>0||disableOnSceneStates?.Length>0;
            internal bool EnablesOn(string state)=>enableOnSceneStates?.Contains(state,StringComparer.Ordinal)==true;
            internal bool DisablesOn(string state)=>disableOnSceneStates?.Contains(state,StringComparer.Ordinal)==true;
            internal bool HasEffect=>!string.IsNullOrEmpty(effect?.type);
            internal bool HasPlacement=>placement?.width>0 && placement?.height>0;
        }

        [Serializable] internal sealed class PropMachine
        {
            public string initialState;
            public PropNode[] states;
            public PropEdge[] transitions;
            internal bool Present=>!string.IsNullOrWhiteSpace(initialState)||states?.Length>0||transitions?.Length>0;
            internal PropNode State(string id)=>states?.FirstOrDefault(row=>row?.id==id);
            internal PropVisualState InitialVisual=>State(initialState)?.visual;
            internal bool IsValid(string hostedPuzzleEvent)
            {
                if(states==null||transitions==null||states.Any(x=>x==null||!StateId(x.id)||x.visual?.IsValid()!=true)||
                   states.Select(x=>x.id).Distinct().Count()!=states.Length)return false;
                var first=State(initialState);
                if(first==null||first.visual.KeepsImage||first.visual.image=="puzzle-interior"||first.visual.collision=="puzzle-footprint"||
                   first.visual.RevealedImage?.image=="puzzle-discovery"||
                   string.IsNullOrEmpty(hostedPuzzleEvent)&&states.Any(node=>node.visual.NeedsHostedPuzzle))return false;
                return transitions.All(x=>x!=null&&x.from!=x.to&&State(x.from)!=null&&State(x.to)!=null&&x.trigger?.IsValid(hostedPuzzleEvent)==true&&
                       (x.actions??Array.Empty<PropAction>()).All(a=>a!=null&&a.type=="send-prop-event"&&StateId(a.targetPropId)&&StateId(a.eventId)))&&
                    transitions.Where(x=>x.trigger.type=="soul-erasure-completed").All(x=>
                        !State(x.from).visual.interactionDisabled&&State(x.to).visual.interactionDisabled)&&
                    transitions.Select(x=>(x.from,x.trigger.type,x.trigger.eventId,x.trigger.sourcePropId,x.trigger.sceneState)).Distinct().Count()==transitions.Length;
            }
        }
        [Serializable] internal sealed class PropNode { public string id;public PropVisualState visual; }
        [Serializable] internal sealed class PropEdge
        {
            public string from,to;
            public PropTrigger trigger;
            public PropAction[] actions;
            public bool consumeInput;
        }
        [Serializable] internal sealed class PropTrigger
        {
            public string type,eventId,sourcePropId,sceneState;
            public float holdSeconds,mouseThreshold,mouseCap,decayPerSecond,preparedImageScale;
            public string openHint,inputHint;
            public SoulErasureConfig soulErasure;
            public PuzzleImage preparedImage;
            internal bool IsValid(string hostedPuzzleEvent)=>(type=="scene-state-entered"||string.IsNullOrEmpty(sceneState))&&
                (type=="soul-erasure-completed"?soulErasure?.IsValid()==true:soulErasure?.Present!=true)&&
                (type=="hold-f"?preparedImage?.IsValid()==true:preparedImage?.Present!=true)&&(type switch {
                "scene-state-entered"=>StateId(sceneState)&&holdSeconds==0f&&string.IsNullOrEmpty(eventId)&&string.IsNullOrEmpty(sourcePropId),
                "interact" or "confirm" or "inspection-closed" or "soul-erasure-completed"=>holdSeconds==0f&&string.IsNullOrEmpty(eventId)&&string.IsNullOrEmpty(sourcePropId),
                "hold-f"=>holdSeconds>=.35f&&holdSeconds<=12f&&
                    (preparedImageScale==0f||preparedImageScale>=.5f&&preparedImageScale<=1.35f)&&
                    mouseThreshold>=40f&&mouseCap>mouseThreshold+50f&&mouseCap<=10000f&&
                    decayPerSecond>=.05f&&decayPerSecond<=2f&&
                    string.IsNullOrEmpty(hostedPuzzleEvent)&&string.IsNullOrEmpty(eventId)&&string.IsNullOrEmpty(sourcePropId),
                "puzzle-completed"=>!string.IsNullOrWhiteSpace(hostedPuzzleEvent)&&eventId==hostedPuzzleEvent&&string.IsNullOrEmpty(sourcePropId),
                "prop-event"=>StateId(eventId)&&StateId(sourcePropId),
                _=>false
            });
            internal bool Matches(string inputType,string inputEvent,string source)=>type==inputType&&(type switch {
                "scene-state-entered"=>sceneState==inputEvent,
                "puzzle-completed"=>eventId==inputEvent,
                "prop-event"=>eventId==inputEvent&&sourcePropId==source,
                _=>true
            });
        }
        [Serializable] internal sealed class PuzzleImage
        {
            public string path,sha256;
            internal bool Present=>!string.IsNullOrEmpty(path)||!string.IsNullOrEmpty(sha256);
            internal bool IsValid()=>ImagePin(path,sha256);
        }
        [Serializable] internal sealed class SoulErasureConfig
        {
            public SoulNode[] nodes;
            public PuzzleImage activeImage,completedImage;
            public float subjectSize,eraseSeconds,breakSeconds;
            public string activeHint,completeHint;
            internal bool Present=>nodes?.Length>0||subjectSize!=0f||eraseSeconds!=0f||breakSeconds!=0f||
                !string.IsNullOrEmpty(activeHint)||!string.IsNullOrEmpty(completeHint)||activeImage?.Present==true||completedImage?.Present==true;
            internal bool IsValid()=>activeImage?.IsValid()==true&&completedImage?.IsValid()==true&&nodes?.Length>0&&subjectSize>0f&&subjectSize<=1440f&&
                eraseSeconds>0f&&eraseSeconds<=12f&&breakSeconds>0f&&breakSeconds<=12f&&
                nodes.All(n=>n!=null&&n.radius>0f&&n.x>=n.radius&&n.x<=2560f-n.radius&&
                    n.y>=n.radius&&n.y<=1440f-n.radius)&&
                nodes.Select(n=>(n.x,n.y)).Distinct().Count()==nodes.Length;
        }
        [Serializable] internal sealed class SoulNode { public float x,y,radius; }
        [Serializable] internal sealed class PropAction { public string type,targetPropId,eventId; }
        [Serializable] internal sealed class SceneMachine
        {
            public string mapId,initialState;
            public string[] states;
            public SceneIntro intro;
            public ScenePortalGate[] portalGates;
            public SceneEdge[] transitions;
            public SceneActionBinding[] actions;
            public SceneStateOptions[] stateOptions;
            internal bool MovementLocked(string stateId)=>
                (stateOptions??Array.Empty<SceneStateOptions>()).Any(o=>o.stateId==stateId&&o.lockMovement);
            internal SceneActionBinding Actions(string stateId)=>(actions??Array.Empty<SceneActionBinding>()).FirstOrDefault(a=>a.stateId==stateId);
        }
        [Serializable] internal sealed class SceneStateOptions
        {
            public string stateId;
            public bool lockMovement;
        }
        [Serializable] internal sealed class ScenePortalGate { public string portalId,stateId; }
        [Serializable] internal sealed class SceneIntro
        {
            public string propId,speaker,portraitPath,portraitSha256,portraitNpcId,walkHeading,selfPortalId;
            public bool useSceneActions;
            public float pointDistance,segmentSeconds,speedScale,fadeOutSeconds,fadeInSeconds;
            public string[] lines;
            internal bool IsValid()=>StateId(propId)&&
                (useSceneActions?lines==null&&string.IsNullOrEmpty(portraitPath):
                 StateId(speaker)&&ImagePin(portraitPath,portraitSha256)&&lines?.Length==3&&
                 lines.All(line=>!string.IsNullOrWhiteSpace(line)&&line.Length<=240))&&
                (string.IsNullOrEmpty(walkHeading)||walkHeading=="n"||walkHeading=="ne")&&
                pointDistance>=.4f&&pointDistance<=1.5f&&segmentSeconds>=.5f&&segmentSeconds<=2f&&
                speedScale>=.25f&&speedScale<=1f&&
                (useSceneActions?fadeInSeconds==0&&fadeOutSeconds==0:
                 fadeInSeconds>=.1f&&fadeInSeconds<=1f&&fadeOutSeconds>=.1f&&fadeOutSeconds<=1f);
        }
        [Serializable] internal sealed class SelfPortalFile
        {
            public string schemaVersion;
            public SelfPortal[] portals;
        }
        [Serializable] internal sealed class SelfPortal
        {
            public string id,mapId,arrivalDirection;
            public SelfPortalPoint arrivalPoint;
            public SelfPortalPoint point;
            public float range;
            internal bool IsValid()=>StateId(id)&&StateId(mapId)&&point!=null&&
                point.x>=0f&&point.x<=1000f&&point.y>=0f&&point.y<=1000f&&range>=8f&&range<=360f&&
                (arrivalDirection=="n"||arrivalDirection=="ne"||arrivalDirection=="e"||arrivalDirection=="se"||
                 arrivalDirection=="s"||arrivalDirection=="sw"||arrivalDirection=="w"||arrivalDirection=="nw");
        }
        [Serializable] internal sealed class SelfPortalPoint { public float x,y; }
        [Serializable] internal sealed class DialogueBook
        {
            public string schemaVersion;
            public Actor[] actors;
            public Role[] roles;
            public DialogueScript[] dialogues;
            readonly Dictionary<string,Actor> actorIndex=new(StringComparer.Ordinal);
            readonly Dictionary<string,Role> roleIndex=new(StringComparer.Ordinal);
            readonly Dictionary<string,DialogueScript> scripts=new(StringComparer.Ordinal);

            internal void Index()
            {
                if(schemaVersion!="ngs.dialogue-playback.v1"||actors==null||roles==null||dialogues==null)
                    throw new InvalidDataException("Invalid compiled dialogue package.");
                foreach(var actor in actors)
                {
                    if(actor==null||!StateId(actor.id)||string.IsNullOrWhiteSpace(actor.npcId)||!actorIndex.TryAdd(actor.id,actor))
                        throw new InvalidDataException("Unknown or duplicate dialogue Actor.");
                    actor.Index();
                }
                foreach(var role in roles)
                    if(role==null||!StateId(role.id)||!StateId(role.label)||string.IsNullOrEmpty(role.actorId)||
                       !actorIndex.ContainsKey(role.actorId)||(role.portraitSide!="left"&&role.portraitSide!="right")||!roleIndex.TryAdd(role.id,role))
                        throw new InvalidDataException("Invalid dialogue speaker binding.");
                foreach(var script in dialogues)
                {
                    if(script==null||!StateId(script.id)||script.lines==null||script.lines.Length==0||script.groups==null||script.groups.Length==0||!scripts.TryAdd(script.id,script))
                        throw new InvalidDataException("Invalid or duplicate dialogue script.");
                    foreach(var line in script.lines)
                        if(line==null||!StateId(line.id)||!StateId(line.roleId)||!StateId(line.emotion)||
                           string.IsNullOrWhiteSpace(line.text)||!roleIndex.ContainsKey(line.roleId)||!script.Index.TryAdd(line.id,line))
                            throw new InvalidDataException("Invalid dialogue line: "+script.id);
                    var grouped=new HashSet<string>(StringComparer.Ordinal);
                    foreach(var group in script.groups)
                        if(group==null||!StateId(group.id)||group.lineIds==null||group.lineIds.Length==0||
                           !script.Groups.TryAdd(group.id,group)||group.lineIds.Any(id=>!StateId(id)||!script.Index.ContainsKey(id)||!grouped.Add(id)))
                            throw new InvalidDataException("Invalid or overlapping dialogue group: "+script.id);
                    if(grouped.Count!=script.Index.Count)throw new InvalidDataException("Ungrouped lines in dialogue: "+script.id);
                }
            }
            internal void Validate(SceneAction action,bool formal=false)
            {
                if(!scripts.TryGetValue(action.dialogueId,out var script)||!script.Groups.TryGetValue(action.groupId,out var group))
                    throw new InvalidDataException("Unknown scene dialogue group: "+action.dialogueId+"/"+action.groupId);
                if(!action.IsBillboard&&!(formal&&group.portraitsOptional)&&group.lineIds.Any(id=>DefaultPortraitFor(script.Index[id])==null))
                    throw new InvalidDataException("Missing representative portrait: "+action.groupId);
            }
            internal DialogueGroup GroupFor(string dialogueId,string groupId)=>scripts[dialogueId].Groups[groupId];
            internal DialogueLine LineAt(string dialogueId,string lineId)=>scripts[dialogueId].Index[lineId];
            internal Role RoleFor(DialogueLine line)=>roleIndex[line.roleId];
            internal Portrait DefaultPortraitFor(DialogueLine line)=>actorIndex[RoleFor(line).actorId].Resolve(line.emotion,null);
        }
        [Serializable] internal sealed class DialogueScript
        {
            public string id;
            public DialogueLine[] lines;
            public DialogueGroup[] groups;
            internal readonly Dictionary<string,DialogueGroup> Groups=new(StringComparer.Ordinal);
            internal readonly Dictionary<string,DialogueLine> Index=new(StringComparer.Ordinal);
        }
        [Serializable] internal sealed class DialogueLine { public string id,roleId,emotion,text; }
        [Serializable] internal sealed class DialogueGroup { public string id; public string[] lineIds; public bool portraitsOptional; }
        [Serializable] internal sealed class SceneActionBinding
        {
            public string stateId;
            public SceneAction[] onEnter,onExit;
        }
        [Serializable] internal sealed class SceneAction
        {
            public string type,warpId,style,title,actionId,dialogueId,groupId,cue,mode,selfPortalId;
            public string direction,arrivalStateId,interactionPropId;
            public int targetX,targetY;
            public float speedScale,holdSeconds;
            internal bool IsFormalValid()=>StateId(actionId)&& (type switch {
                "walk-to-point"=>FormalHeading(direction)!=null&&targetX>=0&&targetX<=1000&&targetY>=0&&targetY<=1000&&
                    speedScale>0f&&speedScale<=1f&&(string.IsNullOrEmpty(interactionPropId)||StateId(interactionPropId)),
                "walk"=>FormalHeading(direction)!=null&&durationSeconds>0f&&durationSeconds<=120f&&speedScale>0f&&speedScale<=4f,
                "play-dialogue"=>StateId(dialogueId)&&StateId(groupId)&&(mode=="portrait"||mode=="billboard")&&holdSeconds>=0&&holdSeconds<=120,
                "warp"=>IsValid()&&(string.IsNullOrEmpty(arrivalStateId)||StateId(arrivalStateId))&&
                    warpFadeOutSeconds>=0&&warpFadeOutSeconds<=5f,
                "align"=>StateId(warpId)&&fadeInSeconds>=0&&fadeInSeconds<=5f&&warpFadeOutSeconds>=0&&warpFadeOutSeconds<=5f,
                "self-warp"=>IsValid()&&fadeInSeconds>=0&&fadeInSeconds<=5f&&warpFadeOutSeconds>=0&&warpFadeOutSeconds<=5f,
                "cinematic" or "fade-in" or "fade-out"=>IsValid(),
                _=>false,
            });
            internal static string FormalHeading(string heading)=>heading switch {
                "n" or "north"=>"n", "ne" or "north-east"=>"ne", "e" or "east"=>"e", "se" or "south-east"=>"se",
                "s" or "south"=>"s", "sw" or "south-west"=>"sw", "w" or "west"=>"w", "nw" or "north-west"=>"nw", _=>null,
            };
            internal bool IsBillboard=>mode=="billboard";
            public float durationSeconds;
            internal bool IsIntroFade=>type=="fade-out"||type=="fade-in";
            internal bool IsSelfWarp=>type=="self-warp";
            internal bool IsIntroAction=>EmitsCompletion||IsSelfWarp||type=="intro-jar-ready";
            internal bool EmitsCompletion=>IsIntroFade||type=="play-dialogue"||type=="intro-walk";
            public float delaySeconds,fadeInSeconds,fadeOutSeconds,subtitleInSeconds;
            public bool authoredTiming;
            public float crossfadeSeconds, warpFadeOutSeconds;
            public SubtitleCue[] subtitleCues;
            public string subtitle;
            public SceneEffect effect;
            public SceneMusic bgm;
            public SceneArrivalAside arrivalAside;
            public SceneShot[] shots;
            internal bool IsTravel=>type=="warp";
            internal float FadeIn=>authoredTiming||fadeInSeconds>0?fadeInSeconds:.27f;
            internal float FadeOut=>authoredTiming||fadeOutSeconds>0?fadeOutSeconds:.34f;
            internal SceneEffect Effect=>string.IsNullOrEmpty(effect?.path)?null:effect;
            internal SceneMusic Music=>string.IsNullOrEmpty(bgm?.path)?null:bgm;
            bool PresentationValid()=>fadeInSeconds>=0&&fadeOutSeconds>=0&&subtitleInSeconds>=0&&
                FadeIn<=shots[0].seconds&&FadeOut<=shots[^1].seconds&&FadeIn+FadeOut<=shots.Sum(s=>s.seconds)&&
                (!authoredTiming||crossfadeSeconds>=0&&crossfadeSeconds<=shots.Min(s=>s.seconds)&&
                  (subtitleCues??Array.Empty<SubtitleCue>()).All(c=>c!=null&&c.startSeconds>=0&&c.endSeconds>c.startSeconds&&c.endSeconds<=shots.Sum(s=>s.seconds)+.001f&&!string.IsNullOrWhiteSpace(c.text)&&c.text.Length<=240))&&
                (string.IsNullOrWhiteSpace(subtitle)||subtitle.Length<=240&&subtitleInSeconds>0&&
                    subtitleInSeconds<=shots.Sum(s=>s.seconds)-FadeIn-FadeOut)&&(Effect==null||Effect.IsValid())&&(Music==null||Music.IsValid());
            internal bool IsValid()=>type switch {
                "warp"=>StateId(warpId)&&delaySeconds>=0f&&delaySeconds<=3f&&
                    (fadeInSeconds==0f||fadeInSeconds>=.05f&&fadeInSeconds<=3f)&&
                    (string.IsNullOrEmpty(style)||style=="talisman")&&
                    (shots==null||shots.Length==0)&&(arrivalAside?.lines==null||arrivalAside.IsValid()),
                "self-warp"=>StateId(selfPortalId),
                "fade-in" or "fade-out"=>StateId(actionId)&&durationSeconds>=.05f&&durationSeconds<=5f,
                "play-dialogue"=>StateId(actionId)&&StateId(dialogueId)&&StateId(groupId)&&
                    (cue=="prepare"||cue=="approach"||cue=="at-jar")&&(mode=="portrait"||mode=="billboard"),
                "intro-walk"=>StateId(actionId)&&(cue=="first"||cue=="second"),
                "intro-jar-ready"=>true,
                "cinematic"=>string.IsNullOrEmpty(warpId)&&!string.IsNullOrWhiteSpace(title)&&shots?.Length>0&&shots.Length<=12&&
                    shots.All(shot=>shot?.IsValid()==true)&&PresentationValid(),
                _=>false
            };
        }
        [Serializable] internal sealed class SubtitleCue { public float startSeconds,endSeconds; public string text; }
        [Serializable] internal sealed class SceneArrivalAside
        {
            public string[] lines;
            public float holdSeconds,gapSeconds,delaySeconds;
            internal bool IsValid()=>lines?.Length>0&&lines.Length<=4&&
                lines.All(line=>!string.IsNullOrWhiteSpace(line)&&line.Length<=24)&&holdSeconds>=.6f&&holdSeconds<=6f&&
                gapSeconds>=0f&&gapSeconds<=3f&&delaySeconds>=0f&&delaySeconds<=3f;
        }
        [Serializable] internal sealed class SceneEffect
        {
            public string path,sha256;
            public float minGain,maxGain,cycleSeconds;
            internal bool IsValid()=>WavePin(path,sha256)&&minGain>=0&&minGain<=maxGain&&maxGain<=1&&cycleSeconds>=.25f&&cycleSeconds<=15f;
            internal float Gain(float t)=>Mathf.Lerp(minGain,maxGain,.5f-.5f*Mathf.Cos(2f*Mathf.PI*t/cycleSeconds));
        }
        [Serializable] internal sealed class SceneMusic
        {
            public string path,sha256;
            public float gain,afterCinematicGain,fadeInSeconds,fadeOutSeconds;
            public bool loop;
            public float loopEndSeconds,loopBlendSeconds;
            internal bool IsValid()=>WavePin(path,sha256)&&gain>0f&&gain<=1f&&afterCinematicGain>=0f&&afterCinematicGain<=gain&&
                (loopBlendSeconds==0f&&loopEndSeconds==0f||loop&&loopBlendSeconds>=.05f&&loopBlendSeconds<=3f&&loopEndSeconds>loopBlendSeconds*4f)&&
                fadeInSeconds>=0f&&fadeInSeconds<=10f&&fadeOutSeconds>=0f&&fadeOutSeconds<=10f;
            internal float Gain(float elapsed,float length,float cinematicFade)
            {
                var start=Mathf.SmoothStep(0f,1f,fadeInSeconds>0?elapsed/fadeInSeconds:1f);
                var end=loop?1f:Mathf.SmoothStep(0f,1f,fadeOutSeconds>0?(length-elapsed)/fadeOutSeconds:1f);
                return start*end*Mathf.SmoothStep(gain,afterCinematicGain,cinematicFade);
            }
        }
        [Serializable] internal sealed class SceneShot
        {
            public string path,sha256;
            public string framing,subtitle;
            public float seconds,push;
            internal bool CoverToFit=>framing=="cover-to-fit";
            internal bool IsValid()=>ImagePin(path,sha256)&&seconds>=.65f&&seconds<=30f&&
                (subtitle==null||subtitle.Length<=240)&&(CoverToFit?push==0:string.IsNullOrEmpty(framing)&&push>=0f&&push<=.24f);
        }
        [Serializable] internal sealed class SceneEdge
        {
            public string from,to;
            public PropStateCondition when;
            public PropStateCondition[] whenAll;
            public string onWarpArrival,onActionCompleted,onIntroCue,onPortalUsed,onSelfPortalUsed;
            public string onPropInteracted,onPropClosed,onZoneEntered;
            public bool automatic;
            public string[] requiredMemories;
            public bool whenMemoriesComplete;
            internal bool HasMemoryCondition=>requiredMemories!=null&&requiredMemories.Length>0;
            internal bool MemoryCondition(ISet<string> completed)=>HasMemoryCondition&&
                requiredMemories.All(completed.Contains)==whenMemoriesComplete;
            internal string FormalCause=>onActionCompleted??onWarpArrival??onPortalUsed??onSelfPortalUsed??onPropInteracted??onPropClosed??onZoneEntered;
            internal int FormalCauseCount=>new[]{onActionCompleted,onWarpArrival,onPortalUsed,onSelfPortalUsed,onPropInteracted,onPropClosed,onZoneEntered}.Count(x=>!string.IsNullOrEmpty(x))+(automatic?1:0)+(Conditions.Any()?1:0)+(HasMemoryCondition?1:0);
            internal bool HasSelfPortalUse=>!string.IsNullOrEmpty(onSelfPortalUsed);
            internal bool HasPortalUse=>!string.IsNullOrEmpty(onPortalUsed);
            internal bool HasActionCompletion=>!string.IsNullOrEmpty(onActionCompleted);
            internal bool HasIntroCue=>!string.IsNullOrEmpty(onIntroCue);
            internal bool HasArrival=>!string.IsNullOrEmpty(onWarpArrival);
            internal PropStateCondition Single=>string.IsNullOrEmpty(when?.propId)?null:when;
            internal IEnumerable<PropStateCondition> Conditions=>Single!=null?
                new[]{Single}:whenAll??Array.Empty<PropStateCondition>();
            internal bool HasCondition(string propId,string stateId)=>Conditions.Any(c=>c.propId==propId&&c.stateId==stateId);
            public ScenePreCommit beforeCommit;
            internal ScenePreCommit Fade=>string.IsNullOrWhiteSpace(beforeCommit?.type)?null:beforeCommit;
        }
        [Serializable] internal sealed class ScenePreCommit
        {
            public string type;
            public float durationSeconds;
            internal bool IsValid()=>type=="talisman-fade"&&durationSeconds>=.5f&&durationSeconds<=6f;
        }
        [Serializable] internal sealed class PropStateCondition { public string propId,stateId; }
        static bool StateId(string value)=>!string.IsNullOrWhiteSpace(value)&&value.Length<=120;

        [Serializable] internal sealed class PropVisualState
        {
            public string image,path,sha256,collision,collisionOverride;
            public bool interactionDisabled,retainVisualAfterDeactivation;
            public Placement bounds;
            public PropRevealImage discovered;
            public PropInspection inspection;
            public PropPlacementImage placement;
            internal PropPlacementImage PlacementImage=>placement!=null&&placement.HasImage?placement:null;
            internal PropRevealImage RevealedImage=>string.IsNullOrWhiteSpace(discovered?.image)?null:discovered;
            internal bool HasPopupImage=>inspection is {HasImage:true}&&inspection.IsValid()||
                (image=="asset"||image=="inspection-only")&&ImagePin(path,sha256);
            internal bool KeepsImage=>string.IsNullOrEmpty(image);
            internal PropVisualState WithPreviousImage(PropVisualState previous)=>!KeepsImage?this:new PropVisualState{
                image=previous.image,path=previous.path,sha256=previous.sha256,placement=previous.placement,
                collision=collision,collisionOverride=collisionOverride,interactionDisabled=interactionDisabled,retainVisualAfterDeactivation=retainVisualAfterDeactivation,bounds=bounds,discovered=discovered,inspection=inspection
            };
            internal bool WantsPuzzleArt=>image=="puzzle-marker"||image=="puzzle-interior";
            internal bool NeedsHostedPuzzle=>WantsPuzzleArt||collision=="puzzle-footprint"||RevealedImage?.image=="puzzle-discovery";
            internal bool IsValid()=>
                (KeepsImage&&string.IsNullOrEmpty(path)&&string.IsNullOrEmpty(sha256)||WantsPuzzleArt||
                 ((image=="asset"||image=="inspection-only")&&ImagePin(path,sha256))||image=="hidden"&&interactionDisabled)&&
                (RevealedImage==null||RevealedImage.IsValid())&&(inspection==null||inspection.IsValid())&&
                (placement==null||placement.IsOmitted||image!="hidden"&&!KeepsImage&&ImagePin(placement.path,placement.sha256))&&
                (string.IsNullOrEmpty(collisionOverride)||collisionOverride=="solid"||collisionOverride=="pass")&&
                (collision=="none"||collision=="puzzle-footprint"||((collision=="box"||collision=="ellipse")&&
                    bounds!=null&&bounds.x>=0&&bounds.y>=0&&bounds.width>0&&bounds.height>0&&
                    bounds.x+bounds.width<=1&&bounds.y+bounds.height<=1));
        }

        [Serializable] internal sealed class PropPlacementImage
        {
            public string path,sha256;
            internal bool HasImage=>!string.IsNullOrEmpty(path);
            internal bool IsOmitted=>!HasImage&&string.IsNullOrEmpty(sha256);
        }
        [Serializable] internal sealed class PropInspection
        {
            public string title,description,path,sha256;
            internal bool HasImage=>!string.IsNullOrEmpty(path);
            internal bool IsValid()=>string.IsNullOrEmpty(path)&&string.IsNullOrEmpty(sha256)||ImagePin(path,sha256);
        }
        [Serializable] internal sealed class PropRevealImage
        {
            public string image,path,sha256;
            internal bool IsValid()=>image=="puzzle-discovery"||image=="asset"&&ImagePin(path,sha256);
        }

        [Serializable] internal sealed class DigLook
        {
            public string id,label,shape,topColor,subsoilColor,rimColor;
            public float radiusX,radiusY,angle,irregularity,grain,pebbles;
            public DigGroundArt groundArt;
            internal DigGroundArt GroundArt=>groundArt==null||groundArt.IsOmitted()?null:groundArt;
            internal bool IsValid()=>!string.IsNullOrWhiteSpace(label)&&
                (shape=="round"||shape=="furrow"||shape=="rocky")&&
                ColorUtility.TryParseHtmlString(topColor,out _)&&ColorUtility.TryParseHtmlString(subsoilColor,out _)&&
                ColorUtility.TryParseHtmlString(rimColor,out _)&&radiusX>=.34f&&radiusX<=.57f&&
                radiusY>=.24f&&radiusY<=.48f&&angle>=-28&&angle<=28&&
                irregularity>=0&&irregularity<=.25f&&grain>=0&&grain<=.6f&&pebbles>=0&&pebbles<=1&&
                (GroundArt==null||GroundArt.IsValid());
        }
        [Serializable] internal sealed class DigGroundArt
        {
            public string layerId;
            public Placement surface,subsoil;
            internal bool IsValid()=>!string.IsNullOrWhiteSpace(layerId)&&Inside(surface)&&Inside(subsoil);
            // JsonUtility materializes an empty inline object for an omitted patch.
            internal bool IsOmitted()=>string.IsNullOrEmpty(layerId)&&Empty(surface)&&Empty(subsoil);
            static bool Empty(Placement p)=>p==null||(p.x==0&&p.y==0&&p.width==0&&p.height==0);
            static bool Inside(Placement p)=>p!=null&&p.x>=0&&p.y>=0&&p.width>0&&p.height>0&&
                p.x+p.width<=1&&p.y+p.height<=1;
        }
        [Serializable] sealed class DigSurface
        {
            public string id;
            public float maxDepth,brushRadius,scoopSeconds;
        }
        [Serializable] sealed class FindAsset
        {
            public string id;
            public Discovery resource;
        }
        [Serializable] sealed class BuriedFind
        {
            public string assetId,onFoundEvent;
            public Placement bounds;
            public float exposeDepth,clearDepth,clearFraction;
        }
        [Serializable] sealed class DigPlacement
        {
            public string id,mapId,label,description,surfaceId,lookId;
            public Placement bounds;
            public int heightMm;
            public bool collisionDisabled;
            public BuriedFind find;
            public string[] enableOnSceneStates,disableOnSceneStates;
            public PropMachine stateMachine;
            public InspectionPuzzlePlan inspectionPuzzles;
            public string approachPropId;
        }
        [Serializable] sealed class CompiledSceneRuntime
        {
            public string schemaVersion;
            public DigSurface[] surfaces;
            public DigLook[] looks;
            public FindAsset[] assets;
            public DigPlacement[] placements;
            public SceneMachine[] sceneMachines;
            internal Prop[] Resolve(bool formal=false)
            {
                var expectedSchema=ProductionAssemblyLayout.SceneSchema;
                if(schemaVersion!=expectedSchema||surfaces==null||assets==null||placements==null)
                    throw new InvalidDataException("Invalid compiled scene runtime.");
                var surfaceById=ById(surfaces,r=>r.id);
                var assetById=ById(assets,r=>r.id);
                var lookById=ById(looks??Array.Empty<DigLook>(),r=>r.id);
                foreach(var look in lookById.Values)
                    if(!look.IsValid())throw new InvalidDataException("Invalid excavation look preset: "+look.id);
                var all=ById(placements,r=>r.id);
                var resolved=all.Values.Select(row=>{
                    var b=row.bounds;
                    // The bottom-centre anchor must be on the map; large art may extend beyond the frame.
                    if(string.IsNullOrWhiteSpace(row.mapId)||string.IsNullOrWhiteSpace(row.label)||b==null||
                        !OkRange(0,b.width,4000)||!OkRange(0,b.height,4000)||
                        !float.IsFinite(b.x)||!float.IsFinite(b.y)||b.x+b.width*.5f<0||b.x+b.width*.5f>1000||
                        b.y+b.height<0||b.y+b.height>1000||row.heightMm<0||row.heightMm>10000)
                        throw new InvalidDataException("Invalid world prop placement: "+row.id);
                    var hasDig=!string.IsNullOrEmpty(row.surfaceId)||!string.IsNullOrEmpty(row.find?.assetId);
                    var machine=row.stateMachine?.Present==true?row.stateMachine:null;
                    if(machine?.InitialVisual?.HasPopupImage!=true)
                        throw new InvalidDataException("Missing required initial prop popup image: "+row.id);
                    if(!machine.IsValid(hasDig?row.find?.onFoundEvent:row.inspectionPuzzles is { IsExplicit:true,HasRubbing:true }?"rub-completed":null))
                        throw new InvalidDataException("Invalid prop state machine: "+row.id);
                    if(!string.IsNullOrEmpty(row.approachPropId)&&
                       (row.approachPropId==row.id||!all.TryGetValue(row.approachPropId,out var other)||other.mapId!=row.mapId))
                        throw new InvalidDataException("Invalid prop approach link: "+row.id);
                    if(!hasDig)
                    {
                        if(machine==null)throw new InvalidDataException("World prop has no interaction: "+row.id);
                        return new Prop{mapId=row.mapId,layerId=row.id,label=row.label,description=row.description,placement=row.bounds,heightMm=row.heightMm,collisionDisabled=row.collisionDisabled,stateMachine=machine,inspectionPuzzles=row.inspectionPuzzles,approachPropId=row.approachPropId,enableOnSceneStates=row.enableOnSceneStates,disableOnSceneStates=row.disableOnSceneStates};
                    }
                    if(string.IsNullOrEmpty(row.surfaceId)||!surfaceById.TryGetValue(row.surfaceId,out var surface)||
                       row.find?.bounds==null||string.IsNullOrEmpty(row.find.assetId)||!assetById.TryGetValue(row.find.assetId,out var asset))
                        throw new InvalidDataException("Unresolved dig surface or find: "+row.id);
                    var find=row.find;var part=find.bounds;
                    DigLook look=null;
                    if(!string.IsNullOrEmpty(row.lookId)&&!lookById.TryGetValue(row.lookId,out look))
                        throw new InvalidDataException("Unresolved excavation look: "+row.lookId);
                    return new Prop{mapId=row.mapId,layerId=row.id,label=row.label,description=row.description,placement=row.bounds,heightMm=row.heightMm,collisionDisabled=row.collisionDisabled,stateMachine=machine,inspectionPuzzles=row.inspectionPuzzles,approachPropId=row.approachPropId,enableOnSceneStates=row.enableOnSceneStates,disableOnSceneStates=row.disableOnSceneStates,effect=new Dig{
                        id=row.id,type="dig",onSolvedEvent=find.onFoundEvent,
                        targetX=part.x,targetY=part.y,targetWidth=part.width,targetHeight=part.height,
                        depthLayers=surface.maxDepth,brushRadius=surface.brushRadius,scoopSeconds=surface.scoopSeconds,
                        artifactAtDepth=find.exposeDepth,requiredClearDepth=find.clearDepth,revealThreshold=find.clearFraction,
                        discovery=asset.resource,look=look
                    }};
                }).ToArray();
                var links=resolved.ToDictionary(p=>p.layerId,StringComparer.Ordinal);
                var scenes=ById(sceneMachines??Array.Empty<SceneMachine>(),x=>x.mapId);
                foreach(var prop in resolved.Where(x=>x.HasSceneScope))
                {
                    if(prop.stateMachine==null||!scenes.TryGetValue(prop.mapId,out var scopedScene)||
                       !(prop.enableOnSceneStates?.Length>0)||!(prop.disableOnSceneStates?.Length>0))
                        throw new InvalidDataException("Missing scene activation boundaries for prop "+prop.layerId);
                    var ids=prop.enableOnSceneStates.Concat(prop.disableOnSceneStates).ToArray();
                    if(ids.Any(id=>!StateId(id)||scopedScene.states?.Contains(id)!=true)||
                       ids.Distinct(StringComparer.Ordinal).Count()!=ids.Length)
                        throw new InvalidDataException("Invalid or duplicate scene activation boundary for prop "+prop.layerId);
                }
                foreach(var prop in resolved.Where(x=>x.stateMachine!=null))
                    foreach(var edge in prop.stateMachine.transitions)
                    {
                        if(edge.trigger.type=="scene-state-entered"&&(!scenes.TryGetValue(prop.mapId,out var ownerScene)||
                           ownerScene.states?.Contains(edge.trigger.sceneState)!=true))
                            throw new InvalidDataException("Unknown scene state for prop "+prop.layerId+": "+edge.trigger.sceneState);
                        if(edge.trigger.type=="prop-event"&&(!links.TryGetValue(edge.trigger.sourcePropId,out var src)||src.mapId!=prop.mapId))
                            throw new InvalidDataException("Invalid prop-event source: "+prop.layerId);
                        foreach(var effect in edge.actions??Array.Empty<PropAction>())
                            if(!links.TryGetValue(effect.targetPropId,out var target)||target.mapId!=prop.mapId||
                               target.stateMachine?.transitions.Any(t=>t.trigger.Matches("prop-event",effect.eventId,prop.layerId))!=true)
                                throw new InvalidDataException("Unresolved prop-event action: "+prop.layerId);
                    }
                foreach(var scene in scenes.Values)
                {
                    if(schemaVersion=="ngs.assembly-scene-runtime.v1"){ValidateFormalScene(scene,links);continue;}
                    if(scene.states==null||scene.transitions==null||!scene.states.Contains(scene.initialState)||
                       scene.states.Any(x=>!StateId(x))||scene.states.Distinct().Count()!=scene.states.Length||
                       scene.transitions.Any(t=>t==null||t.from==t.to||!scene.states.Contains(t.from)||!scene.states.Contains(t.to)||
                          ((t.Single!=null?1:0)+(t.whenAll?.Length>0?1:0)+(t.HasArrival?1:0)+
                           (t.HasActionCompletion?1:0)+(t.HasIntroCue?1:0)+(t.HasPortalUse?1:0)+(t.HasSelfPortalUse?1:0))!=1||
                          t.HasArrival&&!StateId(t.onWarpArrival)||t.Conditions.Any(c=>c==null||
                          string.IsNullOrWhiteSpace(c.propId)||!links.TryGetValue(c.propId,out var owner)||owner.mapId!=scene.mapId||
                          owner.stateMachine?.State(c.stateId)==null)||t.Conditions.Select(c=>c.propId).Distinct().Count()!=t.Conditions.Count())||
                       scene.transitions.SelectMany(t=>t.Conditions.Select(c=>(t.from,c.propId,c.stateId))).GroupBy(k=>k).Any(g=>g.Count()>1)||
                       scene.transitions.Where(t=>t.HasArrival).GroupBy(t=>(t.from,t.onWarpArrival)).Any(g=>g.Count()>1)||
                       scene.transitions.Where(t=>t.HasPortalUse).GroupBy(t=>(t.from,t.onPortalUsed)).Any(g=>g.Count()>1))
                        throw new InvalidDataException("Invalid scene state condition: "+scene.mapId);
                    if(!string.IsNullOrEmpty(scene.intro?.propId)&&(!scene.intro.IsValid()||!links.TryGetValue(scene.intro.propId,out var introProp)||
                        introProp.mapId!=scene.mapId||introProp.stateMachine==null))
                        throw new InvalidDataException("Invalid scene intro: "+scene.mapId);
                    var options=ById(scene.stateOptions??Array.Empty<SceneStateOptions>(),x=>x.stateId);
                    if(options.Keys.Any(state=>!scene.states.Contains(state)))
                        throw new InvalidDataException("Unknown scene state options: "+scene.mapId);
                    var gates=ById(scene.portalGates??Array.Empty<ScenePortalGate>(),x=>x.portalId);
                    if(gates.Values.Any(g=>!scene.states.Contains(g.stateId)))
                        throw new InvalidDataException("Invalid scene portal gate: "+scene.mapId);
                    var byState=ById(scene.actions??Array.Empty<SceneActionBinding>(),x=>x.stateId);
                    var empty=Array.Empty<SceneAction>();
                    foreach(var binding in byState.Values)
                        if(!scene.states.Contains(binding.stateId)||
                            binding.stateId==scene.initialState&&(binding.onEnter??empty).Any(a=>a?.type!="cinematic")||
                            (binding.onExit??empty).Concat(binding.onEnter??empty).Any(a=>a?.IsValid()!=true))
                            throw new InvalidDataException("Invalid scene action: "+binding.stateId);
                    var introActions=byState.Values.SelectMany(b=>b.onEnter??empty).Where(a=>a.IsIntroAction).ToArray();
                    if(byState.Values.Any(b=>(b.onExit??empty).Any(a=>a.IsIntroAction)||
                       (b.onEnter??empty).Any(a=>a.IsIntroAction)&&
                         ((b.onEnter??empty).Any(a=>!a.IsIntroAction)||
                          (b.onEnter??empty).SkipLast(1).Any(a=>!a.IsIntroFade&&!a.IsSelfWarp)||
                          (b.onEnter??empty)[^1].IsSelfWarp))||
                       introActions.Length>0&&scene.intro?.useSceneActions!=true||
                       introActions.Where(a=>a.EmitsCompletion).GroupBy(a=>a.actionId).Any(g=>g.Count()>1)||
                       scene.intro?.useSceneActions==true&&
                         (scene.transitions.Count(e=>e.HasIntroCue||e.HasSelfPortalUse)!=1||introActions.Count(a=>a.type=="intro-jar-ready")!=1))
                        throw new InvalidDataException("Invalid intro SceneAction ownership: "+scene.mapId);
                    foreach(var binding in byState.Values)
                        foreach(var action in (binding.onEnter??empty).Where(a=>a.EmitsCompletion))
                            if(scene.transitions.Count(e=>e.from==binding.stateId&&e.onActionCompleted==action.actionId)!=
                               (ReferenceEquals(binding.onEnter[^1],action)?1:0))
                                throw new InvalidDataException("Only the final action in a scene state can have a completion edge: "+action.actionId);
                    foreach(var edge in scene.transitions)
                    {
                        if(edge.HasIntroCue&&(scene.intro?.useSceneActions!=true||edge.from!=scene.initialState||edge.onIntroCue!="intro-started")||
                           edge.HasActionCompletion&&(byState.GetValueOrDefault(edge.from)?.onEnter??empty)
                               .Count(a=>a.EmitsCompletion&&a.actionId==edge.onActionCompleted)!=1)
                            throw new InvalidDataException("Unresolved scene action transition: "+edge.from);
                        var actions=(byState.GetValueOrDefault(edge.from)?.onExit??empty)
                            .Concat(byState.GetValueOrDefault(edge.to)?.onEnter??empty).ToArray();
                        if(edge.HasSelfPortalUse&&(scene.intro?.useSceneActions!=true||edge.from!=scene.initialState||
                           edge.onSelfPortalUsed!=scene.intro.selfPortalId||
                           actions.Count(a=>a.IsSelfWarp&&a.selfPortalId==edge.onSelfPortalUsed)!=1))
                            throw new InvalidDataException("Unresolved self portal transition: "+edge.onSelfPortalUsed);
                        if(edge.HasPortalUse&&(!StateId(edge.onPortalUsed)||
                           !gates.TryGetValue(edge.onPortalUsed,out var useGate)||useGate.stateId!=edge.from||
                           actions.Length!=1||!actions[0].IsTravel||actions[0].warpId!=edge.onPortalUsed))
                            throw new InvalidDataException("Player portal use requires its enabled map warp as the only scene action: "+edge.onPortalUsed);
                        if(actions.Count(a=>a.IsTravel)>1||
                           actions.Take(Math.Max(0,actions.Length-1)).Any(a=>a.IsTravel))
                            throw new InvalidDataException("Travel must be the last scene action: "+scene.mapId);
                        if(edge.Fade!=null&&(!edge.Fade.IsValid()||edge.Single==null||
                           !links[edge.Single.propId].stateMachine.transitions.Any(t=>t.to==edge.Single.stateId&&t.trigger.type=="confirm")))
                            throw new InvalidDataException("A pre-commit fade requires a click-confirmed prop: "+edge.Single?.propId);
                        if(actions.Any(a=>a.style=="talisman")&&edge.Fade==null)
                            throw new InvalidDataException("The talisman warp requires a scene pre-commit fade: "+scene.mapId);
                    }
                }
                return resolved;
            }
            static void ValidateFormalScene(SceneMachine scene,Dictionary<string,Prop> links)
            {
                if(scene.states==null||scene.transitions==null||!scene.states.Contains(scene.initialState)||
                   scene.states.Any(id=>!StateId(id))||scene.states.Distinct().Count()!=scene.states.Length||
                   !string.IsNullOrEmpty(scene.intro?.propId))
                    throw new InvalidDataException("Invalid production scene: "+scene.mapId);
                var states=scene.states.ToHashSet(StringComparer.Ordinal);
                var actions=ById(scene.actions??Array.Empty<SceneActionBinding>(),a=>a.stateId);
                var gates=ById(scene.portalGates??Array.Empty<ScenePortalGate>(),g=>g.portalId);
                var options=ById(scene.stateOptions??Array.Empty<SceneStateOptions>(),o=>o.stateId);
                var empty=Array.Empty<SceneAction>();
                if(gates.Values.Any(g=>!states.Contains(g.stateId))||options.Keys.Any(o=>!states.Contains(o)))
                    throw new InvalidDataException("Unknown production scene state: "+scene.mapId);
                foreach(var b in actions.Values)
                {
                    var enter=b.onEnter??empty;
                    var exit=b.onExit??empty;
                    if(!states.Contains(b.stateId)||enter.Concat(exit).Any(a=>a?.IsFormalValid()!=true)||
                       enter.Take(Math.Max(0,enter.Length-1)).Any(a=>a.IsTravel)||exit.Any(a=>a.IsTravel)||
                       enter.Concat(exit).Select(a=>a.actionId).Distinct().Count()!=enter.Length+exit.Length)
                        throw new InvalidDataException("Invalid production scene action: "+scene.mapId+"/"+b.stateId);
                }
                foreach(var e in scene.transitions)
                {
                    var enter=actions.GetValueOrDefault(e?.from??"")?.onEnter??empty;
                    if(e==null||!states.Contains(e.from)||!states.Contains(e.to)||e.from==e.to||e.FormalCauseCount!=1||
                       !string.IsNullOrEmpty(e.onIntroCue)||e.Single!=null&&e.whenAll?.Length>0||
                       (e.FormalCause!=null&&!StateId(e.FormalCause))||
                       (e.requiredMemories!=null||e.whenMemoriesComplete)&&(!e.HasMemoryCondition||e.requiredMemories.Length<2||
                         e.requiredMemories.Any(id=>!StateId(id))||e.requiredMemories.Distinct().Count()!=e.requiredMemories.Length)||
                       e.Conditions.Any(c=>c==null||!links.TryGetValue(c.propId??"",out var prop)||
                         prop.mapId!=scene.mapId||prop.stateMachine?.State(c.stateId)==null)||
                       e.Conditions.Select(c=>c.propId).Distinct().Count()!=e.Conditions.Count()||
                       e.HasActionCompletion&&(enter.Length==0||enter[^1].actionId!=e.onActionCompleted)||
                       new[]{e.onPropInteracted,e.onPropClosed}.Where(x=>!string.IsNullOrEmpty(x)).Any(id=>
                          !links.TryGetValue(id,out var prop)||prop.mapId!=scene.mapId)||
                       e.Fade!=null&&(!e.Fade.IsValid()||e.Single==null||
                           !links[e.Single.propId].stateMachine.transitions.Any(t=>t.to==e.Single.stateId&&t.trigger.type=="confirm")))
                        throw new InvalidDataException("Invalid production scene transition: "+scene.mapId+"/"+e?.from+" -> "+e?.to);
                }
                foreach(var branch in scene.transitions.Where(e=>e.HasMemoryCondition).GroupBy(e=>e.from))
                {
                    var choices=branch.ToArray();
                    if(choices.Length!=2||choices[0].to==choices[1].to||
                       choices[0].whenMemoriesComplete==choices[1].whenMemoriesComplete||
                       !choices[0].requiredMemories.ToHashSet(StringComparer.Ordinal).SetEquals(choices[1].requiredMemories)||
                       scene.transitions.Count(e=>e.from==branch.Key)!=2)
                        throw new InvalidDataException("Ambiguous production memory return: "+scene.mapId+"/"+branch.Key);
                }
                if(scene.transitions.Where(e=>e.FormalCause!=null||e.automatic)
                    .GroupBy(e=>(e.from,e.onActionCompleted,e.onWarpArrival,e.onPortalUsed,e.onSelfPortalUsed,e.onPropInteracted,e.onPropClosed,e.onZoneEntered,e.automatic))
                    .Any(g=>g.Count()>1))
                    throw new InvalidDataException("Duplicate production scene trigger: "+scene.mapId);
            }

            static Dictionary<string,T> ById<T>(T[] rows,Func<T,string> selector) where T:class
            {
                var result=new Dictionary<string,T>(StringComparer.Ordinal);
                foreach(var row in rows)
                {
                    var id=row==null?null:selector(row);
                    if(string.IsNullOrWhiteSpace(id)||!result.TryAdd(id,row))
                        throw new InvalidDataException("Missing or duplicate local dig resource ID.");
                }
                return result;
            }
        }
        public string schemaVersion, storyId, storyOfficialRequestId;
        public int storyRevision;
        public Role[] roles;
        public Actor[] actors;
        public Player player;
        readonly Dictionary<string, Role> byRole=new(StringComparer.Ordinal);
        readonly Dictionary<string, Actor> byActor=new(StringComparer.Ordinal);
        public Line[] lines;
        public Talk talk;
        public Prop[] props;
        internal SceneMachine[] scenes=Array.Empty<SceneMachine>();
        internal DialogueBook dialogueBook;
        readonly Dictionary<string,SelfPortal> selfPortals=new(StringComparer.Ordinal);
        internal SelfPortal FindSelfPortal(string map,string id)=>!string.IsNullOrEmpty(id)&&
            selfPortals.TryGetValue(id,out var portal)&&portal.mapId==map?portal:null;
        internal static AdventurePlayContent Load(string packageRoot=null,Func<string,string> readCached=null,bool formal=false)
        {
            if(!formal)throw new InvalidDataException("The portable runtime does not load prototype packages.");
            if(formal&&(string.IsNullOrWhiteSpace(packageRoot)||readCached==null))
                throw new InvalidDataException("Published assembly content must be loaded from its verified package.");
            const string actorFile=ProductionAssemblyLayout.ActorsFile;
            const string actorSchema=ProductionAssemblyLayout.ActorsSchema;
            const string sceneFile=ProductionAssemblyLayout.SceneFile;
            string Text(string name)=>readCached(name);
            var data = JsonUtility.FromJson<AdventurePlayContent>(Text(actorFile));
            if (data?.schemaVersion != actorSchema || data.storyRevision < 1 ||
                !Official(data.storyId)||!Official(data.storyOfficialRequestId)||data.player==null||
                data.roles == null || data.actors==null || data.lines == null || (!formal&&data.lines.Length==0) ||
                data.props == null || (!formal&&data.talk == null) ||
                (formal&&(data.lines.Length>0||data.props.Length>0||data.roles.Length>0||
                     data.talk is { } talk&&(talk.mapId?.Length>0||talk.label?.Length>0||talk.x!=0||talk.y!=0))))
                throw new InvalidDataException("Invalid assembly actor and story metadata.");
            // JsonUtility can materialize an omitted nested object with zeroed fields.
            if(formal)data.talk=null;
            foreach(var actor in data.actors)
            {
                if(actor==null||!Official(actor.id)||!Official(actor.officialRequestId)||actor.revision<1||
                   string.IsNullOrWhiteSpace(actor.npcId)||!data.byActor.TryAdd(actor.id,actor))
                    throw new InvalidDataException("Invalid or duplicate story Actor.");
                actor.Index();
            }
            if(!Official(data.player.actorId)||!data.byActor.ContainsKey(data.player.actorId)||
               !Official(data.player.officialRequestId)||data.player.revision<1)
                throw new InvalidDataException("Invalid player playback Actor.");
            foreach(var role in data.roles)
                if(role==null||string.IsNullOrEmpty(role.id)||!Official(role.actorId)||
                   !data.byActor.ContainsKey(role.actorId)||!data.byRole.TryAdd(role.id,role)||
                   (role.portraitSide!="left"&&role.portraitSide!="right"))
                    throw new InvalidDataException("Invalid or duplicate speaker Actor binding.");
            if(data.lines.Any(l=> l==null || string.IsNullOrEmpty(l.id)||string.IsNullOrEmpty(l.roleId)||
                !data.byRole.ContainsKey(l.roleId) || string.IsNullOrWhiteSpace(l.text) ||
                (l.presentation!="portrait"&&l.presentation!="billboard")||
                (l.IsBillboard&&(!string.IsNullOrEmpty(l.portraitId)||
                            (l.billboardAnchor!="player"&&l.billboardAnchor!="talk")))) ||
                data.lines.Select(l=>l.id).Distinct().Count()!=data.lines.Length ||
                data.props.GroupBy(p=>(p.mapId,p.layerId)).Any(g=>g.Count()!=1))
                throw new InvalidDataException("Invalid assembly dialogue or prop references.");
            {
                var fixture=JsonUtility.FromJson<CompiledSceneRuntime>(Text(sceneFile));
                if(fixture==null)throw new InvalidDataException("Invalid compiled scene data.");
                var combined=data.props.Concat(fixture.Resolve(formal)).ToArray();
                if(combined.GroupBy(x=>(x.mapId,x.layerId)).Any(g=>g.Count()!=1))
                    throw new InvalidDataException("Duplicate local dig placement.");
                data.props=combined;
                data.scenes=fixture.sceneMachines??Array.Empty<SceneMachine>();
            }
            var formalTriggers=data.scenes.SelectMany(scene=>scene.transitions.Where(e=>
                e.HasSelfPortalUse||!string.IsNullOrEmpty(e.onZoneEntered)).Select(e=>(map:scene.mapId,id:e.onSelfPortalUsed??e.onZoneEntered))
                .Concat((scene.actions??Array.Empty<SceneActionBinding>()).SelectMany(a=>(a.onEnter??Array.Empty<SceneAction>())
                .Concat(a.onExit??Array.Empty<SceneAction>())).Where(a=>a.IsSelfWarp).Select(a=>(map:scene.mapId,id:a.selfPortalId)))).ToArray();
            if(formalTriggers.Length>0||data.scenes.Any(s=>!string.IsNullOrEmpty(s.intro?.selfPortalId)))
            {
                var file=JsonUtility.FromJson<SelfPortalFile>(Text("Map/self-portals.json"));
                if(file?.schemaVersion!="ngs.map-self-portals.v1"||file.portals==null)
                    throw new InvalidDataException("Invalid self portal map data.");
                foreach(var portal in file.portals)
                    if(portal?.IsValid()!=true||!data.selfPortals.TryAdd(portal.id,portal))
                        throw new InvalidDataException("Invalid or duplicate self portal.");
                foreach(var trigger in formalTriggers)
                    if(data.FindSelfPortal(trigger.map,trigger.id)==null)
                        throw new InvalidDataException("Scene trigger belongs to a different map or is missing: "+trigger.id);
                foreach(var scene in data.scenes.Where(s=>!string.IsNullOrEmpty(s.intro?.selfPortalId)))
                    if(data.FindSelfPortal(scene.mapId,scene.intro.selfPortalId)==null||
                       scene.transitions.Count(e=>e.onSelfPortalUsed==scene.intro.selfPortalId)!=1)
                        throw new InvalidDataException("Self portal belongs to a different map or has no trigger: "+scene.intro.selfPortalId);
            }
            var dialogueActions=data.scenes.SelectMany(s=>s.actions??Array.Empty<SceneActionBinding>())
                .SelectMany(a=>(a.onEnter??Array.Empty<SceneAction>()).Concat(a.onExit??Array.Empty<SceneAction>())).Where(a=>a.type=="play-dialogue").ToArray();
            if(dialogueActions.Length>0)
            {
                data.dialogueBook=JsonUtility.FromJson<DialogueBook>(Text("dialogue-runtime.json"));
                if(data.dialogueBook==null)throw new InvalidDataException("Missing compiled scene dialogue.");
                data.dialogueBook.Index();
                foreach(var action in dialogueActions)data.dialogueBook.Validate(action,formal);
            }
            var puzzleIds=new HashSet<string>(StringComparer.Ordinal);
            foreach(var prop in data.props)
            {
                if(prop.HasPlacement&&!prop.HasEffect&&prop.stateMachine==null)throw new InvalidDataException("A placed prop needs an interaction.");
                if(!prop.HasEffect)continue;
                var e=prop.effect;var m=prop.placement;
                if(e.type!="dig"||string.IsNullOrWhiteSpace(e.id)||string.IsNullOrWhiteSpace(e.onSolvedEvent)||!puzzleIds.Add(e.id)||!prop.HasPlacement||
                   !OkRange(m.x,m.width,1000)||!OkRange(m.y,m.height,1000)||
                   !OkRange(e.targetX,e.targetWidth,1)||!OkRange(e.targetY,e.targetHeight,1)||
                   !(e.brushRadius>=.05f&&e.brushRadius<=.19f)||!(e.revealThreshold>=.2f&&e.revealThreshold<=.9f)||
                   !(e.depthLayers>=3&&e.depthLayers<=12)||!(e.scoopSeconds>=.12f&&e.scoopSeconds<=1f)||
                   !(e.artifactAtDepth>=1&&e.artifactAtDepth+.6f<=e.requiredClearDepth&&e.requiredClearDepth<=e.depthLayers)||
                   e.discovery==null||string.IsNullOrWhiteSpace(e.discovery.propId)||string.IsNullOrWhiteSpace(e.discovery.label)||
                   e.discovery.revision<1||!ImagePin(e.discovery.path,e.discovery.sha256))
                    throw new InvalidDataException("Invalid placed dig puzzle: "+prop.layerId);

            }
            foreach(var line in data.lines)
                if(!line.IsBillboard&&data.ResolvePortrait(line)==null)
                    throw new InvalidDataException($"No portrait for line {line.id} and Actor {data.Speaker(line).actorId}.");
            return data;
        }
        static bool OkRange(float start,float extent,float max)=>start>=0&&extent>0&&start+extent<=max;
        internal Role Speaker(Line line) => byRole[line.roleId];
        internal Actor SpeakerActor(Line line) => byActor[Speaker(line).actorId];
        static bool Hash(string s)=>s!=null&&s.Length==64&&s.All(c=>(c>='0'&&c<='9')||(c>='a'&&c<='f'));
        static bool Official(string id)=>id!=null&&id.StartsWith("request.official.",StringComparison.Ordinal)&&Hash(id[17..]);
        static bool ImagePin(string path,string sha)=>Hash(sha)&&path=="Media/"+sha+".png";
        internal bool SpeakerOnRight(Line line)
        {
            var role=Speaker(line);
            return string.IsNullOrEmpty(role.portraitSide)?Array.IndexOf(roles,role)%2==1:role.portraitSide=="right";
        }
        internal Portrait ResolvePortrait(Line line) =>
            line.IsBillboard?null:SpeakerActor(line).Resolve(line.emotion,line.portraitId);
        static bool WavePin(string path,string sha)=>Hash(sha)&&path=="Media/"+sha+".wav";
        internal static AudioClip ReadEffect(SceneEffect spec,string root=null,byte[] cached=null)
        {
            if(!spec.IsValid())throw new InvalidDataException("Invalid cinematic effect.");
            return ReadWave(spec.path,spec.sha256,"Scene effect",root:root,cached:cached);
        }
        internal static AudioClip ReadMusic(SceneMusic spec,string root=null,byte[] cached=null)
        {
            if(!spec.IsValid())throw new InvalidDataException("Invalid scene BGM.");
            return ReadWave(spec.path,spec.sha256,"Scene BGM",spec.loopEndSeconds,spec.loopBlendSeconds,root,cached);
        }
        static AudioClip ReadWave(string path,string sha,string name,float loopEnd=0f,float overlap=0f,string root=null,byte[] cached=null)
        {
            var b=cached??ReadPinnedMedia(path,sha,root);
            bool Tag(int offset,string value)=>offset>=0&&offset<=b.Length-4&&
                b[offset]==value[0]&&b[offset+1]==value[1]&&b[offset+2]==value[2]&&b[offset+3]==value[3];
            if(b.Length<44||!Tag(0,"RIFF")||!Tag(8,"WAVE"))throw new InvalidDataException("Expected PCM WAV.");
            int channels=0,rate=0,dataStart=0,dataLength=0;
            for(int pos=12;pos<=b.Length-8;)
            {
                int size=BitConverter.ToInt32(b,pos+4),start=pos+8;
                if(size<0||size>b.Length-start)throw new InvalidDataException("Invalid WAV chunk.");
                if(Tag(pos,"fmt ")&&size>=16)
                {
                    if(BitConverter.ToUInt16(b,start)!=1||BitConverter.ToUInt16(b,start+14)!=16)
                        throw new InvalidDataException("Expected PCM16 WAV.");
                    channels=BitConverter.ToUInt16(b,start+2);rate=BitConverter.ToInt32(b,start+4);
                }
                else if(Tag(pos,"data")){dataStart=start;dataLength=size;}
                pos=start+size+(size&1);
            }
            if((channels!=1&&channels!=2)||rate<8000||rate>96000||dataLength==0||dataLength%(2*channels)!=0)
                throw new InvalidDataException("Invalid WAV format.");
            var samples=new float[dataLength/2];
            for(int i=0;i<samples.Length;i++)samples[i]=BitConverter.ToInt16(b,dataStart+2*i)/32768f;
            if(overlap>0f)
            {
                int end=Mathf.RoundToInt(loopEnd*rate);
                int blend=Mathf.RoundToInt(overlap*rate);
                if(blend<2||end>samples.Length/channels||end<=blend*2)
                    throw new InvalidDataException("BGM loop points are outside the pinned WAV.");
                // Keep the source unchanged and overlap its tail with the head in memory.
                // The next sample after this overlapped tail is the first retained head sample.
                for(int frame=0;frame<blend;frame++)
                {
                    float mix=Mathf.SmoothStep(0f,1f,frame/(float)(blend-1));
                    for(int channel=0;channel<channels;channel++)
                    {
                        int tail=(end-blend+frame)*channels+channel;
                        samples[tail]=Mathf.Lerp(samples[tail],samples[frame*channels+channel],mix);
                    }
                }
                int retained=(end-blend)*channels;
                Array.Copy(samples,blend*channels,samples,0,retained);
                Array.Resize(ref samples,retained);
            }
            var clip=AudioClip.Create(name,samples.Length/channels,channels,rate,false);
            clip.SetData(samples,0);
            return clip;
        }
        internal static byte[] ReadImage(string path,string sha,string root=null)
        {
            if (!ImagePin(path,sha)) throw new InvalidDataException("NGS 이미지 참조가 올바르지 않아요.");
            return ReadPinnedMedia(path,sha,root);
        }
        static byte[] ReadPinnedMedia(string path,string sha,string root)
        {
            if(root==null)throw new InvalidDataException("A published package directory is required for media.");
            var bytes=File.ReadAllBytes(ProductionAssemblyLayout.CheckedFile(root,path));
            using var hash = SHA256.Create();
            if (!string.Equals(BitConverter.ToString(hash.ComputeHash(bytes)).Replace("-",""),sha,StringComparison.OrdinalIgnoreCase))
                throw new InvalidDataException("NGS 미디어가 패키지와 일치하지 않아요.");
            return bytes;
        }
    }
}
