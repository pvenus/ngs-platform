using System;
using UnityEngine;

namespace Vinus.Binari.Runtime.Internal
{
    // Per-placement depth field. The local test scene only writes its own presentation texture.
    internal sealed class AdventureDigState : IDisposable
    {
        const int W=420,H=280;
        readonly Color32[] soil=new Color32[W*H],floor=new Color32[W*H],jar=new Color32[W*H],frame=new Color32[W*H];
        readonly float[] depth=new float[W*H],shown=new float[W*H],from=new float[W*H];
        readonly AdventurePlayContent.Dig data;
        readonly float[] groundRelief;
        internal bool UsesGroundArt=>groundRelief!=null;
        int targetPixels,exposedPixels,lastFrame=-1;
        int left,right,top,bottom;
        internal Texture2D Image { get; }
        internal Texture2D Marker { get; }
        internal Texture2D Interior { get; private set; }
        internal Texture2D DiscoveryOverlay { get; private set; }
        readonly bool makeInterior;
        // Top-left normalized silhouette from the final footprint, not the marker bounds.
        internal Rect ExcavatedBounds { get; private set; }
        const float SolidDepth=1.25f;
        internal bool Revealed { get; private set; }
        internal const double CompletionFxSeconds=.40;
        double revealedAt;
        readonly SceneSignalPuzzle sceneCompletion=new();
        internal bool TryTakeSceneSignal(double now,out string signal)=>
            TryTakeSceneSignalAfter(now,CompletionFxSeconds,out signal);
        internal bool TryTakeSceneSignalAfter(double now,double minimumSeconds,out string signal)=>
            sceneCompletion.TryTake(Revealed&&now-revealedAt>=minimumSeconds,out signal);
        internal bool IsScooping { get; private set; }
        internal Vector2 LastHit { get; private set; }
        internal double LastHitAt { get; private set; }=-100;
        internal float DeepestTarget { get; private set; }
        internal int SuccessfulDigs { get; private set; }
        internal float Clearance=>targetPixels==0?0:exposedPixels/(float)targetPixels;
        float targetWork, shownWork, workBeforeScoop;
        internal float ScoopSeconds=>data.scoopSeconds;
        internal float Progress
        {
            get
            {
                if(Revealed)return 1;
                float cleared=Mathf.Clamp01(Clearance/data.revealThreshold);
                float depthCredit=targetPixels==0?0:Mathf.Clamp01(shownWork/(targetPixels*data.requiredClearDepth*data.revealThreshold))*.44f;
                return Mathf.Min(.99f,Mathf.Lerp(depthCredit,1,cleared));
            }
        }
        internal string DiscoveryLabel=>data.discovery.label+" 발견";
        internal string RewardPropId=>data.discovery.propId;
        internal string Id=>data.id;
        internal string EventId=>data.onSolvedEvent;
        internal string Hint=>Revealed?"창을 닫고 F로 태항아리를 살펴보세요."
            :Clearance>0?"아직 흙에 걸려 있어요. 주변을 더 퍼내세요."
            :DeepestTarget>=data.artifactAtDepth?"흙 아래 단단한 게 보여요."
            :SuccessfulDigs>0?"겉흙 아래가 아직 메워져 있어요. 더 깊이 파세요."
            :"누른 채 흙을 문질러 한 삽씩 퍼내세요.";

