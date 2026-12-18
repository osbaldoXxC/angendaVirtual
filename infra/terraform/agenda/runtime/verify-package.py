"""Verify a trusted staging manifest and its ARM64 archives before Docker import."""
import argparse
import hashlib
import json
from pathlib import Path, PurePosixPath
import re
import stat
import subprocess
import tarfile

HEX = re.compile(r"[a-f0-9]{64}\Z")
REVISION = re.compile(r"[a-f0-9]{40}\Z")
ROLES = {"backend", "postgres", "proxy"}


def require(condition, message):
    if not condition:
        raise ValueError(message)


def plain_file(path):
    info = path.lstat()
    return stat.S_ISREG(info.st_mode) and not getattr(info, "st_file_attributes", 0) & 0x400


def file_hash(path):
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def read_tar_json(package, name):
    stream = package.extractfile(name)
    require(stream is not None, f"{name} must be a file")
    with stream:
        return json.load(stream)


def archive_identity(path, ref, revision, role):
    with tarfile.open(path, "r:") as package:
        names = set()
        for member in package:
            parts = PurePosixPath(member.name)
            require(
                not parts.is_absolute() and ".." not in parts.parts
                and "\\" not in member.name and ":" not in member.name
                and member.name.rstrip("/") == parts.as_posix() and parts.as_posix() != ".",
                f"{role} archive contains an invalid path",
            )
            require(member.isfile() or member.isdir(), f"{role} archive contains a link or special file")
            require(member.name not in names, f"{role} archive contains duplicate paths")
            names.add(member.name)

        images = read_tar_json(package, "manifest.json")
        require(len(images) == 1 and images[0]["RepoTags"] == [ref], f"Unexpected image reference for {role}")
        entry = images[0]
        require(entry["Config"] in names and all(layer in names for layer in entry["Layers"]), "Archive is incomplete")
        descriptors = read_tar_json(package, "index.json")["manifests"]
        require(len(descriptors) == 1, f"{role} archive must contain one platform manifest")
        descriptor = descriptors[0]
        image_digest = descriptor["digest"]
        require(
            descriptor.get("mediaType") == "application/vnd.oci.image.manifest.v1+json"
            and image_digest.startswith("sha256:") and HEX.fullmatch(image_digest[7:]),
            f"Invalid OCI image descriptor for {role}",
        )
        digest_path = f"blobs/sha256/{image_digest[7:]}"
        with package.extractfile(digest_path) as stream:
            blob = stream.read()
        require(hashlib.sha256(blob).hexdigest() == image_digest[7:], f"OCI manifest mismatch for {role}")
        oci = json.loads(blob)
        config_digest = oci["config"]["digest"]
        require(
            config_digest.startswith("sha256:") and entry["Config"] == f"blobs/sha256/{config_digest[7:]}",
            f"OCI config path mismatch for {role}",
        )
        with package.extractfile(entry["Config"]) as stream:
            data = stream.read()
        require(hashlib.sha256(data).hexdigest() == config_digest[7:], f"OCI config digest mismatch for {role}")
        config = json.loads(data)
        require(config.get("architecture") == "arm64" and config.get("os") == "linux", f"{role} is not Linux ARM64")
        if role == "backend":
            require(config["config"].get("User") == "node", "Backend must run as node")
            require(config["config"]["Labels"].get("org.opencontainers.image.revision") == revision, "Wrong backend revision")
        return image_digest


def verify(directory, expected, image_lock):
    require(HEX.fullmatch(expected), "Expected a trusted SHA-256 for manifest.json")
    manifest_path = directory / "manifest.json"
    require(plain_file(manifest_path), "Manifest must be a regular file")
    content = manifest_path.read_bytes()
    require(hashlib.sha256(content).hexdigest() == expected, "Manifest SHA-256 mismatch")
    manifest = json.loads(content)
    require(manifest.get("schema_version") == 1 and manifest.get("platform") == "linux/arm64", "Unsupported manifest")
    revision = manifest["revision"]
    require(REVISION.fullmatch(revision), "Invalid revision")
    images = manifest["images"]
    require(len(images) == 3 and {entry["role"] for entry in images} == ROLES, "Wrong image set")

    require(
        {p.name for p in directory.iterdir()} == {"manifest.json", *(f"{role}.tar" for role in ROLES)},
        "Unexpected package directory contents",
    )
    checked = []
    for entry in images:
        role = entry["role"]
        ref = f"agenda-t029-package/{role}:{revision[:12]}-arm64"
        require(entry["ref"] == ref and entry["file"] == f"{role}.tar", f"Invalid path or tag for {role}")
        source = entry["source"]
        if role == "backend":
            require(source == revision, "Wrong backend source")
        else:
            require(source == image_lock[role], f"Locked source differs for {role}")
        path = directory / entry["file"]
        require(plain_file(path), f"{role} archive must be a regular file")
        require(path.stat().st_size == entry["bytes"] and path.stat().st_size > 0, f"Wrong size for {role}")
        require(HEX.fullmatch(entry["sha256"]) and file_hash(path) == entry["sha256"], f"Archive SHA-256 mismatch for {role}")
        image_digest = archive_identity(path, ref, revision, role)
        if role != 'backend':
            require(image_digest == image_lock['oci_arm64'][role], f"Locked ARM64 OCI digest differs for {role}")
        checked.append((ref, path, image_digest))
    return checked


def same_image(digest, result):
    if result is None:
        return False
    return result.get("Os") == "linux" and result.get("Architecture") == "arm64" and result.get("Id") == digest


def inspect(ref):
    result = subprocess.run(["docker", "image", "inspect", "--platform", "linux/arm64", ref], capture_output=True, text=True)
    if result.returncode == 0:
        entries = json.loads(result.stdout)
        require(len(entries) == 1, f"Unexpected Docker inspect result for {ref}")
        return entries[0]
    require("No such image" in result.stderr or "No such object" in result.stderr, f"Cannot inspect {ref}")
    return None


def import_images(checked):
    missing = []
    for ref, archive, config in checked:
        existing = inspect(ref)
        if existing is None:
            missing.append((ref, archive, config))
        else:
            require(same_image(config, existing), f"Existing tag refers to a different image: {ref}")
    for ref, archive, config in missing:
        subprocess.run(["docker", "image", "load", "--platform", "linux/arm64", "--input", str(archive)], check=True)
        require(same_image(config, inspect(ref)), f"Imported image does not match: {ref}")
    print(f"T029_IMAGE_IMPORT_PASS images={len(checked)} loaded={len(missing)}")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("path", type=Path)
    parser.add_argument("--expect-sha256", required=True)
    parser.add_argument("--load", action="store_true")
    args = parser.parse_args()
    info = args.path.lstat()
    require(stat.S_ISDIR(info.st_mode) and not getattr(info, "st_file_attributes", 0) & 0x400, "Use a regular package directory")
    lock = Path(__file__).resolve().with_name('image-lock.json')
    image_lock = json.loads(lock.read_bytes())
    checked = verify(args.path.resolve(strict=True), args.expect_sha256, image_lock)
    print(f"T029_PACKAGE_PASS images={len(checked)} platform=linux/arm64", flush=True)
    if args.load:
        import_images(checked)


if __name__ == "__main__":
    try:
        main()
    except (OSError, KeyError, TypeError, ValueError, tarfile.TarError, subprocess.CalledProcessError) as error:
        raise SystemExit(f"Package rejected: {error}") from None
