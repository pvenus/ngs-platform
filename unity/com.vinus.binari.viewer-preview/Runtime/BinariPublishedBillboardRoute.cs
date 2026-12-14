using System;
using System.IO;
using System.Collections;
using System.Linq;
using System.Collections.Generic;
using UnityEngine;
using UnityEngine.Rendering;
using Vinus.Binari.ViewerAsset.Placement;
using Layer = Vinus.Binari.ViewerAsset.Placement.PlacementLayer;
using PlacementRuntime = Vinus.Binari.ViewerAsset.Placement.BackgroundPlacement;
using Poi = Vinus.Binari.ViewerAsset.Placement.PublishedPointRoute.Point;
using Link = Vinus.Binari.ViewerAsset.Placement.PublishedPointRoute.Portal;

namespace Vinus.Binari.ViewerAsset
{
    // Published five-map route rendered as 2D cards in a fixed perspective camera.
    public sealed class BinariPublishedBillboardRoute : MonoBehaviour
    {
        [Serializable] sealed class SpatialPlan
        {
            public string schema,schemaVersion,bundleId,officialRequestId,settingsOfficialRequestId;
            public int settingsRevision;
            public int revision;
            public SpatialCanvas canvas;
            public CameraProfile camera;
            public PerspectiveProfile perspective;
            public MovementBoundary boundary;
            public SpatialProp[] props;
            public SpatialObstacle[] obstacles;
        }
        [Serializable] sealed class SpatialCanvas { public int width,height; }
        [Serializable] sealed class CameraProfile { public float pitch,fov,eyeHeight,eyeZ; }
        [Serializable] sealed class PerspectiveProfile { public float strength,depthUnits; }
        [Serializable] sealed class MovementBoundary { public float left,right,near,fallbackFar; }
        [Serializable] sealed class SpatialProp { public string id,contact; public float height; public bool setsDepth; }
        [Serializable] sealed class SpatialObstacle { public string shape; public float x,y,width,height,angle; }

        sealed class Exit { public Link link; public Vector3 approach; public float activateRadius; public Transform marker; }

        [Serializable] sealed class Frame { public string path; }
        [Serializable] sealed class Clip { public string direction,motion; public Frame[] frames; }
        [Serializable] sealed class Actor { public Clip[] clips; }

        [Header("Deep-area actor compensation (normalized canvas rows)")]
        [SerializeField, Range(0f,1f)] float deepCompensationStart=.764f;
        [SerializeField, Range(0f,1f)] float deepCompensationFull=.556f;
        [SerializeField, Range(0f,.5f)] float deepMoveBoost=.25f;
        [SerializeField, Range(0f,.5f)] float deepSpriteBoost=.20f;

        const float W=2560f,H=1440f;
        // Unflagged props sit behind the actor and every opted-in depth-sorted prop.
        const int PropBehindActorOrder=-18000, ActorOrder=100;
        sealed class ForegroundCard
        {
            public MeshRenderer renderer;
            public List<(float x,float row)> profile;
            public float rearOffset;
            public float fallbackRow;
            public int layerOrder;
        }
        readonly List<ForegroundCard> foregroundCards=new List<ForegroundCard>();
        readonly List<UnityEngine.Object> assets=new List<UnityEngine.Object>();
        readonly List<UnityEngine.Object> mapAssets=new List<UnityEngine.Object>();
        readonly List<Exit> exits=new List<Exit>();
        PublishedPointRoute snapshot;
        Transform currentMap;
        string mapId;
        float farRow, fade,walkFarRow;
        SpatialPlan spatial;
        float WalkFarRow=>walkFarRow;
        bool buildingMap, switching;
        Texture2D veil;
        Exit nearby;
        readonly Dictionary<string,Sprite> frames=new Dictionary<string,Sprite>();
        readonly Dictionary<string,Clip> clips=new Dictionary<string,Clip>();
        Transform route;
        CharacterController player;
        SpriteRenderer body;
        Camera view;
        Shader artShader;
        string actorFolder,direction="s";
        float animTime;
        T Keep<T>(T asset) where T:UnityEngine.Object { (buildingMap?mapAssets:assets).Add(asset);return asset; }

