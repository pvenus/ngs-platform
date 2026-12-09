using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Runtime.Serialization;
using System.Runtime.Serialization.Json;
using System.Security.Cryptography;
using System.Text.RegularExpressions;
using UnityEngine;

namespace Vinus.Binari.BackgroundPlacement
{
    [Serializable] public sealed class PlacementCanvas { public int width, height; }
    [Serializable] public sealed class PlacementClip
    {
        public float left, top, width, height, sourceX, sourceY, sourceWidth, sourceHeight;
    }
    [Serializable] public sealed class PlacementPixelRect { public int x, y, width, height; }
    [Serializable] public sealed class PlacementMapRegion
    {
        public int x, y, width, height;
        [OptionalField] public int angle;
    }
    [Serializable] public sealed class PlacementCollisionPolygon { public Vector2[] vertices; }
    [Serializable] public sealed class PlacementCollisionOverrides
    {
        public PlacementMapRegion[] clearances, extra;
    }
    [Serializable] public sealed class PlacementDepth
    {
        public float startY, endY;
        public int splitSourceY, endSourceY;
        [OptionalField] public PlacementClip back, front;
        [OptionalField] public PlacementPixelRect[] collisionRects, frontOpaqueRects;
        [OptionalField] public Vector2[] collisionPolygon;
    }
    [Serializable] public sealed class PlacementPerspective
    {
        public float top, pivotX, pivotY, span;
        public float[] scales;
    }
    [Serializable] public sealed class PlacementParallax
    {
        public float scale, pivotX, pivotY, referenceX, rate, maxShift;
    }
    [Serializable] public sealed class PlacementLayer
    {
        public string id, sha256, png;
        public int imageWidth, imageHeight, bytes, sortOrder;
        [OptionalField] public int textureScale;
        public int TextureDensity => textureScale == 0 ? 1 : textureScale;
        public bool visible;
        public float left, top, width, height;
        [OptionalField] public PlacementClip clip;
        [OptionalField] public PlacementDepth depth;
        [OptionalField] public PlacementPixelRect[] fullCollision;
        [OptionalField] public PlacementPerspective perspective;
        [OptionalField] public PlacementParallax parallax;
        public PlacementLayer Slice(string suffix, PlacementClip rectangle) => new PlacementLayer
        {
            id = id + suffix, sha256 = sha256, png = png, imageWidth = imageWidth, imageHeight = imageHeight,
            bytes = bytes, sortOrder = sortOrder, visible = visible, clip = rectangle, textureScale = textureScale
        };
    }
    [Serializable] public sealed class PlacementActorEndpoint { public int height, scale; }
    [Serializable] public sealed class PlacementActorPerspective
    {
        public PlacementActorEndpoint start, end;
    }
    [Serializable] public sealed class PlacementHillZones
    {
        public PlacementMapRegion[] left, right;
    }
    [Serializable] public sealed class PlacementPlan
    {
        public string schemaVersion, bundleId, officialRequestId;
        public long revision;
        public PlacementCanvas canvas;
        public PlacementLayer[] layers;
        [OptionalField] public PlacementCollisionOverrides collisionOverrides;
        [OptionalField] public PlacementActorPerspective actorPerspective;
        [OptionalField] public PlacementHillZones hillZones;
    }

    public static class BackgroundPlacement
    {
        public const string PlanFile = "placement-render-plan.json";
        public const float DefaultPixelsPerUnit = 160f; // QHD width is 16 Unity units.

