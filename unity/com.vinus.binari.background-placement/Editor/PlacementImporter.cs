using System;
using System.IO;
using UnityEditor;
using UnityEngine;

namespace Vinus.Binari.BackgroundPlacement
{
    public static class PlacementImporter
    {
        [MenuItem("NGS/Background/Import Published Placement…")]
        public static void SelectPlan()
        {
            var file = EditorUtility.OpenFilePanel("Open published NGS placement-render-plan.json", "", "json");
            if (string.IsNullOrEmpty(file)) return;
            if (Path.GetFileName(file) != BackgroundPlacement.PlanFile)
            {
                EditorUtility.DisplayDialog("NGS Background Placement", "Select placement-render-plan.json from the export folder.", "OK");
                return;
            }
            try { Selection.activeObject = ImportPrefab(Path.GetDirectoryName(file)); }
            catch (Exception e) { Debug.LogException(e); EditorUtility.DisplayDialog("NGS Background Placement", e.Message, "OK"); }
        }

        public static GameObject ImportPrefab(string exportedDirectory)
        {
            var plan = BackgroundPlacement.ReadPlan(exportedDirectory);
            var folder = "Assets/NGS/BackgroundPlacements/" + plan.bundleId.Substring("background.layers.".Length) + "-r" + plan.revision;
            if (AssetDatabase.IsValidFolder(folder))
                throw new InvalidOperationException("This detail result and revision were already imported: " + folder);
            EnsureFolder(folder);
            GameObject sceneObject = null;
            try
            {
                var sprites = ScriptableObject.CreateInstance<PlacementSprites>();
                AssetDatabase.CreateAsset(sprites, folder + "/Sprites.asset");
                sceneObject = BackgroundPlacement.Build(plan, layer =>
                {
                    var path = folder + "/" + layer.png;
                    if (!File.Exists(path))
                    {
                        File.WriteAllBytes(path, BackgroundPlacement.ReadPng(exportedDirectory, layer));
                        AssetDatabase.ImportAsset(path, ImportAssetOptions.ForceSynchronousImport);
                        var importer = (TextureImporter)AssetImporter.GetAtPath(path);
                        importer.textureType = TextureImporterType.Default;
                        importer.sRGBTexture = true;
                        importer.alphaSource = TextureImporterAlphaSource.FromInput;
                        importer.alphaIsTransparency = false;
                        importer.npotScale = TextureImporterNPOTScale.None;
                        importer.mipmapEnabled = false;
                        importer.wrapMode = TextureWrapMode.Clamp;
                        importer.filterMode = FilterMode.Bilinear;
                        importer.textureCompression = TextureImporterCompression.Uncompressed;
                        importer.maxTextureSize = layer.TextureDensity == 2 ? 8192 : 4096;
                        importer.SaveAndReimport();
                    }
                    var sprite = BackgroundPlacement.CreateSprite(AssetDatabase.LoadAssetAtPath<Texture2D>(path), layer,
                        BackgroundPlacement.DefaultPixelsPerUnit);
                    AssetDatabase.AddObjectToAsset(sprite, sprites);
                    return sprite;
                });
                AssetDatabase.SaveAssets();
                var prefab = PrefabUtility.SaveAsPrefabAsset(sceneObject, folder + "/Background.prefab", out var saved);
                if (!saved || prefab == null) throw new IOException("Unity failed to save the background prefab.");
                return prefab;
            }
            catch
            {
                // This unique newly-created import folder belongs only to this operation.
                AssetDatabase.DeleteAsset(folder);
                throw;
            }
            finally
            {
                if (sceneObject != null) UnityEngine.Object.DestroyImmediate(sceneObject);
            }
        }

        static void EnsureFolder(string path)
        {
            if (AssetDatabase.IsValidFolder(path)) return;
            var slash = path.LastIndexOf('/');
            var parent = path.Substring(0, slash);
            EnsureFolder(parent);
            if (string.IsNullOrEmpty(AssetDatabase.CreateFolder(parent, path.Substring(slash + 1))))
                throw new IOException("Cannot create Unity import folder: " + path);
        }
    }
}
