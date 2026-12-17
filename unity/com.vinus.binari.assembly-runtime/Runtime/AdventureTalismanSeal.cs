using UnityEngine;
using UnityEngine.UIElements;

namespace Vinus.Binari.Runtime.Internal
{
    // Ink calligraphy. Path-prefix drawing makes rewind retrace the exact same marks.
    internal sealed class AdventureTalismanSeal : VisualElement
    {
        static Vector2 P(float x,float y)=>new(x,y);
        // 鐘 in a connected running-hand: 金 and 童 remain readable, but the brush turns
        // through neighboring marks instead of lifting between every dictionary stroke.
        static readonly Vector2[][] strokes={
            Run(P(-108,-203),P(-127,-166),P(-165,-119),P(-205,-86),P(-260,-61)),
            Run(P(-119,-178),P(-87,-148),P(-53,-125),P(-27,-121)),
            Run(P(-195,-86),P(-157,-86),P(-101,-96),P(-64,-110),P(-52,-104),P(-58,-89),
                P(-102,-63),P(-166,-44),P(-204,-24),P(-184,-17),P(-113,-31),P(-48,-55)),
            Run(P(-120,-96),P(-120,-71),P(-133,-13),P(-142,63),P(-153,129),P(-171,174),P(-198,185)),
            Run(P(-210,27),P(-203,46),P(-197,70),P(-199,97)),
            Run(P(-65,11),P(-79,44),P(-107,81),P(-147,116),P(-205,154),P(-228,172),P(-215,181),P(-170,175),P(-104,155),P(-29,123)),
            Run(P(113,-220),P(132,-205),P(137,-184),P(131,-174)),
            Run(P(22,-150),P(69,-153),P(155,-169),P(219,-185),P(246,-195)),
            Run(P(68,-125),P(77,-108),P(98,-96),P(144,-109),P(174,-132),P(191,-152)),
            Run(P(-18,-59),P(24,-64),P(108,-80),P(195,-103),P(268,-123)),
            Run(P(38,-44),P(39,-20),P(32,35),P(20,70),P(32,79),P(81,67),P(162,46),P(205,28),
                P(227,-2),P(235,-47),P(222,-59),P(163,-51),P(98,-37),P(43,-19)),
            Run(P(38,28),P(91,17),P(155,-1),P(227,-31)),
            Run(P(139,-54),P(137,-16),P(120,51),P(109,121),P(103,165),P(84,211),P(64,213)),
            Run(P(9,131),P(49,130),P(118,111),P(182,91),P(224,75)),
            Run(P(-20,218),P(30,215),P(101,197),P(192,171),P(255,142),P(274,126))
        };

        static Vector2[] Run(params Vector2[] knots)
        {
            const int pieces=8;
            var points=new Vector2[(knots.Length-1)*pieces+1];
            int slot=0;
            for(int i=0;i<knots.Length-1;i++)
            {
                var b=knots[i];var c=knots[i+1];
                var lead=(c-knots[Mathf.Max(0,i-1)])*.39f;
                var trail=(knots[Mathf.Min(knots.Length-1,i+2)]-b)*.39f;
                for(int j=0;j<pieces;j++)
                {
                    float t=j/(float)pieces,t2=t*t,t3=t2*t;
                    points[slot++]=(2*t3-3*t2+1)*b+(t3-2*t2+t)*lead+(-2*t3+3*t2)*c+(t3-t2)*trail;
                }
            }
            points[slot]=knots[^1];
            return points;
        }
        static readonly float[][] distances=MeasurePaths();
        static readonly float[] lengths=Measure();
        // Stroke, lift, and pressure are timed independently so rewind retraces the same marks.
        static readonly float[] drawBeats={.89f,.40f,1.46f,1.21f,.39f,1.20f,.29f,.62f,.72f,.90f,1.55f,.39f,1.30f,.53f,1.05f};
        static readonly float[] liftBeats={.15f,.065f,.12f,.21f,.055f,.60f,.16f,.045f,.12f,.28f,.075f,.11f,.25f,.08f,0};
        static readonly int[] inkGesture={0,1,3,0,1,2,1,2,3,0,3,1,2,1,0};
        static readonly float[] inkWeights={13.6f,11.4f,12.9f,15.7f,9.4f,13.4f,10.3f,12.2f,10.4f,14.2f,13.1f,10.3f,16f,12.5f,15.4f};
        static readonly float[] inkStarts=BuildInkStarts();
        static readonly float[] inkTimes={0,.16f,.38f,.65f,.88f,1f};
        static readonly float[][] inkTravel={
            new[]{0,.045f,.22f,.68f,.95f,1f},
            new[]{0,.09f,.54f,.88f,.985f,1f},
            new[]{0,.17f,.31f,.47f,.91f,1f},
            new[]{0,.22f,.57f,.62f,.91f,1f}
        };
        const float BurnSampleStep=3f;
        const int DebrisCount=42;
        readonly float[] cuts=new float[CutBufferSize()];
        BurnPlan burnPlan;

