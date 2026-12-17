using System;
using UnityEditor;
using UnityEngine;
using Vinus.Binari.Runtime;

namespace Vinus.Binari.Runtime.Editor
{
    internal static class NgsAssemblyPrepareMenu
    {
        const string Menu="Tools/VINUS/Prepare NGS Assembly and Play";
        static bool preparing;
        static BinariAssemblyPlayer Selected=>Selection.activeGameObject?
            Selection.activeGameObject.GetComponent<BinariAssemblyPlayer>():null;
        [MenuItem(Menu,true)]
        static bool Validate()=>!preparing&&!EditorApplication.isPlayingOrWillChangePlaymode&&Selected&&Selected.HasNgsSource;
        [MenuItem(Menu)]
        static async void Execute()
        {
            var player=Selected;
            preparing=true;
            try
            {
                if(!player.gameObject.scene.IsValid()||string.IsNullOrEmpty(player.gameObject.scene.path)||player.gameObject.scene.isDirty)
                    throw new InvalidOperationException("Save the scene before preparing NGS playback.");
                await player.PrepareForEditorPlayAsync();
                EditorApplication.isPlaying=true;
            }
            catch(Exception error){ Debug.LogError("NGS playback preparation failed: "+error.Message); }
            finally { preparing=false; }
        }
    }
}
