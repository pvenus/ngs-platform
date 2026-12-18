using System.Linq;
using System;
using System.Collections.Generic;
using UnityEngine;
using UnityEngine.UIElements;

namespace Vinus.Binari.Runtime.Internal
{
    // Composition uses one 2560×1440 reference stage, clipped to the actual camera rectangle.
    internal sealed class AdventurePlayHud : IDisposable
    {
        internal const float W=2560, H=1440;
        internal static Rect DialogueRectFor(bool right)=>new(right?430:970, right?465:335, right?1112:1195,425);
        internal static Rect DialogueTextBoxFor(bool right,bool body)
        {
            var card=DialogueRectFor(right);
            const float endInset=108;
            var left=body?184f:108f;
            return new Rect(left,body?96:28,card.width-left-endInset,body?276:52);
        }
        internal static Rect PortraitRectFor(bool right)=>new(right?1270:-115,100,1420,1340);
        internal static Rect PortraitRect=>PortraitRectFor(false);
        internal const float PortraitCropBottom=.65f;
        internal const float PropCanvasSize=1024;
        internal static readonly Rect PropRect=new((W-1440)/2,(H-1192)/2,1440,1192);
        static readonly Color Ink=new(.073f,.067f,.061f,.97f);
        static readonly Color Dark=new(.049f,.045f,.042f,.92f);
        static readonly Color Paper=new(.965f,.92f,.843f);
        static readonly Color Muted=new(.76f,.707f,.627f);
        static readonly Color Brass=new(.76f,.592f,.385f);
        static readonly Color Line=new(.67f,.51f,.34f,.64f);
        static readonly Color Deep=new(.11f,.10f,.085f);
        internal readonly UIDocument Document;
        readonly PanelSettings settings;
        readonly VisualElement stage, explore, dialogue, portraitGroup, prop, aside, talk, speechFrame, dialogueCard;
        readonly Label rules, talkLabel, who, text, lineEnd, itemTitle, asideText, asideEnd;
        readonly Image portrait, itemImage;
        readonly ScrollView dialogueScroll;
        readonly Font regular,strong;
        readonly Action talkAction;
        readonly Func<Vector2,double,bool> digAt;
        readonly VisualElement digRing,marketRubRing;
        readonly Image marketRubFx;
        float marketRubProgress;
        AdventureDigState shownDig;
        InspectionRubbingPlan shownRub;
        readonly RubbingPuzzle focusedRub=new();
        bool focusedRubSampled;
        BinariClothMarketView focusedEffects;
        Image focusedEffectImage;
        double lastRubParticles=-100;
        double rubDispatchAt=-1;
        bool rubFocused,rubDone,rubPointerPrimed;
        double rubStarted,rubAt;
        Vector2 rubLastPoint;
        Action rubCompleted;
        internal bool IsRubbingFocused=>rubFocused||digZoomed;
        internal bool CancelFocusedRub()
        {
            if(!rubFocused)return false;
            if(rubDone)return true;
            rubFocused=rubDone=rubPointerPrimed=false;rubDispatchAt=-1;
            focusedRub.Reset();
            return true;
        }
        RubbingSettings FocusedRubSettings=>RubbingSettings.Distance(300,shownRub.Duration(3.25),
            shownRub.FreePointer?RubInput.FreePointer:RubInput.Pressed).WithTuning(shownRub.progress);

        int digPointer=-1;
        bool digZoomed,digRingShown;
        double digZoomAt,digLastMove,digCompleteAt=-1;
        readonly RubbingPuzzle digRubbing=new();
        Vector2 digLastPoint,digRingPoint;
        float digRingProgress,digRingTime,digBurst;
        const double DigInterval=.30,DigSampleLimit=.14;
        const float DigFxSeconds=(float)AdventureDigState.CompletionFxSeconds;
        static readonly Rect DigZoomRect=new(W*.5f-PropRect.x-PropCanvasSize*.6f,H*.5f-PropRect.y-PropCanvasSize*.6f,PropCanvasSize*1.2f,PropCanvasSize*1.2f);
        readonly Func<bool> prepareRitual;
        readonly Label itemDescription,propEscape;
        readonly Image propBackdrop;
        internal sealed class InspectionAction
        {
            internal readonly string id,label;
            internal readonly Func<bool> enabled,invoke,visible;
            internal InspectionAction(string id,string label,Func<bool> enabled,Func<bool> invoke,Func<bool> visible=null)
            {this.id=id;this.label=label;this.enabled=enabled;this.invoke=invoke;this.visible=visible??(()=>true);}
            internal bool Available=>visible()&&enabled();

        }
        internal readonly struct InspectionExtension
        {
            internal readonly Texture image;
            internal readonly string title,description;
            internal readonly float focus;
            internal readonly bool blocksWorld;
            internal readonly InspectionAction[] actions;
            internal readonly InspectionAction escape;
            internal readonly MarketRubbingVisual tactile;
            internal InspectionExtension(Texture image,string title,string description,float focus,bool blocksWorld,
                InspectionAction[] actions,InspectionAction escape,MarketRubbingVisual tactile=default)
            {this.image=image;this.title=title;this.description=description;this.focus=focus;
                this.blocksWorld=blocksWorld;this.actions=actions;this.escape=escape;this.tactile=tactile;}
        }
        internal readonly struct MarketRubbingVisual
        {
            internal readonly bool ring;
            internal readonly Vector2 center;
            internal readonly float progress;
            internal readonly Texture particles;
            internal readonly Rect particleArea;
            internal MarketRubbingVisual(bool ring,Vector2 center,float progress,Texture particles,Rect particleArea)
            {this.ring=ring;this.center=center;this.progress=progress;this.particles=particles;this.particleArea=particleArea;}
        }
        void PresentMarketRubbing(MarketRubbingVisual visual,bool show)
        {
            Show(marketRubRing,show&&visual.ring);
            if(show&&visual.ring)
            {
                marketRubProgress=visual.progress;
                Place(marketRubRing,new Rect(visual.center-new Vector2(41.6f,41.6f),new Vector2(83.2f,83.2f)));
                marketRubRing.MarkDirtyRepaint();
            }
            var texture=show?visual.particles:null;
            Show(marketRubFx,texture);
            marketRubFx.image=texture;
            if(texture)Place(marketRubFx,visual.particleArea);
        }
        readonly VisualElement inspectionActions;
        readonly List<Button> inspectionButtons=new();
        InspectionAction[] shownActions;
        readonly Texture2D propGradient;
        readonly AdventureTalismanSeal ritualSeal;
        readonly AdventureTalismanSeal rubbingStrokeGauge;
        readonly VisualElement cinematicLayer,soulLayer,soulDrawing;
        readonly Image soulJar;
        readonly Label soulHint;
        readonly Func<Vector2,bool> eraseSoul;
        float[] soulErased;
        AdventurePlayContent.SoulErasureConfig soulConfig;
        static readonly Vector2 SoulCenter=new(W/2f,H/2f);
        float soulTime,soulCrack;

        readonly Image cinematicA,cinematicB;
        readonly Label cinematicSubtitle,cinematicEscape,sceneStatus;
        readonly VisualElement sceneDebug;
        readonly List<Label> markerLabels=new();
        internal readonly struct ActiveMarker
        {
            internal readonly Vector3 viewport;
            internal readonly string name;
            internal readonly bool isPortal;
            internal ActiveMarker(Vector3 viewport,string name,bool isPortal)
            {this.viewport=viewport;this.name=name;this.isPortal=isPortal;}
        }
        readonly VisualElement inspectionCard,introCurtain;
        Texture visibleInspection;
        double popupStarted;
        const float PropZoomSeconds=.28f;
        float propZoom,propZoomTime=-1f;
        bool propZoomVisual;
        internal const float PopupOpenSeconds=.24f;
        readonly VisualElement[] soilFlecks=new VisualElement[10];
        internal static readonly Rect PropImageRect=new((1440-PropCanvasSize)/2,0,PropCanvasSize,PropCanvasSize);
        int previousLine=-1;
        int previousBillboardLine=-1;
        float billboardHeight;
        Texture previousPortrait;
        readonly Texture2D dialogueWash;
        bool previousRight;
        internal bool IsPortraitVisible => dialogue.style.display==DisplayStyle.Flex;
        internal bool IsBillboardVisible => aside.style.display==DisplayStyle.Flex;