        static float[] BuildInkStarts()
        {
            var starts=new float[drawBeats.Length+1];
            for(int i=0;i<drawBeats.Length;i++)starts[i+1]=starts[i]+drawBeats[i]+liftBeats[i];
            return starts;
        }

        static float Travel(float t,float[] times,float[] distance)
        {
            t=Mathf.Clamp01(t);
            for(int i=1;i<times.Length;i++)if(t<=times[i])
            {
                float x=(t-times[i-1])/(times[i]-times[i-1]);
                // Leave some momentum across the joins instead of stopping at each key.
                return Mathf.Lerp(distance[i-1],distance[i],Mathf.Lerp(x,Mathf.SmoothStep(0,1,x),.65f));
            }
            return 1f;
        }
        internal static float InkStrokeProgress(int i,float progress)
        {
            if(progress>=1f)return 1f;
            float time=progress*inkStarts[^1];
            return Travel((time-inkStarts[i])/drawBeats[i],inkTimes,inkTravel[inkGesture[i]]);
        }
        internal static float InkStart(int i)=>inkStarts[i]/inkStarts[^1];
        internal static float InkFinish(int i)=>(inkStarts[i]+drawBeats[i])/inkStarts[^1];

        float fraction=-1f, burn=-1f, clock, darkness,visibility,pigment;
        readonly Image centerImage;
        readonly VisualElement artwork;
        readonly Label prompt;
        bool tracking,hasPointer;
        Vector2 lastPointer;
        float pathSinceRead;
        const float QhdWidth=2560f,QhdHeight=1440f,ItemSize=540f;
        internal bool ImageVisible=>centerImage.style.display==DisplayStyle.Flex;
        internal float Fraction=>fraction;
        internal float GlyphOpacity=>visibility;
        internal float RedPigment=>pigment;
        internal static float Vermilion(float seconds)=>Mathf.SmoothStep(0,1,Mathf.Clamp01(seconds/.34f));


        internal AdventureTalismanSeal(Font font)
        {
            name="ritual-talisman";pickingMode=PickingMode.Ignore;
            style.position=Position.Absolute;
            style.width=2560;style.height=1440;
            style.transformOrigin=new TransformOrigin(new Length(0),new Length(0),0);
            centerImage=new Image{name="ritual-center-image",pickingMode=PickingMode.Ignore,scaleMode=ScaleMode.ScaleToFit};
            centerImage.style.position=Position.Absolute;
            centerImage.style.width=ItemSize;centerImage.style.height=ItemSize;
            centerImage.style.transformOrigin=new TransformOrigin(Length.Percent(50),Length.Percent(50),0);
            centerImage.style.display=DisplayStyle.None;
            Add(centerImage);
            artwork=new VisualElement{name="ritual-seal-strokes",pickingMode=PickingMode.Ignore};
            artwork.style.position=Position.Absolute;
            artwork.style.left=0;artwork.style.top=0;
            artwork.style.width=QhdWidth;artwork.style.height=QhdHeight;
            artwork.generateVisualContent+=Draw;
            Add(artwork);
            prompt=new Label{name="ritual-prompt",pickingMode=PickingMode.Ignore};
            prompt.style.position=Position.Absolute;
            prompt.style.left=0;prompt.style.top=1216;
            prompt.style.width=QhdWidth;prompt.style.height=58;
            prompt.style.unityTextAlign=TextAnchor.MiddleCenter;
            prompt.style.fontSize=28;
            if(font)prompt.style.unityFont=font;
            prompt.style.color=new Color(.93f,.85f,.70f);
            Add(prompt);
            RegisterCallback<PointerMoveEvent>(e=>{
                if(tracking&&e.pointerType==UnityEngine.UIElements.PointerType.mouse)RememberPointer(e.localPosition);
            });
            RegisterCallback<PointerLeaveEvent>(e=>{if(ReferenceEquals(e.target,this))hasPointer=false;});
        }

