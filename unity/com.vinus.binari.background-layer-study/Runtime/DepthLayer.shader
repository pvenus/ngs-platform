Shader "Vinus/Binari/Depth Layer Study"
{
    Properties
    {
        [PerRendererData] _MainTex ("Source", 2D) = "white" {}
        _Shadow ("Shadow", Range(0,1)) = 0
        _Contrast ("Contrast", Range(0,1)) = 1
        _Softness ("Softness (source pixels)", Range(0,4)) = 0
        _SampleHeight ("Effective sample height (0 = native)", Float) = 0
    }
    SubShader
    {
        Tags { "Queue"="Transparent" "RenderType"="Transparent" "CanUseSpriteAtlas"="False" "IgnoreProjector"="True" }
        Cull Off Lighting Off ZWrite Off Blend One OneMinusSrcAlpha
        Pass
        {
            CGPROGRAM
            #pragma vertex vert
            #pragma fragment frag
            #include "UnityCG.cginc"
            struct v2f { float4 pos:SV_POSITION; float2 uv:TEXCOORD0; };
            sampler2D _MainTex;
            float4 _MainTex_TexelSize;
            float _Shadow, _Contrast, _Softness, _SampleHeight;
            v2f vert(float4 p:POSITION, float2 uv:TEXCOORD0)
            { v2f o; o.pos = UnityObjectToClipPos(p); o.uv=uv; return o; }
            float4 premul(float2 uv)
            {
                if (any(uv < 0) || any(uv > 1)) return 0;
                float4 c = tex2D(_MainTex, uv);
                return float4(c.rgb*c.a, c.a);
            }
            float4 sampled(float2 uv)
            {
                if (_SampleHeight <= 0 || _SampleHeight >= _MainTex_TexelSize.w) return premul(uv);
                float2 stepUV = _MainTex_TexelSize.xy * (_MainTex_TexelSize.w / _SampleHeight);
                float2 cells = uv / stepUV - .5, p = (floor(cells)+.5)*stepUV, f = frac(cells);
                return lerp(lerp(premul(p),premul(p+float2(stepUV.x,0)),f.x),
                            lerp(premul(p+float2(0,stepUV.y)),premul(p+stepUV),f.x),f.y);
            }
            float4 frag(v2f i):SV_Target
            {
                float4 c = sampled(i.uv);
                if (_Softness > 0)
                {
                    float2 d = _MainTex_TexelSize.xy * _Softness;
                    c = c*.4 + .15*(sampled(i.uv+float2(d.x,0))+sampled(i.uv-float2(d.x,0))+
                                     sampled(i.uv+float2(0,d.y))+sampled(i.uv-float2(0,d.y)));
                }
                float3 rgb = c.rgb / max(c.a, 1e-6);
                rgb = lerp(float3(.18,.18,.18),rgb,_Contrast);
                float lum = dot(rgb,float3(.2126,.7152,.0722));
                // Dim the whole near layer, with extra weight in already shaded areas.
                rgb *= 1 - _Shadow * lerp(.65,1,1-saturate(lum));
                return float4(rgb*c.a,c.a);
            }
            ENDCG
        }
    }
}
