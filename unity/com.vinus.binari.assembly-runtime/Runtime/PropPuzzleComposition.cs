using System;
using System.Collections.Generic;
using System.Linq;

namespace Vinus.Binari.Runtime.Internal
{
    // A definition contains configuration, not per-run state or a C# type name.
    [Serializable] internal sealed class CompositePropPuzzleDefinition
    {
        public string id;
        public PropPuzzleSlot[] children;
        public PropPuzzleRule[] rules;
    }

    [Serializable] internal sealed class PropPuzzleSlot
    {
        public string id, propId, type, initial;
        public string[] states;
    }

    [Serializable] internal sealed class PropPuzzleCondition
    {
        public string child, state;
    }

    [Serializable] internal sealed class PropPuzzleRule
    {
        public string id, triggerChild, from, to, output;
        public PropPuzzleCondition[] all, assign;
    }

    // Each instance has its own states. Children emit state changes; the parent
    // translates them into other child states or named outputs for the scene.
    internal sealed class CompositePropPuzzle
    {
        readonly Dictionary<string,PropPuzzleSlot> slots;
        readonly PropPuzzleRule[] rules;
        Dictionary<string,string> states;
        readonly HashSet<string> supportedOutputs;

        internal CompositePropPuzzle(CompositePropPuzzleDefinition definition, IEnumerable<string> supportedTypes, IEnumerable<string> outputs)
        {
            if(definition==null||string.IsNullOrWhiteSpace(definition.id)||definition.children==null||definition.children.Length==0)
                throw new ArgumentException("A composite puzzle needs an ID and children.");
            var types=new HashSet<string>(supportedTypes,StringComparer.Ordinal);
            supportedOutputs=new HashSet<string>(outputs,StringComparer.Ordinal);
            slots=new(StringComparer.Ordinal);
            states=new(StringComparer.Ordinal);
            foreach(var slot in definition.children)
            {
                if(slot==null||string.IsNullOrWhiteSpace(slot.id)||!types.Contains(slot.type)||
                   slot.states==null||slot.states.Any(string.IsNullOrWhiteSpace)||
                   slot.states.Distinct(StringComparer.Ordinal).Count()!=slot.states.Length||
                   !slot.states.Contains(slot.initial)||!slots.TryAdd(slot.id,slot))
                    throw new ArgumentException("Invalid puzzle child.");
                states.Add(slot.id,slot.initial);
            }
            rules=definition.rules??Array.Empty<PropPuzzleRule>();
            var ids=new HashSet<string>(StringComparer.Ordinal);
            foreach(var rule in rules)
            {
                if(rule==null||string.IsNullOrWhiteSpace(rule.id)||!ids.Add(rule.id)||
                   !Known(rule.triggerChild,rule.to)||(rule.from!=null&&!Known(rule.triggerChild,rule.from))||
                   (rule.output!=null&&!supportedOutputs.Contains(rule.output)))
                    throw new ArgumentException("Invalid puzzle rule.");
                foreach(var condition in (rule.all??Array.Empty<PropPuzzleCondition>()).Concat(rule.assign??Array.Empty<PropPuzzleCondition>()))
                    if(condition==null||!Known(condition.child,condition.state))throw new ArgumentException("Unknown puzzle state in rule: "+rule.id);
            }
        }

        bool Known(string child,string state)=>child!=null&&state!=null&&slots.TryGetValue(child,out var slot)&&slot.states.Contains(state);
        internal string State(string child)=>states[child];

        // No callback is invoked while the graph is changing. A rejected cycle
        // or conflicting write leaves the prior state intact.
        internal string[] Apply(string child,string state)
        {
            if(!Known(child,state))throw new ArgumentException("Unknown child puzzle state.");
            var next=new Dictionary<string,string>(states,StringComparer.Ordinal);
            var queue=new Queue<(string child,string from,string to)>();
            var output=new List<string>();
            var visited=new HashSet<(string child,string from,string to)>();
            void Set(string id,string value)
            {
                var old=next[id];
                if(old==value)return;
                if(!visited.Add((id,old,value)))throw new InvalidOperationException("A puzzle transition cycles.");
                next[id]=value;
                queue.Enqueue((id,old,value));
            }
            Set(child,state);
            while(queue.Count!=0)
            {
                var changed=queue.Dequeue();
                if(next[changed.child]!=changed.to)continue;
                var writes=new Dictionary<string,string>(StringComparer.Ordinal);
                foreach(var rule in rules)
                {
                    if(rule.triggerChild!=changed.child||rule.to!=changed.to||
                       (rule.from!=null&&rule.from!=changed.from)||
                       !(rule.all??Array.Empty<PropPuzzleCondition>()).All(x=>next[x.child]==x.state))continue;
                    foreach(var change in rule.assign??Array.Empty<PropPuzzleCondition>())
                    {
                        if(writes.TryGetValue(change.child,out var prior)&&prior!=change.state)
                            throw new InvalidOperationException("Puzzle rules disagree about "+change.child+".");
                        writes[change.child]=change.state;
                    }
                    if(rule.output!=null&&!output.Contains(rule.output))output.Add(rule.output);
                }
                foreach(var write in writes)Set(write.Key,write.Value);
            }
            states=next;
            return output.ToArray();
        }
    }

    internal static class PropPuzzleProgress
    {
        internal static float Fraction(float value,float target)=>target>0?Math.Min(1f,Math.Max(0f,value/target)):0f;

        internal static bool AddDistance(ref float distance,float amount,double seconds,float target,float minSeconds,double maxGap=.12)
        {
            if(!(amount>0&&amount<float.PositiveInfinity&&seconds>0&&seconds<=maxGap&&target>0&&minSeconds>0))return false;
            distance+=(float)Math.Min(amount,target*seconds/minSeconds);
            return true;
        }

        internal static bool StepWhileMoving(ref double work,double elapsed,bool inside,bool available,double interval,double maxGap)
        {
            if(!inside||elapsed>maxGap){work=0;return false;}
            if(!(elapsed>0&&interval>0))return false;
            work+=elapsed;
            if(work>=interval&&available){work-=interval;return true;}
            work=Math.Min(work,interval);
            return false;
        }
    }
}