        internal void TrackPointer(bool active)
        {
            if(tracking==active)return;
            tracking=active;
            pickingMode=active?PickingMode.Position:PickingMode.Ignore;
            ResetPointer();
        }
        internal void ResetPointer(){hasPointer=false;pathSinceRead=0;}
        void RememberPointer(Vector2 local)
        {
            if(!float.IsFinite(local.x)||!float.IsFinite(local.y))return;
            if(!new Rect(0,0,QhdWidth,QhdHeight).Contains(local)){hasPointer=false;return;}
            if(hasPointer)pathSinceRead+=Vector2.Distance(lastPointer,local);
            lastPointer=local;hasPointer=true;
        }
        internal float TakeMousePath(){var path=pathSinceRead;pathSinceRead=0;return path;}

        internal void Present(Rect viewport,float progress,float activation,float burnPhase,float dim,float time,Texture propImage,float visibility,string hint,Rect? preparedBounds=null,float zoomAmount=0f)
        {
            fraction=progress;
            if(burnPhase>=0&&burnPlan==null)burnPlan=CreateBurnPlan(System.Guid.NewGuid().GetHashCode());
            if(burnPhase<0)burnPlan=null;
            burn=burnPhase;pigment=Vermilion(activation);clock=time;darkness=dim;this.visibility=Mathf.Clamp01(visibility);
            bool active=preparedBounds.HasValue||progress>=0f||dim>.001f;
            style.display=active?DisplayStyle.Flex:DisplayStyle.None;
            bool drawItem=propImage&&(preparedBounds.HasValue||progress>=0f&&GlyphOpacity>.001f);
            centerImage.style.display=drawItem?DisplayStyle.Flex:DisplayStyle.None;
            centerImage.image=drawItem?propImage:null;
            prompt.style.display=active&&!string.IsNullOrEmpty(hint)?DisplayStyle.Flex:DisplayStyle.None;
            prompt.text=hint??"";
            prompt.style.top=preparedBounds.HasValue?1350f:1216f;
            prompt.style.opacity=preparedBounds.HasValue?zoomAmount:1f;
            if(!active)return;
            style.left=viewport.x;style.top=viewport.y;
            style.scale=new Scale(Vector3.one*(viewport.width/2560f));
            style.backgroundColor=new Color(.013f,.009f,.013f,Mathf.Clamp01(darkness));
            if(drawItem)
            {
                var offset=activation>=0?Vector3.zero:ImageMotion(progress)*(preparedBounds.HasValue?zoomAmount:1f);
                var bounds=preparedBounds??new Rect((QhdWidth-ItemSize)*.5f,(QhdHeight-ItemSize)*.5f,ItemSize,ItemSize);
                centerImage.style.width=bounds.width;centerImage.style.height=bounds.height;
                centerImage.style.left=bounds.x+offset.x;
                centerImage.style.top=bounds.y+offset.y;
                centerImage.style.rotate=new Rotate(new Angle(offset.z));
                centerImage.style.opacity=preparedBounds.HasValue&&progress<0f?1f:GlyphOpacity;
            }
            artwork.MarkDirtyRepaint();
        }

        // Same animated brush artwork, fixed in the authored gauge slot rather
        // than driving a ritual overlay, item motion, darkness, or input.
        internal void PresentGauge(Rect slot,float progress)
        {
            var scale=Mathf.Min(slot.width/1320f,slot.height/1170f);
            var center=new Vector2(QhdWidth*.5f,640);
            var offset=slot.center-center*scale;
            Present(new Rect(offset.x,offset.y,QhdWidth*scale,QhdHeight*scale),
                progress,1f,-1f,0f,0f,null,1f,null);
        }

        // The phase depends only on the drawn fraction, not Time; reversing the
        // strokes retraces the same offset/rotation and automatically slows down.
        internal static float ImagePhase(float progress)
        {
            float p=Mathf.Clamp01(progress);
            return Mathf.PI*2f*(1.15f*p+8.2f*p*p);
        }
        internal static Vector3 ImageMotion(float progress)
        {
            float p=Mathf.Clamp01(progress),angle=ImagePhase(p),amplitude=Mathf.SmoothStep(0,1,p);
            return new Vector3(Mathf.Sin(angle)*15f*amplitude,(Mathf.Cos(angle*.74f)-1f)*5f*amplitude,
                Mathf.Sin(angle*.88f)*1.9f*amplitude);
        }