        void Awake()
        {
            snapshot=PublishedPointRoute.Load(PublishedPointRoute.ActiveDirectory("PublishedBillboardRoute"));
            actorFolder=PublishedPointRoute.ActiveDirectory("BinariViewer3D");
            artShader=Shader.Find("Vinus/Binari/Viewer Sample Texture");
            if(!artShader)throw new InvalidOperationException("Billboard route shader not available.");
            var actorFile=Path.Combine(actorFolder,"ViewerActor.json");
            if(File.Exists(actorFile))
            {
                var actor=JsonUtility.FromJson<Actor>(File.ReadAllText(actorFile));
                foreach(var clip in actor?.clips??Array.Empty<Clip>())clips[clip.motion+":"+clip.direction]=clip;
            }
            view=Child("Fixed Perspective · 2560×1440",transform).gameObject.AddComponent<Camera>();
            view.gameObject.tag="MainCamera";
            view.clearFlags=CameraClearFlags.SolidColor;view.backgroundColor=new Color(.025f,.03f,.053f);
            view.nearClipPlane=.2f;view.farClipPlane=180;view.fieldOfView=31.018127f;view.aspect=W/H;
            view.transform.SetPositionAndRotation(new Vector3(0,2.927711f,-14.407089f),Quaternion.Euler(2f,0f,0f));
            FitCamera();
            route=Child("Published route · World X / height / depth",transform);
            veil=Keep(new Texture2D(1,1));veil.SetPixel(0,0,Color.black);veil.Apply();
            var p=Child("Seojin · 3D character controller",route);
            player=p.gameObject.AddComponent<CharacterController>();
            player.height=1.68f;player.radius=.24f;player.center=Vector3.up*.84f;player.skinWidth=.035f;
            player.enabled=false;
            body=Child("Published 8-direction character",p).gameObject.AddComponent<SpriteRenderer>();
            body.sharedMaterial=MaterialFor(null,Color.white);
            body.transform.rotation=Quaternion.Euler(0f,view.transform.eulerAngles.y,0f);
            var marker=Keep(new Texture2D(12,20)); var markerPixels=new Color32[240];
            for(int row=0;row<20;row++)for(int col=0;col<12;col++)
                if(Mathf.Abs(col-5.5f)*.8f+Mathf.Abs(row-9.5f)*.35f<6.5f)
                    markerPixels[row*12+col]=new Color32(120,235,218,220);
            marker.SetPixels32(markerPixels);marker.Apply();
            body.sprite=Keep(Sprite.Create(marker,new Rect(0,0,12,20),new Vector2(.5f,0f),10f));
            var spawn=snapshot.Start;
            LoadMap(spawn.bundleId,new Poi{x=spawn.x,y=spawn.y});
            UpdateActor("walk","s",0);
            Debug.Log($"BILLBOARD_ROUTE_READY maps={snapshot.Maps.Count} portals={snapshot.Count} start=r{snapshot.StartRevision}");
        }

        void LoadMap(string next,Poi arrival)
        {
            var (folder,plan)=snapshot.OpenMap(next);
            spatial=JsonUtility.FromJson<SpatialPlan>(File.ReadAllText(Path.Combine(folder,"map-spatial-placement.json")));
            ValidateSpatial(spatial,plan);
            if(spatial.settingsRevision>0&&spatial.settingsOfficialRequestId!=snapshot.PresentationOfficialRequestId)
                throw new InvalidDataException("The 3D settings do not match the published route.");
            player.enabled=false;
            if(currentMap){currentMap.gameObject.SetActive(false);Release(currentMap.gameObject);}
            foreach(var a in mapAssets)if(a)Release(a);
            mapAssets.Clear();exits.Clear();foregroundCards.Clear();nearby=null;
            mapId=next;
            var outgoing=snapshot.From(next);
            farRow=spatial.boundary.fallbackFar;
            walkFarRow=farRow;
            currentMap=Child("Published map "+next.Substring(18,8)+" r"+plan.revision,route);
            buildingMap=true;
            try{
                var cards=Child("Original 2D billboard layers",currentMap);
                var contacts=Child("Map collision",currentMap);
                var shapes=spatial.props.ToDictionary(prop=>prop.id);
                var prepared=new List<(Layer layer,Texture2D texture,SpatialProp prop,List<(float x,float row)> profile)>();
                float farContact=float.PositiveInfinity;
                foreach(var layer in plan.layers){
                    if(!layer.visible)continue;
                    var tex=Load(layer.png,PlacementRuntime.ReadPng(folder,layer));
                    if(tex.width!=layer.imageWidth||tex.height!=layer.imageHeight)
                        throw new InvalidDataException("Published PNG dimensions changed: "+layer.id);
                    shapes.TryGetValue(layer.id,out var prop);
                    var profile=prop==null?null:BuildSpatialProfile(layer,prop,tex);
                    if(prop?.setsDepth==true&&profile?.Count>1)
                        farContact=Mathf.Min(farContact,profile.Min(p=>p.row));
                    prepared.Add((layer,tex,prop,profile));
                }
                if(float.IsFinite(farContact))walkFarRow=farContact;
                ConfigureSpatialCamera();
                foreach(var (layer,tex,prop,profile) in prepared){
                    bool solid=profile?.Count>1;
                    var depth=solid?Screen(Ground(W*.5f,profile[profile.Count/2].row)).z:
                        prop!=null?Screen(Ground(W*.5f,Mathf.Max(685f,Mathf.Min(H,layer.top+layer.height)))).z:BackdropDepth(layer.id);
                    var card=ArtPlane(layer,depth,MaterialFor(tex,Color.white),cards,profile);
                    var order=Mathf.Clamp(layer.sortOrder,0,1000);
                    card.sortingOrder=prop==null?BackdropOrder(layer.id):PropBehindActorOrder+order;
                    if(solid){
                        float rear=AddClosedForeground(card,layer,profile,prop.height);
                        foregroundCards.Add(new ForegroundCard{renderer=card,profile=profile,rearOffset=rear,
                            fallbackRow=profile[0].row,layerOrder=order});
                    }
                }
                foreach(var obstacle in spatial.obstacles)AddSpatialObstacle(contacts,obstacle);
                var ground=Child("Invisible 3D walking surface",currentMap).gameObject.AddComponent<BoxCollider>();
                ground.center=new Vector3(0,-.25f,40);ground.size=new Vector3(180,.5f,170);
                AddCameraFramePerimeter(contacts);
                Physics.SyncTransforms();
                var grid=BuildWalkGrid(arrival);
                player.transform.position=grid.spawn+Vector3.up*.035f;
                player.enabled=true;
                ApplyDepthSprite();
                UpdatePropDrawOrder();
                foreach(var link in outgoing)AddExit(link,grid);
                Debug.Log($"BILLBOARD_ROUTE_MAP map={next} r{plan.revision} exits={exits.Count} spatialSettings=r{spatial.settingsRevision} obstacles={spatial.obstacles.Length}");
            }finally{buildingMap=false;}
        }

