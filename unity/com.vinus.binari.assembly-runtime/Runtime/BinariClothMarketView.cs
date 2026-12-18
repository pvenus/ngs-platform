using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using UnityEngine;
using UnityEngine.Rendering;
using UnityEngine.UIElements;

namespace Vinus.Binari.Runtime.Internal
{
    // The market uses scene objects, UI Toolkit, and world-rendered mesh particles.
    // Only the authored test state and art references are read from the local JSON.
    public sealed class BinariClothMarketView : MonoBehaviour, IPuzzleSceneSession
    {
        [SerializeField] Font regular, strong;
        [SerializeField,Min(.2f)] float interactRadius=1.22f;
        [SerializeField,Min(.1f)] float walkSpeed=3.0f;
        [SerializeField,Min(.005f)] float sparkSize=.036f, airSize=.085f;
        const float W=1600,H=900, Ppu=100, ZoomSeconds=.28f, FinishSeconds=.58f, BreezeFinishSeconds=.76f;
        const int CursorFxSize=128, FxTargetSize=512;
        static readonly Rect DetailArea=new(475,145,650,528);
        static readonly Rect FocusArea=new(410,133.2f,780,633.6f);
        static readonly Rect ActionArea=new(576,778,202,55), PutDownArea=new(822,778,202,55);
        static readonly Color Ink=new(.075f,.052f,.038f,.97f), Paper=new(.97f,.92f,.84f), Gold=new(.96f,.73f,.36f);
        [Serializable] class Plan { public Layer[] layers; }
        [Serializable] class Layer { public string id,png;public int imageWidth,imageHeight,sortOrder;public bool visible;public Clip clip; }
        [Serializable] class Clip { public float left,top,width,height,sourceX,sourceY,sourceWidth,sourceHeight; }
        [Serializable] class ActorData { public ActorClip[] clips; }
        [Serializable] class ActorClip { public string motion,direction; public float fps; public Frame[] frames; }
        [Serializable] class Frame { public string path; }
        sealed class PlacedCloth { public ClothProp prop; public SpriteRenderer renderer; public BoxCollider2D hit; }
        readonly List<UnityEngine.Object> owned=new();
        readonly List<SpriteRenderer> layers=new();
        readonly List<PlacedCloth> props=new();
        readonly Dictionary<string,Sprite> actorSprites=new(StringComparer.Ordinal);
        ActorData actorData;
        string actorRoot, direction="n";
        float walkClock;
        Camera view;
        SpriteRenderer actor,inspection,worldVeil,worldCard;
        Transform mapRoot,propRoot;
        Texture2D cloth;
        Sprite clothSprite;
        readonly Dictionary<string,Sprite> clothImages=new(StringComparer.Ordinal);
        readonly Dictionary<string,(Sprite map,Sprite detail)> propArt=new(StringComparer.Ordinal);
        ParticleSystem sparks,air;
        Mesh sparkMeshFrame,airMeshFrame;
        RenderTexture fxTarget;
        CommandBuffer fxCommands;
        Image fxDisplay;
        AdventureTalismanSeal rubbingStrokeGauge;
        readonly System.Random variation=new(5109);
        UIDocument document;
        VisualElement stage,detail,talkBox,gauge,portrait;
        Label prompt,sceneState,title,description,guide,line,speaker,purchaseNotice;
        Button action,close;
        SwaddleMarketFlow flow;
        AdventurePlayContent.DialogueBook dialogueBook;
        readonly Dictionary<string,Texture2D> portraits=new(StringComparer.Ordinal);
        Image portraitImage;
        bool detailArmed,zoomStarted,dragging,gaugeVisible,rubSampledThisFrame;
        double zoomAt,lastDrag,lastEmit=-100,finishAt,noticeAt=-1;
        float drawnProgress;
        bool shopkeeperPortrait;
        Vector2 pointer,pressedAt;
        ClothProp finished;
        bool closeAfterRub;
        Rect completionFxArea;
        struct BreezePath
        {
            public uint seed;
            public Vector2 size;
            public float phase, turn, radius, drift, depth, knee, tilt;
        }
        readonly BreezePath[] breezePaths=new BreezePath[256];
        Rect externalCursorFx;
        bool externalCompletionFx=true;
        readonly ParticleSystem.Particle[] breezeParticles=new ParticleSystem.Particle[96];
        uint breezeSeed;
        string error;
        bool embedded;
        Camera hostView;
        Func<bool> hostInputAllowed;
        AdventurePlayHud.InspectionAction[] sharedActions;
        AdventurePlayHud.InspectionAction escapeAction;
        ClothProp controlsProp;
        bool controlsReady;
        bool CanBuyInDetail => finished==null&&!zoomStarted&&flow.CanBuy;
        bool CanPutDownInDetail => flow.CanPutDown;
        internal AdventurePlayHud.InspectionExtension SharedInspection(double now)
        {
            var prop=finished??flow.Prop;
            RebuildControls();
            return new AdventurePlayHud.InspectionExtension(prop!=null?DetailArt(prop).texture:null,
                prop?.label,prop?.description,SharedFocus(now),BlocksWorld,sharedActions,escapeAction,SharedRubbingVisual());
        }
        AdventurePlayHud.MarketRubbingVisual SharedRubbingVisual()
        {
            float toHud=AdventurePlayHud.W/W;
            bool ring=flow.CanRub&&gaugeVisible&&finished==null&&Inspection.rubbing?.CursorRing==true;
            bool emit=fxTarget&&sparks&&air&&(sparks.particleCount>0||air.particleCount>0);
            return new AdventurePlayHud.MarketRubbingVisual(ring,pointer*toHud,flow.Progress,
                emit?fxTarget:null,MapRect(CurrentFxArea(),toHud));
        }
        Rect CurrentFxArea()=>finished!=null?completionFxArea:
            new Rect(pointer.x-CursorFxSize*.5f,pointer.y-CursorFxSize*.5f,CursorFxSize,CursorFxSize);
        internal float SharedFocus(double now)
        {
            if(finished!=null)
            {
                double duration=finished.material=="soft"?BreezeFinishSeconds:FinishSeconds;
                return 1-Mathf.SmoothStep(0,1,((float)((now-finishAt)/duration)-.62f)/.38f);
            }
            return zoomStarted?Mathf.SmoothStep(0,1,(float)((now-zoomAt)/ZoomSeconds)):0;
        }
        static Rect MapRect(Rect r,float scale)=>new(r.position*scale,r.size*scale);
        // The normal route owns map, actor, collisions, interaction reach and facing.
        // This component only presents the reusable tactile prop overlay.
        internal bool BlocksWorld => flow != null && (flow.Popup || flow.InDialogue || flow.Notice != null || finished != null);
        internal string EpisodeState => flow?.SceneStateId;
        readonly SceneSignalPuzzle sceneCompletion=new();
        InspectionPuzzlePlan Inspection=>flow?.Inspection??InspectionPuzzlePlan.Market;
        internal bool TryTakeSceneSignal(out string signal)=>sceneCompletion.TryTake(EpisodeComplete&&flow.EpisodeCompletionSignalEnabled,out signal);
        internal bool EpisodeComplete => flow != null && flow.EpisodeComplete && !BlocksWorld;
        internal bool AcceptsProp(string id) => flow != null && flow.CanInteract(id);
        internal bool OpenProp(string id)
        {
            if(flow==null||!flow.Interact(id))return false;
            UpdatePresentation(Time.unscaledTimeAsDouble);
            return true;
        }

