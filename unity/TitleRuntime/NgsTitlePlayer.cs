using System;
using System.Collections.Generic;
using System.Globalization;
using Ngs.Unity.Flow;
using UnityEngine;
using UnityEngine.Animations;
using UnityEngine.Playables;

namespace Ngs.Unity.Title
{
    public sealed class NgsTitlePlayer : MonoBehaviour
    {
        [Serializable] public sealed class Typography
        {
            [Tooltip("image: PNG 우선, text: 텍스트만, overlay: PNG 위에 텍스트")]
            public string mode="image";
            [Range(1,200)] public int fontSize=30;
            [Tooltip("#RRGGBB 또는 #RRGGBBAA")]
            public string color="#FFFFFF";
            [Range(-20,50)] public float letterSpacing;
            [Tooltip("left, center, right")]
            public string alignment="center";
            public bool IsValid()=>(mode=="image"||mode=="text"||mode=="overlay")&&fontSize>=1&&fontSize<=200&&
                IsHexColor(color)&&letterSpacing>=-20&&letterSpacing<=50&&
                (alignment=="left"||alignment=="center"||alignment=="right");
            static bool IsHexColor(string value)
            {
                if(value==null||(value.Length!=7&&value.Length!=9)||value[0]!='#')return false;
                for(int i=1;i<value.Length;i++)if(!Uri.IsHexDigit(value[i]))return false;
                return true;
            }
        }
        [Serializable] public sealed class ButtonSpec
        {
            public string action,text;
            public Texture2D image;
            public AudioClip clickSound;
            [Range(0,1)] public float clickSoundVolume;
            public Typography typography=new Typography();
        }
        [SerializeField] string title;
        [SerializeField] Texture2D logo;
        [SerializeField] Typography logoTypography=new Typography{fontSize=48,alignment="left"};
        [SerializeField] Camera view;
        [SerializeField] SpriteRenderer plate;
        [SerializeField] Animator animator;
        [SerializeField] AudioSource music;
        [SerializeField] AnimationClip loop;
        [SerializeField] ButtonSpec[] buttons;
        [SerializeField] bool pingpong;
        [SerializeField] float turnAt,fadeSeconds;
        [SerializeField] float openingFadeSeconds,hudRevealSeconds;
        [Header("재생")]
        [SerializeField,Min(.001f)] float loopSpeed=1;
        [SerializeField,Range(0,1)] float bgmVolume=.77f;
        [SerializeField] bool bgmLoop=true;
        [Header("연출")]
        [SerializeField,Min(0)] float hudHideSeconds=1.65f;
        [SerializeField] string openingCurve="smooth",revealCurve="smooth",hideCurve="smooth",closingCurve="linear";
        [SerializeField] string replayText="다시 보기";
        [SerializeField] NgsTitleLayout layout=new NgsTitleLayout();
        [SerializeField] TextAsset originalMeta;
        public TextAsset OriginalMeta=>originalMeta;
        public enum BackgroundFit { Cover, Contain }
        [SerializeField,Tooltip("Contain: 원본 비율과 전체 프레임 유지, 남는 화면은 검정. Cover: 원본 비율로 화면을 채우되 가장자리가 잘릴 수 있음.")]
        BackgroundFit backgroundFit;

        [SerializeField] BackgroundFit entryFit;
        [SerializeField,Min(0)] float entryFitSeconds;
        [SerializeField] string entryFitCurve="smooth";
        // A path-independent editor recipe, not a reference to the folder or all its textures.
        [SerializeField,HideInInspector] string loopFramesGuid;
        [SerializeField,HideInInspector] int loopSourceFps=12;
        [SerializeField,HideInInspector] int loopFramePercent=100;
        public int LoopFramePercent=>loopFramePercent;
        public void ConfigureLoopSource(string folderGuid,int sourceFps,int framePercent)
        {
            loopFramesGuid=folderGuid;loopSourceFps=sourceFps;loopFramePercent=framePercent;
        }
        float framing;
        public void ConfigureFraming(BackgroundFit target,float seconds,string curve)
        {
            entryFit=target;entryFitSeconds=seconds;entryFitCurve=curve;
        }

