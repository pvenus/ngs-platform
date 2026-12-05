using System;
using System.IO;
using System.Security.Cryptography;
using System.Text.RegularExpressions;
using UnityEditor;
using UnityEditor.SceneManagement;
using UnityEngine;
using UnityEngine.SceneManagement;

namespace Vinus.Binari.BackgroundLayerStudy.Editor
{
    public static class LayerStudyImporter
    {
        [Serializable] sealed class Source { public string file, sha256; }
        [Serializable] sealed class Panel
        {
            public string file, sha256;
            public float x, y, width;
        }
        [Serializable] sealed class Manifest
        {
            public string id;
            public Source reference;
            public Panel[] far, near;
        }
        sealed class Verified { public byte[] data; public int width, height; }
        const string Root = "Assets/NGS/DepthLayerStudy";

        [MenuItem("NGS/Background Layers/Import Study Manifest…")]
        static void Import()
        {
            if (EditorApplication.isPlayingOrWillChangePlaymode) return;
            var path = EditorUtility.OpenFilePanel("Open layer study manifest", "", "json");
            if (string.IsNullOrEmpty(path)) return;
            try { Build(path); }
            catch (Exception e) { Debug.LogException(e); EditorUtility.DisplayDialog("Layer study not imported", e.Message, "OK"); }
        }

        static void Build(string path)
        {
            var m = JsonUtility.FromJson<Manifest>(File.ReadAllText(path));
            if (m == null || !Regex.IsMatch(m.id ?? "", "^[A-Za-z0-9][A-Za-z0-9_-]{0,47}$") ||
                m.reference == null || !ValidCount(m.far) || !ValidCount(m.near))
                throw new InvalidDataException("A safe study id, one reference and 1–6 panels per group are required.");
            string output = Root + "/" + m.id;
            if (Directory.Exists(output) || File.Exists(output + ".meta"))
                throw new IOException("That study already exists. Use a new id to preserve existing work.");
            string sourceRoot = Path.GetDirectoryName(Path.GetFullPath(path));
            var reference = Verify(sourceRoot, m.reference.file, m.reference.sha256);
            var far = ValidateGroup(sourceRoot, m.far);
            var near = ValidateGroup(sourceRoot, m.near);
            var shader = Shader.Find("Vinus/Binari/Depth Layer Study");
            if (!shader || !shader.isSupported) throw new InvalidOperationException("Depth Layer Study shader is unavailable.");
            var previous = SceneManager.GetActiveScene();
            Scene scene = default;
            bool finished = false, created = false;
            try
            {
                Directory.CreateDirectory(Root);
                Directory.CreateDirectory(output);
                created = true;
                AssetDatabase.Refresh();
                var material = new Material(shader);
                AssetDatabase.CreateAsset(material, output + "/Depth Layer.mat");
                scene = EditorSceneManager.NewScene(NewSceneSetup.EmptyScene, NewSceneMode.Additive);
                SceneManager.SetActiveScene(scene);
                var root = new GameObject("Depth Layer Study");
                // Objects are put on one dedicated render layer; no project layer names/settings are edited.
                const int renderLayer = 30;
                var controller = root.AddComponent<LayerStudy>();
                var cameraObject = new GameObject("Fixed 16-9 Preview", typeof(Camera));
                cameraObject.transform.SetParent(root.transform);
                cameraObject.transform.localPosition = new Vector3(0, 0, -10);
                var camera = cameraObject.GetComponent<Camera>();
                camera.orthographic = true;
                camera.orthographicSize = 4.5f;
                camera.aspect = 16f / 9f;
                camera.clearFlags = CameraClearFlags.SolidColor;
                camera.backgroundColor = new Color(.09f, .105f, .12f);
                camera.cullingMask = 1 << renderLayer;
                controller.studyCamera = camera;
                controller.referenceOnly = ImportPng(output + "/Reference.png", reference, false);
                controller.layers = new LayerStudy.Layer[far.Length + near.Length];
                int order = 0;
                void AddGroup(string name, Panel[] panels, Verified[] sources, bool foreground)
                {
                    var group = new GameObject(name);
                    group.transform.SetParent(root.transform);
                    for (int i = 0; i < panels.Length; i++)
                    {
                        string label = name + "-" + (i + 1).ToString("00");
                        var p = panels[i];
                        var v = sources[i];
                        string asset = output + "/" + label + ".png";
                        ImportPng(asset, v, true);
                        var sprite = AssetDatabase.LoadAssetAtPath<Sprite>(asset);
                        if (!sprite) throw new IOException("Sprite import failed: " + label);
                        var node = new GameObject(label);
                        node.layer = renderLayer;
                        node.transform.SetParent(group.transform);
                        node.transform.localPosition = new Vector3(p.x, p.y, 0);
                        float scale = p.width / sprite.bounds.size.x;
                        node.transform.localScale = new Vector3(scale, scale, 1);
                        var renderer = node.AddComponent<SpriteRenderer>();
                        renderer.sprite = sprite;
                        renderer.sharedMaterial = material;
                        renderer.sortingOrder = order;
                        controller.layers[order++] = new LayerStudy.Layer { renderer = renderer, near = foreground,
                            look = foreground ? controller.gentleNear : controller.gentleFar };
                    }
                }
                AddGroup("Far", m.far, far, false);
                AddGroup("Near", m.near, near, true);
                controller.Apply();
                if (!EditorSceneManager.SaveScene(scene, output + "/Study.unity"))
                    throw new IOException("Unity could not save the study scene.");
                finished = true;
                EditorSceneManager.CloseScene(scene, true);
                var saved = AssetDatabase.LoadAssetAtPath<SceneAsset>(output + "/Study.unity");
                Selection.activeObject = saved;
                EditorGUIUtility.PingObject(saved);
                Debug.Log("Study saved separately. Open " + output + "/Study.unity to preview.");
            }
            finally
            {
                if (!finished && scene.IsValid() && scene.isLoaded) EditorSceneManager.CloseScene(scene, true);
                if (previous.IsValid() && previous.isLoaded) SceneManager.SetActiveScene(previous);
                if (created && !finished)
                {
                    if (!AssetDatabase.DeleteAsset(output) && Directory.Exists(output)) Directory.Delete(output, true);
                    AssetDatabase.Refresh();
                }
            }
        }

