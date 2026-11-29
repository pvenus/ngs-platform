using System;
using System.IO;
using System.Linq;
using System.Text.RegularExpressions;
using System.Collections.Generic;
using Ngs.Unity.Flow;
using Ngs.Unity.Title;
using Ngs.Editor.AnimationTools;
using UnityEditor;
using UnityEditor.SceneManagement;
using UnityEngine;
using UnityEngine.SceneManagement;

namespace Ngs.Editor.Title
{
    public sealed class NgsTitleConverter : EditorWindow
    {
        public const string Root="Assets/NGS/GeneratedTitles";
        const string Example="Assets/NGS/TitleBlueprints/Binari/title.json";
        TextAsset metadata;
        bool register=true;
        string result;

        [MenuItem("Tools/NGS/타이틀 메타 변환")]
        static void Open()
        {
            var w=GetWindow<NgsTitleConverter>("NGS 타이틀 변환");
            w.metadata=Selection.activeObject as TextAsset;
            w.minSize=new Vector2(425,210);
        }
        void OnGUI()
        {
            GUILayout.Label("타이틀 JSON → Unity 씬",EditorStyles.boldLabel);
            metadata=(TextAsset)EditorGUILayout.ObjectField("타이틀 JSON",metadata,typeof(TextAsset),false);
            register=EditorGUILayout.ToggleLeft("빌드 씬 목록에 추가 (기존 순서 유지)",register);
            if(GUILayout.Button("비나리 예제 선택"))metadata=AssetDatabase.LoadAssetAtPath<TextAsset>(Example);
            using(new EditorGUI.DisabledScope(metadata==null||EditorApplication.isPlayingOrWillChangePlaymode))
                if(GUILayout.Button("한 번에 변환",GUILayout.Height(32)))
                {
                    try
                    {
                        result=Convert(AssetDatabase.GetAssetPath(metadata),register);
                        var asset=AssetDatabase.LoadAssetAtPath<SceneAsset>(result);Selection.activeObject=asset;EditorGUIUtility.PingObject(asset);
                    }
                    catch(Exception e){result=null;EditorUtility.DisplayDialog("타이틀 변환 실패",e.Message,"확인");}
                }
            if(result!=null)
            {
                EditorGUILayout.HelpBox(result,MessageType.Info);
                if(GUILayout.Button("생성 씬 열기")&&EditorSceneManager.SaveCurrentModifiedScenesIfUserWantsTo())
                    EditorSceneManager.OpenScene(result);
            }
        }

