using System;
using System.Collections.Generic;

namespace Vinus.Binari.Runtime.Internal
{
    // A signal identifies a declared input port, never a destination state.
    // The producer is bound by the graph; labels and prop appearance do not participate.
    internal enum PuzzleSceneSignalKind { None, Button, PropState, Puzzle, DialogueComplete }
    public readonly struct PuzzleSceneSignal : IEquatable<PuzzleSceneSignal>
    {
        readonly PuzzleSceneSignalKind kind;
        readonly string source;
        readonly string value;
        PuzzleSceneSignal(PuzzleSceneSignalKind kind, string source, string value)
        {
            this.kind = kind;
            this.source = source;
            this.value = value;
        }
        public static PuzzleSceneSignal Button(string slot) => new(PuzzleSceneSignalKind.Button, slot, null);
        public static PuzzleSceneSignal PropState(string propId, string state) => new(PuzzleSceneSignalKind.PropState, propId, state);
        public static PuzzleSceneSignal Puzzle(string puzzleId, string signal) => new(PuzzleSceneSignalKind.Puzzle, puzzleId, signal);
        public static PuzzleSceneSignal DialogueComplete => new(PuzzleSceneSignalKind.DialogueComplete, null, null);
        public bool IsValid => kind switch
        {
            PuzzleSceneSignalKind.Button => !string.IsNullOrWhiteSpace(source),
            PuzzleSceneSignalKind.PropState or PuzzleSceneSignalKind.Puzzle =>
                !string.IsNullOrWhiteSpace(source) && !string.IsNullOrWhiteSpace(value),
            PuzzleSceneSignalKind.DialogueComplete => true,
            _ => false
        };
        public bool Equals(PuzzleSceneSignal other) => kind == other.kind && source == other.source && value == other.value;
        public override bool Equals(object obj) => obj is PuzzleSceneSignal signal && Equals(signal);
        public override int GetHashCode() => (kind, source, value).GetHashCode();
    }

    public readonly struct PuzzleSceneEdge
    {
        public readonly string From, To;
        public readonly PuzzleSceneSignal Signal;
        public PuzzleSceneEdge(string from, string to, PuzzleSceneSignal signal)
        {
            From = from;
            To = to;
            Signal = signal;
        }
    }

    // Definitions and cursors have separate lifetimes. Two instances of the same scoped
    // graph keep independent state, and the engine has no reference to their host scene.
    public sealed class PuzzleSceneGraph
    {
        readonly Dictionary<(string, PuzzleSceneSignal), PuzzleSceneEdge> transitions = new();
        readonly string entryState;
        public PuzzleSceneGraph(IEnumerable<string> states, string entry, IEnumerable<PuzzleSceneEdge> edges)
        {
            var ids = new HashSet<string>(StringComparer.Ordinal);
            foreach (var id in states)
                if (string.IsNullOrWhiteSpace(id) || !ids.Add(id))
                    throw new ArgumentException("Invalid or duplicate puzzle scene state: " + id);
            if (!ids.Contains(entry)) throw new ArgumentException("Missing puzzle scene entry state: " + entry);
            entryState = entry;
            foreach (var edge in edges)
            {
                if (!ids.Contains(edge.From) || !ids.Contains(edge.To) || edge.From == edge.To || !edge.Signal.IsValid)
                    throw new ArgumentException("Invalid puzzle scene edge: " + edge.From + " -> " + edge.To);
                if (!transitions.TryAdd((edge.From, edge.Signal), edge))
                    throw new ArgumentException("Ambiguous puzzle scene signal at: " + edge.From);
            }
        }
        public PuzzleSceneScope Start() => new(this, entryState);
        internal bool TryResolve(string stateId, PuzzleSceneSignal signal, out PuzzleSceneEdge edge) =>
            transitions.TryGetValue((stateId, signal), out edge);
    }

    public sealed class PuzzleSceneScope
    {
        readonly PuzzleSceneGraph graph;
        public string ActiveStateId { get; private set; }
        internal PuzzleSceneScope(PuzzleSceneGraph graph, string entryState)
        {
            this.graph = graph;
            ActiveStateId = entryState;
        }
        public bool Accepts(PuzzleSceneSignal signal) => graph.TryResolve(ActiveStateId, signal, out _);
        public bool Dispatch(PuzzleSceneSignal signal, out PuzzleSceneEdge transition)
        {
            if (!graph.TryResolve(ActiveStateId, signal, out transition)) return false;
            ActiveStateId = transition.To;
            return true;
        }
    }
}
