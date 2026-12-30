"""Build the private package after GitHub verification, never select/start it."""
import fcntl
import hashlib
import io
import json
import os
import plistlib
from pathlib import Path, PurePosixPath
import re
import stat
import subprocess
import tarfile
import tempfile
from urllib.parse import urlsplit

SHA = re.compile(r"[0-9a-f]{40}")
ENTRY = Path("sites/npcgen/build/local-miniflare-app.mjs")
STARTUP = (ENTRY, ENTRY.with_name("local-miniflare-runtime.mjs"),
           ENTRY.with_name("local-miniflare-worker.mjs"), ENTRY.with_name("local-request-queue.mjs"),
           Path("dev/0014_space_file_replica_versions.sql"), Path("dev/0015_replica_sync_progress.sql"), Path("dev/0016_audio_result_index.sql"),
           Path("local-miniflare/package-lock.json"), Path("local-miniflare/package.json"))
AUDIO_SQL = STARTUP[6]
AUDIO_CORE = ENTRY.with_name("audio-result-index.mjs")
# Exact read-only background history bridge. No schema or dependency change.
BACKGROUND_HISTORY_CHANGED = {
    ENTRY.with_name("local-miniflare-runtime.mjs"): ('95e18083073c40b52090b969034b4a018dfba0959afcbd29b42e92ab2bcab944', 'b4e2e8a3a2a2edd1d459f024a50ff090519fa1758abf9d86a9c149f272245c75'),
    ENTRY.with_name("local-miniflare-worker.mjs"): ('be0a551b301320d33e33557e349078a04a06ae4e401eacefa6b59a0abb862bb5', '7eb63a56eeae277f2709706059012a9ca2bf2907f880179dd48d5c6f9c934aae'),
}
AUDIO_CHANGED = {
    STARTUP[1]: ("ee6ecfd6d0b8686e8bb84d5173af7bf0c1ae6b7ae02c5bd5b08c66fc2a0b51e5",
                       "95e18083073c40b52090b969034b4a018dfba0959afcbd29b42e92ab2bcab944"),
    STARTUP[2]: ("16390508ba2d4eeb37fa642945e7a725600a1fc4cd03ecc5508b60ad5624982e",
                       "be0a551b301320d33e33557e349078a04a06ae4e401eacefa6b59a0abb862bb5"),
    AUDIO_SQL: (None, "6894df8c2f93faad885dee1d4155b2268fd318fd1a412b07e43cfc8efaa23ef3"),
    AUDIO_CORE: (None, "0072472cefbf60031334853920ff0bd3b5e5653c69f264cb8e35eace48b633ed"),
}
LABEL = "com.vinus.ngs.local-mcp"
NODE_VERSION = "24.21.0"
NGS = Path.home() / "Workspaces/NGS"
DEFAULT_CONTROL = Path.home() / "Workspaces/OPS/runtime/deploy-control"
DEFAULT_RELEASES = NGS / "code/releases"
DEFAULT_SCRATCH = NGS / "runtime/local-miniflare-execution"
ACTIVE_QUEUE = NGS / "data/local-request-queue/queue.sqlite"
EXTERNAL_VOLUME = Path("/Volumes/무제")
MAX_ARCHIVE_BYTES = 32 * 1024 * 1024
A_PATH = re.compile(r"README\.md|package(?:-lock)?\.json|source-manifest\.json|"
                    r"dev/[A-Za-z0-9._-]+\.(?:sql|json)|docs/[A-Za-z0-9._-]+\.md|"
                    r"local-miniflare/(?:README\.md|package(?:-lock)?\.json)|"
                    r"sites/npcgen/build/[A-Za-z0-9._-]+\.(?:mjs|mts|js|html|css)|"
                    r"sites/npcgen/tests/[A-Za-z0-9._-]+\.mjs")


class AssemblyError(ValueError):
    pass


def need(value, code):
    if not value:
        raise AssemblyError(code)


def digest(data):
    return hashlib.sha256(data).hexdigest()


def private_dir(path):
    s = path.lstat()
    need(path.resolve() == path and stat.S_ISDIR(s.st_mode) and s.st_uid == os.getuid()
         and stat.S_IMODE(s.st_mode) == 0o700, "PRIVATE_ASSEMBLY_DIRECTORY_REQUIRED")


