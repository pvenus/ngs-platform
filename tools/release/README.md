# Mac-only NGS release

Local NGS is the maintained target. GitHub `pvenus/ngs-platform` `main` is the
source of truth, not a working folder or a hosted CI artifact. Mac OPS fetches
that exact public commit, checks the commit and source manifest, installs the
locked dependency tree in an isolated directory, and runs the pinned Node
browser graph, direct Filex original, card project and regression tests.
No live storage, credentials, or running service is used by the CI fixture.
The resulting local-validation manifest records the fetched SHA, tar digest,
Node version and test-output digests; it is not a GitHub Actions receipt.
Only an explicit OPS Local deployment selects the tested version. The native
runner verifies provenance and source hashes, preserves rollback and checks
the real catalog, queue and authenticated scope.

Local production reads Filex's canonical files directly from the Mac, not
the Space replica. Historical Space/Viewer source, data, and release history
are retained for rollback/reference; they are no longer release targets.