        internal AdventurePlayHud(Transform parent,Font regular,Font strong,Action talkAction,Func<Vector2,double,bool> digAt,Func<bool> prepareRitual,Func<Vector2,bool> eraseSoul)
        {
            this.regular=regular;this.strong=strong?strong:regular;this.talkAction=talkAction;this.digAt=digAt;this.prepareRitual=prepareRitual;this.eraseSoul=eraseSoul;
            var go=new GameObject("Adventure UI · 2560×1440");
            go.SetActive(false);go.transform.SetParent(parent,false);
            settings=ScriptableObject.CreateInstance<PanelSettings>();
            settings.scaleMode=PanelScaleMode.ConstantPixelSize;settings.sortingOrder=40;
            settings.themeStyleSheet=Resources.Load<ThemeStyleSheet>("VinusNGSAssembly/BinariAdventureTheme");
            Document=go.AddComponent<UIDocument>();Document.panelSettings=settings;
            go.SetActive(true);
            var root=Document.rootVisualElement;
            root.pickingMode=PickingMode.Ignore;
            propBackdrop=Picture(root,"inspection-fullscreen-gradient",new Rect(0,0,W,H));
            propGradient=BuildPropGradient();propBackdrop.image=propGradient;
            propBackdrop.scaleMode=ScaleMode.StretchToFill;
            // The background covers the screen, including area outside the 16:9 stage.
            propBackdrop.pickingMode=PickingMode.Position;
            Show(propBackdrop,false);
            stage=Box(root,"qhd-stage",new Rect(0,0,W,H));
            stage.style.transformOrigin=new TransformOrigin(new Length(0),new Length(0),0);
            stage.style.overflow=Overflow.Hidden;

            introCurtain=Box(stage,"intro-curtain",new Rect(0,0,W,H),Color.black);
            Show(introCurtain,false);
            explore=Box(stage,"explore",new Rect(0,0,W,H));
            rules=Label(explore,"WASD  이동     ·     F  상호작용",25,Muted,new Rect(64,1323,550,58));
            rules.style.paddingLeft=24;rules.style.backgroundColor=Dark;
            Border(rules,new Color(.48f,.36f,.24f,.58f),1);
            talk=Box(explore,"talk",new Rect(0,0,242,66),Dark);
            Border(talk,Line,1);
            var talkKey=Label(talk,"F",26,Brass,new Rect(10,12,42,42),true);
            Key(talkKey);
            talkLabel=Label(talk,"대화",30,Paper,new Rect(63,8,165,50),true);
            Click(talk,talkAction);

            dialogue=Box(stage,"dialogue",new Rect(0,0,W,H));
            Box(dialogue,"dialogue-veil",new Rect(0,0,W,H),new Color(.035f,.025f,.02f,.17f));
            portraitGroup=Box(dialogue,"side-portrait",PortraitRectFor(false));
            portraitGroup.style.overflow=Overflow.Hidden;
            portrait=Picture(portraitGroup,"portrait",new Rect(0,0,PortraitRect.width,PortraitRect.height));
            dialogueCard=Box(dialogue,"dialogue-card",DialogueRectFor(false));
            dialogueWash=BuildDialogueWash();
            var wash=Picture(dialogueCard,"reading-wash",new Rect(-84,-64,1300,495));
            wash.scaleMode=ScaleMode.StretchToFill;wash.image=dialogueWash;
            who=Label(dialogueCard,"",34,Brass,DialogueTextBoxFor(false,false),true);
            dialogueScroll=new ScrollView(ScrollViewMode.Vertical){name="dialogue-scroll",horizontalScrollerVisibility=ScrollerVisibility.Hidden,
                verticalScrollerVisibility=ScrollerVisibility.Auto};
            dialogueCard.Add(dialogueScroll);
            Place(dialogueScroll,DialogueTextBoxFor(false,true));
            text=Label(dialogueScroll,"",46,Paper,null);
            text.style.whiteSpace=WhiteSpace.Normal;
            text.style.minWidth=0;
            text.style.maxWidth=Length.Percent(100);
            text.style.unityTextAlign=TextAnchor.UpperLeft;
            text.style.paddingRight=18;
            text.style.paddingTop=4;
            text.style.paddingBottom=8;
            lineEnd=Label(dialogueCard,"▾",28,Paper,new Rect(DialogueTextBoxFor(false,true).xMax-44,316,44,45),true,TextAnchor.MiddleCenter);

            aside=Box(stage,"monologue",new Rect(0,0,W,H));
            speechFrame=Box(aside,"billboard-frame",new Rect(0,0,640,142),Ink);
            Border(speechFrame,Line,1);
            Rule(speechFrame,1,0,638,2,Brass);
            var diamond=Box(speechFrame,"billboard-tail",new Rect(310,130,20,20),Ink);
            diamond.style.rotate=new Rotate(new Angle(45,AngleUnit.Degree));
            Border(diamond,Line,1);
            var top=Box(speechFrame,"billboard-face",new Rect(3,3,634,135),Ink);
            asideText=Label(top,"",31,Paper,new Rect(23,9,588,103),false,TextAnchor.MiddleLeft);
            asideText.style.whiteSpace=WhiteSpace.Normal;
            asideEnd=Label(top,"▾",22,Paper,new Rect(581,101,35,30),true,TextAnchor.MiddleCenter);


            prop=Box(stage,"inspection",new Rect(0,0,W,H));
            prop.pickingMode=PickingMode.Position;
            var p=inspectionCard=Box(prop,"inspection-layout",PropRect);
            itemImage=Picture(p,"prop-image",PropImageRect);
            itemImage.RegisterCallback<PointerDownEvent>(evt=>{
                if(evt.button!=0)return;
                if(shownRub!=null)
                {
                    if(TryFocusRub(evt.localPosition,Time.unscaledTimeAsDouble))evt.StopPropagation();
                    return;
                }
                if(shownDig==null){if(TryClickPropImage(evt.localPosition))evt.StopPropagation();return;}
                if(DigPointerDown(evt.pointerId,evt.localPosition,Time.unscaledTimeAsDouble))
                {
                    itemImage.CapturePointer(evt.pointerId);
                    evt.StopPropagation();
                }
            });
            itemImage.RegisterCallback<PointerMoveEvent>(evt=>{
                if(MoveFocusedRub(evt.localPosition,(evt.pressedButtons&1)!=0,Time.unscaledTimeAsDouble))
                {evt.StopPropagation();return;}
                if(DigPointerMove(evt.pointerId,evt.localPosition,Time.unscaledTimeAsDouble,(evt.pressedButtons&1)!=0))
                    evt.StopPropagation();
            });
            itemImage.RegisterCallback<PointerUpEvent>(evt=>{
                rubPointerPrimed=false;
                if(evt.button!=0||digPointer!=evt.pointerId)return;
                DigPointerUp(evt.pointerId,evt.localPosition,Time.unscaledTimeAsDouble);
                if(itemImage.HasPointerCapture(evt.pointerId))itemImage.ReleasePointer(evt.pointerId);
                evt.StopPropagation();
            });
            itemImage.RegisterCallback<PointerCaptureOutEvent>(evt=>{if(digPointer==evt.pointerId)ClearDigPress();});
            itemImage.RegisterCallback<PointerCancelEvent>(evt=>{if(digPointer==evt.pointerId)ClearDigPress();});
            itemImage.RegisterCallback<PointerLeaveEvent>(_=>rubPointerPrimed=false);
            for(int i=0;i<soilFlecks.Length;i++)
            {
                var size=6+(i*7)%13;
                var tint=i%2==0?new Color(.61f,.438f,.273f):new Color(.43f,.277f,.165f);
                soilFlecks[i]=Box(p,"soil-fleck",new Rect(0,0,size,size),tint);
                soilFlecks[i].style.rotate=new Rotate(new Angle(i*25,AngleUnit.Degree));
                Show(soilFlecks[i],false);
            }
            marketRubFx=Picture(stage,"market-rubbing-particles",new Rect());
            marketRubFx.pickingMode=PickingMode.Ignore;marketRubFx.scaleMode=ScaleMode.StretchToFill;
            marketRubRing=Box(stage,"market-rubbing-cursor-ring",new Rect(0,0,83.2f,83.2f));
            marketRubRing.generateVisualContent+=ctx=>PropPuzzleProgressRing.Draw(ctx.painter2D,new Vector2(41.6f,41.6f),32,
                marketRubProgress,9.6f,new Color(.10f,.075f,.052f,.95f),3.2f,new Color(.77f,.70f,.54f,.84f),6.4f,Brass);
            Show(marketRubFx,false);Show(marketRubRing,false);
            digRing=Box(stage,"excavation-cursor-ring",new Rect(0,0,180,180));
            digRing.generateVisualContent+=DrawDigRing;
            rubbingStrokeGauge=new AdventureTalismanSeal(regular){name="rubbing-drawn-strokes"};
            stage.Add(rubbingStrokeGauge);
            rubbingStrokeGauge.PresentGauge(default,-1f);
            Show(digRing,false);
            itemTitle=Label(p,"",40,Paper,new Rect(0,1036,1440,58),true,TextAnchor.MiddleCenter);
            itemDescription=Label(p,"",29,Muted,new Rect(0,1100,1440,92),false,TextAnchor.UpperCenter);
            itemDescription.style.whiteSpace=WhiteSpace.Normal;
            inspectionActions=Box(p,"inspection-actions",new Rect(0,1194,1440,74));
            Show(inspectionActions,false);
            propEscape=Label(root,"Esc  닫기",25,Muted,new Rect(W-206,H-84,150,44),true,TextAnchor.MiddleCenter);
            propEscape.name="inspection-escape-hint";
            propEscape.style.transformOrigin=new TransformOrigin(new Length(0),new Length(0),0);
            Show(propEscape,false);
            soulLayer=Box(stage,"soul-erasure",new Rect(0,0,W,H),new Color(.022f,.025f,.019f,.96f));
            soulLayer.pickingMode=PickingMode.Position;
            soulDrawing=Box(soulLayer,"soul-roots-and-clouds",new Rect(0,0,W,H));
            soulDrawing.generateVisualContent+=DrawSoulErasure;
            soulJar=Picture(soulLayer,"soul-jar",new Rect(W/2-242,H/2-242,484,484));
            soulHint=Label(soulLayer,"",33,Paper,new Rect(360,1264,1840,70),true,TextAnchor.MiddleCenter);
            soulLayer.RegisterCallback<PointerDownEvent>(evt=>{
                if(evt.button!=0)return;
                TryEraseSoulAt(new Vector2(evt.localPosition.x,evt.localPosition.y));evt.StopPropagation();
            });
            Show(soulLayer,false);
            ritualSeal=new AdventureTalismanSeal(regular);root.Add(ritualSeal);
            cinematicLayer=Box(root,"scene-cinematic",new Rect(0,0,W,H),Color.black);
            cinematicLayer.style.transformOrigin=new TransformOrigin(new Length(0),new Length(0),0);
            cinematicLayer.style.overflow=Overflow.Hidden;
            cinematicA=Picture(cinematicLayer,"cinematic-a",new Rect(0,0,W,H));
            cinematicB=Picture(cinematicLayer,"cinematic-b",new Rect(0,0,W,H));
            cinematicSubtitle=Label(cinematicLayer,"",52,Color.white,new Rect(214,1190,2132,118),true,TextAnchor.MiddleCenter);
            cinematicSubtitle.name="cinematic-subtitle";
            cinematicSubtitle.style.whiteSpace=WhiteSpace.Normal;
            cinematicSubtitle.style.textShadow=new TextShadow{offset=new Vector2(0,3),blurRadius=10,color=Color.black};
            Show(cinematicSubtitle,false);
            Show(cinematicLayer,false);
            cinematicEscape=Label(root,"Esc  건너뛰기",25,Muted,new Rect(W-194,H-74,150,44),true,TextAnchor.MiddleCenter);
            cinematicEscape.name="cinematic-escape-hint";
            cinematicEscape.style.transformOrigin=new TransformOrigin(new Length(0),new Length(0),0);
            Show(cinematicEscape,false);
            sceneDebug=Box(root,"scene-debug",new Rect(0,0,W,H));
            sceneDebug.style.transformOrigin=new TransformOrigin(new Length(0),new Length(0),0);
            sceneDebug.style.overflow=Overflow.Hidden;
            sceneStatus=Label(sceneDebug,"",26,Paper,new Rect(56,38,560,52),true);
            sceneStatus.name="scene-state";
            sceneStatus.style.backgroundColor=new Color(.08f,.09f,.085f,.88f);
            sceneStatus.style.paddingLeft=16;
            Border(sceneStatus,Line,1);
            Show(explore,true);Show(dialogue,false);Show(prop,false);Show(aside,false);Show(talk,false);
        }