        public static PlacementPlan ReadPlan(string directory)
        {
            var path = Path.Combine(directory, PlanFile);
            var length = new FileInfo(path).Length;
            if (length < 1 || length > 16 * 1024 * 1024) throw new InvalidDataException("Invalid NGS render plan length.");
            // JsonUtility may materialize omitted nested classes as zero-valued objects.
            // In the shared contract omission means no optional profile / slice, not an invalid profile.
            PlacementPlan plan;
            using (var input = File.OpenRead(path))
                plan = (PlacementPlan)new DataContractJsonSerializer(typeof(PlacementPlan),
                    new DataContractJsonSerializerSettings { MaxItemsInObjectGraph = 4 * 1024 * 1024 }).ReadObject(input);
            if (plan == null || plan.schemaVersion != "ngs.background-layer-render-plan.v1" ||
                !Regex.IsMatch(plan.bundleId ?? "", @"\Abackground[.]layers[.][0-9a-f]{64}\z", RegexOptions.CultureInvariant) ||
                !Regex.IsMatch(plan.officialRequestId ?? "", @"\Arequest[.]official[.][0-9a-f]{64}\z", RegexOptions.CultureInvariant) ||
                plan.revision < 2 || plan.canvas == null || plan.canvas.width < 1 || plan.canvas.width > 4096 ||
                plan.canvas.height < 1 || plan.canvas.height > 4096 || plan.layers == null || plan.layers.Length == 0 || plan.layers.Length > 64)
                throw new InvalidDataException("Invalid or missing common NGS render plan.");
            if (plan.actorPerspective != null && !ValidActorPerspective(plan))
                throw new InvalidDataException("Invalid NGS actor perspective profile.");
            if (plan.hillZones != null && (!ValidMapRegions(plan.hillZones.left, plan.canvas) || !ValidMapRegions(plan.hillZones.right, plan.canvas)))
                throw new InvalidDataException("Invalid NGS hill zones.");
            var overrides = plan.collisionOverrides;
            if (overrides != null && (!ValidMapRegions(overrides.clearances, plan.canvas) || !ValidMapRegions(overrides.extra, plan.canvas)))
                throw new InvalidDataException("Invalid map collision overrides.");
            var ids = new HashSet<string>();
            for (var i = 0; i < plan.layers.Length; i++)
            {
                var l = plan.layers[i];
                if (l == null || !Regex.IsMatch(l.id ?? "", @"\A[a-z0-9-]{1,64}\z", RegexOptions.CultureInvariant) ||
                    !Regex.IsMatch(l.sha256 ?? "", @"\A[0-9a-f]{64}\z", RegexOptions.CultureInvariant) ||
                    !ids.Add(l.id) || l.sortOrder != i || l.png != l.sha256 + ".png" ||
                    l.bytes < 57 || l.bytes > TextureByteLimit(l) ||
                    l.textureScale != 0 && (l.textureScale != 2 || !IsProp(l.id) || l.imageWidth > 2560 || l.imageHeight > 1440) ||
                    l.imageWidth < 1 || l.imageWidth > 4096 || l.imageHeight < 1 || l.imageHeight > 4096)
                    throw new InvalidDataException("Invalid NGS render layer.");
                if (!ValidParallax(l))
                    throw new InvalidDataException("Invalid NGS far-layer parallax profile.");
                if (!ValidPerspective(l.perspective))
                    throw new InvalidDataException("Invalid NGS prop perspective profile.");
                if (l.fullCollision != null && (!IsProp(l.id) || l.depth != null || l.perspective != null || l.parallax != null ||
                    !Finite(l.left) || !Finite(l.top) || !Finite(l.width) || !Finite(l.height) ||
                    !(l.width > 0f) || !(l.height > 0f) || !ValidRects(l.fullCollision, l.imageWidth, 0, l.imageHeight)))
                    throw new InvalidDataException("Invalid whole-prop collision geometry.");
                if (!ValidClip(l.clip, plan.canvas, l) ||
                    l.depth != null && (!Finite(l.depth.startY) || !Finite(l.depth.endY) || !(l.depth.endY < l.depth.startY) || l.depth.endSourceY < 0 ||
                      l.depth.endSourceY >= l.depth.splitSourceY || l.depth.splitSourceY > l.imageHeight ||
                      !ValidClip(l.depth.front, plan.canvas, l) || !ValidClip(l.depth.back, plan.canvas, l) ||
                      !Finite(l.left) || !Finite(l.top) || !Finite(l.width) || !Finite(l.height) ||
                      !(l.width > 0) || !(l.height > 0) ||
                      (l.visible && l.clip != null || l.depth.collisionRects != null) &&
                      !ValidRects(l.depth.collisionRects, l.imageWidth, l.depth.collisionPolygon == null ? l.depth.endSourceY : 0,
                          l.depth.collisionPolygon == null ? l.depth.splitSourceY : l.imageHeight) ||
                      !ValidPropCollisionPolygon(l.depth.collisionPolygon, l.imageWidth, l.imageHeight) ||
                      (l.visible && l.clip != null || l.depth.frontOpaqueRects != null) &&
                      !ValidRects(l.depth.frontOpaqueRects, l.imageWidth, 0, l.depth.splitSourceY)))
                    throw new InvalidDataException("NGS clip rectangle is outside the image or canvas.");

            }
            return plan;
        }
        static bool ValidPropCollisionPolygon(Vector2[] polygon, int width, int height)
        {
            if (polygon == null) return true;
            if (polygon.Length != 4) return false;
            var limit = width + height;
            for (var i = 0; i < polygon.Length; i++)
            {
                var a = polygon[i]; var b = polygon[(i + 1) % 4]; var c = polygon[(i + 2) % 4];
                if (!Finite(a.x) || !Finite(a.y) || a.x < -limit || a.x > width + limit ||
                    a.y < -limit || a.y > height + limit ||
                    !((b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x) > 0f)) return false;
            }
            return true;
        }
        static bool ValidActorEndpoint(PlacementActorEndpoint endpoint, int canvasHeight) =>
            endpoint != null && endpoint.height >= 0 && endpoint.height <= canvasHeight &&
            endpoint.scale >= 1 && endpoint.scale <= 400;

