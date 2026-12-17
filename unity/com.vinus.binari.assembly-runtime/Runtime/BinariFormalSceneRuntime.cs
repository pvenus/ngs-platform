using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using UnityEngine;

namespace Vinus.Binari.Runtime.Internal
{
    public sealed partial class BinariPublishedBillboardRoute
    {
        AdventurePlayContent.SceneAction formalAction;
        string formalActionMap,formalActionState;
        double formalActionStarted;
        double formalBillboardHoldStarted=-1;
        float formalFadeFrom;
        bool formalAligned;
        GameObject formalTriggerMarker;
        string formalTriggerMarkerId;
        AdventurePlayContent.SceneAction FormalDialogue=>formalAction?.type=="play-dialogue"?formalAction:null;

        void EnterFormalScene(double now,string warpId,string destination)
        {
            if(!sceneMachines.TryGetValue(mapId,out var scene))return;
            var pending=new Queue<PropSignal>();
            var progress=sceneProgress[mapId];
            var arrival=string.IsNullOrEmpty(warpId)?null:scene.transitions.FirstOrDefault(
                e=>e.from==progress.phase&&e.onWarpArrival==warpId);
            var next=destination??arrival?.to??progress.phase;
            if(!progress.entered)
            {
                // Do not enqueue a map's initial state when arrival names a later state.
                progress.entered=true;
                progress.phase=next;
                ApplyPropScopeBoundaries(mapId,next);
                SelectStatePlayer();
                foreach(var action in scene.Actions(next)?.onEnter??Array.Empty<AdventurePlayContent.SceneAction>())
                    sceneActions.Enqueue(action);
                PublishScenePhase(mapId,next,pending);
                Debug.Log($"BINARI_SCENE_STATE {mapId}: (entry) -> {next}");
            }
            else if(next!=progress.phase)ChangeScenePhase(mapId,next,"arrival="+warpId,pending);
            DrainPropSignals(pending,now);
        }

        bool StartFormalSceneAction(AdventurePlayContent.SceneAction action,double now)
        {
            formalAction=action;formalActionMap=mapId;formalActionState=GetSceneState(mapId);
            formalActionStarted=now;formalFadeFrom=fade;formalAligned=false;
            if(action.type=="warp"||action.type=="cinematic")return false; // Reuse the common runtime effect.
            if(action.type=="play-dialogue")
            {
                var group=IntroDialogueGroup;
                if(!(group?.lineIds?.Length>0))
                    throw new InvalidDataException("No dialogue lines for "+action.dialogueId+"/"+action.groupId);
                introLineCursor=0;formalBillboardHoldStarted=-1;
                introReveal.Begin(IntroText,now);
            }
            return true;
        }

        void CompleteFormalAction(double now)
        {
            if(formalAction==null)return;
            var actionId=formalAction.actionId;
            var sourceMap=formalActionMap;
            var sourceState=formalActionState;
            formalAction=null;formalActionMap=formalActionState=null;
            Debug.Log($"BINARI_SCENE_ACTION_COMPLETED {sourceMap}/{sourceState}/{actionId}");
            if(sceneActions.Count==0&&mapId==sourceMap&&GetSceneState(mapId)==sourceState&&
               TryFormalTransition(e=>e.onActionCompleted==actionId,"action-completed="+actionId,now))return;
            StartNextSceneAction(now);
        }

        bool TryFormalTransition(Func<AdventurePlayContent.SceneEdge,bool> predicate,string reason,double now)
        {
            if(!sceneMachines.TryGetValue(mapId,out var scene))return false;
            var current=GetSceneState(mapId);
            var edge=scene.transitions.FirstOrDefault(e=>e.from==current&&predicate(e));
            if(edge==null)return false;
            var pending=new Queue<PropSignal>();
            ChangeScenePhase(mapId,edge.to,reason,pending);
            DrainPropSignals(pending,now);
            return true;
        }

        bool FormalTriggerInReach(AdventurePlayContent.SelfPortal trigger)
        {
            var point=trigger.point;
            return (ActorFootPixels()-new Vector2(W*point.x/1000f,H*point.y/1000f)).sqrMagnitude<=
                Mathf.Pow(trigger.range*W/2560f,2);
        }

        void ShowFormalTrigger(AdventurePlayContent.SelfPortal trigger)
        {
            if(formalTriggerMarker&&formalTriggerMarkerId==trigger?.id&&formalTriggerMarker.transform.parent==currentMap)return;
            if(formalTriggerMarker)Release(formalTriggerMarker);
            formalTriggerMarkerId=trigger?.id;formalTriggerMarker=null;
            if(trigger==null)return;
            var mark=Child("Scene interaction · "+trigger.id,currentMap);
            formalTriggerMarker=mark.gameObject;
            mark.position=Ground(W*trigger.point.x/1000f,H*trigger.point.y/1000f)+Vector3.up*.065f;
            var ring=mark.gameObject.AddComponent<LineRenderer>();
            ring.useWorldSpace=false;ring.loop=true;ring.positionCount=32;ring.widthMultiplier=.035f;
            ring.sharedMaterial=MaterialFor(null,new Color(1f,.81f,.47f,.95f));ring.sortingOrder=-17400;
            for(var i=0;i<ring.positionCount;i++)
            {
                var a=i*Mathf.PI*2f/ring.positionCount;
                ring.SetPosition(i,new Vector3(.30f*Mathf.Cos(a),0f,.24f*Mathf.Sin(a)));
            }
        }