        internal void RenderSceneStatus(float width,float height,string state,IReadOnlyList<ActiveMarker> markers)
        {
            var output=settings.targetTexture;
            var fit=ReferenceViewport(output?output.width:width,output?output.height:height);
            sceneDebug.style.left=fit.x;sceneDebug.style.top=fit.y;
            sceneDebug.style.scale=new Scale(Vector3.one*(fit.width/W));
            sceneStatus.text="씬 상태  "+(string.IsNullOrEmpty(state)?"미설정":state);
            var visible=0;
            foreach(var mark in markers)
            {
                var v=mark.viewport;
                if(v.z<=0f||v.x<0f||v.x>1f||v.y<0f||v.y>1f)continue;
                if(visible==markerLabels.Count)
                {
                    var l=Label(sceneDebug,"",23,Paper,null,true,TextAnchor.MiddleCenter);
                    l.name="active-interaction-marker";
                    l.style.backgroundColor=new Color(.05f,.065f,.055f,.88f);
                    l.style.overflow=Overflow.Hidden;
                    l.style.textOverflow=TextOverflow.Ellipsis;
                    l.style.whiteSpace=WhiteSpace.NoWrap;
                    markerLabels.Add(l);
                }
                var label=markerLabels[visible++];
                var name=mark.name??"프랍";
                label.text=mark.isPortal?"◇  포털 활성":"●  "+name+" 활성";
                label.style.color=mark.isPortal?Brass:new Color(.58f,.90f,.69f);
                Border(label,mark.isPortal?Brass:new Color(.36f,.62f,.43f),1);
                var rect=new Rect(Mathf.Clamp(v.x*W-145,0,W-290),Mathf.Clamp((1f-v.y)*H-58,100,H-50),290,42);
                Place(label,rect);
                Show(label,true);
            }
            for(int i=visible;i<markerLabels.Count;i++)Show(markerLabels[i],false);
        }
        static void Place(VisualElement el,Rect bounds)
        {
            el.style.position=Position.Absolute;
            el.style.left=bounds.x;el.style.top=bounds.y;el.style.width=bounds.width;el.style.height=bounds.height;
        }
        static void Border(VisualElement el,Color c,float n)
        {
            el.style.borderTopColor=el.style.borderBottomColor=el.style.borderLeftColor=el.style.borderRightColor=c;
            el.style.borderTopWidth=el.style.borderBottomWidth=el.style.borderLeftWidth=el.style.borderRightWidth=n;
        }
        static void Show(VisualElement el,bool visible)=>el.style.display=visible?DisplayStyle.Flex:DisplayStyle.None;
        static VisualElement Box(VisualElement parent,string name,Rect rect,Color? color=null)
        {
            var el=new VisualElement{name=name,pickingMode=PickingMode.Ignore};
            if(color.HasValue)el.style.backgroundColor=color.Value;
            Place(el,rect);parent.Add(el);return el;
        }
        static void Rule(VisualElement parent,float x,float y,float w,float h,Color c)=>Box(parent,"rule",new Rect(x,y,w,h),c);
        static void Key(Label key)
        {
            key.style.unityTextAlign=TextAnchor.MiddleCenter;
            Border(key,Line,1);
        }
        Label Label(VisualElement parent,string value,int size,Color color,Rect? rect,bool bold=false,
                    TextAnchor align=TextAnchor.MiddleLeft)
        {
            var el=new Label(value){pickingMode=PickingMode.Ignore,enableRichText=false};
            var font=bold?strong:regular;
            if(font)el.style.unityFont=font;
            el.style.fontSize=size;el.style.color=color;el.style.unityTextAlign=align;
            el.style.marginTop=el.style.marginBottom=el.style.marginLeft=el.style.marginRight=0;
            el.style.paddingTop=el.style.paddingBottom=el.style.paddingLeft=el.style.paddingRight=0;
            if(rect.HasValue)Place(el,rect.Value);
            parent.Add(el);return el;
        }
        static Image Picture(VisualElement parent,string name,Rect rect)
        {
            var element=new Image{name=name,scaleMode=ScaleMode.ScaleToFit,pickingMode=PickingMode.Ignore};
            Place(element,rect);parent.Add(element);return element;
        }
        void RenderInspectionActions(InspectionAction[] buttons,bool visible,float focus)
        {
            if(!ReferenceEquals(buttons,shownActions))
            {
                shownActions=buttons;
                inspectionActions.Clear();inspectionButtons.Clear();
                if(buttons!=null&&buttons.Length>0)
                {
                    const float gap=28;
                    float width=Mathf.Min(300,(1440-gap*(buttons.Length-1))/buttons.Length);
                    float start=(1440-(width*buttons.Length+gap*(buttons.Length-1)))*.5f;
                    for(int i=0;i<buttons.Length;i++)
                    {
                        var action=buttons[i];
                        inspectionButtons.Add(InspectionButton(inspectionActions,"inspection-"+action.id,action.label,
                            new Rect(start+i*(width+gap),0,width,64),()=>{if(action.Available)action.invoke();}));
                    }
                }
            }
            var shown=buttons?.Count(b=>b.visible())??0;
            Show(inspectionActions,visible&&shown>0);
            const float spacing=28;
            float widthNow=shown>0?Mathf.Min(300,(1440-spacing*(shown-1))/shown):0;
            float left=(1440-(widthNow*shown+spacing*(shown-1)))*.5f;
            inspectionActions.style.opacity=1-focus;
            for(int i=0;i<inspectionButtons.Count;i++)
            {
                bool present=buttons[i].visible();
                Show(inspectionButtons[i],present);
                if(present){Place(inspectionButtons[i],new Rect(left,0,widthNow,64));left+=widthNow+spacing;}
                bool enabled=focus<.01f&&present&&buttons[i].enabled();
                inspectionButtons[i].SetEnabled(enabled);
                inspectionButtons[i].style.opacity=enabled?1f:.45f;
            }
        }
        internal static Rect InspectionArt(float focus)
        {
            var start=PropImageRect;
            var size=start.size*1.2f;
            var end=new Rect(new Vector2(W,H)*.5f-PropRect.position-size*.5f,size);
            return new Rect(Vector2.Lerp(start.position,end.position,focus),Vector2.Lerp(start.size,end.size,focus));
        }
        Button InspectionButton(VisualElement parent,string name,string text,Rect position,Action click)
        {
            var button=new Button(click){name=name,text=text,focusable=false};
            InspectionPointerInput.AllowSprintModifier(button.clickable);
            Place(button,position);button.style.fontSize=28;button.style.color=Paper;
            if(strong)button.style.unityFont=strong;
            button.style.backgroundColor=Dark;Border(button,Line,1);
            parent.Add(button);
            return button;
        }
        static void Click(VisualElement el,Action action)
        {
            el.pickingMode=PickingMode.Position;
            var baseColor=el.style.backgroundColor.value;
            el.RegisterCallback<PointerEnterEvent>(_=>el.style.backgroundColor=new Color(.22f,.166f,.10f,.98f));
            el.RegisterCallback<PointerLeaveEvent>(_=>el.style.backgroundColor=baseColor);
            el.AddManipulator(new Clickable(action));
        }
        static Texture2D BuildDialogueWash()
        {
            const int w=96,h=48;
            var tex=new Texture2D(w,h,TextureFormat.RGBA32,false){name="Soft reading background",wrapMode=TextureWrapMode.Clamp,filterMode=FilterMode.Bilinear};
            var data=new Color32[w*h];
            for(int y=0;y<h;y++)for(int x=0;x<w;x++)
            {
                float u=x/(w-1f),v=y/(h-1f);
                var hx=Mathf.SmoothStep(0,1,Mathf.Clamp01(Mathf.Min(u,1-u)*7));
                var vy=Mathf.SmoothStep(0,1,Mathf.Clamp01(Mathf.Min(v,1-v)*4));
                data[y*w+x]=new Color32(13,10,9,(byte)(204*hx*vy));
            }
            tex.SetPixels32(data);tex.Apply(false,true);return tex;
        }