        internal void SetHostedVisible(bool visible)
        {
            // Disabling the UIDocument GameObject detaches its visual tree. The flow
            // would still accept F and block world input, but update invisible controls.
            enabled=visible;
            if(!visible)ClearGesture();
            Show(stage,visible);
        }

        string IPuzzleSceneSession.EpisodeState => EpisodeState;
        bool IPuzzleSceneSession.BlocksWorld => BlocksWorld;
        bool IPuzzleSceneSession.AcceptsProp(string id) => AcceptsProp(id);
        bool IPuzzleSceneSession.OpenProp(string id) => OpenProp(id);
        void IPuzzleSceneSession.SetHostedVisible(bool visible) => SetHostedVisible(visible);
        bool IPuzzleSceneSession.TryTakeCompletion() => TryTakeSceneSignal(out _);
        AdventurePlayHud.InspectionExtension IPuzzleSceneSession.SharedInspection(double now) => SharedInspection(now);

        internal static IPuzzleSceneSession CreateSession(PuzzleSceneSessionInput input)
        {
            var recipe=JsonUtility.FromJson<ClothMarketData>(input.Recipe);
            if(recipe?.props==null||!recipe.props.Select(p=>p.id).ToHashSet().SetEquals(input.PropIds))
                throw new InvalidDataException("Memory prop mapping differs: "+input.Id);
            var view=input.Panel.AddComponent<BinariClothMarketView>();
            view.HostParsed(input.Camera,input.Regular,input.Strong,recipe,input.Dialogue,input.Texture,input.InputAllowed);
            return view;
        }

        internal void Host(Camera routeCamera, Font normal, Font bold, string recipe, string dialogueJson,
            Func<string,Texture2D> getTexture, Func<bool> inputAllowed)
            =>HostParsed(routeCamera,normal,bold,JsonUtility.FromJson<ClothMarketData>(recipe),dialogueJson,getTexture,inputAllowed);

        void HostParsed(Camera routeCamera, Font normal, Font bold, ClothMarketData recipe, string dialogueJson,
            Func<string,Texture2D> getTexture, Func<bool> inputAllowed)
        {
            sceneCompletion.Arm("memory-completed");
            embedded=true;hostView=routeCamera;hostInputAllowed=inputAllowed;regular=normal;strong=bold;
            escapeAction=new("put-down","내려놓기",()=>CanPutDownInDetail&&Inspection.Allows(InspectionPuzzleStage.Detail,"put-down"),PressPutDown);
            dialogueBook=JsonUtility.FromJson<AdventurePlayContent.DialogueBook>(dialogueJson);
            dialogueBook.Index();
            flow=new SwaddleMarketFlow(recipe,dialogueBook);
            foreach(var entry in dialogueBook.actors.SelectMany(a=>a.portraits??Array.Empty<AdventurePlayContent.Portrait>()))
                if(!portraits.ContainsKey(entry.path))portraits[entry.path]=getTexture(entry.path);
            foreach(var prop in flow.Data.props)
            {
                var path=prop.images?.detail??prop.images?.main;
                if(string.IsNullOrEmpty(path))throw new InvalidDataException("Published detail artwork is required: "+prop.id);
                var image=getTexture(path);
                var sprite=CreateSprite(image,new Rect(0,0,image.width,image.height),new Vector2(.5f,.5f),prop.id);
                propArt.Add(prop.id,(sprite,sprite));
            }
            BuildCamera();view.enabled=false;BuildInterface();BuildEffects();
            UpdatePresentation(Time.unscaledTimeAsDouble);
        }

        void RebuildControls()
        {
            if(controlsReady&&controlsProp==flow.Prop)return;
            controlsReady=true;controlsProp=flow.Prop;
            escapeAction=new("put-down","내려놓기",()=>CanPutDownInDetail&&Inspection.Allows(InspectionPuzzleStage.Detail,"put-down"),PressPutDown);
            var rows=flow.ButtonsFor(flow.Prop);
            var controls=new List<AdventurePlayHud.InspectionAction>();
            if(rows!=null)
            {
                foreach(var button in rows)
                {
                    var control=new AdventurePlayHud.InspectionAction(button.id,button.label,
                        ()=>!flow.IsButtonDimmed(flow.Prop?.id,button.index,button.id)&&MatchesButton(button.enabledWhen)&&CanInvokeIndexedButton(button.action,button.index),
                        ()=>MatchesButton(button.visibleWhen)&&MatchesButton(button.enabledWhen)&&
                            !flow.IsButtonDimmed(flow.Prop?.id,button.index,button.id)&&InvokeIndexedButton(button.action,button.index),
                        ()=>MatchesButton(button.visibleWhen));
                    controls.Add(control);
                    if(button.escape)escapeAction=control;
                }
                if(!rows.Any(b=>b.escape))
                    escapeAction=new("close-detail","닫기",()=>!flow.StatefulGraph&&CanInvokeButton(new(){type="close-detail"}),
                        ()=>!flow.StatefulGraph&&InvokeButton(new(){type="close-detail"}));
            }
            else foreach(var action in Inspection.At(InspectionPuzzleStage.Detail))
            {
                if(action=="buy")controls.Add(new("buy","사기",()=>CanBuyInDetail,PressPurchase));
                else if(action=="put-down")controls.Add(escapeAction);
            }
            sharedActions=controls.ToArray();
        }

