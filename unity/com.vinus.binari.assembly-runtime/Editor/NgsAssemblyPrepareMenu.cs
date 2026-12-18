using System;
using System.IO;
using System.Linq;
using UnityEditor;
using UnityEngine;
using Vinus.Binari.Runtime.Internal;

namespace Vinus.Binari.Runtime.Editor
{
    [InitializeOnLoad]
    internal static class NgsAssemblyPrepareMenu
    {
        const string Menu="Tools/VINUS/Prepare NGS Assembly and Play";
        static bool preparing,enterPreparedPlay;
        static NgsAssemblyPrepareMenu()=>EditorApplication.playModeStateChanged+=OnPlayModeChange;
        static BinariAssemblyPlayer[] ConfiguredPlayers()=>UnityEngine.Object.FindObjectsByType<BinariAssemblyPlayer>(FindObjectsSortMode.None)
            .Where(p=>p.HasNgsSource&&p.isActiveAndEnabled&&p.gameObject.scene.IsValid()).ToArray();
        [MenuItem(Menu,true)]
        static bool Validate()=>!preparing&&!EditorApplication.isPlayingOrWillChangePlaymode&&ConfiguredPlayers().Length>0;
        [MenuItem(Menu)]
        static void Execute()=>PrepareAndPlay();

        static void OnPlayModeChange(PlayModeStateChange state)
        {
            if(state!=PlayModeStateChange.ExitingEditMode)return;
            if(enterPreparedPlay) { enterPreparedPlay=false; return; }
            // Command-line snapshot is explicit offline preparation and never consults NGS.
            if(ProductionAssemblyLayout.PackageArgument(Environment.GetCommandLineArgs())!=null)return;
            if(ConfiguredPlayers().Length==0)return;
            EditorApplication.isPlaying=false;
            if(!preparing)EditorApplication.delayCall+=PrepareAndPlay;
        }
        static async void PrepareAndPlay()
        {
            if(preparing||EditorApplication.isPlayingOrWillChangePlaymode)return;
            var players=ConfiguredPlayers();
            if(players.Length==0)return;
            preparing=true;
            string key=null;
            try
            {
                if(players.Length!=1)throw new InvalidOperationException("Only one active configured NGS player may start gameplay.");
                var player=players[0];
                var scene=player.gameObject.scene;
                if(string.IsNullOrEmpty(scene.path)||scene.isDirty)
                    throw new InvalidOperationException("Save the NGS assembly scene before preparing Play.");
                key=player.PreparedPathKey;
                SessionState.EraseString(key);
                var source=(player.NgsServiceUrl,player.NgsProjectId,player.NgsAssemblyId);
                var cache=Path.Combine(Application.persistentDataPath,"NGSAssemblySource");
                var progress=Progress.Start("Prepare NGS Assembly","Importing the latest NGS authoring data and required resources.",Progress.Options.Indefinite);
                string path;
                try { path=await NgsAssemblySourceImport.PrepareAsync(source.Item1,source.Item2,source.Item3,cache); }
                finally { Progress.Remove(progress); }
                if(!player||player.gameObject.scene.isDirty||player.PreparedPathKey!=key||
                   source!=(player.NgsServiceUrl,player.NgsProjectId,player.NgsAssemblyId)||
                   ConfiguredPlayers().Length!=1||EditorApplication.isPlayingOrWillChangePlaymode)
                    throw new InvalidOperationException("The NGS scene changed during preparation. Enter Play again.");
                SessionState.SetString(key,path);
                Debug.Log("NGS_ASSEMBLY_EDITOR_PREPARED "+player.NgsAssemblyId);
                enterPreparedPlay=true;
                EditorApplication.isPlaying=true;
            }
            catch(Exception error)
            {
                enterPreparedPlay=false;
                if(key!=null)SessionState.EraseString(key);
                Debug.LogError("NGS playback preparation failed before Play: "+error.Message);
            }
            finally { preparing=false; }
        }
    }
}