        internal static float PropGradientAlpha(float normalizedX,float normalizedY)
        {
            float x=Mathf.Clamp01(normalizedX),y=Mathf.Clamp01(normalizedY);
            // Keep the prop and its caption under the same dense tint. Reveal a little
            // of the world toward the perimeter without fading the tint to clear.
            float sideFeather=Mathf.SmoothStep(0f,1f,(Mathf.Abs(2f*x-1f)-.48f)/.52f);
            float verticalFeather=Mathf.SmoothStep(0f,1f,(Mathf.Abs(2f*y-1f)-.81f)/.19f);
            return .98f-.15f*sideFeather-.09f*verticalFeather*(1f-.70f*sideFeather);
        }
        static Texture2D BuildPropGradient()
        {
            const int w=256,h=72;
            var pixels=new Color32[w*h];
            for(int y=0;y<h;y++)for(int x=0;x<w;x++)
                pixels[y*w+x]=new Color32(14,12,11,(byte)Mathf.RoundToInt(255f*PropGradientAlpha(x/(float)(w-1),y/(float)(h-1))));
            var image=new Texture2D(w,h,TextureFormat.RGBA32,false){name="Prop inspection · feathered dark veil",
                wrapMode=TextureWrapMode.Clamp,filterMode=FilterMode.Bilinear};
            image.SetPixels32(pixels);image.Apply(false,true);
            return image;
        }

        internal static Rect PortraitImageBounds(float imageWidth,float imageHeight)
        {
            // Resize uniformly and clip at the crop line, not at the image's feet.
            var scale=Mathf.Min(PortraitRect.width/imageWidth,PortraitRect.height/(imageHeight*PortraitCropBottom));
            var width=imageWidth*scale;
            var height=imageHeight*scale;
            return new Rect((PortraitRect.width-width)*.5f,PortraitRect.height-height*PortraitCropBottom,width,height);
        }
        void SetPortrait(Texture image)
        {
            if(previousPortrait==image)return;
            previousPortrait=image;
            portrait.image=image;
            if(image)
            {
                portrait.scaleMode=ScaleMode.StretchToFill;
                Place(portrait,PortraitImageBounds(image.width,image.height));
            }
        }
        bool TryClickPropImage(Vector2 local)
        {
            if(itemImage.pickingMode!=PickingMode.Position||!(itemImage.image is Texture image))return false;
            var fit=FitImage(new Rect(Vector2.zero,PropImageRect.size),image.width,image.height);
            if(!fit.Contains(local))return false;
            return prepareRitual();
        }

