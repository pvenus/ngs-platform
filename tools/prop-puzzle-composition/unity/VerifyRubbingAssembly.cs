using System;
using System.Collections;
using System.IO;
using System.Linq;
using System.Linq.Expressions;
using System.Reflection;
using UnityEditor;
using UnityEditor.SceneManagement;
using UnityEngine;
using Vinus.Binari.Runtime;

// Test harness only: never package this file. Injects authored event dispatch,
// not keyboard input; ordinary action ticking and warp timing remain untouched.
[InitializeOnLoad]
public static class VerifyRubbingAssembly
{
    const string Active = "Vinus.Rubbing.Production.Active";
    const BindingFlags Members = BindingFlags.Instance|BindingFlags.NonPublic|BindingFlags.Public;
    static int step, dialogues, walked;
    static string firstMap, ritualState, readyState, lastAction;
    static object route, sourceScene;
    static Vector3 firstWalkAt;
    static double started, lastAdvance, jarConfirmAt;
    static object memory, marketFlow;
    static string jarId, warpState;
    static bool HasFinished(object target,string member)=>(bool)Get(target,member);
    static object PropOnMap(string id)=>Rows(route,"adventureProps").Single(p=>Str(Get(p,"prop"),"layerId")==id);
    static void AdvanceMarket(object flow)
    {
        for(int i=0;i<32&&HasFinished(flow,"InDialogue");i++)Call(flow,"AdvanceLine");
        Need(!HasFinished(flow,"InDialogue"),"Market dialogue did not finish.");
    }
    static VerifyRubbingAssembly()=>EditorApplication.update+=Tick;
    public static void Run()
    {
        try
        {
            if(!Application.isBatchMode)throw new Exception("Run from Unity batch.");
            EditorSceneManager.OpenScene("Assets/NGS/Production/BinariAssemblyProduction.unity");
            Application.runInBackground=true;
            SessionState.SetBool(Active,true);
            EditorApplication.isPlaying=true;
        }
        catch(Exception error){Finish(1,error.ToString());}
    }

    static object Get(object target,string key)
    {
        if(target==null)return null;
        var type=target.GetType();
        if(type.GetField(key,Members) is { } f)return f.GetValue(target);
        if(type.GetProperty(key,Members) is { } p)return p.GetValue(target);
        throw new MissingMemberException(type.FullName,key);
    }
    static object Call(object target,string key,params object[] args)
    {
        var method=target.GetType().GetMethods(Members).Single(m=>m.Name==key&&m.GetParameters().Length==args.Length&&m.GetParameters().Select((p,i)=>args[i]==null||p.ParameterType.IsInstanceOfType(args[i])||Nullable.GetUnderlyingType(p.ParameterType)?.IsInstanceOfType(args[i])==true).All(b=>b));
        return method.Invoke(target,args);
    }
    static string Str(object target,string key)=>Get(target,key) as string;
    static object[] Rows(object target,string key)=>(Get(target,key) as IEnumerable)?.Cast<object>().ToArray()??Array.Empty<object>();
    static object Scene(string map)=>(Get(route,"sceneMachines") as IDictionary)[map];
    static string State(string map)=>(string)Call(route,"GetSceneState",map);
    static Vector3 Feet()=>((Component)Get(route,"player")).transform.position;
    static void Need(bool condition,string message){if(!condition)throw new Exception(message);}
    static double Now=>Time.unscaledTimeAsDouble;

    static bool Dispatch(string member,string match)
    {
        var method=route.GetType().GetMethod("TryFormalTransition",Members);
        var func=method.GetParameters()[0].ParameterType;
        var edge=Expression.Parameter(func.GetGenericArguments()[0],"edge");
        var body=Expression.Equal(Expression.Field(edge,member),Expression.Constant(match,typeof(string)));
        var check=Expression.Lambda(func,body,edge).Compile();
        return (bool)method.Invoke(route,new object[]{check,"acceptance:"+member+"="+match,Now});
    }