        static bool ValidActorPerspective(PlacementPlan plan)
        {
            var profile = plan?.actorPerspective;
            return plan?.canvas != null && profile != null &&
                ValidActorEndpoint(profile.start, plan.canvas.height) &&
                ValidActorEndpoint(profile.end, plan.canvas.height) && profile.start.height != profile.end.height;
        }

        // footY is measured downward in the same canvas pixels as the draw plan.
        public static float ActorScaleAtFootY(PlacementPlan plan, float footY)
        {
            if (!ValidActorPerspective(plan) || !Finite(footY)) return 1f;
            var profile = plan.actorPerspective;
            var height = plan.canvas.height - footY;
            var t = Mathf.Clamp01((height - profile.start.height) / (profile.end.height - profile.start.height));
            return Mathf.Lerp(profile.start.scale, profile.end.scale, t) / 100f;
        }

        public static string ApplyHillInput(PlacementPlan plan, Vector2 canvasFoot, ref Vector2 input)
        {
            var zones = plan?.hillZones;
            if (zones == null || input.sqrMagnitude == 0f) return null;
            if (Contains(zones.left)) return Decide(true, ref input);
            if (Contains(zones.right)) return Decide(false, ref input);
            return null;

            bool Contains(PlacementMapRegion[] rows)
            {
                if (rows == null) return false;
                foreach (var r in rows)
                {
                    if (r == null || r.width <= 0 || r.height <= 0) continue;
                    var x = canvasFoot.x - r.x - r.width * .5f;
                    var y = canvasFoot.y - r.y - r.height * .5f;
                    var angle = r.angle * Mathf.Deg2Rad;
                    var c = Mathf.Cos(angle);
                    var s = Mathf.Sin(angle);
                    if (Mathf.Abs(c*x+s*y) <= r.width * .5f && Mathf.Abs(-s*x+c*y) <= r.height * .5f) return true;
                }
                return false;
            }
            static string Decide(bool west, ref Vector2 movement)
            {
                if (movement.x * movement.y * (west ? 1 : -1) > 0f)
                {
                    movement = Vector2.zero;
                    return null;
                }
                var uphill = movement.y > 0f || (movement.y == 0f && (west ? movement.x < 0f : movement.x > 0f));
                return west ? (uphill ? "nw" : "se") : (uphill ? "ne" : "sw");
            }
        }

