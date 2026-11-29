using System;
using UnityEngine;

namespace Ngs.Unity.Title
{
    // One-shot UI audio is independent of the title BGM and survives a scene change.
    internal sealed class NgsTitleClickSound : MonoBehaviour
    {
        AudioSource source;
        Action after;
        double start,deadline;

        internal static bool TryPlay(AudioClip clip,float volume,Action after=null)
        {
            if(clip==null||clip.length<=0||!(volume>0))return false;
            var host=new GameObject("NGS Title Button Sound",typeof(AudioSource));
            DontDestroyOnLoad(host);
            var cue=host.AddComponent<NgsTitleClickSound>();
            cue.source=host.GetComponent<AudioSource>();
            cue.source.playOnAwake=false;
            cue.source.spatialBlend=0;
            cue.source.ignoreListenerPause=true;
            cue.source.volume=Mathf.Clamp01(volume);
            cue.source.clip=clip;
            cue.after=after;
            cue.start=Time.realtimeSinceStartupAsDouble;
            cue.deadline=cue.start+clip.length+.25;
            cue.source.Play();
            return true;
        }

        void Update()
        {
            var now=Time.realtimeSinceStartupAsDouble;
            if(now<deadline&&(source.isPlaying||now-start<.1))return;
            var done=after;after=null;
            Destroy(gameObject);
            done?.Invoke();
        }
    }
}
