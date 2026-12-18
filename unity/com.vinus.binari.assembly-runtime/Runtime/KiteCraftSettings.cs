using System;
using System.Collections.Generic;
using System.Linq;
using UnityEngine;

namespace Vinus.Binari.Runtime
{
    /// <summary>Authored workbench coordinates are drawn in a 440 × 408 design space, origin bottom left.</summary>
    [Serializable]
    public sealed class KiteCraftSettings
    {
        public const string Cut = "cut", Paint = "paint", Assemble = "assemble", Connect = "connect";
        public const int BoardWidth = 440, BoardHeight = 408;

        public string[] stages;
        public KiteCraftSurfaceSettings surface;
        public KiteCraftCutSettings cut;
        public KiteCraftPaintSettings paint;
        public KiteCraftAssemblySettings assembly;
        public KiteCraftConnectionSettings connection;

        public void Validate()
        {
            Need(stages != null && stages.Length >= 1 && stages.Length <= 4, "stages must contain 1–4 activities");
            var sequence = new HashSet<string>(StringComparer.Ordinal);
            foreach (string stage in stages)
                Need((stage == Cut || stage == Paint || stage == Assemble || stage == Connect) && sequence.Add(stage), "unknown or repeated stage " + stage);
            Need(surface != null && surface.paper != null && surface.stock != null, "surface paper and stock are required");
            Need(ValidRect(surface.paper) && ValidRect(surface.stock) && Contains(surface.stock, surface.paper), "paper and stock rectangles must fit the board");
            Need(ValidPolygon(surface.outline) && surface.outline.All(p => Contains(surface.paper, p)), "outline must fit the paper rectangle");
            Need(surface.outputWidth >= 32 && surface.outputWidth <= 512 && surface.outputHeight >= 32 && surface.outputHeight <= 512, "output dimensions out of range");
            Need(TryColor(surface.paperColor, out _), "surface.paperColor must be #RRGGBB");
            foreach (var h in surface.holes ?? Array.Empty<KiteCraftHole>())
            {
                Need(h != null, "hole cannot be null");
                if (h.points != null && h.points.Length > 0)
                    Need(ValidPolygon(h.points) && h.points.All(p => Contains(surface.paper, p)), "hole outline must fit the paper rectangle");
                else
                    Need(InRange(h.radius, 2f, 120f) && Contains(surface.paper, h.center - Vector2.one * h.radius)
                        && Contains(surface.paper, h.center + Vector2.one * h.radius), "round hole must fit the paper rectangle");
            }
            Need((surface.holes?.Length ?? 0) <= 8, "too many holes");
            if (sequence.Contains(Cut))
                Need(cut != null && InRange(cut.assistRadius, 3f, 40f) && InRange(cut.finishDelaySeconds, 0f, 3f), "invalid cut tolerance or finish delay");
            if (sequence.Contains(Paint))
                Need(paint != null && paint.palette != null && paint.palette.Length >= 1 && paint.palette.Length <= 6
                    && paint.palette.All(x => TryColor(x, out _)) && InRange(paint.brushRadius, 1f, 48f), "invalid paint palette or brush");
            if (sequence.Contains(Assemble))
            {
                Need(assembly != null && assembly.pieces != null && assembly.slots != null &&
                    assembly.pieces.Length == assembly.slots.Length && assembly.pieces.Length >= 1 && assembly.pieces.Length <= 12, "assembly needs matching pieces and slots");
                Need(InRange(assembly.snapRadius, 2f, 65f) && InRange(assembly.rotationDegreesPerSecond, 1f, 2400f) &&
                    InRange(assembly.rackHitRadius, 3f, 30f) && InRange(assembly.restAngleDegrees, -180f, 180f), "invalid assembly snap or rotation");
                var pieceIds = new HashSet<string>(StringComparer.Ordinal);
                foreach (var piece in assembly.pieces)
                    Need(piece != null && ValidId(piece.id) && pieceIds.Add(piece.id) && ValidId(piece.group) &&
                        InBoard(piece.rack) && InRange(piece.length, 8f, 395f), "invalid assembly piece");
                foreach (var slot in assembly.slots)
                    Need(slot != null && ValidId(slot.group) && InBoard(slot.from) && InBoard(slot.to) &&
                        (slot.to - slot.from).sqrMagnitude >= 16f && InRange(slot.bend, -30f, 30f) &&
                        InRange(slot.width, 1f, 8f), "invalid assembly slot");
                Need(assembly.slots.All(s => assembly.pieces.Count(p => p.group == s.group)
                    == assembly.slots.Count(t => t.group == s.group)), "assembly piece groups do not fit slots");
                ValidateDependencies(assembly.slots, s => s.id, s => s.requires, "assembly");
            }
            if (sequence.Contains(Connect))
            {
                Need(connection != null && connection.edges != null && connection.edges.Length >= 1 && connection.edges.Length <= 16 &&
                    InRange(connection.finishDelaySeconds, 0f, 3f), "invalid connection stages");
                foreach (var e in connection.edges)
                    Need(e != null && InBoard(e.from) && InBoard(e.to) && (e.from - e.to).sqrMagnitude > 1 &&
                        InRange(e.pickupRadius, 3f, 45f) && InRange(e.dropRadius, 3f, 45f) &&
                        (!e.useDropRect || (e.dropRect != null && ValidRect(e.dropRect))), "invalid connection edge");
                ValidateDependencies(connection.edges, e => e.id, e => e.requires, "connection");
                foreach (var line in connection.fixedLines ?? Array.Empty<KiteCraftLine>())
                    Need(line != null && InBoard(line.from) && InBoard(line.to), "invalid fixed connection line");
                Need((connection.junctions ?? Array.Empty<Vector2>()).All(InBoard), "invalid connection junction");
                Need(connection.reel == null || !connection.reel.visible || InBoard(connection.reel.center), "invalid reel position");
            }
        }

