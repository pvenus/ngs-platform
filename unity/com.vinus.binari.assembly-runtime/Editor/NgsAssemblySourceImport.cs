using System;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Text.RegularExpressions;
using System.Threading.Tasks;
using UnityEngine;
using Vinus.Binari.Runtime.Internal;

namespace Vinus.Binari.Runtime.Editor
{
    // The compiler is editor-only. The player only sees the verified local package.
    internal static class NgsAssemblySourceImport
    {
        [Serializable] sealed class Result { public string id, officialRequestId, path; public int revision; }
        [Serializable] sealed class Identity { public string assemblyId, schemaVersion; public int revision; }
        [Serializable] sealed class Map { public Pin start; }
        [Serializable] sealed class Pin { public int revision; public string officialRequestId; }

        static string Quote(string value)
        {
            if(value==null||value.IndexOfAny(new[]{'\0','\n','\r'})>=0)throw new ArgumentException("Invalid NGS compiler argument.");
            return "\""+Regex.Replace(value,@"(\\*)(\""|$)",m=>m.Groups[1].Value+m.Groups[1].Value+
                (m.Groups[2].Value.Length==0?"":"\\\""))+"\"";
        }

        internal static async Task<string> PrepareAsync(string origin,string project,string assembly,string cache)
        {
            var package=UnityEditor.PackageManager.PackageInfo.FindForAssembly(typeof(NgsAssemblySourceImport).Assembly);
            if(package==null)throw new InvalidOperationException("NGS Assembly Runtime package path is unavailable.");
            var script=Path.Combine(package.resolvedPath,"Editor","SourceCompiler~","unity_source_import.py");
            if(!File.Exists(script))throw new InvalidOperationException("Install the complete NGS Assembly Runtime editor package.");
            var python=Environment.GetEnvironmentVariable("NGS_SOURCE_PYTHON");
            if(string.IsNullOrWhiteSpace(python))python=Application.platform==RuntimePlatform.WindowsEditor?"python":"python3";
            var info=new ProcessStartInfo {
                FileName=python,UseShellExecute=false,CreateNoWindow=true,
                RedirectStandardOutput=true,RedirectStandardError=true,
                Arguments=string.Join(" ",new[]{script,"--origin",origin,"--project",project,"--assembly",assembly,
                    "--cache",cache}.Select(Quote))
            };
            info.EnvironmentVariables["PYTHONDONTWRITEBYTECODE"]="1";
            string stdout,stderr;
            int code;
            try {
                using var child=Process.Start(info)??throw new IOException("NGS compiler process did not start.");
                var output=child.StandardOutput.ReadToEndAsync();
                var error=child.StandardError.ReadToEndAsync();
                await Task.Run(()=>child.WaitForExit());
                stdout=await output;stderr=await error;code=child.ExitCode;
            }
            catch(System.ComponentModel.Win32Exception error) {
                throw new InvalidOperationException("Install Python 3.9+ or set NGS_SOURCE_PYTHON for the Unity editor.",error);
            }
            if(code!=0)throw new InvalidOperationException("NGS source import failed: "+stderr.Trim());
            var result=JsonUtility.FromJson<Result>(stdout);
            if(result==null||result.id!=assembly||result.revision<1||
                !Regex.IsMatch(result.officialRequestId??"", @"\Arequest[.]official[.][0-9a-f]{64}\z")||
                string.IsNullOrWhiteSpace(result.path))
                throw new InvalidDataException("NGS source import returned an invalid revision.");
            var path=ProductionAssemblyLayout.CheckedFile(cache,Path.GetFileName(result.path));
            if(Path.GetFullPath(result.path)!=path)throw new InvalidDataException("NGS source import wrote outside its cache.");
            var manifest=JsonUtility.FromJson<AssemblyStartupCache.Index>(File.ReadAllText(ProductionAssemblyLayout.CheckedFile(path,"preload-manifest.json")));
            AssemblyStartupCache.ValidateIndex(manifest,true);
            foreach(var f in manifest.files)
                if(!NgsAssemblyDownload.ValidFile(ProductionAssemblyLayout.CheckedFile(path,f.path),f))
                    throw new InvalidDataException("NGS imported file failed verification: "+f.path);
            var identity=JsonUtility.FromJson<Identity>(File.ReadAllText(ProductionAssemblyLayout.CheckedFile(path,"assembly-package.json")));
            var pin=JsonUtility.FromJson<Map>(File.ReadAllText(ProductionAssemblyLayout.CheckedFile(path,"Map/route.json")))?.start;
            if(identity?.assemblyId!=assembly||identity.revision!=result.revision||
                identity.schemaVersion!=ProductionAssemblyLayout.PackageSchema||pin?.revision!=result.revision||
                pin.officialRequestId!=result.officialRequestId)
                throw new InvalidDataException("NGS imported package does not match the published source revision.");
            return path;
        }
    }
}
