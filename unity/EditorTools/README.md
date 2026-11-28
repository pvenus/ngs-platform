# NGS title package importer

Copy `NgsTitlePackageImporter.cs` into the existing NGS Unity Editor assembly beside `NgsTitleConverter.cs`. It is the editor adapter for the ZIP exported by the NGS Title workspace. It depends on the Unity title metadata converter and runtime already installed in the project, not on the NGS service at Editor runtime.

The import validates bounded entries, exact paths, the published manifest hash and each asset SHA before extracting an independent title revision. It delegates clip construction and scene creation to `NgsTitleConverter`; it does not add any runtime download code.