        sealed class WalkGrid
        {
            public readonly List<Vector3> reachable=new List<Vector3>();
            public Vector3 spawn;
        }
        Vector2 ViewPixels(Poi p)=>new Vector2(p.x*W/1000f,p.y*H/1000f);
        Vector2 ViewPixels(Vector3 p){var v=Screen(p);return new Vector2(v.x*W,(1f-v.y)*H);}
        bool Clear(Vector3 p)
        {
            // Ignore the supporting floor by beginning the probe just above it.
            const float radius=.25f;
            return !Physics.CheckCapsule(p+Vector3.up*.285f,p+Vector3.up*1.36f,radius,Physics.AllLayers,QueryTriggerInteraction.Ignore);
        }
        WalkGrid BuildWalkGrid(Poi preferred)
        {
            const int cols=76,rows=36;
            var nodes=new Vector3[cols*rows];var clear=new bool[nodes.Length];var seen=new bool[nodes.Length];
            var target=ViewPixels(preferred);int seed=-1;float best=float.PositiveInfinity;
            for(int j=0;j<rows;j++)for(int i=0;i<cols;i++){
                var px=new Vector2(Mathf.Lerp(W*spatial.boundary.left+6,W*spatial.boundary.right-6,i/(float)(cols-1)),
                    Mathf.Lerp(WalkFarRow+6,spatial.boundary.near-6,j/(float)(rows-1)));
                int n=j*cols+i;nodes[n]=Ground(px.x,px.y);
                if(!(clear[n]=Clear(nodes[n])))continue;
                var score=(px-target).sqrMagnitude;
                if(score<best){best=score;seed=n;}
            }
            if(seed<0)throw new InvalidDataException("No safe arrival on "+mapId);
            var result=new WalkGrid{spawn=nodes[seed]};var queue=new Queue<int>();
            queue.Enqueue(seed);seen[seed]=true;
            while(queue.Count!=0){
                int i=queue.Dequeue();result.reachable.Add(nodes[i]);
                void Visit(int n){
                    if(!clear[n]||seen[n])return;
                    var a=nodes[i];var b=nodes[n];float length=Vector3.Distance(a,b);
                    for(int t=1,steps=Mathf.Max(2,Mathf.CeilToInt(length/.22f));t<steps;t++)
                        if(!Clear(Vector3.Lerp(a,b,t/(float)steps)))return;
                    seen[n]=true;queue.Enqueue(n);
                }
                if(i%cols>0)Visit(i-1);if(i%cols<cols-1)Visit(i+1);
                if(i>=cols)Visit(i-cols);if(i<cols*(rows-1))Visit(i+cols);
            }
            return result;
        }
        void AddExit(Link link,WalkGrid grid)
        {
            var target=ViewPixels(link.point);
            var approach=grid.reachable.OrderBy(p=>(ViewPixels(p)-target).sqrMagnitude).First();
            var miss=Vector2.Distance(ViewPixels(approach),target);
            var row=Mathf.Clamp(target.y,WalkFarRow+8,H-10);
            var normalizedRadius=Mathf.Max(15f,link.range)*W/2560f;
            var localRadius=Vector3.Distance(Ground(1280,row),Ground(1280+normalizedRadius,row));
            var marker=Child("F · "+link.id,currentMap);marker.position=approach+Vector3.up*.055f;
            var ring=marker.gameObject.AddComponent<LineRenderer>();
            ring.useWorldSpace=false;ring.loop=true;ring.positionCount=40;ring.widthMultiplier=.065f;
            ring.sharedMaterial=MaterialFor(null,new Color(1f,.83f,.49f,.9f));ring.sortingOrder=-17400;
            for(int i=0;i<ring.positionCount;i++){
                var a=i*2f*Mathf.PI/ring.positionCount;
                ring.SetPosition(i,new Vector3(.5f*Mathf.Cos(a),0f,.35f*Mathf.Sin(a)));
            }
            exits.Add(new Exit{link=link,approach=approach,activateRadius=Mathf.Clamp(localRadius,.55f,1.5f),marker=marker});
            Debug.Log($"BILLBOARD_PORTAL {link.id} authored=({target.x:F1},{target.y:F1}) approachDelta={miss:F1}px");
        }
        void CheckPortal()
        {
            nearby=null;float best=float.PositiveInfinity;
            foreach(var e in exits){
                var a=player.transform.position;var b=e.approach;
                var dist=new Vector2(a.x-b.x,a.z-b.z).magnitude;
                var active=dist<=e.activateRadius;
                e.marker.localScale=Vector3.one*(active?.95f+.08f*Mathf.Sin(Time.unscaledTime*6f):.8f);
                if(active&&dist<best){nearby=e;best=dist;}
            }
            if(nearby!=null&&Input.GetKeyDown(KeyCode.F))StartCoroutine(Travel(nearby.link));
        }
        IEnumerator Fade(float to,float time)
        {
            var from=fade;var elapsed=0f;
            while(elapsed<time){elapsed+=Time.unscaledDeltaTime;fade=Mathf.Lerp(from,to,Mathf.Clamp01(elapsed/time));yield return null;}
            fade=to;
        }
        IEnumerator Travel(Link link)
        {
            switching=true;nearby=null;
            yield return Fade(1f,.26f);
            LoadMap(link.to,link.arrival);animTime=0;
            yield return null;
            yield return Fade(0f,.13f);
            switching=false;
        }
        void OnGUI()
        {
            if(fade>0f){var old=GUI.color;GUI.color=new Color(1,1,1,fade);GUI.DrawTexture(new Rect(0,0,UnityEngine.Screen.width,UnityEngine.Screen.height),veil);GUI.color=old;}
            else if(nearby!=null&&!switching){
                var line=view.WorldToScreenPoint(nearby.approach+Vector3.up*.6f);
                GUI.Box(new Rect(line.x-14,UnityEngine.Screen.height-line.y-16,28,24),"F");
            }
        }