        private static void ValidateDependencies<T>(T[] items, Func<T, string> key, Func<T, string[]> deps, string group)
        {
            var indexed = new Dictionary<string, T>(StringComparer.Ordinal);
            foreach (var item in items)
            {
                string id = key(item);
                Need(ValidId(id) && !indexed.ContainsKey(id), "duplicate or invalid " + group + " key " + id);
                indexed.Add(id, item);
            }
            var checkedKeys = new HashSet<string>(StringComparer.Ordinal);
            var visiting = new HashSet<string>(StringComparer.Ordinal);
            void Visit(string id)
            {
                Need(indexed.ContainsKey(id), "unresolved " + group + " requirement " + id);
                if (checkedKeys.Contains(id)) return;
                Need(visiting.Add(id), "cyclic " + group + " requirement " + id);
                foreach (string d in deps(indexed[id]) ?? Array.Empty<string>()) Visit(d);
                visiting.Remove(id);
                checkedKeys.Add(id);
            }
            foreach (string id in indexed.Keys) Visit(id);
        }

        private static bool ValidId(string value) => !string.IsNullOrWhiteSpace(value) && value.Length <= 100;
        private static bool ValidPolygon(Vector2[] points) => points != null && points.Length >= 3 && points.Length <= 200 &&
            points.All(InBoard) && Enumerable.Range(0, points.Length).All(i => (points[i] - points[(i + 1) % points.Length]).sqrMagnitude > .25f);
        private static bool ValidRect(KiteCraftRect r) => InRange(r.x, 0, BoardWidth) && InRange(r.y, 0, BoardHeight) &&
            InRange(r.width, 1, BoardWidth - r.x) && InRange(r.height, 1, BoardHeight - r.y);
        private static bool Contains(KiteCraftRect a, KiteCraftRect b) =>
            Contains(a, new Vector2(b.x, b.y)) && Contains(a, new Vector2(b.x + b.width, b.y + b.height));
        private static bool Contains(KiteCraftRect a, Vector2 b) => InRange(b.x, a.x, a.x + a.width) && InRange(b.y, a.y, a.y + a.height);
        private static bool InBoard(Vector2 p) => InRange(p.x, 0, BoardWidth) && InRange(p.y, 0, BoardHeight);
        private static bool InRange(float v, float min, float max) => !float.IsNaN(v) && !float.IsInfinity(v) && v >= min && v <= max;
        private static void Need(bool value, string message)
        {
            if (!value) throw new ArgumentException("Invalid craft configuration: " + message);
        }
        internal static bool TryColor(string html, out Color color)
        {
            color = Color.clear;
            return html != null && html.Length == 7 && html[0] == '#' && ColorUtility.TryParseHtmlString(html, out color);
        }
    }

    [Serializable] public sealed class KiteCraftRect
    {
        public float x, y, width, height;
        internal Rect Rect => new Rect(x, y, width, height);
    }

    [Serializable] public sealed class KiteCraftSurfaceSettings
    {
        public KiteCraftRect paper, stock;
        public int outputWidth, outputHeight;
        public string paperColor;
        public Vector2[] outline;
        public KiteCraftHole[] holes;
    }

    [Serializable] public sealed class KiteCraftHole
    {
        public Vector2[] points;
        public Vector2 center;
        public float radius;
    }

    [Serializable] public sealed class KiteCraftCutSettings
    {
        public float assistRadius, finishDelaySeconds;
    }

    [Serializable] public sealed class KiteCraftPaintSettings
    {
        public string[] palette;
        public int brushRadius;
    }

    [Serializable] public sealed class KiteCraftAssemblySettings
    {
        public KiteCraftPiece[] pieces;
        public KiteCraftSlot[] slots;
        public float snapRadius, rackHitRadius, restAngleDegrees, rotationDegreesPerSecond;
    }

    [Serializable] public sealed class KiteCraftPiece
    {
        public string id, label, group;
        public Vector2 rack;
        public float length;
    }

    [Serializable] public sealed class KiteCraftSlot
    {
        public string id, label, group;
        public Vector2 from, to;
        public float width, bend;
        public string[] requires;
    }

    [Serializable] public sealed class KiteCraftConnectionSettings
    {
        public KiteCraftConnection[] edges;
        public KiteCraftLine[] fixedLines;
        public Vector2[] junctions;
        public KiteCraftReel reel;
        public float finishDelaySeconds;
    }

    [Serializable] public sealed class KiteCraftConnection
    {
        public string id, label;
        public Vector2 from, to;
        public float pickupRadius, dropRadius;
        public bool useDropRect;
        public KiteCraftRect dropRect;
        public string[] requires;
    }

    [Serializable] public sealed class KiteCraftLine { public Vector2 from, to; }
    [Serializable] public sealed class KiteCraftReel { public bool visible; public Vector2 center; }
}