        static uint Noise(int x,int y)
        {
            unchecked { uint h=(uint)(x*73856093^y*19349663); h=(h^(h>>13))*1274126177u;return h^(h>>16); }
        }
        static float Ramp(float lo,float hi,float x)=>Mathf.SmoothStep(0,1,Mathf.InverseLerp(lo,hi,x));
        static float Grain(int x,int y)=>((Noise(x,y)&1023)/1023f)-.5f;
        static float Field(float x,float y,int scale)
        {
            float xx=x/scale,yy=y/scale;
            int i=Mathf.FloorToInt(xx),j=Mathf.FloorToInt(yy);
            float tx=Mathf.SmoothStep(0,1,xx-i),ty=Mathf.SmoothStep(0,1,yy-j);
            return Mathf.Lerp(Mathf.Lerp(Grain(i,j),Grain(i+1,j),tx),
                Mathf.Lerp(Grain(i,j+1),Grain(i+1,j+1),tx),ty);
        }
        static Color Palette(string hex,Color fallback)=>!string.IsNullOrEmpty(hex)&&ColorUtility.TryParseHtmlString(hex,out var c)?c:fallback;
        static float Pebble(int x,int y,float density)
        {
            const int cell=12;
            int xi=x/cell,yi=y/cell;
            if(Grain(xi+53,yi+9)+.5f>density)return 0;
            float px=(x%cell)-(6+Grain(xi+11,yi)*3);
            float py=(y%cell)-(6+Grain(xi,yi+21)*3);
            float s=1.3f+(Grain(xi+6,yi+7)+.5f)*3.9f;
            float dist=(Mathf.Abs(px)+Mathf.Abs(py)*1.18f)/s;
            if(dist>1.16f)return 0;
            return dist>.86f||py>1.2f?-.12f:.09f+Grain(xi+2,yi+4)*.22f;
        }
        static int Index(int x,int y)=>(H-1-y)*W+x;
        internal AdventureDigState(AdventurePlayContent.Dig data,Texture2D artifact,Func<float,float,Color> sampleGround=null,bool makeMarker=false,bool makeInterior=false)
        {
            this.data=data;
            Image=new Texture2D(W,H,TextureFormat.RGBA32,false){name="Excavation • "+data.id,
                filterMode=FilterMode.Bilinear,wrapMode=TextureWrapMode.Clamp};
            this.makeInterior=makeInterior;
            if(makeMarker)Marker=Texture("Excavation marker");
            var marker=Marker?new Color32[W*H]:null;
            var look=data.look;
            var art=look?.GroundArt;
            if(art!=null&&sampleGround==null)throw new ArgumentNullException(nameof(sampleGround));
            if(art!=null)groundRelief=new float[W*H];
            var top=Palette(look?.topColor,new Color(.43f,.305f,.196f));
            var deep=Palette(look?.subsoilColor,new Color(.115f,.072f,.042f));
            var rimTone=Palette(look?.rimColor,new Color(.315f,.202f,.118f));
            float angle=(look?.angle??0)*Mathf.Deg2Rad,rx=look?.radiusX??.473f,ry=look?.radiusY??.415f;
            float cs=Mathf.Cos(angle),sn=Mathf.Sin(angle),bump=look?.irregularity??0,grainAmount=look?.grain??.29f;
            float pebbles=look?.pebbles??0;
            for(int y=0;y<H;y++)for(int x=0;x<W;x++)
            {
                float u=(x+.5f)/W,v=(y+.5f)/H;
                float px=u-.5f,py=v-.54f;
                float dx=(px*cs+py*sn)/rx,dy=(-px*sn+py*cs)/ry;
                float theta=Mathf.Atan2(dy,dx),radius=Mathf.Sqrt(dx*dx+dy*dy),grain=Grain(x,y);
                float contour=0;
                if(look?.shape=="furrow")contour=bump*(.8f*Mathf.Sin(theta*3+.65f)+.30f*Mathf.Sin(theta*5-1.24f));
                else if(look?.shape=="rocky")contour=bump*(.52f*Mathf.Cos(theta*5)+.48f*Mathf.Cos(theta*9+.63f));
                else contour=bump*.4f*Mathf.Cos(theta*5+.65f);
                float clumps=look!=null?Field(x,y,9)*.13f+grain*.065f:Grain(x/7,y/5)*.12f+grain*.09f;
                float r=radius-contour;
                float a=1-(look!=null?Ramp(.92f,1.04f,r+clumps):Ramp(.91f,1.055f,r+clumps));
                if(art!=null)a=1-Ramp(.93f,1.04f,r+Field(x,y,12)*.17f);
                float mound=look!=null?1-.37f*Ramp(.4f,1.04f,r):1;
                float bands=look?.shape=="furrow"?Mathf.Sin((dy+dx*.12f)*11)*.031f:0;
                float pebbled=Pebble(x,y,pebbles);
                float coverTone=(.97f+(1-v)*.20f+grain*grainAmount+clumps*1.37f+bands)*mound;
                float rim=look!=null?Ramp(.50f,.97f,r):Ramp(.55f,.98f,r);
                var k=Index(x,y);
                var surface=top*coverTone+new Color(pebbled,pebbled*.91f,pebbled*.79f,0);
                surface.a=a;
                var inside=Color.Lerp(deep,rimTone,rim)+new Color(grain*.045f+pebbled*.55f,grain*.033f+pebbled*.48f,grain*.027f+pebbled*.41f,0);
                if(look==null)inside=new Color(.115f+.20f*rim+grain*.042f,.072f+.13f*rim+grain*.031f,.042f+.076f*rim,a);
                inside.a=a;
                if(art!=null&&a>0)
                {
                    var painted=Sample(art.surface,sampleGround,u,v);
                    var earthBelow=Sample(art.subsoil,sampleGround,u,v);
                    if(painted.a<.98f||earthBelow.a<.98f)
                        throw new System.IO.InvalidDataException("Excavation sample must be inside the painted ground.");
                    // Keep brushwork from the map. Only light the newly disturbed soil.
                    var raised=1f+(.07f+Field(x,y,27)*.12f)*(1-Ramp(.35f,.99f,r));
                    surface=new Color(painted.r*raised,painted.g*raised,painted.b*raised,a);
                    inside=new Color(earthBelow.r*.69f,earthBelow.g*.65f,earthBelow.b*.61f,a);
                    groundRelief[k]=(painted.grayscale-.37f)*1.05f+Field(x,y,13)*.24f;
                }
                if(marker!=null)
                {
                    // A raised broken ring around the loose earth, with light from the top left.
                    float rimDistance=r+Field(x,y,14)*.07f;
                    float ridge=Ramp(.66f,.84f,rimDistance)*(1-Ramp(.90f,1.00f,rimDistance));
                    float dip=1-Ramp(.19f,.75f,rimDistance);
                    float light=.57f+.43f*Mathf.Cos(theta+2.12f);
                    Color raised=Color.Lerp(surface*.88f,surface*1.16f,.50f+Field(x,y,10));
                    raised*=1f-dip*.27f-ridge*(1-light)*.24f;
                    raised=Color.Lerp(raised,new Color(.70f,.57f,.41f),ridge*(.36f+light*.30f));
                    raised.a=a;
                    marker[k]=raised;
                }
                soil[k]=surface;floor[k]=inside;
                frame[k]=soil[k];
                if(!InTarget(u,v))continue;
                targetPixels++;
                float iu=(u-data.targetX)/data.targetWidth,iv=(v-data.targetY)/data.targetHeight;
                float ar=artifact.width/(float)artifact.height;
                float targetAr=(data.targetWidth*W)/(data.targetHeight*H);
                if(ar<targetAr)iu=(iu-.5f)*targetAr/ar+.5f;
                else iv=(iv-.5f)*ar/targetAr+.5f;
                if(iu>=0&&iu<=1&&iv>=0&&iv<=1)jar[k]=artifact.GetPixelBilinear(iu,1-iv);
            }
            Upload();
            if(Marker){Marker.SetPixels32(marker);Marker.Apply(false,false);}
        }
        Texture2D Texture(string label)=>new Texture2D(W,H,TextureFormat.RGBA32,false){
            name=label+" • "+data.id,filterMode=FilterMode.Bilinear,wrapMode=TextureWrapMode.Clamp};
        static Color Sample(AdventurePlayContent.Placement patch,Func<float,float,Color> sampler,float u,float v)
            => sampler(patch.x+u*patch.width,patch.y+v*patch.height);
        bool InTarget(float x,float y)=>x>=data.targetX&&y>=data.targetY&&x<data.targetX+data.targetWidth&&y<data.targetY+data.targetHeight;
        internal float DepthAt(Vector2 point)=>depth[Index(Mathf.Clamp((int)(point.x*W),0,W-1),Mathf.Clamp((int)(point.y*H),0,H-1))];