        bool TryFocusRub(Vector2 point,double now)
        {
            if(shownRub==null||!RubInside(point))return false;
            if(!rubFocused&&!rubDone){rubFocused=true;rubStarted=now;}
            else if(rubFocused&&!rubDone&&now-rubStarted>=PropZoomSeconds)
            {rubLastPoint=point;rubAt=now;rubPointerPrimed=true;}
            return true;
        }

        bool MoveFocusedRub(Vector2 point,bool pressed,double now)
        {
            if(shownRub==null||!rubFocused||rubDone)return false;
            var eligible=now-rubStarted>=PropZoomSeconds&&RubInside(point)&&(pressed||shownRub.FreePointer);
            if(eligible&&rubPointerPrimed)
            {
                focusedRubSampled|=focusedRub.Sample(FocusedRubSettings,pressed,true,(point-rubLastPoint).magnitude,now-rubAt);
                digRingPoint=stage.WorldToLocal(itemImage.LocalToWorld(point));
                if((point-rubLastPoint).sqrMagnitude>=1)PlayRubbingProgress(shownRub.effects,digRingPoint,now);
                if(focusedRub.Progress(FocusedRubSettings)>=1f)
                {
                    rubDone=true;
                    var image=itemImage.image;
                    var frame=FitImage(new Rect(Vector2.zero,itemImage.layout.size),image.width,image.height);
                    frame.position=stage.WorldToLocal(itemImage.LocalToWorld(frame.position));
                    rubDispatchAt=now+(PlayRubbingEffects(shownRub.completion,frame)?.70:shownRub.DrawnStrokes?.16:0);
                }
            }
            rubPointerPrimed=eligible;rubAt=now;rubLastPoint=point;
            return true;
        }

        void PrepareRubbingEffects()
        {
            if(focusedEffects)return;
            var fx=new GameObject("Inspection rubbing 3D particles");
            fx.transform.SetParent(Document.transform,false);
            focusedEffectImage=Picture(stage,"rubbing-3d-particles",new Rect());
            focusedEffectImage.pickingMode=PickingMode.Ignore;
            focusedEffects=fx.AddComponent<BinariClothMarketView>();
            focusedEffects.UseForRubbingEffects(focusedEffectImage);
        }
        internal void PlayRubbingProgress(InspectionRubbingEffect[] effects,Vector2 point,double now)
        {
            if(now-lastRubParticles<.043)return;
            foreach(var effect in effects??Array.Empty<InspectionRubbingEffect>())
            {
                if(effect?.type!="particles")continue;
                PrepareRubbingEffects();
                focusedEffects.PlayRubbingProgress(point,effect.preset=="rough");
                lastRubParticles=now;
                return;
            }
        }
        internal void PlayRubbingProgressAtPointer(InspectionRubbingEffect[] effects,double now)
        {
            if(effects==null||effects.Length==0)return;
            var fit=ReferenceViewport(Screen.width,Screen.height);
            if(fit.width<=0||fit.height<=0)return;
            var pointer=Input.mousePosition;
            PlayRubbingProgress(effects,new Vector2((pointer.x-fit.x)/fit.width*W,(fit.yMax-pointer.y)/fit.height*H),now);
        }
        internal bool PlayRubbingEffects(InspectionRubbingEffect[] effects,Rect frame)
        {
            foreach(var effect in effects??Array.Empty<InspectionRubbingEffect>())
            {
                if(effect?.type!="particles")continue;
                PrepareRubbingEffects();
                focusedEffects.PlayRubbingCompletion(frame,effect.preset=="rough");
                return true;
            }
            return false;
        }
        float ritualRingProgress=-1;
        internal void SetRitualRubRing(float fraction)=>ritualRingProgress=fraction;
        InspectionRubbingPlan digOptions;

        bool RubInside(Vector2 point)=>itemImage.image is Texture image&&
            FitImage(new Rect(Vector2.zero,itemImage.layout.size),image.width,image.height).Contains(point);
        Rect DigArtRect(double now)
        {
            if(!digZoomed)return PropImageRect;
            var z=Mathf.SmoothStep(0,1,(float)((now-digZoomAt)/PropZoomSeconds));
            return new Rect(Vector2.Lerp(PropImageRect.position,DigZoomRect.position,z),Vector2.Lerp(PropImageRect.size,DigZoomRect.size,z));
        }

        bool DigPointerDown(int id,Vector2 local,double now)
        {
            if(shownDig==null||shownDig.Revealed||digPointer>=0||!(itemImage.image is Texture img))return false;
            if(digZoomed&&now-digZoomAt<PropZoomSeconds)return false;
            var fit=FitImage(new Rect(Vector2.zero,DigArtRect(now).size),img.width,img.height);
            if(!fit.Contains(local))return false;
            digPointer=id;digLastPoint=local;digLastMove=now;digRubbing.ResetInput();
            if(digZoomed){digRingShown=true;digRingPoint=stage.WorldToLocal(itemImage.LocalToWorld(local));}
            return true;
        }

        bool DigPointerMove(int id,Vector2 local,double now,bool pressed)
        {
            if(!digZoomed||shownDig==null||shownDig.Revealed||!(itemImage.image is Texture img))return false;
            if(digRingShown)digRingPoint=stage.WorldToLocal(itemImage.LocalToWorld(local));
            if(digOptions?.FreePointer==true&&digPointer<0)
            {
                if(!RubInside(local))return false;
                digPointer=id;digLastPoint=local;digLastMove=now;digRingShown=true;
                return true;
            }
            if(id!=digPointer)return false;
            if(!pressed&&digOptions?.FreePointer!=true)
            {
                ClearDigPress();if(itemImage.HasPointerCapture(id))itemImage.ReleasePointer(id);
                return false;
            }
            var fit=FitImage(new Rect(Vector2.zero,DigZoomRect.size),img.width,img.height);
            if((local-digLastPoint).sqrMagnitude<1)return true;
            double elapsed=now-digLastMove;
            if(fit.Contains(local)&&fit.Contains(digLastPoint))
                PlayRubbingProgress(digOptions?.effects,stage.WorldToLocal(itemImage.LocalToWorld(local)),now);
            var settings=RubbingSettings.Work(Math.Max(DigInterval,shownDig.ScoopSeconds),DigSampleLimit);
            if(digRubbing.Sample(settings,pressed||digOptions?.FreePointer==true,fit.Contains(local)&&fit.Contains(digLastPoint),0,elapsed,
                workAvailable:!shownDig.IsScooping)&&digRubbing.Finished==RubFinished.ReportWork)
                digAt(new Vector2((local.x-fit.x)/fit.width,(local.y-fit.y)/fit.height),now);
            digLastPoint=local;digLastMove=now;
            return true;
        }

        void DigPointerUp(int id,Vector2 local,double now)
        {
            if(id!=digPointer)return;
            if(!digZoomed&&(local-digLastPoint).sqrMagnitude<64)
            {digZoomed=true;digZoomAt=now;}
            ClearDigPress();
        }
        void ClearDigPress(){digPointer=-1;digRubbing.ResetInput();}
        void ResetDigFocus()
        {
            int id=digPointer;ClearDigPress();
            if(id>=0&&itemImage.HasPointerCapture(id))itemImage.ReleasePointer(id);
            digZoomed=digRingShown=false;digCompleteAt=-1;Show(digRing,false);
        }

        void DrawDigRing(MeshGenerationContext context)
        {
            var p=context.painter2D;var c=new Vector2(90,90);
            p.lineCap=LineCap.Round;
            PropPuzzleProgressRing.Draw(p,c,28,digRingProgress,9,new Color(.11f,.08f,.055f,.96f),0,default,5,Brass);
            if(shownRub!=null||digOptions!=null||ritualRingProgress>=0)return;
            for(int i=0;i<(digBurst>0?16:7);i++)
            {
                var theta=2.4f*i;var dir=new Vector2(Mathf.Cos(theta),Mathf.Sin(theta));
                float radius=digBurst>0?5+digBurst*(35+i%6*7):3+Mathf.Repeat(digRingTime*5+i*.21f,1)*12;
                var pos=c+dir*radius;float fade=digBurst>0?1-digBurst:.55f;
                var tint=i%2==0?new Color(.90f,.68f,.42f,fade):new Color(.69f,.42f,.23f,fade);
                SoulDot(p,pos,1.8f+i%3,tint);
            }
        }

