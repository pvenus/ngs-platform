using System;
using System.IO;
using System.Collections;
using System.Linq;
using System.Collections.Generic;
using System.Threading;
using System.Threading.Tasks;
using UnityEngine;
using UnityEngine.Rendering;
using Vinus.Binari.Runtime.BackgroundIO;
using Layer = Vinus.Binari.Runtime.BackgroundIO.PlacementLayer;
using PlacementRuntime = Vinus.Binari.Runtime.BackgroundIO.BackgroundPlacement;
using Poi = Vinus.Binari.Runtime.BackgroundIO.PublishedPointRoute.Point;
using Link = Vinus.Binari.Runtime.BackgroundIO.PublishedPointRoute.Portal;

namespace Vinus.Binari.Runtime.Internal
{
    // Published five-map route rendered as 2D cards in a fixed perspective camera.
    public sealed partial class BinariPublishedBillboardRoute : MonoBehaviour
    {
        [Serializable] sealed class SpatialPlan
        {
            public string schema,schemaVersion,bundleId,officialRequestId,settingsOfficialRequestId;
            public int settingsRevision;
            public int revision;
            public SpatialCanvas canvas;
            public CameraProfile camera;
            public PerspectiveProfile perspective;
            public MovementBoundary boundary;
            public SpatialProp[] props;
            public SpatialObstacle[] obstacles;
        }
        [Serializable] sealed class SpatialCanvas { public int width,height; }
        [Serializable] sealed class CameraProfile { public float pitch,fov,eyeHeight,eyeZ; }
        [Serializable] sealed class PerspectiveProfile { public float strength,depthUnits; }
        [Serializable] sealed class MovementBoundary { public float left,right,near,fallbackFar; }
        [Serializable] sealed class SpatialProp { public string id,contact; public float height; public bool setsDepth; }
        [Serializable] sealed class SpatialObstacle { public string shape; public float x,y,width,height,angle; }

        sealed class Exit { public Link link; public Vector3 approach; public float activateRadius; public Transform marker; }

        [Serializable] sealed class Frame { public string path; }
        [Serializable] sealed class Clip { public string direction,motion; public float fps; public Frame[] frames; }
        [Serializable] sealed class Actor { public string actorId,officialRequestId,name; public int revision,walkSpeed,runSpeed,displayScalePercent; public Clip[] clips; }

        [Header("Deep-area actor compensation (normalized canvas rows)")]
        [SerializeField, Range(0f,1f)] float deepCompensationStart=.764f;
        [SerializeField, Range(0f,1f)] float deepCompensationFull=.556f;
        [SerializeField, Range(0f,.5f)] float deepMoveBoost=.25f;
        [SerializeField, Range(0f,.5f)] float deepSpriteBoost=.20f;

        [SerializeField] bool enableGameplay;
        [SerializeField] bool assemblyPackage;
        bool productionPackage;
        internal bool ProductionReady=>productionPackage&&startupReady;
        internal string ProductionError=>startupError;
        internal string ProductionMap=>productionPackage?mapId:null;
        internal int ProductionMapCount=>productionPackage?preparedMaps.Count:0;
#if UNITY_EDITOR
        internal void PumpProductionStartup(){if(productionPackage)TickAssemblyStartup();}
#endif

        internal void ConfigureProductionPackage(string path,Font regular,Font strong)
        {
            if(gameObject.activeInHierarchy)throw new InvalidOperationException("Configure the production package before activating its player.");
            liveAssemblyRoot=ProductionAssemblyLayout.ResolvePath(path);
            productionPackage=true;
            enableGameplay=assemblyPackage=true;
            adventureRegular=regular;
            adventureStrong=strong;
        }
        [Serializable] sealed class AssemblyIdentity
        {
            public string schemaVersion,assemblyId,startFacing,playerActorId;
            public int revision;
            public AssemblyStateLabel[] states;
            public AssemblyStatePlayer[] statePlayers;
            public AssemblyWorldActor[] worldActors;
            public AssemblyWarpTiming[] warps;
            public AssemblyMemoryEpisode[] memoryEpisodes;
        }
        [Serializable] sealed class AssemblyStatePlayer { public string stateId,actorId,officialRequestId; public int revision; }
        [Serializable] sealed class AssemblyMemoryEpisode
        {
            public string id,triggerProp,sourceMap,sourceState,recipe,dialogue,actorId,sessionKind;
            public string[] props,gatedPortals;
            public EpisodeArrival enter,leave;
        }
        [Serializable] sealed class EpisodeArrival
        {
            public string mapId,facing;
            public int x,y,outMs,inMs;
        }
        readonly Dictionary<string,IPuzzleSceneSession> memoryViews=new(StringComparer.Ordinal);
        readonly Dictionary<string,Actor> memoryActors=new(StringComparer.Ordinal);
        readonly HashSet<string> completedMemories=new(StringComparer.Ordinal);
        AssemblyMemoryEpisode activeMemory;
        string lastMemoryState;
        string DisplayedMemoryState=>MemoryView?.EpisodeState;
        IPuzzleSceneSession MemoryView=>activeMemory==null?null:memoryViews[activeMemory.id];
        Actor defaultPlayerActor,currentPlayerActor;
        readonly Dictionary<string,Actor> statePlayerActors=new(StringComparer.Ordinal);
        [Serializable] sealed class AssemblyStateLabel { public string id,title; }
        [Serializable] sealed class AssemblyWarpTiming { public string id; public int outMs,inMs; }
        AssemblyIdentity assemblyIdentity;
        float assemblyWalkScale=1f,assemblyRunScale=1f,assemblySpriteScale=1f;
        string ContentRoot=>liveAssemblyRoot;
        string liveAssemblyRoot;
        float warpFadeOutSeconds=.26f;
        AdventurePlayContent adventure;
        sealed class PropTarget
        {
            internal AdventurePlayContent.Prop prop;
            internal Texture2D texture;
            internal Vector3 approach;
        }
        readonly List<PropTarget> adventureProps=new();
        const float PropReach=2.20f, TalkReach=2.30f, MinPropStandOff=.25f;
        const double PropTurnSeconds=.12;
        PropTarget pendingPropInspection;
        double propInspectionAt;
        readonly Dictionary<string,Texture2D> adventureImages=new();
        Texture2D popup;
        AdventurePlayContent.Prop activeProp;
        readonly Dictionary<string,AdventureDigState> digStates=new(StringComparer.Ordinal);
        sealed class WorldProp
        {
            internal Layer layer;
            internal Material material,discoveryMaterial;
            internal Transform contacts;
            internal Collider collider;
            internal AdventurePlayContent.Prop prop;
            internal AdventureDigState puzzle;
            internal Texture2D image,mainImage,discoveryImage,inspectionImage,baseInspectionImage;
            internal bool interactable;
            internal Texture2D Inspection(AdventurePlayContent.PropVisualState state)
                => inspectionImage?inspectionImage:state.image=="puzzle-interior"&&state.RevealedImage?.image=="puzzle-discovery"?puzzle.Image:
                    discoveryImage?discoveryImage:mainImage?mainImage:baseInspectionImage;
        }
        static readonly AdventurePlayContent.PropVisualState OutOfSceneScope=new(){
            image="hidden",collision="none",interactionDisabled=true
        };
        readonly Dictionary<string,WorldProp> worldProps=new(StringComparer.Ordinal);
        readonly Dictionary<string,List<AdventurePlayContent.Prop>> scopedPropsByMap=new(StringComparer.Ordinal);
        readonly Dictionary<string,AdventurePlayContent.Prop> machineProps=new(StringComparer.Ordinal);
        readonly Dictionary<string,AdventurePlayContent.SceneMachine> sceneMachines=new(StringComparer.Ordinal);
        readonly Dictionary<string,SceneProgress> sceneProgress=new(StringComparer.Ordinal);
        readonly Dictionary<(string map,string state),List<string>> phaseSubscribers=new();
        sealed class SceneProgress
        {
            internal string phase;
            internal bool entered;
            internal readonly HashSet<string> enabledScopedProps=new(StringComparer.Ordinal);
            internal readonly Dictionary<string,string> props=new(StringComparer.Ordinal);
            internal readonly Dictionary<string,AdventurePlayContent.PropVisualState> propVisuals=new(StringComparer.Ordinal);
        }
        readonly struct PropSignal
        {
            internal readonly string id,type,eventId,source;
            internal PropSignal(string id,string type,string eventId=null,string source=null)
            {this.id=id;this.type=type;this.eventId=eventId;this.source=source;}
        }
        SceneProgress ProgressFor(string map)
        {
            if(!sceneProgress.TryGetValue(map,out var progress))sceneProgress.Add(map,progress=new SceneProgress());
            return progress;
        }
        public event Action<string,string> AdventurePuzzleCompleted;
        public event Action<string,string,string> AdventureSceneStateChanged;
        internal string GetSceneState(string sceneId)=>sceneProgress.GetValueOrDefault(sceneId)?.phase;
        internal string GetPropState(string propId)=>machineProps.TryGetValue(propId,out var prop)?
            sceneProgress[prop.mapId].props.GetValueOrDefault(propId):null;
        AdventurePlayContent.PropVisualState PropVisual(AdventurePlayContent.Prop prop)
            => sceneProgress[prop.mapId].propVisuals[prop.layerId];
        AdventureDigState ActiveDig => popup&&activeProp?.HasEffect==true ? digStates[activeProp.effect.id]:null;
        string popupTitle;
        Texture2D preparedPuzzleImage;
        bool ritualPrepared,talismanWarp,mousePrimed;
        Vector2 previousMouse;
        double ritualFadeDuration,ritualFadeBegan,ritualFadeEnds;
        string pendingRitualProp;
        const float MaxInputDelta=.10f;
        Link scheduledSceneWarp;
        float warpInitialFade,warpFadeInSeconds;
        readonly Dictionary<string,SoulErasure> soulErasures=new(StringComparer.Ordinal);
        SoulErasure activeSoulErasure;
        sealed class SoulErasure
        {
            internal readonly AdventurePlayContent.SoulErasureConfig config;
            internal readonly double[] began;
            internal readonly float[] erased;
            internal SoulErasure(AdventurePlayContent.SoulErasureConfig config)
            {
                this.config=config;
                began=Enumerable.Repeat(-1d,config.nodes.Length).ToArray();
                erased=new float[config.nodes.Length];
            }
            internal double breakAt=-1;
            internal bool Cut(int i,double now)
            {
                if(i<0||i>=began.Length||began[i]>=0)return false;
                began[i]=now;
                return true;
            }
            internal void Tick(double now)
            {
                for(int i=0;i<began.Length;i++)
                    if(began[i]>=0)erased[i]=Mathf.SmoothStep(0,1,Mathf.Clamp01((float)(now-began[i])/config.eraseSeconds));
                if(breakAt<0&&erased.All(value=>value>=1f))breakAt=now;
            }
            internal bool Finishing=>began.All(value=>value>=0);
        }
        readonly Queue<AdventurePlayContent.SceneAction> sceneActions=new();
        AdventurePlayContent.SceneAction activeSceneCinematic;
        double cinematicStarted,cinematicSkipAt=-1d,cinematicSkipRevealAt=-1d;
        const float CinematicSkipRevealSeconds=.42f;
        float cinematicSkipDuration,cinematicSkipEffectFrom,cinematicSkipMusicFrom;
        AudioSource cinematicAudio,sceneMusicAudio,outgoingSceneMusic;
        double outgoingMusicStarted;
        float outgoingMusicGain,outgoingMusicSeconds;
        AdventurePlayContent.SceneMusic playingSceneMusic;
        double sceneMusicDspStart,sceneMusicVisualFadeAt;
        float sceneMusicVisualFadeSeconds;
        readonly Dictionary<(string path,float end,float overlap),AudioClip> sceneMusicClips=new();
        readonly Dictionary<string,AudioClip> cinematicClips=new(StringComparer.Ordinal);
        double scheduledAt,sceneLoadAt,sealCompletedAt;
        bool sceneWarpPending=>scheduledSceneWarp!=null||pendingRitualProp!=null||activeSceneCinematic!=null||cinematicSkipRevealAt>=0d;
        float mouseSpeedSmoothed,preparedImageScale;
        readonly RubbingPuzzle ritualRubbing=new();
        readonly SceneSignalPuzzle ritualCompletion=new();
        string popupInputStatus;
        int activeLine=-1;
        enum IntroPhase { Off, Await, FadeOut, DarkLine, FadeIn, WalkSecond, SecondLine, WalkThird, ThirdLine, AtJar }
        IntroPhase introPhase;
        AdventurePlayContent.SceneIntro sceneIntro;
        PropTarget introTarget;
        AdventurePlayContent.SelfPortal introSelfPortal;
        float introMarkerReach;
        GameObject introMarker;
        Vector3 introPoint,introStart,introMidpoint;
        float introWalkSpeed;
        double introPhaseStarted;
        float introDarkness,introWalked,introFadeFrom;
        readonly HashSet<string> playedIntros=new(StringComparer.Ordinal);
        readonly AdventureDialogueReveal introReveal=new();
        int introLineCursor;
        AdventurePlayContent.SceneAction activeIntroAction;
        string introActionMap,introActionState;
        AdventurePlayContent.SceneAction IntroPlayback=>productionPackage?FormalDialogue:activeIntroAction?.type=="play-dialogue"?activeIntroAction:null;
        AdventurePlayContent.DialogueGroup IntroDialogueGroup=>IntroPlayback is { } playback?
            adventure.dialogueBook.GroupFor(playback.dialogueId,playback.groupId):null;
        AdventurePlayContent.DialogueLine IntroDialogueLine=>IntroPlayback is { } playback&&IntroDialogueGroup is { } group?
            adventure.dialogueBook.LineAt(playback.dialogueId,group.lineIds[introLineCursor]):null;
        string IntroText=>IntroDialogueLine?.text??sceneIntro.lines[IntroLine];
        readonly AdventureDialogueReveal arrivalAsideReveal=new();
        AdventurePlayContent.SceneArrivalAside pendingArrivalAside,activeArrivalAside;
        double arrivalAsideStarted;
        string arrivalAsideMap;
        int arrivalAsideIndex=-1,lastArrivalAsideIndex=-1;
        float arrivalAsideOpacity;
        void BeginIntroWalk(IntroPhase phase)
        {
            var goal=phase==IntroPhase.WalkSecond?introMidpoint:introPoint;
            var remaining=goal-player.transform.position;
            remaining.y=0f;
            introWalkSpeed=remaining.magnitude/sceneIntro.segmentSeconds;
            introWalked=0f;introPhase=phase;
            if(sceneIntro.useSceneActions&&!string.IsNullOrEmpty(sceneIntro.walkHeading))
            {
                direction=sceneIntro.walkHeading;animTime=0f;
                UpdateActor("walk",direction,0);
            }
        }

        void StartArrivalAside(double now)
        {
            activeArrivalAside=pendingArrivalAside;
            pendingArrivalAside=null;
            arrivalAsideStarted=now;
            arrivalAsideMap=mapId;
            arrivalAsideIndex=lastArrivalAsideIndex=-1;
            arrivalAsideOpacity=0f;
        }

        void TickArrivalAside(double now)
        {
            arrivalAsideIndex=-1;arrivalAsideOpacity=0f;
            if(activeArrivalAside==null||arrivalAsideMap!=mapId)return;
            var elapsed=now-arrivalAsideStarted-activeArrivalAside.delaySeconds;
            if(elapsed<0)return;
            var slot=activeArrivalAside.holdSeconds+activeArrivalAside.gapSeconds;
            var index=(int)(elapsed/slot);
            if(index>=activeArrivalAside.lines.Length){activeArrivalAside=null;return;}
            var age=(float)(elapsed-index*slot);
            if(age>=activeArrivalAside.holdSeconds)return;
            if(lastArrivalAsideIndex!=index)
            {
                lastArrivalAsideIndex=index;
                arrivalAsideReveal.Begin(activeArrivalAside.lines[index],now-age);
            }
            arrivalAsideReveal.Tick(now);
            arrivalAsideIndex=index;
            arrivalAsideOpacity=Ease(age/.10f)*Ease((activeArrivalAside.holdSeconds-age)/.18f);
        }
        int IntroLine=>productionPackage?(FormalDialogue==null?-1:0):introPhase==IntroPhase.DarkLine?0:introPhase==IntroPhase.SecondLine?1:introPhase==IntroPhase.ThirdLine?2:-1;
        // IntroLock is the interaction focus, not a movement policy.
        bool IntroLock=>introPhase!=IntroPhase.Off&&introPhase!=IntroPhase.Await;
        bool SceneMovementLocked=>mapId!=null&&sceneMachines.TryGetValue(mapId,out var scene)&&scene.MovementLocked(GetSceneState(mapId));
        const float IntroMarkerReach=.40f;
        bool IntroPointNearby=>introPhase==IntroPhase.Await&&(introSelfPortal is { } portal?
            (ActorFootPixels()-new Vector2(W*portal.point.x/1000f,H*portal.point.y/1000f)).sqrMagnitude<=introMarkerReach*introMarkerReach:
            GroundDistanceSquared(introStart)<IntroMarkerReach*IntroMarkerReach);
        const float BaseWalkSpeed=2.5f;
        float MovementRate=>adventure!=null?.5f:1f;
        readonly AdventureDialogueReveal dialogueReveal=new();
        Transform talkMarker;
        [SerializeField] Font adventureRegular,adventureStrong;
        AdventurePlayHud adventureHud;
        bool BillboardOpen=>DialogueOpen&&adventure.lines[activeLine].IsBillboard;
        internal const KeyCode DialogueAdvanceKey=KeyCode.Space,InteractionKey=KeyCode.F;
        bool DialogueOpen=>activeLine>=0;
        float GroundDistanceSquared(Vector3 target)
        {
            var offset=player.transform.position-target;
            return offset.x*offset.x+offset.z*offset.z;
        }
        bool TalkNearby=>talkMarker&&GroundDistanceSquared(talkMarker.position)<TalkReach*TalkReach;
        const float W=2560f,H=1440f;
        // Unflagged props sit behind the actor and every opted-in depth-sorted prop.
        const int PropBehindActorOrder=-18000, ActorOrder=100;
        sealed class ForegroundCard
        {
            public MeshRenderer renderer;
            public List<(float x,float row)> profile;
            public float rearOffset;
            public float fallbackRow;
            public int layerOrder;
        }
        readonly List<ForegroundCard> foregroundCards=new List<ForegroundCard>();
        readonly List<(MeshRenderer main,MeshRenderer discovery)> placedPropCards=new();
        const string MidgroundLayerId="scene-props";
        const int PlacedPropBaseOrder=-19100;
        MeshRenderer midgroundCard;
        readonly List<UnityEngine.Object> assets=new List<UnityEngine.Object>();
        readonly List<UnityEngine.Object> mapAssets=new List<UnityEngine.Object>();
        readonly List<Exit> exits=new List<Exit>();
        PublishedPointRoute snapshot;
        Transform currentMap;
        string mapId;
        float farRow, fade,walkFarRow;
        SpatialPlan spatial;
        float WalkFarRow=>walkFarRow;
        bool buildingMap, switching;
        Texture2D veil;
        Exit nearby;
        readonly Dictionary<string,Sprite> frames=new Dictionary<string,Sprite>();
        readonly Dictionary<string,Clip> clips=new Dictionary<string,Clip>();
        Transform route;
        CharacterController player;
        const int GroundShadowOrder=-19990; // Above the backdrop, below foreground and props.
        const float GroundShadowOpacity=.33f;
        static readonly Vector2 GroundShadowSlope=new Vector2(.52f,-.23f);
        SpriteRenderer body, groundShadow, footContact;
        Material groundShadowMaterial;
        Camera view;
        Shader artShader,propHighlightShader;
        static readonly int PropGlow=Shader.PropertyToID("_InteractionGlow");
        string actorFolder,direction="s";
        float animTime, idleAnimTime;
        T Keep<T>(T asset) where T:UnityEngine.Object { (buildingMap?mapAssets:assets).Add(asset);return asset; }

        AssemblyStartupCache startupCache;
        CancellationTokenSource startupCancel;
        Task<AssemblyStartupCache> startupWorker;
        bool startupPrepareFrame;
        bool startupReady;
        string startupError;
        int startupRead,startupTotal;
        string startupStage="조립 플레이 준비 중";
        readonly Dictionary<string,(string folder,PlacementPlan plan,SpatialPlan spatial)> preparedMaps=new(StringComparer.Ordinal);

        void Awake()
        {
            if(!productionPackage)
            {
                FailAssemblyStartup(new InvalidDataException("Start a published package with BinariAssemblyPlayer."));
                enabled=false;
                return;
            }
            if(assemblyPackage)BeginAssemblyLoad();
            else InitializeRoute();
        }

        void BeginAssemblyLoad()
        {
            try
            {
                startupCancel=new CancellationTokenSource();
                var token=startupCancel.Token;
                BeginPackagePreload(token);
            }
            catch(Exception e){FailAssemblyStartup(e);}
        }

        void BeginPackagePreload(CancellationToken token)
        {
            var root=ContentRoot;
            var index=JsonUtility.FromJson<AssemblyStartupCache.Index>(File.ReadAllText(Path.Combine(root,"preload-manifest.json")));
            startupTotal=index?.files?.Length??0;
            startupStage="조립 리소스 로딩 중";
            startupWorker=Task.Run(()=>AssemblyStartupCache.Load(root,index,token,
                n=>Interlocked.Exchange(ref startupRead,n),productionPackage),token);
        }

        void TickAssemblyStartup()
        {
            if(startupError!=null||startupReady)return;
            if(startupWorker==null||!startupWorker.IsCompleted)return;
            if(startupWorker.IsCanceled)return;
            if(startupWorker.IsFaulted){FailAssemblyStartup(startupWorker.Exception.GetBaseException());return;}
            if(!startupPrepareFrame)
            {
                startupStage="첫 장면 · 맵 · 배우 · 음원 준비 중";
                startupPrepareFrame=true;
                return; // Paint the status before uploads on the main thread.
            }
            startupCache=startupWorker.Result;
            startupWorker=null;
            try
            {
                Debug.Log($"NGS_ASSEMBLY_PRELOAD_BYTES {startupTotal} files");
                InitializeRoute();
            }
            catch(Exception e){FailAssemblyStartup(e);}
        }

