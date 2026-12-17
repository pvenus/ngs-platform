using System;
using System.Collections.Generic;
using System.Linq;

namespace Vinus.Binari.Runtime.Internal
{
    [Serializable] public class ClothMarketData
    {
        public InspectionPuzzlePlan inspection;
        public string entry, mapFolder, clothImage;
        public int coins;
        public ClothSceneState[] sceneStates;
        public ClothReactionState[] reactionStates;
        public ClothProp[] props;
    }
    [Serializable] public class ClothSceneState
    {
        public string id, next;
        public string[] required;
        public ClothPropStateRequirement[] requiredPropStates;
        public ClothDialogueCue onEnter;
    }
    [Serializable] public class ClothPropStateRequirement
    {
        public string propId, state;
    }
    [Serializable] public class ClothReactionState
    {
        public string id, scene, propId, propState;
        public ClothDialogueCue onEnter;
        public string notice;
        public float noticeSeconds;
    }
    [Serializable] public class ClothDialogueCue
    {
        public string dialogueId, groupId, presentation, overlay;
    }
    [Serializable] public class ClothProp
    {
        public string id, label, description, color, material, disableOnSceneState;
        public ClothPuzzle[] puzzles;
        public ClothPlacement placement;
        public ClothImages images;
    }
    [Serializable] public class ClothImages
    {
        public string main,detail,placement;
    }
    [Serializable] public class ClothPlacement
    {
        public float x,y,width,height;
    }
    [Serializable] public class ClothPuzzle
    {
        public string id, scene, type, nextPuzzle, onEnterPropState, onRejectPropState, onOfferPropState, onPurchasePropState;
        public float distance, minRubSeconds;
        public int regularPrice, salePrice;
        public bool completesProp;
    }
    public sealed class SwaddleMarketFlow
    {
        public ClothMarketData Data { get; }
        public ClothSceneState Scene { get; private set; }
        public ClothProp Prop { get; private set; }
        public ClothPuzzle Puzzle { get; private set; }
        public bool Popup => Prop != null;
        public bool InDialogue => dialogueIds != null;
        public string PropState { get; private set; }
        public string ReactionState { get; private set; }
        public string SceneStateId => ReactionState ?? Scene.id;
        internal AdventurePlayContent.DialogueLine CurrentLine => InDialogue?book.LineAt(cue.dialogueId,dialogueIds[dialogueIndex]):null;
        internal AdventurePlayContent.Role Speaker => CurrentLine==null?null:book.RoleFor(CurrentLine);
        internal AdventurePlayContent.Portrait Portrait => CurrentLine==null?null:book.DefaultPortraitFor(CurrentLine);
        public bool CanRub => Puzzle?.type == "rub" && !InDialogue;
        RubbingSettings RubSettings=>RubbingSettings.Distance(Puzzle.distance,Data.inspection?.rubbing?.Duration(Puzzle.minRubSeconds)??Puzzle.minRubSeconds,
            Data.inspection?.rubbing?.FreePointer==true?RubInput.FreePointer:RubInput.Pressed);
        public float Progress => CanRub ? rubbing.Progress(RubSettings) : 0;
        public string Line => CurrentLine?.text;
        public int Coins { get; private set; }
        public string Notice { get; private set; }
        public float NoticeSeconds { get; private set; }
        public bool CanBuy => !InDialogue && Notice==null && Prop!=null &&
            (Puzzle?.type=="offer" ||
             (Puzzle?.type=="rub"||Puzzle?.type=="browse")&&!string.IsNullOrEmpty(Puzzle.onRejectPropState));
        public bool CanPutDown => Popup && Puzzle?.type!="offer";
        public bool IsPropCompleted(string id) => completedProps.Contains(id);
        public bool IsPropDisabled(string id) => disabledProps.Contains(id);
        public bool HasReachedPropState(string propId,string state) =>
            reachedPropStates.TryGetValue(propId,out var states)&&states.Contains(state);

        readonly HashSet<string> completedProps = new(StringComparer.Ordinal);
        readonly HashSet<string> disabledProps = new(StringComparer.Ordinal);
        readonly HashSet<string> completed = new(StringComparer.Ordinal);
        readonly Dictionary<string,HashSet<string>> reachedPropStates = new(StringComparer.Ordinal);
        readonly AdventurePlayContent.DialogueBook book;
        ClothDialogueCue cue;
        string[] dialogueIds;
        int dialogueIndex;
        Action onDialogueEnd;
        Action onNoticeEnd;
        readonly RubbingPuzzle rubbing=new();
        readonly InspectionButtonDimming buttonDimming=new();
        readonly Dictionary<string,string> buttonPropStates=new(StringComparer.Ordinal);
        internal bool IsButtonDimmed(string prop,int index,string button)=>buttonDimming.IsDimmed(prop,index,button);
        void EmitButtonState(string type,string prop,string state)=>buttonDimming.Enter(Data.inspection?.buttons,type,prop,state);