        static float[][] MeasurePaths()
        {
            var result=new float[strokes.Length][];
            for(int i=0;i<result.Length;i++)
            {
                var path=strokes[i];var lengths=result[i]=new float[path.Length];
                for(int j=1;j<path.Length;j++)lengths[j]=lengths[j-1]+Vector2.Distance(path[j-1],path[j]);
            }
            return result;
        }

        static float[] Measure()
        {
            var result=new float[strokes.Length];
            for(int i=0;i<result.Length;i++)result[i]=distances[i][^1];
            return result;
        }

        static Vector2 Sample(int stroke,float at)
        {
            var points=strokes[stroke];var list=distances[stroke];
            if(at<=0)return points[0];
            if(at>=list[^1])return points[^1];
            int lo=0,hi=list.Length-1;
            while(hi-lo>1){int mid=(lo+hi)/2;if(list[mid]<at)lo=mid;else hi=mid;}
            return Vector2.LerpUnclamped(points[lo],points[hi],(at-list[lo])/(list[hi]-list[lo]));
        }

        static float InkRadius(int stroke,float t,float at)
        {
            float weight=inkWeights[stroke];
            float taper=Mathf.Lerp(.29f,1f,Mathf.SmoothStep(0,1,t/.12f))*
                Mathf.Lerp(.17f,1f,Mathf.SmoothStep(0,1,(1-t)/.20f));
            float grain=.86f+.20f*Mathf.Sin(at*.071f+stroke*2.1f)+.11f*Mathf.Sin(at*.34f+stroke);
            float lift=stroke switch {
                2=>1f-.74f*Mathf.Exp(-Mathf.Pow((t-.55f)/.18f,2)),
                5=>1f-.65f*Mathf.Exp(-Mathf.Pow((t-.58f)/.135f,2)),
                8=>1f-.66f*Mathf.Exp(-Mathf.Pow((t-.55f)/.17f,2)),
                10=>1f-.52f*Mathf.Exp(-Mathf.Pow((t-.26f)/.12f,2)),
                _=>1f
            };
            return weight*taper*grain*lift;
        }

        static Vector2 BrushEdge(int stroke,float at,float side,float fringe)
        {
            var p=Sample(stroke,at);
            var tangent=(Sample(stroke,at+3.9f)-Sample(stroke,at-3.9f)).normalized;
            var normal=new Vector2(-tangent.y,tangent.x);
            float seed=stroke*1.9f+side*2.7f;
            float rag=1.7f*Mathf.Sin(at*.53f+seed)+1.2f*Mathf.Sin(at*1.31f-seed);
            float uneven=.91f+.17f*Mathf.Sin(at*.12f+seed);
            return p+normal*side*(Mathf.Max(.55f,InkRadius(stroke,at/lengths[stroke],at)*uneven+rag)+fringe);
        }

        static void DryFibers(Painter2D b,int stroke,Vector2 center,float scale,float from,float to,float opacity,float time,float pigment)
        {
            b.lineWidth=1.10f*scale;
            for(int j=0;11f+j*11f<to;j++)
            {
                float at=11f+j*11f;
                if(at<from)continue;
                float end=Mathf.Min(to,at+2.7f+(j%4)*1.4f);
                float side=j%3==0?1f:-1f;
                var a=Vector2.LerpUnclamped(Sample(stroke,at),BrushEdge(stroke,at,side,0),j%4==0?1.17f:.73f);
                var z=Vector2.LerpUnclamped(Sample(stroke,end),BrushEdge(stroke,end,side,0),j%4==0?1.06f:.67f);
                // Broken, warming fibers rather than a continuous bright tube.
                float heat=.5f+.5f*Mathf.Sin(time*2.6f-stroke*.83f-at*.048f);
                b.strokeColor=Color.Lerp(new Color(.34f,.31f,.26f),Color.Lerp(new Color(.25f,.039f,.026f),new Color(.84f,.29f,.19f),heat),pigment);
                var color=b.strokeColor;color.a=opacity*(.14f+(j%3==0?.54f:.26f)*heat);b.strokeColor=color;
                b.BeginPath();b.MoveTo(center+a*scale);b.LineTo(center+z*scale);b.Stroke();
            }
        }