def read_prior(path, expected):
    s = path.lstat()
    need(path.resolve() == path and stat.S_ISREG(s.st_mode) and s.st_uid == os.getuid()
         and s.st_nlink == 1 and not s.st_mode & 0o022, "PRIOR_SELECTOR_FILE_INVALID")
    value = path.read_bytes()
    need(digest(value) == expected, "PRIOR_SELECTOR_CHANGED")
    return plistlib.loads(value)


def archive_files(verified):
    raw, files = verified["raw"], verified["files"]
    need(isinstance(raw, bytes) and 1024 <= len(raw) <= MAX_ARCHIVE_BYTES
         and verified["evidence"]["archiveSha256"] == digest(raw), "VERIFIED_ARCHIVE_CHANGED")
    need(type(files) is dict and 0 < len(files) < 1024
         and all(type(v) is bytes and A_PATH.fullmatch(k)
                 and not re.search(r"(?:^|/|\.)private(?:\.|/|$)", k, re.I)
                 for k, v in files.items()), "ARCHIVE_SOURCE_PATH_INVALID")
    parents = {p.as_posix() for k in files for p in PurePosixPath(k).parents}
    seen = set()
    with tarfile.open(fileobj=io.BytesIO(raw), mode="r:") as tar:
        for m in tar:
            k = m.name
            need(k not in seen and len(seen) < 1024, "ARCHIVE_MEMBER_DUPLICATE")
            seen.add(k)
            if m.isdir():
                need(k != "." and k in parents, "ARCHIVE_DIRECTORY_OUTSIDE_SCOPE")
            else:
                need(m.isfile() and k in files and m.size == len(files[k])
                     and tar.extractfile(m).read() == files[k], "ARCHIVE_MEMBER_MISMATCH")
    need(files.keys() <= seen and "source-manifest.json" in files, "ARCHIVE_FILES_MISSING")
    source_manifest = json.loads(files["source-manifest.json"])
    need(source_manifest.get("files") ==
         {k: digest(v) for k, v in files.items() if k != "source-manifest.json"}, "SOURCE_MANIFEST_MISMATCH")
    return files


def lock_packages(files):
    manifest = json.loads(files["local-miniflare/package.json"])
    lock = json.loads(files["local-miniflare/package-lock.json"])
    pkgs = lock["packages"]
    root = pkgs[""]
    deps = manifest.get("dependencies")
    need(lock["lockfileVersion"] == 3 and manifest.get("private") is True
         and type(deps) is dict and set(deps) == {"miniflare"}
         and re.fullmatch(r"[0-9]+\.[0-9]+\.[0-9]+", deps["miniflare"])
         and root.get("dependencies") == deps and not manifest.get("scripts")
         and pkgs["node_modules/miniflare"]["version"] == deps["miniflare"]
         and "node_modules/workerd" in pkgs,
         "MINIFLARE_DEPENDENCY_MANIFEST_INVALID")
    for name, row in pkgs.items():
        if not name:
            continue
        need(re.fullmatch(r"(?:node_modules/(?:@[a-z0-9._-]+/)?[a-zA-Z0-9_-][a-zA-Z0-9._-]*/?)+", name)
             and all(k not in ("", ".", "..") for k in name.split("/")) and row.get("link") is not True
             and re.fullmatch(r"[0-9]+\.[0-9]+\.[0-9]+(?:-[a-zA-Z0-9.-]+)?", row["version"])
             and re.fullmatch(r"sha512-[A-Za-z0-9+/]{86}==", row["integrity"]),
             "MINIFLARE_LOCK_ENTRY_INVALID")
        package = name.rsplit("node_modules/", 1)[1]
        unscoped = package.rsplit("/", 1)[-1]
        remote = urlsplit(row["resolved"])
        need(remote.scheme == "https" and remote.netloc == "registry.npmjs.org"
             and not remote.query and not remote.fragment
             and remote.path == f"/{package}/-/{unscoped}-{row['version']}.tgz", "NPM_ORIGIN_DENIED")
    return pkgs