        void Start()
        {
            if(embedded)return;
            Debug.LogError("This interaction is only available through a published assembly.");
            enabled=false;
        }
        T Keep<T>(T value) where T:UnityEngine.Object {owned.Add(value);return value;}
        Transform Node(string label,Transform parent)
        {
            var go=new GameObject(label);go.transform.SetParent(parent,false);return go.transform;
        }
        void OnDestroy(){fxCommands?.Release();if(fxTarget)fxTarget.Release();foreach(var t in owned)if(t)Destroy(t);}
        void OnApplicationFocus(bool active){if(!active){dragging=detailArmed=false;}}
        void BuildCamera()
        {
            var camera=Node("장터 · 카메라",transform);
            view=camera.gameObject.AddComponent<Camera>();if(!embedded)camera.gameObject.tag="MainCamera";
            view.fieldOfView=36;view.nearClipPlane=.1f;view.farClipPlane=40;
            view.clearFlags=CameraClearFlags.SolidColor;view.backgroundColor=new Color(.045f,.039f,.035f);
            camera.position=new Vector3(0,0,-(H/Ppu*.5f)/Mathf.Tan(view.fieldOfView*.5f*Mathf.Deg2Rad));
        }
        static Vector3 World(Vector2 reference,float z=0)=>new((reference.x-W*.5f)/Ppu,(H*.5f-reference.y)/Ppu,z);
        static Vector2 Reference(Vector3 world)=>new(world.x*Ppu+W*.5f,H*.5f-world.y*Ppu);
        Sprite CreateSprite(Texture2D t,Rect clip,Vector2 pivot,string label)
        {
            var sprite=Keep(Sprite.Create(t,clip,pivot,Ppu,0,SpriteMeshType.FullRect));sprite.name=label;return sprite;
        }
        SpriteRenderer SpriteOn(Transform tr,Sprite sprite,int order,Color tint)
        {
            var r=tr.gameObject.AddComponent<SpriteRenderer>();r.sprite=sprite;r.sortingOrder=order;r.color=tint;return r;
        }
        static Color Tint(ClothProp p)=>ColorUtility.TryParseHtmlString(p.color,out var c)?c:Color.white;
        static Rect Fit(Rect area,int width,int height)
        {
            var size=new Vector2(width,height)*Mathf.Min(area.width/width,area.height/height);
            return new Rect(area.center-size*.5f,size);
        }
        static void PositionSprite(SpriteRenderer renderer,Rect area)
        {
            var size=renderer.sprite.rect.size;
            renderer.transform.position=World(area.center);
            renderer.transform.localScale=new Vector3(area.width/size.x,area.height/size.y,1);
        }
        Sprite DetailArt(ClothProp prop)=>propArt[prop.id].detail;
        void BuildInterface()
        {
            var ui=Node("장터 · UI Toolkit",transform).gameObject;ui.SetActive(false);
            var panel=Keep(ScriptableObject.CreateInstance<PanelSettings>());
            panel.scaleMode=PanelScaleMode.ConstantPixelSize;
            panel.themeStyleSheet=Resources.Load<ThemeStyleSheet>("VinusNGSAssembly/BinariAdventureTheme");
            if(embedded)panel.sortingOrder=45;
            document=ui.AddComponent<UIDocument>();document.panelSettings=panel;ui.SetActive(true);
            var root=document.rootVisualElement;root.pickingMode=PickingMode.Ignore;
            stage=Box(root,"qhd-stage",new Rect(0,0,W,H));stage.style.transformOrigin=new TransformOrigin(new Length(0),new Length(0),0);
            sceneState=Text(stage,"scene-state",new Rect(50,35,700,34),18,false);
            prompt=Text(stage,"world-interaction",new Rect(190,777,1220,48),24,true);
            if(!embedded)
            {
                detail=Box(stage,"prop-details",new Rect(0,0,W,H));
                title=Text(detail,"name",new Rect(475,85,650,44),31,true);
                description=Text(detail,"description",new Rect(473,665,654,54),22,false);
                guide=Text(detail,"detail-guide",new Rect(473,720,654,38),18,false);
                action=MakeButton(detail,"purchase-action",ActionArea,()=>PressPurchase());action.text="사기";
                close=MakeButton(detail,"put-down-action",PutDownArea,()=>PressPutDown());close.text="내려놓기";
            }
            fxDisplay=new Image{name="3d-particle-composite",pickingMode=PickingMode.Ignore,scaleMode=ScaleMode.StretchToFill};
            Place(fxDisplay,new Rect(0,0,W,H));stage.Add(fxDisplay);Show(fxDisplay,false);
            gauge=Box(stage,"cursor-ring",new Rect(0,0,52,52));gauge.generateVisualContent+=DrawGauge;
            rubbingStrokeGauge=new AdventureTalismanSeal(regular){name="rubbing-drawn-strokes"};
            stage.Add(rubbingStrokeGauge);
            rubbingStrokeGauge.PresentGauge(default,-1f);
            // Layer portrait dialogue over, rather than replacing, the live inspection.
            portrait=Box(stage,"dialogue-portrait",new Rect(135,530,178,189));
            portraitImage=new Image{name="portrait-image",pickingMode=PickingMode.Ignore,scaleMode=ScaleMode.ScaleToFit};
            Place(portraitImage,new Rect(0,0,178,189));portrait.Add(portraitImage);
            talkBox=Box(stage,"dialogue",new Rect(259,702,1082,147),Ink);
            speaker=Text(talkBox,"speaker-name",new Rect(76,9,930,32),21,true);
            line=Text(talkBox,"speaker-line",new Rect(104,38,868,82),25,true);
            line.style.unityTextAlign=TextAnchor.MiddleLeft;
            Text(talkBox,"continue",new Rect(998,111,48,24),19,false).text="▾";
            purchaseNotice=Text(stage,"purchase-notice",new Rect(550,403,500,94),30,true);
            purchaseNotice.style.backgroundColor=Ink;
            Show(purchaseNotice,false);
        }
        static void Place(VisualElement v,Rect r)
        {
            v.style.position=Position.Absolute;v.style.left=r.x;v.style.top=r.y;v.style.width=r.width;v.style.height=r.height;
        }
        static VisualElement Box(VisualElement parent,string name,Rect r,Color? color=null)
        {
            var v=new VisualElement{name=name,pickingMode=PickingMode.Ignore};Place(v,r);
            if(color.HasValue)v.style.backgroundColor=color.Value;
            parent.Add(v);return v;
        }
        Label Text(VisualElement parent,string name,Rect r,int size,bool bold)
        {
            var l=new Label{ name=name,pickingMode=PickingMode.Ignore,enableRichText=false };
            ApplyText(l,size,bold);Place(l,r);l.style.whiteSpace=WhiteSpace.Normal;
            parent.Add(l);return l;
        }
        void ApplyText(TextElement e,int size,bool bold)
        {
            e.style.fontSize=size;e.style.unityTextAlign=TextAnchor.MiddleCenter;e.style.color=Paper;
            var f=bold&&strong?strong:regular;if(f)e.style.unityFont=f;
        }
        Button MakeButton(VisualElement parent,string name,Rect r,Action pressed)
        {
            var b=new Button(pressed){name=name};ApplyText(b,22,true);Place(b,r);
            InspectionPointerInput.AllowSprintModifier(b.clickable);
            b.style.backgroundColor=new Color(.22f,.14f,.08f);b.style.borderBottomColor=Gold;b.style.borderBottomWidth=2;
            parent.Add(b);return b;
        }
        static void Show(VisualElement e,bool visible)=>e.style.display=visible?DisplayStyle.Flex:DisplayStyle.None;
        void DrawGauge(MeshGenerationContext context)
        {
            PropPuzzleProgressRing.Draw(context.painter2D,new Vector2(26,26),20,drawnProgress,
                6,new Color(.10f,.075f,.052f,.95f),2,new Color(.77f,.70f,.54f,.84f),4,Gold);
        }
        internal bool PressPurchase()
        {
            if(!Inspection.Allows(InspectionPuzzleStage.Detail,"buy")||finished!=null||zoomStarted||(embedded&&hostInputAllowed?.Invoke()!=true)||!flow.Buy())return false;
            if(!flow.Popup)ClearGesture();
            return true;
        }
        internal bool TryEscapeInspection()
        {
            if(!embedded)return PressPutDown();
            RebuildControls();
            return escapeAction.Available&&escapeAction.invoke();
        }
        bool MatchesButton(InspectionButtonCondition condition)=>condition?.Matches(flow.Prop?.id,flow.PropState,flow.Scene?.id,flow.Puzzle?.type)??true;
        bool CanInvokeButton(InspectionButtonAction action)=>CanInvokeIndexedButton(action,0);
        bool CanInvokeIndexedButton(InspectionButtonAction action,int index)=>flow.Popup&&finished==null&&!zoomStarted&&!closeAfterRub&&
            !flow.InDialogue&&flow.Notice==null&&(!embedded||hostInputAllowed?.Invoke()==true)&&(action.type switch
            {
                "market-buy"=>flow.CanBuyAt(index),
                "market-put-down"=>flow.CanPutDown,
                "close-detail"=>flow.CanCloseAt(index),
                "set-button-state"=>flow.CanSetButtonState(index),
                "set-prop-state"=>flow.CanApplyButtonState(action.stateId),
                _=>false
            });
        bool InvokeButton(InspectionButtonAction action)=>InvokeIndexedButton(action,0);
        bool InvokeIndexedButton(InspectionButtonAction action,int index)
        {
            if(!CanInvokeIndexedButton(action,index))return false;
            var ok=action.type switch
            {
                "market-buy"=>flow.BuyAt(index),
                "market-put-down"=>flow.PutDown(),
                "close-detail"=>flow.CloseAt(index),
                "set-button-state"=>flow.SetButtonState(index),
                "set-prop-state"=>flow.ApplyButtonState(action.stateId),
                _=>false
            };
            if(ok&&!flow.Popup)ClearGesture();
            return ok;
        }
        internal bool PressPutDown()
        {
            if(!Inspection.Allows(InspectionPuzzleStage.Detail,"put-down")||(embedded&&hostInputAllowed?.Invoke()!=true)||!flow.PutDown())return false;
            ClearGesture();return true;
        }
        void ClearGesture()
        {
            detailArmed=zoomStarted=dragging=gaugeVisible=false;finished=null;closeAfterRub=false;lastEmit=-100;noticeAt=-1;
            if(sparks)sparks.Clear();if(air)air.Clear();
        }