        static float UnitHash(int seed)=>Mathf.Repeat(Mathf.Sin(seed*91.731f+11.13f)*4375.291f,1f);
        // Three independently expanding fronts share a single, monotonic arrival map.
        internal sealed class BurnSource
        {
            internal Vector2 center;
            internal float radius,delay,span,cruiseAt,surgeAt;
            // Integrated smooth steps: steady speed on each side and no radius jumps.
            static float Ramp(float u,float start)
            {
                const float width=.067f;
                float x=(u-start)/width;
                if(x<=0)return 0;
                if(x>=1)return u-start-width*.5f;
                return width*x*x*x*(1f-.5f*x);
            }
            float TravelAt(float u)=>.22f*u+.58f*Ramp(u,cruiseAt)+1.85f*Ramp(u,surgeAt);
            internal float RadiusAt(float t)=>radius*TravelAt(Mathf.Clamp01((t-delay)/span))/TravelAt(1);
            internal float Arrival(float distance)
            {
                if(distance>radius)return float.PositiveInfinity;
                float lo=delay,hi=delay+span;
                for(int j=0;j<11;j++)
                {
                    float middle=(lo+hi)*.5f;
                    if(RadiusAt(middle)<distance)lo=middle;else hi=middle;
                }
                return (lo+hi)*.5f;
            }
        }
        internal sealed class BurnPlan
        {
            internal BurnSource[] sources;
            internal float[][] arrivals,debrisTimes;
            internal byte[][] owners;
        }

        static float BurnField(int stroke,Vector2 p,float at,Vector2 center,int front)
        {
            var v=p-center;
            float r=v.magnitude,angle=Mathf.Atan2(v.y,v.x),seed=front*2.21f;
            float lobes=14f*Mathf.Sin(3f*angle+.5f+seed)+8.5f*Mathf.Cos(7f*angle+r*.032f-seed);
            float local=6.4f*Mathf.Sin(at*.20f+stroke*2.4f+seed)+4.5f*Mathf.Sin(at*.48f-stroke*.73f);
            return Mathf.Max(0,r+Mathf.Clamp01(r/64f)*(lobes+local));
        }

        internal static BurnPlan CreateBurnPlan(int seed)
        {
            var rand=new System.Random(seed);
            float R(float a,float b)=>Mathf.Lerp(a,b,(float)rand.NextDouble());
            var pivot=new Vector2(R(-18,18),R(-15,15));
            float turn=R(0,2*Mathf.PI);
            var plan=new BurnPlan{sources=new BurnSource[3],arrivals=new float[strokes.Length][],
                owners=new byte[strokes.Length][],debrisTimes=new float[strokes.Length][]};
            float[] radii={171,254,325},spans={.43f,.71f,.80f};
            for(int k=0;k<3;k++)
            {
                float angle=turn+k*2*Mathf.PI/3+R(-.14f,.14f);
                var center=pivot+new Vector2(Mathf.Cos(angle),Mathf.Sin(angle))*R(79,110);
                plan.sources[k]=new BurnSource{center=center,radius=radii[k]*R(.94f,1.06f),
                    delay=.014f+k*.012f,span=spans[k],cruiseAt=R(.17f,.25f),surgeAt=R(.51f,.63f)};
            }
            var distances=new float[strokes.Length][];
            float coverage=1f;
            for(int i=0;i<strokes.Length;i++)
            {
                int n=Mathf.CeilToInt(lengths[i]/BurnSampleStep)+1;
                var row=distances[i]=new float[n*3];
                plan.arrivals[i]=new float[n];plan.owners[i]=new byte[n];
                for(int j=0;j<n;j++)
                {
                    float at=Mathf.Min(j*BurnSampleStep,lengths[i]),best=float.PositiveInfinity;
                    var point=Sample(i,at);
                    for(int k=0;k<3;k++)
                    {
                        var source=plan.sources[k];
                        float d=row[j*3+k]=BurnField(i,point,at,source.center,k);
                        best=Mathf.Min(best,d/source.radius);
                    }
                    coverage=Mathf.Max(coverage,best*1.045f);
                }
            }
            foreach(var source in plan.sources)source.radius*=coverage;
            for(int i=0;i<strokes.Length;i++)
            {
                var row=plan.arrivals[i];
                for(int j=0;j<row.Length;j++)
                {
                    float best=float.PositiveInfinity;
                    for(byte k=0;k<3;k++)
                    {
                        float when=plan.sources[k].Arrival(distances[i][j*3+k]);
                        if(when<best){best=when;plan.owners[i][j]=k;}
                    }
                    row[j]=best;
                }
                plan.debrisTimes[i]=new float[DebrisCount];
                for(int k=0;k<DebrisCount;k++)
                    plan.debrisTimes[i][k]=ArrivalAt(plan,i,lengths[i]*DebrisPosition(i,k));
            }
            return plan;
        }