def prior_release(plist, releases, scratch, node, queue):
    args = plist["ProgramArguments"]
    env = plist["EnvironmentVariables"]
    old = Path(args[1]).parents[3]
    work = Path(plist["WorkingDirectory"])
    canonical = re.fullmatch(r"project-page-github-[0-9a-f]{7,40}", old.name)
    predecessor = re.fullmatch(r"project-page-local-candle-([0-9a-f]{40})", old.name)
    need(plist["Label"] == LABEL and args == [str(node), str(old / ENTRY)]
         and old.parent == releases and (canonical or predecessor)
         and work.parent == scratch
         and env.get("NGS_REQUEST_QUEUE_DB") == str(queue)
         and env.get("NGS_PROJECT_LISTEN_PORT") == "5274" and env.get("NGS_REQUEST_QUEUE_MCP_PORT") == "5275"
         and env.get("NGS_FILE_SYNC_MODE") in ("push","direct") and env.get("NGS_FILE_SYNC_PROJECTS") == "binari"
         and env.get("NGS_LOCAL_MINIFLARE_ROOT")
         and not {"NGS_LOCAL_S3_CONFIG", "NGS_LOCAL_REPLICA_DB"} & env.keys(), "PRIOR_NOT_NATIVE_COMBINED")
    if predecessor:
        revision = predecessor.group(1)
        need(env.get("NGS_COMMIT_SHA") == revision and work == scratch / revision
             and (old / ENTRY).resolve() == old / ENTRY and (old / ENTRY).is_file(),
             "PRIOR_NOT_NATIVE_COMBINED")
        private_dir(work)
    scope = Path(env["NGS_LOCAL_MINIFLARE_ROOT"])
    need(scope.parent == EXTERNAL_VOLUME and EXTERNAL_VOLUME.is_mount()
         and scope.name.startswith("NGS-Miniflare-") and scope.stat().st_dev == EXTERNAL_VOLUME.stat().st_dev,
         "PRIOR_NATIVE_STORAGE_UNAVAILABLE")
    private_dir(scope)
    private_dir(old)
    return old


def npm_install(tree, node, cache, sandbox):
    # Absolute pinned standard Node/npm. Strip all inherited credentials/configuration.
    prefix = node.parent.parent
    npm = prefix / "lib/node_modules/npm/bin/npm-cli.js"
    need(node.resolve() == node and node.is_file() and npm.resolve() == npm and npm.is_file(),
         "PINNED_NODE_NPM_UNAVAILABLE")
    private_dir(cache)
    npmhome = sandbox / "npm-home"
    npmhome.mkdir(mode=0o700)
    (npmhome / "user.conf").touch(mode=0o600)
    (npmhome / "global.conf").touch(mode=0o600)
    env = {"HOME": str(npmhome), "PATH": str(node.parent) + ":/usr/bin:/bin",
           "TMPDIR": str(npmhome), "LANG": "C", "NPM_CONFIG_UPDATE_NOTIFIER": "false"}
    version = subprocess.check_output([str(node), "--version"], env=env, text=True, timeout=8)
    need(version.strip() == "v" + NODE_VERSION, "PINNED_NODE_VERSION_DRIFT")
    command = [str(node), str(npm), "ci", "--ignore-scripts", "--offline", "--no-audit", "--no-fund",
               "--registry=https://registry.npmjs.org/", "--userconfig=" + str(npmhome / "user.conf"),
               "--globalconfig=" + str(npmhome / "global.conf"), "--cache=" + str(cache)]
    completed = subprocess.run(command, cwd=tree / "local-miniflare", env=env, stdin=subprocess.DEVNULL,
                               stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=120, umask=0o077)
    need(completed.returncode == 0, "PINNED_NPM_CACHE_OR_INSTALL_UNAVAILABLE")


def check_deps(tree, packages):
    base = tree / "local-miniflare"
    depdir = base / "node_modules"
    required = {"node_modules/miniflare", "node_modules/workerd"}
    if os.uname().machine == "arm64":
        required.add("node_modules/@cloudflare/workerd-darwin-arm64")
    for name, row in packages.items():
        if not name:
            continue
        p = base / name / "package.json"
        if row.get("optional") is True and name not in required and not p.exists():
            continue
        need(p.resolve() == p and p.is_file() and json.loads(p.read_bytes()).get("version") == row["version"],
             "INSTALLED_NPM_LOCK_DRIFT")
    for p in depdir.rglob("*"):
        if p.is_symlink():
            need(p.resolve(strict=True).is_relative_to(depdir), "DEPENDENCY_LINK_ESCAPED")
        else:
            s = p.lstat()
            need(s.st_uid == os.getuid() and not s.st_mode & 0o022
                 and (stat.S_ISDIR(s.st_mode) or stat.S_ISREG(s.st_mode)), "DEPENDENCY_MODE_INVALID")