    static void Tick()
    {
        if(!SessionState.GetBool(Active,false)||!EditorApplication.isPlaying)return;
        EditorApplication.QueuePlayerLoopUpdate();
        try
        {
            if(started==0)started=EditorApplication.timeSinceStartup;
            Need(EditorApplication.timeSinceStartup-started<155,$"Walkthrough timed out at step {step}; state {Str(route,"mapId")}");
            var player=UnityEngine.Object.FindAnyObjectByType<BinariAssemblyPlayer>();
            if(!player)return;
            Call(player,"PumpStartupForBatch");
            if(player.StartupError is { } error)throw new Exception(error);
            if(!player.Ready)return;
            route??=Get(player,"route");
            var map=player.CurrentMap;
            var action=Get(route,"formalAction");
            var type=Str(action,"type");
            if(step==0)
            {
                Need(player.MapCount==3,"r27 must preload exactly three maps");
                firstMap=map;sourceScene=Scene(map);
                Need(State(map)==Str(sourceScene,"initialState")&&type=="cinematic","Authored initial cinematic did not start");
                Need(Get(route,"activeSceneCinematic")!=null,"Initial cinematic not active");
                // Skip through the same fade path used by Esc, not a state write.
                Call(route,"RequestCinematicSkip",Now);
                step++;
            }
            else if(step==1&&action==null&&!(bool)Get(route,"sceneWarpPending"))
            {
                var edge=Rows(sourceScene,"transitions").Single(e=>Str(e,"from")==State(map)&&Str(e,"onSelfPortalUsed")!=null);
                var portalId=Str(edge,"onSelfPortalUsed");
                var portal=Call(Get(route,"adventure"),"FindSelfPortal",map,portalId);
                Need(portal!=null,"Scene-event point was not loaded from published data");
                // Exercise dispatch of the authored event; not a manual keyboard assertion.
                Need(Dispatch("onSelfPortalUsed",portalId),"Scene portal event was not accepted");
                ritualState=Str(edge,"to");
                Need(State(map)==ritualState&&Str(Get(route,"formalAction"),"type")=="align","Scene portal did not start alignment");
                var alignment=Get(route,"formalAction");
                var link=Call(Get(route,"snapshot"),"FindWarp",map,Str(alignment,"warpId"));
                Need(Str(link,"to")==map,"Alignment must be same map");
                step++;
            }
            else if(step==2)
            {
                Need(map==firstMap,"Opening alignment and walk must not change map");
                if(type=="walk")
                {
                    if(lastAction!=Str(action,"actionId"))
                    {
                        firstWalkAt=Feet();
                        walked++;
                        lastAction=Str(action,"actionId");
                    }
                }
                else if(type=="play-dialogue"&&Now-lastAdvance>=.05)
                {
                    Need(Get(route,"IntroDialogueLine")!=null,"Authored dialogue line missing");
                    if(lastAction!=Str(action,"actionId"))
                    {
                        if(walked>0)Need((Feet()-firstWalkAt).sqrMagnitude>.000025f,"Scripted walk did not move the Actor");
                        if(State(map)==ritualState)
                        {
                            var alignment=Rows(sourceScene,"actions").Single(b=>Str(b,"stateId")==ritualState);
                            var align=Rows(alignment,"onEnter").First(a=>Str(a,"type")=="align");
                            var target=Get(Call(Get(route,"snapshot"),"FindWarp",map,Str(align,"warpId")),"arrival");
                            var goal=(Vector2)Call(route,"ViewPixels",target);
                            var actual=(Vector2)Call(route,"ActorFootPixels");
                            Need((goal-actual).sqrMagnitude<48f*48f,"Same-map alignment did not reach the authored pin");
                        }
                        dialogues++;
                        lastAction=Str(action,"actionId");
                    }
                    lastAdvance=Now;
                    if((bool)Call(route,"FinishIntroBlock",Now,true))Call(route,"CompleteFormalAction",Now);
                }
                else if(action==null&&dialogues==3&&walked==2)
                {
                    readyState=State(map);
                    Need(readyState!=ritualState&&(bool)Get(route,"SceneMovementLocked"),"Expected locked ritual interaction state after dialogue");
                    var edge=Rows(sourceScene,"transitions").Single(e=>Str(e,"from")==readyState&&Rows(e,"whenAll").Length>0);
                    var when=Rows(edge,"whenAll").Single();
                    var propId=Str(when,"propId");
                    var prop=(Get(route,"machineProps") as IDictionary)[propId];
                    Need(prop!=null,"Ritual prop cannot resolve in formal runtime");
                    jarId=propId;warpState=Str(edge,"to");
                    Need((bool)Call(route,"InspectProp",PropOnMap(jarId)),"Could not open actual jar detail.");
                    Need((bool)Call(route,"PrepareRitual"),"Could not prepare the actual jar artwork.");
                    var rub=Get(route,"ritualRubbing");
                    Call(route,"TickRitualCharge",false,1440f,.1f);
                    var amount=rub.GetType().GetField("accumulated",Members);
                    var before=(double)amount.GetValue(rub);
                    Call(route,"TickRitualCharge",false,0f,.05f);
                    Need(before>0&&(double)amount.GetValue(rub)<before,"Free-pointer strokes did not advance and decay.");
                    for(int i=0;i<60&&Call(route,"ConfirmAction")==null;i++)
                        Call(route,"TickRitualCharge",false,1440f,.1f);
                    Need(Call(route,"ConfirmAction")!=null&&State(map)==readyState,"Full strokes incorrectly changed the scene or did not finish.");
                    jarConfirmAt=Now;
                    Need((bool)Call(route,"ConfirmRitualWarp",jarConfirmAt),"Confirmed strokes rejected the click.");
                    Need(State(map)==readyState&&Get(route,"pendingRitualProp")!=null,"Click changed the scene before fade completed.");
                    Debug.Log("RUBBING_JAR_STROKES_AND_CLICK_PASS");
                    step=3;
                }
            }
            else if(step==3)
            {
                if(map==firstMap)
                {
                    if(Now<jarConfirmAt+1.8)Need(State(map)==readyState,"Scene changed during ritual fade.");
                    return;
                }
                if(action!=null||HasFinished(route,"sceneWarpPending"))return;
                Need(Now-jarConfirmAt>=1.95,"Jar warped before its authored fade.");
                memory=Rows(Get(route,"assemblyIdentity"),"memoryEpisodes").Single(m=>Str(m,"id")=="oni-swaddle-market");
                Need((bool)Call(route,"InspectProp",PropOnMap(Str(memory,"triggerProp"))),"Backyard swaddle did not trigger memory.");
                Debug.Log("RUBBING_JAR_SCENE_SIGNAL_WARP_PASS");
                step=4;
            }
            else if(step==4&&Get(route,"activeMemory")!=null&&!HasFinished(route,"switching"))
            {
                var market=Get(route,"MemoryView");
                marketFlow=Get(market,"flow");
                AdvanceMarket(marketFlow);
                var props=Rows(Get(marketFlow,"Data"),"props");
                foreach(var prop in props.OrderBy(p=>Str(p,"material")=="soft"?1:0))
                {
                    Need((bool)Call(market,"OpenProp",Str(prop,"id")),"Could not open a market cloth.");
                    for(int i=0;i<70&&HasFinished(marketFlow,"CanRub");i++)
                        Need((bool)Call(marketFlow,"Rub",200f,.06d),"Cloth drag did not accumulate.");
                    Need(!HasFinished(marketFlow,"CanRub"),"A market cloth never reached full progress.");
                    AdvanceMarket(marketFlow);
                    if(Str(prop,"material")!="soft")
                    {
                        Need(!HasFinished(marketFlow,"CanBuy")&&HasFinished(marketFlow,"CanPutDown"),"Rough cloth controls after rubbing.");
                        Need((bool)Call(market,"PressPutDown"),"Rough cloth did not put down. hosted="+((Func<bool>)Get(market,"hostInputAllowed"))()+" detail="+string.Join(",",Rows(Get(market,"Inspection"),"detail")));
                    }
                }
                Need(HasFinished(marketFlow,"CanBuy")&&!HasFinished(marketFlow,"CanPutDown"),"All cloths did not unlock only the purchase control.");
                Need((bool)Call(market,"PressPurchase"),"The discount purchase did not start.");
                AdvanceMarket(marketFlow);
                step=5;
            }
            else if(step==5)
            {
                if(Get(route,"activeMemory")!=null)
                {
                    return;
                }
                if(HasFinished(route,"switching")||action!=null)return;
                const string rattle="prop-b47e90bf76af54d1ac90d82b95d4164d";
                Need((bool)Call(route,"InspectProp",PropOnMap(rattle)),"The next authored step is the rattle after return.");
                Call(route,"DismissPropPopup");
                const string talisman="prop-b5412b5e3ab956f49b3f23997c09db97";
                Need((bool)Call(route,"InspectProp",PropOnMap(talisman)),"Market completion did not return to the next backyard phase.");
                Call(route,"DismissPropPopup");
                Debug.Log("RUBBING_MARKET_PURCHASE_AND_RETURN_PASS");
                step=6;
            }
            else if(step==6&&action==null&&!HasFinished(route,"switching"))
            {
                const string pit="prop-8c315e31116153909a7eea869022665d";
                Need((bool)Call(route,"InspectProp",PropOnMap(pit)),"Could not inspect the published dig prop.");
                var dig=Get(route,"ActiveDig");
                Need(dig!=null&&!HasFinished(dig,"Revealed"),"Dig did not begin unexcavated.");
                double clock=Now;
                var intervals=(float)Get(dig,"ScoopSeconds");
                for(int i=0;i<360&&!HasFinished(dig,"Revealed");i++)
                {
                    var x=.35f+.055f*(i%6);
                    var y=.30f+.075f*((i/6)%6);
                    Call(dig,"Scoop",new Vector2(x,y),clock);
                    clock+=intervals+.01;
                    Call(dig,"Tick",clock);
                }
                Need(HasFinished(dig,"Revealed"),"Dig depth threshold was never achieved.");
                var original=State(map);
                Call(route,"TickDigPuzzles",clock+.1);
                Need(State(map)==original,"Dig notified the scene before its completion effect.");
                Call(route,"TickDigPuzzles",clock+.42);
                Need(State(map)!=original,"Dig completion did not notify the scene.");
                Debug.Log("RUBBING_DIG_DEPTH_AND_SCENE_SIGNAL_PASS");
                Finish(0,"Live published r29: jar free-pointer/fade warp, 3 cloths/purchase/return, and dig discovery. Callback-level input.");
            }
        }
        catch(Exception error){Finish(1,error.GetBaseException().ToString());}
    }

    static void Finish(int code,string message)
    {
        SessionState.EraseBool(Active);
        if(code==0)Debug.Log("RUBBING_LIVE_R29_PASS "+message);
        else Debug.LogError("RUBBING_LIVE_R29_FAILURE "+message);
        EditorApplication.Exit(code);
    }
}
