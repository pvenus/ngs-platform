using UnityEngine;

namespace Vinus.Binari.ViewerAsset.Placement
{
    // Evaluate before depth occlusion so it uses this frame's scaled sprite bounds.
    [DefaultExecutionOrder(-10)]
    [DisallowMultipleComponent]
    public sealed class BackgroundPropPerspective : MonoBehaviour
    {
        [SerializeField] Transform actorFoot;
        [SerializeField] float baselineTop, growthSpan;
        [SerializeField] Vector2 bottomPivot;
        [SerializeField] float[] scales;
        float appliedScale = 1f;

        internal void Configure(float top, Vector2 pivot, float span, float[] samples)
        {
            baselineTop = top;
            bottomPivot = pivot;
            growthSpan = span;
            scales = samples;
        }

        public void RegisterActor(Transform foot)
        {
            actorFoot = foot;
            UpdateScale();
        }

        void LateUpdate() => UpdateScale();
        void OnDisable() => Apply(1f);

        void UpdateScale()
        {
            if (!isActiveAndEnabled || actorFoot == null || transform.parent == null || scales == null || scales.Length < 2 || growthSpan <= 0f)
            {
                Apply(1f);
                return;
            }

            // Top and foot both live in the unscaled placement root coordinate system.
            var above = transform.parent.InverseTransformPoint(actorFoot.position).y - baselineTop;
            if (above <= 0f)
            {
                Apply(1f);
                return;
            }

            var sample = Mathf.Clamp01(above / growthSpan) * (scales.Length - 1);
            var lower = Mathf.Min(Mathf.FloorToInt(sample), scales.Length - 2);
            Apply(Mathf.LerpUnclamped(scales[lower], scales[lower + 1], sample - lower));
        }

        void Apply(float scale)
        {
            if (scale == appliedScale) return;
            appliedScale = scale;
            transform.localScale = new Vector3(scale, scale, 1f);
            // For all points p, pivot + scale * (p - pivot); pivot is invariant.
            transform.localPosition = (Vector3)(bottomPivot * (1f - scale));
        }
    }
}
