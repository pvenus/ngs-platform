using System;
using System.Linq;
using System.Reflection;
using UnityEditor;
using UnityEngine;
using UnityEngine.UIElements;
using Vinus.Binari.Runtime;

public static class BinariInspectionShiftClickVerifier
{
    static bool Accepts(Clickable control,EventModifiers flags)
    {
        using var down=PointerDownEvent.GetPooled(new Event{
            type=EventType.MouseDown,button=0,clickCount=1,mousePosition=new Vector2(8,8),modifiers=flags
        });
        if(down.shiftKey!=flags.HasFlag(EventModifiers.Shift))throw new Exception("Event did not preserve Shift.");
        return control.activators.Any(x=>x.Matches(down));
    }
    public static void Run()
    {
        try
        {
            var defaultControl=new Button(()=>{}).clickable;
            if(!Accepts(defaultControl,EventModifiers.None)||Accepts(defaultControl,EventModifiers.Shift))
                throw new Exception("Expected Unity 6 default Button to reject Shift + click.");
            Debug.Log("SHIFT_CLICK_ENGINE_DEFAULT_REPRODUCED");
            var assembly=typeof(BinariAssemblyPlayer).Assembly;
            var policy=assembly.GetType("Vinus.Binari.Runtime.Internal.InspectionPointerInput");
            if(policy==null)throw new Exception("Missing inspection pointer policy.");
            var configure=policy.GetMethod("AllowSprintModifier",BindingFlags.Static|BindingFlags.NonPublic);
            configure.Invoke(null,new object[]{defaultControl});
            if(!Accepts(defaultControl,EventModifiers.None)||!Accepts(defaultControl,EventModifiers.Shift)||
               Accepts(defaultControl,EventModifiers.Control)||Accepts(defaultControl,EventModifiers.Alt)||
               Accepts(defaultControl,EventModifiers.Shift|EventModifiers.Control))
                throw new Exception("Inspection should accept only plain and sprint-modified left clicks.");
            Debug.Log("SHIFT_INSPECTION_FILTER_PASS");
            EditorApplication.Exit(0);
        }
        catch(Exception e){Debug.LogError("SHIFT_INSPECTION_FAILURE "+e);EditorApplication.Exit(1);}
    }
}