        static bool ValidMapRegions(PlacementMapRegion[] regions, PlacementCanvas c)
        {
            if (regions == null || regions.Length > 16) return false;
            foreach (var r in regions)
                if (r == null || r.x < 0 || r.y < 0 || r.width <= 0 || r.height <= 0 ||
                    r.x > c.width-r.width || r.y > c.height-r.height || r.angle < -180 || r.angle > 180) return false;
            return true;
        }
        static bool IsProp(string id) => id == "scene-props" || id == "left-foreground-props" || id == "right-foreground-props";
        static bool Finite(float n) => !float.IsInfinity(n) && !float.IsNaN(n);
        static bool ValidParallax(PlacementLayer layer)
        {
            var p = layer.parallax;
            return p == null || ((layer.id == "sky" || layer.id == "distant-scenery") &&
                layer.depth == null && layer.perspective == null &&
                Finite(layer.left) && Finite(layer.top) && Finite(layer.width) && Finite(layer.height) &&
                layer.width > 0f && layer.height > 0f &&
                Finite(p.scale) && p.scale >= 1f && p.scale <= 2f &&
                Finite(p.pivotX) && Finite(p.pivotY) && Finite(p.referenceX) &&
                Finite(p.rate) && p.rate >= 0f && p.rate <= 1f &&
                Finite(p.maxShift) && p.maxShift >= 0f);
        }

        static bool ValidPerspective(PlacementPerspective p)
        {
            if (p == null) return true;
            if (!Finite(p.top) || !Finite(p.pivotX) || !Finite(p.pivotY) || !Finite(p.span) || !(p.span > 0) ||
                p.pivotY <= p.top || p.scales == null || p.scales.Length != 17 ||
                p.scales[0] != 1f) return false;
            for (var i = 1; i < p.scales.Length; i++)
                if (!Finite(p.scales[i]) || p.scales[i] < p.scales[i - 1] || p.scales[i] > 1.12f) return false;
            return true;
        }

        static bool ValidRects(PlacementPixelRect[] rects, int width, int top, int bottom)
        {
            if (rects == null || rects.Length > Math.Min(24000, (long)width * (bottom - top))) return false;
            foreach (var r in rects)
                if (r == null || r.x < 0 || r.y < top || r.width <= 0 || r.height <= 0 ||
                    r.x > width - r.width || r.y > bottom - r.height) return false;
            return true;
        }

        static bool ValidClip(PlacementClip c, PlacementCanvas canvas, PlacementLayer layer) =>
            c == null || Bounds(c.left, c.width, canvas.width) && Bounds(c.top, c.height, canvas.height) &&
            Bounds(c.sourceX, c.sourceWidth, layer.imageWidth) && Bounds(c.sourceY, c.sourceHeight, layer.imageHeight);
        static bool Bounds(float x, float width, int limit) =>
            x >= 0 && width > 0 && x + width <= limit + .005f;

        static int TextureByteLimit(PlacementLayer layer) => (layer.TextureDensity == 2 ? 64 : 16) * 1024 * 1024;

        public static byte[] ReadPng(string directory, PlacementLayer layer)
        {
            // ReadPlan restricts this file name to the verified, published SHA.
            if (layer == null || !Regex.IsMatch(layer.sha256 ?? "", @"\A[0-9a-f]{64}\z", RegexOptions.CultureInvariant) ||
                layer.png != layer.sha256 + ".png" || layer.bytes < 57 || layer.bytes > TextureByteLimit(layer) || layer.TextureDensity != 1 && layer.TextureDensity != 2)
                throw new InvalidDataException("Invalid NGS asset locator.");
            var path = Path.Combine(directory, layer.png);
            if (new FileInfo(path).Length != layer.bytes) throw new InvalidDataException("Invalid NGS asset length: " + layer.id);
            var data = File.ReadAllBytes(path);
            if (data.Length != layer.bytes) throw new InvalidDataException("NGS asset changed: " + layer.id);
            using var sha = SHA256.Create();
            var hash = BitConverter.ToString(sha.ComputeHash(data)).Replace("-", "").ToLowerInvariant();
            if (hash != layer.sha256) throw new InvalidDataException("Invalid NGS asset SHA: " + layer.id);
            return data;
        }

