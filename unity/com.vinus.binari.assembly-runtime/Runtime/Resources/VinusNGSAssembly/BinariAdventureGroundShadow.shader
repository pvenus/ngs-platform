Shader "Hidden/Vinus/NGS Assembly/Adventure Ground Shadow"
{
    Properties
    {
        [PerRendererData] _MainTex ("Character frame", 2D) = "white" {}
        [PerRendererData] _AlphaTex ("External alpha", 2D) = "white" {}
        [PerRendererData] _EnableExternalAlpha ("Use external alpha", Float) = 0
        [HideInInspector] _RendererColor ("Renderer tint", Color) = (1,1,1,1)
        [HideInInspector] _Flip ("Flip", Vector) = (1,1,1,1)
        _Color ("Tint", Color) = (1,1,1,1)
        _ShadowMode ("Projection or contact", Float) = 1
        _ShadowProjection ("Slope, sprite height, opacity", Vector) = (.52,-.23,1,.33)
        _ShadowInk ("Shadow ink", Color) = (.045,.06,.12,1)
    }
    SubShader
    {
        Tags { "Queue"="Transparent" "RenderType"="Transparent" "CanUseSpriteAtlas"="False" "DisableBatching"="True" }
        Cull Off Lighting Off ZWrite Off ZTest Always Blend One OneMinusSrcAlpha
        Pass
        {
            CGPROGRAM
            #pragma target 3.0
            #pragma vertex GroundVertex
            #pragma fragment GroundFragment
            #pragma multi_compile _ ETC1_EXTERNAL_ALPHA
            #include "UnitySprites.cginc"

            float4 _MainTex_TexelSize, _ShadowProjection, _ShadowInk;
            float _ShadowMode;
            struct GroundVaryings
            {
                float4 position : SV_POSITION;
                float2 uv : TEXCOORD0;
                float groundFade : TEXCOORD1;
                fixed4 color : COLOR;
                UNITY_VERTEX_OUTPUT_STEREO
            };

            // Assembly Play's projection, using the prototype's existing foot pivot.
            GroundVaryings GroundVertex(appdata_t v)
            {
                GroundVaryings o;
                UNITY_SETUP_INSTANCE_ID(v);
                UNITY_INITIALIZE_VERTEX_OUTPUT_STEREO(o);
                float4 p = UnityFlipSprite(v.vertex,_Flip);
                o.groundFade=saturate(p.y/max(.001,_ShadowProjection.z));
                if(_ShadowMode<1.5)
                    p.xy=float2(p.x*.88,0)+_ShadowProjection.xy*p.y;
                o.position=UnityObjectToClipPos(p);
                o.uv=v.texcoord;
                o.color=v.color*_Color*_RendererColor;
                return o;
            }

            float AlphaAt(float2 uv)
            {
                float2 edge=_MainTex_TexelSize.xy*.5;
                return SampleSpriteTexture(clamp(uv,edge,1-edge)).a;
            }

            float4 GroundFragment(GroundVaryings i) : SV_Target
            {
                float opacity;
                if(_ShadowMode>1.5)
                {
                    float2 p=(i.uv-.5)*2;
                    float coverage=1-smoothstep(.18,1,dot(p,p));
                    opacity=coverage*coverage*_ShadowProjection.w;
                }
                else
                {
                    float2 spread=float2(_MainTex_TexelSize.x*(1+2*i.groundFade),0);
                    float coverage=AlphaAt(i.uv)*.50+(AlphaAt(i.uv-spread)+AlphaAt(i.uv+spread))*.25;
                    opacity=coverage*_ShadowProjection.w*i.color.a*lerp(1,.16,smoothstep(.06,1,i.groundFade));
                }
                return float4(_ShadowInk.rgb*opacity,opacity);
            }
            ENDCG
        }
    }
}
