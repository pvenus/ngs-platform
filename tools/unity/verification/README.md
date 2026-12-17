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
