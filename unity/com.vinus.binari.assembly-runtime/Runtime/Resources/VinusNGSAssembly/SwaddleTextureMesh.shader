Shader "Vinus/NGS Assembly/Swaddle Texture Mesh"
{
    Properties
    {
        _Tint("Tint", Color) = (1,1,1,1)
        _SoftBreeze("Soft Breeze", Range(0,1)) = 0
    }
    SubShader
    {
        Tags { "Queue"="Transparent" "RenderType"="Transparent" }
        // A pass without a LightMode tag is recognized as SRPDefaultUnlit by URP
        // and as Always by the Built-in pipeline used by the isolated smoke scene.
        Pass
        {
            Cull Off
            ZWrite Off
            ZTest Always
            Blend SrcAlpha OneMinusSrcAlpha, One OneMinusSrcAlpha
            CGPROGRAM
            #pragma vertex Vert
            #pragma fragment Frag
            #include "UnityCG.cginc"

            fixed4 _Tint;
            half _SoftBreeze;
            struct App { float4 vertex : POSITION; float3 normal : NORMAL; fixed4 color : COLOR; float2 uv : TEXCOORD0; };
            struct Vary { float4 clip : SV_POSITION; fixed4 color : COLOR; float2 uv : TEXCOORD0; };
            Vary Vert(App v)
            {
                Vary o;
                float perspective=1+v.vertex.z*.25;
                o.clip=float4(v.vertex.x/.64,-v.vertex.y/.64,.5,perspective);
                float3 n=UnityObjectToWorldNormal(v.normal);
                float light=.60+.40*abs(dot(n,normalize(float3(-.35,.7,-.6))));
                o.color=fixed4(v.color.rgb*_Tint.rgb*light,v.color.a*_Tint.a);
                o.uv=v.uv;
                o.color.rgb=lerp(o.color.rgb,v.color.rgb*_Tint.rgb,_SoftBreeze*.8);
                return o;
            }
            fixed4 Frag(Vary i) : SV_Target
            {
                half across=1-abs(i.uv.y*2-1);
                half along=smoothstep(0,.24,i.uv.x)*smoothstep(0,.24,1-i.uv.x);
                i.color.a*=lerp(1,smoothstep(0,.72,across)*along,_SoftBreeze);
                return i.color;
            }
            ENDCG
        }
    }
}