        internal static Rect FitImage(Rect bounds,float imageWidth,float imageHeight)
        {
            var scale=Mathf.Min(bounds.width/imageWidth,bounds.height/imageHeight);
            var size=new Vector2(imageWidth*scale,imageHeight*scale);
            return new Rect(bounds.center-size*.5f,size);
        }

        internal static Rect ReferenceViewport(float width,float height)
        {
            float scale=Mathf.Min(width/W,height/H);
            var w=W*scale;var h=H*scale;
            return new Rect((width-w)*.5f,(height-h)*.5f,w,h);
        }
        internal static Rect BillboardAt(Vector2 viewport,float height=142)
        {
            float x=Mathf.Clamp(viewport.x*W-320,44,W-684);
            float y=Mathf.Clamp((1-viewport.y)*H-height-42,52,H-height-104);
            return new Rect(x,y,640,height);
        }
        internal void RenderSceneIntro(float darkness,bool inputLocked,bool fOnly)
        {
            Show(introCurtain,darkness>0f);
            introCurtain.style.opacity=darkness;
            rules.text=fOnly?"F  상호작용":inputLocked?"":"WASD  이동     ·     F  상호작용";
            Show(rules,!inputLocked||fOnly);
        }
        internal void TrackRitualPointer(bool active)=>ritualSeal.TrackPointer(active);
        internal void ResetRitualPointer()=>ritualSeal.ResetPointer();
        internal float TakeRitualMousePath()=>ritualSeal.TakeMousePath();
        internal static int SoulAt(Vector2 point,AdventurePlayContent.SoulErasureConfig config)
        {
            for(int i=0;i<config.nodes.Length;i++)
            {
                var node=config.nodes[i];
                if((point-new Vector2(node.x,node.y)).sqrMagnitude<=node.radius*node.radius)return i;
            }
            return -1;
        }
        internal bool TryEraseSoulAt(Vector2 point)=>
            soulLayer.style.display==DisplayStyle.Flex&&eraseSoul(point);

        internal void RenderSoulErasure(AdventurePlayContent.SoulErasureConfig config,float[] progress,Texture intact,Texture cracked,float crack)
        {
            Show(soulLayer,config!=null);
            soulConfig=config;
            soulErased=progress;
            if(config==null){soulJar.image=null;return;}
            float side=config.subjectSize;
            soulJar.style.left=(W-side)*.5f;
            soulJar.style.top=(H-side)*.5f;
            soulJar.style.width=side;
            soulJar.style.height=side;
            soulJar.image=cracked?cracked:intact;
            soulTime=Time.unscaledTime;
            soulCrack=crack;
            float jolt=crack>=0&&crack<.25f?Mathf.Sin(crack*152f)*14f*(1f-crack*4f):0f;
            soulJar.style.translate=new Translate(jolt,0);
            soulHint.text=crack>=0?config.completeHint:config.activeHint;
            soulDrawing.MarkDirtyRepaint();
        }

        static void SoulStroke(Painter2D p,Vector2[] points,float portion,Color tint,float width)
        {
            if(portion<=0)return;
            p.lineWidth=width;p.strokeColor=tint;p.lineCap=LineCap.Round;p.lineJoin=LineJoin.Round;
            p.BeginPath();p.MoveTo(points[0]);
            // Catmull–Rom follows the root through its bends, without straight joint segments.
            const int steps=7;
            float limit=portion*(points.Length-1);
            for(int step=1;step<=Mathf.CeilToInt(limit*steps);step++)
            {
                float pos=Mathf.Min(limit,(float)step/steps);
                int i=Mathf.Min(points.Length-2,(int)pos);
                float t=pos-i, t2=t*t, t3=t2*t;
                var a=points[Mathf.Max(0,i-1)];var b=points[i];var c=points[i+1];
                var d=points[Mathf.Min(points.Length-1,i+2)];
                p.LineTo(.5f*(2*b+(-a+c)*t+(2*a-5*b+4*c-d)*t2+(-a+3*b-3*c+d)*t3));
            }
            p.Stroke();
        }

        static void SoulDot(Painter2D p,Vector2 center,float radius,Color tint)
        {
            if(radius<=0||tint.a<=0)return;
            p.fillColor=tint;p.BeginPath();p.Arc(center,radius,0,360);p.Fill();
        }

        void DrawSoulErasure(MeshGenerationContext ctx)
        {
            var p=ctx.painter2D;
            if(soulConfig==null)return;
            for(int i=0;i<soulConfig.nodes.Length;i++)
            {
                float remain=1f-soulErased[i];
                if(remain<=0)continue;
                var node=soulConfig.nodes[i];
                var orb=new Vector2(node.x,node.y);
                var dir=(orb-SoulCenter).normalized;
                var side=new Vector2(-dir.y,dir.x);
                var root=new[]{SoulCenter+dir*82,Vector2.Lerp(SoulCenter,orb,.40f)+side*(i%2==0?25:-25),
                    Vector2.Lerp(SoulCenter,orb,.60f)+side*(i%2==0?-28:37),Vector2.Lerp(SoulCenter,orb,.74f)+side*(i<2?18:-12),
                    Vector2.Lerp(SoulCenter,orb,.88f)-side*9,orb};
                SoulStroke(p,root,remain,new Color(.074f,.056f,.035f,.90f),23);
                SoulStroke(p,root,remain,new Color(.51f,.388f,.226f,.86f),11);
                SoulStroke(p,root,remain,new Color(.80f,.67f,.42f,.76f),3);
                for(int branch=1;branch<=3;branch++)
                {
                    var start=root[branch];float sign=(branch+i)%2==0?1:-1;
                    var twig=new[]{start,start+dir*19+side*sign*27,start+dir*44+side*sign*49,start+dir*78+side*sign*64};
                    SoulStroke(p,twig,Mathf.Clamp01((remain-branch/5f)*5f),new Color(.60f,.47f,.30f,.61f),4.5f-branch*.7f);
                }
                var pulse=1f+.055f*Mathf.Sin(soulTime*2.2f+i*1.5f);
                float vanish=Mathf.Clamp01(remain*2.7f), opacity=vanish*vanish;
                for(int layer=5;layer>=1;layer--)
                    SoulDot(p,orb,18+15*layer,new Color(.66f,.78f,.59f,(.04f+.02f*(5-layer))*opacity));
                for(int wisp=0;wisp<7;wisp++)
                {
                    float a=wisp*2.41f+i+.15f*Mathf.Sin(soulTime*.9f+i);
                    var v=new Vector2(Mathf.Cos(a),Mathf.Sin(a));
                    var at=orb+v*((24+wisp*4)*pulse)+(1-remain)*v*(18+wisp*10);
                    SoulDot(p,at,(30-wisp*1.35f)*pulse*(.55f+.45f*vanish),new Color(.62f,.73f,.56f,.22f*opacity));
                }
                SoulDot(p,orb,26*pulse*vanish,new Color(.88f,.91f,.72f,.88f*opacity));
                SoulDot(p,orb-new Vector2(5,4),14*pulse*vanish,new Color(1,.98f,.8f,.92f*opacity));
            }
            if(soulCrack>=0&&soulCrack<.8f)
            {
                for(int i=0;i<19;i++)
                {
                    var dir=new Vector2(Mathf.Cos(i*2.39f),Mathf.Sin(i*2.39f));
                    float t=soulCrack/.8f;
                    var dot=SoulCenter+dir*(60f+t*(100f+(i*37)%165))-Vector2.up*(t*19f);
                    SoulDot(p,dot,(2+(i*7)%7)*(1-t),new Color(.94f,.76f,.47f,(1-t)*.86f));
                }
            }
        }
        internal void RenderCinematic(float width,float height,bool showing,Texture first,Texture next,
            float push,float nextPush,float mix,float opacity,string subtitle,float subtitleOpacity,float hintOpacity=1f)
        {
            Show(cinematicLayer,showing);
            Show(cinematicEscape,showing&&hintOpacity>0f);
            if(!showing){cinematicA.image=null;cinematicB.image=null;return;}
            var output=settings.targetTexture;
            var frame=ReferenceViewport(output?output.width:width,output?output.height:height);
            cinematicLayer.style.left=frame.x;cinematicLayer.style.top=frame.y;
            cinematicLayer.style.scale=new Scale(Vector3.one*(frame.width/W));
            PlaceCornerHint(cinematicEscape,output?output.width:width,output?output.height:height,frame.width/W);
            cinematicEscape.style.opacity=hintOpacity;
            SetShot(cinematicA,first,push,opacity);
            SetShot(cinematicB,next,nextPush,opacity*mix);
            cinematicSubtitle.text=subtitle??"";
            cinematicSubtitle.style.opacity=subtitleOpacity;
            Show(cinematicSubtitle,!string.IsNullOrEmpty(subtitle)&&subtitleOpacity>0);
        }
        static void SetShot(Image image,Texture texture,float push,float opacity)
        {
            image.image=texture;image.scaleMode=ScaleMode.ScaleToFit;
            Show(image,texture!=null);
            image.style.opacity=opacity;
            image.style.scale=new Scale(Vector3.one*(1f+push));
        }
        internal void RenderRitual(float width,float height,float drawn,float activation,float burn,float darkness,float now,Texture source,float visibility,string hint,float preparedScale=0f,bool zoomRequested=false)
        {
            var output=settings.targetTexture;
            bool zoomEnabled=source&&preparedScale>0f;
            if(!zoomEnabled){propZoom=0f;propZoomTime=-1f;}
            else
            {
                float elapsed=propZoomTime<0f?0f:Mathf.Max(0f,now-propZoomTime);
                propZoomTime=Mathf.Max(now,propZoomTime);
                propZoom=Mathf.MoveTowards(propZoom,zoomRequested?1f:0f,elapsed/PropZoomSeconds);
            }
            propZoomVisual=zoomEnabled&&(zoomRequested||propZoom>0f);
            float eased=Mathf.SmoothStep(0,1,propZoom);
            Rect? propBounds=null;
            if(propZoomVisual)
            {
                var start=new Rect(PropRect.position+PropImageRect.position,PropImageRect.size);
                float end=PropCanvasSize*preparedScale;
                var size=Vector2.Lerp(start.size,Vector2.one*end,eased);
                var center=Vector2.Lerp(start.center,new Vector2(W,H)*.5f,eased);
                propBounds=new Rect(center-size*.5f,size);
            }
            ritualSeal.Present(ReferenceViewport(output?output.width:width,output?output.height:height),drawn,activation,burn,darkness,now,source,visibility,hint,propBounds,eased);
        }
        static void PlaceCornerHint(Label label,float width,float height,float scale)
        {
            Place(label,new Rect(width-194*scale,height-74*scale,150,44));
            label.style.scale=new Scale(Vector3.one*scale);
        }

