using System;
using System.IO;
using System.Threading;
using System.Threading.Tasks;
using UnityEngine;
using Vinus.Binari.Runtime.Internal;

namespace Vinus.Binari.Runtime
{
    [DisallowMultipleComponent]
    [AddComponentMenu("VINUS/NGS Assembly Player")]
    public sealed class BinariAssemblyPlayer : MonoBehaviour
    {
        [Tooltip("Use an explicitly downloaded, sealed package instead of an NGS connection.")]
        [SerializeField] string packageDirectory;
        [SerializeField] string ngsServiceUrl, ngsProjectId, ngsAssemblyId;
        [SerializeField] Font regular,strong;
        BinariPublishedBillboardRoute route;
        string entryError, sessionToken;
        Task<string> preparing;
        CancellationTokenSource stopping;
#if UNITY_EDITOR
        string editorPreparedPath;
#endif
        public bool Ready=>route&&route.ProductionReady;
        public string StartupError=>entryError??(route?route.ProductionError:null);
        public string CurrentMap=>route?route.ProductionMap:null;
        public int MapCount=>route?route.ProductionMapCount:0;
        public bool IsPreparing=>preparing!=null;
        public bool HasNgsSource=>!string.IsNullOrWhiteSpace(ngsServiceUrl)||!string.IsNullOrWhiteSpace(ngsAssemblyId);

        void CheckConfigurable()
        {
            if(route||preparing!=null||isActiveAndEnabled&&Application.isPlaying)
                throw new InvalidOperationException("Choose the playback source before activating the player.");
        }
        public void SetPackageDirectory(string path)
        {
            CheckConfigurable();
            packageDirectory=path;
            ngsServiceUrl=ngsProjectId=ngsAssemblyId=sessionToken=null;
        }
        public void SetNgsSource(string serviceUrl,string projectId,string assemblyId,string readSessionBearer=null)
        {
            CheckConfigurable();
            packageDirectory=null;
            ngsServiceUrl=serviceUrl;
            ngsProjectId=projectId;
            ngsAssemblyId=assemblyId;
            sessionToken=readSessionBearer;
        }
        Task<string> Fetch(CancellationToken token)=>NgsAssemblyDownload.PrepareAsync(
            ngsServiceUrl,ngsProjectId,ngsAssemblyId,Path.Combine(Application.persistentDataPath,"NGSAssemblyPlayback"),sessionToken,token);
        void Awake()
        {
            try
            {
                var explicitPath=ProductionAssemblyLayout.PackageArgument(Environment.GetCommandLineArgs());
                if(explicitPath!=null) { StartPackage(explicitPath); return; }
                if(HasNgsSource)
                {
#if UNITY_EDITOR
                    // Written only by the explicit Prepare and Play command immediately before this Play.
                    var key=PreparedPathKey;
                    var path=UnityEditor.SessionState.GetString(key,"");
                    UnityEditor.SessionState.EraseString(key);
                    if(!string.IsNullOrEmpty(path)){ StartPackage(path); return; }
#endif
                    stopping=new CancellationTokenSource();
                    preparing=Fetch(stopping.Token);
                    return;
                }
                StartPackage(packageDirectory);
            }
            catch(Exception error) { Reject(error); }
        }
        void StartPackage(string path)
        {
            var child=new GameObject("Published NGS assembly");
            child.SetActive(false);
            child.transform.SetParent(transform,false);
            try
            {
                route=child.AddComponent<BinariPublishedBillboardRoute>();
                route.ConfigureProductionPackage(ProductionAssemblyLayout.ResolvePath(path),regular,strong);
                child.SetActive(true);
            }
            catch { Destroy(child);route=null;throw; }
        }
        void Reject(Exception error)
        {
            entryError=error.Message;
            Debug.LogError("NGS_FORMAL_ASSEMBLY_PACKAGE_REJECTED "+entryError,this);
        }
        void Update()=>PumpDownload();
        void PumpDownload()
        {
            if(preparing==null||!preparing.IsCompleted)return;
            var result=preparing;
            preparing=null;
            stopping?.Dispose();
            stopping=null;
            try { StartPackage(result.GetAwaiter().GetResult()); }
            catch(Exception error){ Reject(error); }
        }
        void OnDestroy()
        {
            stopping?.Cancel();
            stopping?.Dispose();
        }
#if UNITY_EDITOR
        string PreparedPathKey=>"Vinus.NGS.Prepared/"+UnityEditor.GlobalObjectId.GetGlobalObjectIdSlow(this);
        public async Task PrepareForEditorPlayAsync(CancellationToken cancellationToken=default)
        {
            if(Application.isPlaying||!HasNgsSource)throw new InvalidOperationException("Select an NGS source before preparing editor playback.");
            var key=PreparedPathKey;
            UnityEditor.SessionState.EraseString(key);
            editorPreparedPath=await Fetch(cancellationToken);
            cancellationToken.ThrowIfCancellationRequested();
            UnityEditor.SessionState.SetString(key,editorPreparedPath);
        }
        internal void PumpStartupForBatch()
        {
            PumpDownload();
            if(route)route.PumpProductionStartup();
        }
#endif
        void OnGUI()
        {
            if(!string.IsNullOrEmpty(entryError))
                GUI.Label(new Rect(18,18,Screen.width-36,100),entryError);
            else if(IsPreparing)
                GUI.Label(new Rect(18,18,Screen.width-36,100),"NGS playback: checking and loading the latest published revision…");
        }
    }
}
