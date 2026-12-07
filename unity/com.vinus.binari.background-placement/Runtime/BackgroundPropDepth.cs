using System;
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
        SpriteRenderer actorSprite;
        SpriteRenderer back;
        int frontOrder, frontLayer;
        bool faded, sortCaptured;
        public event Action<Collision2D> ActorCollisionEntered;
        public CustomCollider2D CollisionShape => GetComponent<CustomCollider2D>();
        public float StartHeight => startHeight;
        public float EndHeight => endHeight;

        internal void Configure(SpriteRenderer upper, float start, float end, Rect[] collision, Rect[] upperRects)
        {
            front = upper;
            frontOpacity = upper == null ? 1f : upper.color.a;
            startHeight = start;
            endHeight = end;
            collisionRects = collision;
            frontRects = upperRects;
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

            var shapes = new PhysicsShapeGroup2D(collisionRects.Length, collisionRects.Length * 4);
            foreach (var rect in collisionRects)
                shapes.AddBox(rect.center, rect.size);
            collider.SetCustomShapes(shapes);
            collider.enabled = true;
        }

        /// <summary>Use the moving actor's foot pivot and the body collider used to measure occlusion.</summary>
        public void RegisterActor(Transform foot, Collider2D body)
        {
            if ((foot == null) != (body == null))
                throw new ArgumentException("Supply both actor foot and body, or clear both.");
            actorFoot = foot;
            actorBody = body;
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
            var tracked = actorFoot != null && actorBody != null && actorBody.isActiveAndEnabled;
            var footHeight = tracked ? transform.InverseTransformPoint(actorFoot.position).y : float.NegativeInfinity;
            UpdateSort(tracked && footHeight <= startHeight);
            if (front == null || frontRects == null || !tracked || footHeight <= endHeight)
            {
                SetFaded(false);
                return;
            }

            // Unity occlusion uses the registered body's screen-plane bounds, independently of
            // the actor's movement collider. Opaque rectangles exclude transparent holes.
            var body = actorBody.bounds;
            var sprite = front.bounds;
            if (body.min.x >= sprite.max.x || body.max.x <= sprite.min.x ||
                body.min.y >= sprite.max.y || body.max.y <= sprite.min.y)
            {
                SetFaded(false);
                return;
            }

            var origin = body.center;
            var a = transform.InverseTransformPoint(new Vector3(body.min.x, body.min.y, origin.z));
            var b = transform.InverseTransformPoint(new Vector3(body.max.x, body.min.y, origin.z));
            var c = transform.InverseTransformPoint(new Vector3(body.min.x, body.max.y, origin.z));
            var d = transform.InverseTransformPoint(new Vector3(body.max.x, body.max.y, origin.z));
            var probe = Rect.MinMaxRect(Mathf.Min(Mathf.Min(a.x, b.x), Mathf.Min(c.x, d.x)),
                Mathf.Min(Mathf.Min(a.y, b.y), Mathf.Min(c.y, d.y)),
                Mathf.Max(Mathf.Max(a.x, b.x), Mathf.Max(c.x, d.x)),
                Mathf.Max(Mathf.Max(a.y, b.y), Mathf.Max(c.y, d.y)));
            foreach (var rect in frontRects)
            {
                if (!rect.Overlaps(probe)) continue;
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