        internal void Render(float width,float height,bool hidden,bool nearTalk,Vector3 talkPos,
            string talkName,Texture portraitImage,string speaker,string copy,string revealed,bool revealComplete,int index,bool billboard,Vector2 anchor,
            Texture propImage,string title,bool rightSide,AdventureDigState dig,string popupInputStatus=null,bool canPrepareRitual=false,bool suppressDetail=false,float billboardOpacity=1f,bool autoBillboard=false,string description=null,string emotionKeyword=null,InspectionExtension extension=default,bool dialogueOverInspection=false,InspectionRubbingPlan rub=null,Action onRubCompleted=null,InspectionRubbingPlan excavationOptions=null)
        {
            var output=settings.targetTexture;
            var fit=ReferenceViewport(output?output.width:width,output?output.height:height);
            stage.style.left=fit.x;stage.style.top=fit.y;stage.style.scale=new Scale(new Vector3(fit.width/W,fit.width/W,1));
            Show(stage,!hidden);
            bool extended=extension.image;
            if(extended){propImage=extension.image;title=extension.title;description=extension.description;}
            bool hasProp=propImage, overInspection=dialogueOverInspection&&hasProp&&index>=0;
            bool speaking=index>=0&&(overInspection||!hasProp&&!extension.blocksWorld);
            if(overInspection&&stage.IndexOf(dialogue)<stage.IndexOf(prop)){dialogue.BringToFront();aside.BringToFront();}
            else if(!overInspection&&stage.IndexOf(dialogue)>stage.IndexOf(prop)){dialogue.PlaceBehind(prop);aside.PlaceBehind(prop);}
            bool showDetail=!hidden&&hasProp&&(!suppressDetail||propZoomVisual&&propZoom<1f);
            Show(prop,showDetail);Show(propBackdrop,showDetail);
            PresentMarketRubbing(extension.tactile,showDetail&&extended);
            Show(propEscape,showDetail&&(extension.escape?.Available??!extended));
            if(overInspection)Show(propEscape,false);
            propEscape.text=extension.escape!=null?"Esc  "+extension.escape.label:"Esc  닫기";
            RenderInspectionActions(extension.actions,showDetail&&!overInspection,extension.focus);
            var nextRub=showDetail?rub:null;
            if(nextRub!=shownRub){rubDone=false;CancelFocusedRub();shownRub=nextRub;}
            if(shownRub!=null&&rubFocused&&!rubDone&&!focusedRubSampled)
                focusedRub.Idle(FocusedRubSettings,Time.unscaledDeltaTime);
            focusedRubSampled=false;
            rubCompleted=onRubCompleted;
            digOptions=excavationOptions;
            var nextDig=showDetail&&shownRub==null?dig:null;
            if(nextDig!=shownDig){ResetDigFocus();shownDig=nextDig;}
            if(nextDig==null)Place(itemImage,PropImageRect);

            if(showDetail)
            {
                var fullWidth=output?output.width:width;
                var fullHeight=output?output.height:height;
                var uiScale=fit.width/W;
                Place(propBackdrop,new Rect(0,0,fullWidth,fullHeight));
                PlaceCornerHint(propEscape,fullWidth,fullHeight,uiScale);
            }
            Show(dialogue,speaking&&!billboard);Show(aside,speaking&&billboard);
            aside.style.opacity=Mathf.Clamp01(billboardOpacity);
            Show(explore,!speaking&&!hasProp&&!extension.blocksWorld);
            if(!hasProp){visibleInspection=null;rubbingStrokeGauge.PresentGauge(default,-1f);}
            if(!showDetail)Show(digRing,false);
            float brushProgress=-1;
            if(ritualRingProgress>=0)
            {
                var mouse=Input.mousePosition;
                var pointer=new Vector2((mouse.x-fit.x)/fit.width*W,(fit.yMax-mouse.y)/fit.height*H);
                digRingProgress=ritualRingProgress;
                Show(digRing,true);Place(digRing,new Rect(pointer-new Vector2(90,90),new Vector2(180,180)));
                digRing.MarkDirtyRepaint();
            }
            if(hasProp)
            {
                double now=Time.unscaledTimeAsDouble;
                if(visibleInspection!=propImage){visibleInspection=propImage;popupStarted=now;}
                float t=Mathf.Clamp01((float)((now-popupStarted)/PopupOpenSeconds));
                float settle=1-Mathf.Pow(1-t,3);
                float opacity=Mathf.SmoothStep(0,1,Mathf.Clamp01(t*1.25f))*(1f-Mathf.SmoothStep(0,1,propZoom));
                float digZoom=digZoomed&&shownDig!=null?Mathf.SmoothStep(0,1,(float)((now-digZoomAt)/PropZoomSeconds)):0;
                if(rubDispatchAt>=0&&now>=rubDispatchAt)
                {
                    rubDispatchAt=-1;rubFocused=false;rubCompleted?.Invoke();
                }
                if(rubFocused)digZoom=Mathf.SmoothStep(0,1,(float)((now-rubStarted)/PropZoomSeconds));
                prop.style.opacity=opacity;
                float inspectionFocus=extended?extension.focus:0f;
                propBackdrop.style.opacity=opacity*(1-Mathf.Max(digZoom,inspectionFocus));
                propEscape.style.opacity=opacity;
                Place(itemImage,rubFocused?new Rect(Vector2.Lerp(PropImageRect.position,DigZoomRect.position,digZoom),
                    Vector2.Lerp(PropImageRect.size,DigZoomRect.size,digZoom)):DigArtRect(now));
                if(digZoomed&&shownDig!=null&&dig.Revealed)
                {
                    if(digCompleteAt<0)
                    {
                        digCompleteAt=now;
                        var area=DigArtRect(now);area.position+=PropRect.position;
                        PlayRubbingEffects(digOptions?.completion,area);
                    }
                    float finishAge=(float)(now-digCompleteAt);
                    if(finishAge>=DigFxSeconds){ResetDigFocus();Place(itemImage,PropImageRect);digZoom=0;}
                }
                bool ring=digZoomed&&digRingShown&&shownDig!=null&&(digOptions?.CursorRing??true);
                bool rubRing=rubFocused&&rubPointerPrimed&&shownRub?.CursorRing==true;
                if(rubFocused&&shownRub?.DrawnStrokes==true)brushProgress=focusedRub.Progress(FocusedRubSettings);
                else if(digZoomed&&shownDig!=null&&digOptions?.DrawnStrokes==true)brushProgress=dig.Progress;
                Show(digRing,ring||rubRing||ritualRingProgress>=0);
                if(rubRing)
                {
                    digRingProgress=focusedRub.Progress(FocusedRubSettings);
                    Place(digRing,new Rect(digRingPoint-new Vector2(90,90),new Vector2(180,180)));
                    digRing.MarkDirtyRepaint();
                }
                rubbingStrokeGauge.PresentGauge(new Rect(W*.73f,H*.35f,W*.19f,H*.33f),brushProgress);
                if(ring)
                {
                    digRubbing.ReportWork(dig.Progress);
                    digRingProgress=digRubbing.Progress(RubbingSettings.Work(dig.ScoopSeconds,DigSampleLimit));digRingTime=(float)now;
                    digBurst=digCompleteAt>=0?Mathf.Clamp((float)(now-digCompleteAt)/DigFxSeconds,.001f,1):0;
                    Place(digRing,new Rect(digRingPoint-new Vector2(90,90),new Vector2(180,180)));
                    digRing.MarkDirtyRepaint();
                }
                inspectionCard.style.top=PropRect.y+(extended?0:(1-settle)*10f);
                if(extended)Place(itemImage,InspectionArt(inspectionFocus));
                itemTitle.text=dig?.Revealed==true?dig.DiscoveryLabel:title;
                itemTitle.style.opacity=itemDescription.style.opacity=1-Mathf.Max(digZoom,inspectionFocus);
                itemDescription.text=dig?.Revealed==true?"흙 아래에서 오랫동안 잠들어 있었다.":
                    dig!=null&&string.IsNullOrWhiteSpace(description)?"흙을 클릭해 가까이 살펴보세요.":description??"";
                itemImage.image=digZoomed&&shownDig!=null?dig.Image:propImage;
                itemImage.style.opacity=propZoomVisual?0f:1f;
                itemImage.pickingMode=!propZoomVisual&&(dig!=null&&!dig.Revealed||canPrepareRitual||shownRub!=null&&!rubDone)?PickingMode.Position:PickingMode.Ignore;
                var age=dig==null?99f:(float)(Time.unscaledTimeAsDouble-dig.LastHitAt);
                var rendered=itemImage.image;
                var fitted=FitImage(DigArtRect(now),rendered.width,rendered.height);
                for(int i=0;i<soilFlecks.Length;i++)
                {
                    var fleck=soilFlecks[i];bool live=age>=0&&age<.44f;
                    Show(fleck,live);if(!live)continue;
                    float theta=i*2.4f,speed=155+(i*19)%95;
                    var pos=fitted.position+Vector2.Scale(fitted.size,dig.LastHit);
                    fleck.style.left=pos.x+Mathf.Cos(theta)*age*speed;
                    fleck.style.top=pos.y-Mathf.Abs(Mathf.Sin(theta))*age*speed+280*age*age;
                    fleck.style.opacity=1-age/.44f;
                }
                return;
            }
            if(speaking)
            {
                // The prototype shows the raw runtime lookup key for verification.
                var tag=string.IsNullOrEmpty(emotionKeyword)?null:$"[감정: {emotionKeyword}]";
                if(billboard)
                {
                    var display=tag==null?revealed:tag+" "+revealed;
                    if(asideText.text!=display)asideText.text=display;
                    if(previousBillboardLine!=index)
                    {
                        var measured=asideText.MeasureTextSize(copy,588,VisualElement.MeasureMode.AtMost,0,VisualElement.MeasureMode.Undefined);
                        var textHeight=float.IsFinite(measured.y)?Mathf.Max(55,measured.y):80;
                        billboardHeight=Mathf.Clamp(textHeight+48,132,340);
                        previousBillboardLine=index;
                    }
                    float heightBox=billboardHeight;
                    var rect=BillboardAt(anchor,heightBox);
                    Place(speechFrame,rect);
                    speechFrame[1].style.left=Mathf.Clamp(anchor.x*W-rect.x-10,24,596);
                    speechFrame[1].style.top=heightBox-12;
                    speechFrame[2].style.height=heightBox-7;
                    asideText.style.height=heightBox-33;
                    asideEnd.style.top=heightBox-32;
                    asideEnd.style.visibility=revealComplete&&!autoBillboard?Visibility.Visible:Visibility.Hidden;
                }
                else
                {
                    SetPortrait(portraitImage);who.text=tag==null?speaker:speaker+"  "+tag;
                    if(previousRight!=rightSide)
                    {
                        Place(portraitGroup,PortraitRectFor(rightSide));
                        Place(dialogueCard,DialogueRectFor(rightSide));
                        Place(who,DialogueTextBoxFor(rightSide,false));
                        var bodyBox=DialogueTextBoxFor(rightSide,true);
                        Place(dialogueScroll,bodyBox);
                        lineEnd.style.left=bodyBox.xMax-44;
                        previousRight=rightSide;
                    }
                    if(previousLine!=index){dialogueScroll.scrollOffset=Vector2.zero;previousLine=index;}
                    if(text.text!=revealed)text.text=revealed;
                    float bodyHeight=float.IsFinite(text.layout.height)?text.layout.height:50;
                    lineEnd.style.top=96+Mathf.Clamp(bodyHeight+15,70,282);
                    lineEnd.style.visibility=revealComplete&&bodyHeight-dialogueScroll.scrollOffset.y<=277
                        ?Visibility.Visible:Visibility.Hidden;
                }
                return;
            }
            previousLine=-1;previousBillboardLine=-1;
            bool showTalk=nearTalk&&talkPos.z>0&&talkPos.x>=0&&talkPos.x<=1&&talkPos.y>=0&&talkPos.y<=1;
            Show(talk,showTalk);
            if(showTalk)
            {
                talkLabel.text=talkName;
                talk.style.left=Mathf.Clamp(talkPos.x*W-121,56,W-298);
                talk.style.top=Mathf.Clamp((1-talkPos.y)*H-66,54,H-156);
            }
        }
        public void Dispose()
        {
            if(Document)UnityEngine.Object.Destroy(Document.gameObject);
            UnityEngine.Object.Destroy(settings);
            UnityEngine.Object.Destroy(dialogueWash);
            UnityEngine.Object.Destroy(propGradient);
        }
    }
}
