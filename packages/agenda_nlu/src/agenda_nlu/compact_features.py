"""NumPy-only TF-IDF inference compatible with the saved subword profiles."""
from collections import Counter
from io import BytesIO
import json
import re
import unicodedata
import zipfile

import numpy as np


def command_prefix(text):
    """Factor out polite openers while preserving negation and Spanish ñ."""
    folded = unicodedata.normalize("NFC", text.casefold()).translate(str.maketrans("áéíóúü", "aeiouu"))
    words = re.findall(r"\w+", folded)
    if words[:2] == ["por", "favor"]:
        words = words[2:]
    if words and words[0] in ("podrias", "puedes", "necesito", "quiero"):
        words = words[1:]
    return " ".join(words[:3])


def _char_ngrams(text, minimum, maximum):
    for word in text.split():
        word = ' ' + word + ' '
        for length in range(minimum, maximum + 1):
            yield word[:length]
            offset = 0
            while offset + length < len(word):
                offset += 1
                yield word[offset:offset + length]
            if offset == 0:
                break


def _word_ngrams(text):
    words = re.findall(r'(?u)\b\w\w+\b', text)
    yield from words
    for index in range(len(words) - 1):
        yield words[index] + ' ' + words[index + 1]


def load_features(metadata_bytes, arrays_bytes):
    """Load only vocabulary and IDF data; never deserialize model weights."""
    if (not isinstance(metadata_bytes, bytes) or not 0 < len(metadata_bytes) <= 5_000_000 or
            not isinstance(arrays_bytes, bytes) or not 0 < len(arrays_bytes) <= 100_000_000):
        raise ValueError('Invalid feature artifact size')
    try:
        metadata = json.loads(metadata_bytes.decode('utf8'))
        if not isinstance(metadata, dict):
            raise ValueError('Invalid feature metadata')
        profile = metadata.get('profile', 'original')
        if profile not in ('original', 'prefix'):
            raise ValueError('Unknown feature profile')
        limits = (10000, 10000, 5000) if profile == 'prefix' else (10000, 10000)
        terms = metadata['terms']
        if not isinstance(terms, list) or len(terms) != len(limits):
            raise ValueError('Invalid feature groups')
        vocabularies = []
        for group, limit in zip(terms, limits):
            if (not isinstance(group, list) or not 0 < len(group) <= limit or
                    any(not isinstance(t, str) or not t or len(t) > 512 for t in group) or
                    len(set(group)) != len(group)):
                raise ValueError('Invalid vocabulary')
            vocabularies.append({term: index for index, term in enumerate(group)})
        with zipfile.ZipFile(BytesIO(arrays_bytes)) as archive:
            info = archive.infolist()
            if (len(info) > 10 or len({entry.filename for entry in info}) != len(info) or
                    sum(entry.file_size for entry in info) > 150_000_000):
                raise ValueError('Invalid compressed arrays')
            sizes = {entry.filename: entry.file_size for entry in info}
            if any(sizes.get(f'idf_{i}.npy', 0) > 65536 + len(group) * 4
                   for i, group in enumerate(terms)):
                raise ValueError('Oversized IDF array')
        idfs = []
        with np.load(BytesIO(arrays_bytes), allow_pickle=False) as arrays:
            for index, group in enumerate(terms):
                idf = arrays[f'idf_{index}']
                if (idf.shape != (len(group),) or idf.dtype != np.float32 or
                        not np.isfinite(idf).all() or (idf < 1).any()):
                    raise ValueError('Invalid IDF')
                idfs.append(idf.copy())
    except (KeyError, UnicodeError, json.JSONDecodeError, zipfile.BadZipFile, OSError, EOFError) as error:
        raise ValueError('Invalid feature artifact') from error

    def transform(text):
        if not isinstance(text, str) or not text.strip() or len(text) > 512:
            raise ValueError('Invalid utterance')
        lowered = text.lower()
        tokens = [_char_ngrams(lowered, 3, 5), _word_ngrams(lowered)]
        if profile == 'prefix':
            tokens.append(_char_ngrams(command_prefix(text), 2, 5))
        vectors = []
        for vocab, idf, grams in zip(vocabularies, idfs, tokens):
            frequencies = Counter(vocab[gram] for gram in grams if gram in vocab)
            vector = np.zeros(len(vocab), dtype=np.float32)
            if frequencies:
                indices = np.fromiter(frequencies, dtype=np.intp)
                counts = np.fromiter(frequencies.values(), dtype=np.float32)
                vector[indices] = (np.log(counts) + np.float32(1)) * idf[indices]
                norm = np.sqrt(np.sum(vector.astype(np.float64) ** 2))
                vector /= norm
            vectors.append(vector)
        return np.concatenate(vectors).reshape(1, -1)

    return transform