        void FailAssemblyStartup(Exception e)
        {
            startupError=e.Message;
            if(view)view.enabled=false;
            if(cinematicAudio)cinematicAudio.Stop();
            if(sceneMusicAudio)sceneMusicAudio.Stop();
            Debug.LogError("NGS_ASSEMBLY_PRELOAD_FAILED "+e.Message);
        }

        string ContentText(string relative)=>startupCache.Text(relative);
        byte[] PackageAsset(string path,string hash=null)=>startupCache.Read(path,hash);

        void InitializeRoute()
        {
            if(enableGameplay)
            {
                if(assemblyPackage)
                {
                    assemblyIdentity=JsonUtility.FromJson<AssemblyIdentity>(ContentText("assembly-package.json"));
                    if(assemblyIdentity?.schemaVersion!=(productionPackage?ProductionAssemblyLayout.PackageSchema:"ngs.unity-assembly-package.v1")||
                       assemblyIdentity.revision<1||string.IsNullOrWhiteSpace(assemblyIdentity.assemblyId)||
                       !PublishedPointRoute.IsDirection(assemblyIdentity.startFacing))
                        throw new InvalidDataException("Invalid NGS assembly playback package.");
                }
                adventure=AdventurePlayContent.Load(ContentRoot,startupCache!=null?startupCache.Text:null,productionPackage);
                if(assemblyIdentity!=null&&assemblyIdentity.playerActorId!=adventure.player.actorId)
                    throw new InvalidDataException("Assembly and player Actor pins do not match.");
                foreach(var prop in adventure.props)
                {
                    if(prop.stateMachine?.Present==true)
                    {
                        machineProps.Add(prop.layerId,prop);
                        if(prop.HasSceneScope)
                        {
                            if(!scopedPropsByMap.TryGetValue(prop.mapId,out var scoped))
                                scopedPropsByMap.Add(prop.mapId,scoped=new List<AdventurePlayContent.Prop>());
                            scoped.Add(prop);
                        }
                        var progress=ProgressFor(prop.mapId);
                        var initial=prop.stateMachine.initialState;
                        progress.props.Add(prop.layerId,initial);
                        progress.propVisuals.Add(prop.layerId,prop.stateMachine.State(initial).visual);
                        foreach(var state in prop.stateMachine.transitions.Where(t=>t.trigger.type=="scene-state-entered")
                            .Select(t=>t.trigger.sceneState).Distinct())
                        {
                            var key=(prop.mapId,state);
                            if(!phaseSubscribers.TryGetValue(key,out var subscribers))
                                phaseSubscribers.Add(key,subscribers=new List<string>());
                            subscribers.Add(prop.layerId);
                        }
                    }
                    else prop.stateMachine=null;
                }
                worldDimRules=adventure.props.SelectMany(p=>p.inspectionPuzzles?.buttons??Array.Empty<InspectionDetailButton>()).ToArray();
                foreach(var prop in machineProps.Values)
                    worldDimming.Enter(worldDimRules,"prop-state-entered",prop.layerId,prop.stateMachine.initialState);
                foreach(var scene in adventure.scenes)
                {
                    sceneMachines.Add(scene.mapId,scene);
                    ProgressFor(scene.mapId).phase=scene.initialState;
                    worldDimming.Enter(worldDimRules,"scene-state-entered",null,scene.initialState);
                    ApplyPropScopeBoundaries(scene.mapId,scene.initialState);
                }
            }
            snapshot=PublishedPointRoute.Load(Path.Combine(ContentRoot,"Map"),ContentText("Map/route.json"));
            if(assemblyPackage)
            {
                var resources = new Dictionary<string,(string folder, PlacementPlan plan, SpatialPlan spatial)>(StringComparer.Ordinal);
                foreach(var m in snapshot.Maps)
                {
                    var resource = snapshot.ContentSubdirectory(m.Key);
                    var prefix = "Map/" + resource + "/";
                    if(!resources.TryGetValue(resource, out var prepared))
                    {
                        var (folder,plan)=snapshot.OpenMap(m.Key,productionPackage?PackageAsset(prefix+PlacementRuntime.PlanFile):null);
                        var sp=JsonUtility.FromJson<SpatialPlan>(ContentText(prefix+"map-spatial-placement.json"));
                        ValidateSpatial(sp,plan);
                        if(sp.settingsRevision>0&&sp.settingsOfficialRequestId!=snapshot.PresentationOfficialRequestId)
                            throw new InvalidDataException("The 3D settings do not match the published route.");
                        foreach(var layer in plan.layers)
                        {
                            var bytes=PackageAsset(prefix+layer.png,layer.sha256);
                            if(bytes.Length!=layer.bytes)throw new InvalidDataException("Map image length: "+layer.id);
                        }
                        prepared = (folder,plan,sp);
                        resources.Add(resource, prepared);
                    }
                    // Only immutable artwork and spatial settings are shared. Scene progress,
                    // the baked collision instances and interactive props are scoped to m.Key.
                    preparedMaps.Add(m.Key,prepared);
                }
            }
            foreach(var scene in sceneMachines.Values)
                foreach(var binding in scene.actions??Array.Empty<AdventurePlayContent.SceneActionBinding>())
                    foreach(var action in (binding.onExit??Array.Empty<AdventurePlayContent.SceneAction>()).Concat(binding.onEnter??Array.Empty<AdventurePlayContent.SceneAction>()))
                    {
                        if(productionPackage&&action.type=="self-warp"&&adventure.FindSelfPortal(scene.mapId,action.selfPortalId)==null)
                            throw new InvalidDataException("Unknown self warp: "+action.selfPortalId);
                        if(action.type!="warp"&&!(productionPackage&&action.type=="align"))continue;
                        var warp=snapshot.FindWarp(scene.mapId,action.warpId);
                        if(warp==null||!PublishedPointRoute.IsDirection(warp.arrival.direction))
                            throw new InvalidDataException("Scene warp must be on its source map and specify an arrival direction: "+action.warpId);
                        if(productionPackage&&action.type=="align"&&warp.to!=scene.mapId)
                            throw new InvalidDataException("An alignment destination must be on the same map: "+action.warpId);
                        if(productionPackage&&action.type=="warp"&&(!sceneMachines.TryGetValue(warp.to,out var target)||
                           string.IsNullOrEmpty(action.arrivalStateId)&&warp.to!=scene.mapId&&
                             !target.transitions.Any(e=>e.onWarpArrival==warp.id)||
                           !string.IsNullOrEmpty(action.arrivalStateId)&&!target.states.Contains(action.arrivalStateId)))
                            throw new InvalidDataException("Invalid destination state for warp "+action.warpId+": "+action.arrivalStateId);
                    }
            foreach(var scene in sceneMachines.Values)
                foreach(var edge in scene.transitions.Where(e=>e.HasArrival))
                    if(!snapshot.Maps.Any(m=>snapshot.FindWarp(m.Key,edge.onWarpArrival)?.to==scene.mapId))
                        throw new InvalidDataException("Scene arrival transition must reference a warp entering its own map: "+edge.onWarpArrival);
            foreach(var scene in sceneMachines.Values)
                foreach(var gate in scene.portalGates??Array.Empty<AdventurePlayContent.ScenePortalGate>())
                    if(!snapshot.From(scene.mapId).Any(portal=>portal.id==gate.portalId))
                        throw new InvalidDataException("Gated portal is not available: "+gate.portalId);
            actorFolder=Path.Combine(ContentRoot,"Actor");
            artShader=Resources.Load<Shader>("VinusNGSAssembly/BinariCourtyard3DStudy");
            if(!artShader)throw new InvalidOperationException("Billboard route shader not available.");
            if(adventure!=null)
            {
                propHighlightShader=Resources.Load<Shader>("VinusNGSAssembly/BinariAdventurePropHighlight");
                if(!propHighlightShader)throw new InvalidOperationException("Adventure prop highlight shader not available.");
            }
            var actor=JsonUtility.FromJson<Actor>(ContentText("Actor/PointRouteActor.json"));
            if(adventure!=null&&(actor.actorId!=adventure.player.actorId||actor.revision!=adventure.player.revision||
                actor.officialRequestId!=adventure.player.officialRequestId))
                throw new InvalidDataException("Player Actor playback does not match the NGS package.");
            defaultPlayerActor=actor;
            if(assemblyPackage){ReadStatePlayerActors();ReadWorldActors();}
            SetPlayerActor(actor);
            view=Child("Fixed Perspective · 2560×1440",transform).gameObject.AddComponent<Camera>();
            view.gameObject.tag="MainCamera";
            view.clearFlags=CameraClearFlags.SolidColor;view.backgroundColor=new Color(.025f,.03f,.053f);
            view.nearClipPlane=.2f;view.farClipPlane=180;view.fieldOfView=31.018127f;view.aspect=W/H;
            view.transform.SetPositionAndRotation(new Vector3(0,2.927711f,-14.407089f),Quaternion.Euler(2f,0f,0f));
            FitCamera();
            route=Child("Published route · World X / height / depth",transform);
            veil=Keep(new Texture2D(1,1));veil.SetPixel(0,0,Color.black);veil.Apply();
            var p=Child(actor.name+" · 3D character controller",route);
            player=p.gameObject.AddComponent<CharacterController>();
            player.height=1.68f;player.radius=.24f;player.center=Vector3.up*.84f;player.skinWidth=.035f;
            player.enabled=false;
            body=Child("Published 8-direction character",p).gameObject.AddComponent<SpriteRenderer>();
            body.sharedMaterial=MaterialFor(null,Color.white);
            body.transform.rotation=Quaternion.Euler(0f,view.transform.eulerAngles.y,0f);
            if(enableGameplay)CreateActorGroundShadow();
            foreach(var scene in sceneMachines.Values)
                foreach(var binding in scene.actions??Array.Empty<AdventurePlayContent.SceneActionBinding>())
                    foreach(var action in (binding.onExit??Array.Empty<AdventurePlayContent.SceneAction>()).Concat(binding.onEnter??Array.Empty<AdventurePlayContent.SceneAction>()))
                    {
                        if(action.Music is { } music)
                        {
                            if(assemblyPackage)SceneMusicClip(music);
                            else try{SceneMusicClip(music);}
                                 catch(Exception e){Debug.LogWarning("BINARI_SCENE_BGM_PRELOAD "+e.Message);}
                        }
                        if(assemblyPackage&&action.Effect is { } effect&&!cinematicClips.ContainsKey(effect.path))
                            cinematicClips.Add(effect.path,Keep(AdventurePlayContent.ReadEffect(effect,ContentRoot,PackageAsset(effect.path,effect.sha256))));
                        if(assemblyPackage&&action.type=="cinematic"&&
                           scene.mapId==snapshot.Start.Key&&binding.stateId==scene.initialState)
                            foreach(var shot in action.shots)AdventureImage(shot.path,shot.sha256);
                    }
            var spawn=snapshot.Start;
            LoadMap(spawn.Key,new Poi{x=spawn.x,y=spawn.y});
            direction=assemblyIdentity?.startFacing??"s";
            UpdateActor("walk",direction,0);
            if(adventure!=null)
                adventureHud=new AdventurePlayHud(transform,adventureRegular,adventureStrong,
                    ()=>{if(CanInteract&&NearbyProp()==null&&TalkNearby)ContinueAdventureDialogue();},ScoopPropAt,PreparePropImage,EraseSoulAt);
            if(assemblyPackage)
            {
                PrepareMemoryEpisodes();
                startupReady=true;
                Debug.Log($"NGS_ASSEMBLY_PRELOAD_COMPLETE {startupTotal} files; maps={preparedMaps.Count}; opening-images={adventureImages.Count}");
                if(productionPackage)Debug.Log($"NGS_FORMAL_ASSEMBLY_READY {assemblyIdentity.assemblyId} r{assemblyIdentity.revision}; maps={preparedMaps.Count}");
            }
            EnterScene(Time.unscaledTimeAsDouble);
            if(assemblyIdentity!=null)Debug.Log($"NGS_ASSEMBLY_READY {assemblyIdentity.assemblyId} r{assemblyIdentity.revision} actor={adventure.player.actorId}");
            Debug.Log($"BILLBOARD_ROUTE_READY maps={snapshot.Maps.Count} portals={snapshot.Count} start=r{snapshot.StartRevision}");
        }

        void LoadMap(string next,Poi arrival)
        {
            if(introPhase==IntroPhase.AtJar&&next!=mapId)playedIntros.Add(mapId);
            activeIntroAction=null;introActionMap=introActionState=null;
            sceneIntro=null;introTarget=null;introSelfPortal=null;introMarker=null;introDarkness=0f;introPhase=IntroPhase.Off;
            activeArrivalAside=null;arrivalAsideIndex=-1;pendingPropInspection=null;
            string folder;
            PlacementPlan plan;
            if(preparedMaps.TryGetValue(next,out var loaded))
                (folder,plan,spatial)=loaded;
            else
            {
                (folder,plan)=snapshot.OpenMap(next);
                spatial=JsonUtility.FromJson<SpatialPlan>(File.ReadAllText(Path.Combine(folder,"map-spatial-placement.json")));
            }
            ValidateSpatial(spatial,plan);
            if(spatial.settingsRevision>0&&spatial.settingsOfficialRequestId!=snapshot.PresentationOfficialRequestId)
                throw new InvalidDataException("The 3D settings do not match the published route.");
            player.enabled=false;
            if(currentMap){currentMap.gameObject.SetActive(false);Release(currentMap.gameObject);}
            foreach(var a in mapAssets)if(a)Release(a);
            mapAssets.Clear();exits.Clear();foregroundCards.Clear();nearby=null;
            placedPropCards.Clear();midgroundCard=null;
            adventureProps.Clear();worldProps.Clear();visibleWorldActors.Clear();talkMarker=null;
            mapId=next;
            var outgoing=snapshot.From(next);
            farRow=spatial.boundary.fallbackFar;
            walkFarRow=farRow;
            currentMap=Child("Published map "+next.Substring(next.LastIndexOf('.')+1,8)+" r"+plan.revision,route);
            buildingMap=true;
            try{
                var cards=Child("Original 2D billboard layers",currentMap);
                var contacts=Child("Map collision",currentMap);
                var shapes=spatial.props.ToDictionary(prop=>prop.id);
                var prepared=new List<(Layer layer,Texture2D texture,SpatialProp prop,List<(float x,float row)> profile)>();
                float farContact=float.PositiveInfinity;
                foreach(var layer in plan.layers){
                    if(!layer.visible)continue;
                    var tex=LoadTexture(mapAssets,layer.png,PackageAsset("Map/"+snapshot.ContentSubdirectory(next)+"/"+layer.png,layer.sha256)??PlacementRuntime.ReadPng(folder,layer));
                    if(tex.width!=layer.imageWidth||tex.height!=layer.imageHeight)
                        throw new InvalidDataException("Published PNG dimensions changed: "+layer.id);
                    shapes.TryGetValue(layer.id,out var prop);
                    var profile=prop==null?null:BuildSpatialProfile(layer,prop,tex);
                    if(prop?.setsDepth==true&&profile?.Count>1)
                        farContact=Mathf.Min(farContact,profile.Min(p=>p.row));
                    prepared.Add((layer,tex,prop,profile));
                }
                if(float.IsFinite(farContact))walkFarRow=farContact;
                ConfigureSpatialCamera();
                foreach(var (layer,tex,prop,profile) in prepared){
                    bool solid=profile?.Count>1;
                    var depth=solid?Screen(Ground(W*.5f,profile[profile.Count/2].row)).z:
                        prop!=null?Screen(Ground(W*.5f,Mathf.Max(685f,Mathf.Min(H,layer.top+layer.height)))).z:BackdropDepth(layer.id);
                    var card=ArtPlane(layer,depth,MaterialFor(tex,Color.white),cards,profile);
                    // Leave two slots after each assembly layer for placed props and their reveal art.
                    var order=Mathf.Clamp(layer.sortOrder,0,1000)*(assemblyPackage?4:1);
                    card.sortingOrder=prop==null?BackdropOrder(layer.id):PropBehindActorOrder+order;
                    if(assemblyPackage&&layer.id==MidgroundLayerId)midgroundCard=card;
                    if(!assemblyPackage)
                    {
                        var interaction=adventure?.props.FirstOrDefault(p=>p.mapId==next&&p.layerId==layer.id);
                        if(interaction!=null)RegisterPropTarget(interaction,layer,tex,profile);
                    }
                    if(solid){
                        float rear=AddClosedForeground(card,layer,profile,prop.height);
                        foregroundCards.Add(new ForegroundCard{renderer=card,profile=profile,rearOffset=rear,
                            fallbackRow=profile[0].row,layerOrder=order});
                    }
                }
                foreach(var prop in adventure?.props.Where(p=>p.mapId==next&&p.HasPlacement&&MemoryPropVisible(p.layerId))??Enumerable.Empty<AdventurePlayContent.Prop>())
                {
                    var shape=prop.placement;
                    var art=prop.effect?.look?.GroundArt;
                    Func<float,float,Color> sampleGround=null;
                    if(art!=null&&!digStates.ContainsKey(prop.effect.id))
                    {
                        var (groundLayer,groundTex,_,_)=prepared.Find(p=>p.layer.id==art.layerId);
                        if(groundLayer==null)throw new InvalidDataException("Excavation ground layer not found: "+art.layerId);
                        sampleGround=(u,v)=>groundTex.GetPixelBilinear(
                            (u*W-groundLayer.left)/groundLayer.width,1-(v*H-groundLayer.top)/groundLayer.height);
                    }
                    var dig=prop.HasEffect?DigFor(prop,sampleGround):null;
                    var layer=new Layer{id=prop.layerId,left=W*shape.x/1000f,top=H*shape.y/1000f,
                        width=W*shape.width/1000f,height=H*shape.height/1000f};
                    Vector2? contact=null;
                    if(prop.stateMachine!=null)
                    {
                        var visual=PropVisual(prop);
                        var placed=visual.PlacementImage;
                        if(placed!=null)contact=UprightPropContact(layer,AdventureImage(placed.path,placed.sha256));
                        else if(visual.image=="asset")contact=UprightPropContact(layer,AdventureImage(visual.path,visual.sha256));
                    }
                    float row=contact?.y??layer.top+layer.height*.55f;
                    float depth=Screen(Ground(contact?.x??layer.left+layer.width*.5f,row)).z;
                    var material=MaterialFor(dig?.Image,Color.white,propHighlightShader);
                    var mainCard=ArtPlane(layer,depth,material,cards,null);
                    mainCard.sortingOrder=PlacedPropBaseOrder;
                    var elevation=Vector3.up*(prop.heightMm/1000f);
                    mainCard.transform.position+=elevation;
                    MeshRenderer discoveryCard=null;
                    if(prop.stateMachine!=null)
                    {
                        var overlayLayer=new Layer{id=layer.id+" · discovered",left=layer.left,top=layer.top,width=layer.width,height=layer.height};
                        Material revealMaterial=null;
                        if(prop.stateMachine.states.Any(node=>node.visual.RevealedImage!=null))
                        {
                            revealMaterial=MaterialFor(null,Color.clear,propHighlightShader);
                            discoveryCard=ArtPlane(overlayLayer,depth,revealMaterial,cards,null);
                            discoveryCard.sortingOrder=PlacedPropBaseOrder+1;
                            discoveryCard.transform.position+=elevation;
                        }
                        var world=new WorldProp{layer=layer,material=material,discoveryMaterial=revealMaterial,
                            contacts=contacts,prop=prop,puzzle=dig,baseInspectionImage=BasePropInspectionImage(prop)};
                        worldProps.Add(prop.layerId,world);
                        SetWorldPropState(world,PropVisual(prop));
                    }
                    if(assemblyPackage)placedPropCards.Add((mainCard,discoveryCard));
                    RegisterPropTarget(prop,layer,dig?.Image,null,contact);
                }
                foreach(var obstacle in spatial.obstacles)AddSpatialObstacle(contacts,obstacle);
                var ground=Child("Invisible 3D walking surface",currentMap).gameObject.AddComponent<BoxCollider>();
                ground.center=new Vector3(0,-.25f,40);ground.size=new Vector3(180,.5f,170);
                AddCameraFramePerimeter(contacts);
                Physics.SyncTransforms();
                var grid=BuildWalkGrid(arrival);
                foreach(var target in adventureProps)
                    if(!Clear(target.approach))
                    {
                        var center=target.approach;
                        target.approach=grid.reachable.OrderBy(p=>(p-center).sqrMagnitude).First();
                    }
                player.transform.position=grid.spawn+Vector3.up*.035f;
                ShowWorldActors();
                player.enabled=true;
                SelectStatePlayer();
                ApplyDepthSprite();
                UpdatePropDrawOrder();
                if(adventure?.talk?.mapId==next)
                {
                    talkMarker=Child(adventure.talk.label,currentMap);
                    talkMarker.position=Ground(W*adventure.talk.x/1000f,H*adventure.talk.y/1000f);
                }
                foreach(var link in outgoing)AddExit(link,grid);
                if(!productionPackage)ConfigureSceneIntro(next);
                Debug.Log($"BILLBOARD_ROUTE_MAP map={next} r{plan.revision} exits={exits.Count} spatialSettings=r{spatial.settingsRevision} obstacles={spatial.obstacles.Length}");
            }finally{buildingMap=false;}
        }

