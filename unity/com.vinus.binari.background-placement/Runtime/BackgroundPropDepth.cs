using System;
using System.Collections.Generic;
using UnityEngine;

namespace Vinus.Binari.BackgroundPlacement
{
    [DisallowMultipleComponent]
    [RequireComponent(typeof(CustomCollider2D))]
    public sealed class BackgroundPropDepth : MonoBehaviour
    {
        [SerializeField] SpriteRenderer front;
        [SerializeField] float startHeight, endHeight, frontOpacity = 1f;
        [SerializeField] Rect[] collisionRects, frontRects;
        [SerializeField] Transform actorFoot;
        [SerializeField] Collider2D actorBody;
        [SerializeField] Rect[] mapClearances;
        Vector3 clearancePosition, clearanceScale;
        CircleCollider2D actorFeet;
        SpriteRenderer actorSprite;
        SpriteRenderer back;
        int frontOrder, frontLayer;
        bool faded, sortCaptured;
        public event Action<Collision2D> ActorCollisionEntered;
        public CustomCollider2D CollisionShape => GetComponent<CustomCollider2D>();
        public float StartHeight => startHeight;
        public float EndHeight => endHeight;

        internal void Configure(SpriteRenderer upper, float start, float end, Rect[] collision, Rect[] upperRects, Rect[] clearances = null)
        {
            front = upper;
            frontOpacity = upper == null ? 1f : upper.color.a;
            startHeight = start;
            endHeight = end;
            collisionRects = collision;
            frontRects = upperRects;
            mapClearances = clearances;
            ApplyCollider();
        }

        void Awake()
        {
            CaptureSort();
            ApplyCollider();
        }

        void CaptureSort()
        {
            if (front == null || sortCaptured) return;
            frontOrder = front.sortingOrder;
            frontLayer = front.sortingLayerID;
            foreach (var renderer in GetComponentsInChildren<SpriteRenderer>(true))
                if (renderer != front && renderer.gameObject.name.EndsWith("-back", StringComparison.Ordinal))
                {
                    back = renderer;
                    break;
                }
            sortCaptured = true;
        }

        void UpdateSort(bool actorInFront)
        {
            if (front == null || !sortCaptured) return;
            if (actorInFront && actorSprite != null)
            {
                front.sortingLayerID = actorSprite.sortingLayerID;
                var beforeActor = Mathf.Max(short.MinValue, actorSprite.sortingOrder - 1);
                front.sortingOrder = back != null && back.sortingLayerID == actorSprite.sortingLayerID
                    ? Mathf.Min(back.sortingOrder, beforeActor) : beforeActor;
                return;
            }
            front.sortingLayerID = frontLayer;
            front.sortingOrder = frontOrder;
        }

        void ApplyCollider()
        {
            var collider = CollisionShape;
            if (collisionRects == null || collisionRects.Length == 0)
            {
                collider.ClearCustomShapes();
                collider.enabled = false;
                return;
            }

            clearancePosition = transform.localPosition;
            clearanceScale = transform.localScale;
            var rects = new List<Rect>(collisionRects);
            if (mapClearances != null && transform.parent != null)
                foreach (var fixedArea in mapClearances)
                {
                    var a = transform.InverseTransformPoint(transform.parent.TransformPoint(fixedArea.min));
                    var b = transform.InverseTransformPoint(transform.parent.TransformPoint(fixedArea.max));
                    rects = Subtract(rects, Rect.MinMaxRect(Mathf.Min(a.x,b.x), Mathf.Min(a.y,b.y), Mathf.Max(a.x,b.x), Mathf.Max(a.y,b.y)));
                    if (rects.Count == 0) break;
                }
            if (rects.Count == 0)
            {
                collider.ClearCustomShapes();
                collider.enabled = false;
                return;
            }
            var shapes = new PhysicsShapeGroup2D(rects.Count, rects.Count * 4);
            foreach (var rect in rects) shapes.AddBox(rect.center, rect.size);
            collider.SetCustomShapes(shapes);
            collider.enabled = true;
        }

