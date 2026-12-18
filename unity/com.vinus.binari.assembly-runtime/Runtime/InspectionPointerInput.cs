using UnityEngine;
using UnityEngine.UIElements;

namespace Vinus.Binari.Runtime.Internal
{
    internal static class InspectionPointerInput
    {
        // Shift can stay held after F opens a prop from sprint. Keep normal
        // UI Toolkit capture/cancellation and accept just that modifier too.
        internal static void AllowSprintModifier(Clickable click)
        {
            click.activators.Add(new ManipulatorActivationFilter {
                button=MouseButton.LeftMouse,modifiers=EventModifiers.Shift
            });
        }
    }
}