        sealed class WalkGrid
        {
            public readonly List<Vector3> reachable=new List<Vector3>();
            public Vector3 spawn;
        }
        Vector2 ViewPixels(Poi p)=>new Vector2(p.x*W/1000f,p.y*H/1000f);
        Vector2 ViewPixels(Vector3 p){var v=Screen(p);return new Vector2(v.x*W,(1f-v.y)*H);}
        bool Clear(Vector3 p)
        {
            // Ignore the supporting floor by beginning the probe just above it.
            const float radius=.25f;
            return !Physics.CheckCapsule(p+Vector3.up*.285f,p+Vector3.up*1.36f,radius,Physics.AllLayers,QueryTriggerInteraction.Ignore);
        }
        WalkGrid BuildWalkGrid(Poi preferred)
        {
            const int cols=76,rows=36;
            var nodes=new Vector3[cols*rows];var clear=new bool[nodes.Length];var seen=new bool[nodes.Length];
            var target=ViewPixels(preferred);int seed=-1;float best=float.PositiveInfinity;
            for(int j=0;j<rows;j++)for(int i=0;i<cols;i++){
                var px=new Vector2(Mathf.Lerp(W*spatial.boundary.left+6,W*spatial.boundary.right-6,i/(float)(cols-1)),
                    Mathf.Lerp(WalkFarRow+6,spatial.boundary.near-6,j/(float)(rows-1)));
                int n=j*cols+i;nodes[n]=Ground(px.x,px.y);
                if(!(clear[n]=Clear(nodes[n])))continue;
                var score=(px-target).sqrMagnitude;
                if(score<best){best=score;seed=n;}
            }
            if(seed<0)throw new InvalidDataException("No safe arrival on "+mapId);
            var result=new WalkGrid{spawn=nodes[seed]};var queue=new Queue<int>();
            queue.Enqueue(seed);seen[seed]=true;
            while(queue.Count!=0){
                int i=queue.Dequeue();result.reachable.Add(nodes[i]);
                void Visit(int n){
                    if(!clear[n]||seen[n])return;
                    var a=nodes[i];var b=nodes[n];float length=Vector3.Distance(a,b);
                    for(int t=1,steps=Mathf.Max(2,Mathf.CeilToInt(length/.22f));t<steps;t++)
                        if(!Clear(Vector3.Lerp(a,b,t/(float)steps)))return;
                    seen[n]=true;queue.Enqueue(n);
                }
                if(i%cols>0)Visit(i-1);if(i%cols<cols-1)Visit(i+1);
                if(i>=cols)Visit(i-cols);if(i<cols*(rows-1))Visit(i+cols);
            }
            return result;
        }
        void AddExit(Link link,WalkGrid grid)
        {
            var target=ViewPixels(link.point);
            var approach=grid.reachable.OrderBy(p=>(ViewPixels(p)-target).sqrMagnitude).First();
            var miss=Vector2.Distance(ViewPixels(approach),target);
            var row=Mathf.Clamp(target.y,WalkFarRow+8,H-10);
            var normalizedRadius=Mathf.Max(15f,link.range)*W/2560f;
            var localRadius=Vector3.Distance(Ground(1280,row),Ground(1280+normalizedRadius,row));
            var marker=Child("F · "+link.id,currentMap);marker.position=approach+Vector3.up*.055f;
            var ring=marker.gameObject.AddComponent<LineRenderer>();
            ring.useWorldSpace=false;ring.loop=true;ring.positionCount=40;ring.widthMultiplier=.065f;
            ring.sharedMaterial=MaterialFor(null,new Color(1f,.83f,.49f,.9f));ring.sortingOrder=-17400;
            for(int i=0;i<ring.positionCount;i++){
                var a=i*2f*Mathf.PI/ring.positionCount;
                ring.SetPosition(i,new Vector3(.5f*Mathf.Cos(a),0f,.35f*Mathf.Sin(a)));
            }
            marker.gameObject.SetActive(PortalAvailable(link.id));
            exits.Add(new Exit{link=link,approach=approach,activateRadius=Mathf.Clamp(localRadius,.55f,1.5f),marker=marker});
            Debug.Log($"BILLBOARD_PORTAL {link.id} authored=({target.x:F1},{target.y:F1}) approachDelta={miss:F1}px");
        }
        bool PortalAvailable(string id)
        {
            if(activeMemory!=null)return false;
            if(assemblyIdentity?.memoryEpisodes?.Any(m=>m.sourceMap==mapId&&!completedMemories.Contains(m.id)&&
               (m.gatedPortals?.Contains(id)??false))==true)return false;
            if(!sceneMachines.TryGetValue(mapId,out var scene)||scene.portalGates==null)return true;
            var gate=scene.portalGates.FirstOrDefault(g=>g.portalId==id);
            return gate==null||GetSceneState(mapId)==gate.stateId;
        }
        bool TryUsePortal(Exit exit,double now)
        {
            if(exit==null||!exits.Contains(exit)||!PortalAvailable(exit.link.id)||switching||sceneWarpPending||
               pendingPropInspection!=null||popup||IntroLock||DialogueOpen||
               GroundDistanceSquared(exit.approach)>exit.activateRadius*exit.activateRadius)return false;
            if(sceneMachines.TryGetValue(mapId,out var scene))
            {
                var edge=scene.transitions.FirstOrDefault(t=>t.from==GetSceneState(mapId)&&t.onPortalUsed==exit.link.id);
                if(edge!=null)
                {
                    var pending=new Queue<PropSignal>();
                    ChangeScenePhase(mapId,edge.to,"portal-used="+exit.link.id,pending);
                    DrainPropSignals(pending,now);
                    return true; // The entered state executes the shared warp action.
                }
            }
            StartCoroutine(Travel(exit.link));
            return true;
        }
        void CheckPortal(bool allowInput=true)
        {
            nearby=null;float best=float.PositiveInfinity;
            foreach(var e in exits){
                bool available=PortalAvailable(e.link.id);
                if(e.marker.gameObject.activeSelf!=available)e.marker.gameObject.SetActive(available);
                if(!available)continue;
                var a=player.transform.position;var b=e.approach;
                var dist=new Vector2(a.x-b.x,a.z-b.z).magnitude;
                var active=dist<=e.activateRadius;
                e.marker.localScale=Vector3.one*(active?.95f+.08f*Mathf.Sin(Time.unscaledTime*6f):.8f);
                if(active&&dist<best){nearby=e;best=dist;}
            }
            if(allowInput&&nearby!=null&&Input.GetKeyDown(InteractionKey))TryUsePortal(nearby,Time.unscaledTimeAsDouble);
        }
        IEnumerator Fade(float to,float time)
        {
            var from=fade;var elapsed=0f;
            while(elapsed<time){elapsed+=Time.unscaledDeltaTime;fade=Mathf.Lerp(from,to,Mathf.Clamp01(elapsed/time));yield return null;}
            fade=to;
        }
        IEnumerator Travel(Link link)
        {
            switching=true;nearby=null;
            var timing=assemblyIdentity?.warps?.FirstOrDefault(w=>w.id==link.id);
            yield return Fade(1f,timing==null?.26f:timing.outMs/1000f);
            ApplyMapWarp(link,Time.unscaledTimeAsDouble);
            yield return null;
            yield return Fade(0f,timing==null?.13f:timing.inMs/1000f);
            switching=false;
            if(!sceneWarpPending)StartNextSceneAction(Time.unscaledTimeAsDouble);
        }
        void ApplyMapWarp(Link link,double now)
        {
            LoadMap(link.to,link.arrival);
            if(!string.IsNullOrEmpty(link.arrival.direction))direction=link.arrival.direction;
            animTime=0;
            UpdateActor("walk",direction,0);
            if(productionPackage)EnterFormalScene(now,link.id,formalAction?.arrivalStateId); else EnterScene(now,link.id);
        }
        Texture2D AdventureImage(string path,string sha)
        {
            if(adventureImages.TryGetValue(path,out var image)&&image)return image;
            // Cached prop, portrait, and cinematic images outlive any single map, even if first loaded during LoadMap.
            image=LoadTexture(assets,path,PackageAsset(path,sha)??AdventurePlayContent.ReadImage(path,sha,ContentRoot));
            adventureImages[path]=image;
            return image;
        }

        AdventureDigState DigFor(AdventurePlayContent.Prop prop,Func<float,float,Color> sampleGround=null)
        {
            var e=prop.effect;
            if(!digStates.TryGetValue(e.id,out var state))
            {
                var states=prop.stateMachine?.states;
                var marker=states?.Any(node=>node.visual.image=="puzzle-marker")==true;
                var interior=states?.Any(node=>node.visual.image=="puzzle-interior"||node.visual.collision=="puzzle-footprint"||
                    node.visual.RevealedImage?.image=="puzzle-discovery")==true;
                digStates.Add(e.id,state=new AdventureDigState(e,AdventureImage(e.discovery.path,e.discovery.sha256),sampleGround,marker,interior));
            }
            return state;
        }

        void ResetMouseMotion()
        {
            mousePrimed=false;mouseSpeedSmoothed=0f;
            adventureHud?.ResetRitualPointer();
        }
        void OnApplicationFocus(bool focused){if(!focused)ResetMouseMotion();}
        void ResetHold()
        {
            ritualPrepared=false;ritualRubCloseAt=-1;adventureHud?.SetRitualRubRing(-1);ritualRubbing.Reset();ritualCompletion.Cancel();popupInputStatus=null;
            adventureHud?.TrackRitualPointer(false);ResetMouseMotion();
        }
        AdventurePlayContent.PropEdge SoulAction()=>ActiveRitualAction("soul-erasure-completed");
        bool PreparePropImage()
        {
            if(!Inspection.Allows(InspectionPuzzleStage.Detail,"focus-image"))return false;
            var soul=SoulAction();
            if(soul==null)return Inspection.Allows(InspectionPuzzleStage.Focused,"draw-strokes")&&PrepareRitual();
            if(!Inspection.Allows(InspectionPuzzleStage.Focused,"erase-spirit")||activeSoulErasure!=null||sceneWarpPending)return false;
            var key=activeProp.layerId;
            if(!soulErasures.TryGetValue(key,out var puzzle))soulErasures.Add(key,puzzle=new SoulErasure(soul.trigger.soulErasure));
            activeSoulErasure=puzzle;
            return true;
        }
        bool EraseSoulAt(Vector2 point)=>Inspection.Allows(InspectionPuzzleStage.Focused,"erase-spirit")&&activeSoulErasure?.Cut(AdventurePlayHud.SoulAt(point,activeSoulErasure.config),Time.unscaledTimeAsDouble)==true;
        void TickSoulErasure(double now)
        {
            var puzzle=activeSoulErasure;
            if(puzzle==null)return;
            puzzle.Tick(now);
            if(puzzle.breakAt<0||now-puzzle.breakAt<puzzle.config.breakSeconds)return;
            var id=activeProp.layerId;
            ClosePropPopup();
            ApplyPropInput(id,"soul-erasure-completed",actionTime:now);
        }
        void BackFromSoulErasure()
        {
            if(activeSoulErasure?.Finishing!=false)return;
            activeSoulErasure=null;
        }
        bool PrepareRitual()
        {
            if(ritualPrepared||sceneWarpPending||HoldAction() is not { } hold)return false;
            var image=hold.trigger.preparedImage;
            preparedPuzzleImage=AdventureImage(image.path,image.sha256);
            preparedImageScale=hold.trigger.preparedImageScale;
            ritualPrepared=true;ritualRubbing.Reset();
            ResetMouseMotion();adventureHud?.TrackRitualPointer(true);
            return true;
        }
        bool BackFromRitual()
        {
            if(!ritualPrepared||sceneWarpPending||ConfirmAction()!=null)return false;
            ResetHold();popupInputStatus=HoldAction()?.trigger.openHint;
            return true;
        }
        void ClosePropPopup(){popup=null;activeProp=null;activeSoulErasure=null;preparedPuzzleImage=null;preparedImageScale=0f;ResetHold();}
        static InspectionPuzzlePlan InspectionFor(AdventurePlayContent.Prop prop)=>
            prop?.inspectionPuzzles is { IsExplicit:true } plan?plan:InspectionPuzzlePlan.World;
        InspectionPuzzlePlan Inspection=>InspectionFor(activeProp);
        readonly InspectionRubbingPlan defaultFocusedRub=new(){input="pressed",gauge="cursor-ring"};
        double ritualRubCloseAt=-1;
        bool RitualWaitsForDismissal=>ritualPrepared&&Inspection.RubWaitsForDismissal&&ConfirmAction()!=null&&pendingRitualProp==null;
        void FocusedRubCompleted()
        {
            if(activeProp==null)return;
            var prop=activeProp;
            ReceivePropPuzzleSignal(prop.layerId,"puzzle-completed","rub-completed",Time.unscaledTimeAsDouble);
            if(activeProp==prop&&InspectionFor(prop).RubAutoCloses)DismissPropPopup();
        }
        void NotifyInspectionClosed(string propId,string signal,double now)
        {
            machineProps.TryGetValue(propId,out var prop);
            if((signal=="confirm"&&(InspectionFor(prop).autoConfirmRitual||InspectionFor(prop).RubWaitsForDismissal))||InspectionFor(prop).Allows(InspectionPuzzleStage.AfterClose,signal))ReceivePropPuzzleSignal(propId,signal,null,now);
        }
        void DismissPropPopup()
        {
            var prop=popup?activeProp:null;
            ClosePropPopup();
            if(prop!=null)NotifyInspectionClosed(prop.layerId,"inspection-closed",Time.unscaledTimeAsDouble);
        }

        AdventurePlayContent.PropEdge ActiveRitualAction(string kind)
        {
            var prop=activeProp;
            if(prop?.stateMachine==null||!popup)return null;
            var state=GetPropState(prop.layerId);
            return prop.stateMachine.transitions.FirstOrDefault(x=>x.from==state&&x.trigger.type==kind);
        }
        AdventurePlayContent.PropEdge HoldAction()=>ActiveRitualAction("hold-f");
        AdventurePlayContent.PropEdge ConfirmAction()=>ActiveRitualAction("confirm");

        float CurrentRitualMouseSpeed(float dt)
        {
            float pointerPath=adventureHud?.TakeRitualMousePath()??0f;
            var cursor=(Vector2)Input.mousePosition;
            var viewport=view.pixelRect;
            float pollingPath=0f;
            // The UI event path is the primary source. Polling handles editors
            // where the panel is temporarily not receiving mouse move events.
            if(viewport.width>0f&&viewport.Contains(cursor))
            {
                if(mousePrimed)pollingPath=Vector2.Distance(cursor,previousMouse)*(W/viewport.width);
                previousMouse=cursor;mousePrimed=true;
            }
            else mousePrimed=false;
            return FilterRitualMouseSpeed(pointerPath,pollingPath,dt);
        }

        float FilterRitualMouseSpeed(float eventPath,float pollingPath,float dt)
        {
            if(dt<=0f||!float.IsFinite(dt))return mouseSpeedSmoothed;
            // The two sources can describe the same movement, so never sum them.
            float raw=Mathf.Min(4000f,Mathf.Max(eventPath,pollingPath)/dt);
            float smoothing=1f-Mathf.Exp(-dt/(raw>mouseSpeedSmoothed?.038f:.090f));
            mouseSpeedSmoothed=Mathf.Lerp(mouseSpeedSmoothed,raw,smoothing);
            return mouseSpeedSmoothed;
        }

        // Speed is measured in QHD reference pixels per second, independent of
        // resolution and direction. Mouse and F never stack above the same cap.
        void TickRitualCharge(bool fIsHeld,float mouseSpeed,float delta)
        {
            var edge=HoldAction();
            if(!ritualPrepared||sceneWarpPending||edge==null||!Inspection.Allows(InspectionPuzzleStage.Focused,"draw-strokes"))return;
            var settings=RitualRubSettings(edge.trigger);
            bool sampled=ritualRubbing.Sample(settings,Input.GetMouseButton(0),true,mouseSpeed,delta,alternateHold:Inspection.rubbing==null&&fIsHeld);
            if(sampled&&mouseSpeed>0)adventureHud?.PlayRubbingProgressAtPointer(Inspection.rubbing?.effects,Time.unscaledTimeAsDouble);
            if(Inspection.rubbing?.CursorRing==true)adventureHud?.SetRitualRubRing(ritualRubbing.Progress(settings));
            if(ritualRubbing.Finished!=RubFinished.WaitForConfirmation||ritualRubbing.Progress(settings)<1f)return;
            var prop=activeProp;
            sealCompletedAt=Time.unscaledTimeAsDouble;
            adventureHud?.SetRitualRubRing(-1);
            adventureHud?.PlayRubbingEffects(Inspection.rubbing?.completion,
                new Rect(AdventurePlayHud.W*.30f,AdventurePlayHud.H*.14f,AdventurePlayHud.W*.40f,AdventurePlayHud.H*.72f));
            ritualRubbing.Reset();ResetMouseMotion();adventureHud?.TrackRitualPointer(false);
            ApplyPropInput(prop.layerId,"hold-f");
            if(Inspection.RubAutoCloses)ritualRubCloseAt=sealCompletedAt+Inspection.RubEffectSeconds;
            else if(Inspection.autoConfirmRitual&&ConfirmAction()!=null)CommitRitualWarp(sealCompletedAt,true);
            else if(RitualWaitsForDismissal)return;
            else if(Inspection.rubbing!=null&&(ConfirmAction()==null||!Inspection.Allows(InspectionPuzzleStage.Focused,"confirm-ritual")))
                ResetHold();
        }
        RubbingSettings RitualRubSettings(AdventurePlayContent.PropTrigger t)=>
            RubbingSettings.Strokes(Inspection.rubbing?.Duration(t.holdSeconds)??t.holdSeconds,t.mouseThreshold,t.mouseCap,t.decayPerSecond,MaxInputDelta,
                Inspection.rubbing?.input=="pressed"?RubInput.Pressed:RubInput.FreePointer).WithTuning(Inspection.rubbing?.progress);

        bool ScoopPropAt(Vector2 point,double now)
        {
            var dig=ActiveDig;
            return dig!=null&&Inspection.Allows(InspectionPuzzleStage.Focused,"excavate")&&dig.Scoop(point,now);
        }

        void TickDigPuzzles(double now)
        {
            foreach(var dig in digStates.Values)
            {
                dig.Tick(now);
                var prop=activeProp;
                bool autoClose=ActiveDig==dig&&Inspection.RubAutoCloses;
                double wait=autoClose?Math.Max(AdventureDigState.CompletionFxSeconds,Inspection.RubEffectSeconds):AdventureDigState.CompletionFxSeconds;
                if(dig.TryTakeSceneSignalAfter(now,wait,out var signal))
                {
                    ReceivePropPuzzleSignal(dig.Id,signal,dig.EventId,now);
                    Debug.Log($"NGS_ADVENTURE_PUZZLE_SOLVED event={dig.EventId} prop={dig.RewardPropId}");
                    AdventurePuzzleCompleted?.Invoke(dig.EventId,dig.RewardPropId);
                    if(autoClose&&activeProp==prop)DismissPropPopup();
                }
            }
        }

        internal void NotifyPropPuzzleCompleted(string propId,string eventId)
        {
            if(!digStates.TryGetValue(propId,out var dig)||!dig.Revealed||dig.EventId!=eventId)return;
            ReceivePropPuzzleSignal(propId,"puzzle-completed",eventId,Time.unscaledTimeAsDouble);
        }

        void ReceivePropPuzzleSignal(string propId,string signal,string eventId,double now)
            =>ApplyPropInput(propId,signal,eventId,now);

        bool ApplyPropInput(string propId,string type,string eventId=null,double? actionTime=null)
        {
            var pending=new Queue<PropSignal>();
            pending.Enqueue(new PropSignal(propId,type,eventId));
            var now=actionTime??Time.unscaledTimeAsDouble;
            var source=GetSceneState(mapId);
            var consumed=DrainPropSignals(pending,now,propId);
            if(productionPackage&&source==GetSceneState(mapId))
                consumed=TryFormalTransition(e=>type=="interact"&&e.onPropInteracted==propId||
                    type=="inspection-closed"&&e.onPropClosed==propId,type+"="+propId,now)||consumed;
            return consumed;
        }

        bool DrainPropSignals(Queue<PropSignal> pending,double now,string directProp=null)
        {
            var visited=new HashSet<(string id,string from,string type,string eventId,string source)>();
            bool consumed=false;
            while(pending.Count>0)
            {
                var signal=pending.Dequeue();
                if(!machineProps.TryGetValue(signal.id,out var prop))continue;
                var progress=sceneProgress[prop.mapId];
                var from=progress.props[signal.id];
                var edge=prop.stateMachine.transitions.FirstOrDefault(e=>e.from==from&&e.trigger.Matches(signal.type,signal.eventId,signal.source));
                if(edge==null||!visited.Add((signal.id,from,signal.type,signal.eventId,signal.source)))continue;
                ApplyPropState(prop,edge.to,pending);
                if(signal.id==directProp&&signal.type=="interact")consumed=edge.consumeInput;
                foreach(var action in edge.actions??Array.Empty<AdventurePlayContent.PropAction>())
                    pending.Enqueue(new PropSignal(action.targetPropId,"prop-event",action.eventId,signal.id));
            }
            if(!sceneWarpPending&&!switching)StartNextSceneAction(now);
            return consumed;
        }

        void ApplyPropState(AdventurePlayContent.Prop prop,string state,Queue<PropSignal> pending)
        {
            string id=prop.layerId;
            var progress=sceneProgress[prop.mapId];
            var previous=progress.props[id];
            progress.props[id]=state;
            if(previous!=state)worldDimming.Enter(worldDimRules,"prop-state-entered",id,state);
            progress.propVisuals[id]=prop.stateMachine.State(state).visual.WithPreviousImage(progress.propVisuals[id]);
            if(prop.mapId==mapId&&worldProps.TryGetValue(id,out var world))
            {
                var visual=PropVisual(prop);
                SetWorldPropState(world,visual);
                if(activeProp==world.prop)
                {
                    var nextPopup=PropInScope(prop)?world.Inspection(visual):null;
                    if(nextPopup){popup=nextPopup;ApplyInspectionText(prop,visual);}
                    else ClosePropPopup();
                }
            }
            var sceneEdge=FindSceneEdge(prop.mapId,id,state);
            if(sceneEdge!=null)ChangeScenePhase(prop.mapId,sceneEdge.to,id+"="+state,pending);
        }