        Transform Child(string label,Transform parent)
        {
            var node=new GameObject(label).transform;node.SetParent(parent,false);return node;
        }
        Vector3 Screen(Vector3 p)=>view.WorldToViewportPoint(p);
        Vector3 Unproject(float x,float y,float depth)=>view.ViewportToWorldPoint(new Vector3(x/W,1-y/H,depth));
        Vector3 Ground(float x,float y)
        {
            var ray=view.ViewportPointToRay(new Vector3(x/W,1-y/H,0));
            if(!new Plane(Vector3.up,Vector3.zero).Raycast(ray,out float d))throw new InvalidOperationException("Floor past camera horizon.");
            return ray.GetPoint(d);
        }
        void FitCamera()
        {
            var actual=(float)UnityEngine.Screen.width/Mathf.Max(1,UnityEngine.Screen.height);
            var target=W/H;
            view.rect=actual>=target?new Rect((1-target/actual)*.5f,0,target/actual,1):
                new Rect(0,(1-actual/target)*.5f,1,actual/target);
        }
        Texture2D Load(string path, byte[] data=null)
        {
            var t=Keep(new Texture2D(2,2,TextureFormat.RGBA32,false));
            if(!t.LoadImage(data??File.ReadAllBytes(path)))throw new InvalidDataException("Unreadable study texture: "+Path.GetFileName(path));
            t.name=Path.GetFileName(path);t.filterMode=FilterMode.Point;t.wrapMode=TextureWrapMode.Clamp;
            return t;
        }
        Material MaterialFor(Texture2D tex,Color tint)
        {
            var m=Keep(new Material(artShader)); if(tex)m.mainTexture=tex;
            m.color=tint;return m;
        }
        void UpdatePropDrawOrder()
        {
            body.sortingOrder=ActorOrder;
            var feet=ActorFootPixels();
            foreach(var item in foregroundCards){
                var l=item.profile[0];var r=item.profile[item.profile.Count-1];
                var backRow=Mathf.Lerp(l.row,r.row,Mathf.InverseLerp(l.x,r.x,feet.x))-item.rearOffset;
                item.renderer.sortingOrder=(feet.y<backRow?ActorOrder+1:PropBehindActorOrder)+item.layerOrder;
            }
        }
        static int BackdropOrder(string id)=>id=="sky"?-20003:id=="distant-scenery"?-20002:-20001;
        static float BackdropDepth(string id)
        {
            switch(id)
            {
                case "sky": return 102f;
                case "distant-scenery": return 80f;
                case "whole-ground": return 64f;
                default: throw new InvalidDataException("Unmapped courtyard billboard: "+id);
            }
        }
        static void ValidateSpatial(SpatialPlan value,PlacementPlan source)
        {
            if(value==null||value.schema!="ngs.background-spatial-placement"||value.bundleId!=source.bundleId||
               value.revision!=source.revision||value.officialRequestId!=source.officialRequestId||
               value.canvas?.width!=W||value.canvas.height!=H||value.props==null||value.obstacles==null||
               value.camera==null||value.perspective==null||value.boundary==null)
                throw new InvalidDataException("Spatial map metadata pin invalid: "+source.bundleId);
            var c=value.camera;var p=value.perspective;var b=value.boundary;
            bool Between(float x,float lo,float hi)=>float.IsFinite(x)&&x>=lo&&x<=hi;
            if(!Between(c.pitch,1,30)||!Between(c.fov,20,60)||!Between(c.eyeHeight,1,12)||!Between(c.eyeZ,-60,-1)||
               !Between(p.strength,0,1)||!Between(p.depthUnits,0,72)||(p.depthUnits>0&&p.depthUnits<8)||
               !Between(b.left,0,.2f)||!Between(b.right,.8f,1)||!Between(b.near,H,H+72)||!Between(b.fallbackFar,685,1100))
                throw new InvalidDataException("Spatial projection settings invalid.");
            foreach(var prop in value.props){
                if(prop==null||!source.layers.Any(l=>l.id==prop.id)||!Between(prop.height,.1f,5)||
                   (prop.contact!="authoredBand"&&prop.contact!="opaqueBase"))throw new InvalidDataException("Spatial prop invalid.");
            }
            if(value.obstacles.Length>64||value.obstacles.Any(o=>o==null||(o.shape!="box"&&o.shape!="ellipse")||
                !Between(o.x,0,W)||!Between(o.y,0,H)||!Between(o.width,1,W)||!Between(o.height,1,H)||
                o.x+o.width>W||o.y+o.height>H||!Between(o.angle,-180,180)))throw new InvalidDataException("Spatial obstacle invalid.");
        }
        void ConfigureSpatialCamera()
        {
            var p=spatial.camera;
            float pitch=p.pitch,eyeHeight=p.eyeHeight,eyeZ=p.eyeZ;
            // Preserve camera distance at the near floor edge; shorten only the
            // excess far projection, so close-up scale is stable.
            float q(float row)=>(1f-2f*row/H)*Mathf.Tan(p.fov*Mathf.Deg2Rad*.5f);
            float denominator(float row,float angle){
                float a=angle*Mathf.Deg2Rad;
                return Mathf.Sin(a)-q(row)*Mathf.Cos(a);
            }
            float nearDistance=p.eyeHeight/denominator(spatial.boundary.near,p.pitch);
            float height(float angle)=>nearDistance*denominator(spatial.boundary.near,angle);
            float z(float row,float angle){
                float a=angle*Mathf.Deg2Rad,v=q(row);
                return height(angle)*(Mathf.Cos(a)+v*Mathf.Sin(a))/denominator(row,angle);
            }
            float raw=z(WalkFarRow,p.pitch)-z(spatial.boundary.near,p.pitch);
            float maxAuto=Mathf.Lerp(30f,44f,spatial.perspective.strength);
            float target=spatial.perspective.depthUnits>0?spatial.perspective.depthUnits:Mathf.Min(raw,maxAuto);
            if(Mathf.Abs(raw-target)>.01f){
                float lo=Mathf.Max(1f,Mathf.Atan(q(WalkFarRow))*Mathf.Rad2Deg+.2f),hi=42f;
                for(int i=0;i<30;i++){
                    float mid=(lo+hi)*.5f;
                    if(z(WalkFarRow,mid)-z(spatial.boundary.near,mid)>target)lo=mid;else hi=mid;
                }
                pitch=(lo+hi)*.5f;eyeHeight=height(pitch);
                eyeZ+=z(spatial.boundary.near,p.pitch)-z(spatial.boundary.near,pitch);
            }
            view.fieldOfView=p.fov;
            view.transform.SetPositionAndRotation(new Vector3(0,eyeHeight,eyeZ),Quaternion.Euler(pitch,0,0));
        }
        void AddSpatialObstacle(Transform parent,SpatialObstacle o)
        {
            int samples=o.shape=="ellipse"?24:4;
            var outline=new List<Vector2>();
            var radians=o.angle*Mathf.Deg2Rad;float cs=Mathf.Cos(radians),sn=Mathf.Sin(radians);
            for(int i=0;i<samples;i++){
                float a=(o.shape=="box"?45f+i*90f:i*360f/samples)*Mathf.Deg2Rad;
                float dx=(o.shape=="box"?Mathf.Sign(Mathf.Cos(a)):Mathf.Cos(a))*o.width*.5f;
                float dy=(o.shape=="box"?Mathf.Sign(Mathf.Sin(a)):Mathf.Sin(a))*o.height*.5f;
                outline.Add(new Vector2(o.x+o.width*.5f+dx*cs-dy*sn,o.y+o.height*.5f+dx*sn+dy*cs));
            }
            // Clip before back-projecting: rotated shapes may cross the horizon.
            void Clip(Func<Vector2,float> distance){
                var next=new List<Vector2>();
                for(int i=0;i<outline.Count;i++){
                    var a=outline[i];var b=outline[(i+1)%outline.Count];
                    float da=distance(a),db=distance(b);
                    if(da>=0)next.Add(a);
                    if(da*db<0)next.Add(Vector2.Lerp(a,b,da/(da-db)));
                }
                outline=next;
            }
            Clip(p=>p.x-W*spatial.boundary.left);Clip(p=>W*spatial.boundary.right-p.x);
            Clip(p=>p.y-WalkFarRow);Clip(p=>spatial.boundary.near-p.y);
            int count=outline.Count;
            if(count<3)return;
            var vs=new Vector3[count*2];var tr=new List<int>();
            for(int i=0;i<count;i++){
                var p=Ground(outline[i].x,outline[i].y);
                vs[i]=p-Vector3.up*.04f;vs[i+count]=p+Vector3.up*1.2f;
            }
            for(int i=1;i<count-1;i++)tr.AddRange(new[]{0,i+1,i,count,count+i,count+i+1});
            for(int i=0;i<count;i++){int j=(i+1)%count;tr.AddRange(new[]{i,j,i+count,i+count,j,j+count});}
            var mesh=Keep(new Mesh{name=o.shape+" independent ground obstacle",vertices=vs,triangles=tr.ToArray()});
            var c=Child("Independent obstacle · "+o.shape,parent).gameObject.AddComponent<MeshCollider>();
            c.sharedMesh=mesh;
        }
        void AddCameraFramePerimeter(Transform parent)
        {
            // Project the four corners of the visible play area down to Y=0.
            // The gameplay view is frame-aligned; world-space depth is perspective-correct.
            float leftU=spatial.boundary.left,rightU=spatial.boundary.right;
            // Put the wall just beyond the 16:9 image so the CharacterController
            // margin leaves its feet inside the shot and clears the front rocks.
            var nearRow=spatial.boundary.near;
            var inner=new[]{
                Ground(W*leftU,nearRow),Ground(W*rightU,nearRow),
                Ground(W*rightU,WalkFarRow),Ground(W*leftU,WalkFarRow)};
            var mid=(inner[0]+inner[1]+inner[2]+inner[3])*.25f;
            var verts=new Vector3[16];
            var tris=new List<int>(96);
            const float height=2.5f,thickness=.65f;
            for(int i=0;i<4;i++){
                var outer=inner[i]+(inner[i]-mid).normalized*thickness;
                verts[i]=inner[i]-Vector3.up*.12f;
                verts[i+4]=inner[i]+Vector3.up*height;
                verts[i+8]=outer-Vector3.up*.12f;
                verts[i+12]=outer+Vector3.up*height;
            }
            void Quad(int a,int b,int c,int d)
            {tris.Add(a);tris.Add(b);tris.Add(c);tris.Add(c);tris.Add(b);tris.Add(d);}
            for(int i=0;i<4;i++){
                int j=(i+1)%4;
                Quad(i,j,i+4,j+4);                         // inward face
                Quad(j+8,i+8,j+12,i+12);                   // outside face
                Quad(i+4,j+4,i+12,j+12);                   // top
                Quad(j,i,j+8,i+8);                        // base
            }
            var mesh=Keep(new Mesh{name="Closed camera-frame perimeter",vertices=verts,triangles=tris.ToArray()});
            mesh.RecalculateBounds();
            var boundary=Child("Movement limits · camera-aligned 3D collider",parent).gameObject.AddComponent<MeshCollider>();
            boundary.sharedMesh=mesh;
            Debug.Log($"COURTYARD_FRAME_BOUNDS depth={inner[2].z-inner[1].z:F2}u, near width={inner[1].x-inner[0].x:F2}u, far width={inner[2].x-inner[3].x:F2}u",this);
        }
        static float ProfileRow(List<(float x,float row)> profile,float x,float fallback)
        {
            if(profile==null||profile.Count==0)return fallback;
            if(x<=profile[0].x)return profile[0].row;
            if(x>=profile[profile.Count-1].x)return profile[profile.Count-1].row;
            int lo=0,hi=profile.Count-1;
            while(hi-lo>1){int mid=(lo+hi)/2;if(profile[mid].x<=x)lo=mid;else hi=mid;}
            var a=profile[lo];var b=profile[hi];
            return Mathf.Lerp(a.row,b.row,Mathf.InverseLerp(a.x,b.x,x));
        }

