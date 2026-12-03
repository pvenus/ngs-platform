// Install in the same Unity Editor assembly as NgsTitleConverter.
using System;
using System.Collections.Generic;
using System.IO;
using System.IO.Compression;
using System.Linq;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;
using UnityEditor;
using UnityEngine;

namespace Ngs.Editor.Title
{
    public sealed class NgsTitlePackageImporter : EditorWindow
    {
        const string Root="Assets/NGS/ImportedTitles";
        const int MaxBytes=160*1024*1024;
        const string ManifestName="package.json",TitleName="title.json",PublishedName="published-title.json";
        const string Loop="Frames/Loop",Sequence=Loop+"/sequence.json",Audio="Art/Bgm.wav",Logo="Art/Logo.png";
        static readonly Regex Official=new Regex(@"\Arequest\.official\.[a-f0-9]{64}\z");
        static readonly Regex Pattern=new Regex(@"\A(?:title\.json|published-title\.json|Art/(?:Logo\.png|Bgm\.wav|(?:enter|quit)\.(?:png|wav))|Frames/Loop/(?:[0-9]{4}\.png|sequence\.json))\z");
        static readonly Regex Sha=new Regex(@"\A[a-f0-9]{64}\z");
        static readonly UTF8Encoding Utf8=new UTF8Encoding(false,true);
        [Serializable] sealed class Index { public string schemaVersion,publicationId;public long revision;public Entry[] files; }
        [Serializable] sealed class Entry { public string path,sha256;public long bytes; }
        [Serializable] sealed class Envelope { public string id,officialRequestId;public long revision;public Content content; }
        [Serializable] sealed class Content { public string schemaVersion,displayName;public Pin logo;public Movie background;public Bgm bgm;public Button[] buttons; }
        [Serializable] sealed class Movie { public Pin sequence; }
        [Serializable] sealed class Pin { public string id,sha256; }
        [Serializable] sealed class Bgm { public Pin asset; }
        [Serializable] sealed class Button { public string action;public Pin asset;public Sound sound; }
        [Serializable] sealed class Sound { public Pin asset;public float volume; }
        [Serializable] sealed class UnityMeta { public string schemaVersion,id,displayName,logoPng,nextScene;public UnityMovie background;public UnityBgm bgm;public UnityButton[] buttons; }
        [Serializable] sealed class UnityMovie { public string loopFolder;public int fps; }
        [Serializable] sealed class UnityBgm { public string file; }
        [Serializable] sealed class UnityButton { public string action,png;public UnitySound sound; }
        [Serializable] sealed class UnitySound { public string file;public float volume; }
        [Serializable] sealed class Timeline { public NativeSequence sequence; }
        [Serializable] sealed class NativeSequence { public string schemaVersion,officialRequestId;public int frameCount,masterFps;public NativeFrame[] frames;public NativePlayback playback; }
        [Serializable] sealed class NativePlayback { public int durationFrames;public Speed[] speedCurve;public CameraKey[] cameraCurve; }
        [Serializable] sealed class Speed { public int frame;public double rate; }
        [Serializable] sealed class CameraKey { public int frame;public double zoom,x,y; }
        [Serializable] sealed class NativeFrame { public int index;public long bytes;public string sha256; }