        internal SwaddleMarketFlow(ClothMarketData data,AdventurePlayContent.DialogueBook book)
        {
            Data = data;
            this.book = book;
            Validate();
            Coins = data.coins;
            Enter(data.entry);
        }
        void Validate()
        {
            if (Data?.props == null || Data.sceneStates == null || Data.props.Length == 0 ||
                Data.sceneStates.Select(s => s.id).Distinct().Count() != Data.sceneStates.Length ||
                Data.props.Select(p => p.id).Distinct().Count() != Data.props.Length)
                throw new ArgumentException("Invalid scene or prop list");
            var scenes = new HashSet<string>(Data.sceneStates.Select(s => s.id));
            if (!scenes.Contains(Data.entry)) throw new ArgumentException("Missing entry scene");
            var puzzles = new HashSet<string>(StringComparer.Ordinal);
            foreach (var prop in Data.props)
            {
                if(!string.IsNullOrEmpty(prop.disableOnSceneState)&&!scenes.Contains(prop.disableOnSceneState))
                    throw new ArgumentException("Unknown prop deactivation scene "+prop.id);
                var pos = prop.placement;
                if (prop.puzzles == null || pos == null ||
                    !(pos.x > 0 && pos.x < 1 && pos.y > 0 && pos.y < 1 && pos.width > 0 && pos.width < 1 && pos.height > 0 && pos.height < 1))
                    throw new ArgumentException("Invalid prop " + prop.id);
                foreach (var node in prop.puzzles)
                {
                    if (string.IsNullOrEmpty(node.id) || !puzzles.Add(node.id) || !scenes.Contains(node.scene) ||
                        !new[] {"event","browse","rub","put-down","offer"}.Contains(node.type) ||
                        node.type == "rub" && (!PositiveFinite(node.distance) || !PositiveFinite(node.minRubSeconds) ||
                            string.IsNullOrEmpty(node.nextPuzzle)) ||
                        node.type == "offer" && (string.IsNullOrEmpty(node.onOfferPropState) ||
                            !(node.salePrice > 0 && node.salePrice <= Data.coins && node.regularPrice > Data.coins)))
                        throw new ArgumentException("Invalid puzzle " + node.id);
                    var seen = new HashSet<string>{node.id};
                    for (var link = node.nextPuzzle; !string.IsNullOrEmpty(link);)
                    {
                        if (!seen.Add(link)) throw new ArgumentException("Puzzle chain contains a cycle");
                        var target = prop.puzzles.SingleOrDefault(n => n.id == link && n.scene == node.scene);
                        if (target == null) throw new ArgumentException("Invalid linked puzzle " + link);
                        link = target.nextPuzzle;
                    }
                }
                foreach (var group in prop.puzzles.GroupBy(n => n.scene))
                    if (group.Count(n => !group.Any(other => other.nextPuzzle == n.id)) != 1)
                        throw new ArgumentException("Each prop/scene needs one puzzle entry");
            }
            foreach (var scene in Data.sceneStates)
            {
                ValidateCue(scene.onEnter,"world");
                var members=scene.requiredPropStates??Array.Empty<ClothPropStateRequirement>();
                if(members.GroupBy(q=>q.propId).Any(g=>g.Count()>1))
                    throw new ArgumentException("Duplicate transition prop for "+scene.id);
                if ((!string.IsNullOrEmpty(scene.next) && !scenes.Contains(scene.next)) ||
                    (scene.required ?? Array.Empty<string>()).Any(id => !Data.props.SelectMany(p => p.puzzles).Any(p => p.id == id && p.scene == scene.id)) ||
                    (scene.requiredPropStates ?? Array.Empty<ClothPropStateRequirement>()).Any(q =>
                        !Data.reactionStates.Any(r=>r.scene==scene.id&&r.propId==q.propId&&r.propState==q.state)))
                    throw new ArgumentException("Invalid scene transition " + scene.id);
            }
            foreach(var r in Data.reactionStates)
            {
                if(!scenes.Contains(r.scene)||!Data.props.Any(p=>p.id==r.propId)||
                   Data.reactionStates.Count(x=>x.scene==r.scene&&x.propId==r.propId&&x.propState==r.propState)!=1)
                    throw new ArgumentException("Invalid prop reaction state "+r.id);
                ValidateCue(r.onEnter,"keep-detail");
                if(!string.IsNullOrEmpty(r.notice)&&!PositiveFinite(r.noticeSeconds))
                    throw new ArgumentException("Invalid notice duration "+r.id);
            }
            foreach(var prop in Data.props)
                foreach(var node in prop.puzzles)
                    foreach(var state in new[]{node.onEnterPropState,node.onRejectPropState,node.onOfferPropState,node.onPurchasePropState})
                        if(!string.IsNullOrEmpty(state)&&!Data.reactionStates.Any(r=>r.scene==node.scene&&r.propId==prop.id&&r.propState==state))
                            throw new ArgumentException("Unbound prop state "+prop.id+"/"+state);
        }
        static bool HasCue(ClothDialogueCue c)=>c!=null&&
            (!string.IsNullOrEmpty(c.dialogueId)||!string.IsNullOrEmpty(c.groupId)||
             !string.IsNullOrEmpty(c.presentation)||!string.IsNullOrEmpty(c.overlay));
        void ValidateCue(ClothDialogueCue next,string overlay)
        {
            if(!HasCue(next))return;
            if(next.presentation!="portrait"||next.overlay!=overlay)throw new ArgumentException("Invalid dialogue overlay");
            book.GroupFor(next.dialogueId,next.groupId);
        }
        void PlayCue(ClothDialogueCue next,Action callback=null)
        {
            if(!HasCue(next)){callback?.Invoke();return;}
            cue=next;dialogueIds=book.GroupFor(cue.dialogueId,cue.groupId).lineIds;dialogueIndex=0;onDialogueEnd=callback;
        }
        internal bool CanApplyButtonState(string state)=>Popup&&!InDialogue&&Notice==null&&!string.IsNullOrWhiteSpace(state);
        internal bool ApplyButtonState(string state)
        {
            if(!CanApplyButtonState(state))return false;
            ChangePropState(state);return true;
        }
        void ChangePropState(string state,Action callback=null)
        {
            if(string.IsNullOrEmpty(state)){callback?.Invoke();return;}
            // The prop emits a state change. The scene selects a reaction state and owns its dialogue cue.
            if(Data.inspection?.buttons!=null&&(!buttonPropStates.TryGetValue(Prop.id,out var previous)||previous!=state))
            {
                buttonPropStates[Prop.id]=state;
                EmitButtonState("prop-state-entered",Prop.id,state);
            }
            PropState=state;
            if(!reachedPropStates.TryGetValue(Prop.id,out var states))
                reachedPropStates.Add(Prop.id,states=new HashSet<string>(StringComparer.Ordinal));
            states.Add(state);
            var reaction=Data.reactionStates.SingleOrDefault(r=>r.scene==Scene.id&&r.propId==Prop.id&&r.propState==PropState);
            ReactionState=reaction?.id;
            if(reaction==null){callback?.Invoke();TryAdvance();return;}
            PlayCue(reaction.onEnter,()=>
            {
                if(string.IsNullOrEmpty(reaction.notice)){callback?.Invoke();TryAdvance();return;}
                Notice=reaction.notice;NoticeSeconds=reaction.noticeSeconds;onNoticeEnd=callback;
            });
        }
        void Enter(string id)
        {
            var previous=Scene?.id;
            Scene=Data.sceneStates.Single(s=>s.id==id);
            if(previous!=id)EmitButtonState("scene-state-entered",null,id);
            foreach(var prop in Data.props)
                if(prop.disableOnSceneState==id)disabledProps.Add(prop.id);
            PlayCue(Scene.onEnter,()=>
            {
                if(HasCue(Scene.onEnter))TryAdvance(true);
            });
        }
        public void AdvanceLine()
        {
            if(!InDialogue||++dialogueIndex<dialogueIds.Length)return;
            var done=onDialogueEnd;dialogueIds=null;cue=null;onDialogueEnd=null;
            done?.Invoke();
        }
        public void FinishNotice()
        {
            if(Notice==null)return;
            var done=onNoticeEnd;
            Notice=null;NoticeSeconds=0;onNoticeEnd=null;
            done?.Invoke();
        }
        public ClothPuzzle Offered(string propId)
        {
            if(IsPropDisabled(propId))return null;
            var list = Data.props.FirstOrDefault(p => p.id == propId)?.puzzles
                .Where(p => p.scene == Scene.id).ToArray() ?? Array.Empty<ClothPuzzle>();
            var node=list.SingleOrDefault(p=>!list.Any(n=>n.nextPuzzle==p.id));
            while(node!=null&&completed.Contains(node.id))
                node=string.IsNullOrEmpty(node.nextPuzzle)?null:list.Single(n=>n.id==node.nextPuzzle);
            return node;
        }
        bool CanReinspect(string propId)
        {
            if(!completedProps.Contains(propId))return false;
            var rows=Data.props.FirstOrDefault(p=>p.id==propId)?.puzzles;
            return rows!=null&&!rows.Any(p=>p.type=="offer"&&p.completesProp&&completed.Contains(p.id))&&
                rows.Any(p=>p.type=="put-down"&&p.completesProp&&string.IsNullOrEmpty(p.nextPuzzle)&&completed.Contains(p.id));
        }
        public bool CanInteract(string propId) => !IsPropDisabled(propId) &&
            (Offered(propId)!=null||CanReinspect(propId));
        public bool Interact(string propId)
        {
            if (Popup || InDialogue || !CanInteract(propId)) return false;
            var p = Offered(propId);
            if (p?.type == "event") { Complete(p); return true; }
            Prop = Data.props.Single(x => x.id == propId);
            Puzzle = p; rubbing.Reset();
            if(buttonPropStates.TryGetValue(propId,out var state))PropState=state;
            return true;
        }
        void CloseDetail()
        {
            Prop=null; Puzzle=null; PropState=null; ReactionState=null;
            dialogueIds=null;cue=null;onDialogueEnd=null;Notice=null;NoticeSeconds=0;onNoticeEnd=null;rubbing.Reset();
        }
        void Complete(ClothPuzzle p)
        {
            completed.Add(p.id);
            if (p.completesProp && Prop != null) completedProps.Add(Prop.id);
            if (Prop != null && !string.IsNullOrEmpty(p.nextPuzzle))
            {
                Puzzle = Prop.puzzles.Single(x => x.id == p.nextPuzzle);
                ChangePropState(Puzzle.onEnterPropState);
                return;
            }
            CloseDetail();
            TryAdvance();
        }
        void TryAdvance(bool afterSceneDialogue=false)
        {
            var required=Scene.required??Array.Empty<string>();
            var propConditions=Scene.requiredPropStates??Array.Empty<ClothPropStateRequirement>();
            if(InDialogue||Notice!=null||string.IsNullOrEmpty(Scene.next)||
                (!afterSceneDialogue&&required.Length==0&&propConditions.Length==0)||
                !required.All(completed.Contains)||
                propConditions.Count(q=>HasReachedPropState(q.propId,q.state))!=propConditions.Length)return;
            Enter(Scene.next);
            // Keep the current inspection open. If the new scene has a prop action, switch to it.
            ReactionState=null;
            if(Prop!=null&&Offered(Prop.id) is ClothPuzzle next)Puzzle=next;
        }
        static bool PositiveFinite(float value) => value > 0 && !float.IsInfinity(value);
        public bool Rub(float amount, double seconds)
        {
            return Rub(amount,seconds,true);
        }
        internal bool Rub(float amount,double seconds,bool pressed)
        {
            if (!CanRub || !rubbing.Sample(RubSettings,pressed,true,amount,seconds))return false;
            if(rubbing.Finished==RubFinished.ReturnToDetail&&Progress>=1)Complete(Puzzle);
            return true;
        }
        public bool Buy()
        {
            if (!CanBuy) return false;
            if(Puzzle.type!="offer")ChangePropState(Puzzle.onRejectPropState);
            else
            {
                var bought=Puzzle;
                if(Coins < bought.salePrice)return false;
                ChangePropState(bought.onOfferPropState,()=>
                {
                    Coins-=bought.salePrice;
                    ChangePropState(bought.onPurchasePropState,()=>Complete(bought));
                });
            }
            return true;
        }
        // Completed puzzle IDs and reached prop states outlive popup ownership.
        // Unlike PutDown this must not complete the next offered puzzle.
        internal bool CloseAfterRubbing()
        {
            if(!Popup||CanRub||InDialogue||Notice!=null)return false;
            CloseDetail();TryAdvance();return true;
        }
        internal bool CloseWithoutAction()
        {
            if(!CanPutDown||InDialogue||Notice!=null)return false;
            CloseDetail();TryAdvance();return true;
        }
        public bool PutDown()
        {
            if (!CanPutDown) return false;
            if (Puzzle?.type == "put-down") Complete(Puzzle);
            else { CloseDetail(); TryAdvance(); }
            return true;
        }
    }
}
