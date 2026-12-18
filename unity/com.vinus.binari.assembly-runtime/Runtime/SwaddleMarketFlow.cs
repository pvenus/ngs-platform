using System;
using System.Collections.Generic;
using System.Linq;

namespace Vinus.Binari.Runtime.Internal
{
    [Serializable] public class ClothMarketData
    {
        public InspectionPuzzlePlan inspection;
        public ClothStateBridge stateBridge;
        public string entry, mapFolder, clothImage;
        public string graphSchema, graphPuzzleId, graphCompletionStateId;
        public ClothSceneTransition[] graphTransitions;
        public int coins;
        public ClothSceneState[] sceneStates;
        public ClothReactionState[] reactionStates;
        public ClothProp[] props;
    }
    [Serializable] public class ClothStateBridge
    {
        public string schemaVersion;
        public ClothPropStateRequirement[] requires;
        public ClothBridgeUnlock unlock;
        public ClothBridgeTransaction transaction;
        public ClothPropStateRequirement complete;
        public bool explicitPreviewRoles;
        public ClothPreviewRole[] previewRoles;
    }
    [Serializable] public class ClothPreviewRole
    {
        public string propId, reactionId;
        public int buttonIndex;
    }
    [Serializable] public class ClothBridgeTransaction
    {
        public int price;
        public string offerState;
    }
    [Serializable] public class ClothBridgeUnlock
    {
        public string propId,nextStateId,buttonState;
        public int buttonIndex;
        public bool allowPreview;
    }
    [Serializable] public class ClothSceneTransition
    {
        public string from, to;
        public ClothSceneTrigger trigger;
    }
    [Serializable] public class ClothSceneTrigger
    {
        public string type, slotId, propId, state, puzzleId, signal;
    }
    [Serializable] public class ClothSceneState
    {
        public string id, next, notice;
        public bool reaction;
        public float noticeSeconds;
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
        public string id, scene, propId, propState, buttonState;
        public int buttonIndex;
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
        public InspectionPuzzlePlan inspection;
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
        readonly Dictionary<string,ClothSceneState> graphStates;
        ClothSceneState legacyScene;
        public ClothSceneState Scene => GraphMode ? graphStates[graphScope.ActiveStateId] : legacyScene;
        public ClothProp Prop { get; private set; }
        public ClothPuzzle Puzzle { get; private set; }
        public bool Popup => Prop != null;
        public bool InDialogue => dialogueIds != null;
        public string PropState { get; private set; }
        public string ReactionState { get; private set; }
        public string SceneStateId => GraphMode ? graphScope.ActiveStateId : ReactionState ?? Scene.id;
        PuzzleSceneScope graphScope;
        internal bool StatefulGraph => Data?.graphSchema == "ngs.market-scene-graph.v3";
        bool CompactGraph => StatefulGraph || Data?.graphSchema == "ngs.market-scene-graph.v2";
        bool GraphMode => CompactGraph || Data?.graphSchema == "ngs.market-scene-graph.v1";
        internal bool EpisodeComplete => GraphMode ? Scene.id==Data.graphCompletionStateId : string.IsNullOrEmpty(Scene.next);
        internal bool EpisodeCompletionSignalEnabled => GraphMode ||
            SharedInspection.Allows(InspectionPuzzleStage.AfterClose,"memory-completed");
        string responseOrigin;
        bool purchasePending;
        internal AdventurePlayContent.DialogueLine CurrentLine => InDialogue?book.LineAt(cue.dialogueId,dialogueIds[dialogueIndex]):null;
        internal AdventurePlayContent.Role Speaker => CurrentLine==null?null:book.RoleFor(CurrentLine);
        internal AdventurePlayContent.Portrait Portrait => CurrentLine==null?null:book.DefaultPortraitFor(CurrentLine);
        ClothStateBridge Bridge=>Data?.stateBridge is { schemaVersion:"ngs.market-state-bridge.v1" } bridge?bridge:null;
        internal InspectionPuzzlePlan SharedInspection=>Data.inspection is { IsExplicit:true } plan?plan:InspectionPuzzlePlan.Market;
        internal InspectionPuzzlePlan Inspection=>Prop?.inspection is { IsExplicit:true } child?child:SharedInspection;
        internal InspectionDetailButton[] ButtonsFor(ClothProp prop)=>prop?.inspection?.buttons??SharedInspection.buttons;
        public bool CanRub => Puzzle?.type == "rub" && !InDialogue&&Inspection.Allows(InspectionPuzzleStage.Focused,"rub");
        RubbingSettings RubSettings=>RubbingSettings.Distance(Puzzle.distance,Inspection.rubbing?.Duration(Puzzle.minRubSeconds)??Puzzle.minRubSeconds,
            Inspection.rubbing?.FreePointer==true?RubInput.FreePointer:RubInput.Pressed).WithTuning(Inspection.rubbing?.progress);
        internal void DecayRub(double seconds){if(CanRub)rubbing.Idle(RubSettings,seconds);}
        public float Progress => CanRub ? rubbing.Progress(RubSettings) : 0;
        public string Line => CurrentLine?.text;
        public int Coins { get; private set; }
        public string Notice { get; private set; }
        public float NoticeSeconds { get; private set; }
        public bool CanBuy=>StatefulGraph?
            ButtonsFor(Prop)?.Any(b=>b.action?.type=="set-button-state"&&CanSetButtonState(b.index))==true:
            Bridge is { } bridge&&(CompactGraph||Scene?.id==Data.entry)?
            ButtonsFor(Prop)?.Any(b=>b.action?.type=="market-buy"&&CanBuyAt(b.index))==true:
            CanBuyAt(Bridge?.unlock?.buttonIndex??0);
        bool BridgePurchaseTarget=>Popup&&Bridge is { } bridge&&
            Prop.id==bridge.unlock.propId&&Scene.id==bridge.unlock.nextStateId;
        PuzzleSceneSignal MarketSignal(string name)=>PuzzleSceneSignal.Puzzle(Data.graphPuzzleId,name);
        PuzzleSceneSignal? PreviewGraphSignal(string propId,int index)
        {
            if(Scene.id!=Data.entry||Bridge is not {} bridge||!bridge.unlock.allowPreview)return null;
            if(propId!=bridge.unlock.propId&&bridge.requires.Any(r=>r.propId==propId&&HasReachedPropState(propId,r.state)))return null;
            var role=bridge.previewRoles?.SingleOrDefault(r=>r.propId==propId&&r.buttonIndex==index);
            if(role==null)return null;
            var signal=PuzzleSceneSignal.Button(role.reactionId);
            return graphScope.Accepts(signal)?signal:null;
        }
        ClothReactionState GraphButtonReaction(string propId,int index,string buttonState=null)
        {
            if(!CompactGraph||Bridge is not { } bridge||!StatefulGraph&&!bridge.unlock.allowPreview)return null;
            // The market controls whether an inspected non-target can still offer a purchase.
            // Authoring the response itself does not authorize a transaction or un-dim a disabled button.
            if(!StatefulGraph&&propId!=bridge.unlock.propId&&bridge.requires.Any(r=>r.propId==propId&&HasReachedPropState(propId,r.state)))return null;
            buttonPropStates.TryGetValue(propId,out var currentState);
            ClothReactionState fallback=null;
            foreach(var row in Data.reactionStates??Array.Empty<ClothReactionState>())
            {
                if(row.scene!=Scene.id||row.propId!=propId||row.buttonIndex!=index||index<=0||StatefulGraph&&row.buttonState!=buttonState)continue;
                if(string.IsNullOrEmpty(row.propState))fallback=row;
                else if(row.propState==currentState)return row;
            }
            return fallback;
        }
        bool PreviewAvailable=>
            (Puzzle?.type=="rub"||Puzzle?.type=="browse")&&!string.IsNullOrEmpty(Puzzle.onRejectPropState);
        ClothReactionState PreviewRoleFor(string propId,int index)
        {
            if(Scene?.id!=Data.entry||Bridge is not { explicitPreviewRoles:true } bridge||!bridge.unlock.allowPreview)return null;
            if(propId!=bridge.unlock.propId&&bridge.requires.Any(r=>r.propId==propId&&HasReachedPropState(propId,r.state)))return null;
            var role=bridge.previewRoles?.SingleOrDefault(r=>r.propId==propId&&r.buttonIndex==index);
            return role==null?null:Data.reactionStates.Single(r=>r.id==role.reactionId);
        }
        internal bool CanBuyAt(int index)
        {
            if(StatefulGraph||InDialogue||Notice!=null||!Popup||purchasePending)return false;
            if(Bridge is not { } bridge)return Puzzle?.type=="offer"||PreviewAvailable;
            if(CompactGraph&&!BridgePurchaseTarget)
                return GraphButtonReaction(Prop.id,index)!=null&&HasPurchaseButton(Prop,index);
            if(Scene.id==Data.entry)
                return bridge.unlock.allowPreview&&(GraphMode?PreviewGraphSignal(Prop.id,index)!=null:
                    bridge.explicitPreviewRoles?PreviewRoleFor(Prop.id,index)!=null:PreviewAvailable)&&HasPurchaseButton(Prop,index);
            return BridgePurchaseTarget&&index==bridge.unlock.buttonIndex&&
                Coins>=bridge.transaction.price&&!HasReachedPropState(Prop.id,bridge.complete.state)&&
                (!GraphMode||graphScope.Accepts(MarketSignal("purchase-requested")));
        }
        bool HasPurchaseButton(ClothProp prop,int index)=>index>0&&
            ButtonsFor(prop)?.Any(b=>b.index==index&&b.action?.type=="market-buy")==true;
        bool DetailIdle=>Popup&&!InDialogue&&Notice==null&&!purchasePending;
        InspectionDetailButton AtIndex(int index)=>ButtonsFor(Prop)?.SingleOrDefault(b=>b.index==index);
        bool Pressable(InspectionDetailButton row)=>DetailIdle&&row!=null&&
            !IsButtonDimmed(Prop.id,row.index,row.id)&&
            (row.visibleWhen?.Matches(Prop.id,PropState,Scene.id,Puzzle?.type)??true)&&
            (row.enabledWhen?.Matches(Prop.id,PropState,Scene.id,Puzzle?.type)??true);
        internal bool CanCloseAt(int index)=>StatefulGraph?
            AtIndex(index) is { action:{ type:"close-detail" } } row&&Pressable(row):CanPutDown;
        public bool CanPutDown => StatefulGraph?
            DetailIdle&&ButtonsFor(Prop)?.Any(b=>b.action?.type=="close-detail"&&Pressable(b))==true:
            DetailIdle&&!BridgePurchaseTarget&&(Bridge!=null||Puzzle?.type!="offer");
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
        readonly InspectionButtonStates buttonStates=new();
        Action restorePurchaseButton;
        internal string ButtonState(string propId,int index)
        {
            var prop=Data.props.SingleOrDefault(p=>p.id==propId);
            var button=prop==null?null:ButtonsFor(prop)?.SingleOrDefault(b=>b.index==index);
            return button==null?null:buttonStates.Get(propId,button);
        }
        readonly Dictionary<string,string> buttonPropStates=new(StringComparer.Ordinal);
        internal bool IsButtonDimmed(string prop,int index,string button)=>buttonDimming.IsDimmed(prop,index,button);
        readonly InspectionDetailButton[] dimRules;
        void EmitButtonState(string type,string prop,string state)=>buttonDimming.Enter(dimRules,type,prop,state);

        internal SwaddleMarketFlow(ClothMarketData data,AdventurePlayContent.DialogueBook book)
        {
            Data = data;
            this.book = book;
            Validate();
            if(GraphMode)graphStates=Data.sceneStates.ToDictionary(state=>state.id,StringComparer.Ordinal);
            dimRules=(SharedInspection.buttons??Array.Empty<InspectionDetailButton>())
                .Concat(Data.props.SelectMany(p=>p.inspection?.buttons??Array.Empty<InspectionDetailButton>())).Distinct().ToArray();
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
            if(!string.IsNullOrEmpty(Data.graphSchema)&&!GraphMode)
                throw new ArgumentException("Unknown market scene graph schema");
            if(GraphMode)ValidateGraph(scenes);
            if(Bridge is { } bridge)
            {
                bool Member(ClothPropStateRequirement m)=>m!=null&&!string.IsNullOrWhiteSpace(m.state)&&Data.props.Any(p=>p.id==m.propId);
                if(bridge.requires==null||bridge.requires.Length==0||!bridge.requires.All(Member)||!Member(bridge.complete)||
                    bridge.unlock==null||bridge.unlock.buttonIndex<=0||!Data.props.Any(p=>p.id==bridge.unlock.propId)||
                    bridge.complete.propId!=bridge.unlock.propId||bridge.transaction==null||
                    bridge.transaction.price<0||string.IsNullOrWhiteSpace(bridge.transaction.offerState)||
                    bridge.transaction.offerState==bridge.complete.state||
                    bridge.unlock.nextStateId==Data.entry||!scenes.Contains(bridge.unlock.nextStateId)||
                    !GraphMode&&(Data.sceneStates.Single(s=>s.id==Data.entry).next!=bridge.unlock.nextStateId||
                    string.IsNullOrEmpty(Data.sceneStates.Single(s=>s.id==bridge.unlock.nextStateId).next)))
                    throw new ArgumentException("Invalid market state bridge");
                if(!CompactGraph&&bridge.explicitPreviewRoles)
                {
                    var slots=bridge.previewRoles??Array.Empty<ClothPreviewRole>();
                    if(slots.Select(r=>(r.propId,r.buttonIndex)).Distinct().Count()!=slots.Length||
                       slots.Any(r=>!Data.props.Any(p=>p.id==r.propId&&
                           ButtonsFor(p)?.Any(b=>b.index==r.buttonIndex&&b.action?.type=="market-buy")==true)||
                           (GraphMode?!Data.graphTransitions.Any(e=>e.trigger.type=="prop-button"&&e.trigger.slotId==r.reactionId):
                               Data.reactionStates?.Any(s=>s.id==r.reactionId&&s.scene==Data.entry&&s.onEnter!=null)!=true)))
                        throw new ArgumentException("Invalid market preview role binding");
                }
            }
            if(StatefulGraph)
            {
                foreach(var prop in Data.props)
                {
                    var rows=ButtonsFor(prop)??Array.Empty<InspectionDetailButton>();
                    if(rows.Any(b=>b.index<=0)||rows.Select(b=>b.index).Distinct().Count()!=rows.Length||
                        rows.Count(b=>b.escape)>1||rows.Any(b=>b.escape&&b.action?.type!="close-detail")||
                        rows.Any(b=>b.action?.type=="set-button-state"&&(string.IsNullOrWhiteSpace(b.initialState)||
                            string.IsNullOrWhiteSpace(b.action.stateId)||b.initialState==b.action.stateId))||
                        rows.Any(b=>b.action?.type=="market-buy"||b.action?.type=="market-put-down"))
                        throw new ArgumentException("Invalid stateful market buttons "+prop.id);
                }
                var unlock=Bridge.unlock;
                if(string.IsNullOrWhiteSpace(unlock.buttonState)||!Data.props.Any(p=>p.id==unlock.propId&&
                    HasStateButton(p,unlock.buttonIndex,unlock.buttonState)))
                    throw new ArgumentException("Invalid stateful purchase button");
            }
            var puzzles = new HashSet<string>(StringComparer.Ordinal);
            foreach (var prop in Data.props)
            {
                if(!string.IsNullOrEmpty(prop.disableOnSceneState)&&!scenes.Contains(prop.disableOnSceneState))
                    throw new ArgumentException("Unknown prop deactivation scene "+prop.id);
                var pos = prop.placement;
                if(prop.puzzles==null)prop.puzzles=Array.Empty<ClothPuzzle>();
                if (pos == null ||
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
                ValidateCue(scene.onEnter,GraphMode&&scene.reaction?"keep-detail":"world");
                if(GraphMode)
                {
                    if(!string.IsNullOrEmpty(scene.notice)&&!PositiveFinite(scene.noticeSeconds))
                        throw new ArgumentException("Invalid scene notice "+scene.id);
                    continue;
                }
                var members=scene.requiredPropStates??Array.Empty<ClothPropStateRequirement>();
                if(members.GroupBy(q=>q.propId).Any(g=>g.Count()>1))
                    throw new ArgumentException("Duplicate transition prop for "+scene.id);
                if ((!string.IsNullOrEmpty(scene.next) && !scenes.Contains(scene.next)) ||
                    (scene.required ?? Array.Empty<string>()).Any(id => !Data.props.SelectMany(p => p.puzzles).Any(p => p.id == id && p.scene == scene.id)) ||
                    (scene.requiredPropStates ?? Array.Empty<ClothPropStateRequirement>()).Any(q =>
                        !Data.reactionStates.Any(r=>r.scene==scene.id&&r.propId==q.propId&&r.propState==q.state)))
                    throw new ArgumentException("Invalid scene transition " + scene.id);
            }
            if(GraphMode)
            {
                if(CompactGraph)ValidateGraphReactions(scenes);
                return;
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
        void ValidateGraphReactions(HashSet<string> scenes)
        {
            var ids=new HashSet<string>(StringComparer.Ordinal);
            var scopes=new HashSet<(string scene,string propId,string state,int index,string buttonState)>();
            foreach(var r in Data.reactionStates??Array.Empty<ClothReactionState>())
            {
                if(r==null||string.IsNullOrWhiteSpace(r.id)||!ids.Add(r.id)||scenes.Contains(r.id)||
                    !scenes.Contains(r.scene)||Data.sceneStates.Any(s=>s.id==r.scene&&s.reaction)||
                    !Data.props.Any(p=>p.id==r.propId)||r.buttonIndex<0||
                    !scopes.Add((r.scene,r.propId,string.IsNullOrEmpty(r.propState)?null:r.propState,r.buttonIndex,r.buttonState))||
                    r.buttonIndex==0&&string.IsNullOrWhiteSpace(r.propState)||
                    r.buttonIndex==0&&!string.IsNullOrEmpty(r.buttonState)||
                    r.buttonIndex>0&&!Data.props.Any(p=>p.id==r.propId&&(StatefulGraph?
                        !string.IsNullOrWhiteSpace(r.buttonState)&&HasStateButton(p,r.buttonIndex,r.buttonState):
                        string.IsNullOrEmpty(r.buttonState)&&HasPurchaseButton(p,r.buttonIndex)))||
                    !HasCue(r.onEnter)&&string.IsNullOrWhiteSpace(r.notice)||
                    !string.IsNullOrWhiteSpace(r.notice)&&!PositiveFinite(r.noticeSeconds))
                    throw new ArgumentException("Invalid scoped market reaction "+r?.id);
                ValidateCue(r.onEnter,"keep-detail");
            }
        }
        bool HasStateButton(ClothProp prop,int index,string state)=>ButtonsFor(prop)?.Any(b=>b.index==index&&
            b.action?.type=="set-button-state"&&b.action.stateId==state)==true;
        void ValidateGraph(HashSet<string> scenes)
        {
            if(Bridge==null||string.IsNullOrWhiteSpace(Data.graphPuzzleId)||
               !scenes.Contains(Data.graphCompletionStateId)||Data.graphCompletionStateId==Data.entry||
               Data.graphTransitions==null||Data.graphTransitions.Length==0)
                throw new ArgumentException("Invalid market scene graph");
            var edges=new List<PuzzleSceneEdge>();
            foreach(var e in Data.graphTransitions)
            {
                if(e?.trigger==null)throw new ArgumentException("Broken market scene edge");
                var t=e.trigger;
                var signal=t.type switch
                {
                    "prop-button" when !CompactGraph&&Bridge.previewRoles?.Any(r=>r.reactionId==t.slotId)==true=>PuzzleSceneSignal.Button(t.slotId),
                    "prop-state" when !CompactGraph&&!string.IsNullOrWhiteSpace(t.state)&&Data.props.Any(p=>p.id==t.propId)=>PuzzleSceneSignal.PropState(t.propId,t.state),
                    "puzzle-signal" when t.puzzleId==Data.graphPuzzleId&&
                        (t.signal=="purchase-open"||t.signal=="purchase-requested"||t.signal=="purchase-complete")=>MarketSignal(t.signal),
                    "dialogue-complete" when Data.sceneStates.Any(s=>s.id==e.from&&HasCue(s.onEnter))=>PuzzleSceneSignal.DialogueComplete,
                    _=>throw new ArgumentException("Unbound market scene trigger "+e.from+"/"+t.type)
                };
                edges.Add(new PuzzleSceneEdge(e.from,e.to,signal));
            }
            graphScope=new PuzzleSceneGraph(scenes,Data.entry,edges).Start();
            var purchase=Data.graphTransitions.SingleOrDefault(e=>e.from==Bridge.unlock.nextStateId&&
                e.trigger.type=="puzzle-signal"&&e.trigger.signal=="purchase-requested");
            var purchaseDialogue=purchase==null?null:Data.sceneStates.Single(s=>s.id==purchase.to);
            var afterPurchaseDialogue=purchaseDialogue==null?null:Data.graphTransitions.SingleOrDefault(e=>
                e.from==purchaseDialogue.id&&e.trigger.type=="dialogue-complete");
            var purchaseNotice=afterPurchaseDialogue==null?null:Data.sceneStates.Single(s=>s.id==afterPurchaseDialogue.to);
            bool combinedFinal=CompactGraph&&purchaseDialogue is { reaction:true }&&HasCue(purchaseDialogue.onEnter)&&
                !string.IsNullOrEmpty(purchaseDialogue.notice)&&afterPurchaseDialogue==null;
            if(combinedFinal)purchaseNotice=purchaseDialogue;
            if(!Data.graphTransitions.Any(e=>e.from==Data.entry&&e.to==Bridge.unlock.nextStateId&&
                   e.trigger.type=="puzzle-signal"&&e.trigger.signal=="purchase-open")||
               CompactGraph&&!combinedFinal||
               purchaseDialogue is not { reaction:true }||!HasCue(purchaseDialogue.onEnter)||
               purchaseNotice is not { reaction:true }||string.IsNullOrEmpty(purchaseNotice.notice)||
               !Data.graphTransitions.Any(e=>e.from==purchaseNotice.id&&e.to==Data.graphCompletionStateId&&
                   e.trigger.type=="puzzle-signal"&&e.trigger.signal=="purchase-complete"))
                throw new ArgumentException("Broken market purchase chain");
            foreach(var state in Data.sceneStates)
                if(state.reaction&&HasCue(state.onEnter)&&!(combinedFinal&&state==purchaseDialogue)&&!Data.graphTransitions.Any(e=>e.from==state.id&&e.trigger.type=="dialogue-complete"))
                    throw new ArgumentException("Dialogue reaction missing completion edge: "+state.id);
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
        void ChangePropState(string state,Action callback=null,ClothReactionState overrideReaction=null)
        {
            if(string.IsNullOrEmpty(state)){callback?.Invoke();return;}
            // The prop emits a state change. The scene selects a reaction state and owns its dialogue cue.
            if((Bridge!=null||ButtonsFor(Prop)!=null)&&(!buttonPropStates.TryGetValue(Prop.id,out var previous)||previous!=state))
            {
                buttonPropStates[Prop.id]=state;
                EmitButtonState("prop-state-entered",Prop.id,state);
            }
            PropState=state;
            if(!reachedPropStates.TryGetValue(Prop.id,out var states))
                reachedPropStates.Add(Prop.id,states=new HashSet<string>(StringComparer.Ordinal));
            bool reachedNow=states.Add(state);
            if(GraphMode)
            {
                var graphReaction=CompactGraph?Data.reactionStates?.SingleOrDefault(r=>r.scene==Scene.id&&r.propId==Prop.id&&
                    r.buttonIndex==0&&r.propState==state):null;
                if(graphReaction!=null)
                {
                    if(reachedNow)PlayGraphReaction(graphReaction,callback);
                    else {callback?.Invoke();TryAdvance();}
                }
                else if(!DispatchGraph(PuzzleSceneSignal.PropState(Prop.id,state))){callback?.Invoke();TryAdvance();}
                return;
            }
            var reaction=overrideReaction??Data.reactionStates.SingleOrDefault(r=>r.scene==Scene.id&&r.propId==Prop.id&&r.propState==PropState);
            ReactionState=reaction?.id;
            if(reaction==null){callback?.Invoke();TryAdvance();return;}
            PlayCue(reaction.onEnter,()=>
            {
                if(string.IsNullOrEmpty(reaction.notice)){callback?.Invoke();TryAdvance();return;}
                Notice=reaction.notice;NoticeSeconds=reaction.noticeSeconds;onNoticeEnd=callback;
            });
        }
        // Reactions are scoped outputs, not state transitions. Do not call Enter or rebuild the active prop.
        void PlayGraphReaction(ClothReactionState reaction,Action callback=null)
        {
            void Finished()
            {
                ReactionState=null;
                callback?.Invoke();
                TryAdvance();
            }
            ReactionState=reaction.id;
            PlayCue(reaction.onEnter,()=>
            {
                if(!string.IsNullOrEmpty(reaction.notice))
                {
                    Notice=reaction.notice;NoticeSeconds=reaction.noticeSeconds;onNoticeEnd=Finished;
                }
                else Finished();
            });
        }
        void CommitGraphPurchase()
        {
            if(!purchasePending)return;
            var bridge=Bridge;
            purchasePending=false;
            Coins-=bridge.transaction.price;
            if(!reachedPropStates.TryGetValue(bridge.complete.propId,out var states))
                reachedPropStates[bridge.complete.propId]=states=new(StringComparer.Ordinal);
            states.Add(bridge.complete.state);
            completedProps.Add(bridge.complete.propId);
            buttonPropStates[bridge.complete.propId]=bridge.complete.state;
            PropState=bridge.complete.state;
            EmitButtonState("prop-state-entered",bridge.complete.propId,bridge.complete.state);
        }
        bool DispatchGraph(PuzzleSceneSignal signal)
        {
            if(!graphScope.Dispatch(signal,out var edge))return false;
            var origin=graphStates[edge.From];
            var target=graphStates[edge.To];
            if(target.reaction&&!origin.reaction)responseOrigin=origin.id;
            bool resume=target.id==responseOrigin&&!target.reaction;
            if(!target.reaction)responseOrigin=null;
            if(signal.Equals(PuzzleSceneSignal.DialogueComplete))CommitGraphPurchase();
            if(signal.Equals(MarketSignal("purchase-complete")))
            {
                restorePurchaseButton?.Invoke();
                restorePurchaseButton=null;
                CloseDetail();
            }
            Enter(target.id,resume,edge.From);
            if(Scene.id==target.id&&!target.reaction&&!resume&&Prop!=null)
                Puzzle=Offered(Prop.id);
            return true;
        }
        void Enter(string id,bool resume=false,string previous=null)
        {
            if(!GraphMode)
            {
                previous=legacyScene?.id;
                legacyScene=Data.sceneStates.Single(s=>s.id==id);
            }
            if(previous!=id)EmitButtonState("scene-state-entered",null,id);
            foreach(var prop in Data.props)
                if(prop.disableOnSceneState==id)disabledProps.Add(prop.id);
            if(GraphMode)
            {
                if(resume){TryAdvance();return;}
                PlayCue(Scene.onEnter,()=>
                {
                    if(!string.IsNullOrEmpty(Scene.notice))
                    {
                        // In a combined final phase the purchase is committed only after its dialogue.
                        if(HasCue(Scene.onEnter))CommitGraphPurchase();
                        Notice=Scene.notice;NoticeSeconds=Scene.noticeSeconds;return;
                    }
                    if(!HasCue(Scene.onEnter)||!DispatchGraph(PuzzleSceneSignal.DialogueComplete))TryAdvance();
                });
                return;
            }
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
            if(Bridge!=null)TryAdvance();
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
        bool AllowsButtonOnlyInspection(string propId)
        {
            if(Bridge==null||(GraphMode?Scene.reaction||EpisodeComplete:string.IsNullOrEmpty(Scene.next)))return false;
            var prop=Data.props.FirstOrDefault(p=>p.id==propId);
            if(prop==null||prop.puzzles.Any(p=>p.scene==Scene.id))return false;
            if(Scene.id==Bridge.unlock.nextStateId&&propId==Bridge.unlock.propId)
                return !HasReachedPropState(propId,Bridge.complete.state);
            if(completedProps.Contains(propId))return false;
            buttonPropStates.TryGetValue(propId,out var state);
            return ButtonsFor(prop)?.Any(b=>(b.action?.type=="set-prop-state"||StatefulGraph&&b.action?.type=="set-button-state"||
                b.action?.type=="market-buy"&&(CompactGraph?GraphButtonReaction(propId,b.index)!=null:
                    GraphMode?PreviewGraphSignal(propId,b.index)!=null:PreviewRoleFor(propId,b.index)!=null))&&
                (b.visibleWhen?.Matches(propId,state,Scene.id,null)??true))==true;
        }
        public bool CanInteract(string propId) => !IsPropDisabled(propId) &&
            (Offered(propId)!=null||CanReinspect(propId)||AllowsButtonOnlyInspection(propId));
        public bool Interact(string propId)
        {
            if (Popup || InDialogue || Notice!=null || GraphMode&&Scene.reaction || !CanInteract(propId)) return false;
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
            if(GraphMode)
            {
                if(InDialogue||Notice!=null||purchasePending)return;
                if(Bridge.requires.All(q=>HasReachedPropState(q.propId,q.state))&&DispatchGraph(MarketSignal("purchase-open")))return;
                if(HasReachedPropState(Bridge.complete.propId,Bridge.complete.state))DispatchGraph(MarketSignal("purchase-complete"));
                return;
            }
            var required=Scene.required??Array.Empty<string>();
            var propConditions=Scene.requiredPropStates??Array.Empty<ClothPropStateRequirement>();
            if(InDialogue||Notice!=null||string.IsNullOrEmpty(Scene.next))return;
            if(Bridge is { } bridge && (Scene.id==Data.entry||Scene.id==bridge.unlock.nextStateId))
            {
                var gate=Scene.id==Data.entry?bridge.requires:new[]{bridge.complete};
                if(!gate.All(q=>HasReachedPropState(q.propId,q.state)))return;
            }
            else if((!afterSceneDialogue&&required.Length==0&&propConditions.Length==0)||
                !required.All(completed.Contains)||
                propConditions.Count(q=>HasReachedPropState(q.propId,q.state))!=propConditions.Length)return;
            Enter(Scene.next);
            // Keep the current inspection open. If the new scene has a prop action, switch to it.
            ReactionState=null;
            if(Prop!=null)
            {
                var next=Offered(Prop.id);
                if(next!=null||Bridge!=null)Puzzle=next;
            }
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
        internal bool CanSetButtonState(int index)=>StatefulGraph&&AtIndex(index) is { action:{ type:"set-button-state" } } row&&
            Pressable(row)&&buttonStates.CanSet(Prop.id,row)&&
            (!IsStatefulPurchase(Prop.id,index,row.action.stateId)||Coins>=Bridge.transaction.price&&
                !HasReachedPropState(Prop.id,Bridge.complete.state));
        bool IsStatefulPurchase(string prop,int index,string state)=>Scene.id==Bridge.unlock.nextStateId&&
            Bridge.unlock.propId==prop&&Bridge.unlock.buttonIndex==index&&Bridge.unlock.buttonState==state&&
            graphScope.Accepts(MarketSignal("purchase-requested"));
        internal bool SetButtonState(int index)
        {
            if(!CanSetButtonState(index))return false;
            var prop=Prop.id;
            var row=AtIndex(index);
            if(!buttonStates.TrySet(prop,row,out var previous))return false;
            var state=buttonStates.Get(prop,row);
            void Restore()=>buttonStates.Restore(prop,index,state,previous);
            // The button just changed its own state. The scoped puzzle decides the consequence.
            if(IsStatefulPurchase(prop,index,state))
            {
                purchasePending=true;
                restorePurchaseButton=Restore;
                if(DispatchGraph(MarketSignal("purchase-requested")))return true;
                purchasePending=false;restorePurchaseButton=null;Restore();return false;
            }
            var reaction=GraphButtonReaction(prop,index,state);
            if(reaction!=null)PlayGraphReaction(reaction,Restore);
            return true;
        }
        internal bool CloseAt(int index)=>CanCloseAt(index)&&(StatefulGraph?PutDown():CloseWithoutAction());
        public bool Buy()=>BuyAt(0);
        internal bool BuyAt(int index)
        {
            if (!CanBuyAt(index)) return false;
            if(GraphMode)
            {
                if(!BridgePurchaseTarget&&GraphButtonReaction(Prop.id,index) is { } graphReaction)
                {
                    PlayGraphReaction(graphReaction);
                    return true;
                }
                var signal=BridgePurchaseTarget?MarketSignal("purchase-requested"):PreviewGraphSignal(Prop.id,index);
                if(signal==null)return false;
                purchasePending=BridgePurchaseTarget;
                if(DispatchGraph(signal.Value))return true;
                purchasePending=false;
                return false;
            }
            if(Bridge is { } bridge)
            {
                if(!BridgePurchaseTarget)
                {
                    if(bridge.explicitPreviewRoles)
                    {
                        var reaction=PreviewRoleFor(Prop.id,index);
                        if(reaction==null)return false;
                        ChangePropState(reaction.propState,overrideReaction:reaction);
                    }
                    else ChangePropState(Puzzle.onRejectPropState);
                    return true;
                }
                var id=Prop.id;
                ChangePropState(bridge.transaction.offerState,()=>
                {
                    Coins-=bridge.transaction.price;
                    ChangePropState(bridge.complete.state,()=>
                    {
                        completedProps.Add(id);
                        CloseDetail();TryAdvance();
                    });
                });
            }
            else if(Puzzle.type!="offer")ChangePropState(Puzzle.onRejectPropState);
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