        enum Phase { Loop, Framing, Fade, End }
        Phase phase;
        PlayableGraph graph;
        AnimationClipPlayable playable;
        double started, openingStarted, entered, fadeStarted;
        float volume,dark,hud;
        bool quitting;

        public void Configure(string titleText,Texture2D titleLogo,Camera camera,SpriteRenderer renderer,Animator target,
            AudioSource audio,AnimationClip loopClip,ButtonSpec[] ui,bool mirror,
            float turn,float fade,float openingFade=0,float reveal=0,BackgroundFit fit=BackgroundFit.Cover)
        {
            title=titleText;logo=titleLogo;view=camera;plate=renderer;animator=target;music=audio;
            loop=loopClip;buttons=ui;pingpong=mirror;
            turnAt=turn;fadeSeconds=fade;
            openingFadeSeconds=openingFade;hudRevealSeconds=reveal;backgroundFit=fit;
        }

        public void ConfigurePresentation(TextAsset source,float loopRate,float volumeValue,bool repeats,
            float hide,string openCurve,string inCurve,string outCurve,string fadeCurve,string replay,NgsTitleLayout uiLayout,Typography titleTypography=null)
        {
            originalMeta=source;loopSpeed=loopRate;bgmVolume=volumeValue;bgmLoop=repeats;
            hudHideSeconds=hide;openingCurve=openCurve;revealCurve=inCurve;hideCurve=outCurve;closingCurve=fadeCurve;
            replayText=replay;layout=uiLayout??new NgsTitleLayout();
            logoTypography=titleTypography??new Typography{fontSize=48,alignment="left"};
        }