        static int CutBufferSize()
        {
            float max=0;
            foreach(float n in lengths)max=Mathf.Max(max,n);
            return Mathf.CeilToInt(max/BurnSampleStep)+3;
        }

        static float ArrivalAt(BurnPlan plan,int i,float at)
        {
            var row=plan.arrivals[i];
            int j=Mathf.Min(row.Length-2,Mathf.FloorToInt(at/BurnSampleStep));
            float start=j*BurnSampleStep,end=Mathf.Min((j+1)*BurnSampleStep,lengths[i]);
            return Mathf.Lerp(row[j],row[j+1],Mathf.InverseLerp(start,end,at));
        }

        static int FindCuts(BurnPlan plan,int i,float t,float[] output)
        {
            output[0]=0;
            int count=1;
            var row=plan.arrivals[i];
            for(int j=1;j<row.Length;j++)
            {
                float a=row[j-1],b=row[j];
                if((a>=t)==(b>=t))continue;
                float at=Mathf.Lerp((j-1)*BurnSampleStep,Mathf.Min(j*BurnSampleStep,lengths[i]),(t-a)/(b-a));
                if(at>output[count-1]+.001f)output[count++]=at;
            }
            if(lengths[i]>output[count-1]+.001f)output[count++]=lengths[i];
            return count;
        }

        static bool Outside(BurnPlan plan,int i,float from,float to,float t)=>ArrivalAt(plan,i,(from+to)*.5f)>=t;

        internal static float BurnedLength(BurnPlan plan,float t)
        {
            float total=0;
            var parts=new float[CutBufferSize()];
            for(int i=0;i<strokes.Length;i++)
            {
                int count=FindCuts(plan,i,t,parts);
                for(int j=1;j<count;j++)
                    if(!Outside(plan,i,parts[j-1],parts[j],t))total+=parts[j]-parts[j-1];
            }
            return total;
        }

        static float DebrisPosition(int i,int k)=>(k+.15f+.69f*UnitHash(i*431+k*19))/DebrisCount;

        static void ScatterDot(Painter2D b,Vector2 center,float size,float skew,Color color)
        {
            b.fillColor=color;
            b.BeginPath();
            b.MoveTo(center+new Vector2(-size,-size*.21f));
            b.LineTo(center+new Vector2(skew-size*.33f,-size*.79f));
            b.LineTo(center+new Vector2(size*.84f,-size*.41f));
            b.LineTo(center+new Vector2(size*.58f,size*.53f));
            b.LineTo(center+new Vector2(-size*.37f,size*.70f));
            b.ClosePath();b.Fill(FillRule.NonZero);
        }

        void BurnDebris(Painter2D b,int i,Vector2 center,float scale,float tail)
        {
            for(int k=0;k<DebrisCount;k++)
            {
                int key=i*431+k*19;
                float pos=DebrisPosition(i,k), random=UnitHash(key+11);
                float age=(burn-burnPlan.debrisTimes[i][k])*2f;
                bool ember=k%4!=0;
                float life=ember?.13f+.46f*random:.29f+.37f*random;
                if(age<=0||age>=life)continue;
                float fade=(1-age/life)*tail;
                float at=lengths[i]*pos, side=k%2==0?1f:-1f;
                var grain=Vector2.Lerp(Sample(i,at),BrushEdge(i,at,side,0),UnitHash(key+3));
                int sample=Mathf.Min(burnPlan.owners[i].Length-1,Mathf.RoundToInt(at/BurnSampleStep));
                var outward=(grain-burnPlan.sources[burnPlan.owners[i][sample]].center).normalized;
                float vx=outward.x*74f+(UnitHash(key+5)-.45f)*170f;
                float vy=49f+UnitHash(key+6)*117f;
                var xy=center+grain*scale+new Vector2(vx*age+Mathf.Sin(age*13f+key)*14f*age,-vy*age-42f*age*age);
                Color tint=ember?Color.Lerp(new Color(.48f,.105f,.041f),new Color(1f,.69f,.25f),Mathf.Exp(-10f*age)):
                    Color.Lerp(new Color(.29f,.18f,.15f),new Color(.48f,.43f,.37f),random);
                tint.a=fade*(ember?.92f:.70f);
                float size=ember?.82f+random*2.35f:1.8f+random*3.2f;
                if(ember&&k%3==1)
                {
                    b.strokeColor=tint;b.lineWidth=size*.88f;
                    b.BeginPath();b.MoveTo(xy);b.LineTo(xy+new Vector2(-vx,vy)*(.014f+.021f*random));b.Stroke();
                }
                else ScatterDot(b,xy,size,(random-.5f)*size,tint);
            }
        }

