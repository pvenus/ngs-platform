using System;
using System.IO;
using System.Linq;
using System.Text.Json;
using Vinus.Binari.Runtime.Internal;

if(args.SequenceEqual(new[]{"--authored-rub"})){VerifyAuthoredRub();Console.WriteLine("AUTHORED_RUB_OK");return;}

var root=JsonDocument.Parse(File.ReadAllText(args.Single())).RootElement;
var types=new[]{"composite","drag-distance","drag-interval","purchase","detail-button","prop-visibility"};
var outputs=new[]{"market-completed","buried-jar-uncovered"};
var json=new JsonSerializerOptions{IncludeFields=true};
CompositePropPuzzleDefinition Definition(string name)=>root.GetProperty(name).Deserialize<CompositePropPuzzleDefinition>(json);
CompositePropPuzzle Make(string name)=>new(Definition(name),types,outputs);
static void Check(bool value,string assertion){if(!value)throw new Exception(assertion);}
var ids=Definition("market").children.Where(c=>c.type=="drag-distance").Select(c=>c.id).ToArray();
var paid=Definition("market").rules.Single(r=>r.output=="market-completed").triggerChild;
var soft=paid.Substring(0,paid.LastIndexOf('/'));
var untouched=Make("market");
for(int i=0;i<ids.Length;i++)
{
    var market=Make("market");
    for(int j=0;j<ids.Length;j++)
    {
        var id=ids[(i+j)%ids.Length];
        Check(market.Apply(id,"complete").Length==0,"Rubbing ended the market.");
        Check(market.Apply(id,"complete").Length==0,"Duplicate event emitted completion.");
        Check(market.State("market")== (j==ids.Length-1?"offer":"examining"),"Wrong all-of threshold.");
        if(id!=soft+"/rub")
        {
            var other=id.Substring(0,id.LastIndexOf('/'));
            Check(market.State(other+"/buy")=="disabled"&&market.State(other+"/put")=="enabled","Rough cloth controls changed incorrectly.");
        }
    }
    Check(market.State(paid)=="offer"&&market.State(soft+"/put")=="disabled","Offer did not gate putting down.");
    Check(market.Apply(paid,"purchased").SequenceEqual(new[]{"market-completed"}),"Missing completion signal.");
    Check(market.State("market")=="complete"&&market.Apply(paid,"purchased").Length==0,"Purchase completion repeated.");
}
Check(untouched.State("market")=="examining","Instances shared state.");
var dig=Make("dig");
Check(dig.State("reward")=="hidden","Reward starts visible.");
Check(dig.Apply("dig","digging").Length==0,"Incomplete dig revealed the reward.");
Check(dig.Apply("dig","complete").SequenceEqual(new[]{"buried-jar-uncovered"})&&dig.State("reward")=="exposed","Dig reward missing.");
Check(dig.Apply("dig","complete").Length==0,"Dig completion repeated.");
var rub=new RubbingPuzzle();
var cloth=RubbingSettings.Distance(650,3.25);
Check(!rub.Sample(cloth,false,true,200,.1),"Cloth accepted unpressed drag.");
for(int i=0;i<32;i++)rub.Sample(cloth,true,true,200,.1);
Check(rub.Progress(cloth)<1&&rub.Display==RubDisplay.CursorRing,"Rubbing finished too quickly.");
rub.Sample(cloth,true,true,200,.1);
Check(rub.Progress(cloth)==1&&rub.Finished==RubFinished.ReturnToDetail,"Rubbing did not finish.");
var earth=new RubbingPuzzle();
var scoops=RubbingSettings.Work(.2,.13);
Check(!earth.Sample(scoops,false,true,0,.11)&&!earth.Sample(scoops,true,true,0,.1)&&
    earth.Sample(scoops,true,true,0,.11),"Hold cadence or click policy failed.");
