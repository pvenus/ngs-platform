using System;
using System.Collections.Generic;

namespace Vinus.Binari.Runtime.Internal
{
    [Serializable] public sealed class InspectionButtonCondition
    {
        public string propId,propState,sceneState,puzzleType;
        internal bool Matches(string prop,string state,string scene,string puzzle)=>
            (propId==null||propId==prop)&&(propState==null||propState==state)&&
            (sceneState==null||sceneState==scene)&&(puzzleType==null||puzzleType==puzzle);
    }
    [Serializable] public sealed class InspectionButtonAction
    {
        public string type,stateId;
    }
    [Serializable] public sealed class InspectionDetailButton
    {
        public string id,label,initialState;
        public int index;
        public bool escape;
        public InspectionButtonCondition visibleWhen,enabledWhen;
        public InspectionButtonAction action;
        public InspectionDimEvent[] dimEvents;
    }
    [Serializable] public sealed class InspectionDimEvent
    {
        public string targetPropId;
        public int targetIndex;
        public InspectionDimTrigger when;
        public bool dimmed;
    }
    [Serializable] public sealed class InspectionDimTrigger
    {
        public string type,propId,stateId;
    }

    // One reusable button instance per placed prop and authored index.
    internal sealed class InspectionButtonStates
    {
        readonly Dictionary<(string prop,int index),string> states=new();
        internal string Get(string prop,InspectionDetailButton button)=>
            states.TryGetValue((prop,button.index),out var state)?state:button.initialState;
        internal bool CanSet(string prop,InspectionDetailButton button)=>
            !string.IsNullOrEmpty(prop)&&button.index>0&&!string.IsNullOrWhiteSpace(button.initialState)&&
            !string.IsNullOrWhiteSpace(button.action?.stateId)&&Get(prop,button)!=button.action.stateId;
        internal bool TrySet(string prop,InspectionDetailButton button,out string previous)
        {
            previous=Get(prop,button);
            if(!CanSet(prop,button))return false;
            states[(prop,button.index)]=button.action.stateId;
            return true;
        }
        internal void Restore(string prop,int index,string expected,string previous)
        {
            if(states.TryGetValue((prop,index),out var state)&&state==expected)
                states[(prop,index)]=previous;
        }
    }

    internal sealed class InspectionButtonDimming
    {
        readonly Dictionary<(string prop,int index,string legacyId),bool> overrides=new();
        static (string,int,string) Key(string prop,int index,string button)=>
            index>0?(prop,index,null):(prop,0,button);
        internal bool IsDimmed(string prop,int index,string button)=>overrides.TryGetValue(Key(prop,index,button),out var dimmed)&&dimmed;
        internal void Enter(IEnumerable<InspectionDetailButton> rows,string type,string prop,string state)
        {
            if(rows==null||string.IsNullOrEmpty(state))return;
            foreach(var row in rows)
                foreach(var evt in row.dimEvents??Array.Empty<InspectionDimEvent>())
                    if(evt.targetIndex==row.index&&evt.when?.type==type&&evt.when.stateId==state&&
                       (type!="prop-state-entered"||evt.when.propId==prop))
                        overrides[Key(evt.targetPropId,evt.targetIndex,row.id)]=evt.dimmed;
        }
    }
    [Serializable] public sealed class InspectionRubbingEffect
    {
        public string type,preset;
    }

    [Serializable] public sealed class InspectionRubbingProgress
    {
        public double target,risePerSecond,decayPerSecond;
        public bool autoDecay;
        internal bool IsConfigured=>target>0||risePerSecond>0||autoDecay||decayPerSecond>0;
        internal bool IsValid=>target>0&&risePerSecond>0&&!double.IsInfinity(target)&&!double.IsInfinity(risePerSecond)&&
            decayPerSecond>=0&&!double.IsInfinity(decayPerSecond)&&(!autoDecay||decayPerSecond>0);
    }

    [Serializable] public sealed class InspectionRubbingPlan
    {
        public string input,gauge;
        public float seconds;
        public InspectionRubbingEffect[] completion,effects;
        public InspectionRubbingProgress progress;
        internal bool FreePointer=>input=="free-pointer";
        internal bool CursorRing=>gauge=="cursor-ring";
        internal bool DrawnStrokes=>gauge=="drawn-strokes";
        internal double Duration(double fallback)=>seconds>0f&&!float.IsInfinity(seconds)?seconds:fallback;
    }

    internal enum InspectionPuzzleStage { Detail, Focused, AfterClose }

    [Serializable] public sealed class InspectionPuzzlePlan
    {
        public string schemaVersion;
        public string[] detail, focused, afterClose;
        public InspectionRubbingPlan rubbing;
        public InspectionDetailButton[] buttons;
        public bool autoConfirmRitual;
        public string rubAfterMode,rubWaitAction;
        internal bool RubAutoCloses=>rubAfterMode=="auto-close";
        internal bool RubWaitsForDismissal=>rubAfterMode=="wait"&&rubWaitAction=="none";
        internal double RubEffectSeconds=>Array.Exists(rubbing?.completion??Array.Empty<InspectionRubbingEffect>(),
            e=>e?.type=="particles")?.70:0;

        internal bool HasRubbing=>Allows(InspectionPuzzleStage.Focused,"rub");
        internal bool IsExplicit=>schemaVersion=="ngs.inspection-puzzles.v1";
        internal IReadOnlyList<string> At(InspectionPuzzleStage stage)=>(stage switch
        {
            InspectionPuzzleStage.Detail=>detail,
            InspectionPuzzleStage.Focused=>focused,
            _=>afterClose
        })??Array.Empty<string>();

        internal bool Allows(InspectionPuzzleStage stage,string action)
        {
            if(stage==InspectionPuzzleStage.Detail&&action=="focus-image"&&HasRubbing)return true;
            foreach(var item in At(stage))if(item==action)return true;
            return false;
        }

        // Adapters for published scenes that predate explicit inspection lists.
        internal static readonly InspectionPuzzlePlan World=new()
        {
            detail=new[]{"focus-image"},
            focused=new[]{"draw-strokes","excavate","erase-spirit","confirm-ritual"},
            afterClose=new[]{"inspection-closed","confirm"}
        };
        internal static readonly InspectionPuzzlePlan Market=new()
        {
            detail=new[]{"focus-image","buy","put-down"},
            focused=new[]{"rub"},
            afterClose=new[]{"memory-completed"}
        };
    }
}
