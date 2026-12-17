using System;

namespace Vinus.Binari.Runtime.Internal
{
    internal enum RubInput { Pressed, FreePointer }
    internal enum RubProgressSource { Distance, WorkInterval, MotionRate }
    internal enum RubDisplay { CursorRing, DrawnStrokes }
    internal enum RubFinished { ReturnToDetail, ReportWork, WaitForConfirmation }

    // Settings are values, not references to props or scene names. Pointer
    // ownership, rendering, depth work and scene transitions belong to adapters.
    internal readonly struct RubbingSettings
    {
        internal readonly RubInput Input;
        internal readonly RubProgressSource Source;
        internal readonly RubDisplay Display;
        internal readonly RubFinished Finished;
        internal readonly double Target, MinimumSeconds, SampleLimit, Threshold, Cap, Decay;

        RubbingSettings(RubInput input,RubProgressSource source,RubDisplay display,RubFinished finished,
            double target,double minSeconds,double sampleLimit,double threshold=0,double cap=0,double decay=0)
        {
            Input=input;Source=source;Display=display;Finished=finished;Target=target;MinimumSeconds=minSeconds;
            SampleLimit=sampleLimit;Threshold=threshold;Cap=cap;Decay=decay;
        }

        internal static RubbingSettings Distance(double distance,double minSeconds,RubInput input=RubInput.Pressed)=>
            new(input,RubProgressSource.Distance,RubDisplay.CursorRing,RubFinished.ReturnToDetail,
                distance,minSeconds,.12);
        internal static RubbingSettings Work(double interval,double maxGap)=>
            new(RubInput.Pressed,RubProgressSource.WorkInterval,RubDisplay.CursorRing,RubFinished.ReportWork,
                interval,0,maxGap);
        internal static RubbingSettings Strokes(double seconds,double threshold,double cap,double decay,double maxFrame,
            RubInput input=RubInput.FreePointer)=>
            new(input,RubProgressSource.MotionRate,RubDisplay.DrawnStrokes,RubFinished.WaitForConfirmation,
                seconds,0,maxFrame,threshold,cap,decay);
    }

    internal sealed class RubbingPuzzle
    {
        double accumulated;
        float measured;
        internal RubDisplay Display { get; private set; }
        internal RubFinished Finished { get; private set; }
        internal void Reset(){accumulated=0;measured=0;}
        internal void ResetInput()=>accumulated=0;
        internal float Progress(RubbingSettings settings)=>settings.Source==RubProgressSource.WorkInterval?measured:
            Ratio(accumulated,settings.Target);
        internal void ReportWork(float fraction)=>measured=Ratio(fraction,1);
        internal static float Ratio(double amount,double target)=>target>0&&Finite(amount)?
            (float)Math.Max(0,Math.Min(1,amount/target)):0;
        static bool Finite(double value)=>!double.IsNaN(value)&&!double.IsInfinity(value);

        // True means the adapter may present a rub reaction, or apply one
        // unit of depth work. Reaching 100% does not notify the scene.
        internal bool Sample(RubbingSettings settings,bool pressed,bool inside,double amount,double seconds,
            bool workAvailable=true,bool alternateHold=false)
        {
            Display=settings.Display;Finished=settings.Finished;
            var accepts=(settings.Input==RubInput.FreePointer||pressed||alternateHold)&&inside;
            if(settings.Source==RubProgressSource.WorkInterval)
            {
                if(!accepts||seconds>settings.SampleLimit){ResetInput();return false;}
                if(!(seconds>0&&Finite(seconds)&&settings.Target>0))return false;
                accumulated+=seconds;
                if(accumulated>=settings.Target&&workAvailable){accumulated-=settings.Target;return true;}
                accumulated=Math.Min(accumulated,settings.Target);
                return false;
            }
            if(settings.Source==RubProgressSource.Distance)
            {
                if(!accepts||!(seconds>0&&seconds<=settings.SampleLimit&&amount>0&&Finite(amount)&&
                    settings.Target>0&&settings.MinimumSeconds>0))return false;
                accumulated+=Math.Min(amount,settings.Target*seconds/settings.MinimumSeconds);
                return true;
            }
            if(!(seconds>0&&Finite(seconds)&&settings.Target>0))return false;
            var speed=accepts&&Finite(amount)?Math.Max(0,amount):0;
            var input=alternateHold&&accepts?1:settings.Cap>settings.Threshold?
                Math.Sqrt(Ratio(speed-settings.Threshold,settings.Cap-settings.Threshold)):0;
            var rate=input>0?input:-settings.Decay*settings.Target;
            accumulated=Math.Min(settings.Target,Math.Max(0,accumulated+rate*Math.Min(seconds,settings.SampleLimit)));
            return input>0;
        }
    }
}
