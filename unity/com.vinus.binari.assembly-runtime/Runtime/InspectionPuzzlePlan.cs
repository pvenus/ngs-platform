using System;
using System.Collections.Generic;

namespace Vinus.Binari.Runtime.Internal
{
    internal enum InspectionPuzzleStage { Detail, Focused, AfterClose }

    [Serializable] public sealed class InspectionPuzzlePlan
    {
        public string schemaVersion;
        public string[] detail, focused, afterClose;
        internal bool IsExplicit=>schemaVersion=="ngs.inspection-puzzles.v1";
        internal IReadOnlyList<string> At(InspectionPuzzleStage stage)=>(stage switch
        {
            InspectionPuzzleStage.Detail=>detail,
            InspectionPuzzleStage.Focused=>focused,
            _=>afterClose
        })??Array.Empty<string>();

        internal bool Allows(InspectionPuzzleStage stage,string action)
        {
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