        public static Sprite CreateSprite(Texture2D texture, PlacementLayer layer, float pixelsPerUnit)
        {
            var density = layer.TextureDensity;
            if (texture == null || texture.width != layer.imageWidth * density || texture.height != layer.imageHeight * density)
                throw new InvalidDataException("Imported PNG size changed: " + layer.id);
            var c = layer.clip;
            // The plan stays in logical pixels. Scale the texture rectangle and pixels-per-unit
            // together so a high-density prop occupies exactly the same world rectangle.
            var rect = new Rect(c.sourceX * density, Mathf.Max(0, texture.height - (c.sourceY + c.sourceHeight) * density),
                c.sourceWidth * density, c.sourceHeight * density);
            var sprite = Sprite.Create(texture, rect, new Vector2(0, 1), pixelsPerUnit * density, 0, SpriteMeshType.FullRect);
            sprite.name = layer.id;
            return sprite;
        }

        /// <summary>Wire an actor to opted-in props under this specific instantiated placement.</summary>
        public static void RegisterActor(GameObject placementRoot, Transform foot, Collider2D body)
        {
            if (placementRoot == null) throw new ArgumentNullException(nameof(placementRoot));
            if ((foot == null) != (body == null))
                throw new ArgumentException("Supply both actor foot and body, or clear both.");
            foreach (var prop in placementRoot.GetComponentsInChildren<BackgroundPropDepth>(true))
                prop.RegisterActor(foot, body);
            foreach (var prop in placementRoot.GetComponentsInChildren<BackgroundPropPerspective>(true))
                prop.RegisterActor(foot);
            foreach (var layer in placementRoot.GetComponentsInChildren<BackgroundFarParallax>(true))
                layer.RegisterActor(foot);
        }

