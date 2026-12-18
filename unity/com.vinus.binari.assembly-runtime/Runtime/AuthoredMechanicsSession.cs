using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using UnityEngine;
using UnityEngine.UI;

namespace Vinus.Binari.Runtime.Internal
{
    // Owns a local cursor. The host supplies only resource access, prop actions
    // and spatial anchors; identifiers and all graph reactions come from NGS.
    internal sealed class AuthoredMechanicsSession : MonoBehaviour, IPuzzleSceneSession
    {
        [Serializable] sealed class Plan
        {
            public string entry,done;
            public string[] states;
            public Edge[] edges;
            public Step[] mechanics;
            public Effect[] propEffects;
            public Spoken[] dialogue;
            public KiteCraftSettings craft;
        }
        [Serializable] sealed class Edge
        {
            public string from,to;
            public Trigger trigger;
            public PuzzleSceneSignal Signal => trigger.type switch
            {
                "puzzle-signal"=>PuzzleSceneSignal.Puzzle(trigger.puzzleId,trigger.signal),
                "dialogue-complete"=>PuzzleSceneSignal.DialogueComplete,
                _=>throw new InvalidDataException("Unsupported puzzle signal: "+trigger.type)
            };
        }
        [Serializable] sealed class Trigger { public string type,puzzleId,signal; }
        [Serializable] sealed class Step
        {
            public string id,stateId,placementId,kind,completedSignal,failedSignal;
            public KiteFlightSettings settings;
        }
        [Serializable] sealed class Spoken
        {
            public string stateId,dialogueId,groupId,mode;
            public bool IsBillboard=>mode=="billboard";
            internal AdventurePlayContent.SceneAction Action=>new(){type="play-dialogue",dialogueId=dialogueId,groupId=groupId,mode=mode};
        }
        [Serializable] sealed class Effect { public string stateId,placementId,propState; }

        PuzzleSceneSessionInput host;
        AdventurePlayContent.DialogueBook dialogueBook;
        PuzzleSceneGraph graph;
        PuzzleSceneScope scope;
        Plan plan;
        Dictionary<string,Step> steps;
        Dictionary<string,Spoken> dialogue;
        readonly AdventureDialogueReveal reveal=new();
        Step running;
        KiteCraftRuntime craft;
        KiteFlightRuntime flight;
        Texture2D result;
        Transform flightAnchor;
        GameObject windUi;
        Image bar;
        Text windText,helpText;
        Spoken speech;
        int lineCursor, lineSerial;
        bool ready,completed, visible;
        public string EpisodeState=>scope?.ActiveStateId;
        public bool BlocksWorld=>visible&&(completed||speech!=null||craft.IsOpen||flight.IsFlying);
        internal bool ReframeCamera=>visible&&flight.IsFlying;
        internal Vector3 FlightFocus=>flight.TargetPosition;
        internal AdventurePlayContent.DialogueLine Line=>speech==null?null:
            dialogueBook.LineAt(speech.dialogueId,dialogueBook.GroupFor(speech.dialogueId,speech.groupId).lineIds[lineCursor]);
        internal AdventurePlayContent.Role Speaker=>Line==null?null:dialogueBook.RoleFor(Line);
        internal AdventurePlayContent.Portrait Portrait=>Line==null||speech.IsBillboard?null:dialogueBook.DefaultPortraitFor(Line);
        internal bool IsBillboard=>speech?.IsBillboard==true;
        internal string VisibleLine=>reveal.Visible;
        internal bool LineFinished=>reveal.Complete;
        internal int LineSerial=>lineSerial;
        internal static IPuzzleSceneSession Create(PuzzleSceneSessionInput input)
        {
            var self=input.Panel.AddComponent<AuthoredMechanicsSession>();
            self.host=input;
            self.plan=JsonUtility.FromJson<Plan>(input.Recipe)??throw new InvalidDataException("Missing mechanics plan: "+input.Id);
            var p=self.plan;
            self.graph=new PuzzleSceneGraph(p.states,p.entry,p.edges.Select(x=>new PuzzleSceneEdge(x.from,x.to,x.Signal)));
            self.steps=p.mechanics.ToDictionary(s=>s.stateId,StringComparer.Ordinal);
            self.dialogue=p.dialogue.ToDictionary(s=>s.stateId,StringComparer.Ordinal);
            self.dialogueBook=JsonUtility.FromJson<AdventurePlayContent.DialogueBook>(input.Dialogue);
            self.dialogueBook.Index();
            foreach(var speech in p.dialogue) self.dialogueBook.Validate(speech.Action,true);
            foreach(var step in p.mechanics)
                if(!input.PropIds.Contains(step.placementId)||step.kind=="kite-flight"&&
                   (step.settings==null||!step.settings.TryValidate(out _)))
                    throw new InvalidDataException("Broken mechanics placement or flight settings: "+step.id);
            p.craft?.Validate();
            self.craft=input.Panel.AddComponent<KiteCraftRuntime>();
            self.craft.CanCancel=()=>self.RunningIsFirstCraft;
            self.flight=input.Panel.AddComponent<KiteFlightRuntime>();
            self.flight.RenderCamera=input.Camera;
            return self;
        }

