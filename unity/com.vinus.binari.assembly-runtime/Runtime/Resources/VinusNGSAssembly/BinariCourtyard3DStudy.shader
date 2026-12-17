Shader "Vinus/NGS Assembly/Courtyard Study Texture"
{
    Properties { [PerRendererData] _MainTex ("Texture",2D)="white" {} _Color ("Tint",Color)=(1,1,1,1) }
    SubShader
    {
        Tags { "Queue"="Transparent" "RenderType"="Transparent" "CanUseSpriteAtlas"="True" }
        Cull Off ZWrite Off ZTest Always
        Blend SrcAlpha OneMinusSrcAlpha
        Pass
        {
            CGPROGRAM
            #pragma vertex vert
            #pragma fragment frag
            #include "UnityCG.cginc"
            struct app { float4 v:POSITION;float2 uv:TEXCOORD0;float2 weight:TEXCOORD1; };
            struct v2f { float4 pos:SV_POSITION;float3 uv:TEXCOORD0; };
            sampler2D _MainTex;
            fixed4 _Color;
            v2f vert(app v){v2f o;o.pos=UnityObjectToClipPos(v.v);float w=v.weight.x>0.0?v.weight.x:1.0;o.uv=float3(v.uv*w,w);return o;}
            fixed4 frag(v2f i):SV_Target {fixed4 c=tex2D(_MainTex,i.uv.xy/i.uv.z)*_Color;clip(c.a-.01);return c;}
            ENDCG
        }
    }
    Fallback Off
}