        List<(float x,float row)> BuildSpatialProfile(Layer layer,SpatialProp prop,Texture2D tex)
        {
            var mask=prop.contact=="authoredBand"?layer.depth?.collisionRects:null;
            if(mask==null||mask.Length==0)mask=AutoContactBand(layer,prop.setsDepth);
            return SampleForegroundProfile(layer,prop.setsDepth?Array.Empty<Color32>():tex.GetPixels32(),mask);
        }

        static List<(float x,float row)> SampleForegroundProfile(Layer layer,Color32[] pixels,
            PlacementPixelRect[] mask)
        {
            var result=new List<(float x,float row)>();
            int w=layer.imageWidth,h=layer.imageHeight;
            if(mask==null||mask.Length==0||w<=0||h<=0)return result;
            float sx=layer.width/w,sy=layer.height/h;
            var support=new List<(float l,float r,float row)>();
            foreach(var m in mask){
                if(m==null||m.width<=0||m.height<=0)continue;
                float l=Mathf.Max(0f,layer.left+sx*m.x),r=Mathf.Min(W,layer.left+sx*(m.x+m.width));
                float y=Mathf.Min(H,layer.top+sy*(m.y+m.height));
                if(r>l&&y>0f)support.Add((l,r,y));
            }
            if(support.Count==0)return result;
            float left=support.Min(p=>p.l),right=support.Max(p=>p.r);
            int count=Mathf.Max(1,Mathf.CeilToInt((right-left)/32f));
            var rows=new float[count+1];var xs=new float[count+1];
            int maxY=Mathf.Min(h-1,Mathf.FloorToInt((H-layer.top)/sy));
            for(int i=0;i<=count;i++){
                float x=xs[i]=i==0?left:i==count?right:Mathf.Lerp(left,right,i/(float)count);
                float authored=float.NegativeInfinity;
                foreach(var b in support)if(x>=b.l&&x<=b.r)authored=Mathf.Max(authored,b.row);
                if(!float.IsFinite(authored)){rows[i]=float.NaN;continue;}
                float row=authored;
                int yMin=Mathf.Max(0,Mathf.CeilToInt((authored-layer.top)/sy));
                int cx=Mathf.Clamp(Mathf.RoundToInt((x-layer.left)/sx),0,w-1);
                int lo=Mathf.Max(0,cx-12),hi=Mathf.Min(w-1,cx+12);
                if(pixels.Length==w*h)for(int y=maxY;y>=yMin;y--){
                    int src=(h-1-y)*w,opaque=0;
                    for(int k=lo;k<=hi;k++)if(pixels[src+k].a>=128)opaque++;
                    if(opaque*3<(hi-lo+1)*2)continue;
                    row=Mathf.Max(authored,layer.top+y*sy);break;
                }
                rows[i]=row;
            }
            // A prop is defined by one sampled front contour. Empty image
            // columns inside it have no new edge; interpolate the same contour.
            for(int i=0;i<=count;i++){
                if(float.IsFinite(rows[i])){result.Add((xs[i],rows[i]));continue;}
                int a=i-1,b=i+1;
                while(a>=0&&!float.IsFinite(rows[a]))a--;
                while(b<=count&&!float.IsFinite(rows[b]))b++;
                float row=a<0?rows[b]:b>count?rows[a]:
                    Mathf.Lerp(rows[a],rows[b],(i-a)/(float)(b-a));
                result.Add((xs[i],row));
            }
            return result;
        }

