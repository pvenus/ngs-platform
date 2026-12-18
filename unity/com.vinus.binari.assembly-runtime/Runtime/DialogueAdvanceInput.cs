using System;
using UnityEngine;

namespace Vinus.Binari.Runtime.Internal
{
    internal static class DialogueAdvanceInput
    {
        // Read once per frame and dispatch only one advance, even if two keys
        // are pressed together. Non-portrait presentations keep their old keys.
        internal static bool Pressed(bool portrait,Func<KeyCode,bool> keyDown)=>
            keyDown(KeyCode.Space)||(portrait&&(keyDown(KeyCode.F)||keyDown(KeyCode.Escape)));
    }
}
