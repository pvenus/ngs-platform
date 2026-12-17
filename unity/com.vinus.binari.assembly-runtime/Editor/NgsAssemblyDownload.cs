using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Net;
using System.Net.Http;
using System.Net.Http.Headers;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Threading.Tasks;
using UnityEngine;
using Vinus.Binari.Runtime.Internal;

namespace Vinus.Binari.Runtime.Editor
{
    /// <summary>Fetches and installs a published NGS playback snapshot before creating a player.</summary>
    public static class NgsAssemblyDownload
    {
        [Serializable] sealed class Index
        {
            public string assemblyId,officialRequestId;
            public int revision;
            public AssemblyStartupCache.Index manifest;
        }
        [Serializable] sealed class LocalSession { public string state; }
        [Serializable] sealed class Identity
        {
            public string assemblyId,schemaVersion;
            public int revision;
        }
        [Serializable] sealed class Route { public RouteStart start; }
        [Serializable] sealed class RouteStart { public int revision; public string officialRequestId; }
        static readonly Regex Digest=new(@"\A[0-9a-f]{64}\z");
        static readonly Regex Id=new(@"\A[A-Za-z0-9][A-Za-z0-9_.-]{0,199}\z");
        const int BufferSize=65536;
        static Uri Endpoint(string serviceBase,string project,string assembly)
        {
            if(!Uri.TryCreate(serviceBase,UriKind.Absolute,out var uri)||
                (uri.Scheme!="https"&&(uri.Scheme!="http"||!uri.IsLoopback))||
                uri.UserInfo.Length!=0||uri.Query.Length!=0||uri.Fragment.Length!=0)
                throw new ArgumentException("Enter an HTTPS NGS URL or an HTTP localhost URL (without credentials, query or fragment).");
            if(!Id.IsMatch(project??"")||!Id.IsMatch(assembly??""))
                throw new ArgumentException("A valid NGS project ID and assembly ID are required.");
            return new Uri(uri.AbsoluteUri.TrimEnd('/')+"/api/assembly-playback?projectId="+Uri.EscapeDataString(project)+"&item="+Uri.EscapeDataString(assembly));
        }
        static string Sha(byte[] value)
        {
            using var hash=SHA256.Create();
            return Hex(hash.ComputeHash(value));
        }
        static string Hex(byte[] value)=>BitConverter.ToString(value).Replace("-","").ToLowerInvariant();
        internal static bool ValidFile(string path,AssemblyStartupCache.Entry item)
        {
            if(!File.Exists(path)||new FileInfo(path).Length!=item.bytes)return false;
            using var stream=File.OpenRead(path);
            using var hash=SHA256.Create();
            return Hex(hash.ComputeHash(stream))==item.sha256;
        }
        static async Task<HttpResponseMessage> Request(HttpClient client,Uri uri,string bearer,CancellationToken token)
        {
            using var request=new HttpRequestMessage(HttpMethod.Get,uri);
            request.Headers.CacheControl=new CacheControlHeaderValue{NoCache=true,NoStore=true};
            if(!string.IsNullOrWhiteSpace(bearer))request.Headers.Authorization=new AuthenticationHeaderValue("Bearer",bearer);
            var response=await client.SendAsync(request,HttpCompletionOption.ResponseHeadersRead,token).ConfigureAwait(false);
            if(response.IsSuccessStatusCode)return response;
            var status=(int)response.StatusCode;
            response.Dispose();
            throw new HttpRequestException("NGS playback request failed (HTTP "+status+").");
        }
        static async Task CopyBounded(HttpContent content,Stream target,long max,CancellationToken token)
        {
            if(content.Headers.ContentLength is long declared&&declared>max)
                throw new InvalidDataException("NGS response exceeds its expected byte count.");
            using var source=await content.ReadAsStreamAsync().ConfigureAwait(false);
            var buffer=new byte[BufferSize];
            long total=0;
            int count;
            while((count=await source.ReadAsync(buffer,0,buffer.Length,token).ConfigureAwait(false))!=0)
            {
                if((total+=count)>max)throw new InvalidDataException("NGS response exceeds its expected byte count.");
                await target.WriteAsync(buffer,0,count,token).ConfigureAwait(false);
            }
        }
        static void CheckIdentity(string root,Index index)
        {
            var data=JsonUtility.FromJson<Identity>(File.ReadAllText(ProductionAssemblyLayout.CheckedFile(root,"assembly-package.json")));
            var route=JsonUtility.FromJson<Route>(File.ReadAllText(ProductionAssemblyLayout.CheckedFile(root,"Map/route.json")));
            if(data==null||data.schemaVersion!=ProductionAssemblyLayout.PackageSchema||data.revision!=index.revision||data.assemblyId!=index.assemblyId||
               route?.start==null||route.start.revision!=index.revision||route.start.officialRequestId!=index.officialRequestId)
                throw new InvalidDataException("NGS playback content does not match its published assembly revision.");
        }
        /// <summary>Always requests the latest published manifest. The cache is only reused for verified digest matches.</summary>
        /// <param name="bearer">Optional read session token supplied by the calling application. Never serialized or logged.</param>
        public static async Task<string> PrepareAsync(string serviceBase,string projectId,string assemblyId,string cacheRoot,
            string bearer=null,CancellationToken cancellationToken=default)
        {
            var endpoint=Endpoint(serviceBase,projectId,assemblyId);
            if(string.IsNullOrWhiteSpace(cacheRoot))throw new ArgumentException("A private playback cache directory is required.");
            cacheRoot=Path.GetFullPath(cacheRoot);
            Directory.CreateDirectory(cacheRoot);
            if((File.GetAttributes(cacheRoot)&FileAttributes.ReparsePoint)!=0)throw new InvalidDataException("Playback cache cannot be a symbolic link.");
            var bootstrap=endpoint.IsLoopback&&string.IsNullOrWhiteSpace(bearer);
            using var client=new HttpClient(new HttpClientHandler{
                AllowAutoRedirect=false,UseCookies=bootstrap,CookieContainer=new CookieContainer(),UseProxy=!endpoint.IsLoopback
            });
            if(bootstrap)
            {
                var sessionEndpoint=new Uri(endpoint,"/__npcgen_session");
                using var auth=await Request(client,sessionEndpoint,null,cancellationToken).ConfigureAwait(false);
                if(auth.Content.Headers.ContentType?.MediaType!="application/json")
                    throw new InvalidDataException("Local NGS session returned invalid metadata.");
                using var authBody=new MemoryStream();
                await CopyBounded(auth.Content,authBody,64*1024,cancellationToken).ConfigureAwait(false);
                var session=JsonUtility.FromJson<LocalSession>(Encoding.UTF8.GetString(authBody.ToArray()));
                if(session?.state!="authenticated")throw new InvalidOperationException("Local NGS authentication is required.");
            }
            byte[] json;
            using(var response=await Request(client,endpoint,bearer,cancellationToken).ConfigureAwait(false))
            using(var buffer=new MemoryStream())
            {
                await CopyBounded(response.Content,buffer,16*1024*1024,cancellationToken).ConfigureAwait(false);
                json=buffer.ToArray();
            }
            var index=JsonUtility.FromJson<Index>(Encoding.UTF8.GetString(json));
            if(index==null||index.assemblyId!=assemblyId||index.revision<1||!Id.IsMatch(index.officialRequestId??""))
                throw new InvalidDataException("NGS playback metadata does not match the requested assembly.");
            AssemblyStartupCache.ValidateIndex(index.manifest,true);
            foreach(var digest in index.manifest.files.GroupBy(f=>f.sha256,StringComparer.Ordinal))
                if(digest.Select(f=>f.bytes).Distinct().Count()!=1)throw new InvalidDataException("One playback digest has conflicting sizes.");
            var manifest=JsonUtility.ToJson(index.manifest);
            var origin=Sha(Encoding.UTF8.GetBytes(endpoint.AbsoluteUri));
            var folder="published/"+origin+"/r"+index.revision+"-"+Sha(Encoding.UTF8.GetBytes(index.officialRequestId+"\n"+manifest));
            var final=ProductionAssemblyLayout.CheckedFile(cacheRoot,folder);
            if(Directory.Exists(final))
            {
                if(File.ReadAllText(ProductionAssemblyLayout.CheckedFile(final,"preload-manifest.json"))!=manifest)
                    throw new InvalidDataException("Installed NGS manifest differs from the published manifest.");
                foreach(var item in index.manifest.files)
                {
                    cancellationToken.ThrowIfCancellationRequested();
                    if(!ValidFile(ProductionAssemblyLayout.CheckedFile(final,item.path),item))
                        throw new InvalidDataException("Installed NGS resource failed verification: "+item.path);
                }
                CheckIdentity(final,index);
                return final;
            }
            Directory.CreateDirectory(Path.GetDirectoryName(final));
            Directory.CreateDirectory(ProductionAssemblyLayout.CheckedFile(cacheRoot,"blobs"));
            var stage=final+".staging-"+Guid.NewGuid().ToString("N");
            Directory.CreateDirectory(stage);
            try
            {
                foreach(var item in index.manifest.files)
                {
                    cancellationToken.ThrowIfCancellationRequested();
                    var blob=ProductionAssemblyLayout.CheckedFile(cacheRoot,"blobs/"+item.sha256);
                    if(!ValidFile(blob,item))
                    {
                        var temporary=blob+".download-"+Guid.NewGuid().ToString("N");
                        try
                        {
                            var uri=new Uri(endpoint.AbsoluteUri+"&revision="+index.revision+"&asset="+item.sha256);
                            using(var response=await Request(client,uri,bearer,cancellationToken).ConfigureAwait(false))
                            using(var output=new FileStream(temporary,FileMode.CreateNew,FileAccess.Write,FileShare.None,BufferSize,true))
                                await CopyBounded(response.Content,output,item.bytes,cancellationToken).ConfigureAwait(false);
                            if(!ValidFile(temporary,item))throw new InvalidDataException("Downloaded NGS resource failed verification: "+item.path);
                            if(File.Exists(blob)&&!ValidFile(blob,item))
                                File.Move(blob,blob+".invalid-"+Guid.NewGuid().ToString("N"));
                            try { File.Move(temporary,blob); }
                            catch(IOException) when(ValidFile(blob,item)) { /* Verified concurrent cache writer. */ }
                        }
                        finally { if(File.Exists(temporary))File.Delete(temporary); }
                    }
                    var destination=ProductionAssemblyLayout.CheckedFile(stage,item.path);
                    Directory.CreateDirectory(Path.GetDirectoryName(destination));
                    File.Copy(blob,destination);
                }
                File.WriteAllText(ProductionAssemblyLayout.CheckedFile(stage,"preload-manifest.json"),manifest,Encoding.UTF8);
                CheckIdentity(stage,index);
                cancellationToken.ThrowIfCancellationRequested();
                try { Directory.Move(stage,final); }
                catch(IOException) when(Directory.Exists(final))
                {
                    // Another Play invocation installed the exact same manifest concurrently.
                    if(File.ReadAllText(ProductionAssemblyLayout.CheckedFile(final,"preload-manifest.json"))!=manifest||
                        index.manifest.files.Any(item=>!ValidFile(ProductionAssemblyLayout.CheckedFile(final,item.path),item)))
                        throw;
                    CheckIdentity(final,index);
                }
                return final;
            }
            finally { if(Directory.Exists(stage))Directory.Delete(stage,true); }
        }
    }
}