        readonly InspectionButtonDimming worldDimming=new();
        InspectionDetailButton[] worldDimRules;
        InspectionPuzzlePlan worldButtonPlan;
        AdventurePlayHud.InspectionAction[] worldButtons;
        AdventurePlayHud.InspectionAction worldEscape;
        bool WorldMatchesButton(InspectionButtonCondition condition)=>activeProp!=null&&
            (condition?.Matches(activeProp.layerId,GetPropState(activeProp.layerId),GetSceneState(mapId),null)??true);
        bool CanInvokeWorldButton(InspectionButtonAction action)=>activeProp!=null&&popup&&!ritualPrepared&&activeSoulErasure==null&&
            !sceneWarpPending&&!switching&&!HasFocusedRub&&(action.type switch
            {
                "close-detail"=>true,
                "set-prop-state"=>activeProp.stateMachine?.State(action.stateId)!=null,
                _=>false
            });
        bool HasFocusedRub=>adventureHud?.IsRubbingFocused==true;
        bool InvokeWorldButton(InspectionButtonAction action)
        {
            if(!CanInvokeWorldButton(action))return false;
            if(action.type=="close-detail"){DismissPropPopup();return true;}
            var pending=new Queue<PropSignal>();
            ApplyPropState(activeProp,action.stateId,pending);
            DrainPropSignals(pending,Time.unscaledTimeAsDouble);
            return true;
        }
        AdventurePlayHud.InspectionExtension WorldInspectionButtons()
        {
            var plan=Inspection;
            if(plan.buttons==null)return default;
            if(worldButtonPlan!=plan)
            {
                worldButtonPlan=plan;worldEscape=null;
                worldButtons=plan.buttons.Select(b=>
                {
                    var control=new AdventurePlayHud.InspectionAction(b.id,b.label,
                        ()=>!worldDimming.IsDimmed(activeProp?.layerId,b.index,b.id)&&WorldMatchesButton(b.enabledWhen)&&CanInvokeWorldButton(b.action),
                        ()=>InvokeWorldButton(b.action),()=>WorldMatchesButton(b.visibleWhen));
                    if(b.escape)worldEscape=control;
                    return control;
                }).ToArray();
            }
            return new AdventurePlayHud.InspectionExtension(null,null,null,0,false,worldButtons,worldEscape);
        }

        AdventurePlayContent.SceneEdge FindSceneEdge(string map,string propId,string nextState)
        {
            if(!sceneMachines.TryGetValue(map,out var scene))return null;
            var progress=sceneProgress[map];
            return scene.transitions.FirstOrDefault(t=>t.from==progress.phase&&t.HasCondition(propId,nextState)&&
                t.Conditions.All(c=>(c.propId==propId?nextState:progress.props.GetValueOrDefault(c.propId))==c.stateId));
        }

        void PublishScenePhase(string map,string phase,Queue<PropSignal> pending)
        {
            if(!phaseSubscribers.TryGetValue((map,phase),out var subscribers))return;
            foreach(var id in subscribers)pending.Enqueue(new PropSignal(id,"scene-state-entered",phase));
        }

        void ChangeScenePhase(string map,string next,string cause,Queue<PropSignal> pending)
        {
            var scene=sceneMachines[map];
            var progress=sceneProgress[map];
            var from=progress.phase;
            if(from==next)return;
            progress.phase=next;
            worldDimming.Enter(worldDimRules,"scene-state-entered",null,next);
            Debug.Log($"BINARI_SCENE_STATE {map}: {from} -> {next} ({cause})");
            ApplyPropScopeBoundaries(map,next);
            if(map==mapId)
            {
                SelectStatePlayer();
                var actions=(scene.Actions(from)?.onExit??Array.Empty<AdventurePlayContent.SceneAction>())
                    .Concat(scene.Actions(next)?.onEnter??Array.Empty<AdventurePlayContent.SceneAction>());
                foreach(var action in actions)sceneActions.Enqueue(action);
            }
            PublishScenePhase(map,next,pending);
            AdventureSceneStateChanged?.Invoke(map,from,next);
        }

        void EnterScene(double now,string arrivalWarpId=null)
        {
            if(productionPackage){EnterFormalScene(now,arrivalWarpId,null);return;}
            if(!sceneMachines.TryGetValue(mapId,out var scene))return;
            var pending=new Queue<PropSignal>();
            var progress=sceneProgress[mapId];
            if(!progress.entered)
            {
                progress.entered=true;
                foreach(var action in scene.Actions(progress.phase)?.onEnter??Array.Empty<AdventurePlayContent.SceneAction>())
                    sceneActions.Enqueue(action);
                PublishScenePhase(mapId,progress.phase,pending);
            }
            if(!string.IsNullOrEmpty(arrivalWarpId))
            {
                var edge=scene.transitions.FirstOrDefault(t=>t.from==progress.phase&&t.onWarpArrival==arrivalWarpId);
                if(edge!=null)ChangeScenePhase(mapId,edge.to,"warp="+arrivalWarpId,pending);
            }
            DrainPropSignals(pending,now);
        }

        void StartNextSceneAction(double now)
        {
            if(sceneActions.Count==0||activeIntroAction!=null)return;
            if(productionPackage&&formalAction!=null)return;
            var action=sceneActions.Dequeue();
            if(productionPackage&&StartFormalSceneAction(action,now))return;
            if(!productionPackage&&action.IsIntroAction)
            {
                if(sceneIntro?.useSceneActions!=true)throw new InvalidDataException("Scene intro is not active for "+action.type);
                if(action.IsSelfWarp)
                {
                    var self=adventure.FindSelfPortal(mapId,action.selfPortalId);
                    if(self==null||!ReferenceEquals(self,introSelfPortal))
                        throw new InvalidDataException("Unknown self warp for current intro: "+action.selfPortalId);
                    ExecuteIntroSelfWarp(self);
                    StartNextSceneAction(now);
                    return;
                }
                if(action.type=="intro-jar-ready")
                {
                    introPhase=IntroPhase.AtJar;
                    return;
                }
                activeIntroAction=action;introActionMap=mapId;introActionState=GetSceneState(mapId);
                if(action.IsIntroFade)
                {
                    introFadeFrom=introDarkness;
                    introPhaseStarted=now;
                    introPhase=action.type=="fade-out"?IntroPhase.FadeOut:IntroPhase.FadeIn;
                }
                else if(action.type=="play-dialogue")
                    SceneIntroLine(action.cue switch {
                        "prepare"=>IntroPhase.DarkLine, "approach"=>IntroPhase.SecondLine, _=>IntroPhase.ThirdLine
                    },now);
                else BeginIntroWalk(action.cue=="first"?IntroPhase.WalkSecond:IntroPhase.WalkThird);
                return;
            }
            if(action.type=="cinematic")
            {
                activeSceneCinematic=action;cinematicStarted=now;cinematicSkipAt=-1d;
                ClosePropPopup();switching=true;fade=0;
                if(action.Music is { } music)
                {
                    try{StartSceneMusic(action,music,now);}
                    catch(Exception e){Debug.LogWarning("BINARI_SCENE_BGM "+e.Message);}
                }
                if(action.Effect is { } effect)
                {
                    try
                    {
                        if(!cinematicClips.TryGetValue(effect.path,out var clip))
                            cinematicClips.Add(effect.path,clip=Keep(AdventurePlayContent.ReadEffect(effect,ContentRoot,PackageAsset(effect.path,effect.sha256))));
                        if(!cinematicAudio)cinematicAudio=CreateSceneAudioSource();
                        cinematicAudio.clip=clip;cinematicAudio.volume=effect.Gain(0);
                        cinematicAudio.Play();
                    }
                    catch(Exception e){Debug.LogWarning("BINARI_SCENE_EFFECT "+e.Message);}
                }
                Debug.Log("BINARI_SCENE_CINEMATIC_START "+action.title);
                return;
            }
            scheduledSceneWarp=snapshot.FindWarp(mapId,action.warpId)
                ??throw new InvalidDataException("Unknown warp "+action.warpId+" on "+mapId);
            talismanWarp=action.style=="talisman";
            warpInitialFade=fade;
            warpFadeInSeconds=action.authoredTiming?action.fadeInSeconds:action.fadeInSeconds>0f?action.fadeInSeconds:talismanWarp?.56f:.13f;
            warpFadeOutSeconds=action.authoredTiming?action.warpFadeOutSeconds:.26f;
            ClosePropPopup();switching=true;nearby=null;
            pendingArrivalAside=action.arrivalAside?.IsValid()==true?action.arrivalAside:null;
            scheduledAt=now+action.delaySeconds;
            sceneLoadAt=-1;
        }

        AudioSource CreateSceneAudioSource()
        {
            if(!FindAnyObjectByType<AudioListener>())view.gameObject.AddComponent<AudioListener>();
            var source=gameObject.AddComponent<AudioSource>();
            source.playOnAwake=false;
            source.spatialBlend=0;
            source.loop=false;
            return source;
        }

        AudioClip SceneMusicClip(AdventurePlayContent.SceneMusic music)
        {
            var key=(music.path,music.loopEndSeconds,music.loopBlendSeconds);
            if(!sceneMusicClips.TryGetValue(key,out var clip))
                sceneMusicClips.Add(key,clip=Keep(AdventurePlayContent.ReadMusic(music,ContentRoot,PackageAsset(music.path,music.sha256))));
            return clip;
        }

        double sceneMusicRiseAt;
        float sceneMusicRiseFrom;
        bool sceneMusicRetained;
        void StartSceneMusic(AdventurePlayContent.SceneAction action,AdventurePlayContent.SceneMusic music,double now)
        {
            var clip=SceneMusicClip(music);
            if(!sceneMusicAudio)sceneMusicAudio=CreateSceneAudioSource();
            sceneMusicRetained=playingSceneMusic?.path==music.path&&(assemblyPackage||sceneMusicAudio.clip==clip)&&sceneMusicAudio.isPlaying;
            sceneMusicRiseAt=now;
            sceneMusicRiseFrom=sceneMusicRetained?sceneMusicAudio.volume:0f;
            if(!sceneMusicRetained)
            {
                if(assemblyPackage&&sceneMusicAudio.isPlaying&&playingSceneMusic!=null)
                {
                    if(outgoingSceneMusic)outgoingSceneMusic.Stop();
                    var spare=outgoingSceneMusic;
                    outgoingSceneMusic=sceneMusicAudio;
                    outgoingMusicStarted=now;
                    outgoingMusicSeconds=Mathf.Max(.001f,playingSceneMusic.fadeOutSeconds);
                    outgoingMusicGain=outgoingSceneMusic.volume;
                    sceneMusicAudio=spare?spare:CreateSceneAudioSource();
                }
                sceneMusicAudio.Stop();
                sceneMusicAudio.clip=clip;
                sceneMusicAudio.volume=0f;
                sceneMusicDspStart=AudioSettings.dspTime;
            }
            sceneMusicAudio.loop=music.loop;
            playingSceneMusic=music;
            sceneMusicVisualFadeSeconds=Mathf.Max(.001f,action.authoredTiming?music.fadeOutSeconds:action.FadeOut);
            sceneMusicVisualFadeAt=now+action.shots.Sum(s=>s.seconds)-sceneMusicVisualFadeSeconds;
            if(!sceneMusicRetained)sceneMusicAudio.Play();
        }

        void TickSceneMusic(double now,double dspNow)
        {
            if(outgoingSceneMusic&&outgoingSceneMusic.isPlaying)
            {
                var t=Mathf.Clamp01((float)(now-outgoingMusicStarted)/outgoingMusicSeconds);
                outgoingSceneMusic.volume=outgoingMusicGain*(1-Ease(t));
                if(t>=1)outgoingSceneMusic.Stop();
            }
            if(playingSceneMusic==null||!sceneMusicAudio)return;
            var elapsed=(float)Math.Max(0,dspNow-sceneMusicDspStart);
            var length=sceneMusicAudio.clip.length;
            var cutFade=(float)((now-sceneMusicVisualFadeAt)/sceneMusicVisualFadeSeconds);
            if(cinematicSkipAt>=0d&&playingSceneMusic==activeSceneCinematic?.Music)
            {
                sceneMusicAudio.volume=Mathf.Lerp(cinematicSkipMusicFrom,playingSceneMusic.afterCinematicGain,1f-CinematicSkipGain(now));
                return;
            }
            sceneMusicAudio.volume=sceneMusicRetained?
                Mathf.SmoothStep(Mathf.SmoothStep(sceneMusicRiseFrom,playingSceneMusic.gain,(float)(now-sceneMusicRiseAt)/Mathf.Max(.001f,playingSceneMusic.fadeInSeconds)),
                    playingSceneMusic.afterCinematicGain,cutFade):
                playingSceneMusic.Gain(elapsed,length,cutFade);
            if(!playingSceneMusic.loop&&elapsed>=length)
            {
                sceneMusicAudio.Stop();
                playingSceneMusic=null;
            }
        }

        bool RequestCinematicSkip(double now)
        {
            if(activeSceneCinematic==null||cinematicSkipAt>=0d)return false;
            cinematicSkipAt=now;
            cinematicSkipDuration=Mathf.Clamp(activeSceneCinematic.FadeOut,.9f,1.35f);
            cinematicSkipEffectFrom=cinematicAudio?cinematicAudio.volume:0f;
            cinematicSkipMusicFrom=sceneMusicAudio?sceneMusicAudio.volume:0f;
            return true;
        }

        float CinematicSkipGain(double now)=>cinematicSkipAt<0d?1f:
            1f-Ease((float)((now-cinematicSkipAt)/cinematicSkipDuration));

        void TickSceneCinematic(double now)
        {
            var elapsed=now-cinematicStarted;
            var total=activeSceneCinematic.shots.Sum(s=>s.seconds);
            bool skipped=cinematicSkipAt>=0d;
            if(skipped)
            {
                float gain=CinematicSkipGain(now);
                if(cinematicAudio&&activeSceneCinematic.Effect!=null)cinematicAudio.volume=cinematicSkipEffectFrom*gain;
                if(gain>0f)return;
                if(playingSceneMusic!=null&&playingSceneMusic==activeSceneCinematic.Music&&sceneMusicAudio)
                {
                    sceneMusicAudio.volume=playingSceneMusic.afterCinematicGain;
                    sceneMusicVisualFadeAt=now-sceneMusicVisualFadeSeconds;
                }
            }
            else if(elapsed<total)
            {
                if(cinematicAudio&&activeSceneCinematic.Effect is { } effect)
                    cinematicAudio.volume=effect.Gain((float)Math.Max(0,elapsed));
                return;
            }
            if(cinematicAudio)cinematicAudio.Stop();
            if(activeSceneCinematic.Music is { } music&&music.afterCinematicGain==0f&&sceneMusicAudio&&playingSceneMusic==music)
            {
                sceneMusicAudio.volume=0f;sceneMusicAudio.Stop();playingSceneMusic=null;
            }
            Debug.Log("BINARI_SCENE_CINEMATIC_END "+activeSceneCinematic.title);
            activeSceneCinematic=null;
            cinematicSkipAt=-1d;
            fade=1f;
            if(productionPackage)
            {
                switching=false;
                CompleteFormalAction(now);
                if(!switching&&formalAction?.type!="fade-in"&&formalAction?.type!="fade-out")
                {
                    if(skipped&&formalAction==null)cinematicSkipRevealAt=now;
                    else fade=0f;
                }
                return;
            }
            StartNextSceneAction(now);
            if(scheduledSceneWarp==null&&activeSceneCinematic==null)
            {
                if(skipped)cinematicSkipRevealAt=now;
                else {switching=false;fade=0;}
            }
        }

        void RenderSceneCinematic(double now)
        {
            Texture first=null,second=null;
            float firstPush=0,secondPush=0,mix=0,opacity=0,subtitleOpacity=0;
            string subtitle=null;
            if(activeSceneCinematic!=null)
            {
                var shots=activeSceneCinematic.shots;
                double shotTime=cinematicSkipAt>=0d?cinematicSkipAt:now;
                float t=Mathf.Max(0,(float)(shotTime-cinematicStarted));
                float total=shots.Sum(s=>s.seconds);
                subtitle=activeSceneCinematic.subtitle;
                if(!string.IsNullOrEmpty(subtitle))
                    subtitleOpacity=Ease((t-activeSceneCinematic.FadeIn)/activeSceneCinematic.subtitleInSeconds)*
                        Ease((total-t)/activeSceneCinematic.FadeOut);
                for(int i=0;i<shots.Length;i++)
                {
                    var shot=shots[i];
                    if(t>=shot.seconds){t-=shot.seconds;continue;}
                    first=AdventureImage(shot.path,shot.sha256);
                    if(!string.IsNullOrEmpty(shot.subtitle))
                    {
                        subtitle=shot.subtitle;
                        float lineStart=i==0?activeSceneCinematic.FadeIn:.20f;
                        float lineEnd=i==shots.Length-1?activeSceneCinematic.FadeOut:.34f;
                        subtitleOpacity=Ease((t-lineStart)/Mathf.Max(.10f,activeSceneCinematic.subtitleInSeconds))*
                            Ease((shot.seconds-t)/lineEnd);
                    }
                    float framingEnd=shot.seconds-(i==shots.Length-1?activeSceneCinematic.FadeOut:0);
                    float framingStart=shot.CoverToFit&&i==0?activeSceneCinematic.FadeIn:0;
                    firstPush=ShotPush(shot,first,t-framingStart,framingEnd-framingStart);
                    var crossFrom=activeSceneCinematic.authoredTiming?activeSceneCinematic.crossfadeSeconds:.34f;
                    var cross=crossFrom>0f?Mathf.Clamp01((t-shot.seconds+crossFrom)/crossFrom):0f;
                    if(i+1<shots.Length&&cross>0f)
                    {
                        var next=shots[i+1];second=AdventureImage(next.path,next.sha256);
                        secondPush=ShotPush(next,second,0,next.seconds);
                        mix=Mathf.SmoothStep(0,1,cross);
                    }
                    opacity=i==0&&activeSceneCinematic.FadeIn>0?Ease(t/activeSceneCinematic.FadeIn):1f;
                    if(i==shots.Length-1&&activeSceneCinematic.FadeOut>0)opacity*=Ease((shot.seconds-t)/activeSceneCinematic.FadeOut);
                    break;
                }
            }
            if(activeSceneCinematic?.subtitleCues is { } cues&&activeSceneCinematic.authoredTiming)
            {
                var elapsed=(float)(now-cinematicStarted);
                var cue=cues.FirstOrDefault(c=>elapsed>=c.startSeconds&&elapsed<c.endSeconds);
                subtitle=cue?.text;subtitleOpacity=0;
                if(cue!=null)
                {
                    var edge=Mathf.Min(.22f,(cue.endSeconds-cue.startSeconds)*.5f);
                    subtitleOpacity=Ease((elapsed-cue.startSeconds)/edge)*Ease((cue.endSeconds-elapsed)/edge);
                }
            }
            float skipGain=CinematicSkipGain(now);
            adventureHud.RenderCinematic(ScreenWidth,ScreenHeight,activeSceneCinematic!=null,first,second,firstPush,secondPush,mix,
                opacity*skipGain,subtitle,subtitleOpacity*skipGain,skipGain);
        }
        static float ShotPush(AdventurePlayContent.SceneShot shot,Texture image,float seconds,float framingEnd)
        {
            if(!shot.CoverToFit)return shot.push*Mathf.Clamp01(seconds/shot.seconds);
            float ratio=((float)image.width/image.height)/(AdventurePlayHud.W/AdventurePlayHud.H);
            float cover=Mathf.Max(ratio,1f/ratio)-1f;
            return Mathf.Lerp(cover,0f,Ease(seconds/Mathf.Max(.001f,framingEnd)));
        }
        static float Ease(float ratio)=>Mathf.SmoothStep(0,1,Mathf.Clamp01(ratio));
        static int ScreenWidth=>UnityEngine.Screen.width;
        static int ScreenHeight=>UnityEngine.Screen.height;

        // Separate from player-operated portals: hold the final prop image, then
        // fade out, swap the real map, and fade in on the published arrival point.
        void TickSceneWarp(double now)
        {
            if(pendingRitualProp!=null)
            {
                fade=WarpRitualDarkness(RitualFadePhase(now));
                if(now<ritualFadeEnds)return;
                // A click only reserved the change. Commit the prop and let the
                // scene observe the final state after its fade completely ends.
                var propId=pendingRitualProp;
                pendingRitualProp=null;
                FinishRitualInspection(propId,now);
                if(scheduledSceneWarp==null&&activeSceneCinematic==null){fade=0f;talismanWarp=false;}
            }
            if(activeSceneCinematic!=null)
            {
                TickSceneCinematic(now);
                if(activeSceneCinematic!=null)return;
            }
            if(cinematicSkipRevealAt>=0d)
            {
                fade=1f-Ease((float)((now-cinematicSkipRevealAt)/CinematicSkipRevealSeconds));
                if(fade>0f)return;
                cinematicSkipRevealAt=-1d;switching=false;
            }
            if(scheduledSceneWarp==null)return;
            if(now<scheduledAt)return;
            if(sceneLoadAt<0)
            {
                // Keep a preceding cinematic or talisman blackout intact.
                fade=Mathf.Lerp(warpInitialFade,1f,Mathf.Clamp01((float)((now-scheduledAt)/Mathf.Max(.001f,warpFadeOutSeconds))));
                if(fade<1f)return;
                ApplyMapWarp(scheduledSceneWarp,now);
                sceneLoadAt=now;
                return;
            }
            var arrivalFade=Mathf.Clamp01((float)(now-sceneLoadAt)/Mathf.Max(.001f,warpFadeInSeconds));
            fade=1f-(talismanWarp?Mathf.SmoothStep(0,1,arrivalFade):arrivalFade);
            if(fade>0f)return;
            var arrived=scheduledSceneWarp;
            scheduledSceneWarp=null;talismanWarp=false;switching=false;
            if(productionPackage)CompleteFormalAction(now);
            StartArrivalAside(now);
            Debug.Log($"BINARI_SCENE_WARP {arrived.id}: {arrived.from} -> {arrived.to}");
            StartNextSceneAction(now);
        }