Check(!earth.Sample(scoops,true,true,0,.3),"Stationary time counted.");
Check(earth.Progress(scoops)==0&&earth.Finished==RubFinished.ReportWork,"Scoop requested completion before actual work.");
earth.ReportWork(.58f);
Check(Math.Abs(earth.Progress(scoops)-.58)<.001,"Displayed work did not match material depth progress.");
var jar=new RubbingPuzzle();
var strokes=RubbingSettings.Strokes(3.2,85,1440,.42,.05);
jar.Sample(strokes,false,true,1440,.05);
var ink=jar.Progress(strokes);
Check(ink>0&&jar.Display==RubDisplay.DrawnStrokes,"Unpressed jar motion did not draw strokes.");
jar.Sample(strokes,false,true,0,.03);
Check(jar.Progress(strokes)<ink,"Stopping did not reverse jar progress.");
for(int i=0;i<70;i++)jar.Sample(strokes,false,true,9000,.05);
Check(jar.Progress(strokes)==1&&jar.Finished==RubFinished.WaitForConfirmation,"Jar finished without a confirmation stage.");
var notify=new SceneSignalPuzzle();
Check(!notify.TryTake(true,out _),"An unarmed puzzle emitted a signal.");
notify.Arm("complete");
Check(!notify.TryTake(false,out _),"Scene notified before fade.");
Check(notify.TryTake(true,out var eventId)&&eventId=="complete"&&!notify.TryTake(true,out _),"Scene signal failed or replayed.");
notify.Arm("cancelled");notify.Cancel();
Check(!notify.TryTake(true,out _),"Cancelled completion leaked.");
var inspection=new InspectionPuzzlePlan{
    detail=new[]{"buy","put-down"},focused=new[]{"rub"},afterClose=new[]{"market-completed"}};
Check(inspection.At(InspectionPuzzleStage.Detail).SequenceEqual(new[]{"buy","put-down"}),"Detail list order changed.");
Check(!inspection.Allows(InspectionPuzzleStage.Detail,"rub")&&inspection.Allows(InspectionPuzzleStage.Focused,"rub"),"Image-focused puzzle leaked into default detail.");
Check(!inspection.Allows(InspectionPuzzleStage.Focused,"market-completed")&&inspection.Allows(InspectionPuzzleStage.AfterClose,"market-completed"),"After-close signal leaked into active input.");
var cyclic=Definition("dig");
cyclic.rules=new[]{
    new PropPuzzleRule{id="one",triggerChild="dig",to="digging",assign=new[]{new PropPuzzleCondition{child="dig",state="ready"}}},
    new PropPuzzleRule{id="two",triggerChild="dig",to="ready",assign=new[]{new PropPuzzleCondition{child="dig",state="digging"}}}};
var bad=new CompositePropPuzzle(cyclic,types,outputs);
try { bad.Apply("dig","digging"); throw new Exception("Cycle accepted."); }
catch(InvalidOperationException){Check(bad.State("dig")=="ready","Failed graph partially mutated.");}
Console.WriteLine("PASS: published props, alternate cloth orders, independent state, dig reward, shared progress and cycle rollback.");

VerifyAuthoredRub();

static void VerifyAuthoredRub()
{
    var authoredRub=new InspectionPuzzlePlan {
        schemaVersion="ngs.inspection-puzzles.v1",focused=new[]{"rub"},
        rubbing=new InspectionRubbingPlan {input="free-pointer",gauge="hidden",seconds=4,
            completion=new[]{new InspectionRubbingEffect{type="particles",preset="soft"}}}
    };
    Check(authoredRub.HasRubbing&&authoredRub.Allows(InspectionPuzzleStage.Detail,"focus-image"),"Rub must derive detail focus.");
    Check(authoredRub.rubbing.FreePointer&&!authoredRub.rubbing.CursorRing,"Rubbing input or hidden gauge ignored.");
    var free=RubbingSettings.Distance(300,authoredRub.rubbing.Duration(3.25),RubInput.FreePointer);
    var focused=new RubbingPuzzle();
    Check(!focused.Sample(free,false,false,100,.1)&&focused.Progress(free)==0,"Motion outside the image advanced rubbing.");
    for(int i=0;i<39;i++)focused.Sample(free,false,true,100,.1);
    Check(focused.Progress(free)<1,"Authored rubbing fired completion early.");
    focused.Sample(free,false,true,100,.1);
    Check(focused.Progress(free)==1,"Unpressed input did not reach configured duration.");
}