        public static GameObject Build(PlacementPlan plan, Func<PlacementLayer, Sprite> spriteFor, Transform parent = null,
            float pixelsPerUnit = DefaultPixelsPerUnit, int baseSortOrder = -100, int sortingLayerId = 0, int frontSortOrder = 100)
        {
            if (plan == null || spriteFor == null || float.IsInfinity(pixelsPerUnit) || !(pixelsPerUnit > 0) ||
                baseSortOrder < short.MinValue || baseSortOrder > short.MaxValue - plan.layers.Length ||
                frontSortOrder <= baseSortOrder + plan.layers.Length || frontSortOrder > short.MaxValue - plan.layers.Length)
                throw new ArgumentException("Invalid Unity placement options.");
            var root = new GameObject("NGS Background r" + plan.revision.ToString(CultureInfo.InvariantCulture));
            try
            {
                root.transform.SetParent(parent, false);
                var overrides = plan.collisionOverrides;
                var clearances = MapPolygons(plan.canvas, overrides?.clearances, pixelsPerUnit);
                InstallMapExtras(root.transform, plan, pixelsPerUnit);
                foreach (var l in plan.layers)
                {
                    if (!l.visible) continue;
                    if (l.parallax != null)
                    {
                        var p = l.parallax;
                        var far = new GameObject(l.id + "-parallax");
                        far.transform.SetParent(root.transform, false);
                        // A moving far layer must retain the off-camera part of its source.
                        var full = l.Slice("", new PlacementClip
                        {
                            left = l.left, top = l.top, width = l.width, height = l.height,
                            sourceWidth = l.imageWidth, sourceHeight = l.imageHeight
                        });
                        Make(full, far.transform, baseSortOrder);
                        far.AddComponent<BackgroundFarParallax>().Configure(p.scale,
                            new Vector2((p.pivotX - plan.canvas.width * .5f) / pixelsPerUnit,
                                (plan.canvas.height * .5f - p.pivotY) / pixelsPerUnit),
                            (p.referenceX - plan.canvas.width * .5f) / pixelsPerUnit, p.rate, p.maxShift / pixelsPerUnit);
                        continue;
                    }
                    if (l.clip == null) continue;
                    if (l.depth == null)
                    {
                        Make(l, root.transform, baseSortOrder);
                        if (l.fullCollision != null) InstallFullCollision(root.transform, plan.canvas, l, pixelsPerUnit, clearances);
                        continue;
                    }
                    var prop = new GameObject(l.id);
                    prop.transform.SetParent(root.transform, false);
                    if (l.perspective != null)
                    {
                        var p = l.perspective;
                        prop.AddComponent<BackgroundPropPerspective>().Configure(
                            (plan.canvas.height * .5f - l.depth.startY) / pixelsPerUnit,
                            new Vector2((p.pivotX - plan.canvas.width * .5f) / pixelsPerUnit,
                                (plan.canvas.height * .5f - p.pivotY) / pixelsPerUnit),
                            p.span / pixelsPerUnit, p.scales);
                    }
                    if (l.depth.back != null) Make(l.Slice("-back", l.depth.back), prop.transform, baseSortOrder);
                    SpriteRenderer front = null;
                    if (l.depth.front != null) front = Make(l.Slice("-front", l.depth.front), prop.transform, frontSortOrder);
                    var depth = prop.AddComponent<BackgroundPropDepth>();
                    depth.Configure(front, (plan.canvas.height * .5f - l.depth.startY) / pixelsPerUnit,
                        (plan.canvas.height * .5f - l.depth.endY) / pixelsPerUnit,
                        LocalRects(plan.canvas, l, l.depth.collisionRects, pixelsPerUnit), LocalRects(plan.canvas, l, l.depth.frontOpaqueRects, pixelsPerUnit),
                        clearances, propBand: LocalPropBand(plan.canvas, l, pixelsPerUnit));

                }
                return root;
            }
            catch
            {
                if (Application.isPlaying) UnityEngine.Object.Destroy(root);
                else UnityEngine.Object.DestroyImmediate(root);
                throw;
            }
            SpriteRenderer Make(PlacementLayer layer, Transform owner, int sortBase)
            {
                var sprite = spriteFor(layer);
                if (sprite == null) throw new InvalidDataException("Missing Sprite: " + layer.id);
                var c = layer.clip;
                var obj = new GameObject(layer.id);
                obj.transform.SetParent(owner, false);
                obj.transform.localPosition = new Vector3((c.left - plan.canvas.width * .5f) / pixelsPerUnit,
                    (plan.canvas.height * .5f - c.top) / pixelsPerUnit, 0);
                obj.transform.localScale = new Vector3(c.width / c.sourceWidth, c.height / c.sourceHeight, 1);
                var renderer = obj.AddComponent<SpriteRenderer>();
                renderer.sprite = sprite;
                renderer.sortingLayerID = sortingLayerId;
                renderer.sortingOrder = sortBase + layer.sortOrder;
                return renderer;
            }

        }
        /// <summary>Install the data-authored extra areas, respecting the map's clearances.</summary>
        public static GameObject InstallMapExtras(Transform root, PlacementPlan plan, float pixelsPerUnit = DefaultPixelsPerUnit)
        {
            if (root == null || plan?.canvas == null || !Finite(pixelsPerUnit) || pixelsPerUnit <= 0f)
                throw new ArgumentException("Invalid extra collision placement.");
            var overrides = plan.collisionOverrides;
            var extras = MapPolygons(plan.canvas, overrides?.extra, pixelsPerUnit);
            if (extras.Length == 0) return null;
            var clearances = MapPolygons(plan.canvas, overrides?.clearances, pixelsPerUnit);
            var extra = new GameObject("Map Collision Extra");
            extra.transform.SetParent(root, false);
            extra.AddComponent<BackgroundPropDepth>().Configure(null, 0f, 0f, Array.Empty<Rect>(), Array.Empty<Rect>(), clearances, extras);
            return extra;
        }

