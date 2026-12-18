using System;
using System.IO;
using System.Linq;
using System.Reflection;
using UnityEngine;
using UnityEditor;
using Vinus.Binari.Runtime.Internal;

public static class BinariMarketSceneGraphVerifier {
 static void Need(bool yes,string error){if(!yes)throw new Exception(error);}
 static void VerifyIndependentPuzzleScope(){
  const string gate="archive-latch";
  var ring=PuzzleSceneSignal.Puzzle(gate,"tuned");
  var lever=PuzzleSceneSignal.Button("release-lever");
  var closed=PuzzleSceneSignal.PropState("archive-door","closed");
  var graph=new PuzzleSceneGraph(new[]{"waiting","seal-open","released"},"waiting",new[]{
    new PuzzleSceneEdge("waiting","seal-open",ring),
    new PuzzleSceneEdge("seal-open","released",lever),
    new PuzzleSceneEdge("seal-open","waiting",closed),
  });
  var first=graph.Start(); var second=graph.Start();
  Need(!first.Dispatch(lever,out _) && !first.Dispatch(PuzzleSceneSignal.Puzzle("other-latch","tuned"),out _),
       "Out-of-state or unrelated source signal should not match");
  Need(first.Dispatch(ring,out var opening) && opening.From=="waiting" && opening.To=="seal-open",
       "Non-market signal did not open independent graph scope");
  Need(second.ActiveStateId=="waiting" && !second.Accepts(lever) && first.Accepts(lever),
       "Same graph instances leaked execution state");
  Need(first.Dispatch(closed,out _) && first.ActiveStateId=="waiting" &&
       first.Dispatch(ring,out _) && first.Dispatch(lever,out _) && first.ActiveStateId=="released" &&
       !first.Dispatch(lever,out _), "Non-market graph did not support return and one-shot completion");
  bool rejected=false;
  try {
    new PuzzleSceneGraph(new[]{"same","target"},"same",new[]{
      new PuzzleSceneEdge("same","target",ring), new PuzzleSceneEdge("same","target",ring),
    });
  }catch(ArgumentException){rejected=true;}
  Need(rejected,"Ambiguous transition must fail validation");
  Debug.Log("INDEPENDENT_NON_MARKET_PUZZLE_SCOPE_PASS");
 }
 public static void Run(){
  try {
   VerifyIndependentPuzzleScope();
   const BindingFlags flags=BindingFlags.NonPublic|BindingFlags.Instance;
   var args=Environment.GetCommandLineArgs();
   int input=Array.IndexOf(args,"-ngsMarketRecipe");
   Need(input>=0&&input+1<args.Length,"Pass -ngsMarketRecipe /path/to/compiled/Memory/oni-swaddle-market.json");
   string recipePath=args[input+1];
   string dialoguePath=Path.Combine(Path.GetDirectoryName(recipePath),Path.GetFileNameWithoutExtension(recipePath)+"-dialogue.json");
   var data=JsonUtility.FromJson<ClothMarketData>(File.ReadAllText(recipePath));
   var t=typeof(SwaddleMarketFlow);
   var ctor=t.GetConstructors(flags).Single();
   var bookType=ctor.GetParameters()[1].ParameterType;
   var book=JsonUtility.FromJson(File.ReadAllText(dialoguePath),bookType);
   bookType.GetMethod("Index",flags).Invoke(book,null);
   var buy=t.GetMethod("BuyAt",flags);
   data.inspection.afterClose=Array.Empty<string>();
   var flow=(SwaddleMarketFlow)ctor.Invoke(new object[]{data,book});
   bool Buy(int index)=>(bool)buy.Invoke(flow,new object[]{index});
   void Dialogue(){for(int i=0;i<50&&flow.InDialogue;i++)flow.AdvanceLine();Need(!flow.InDialogue,"cue loop stuck");}
   Dialogue();
   var purchase=data.stateBridge.unlock.nextStateId;
   var buyer=data.stateBridge.unlock.propId;
   foreach(var prop in data.props.OrderBy(p=>p.id==buyer?1:0)){
    Need(flow.Interact(prop.id),"open prop");
    var role=data.stateBridge.previewRoles.Single(x=>x.propId==prop.id);
    Need(!Buy(2)&&Buy(1),"bound preview button not enabled");
    var previewEdge=data.graphTransitions.Single(e=>e.trigger.type=="prop-button"&&e.trigger.slotId==role.reactionId);
    Need(flow.Scene.id==previewEdge.to&&flow.SceneStateId==previewEdge.to&&flow.InDialogue&&flow.Popup&&flow.Coins==data.coins,
      "preview did not actually enter graph state, changed coins or lost detail");
    Dialogue();
    Need(flow.Scene.id==data.entry&&flow.Prop==prop&&flow.CanRub,"resume loop reset detail/rub or replayed entry");
    for(int i=0;i<70&&flow.CanRub;i++)flow.Rub(200f,.06d);
    var check=data.graphTransitions.First(x=>x.trigger.type=="prop-state"&&x.trigger.propId==prop.id);
    Need(flow.Scene.id==check.to&&flow.InDialogue,"prop state did not enter correct graph response");
    Dialogue();
    Need(flow.HasReachedPropState(prop.id,"lining-checked"),"checking lost on return");
    if(prop.id!=buyer)Need(flow.Scene.id==data.entry&&!Buy(1)&&flow.PutDown(),"rough cloth cannot be put down or stayed previewable");
   }
   Need(flow.Scene.id==purchase&&flow.Popup&&!flow.CanPutDown&&Buy(1),"final preview return did not emit gate");
   Need(flow.InDialogue&&flow.Scene.reaction&&flow.Coins==data.coins,"purchase intent should enter dialogue before charging");
   Dialogue();
   Need(flow.Notice!=null&&flow.Scene.reaction&&flow.Popup&&flow.Coins==data.coins-data.stateBridge.transaction.price&&!Buy(1),
    "purchase dialogue must transition to notice and charge exactly once");
   flow.FinishNotice();
   var complete=(bool)t.GetProperty("EpisodeComplete",flags).GetValue(flow);
   Need((bool)t.GetProperty("EpisodeCompletionSignalEnabled",flags).GetValue(flow),
       "Graph completion still depended on hidden inspection after-close action.");
   Need(complete&&flow.Scene.id==data.graphCompletionStateId&&!flow.Popup&&data.props.All(p=>flow.IsPropDisabled(p.id)),"purchase graph did not complete");
   var preview=data.stateBridge.previewRoles[0].reactionId;
   // Use the edge's actual target: role IDs are reusable binding IDs, not runtime routes.
   var response=data.graphTransitions.Single(e=>e.trigger.type=="prop-button"&&e.trigger.slotId==preview).to;
   data.graphTransitions=data.graphTransitions.Where(e=>e.from!=response||e.trigger.type!="dialogue-complete").ToArray();
   bool failed=false;
   try{ctor.Invoke(new object[]{data,book});}
   catch(TargetInvocationException ex) when(ex.InnerException?.Message.StartsWith("Dialogue reaction missing completion edge:")==true)
   {failed=true;}
   Need(failed,"A disconnected return should reject graph startup");
   Debug.Log("MARKET_CANONICAL_GRAPH_SUBSTATE_AND_PURCHASE_PASS");EditorApplication.Exit(0);
  }catch(Exception e){Debug.LogException(e);EditorApplication.Exit(1);}
 }
}
