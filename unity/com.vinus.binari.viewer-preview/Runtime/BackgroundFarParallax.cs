using UnityEngine;

namespace Vinus.Binari.ViewerAsset.Placement
{
    [DisallowMultipleComponent]
    public sealed class BackgroundFarParallax : MonoBehaviour
    {
        [SerializeField] Transform actorFoot;
        [SerializeField] Vector2 pivot;
        [SerializeField] float baseScale = 1f, referenceX, rate, maxShift;

        internal void Configure(float scale, Vector2 center, float reference, float shiftRate, float shiftLimit)
        {
            baseScale = scale;
            pivot = center;
            referenceX = reference;
            rate = shiftRate;
            maxShift = shiftLimit;
            Apply(0f);
        }

        public void RegisterActor(Transform foot)
        {
            actorFoot = foot;
            UpdateShift();
        }

        void Awake() => UpdateShift();
        void LateUpdate() => UpdateShift();
        void OnDisable() => Apply(0f);

        void UpdateShift()
        {
            var shift = isActiveAndEnabled && actorFoot != null && transform.parent != null
                ? Mathf.Clamp((referenceX - transform.parent.InverseTransformPoint(actorFoot.position).x) * rate,
                    -maxShift, maxShift)
                : 0f;
            Apply(shift);
        }

        void Apply(float shift)
        {
            var scale = new Vector3(baseScale, baseScale, 1f);
            var position = new Vector3(pivot.x * (1f - baseScale) + shift, pivot.y * (1f - baseScale), 0f);
            if (transform.localScale != scale) transform.localScale = scale;
            if (transform.localPosition != position) transform.localPosition = position;
        }
    }
}