        bool completionOnly;
        internal void UseForRubbingEffects(Image output)
        {
            completionOnly=true;embedded=true;fxDisplay=output;
            BuildCamera();view.enabled=false;BuildEffects();
        }
        internal void PlayRubbingProgress(Vector2 hudPoint,bool rough)
        {
            var scale=W/AdventurePlayHud.W;
            var cursor=hudPoint*scale;
            externalCompletionFx=false;
            externalCursorFx=new Rect(cursor.x-CursorFxSize*.5f,cursor.y-CursorFxSize*.5f,CursorFxSize,CursorFxSize);
            EmitTextureAt(rough,cursor);
        }
        internal void PlayRubbingCompletion(Rect art,bool rough)
        {
            externalCompletionFx=true;
            (rough?air:sparks).Clear();
            (rough?sparks:air).Clear();
            EmitCompletion(rough?sparks:air,rough,MapRect(art,W/AdventurePlayHud.W));
        }
        void BuildEffects()
        {
            var root=Node("질감 · 3D Particle Systems",transform);
            sparks=BuildParticle(root,"거친 안감 · 3D 불티",false,new Color(1,.60f,.22f));
            air=BuildParticle(root,"부드러운 안감 · 3D 공기결",true,new Color(.84f,.97f,1,.80f));
            if(SystemInfo.graphicsDeviceType==GraphicsDeviceType.Null)return;
            fxTarget=Keep(new RenderTexture(FxTargetSize,FxTargetSize,0,RenderTextureFormat.ARGB32){name="Market texture particle camera",filterMode=FilterMode.Bilinear});
            fxTarget.Create();fxDisplay.image=fxTarget;
            fxCommands=new CommandBuffer{name="Market 3D texture meshes"};
            sparkMeshFrame=Keep(new Mesh{name="Spark simulation vertices"});sparkMeshFrame.MarkDynamic();
            airMeshFrame=Keep(new Mesh{name="Air simulation vertices"});airMeshFrame.MarkDynamic();
        }
        Mesh ParticleMesh(bool soft)
        {
            var mesh=Keep(new Mesh{name=soft?"Tapered 3D breeze ribbon":"Angular spark volume"});
            if(soft)
            {
                // A curved strip with a diamond cross-section: a real volume, not a billboard.
                const int spans=12;
                var vertices=new Vector3[(spans+1)*4];
                var uv=new Vector2[vertices.Length];
                var indices=new List<int>();
                for(int j=0;j<=spans;j++)
                {
                    float u=(float)j/spans;
                    float taper=.05f+.95f*Mathf.Pow(Mathf.Max(0,Mathf.Sin(u*Mathf.PI)),.75f);
                    var center=new Vector3(Mathf.Lerp(-1.45f,1.45f,u),
                        .21f*Mathf.Sin((u-.5f)*Mathf.PI*2)+.33f*(u-.5f),.18f*Mathf.Sin(u*Mathf.PI));
                    int k=j*4;
                    vertices[k]=center+Vector3.forward*(.085f*taper);
                    vertices[k+1]=center+Vector3.up*(.18f*taper);
                    vertices[k+2]=center+Vector3.back*(.085f*taper);
                    vertices[k+3]=center+Vector3.down*(.18f*taper);
                    for(int i=0;i<4;i++)
                    {
                        uv[k+i]=new Vector2(u,i==1?1:i==3?0:.5f);
                        if(j==spans)continue;
                        int a=k+i,b=k+(i+1)%4;
                        indices.AddRange(new[]{a,b,b+4,a,b+4,a+4});
                    }
                }
                indices.AddRange(new[]{0,2,1,0,3,2,spans*4,spans*4+1,spans*4+2,spans*4,spans*4+2,spans*4+3});
                mesh.vertices=vertices;mesh.uv=uv;mesh.triangles=indices.ToArray();
            }
            else
            {
                mesh.vertices=new[]{new Vector3(-.85f,-.2f,0),new Vector3(.95f,.09f,0),new Vector3(-.22f,.32f,.09f),new Vector3(-.18f,0,.34f)};
                mesh.triangles=new[]{0,2,1,0,1,3,0,3,2,1,2,3};
                mesh.uv=mesh.vertices.Select(v=>new Vector2(v.x*.5f+.5f,v.y*.5f+.5f)).ToArray();
            }
            mesh.RecalculateNormals();mesh.RecalculateBounds();return mesh;
        }
        ParticleSystem BuildParticle(Transform root,string label,bool soft,Color color)
        {
            var tr=Node(label,root);var ps=tr.gameObject.AddComponent<ParticleSystem>();
            ps.Stop(true,ParticleSystemStopBehavior.StopEmittingAndClear);
            var main=ps.main;main.playOnAwake=false;main.loop=true;main.useUnscaledTime=true;main.cullingMode=ParticleSystemCullingMode.AlwaysSimulate;
            main.simulationSpace=ParticleSystemSimulationSpace.Local;main.maxParticles=96;main.startRotation3D=true;
            var emission=ps.emission;emission.enabled=false;
            var shape=ps.shape;shape.enabled=false;
            var render=tr.GetComponent<ParticleSystemRenderer>();
            render.forceRenderingOff=true;render.enableGPUInstancing=false;render.renderMode=ParticleSystemRenderMode.Mesh;render.mesh=ParticleMesh(soft);render.sortingOrder=3010+(soft?0:1);
            render.SetActiveVertexStreams(new List<ParticleSystemVertexStream>{
                ParticleSystemVertexStream.Position,ParticleSystemVertexStream.Normal,ParticleSystemVertexStream.Color,ParticleSystemVertexStream.UV});
            var shader=Resources.Load<Shader>("VinusNGSAssembly/SwaddleTextureMesh");
            if(!shader)throw new InvalidOperationException("3D texture particle shader unavailable");
            render.sharedMaterial=Keep(new Material(shader){name=label+" Material"});
            render.sharedMaterial.SetColor("_Tint",color);
            render.sharedMaterial.SetFloat("_SoftBreeze",soft?1:0);
            var gradient=new Gradient();
            gradient.SetKeys(new[]{new GradientColorKey(Color.white,0),new GradientColorKey(Color.white,1)},
                soft?new[]{new GradientAlphaKey(0,0),new GradientAlphaKey(.31f,.17f),new GradientAlphaKey(.85f,.33f),new GradientAlphaKey(.52f,.67f),new GradientAlphaKey(0,1)}:
                new[]{new GradientAlphaKey(.32f,0),new GradientAlphaKey(1,.12f),new GradientAlphaKey(.85f,.55f),new GradientAlphaKey(0,1)});
            var over=ps.colorOverLifetime;over.enabled=true;over.color=new ParticleSystem.MinMaxGradient(gradient);
            var rotation=ps.rotationOverLifetime;rotation.enabled=true;rotation.separateAxes=true;
            rotation.x=new ParticleSystem.MinMaxCurve(soft?-.20f:-2.6f,soft?.20f:2.6f);
            rotation.y=new ParticleSystem.MinMaxCurve(soft?-.45f:-2.2f,soft?.45f:2.2f);
            rotation.z=new ParticleSystem.MinMaxCurve(soft?-.28f:-2f,soft?.28f:2f);
            ps.Play();return ps;
        }
        // The project uses the 2D renderer for its world sprites. Composite the actual
        // XYZ particle meshes by the same perspective camera, without a billboard or IMGUI.
        void LateUpdate()
        {
            if(air&&air.particleCount>0)UpdateBreeze();
            if(fxCommands==null||!fxTarget||!sparks||!air)return;
            bool visible=sparks.particleCount>0||air.particleCount>0;
            Show(fxDisplay,visible&&(!embedded||completionOnly));
            if(!visible)return;
            Place(fxDisplay,completionOnly?MapRect(externalCompletionFx?completionFxArea:externalCursorFx,AdventurePlayHud.W/W):CurrentFxArea());
            fxCommands.Clear();
            fxCommands.SetRenderTarget(fxTarget);
            fxCommands.SetViewport(new Rect(0,0,FxTargetSize,FxTargetSize));
            fxCommands.ClearRenderTarget(false,true,Color.clear);
            fxCommands.SetViewProjectionMatrices(view.worldToCameraMatrix,GL.GetGPUProjectionMatrix(view.projectionMatrix,true));
            AddParticleMesh(sparks,sparkMeshFrame);
            AddParticleMesh(air,airMeshFrame);
            Graphics.ExecuteCommandBuffer(fxCommands);
        }
        void AddParticleMesh(ParticleSystem system,Mesh frame)
        {
            if(system.particleCount==0)return;
            var r=system.GetComponent<ParticleSystemRenderer>();
            r.BakeMesh(frame,view,ParticleSystemBakeMeshOptions.Default);
            if(frame.vertexCount==0||frame.GetIndexCount(0)==0)return;
            fxCommands.DrawMesh(frame,Matrix4x4.identity,r.sharedMaterial,0,0);
        }
        float Rand()=> (float)variation.NextDouble();
        void EmitTextureAt(bool rough,Vector2 at)
        {
            var system=rough?sparks:air;var other=rough?air:sparks;
            if(other)other.Clear();
            system.transform.position=World(at,-.13f);
            if(!rough)
            {
                // Different parts of the eddy breathe out in small, uneven wisps.
                float opening=Rand()*Mathf.PI*2;
                for(int i=0,n=2+(int)(Rand()*3);i<n;i++)
                    EmitBreeze(new Vector2(.21f,.17f),opening+i*Mathf.Lerp(.28f,.83f,Rand()),
                        Mathf.Lerp(.34f,.87f,Rand()),Mathf.Lerp(1.4f,3.55f,Rand()),
                        airSize*Mathf.Lerp(.76f,1.45f,Rand()),Mathf.Lerp(.34f,.62f,Rand()));
                return;
            }
            int count=6;
            for(int i=0;i<count;i++)
            {
                float a=Rand()*Mathf.PI*2;var direction3=new Vector3(Mathf.Cos(a),Mathf.Sin(a),0);
                float radius=Mathf.Lerp(.072f,.19f,Rand());
                float velocity=.12f;
                var options=new ParticleSystem.EmitParams{
                    position=direction3*radius+Vector3.forward*(Rand()-.5f)*.17f,
                    velocity=direction3*velocity+Vector3.forward*(Rand()<.5f?-1:1)*Mathf.Lerp(.24f,.76f,Rand()),
                    startSize=sparkSize*Mathf.Lerp(1f,1.45f,Rand()),
                    startLifetime=Mathf.Lerp(.075f,.125f,Rand()),
                    rotation3D=new Vector3((Rand()-.5f)*94,(Rand()-.5f)*90,a*Mathf.Rad2Deg),
                    startColor=new Color(1,.86f,.52f),
                    applyShapeToPosition=false};
                system.Emit(options,1);
            }
        }
        void EmitCompletion(ParticleSystem system,bool rough,Sprite detailSprite)=>
            EmitCompletion(system,rough,Fit(embedded?SharedPointerArt(1):FocusArea,(int)detailSprite.rect.width,(int)detailSprite.rect.height));
        void EmitCompletion(ParticleSystem system,bool rough,Rect art)
        {
            float side=Mathf.Max(art.width,art.height)+112;
            completionFxArea=new Rect(art.center-Vector2.one*(side*.5f),Vector2.one*side);
            system.transform.position=World(art.center,-.13f);
            // Match the particle camera's local projection to the fitted prop image, not the cursor.
            float units=1.28f/side;
            if(!rough)
            {
                // Keep all sides covered without spacing the ribbons like points on a perfect ring.
                float opening=Rand()*Mathf.PI*2;
                var elliptical=art.size*(.5f*units);
                for(int i=0;i<56;i++)
                {
                    float turn=i*(Mathf.PI*2/56);
                    float phase=opening+turn+.35f*Mathf.Sin(turn*3)+Mathf.Lerp(-.16f,.16f,Rand());
                    float radius=i%4!=0?Mathf.Lerp(.70f,1.05f,Rand()):Mathf.Lerp(.32f,.68f,Rand());
                    EmitBreeze(elliptical,phase,radius,Mathf.Lerp(.60f,1.50f,Rand()),
                        Mathf.Lerp(12,29,Rand())*units,Mathf.Lerp(.41f,.69f,Rand()));
                }
                return;
            }
            int rim=48, inside=20;
            for(int i=0;i<rim+inside;i++)
            {
                // Even coverage around the four sides with varied spacing, depth, warmth and size.
                float a=(i+.35f*Rand())*Mathf.PI*2/(i<rim?rim:inside);
                var direction=new Vector2(Mathf.Cos(a),Mathf.Sin(a));
                var rounded=new Vector2(Mathf.Sign(direction.x)*Mathf.Pow(Mathf.Abs(direction.x),.58f),
                                        Mathf.Sign(direction.y)*Mathf.Pow(Mathf.Abs(direction.y),.58f));
                float radius=i<rim?Mathf.Lerp(.87f,1.03f,Rand()):Mathf.Lerp(.2f,.78f,Rand());
                var offset=Vector2.Scale(rounded,art.size)*(.5f*radius*units);
                var spread=direction*(Mathf.Lerp(28,82,Rand())*units);
                system.Emit(new ParticleSystem.EmitParams{
                    position=new Vector3(offset.x,offset.y,Mathf.Lerp(-.075f,.075f,Rand())),
                    velocity=new Vector3(spread.x,spread.y,Mathf.Lerp(-.52f,.52f,Rand())),
                    startSize=Mathf.Lerp(6,15,Rand())*units,
                    startLifetime=Mathf.Lerp(.23f,.51f,Rand()),
                    rotation3D=new Vector3((Rand()-.5f)*90,(Rand()-.5f)*90,(a+1.57f)*Mathf.Rad2Deg),
                    startColor=Color.Lerp(new Color(1,.72f,.36f),new Color(1,.98f,.81f),Rand()),
                    applyShapeToPosition=false},1);
            }
        }
        void EmitBreeze(Vector2 size,float phase,float radius,float turn,float width,float life)
        {
            uint seed=++breezeSeed;
            var path=new BreezePath{seed=seed,size=size,phase=phase,turn=turn,radius=radius,
                drift=Mathf.Lerp(.15f,.41f,Rand()),depth=Mathf.Lerp(.085f,.155f,Rand()),
                knee=Mathf.Lerp(.13f,.64f,Rand()),tilt=Mathf.Lerp(-24,24,Rand())};
            breezePaths[(int)(seed%256)]=path;
            var start=BreezePosition(path,0);
            var step=BreezePosition(path,.012f)-start;
            air.Emit(new ParticleSystem.EmitParams{
                randomSeed=seed,position=start,velocity=step/(.012f*life),
                rotation3D=new Vector3(path.tilt,0,Mathf.Atan2(step.y,step.x)*Mathf.Rad2Deg),
                startSize=width,startLifetime=life,
                startColor=Color.Lerp(new Color(.77f,.92f,1,.76f),Color.white,Rand())},1);
        }
        static Vector3 BreezePosition(BreezePath b,float age)
        {
            // Ease into the turn and loosen outward. Different bends and depth waves break symmetry.
            float travel=Mathf.SmoothStep(0,1,age);
            float angle=b.phase+b.turn*travel;
            float radius=b.radius+b.drift*travel*travel+.07f*Mathf.Sin(angle*2+b.knee*5)*travel;
            float x=b.size.x*(Mathf.Cos(angle)*radius+.16f*travel*travel);
            float y=b.size.y*(Mathf.Sin(angle)*radius+.09f*travel);
            return new Vector3(x,y,b.depth*Mathf.Sin(b.phase+travel*(2.2f+b.knee*2)));
        }
        void UpdateBreeze()
        {
            int count=air.GetParticles(breezeParticles);
            for(int i=0;i<count;i++)
            {
                var particle=breezeParticles[i];
                var path=breezePaths[(int)(particle.randomSeed%256)];
                if(path.seed!=particle.randomSeed)continue;
                float age=Mathf.Clamp01(1-particle.remainingLifetime/particle.startLifetime);
                var position=BreezePosition(path,age);
                var step=BreezePosition(path,age+.012f)-position;
                particle.position=position;
                particle.velocity=step/(.012f*particle.startLifetime);
                particle.rotation3D=new Vector3(path.tilt*Mathf.Cos(age*Mathf.PI),0,Mathf.Atan2(step.y,step.x)*Mathf.Rad2Deg);
                breezeParticles[i]=particle;
            }
            air.SetParticles(breezeParticles,count);
        }
        static Rect SharedPointerArt(double focus)
        {
            var rect=AdventurePlayHud.InspectionArt((float)focus);rect.position+=AdventurePlayHud.PropRect.position;
            return MapRect(rect,W/AdventurePlayHud.W);
        }
        Rect RubArt(double now)
        {
            if(embedded)return SharedPointerArt(SharedFocus(now));
            float p=zoomStarted?Mathf.SmoothStep(0,1,(float)((now-zoomAt)/ZoomSeconds)):0;
            return new Rect(Vector2.Lerp(DetailArea.position,FocusArea.position,p),Vector2.Lerp(DetailArea.size,FocusArea.size,p));
        }
        // Pointer uses the same viewport mapping as the prop sprite; both meshes and UI stay aligned.
        bool ProcessPointer(EventType type,int button,Vector2 point,double now)
        {
            pointer=point;
            if(!flow.CanRub||button!=0)return false;
            var sprite=DetailArt(flow.Prop);
            var surface=Fit(RubArt(now),(int)sprite.rect.width,(int)sprite.rect.height);
            if(!zoomStarted)
            {
                if(type==EventType.MouseDown){detailArmed=Inspection.Allows(InspectionPuzzleStage.Detail,"focus-image")&&surface.Contains(point);pressedAt=point;return detailArmed;}
                if(type==EventType.MouseUp&&detailArmed)
                {
                    detailArmed=false;
                    if(surface.Contains(point)&&(point-pressedAt).sqrMagnitude<100){zoomStarted=true;zoomAt=now;}
                    return true;
                }
                return false;
            }
            if(now-zoomAt<ZoomSeconds||!Inspection.Allows(InspectionPuzzleStage.Focused,"rub"))return false;
            if(type==EventType.MouseDown&&surface.Contains(point))
            {dragging=gaugeVisible=true;pressedAt=point;lastDrag=now;lastEmit=-100;return true;}
            if(type==EventType.MouseUp){var active=dragging;dragging=false;return active;}
            if(!dragging||type!=EventType.MouseDrag)return false;
            float distance=Vector2.Distance(pressedAt,point);
            if(distance<1)return true;
            double elapsed=now-lastDrag;
            if(surface.Contains(point)&&surface.Contains(pressedAt))
            {
                var prop=flow.Prop;
                var particles=Inspection.rubbing?.effects?.FirstOrDefault(effect=>effect?.type=="particles");
                if(now-lastEmit>=.043&&particles!=null)
                {EmitTextureAt(particles.preset=="rough",point);lastEmit=now;}
                rubSampledThisFrame|=flow.Rub(Mathf.Min(distance,60),elapsed,dragging);
                if(!flow.CanRub)
                {
                    dragging=gaugeVisible=zoomStarted=false;finished=prop;finishAt=now;closeAfterRub=Inspection.RubAutoCloses;
                    air.Clear();sparks.Clear();
                    foreach(var effect in Inspection.rubbing?.completion??Array.Empty<InspectionRubbingEffect>())
                        if(effect?.type=="particles")EmitCompletion(effect.preset=="rough"?sparks:air,effect.preset=="rough",DetailArt(prop));
                }
            }
            lastDrag=now;pressedAt=point;return true;
        }
        void UpdatePresentation(double now)
        {
            float s=Mathf.Min(Screen.width/W,Screen.height/H);
            var r=new Rect((Screen.width-W*s)*.5f,(Screen.height-H*s)*.5f,W*s,H*s);
            stage.style.left=r.x;stage.style.top=r.y;stage.style.scale=new Scale(new Vector3(s,s,1));
            if(Screen.width>0&&Screen.height>0){view.pixelRect=new Rect(r.x,r.y,r.width,r.height);view.aspect=W/H;}
            if(flow==null)return;
            if(flow.Notice!=null)
            {
                if(noticeAt<0)noticeAt=now;
                float age=(float)(now-noticeAt), duration=flow.NoticeSeconds;
                if(age>=duration){flow.FinishNotice();ClearGesture();}
                else
                {
                    purchaseNotice.text=flow.Notice;
                    purchaseNotice.style.opacity=Mathf.SmoothStep(0,1,age/.15f)*
                        (1-Mathf.SmoothStep(0,1,(age-duration+.20f)/.20f));
                }
            }
            Show(purchaseNotice,flow.Notice!=null);
            float finishDuration=finished?.material=="soft"?BreezeFinishSeconds:FinishSeconds;
            if(finished!=null&&now-finishAt>=finishDuration)finished=null;
            if(closeAfterRub&&finished==null&&(!flow.Popup||flow.CloseAfterRubbing()))closeAfterRub=false;
            bool rub=flow.CanRub, popup=flow.Popup, completing=finished!=null;
            float settle=completing?Mathf.SmoothStep(0,1,((float)(now-finishAt)/finishDuration-.62f)/.38f):0;
            float zoom=rub&&zoomStarted?Mathf.SmoothStep(0,1,(float)((now-zoomAt)/ZoomSeconds)):0;
            float detailAlpha=completing?settle:1-zoom;
            if(!embedded)
            {
                Show(detail,popup&&detailAlpha>0);
                detail.style.opacity=detailAlpha;
                worldVeil.enabled=worldCard.enabled=popup&&detailAlpha>0;
                worldVeil.color=new Color(.055f,.037f,.029f,.57f*detailAlpha);
                worldCard.color=new Color(.07f,.048f,.034f,.72f*detailAlpha);
                if(popup)
                {
                    title.text=flow.Prop.label;
                    description.text=flow.Prop.description;
                    guide.text=rub?"천을 클릭해 안감을 살펴보세요":"";
                    action.SetEnabled(CanBuyInDetail);
                    close.SetEnabled(CanPutDownInDetail);
                    action.style.opacity=action.enabledSelf?1:.45f;
                    close.style.opacity=close.enabledSelf?1:.45f;
                }
                inspection.enabled=completing||popup;
                if(completing||popup)
                {
                    var prop=completing?finished:flow.Prop;
                    var art=completing?new Rect(Vector2.Lerp(FocusArea.position,DetailArea.position,settle),
                        Vector2.Lerp(FocusArea.size,DetailArea.size,settle)):rub?RubArt(now):DetailArea;
                    var sprite=DetailArt(prop);
                    inspection.sprite=sprite;
                    PositionSprite(inspection,Fit(art,(int)sprite.rect.width,(int)sprite.rect.height));
                    var tint=Tint(prop);
                    if(completing)
                    {
                        float age=(float)(now-finishAt);
                        bool soft=prop.material=="soft";
                        float gleam=soft?Mathf.SmoothStep(0,1,age/.24f)*(1-Mathf.SmoothStep(0,1,(age-.24f)/.22f)):
                            Mathf.Clamp01(1-Mathf.Abs(age-.07f)/.11f);
                        tint=Color.Lerp(tint,Color.white,gleam*(soft?.15f:.35f));
                    }
                    inspection.color=tint;
                }
            }
            bool ring=rub&&gaugeVisible&&!completing&&Inspection.rubbing?.CursorRing==true;
            Show(gauge,ring&&!embedded);
            if(ring)
            {
                Place(gauge,new Rect(pointer.x-26,pointer.y-26,52,52));
                drawnProgress=flow.Progress;gauge.MarkDirtyRepaint();
            }
            rubbingStrokeGauge.PresentGauge(new Rect(W*.73f,H*.35f,W*.19f,H*.33f),
                Inspection.rubbing?.DrawnStrokes==true?(completing?1f:rub&&zoomStarted?flow.Progress:-1f):-1f);
            bool dialogueVisible=!completing&&flow.InDialogue&&!string.IsNullOrEmpty(flow.Line);
            Show(talkBox,dialogueVisible);Show(portrait,dialogueVisible);
            if(dialogueVisible)
            {
                speaker.text=flow.Speaker.label;
                line.text=flow.Line;
                var art=flow.Portrait;
                Texture2D image=null;
                if(art!=null)portraits.TryGetValue(art.path,out image);
                if(portraitImage.image!=image){portraitImage.image=image;portrait.MarkDirtyRepaint();}
                bool right=flow.Speaker.portraitSide=="right";
                if(right!=shopkeeperPortrait){shopkeeperPortrait=right;portrait.MarkDirtyRepaint();}
                Place(portrait,new Rect(right?1208:214,516,178,189));
                speaker.style.unityTextAlign=right?TextAnchor.MiddleRight:TextAnchor.MiddleLeft;
            }
        }
        internal bool HandleDialogueInput(Func<KeyCode,bool> keyDown)
        {
            if(flow?.InDialogue!=true)return false;
            // Dialogue owns Escape before the inspection can treat it as put-down.
            if(finished==null&&DialogueAdvanceInput.Pressed(true,keyDown))
            {
                flow.AdvanceLine();if(!flow.Popup)ClearGesture();
            }
            return true;
        }
        void Update()
        {
            if(flow==null||error!=null)return;
            double now=Time.unscaledTimeAsDouble;
            if(embedded&&hostInputAllowed?.Invoke()!=true)return;
            if(!HandleDialogueInput(Input.GetKeyDown))
            {
                if(Input.GetKeyDown(KeyCode.Escape)&&flow.Popup&&!closeAfterRub)TryEscapeInspection();
                else if(finished==null&&flow.Popup&&flow.CanRub)
                {
                    var viewport=embedded?AdventurePlayHud.ReferenceViewport(Screen.width,Screen.height):view.pixelRect;var mouse=Input.mousePosition;
                    var p=new Vector2((mouse.x-viewport.x)/Mathf.Max(1,viewport.width)*W,(viewport.yMax-mouse.y)/Mathf.Max(1,viewport.height)*H);
                    pointer=p;
                    if(Input.GetMouseButtonDown(0))ProcessPointer(EventType.MouseDown,0,p,now);
                    else if(Input.GetMouseButtonUp(0))ProcessPointer(EventType.MouseUp,0,p,now);
                    else if(Input.GetMouseButton(0))ProcessPointer(EventType.MouseDrag,0,p,now);
                    else if(Inspection.rubbing?.FreePointer==true&&detailArmed&&zoomStarted)
                    {
                        if(!dragging)ProcessPointer(EventType.MouseDown,0,p,now);
                        else ProcessPointer(EventType.MouseDrag,0,p,now);
                    }
                    if(sparks&&flow.Prop?.material=="rough")sparks.transform.position=World(p,-.13f);
                    if(air&&flow.Prop?.material=="soft")air.transform.position=World(p,-.13f);
                }
            }
            if(!rubSampledThisFrame)flow.DecayRub(Time.unscaledDeltaTime);
            rubSampledThisFrame=false;
            UpdatePresentation(now);
        }
    }
}