        const float TalismanDepth=.62f;
        float RitualFadePhase(double now)=>pendingRitualProp==null?0f:
            Mathf.Clamp01((float)((now-ritualFadeBegan)/ritualFadeDuration));
        static float WarpRitualDarkness(float phase)=>Mathf.Lerp(TalismanDepth,1f,Mathf.SmoothStep(0,1,phase));

        void FinishRitualInspection(string propId,double now)
        {
            if(!ritualCompletion.TryTake(true,out var signal))return;
            ClosePropPopup();
            NotifyInspectionClosed(propId,signal,now);
        }

        bool ConfirmRitualWarp(double now)=>CommitRitualWarp(now,false);
        bool CommitRitualWarp(double now,bool automatic)
        {
            var prop=activeProp;
            var confirm=ConfirmAction();
            if(prop==null||!ritualPrepared||sceneWarpPending||confirm==null||
               !(automatic?Inspection.autoConfirmRitual||RitualWaitsForDismissal:Inspection.Allows(InspectionPuzzleStage.Focused,"confirm-ritual")))return false;
            ritualCompletion.Arm("confirm");
            var sceneRule=FindSceneEdge(prop.mapId,prop.layerId,confirm.to);
            if(sceneRule?.Fade==null&&(!productionPackage||sceneRule==null))
            {
                FinishRitualInspection(prop.layerId,now);
                return true;
            }
            // Honor authored transition fade. Older formal graphs only held
            // the destination warp fade, so use the established 2s ritual exit
            // before emitting rather than changing the scene at click time.
            pendingRitualProp=prop.layerId;
            ritualFadeBegan=now;
            ritualFadeDuration=sceneRule.Fade?.durationSeconds??2f;
            ritualFadeEnds=now+ritualFadeDuration;
            return true;
        }
        void RenderRitual(double now)
        {
            float drawn=-1f,burn=-1f,dark=0f,visibility=1f;
            float activation=-1f;
            string hint=null;
            var hold=HoldAction();
            if(talismanWarp)dark=fade;
            else if(ritualPrepared&&!RitualWaitsForDismissal&&(ConfirmAction()!=null||pendingRitualProp!=null))
            {
                drawn=1f;activation=Mathf.Max(0,(float)(now-sealCompletedAt));
                var fadePhase=RitualFadePhase(now);
                if(pendingRitualProp!=null)burn=fadePhase;
                dark=WarpRitualDarkness(fadePhase);
                visibility=1f-Mathf.SmoothStep(0,1,Mathf.InverseLerp(.24f,.86f,fadePhase));
                if(pendingRitualProp==null)hint=ConfirmAction()?.trigger.inputHint;
            }
            else if(ritualPrepared&&hold!=null)
            {
                var settings=RitualRubSettings(hold.trigger);
                if(settings.Display==RubDisplay.DrawnStrokes&&(Inspection.rubbing==null||Inspection.rubbing.gauge=="drawn-strokes"))drawn=ritualRubbing.Progress(settings);
                dark=TalismanDepth*Mathf.SmoothStep(0,1,drawn);
                hint=hold.trigger.inputHint;
            }
            adventureHud.RenderRitual(UnityEngine.Screen.width,UnityEngine.Screen.height,drawn,activation,burn,dark,(float)now,preparedPuzzleImage,visibility,hint,
                activeSoulErasure!=null?0f:preparedImageScale,ritualPrepared&&!talismanWarp&&!RitualWaitsForDismissal);
        }

        bool PropInScope(AdventurePlayContent.Prop prop)=>!prop.HasSceneScope||
            sceneProgress.TryGetValue(prop.mapId,out var progress)&&progress.enabledScopedProps.Contains(prop.layerId);

        void ApplyPropScopeBoundaries(string map,string state)
        {
            if(!scopedPropsByMap.TryGetValue(map,out var scoped))return;
            var enabled=sceneProgress[map].enabledScopedProps;
            foreach(var prop in scoped)
            {
                bool changed=prop.EnablesOn(state)?enabled.Add(prop.layerId):
                    prop.DisablesOn(state)&&enabled.Remove(prop.layerId);
                if(!changed||map!=mapId||!worldProps.TryGetValue(prop.layerId,out var world))continue;
                if(activeProp==prop&&!PropInScope(prop))ClosePropPopup();
                SetWorldPropState(world,PropVisual(prop));
            }
        }

        Texture2D BasePropInspectionImage(AdventurePlayContent.Prop prop)
        {
            var visual=prop.stateMachine.InitialVisual;
            if(visual.inspection is {HasImage:true} detail)return AdventureImage(detail.path,detail.sha256);
            return AdventureImage(visual.path,visual.sha256);
        }

        void SetWorldPropState(WorldProp world,AdventurePlayContent.PropVisualState state)
        {
            if(!PropInScope(world.prop)&&!(assemblyPackage&&state.retainVisualAfterDeactivation&&state.interactionDisabled))state=OutOfSceneScope;
            world.interactable=!state.interactionDisabled;
            world.inspectionImage=state.inspection is {HasImage:true} inspection?AdventureImage(inspection.path,inspection.sha256):
                state.image=="inspection-only"?AdventureImage(state.path,state.sha256):null;
            world.mainImage=state.image switch {
                "asset"=>AdventureImage(state.path,state.sha256),
                "puzzle-marker"=>world.puzzle.Marker,
                "puzzle-interior"=>world.puzzle.Interior,
                _=>null
            };
            var placement=state.PlacementImage;
            world.image=placement!=null?AdventureImage(placement.path,placement.sha256):world.mainImage;
            world.material.mainTexture=world.image;
            world.material.color=world.image?Color.white:Color.clear;
            var reveal=state.RevealedImage;
            world.discoveryImage=reveal?.image switch {
                "asset"=>AdventureImage(reveal.path,reveal.sha256),
                "puzzle-discovery"=>world.puzzle.DiscoveryOverlay,
                _=>null
            };
            if(world.discoveryMaterial)
            {
                world.discoveryMaterial.mainTexture=world.discoveryImage;
                world.discoveryMaterial.color=world.discoveryImage?Color.white:Color.clear;
            }
            if(world.collider)
            {
                world.collider.enabled=false;
                Release(world.collider.gameObject);
                world.collider=null;
            }
            if(assemblyPackage&&(state.collisionOverride=="pass"||state.collisionOverride!="solid"&&world.prop.collisionDisabled))return;
            bool paintedFootprint=assemblyPackage&&state.collision=="none"&&world.image;
            if(state.collision=="none"&&!paintedFootprint)return;
            var card=world.layer;
            var bounds=paintedFootprint?DefaultPropFootprint(card,world.image):
                state.collision=="puzzle-footprint"?world.puzzle.ExcavatedBounds:
                new Rect(state.bounds.x,state.bounds.y,state.bounds.width,state.bounds.height);
            if(bounds.width<=0f||bounds.height<=0f)return;
            world.collider=AddSpatialObstacle(world.contacts,new SpatialObstacle{
                shape=state.collision=="box"?"box":"ellipse",
                x=card.left+bounds.x*card.width,y=card.top+bounds.y*card.height,
                width=bounds.width*card.width,height=bounds.height*card.height
            },"World prop · "+world.prop.layerId,assemblyPackage?world.prop.heightMm/1000f:0f);
            if(buildingMap||!world.collider||!player.enabled)return;
            // If the player was standing on the loose patch, place them just outside the new obstacle.
            var pos=player.transform.position;
            var proximity=world.collider.bounds;
            proximity.Expand(2f*player.radius);
            if(!proximity.Contains(pos))return;
            player.enabled=false;
            Physics.SyncTransforms();
            try {
                var foot=new Vector3(pos.x,0f,pos.z);
                if(!Clear(foot))
                {
                    var p=ViewPixels(foot);
                    var grid=BuildWalkGrid(new Poi{x=Mathf.RoundToInt(p.x*1000f/W),y=Mathf.RoundToInt(p.y*1000f/H)});
                    player.transform.position=grid.spawn+Vector3.up*.035f;
                }
            } finally {player.enabled=true;}
        }

        static Rect DefaultPropFootprint(Layer layer,Texture2D texture)
        {
            var foot=UprightPropContact(layer,texture);
            // A short footprint around the visible ground contact, not the whole upright image.
            return new Rect(Mathf.Clamp01((foot.x-layer.left)/layer.width)-.22f,
                            Mathf.Clamp01((foot.y-layer.top)/layer.height)-.055f,.44f,.11f);
        }

        static Vector2 UprightPropContact(Layer layer,Texture2D texture)
        {
            var pixels=texture.GetPixels32();
            int w=texture.width,h=texture.height;
            // Find the lowest substantial opaque row; skip isolated edge pixels and transparent margins.
            for(int y=0;y<h;y++)
            {
                int n=0,sum=0;
                for(int x=0;x<w;x++)if(pixels[y*w+x].a>=96){n++;sum+=x;}
                if(n>=Mathf.Max(3,w/120))
                    return new Vector2(layer.left+layer.width*(sum/(float)n+.5f)/w,
                        layer.top+layer.height*(1f-(y+.5f)/h));
            }
            return new Vector2(layer.left+layer.width*.5f,layer.top+layer.height);
        }

        void RegisterPropTarget(AdventurePlayContent.Prop prop,Layer card,Texture2D texture,List<(float x,float row)> profile,Vector2? contactPoint=null)
        {
            var x=contactPoint?.x??card.left+card.width*.5f;
            var row=contactPoint?.y??card.top+card.height*(prop.HasPlacement?.50f:.86f);
            if(profile?.Count>1)
            {
                var contact=profile.OrderBy(p=>Mathf.Abs(p.x-x)).First();
                x=contact.x;row=contact.row;
            }
            x=Mathf.Clamp(x,W*spatial.boundary.left+6,W*spatial.boundary.right-6);
            row=Mathf.Clamp(row,WalkFarRow+6,spatial.boundary.near-6);
            adventureProps.Add(new PropTarget{prop=prop,texture=texture,approach=Ground(x,row)});
        }

        void ConfigureSceneIntro(string map)
        {
            if(playedIntros.Contains(map)||!sceneMachines.TryGetValue(map,out var machine)||machine.intro is not { } spec||
                GetSceneState(map)!=machine.initialState||string.IsNullOrEmpty(spec.propId))return;
            introTarget=adventureProps.Single(p=>p.prop.layerId==spec.propId);
            var towardStart=spec.walkHeading=="ne"?(Vector3.back+Vector3.left).normalized:Vector3.back;
            introPoint=introTarget.approach+towardStart*spec.pointDistance;
            introSelfPortal=adventure.FindSelfPortal(map,spec.selfPortalId);
            if(introSelfPortal is { } portal)
            {
                var arrival=portal.arrivalPoint??portal.point;
                introStart=Ground(W*arrival.x/1000f,H*arrival.y/1000f);
                introMarkerReach=portal.range*W/2560f;
                if(!IntroRouteClear(introStart)&&!(assemblyPackage&&TrimIntroToPropReach(introStart)))
                    throw new InvalidDataException("Authored self portal cannot safely reach "+spec.propId+": "+portal.id);
                sceneIntro=spec;
            }
            float distance=BaseWalkSpeed*MovementRate*spec.speedScale*spec.segmentSeconds*2f;
            // Keep a specified heading aligned with the marker and the actual jar.
            var approaches=!string.IsNullOrEmpty(spec.walkHeading)?new[]{towardStart}:new[]{Vector3.right,Vector3.left,Vector3.forward};
            foreach(var axis in approaches)
            {
                if(sceneIntro!=null)break;
                var start=introPoint+axis*distance;
                if(!IntroRouteClear(start))continue;
                introStart=start;sceneIntro=spec;break;
            }
            if(sceneIntro==null){Debug.LogWarning("BINARI_INTRO_NO_CLEAR_APPROACH "+map);return;}
            var marker=Child(introSelfPortal==null?"Scene intro · floor marker":"Self portal · "+introSelfPortal.id,currentMap);
            introMarker=marker.gameObject;
            var trigger=introSelfPortal?.point;
            marker.position=(trigger==null?introStart:Ground(W*trigger.x/1000f,H*trigger.y/1000f))+Vector3.up*.065f;
            var ring=marker.gameObject.AddComponent<LineRenderer>();
            ring.useWorldSpace=false;ring.loop=true;ring.positionCount=32;ring.widthMultiplier=.035f;
            ring.sharedMaterial=MaterialFor(null,new Color(1f,.81f,.47f,.95f));ring.sortingOrder=-17400;
            for(int i=0;i<ring.positionCount;i++){
                var t=i*(2f*Mathf.PI/ring.positionCount);
                ring.SetPosition(i,new Vector3(.30f*Mathf.Cos(t),0f,.24f*Mathf.Sin(t)));
            }
            var diamond=Child("Center",marker).gameObject.AddComponent<LineRenderer>();
            diamond.useWorldSpace=false;diamond.loop=true;diamond.positionCount=4;diamond.widthMultiplier=.025f;
            diamond.sharedMaterial=ring.sharedMaterial;diamond.sortingOrder=ring.sortingOrder;
            diamond.SetPositions(new[]{Vector3.forward*.105f,Vector3.right*.105f,Vector3.back*.105f,Vector3.left*.105f});
            if(!spec.useSceneActions)AdventureImage(spec.portraitPath,spec.portraitSha256);
            introPhase=IntroPhase.Await;
        }

        bool TrimIntroToPropReach(Vector3 start)
        {
            // A solid placement can close off the last part of the old automatic walk.
            // Keep the authored starting coordinate and path; only trim the blocked end.
            var goal=introPoint;
            bool wasEnabled=player.enabled;
            player.enabled=false;
            try
            {
                if(!Clear(start))return false;
                var previous=start;
                for(int i=1;i<=64;i++)
                {
                    var point=Vector3.Lerp(start,goal,i/64f);
                    if(!Clear(point))
                    {
                        var distance=(previous-introTarget.approach).sqrMagnitude;
                        if(distance<MinPropStandOff*MinPropStandOff||distance>PropReach*PropReach)return false;
                        introPoint=previous;
                        return true;
                    }
                    previous=point;
                }
                return false;
            }
            finally{player.enabled=wasEnabled;}
        }

        bool IntroRouteClear(Vector3 start)
        {
            bool wasEnabled=player.enabled;
            player.enabled=false;
            try{return Enumerable.Range(0,13).All(i=>Clear(Vector3.Lerp(start,introPoint,i/12f)));}
            finally{player.enabled=wasEnabled;}
        }

        void ExecuteIntroSelfWarp(AdventurePlayContent.SelfPortal portal)
        {
            // An in-place warp: no LoadMap, map arrival event, asset cleanup or music restart.
            player.enabled=false;
            try{player.transform.position=introStart+Vector3.up*.035f;}
            finally{player.enabled=true;}
            Physics.SyncTransforms();
            direction=portal.arrivalDirection;animTime=0f;
            introMidpoint=Vector3.Lerp(introStart,introPoint,.5f);
            ApplyDepthSprite();UpdatePropDrawOrder();
            UpdateActor("idle",direction,0);
            Debug.Log($"BINARI_SELF_WARP {portal.id}: ({portal.point.x},{portal.point.y}) {direction}");
        }

        bool BeginSceneIntro(double now)
        {
            if(!IntroPointNearby||DialogueOpen||popup||switching||sceneWarpPending)return false;
            var feet=introSelfPortal==null?player.transform.position:introStart;
            feet.y=0f;
            if(!IntroRouteClear(feet))return false;
            introMidpoint=Vector3.Lerp(feet,introPoint,.5f);
            introMarker.SetActive(false);
            nearby=null;
            MovePlayer(0,0,0,false);
            if(introSelfPortal is { } portal)
                AdvanceIntroScene(e=>e.onSelfPortalUsed==portal.id,"self-portal-used="+portal.id,now);
            else if(sceneIntro.useSceneActions)AdvanceIntroScene(e=>e.onIntroCue=="intro-started","intro-started",now);
            else {introPhase=IntroPhase.FadeOut;introPhaseStarted=now;}
            return true;
        }

        void SceneIntroLine(IntroPhase phase,double now)
        {
            introPhase=phase;introPhaseStarted=now;introLineCursor=0;
            introReveal.Begin(IntroText,now);
            MovePlayer(0,0,0,false);
        }

        bool FinishIntroBlock(double now,bool advance)
        {
            if(!advance)return false;
            var playback=IntroPlayback;
            // Preserve the legacy fixture's input contract; compiled blocks use
            // one Space to reveal the line, then another to advance.
            if(playback==null)return true;
            introReveal.Tick(now);
            if(!introReveal.Complete){introReveal.Finish();return false;}
            if(introLineCursor+1==IntroDialogueGroup.lineIds.Length)return true;
            introLineCursor++;
            introReveal.Begin(IntroText,now);
            return false;
        }
        bool HoldIntroInput(bool advance)=>advance||SceneMovementLocked;

        void BeginIntroFadeIn(double now)
        {
            if(!string.IsNullOrEmpty(sceneIntro.walkHeading))
            {
                direction=sceneIntro.walkHeading;animTime=0f;
                UpdateActor("walk",direction,0);
            }
            introPhaseStarted=now;introPhase=IntroPhase.FadeIn;
        }

        void CompleteIntroAction(AdventurePlayContent.SceneAction action,double now)
        {
            if(action==null||!ReferenceEquals(action,activeIntroAction)||mapId!=introActionMap||
               GetSceneState(mapId)!=introActionState)return;
            var source=introActionState;
            activeIntroAction=null;introActionMap=introActionState=null;
            Debug.Log($"BINARI_SCENE_ACTION_COMPLETED {mapId}/{source}/{action.actionId}");
            if(action.IsIntroFade&&!sceneMachines[mapId].transitions.Any(e=>e.from==source&&e.onActionCompleted==action.actionId))
            {
                StartNextSceneAction(now); // Ordered onEnter actions in this same state.
                return;
            }
            AdvanceIntroScene(e=>e.onActionCompleted==action.actionId,"action-completed="+action.actionId,now);
        }

        void AdvanceIntroScene(Func<AdventurePlayContent.SceneEdge,bool> matches,string cause,double now)
        {
            var edge=sceneMachines[mapId].transitions.FirstOrDefault(e=>e.from==GetSceneState(mapId)&&matches(e));
            if(edge==null)throw new InvalidDataException("No intro scene transition for "+cause);
            var pending=new Queue<PropSignal>();
            ChangeScenePhase(mapId,edge.to,cause,pending);
            DrainPropSignals(pending,now);
        }

        bool LegacyIntroPortraitVisible=>(introPhase==IntroPhase.DarkLine||
            introPhase==IntroPhase.SecondLine||introPhase==IntroPhase.ThirdLine)&&IntroPlayback?.IsBillboard!=true;

        bool TickSceneIntro(double now,float dt,bool advance,bool interact)
        {
            if(activeIntroAction is {IsIntroFade:true} authoredFade)
            {
                float progress=Mathf.Clamp01((float)(now-introPhaseStarted)/authoredFade.durationSeconds);
                introDarkness=Mathf.Lerp(introFadeFrom,authoredFade.type=="fade-out"?1f:0f,Ease(progress));
                if(progress>=1f){CompleteIntroAction(authoredFade,now);return true;}
                return advance||interact||SceneMovementLocked;
            }
            switch(introPhase)
            {
                case IntroPhase.Off: return false;
                case IntroPhase.Await:
                    if(!interact||!IntroPointNearby)return false;
                    BeginSceneIntro(now);
                    return true;
                case IntroPhase.FadeOut:
                    introDarkness=Ease((float)(now-introPhaseStarted)/sceneIntro.fadeOutSeconds);
                    if(introDarkness>=1f)SceneIntroLine(IntroPhase.DarkLine,now);
                    return true;
                case IntroPhase.DarkLine:
                    if(FinishIntroBlock(now,advance))
                    {
                        if(sceneIntro.useSceneActions)CompleteIntroAction(IntroPlayback,now);
                        else BeginIntroFadeIn(now);
                        return true;
                    }
                    return HoldIntroInput(advance);
                case IntroPhase.FadeIn:
                    introDarkness=1f-Ease((float)(now-introPhaseStarted)/sceneIntro.fadeInSeconds);
                    if(introDarkness<=0f)BeginIntroWalk(IntroPhase.WalkSecond);
                    return true;
                case IntroPhase.WalkSecond:
                case IntroPhase.WalkThird:
                    WalkSceneIntro(dt,now);
                    return true;
                case IntroPhase.SecondLine:
                    if(FinishIntroBlock(now,advance))
                    {
                        if(sceneIntro.useSceneActions)CompleteIntroAction(IntroPlayback,now);
                        else BeginIntroWalk(IntroPhase.WalkThird);
                        return true;
                    }
                    return HoldIntroInput(advance);
                case IntroPhase.ThirdLine:
                    if(FinishIntroBlock(now,advance))
                    {
                        if(sceneIntro.useSceneActions)CompleteIntroAction(IntroPlayback,now);
                        else introPhase=IntroPhase.AtJar;
                        return true;
                    }
                    return HoldIntroInput(advance);
                case IntroPhase.AtJar:
                    if(interact&&PropWithinReach(introTarget,out _))return QueuePropInspection(introTarget,now);
                    return false; // Manual movement is decided by the current state, not this interaction cue.
                default: return true;
            }
        }

