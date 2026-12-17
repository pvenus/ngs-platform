using System;

namespace Vinus.Binari.Runtime.Internal
{
    // A terminal puzzle step: arm on entry, wait for the owning puzzle's final
    // condition (e.g. fade ended), then emit exactly once. It never changes a
    // map, starts a dialogue or looks up a scene state.
    internal sealed class SceneSignalPuzzle
    {
        string pending;
        internal void Arm(string signal)
        {
            if(string.IsNullOrWhiteSpace(signal))throw new ArgumentException("Expected a named puzzle signal.");
            pending=signal;
        }
        internal bool TryTake(bool ready,out string signal)
        {
            signal=ready?pending:null;
            if(signal==null)return false;
            pending=null;
            return true;
        }
        internal void Cancel()=>pending=null;
    }
}