        void OnEnable()
        {
            if(plate==null||view==null||animator==null||loop==null||buttons==null){enabled=false;return;}
            volume=music!=null?Mathf.Clamp01(bgmVolume):0;Begin();
        }
        void OnDisable()
        {
            if(graph.IsValid())graph.Destroy();
            if(music!=null){music.Stop();music.volume=volume;}
        }
        void Begin()
        {
            framing=0;phase=Phase.Loop;quitting=false;
            started=Time.unscaledTimeAsDouble;openingStarted=-1;
            ApplyOpening(0);
            Sample(0);Fit();
            if(music!=null&&music.clip!=null){music.loop=bgmLoop;music.Play();}
        }
        void ApplyOpening(double elapsed)
        {
            var entry=NgsTitleOpening.Sample(elapsed,openingFadeSeconds,hudRevealSeconds,openingCurve,revealCurve);
            SetSceneBrightness(entry.Background);hud=entry.Controls;
            if(music!=null)music.volume=volume*entry.Background;
        }
        void SetSceneBrightness(float light)
        {
            dark=1-light;
            // Fade the scene itself. IMGUI is reserved for the title and buttons.
            float tint=QualitySettings.activeColorSpace==ColorSpace.Linear?Mathf.GammaToLinearSpace(light):light;
            plate.color=new Color(tint,tint,tint,1);
        }
        void Sample(double time)
        {
            if(!graph.IsValid())
            {
                graph=PlayableGraph.Create("NGS Title");
                graph.SetTimeUpdateMode(DirectorUpdateMode.Manual);
                playable=AnimationClipPlayable.Create(graph,loop);playable.SetSpeed(0);
                var output=AnimationPlayableOutput.Create(graph,"Sprite output",animator);
                output.SetSourcePlayable(playable);graph.Play();
            }
            playable.SetTime(Math.Min(Math.Max(0,time),Math.Max(0,loop.length-1e-6)));graph.Evaluate(0);
        }
        void Fit()
        {
            if(plate.sprite==null)return;
            var size=plate.sprite.bounds.size;
            if(size.x<=0||size.y<=0)return;
            var k=FramedBackgroundScale(size,view.orthographicSize*2,view.aspect,backgroundFit,entryFit,framing);
            plate.transform.localScale=new Vector3(k,k,1);
        }
        public static float UniformBackgroundScale(Vector3 imageSize,float viewportHeight,float viewportAspect,BackgroundFit fit)
        {
            if(imageSize.x<=0||imageSize.y<=0||viewportHeight<=0||viewportAspect<=0)return 1;
            var heightScale=viewportHeight/imageSize.y;
            var widthScale=viewportHeight*viewportAspect/imageSize.x;
            return fit==BackgroundFit.Contain?Mathf.Min(heightScale,widthScale):Mathf.Max(heightScale,widthScale);
        }
        public static float FramedBackgroundScale(Vector3 imageSize,float viewportHeight,float viewportAspect,BackgroundFit from,BackgroundFit to,float progress)
            => Mathf.Lerp(UniformBackgroundScale(imageSize,viewportHeight,viewportAspect,from),
                UniformBackgroundScale(imageSize,viewportHeight,viewportAspect,to),progress);
        ButtonSpec FindButton(string action)=>Array.Find(buttons,b=>b!=null&&b.action==action);
        public void Enter()
        {
            if(phase!=Phase.Loop||hud<1||quitting)return;
            var button=FindButton("enter");
            NgsTitleClickSound.TryPlay(button?.clickSound,button?.clickSoundVolume??0);
            entered=Time.unscaledTimeAsDouble;
            var entry=NgsTitleOpening.EntryFraming(entryFit!=backgroundFit,0,entryFitSeconds,entryFitCurve);
            framing=entry.Ratio;
            if(entry.Waiting){phase=Phase.Framing;return;}
            Fit(); // Apply an instantaneous fit before the first fade update.
            StartFade(entered);
        }
        public void Quit()
        {
            if(phase!=Phase.Loop||hud<1||quitting)return;
            quitting=true;
            var button=FindButton("quit");
            if(!NgsTitleClickSound.TryPlay(button?.clickSound,button?.clickSoundVolume??0,NgsSceneAdvance.QuitGame))
                NgsSceneAdvance.QuitGame();
        }
        void StartFade(double now)
        {
            phase=Phase.Fade;fadeStarted=now;
        }
        void SampleLoop(double elapsed)
        {
            if(loop==null||loop.length<=0)return;
            var half=pingpong&&turnAt>0?turnAt:loop.length;
            var n=(elapsed*loopSpeed)%(pingpong?2*half:half);
            Sample(pingpong&&n>half?2*half-n:n);
        }
        void Update()
        {
            var now=Time.unscaledTimeAsDouble;var elapsed=now-started;
            if(phase==Phase.Loop)
            {
                // The full opening interval starts in the first rendered update, not during scene loading.
                if(openingStarted<0)openingStarted=now;
                ApplyOpening(now-openingStarted);
            }
            switch(phase)
            {
                case Phase.Loop:
                case Phase.Framing:
                    SampleLoop(elapsed);
                    if(phase==Phase.Framing)
                    {
                        var entry=NgsTitleOpening.EntryFraming(entryFit!=backgroundFit,now-entered,entryFitSeconds,entryFitCurve);
                        framing=entry.Ratio;
                        if(!entry.Waiting)StartFade(now);
                    }
                    break;
                case Phase.Fade:
                    // Fade over the same uninterrupted loop.
                    SampleLoop(elapsed);
                    SetSceneBrightness(1-NgsTitleOpening.Progress(now-fadeStarted,fadeSeconds,closingCurve));
                    if(music!=null)music.volume=volume*(1-dark);
                    if(dark>=1)
                    {
                        if(music!=null)music.Stop();
                        phase=Phase.End;
                        NgsSceneAdvance.Instance?.Advance();
                    }
                    break;
            }
            if(phase!=Phase.Loop)
                hud=1-NgsTitleOpening.Progress(now-entered,hudHideSeconds,hideCurve);
            Fit();
        }
        static Rect ContainArt(Rect slot, Texture2D art)
        {
            var k=Mathf.Min(slot.width/art.width,slot.height/art.height);
            var w=art.width*k;var h=art.height*k;
            return new Rect(slot.x+(slot.width-w)/2,slot.y+(slot.height-h)/2,w,h);
        }
        public static Rect FittedGuiStage(Rect viewport,Vector2 imageSize,BackgroundFit fit)
        {
            if(fit!=BackgroundFit.Contain||imageSize.x<=0||imageSize.y<=0)return viewport;
            var k=Mathf.Min(viewport.width/imageSize.x,viewport.height/imageSize.y);
            var size=imageSize*k;
            return new Rect(viewport.center-size*.5f,size);
        }
        Rect GuiStage()
        {
            var cameraRect=view.pixelRect;
            var viewport=new Rect(cameraRect.xMin,Screen.height-cameraRect.yMax,cameraRect.width,cameraRect.height);
            var image=plate.sprite==null?Vector2.zero:(Vector2)plate.sprite.bounds.size;
            var from=FittedGuiStage(viewport,image,backgroundFit);
            if(framing<=0)return from;
            var to=FittedGuiStage(viewport,image,entryFit);
            return new Rect(Vector2.Lerp(from.position,to.position,framing),Vector2.Lerp(from.size,to.size,framing));
        }
        static void DrawArt(Rect rect,Texture2D art,float alpha)
        {
            var color=GUI.color;GUI.color=Color.white;
            // One author-supplied PNG at its own aspect ratio; zero border/radius, no slicing.
            GUI.DrawTexture(rect,art,ScaleMode.ScaleToFit,true,0,new Color(1,1,1,alpha),0f,0f);
            GUI.color=color;
        }
        static void DrawText(Rect rect,string text,Typography type,float alpha)
        {
            if(Event.current.type!=EventType.Repaint||string.IsNullOrEmpty(text)||rect.width<=0||rect.height<=0)return;
            type=type??new Typography();
            var position=type.alignment=="left"?TextAnchor.MiddleLeft:type.alignment=="right"?TextAnchor.MiddleRight:TextAnchor.MiddleCenter;
            if(!ColorUtility.TryParseHtmlString(type.color,out var ink))ink=Color.white;
            ink.a*=alpha;
            var style=new GUIStyle(GUI.skin.label){
                fontSize=Mathf.Clamp(type.fontSize,1,200),alignment=position,richText=false,
                clipping=TextClipping.Clip,wordWrap=false,padding=new RectOffset(0,0,0,0)
            };
            style.normal.textColor=ink;
            var saved=GUI.color;GUI.color=Color.white;
            try
            {
                if(Mathf.Approximately(type.letterSpacing,0)){GUI.Label(rect,text,style);return;}
                var glyphs=new List<GUIContent>();
                var advances=new List<float>();
                var e=StringInfo.GetTextElementEnumerator(text);
                float width=0;
                while(e.MoveNext())
                {
                    var content=new GUIContent(e.GetTextElement());
                    float glyphWidth=style.CalcSize(content).x;
                    if(content.text==" "&&glyphWidth<=0)
                        glyphWidth=style.CalcSize(new GUIContent("x x")).x-style.CalcSize(new GUIContent("xx")).x;
                    glyphWidth=Mathf.Max(0,glyphWidth);
                    glyphs.Add(content);
                    advances.Add(Mathf.Max(0,glyphWidth+type.letterSpacing));
                    width+=advances[advances.Count-1];
                    if(e.ElementIndex+content.text.Length==text.Length)width+=glyphWidth-advances[advances.Count-1];
                }
                float x=type.alignment=="left"?0:type.alignment=="right"?rect.width-width:(rect.width-width)/2;
                style.alignment=TextAnchor.MiddleLeft;
                style.clipping=TextClipping.Overflow;
                GUI.BeginGroup(rect);
                try
                {
                    for(int i=0;i<glyphs.Count;i++)
                    {
                        GUI.Label(new Rect(x,0,Mathf.Max(1,rect.width),rect.height),glyphs[i],style);
                        x+=advances[i];
                    }
                }
                finally{GUI.EndGroup();}
            }
            finally{GUI.color=saved;}
        }
        void OnGUI()
        {
            var original=GUI.color;var safe=Screen.safeArea;var stage=GuiStage();
            var usable=Rect.MinMaxRect(Mathf.Max(stage.xMin,safe.xMin),Mathf.Max(stage.yMin,Screen.height-safe.yMax),
                Mathf.Min(stage.xMax,safe.xMax),Mathf.Min(stage.yMax,Screen.height-safe.yMin));
            if(usable.width<=0||usable.height<=0)return;
            var l=layout??new NgsTitleLayout();
            var uiAlpha=hud*(1-dark);
            if(uiAlpha>0)
            {
                var logoWidth=Mathf.Min(stage.width*l.logoWidthRatio,l.maxLogoWidth);
                var showLogo=logo!=null&&logoTypography?.mode!="text";
                var logoHeight=!showLogo?l.fallbackLogoHeight:logoWidth*logo.height/logo.width;
                var width=Mathf.Clamp(stage.width*l.buttonWidthRatio,l.minButtonWidth,l.maxButtonWidth);
                var buttonHeight=width*l.buttonHeightRatio;
                var rows=buttons.Length*(buttonHeight+l.buttonSpacing);
                var leftPad=Mathf.Min(l.leftSafePadding,usable.width*.25f);
                var topPad=Mathf.Min(l.topSafePadding,usable.height*.25f);
                var bottomPad=Mathf.Min(l.bottomSafePadding,usable.height*.25f);
                var stackHeight=logoHeight+l.logoSpacing+rows+l.revealRisePixels;
                var fit=Mathf.Min(1,Mathf.Min((usable.width-leftPad)/Mathf.Max(1,Mathf.Max(logoWidth,width)),
                    (usable.height-topPad-bottomPad)/Mathf.Max(1,stackHeight)));
                logoWidth*=fit;logoHeight*=fit;width*=fit;buttonHeight*=fit;
                var x=Mathf.Clamp(stage.x+stage.width*l.leftRatio,usable.xMin+leftPad,usable.xMax-Mathf.Max(logoWidth,width));
                var y=Mathf.Clamp(stage.y+stage.height*l.topRatio,usable.yMin+topPad,usable.yMax-bottomPad-stackHeight*fit);
                if(phase==Phase.Loop)y+=l.revealRisePixels*fit*(1-hud);
                GUI.color=new Color(1,1,1,uiAlpha);
                var logoRect=new Rect(x,y,logoWidth,logoHeight);
                if(showLogo)DrawArt(logoRect,logo,uiAlpha);
                if(!showLogo||logoTypography?.mode=="overlay")DrawText(logoRect,title,logoTypography,uiAlpha);
                y+=logoHeight+l.logoSpacing*fit;
                foreach(var button in buttons)
                {
                    var rect=new Rect(x,y,width,buttonHeight);y+=rect.height+l.buttonSpacing*fit;
                    bool allowed=hud>=1&&phase==Phase.Loop&&!quitting;
                    bool showImage=button.image!=null&&button.typography?.mode!="text";
                    var hit=showImage?ContainArt(rect,button.image):rect;
                    if(showImage)DrawArt(hit,button.image,uiAlpha);
                    var enabledBefore=GUI.enabled;
                    GUI.enabled=enabledBefore&&allowed;
                    GUI.SetNextControlName("NGS Title "+button.action);
                    var click=GUI.Button(hit,new GUIContent("",button.text),showImage?GUIStyle.none:GUI.skin.button);
                    GUI.enabled=enabledBefore;
                    if(!showImage||button.typography?.mode=="overlay")DrawText(hit,button.text,button.typography,uiAlpha);
                    if(click)
                    {
                        if(button.action=="quit")Quit();
                        else Enter();
                    }
                }
            }
            if(phase==Phase.End&&!string.IsNullOrEmpty(replayText)&&NgsSceneAdvance.Instance?.IsLoading!=true)
            {
                GUI.color=Color.white;
                var w=Mathf.Min(usable.width,l.replayWidth);var h=Mathf.Min(usable.height,l.replayHeight);
                var y=Mathf.Clamp(stage.yMax-l.replayBottom,usable.yMin,usable.yMax-h);
                if(GUI.Button(new Rect(usable.center.x-w/2,y,w,h),replayText))Begin();
            }
            GUI.color=original;
        }
    }
}