        static List<Rect> Subtract(List<Rect> source, Rect cut)
        {
            var result = new List<Rect>();
            foreach (var r in source)
            {
                float xMin = Mathf.Max(r.xMin, cut.xMin), xMax = Mathf.Min(r.xMax, cut.xMax);
                float yMin = Mathf.Max(r.yMin, cut.yMin), yMax = Mathf.Min(r.yMax, cut.yMax);
                if (xMin >= xMax || yMin >= yMax) { result.Add(r); continue; }
                if (r.yMin < yMin) result.Add(Rect.MinMaxRect(r.xMin, r.yMin, r.xMax, yMin));
                if (yMax < r.yMax) result.Add(Rect.MinMaxRect(r.xMin, yMax, r.xMax, r.yMax));
                if (r.xMin < xMin) result.Add(Rect.MinMaxRect(r.xMin, yMin, xMin, yMax));
                if (xMax < r.xMax) result.Add(Rect.MinMaxRect(xMax, yMin, r.xMax, yMax));
            }
            return result;
        }

        /// <summary>Use the actor's foot pivot and its circle for occlusion; keep the body only for actor identification.</summary>
        public void RegisterActor(Transform foot, Collider2D body)
        {
            if ((foot == null) != (body == null))
                throw new ArgumentException("Supply both actor foot and body, or clear both.");
            actorFoot = foot;
            actorBody = body;
            actorFeet = foot != null ? foot.GetComponent<CircleCollider2D>() : null;
            actorSprite = body != null ? body.GetComponent<SpriteRenderer>() : null;
            if (actorSprite == null && foot != null) actorSprite = foot.GetComponentInChildren<SpriteRenderer>();
            CaptureSort();
            UpdateSort(foot != null && transform.InverseTransformPoint(foot.position).y <= startHeight);
            SetFaded(false);
        }

        void OnCollisionEnter2D(Collision2D contact)
        {
            if (!isActiveAndEnabled || actorBody == null) return;
            if (contact.collider == actorBody ||
                actorBody.attachedRigidbody != null && contact.rigidbody == actorBody.attachedRigidbody)
                ActorCollisionEntered?.Invoke(contact);
        }

        void OnDisable()
        {
            UpdateSort(false);
            SetFaded(false);
        }

        void LateUpdate()
        {
            if (mapClearances != null && mapClearances.Length != 0 &&
                (transform.localPosition != clearancePosition || transform.localScale != clearanceScale))
                ApplyCollider();
            var tracked = actorFoot != null && actorBody != null && actorBody.isActiveAndEnabled;
            var footHeight = tracked ? transform.InverseTransformPoint(actorFoot.position).y : float.NegativeInfinity;
            UpdateSort(tracked && footHeight <= startHeight);
            if (front == null || frontRects == null || !tracked || actorFeet == null || !actorFeet.isActiveAndEnabled || footHeight <= endHeight)
            {
                SetFaded(false);
                return;
            }

            // Fade tests use the same foot circle as movement, not the body bounds.
            // The front rectangles already exclude low-alpha source pixels.
            var center = transform.InverseTransformPoint(actorFeet.transform.TransformPoint(actorFeet.offset));
            var worldRadius = actorFeet.radius * Mathf.Max(Mathf.Abs(actorFeet.transform.lossyScale.x), Mathf.Abs(actorFeet.transform.lossyScale.y));
            var rx = transform.InverseTransformVector(Vector3.right * worldRadius).magnitude;
            var ry = transform.InverseTransformVector(Vector3.up * worldRadius).magnitude;
            if (!(rx > 0f && ry > 0f))
            {
                SetFaded(false);
                return;
            }
            foreach (var rect in frontRects)
            {
                var dx = (center.x - Mathf.Clamp(center.x, rect.xMin, rect.xMax)) / rx;
                var dy = (center.y - Mathf.Clamp(center.y, rect.yMin, rect.yMax)) / ry;
                if (dx * dx + dy * dy >= 1f) continue;
                SetFaded(true);
                return;
            }
            SetFaded(false);
        }

        void SetFaded(bool value)
        {
            if (front == null || faded == value) return;
            faded = value;
            var tint = front.color;
            tint.a = value ? frontOpacity * .5f : frontOpacity;
            front.color = tint;
        }
    }
}