        void WalkSceneIntro(float dt,double now)
        {
            var goal=introPhase==IntroPhase.WalkSecond?introMidpoint:introPoint;
            var remaining=goal-player.transform.position;
            remaining.y=0;
            dt=Mathf.Clamp(dt,0f,sceneIntro.segmentSeconds-introWalked);
            var heading=remaining.normalized;
            var toward=ViewPixels(player.transform.position+heading)-ViewPixels(player.transform.position);
            direction=(toward.y<-.2f*Mathf.Abs(toward.x)?"n":toward.y>.2f*Mathf.Abs(toward.x)?"s":"")+
                (toward.x<-.2f*Mathf.Abs(toward.y)?"w":toward.x>.2f*Mathf.Abs(toward.y)?"e":"");
            if(!string.IsNullOrEmpty(sceneIntro.walkHeading))direction=sceneIntro.walkHeading;
            if(direction.Length==0)direction="w";
            var step=Mathf.Min(remaining.magnitude,introWalkSpeed*dt);
            player.Move(heading*step+Vector3.down*3f*dt);
            animTime+=dt*MovementRate*sceneIntro.speedScale;
            introWalked+=dt;
            ApplyDepthSprite();UpdatePropDrawOrder();
            UpdateActor("walk",direction,Mathf.FloorToInt(animTime*PlaybackFps("walk",direction,13f)));
            if(introWalked>=sceneIntro.segmentSeconds-.00001f)
            {
                if(sceneIntro.useSceneActions)CompleteIntroAction(activeIntroAction,now);
                else SceneIntroLine(introPhase==IntroPhase.WalkSecond?IntroPhase.SecondLine:IntroPhase.ThirdLine,now);
            }
        }

        bool CanInteract=>!(productionPackage&&formalAction!=null)&&!(MemoryView?.BlocksWorld??false)&&!switching&&!sceneWarpPending&&!DialogueOpen&&!popup&&!IntroLock&&pendingPropInspection==null;

        bool FinishedTriggerAtMemoryHub(string propId)
        {
            if(completedMemories.Count==0||assemblyIdentity?.memoryEpisodes==null)return false;
            var owner=GetSceneState(mapId);
            // Both memories share the hub. A completed source stays visible
            // but cannot reopen while the player chooses the remaining one.
            return assemblyIdentity.memoryEpisodes.Any(m=>m.sourceMap==mapId&&m.sourceState==owner&&
                m.triggerProp==propId&&completedMemories.Contains(m.id)&&
                assemblyIdentity.memoryEpisodes.Count(r=>r.sourceMap==mapId&&r.sourceState==owner)>1);
        }

        bool PropAvailable(PropTarget target)
        {
            if(target==null||target.prop.mapId!=mapId||!PropInScope(target.prop)||FinishedTriggerAtMemoryHub(target.prop.layerId))return false;
            if(activeMemory?.props.Contains(target.prop.layerId)==true&&!MemoryView.AcceptsProp(target.prop.layerId))return false;
            if(worldProps.TryGetValue(target.prop.layerId,out var world))
                return world.interactable&&(world.image||world.discoveryImage||world.inspectionImage||world.baseInspectionImage);
            return target.texture;
        }

        bool PropWithinReach(PropTarget target,out float distance)
        {
            distance=float.PositiveInfinity;
            if(!PropAvailable(target))return false;
            return PropDistanceWithinReach(target,out distance);
        }

        bool PropDistanceWithinReach(PropTarget target,out float distance)
        {
            distance=GroundDistanceSquared(target.approach);
            if(distance<MinPropStandOff*MinPropStandOff)return false;
            var source=target.prop.approachPropId;
            if(!string.IsNullOrEmpty(source)&&worldProps.TryGetValue(source,out var linked)&&linked.collider)
                distance=Mathf.Min(distance,GroundDistanceSquared(linked.collider.ClosestPoint(player.transform.position)));
            return distance<=PropReach*PropReach;
        }

        static readonly string[] PropFaceDirections={"n","ne","e","se","s","sw","w","nw"};
        Vector3 PropFacingAxis(string heading,Vector2 feet)
        {
            var x=heading.Contains('e')?1f:heading.Contains('w')?-1f:0f;
            var z=heading.Contains('n')?1f:heading.Contains('s')?-1f:0f;
            return CameraAlignedMove(x,z,feet);
        }
        Vector3 TowardProp(PropTarget target)
        {
            var delta=target.approach-player.transform.position;
            delta.y=0f;
            return delta.normalized;
        }
        PropTarget NearbyProp()
        {
            PropTarget forward=null,other=null;
            float frontDistance=float.PositiveInfinity,otherDistance=float.PositiveInfinity;
            var facing=PropFacingAxis(direction,ActorFootPixels());
            foreach(var target in adventureProps)
            {
                if((introPhase==IntroPhase.Await&&target==introTarget)||!PropWithinReach(target,out var distance))continue;
                if(Vector3.Dot(facing,TowardProp(target))>=.66f)
                {
                    if(distance<frontDistance){frontDistance=distance;forward=target;}
                }
                else if(distance<otherDistance){otherDistance=distance;other=target;}
            }
            if(forward!=null)return forward;
            if(TalkNearby&&GroundDistanceSquared(talkMarker.position)<otherDistance)return null;
            return other;
        }

        bool QueuePropInspection(PropTarget target,double now)
        {
            if(pendingPropInspection!=null||!PropWithinReach(target,out _))return false;
            var feet=ActorFootPixels();
            var toward=TowardProp(target);
            var best=float.NegativeInfinity;
            foreach(var heading in PropFaceDirections)
            {
                var alignment=Vector3.Dot(toward,PropFacingAxis(heading,feet));
                if(alignment<=best)continue;
                direction=heading;best=alignment;
            }
            animTime=0f;
            UpdateActor("idle",direction,0);
            nearby=null;
            pendingPropInspection=target;
            propInspectionAt=now+PropTurnSeconds;
            return true;
        }

        bool TickPropInspection(double now)
        {
            if(pendingPropInspection==null)return false;
            if(now<propInspectionAt)return true;
            var target=pendingPropInspection;
            pendingPropInspection=null;
            if(PropWithinReach(target,out _))InspectProp(target);
            return true;
        }

        bool InteractNearby()
        {
            if(!CanInteract)return false;
            var target=NearbyProp();
            if(target==null)
            {
                if(!TalkNearby)return false;
                ContinueAdventureDialogue();return true;
            }
            return QueuePropInspection(target,Time.unscaledTimeAsDouble);
        }

        bool InspectProp(PropTarget target)
        {
            var prop=target.prop;
            if(!PropAvailable(target))return false;
            if(activeMemory?.props.Contains(prop.layerId)==true)return MemoryView.OpenProp(prop.layerId);
            var memory=(assemblyIdentity?.memoryEpisodes??Array.Empty<AssemblyMemoryEpisode>()).FirstOrDefault(m=>
                m.triggerProp==prop.layerId&&m.sourceMap==mapId&&m.sourceState==GetSceneState(mapId)&&!completedMemories.Contains(m.id));
            if(memory!=null){StartCoroutine(TransitionMemory(memory,true));return true;}
            if(ApplyPropInput(prop.layerId,"interact")||!PropInScope(prop))return true;
            var dig=prop.HasEffect?DigFor(prop):null;
            worldProps.TryGetValue(prop.layerId,out var world);
            if(world!=null&&!world.interactable)return true;
            activeProp=prop;
            preparedImageScale=0f;
            preparedPuzzleImage=null;
            ResetHold();
            popup=world?.inspectionImage?world.inspectionImage:dig!=null&&!dig.Revealed?dig.Image:
                world!=null?world.Inspection(PropVisual(prop)):
                string.IsNullOrEmpty(prop.path)?target.texture:AdventureImage(prop.path,prop.sha256);
            ApplyInspectionText(prop,world!=null?PropVisual(prop):null);
            Debug.Log("NGS_ADVENTURE_PROP "+prop.layerId);
            return true;
        }

        string PopupDescription
        {
            get
            {
                if(activeProp==null)return null;
                var description=activeProp.stateMachine!=null?PropVisual(activeProp).inspection?.description:null;
                return string.IsNullOrEmpty(description)?activeProp.description:description;
            }
        }

        void ApplyInspectionText(AdventurePlayContent.Prop prop,AdventurePlayContent.PropVisualState visual)
        {
            var title=visual?.inspection?.title;
            popupTitle=string.IsNullOrEmpty(title)?prop.label:title;
            popupInputStatus=(HoldAction()??SoulAction())?.trigger.openHint;
        }

        void ContinueAdventureDialogue()
        {
            if(++activeLine>=adventure.lines.Length){activeLine=-1;return;}
            var line=adventure.lines[activeLine];
            dialogueReveal.Begin(line.text,Time.unscaledTimeAsDouble);
            var portrait=line.IsBillboard?null:adventure.ResolvePortrait(line);
            if(portrait!=null)AdventureImage(portrait.path,portrait.sha256);
            Debug.Log($"NGS_ADVENTURE_LINE {line.id} actorId={adventure.Speaker(line).actorId} emotion={line.emotion} portrait={portrait?.id}");
        }

        void PressDialogueAdvance(double now)
        {
            dialogueReveal.Tick(now);
            if(!dialogueReveal.Complete){dialogueReveal.Finish();return;}
            ContinueAdventureDialogue();
        }

        readonly List<AdventurePlayHud.ActiveMarker> activeMarkers=new();
        void UpdateAdventureMarkers(PropTarget near)
        {
            activeMarkers.Clear();
            if(!switching&&!sceneWarpPending&&!popup&&!DialogueOpen&&pendingPropInspection==null)
            {
                if(!IntroLock)
                    foreach(var exit in exits)
                        if(PortalAvailable(exit.link.id))
                            activeMarkers.Add(new AdventurePlayHud.ActiveMarker(view.WorldToViewportPoint(exit.approach+Vector3.up*.25f),
                                "포털",true));
                foreach(var target in adventureProps)
                    if(!target.prop.HasPlacement&&CanMarkProp(target))
                        activeMarkers.Add(new AdventurePlayHud.ActiveMarker(view.WorldToViewportPoint(target.approach+Vector3.up*.92f),
                            target.prop.label,false));
            }
            UpdatePropHighlights(near);
            var state=GetSceneState(mapId);
            var shown=DisplayedMemoryState??state;
            var label=assemblyIdentity?.states?.FirstOrDefault(row=>row.id==shown)?.title??shown;
            adventureHud.RenderSceneStatus(ScreenWidth,ScreenHeight,label,activeMarkers);
        }

        bool CanMarkProp(PropTarget target)=>(IntroLock?introPhase==IntroPhase.AtJar&&target==introTarget:
            !(introPhase==IntroPhase.Await&&target==introTarget))&&PropAvailable(target);

        void UpdatePropHighlights(PropTarget near)
        {
            foreach(var world in worldProps.Values)
            {
                world.material.SetFloat(PropGlow,0f);
                if(world.discoveryMaterial)world.discoveryMaterial.SetFloat(PropGlow,0f);
            }
            if(switching||sceneWarpPending||popup||DialogueOpen||activeSceneCinematic!=null||pendingPropInspection!=null)return;
            foreach(var target in adventureProps)
            {
                if(!worldProps.TryGetValue(target.prop.layerId,out var world)||!CanMarkProp(target))continue;
                var selected=target==near||IntroLock&&target==introTarget&&PropWithinReach(target,out _);
                float strength=selected?1f:.25f;
                if(world.image)world.material.SetFloat(PropGlow,strength);
                if(!string.IsNullOrEmpty(target.prop.approachPropId)&&
                    worldProps.TryGetValue(target.prop.approachPropId,out var host)&&host.discoveryImage&&host.discoveryMaterial)
                    host.discoveryMaterial.SetFloat(PropGlow,Mathf.Max(strength,host.discoveryMaterial.GetFloat(PropGlow)));
                if(world.discoveryImage&&world.discoveryMaterial)
                    world.discoveryMaterial.SetFloat(PropGlow,Mathf.Max(strength,world.discoveryMaterial.GetFloat(PropGlow)));
            }
        }

        void LateUpdate()
        {
            if(adventureHud==null)return;
            TickDigPuzzles(Time.unscaledTimeAsDouble);
            RenderRitual(Time.unscaledTimeAsDouble);
            RenderSceneCinematic(Time.unscaledTimeAsDouble);
            var line=DialogueOpen?adventure.lines[activeLine]:null;
            if(line!=null)dialogueReveal.Tick(Time.unscaledTimeAsDouble);
            var lookup=line!=null&&!line.IsBillboard?adventure.ResolvePortrait(line):null;
            var portrait=lookup==null?null:AdventureImage(lookup.path,lookup.sha256);
            var talkPoint=talkMarker?view.WorldToViewportPoint(talkMarker.position+Vector3.up*1.14f):Vector3.zero;
            var anchor=view.WorldToViewportPoint(body.bounds.max.y*Vector3.up+
                new Vector3(player.transform.position.x,0,player.transform.position.z));
            if(line?.billboardAnchor=="talk"&&talkMarker)anchor=talkPoint;
            var near=CanInteract?NearbyProp():null;
            bool jarReady=introPhase==IntroPhase.AtJar&&PropWithinReach(introTarget,out _);
            bool introPrompt=!popup&&pendingPropInspection==null&&IntroPointNearby;
            bool legacyPropPrompt=near!=null&&!near.prop.HasPlacement;
            var interactionPoint=introPrompt?view.WorldToViewportPoint(introStart+Vector3.up*.25f):
                legacyPropPrompt?view.WorldToViewportPoint(near.approach+Vector3.up*.85f):talkPoint;
            var introLine=IntroLine;
            var authoredLine=IntroDialogueLine;
            var introSpeaker=authoredLine==null?null:adventure.dialogueBook.RoleFor(authoredLine);
            bool introBillboard=IntroPlayback?.IsBillboard==true;
            var localDialogue=MemoryView as AuthoredMechanicsSession;
            var localLine=localDialogue?.Line;
            var aside=DialogueOpen||IntroLock||popup||switching||FormalDialogue!=null||localLine!=null?-1:arrivalAsideIndex;
            if(localLine!=null)
            {
                var chosen=localDialogue.Portrait;
                portrait=chosen==null?null:AdventureImage(chosen.path,chosen.sha256);
            }
            if(introLine>=0)
            {
                introReveal.Tick(Time.unscaledTimeAsDouble);
                if(authoredLine==null)portrait=AdventureImage(sceneIntro.portraitPath,sceneIntro.portraitSha256);
                else
                {
                    var selected=introBillboard?null:adventure.dialogueBook.DefaultPortraitFor(authoredLine);
                    portrait=selected==null?null:AdventureImage(selected.path,selected.sha256);
                }
            }
            adventureHud.RenderSceneIntro(productionPackage?(FormalDialogue!=null?fade:0f):introDarkness,SceneMovementLocked,jarReady&&!popup&&SceneMovementLocked);
            adventureHud.Render(UnityEngine.Screen.width,UnityEngine.Screen.height,switching||fade>0f&&!talismanWarp&&!(productionPackage&&FormalDialogue!=null),introPrompt||!IntroLock&&(legacyPropPrompt||near==null&&TalkNearby),interactionPoint,
                introPrompt?"굿 시작":legacyPropPrompt?"살펴보기":"대화하기",portrait,
                localLine!=null?localDialogue.Speaker.label:introLine>=0?(introSpeaker?.label??sceneIntro.speaker):line==null?null:adventure.Speaker(line).label,
                localLine?.text??(aside>=0?activeArrivalAside.lines[aside]:introLine>=0?IntroText:line?.text),
                localLine!=null?localDialogue.VisibleLine:aside>=0?arrivalAsideReveal.Visible:introLine>=0?introReveal.Visible:dialogueReveal.Visible,
                localLine!=null?localDialogue.LineFinished:aside>=0?arrivalAsideReveal.Complete:introLine>=0?introReveal.Complete:dialogueReveal.Complete,
                localLine!=null?20000+localDialogue.LineSerial:aside>=0?1100+aside:introLine>=0?1000+introLine*100+introLineCursor:activeLine,
                (localLine!=null?localDialogue.IsBillboard:aside>=0||introBillboard||introLine<0&&line?.IsBillboard==true),new Vector2(anchor.x,anchor.y),popup,popupTitle,
                localLine!=null?localDialogue.Speaker.portraitSide=="right":introLine>=0?introSpeaker?.portraitSide=="right":line!=null&&adventure.SpeakerOnRight(line),
                Inspection.Allows(InspectionPuzzleStage.Detail,"focus-image")&&Inspection.Allows(InspectionPuzzleStage.Focused,"excavate")?ActiveDig:null,popupInputStatus,
                !ritualPrepared&&!sceneWarpPending&&Inspection.Allows(InspectionPuzzleStage.Detail,"focus-image")&&
                    (HoldAction()!=null&&Inspection.Allows(InspectionPuzzleStage.Focused,"draw-strokes")||
                     SoulAction()!=null&&Inspection.Allows(InspectionPuzzleStage.Focused,"erase-spirit")),
                activeSoulErasure!=null||ritualPrepared&&!RitualWaitsForDismissal||talismanWarp||switching,
                aside>=0?arrivalAsideOpacity:1f,aside>=0,PopupDescription,authoredLine?.emotion,MemoryView?.SharedInspection(Time.unscaledTimeAsDouble)??WorldInspectionButtons(),productionPackage&&FormalDialogue!=null,
                Inspection.HasRubbing&&ActiveDig==null&&HoldAction()==null&&ConfirmAction()==null&&SoulAction()==null?Inspection.rubbing??defaultFocusedRub:null,
                FocusedRubCompleted,ActiveDig!=null?Inspection.rubbing:null);
            var puzzle=activeSoulErasure;
            Texture intact=null,cracked=null;
            float crack=-1f;
            if(puzzle!=null)
            {
                var image=puzzle.config.activeImage;
                intact=AdventureImage(image.path,image.sha256);
                if(puzzle.breakAt>=0)
                {
                    var result=puzzle.config.completedImage;
                    cracked=AdventureImage(result.path,result.sha256);
                    crack=(float)(Time.unscaledTimeAsDouble-puzzle.breakAt)/puzzle.config.breakSeconds;
                }
            }
            adventureHud.RenderSoulErasure(puzzle?.config,puzzle?.erased,intact,cracked,crack);
            UpdateAdventureMarkers(near);
        }

        void OnGUI()
        {
            if(assemblyPackage&&(!startupReady||startupError!=null))
            {
                var w=UnityEngine.Screen.width;var h=UnityEngine.Screen.height;
                var old=GUI.color;
                GUI.color=new Color(.025f,.029f,.05f,1);
                GUI.DrawTexture(new Rect(0,0,w,h),Texture2D.whiteTexture);
                GUI.color=Color.white;
                var label=new GUIStyle(GUI.skin.label){alignment=TextAnchor.MiddleCenter,wordWrap=true,fontSize=Mathf.Clamp(h/35,17,40),font=adventureStrong};
                var count=startupTotal>0?$"  {Volatile.Read(ref startupRead)} / {startupTotal}":string.Empty;
                GUI.Label(new Rect(w*.10f,h*.37f,w*.8f,h*.16f),startupError==null?startupStage+count:"조립 플레이를 시작하지 못했어요",label);
                if(startupError!=null)
                {
                    label.fontSize=Mathf.Clamp(h/52,12,25);
                    GUI.Label(new Rect(w*.1f,h*.53f,w*.8f,h*.24f),startupError,label);
                }
                else
                {
                    float t=startupTotal>0?Volatile.Read(ref startupRead)/(float)startupTotal:0;
                    GUI.color=new Color(.24f,.22f,.27f);GUI.DrawTexture(new Rect(w*.3f,h*.56f,w*.4f,3),Texture2D.whiteTexture);
                    GUI.color=new Color(.80f,.70f,.51f);GUI.DrawTexture(new Rect(w*.3f,h*.56f,w*.4f*t,3),Texture2D.whiteTexture);
                }
                GUI.color=old;return;
            }
            if(fade>0f&&!talismanWarp&&pendingRitualProp==null&&activeSceneCinematic==null&&FormalDialogue==null){var old=GUI.color;GUI.color=new Color(1,1,1,fade);GUI.DrawTexture(new Rect(0,0,UnityEngine.Screen.width,UnityEngine.Screen.height),veil);GUI.color=old;}
            else if(!string.IsNullOrEmpty(formalWalkFailure))
            {
                var w=UnityEngine.Screen.width;var h=UnityEngine.Screen.height;
                GUI.Box(new Rect(w*.15f,h*.83f,w*.7f,64),formalWalkFailure);
            }
            else if(adventure==null&&nearby!=null&&!switching){
                var line=view.WorldToScreenPoint(nearby.approach+Vector3.up*.6f);
                GUI.Box(new Rect(line.x-14,UnityEngine.Screen.height-line.y-16,28,24),"F");
            }
        }