        static bool ValidCount(Panel[] p) => p != null && p.Length >= 1 && p.Length <= 6;

        static Verified[] ValidateGroup(string root, Panel[] entries)
        {
            var result = new Verified[entries.Length];
            for (int i = 0; i < entries.Length; i++)
            {
                var p = entries[i];
                if (p == null || !float.IsFinite(p.x) || !float.IsFinite(p.y) ||
                    !float.IsFinite(p.width) || p.width <= 0 || p.width > 128 ||
                    Mathf.Abs(p.x) > 128 || Mathf.Abs(p.y) > 128)
                    throw new InvalidDataException("Each panel needs finite x/y and a positive width.");
                result[i] = Verify(root, p.file, p.sha256);
            }
            return result;
        }

        static Verified Verify(string root, string relative, string sha)
        {
            if (string.IsNullOrEmpty(relative) || Path.IsPathRooted(relative) ||
                !Regex.IsMatch(sha ?? "", "^[A-Fa-f0-9]{64}$") ||
                !string.Equals(Path.GetExtension(relative), ".png", StringComparison.OrdinalIgnoreCase))
                throw new InvalidDataException("Use a relative PNG path and its 64-character SHA-256.");
            string candidate = root;
            foreach (var segment in relative.Split('/', '\\'))
            {
                if (segment == "" || segment == "." || segment == ".." || segment.Contains(":"))
                    throw new InvalidDataException("PNG paths must stay below the manifest folder.");
                candidate = Path.Combine(candidate, segment);
                if ((File.GetAttributes(candidate) & FileAttributes.ReparsePoint) != 0)
                    throw new InvalidDataException("Do not use symlinks in image paths.");
            }
            if (new FileInfo(candidate).Length > 96L * 1024 * 1024)
                throw new InvalidDataException("PNG exceeds the study source size limit.");
            byte[] data = File.ReadAllBytes(candidate);
            int BE(int i) => (data[i] << 24) | (data[i+1] << 16) | (data[i+2] << 8) | data[i+3];
            if (data.Length < 33 || BE(0) != unchecked((int)0x89504e47) ||
                BE(4) != 0x0d0a1a0a || BE(8) != 13 || BE(12) != 0x49484452)
                throw new InvalidDataException("Invalid PNG header: " + relative);
            int w = BE(16), h = BE(20);
            if (w < 1 || h < 1 || w > 8192 || h > 8192)
                throw new InvalidDataException("Unsupported panel dimensions (max 8192 per axis): " + relative);
            using var digest = SHA256.Create();
            if (!string.Equals(BitConverter.ToString(digest.ComputeHash(data)).Replace("-", ""),
                sha, StringComparison.OrdinalIgnoreCase)) throw new InvalidDataException("Source checksum mismatch: " + relative);
            return new Verified { data = data, width = w, height = h };
        }

        static Texture2D ImportPng(string asset, Verified verified, bool sprite)
        {
            File.WriteAllBytes(asset, verified.data);
            AssetDatabase.ImportAsset(asset, ImportAssetOptions.ForceSynchronousImport);
            var ti = (TextureImporter)AssetImporter.GetAtPath(asset);
            ti.textureType = sprite ? TextureImporterType.Sprite : TextureImporterType.Default;
            ti.spriteImportMode = SpriteImportMode.Single;
            var settings = new TextureImporterSettings();
            ti.ReadTextureSettings(settings);
            settings.spriteMeshType = SpriteMeshType.FullRect;
            ti.SetTextureSettings(settings);
            ti.spritePixelsPerUnit = 160;
            ti.mipmapEnabled = false;
            ti.npotScale = TextureImporterNPOTScale.None;
            ti.textureCompression = TextureImporterCompression.Uncompressed;
            ti.maxTextureSize = 8192;
            ti.alphaIsTransparency = false;
            ti.sRGBTexture = true;
            ti.wrapMode = TextureWrapMode.Clamp;
            ti.filterMode = FilterMode.Bilinear;
            ti.SaveAndReimport();
            var image = AssetDatabase.LoadAssetAtPath<Texture2D>(asset);
            if (!image || image.width != verified.width || image.height != verified.height)
                throw new IOException("Could not import at the authored dimensions: " + asset);
            return image;
        }
    }
}