        [Serializable] sealed class Meta { public string schemaVersion,id,displayName,logoPng,nextScene; public NgsTitlePlayer.Typography titleTypography; public Background background; public Opening opening; public Closing closing; public NgsTitleLayout layout; public Bgm bgm; public Button[] buttons; }
        [Serializable] sealed class Background { public string loopFolder,loopMode,fit,entryFit,entryFitCurve; public float entryFitSeconds; public int fps=12,framePercent=100; public float fadeSeconds,loopSpeed,loopTurnSeconds; }
        [Serializable] sealed class Opening { public float fadeSeconds,hudRevealSeconds;public string fadeCurve,hudRevealCurve; }
        [Serializable] sealed class Closing { public float hudHideSeconds;public string hudHideCurve,fadeCurve,replayText; }
        [Serializable] sealed class Bgm { public string file,loopMode; public float volume=1; }
        [Serializable] sealed class Button { public string action,text,png; public NgsTitlePlayer.Typography typography; public ClickSound sound; }
        [Serializable] sealed class ClickSound { public string file; public float volume; }
        sealed class Inputs
        {
            public string title,logo,loop,audio,next,mode;
            public NgsTitlePlayer.BackgroundFit fit,entryFit;
            public float entryFitSeconds;
            public string entryFitCurve;
            public float volume,fade,openingFade,hudReveal,loopSpeed,turn,hudHide;
            public bool bgmLoop;
            public string openingCurve,revealCurve,hideCurve,closingCurve,replay;
            public NgsTitleLayout layout;
            public int fps,framePercent;
            public string[] images,sounds;
        }
        static bool Missing(string s)=>string.IsNullOrEmpty(s);
        static bool In(float v,float a,float b)=>!float.IsNaN(v)&&v>=a&&v<=b;
        static string AssetPath(string owner,string value,bool folder,params string[] extensions)
        {
            if(Missing(value))return null;
            var path=value.StartsWith("Assets/",StringComparison.Ordinal)?value:Path.GetDirectoryName(owner).Replace('\\','/')+"/"+value;
            if(!path.StartsWith("Assets/",StringComparison.Ordinal)||path.Contains("\\")||path.Contains(":")||path.Any(char.IsControl)||
               path.Split('/').Any(x=>x.Length==0||x=="."||x==".."))
                throw new InvalidDataException("Assets 내부 경로만 허용합니다: "+value);
            string current="";
            foreach(var part in path.Split('/'))
            {
                current=current.Length==0?part:current+"/"+part;
                if((File.GetAttributes(current)&FileAttributes.ReparsePoint)!=0)throw new InvalidDataException("링크 리소스는 복사하지 않습니다: "+current);
            }
            if(folder?!AssetDatabase.IsValidFolder(path):!File.Exists(path)||!extensions.Contains(Path.GetExtension(path),StringComparer.OrdinalIgnoreCase))
                throw new IOException("경로 또는 리소스 형식이 잘못되었습니다: "+path);
            return path;
        }
        static string Curve(string input,string fallback)
        {
            if(Missing(input))return fallback;
            if(input!="linear"&&input!="smooth")throw new InvalidDataException("곡선은 linear 또는 smooth를 사용하세요.");
            return input;
        }
        static Inputs Validate(string path,Meta m)
        {
            if(m?.schemaVersion!="ngs.unity-title.v1"||m.id==null||!Regex.IsMatch(m.id,@"\A[a-z0-9][a-z0-9_-]{0,47}\z")||
                Missing(m.displayName)||m.displayName.Length>80||m.background==null)
                throw new InvalidDataException("ngs.unity-title.v1, id, displayName, background가 필요합니다.");
            var b=m.background;
            if((!Missing(b.fit)&&b.fit!="contain"&&b.fit!="cover")||
                (!Missing(b.entryFit)&&b.entryFit!="contain"&&b.entryFit!="cover"))
                throw new InvalidDataException("배경 맞춤은 contain 또는 cover만 사용할 수 있습니다.");
            var fit=b.fit=="contain"?NgsTitlePlayer.BackgroundFit.Contain:NgsTitlePlayer.BackgroundFit.Cover;
            var data=new Inputs{title=m.displayName,logo=AssetPath(path,m.logoPng,false,".png"),
                loop=AssetPath(path,b.loopFolder,true),
                audio=AssetPath(path,m.bgm?.file,false,".wav",".ogg",".mp3"),next=AssetPath(path,m.nextScene,false,".unity"),
                entryFit=Missing(b.entryFit)?fit:b.entryFit=="contain"?NgsTitlePlayer.BackgroundFit.Contain:NgsTitlePlayer.BackgroundFit.Cover,
                entryFitSeconds=b.entryFitSeconds,entryFitCurve=Curve(b.entryFitCurve,"smooth"),
                mode=Missing(b.loopMode)?"loop":b.loopMode,fit=fit,fps=b.fps==0?12:b.fps,framePercent=b.framePercent,
                volume=m.bgm==null?0:m.bgm.volume,fade=b.fadeSeconds,
                openingFade=m.opening?.fadeSeconds??0,hudReveal=m.opening?.hudRevealSeconds??0,
                loopSpeed=b.loopSpeed==0?1:b.loopSpeed,
                turn=b.loopTurnSeconds,hudHide=m.closing?.hudHideSeconds??1.65f,
                bgmLoop=m.bgm?.loopMode!="once",
                openingCurve=Curve(m.opening?.fadeCurve,"smooth"),revealCurve=Curve(m.opening?.hudRevealCurve,"smooth"),
                hideCurve=Curve(m.closing?.hudHideCurve,"smooth"),closingCurve=Curve(m.closing?.fadeCurve,"linear"),
                replay=m.closing==null?"다시 보기":m.closing.replayText??"",layout=m.layout??new NgsTitleLayout()};
            if(data.loop==null||
                data.mode!="loop"&&data.mode!="pingpong"||data.fps<1||data.fps>120||data.framePercent<0||data.framePercent>100||!In(data.volume,0,1)||
                !In(data.entryFitSeconds,0,20)||!In(data.fade,0,20)||!In(data.openingFade,0,20)||!In(data.hudReveal,0,10)||
                !In(data.loopSpeed,.05f,8)||!In(data.turn,0,60)||
                !In(data.hudHide,0,10)||data.replay.Length>50||!data.layout.IsValid()||
                !Missing(m.bgm?.loopMode)&&m.bgm.loopMode!="loop"&&m.bgm.loopMode!="once")
                throw new InvalidDataException("루프 PNG 폴더를 지정하고, 프레임 사용률(0~100%)·FPS·전환·음량 범위를 확인하세요.");
            if(m.buttons==null||m.buttons.Length<1||m.buttons.Length>2||m.buttons.Any(x=>x==null||!new[]{"enter","quit"}.Contains(x.action)||Missing(x.text)||x.text.Length>50)||
                m.buttons.Select(x=>x.action).Distinct().Count()!=m.buttons.Length||!m.buttons.Any(x=>x.action=="enter"))
                throw new InvalidDataException("버튼은 enter(필수)와 quit(선택)를 한 번씩 지정하세요.");
            if(m.titleTypography!=null&&!m.titleTypography.IsValid()||m.buttons.Any(x=>x.typography!=null&&!x.typography.IsValid()))
                throw new InvalidDataException("타이틀·버튼 타이포그래피의 mode, fontSize(1~200), color(#RRGGBB 또는 #RRGGBBAA), letterSpacing(-20~50), alignment를 확인하세요.");
            data.images=m.buttons.Select(x=>AssetPath(path,x.png,false,".png")).ToArray();
            if(m.buttons.Any(x=>!Missing(x.sound?.file)&&!In(x.sound.volume,0,1)))
                throw new InvalidDataException("버튼 효과음 음량은 0~1 범위여야 합니다.");
            data.sounds=m.buttons.Select(x=>AssetPath(path,x.sound?.file,false,".wav")).ToArray();
            return data;
        }
        static string CopyFile(string source,string destination)
        {
            if(source==null)return null;
            if((File.GetAttributes(source)&FileAttributes.ReparsePoint)!=0)throw new IOException("링크 파일은 복사하지 않습니다: "+source);
            Directory.CreateDirectory(Path.GetDirectoryName(destination));
            File.Copy(source,destination,false);return destination;
        }
        static string CopyFrames(string source,string destination)
        {
            if(source==null)return null;
            Directory.CreateDirectory(destination);
            var files=Directory.EnumerateFiles(source).Where(p=>Path.GetExtension(p).Equals(".png",StringComparison.OrdinalIgnoreCase)).ToArray();
            if(files.Length==0||files.Length>2000)throw new InvalidDataException("애니메이션 폴더에는 PNG 1~2000장이 필요합니다: "+source);
            foreach(var f in files)CopyFile(f,destination+"/"+Path.GetFileName(f));
            var meta=source+"/sequence.json";if(File.Exists(meta))CopyFile(meta,destination+"/sequence.json");
            return destination;
        }
        static T Get<T>(string path) where T:UnityEngine.Object
        {
            if(path==null)return null;
            return AssetDatabase.LoadAssetAtPath<T>(path)??throw new InvalidDataException("Unity 리소스로 읽지 못했습니다: "+path);
        }
        static ObjectReferenceKeyframe[] SpriteKeys(AnimationClip clip)
        {
            if(clip==null)return Array.Empty<ObjectReferenceKeyframe>();
            var bind=AnimationUtility.GetObjectReferenceCurveBindings(clip).Single();
            return AnimationUtility.GetObjectReferenceCurve(clip,bind);
        }
        static void Register(string title,string next)
        {
            var scenes=EditorBuildSettings.scenes.ToList();
            foreach(var p in new[]{title,next}.Where(x=>x!=null))
            {
                var i=scenes.FindIndex(x=>x.path==p);
                if(i<0)scenes.Add(new EditorBuildSettingsScene(p,true));
                else if(!scenes[i].enabled)scenes[i]=new EditorBuildSettingsScene(p,true);
            }
            EditorBuildSettings.scenes=scenes.ToArray();
        }
        public static string Convert(string path,bool register)
        {
            if(EditorApplication.isPlayingOrWillChangePlaymode)throw new InvalidOperationException("Play 모드를 끝낸 뒤 변환하세요.");
            if(path==null||!path.StartsWith("Assets/",StringComparison.Ordinal)||AssetPath(path,path,false,".json")==null||
                new FileInfo(path).Length>128*1024)throw new InvalidDataException("Assets 아래 타이틀 JSON 파일을 선택하세요.");
            var m=new Meta{background=new Background()};
            JsonUtility.FromJsonOverwrite(File.ReadAllText(path),m);
            var d=Validate(path,m);
            if(!AssetDatabase.IsValidFolder(Root))AssetDatabase.CreateFolder("Assets/NGS","GeneratedTitles");
            var output=AssetDatabase.GenerateUniqueAssetPath(Root+"/"+m.id);
            var stage=Root+"/_staging_"+Guid.NewGuid().ToString("N");
            var before=SceneManager.GetActiveScene();
            Scene work=default;
            bool committed=false;
            try
            {
                var logo=CopyFile(d.logo,stage+"/Media/Logo.png");
                var audio=d.audio==null?null:CopyFile(d.audio,stage+"/Media/Bgm"+Path.GetExtension(d.audio).ToLowerInvariant());
                var loop=CopyFrames(d.loop,stage+"/Frames/Loop");
                var art=d.images.Select((x,i)=>CopyFile(x,stage+"/Media/Button_"+m.buttons[i].action+".png")).ToArray();
                var sounds=d.sounds.Select((x,i)=>CopyFile(x,stage+"/Media/Button_"+m.buttons[i].action+".wav")).ToArray();
                CopyFile(path,stage+"/SourceTitle.json");
                string Relative(string asset)=>asset==null?"":asset.Substring(stage.Length+1);
                m.logoPng=Relative(logo);m.nextScene=d.next??"";
                m.background.loopFolder=Relative(loop);
                if(m.bgm!=null)m.bgm.file=Relative(audio);
                for(int i=0;i<m.buttons.Length;i++)
                {
                    m.buttons[i].png=Relative(art[i]);
                    if(sounds[i]!=null)m.buttons[i].sound.file=Relative(sounds[i]);
                    else m.buttons[i].sound=null;
                }
                File.WriteAllText(stage+"/Title.json",JsonUtility.ToJson(m,true));
                Directory.CreateDirectory(stage+"/Clips");AssetDatabase.Refresh(ImportAssetOptions.ForceSynchronousImport);
                var loopClip=PngFolderClip.Create(loop,stage+"/Clips/Loop.anim",out var turn,d.fps,true,d.framePercent,keepSourceEndpoints:true);
                var ui=m.buttons.Select((b,i)=>new NgsTitlePlayer.ButtonSpec
                {
                    action=b.action,text=b.text,image=Get<Texture2D>(art[i]),
                    typography=b.typography??new NgsTitlePlayer.Typography(),clickSound=Get<AudioClip>(sounds[i]),
                    clickSoundVolume=b.sound?.volume??0
                }).ToArray();
                var stop=SpriteKeys(loopClip);
                if(d.turn>0)
                {
                    if(loopClip==null||d.turn>=loopClip.length)throw new InvalidDataException("왕복 지점은 루프 클립 길이보다 작아야 합니다.");
                    turn=d.turn;
                }
                work=EditorSceneManager.NewScene(NewSceneSetup.EmptyScene,NewSceneMode.Additive);SceneManager.SetActiveScene(work);
                var cameraObj=new GameObject("Title Camera",typeof(Camera),typeof(AudioListener));cameraObj.tag="MainCamera";
                cameraObj.transform.position=new Vector3(0,0,-10);
                var camera=cameraObj.GetComponent<Camera>();camera.orthographic=true;camera.orthographicSize=5;
                camera.clearFlags=CameraClearFlags.SolidColor;camera.backgroundColor=Color.black;
                var plate=new GameObject("Title Background",typeof(SpriteRenderer),typeof(Animator));
                var renderer=plate.GetComponent<SpriteRenderer>();var animator=plate.GetComponent<Animator>();
                animator.cullingMode=AnimatorCullingMode.AlwaysAnimate;
                renderer.sprite=(Sprite)stop[0].value;
                var bounds=renderer.sprite.bounds.size;
                var scale=NgsTitlePlayer.UniformBackgroundScale(bounds,camera.orthographicSize*2,camera.aspect,d.fit);
                plate.transform.localScale=new Vector3(scale,scale,1);
                AudioSource music=null;
                if(audio!=null)
                {
                    music=new GameObject("Title BGM",typeof(AudioSource)).GetComponent<AudioSource>();
                    music.clip=Get<AudioClip>(audio);music.playOnAwake=false;music.loop=d.bgmLoop;music.volume=d.volume;music.spatialBlend=0;
                }
                var player=new GameObject("Title Presentation").AddComponent<NgsTitlePlayer>();
                player.Configure(d.title,Get<Texture2D>(logo),camera,renderer,animator,music,loopClip,ui,d.mode=="pingpong",turn,d.fade,d.openingFade,d.hudReveal,d.fit);
                player.ConfigureFraming(d.entryFit,d.entryFitSeconds,d.entryFitCurve);
                player.ConfigureLoopSource(AssetDatabase.AssetPathToGUID(loop),d.fps,d.framePercent);
                player.ConfigurePresentation(Get<TextAsset>(path),d.loopSpeed,d.volume,d.bgmLoop,d.hudHide,
                    d.openingCurve,d.revealCurve,d.hideCurve,d.closingCurve,d.replay,d.layout,m.titleTypography);
                var route=new SerializedObject(new GameObject("NGS Game Flow").AddComponent<NgsSceneAdvance>());
                string titlePath=output+"/Title.unity";
                route.FindProperty("nextScenePath").stringValue=d.next??"";
                route.FindProperty("titleScenePath").stringValue=titlePath;
                route.ApplyModifiedPropertiesWithoutUndo();
                if(!EditorSceneManager.SaveScene(work,stage+"/Title.unity"))throw new IOException("타이틀 씬 저장에 실패했습니다.");
                if(before.IsValid()&&before.isLoaded)SceneManager.SetActiveScene(before);
                EditorSceneManager.CloseScene(work,true);work=default;
                var move=AssetDatabase.MoveAsset(stage,output);
                if(!string.IsNullOrEmpty(move))throw new IOException(move);
                committed=true;
                if(register)Register(titlePath,d.next);
                return titlePath;
            }
            finally
            {
                if(work.IsValid()&&work.isLoaded)
                {
                    if(before.IsValid()&&before.isLoaded)SceneManager.SetActiveScene(before);
                    EditorSceneManager.CloseScene(work,true);
                }
                if(!committed&&Directory.Exists(stage))
                {
                    if(AssetDatabase.IsValidFolder(stage))AssetDatabase.DeleteAsset(stage);
                    else{Directory.Delete(stage,true);AssetDatabase.Refresh();}
                }
            }
        }
    }
}
