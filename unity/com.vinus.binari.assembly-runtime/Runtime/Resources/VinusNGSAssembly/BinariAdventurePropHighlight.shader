Shader "Vinus/NGS Assembly/Adventure Prop Highlight"
{
    Properties { [PerRendererData] _MainTex ("Texture",2D)="white" {} _Color ("Tint",Color)=(1,1,1,1) _InteractionGlow ("Interaction glow", Range(0,1))=0 }
    SubShader
    {
        Tags { "Queue"="Transparent" "RenderType"="Transparent" "CanUseSpriteAtlas"="True" }
        Cull Off ZWrite Off ZTest Always
        Blend SrcAlpha OneMinusSrcAlpha
        Pass
        {
            CGPROGRAM
            #pragma target 3.0
            #pragma vertex vert
            #pragma fragment frag
            #include "UnityCG.cginc"
            struct app { float4 v:POSITION;float2 uv:TEXCOORD0;float2 weight:TEXCOORD1; };
            struct v2f { float4 pos:SV_POSITION;float3 uv:TEXCOORD0; };
            sampler2D _MainTex;
            fixed4 _Color;
            float4 _MainTex_TexelSize;
            float _InteractionGlow;
            v2f vert(app v){v2f o;o.pos=UnityObjectToClipPos(v.v);float w=v.weight.x>0.0?v.weight.x:1.0;o.uv=float3(v.uv*w,w);return o;}
            fixed4 frag(v2f i):SV_Target
            {
                float2 uv=i.uv.xy/i.uv.z;
                fixed4 c=tex2D(_MainTex,uv)*_Color;
                clip(c.a-.01);
                if(_InteractionGlow<=0.001)return c;
                float2 span=max(_MainTex_TexelSize.xy,fwidth(uv)*1.55);
                float edgeMin=min(min(tex2D(_MainTex,uv+float2(span.x,0)).a,tex2D(_MainTex,uv-float2(span.x,0)).a),
                                  min(tex2D(_MainTex,uv+float2(0,span.y)).a,tex2D(_MainTex,uv-float2(0,span.y)).a));
                float edge=smoothstep(.06,.74,saturate(c.a-edgeMin));
                float pulse=.84+.16*sin(_Time.y*lerp(1.4,2.5,_InteractionGlow));
                c.rgb=lerp(c.rgb,max(c.rgb,fixed3(.94,.72,.39)),_InteractionGlow*(.045+.62*edge)*pulse);
                return c;
            }
            ENDCG
        }
    }
    Fallback Off
}