        Transform Child(string label,Transform parent)
        {
            var node=new GameObject(label).transform;node.SetParent(parent,false);return node;
        }
        Vector3 Screen(Vector3 p)=>view.WorldToViewportPoint(p);
        Vector3 Unproject(float x,float y,float depth)=>view.ViewportToWorldPoint(new Vector3(x/W,1-y/H,depth));
        Vector3 Ground(float x,float y)
        {
            var ray=view.ViewportPointToRay(new Vector3(x/W,1-y/H,0));
            if(!new Plane(Vector3.up,Vector3.zero).Raycast(ray,out float d))throw new InvalidOperationException("Floor past camera horizon.");
            return ray.GetPoint(d);
        }
        void FitCamera()
        {
            var actual=(float)UnityEngine.Screen.width/Mathf.Max(1,UnityEngine.Screen.height);
            var target=W/H;
            view.rect=actual>=target?new Rect((1-target/actual)*.5f,0,target/actual,1):
                new Rect(0,(1-actual/target)*.5f,1,actual/target);
        }
        static Texture2D LoadTexture(List<UnityEngine.Object> owner,string path,byte[] data=null)
        {
            var bytes=data??File.ReadAllBytes(path);
            var t=new Texture2D(2,2,TextureFormat.RGBA32,false);
            try
            {
                if(!t.LoadImage(bytes))throw new InvalidDataException("Unreadable study texture: "+Path.GetFileName(path));
                t.name=Path.GetFileName(path);t.filterMode=FilterMode.Point;t.wrapMode=TextureWrapMode.Clamp;
                owner.Add(t);
                return t;
            }
            catch{Release(t);throw;}
        }
        Material MaterialFor(Texture2D tex,Color tint,Shader shader=null)
        {
            var m=Keep(new Material(shader?shader:artShader)); if(tex)m.mainTexture=tex;
            m.color=tint;return m;
        }
        void UpdatePropDrawOrder()
        {
            body.sortingOrder=ActorOrder;
            var feet=ActorFootPixels();
            SortWorldActors(feet.y);
            foreach(var item in foregroundCards){
                var l=item.profile[0];var r=item.profile[item.profile.Count-1];
                var backRow=Mathf.Lerp(l.row,r.row,Mathf.InverseLerp(l.x,r.x,feet.x))-item.rearOffset;
                item.renderer.sortingOrder=(feet.y<backRow?ActorOrder+1:PropBehindActorOrder)+item.layerOrder;
            }
            // The midground can pass in front of the actor; placed props must still draw over it.
            int order=midgroundCard?Mathf.Max(PlacedPropBaseOrder,midgroundCard.sortingOrder+1):PlacedPropBaseOrder;
            foreach(var (main,discovery) in placedPropCards)
            {
                main.sortingOrder=order;
                if(discovery)discovery.sortingOrder=order+1;
            }
        }
        static int BackdropOrder(string id)=>id=="sky"?-20003:id=="distant-scenery"?-20002:-20001;
        static float BackdropDepth(string id)
        {
            switch(id)
            {
                case "sky": return 102f;
                case "distant-scenery": return 80f;
                case "whole-ground": return 64f;
                default: throw new InvalidDataException("Unmapped courtyard billboard: "+id);
            }
        }
        static void ValidateSpatial(SpatialPlan value,PlacementPlan source)
        {
            if(value==null||value.schema!="ngs.background-spatial-placement"||value.bundleId!=source.bundleId||
               value.revision!=source.revision||value.officialRequestId!=source.officialRequestId||
               value.canvas?.width!=W||value.canvas.height!=H||value.props==null||value.obstacles==null||
               value.camera==null||value.perspective==null||value.boundary==null)
                throw new InvalidDataException("Spatial map metadata pin invalid: "+source.bundleId);
            var c=value.camera;var p=value.perspective;var b=value.boundary;
            bool Between(float x,float lo,float hi)=>float.IsFinite(x)&&x>=lo&&x<=hi;
            if(!Between(c.pitch,1,30)||!Between(c.fov,20,60)||!Between(c.eyeHeight,1,12)||!Between(c.eyeZ,-60,-1)||
               !Between(p.strength,0,1)||!Between(p.depthUnits,0,72)||(p.depthUnits>0&&p.depthUnits<8)||
               !Between(b.left,0,.2f)||!Between(b.right,.8f,1)||!Between(b.near,H,H+72)||!Between(b.fallbackFar,685,1100))
                throw new InvalidDataException("Spatial projection settings invalid.");
            foreach(var prop in value.props){
                if(prop==null||!source.layers.Any(l=>l.id==prop.id)||!Between(prop.height,.1f,5)||
                   (prop.contact!="authoredBand"&&prop.contact!="opaqueBase"))throw new InvalidDataException("Spatial prop invalid.");
            }
            if(value.obstacles.Length>64||value.obstacles.Any(o=>o==null||(o.shape!="box"&&o.shape!="ellipse")||
                !Between(o.x,0,W)||!Between(o.y,0,H)||!Between(o.width,1,W)||!Between(o.height,1,H)||
                o.x+o.width>W||o.y+o.height>H||!Between(o.angle,-180,180)))throw new InvalidDataException("Spatial obstacle invalid.");
        }
        void ConfigureSpatialCamera()
        {
            var p=spatial.camera;
            float pitch=p.pitch,eyeHeight=p.eyeHeight,eyeZ=p.eyeZ;
            // Preserve camera distance at the near floor edge; shorten only the
            // excess far projection, so close-up scale is stable.
            float q(float row)=>(1f-2f*row/H)*Mathf.Tan(p.fov*Mathf.Deg2Rad*.5f);
            float denominator(float row,float angle){
                float a=angle*Mathf.Deg2Rad;
                return Mathf.Sin(a)-q(row)*Mathf.Cos(a);
            }
            float nearDistance=p.eyeHeight/denominator(spatial.boundary.near,p.pitch);
            float height(float angle)=>nearDistance*denominator(spatial.boundary.near,angle);
            float z(float row,float angle){
                float a=angle*Mathf.Deg2Rad,v=q(row);
                return height(angle)*(Mathf.Cos(a)+v*Mathf.Sin(a))/denominator(row,angle);
            }
            float raw=z(WalkFarRow,p.pitch)-z(spatial.boundary.near,p.pitch);
            float maxAuto=Mathf.Lerp(30f,44f,spatial.perspective.strength);
            float target=spatial.perspective.depthUnits>0?spatial.perspective.depthUnits:Mathf.Min(raw,maxAuto);
            if(Mathf.Abs(raw-target)>.01f){
                float lo=Mathf.Max(1f,Mathf.Atan(q(WalkFarRow))*Mathf.Rad2Deg+.2f),hi=42f;
                for(int i=0;i<30;i++){
                    float mid=(lo+hi)*.5f;
                    if(z(WalkFarRow,mid)-z(spatial.boundary.near,mid)>target)lo=mid;else hi=mid;
                }
                pitch=(lo+hi)*.5f;eyeHeight=height(pitch);
                eyeZ+=z(spatial.boundary.near,p.pitch)-z(spatial.boundary.near,pitch);
            }
            view.fieldOfView=p.fov;
            view.transform.SetPositionAndRotation(new Vector3(0,eyeHeight,eyeZ),Quaternion.Euler(pitch,0,0));
        }
        MeshCollider AddSpatialObstacle(Transform parent,SpatialObstacle o,string propName=null,float elevation=0f)
        {
            int samples=o.shape=="ellipse"?24:4;
            var outline=new List<Vector2>();
            var radians=o.angle*Mathf.Deg2Rad;float cs=Mathf.Cos(radians),sn=Mathf.Sin(radians);
            for(int i=0;i<samples;i++){
                float a=(o.shape=="box"?45f+i*90f:i*360f/samples)*Mathf.Deg2Rad;
                float dx=(o.shape=="box"?Mathf.Sign(Mathf.Cos(a)):Mathf.Cos(a))*o.width*.5f;
                float dy=(o.shape=="box"?Mathf.Sign(Mathf.Sin(a)):Mathf.Sin(a))*o.height*.5f;
                outline.Add(new Vector2(o.x+o.width*.5f+dx*cs-dy*sn,o.y+o.height*.5f+dx*sn+dy*cs));
            }
            // Clip before back-projecting: rotated shapes may cross the horizon.
            void Clip(Func<Vector2,float> distance){
                var next=new List<Vector2>();
                for(int i=0;i<outline.Count;i++){
                    var a=outline[i];var b=outline[(i+1)%outline.Count];
                    float da=distance(a),db=distance(b);
                    if(da>=0)next.Add(a);
                    if(da*db<0)next.Add(Vector2.Lerp(a,b,da/(da-db)));
                }
                outline=next;
            }
            Clip(p=>p.x-W*spatial.boundary.left);Clip(p=>W*spatial.boundary.right-p.x);
            Clip(p=>p.y-WalkFarRow);Clip(p=>spatial.boundary.near-p.y);
            int count=outline.Count;
            if(count<3)return null;
            var vs=new Vector3[count*2];var tr=new List<int>();
            for(int i=0;i<count;i++){
                var p=Ground(outline[i].x,outline[i].y);
                vs[i]=p+Vector3.up*(elevation-.04f);vs[i+count]=p+Vector3.up*(elevation+1.2f);
            }
            for(int i=1;i<count-1;i++)tr.AddRange(new[]{0,i+1,i,count,count+i,count+i+1});
            for(int i=0;i<count;i++){int j=(i+1)%count;tr.AddRange(new[]{i,j,i+count,i+count,j,j+count});}
            var mesh=new Mesh{name=o.shape+" independent ground obstacle",vertices=vs,triangles=tr.ToArray()};
            mapAssets.Add(mesh);
            var c=Child(propName??("Independent obstacle · "+o.shape),parent).gameObject.AddComponent<MeshCollider>();
            if(propName!=null)c.convex=true;
            c.sharedMesh=mesh;
            return c;
        }
        void AddCameraFramePerimeter(Transform parent)
        {
            // Project the four corners of the visible play area down to Y=0.
            // The gameplay view is frame-aligned; world-space depth is perspective-correct.
            float leftU=spatial.boundary.left,rightU=spatial.boundary.right;
            // Put the wall just beyond the 16:9 image so the CharacterController
            // margin leaves its feet inside the shot and clears the front rocks.
            var nearRow=spatial.boundary.near;
            var inner=new[]{
                Ground(W*leftU,nearRow),Ground(W*rightU,nearRow),
                Ground(W*rightU,WalkFarRow),Ground(W*leftU,WalkFarRow)};
            var mid=(inner[0]+inner[1]+inner[2]+inner[3])*.25f;
            var verts=new Vector3[16];
            var tris=new List<int>(96);
            const float height=2.5f,thickness=.65f;
            for(int i=0;i<4;i++){
                var outer=inner[i]+(inner[i]-mid).normalized*thickness;
                verts[i]=inner[i]-Vector3.up*.12f;
                verts[i+4]=inner[i]+Vector3.up*height;
                verts[i+8]=outer-Vector3.up*.12f;
                verts[i+12]=outer+Vector3.up*height;
            }
            void Quad(int a,int b,int c,int d)
            {tris.Add(a);tris.Add(b);tris.Add(c);tris.Add(c);tris.Add(b);tris.Add(d);}
            for(int i=0;i<4;i++){
                int j=(i+1)%4;
                Quad(i,j,i+4,j+4);                         // inward face
                Quad(j+8,i+8,j+12,i+12);                   // outside face
                Quad(i+4,j+4,i+12,j+12);                   // top
                Quad(j,i,j+8,i+8);                        // base
            }
            var mesh=Keep(new Mesh{name="Closed camera-frame perimeter",vertices=verts,triangles=tris.ToArray()});
            mesh.RecalculateBounds();
            var boundary=Child("Movement limits · camera-aligned 3D collider",parent).gameObject.AddComponent<MeshCollider>();
            boundary.sharedMesh=mesh;
            Debug.Log($"COURTYARD_FRAME_BOUNDS depth={inner[2].z-inner[1].z:F2}u, near width={inner[1].x-inner[0].x:F2}u, far width={inner[2].x-inner[3].x:F2}u",this);
        }
        static float ProfileRow(List<(float x,float row)> profile,float x,float fallback)
        {
            if(profile==null||profile.Count==0)return fallback;
            if(x<=profile[0].x)return profile[0].row;
            if(x>=profile[profile.Count-1].x)return profile[profile.Count-1].row;
            int lo=0,hi=profile.Count-1;
            while(hi-lo>1){int mid=(lo+hi)/2;if(profile[mid].x<=x)lo=mid;else hi=mid;}
            var a=profile[lo];var b=profile[hi];
            return Mathf.Lerp(a.row,b.row,Mathf.InverseLerp(a.x,b.x,x));
        }

        List<(float x,float row)> BuildSpatialProfile(Layer layer,SpatialProp prop,Texture2D tex)
        {
            var mask=prop.contact=="authoredBand"?layer.depth?.collisionRects:null;
            if(mask==null||mask.Length==0)mask=AutoContactBand(layer,prop.setsDepth);
            return SampleForegroundProfile(layer,prop.setsDepth?Array.Empty<Color32>():tex.GetPixels32(),mask);
        }

        static List<(float x,float row)> SampleForegroundProfile(Layer layer,Color32[] pixels,
            PlacementPixelRect[] mask)
        {
            var result=new List<(float x,float row)>();
            int w=layer.imageWidth,h=layer.imageHeight;
            if(mask==null||mask.Length==0||w<=0||h<=0)return result;
            float sx=layer.width/w,sy=layer.height/h;
            var support=new List<(float l,float r,float row)>();
            foreach(var m in mask){
                if(m==null||m.width<=0||m.height<=0)continue;
                float l=Mathf.Max(0f,layer.left+sx*m.x),r=Mathf.Min(W,layer.left+sx*(m.x+m.width));
                float y=Mathf.Min(H,layer.top+sy*(m.y+m.height));
                if(r>l&&y>0f)support.Add((l,r,y));
            }
            if(support.Count==0)return result;
            float left=support.Min(p=>p.l),right=support.Max(p=>p.r);
            int count=Mathf.Max(1,Mathf.CeilToInt((right-left)/32f));
            var rows=new float[count+1];var xs=new float[count+1];
            int maxY=Mathf.Min(h-1,Mathf.FloorToInt((H-layer.top)/sy));
            for(int i=0;i<=count;i++){
                float x=xs[i]=i==0?left:i==count?right:Mathf.Lerp(left,right,i/(float)count);
                float authored=float.NegativeInfinity;
                foreach(var b in support)if(x>=b.l&&x<=b.r)authored=Mathf.Max(authored,b.row);
                if(!float.IsFinite(authored)){rows[i]=float.NaN;continue;}
                float row=authored;
                int yMin=Mathf.Max(0,Mathf.CeilToInt((authored-layer.top)/sy));
                int cx=Mathf.Clamp(Mathf.RoundToInt((x-layer.left)/sx),0,w-1);
                int lo=Mathf.Max(0,cx-12),hi=Mathf.Min(w-1,cx+12);
                if(pixels.Length==w*h)for(int y=maxY;y>=yMin;y--){
                    int src=(h-1-y)*w,opaque=0;
                    for(int k=lo;k<=hi;k++)if(pixels[src+k].a>=128)opaque++;
                    if(opaque*3<(hi-lo+1)*2)continue;
                    row=Mathf.Max(authored,layer.top+y*sy);break;
                }
                rows[i]=row;
            }
            // A prop is defined by one sampled front contour. Empty image
            // columns inside it have no new edge; interpolate the same contour.
            for(int i=0;i<=count;i++){
                if(float.IsFinite(rows[i])){result.Add((xs[i],rows[i]));continue;}
                int a=i-1,b=i+1;
                while(a>=0&&!float.IsFinite(rows[a]))a--;
                while(b<=count&&!float.IsFinite(rows[b]))b++;
                float row=a<0?rows[b]:b>count?rows[a]:
                    Mathf.Lerp(rows[a],rows[b],(i-a)/(float)(b-a));
                result.Add((xs[i],row));
            }
            return result;
        }

        static float RearLineOffset(List<(float x,float row)> profile,Func<float,float> rowBehind)
        {
            var left=profile[0];var right=profile[profile.Count-1];
            float offset=0f;
            foreach(var p in profile){
                var baseRow=Mathf.Lerp(left.row,right.row,Mathf.InverseLerp(left.x,right.x,p.x));
                offset=Mathf.Max(offset,baseRow-rowBehind(p.row));
            }
            return offset;
        }
        float AddClosedForeground(MeshRenderer card,Layer layer,List<(float x,float row)> profile,float height)
        {
            var verts=new List<Vector3>(profile.Count*4);var faces=new List<int>(profile.Count*24);
            void Quad(int a,int b,int c,int d)=>faces.AddRange(new[]{a,b,c,c,b,d});
            const float rearClearance=.16f;
            var left=profile[0];var right=profile[profile.Count-1];
            // Close the concave front with one straight rear line. Shift the
            // entire rear line just far enough that it can't cross the face.
            float offset=RearLineOffset(profile,row=>
                ViewPixels(new Vector3(0,0,Ground(W*.5f,row).z+rearClearance)).y);
            var tr=card.transform;var axis=view.transform.up;
            foreach(var p in profile){
                var front=Ground(p.x,p.row);
                var back=Ground(p.x,Mathf.Lerp(left.row,right.row,Mathf.InverseLerp(left.x,right.x,p.x))-offset);
                int v=verts.Count;
                verts.Add(tr.InverseTransformPoint(front-axis*.04f));verts.Add(tr.InverseTransformPoint(front+axis*height));
                verts.Add(tr.InverseTransformPoint(back-axis*.04f));verts.Add(tr.InverseTransformPoint(back+axis*height));
                if(v>0){
                    Quad(v,v-4,v+1,v-3);Quad(v-2,v+2,v-1,v+3);
                    Quad(v-3,v-1,v+1,v+3);Quad(v,v+2,v-4,v-2);
                }else Quad(v,v+2,v+1,v+3);
            }
            int end=verts.Count-4;Quad(end+2,end,end+3,end+1);
            var mesh=Keep(new Mesh{name=layer.id+" shaped face straight rear",vertices=verts.ToArray(),triangles=faces.ToArray()});
            mesh.RecalculateBounds();
            card.gameObject.AddComponent<MeshCollider>().sharedMesh=mesh;
            Debug.Log("BILLBOARD_FOREGROUND "+layer.id+" closedRuns=1 straightRear=true",this);
            return offset;
        }

        PlacementPixelRect[] AutoContactBand(Layer layer,bool main)
        {
            // Reuse the published PNG mask but restrict it to the opaque lower
            // contact band. Do not bridge passages just because art shares a card.
            if(layer.fullCollision==null)return Array.Empty<PlacementPixelRect>();
            const int columns=96;
            var bottom=Enumerable.Repeat(float.NegativeInfinity,columns).ToArray();
            var sx=layer.width/layer.imageWidth;var sy=layer.height/layer.imageHeight;
            // A distant main prop still has a visible wall card even if it
            // sits beyond the walking perimeter (e.g. the cave interior).
            var minRow=main?Mathf.Max(685f,farRow-165f):farRow+2f;
            foreach(var r in layer.fullCollision){
                var row=Mathf.Min(H,layer.top+(r.y+r.height)*sy);
                if(row<=minRow)continue;
                var lo=Mathf.Clamp(Mathf.FloorToInt((layer.left+r.x*sx)/W*columns),0,columns-1);
                var hi=Mathf.Clamp(Mathf.CeilToInt((layer.left+(r.x+r.width)*sx)/W*columns),0,columns);
                for(var i=lo;i<hi;i++)bottom[i]=Mathf.Max(bottom[i],row);
            }
            var outRects=new List<PlacementPixelRect>();
            foreach(var r in layer.fullCollision){
                var lo=Mathf.Clamp(Mathf.FloorToInt((layer.left+r.x*sx)/W*columns),0,columns-1);
                var hi=Mathf.Clamp(Mathf.CeilToInt((layer.left+(r.x+r.width)*sx)/W*columns),0,columns);
                for(var i=lo;i<hi;i++){
                    if(!float.IsFinite(bottom[i]))continue;
                    var x0=Mathf.Max(r.x,Mathf.FloorToInt((i*W/columns-layer.left)/sx));
                    var x1=Mathf.Min(r.x+r.width,Mathf.CeilToInt(((i+1)*W/columns-layer.left)/sx));
                    var y0=Mathf.Max(r.y,Mathf.CeilToInt((Mathf.Max(minRow,bottom[i]-(main?36f:28f))-layer.top)/sy));
                    var y1=Mathf.Min(r.y+r.height,Mathf.FloorToInt((bottom[i]-layer.top)/sy));
                    if(x1>x0&&y1>y0)outRects.Add(new PlacementPixelRect{x=x0,y=y0,width=x1-x0,height=y1-y0});
                }
            }
            return outRects.ToArray();
        }

        MeshRenderer ArtPlane(Layer layer,float depth,Material mat,Transform target,List<(float x,float row)> fore)
        {
            // Reproject the authored rectangle at each card depth without changing the shot.
            // Keep the quad itself local XY, so each layer can be inspected and moved in 3D.
            var part=Child(layer.id+" · 2D billboard",target);
            part.SetPositionAndRotation(Unproject(layer.left+layer.width*.5f,layer.top+layer.height*.5f,depth),view.transform.rotation);
            var x=layer.left;var y=layer.top;var b=y+layer.height;
            bool isFore=fore!=null&&fore.Count>1;
            var xs=isFore?new SortedSet<float>(fore.Select(p=>p.x).Concat(new[]{x,x+layer.width})).ToArray():
                new[]{x,x+layer.width};
            var steps=xs.Length-1;
            var pts=new Vector3[(steps+1)*2];var uv=new Vector2[pts.Length];
            var faces=new int[steps*6];var projectionWeights=new Vector2[pts.Length];
            for(int step=0;step<=steps;step++){
                float px=xs[step],u=(px-x)/layer.width,d=depth;
                if(isFore){
                    var sx=Mathf.Clamp(px,0f,W);
                    var row=ProfileRow(fore,sx,b);
                    d=Screen(Ground(sx,row)).z;
                }
                int i=step*2;
                pts[i]=part.InverseTransformPoint(Unproject(px,y,d));
                pts[i+1]=part.InverseTransformPoint(Unproject(px,b,d));
                uv[i]=new Vector2(u,1);uv[i+1]=new Vector2(u,0);
                if(isFore)projectionWeights[i]=projectionWeights[i+1]=new Vector2(d,0);
                if(step==steps)continue;
                int k=step*6;
                faces[k]=i;faces[k+1]=i+2;faces[k+2]=i+1;
                faces[k+3]=i+2;faces[k+4]=i+3;faces[k+5]=i+1;
            }
            var mesh=Keep(new Mesh {name=layer.id+" billboard",vertices=pts,uv=uv,uv2=projectionWeights,triangles=faces});
            mesh.RecalculateNormals();mesh.RecalculateBounds();
            part.gameObject.AddComponent<MeshFilter>().sharedMesh=mesh;
            var renderer=part.gameObject.AddComponent<MeshRenderer>();
            renderer.sharedMaterial=mat;
            return renderer;
        }
        void ReadStatePlayerActors()
        {
            var states=sceneMachines.Values.SelectMany(x=>x.states).ToHashSet(StringComparer.Ordinal);
            var actors=new Dictionary<string,Actor>(StringComparer.Ordinal){{defaultPlayerActor.actorId,defaultPlayerActor}};
            foreach(var binding in assemblyIdentity.statePlayers??Array.Empty<AssemblyStatePlayer>())
            {
                if(binding==null||!states.Contains(binding.stateId)||
                   !System.Text.RegularExpressions.Regex.IsMatch(binding.actorId??"",@"\Arequest\.official\.[a-f0-9]{64}\z"))
                    throw new InvalidDataException("Invalid scene player Actor binding.");
                if(!actors.TryGetValue(binding.actorId,out var actor))
                {
                    actor=JsonUtility.FromJson<Actor>(ContentText("Actor/"+binding.actorId+".json"));
                    if(actor==null||actor.clips==null)throw new InvalidDataException("Scene player Actor clips are missing.");
                    foreach(var clip in actor.clips)
                    {
                        if(clip==null||string.IsNullOrEmpty(clip.motion)||!PublishedPointRoute.IsDirection(clip.direction)||
                           clip.frames==null||clip.frames.Length==0)
                            throw new InvalidDataException("Invalid scene player Actor clip.");
                        foreach(var frame in clip.frames)PackageAsset("Actor/"+frame.path);
                    }
                    foreach(string heading in new[]{"n","ne","e","se","s","sw","w","nw"})
                        if(!actor.clips.Any(x=>x.motion=="walk"&&x.direction==heading))
                            throw new InvalidDataException("Scene player Actor needs eight walking directions.");
                    actors.Add(binding.actorId,actor);
                }
                if(actor.actorId!=binding.actorId||actor.officialRequestId!=binding.officialRequestId||actor.revision!=binding.revision||
                   binding.revision<1||!statePlayerActors.TryAdd(binding.stateId,actor))
                    throw new InvalidDataException("Scene player Actor pin or state does not match.");
            }
        }