        static float RearLineOffset(List<(float x,float row)> profile,Func<float,float> rowBehind)
        {
            var left=profile[0];var right=profile[profile.Count-1];
            float offset=0f;
            foreach(var p in profile){
                var baseRow=Mathf.Lerp(left.row,right.row,Mathf.InverseLerp(left.x,right.x,p.x));
                offset=Mathf.Max(offset,baseRow-rowBehind(p.row));
            }
            return offset;
        }
        float AddClosedForeground(MeshRenderer card,Layer layer,List<(float x,float row)> profile,float height)
        {
            var verts=new List<Vector3>(profile.Count*4);var faces=new List<int>(profile.Count*24);
            void Quad(int a,int b,int c,int d)=>faces.AddRange(new[]{a,b,c,c,b,d});
            const float rearClearance=.16f;
            var left=profile[0];var right=profile[profile.Count-1];
            // Close the concave front with one straight rear line. Shift the
            // entire rear line just far enough that it can't cross the face.
            float offset=RearLineOffset(profile,row=>
                ViewPixels(new Vector3(0,0,Ground(W*.5f,row).z+rearClearance)).y);
            var tr=card.transform;var axis=view.transform.up;
            foreach(var p in profile){
                var front=Ground(p.x,p.row);
                var back=Ground(p.x,Mathf.Lerp(left.row,right.row,Mathf.InverseLerp(left.x,right.x,p.x))-offset);
                int v=verts.Count;
                verts.Add(tr.InverseTransformPoint(front-axis*.04f));verts.Add(tr.InverseTransformPoint(front+axis*height));
                verts.Add(tr.InverseTransformPoint(back-axis*.04f));verts.Add(tr.InverseTransformPoint(back+axis*height));
                if(v>0){
                    Quad(v,v-4,v+1,v-3);Quad(v-2,v+2,v-1,v+3);
                    Quad(v-3,v-1,v+1,v+3);Quad(v,v+2,v-4,v-2);
                }else Quad(v,v+2,v+1,v+3);
            }
            int end=verts.Count-4;Quad(end+2,end,end+3,end+1);
            var mesh=Keep(new Mesh{name=layer.id+" shaped face straight rear",vertices=verts.ToArray(),triangles=faces.ToArray()});
            mesh.RecalculateBounds();
            card.gameObject.AddComponent<MeshCollider>().sharedMesh=mesh;
            Debug.Log("BILLBOARD_FOREGROUND "+layer.id+" closedRuns=1 straightRear=true",this);
            return offset;
        }

