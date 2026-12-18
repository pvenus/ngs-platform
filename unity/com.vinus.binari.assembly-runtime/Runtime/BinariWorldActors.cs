using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Text.RegularExpressions;
using UnityEngine;
using Vinus.Binari.Runtime.BackgroundIO;

namespace Vinus.Binari.Runtime.Internal
{
    public sealed partial class BinariPublishedBillboardRoute
    {
        [Serializable] sealed class AssemblyWorldActor
        {
            public string id,title,actorId,officialRequestId,mapId,memoryId,facing;
            public int revision,x,y;
        }

        sealed class WorldActorArt
        {
            internal AssemblyWorldActor placement;
            internal Sprite[] frames;
            internal float fps,scale;
        }

        sealed class VisibleWorldActor
        {
            internal WorldActorArt art;
            internal SpriteRenderer sprite;
            internal double start;
        }

        readonly List<WorldActorArt> preparedWorldActors=new();
        readonly List<VisibleWorldActor> visibleWorldActors=new();

        void ReadWorldActors()
        {
            var identity=assemblyIdentity;
            var rows=identity?.worldActors??Array.Empty<AssemblyWorldActor>();
            if(rows.Length>160)throw new InvalidDataException("Too many world Actor frames.");
            var scenes=(identity?.memoryEpisodes??Array.Empty<AssemblyMemoryEpisode>());
            var ids=new HashSet<string>(StringComparer.Ordinal);
            var art=new Dictionary<string,Actor>(StringComparer.Ordinal){{defaultPlayerActor.actorId,defaultPlayerActor}};
            foreach(var row in rows)
            {
                if(row==null||!Regex.IsMatch(row.id??"", @"\Aworld-actor-frame-[a-f0-9]{32}\z")||!ids.Add(row.id)||
                   string.IsNullOrWhiteSpace(row.title)||!Regex.IsMatch(row.actorId??"", @"\Arequest\.official\.[a-f0-9]{64}\z")||
                   !preparedMaps.ContainsKey(row.mapId??"")||row.x<0||row.x>1000||row.y<0||row.y>1000||
                   !PublishedPointRoute.IsDirection(row.facing)||
                   !string.IsNullOrEmpty(row.memoryId)&&!scenes.Any(m=>m.id==row.memoryId&&m.enter?.mapId==row.mapId))
                    throw new InvalidDataException("Invalid placed world Actor.");
                if(!art.TryGetValue(row.actorId,out var asset))
                {
                    asset=JsonUtility.FromJson<Actor>(ContentText("Actor/"+row.actorId+".json"));
                    if(asset==null)throw new InvalidDataException("World Actor descriptor is missing.");
                    art.Add(row.actorId,asset);
                }
                if(asset.actorId!=row.actorId||asset.officialRequestId!=row.officialRequestId||asset.revision!=row.revision||row.revision<1)
                    throw new InvalidDataException("World Actor resource pin does not match.");
                Clip Find(string motion)=>asset.clips?.FirstOrDefault(c=>c!=null&&c.motion==motion&&c.direction==row.facing&&c.frames?.Length>0);
                var idle=Find("idle");
                var selected=idle??Find("walk");
                if(selected==null)throw new InvalidDataException("World Actor needs an idle or standing frame: "+row.title);
                var pictures=(idle==null?selected.frames.Take(1):selected.frames.AsEnumerable())
                    .Select(f=>ActorFrameSprite(f.path)).ToArray();
                if(pictures.Any(p=>!p))throw new InvalidDataException("World Actor sprite is empty: "+row.title);
                preparedWorldActors.Add(new WorldActorArt{placement=row,frames=pictures,
                    fps=idle!=null&&float.IsFinite(idle.fps)&&idle.fps>0?Mathf.Min(idle.fps,120f):0f,
                    scale=(asset.displayScalePercent>0?asset.displayScalePercent:100)/100f});
            }
        }

        void ShowWorldActors()
        {
            foreach(var art in preparedWorldActors)
            {
                var p=art.placement;
                if(p.mapId!=mapId||(!string.IsNullOrEmpty(p.memoryId)&&p.memoryId!=activeMemory?.id))continue;
                var node=Child(p.title+" · World Actor",currentMap);
                node.SetPositionAndRotation(Ground(W*p.x/1000f,H*p.y/1000f),
                    Quaternion.Euler(0f,view.transform.eulerAngles.y,0f));
                var blend=DepthBlend(p.y/1000f,deepCompensationStart,deepCompensationFull);
                node.localScale=Vector3.one*(art.scale*(1f+deepSpriteBoost*blend*spatial.perspective.strength));
                var sprite=node.gameObject.AddComponent<SpriteRenderer>();
                sprite.sharedMaterial=MaterialFor(null,Color.white);sprite.sprite=art.frames[0];
                visibleWorldActors.Add(new VisibleWorldActor{art=art,sprite=sprite,start=Time.unscaledTimeAsDouble});
            }
        }

        void SortWorldActors(float playerRow)
        {
            foreach(var row in visibleWorldActors)
                row.sprite.sortingOrder=ActorOrder+(row.art.placement.y*H/1000f>playerRow?1:-1);
        }

        void TickWorldActors(double now)
        {
            foreach(var row in visibleWorldActors)
            {
                if(row.art.fps<=0f||row.art.frames.Length<=1)continue;
                var index=(int)(Math.Max(0d,now-row.start)*row.art.fps%row.art.frames.Length);
                row.sprite.sprite=row.art.frames[index];
            }
        }
    }
}
