"""Build selective review rounds and apply explicit owner corrections by partition."""
import argparse
from collections import Counter
from pathlib import Path
import json
import os
import stat

from .active_learning import review_payload, private_form, verify_selective
from .owner_approval import local_directory, owner_key
from .curation import prepare as prepare_next
from .pilot import digest


def decisions(directory, inbox, key):
    """Accept partial approvals. Never resolve inconsistent versions by modification time."""
    accepted, conflicts, invalid = {}, set(), []
    for path in sorted(inbox.glob("Agenda-ML-selectiva*.json")):
        if path.is_symlink() or not path.is_file():
            continue
        try:
            records = verify_selective(path, directory, key)
        except (OSError, ValueError, KeyError, TypeError, AttributeError, OverflowError):
            invalid.append(path.name)
            continue
        for identity, record in records.items():
            if identity in accepted:
                fields = ("intents","entities","context","flags","split_required")
                if any(record.get(k)!=accepted[identity].get(k) for k in fields):
                    conflicts.add(identity)
                    continue
            accepted[identity] = record
    for identity in conflicts:
        accepted.pop(identity, None)
    for identity in accepted:
        seen = set()
        while identity in accepted:
            if identity in seen:
                raise ValueError("Cycle between reviewed dialogue turns")
            seen.add(identity)
            identity = accepted[identity]["context"]["previous_id"]
    return accepted, sorted(conflicts), invalid


def _render_round(directory, reviewed, *, scores=None, curation=None):
    if scores is None:
        from .auto_pipeline import current_model
        scores = current_model(directory)/"train_scores.jsonl"
    if curation is None and (directory/"cycle.json").exists():
        curation = json.loads((directory/"cycle.json").read_text("utf8"))
    ignored = set(reviewed) | set((curation or {}).get("conflicts", []))
    payload = review_payload(directory, scores, frozenset(ignored), curation=curation)
    if not payload["rows"]:
        return None, {"remaining":0}
    html = private_form(payload,owner_key(create=True)).encode('utf8')
    blind = sum(row["blind"] for row in payload["rows"])
    return html, dict(active=len(payload["rows"])-blind, independent=blind,
                      reasons=dict(Counter(k for row in payload["rows"] for k in row["reasons"])))


def _private_directory(directory):
    """Reject linked paths and working trees, including broken .git links."""
    absolute = Path(os.path.abspath(directory))
    for folder in (absolute, *absolute.parents):
        if folder.is_symlink() or (hasattr(folder, 'is_junction') and folder.is_junction()):
            raise ValueError('Private directory cannot contain links')
        if os.path.lexists(folder/'.git'):
            raise ValueError('Private directory must be outside version control')
    if not absolute.is_dir():
        raise ValueError('Private directory does not exist')
    return absolute


def write_round(directory, output, reviewed, *, scores=None, curation=None):
    output = Path(output)
    _private_directory(output.parent)
    if os.path.lexists(output) or output.suffix.lower() != '.html':
        raise ValueError('Use a fresh private HTML path outside version control')
    html, result = _render_round(directory,reviewed,scores=scores,curation=curation)
    if html is not None:
        with output.open('xb') as stream:
            stream.write(html)
    return result


def write_cycle_round(directory, home, reviewed, *, scores=None, curation=None):
    """Reuse a private form only after checking the full content and file identity."""
    home = _private_directory(home)
    html, result = _render_round(directory,reviewed,scores=scores,curation=curation)
    if not html:
        return result
    path = home / ('Revision-selectiva-' + digest(html) + '.html')
    flags = getattr(os, 'O_BINARY', 0) | getattr(os, 'O_NOFOLLOW', 0)
    try:
        descriptor = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL | flags, 0o600)
    except FileExistsError:
        before = path.lstat()
        if not stat.S_ISREG(before.st_mode) or before.st_nlink != 1:
            raise ValueError('Existing review form is not an unlinked regular file')
        descriptor = os.open(path, os.O_RDONLY | flags)
        with os.fdopen(descriptor, 'rb') as stream:
            opened = os.fstat(stream.fileno())
            if (not stat.S_ISREG(opened.st_mode) or opened.st_nlink != 1 or
                    (opened.st_dev,opened.st_ino) != (before.st_dev,before.st_ino) or
                    opened.st_size != len(html) or stream.read(len(html)+1) != html):
                raise ValueError('Existing review form does not match its content')
            after = path.lstat()
            if (after.st_dev,after.st_ino,after.st_nlink) != (opened.st_dev,opened.st_ino,1):
                raise ValueError('Review form changed during verification')
    else:
        with os.fdopen(descriptor, 'wb') as stream:
            stream.write(html)
    return {**result, 'private_form':path.name}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("action",choices=["inbox","form","prepare"])
    parser.add_argument("--directory",type=Path,default=local_directory()/"weak")
    parser.add_argument("--inbox",type=Path,default=Path.home()/"Downloads")
    parser.add_argument("--output",type=Path)
    args=parser.parse_args()
    approved, conflicts, invalid = decisions(args.directory,args.inbox,owner_key(create=args.action=="form"))
    result = dict(approved=len(approved), conflicts=conflicts, invalid=invalid)
    if args.action=="form":
        if not args.output:
            parser.error("Provide --output")
        result.update(write_round(args.directory,args.output,set(approved)|set(conflicts)))
    if args.action=="prepare":
        result.update(prepare_next(args.directory, approved, conflicts))
    print(json.dumps(result,ensure_ascii=False))


if __name__=="__main__":
    main()
