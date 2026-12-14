using System;
using System.Diagnostics;
using System.IO;
using System.Linq;
using UnityEditor;
using PackageInfo = UnityEditor.PackageManager.PackageInfo;
using UnityEngine;
using UnityEngine.SceneManagement;
using Vinus.Binari.ViewerAsset.Placement;
using Debug = UnityEngine.Debug;

namespace Vinus.Binari.ViewerAsset.Editor
{
    [InitializeOnLoad]
    static class BinariViewerRouteAutoImport
    {
        const string SessionPath = "Vinus.Binari.ViewerAsset.LiveSnapshot";
        const string RuntimeNode = "Vinus.Binari.ViewerAsset.Node";

        static BinariViewerRouteAutoImport() => EditorApplication.playModeStateChanged += OnPlayState;

        static void OnPlayState(PlayModeStateChange state)
        {
            if (state == PlayModeStateChange.EnteredEditMode) { DeletePreviousSnapshot(); return; }
            if (state != PlayModeStateChange.ExitingEditMode ||
                !Enumerable.Range(0, SceneManager.sceneCount)
                    .Select(SceneManager.GetSceneAt).Any(scene => scene.isLoaded && scene.GetRootGameObjects().Any(go => go.GetComponentInChildren<BinariPublishedBillboardRoute>(true)))) return;

            DeletePreviousSnapshot();
            var root = Path.GetFullPath(Path.Combine(Application.dataPath, ".."));
            var output = Path.Combine(SnapshotRoot, Guid.NewGuid().ToString("N"));
            try
            {
                var package = PackageInfo.FindForAssembly(typeof(BinariViewerRouteAutoImport).Assembly)
                    ?? throw new FileNotFoundException("Viewer preview package not found.");
                var script = Path.Combine(package.resolvedPath, "Tools~", "tools", "background-placement", "export-point-route.mjs");
                if (!File.Exists(script)) throw new FileNotFoundException("Point route importer is missing.");
                EditorUtility.DisplayProgressBar("비나리", "로컬 Viewer에서 배치와 포털을 읽고 있어요.", .5f);
                var node = FindNode();
                using var child = Process.Start(new ProcessStartInfo
                {
                    FileName = node,
                    Arguments = Quote(script) + " " + Quote(output),
                    WorkingDirectory = root, UseShellExecute = false, CreateNoWindow = true,
                    RedirectStandardOutput = true, RedirectStandardError = true
                }) ?? throw new IOException("Couldn't start the NGS placement importer.");
                var report = child.StandardOutput.ReadToEndAsync();
                var error = child.StandardError.ReadToEndAsync();
                child.WaitForExit();
                if (child.ExitCode != 0 || !File.Exists(Path.Combine(output, "route.json")))
                    throw new IOException(error.GetAwaiter().GetResult().Trim());
                var route = PublishedPointRoute.Load(output);
                foreach (var binding in route.Maps)
                {
                    var plan = Placement.BackgroundPlacement.ReadPlan(Path.Combine(output, binding.bundleId));
                    if (plan.bundleId != binding.bundleId || plan.revision != binding.placementRevision ||
                        plan.officialRequestId != binding.placementOfficialRequestId)
                        throw new IOException("Auto-imported layout and map revisions do not match.");
                }
                // The play scene never needs a second save or import action.
                SessionState.SetString(SessionPath, output);
                SessionState.SetString(RuntimeNode, node);
                Debug.Log("NGS_POINT_ROUTE_LATEST " + report.GetAwaiter().GetResult().Trim());
            }
            catch (Exception e)
            {
                EditorApplication.isPlaying = false;
                Debug.LogError("Viewer에서 배치를 읽지 못해 플레이를 시작하지 않았어요. " + e.Message);
                if (Application.isBatchMode) EditorApplication.Exit(1);
            }
            finally { EditorUtility.ClearProgressBar(); }
        }

        static string SnapshotRoot => Path.GetFullPath(Path.Combine(Application.dataPath, "..", "Library", "BinariViewerAssetPreview"));
        static void DeletePreviousSnapshot()
        {
            var previous = SessionState.GetString(SessionPath, "");
            SessionState.EraseString(SessionPath);
            SessionState.EraseString(RuntimeNode);
            try
            {
                if (Guid.TryParseExact(Path.GetFileName(previous), "N", out _) &&
                    Path.GetDirectoryName(previous) == SnapshotRoot && Directory.Exists(previous))
                    Directory.Delete(previous, true);
            }
            catch (IOException e) { Debug.LogWarning("NGS point route cache cleanup: " + e.Message); }
            catch (UnauthorizedAccessException e) { Debug.LogWarning("NGS point route cache cleanup: " + e.Message); }
        }

        static string Quote(string value) => "\"" + value.Replace("\\", "\\\\").Replace("\"", "\\\"") + "\"";

        static string FindNode()
        {
            var executable = Application.platform == RuntimePlatform.WindowsEditor ? "node.exe" : "node";
            var fromPath = (Environment.GetEnvironmentVariable("PATH") ?? "")
                .Split(Path.PathSeparator).Where(p => !string.IsNullOrWhiteSpace(p)).Select(p => Path.Combine(p, executable));
            var home = Environment.GetFolderPath(Environment.SpecialFolder.UserProfile);
            var nvm = Path.Combine(home, ".nvm", "versions", "node");
            var nvmCandidates = Directory.Exists(nvm)
                ? Directory.GetDirectories(nvm).OrderByDescending(p => Version.TryParse(Path.GetFileName(p).TrimStart('v'), out var version) ? version : new Version(0, 0))
                    .Select(p => Path.Combine(p, "bin", executable))
                : Array.Empty<string>();
            return fromPath.Concat(new[] { "/opt/homebrew/bin/node", "/usr/local/bin/node", "/usr/bin/node" })
                .Concat(nvmCandidates).FirstOrDefault(File.Exists)
                ?? throw new FileNotFoundException("Node.js is required to read the latest saved NGS placements.");
        }
    }
}
