using UnityEngine;
using UnityEngine.UIElements;

namespace Vinus.Binari.Runtime.Internal
{
    internal static class PropPuzzleProgressRing
    {
        internal static void Draw(Painter2D painter,Vector2 center,float radius,float progress,
            float trackWidth,Color track,float outlineWidth,Color outline,float fillWidth,Color fill)
        {
            void Stroke(float start,float end,float width,Color color)
            {
                painter.lineWidth=width;painter.strokeColor=color;
                painter.BeginPath();painter.Arc(center,radius,start,end);painter.Stroke();
            }
            Stroke(0,360,trackWidth,track);
            if(outlineWidth>0)Stroke(0,360,outlineWidth,outline);
            if(progress<=0)return;
            painter.lineCap=LineCap.Round;
            Stroke(-90,-90+360*PropPuzzleProgress.Fraction(progress,1),fillWidth,fill);
        }
    }
}
