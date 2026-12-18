using System;
using System.Collections.Generic;
using System.IO;
using UnityEngine;

namespace Vinus.Binari.Runtime.Internal
{
    // The host owns entry/return maps, actors, movement and the enclosing scene.
    // A session owns only its graph and its presentation. Its completion is a
    // one-shot outcome, never a command naming a host state or a destination.
    internal interface IPuzzleSceneSession
    {
        string EpisodeState { get; }
        bool BlocksWorld { get; }
        bool AcceptsProp(string id);
        bool OpenProp(string id);
        void SetHostedVisible(bool visible);
        bool TryTakeCompletion();
        AdventurePlayHud.InspectionExtension SharedInspection(double now);
    }

    internal sealed class PuzzleSceneSessionInput
    {
        public GameObject Panel;
        public Camera Camera;
        public Font Regular, Strong;
        public string Id, Recipe, Dialogue;
        public string[] PropIds;
        public Func<string,Texture2D> Texture;
        public Func<bool> InputAllowed;
        public Func<string,Vector3?> Anchor;
        public Action<string,string> PropState;
    }

    internal static class PuzzleSceneSessions
    {
        // Existing packages omit sessionKind. Their only supported recipe was the market.
        const string LegacySessionKind = "swaddle-market";
        static readonly IReadOnlyDictionary<string,Func<PuzzleSceneSessionInput,IPuzzleSceneSession>> factories =
            new Dictionary<string,Func<PuzzleSceneSessionInput,IPuzzleSceneSession>>(StringComparer.Ordinal)
            {
                [LegacySessionKind] = BinariClothMarketView.CreateSession,
                ["mechanics"] = AuthoredMechanicsSession.Create
            };
        public static IPuzzleSceneSession Create(string sessionKind, PuzzleSceneSessionInput input)
        {
            var kind = string.IsNullOrEmpty(sessionKind) ? LegacySessionKind : sessionKind;
            if(!factories.TryGetValue(kind,out var factory))
                throw new InvalidDataException("Unknown puzzle scene session kind: "+kind+" ("+input.Id+")");
            return factory(input);
        }
    }
}
