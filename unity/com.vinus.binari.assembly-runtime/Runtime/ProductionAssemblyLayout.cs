using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;

namespace Vinus.Binari.Runtime.Internal
{
    internal static class ProductionAssemblyLayout
    {
        internal const string PackageSchema="ngs.unity-assembly-package.v2";
        internal const string SceneSchema="ngs.assembly-scene-runtime.v1";
        internal const string ActorsSchema="ngs.assembly-actors-runtime.v1";
        internal const string ActorsFile="actors-runtime.json";
        internal const string SceneFile="scene-runtime.json";
        internal const string Argument="-ngsAssemblyPackage";
        static readonly string[] Required={
            "assembly-package.json",ActorsFile,SceneFile,"dialogue-runtime.json","Map/route.json","Actor/PointRouteActor.json"
        };
        static readonly string[] AssetRoots={"Map/","Actor/","Media/","Memory/"};
        static readonly HashSet<string> Prohibited=new(StringComparer.OrdinalIgnoreCase) {
            "playtest.json","dig-playtest.json","market-recipe.json","market-dialogue.json",
            "prologue-runtime-profile.json","AdventurePlaytest","SwaddleMarketPlaytest","Candidates","Samples~"
        };
        internal static string ResolvePath(string path)
        {
            if(string.IsNullOrWhiteSpace(path))throw new InvalidDataException(
                "Choose a compiled NGS assembly package. No prototype data is loaded automatically.");
            var root=Path.GetFullPath(path);
            if(!Directory.Exists(root))throw new DirectoryNotFoundException("Published assembly package directory does not exist: "+root);
            if((File.GetAttributes(root)&FileAttributes.ReparsePoint)!=0)
                throw new InvalidDataException("Published assembly package directory cannot be a symbolic link.");
            if(!File.Exists(CheckedFile(root,"preload-manifest.json")))
                throw new InvalidDataException("The selected directory has no verified preload-manifest.json.");
            return root;
        }
        internal static string PackageArgument(IEnumerable<string> values)
        {
            using var args=values.GetEnumerator();
            string path=null;
            while(args.MoveNext())
            {
                var value=args.Current;
                if(value!=Argument)continue;
                if(path!=null||!args.MoveNext()||string.IsNullOrWhiteSpace(args.Current)||args.Current.StartsWith("-",StringComparison.Ordinal))
                    throw new ArgumentException("Specify exactly one directory after "+Argument+".");
                path=args.Current;
            }
            return path;
        }
        internal static void ValidateManifest(AssemblyStartupCache.Index index)
        {
            var unique=new HashSet<string>(StringComparer.OrdinalIgnoreCase);
            var actual=new HashSet<string>(StringComparer.Ordinal);
            foreach(var entry in index.files)
            {
                var path=entry?.path;
                if(string.IsNullOrWhiteSpace(path)||path.Split('/').Any(Prohibited.Contains)||
                    !(Required.Contains(path)||AssetRoots.Any(prefix=>path.StartsWith(prefix,StringComparison.Ordinal)))||
                    !unique.Add(path))
                    throw new InvalidDataException("Production manifest contains a prototype, duplicate or unsupported path: "+path);
                actual.Add(path);
            }
            if(!Required.All(actual.Contains))
                throw new InvalidDataException("Production manifest is missing required formal runtime files: "+
                    string.Join(", ",Required.Where(path=>!actual.Contains(path))));
        }
        internal static string CheckedFile(string root,string relative)
        {
            var path=root;
            foreach(var part in relative.Split('/'))
            {
                if(string.IsNullOrEmpty(part)||part=="."||part==".."||Path.IsPathRooted(part)||part.IndexOfAny(new[]{'\\',':'})>=0)
                    throw new InvalidDataException("Unsafe package resource path: "+relative);
                path=Path.Combine(path,part);
                if((File.Exists(path)||Directory.Exists(path))&&(File.GetAttributes(path)&FileAttributes.ReparsePoint)!=0)
                    throw new InvalidDataException("Published package resources cannot be symbolic links: "+relative);
            }
            return path;
        }
    }
}