        void SetPlayerActor(Actor actor)
        {
            if(ReferenceEquals(currentPlayerActor,actor))return;
            currentPlayerActor=actor;
            idleAnimTime=0f;
            clips.Clear();
            foreach(var clip in actor.clips)clips[clip.motion+":"+clip.direction]=clip;
            if(assemblyPackage)
            {
                assemblyWalkScale=actor.walkSpeed>0?actor.walkSpeed/130f:1f;
                assemblyRunScale=actor.runSpeed>0?actor.runSpeed/230f:1f;
                assemblySpriteScale=actor.displayScalePercent>0?actor.displayScalePercent/100f:1f;
            }
        }

        void SelectStatePlayer()
        {
            if(!assemblyPackage||!body)return;
            var state=GetSceneState(mapId);
            var next=activeMemory!=null&&memoryActors.TryGetValue(activeMemory.id,out var memoryActor)?memoryActor:
                state!=null&&statePlayerActors.TryGetValue(state,out var actor)?actor:defaultPlayerActor;
            if(ReferenceEquals(currentPlayerActor,next))return;
            SetPlayerActor(next);
            animTime=0f;
            UpdateActor(clips.ContainsKey("idle:"+direction)?"idle":"walk",direction,0);
            ApplyDepthSprite();
            Debug.Log($"BINARI_STATE_PLAYER {state}: {next.actorId}");
        }

        float PlaybackFps(string motion,string heading,float fallback)
        {
            if(!assemblyPackage)return fallback;
            if(!clips.TryGetValue(motion+":"+heading,out var c))clips.TryGetValue("walk:"+heading,out c);
            return c!=null&&c.fps>0?c.fps:fallback;
        }

        void UpdateActor(string motion,string heading,int index)
        {
            if(!clips.TryGetValue(motion+":"+heading,out var clip)&&!clips.TryGetValue("walk:"+heading,out clip))return;
            if(clip.frames==null||clip.frames.Length==0)return;
            var sprite=ActorFrameSprite(clip.frames[index%clip.frames.Length].path);
            if(!sprite)return;
            body.sprite=sprite;
            UpdateActorGroundShadow(sprite);
        }

        Sprite ActorFrameSprite(string f)
        {
            if(!frames.TryGetValue(f,out var sprite)||!sprite||!sprite.texture)
            {
                var t=LoadTexture(assets,Path.Combine(actorFolder,f),PackageAsset("Actor/"+f));var pixels=t.GetPixels32();
                int minX=t.width,minY=t.height,maxX=-1,maxY=-1;
                for(int y=0;y<t.height;y++)for(int x=0;x<t.width;x++)if(pixels[y*t.width+x].a>=48)
                {minX=Math.Min(minX,x);minY=Math.Min(minY,y);maxX=Math.Max(maxX,x);maxY=Math.Max(maxY,y);}
                if(maxX<minX||maxY<minY)return null;
                var rect=new Rect(0,0,t.width,t.height);
                // Align by the actual feet and use one image-wide scale per clip asset.
                sprite=Sprite.Create(t,rect,new Vector2(.5f,minY/(float)t.height),t.height/2.28f,0,SpriteMeshType.FullRect);
                assets.Add(sprite);
                frames[f]=sprite;
            }
            return sprite;
        }
        void CreateActorGroundShadow()
        {
            var shader=Resources.Load<Shader>("VinusNGSAssembly/BinariAdventureGroundShadow");
            if(!shader||!shader.isSupported)
            {
                Debug.LogWarning("BINARI_ACTOR_GROUND_SHADOW_SHADER_UNAVAILABLE");
                return;
            }
            // Use the same projected silhouette and soft contact passes as Assembly Play.
            groundShadow=Child("Actor · Ground Shadow",body.transform).gameObject.AddComponent<SpriteRenderer>();
            groundShadow.sortingLayerID=body.sortingLayerID;
            groundShadow.sortingOrder=GroundShadowOrder;
            groundShadowMaterial=Keep(new Material(shader){name="Actor Ground Projection",hideFlags=HideFlags.DontSave});
            groundShadowMaterial.SetFloat("_ShadowMode",1f);
            // The prototype's sprite pivot is already at the first opaque foot pixel.
            groundShadow.sharedMaterial=groundShadowMaterial;

            footContact=Child("Actor · Foot Contact",body.transform).gameObject.AddComponent<SpriteRenderer>();
            footContact.sortingLayerID=body.sortingLayerID;
            footContact.sortingOrder=GroundShadowOrder+1;
            var white=Texture2D.whiteTexture;
            footContact.sprite=Keep(Sprite.Create(white,new Rect(0,0,white.width,white.height),
                new Vector2(.5f,.5f),white.width,0,SpriteMeshType.FullRect));
            var contact=Keep(new Material(shader){name="Actor Foot Contact",hideFlags=HideFlags.DontSave});
            contact.SetFloat("_ShadowMode",2f);
            contact.SetVector("_ShadowProjection",new Vector4(0f,0f,1f,GroundShadowOpacity*1.2f));
            footContact.sharedMaterial=contact;
        }
        void UpdateActorGroundShadow(Sprite sprite)
        {
            if(!groundShadow||groundShadow.sprite==sprite)return;
            groundShadow.sprite=sprite;
            groundShadow.flipX=body.flipX;
            groundShadow.flipY=body.flipY;
            float h=sprite.rect.height/sprite.pixelsPerUnit;
            groundShadowMaterial.SetVector("_ShadowProjection",new Vector4(GroundShadowSlope.x,GroundShadowSlope.y,h,GroundShadowOpacity));
            var contactSize=footContact.sprite.bounds.size;
            footContact.transform.localScale=new Vector3(h*.50f/contactSize.x,h*.16f/contactSize.y,1f);

            // Keep the projected vertices inside the renderer's culling bounds.
            var box=sprite.bounds;
            var lo=box.min;var hi=box.max;
            for(int corner=0;corner<2;corner++)
            {
                float y=corner==0?lo.y:hi.y;
                box.Encapsulate(new Vector3(lo.x*.88f+GroundShadowSlope.x*y,GroundShadowSlope.y*y,0f));
                box.Encapsulate(new Vector3(hi.x*.88f+GroundShadowSlope.x*y,GroundShadowSlope.y*y,0f));
            }
            groundShadow.localBounds=box;
        }
        Vector2 ActorFootPixels()
        {
            var foot=player.transform.position;
            foot.y=0f;
            return ViewPixels(foot);
        }
        static float DepthBlend(float row,float start,float full)
        {
            if(full>=start)return 0f;
            var t=Mathf.Clamp01((start-row)/(start-full));
            return t*t*(3f-2f*t);
        }
        void ApplyDepthSprite()
        {
            float blend=DepthBlend(ActorFootPixels().y/H,deepCompensationStart,deepCompensationFull);
            // The sprite's feet are its pivot. Scale its art, not the controller.
            body.transform.localScale=Vector3.one*(assemblySpriteScale*(1f+deepSpriteBoost*blend*spatial.perspective.strength));
        }
        Vector3 CameraAlignedMove(float x,float z,Vector2 px)
        {
            // Back-project the horizontal and vertical lines through the feet.
            // A world-Z line only appears vertical at the center of a perspective frame.
            const float sample=4f;
            var east=x==0f?Vector3.zero:
                (Ground(px.x+sample,px.y)-Ground(px.x-sample,px.y)).normalized;
            var north=z==0f?Vector3.zero:
                (Ground(px.x,px.y-sample)-Ground(px.x,px.y+sample)).normalized;
            return (east*x+north*z).normalized;
        }
        bool MemoryPropVisible(string id)=>activeMemory?.props.Contains(id)==true||
            !(assemblyIdentity?.memoryEpisodes?.Any(m=>m.props.Contains(id))??false);

        void PrepareMemoryEpisodes()
        {
            var seenProps=new HashSet<string>(StringComparer.Ordinal);
            var episodes=(assemblyIdentity.memoryEpisodes??Array.Empty<AssemblyMemoryEpisode>()).ToDictionary(m=>m.id,StringComparer.Ordinal);
            foreach(var scene in sceneMachines.Values)
            foreach(var edge in scene.transitions.Where(e=>e.HasMemoryCondition))
            {
                if(edge.requiredMemories.Any(id=>!episodes.TryGetValue(id,out var m)||m.sourceMap!=scene.mapId)||
                   edge.requiredMemories.Select(id=>episodes[id].sourceState).Distinct().Count()!=1||
                   !edge.whenMemoriesComplete&&episodes[edge.requiredMemories[0]].sourceState!=edge.to)
                    throw new InvalidDataException("Invalid shared memory return links: "+edge.from);
            }
            foreach(var memory in episodes.Values)
            {
                bool Valid(EpisodeArrival a)=>a!=null&&preparedMaps.ContainsKey(a.mapId)&&a.x>=0&&a.x<=1000&&a.y>=0&&a.y<=1000&&
                    a.outMs>=0&&a.outMs<=30000&&a.inMs>=0&&a.inMs<=30000&&PublishedPointRoute.IsDirection(a.facing);
                if(!Valid(memory.enter)||!Valid(memory.leave)||memory.leave.mapId!=memory.sourceMap||
                   !machineProps.TryGetValue(memory.triggerProp,out var trigger)||trigger.mapId!=memory.sourceMap||
                   !sceneMachines.TryGetValue(memory.sourceMap,out var owner)||!owner.states.Contains(memory.sourceState)||
                   (memory.gatedPortals??Array.Empty<string>()).Any(id=>!snapshot.From(memory.sourceMap).Any(p=>p.id==id&&p.to==memory.enter.mapId))||
                   memory.props==null||memory.props.Length==0||!memory.props.All(id=>seenProps.Add(id)&&
                     machineProps.TryGetValue(id,out var p)&&p.mapId==memory.enter.mapId))
                    throw new InvalidDataException("Invalid memory episode links: "+memory.id);
                if(!string.IsNullOrEmpty(memory.actorId)&&memory.actorId!=defaultPlayerActor.actorId)
                {
                    var actor=JsonUtility.FromJson<Actor>(ContentText("Actor/"+memory.actorId+".json"));
                    if(actor==null||actor.actorId!=memory.actorId||actor.clips==null)
                        throw new InvalidDataException("Missing episode player actor: "+memory.id);
                    memoryActors.Add(memory.id,actor);
                }
                var panel=Child("Scene memory · "+memory.id,transform).gameObject;
                var module=PuzzleSceneSessions.Create(memory.sessionKind,new PuzzleSceneSessionInput
                {
                    Panel=panel, Camera=view, Regular=adventureRegular, Strong=adventureStrong,
                    Id=memory.id, Recipe=ContentText(memory.recipe), Dialogue=ContentText(memory.dialogue),
                    PropIds=memory.props, Texture=path=>AdventureImage(path,Path.GetFileNameWithoutExtension(path)),
                    InputAllowed=()=>!switching&&!sceneWarpPending,
                    Anchor=id=>adventureProps.FirstOrDefault(p=>p.prop.layerId==id)?.approach,
                    PropState=(id,state)=>{
                        if(!machineProps.TryGetValue(id,out var authored)||authored.mapId!=mapId||authored.stateMachine.State(state)==null)
                            throw new InvalidDataException("Invalid mechanics prop state: "+id+" / "+state);
                        var queue=new Queue<PropSignal>();ApplyPropState(authored,state,queue);
                        DrainPropSignals(queue,Time.unscaledTimeAsDouble);
                    }
                });
                module.SetHostedVisible(false);memoryViews.Add(memory.id,module);
            }
        }

        bool CompleteActiveMemory()
        {
            if(activeMemory==null||switching)return false;
            StartCoroutine(TransitionMemory(activeMemory,false));return true;
        }

        IEnumerator TransitionMemory(AssemblyMemoryEpisode memory,bool entering)
        {
            switching=true;
            var destination=entering?memory.enter:memory.leave;
            yield return Fade(1f,destination.outMs/1000f);
            if(entering){activeMemory=memory;lastMemoryState=null;}
            else
            {
                MemoryView.SetHostedVisible(false);
                activeMemory=null;completedMemories.Add(memory.id);
            }
            LoadMap(destination.mapId,new Poi{x=destination.x,y=destination.y});
            direction=destination.facing;
            animTime=0;UpdateActor("walk",direction,0);
            if(entering)MemoryView.SetHostedVisible(true);
            else ApplyPropInput(memory.triggerProp,"inspection-closed");
            yield return null;
            yield return Fade(0f,destination.inMs/1000f);
            switching=false;
            StartNextSceneAction(Time.unscaledTimeAsDouble);
            Debug.Log($"BINARI_MEMORY_EPISODE {memory.id} {(entering?"entered":"returned")}");
        }

        void Update()
        {
            if(assemblyPackage&&(!startupReady||startupError!=null)){TickAssemblyStartup();return;}
            TickWorldActors(Time.unscaledTimeAsDouble);
            TickSceneMusic(Time.unscaledTimeAsDouble,AudioSettings.dspTime);
            TickArrivalAside(Time.unscaledTimeAsDouble);
            if(sceneWarpPending)
            {
                var now=Time.unscaledTimeAsDouble;
                if(activeSceneCinematic!=null&&Input.GetKeyDown(KeyCode.Escape))RequestCinematicSkip(now);
                TickSceneWarp(now);return;
            }
            if(!player||!body||!player.enabled||switching||sceneWarpPending)return;
            FitCamera();
            if(productionPackage&&TickFormalScene(Time.unscaledTimeAsDouble))
            {
                if(FormalDialogue!=null)UpdateStationaryActor(Time.deltaTime);
                return;
            }
            if(MemoryView is { } active)
            {
                if(lastMemoryState!=active.EpisodeState)
                {
                    lastMemoryState=active.EpisodeState;
                    Debug.Log($"BINARI_MEMORY_STATE {activeMemory.id} {lastMemoryState}");
                }
                if(active.TryTakeCompletion()&&CompleteActiveMemory())return;
                if(active.BlocksWorld){UpdateStationaryActor(Time.deltaTime);return;}
            }
            if(adventure!=null)
            {
                if(TickPropInspection(Time.unscaledTimeAsDouble))return;
                if(popup)
                {
                    UpdateStationaryActor(Time.deltaTime);
                    if(activeSoulErasure!=null)
                    {
                        if(Input.GetKeyDown(KeyCode.Escape))BackFromSoulErasure();
                        TickSoulErasure(Time.unscaledTimeAsDouble);
                        return;
                    }
                    if(ritualRubCloseAt>=0)
                    {
                        var now=Time.unscaledTimeAsDouble;
                        if(now>=ritualRubCloseAt)
                        {
                            ritualRubCloseAt=-1;
                            if(!CommitRitualWarp(now,true))DismissPropPopup();
                        }
                    }
                    else if(RitualWaitsForDismissal)
                    {
                        if(Input.GetKeyDown(KeyCode.Escape))CommitRitualWarp(Time.unscaledTimeAsDouble,true);
                    }
                    else if(ConfirmAction()!=null&&Inspection.Allows(InspectionPuzzleStage.Focused,"confirm-ritual"))
                    {
                        if(Input.GetMouseButtonDown(0)&&view.pixelRect.Contains(Input.mousePosition))
                            ConfirmRitualWarp(Time.unscaledTimeAsDouble);
                    }
                    else if(Input.GetKeyDown(KeyCode.Escape)){if(adventureHud?.CancelFocusedRub()!=true&&!BackFromRitual())
                        {
                            _=WorldInspectionButtons();
                            if(Inspection.buttons==null||worldEscape==null)DismissPropPopup();
                            else if(worldEscape.Available)worldEscape.invoke();
                        }}
                    else if(ritualPrepared)
                    {
                        float dt=Time.unscaledDeltaTime;
                        TickRitualCharge(Input.GetKey(InteractionKey),CurrentRitualMouseSpeed(dt),dt);
                    }
                    return;
                }
                if(!productionPackage&&TickSceneIntro(Time.unscaledTimeAsDouble,Mathf.Min(Time.unscaledDeltaTime,MaxInputDelta),
                    DialogueAdvanceInput.Pressed(LegacyIntroPortraitVisible,Input.GetKeyDown),Input.GetKeyDown(InteractionKey)))return;
                if(DialogueOpen)
                {
                    bool portrait=!adventure.lines[activeLine].IsBillboard;
                    if(DialogueAdvanceInput.Pressed(portrait,Input.GetKeyDown)){PressDialogueAdvance(Time.unscaledTimeAsDouble);return;}
                    if(Input.GetKeyDown(KeyCode.Escape)){activeLine=-1;return;}
                }
                if(Input.GetKeyDown(InteractionKey))
                {
                    CheckPortal(false);
                    if(nearby!=null&&sceneMachines.TryGetValue(mapId,out var scene)&&scene.transitions.Any(
                       e=>e.from==GetSceneState(mapId)&&e.onPortalUsed==nearby.link.id)&&TryUsePortal(nearby,Time.unscaledTimeAsDouble))
                        return;
                    if(InteractNearby())return;
                }
            }
            float x=(Input.GetKey(KeyCode.D)||Input.GetKey(KeyCode.RightArrow)?1:0)-(Input.GetKey(KeyCode.A)||Input.GetKey(KeyCode.LeftArrow)?1:0);
            float z=(Input.GetKey(KeyCode.W)||Input.GetKey(KeyCode.UpArrow)?1:0)-(Input.GetKey(KeyCode.S)||Input.GetKey(KeyCode.DownArrow)?1:0);
            bool run=Input.GetKey(KeyCode.LeftShift)||Input.GetKey(KeyCode.RightShift);
            ApplyManualMovement(x,z,Time.deltaTime,run);
            CheckPortal(!DialogueOpen&&!IntroLock);
        }

        void ApplyManualMovement(float x,float z,float dt,bool run)
        {
            if(!SceneMovementLocked)MovePlayer(x,z,dt,run);
            else UpdateStationaryActor(dt);
        }

        void UpdateStationaryActor(float dt)
        {
            animTime=0f;
            if(!clips.ContainsKey("idle:"+direction))
            {
                idleAnimTime=0f;
                UpdateActor("walk",direction,0);
                return;
            }
            UpdateActor("idle",direction,Mathf.FloorToInt(idleAnimTime*PlaybackFps("idle",direction,16f)));
            idleAnimTime+=dt;
        }

        void MovePlayer(float x,float z,float dt,bool run)
        {
            bool hasInput=x!=0f||z!=0f;
            bool moved=false;
            if(hasInput)
            {
                direction=(z>0?"n":z<0?"s":"")+(x>0?"e":x<0?"w":"");
                var px=ActorFootPixels();
                var blend=DepthBlend(px.y/H,deepCompensationStart,deepCompensationFull);
                var depthInput=Mathf.Abs(z)/(Mathf.Abs(x)+Mathf.Abs(z));
                var boost=1f+deepMoveBoost*blend*depthInput*spatial.perspective.strength;
                var before=player.transform.position;
                player.Move((CameraAlignedMove(x,z,px)*(run?4.4f*assemblyRunScale:BaseWalkSpeed*assemblyWalkScale)*boost*MovementRate+Vector3.down*3f)*dt);
                var step=player.transform.position-before;
                moved=step.x*step.x+step.z*step.z>1e-10f;
                if(moved)animTime+=dt*boost*MovementRate;
            }
            else player.Move(Vector3.down*3*dt);
            ApplyDepthSprite();
            UpdatePropDrawOrder();
            if(!moved){UpdateStationaryActor(dt);return;}
            idleAnimTime=0f;
            var motion=run?"run":"walk";
            UpdateActor(motion,direction,Mathf.FloorToInt(animTime*PlaybackFps(motion,direction,run?19f:13f)));
        }
        static void Release(UnityEngine.Object value)
        {
            if(!value)return;
            if(Application.isPlaying)Destroy(value);else DestroyImmediate(value);
        }
        void OnDisable()
        {
            if(outgoingSceneMusic)outgoingSceneMusic.Stop();
            if(cinematicAudio)cinematicAudio.Stop();
            if(sceneMusicAudio)sceneMusicAudio.Stop();
            playingSceneMusic=null;
        }
        void OnDestroy()
        {
            startupCancel?.Cancel();startupCancel?.Dispose();
            adventureHud?.Dispose();
            foreach(var state in digStates.Values)state.Dispose();
            foreach(var a in assets)if(a)Release(a);
            foreach(var a in mapAssets)if(a)Release(a);
        }
    }
}
