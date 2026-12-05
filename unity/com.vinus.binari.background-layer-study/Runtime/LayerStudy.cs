using System;
using UnityEngine;

namespace Vinus.Binari.BackgroundLayerStudy
{
    [ExecuteAlways, DisallowMultipleComponent]
    public sealed class LayerStudy : MonoBehaviour
    {
        public enum Preview { Off, Gentle, Strong }
        [Serializable]
        public struct Look
        {
            [Range(0, 1)] public float shadow;
            [Range(0, 1)] public float contrast;
            [Range(0, 4)] public float softnessPx;
            [Min(0)] public int effectiveSampleHeight;
            public Look(float s, float c, float b, int h)
            { shadow = s; contrast = c; softnessPx = b; effectiveSampleHeight = h; }
        }
        [Serializable]
        public sealed class Layer
        {
            public SpriteRenderer renderer;
            public bool near;
            public bool overrideLook;
            public Look look = new Look(0, 1, 0, 0);
        }

        public Camera studyCamera;
        public Preview preview = Preview.Gentle;
        public Look gentleFar = new Look(0, 0.84f, 0.7f, 0);
        public Look gentleNear = new Look(0.32f, 0.9f, 0, 0);
        public Look strongFar = new Look(0, 0.65f, 1.6f, 0);
        public Look strongNear = new Look(0.55f, 0.8f, 0, 0);
        public Layer[] layers = Array.Empty<Layer>();
        public Texture2D referenceOnly;
        MaterialPropertyBlock block;

        void OnEnable() => Apply();
        // OnValidate may run on a loading thread; Update applies the Inspector values.
        void Update() => Apply();

        public void Apply()
        {
            if (studyCamera && studyCamera.pixelWidth > 0 && studyCamera.pixelHeight > 0)
            {
                float width = studyCamera.targetTexture ? studyCamera.targetTexture.width : Screen.width;
                float height = studyCamera.targetTexture ? studyCamera.targetTexture.height : Screen.height;
                if (width > 0 && height > 0)
                {
                    const float frame = 16f / 9f;
                    float actual = width / height;
                    float w = Mathf.Min(1, frame / actual), h = Mathf.Min(1, actual / frame);
                    var rect = new Rect((1 - w) / 2, (1 - h) / 2, w, h);
                    if (studyCamera.rect != rect) studyCamera.rect = rect;
                    if (studyCamera.aspect != frame) studyCamera.aspect = frame;
                }
            }
            block ??= new MaterialPropertyBlock();
            foreach (var layer in layers)
            {
                if (layer == null || !layer.renderer) continue;
                var look = preview == Preview.Off ? new Look(0, 1, 0, 0) :
                    layer.overrideLook ? layer.look :
                    preview == Preview.Gentle ? (layer.near ? gentleNear : gentleFar) :
                    (layer.near ? strongNear : strongFar);
                layer.renderer.GetPropertyBlock(block);
                block.SetFloat("_Shadow", look.shadow);
                block.SetFloat("_Contrast", look.contrast);
                block.SetFloat("_Softness", look.softnessPx);
                block.SetFloat("_SampleHeight", look.effectiveSampleHeight);
                layer.renderer.SetPropertyBlock(block);
            }
        }
    }
}