        bool RunningIsFirstCraft=>running!=null&&plan.craft?.stages.FirstOrDefault()==running.kind&&speech==null;
        public bool AcceptsProp(string id)=>visible&&!BlocksWorld&&steps.TryGetValue(EpisodeState,out var step)&&step.placementId==id;
        public bool OpenProp(string id)
        {
            if(!AcceptsProp(id))return false;
            var step=steps[EpisodeState];
            if(step.kind=="kite-flight")
            {
                var anchor=host.Anchor?.Invoke(id);
                if(!result||!anchor.HasValue)return false;
                flightAnchor=new GameObject("Authored flight anchor").transform;
                flightAnchor.SetParent(transform,false);
                flightAnchor.position=anchor.Value;
                if(!flight.TryBegin(result,flightAnchor,step.settings,outcome=>FlightResult(step,outcome),out var error))
                {
                    ReleaseAnchor();
                    throw new InvalidDataException("Cannot start flight "+step.id+": "+error);
                }
                running=step;
                ShowWind();
            }
            else
            {
                if(plan.craft==null||step.kind!=plan.craft.stages[0])return false;
                running=step;
                craft.Begin(plan.craft,texture=>result=texture,()=>running=null,StageCompleted,true);
            }
            return true;
        }

        void StageCompleted(string kind)
        {
            if(!visible||running==null||running.kind!=kind)return;
            var step=running;running=null;
            Dispatch(PuzzleSceneSignal.Puzzle(step.id,step.completedSignal));
        }

        void FlightResult(Step step,KiteFlightResult outcome)
        {
            running=null;
            if(windUi)windUi.SetActive(false);
            if(!visible)return;
            if(outcome.Outcome==KiteFlightOutcome.Completed)
            {
                flight.ClearFlight();ReleaseAnchor();
                Dispatch(PuzzleSceneSignal.Puzzle(step.id,step.completedSignal));
            }
            else if(outcome.Outcome==KiteFlightOutcome.Failed&&!string.IsNullOrEmpty(step.failedSignal))
            {
                flight.ClearFlight();ReleaseAnchor();
                Dispatch(PuzzleSceneSignal.Puzzle(step.id,step.failedSignal));
            }
            else {flight.ClearFlight();ReleaseAnchor();}
        }

