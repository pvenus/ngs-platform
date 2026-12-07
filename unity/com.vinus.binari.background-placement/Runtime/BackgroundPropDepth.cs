using UnityEngine;
namespace Vinus.Binari.BackgroundPlacement
{
    public sealed class BackgroundPropDepth : MonoBehaviour
    {
        [SerializeField] SpriteRenderer front;
        [SerializeField] float startHeight, endHeight;
        public float StartHeight => startHeight;
        public float EndHeight => endHeight;

        public void Configure(SpriteRenderer upper, float start, float end)
        {
            front = upper;
            startHeight = start;
            endHeight = end;
        }

        // Gameplay may supply its own pixel/shape intersection. An overlap
        // from the near side never fades, and the back renderer is untouched.
        public void SetActorOverlap(Vector3 actorFootWorldPosition, bool overlapsVisibleUpperSprite)
        {
            if (front == null) return;
            var foot = transform.InverseTransformPoint(actorFootWorldPosition);
            var tint = front.color;
            tint.a = overlapsVisibleUpperSprite && foot.y > endHeight ? .5f : 1f;
            front.color = tint;
        }
    }
}