        PlacementPixelRect[] AutoContactBand(Layer layer,bool main)
        {
            // Reuse the published PNG mask but restrict it to the opaque lower
            // contact band. Do not bridge passages just because art shares a card.
            if(layer.fullCollision==null)return Array.Empty<PlacementPixelRect>();
            const int columns=96;
            var bottom=Enumerable.Repeat(float.NegativeInfinity,columns).ToArray();
            var sx=layer.width/layer.imageWidth;var sy=layer.height/layer.imageHeight;
            // A distant main prop still has a visible wall card even if it
            // sits beyond the walking perimeter (e.g. the cave interior).
            var minRow=main?Mathf.Max(685f,farRow-165f):farRow+2f;
            foreach(var r in layer.fullCollision){
                var row=Mathf.Min(H,layer.top+(r.y+r.height)*sy);
                if(row<=minRow)continue;
                var lo=Mathf.Clamp(Mathf.FloorToInt((layer.left+r.x*sx)/W*columns),0,columns-1);
                var hi=Mathf.Clamp(Mathf.CeilToInt((layer.left+(r.x+r.width)*sx)/W*columns),0,columns);
                for(var i=lo;i<hi;i++)bottom[i]=Mathf.Max(bottom[i],row);
            }
            var outRects=new List<PlacementPixelRect>();
            foreach(var r in layer.fullCollision){
                var lo=Mathf.Clamp(Mathf.FloorToInt((layer.left+r.x*sx)/W*columns),0,columns-1);
                var hi=Mathf.Clamp(Mathf.CeilToInt((layer.left+(r.x+r.width)*sx)/W*columns),0,columns);
                for(var i=lo;i<hi;i++){
                    if(!float.IsFinite(bottom[i]))continue;
                    var x0=Mathf.Max(r.x,Mathf.FloorToInt((i*W/columns-layer.left)/sx));
                    var x1=Mathf.Min(r.x+r.width,Mathf.CeilToInt(((i+1)*W/columns-layer.left)/sx));
                    var y0=Mathf.Max(r.y,Mathf.CeilToInt((Mathf.Max(minRow,bottom[i]-(main?36f:28f))-layer.top)/sy));
                    var y1=Mathf.Min(r.y+r.height,Mathf.FloorToInt((bottom[i]-layer.top)/sy));
                    if(x1>x0&&y1>y0)outRects.Add(new PlacementPixelRect{x=x0,y=y0,width=x1-x0,height=y1-y0});
                }
            }
            return outRects.ToArray();
        }