        internal bool Scoop(Vector2 p,double now)
        {
            if(Revealed||IsScooping||p.x<0||p.x>=1||p.y<0||p.y>=1)return false;
            workBeforeScoop=shownWork;
            int cx=(int)(p.x*W),cy=(int)(p.y*H);
            if(soil[Index(cx,cy)].a<110)return false;
            int radius=Mathf.CeilToInt(data.brushRadius*W),changed=0;
            int x0=Mathf.Max(0,cx-radius),x1=Mathf.Min(W-1,cx+radius);
            int y0=Mathf.Max(0,cy-radius),y1=Mathf.Min(H-1,cy+radius);
            for(int y=y0;y<=y1;y++)
            for(int x=x0;x<=x1;x++)
            {
                int k=Index(x,y);
                if(soil[k].a<85||depth[k]>=data.depthLayers)continue;
                float dx=(x-cx)/(float)radius,dy=(y-cy)/(float)radius;
                float dist=Mathf.Sqrt(dx*dx+dy*dy);
                float scoop=1-Ramp(.38f,.98f,dist+Grain(x/4,y/4)*.075f);
                if(scoop<.025f)continue;
                from[k]=shown[k];
                var prior=depth[k];
                depth[k]=Mathf.Min(data.depthLayers,prior+scoop);
                if(InTarget((x+.5f)/W,(y+.5f)/H))
                {
                    targetWork+=Mathf.Min(depth[k],data.requiredClearDepth)-Mathf.Min(prior,data.requiredClearDepth);
                    if(prior<data.requiredClearDepth&&depth[k]>=data.requiredClearDepth)exposedPixels++;
                    DeepestTarget=Mathf.Max(DeepestTarget,depth[k]);
                }
                changed++;
            }
            if(changed==0)return false;
            // Also paint the uncut soil immediately beside the excavation, to show its lip and shadow.
            left=Mathf.Max(0,x0-2);right=Mathf.Min(W-1,x1+2);
            top=Mathf.Max(0,y0-2);bottom=Mathf.Min(H-1,y1+2);
            for(int y=top;y<=bottom;y++)for(int x=left;x<=right;x++)
                from[Index(x,y)]=shown[Index(x,y)];
            SuccessfulDigs++;LastHit=p;LastHitAt=now;
            lastFrame=-1;IsScooping=true;
            return true;
        }

