The batch smoke verifier is not part of the runtime package. In a disposable Unity project with the runtime installed, copy `BinariAssemblyVerifier.cs` to `Assets/Editor` before using the command below.

To verify the package in a blank Unity project without generating project
content or using NGS network access:

```sh
Unity -batchmode -nographics -projectPath "/path/to/blank/project" \
  -executeMethod Vinus.Binari.Runtime.Editor.BinariAssemblyVerifier.Run \
  -ngsAssemblyPackage "/path/to/compiled/snapshot" -logFile "/tmp/ngs-verify.log"
```

Successful setup is printed as `NGS_FORMAL_BLANK_PROJECT_PASS`; a failed
validation or startup exits nonzero. Do not add Unity's `-quit` flag because the
verifier enters Play mode before it exits. The verifier opens the package’s neutral production bootstrap scene
and does not save it. No Laya, Local NGS, Python or ProjectBS checkout is
required on the teammate's computer.

For a compiled prologue using explicit scene triggers, copy
`BinariMarketSceneGraphVerifier.cs` to `Assets/Editor` and run:

```sh
Unity -batchmode -nographics -projectPath "/path/to/test/project" \
  -executeMethod BinariMarketSceneGraphVerifier.Run \
  -ngsMarketRecipe "/path/to/snapshot/Memory/oni-swaddle-market.json" \
  -logFile "/tmp/ngs-market-verify.log"
```

This drives the three cloths through preview, rubbing, and purchase against their
compiled dialogue. It also checks that removing a dialogue return trips graph
validation. It reads the recipe and its sibling dialogue file without modifying
either. Success is `MARKET_CANONICAL_GRAPH_SUBSTATE_AND_PURCHASE_PASS`.

The same verifier also runs a non-market graph: an archive latch responding to
tuning, door-state, and release-button signals. It checks that two scopes from
one definition keep separate cursors, unrelated signals do not change state,
and ambiguous edges are rejected. Success is
`INDEPENDENT_NON_MARKET_PUZZLE_SCOPE_PASS`.

Runtime contract: `PuzzleSceneGraph` defines local state IDs and typed input
ports; `Start()` creates a new `PuzzleSceneScope` with one active state.
`Dispatch` resolves only edges attached to that state. Graphs do not mutate
host scene state, play dialogue, or own prop data. The caller binds the graph
to its input producers and uses successful transitions to apply presentation
or emit completion outcomes. The market's persisted schema remains the same:
`SwaddleMarketFlow` adapts its compiled graph and retains its market-only
eligibility, modal, dialogue and transaction rules.

For embedded puzzle scenes the route only understands `IPuzzleSceneSession`:
visibility, prop input, shared detail, displayed state, and one-shot completion.
Map/actor switching and return actions stay in the route. Concrete sessions
are selected in `PuzzleSceneSessions`; `sessionKind` is optional for previously
compiled market packages, and an unknown explicit kind is rejected. A new
puzzle presentation can register a factory there without branching the route.
