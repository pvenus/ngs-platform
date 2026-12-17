using System;
using System.IO;
using UnityEditor;
using UnityEngine;
using Vinus.Binari.Runtime.Internal;

namespace Vinus.Binari.Runtime.Editor
{
    /// <summary>Explicitly stages a sealed snapshot for an offline desktop player build.</summary>
    public static class NgsAssemblyBuildSnapshot
    {
        public const string DefaultRelativePath="NGS/PublishedAssembly";

        public static string Stage(string preparedDirectory,string relativePath=DefaultRelativePath)
        {
            if(EditorApplication.isPlayingOrWillChangePlaymode)
                throw new InvalidOperationException("Stage the published snapshot before entering Play.");
            var source=ProductionAssemblyLayout.ResolvePath(preparedDirectory);
            var assets=Application.streamingAssetsPath;
            var destination=ProductionAssemblyLayout.CheckedFile(assets,relativePath);
            if(Directory.Exists(destination)||File.Exists(destination))
                throw new IOException("Build snapshot already exists. Choose an empty relative directory or explicitly remove the old staged revision.");
            var manifest=File.ReadAllText(ProductionAssemblyLayout.CheckedFile(source,"preload-manifest.json"));
            var index=JsonUtility.FromJson<AssemblyStartupCache.Index>(manifest);
            AssemblyStartupCache.ValidateIndex(index,true);
            // Keep temporary copies out of Assets so Unity never imports partial resources.
            var partial=Path.Combine(Path.GetDirectoryName(Application.dataPath),"Library","NGSBuildStage",Guid.NewGuid().ToString("N"));
            Directory.CreateDirectory(partial);
            try
            {
                foreach(var item in index.files)
                {
                    var copy=ProductionAssemblyLayout.CheckedFile(partial,item.path);
                    Directory.CreateDirectory(Path.GetDirectoryName(copy));
                    File.Copy(ProductionAssemblyLayout.CheckedFile(source,item.path),copy);
                    if(!NgsAssemblyDownload.ValidFile(copy,item))
                        throw new InvalidDataException("Staged NGS resource failed verification: "+item.path);
                }
                File.WriteAllText(Path.Combine(partial,"preload-manifest.json"),manifest);
                Directory.CreateDirectory(Path.GetDirectoryName(destination));
                Directory.Move(partial,destination);
            }
            finally { if(Directory.Exists(partial))Directory.Delete(partial,true); }
            AssetDatabase.Refresh();
            return destination;
        }

        [MenuItem("Tools/VINUS/Stage Published Assembly for Offline Build")]
        static void StageFromMenu()
        {
            var folder=EditorUtility.OpenFolderPanel("Choose the sealed NGS assembly snapshot","","");
            if(string.IsNullOrEmpty(folder))return;
            try
            {
                Stage(folder);
                Debug.Log("NGS offline build snapshot prepared. Set Streaming Assets Snapshot on your player to "+DefaultRelativePath+".");
            }
            catch(Exception error){Debug.LogError("NGS offline build snapshot rejected: "+error.Message);}
        }
    }
}