        string package,receipt;
        SceneAsset next;
        bool build;
        [MenuItem("Tools/NGS/타이틀 패키지 가져오기")]
        static void ShowWindow()=>GetWindow<NgsTitlePackageImporter>("NGS 타이틀 가져오기");
        void OnGUI()
        {
            EditorGUILayout.HelpBox("NGS 타이틀 제작에서 받은 ZIP을 검증하고 새 씬을 만듭니다. 이미 만든 씬과 원본 파일은 덮어쓰지 않습니다.",MessageType.Info);
            if(GUILayout.Button("NGS 타이틀 ZIP 선택"))
            {
                var input=EditorUtility.OpenFilePanel("NGS 타이틀 패키지","","zip");
                if(!string.IsNullOrEmpty(input))package=input;
            }
            if(!string.IsNullOrEmpty(package))EditorGUILayout.LabelField(Path.GetFileName(package));
            next=(SceneAsset)EditorGUILayout.ObjectField("들어가기로 이동할 씬 (선택)",next,typeof(SceneAsset),false);
            build=EditorGUILayout.ToggleLeft("빌드 씬 목록에 추가",build);
            using(new EditorGUI.DisabledScope(string.IsNullOrEmpty(package)||EditorApplication.isPlayingOrWillChangePlaymode))
            if(GUILayout.Button("검증 후 씬 만들기"))
            {
                try
                {
                    receipt=Import(package,next==null?null:AssetDatabase.GetAssetPath(next),build);
                    var scene=AssetDatabase.LoadAssetAtPath<SceneAsset>(receipt);Selection.activeObject=scene;EditorGUIUtility.PingObject(scene);
                }
                catch(Exception ex){receipt=null;Debug.LogException(ex);EditorUtility.DisplayDialog("타이틀 패키지 가져오기 실패",ex.Message,"닫기");}
            }
            if(receipt!=null)EditorGUILayout.SelectableLabel(receipt);
        }
        static void Need(bool ok,string message="NGS 타이틀 패키지 형식이나 SHA-256이 일치하지 않습니다.")
        {
            if(!ok)throw new InvalidDataException(message);
        }
        static string Hash(byte[] bytes){using(var sha=SHA256.Create())return BitConverter.ToString(sha.ComputeHash(bytes)).Replace("-","").ToLowerInvariant();}
        static byte[] Read(ZipArchiveEntry row,int limit)
        {
            Need(row!=null&&row.Length>0&&row.Length<=limit);
            var bytes=new byte[checked((int)row.Length)];
            using(var stream=row.Open())
            {
                int at=0,read;
                while(at<bytes.Length&&(read=stream.Read(bytes,at,bytes.Length-at))>0)at+=read;
                Need(at==bytes.Length&&stream.ReadByte()==-1);
            }
            return bytes;
        }
        static T Parse<T>(byte[] bytes) where T:class => JsonUtility.FromJson<T>(Utf8.GetString(bytes))??throw new InvalidDataException("패키지 JSON 형식이 올바르지 않습니다.");
        static bool HasPin(Pin p)=>p!=null&&(!string.IsNullOrEmpty(p.id)||!string.IsNullOrEmpty(p.sha256));
        static bool InVolume(float v)=>v>=0&&v<=1;
        static void PinAt(Dictionary<string,Entry> hashes,string path,Pin pin,HashSet<string> required)
        {
            if(!HasPin(pin))return;
            Need(pin.sha256!=null&&Sha.IsMatch(pin.sha256)&&hashes.TryGetValue(path,out var e)&&e.sha256==pin.sha256);
            required.Add(path);
        }
        public static string Import(string zipPath,string nextScenePath=null,bool register=false)
        {
            Need(!EditorApplication.isPlayingOrWillChangePlaymode,"Play를 끝낸 뒤 타이틀을 가져오세요.");
            Need(File.Exists(zipPath)&&new FileInfo(zipPath).Length<=MaxBytes+1024*1024);
            if(!string.IsNullOrEmpty(nextScenePath))
                Need(nextScenePath.StartsWith("Assets/",StringComparison.Ordinal)&&AssetDatabase.LoadAssetAtPath<SceneAsset>(nextScenePath)!=null,
                    "현재 Unity 프로젝트의 씬을 선택하세요.");
            var bytes=new Dictionary<string,byte[]>(StringComparer.Ordinal);
            Index index;
            using(var archive=ZipFile.OpenRead(zipPath))
            {
                Need(archive.Entries.Count>=5&&archive.Entries.Count<=106&&
                    archive.Entries.All(e=>e.FullName==ManifestName||Pattern.IsMatch(e.FullName))&&
                    archive.Entries.Select(e=>e.FullName).Distinct(StringComparer.Ordinal).Count()==archive.Entries.Count);
                index=Parse<Index>(Read(archive.GetEntry(ManifestName),64*1024));
                Need(index.schemaVersion=="ngs.title-package.v1"&&index.publicationId!=null&&Official.IsMatch(index.publicationId)&&index.revision>=1&&
                     index.files!=null&&index.files.Length+1==archive.Entries.Count);
                long total=0;
                foreach(var file in index.files)
                {
                    Need(file!=null&&file.path!=null&&Pattern.IsMatch(file.path)&&!bytes.ContainsKey(file.path)&&
                         file.sha256!=null&&Sha.IsMatch(file.sha256)&&file.bytes>0&&file.bytes<=24*1024*1024);
                    total+=file.bytes;Need(total<=MaxBytes);
                    var entry=archive.GetEntry(file.path);Need(entry!=null&&entry.Length==file.bytes);
                    var data=Read(entry,checked((int)file.bytes));Need(Hash(data)==file.sha256);
                    bytes.Add(file.path,data);
                }
            }
            foreach(var key in new[]{TitleName,PublishedName,Sequence})Need(bytes.ContainsKey(key)&&bytes[key].Length<=128*1024);
            var source=Parse<Envelope>(bytes[PublishedName]);
            var meta=Parse<UnityMeta>(bytes[TitleName]);
            string titleId="title-"+index.publicationId.Substring(index.publicationId.Length-32);
            Need(source.id==index.publicationId&&source.revision==index.revision&&source.officialRequestId!=null&&Official.IsMatch(source.officialRequestId)&&
                source.content?.schemaVersion=="ngs.title-meta.v1"&&meta.schemaVersion=="ngs.unity-title.v1"&&meta.id==titleId&&meta.displayName==source.content.displayName&&
                string.IsNullOrEmpty(meta.nextScene)&&meta.background?.loopFolder==Loop&&source.content.background?.sequence!=null);
            // Link every imported asset against the exact publication/sequence, not merely the ZIP inventory.
            var check=index.files.ToDictionary(e=>e.path,StringComparer.Ordinal);
            var require=new HashSet<string>(new[]{TitleName,PublishedName,Sequence},StringComparer.Ordinal);
            var content=source.content;
            const string prefix="{\"sequence\":";
            var packedManifest=Utf8.GetString(bytes[Sequence]);
            Need(packedManifest.StartsWith(prefix,StringComparison.Ordinal)&&packedManifest.EndsWith("}",StringComparison.Ordinal)&&
                 Sha.IsMatch(content.background.sequence.sha256??"")&&
                 Hash(Utf8.GetBytes(packedManifest.Substring(prefix.Length,packedManifest.Length-prefix.Length-1)))==content.background.sequence.sha256);
            var native=Parse<Timeline>(bytes[Sequence]).sequence;
            Need(native!=null&&native.schemaVersion=="ngs.cinematic-sequence-result.v1"&&native.officialRequestId==content.background.sequence.id&&
                (native.masterFps==24||native.masterFps==16&&native.frameCount>=17&&native.frameCount<=81&&(native.frameCount-1)%4==0)&&meta.background?.fps==native.masterFps&&native.frameCount>=1&&native.frameCount<=96&&native.frames?.Length==native.frameCount&&
                native.playback?.speedCurve?.Length>0&&native.playback.durationFrames>0);
            for(int i=0;i<native.frameCount;i++)
            {
                var f=native.frames[i];string name=Loop+"/"+i.ToString("D4",System.Globalization.CultureInfo.InvariantCulture)+".png";
                Need(f!=null&&f.index==i&&Sha.IsMatch(f.sha256??"")&&check.TryGetValue(name,out var entry)&&entry.bytes==f.bytes&&entry.sha256==f.sha256);
                require.Add(name);
            }
            PinAt(check,Logo,content.logo,require);PinAt(check,Audio,content.bgm?.asset,require);
            Need((!HasPin(content.logo)?string.IsNullOrEmpty(meta.logoPng):meta.logoPng==Logo)&&
                (!HasPin(content.bgm?.asset)?string.IsNullOrEmpty(meta.bgm?.file):meta.bgm?.file==Audio));
            Need(meta.buttons?.Length==content.buttons?.Length&&meta.buttons!=null&&meta.buttons.Length>=1&&meta.buttons.Length<=2);
            for(int i=0;i<meta.buttons.Length;i++)
            {
                var button=content.buttons[i];string action=i==0?"enter":"quit",art="Art/"+action+".png";
                Need(button?.action==action&&meta.buttons[i]?.action==action&&
                    (!HasPin(button.asset)?string.IsNullOrEmpty(meta.buttons[i].png):meta.buttons[i].png==art));
                PinAt(check,art,button.asset,require);
                var sound=button.sound;
                var dto=meta.buttons[i].sound;
                string soundPath="Art/"+action+".wav";
                if(HasPin(sound?.asset))
                {
                    Need(Official.IsMatch(sound.asset.id??"")&&InVolume(sound.volume)&&
                         dto?.file==soundPath&&InVolume(dto.volume)&&dto.volume==sound.volume);
                    PinAt(check,soundPath,sound.asset,require);
                }
                else Need(string.IsNullOrEmpty(dto?.file));
            }
            Need(require.SetEquals(bytes.Keys));
            // JsonUtility materializes a default object for an absent inline field.
            // Write the pinned playback explicitly for older PngFolderClip readers
            // that prefer the wrapper field; values come only from the verified manifest.
            bytes[Sequence]=Utf8.GetBytes(packedManifest.Substring(0,packedManifest.Length-1)+
                ",\"playback\":"+JsonUtility.ToJson(native.playback)+"}");
            if(!AssetDatabase.IsValidFolder("Assets/NGS"))AssetDatabase.CreateFolder("Assets","NGS");
            if(!AssetDatabase.IsValidFolder(Root))AssetDatabase.CreateFolder("Assets/NGS","ImportedTitles");
            foreach(var node in new[]{"Assets","Assets/NGS",Root})Need((File.GetAttributes(node)&FileAttributes.ReparsePoint)==0);
            string path=AssetDatabase.GenerateUniqueAssetPath(Root+"/"+titleId+"-r"+index.revision);
            Need(!Directory.Exists(path));
            Directory.CreateDirectory(path);
            try
            {
                // Preserve all authored metadata fields; only inject the local scene the owner selected.
                if(!string.IsNullOrEmpty(nextScenePath))
                {
                    string text=Utf8.GetString(bytes[TitleName]);
                    var expression=new Regex(@"""nextScene""\s*:\s*""""");
                    Need(expression.Matches(text).Count==1&&!nextScenePath.Any(c=>c=='"'||c=='\\'||char.IsControl(c)));
                    bytes[TitleName]=Utf8.GetBytes(expression.Replace(text,_=>"\"nextScene\": \""+nextScenePath+"\"",1));
                }
                foreach(var row in bytes)
                {
                    string dest=path+"/"+row.Key;Directory.CreateDirectory(Path.GetDirectoryName(dest));
                    using(var output=new FileStream(dest,FileMode.CreateNew))output.Write(row.Value,0,row.Value.Length);
                }
                AssetDatabase.Refresh(ImportAssetOptions.ForceSynchronousImport);
                return NgsTitleConverter.Convert(path+"/"+TitleName,register);
            }
            catch
            {
                if(AssetDatabase.IsValidFolder(path))AssetDatabase.DeleteAsset(path);
                else if(Directory.Exists(path))Directory.Delete(path,true);
                throw;
            }
        }
    }
}