        // Returns true only on the transition to found. Finding never clears the remaining soil.
        internal bool Tick(double now)
        {
            if(!IsScooping)return false;
            float elapsed=Mathf.Clamp01((float)((now-LastHitAt)/data.scoopSeconds));
            int step=Mathf.Min(6,Mathf.FloorToInt(elapsed*6));
            if(step==lastFrame)return false;
            lastFrame=step;
            float t=Mathf.SmoothStep(0,1,step/6f);
            shownWork=Mathf.Lerp(workBeforeScoop,targetWork,t);
            for(int y=top;y<=bottom;y++)for(int x=left;x<=right;x++)
            {
                int k=Index(x,y);
                shown[k]=Mathf.Lerp(from[k],depth[k],t);
            }
            for(int y=top;y<=bottom;y++)for(int x=left;x<=right;x++)Paint(x,y);
            Upload();
            if(elapsed<1)return false;
            IsScooping=false;
            if(Clearance<data.revealThreshold)return false;
            if(makeInterior)BuildInterior();
            Revealed=true;sceneCompletion.Arm("puzzle-completed");revealedAt=now;
            return true;
        }
        Color PaintSoil(int x,int y,int k,float d)
        {
            Color surface=soil[k],baseFloor=floor[k];
            float edge=(shown[Index(Mathf.Min(W-1,x+2),y)]-shown[Index(Mathf.Max(0,x-2),y)])*.10f
                +(shown[Index(x,Mathf.Min(H-1,y+2))]-shown[Index(x,Mathf.Max(0,y-2))])*.19f;
            if(groundRelief!=null)
            {
                // Existing depth field is the reveal mask; art never drives click or win thresholds.
                float disturbed=Ramp(.08f,1.4f,d+groundRelief[k])*Ramp(0,.26f,d);
                float blend=Mathf.Lerp(.44f,.96f,Ramp(0,data.depthLayers,d));
                float shade=Mathf.Clamp(1+edge*Ramp(0,.40f,d)*.75f,.72f,1.15f);
                return Color.Lerp(surface,baseFloor,disturbed*blend)*shade;
            }
            float band=(Mathf.Floor(d+.12f)-d)*.035f;
            var color=Color.Lerp(surface,baseFloor,Ramp(0,data.depthLayers,d)*.90f);
            color.r+=edge*.26f+band;color.g+=edge*.20f+band*.72f;color.b+=edge*.12f+band*.42f;
            return color;
        }
        Color PaintDiscovery(int k,float d)
        {
            var pottery=(Color)jar[k];
            float visible=Ramp(data.artifactAtDepth,data.artifactAtDepth+.6f,d)*pottery.a;
            if(groundRelief!=null)
            {
                pottery*=new Color(.94f,.89f,.83f,1f);
                float dirtEdge=(1-Ramp(data.artifactAtDepth,data.artifactAtDepth+1.20f,d))*visible;
                pottery=Color.Lerp(pottery,floor[k],dirtEdge*.28f);
            }
            pottery.a=visible;
            return pottery;
        }
        void Paint(int x,int y)
        {
            int k=Index(x,y);
            if(soil[k].a==0)return;
            float d=shown[k];
            var cover=PaintSoil(x,y,k,d);
            var item=PaintDiscovery(k,d);
            var color=Color.Lerp(cover,item,item.a);
            color.a=soil[k].a/255f;
            frame[k]=color;
        }
        void BuildInterior()
        {
            Interior=Texture("Open excavation interior");
            DiscoveryOverlay=Texture("Excavated item overlay");
            var pixels=new Color32[W*H];
            var discoveryPixels=new Color32[W*H];
            var popupPixels=new Color32[W*H];
            int minX=W,minY=H,maxX=-1,maxY=-1;
            for(int y=0;y<H;y++)for(int x=0;x<W;x++)
            {
                int k=Index(x,y);
                if(shown[k]<.40f||soil[k].a==0)continue;
                float d=shown[k],rough=Field(x,y,9)*.38f;
                var ground=PaintSoil(x,y,k,d);
                ground.a=(soil[k].a/255f)*Ramp(.46f,1.38f,d+rough);
                var item=PaintDiscovery(k,d);item.a*=soil[k].a/255f;
                pixels[k]=ground;discoveryPixels[k]=item;
                var composed=Color.Lerp(ground,item,item.a);
                composed.a=item.a+ground.a*(1f-item.a);
                popupPixels[k]=composed;
                if(d<SolidDepth)continue;
                minX=Mathf.Min(x,minX);minY=Mathf.Min(y,minY);
                maxX=Mathf.Max(x,maxX);maxY=Mathf.Max(y,maxY);
            }
            if(maxX>=minX&&maxY>=minY)
                ExcavatedBounds=Rect.MinMaxRect(minX/(float)W,minY/(float)H,(maxX+1f)/W,(maxY+1f)/H);
            Interior.SetPixels32(pixels);Interior.Apply(false,false);
            DiscoveryOverlay.SetPixels32(discoveryPixels);DiscoveryOverlay.Apply(false,false);
            Image.SetPixels32(popupPixels);Image.Apply(false,false);
        }
        void Upload(){Image.SetPixels32(frame);Image.Apply(false,false);}
        public void Dispose()
        {
            if(Image)UnityEngine.Object.Destroy(Image);
            if(Marker)UnityEngine.Object.Destroy(Marker);
            if(Interior)UnityEngine.Object.Destroy(Interior);
            if(DiscoveryOverlay)UnityEngine.Object.Destroy(DiscoveryOverlay);
        }
    }
}