        MeshRenderer ArtPlane(Layer layer,float depth,Material mat,Transform target,List<(float x,float row)> fore)
        {
            // Reproject the authored rectangle at each card depth without changing the shot.
            // Keep the quad itself local XY, so each layer can be inspected and moved in 3D.
            var part=Child(layer.id+" · 2D billboard",target);
            part.SetPositionAndRotation(Unproject(layer.left+layer.width*.5f,layer.top+layer.height*.5f,depth),view.transform.rotation);
            var x=layer.left;var y=layer.top;var b=y+layer.height;
            bool isFore=fore!=null&&fore.Count>1;
            var xs=isFore?new SortedSet<float>(fore.Select(p=>p.x).Concat(new[]{x,x+layer.width})).ToArray():
                new[]{x,x+layer.width};
            var steps=xs.Length-1;
            var pts=new Vector3[(steps+1)*2];var uv=new Vector2[pts.Length];
            var faces=new int[steps*6];var projectionWeights=new Vector2[pts.Length];
            for(int step=0;step<=steps;step++){
                float px=xs[step],u=(px-x)/layer.width,d=depth;
                if(isFore){
                    var sx=Mathf.Clamp(px,0f,W);
                    var row=ProfileRow(fore,sx,b);
                    d=Screen(Ground(sx,row)).z;
                }
                int i=step*2;
                pts[i]=part.InverseTransformPoint(Unproject(px,y,d));
                pts[i+1]=part.InverseTransformPoint(Unproject(px,b,d));
                uv[i]=new Vector2(u,1);uv[i+1]=new Vector2(u,0);
                if(isFore)projectionWeights[i]=projectionWeights[i+1]=new Vector2(d,0);
                if(step==steps)continue;
                int k=step*6;
                faces[k]=i;faces[k+1]=i+2;faces[k+2]=i+1;
                faces[k+3]=i+2;faces[k+4]=i+3;faces[k+5]=i+1;
            }
            var mesh=Keep(new Mesh {name=layer.id+" billboard",vertices=pts,uv=uv,uv2=projectionWeights,triangles=faces});
            mesh.RecalculateNormals();mesh.RecalculateBounds();
            part.gameObject.AddComponent<MeshFilter>().sharedMesh=mesh;
            var renderer=part.gameObject.AddComponent<MeshRenderer>();
            renderer.sharedMaterial=mat;
            return renderer;
        }
        void UpdateActor(string motion,string heading,int index)
        {
            if(!clips.TryGetValue(motion+":"+heading,out var clip)&&!clips.TryGetValue("walk:"+heading,out clip))return;
            if(clip.frames==null||clip.frames.Length==0)return;
            var f=clip.frames[index%clip.frames.Length].path;
            if(!frames.TryGetValue(f,out var sprite))
            {
                var t=Load(Path.Combine(actorFolder,f));var pixels=t.GetPixels32();
                int minX=t.width,minY=t.height,maxX=-1,maxY=-1;
                for(int y=0;y<t.height;y++)for(int x=0;x<t.width;x++)if(pixels[y*t.width+x].a>=48)
                {minX=Math.Min(minX,x);minY=Math.Min(minY,y);maxX=Math.Max(maxX,x);maxY=Math.Max(maxY,y);}
                if(maxX<minX||maxY<minY)return;
                var rect=new Rect(0,0,t.width,t.height);
                // Align by the actual feet and use one image-wide scale per clip asset.
                sprite=Keep(Sprite.Create(t,rect,new Vector2(.5f,minY/(float)t.height),t.height/2.28f,0,SpriteMeshType.FullRect));
                frames[f]=sprite;
            }
            body.sprite=sprite;
        }
        Vector2 ActorFootPixels()
        {
            var foot=player.transform.position;
            foot.y=0f;
            return ViewPixels(foot);
        }
        static float DepthBlend(float row,float start,float full)
        {
            if(full>=start)return 0f;
            var t=Mathf.Clamp01((start-row)/(start-full));
            return t*t*(3f-2f*t);
        }
        void ApplyDepthSprite()
        {
            float blend=DepthBlend(ActorFootPixels().y/H,deepCompensationStart,deepCompensationFull);
            // The sprite's feet are its pivot. Scale its art, not the controller.
            body.transform.localScale=Vector3.one*(1f+deepSpriteBoost*blend*spatial.perspective.strength);
        }
        Vector3 CameraAlignedMove(float x,float z,Vector2 px)
        {
            // Back-project the horizontal and vertical lines through the feet.
            // A world-Z line only appears vertical at the center of a perspective frame.
            const float sample=4f;
            var east=x==0f?Vector3.zero:
                (Ground(px.x+sample,px.y)-Ground(px.x-sample,px.y)).normalized;
            var north=z==0f?Vector3.zero:
                (Ground(px.x,px.y-sample)-Ground(px.x,px.y+sample)).normalized;
            return (east*x+north*z).normalized;
        }
        void Update()
        {
            if(!player||!body||!player.enabled||switching)return;
            FitCamera();
            float x=(Input.GetKey(KeyCode.D)||Input.GetKey(KeyCode.RightArrow)?1:0)-(Input.GetKey(KeyCode.A)||Input.GetKey(KeyCode.LeftArrow)?1:0);
            float z=(Input.GetKey(KeyCode.W)||Input.GetKey(KeyCode.UpArrow)?1:0)-(Input.GetKey(KeyCode.S)||Input.GetKey(KeyCode.DownArrow)?1:0);
            bool moving=x!=0f||z!=0f;
            var dt=Time.deltaTime;
            bool run=Input.GetKey(KeyCode.LeftShift)||Input.GetKey(KeyCode.RightShift);
            if(moving)
            {
                direction=(z>0?"n":z<0?"s":"")+(x>0?"e":x<0?"w":"");
                var px=ActorFootPixels();
                var blend=DepthBlend(px.y/H,deepCompensationStart,deepCompensationFull);
                var depthInput=Mathf.Abs(z)/(Mathf.Abs(x)+Mathf.Abs(z));
                var boost=1f+deepMoveBoost*blend*depthInput*spatial.perspective.strength;
                player.Move((CameraAlignedMove(x,z,px)*(run?4.4f:2.5f)*boost+Vector3.down*3f)*dt);
                animTime+=dt*boost;
            }
            else {player.Move(Vector3.down*3*dt);animTime=0;}
            ApplyDepthSprite();
            UpdatePropDrawOrder();
            UpdateActor(run&&moving?"run":"walk",direction,Mathf.FloorToInt(animTime*(run?19:13)));
            CheckPortal();
        }
        static void Release(UnityEngine.Object value)
        {
            if(!value)return;
            if(Application.isPlaying)Destroy(value);else DestroyImmediate(value);
        }
        void OnDestroy()
        {
            foreach(var a in assets)if(a)Release(a);
            foreach(var a in mapAssets)if(a)Release(a);
        }
    }
}
