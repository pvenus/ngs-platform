using System;
using System.IO;
using UnityEditor;
using UnityEditor.SceneManagement;
using UnityEngine;
using Vinus.Binari.Runtime.Internal;

namespace Vinus.Binari.Runtime.Editor
{
    [InitializeOnLoad]
    public static class BinariAssemblyVerifier
    {
        const string SessionKey="Vinus.Binari.PrintPackageVerification";
        static double enteredAt;
        static BinariAssemblyVerifier()=>EditorApplication.update+=Check;
        public static void Run()
        {
            if(!Application.isBatchMode)throw new InvalidOperationException("Run the package verifier from Unity batch mode.");
            try
            {
                var path=ProductionAssemblyLayout.ResolvePath(ProductionAssemblyLayout.PackageArgument(Environment.GetCommandLineArgs()));
                const string sourceScene="Packages/com.vinus.binari.assembly-runtime/Scenes/NGSAssemblyProduction.unity";
                var transient=AssetDatabase.GenerateUniqueAssetPath("Assets/__NGSVerification.unity");
                if(!AssetDatabase.CopyAsset(sourceScene,transient))
                    throw new InvalidOperationException("The production bootstrap scene could not be staged.");
                SessionState.SetString(SessionKey+".Scene",transient);
                var scene=EditorSceneManager.OpenScene(transient);
                var roots=scene.GetRootGameObjects();
                if(roots.Length!=1||roots[0].GetComponent<BinariAssemblyPlayer>() is not { } player)
                    throw new InvalidOperationException("The production bootstrap scene is missing or invalid.");
                player.SetPackageDirectory(path);
                SessionState.SetBool(SessionKey,true);
                Application.runInBackground=true;
                EditorApplication.isPlaying=true;
            }
            catch(Exception error)
            {
                Debug.LogError("NGS_FORMAL_VERIFY_FAILURE "+error.Message);
                CleanupScene();
                EditorApplication.Exit(1);
            }
        }
        [MenuItem("VINUS/NGS/Open Published Assembly")]
        public static void Open()
        {
            var path=EditorUtility.OpenFolderPanel("Select a compiled NGS assembly directory","","");
            if(string.IsNullOrWhiteSpace(path))return;
            if(!EditorSceneManager.SaveCurrentModifiedScenesIfUserWantsTo())return;
            try{BuildScene(ProductionAssemblyLayout.ResolvePath(path));}
            catch(Exception error){EditorUtility.DisplayDialog("Invalid NGS assembly",error.Message,"OK");}
        }
        static void BuildScene(string path)
        {
            EditorSceneManager.NewScene(NewSceneSetup.EmptyScene,NewSceneMode.Single);
            var player=new GameObject("NGS Assembly Player").AddComponent<BinariAssemblyPlayer>();
            player.SetPackageDirectory(path);
            EditorSceneManager.MarkSceneDirty(player.gameObject.scene);
        }
        static void Check()
        {
            if(!SessionState.GetBool(SessionKey,false)||!EditorApplication.isPlaying)return;
            if(enteredAt==0)enteredAt=EditorApplication.timeSinceStartup;
            var player=UnityEngine.Object.FindAnyObjectByType<BinariAssemblyPlayer>();
            if(!player||EditorApplication.timeSinceStartup-enteredAt>60)
            {Finish(1,"No playable published assembly started.");return;}
            player.PumpStartupForBatch();
            if(player.StartupError is { } error){Finish(1,error);return;}
            if(!player.Ready)
            {EditorApplication.QueuePlayerLoopUpdate();return;}
            if(player.MapCount<1||string.IsNullOrWhiteSpace(player.CurrentMap))
            {Finish(1,"No published map was loaded.");return;}
            Finish(0,$"maps={player.MapCount}; start={player.CurrentMap}");
        }
        static void CleanupScene()
        {
            var path=SessionState.GetString(SessionKey+".Scene","");
            SessionState.EraseString(SessionKey+".Scene");
            if(!string.IsNullOrEmpty(path))
            {
                // No Preview/Game scene changes are written back into the tested package.
                FileUtil.DeleteFileOrDirectory(path);
                FileUtil.DeleteFileOrDirectory(path+".meta");
            }
        }
        static void Finish(int code,string message)
        {
            SessionState.EraseBool(SessionKey);
            if(code==0)Debug.Log("NGS_FORMAL_BLANK_PROJECT_PASS "+message);
            else Debug.LogError("NGS_FORMAL_VERIFY_FAILURE "+message);
            CleanupScene();
            EditorApplication.Exit(code);
        }
    }
}
