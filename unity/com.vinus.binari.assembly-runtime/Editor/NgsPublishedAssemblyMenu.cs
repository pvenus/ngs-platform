using UnityEditor;
using UnityEditor.SceneManagement;
using UnityEngine;
using System;
using Vinus.Binari.Runtime.Internal;

namespace Vinus.Binari.Runtime.Editor
{
    internal static class NgsPublishedAssemblyMenu
    {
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
    }
}
