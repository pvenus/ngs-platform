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
        public string id,label;
        public bool escape;
        public InspectionButtonCondition visibleWhen,enabledWhen;
        public InspectionButtonAction action;
    }
    [Serializable] public sealed class InspectionRubbingEffect
    {
        public string type,preset;
    }

    [Serializable] public sealed class InspectionRubbingPlan
    {
        public string input,gauge;
        public float seconds;
        public InspectionRubbingEffect[] completion;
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
