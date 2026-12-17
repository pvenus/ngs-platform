using System;
using System.IO;
using UnityEngine;
using Vinus.Binari.Runtime.Internal;

namespace Vinus.Binari.Runtime
{
    [DisallowMultipleComponent]
    [AddComponentMenu("VINUS/NGS Assembly Player")]
    public sealed class BinariAssemblyPlayer : MonoBehaviour
    {
        [Tooltip("Absolute path to a sealed snapshot staged before launch, for explicit offline runs.")]
        [SerializeField] string packageDirectory;
        [Tooltip("Optional snapshot directory, relative to StreamingAssets, included explicitly when packaging a desktop player.")]
        [SerializeField] string streamingAssetsSnapshot;
        [Tooltip("Used only by the Unity Editor before Play, never by the running player.")]
        [SerializeField] string ngsServiceUrl, ngsProjectId, ngsAssemblyId;
        [SerializeField] Font regular,strong;
        BinariPublishedBillboardRoute route;
        string entryError;
        public bool Ready=>route&&route.ProductionReady;
        public string StartupError=>entryError??(route?route.ProductionError:null);
        public string CurrentMap=>route?route.ProductionMap:null;
        public int MapCount=>route?route.ProductionMapCount:0;

        void CheckConfigurable()
        {
            if(route||isActiveAndEnabled&&Application.isPlaying)
                throw new InvalidOperationException("Choose the playback source before activating the player.");
        }
        public void SetPackageDirectory(string path)
        {
            CheckConfigurable();
            packageDirectory=path;
            ngsServiceUrl=ngsProjectId=ngsAssemblyId=null;
        }
#if UNITY_EDITOR
        internal bool HasNgsSource=>!string.IsNullOrWhiteSpace(ngsServiceUrl)||!string.IsNullOrWhiteSpace(ngsAssemblyId);
        internal string NgsServiceUrl=>ngsServiceUrl;
        internal string NgsProjectId=>ngsProjectId;
        internal string NgsAssemblyId=>ngsAssemblyId;
        internal string PreparedPathKey=>"Vinus.NGS.Prepared/"+UnityEditor.GlobalObjectId.GetGlobalObjectIdSlow(this);
        public void SetNgsSource(string serviceUrl,string projectId,string assemblyId)
        {
            CheckConfigurable();
            packageDirectory=null;
            ngsServiceUrl=serviceUrl;
            ngsProjectId=projectId;
            ngsAssemblyId=assemblyId;
        }
        internal void PumpStartupForBatch()
        {
            if(route)route.PumpProductionStartup();
        }
#endif
        void Awake()
        {
            try
            {
                var explicitPath=ProductionAssemblyLayout.PackageArgument(Environment.GetCommandLineArgs());
                if(explicitPath!=null) { StartPackage(explicitPath); return; }
#if UNITY_EDITOR
                if(HasNgsSource)
                {
                    var key=PreparedPathKey;
                    var path=UnityEditor.SessionState.GetString(key,"");
                    UnityEditor.SessionState.EraseString(key);
                    if(string.IsNullOrWhiteSpace(path))
                        throw new InvalidOperationException("Prepare the NGS assembly in the Editor before entering Play.");
                    StartPackage(path);
                    return;
                }
#endif
                if(!string.IsNullOrWhiteSpace(streamingAssetsSnapshot))
                {
                    if(!Directory.Exists(Application.streamingAssetsPath))
                        throw new InvalidOperationException("This device does not expose StreamingAssets as a local directory.");
                    StartPackage(ProductionAssemblyLayout.CheckedFile(Application.streamingAssetsPath,streamingAssetsSnapshot));
                    return;
                }
                StartPackage(packageDirectory);
            }
            catch(Exception error)
            {
                entryError=error.Message;
                Debug.LogError("NGS_FORMAL_ASSEMBLY_PACKAGE_REJECTED "+entryError,this);
            }
        }
        void StartPackage(string path)
        {
            var resolved=ProductionAssemblyLayout.ResolvePath(path);
            var child=new GameObject("Published NGS assembly");
            child.SetActive(false);
            child.transform.SetParent(transform,false);
            try
            {
                route=child.AddComponent<BinariPublishedBillboardRoute>();
                route.ConfigureProductionPackage(resolved,regular,strong);
                child.SetActive(true);
            }
            catch { Destroy(child);route=null;throw; }
        }
        void OnGUI()
        {
            if(!string.IsNullOrEmpty(entryError))
                GUI.Label(new Rect(18,18,Screen.width-36,100),entryError);
        }
    }
}
