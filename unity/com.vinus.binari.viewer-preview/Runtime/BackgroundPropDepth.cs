using System;
using System.Collections.Generic;
using UnityEngine;

namespace Vinus.Binari.ViewerAsset.Placement
{
    [DisallowMultipleComponent]
    [RequireComponent(typeof(CustomCollider2D))]
    public sealed class BackgroundPropDepth : MonoBehaviour
    {
        [SerializeField] SpriteRenderer front;
        [SerializeField] float startHeight, endHeight, frontOpacity = 1f;
        [SerializeField] Rect[] collisionRects, frontRects;
        [SerializeField] Vector2[] collisionBand;
        [SerializeField] Transform actorFoot;
        [SerializeField] Collider2D actorBody;
        [SerializeField] PlacementCollisionPolygon[] mapClearances, mapExtra;
        Vector3 clearancePosition, clearanceScale;
        CircleCollider2D actorFeet;
        SpriteRenderer actorSprite;
        SpriteRenderer back;
        int frontOrder, frontLayer;
        const float FadeOutSeconds = .18f, FadeInSeconds = .24f;
        float fadeFrom = 1f, fadeTo = 1f, fadeLevel = 1f, fadeElapsed;
        bool sortCaptured;
        public event Action<Collision2D> ActorCollisionEntered;
        public CustomCollider2D CollisionShape => GetComponent<CustomCollider2D>();
        public float StartHeight => startHeight;
        public float EndHeight => endHeight;

        internal void Configure(SpriteRenderer upper, float start, float end, Rect[] collision, Rect[] upperRects, PlacementCollisionPolygon[] clearances = null, PlacementCollisionPolygon[] extra = null, Vector2[] propBand = null)
        {
            front = upper;
            frontOpacity = upper == null ? 1f : upper.color.a;
            startHeight = start;
            endHeight = end;
            collisionRects = collision;
            frontRects = upperRects;
            mapClearances = clearances;
            mapExtra = extra;
            collisionBand = propBand;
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
            clearancePosition = transform.localPosition;
            clearanceScale = transform.localScale;
            var rects = collisionRects ?? Array.Empty<Rect>();
            var shapes = new PhysicsShapeGroup2D(1, 4);
            if (collisionBand == null && (mapClearances == null || mapClearances.Length == 0) && (mapExtra == null || mapExtra.Length == 0))
            {
                foreach (var r in rects) shapes.AddBox(r.center,r.size);
            }
            else
            {
                var pieces = new List<List<Vector2>>();
                foreach (var r in rects)
                {
                    var piece = new List<Vector2>{ r.min, new(r.xMax,r.yMin), r.max, new(r.xMin,r.yMax) };
                    if (collisionBand != null)
                        for (var i = 0; i < collisionBand.Length && piece.Count != 0; i++)
                            piece = Clip(piece, collisionBand[i], collisionBand[(i + 1) % collisionBand.Length], 1);
                    if (HasArea(piece)) pieces.Add(piece);
                }
                if (mapExtra != null)
                    foreach (var region in mapExtra) pieces.Add(ToLocal(region));
                if (mapClearances != null)
                    foreach (var region in mapClearances)
                    {
                        var hole = ToLocal(region); var next = new List<List<Vector2>>();
                        foreach (var piece in pieces)
                        {
                            var rest=piece;
                            for (int i=0; i<hole.Count && HasArea(rest); i++)
                            {
                                var a=hole[i];var b=hole[(i+1)%hole.Count];
                                var outside=Clip(rest,a,b,-1);
                                if(HasArea(outside)) next.Add(outside);
                                rest=Clip(rest,a,b,1);
                            }
                        }
                        pieces=next;
                    }
                foreach (var piece in pieces)
                    AddClippedPolygon(shapes, piece);
            }
            if(shapes.shapeCount==0) collider.ClearCustomShapes();
            else collider.SetCustomShapes(shapes);
            collider.enabled=shapes.shapeCount>0;
        }

        // Unity's PhysicsShapeGroup2D rejects nearly coincident polygon vertices.
        // A rotated clearance can cross directly beside a silhouette-band corner.
        const float MinPhysicsVertexDistanceSquared = 6.25e-6f;

        static void AddClippedPolygon(PhysicsShapeGroup2D shapes, List<Vector2> poly)
        {
            NormalizePhysicsPolygon(poly);
            if (!HasArea(poly)) return;
            if (poly.Count <= Physics2D.MaxPolygonShapeVertices)
            {
                shapes.AddPolygon(poly);
                return;
            }
            for (int i = 1; i < poly.Count - 1; i++)
            {
                var triangle = new List<Vector2> { poly[0], poly[i], poly[i + 1] };
                NormalizePhysicsPolygon(triangle);
                if (HasArea(triangle)) shapes.AddPolygon(triangle);
            }
        }

