using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Text.RegularExpressions;
using UnityEngine;

namespace Vinus.Binari.Runtime.BackgroundIO
{
    // Read-only view of the two independently published NGS metadata files.
    public sealed class PublishedPointRoute
    {
        [Serializable] public class Revision { public int revision; public string officialRequestId; }
        [Serializable] public sealed class Point { public int x, y; public string direction; }
        [Serializable] public sealed class Spawn
        {
            public string bundleId,mapId;
            public int x,y;
            public string Key => string.IsNullOrEmpty(mapId) ? bundleId : mapId;
        }
        [Serializable] public sealed class Binding
        {
            public string bundleId,placementOfficialRequestId,mapId,resourceKey;
            public int placementRevision;
            public string Key => string.IsNullOrEmpty(mapId) ? bundleId : mapId;
            public string Directory => string.IsNullOrEmpty(resourceKey) ? bundleId : resourceKey;
        }
        [Serializable] public sealed class StartContent { public Binding[] layers; public Spawn start; }
        [Serializable] public sealed class StartFile : Revision { public StartContent content; }
        [Serializable] public sealed class Portal { public string id, from, to; public Point point, arrival; public int range; public bool sceneOnly; }
        [Serializable] public sealed class PortalContent { public Revision startMap; public Portal[] portals; }
        [Serializable] public sealed class PortalFile : Revision { public string schemaVersion, projectId; public PortalContent content; }
        [Serializable] sealed class Export { public StartFile start; public PortalFile portals; public string presentationMode, presentationOfficialRequestId; }

        readonly Export record;
        readonly string directory;
        public string PresentationMode => record.presentationMode;
        public string PresentationOfficialRequestId => record.presentationOfficialRequestId;
        public int StartRevision => record.start.revision;
        Binding FindMap(string key) => Maps.SingleOrDefault(x => x.Key == key)
            ?? throw new InvalidDataException("Map is not part of the published route: " + key);

        public string ContentSubdirectory(string mapKey) => FindMap(mapKey).Directory;

        public (string folder, PlacementPlan plan) OpenMap(string mapKey,byte[] verifiedPlan=null)
        {
            var binding = FindMap(mapKey);
            var folder = Path.Combine(directory, binding.Directory);
            var plan = BackgroundPlacement.ReadPlan(folder,verifiedPlan);
            if (plan.bundleId != binding.bundleId || plan.revision != binding.placementRevision ||
                plan.officialRequestId != binding.placementOfficialRequestId)
                throw new InvalidDataException("NGS pinned background layout is out of date: " + mapKey);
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
        public static bool IsDirection(string value) =>
            value is "n" or "ne" or "e" or "se" or "s" or "sw" or "w" or "nw";
        public static PublishedPointRoute Load(string directory,string verifiedRoute=null)
        {
            var path = Path.Combine(directory, "route.json");
            var bytes=verifiedRoute==null?new FileInfo(path).Length:System.Text.Encoding.UTF8.GetByteCount(verifiedRoute);
            if (bytes > 96 * 1024) throw new InvalidDataException("NGS point route export exceeds its size limit.");
            var value = JsonUtility.FromJson<Export>(verifiedRoute??File.ReadAllText(path));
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
            bool explicitMaps = !string.IsNullOrEmpty(spawn.mapId);
            var ids = new HashSet<string>(StringComparer.Ordinal);
            var resources = new Dictionary<string, Binding>(StringComparer.Ordinal);
            foreach (var m in maps)
            {
                if (m == null || !Id(m.bundleId, "background.layers.") ||
                    (explicitMaps ? !Id(m.mapId, "map.instance.") || !Id(m.resourceKey, "art-")
                                  : !string.IsNullOrEmpty(m.mapId) || !string.IsNullOrEmpty(m.resourceKey)) ||
                    !ids.Add(m.Key) || m.placementRevision < 1 || !Id(m.placementOfficialRequestId, "request.official."))
                    throw new InvalidDataException("Invalid NGS map binding.");
                if (resources.TryGetValue(m.Directory, out var prior))
                {
                    if (prior.bundleId != m.bundleId || prior.placementRevision != m.placementRevision ||
                        prior.placementOfficialRequestId != m.placementOfficialRequestId)
                        throw new InvalidDataException("Shared map resource has conflicting placement pins.");
                }
                else resources.Add(m.Directory, m);
            }
            var portalIds = new HashSet<string>(StringComparer.Ordinal);
            if ((explicitMaps && !string.IsNullOrEmpty(spawn.bundleId)) || !ids.Contains(spawn.Key))
                throw new InvalidDataException("Invalid NGS spawn map.");
            foreach (var p in data.portals)
            {
                // JsonUtility can create an empty Point for an omitted trigger point.
                if (p == null || p.id == null || !Regex.IsMatch(p.id, "^portal-[a-z0-9]{1,32}$") ||
                    !portalIds.Add(p.id) || !ids.Contains(p.from) || !ids.Contains(p.to) || !Valid(p.arrival) ||
                    (!string.IsNullOrEmpty(p.arrival.direction) && !IsDirection(p.arrival.direction)) ||
                    (p.sceneOnly ? (p.point != null && (p.point.x != 0 || p.point.y != 0)) ||
                        p.range != 0 || !IsDirection(p.arrival.direction) :
                        p.from == p.to || !Valid(p.point) || p.range < 8 || p.range > 360))
                    throw new InvalidDataException("Invalid NGS warp point, arrival, direction, or range: " + p?.id);
            }
            if (!string.IsNullOrEmpty(value.presentationMode) && value.presentationMode != "2d" && value.presentationMode != "3d")
                throw new InvalidDataException("Invalid published map presentation.");
            return new PublishedPointRoute(value, directory);
        }

        static Vector2 Pixels(Vector2 p) => new Vector2(p.x * 2.56f, p.y * 1.44f);
        // Scene actions may select any warp authored on their map; scene-only entries never become world triggers.
        public IEnumerable<Portal> WarpsFrom(string map) => record.portals.content.portals.Where(p => p.from == map);
        public Portal FindWarp(string map, string warpId) => WarpsFrom(map).SingleOrDefault(p => p.id == warpId);
        public IEnumerable<Portal> From(string map) => WarpsFrom(map).Where(p => !p.sceneOnly);

        public Portal NearestWithin(string map, Vector2 foot)
        {
            Portal best = null;
            float nearest = float.PositiveInfinity;
            foreach (var p in record.portals.content.portals)
            {
                if (p.sceneOnly || p.from != map) continue;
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
                if (!p.sceneOnly && p.from == currentMap && Enters(before, after, p.point, p.range, out var hit) &&
                    (hit < nearest || (hit == nearest && string.CompareOrdinal(p.id, best?.id) < 0)))
                { best = p; nearest = hit; }
            return best;
        }
    }
}
