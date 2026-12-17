using System;
using System.IO;
using System.Linq;
using System.Text.Json;
using Vinus.Binari.Runtime.Internal;

var root=JsonDocument.Parse(File.ReadAllText(args.Single())).RootElement;
var types=new[]{"composite","drag-distance","drag-interval","purchase","detail-button","prop-visibility"};
var outputs=new[]{"market-completed","buried-jar-uncovered"};
var json=new JsonSerializerOptions{IncludeFields=true};
CompositePropPuzzleDefinition Definition(string name)=>root.GetProperty(name).Deserialize<CompositePropPuzzleDefinition>(json);
CompositePropPuzzle Make(string name)=>new(Definition(name),types,outputs);
void Check(bool value,string assertion){if(!value)throw new Exception(assertion);}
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
float distance=0;
for(int i=0;i<32;i++)PropPuzzleProgress.AddDistance(ref distance,200,.1,650,3.25f);
Check(PropPuzzleProgress.Fraction(distance,650)<1,"Rubbing finished too quickly.");
PropPuzzleProgress.AddDistance(ref distance,200,.1,650,3.25f);
Check(PropPuzzleProgress.Fraction(distance,650)==1,"Rubbing did not finish.");
double work=0;
Check(!PropPuzzleProgress.StepWhileMoving(ref work,.11,true,true,.2,.13)&&
    PropPuzzleProgress.StepWhileMoving(ref work,.1,true,true,.2,.13),"Hold cadence failed.");
Check(!PropPuzzleProgress.StepWhileMoving(ref work,.3,true,true,.2,.13)&&work==0,"Stationary time counted.");
var cyclic=Definition("dig");
cyclic.rules=new[]{
    new PropPuzzleRule{id="one",triggerChild="dig",to="digging",assign=new[]{new PropPuzzleCondition{child="dig",state="ready"}}},
    new PropPuzzleRule{id="two",triggerChild="dig",to="ready",assign=new[]{new PropPuzzleCondition{child="dig",state="digging"}}}};
var bad=new CompositePropPuzzle(cyclic,types,outputs);
try { bad.Apply("dig","digging"); throw new Exception("Cycle accepted."); }
catch(InvalidOperationException){Check(bad.State("dig")=="ready","Failed graph partially mutated.");}
Console.WriteLine("PASS: published props, alternate cloth orders, independent state, dig reward, shared progress and cycle rollback.");