        /// <summary>Install a collision-only silhouette in placement-root coordinates, without affecting its renderer.</summary>
        public static BackgroundPropDepth InstallFullCollision(Transform root, PlacementCanvas canvas, PlacementLayer layer,
            float pixelsPerUnit = DefaultPixelsPerUnit, PlacementCollisionPolygon[] mapClearances = null)
        {
            if (root == null || canvas == null || layer == null || !IsProp(layer.id) || layer.clip == null ||
                !ValidRects(layer.fullCollision, layer.imageWidth, 0, layer.imageHeight) || !(pixelsPerUnit > 0f))
                throw new ArgumentException("Invalid whole-prop collision layer.");
            var obj = new GameObject(layer.id + "-collision");
            obj.transform.SetParent(root, false);
            var component = obj.AddComponent<BackgroundPropDepth>();
            component.Configure(null, 0f, 0f, LocalRects(canvas, layer, layer.fullCollision, pixelsPerUnit), Array.Empty<Rect>(), mapClearances);
            return component;
        }

        static PlacementCollisionPolygon[] MapPolygons(PlacementCanvas canvas, PlacementMapRegion[] source, float pixelsPerUnit)
        {
            if (source == null || source.Length == 0) return Array.Empty<PlacementCollisionPolygon>();
            var result = new PlacementCollisionPolygon[source.Length];
            for (var i = 0; i < source.Length; i++)
            {
                var r = source[i];
                float a=-r.angle*Mathf.Deg2Rad,c=Mathf.Cos(a),s=Mathf.Sin(a),w=r.width/(2*pixelsPerUnit),h=r.height/(2*pixelsPerUnit);
                var center=new Vector2((r.x+r.width*.5f-canvas.width*.5f)/pixelsPerUnit,
                    (canvas.height*.5f-r.y-r.height*.5f)/pixelsPerUnit);
                Vector2 Rotate(float x,float y) => center+new Vector2(c*x-s*y,s*x+c*y);
                result[i]=new PlacementCollisionPolygon { vertices=new[]{Rotate(-w,-h),Rotate(w,-h),Rotate(w,h),Rotate(-w,h)} };
            }
            return result;
        }

        static Vector2[] LocalPropBand(PlacementCanvas canvas, PlacementLayer layer, float pixelsPerUnit)
        {
            var source = layer.depth.collisionPolygon;
            if (source == null) return null;
            var result = new Vector2[4];
            var sx = layer.width / layer.imageWidth;
            var sy = layer.height / layer.imageHeight;
            for (var i = 0; i < result.Length; i++)
            {
                var p = source[3 - i]; // Inverting canvas Y also reverses the winding.
                result[i] = new Vector2((layer.left + p.x * sx - canvas.width * .5f) / pixelsPerUnit,
                    (canvas.height * .5f - layer.top - p.y * sy) / pixelsPerUnit);
            }
            return result;
        }

        static Rect[] LocalRects(PlacementCanvas canvas, PlacementLayer layer, PlacementPixelRect[] source, float pixelsPerUnit)
        {
            var result = new List<Rect>(source.Length);
            var scaleX = layer.width / layer.imageWidth;
            var scaleY = layer.height / layer.imageHeight;
            foreach (var r in source)
            {
                var left = Mathf.Max(layer.clip.left, layer.left + r.x * scaleX);
                var right = Mathf.Min(layer.clip.left + layer.clip.width, layer.left + (r.x + r.width) * scaleX);
                var top = Mathf.Max(layer.clip.top, layer.top + r.y * scaleY);
                var bottom = Mathf.Min(layer.clip.top + layer.clip.height, layer.top + (r.y + r.height) * scaleY);
                if (right <= left || bottom <= top) continue;
                result.Add(Rect.MinMaxRect((left - canvas.width * .5f) / pixelsPerUnit,
                    (canvas.height * .5f - bottom) / pixelsPerUnit,
                    (right - canvas.width * .5f) / pixelsPerUnit,
                    (canvas.height * .5f - top) / pixelsPerUnit));
            }
            return result.ToArray();
        }

    }
}