        void Dispatch(PuzzleSceneSignal signal)
        {
            if(!scope.Dispatch(signal,out _))
                throw new InvalidDataException("No wire from "+EpisodeState+" for mechanics signal.");
            Enter();
        }
        void Enter()
        {
            foreach(var e in plan.propEffects.Where(e=>e.stateId==EpisodeState))
                host.PropState(e.placementId,e.propState);
            if(EpisodeState==plan.done)
            {
                if(craft.IsOpen)craft.Close();
                completed=ready=true;
                return;
            }
            if(dialogue.TryGetValue(EpisodeState,out speech))
            {
                if(craft.IsOpen)craft.SetPresentationVisible(false);
                lineCursor=0;
                StartLine();
            }
            else if(craft.WaitingForStage&&steps.TryGetValue(EpisodeState,out var next))
            {
                if(!craft.ContinueStage(next.kind))
                    throw new InvalidDataException("Invalid craft continuation: "+next.id);
                craft.SetPresentationVisible(true);
                running=next;
            }
        }
        void StartLine()
        {
            lineSerial++;
            reveal.Begin(Line.text,Time.unscaledTimeAsDouble);
        }
        void Update()
        {
            if(!visible||host.InputAllowed?.Invoke()!=true)return;
            if(speech!=null)
            {
                reveal.Tick(Time.unscaledTimeAsDouble);
                if(!DialogueAdvanceInput.Pressed(!speech.IsBillboard,Input.GetKeyDown))return;
                if(!reveal.Complete){reveal.Finish();return;}
                var group=dialogueBook.GroupFor(speech.dialogueId,speech.groupId);
                if(++lineCursor<group.lineIds.Length){StartLine();return;}
                speech=null;
                Dispatch(PuzzleSceneSignal.DialogueComplete);
                return;
            }
            if(!flight.IsFlying)return;
            if(Input.GetKeyDown(KeyCode.Escape)){flight.Abort();return;}
            static float Axis(KeyCode a,KeyCode b,KeyCode c,KeyCode d)=>
                (Input.GetKey(a)||Input.GetKey(b)?1f:0f)-(Input.GetKey(c)||Input.GetKey(d)?1f:0f);
            flight.StepFlight(Time.unscaledDeltaTime,Axis(KeyCode.RightArrow,KeyCode.D,KeyCode.LeftArrow,KeyCode.A),
                Axis(KeyCode.UpArrow,KeyCode.W,KeyCode.DownArrow,KeyCode.S));
            if(flight.IsFlying)
            {
                var direction=flight.LocalWind.x;
                float strength=flight.WindStrengthFraction;bar.fillAmount=strength;
                bar.color=flight.WindSupportsPayout?new Color(.49f,.82f,.66f):new Color(.62f,.71f,.82f);
                windText.text=$"바람 {Mathf.RoundToInt(strength*100)}%  ·  {(direction > .04f ? "오른쪽 →" : direction < -.04f ? "← 왼쪽" : "정면")}";
                helpText.text="← → 방향  ·  ↑ 감기  ·  ↓ 풀기  ·  Esc 내려놓기";
            }
        }
        void ShowWind()
        {
            if(windUi){windUi.SetActive(true);return;}
            windUi=new GameObject("Flight wind · HUD",typeof(Canvas),typeof(CanvasScaler));
            windUi.transform.SetParent(transform,false);
            var canvas=windUi.GetComponent<Canvas>();canvas.renderMode=RenderMode.ScreenSpaceOverlay;canvas.sortingOrder=110;
            var scaler=windUi.GetComponent<CanvasScaler>();scaler.uiScaleMode=CanvasScaler.ScaleMode.ScaleWithScreenSize;
            scaler.referenceResolution=new Vector2(1280,720);
            RectTransform Rect(string name,Transform parent,Vector2 anchor,Vector2 pos,Vector2 size,Type component)
            {
                var go=new GameObject(name,typeof(RectTransform),component);
                var r=(RectTransform)go.transform;r.SetParent(parent,false);r.anchorMin=r.anchorMax=anchor;
                r.anchoredPosition=pos;r.sizeDelta=size;return r;
            }
            var topRight=new Vector2(1,1);
            var panel=Rect("Wind panel",canvas.transform,topRight,new Vector2(-175,-72),new Vector2(278,95),typeof(Image));
            panel.GetComponent<Image>().color=new Color(.07f,.10f,.12f,.88f);
            var normal=host.Regular?host.Regular:Resources.GetBuiltinResource<Font>("LegacyRuntime.ttf");
            Text Label(string name,Vector2 pos,int size)
            {
                var t=Rect(name,panel,new Vector2(.5f,.5f),pos,new Vector2(250,23),typeof(Text)).GetComponent<Text>();
                t.font=normal;t.fontSize=size;t.alignment=TextAnchor.MiddleLeft;t.color=Color.white;t.raycastTarget=false;return t;
            }
            windText=Label("Wind strength and direction",new Vector2(0,26),17);
            helpText=Label("Flight controls",new Vector2(0,-27),12);
            var track=Rect("Background bar",panel,new Vector2(.5f,.5f),new Vector2(0,0),new Vector2(250,8),typeof(Image));
            track.GetComponent<Image>().color=new Color(.28f,.34f,.38f);
            bar=Rect("Strength fill",track,new Vector2(.5f,.5f),Vector2.zero,new Vector2(250,8),typeof(Image)).GetComponent<Image>();
            bar.sprite=SpriteForBar();bar.type=Image.Type.Filled;bar.fillMethod=Image.FillMethod.Horizontal;
        }
        Sprite white;
        Sprite SpriteForBar()=>white?white:(white=Sprite.Create(Texture2D.whiteTexture,new Rect(0,0,1,1),Vector2.one*.5f));
        void ReleaseAnchor(){if(flightAnchor)Destroy(flightAnchor.gameObject);flightAnchor=null;}
        public void SetHostedVisible(bool show)
        {
            visible=show;
            if(show)
            {
                gameObject.SetActive(true);scope=graph.Start();completed=ready=false;Enter();
            }
            else
            {
                craft.Close();flight.ClearFlight();ReleaseAnchor();
                if(windUi)windUi.SetActive(false);
                if(result)Destroy(result);result=null;
                speech=null;scope=null;running=null;
                gameObject.SetActive(false);
            }
        }
        public bool TryTakeCompletion(){if(!ready)return false;ready=false;return true;}
        public AdventurePlayHud.InspectionExtension SharedInspection(double now)=>default;
        void OnDestroy(){if(result)Destroy(result);if(white)Destroy(white);}
    }
}
