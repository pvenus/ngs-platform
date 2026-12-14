using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Text.RegularExpressions;
using UnityEngine;

namespace Vinus.Binari.ViewerAsset.Placement
{
    // Read-only view of the two independently published NGS metadata files.
    public sealed class PublishedPointRoute
    {
        [Serializable] public class Revision { public int revision; public string officialRequestId; }
        [Serializable] public sealed class Point { public int x, y; }
        [Serializable] public sealed class Spawn { public string bundleId; public int x, y; }
        [Serializable] public sealed class Binding { public string bundleId, placementOfficialRequestId; public int placementRevision; }
        [Serializable] public sealed class StartContent { public Binding[] layers; public Spawn start; }
        [Serializable] public sealed class StartFile : Revision { public StartContent content; }
        [Serializable] public sealed class Portal { public string id, from, to; public Point point, arrival; public int range; }
        [Serializable] public sealed class PortalContent { public Revision startMap; public Portal[] portals; }
        [Serializable] public sealed class PortalFile : Revision { public string schemaVersion, projectId; public PortalContent content; }
        [Serializable] sealed class Export { public StartFile start; public PortalFile portals; public string presentationMode, presentationOfficialRequestId; }

        readonly Export record;
        readonly string directory;
        public string PresentationMode => record.presentationMode;
        public string PresentationOfficialRequestId => record.presentationOfficialRequestId;
        public int StartRevision => record.start.revision;
        public static string ActiveDirectory(string presentation)
        {
#if UNITY_EDITOR
            var live = UnityEditor.SessionState.GetString("Vinus.Binari.ViewerAsset.LiveSnapshot", "");
            if (!string.IsNullOrEmpty(live)) return live;
#endif
            return Path.Combine(Application.streamingAssetsPath, "NGS", presentation);
        }
        public (string folder, PlacementPlan plan) OpenMap(string bundle)
        {
            var binding = Maps.SingleOrDefault(x => x.bundleId == bundle)
                ?? throw new InvalidDataException("Map is not part of the published route: " + bundle);
            var folder = Path.Combine(directory, binding.bundleId);
            var plan = BackgroundPlacement.ReadPlan(folder);
            if (plan.bundleId != binding.bundleId || plan.revision != binding.placementRevision ||
                plan.officialRequestId != binding.placementOfficialRequestId)
                throw new InvalidDataException("NGS pinned background layout is out of date: " + bundle);
            return (folder, plan);
        }
        public IReadOnlyList<Binding> Maps => record.start.content.layers;
        public Spawn Start => record.start.content.start;
        public int RevisionNumber => record.portals.revision;
        public string OfficialRequestId => record.portals.officialRequestId;
        public int Count => record.portals.content.portals.Length;
        PublishedPointRoute(Export input, string directory) { record = input; this.directory = directory; }
        static bool Id(string s, string prefix) => s != null && Regex.IsMatch(s, "^" + Regex.Escape(prefix) + "[a-f0-9]{64}$");
        static bool Inside(int x, int y) => x >= 0 && x <= 1000 && y >= 0 && y <= 1000;
        static bool Valid(Point p) => p != null && Inside(p.x, p.y);
        public static PublishedPointRoute Load(string directory)
        {
            var path = Path.Combine(directory, "route.json");
            if (new FileInfo(path).Length > 96 * 1024) throw new InvalidDataException("NGS point route export exceeds its size limit.");
            var value = JsonUtility.FromJson<Export>(File.ReadAllText(path));
            var start = value?.start;
            var portals = value?.portals;
            var data = portals?.content;
            var pinned = data?.startMap;
            var maps = start?.content?.layers;
            var spawn = start?.content?.start;
            if (start == null || start.revision < 1 || !Id(start.officialRequestId, "request.official.") ||
                portals == null || portals.revision < 1 || !Id(portals.officialRequestId, "request.official.") ||
                portals.schemaVersion != "ngs.map-point-portals" || portals.projectId != "binari" ||
                pinned == null || pinned.revision != start.revision || pinned.officialRequestId != start.officialRequestId ||
                maps == null || maps.Length == 0 || maps.Length > 24 || spawn == null || !Inside(spawn.x, spawn.y) ||
                data.portals == null || data.portals.Length > 96) throw new InvalidDataException("NGS start map and point portal revision do not match.");
            var ids = new HashSet<string>(StringComparer.Ordinal);
            foreach (var m in maps)
                if (m == null || !Id(m.bundleId, "background.layers.") || !ids.Add(m.bundleId) ||
                    m.placementRevision < 1 || !Id(m.placementOfficialRequestId, "request.official.")) throw new InvalidDataException("Invalid NGS map binding.");
            var portalIds = new HashSet<string>(StringComparer.Ordinal);
            if (!ids.Contains(spawn.bundleId) || data.portals.Any(p => p == null || p.id == null ||
                !Regex.IsMatch(p.id, "^portal-[a-z0-9]{1,32}$") || !portalIds.Add(p.id) ||
                !ids.Contains(p.from) || !ids.Contains(p.to) || p.from == p.to || !Valid(p.point) || !Valid(p.arrival) ||
                p.range < 8 || p.range > 360)) throw new InvalidDataException("Invalid NGS map point, arrival, or range.");
            if (!string.IsNullOrEmpty(value.presentationMode) && value.presentationMode != "2d" && value.presentationMode != "3d")
                throw new InvalidDataException("Invalid published map presentation.");
            return new PublishedPointRoute(value, directory);
        }

        static Vector2 Pixels(Vector2 p) => new Vector2(p.x * 2.56f, p.y * 1.44f);
        public IEnumerable<Portal> From(string map) => record.portals.content.portals.Where(p => p.from == map);

        public Portal NearestWithin(string map, Vector2 foot)
        {
            Portal best = null;
            float nearest = float.PositiveInfinity;
            foreach (var p in record.portals.content.portals)
            {
                if (p.from != map) continue;
                float distance = Pixels(foot - new Vector2(p.point.x, p.point.y)).sqrMagnitude;
                if (distance > p.range * p.range) continue;
                if (distance < nearest || (distance == nearest && string.CompareOrdinal(p.id, best?.id) < 0))
                { best = p; nearest = distance; }
            }
            return best;
        }

        public static bool Enters(Vector2 before, Vector2 after, Point origin, int range, out float hit)
        {
            var offset = Pixels(before - new Vector2(origin.x, origin.y));
            var delta = Pixels(after - before);
            var a = delta.sqrMagnitude;
            var c = offset.sqrMagnitude - range * range;
            hit = float.PositiveInfinity;
            // A spawn already inside a portal will only trigger after exiting and re-entering.
            if (a <= 0f || c <= 0f) return false;
            var b = Vector2.Dot(offset, delta);
            var disc = b * b - a * c;
            if (disc < 0f) return false;
            hit = (-b - Mathf.Sqrt(disc)) / a;
            return hit >= 0f && hit <= 1f;
        }
        public Portal Crossed(string currentMap, Vector2 before, Vector2 after)
        {
            Portal best = null; float nearest = float.PositiveInfinity;
            foreach (var p in record.portals.content.portals)
                if (p.from == currentMap && Enters(before, after, p.point, p.range, out var hit) &&
                    (hit < nearest || (hit == nearest && string.CompareOrdinal(p.id, best?.id) < 0)))
                { best = p; nearest = hit; }
            return best;
        }
    }
}