def startup_compatible(old, files, *, direct=False):
    """Only unchanged startup or an exact supported transition."""
    def previous(path):
        source = old / path
        if not os.path.lexists(source):
            return None
        need(source.resolve() == source and source.is_file(), "NATIVE_SCHEMA_OR_RUNTIME_CHANGE_OUTSIDE_SCOPE")
        return digest(source.read_bytes())
    def incoming(path):
        value = files.get(path.as_posix())
        return digest(value) if value is not None else None
    pairs = {path: (previous(path), incoming(path)) for path in STARTUP}
    if not all((new is not None and old is not None) or path == AUDIO_SQL
               for path, (old,new) in pairs.items()):
        return False
    changes = {path: pair for path, pair in pairs.items() if pair[0] != pair[1]}
    if not changes:
        return True
    if direct:
        return set(changes)<={ENTRY}
    if changes == BACKGROUND_HISTORY_CHANGED:
        return (pairs[AUDIO_SQL][0] == "6894df8c2f93faad885dee1d4155b2268fd318fd1a412b07e43cfc8efaa23ef3"
                and previous(AUDIO_CORE) == incoming(AUDIO_CORE)
                == "9d3e7ed28465aab5945dbaee049072d9acb02962c433ea75d91144e2b01800ac")
    changes[AUDIO_CORE] = (previous(AUDIO_CORE), incoming(AUDIO_CORE))
    return (changes == AUDIO_CHANGED
            and pairs[STARTUP[4]][0] == "ece870d0e6aae03efb748bc8823ace35b6465b1b7ed47907a9dfdb3473fe4117"
            and pairs[STARTUP[5]][0] == "0943cc2bc8d6abb4822df6c9e299b400bda65a931cf9e1245e8b61749f15a8f8"
            and pairs[STARTUP[-2]][0] == "67d588e052138372d72348439a67b0d8058a3462352f2e77258be16b525a9d88")


def assemble_verified(verified, *, control=DEFAULT_CONTROL, releases=DEFAULT_RELEASES, scratch=DEFAULT_SCRATCH,
                      prior_plist, expected_prior_sha256, node, npm_cache,
                      queue=ACTIVE_QUEUE, _install=npm_install, _prior=prior_release):
    """Return unselected (source_root, execution_root); never publish OPS readiness."""
    head = verified["head"]
    need(type(head) is str and SHA.fullmatch(head), "VERIFIED_COMMIT_INVALID")
    for p in (control, releases, scratch):
        private_dir(p)
    source = releases / ("project-page-github-" + head)
    execution = scratch / head
    f = os.open(control, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW)
    try:
        fcntl.flock(f, fcntl.LOCK_EX | fcntl.LOCK_NB)
        need(not os.path.lexists(source) and not os.path.lexists(execution), "ASSEMBLY_ALREADY_EXISTS")
        prior = read_prior(prior_plist, expected_prior_sha256)
        old = _prior(prior, releases, scratch, node, queue)
        files = archive_files(verified)
        packages = lock_packages(files)
        need(startup_compatible(old, files, direct=verified["evidence"].get("source")=="github-main-local-ci"),
             "NATIVE_SCHEMA_OR_RUNTIME_CHANGE_OUTSIDE_SCOPE")
        with tempfile.TemporaryDirectory(prefix=".ops-ngs-assembly-", dir=releases) as temp:
            sandbox = Path(temp)
            tree = sandbox / "source"
            tree.mkdir(mode=0o700)
            for relative, data in files.items():
                output = tree.joinpath(*PurePosixPath(relative).parts)
                output.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
                with output.open("xb") as stream:
                    stream.write(data)
                output.chmod(0o600)
            _install(tree, node, npm_cache, sandbox)
            check_deps(tree, packages)
            deps = tree / "local-miniflare/node_modules"
            need({p.relative_to(tree).as_posix() for p in tree.rglob("*")
                  if (p.is_file() or p.is_symlink()) and not p.is_relative_to(deps)} == files.keys()
                 and all(not (tree / name).is_symlink() and (tree / name).read_bytes() == content
                         for name, content in files.items()), "INSTALLED_SOURCE_CHANGED")
            read_prior(prior_plist, expected_prior_sha256)
            execution.mkdir(mode=0o700)
            # Only participating trusted preparers may write these owner-private paths.
            # A completed private tree is made visible all at once, but remains unselected.
            need(not os.path.lexists(source), "ASSEMBLY_ALREADY_EXISTS")
            os.rename(tree, source)
        return source, execution
    finally:
        os.close(f)