        static void NormalizePhysicsPolygon(List<Vector2> poly)
        {
            for (int i = poly.Count - 1; i >= 0; i--)
            {
                for (int j = 0; j < i; j++)
                {
                    if ((poly[i] - poly[j]).sqrMagnitude > MinPhysicsVertexDistanceSquared) continue;
                    poly.RemoveAt(i);
                    break;
                }
            }
            for (bool changed = true; changed && poly.Count >= 3;)
            {
                changed = false;
                for (int i = 0; i < poly.Count; i++)
                {
                    var a = poly[(i + poly.Count - 1) % poly.Count];
                    var b = poly[i];
                    var c = poly[(i + 1) % poly.Count];
                    var segment = c - a;
                    var projected = Vector2.Dot(b - a, segment);
                    if (projected < 0f || projected > segment.sqrMagnitude) continue;
                    var cross = Side(a, c, b);
                    if (cross * cross > MinPhysicsVertexDistanceSquared * segment.sqrMagnitude) continue;
                    poly.RemoveAt(i);
                    changed = true;
                    break;
                }
            }
        }

        List<Vector2> ToLocal(PlacementCollisionPolygon polygon)
        {
            var result=new List<Vector2>(polygon.vertices.Length);
            foreach(var v in polygon.vertices)
                result.Add(transform.parent==null? v:(Vector2)transform.InverseTransformPoint(transform.parent.TransformPoint(v)));
            return result;
        }
        static float Side(Vector2 a,Vector2 b,Vector2 p) => (b.x-a.x)*(p.y-a.y)-(b.y-a.y)*(p.x-a.x);
        static List<Vector2> Clip(List<Vector2> poly,Vector2 a,Vector2 b,int sign)
        {
            var result=new List<Vector2>();
            for(int i=0;i<poly.Count;i++)
            {
                var p=poly[i];var q=poly[(i+1)%poly.Count];
                var d=sign*Side(a,b,p);var e=sign*Side(a,b,q);
                if(d>=0) result.Add(p);
                if(d*e<0) result.Add(Vector2.LerpUnclamped(p,q,d/(d-e)));
            }
            return result;
        }
        static bool HasArea(List<Vector2> poly)
        {
            if(poly.Count<3)return false;
            float twice=0;for(int i=1;i<poly.Count-1;i++)twice+=Side(poly[0],poly[i],poly[i+1]);
            return Mathf.Abs(twice)>1e-9f;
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
            fadeFrom = fadeTo = fadeLevel = 1f;
            fadeElapsed = 0f;
            ApplyOpacity();
        }

        void LateUpdate()
        {
            if (mapClearances != null && mapClearances.Length != 0 &&
                (transform.localPosition != clearancePosition || transform.localScale != clearanceScale))
                ApplyCollider();
            var tracked = actorFoot != null && actorBody != null && actorBody.isActiveAndEnabled;
            var footHeight = tracked ? transform.InverseTransformPoint(actorFoot.position).y : float.NegativeInfinity;
            UpdateSort(tracked && footHeight <= startHeight);
            if (front == null || frontRects == null || !tracked || actorFeet == null || !actorFeet.isActiveAndEnabled)
            {
                SetFaded(false);
                return;
            }

            // Fade tests use the same foot circle as movement, not the body bounds.
            // The front rectangles already exclude low-alpha source pixels.
            var center = transform.InverseTransformPoint(actorFeet.transform.TransformPoint(actorFeet.offset));
            var worldRadius = actorFeet.radius * Mathf.Max(Mathf.Abs(actorFeet.transform.lossyScale.x), Mathf.Abs(actorFeet.transform.lossyScale.y));
            if (worldRadius <= 0f)
            {
                SetFaded(false);
                return;
            }
            // A body resting on the upper edge may be separated by the
            // contact offset. Count that contact without widening the collider.
            var contactPadding = Mathf.Min(worldRadius * .25f, Mathf.Max(.0001f, Physics2D.defaultContactOffset));
            var radiusWithContact = worldRadius + contactPadding;
            var rx = transform.InverseTransformVector(Vector3.right * radiusWithContact).magnitude;
            var ry = transform.InverseTransformVector(Vector3.up * radiusWithContact).magnitude;
            var localPaddingY = transform.InverseTransformVector(Vector3.up * contactPadding).magnitude;
            var footSole = center.y - (ry - localPaddingY);
            if (!(rx > 0f && ry > 0f) || Mathf.Max(footHeight, footSole) < endHeight - localPaddingY)
            {
                SetFaded(false);
                return;
            }
            foreach (var rect in frontRects)
            {
                var dx = (center.x - Mathf.Clamp(center.x, rect.xMin, rect.xMax)) / rx;
                var dy = (center.y - Mathf.Clamp(center.y, rect.yMin, rect.yMax)) / ry;
                if (dx * dx + dy * dy > 1f) continue;
                SetFaded(true);
                return;
            }
            SetFaded(false);
        }

        void SetFaded(bool value)
        {
            if (front == null) return;
            var target = value ? .5f : 1f;
            if (target != fadeTo)
            {
                fadeFrom = fadeLevel;
                fadeTo = target;
                fadeElapsed = 0f;
            }
            if (fadeLevel == fadeTo) return;
            var duration = value ? FadeOutSeconds : FadeInSeconds;
            fadeElapsed = Mathf.Min(duration, fadeElapsed + Mathf.Min(.05f, Time.unscaledDeltaTime));
            var t = fadeElapsed / duration;
            fadeLevel = t >= 1f ? fadeTo : Mathf.Lerp(fadeFrom, fadeTo, t * t * (3f - 2f * t));
            ApplyOpacity();
        }

        void ApplyOpacity()
        {
            if (front == null) return;
            var tint = front.color;
            tint.a = frontOpacity * fadeLevel;
            front.color = tint;
        }
    }
}
