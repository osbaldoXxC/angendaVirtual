"""Build a local Docker compatibility lab from hash-pinned public dependencies only."""
from hashlib import sha256
import json
from pathlib import Path
import subprocess
import sys
import tarfile
from tempfile import TemporaryDirectory
from urllib.request import urlopen

LOCK = Path(__file__).with_name("arm64-wheels.json")
DOCKERFILE = """FROM python@sha256:44cf1793efa7c7a476bb0f2cff81443f4a072c90c1cb127e2924933daa3e8c64
RUN sed -i 's|http://deb.debian.org|https://deb.debian.org|g' /etc/apt/sources.list.d/debian.sources && apt-get update && apt-get install --no-install-recommends -y libatomic1=12.2.0-14+deb12u1
COPY *.whl /wheels/
COPY srt.py /usr/local/lib/python3.12/site-packages/
RUN python -m pip install --no-deps --no-index --no-cache-dir --no-compile /wheels/*.whl
ENV OPENBLAS_NUM_THREADS=1 OMP_NUM_THREADS=1 PYTHONDONTWRITEBYTECODE=1 PYTHONPATH=/work/packages/agenda_nlu/src
USER 65534:65534
RUN python -c "import vosk,pycrfsuite"
"""


def prepare(target, cache=None):
    for filename, checksum in json.loads(LOCK.read_text(encoding="utf8")).items():
        if Path(filename).name != filename or not filename.endswith((".whl", ".tar.gz")):
            raise ValueError("Unexpected distribution path")
        if cache:
            data = (cache / filename).read_bytes()
        else:
            package, version = filename.removesuffix(".tar.gz").split("-")[:2]
            with urlopen(f"https://pypi.org/pypi/{package}/{version}/json", timeout=30) as response:
                spec = next(item for item in json.load(response)["urls"] if item["filename"] == filename)
            if spec["yanked"] or not spec["url"].startswith("https://files.pythonhosted.org/"):
                raise ValueError("Unexpected distribution source")
            with urlopen(spec["url"], timeout=120) as response:
                data = response.read()
        if sha256(data).hexdigest() != checksum:
            raise ValueError(f"Unexpected hash for {filename}")
        (target / filename).write_bytes(data)
    with tarfile.open(target / "srt-3.5.3.tar.gz") as archive:
        (target / "srt.py").write_bytes(archive.extractfile("srt-3.5.3/srt.py").read())
    (target / "Dockerfile").write_text(DOCKERFILE, encoding="ascii")


if __name__ == "__main__":
    if len(sys.argv) > 2:
        sys.exit("Usage: build_arm_lab.py [verified_distribution_cache]")
    with TemporaryDirectory(prefix="agenda-arm-build-") as tmp:
        folder = Path(tmp)
        prepare(folder, Path(sys.argv[1]) if len(sys.argv) == 2 else None)
        subprocess.run(["docker", "build", "--platform=linux/arm64", "--iidfile",
                        str(folder / "image-id"), str(folder)], check=True)
        print((folder / "image-id").read_text(encoding="ascii").strip())