        void Draw(MeshGenerationContext ctx)
        {
            if(fraction<=0f||burn>=.995f)return;
            var b=ctx.painter2D;
            var center=new Vector2(QhdWidth*.5f,640);
            const float scale=2.38f;
            bool burning=burn>=0;
            float tail=1f-Mathf.SmoothStep(0,1,Mathf.InverseLerp(.87f,.995f,burn));
            for(int i=0;i<strokes.Length;i++)
            {
                float drawn=lengths[i]*InkStrokeProgress(i,fraction);
                if(drawn<=0)break;
                if(!burning||burnPlan==null)
                {
                    DrawInk(ctx,b,i,center,scale,0,drawn);
                    continue;
                }

                int count=FindCuts(burnPlan,i,burn,cuts);
                for(int j=1;j<count;j++)
                {
                    float from=cuts[j-1],to=cuts[j];
                    if(!Outside(burnPlan,i,from,to,burn))continue;
                    DrawInk(ctx,b,i,center,scale,from,to);
                }
                BurnDebris(b,i,center,scale,tail);
            }
        }

        Color InkTint(int stroke,float at,int rail,bool cutEdge)
        {
            float grain=Mathf.Clamp01(.48f+.25f*Mathf.Sin(at*.07f+stroke*1.7f)+.18f*Mathf.Sin(at*.24f-rail*1.4f));
            Color dark=Color.Lerp(new Color(.024f,.022f,.020f),new Color(.16f,.13f,.11f),grain*.65f);
            Color red=Color.Lerp(new Color(.29f,.033f,.026f),new Color(.80f,.128f,.065f),grain);
            if(rail==0||rail==4){dark*=.82f;red*=.65f;}
            var col=Color.Lerp(dark,red,pigment);
            if(cutEdge)col=Color.Lerp(col,new Color(.13f,.060f,.038f),.80f);
            col.a=(rail==0||rail==4)?.73f:.97f;
            return col;
        }

        void DrawInk(MeshGenerationContext ctx,Painter2D b,int i,Vector2 center,float scale,float from,float to)
        {
            if(to-from<.06f)return;
            const int rails=5;
            int rows=Mathf.Max(2,Mathf.CeilToInt((to-from)/3.6f)+1);
            var mesh=ctx.Allocate(rows*rails,(rows-1)*(rails-1)*6);
            for(int j=0;j<rows;j++)
            {
                float at=Mathf.Lerp(from,to,j/(float)(rows-1));
                var lo=BrushEdge(i,at,-1,0);var hi=BrushEdge(i,at,1,0);
                bool cut=burn>=0&&((j==0&&from>.02f)||(j==rows-1&&to<lengths[i]-.02f));
                for(int rail=0;rail<rails;rail++)
                {
                    var pos=center+Vector2.Lerp(lo,hi,rail/(float)(rails-1))*scale;
                    mesh.SetNextVertex(new Vertex{position=new Vector3(pos.x,pos.y,Vertex.nearZ),tint=InkTint(i,at,rail,cut)});
                }
            }
            for(int row=0;row<rows-1;row++)for(int rail=0;rail<rails-1;rail++)
            {
                ushort a=(ushort)(row*rails+rail),b0=(ushort)(a+1),c=(ushort)(a+rails),d=(ushort)(c+1);
                mesh.SetNextIndex(a);mesh.SetNextIndex(c);mesh.SetNextIndex(b0);
                mesh.SetNextIndex(b0);mesh.SetNextIndex(c);mesh.SetNextIndex(d);
            }
            DryFibers(b,i,center,scale,from,to,.70f,clock,pigment);
        }
    }
}