        bool TickFormalScene(double now)
        {
            if(formalAction is { } action)
            {
                ShowFormalTrigger(null);
                var elapsed=(float)Math.Max(0, now-formalActionStarted);
                switch(action.type)
                {
                    case "fade-out":
                    case "fade-in":
                        fade=Mathf.Lerp(formalFadeFrom,action.type=="fade-out"?1f:0f,Ease(elapsed/action.durationSeconds));
                        if(elapsed>=action.durationSeconds)CompleteFormalAction(now);
                        return true;
                    case "walk":
                        var heading=AdventurePlayContent.SceneAction.FormalHeading(action.direction);
                        var dt=Mathf.Min(Time.unscaledDeltaTime,MaxInputDelta);
                        MovePlayer(heading.Contains("e")?1f:heading.Contains("w")?-1f:0f,
                                   heading.Contains("n")?1f:heading.Contains("s")?-1f:0f,
                                   Mathf.Max(0,Mathf.Min(dt,action.durationSeconds-Mathf.Max(0,elapsed-dt)))*action.speedScale,false);
                        if(elapsed>=action.durationSeconds){MovePlayer(0,0,0,false);CompleteFormalAction(now);}
                        return true;
                    case "align":
                    case "self-warp":
                        var outSeconds=action.warpFadeOutSeconds;
                        var inSeconds=action.fadeInSeconds;
                        if(!formalAligned)
                        {
                            fade=Mathf.Lerp(formalFadeFrom,1f,outSeconds<=0f?1f:Ease(elapsed/outSeconds));
                            if(elapsed<outSeconds)return true;
                            if(action.type=="align")
                            {
                                var arrival=snapshot.FindWarp(mapId,action.warpId).arrival;
                                FormalAlign(Ground(W*arrival.x/1000f,H*arrival.y/1000f),arrival.direction);
                            }
                            else
                            {
                                var portal=adventure.FindSelfPortal(mapId,action.selfPortalId);
                                var point=portal.arrivalPoint??portal.point;
                                FormalAlign(Ground(W*point.x/1000f,H*point.y/1000f),portal.arrivalDirection);
                            }
                            formalAligned=true;
                            return true;
                        }
                        fade=1f-(inSeconds<=0f?1f:Ease((elapsed-outSeconds)/inSeconds));
                        if(elapsed>=outSeconds+inSeconds)CompleteFormalAction(now);
                        return true;
                    case "play-dialogue":
                        introReveal.Tick(now);
                        var advance=Input.GetKeyDown(DialogueAdvanceKey);
                        if(formalBillboardHoldStarted<0&&introReveal.Complete)formalBillboardHoldStarted=now;
                        var timed=action.IsBillboard&&action.holdSeconds>0f&&formalBillboardHoldStarted>=0&&
                            now-formalBillboardHoldStarted>=action.holdSeconds;
                        var lineBefore=introLineCursor;
                        if(FinishIntroBlock(now,advance||timed))
                        {
                            CompleteFormalAction(now);
                            return true;
                        }
                        if(lineBefore!=introLineCursor)formalBillboardHoldStarted=-1;
                        if(!popup&&!SceneMovementLocked)
                        {
                            var x=(Input.GetKey(KeyCode.D)||Input.GetKey(KeyCode.RightArrow)?1f:0f)-
                                (Input.GetKey(KeyCode.A)||Input.GetKey(KeyCode.LeftArrow)?1f:0f);
                            var z=(Input.GetKey(KeyCode.W)||Input.GetKey(KeyCode.UpArrow)?1f:0f)-
                                (Input.GetKey(KeyCode.S)||Input.GetKey(KeyCode.DownArrow)?1f:0f);
                            MovePlayer(x,z,Time.deltaTime,false);
                        }
                        return true; // Keep an existing inspection popup visible, but do not route dialogue input into it.
                    default:
                        return true;
                }
            }
            if(popup||pendingPropInspection!=null||!sceneMachines.TryGetValue(mapId,out var scene))return false;
            var state=GetSceneState(mapId);
            var progress=sceneProgress[mapId];
            if(TryFormalTransition(e=>e.automatic||e.Conditions.Any()&&e.Conditions.All(
                c=>progress.props.GetValueOrDefault(c.propId)==c.stateId),"condition-satisfied",now))return true;
            var eligible=scene.transitions.Where(e=>e.from==state);
            var interact=eligible.Where(e=>e.HasSelfPortalUse).Select(e=>adventure.FindSelfPortal(mapId,e.onSelfPortalUsed)).ToArray();
            ShowFormalTrigger(interact.FirstOrDefault(t=>t!=null));
            if(Input.GetKeyDown(InteractionKey))
                foreach(var t in interact)
                    if(t!=null&&FormalTriggerInReach(t)&&TryFormalTransition(e=>e.onSelfPortalUsed==t.id,"event-interacted="+t.id,now))
                        return true;
            foreach(var zone in eligible.Where(e=>!string.IsNullOrEmpty(e.onZoneEntered)))
            {
                var target=adventure.FindSelfPortal(mapId,zone.onZoneEntered);
                if(target!=null&&FormalTriggerInReach(target)&&TryFormalTransition(e=>ReferenceEquals(e,zone),"zone-entered="+target.id,now))
                    return true;
            }
            return false;
        }

        void FormalAlign(Vector3 at,string facing)
        {
            player.enabled=false;
            try{player.transform.position=at+Vector3.up*.035f;}
            finally{player.enabled=true;}
            Physics.SyncTransforms();
            direction=facing;animTime=0f;
            ApplyDepthSprite();UpdatePropDrawOrder();UpdateActor("idle",direction,0);
        }
    }
}
