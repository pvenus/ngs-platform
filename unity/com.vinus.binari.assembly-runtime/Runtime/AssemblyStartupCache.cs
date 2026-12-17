using System;
using System.Collections.Generic;
using System.IO;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;

namespace Vinus.Binari.Runtime.Internal
{
    // Raw bytes are fully loaded and verified before Play starts. Texture uploads
    // that are not needed by the opening are deliberately deferred until use.
    internal sealed class AssemblyStartupCache
    {
        [Serializable] internal sealed class Index { public string schemaVersion; public Entry[] files; }
        [Serializable] internal sealed class Entry { public string path,sha256; public long bytes; }
        readonly Dictionary<string,(byte[] bytes,string digest)> entries=new(StringComparer.Ordinal);
        internal static AssemblyStartupCache Load(string root,Index index,CancellationToken cancel,Action<int> progress,bool formal=false)
        {
            ValidateIndex(index,formal);
            var cache=new AssemblyStartupCache();
            for(var i=0;i<index.files.Length;i++)
            {
                cancel.ThrowIfCancellationRequested();
                var x=index.files[i];
                var path=formal?ProductionAssemblyLayout.CheckedFile(root,x.path):Path.Combine(root,x.path);
                if(!File.Exists(path)||new FileInfo(path).Length!=x.bytes)
                    throw new InvalidDataException("파일 누락 또는 크기 변경: "+x.path);
                var bytes=File.ReadAllBytes(path);
                using var hash=SHA256.Create();
                var digest=BitConverter.ToString(hash.ComputeHash(bytes)).Replace("-","").ToLowerInvariant();
                if(digest!=x.sha256||!cache.entries.TryAdd(x.path,(bytes,digest)))
                    throw new InvalidDataException("파일 해시 불일치 또는 중복: "+x.path);
                progress(i+1);
            }
            return cache;
        }
        internal static void ValidateIndex(Index index,bool formal)
        {
            if(index?.schemaVersion!="ngs.unity-assembly-preload.v1"||index.files==null||
               index.files.Length<1||index.files.Length>20000)throw new InvalidDataException("조립 패키지 파일 목록이 올바르지 않아요.");
            if(formal)ProductionAssemblyLayout.ValidateManifest(index);
            long total=0;
            for(var i=0;i<index.files.Length;i++)
            {
                var x=index.files[i];
                if(x==null||!Regex.IsMatch(x.path??"",@"\A(?:[A-Za-z0-9_-][A-Za-z0-9_.-]*/)*[A-Za-z0-9_-][A-Za-z0-9_.-]*\.(json|png|wav)\z")||
                   !Regex.IsMatch(x.sha256??"", @"\A[0-9a-f]{64}\z")||x.bytes<1||x.bytes>96*1024*1024||
                   (total+=x.bytes)>768L*1024*1024)
                    throw new InvalidDataException("조립 사전 로딩 파일 목록에 잘못된 항목이 있어요.");
            }
        }
        internal byte[] Read(string path,string hash=null)
        {
            if(!entries.TryGetValue(path,out var entry)||(hash!=null&&entry.digest!=hash))
                throw new InvalidDataException("사전 로딩에 없는 파일 또는 해시: "+path);
            return entry.bytes;
        }
        internal string Text(string path)=>Encoding.UTF8.GetString(Read(path));
    }
}
