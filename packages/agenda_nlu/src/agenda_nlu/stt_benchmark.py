"""In-memory benchmark of the real local STT subprocess; outputs aggregate metrics only."""
import argparse
import json
import os
import queue
import subprocess
import sys
import threading
import time
import unicodedata
from pathlib import Path

from .voice_stream import MAX_SAMPLES, RATE, _HEADER

MAX_WAV_BYTES = _HEADER.size + MAX_SAMPLES * 2
DEADLINE_SECONDS = 60.0


def _normalize(text):
    # Keep letters/numbers and whitespace; punctuation does not become a word.
    value = unicodedata.normalize('NFKC', text).casefold()
    return ' '.join(''.join(c if c.isalnum() or c.isspace() else ' ' for c in value).split())


def _distance(reference, hypothesis):
    previous = list(range(len(hypothesis) + 1))
    for i, left in enumerate(reference, 1):
        current = [i]
        for j, right in enumerate(hypothesis, 1):
            current.append(min(current[-1] + 1, previous[j] + 1, previous[j-1] + (left != right)))
        previous = current
    return previous[-1]


def metrics(reference, transcript, critical=()):
    """Return counts and rates only, without copying text into the result."""
    if not isinstance(reference,str) or not isinstance(transcript,str):
        raise ValueError('Text required')
    ref, hyp = _normalize(reference), _normalize(transcript)
    if not ref or not isinstance(critical,(tuple,list)):
        raise ValueError('Nonempty reference required')
    words, heard = ref.split(), hyp.split()
    terms=[]
    for value in critical:
        if not isinstance(value,str) or not _normalize(value):
            raise ValueError('Invalid critical term')
        terms.append(_normalize(value).split())
    if any(not any(words[i:i+len(term)] == term for i in range(len(words)-len(term)+1)) for term in terms):
        raise ValueError('Critical term missing from reference')
    hits=sum(any(heard[i:i+len(term)] == term for i in range(len(heard)-len(term)+1)) for term in terms)
    return {'wer':_distance(words,heard)/len(words), 'cer':_distance(ref,hyp)/len(ref),
            'critical_total':len(terms), 'critical_preserved':hits,
            'critical_recall':hits/len(terms) if terms else None}


def _duration(wav, cap):
    if (not isinstance(wav,bytes) or type(cap) is not int or not _HEADER.size < cap <= MAX_WAV_BYTES
            or len(wav)>cap or len(wav)<_HEADER.size):
        raise ValueError('Invalid audio bounds')
    fields=_HEADER.unpack_from(wav)
    count=fields[-1]
    if (not 0<count<=MAX_SAMPLES*2 or count%2 or len(wav)!=_HEADER.size+count or fields!=
            (b'RIFF',count+36,b'WAVE',b'fmt ',16,1,1,RATE,RATE*2,2,16,b'data',count)):
        raise ValueError('Unsupported WAV')
    return count/(RATE*2)


def benchmark(wav: bytes, model: Path, reference: str, critical=(), *, cap=MAX_WAV_BYTES, timeout=DEADLINE_SECONDS):
    """Launch stt_turn with a trusted local model; never return utterance content."""
    try:
        duration=_duration(wav,cap)
        # Validate reference and critical terms before launching the child.
        metrics(reference,'',critical)
        model=Path(model)
        if not model.is_absolute() or not model.is_dir() or not 0 < timeout <= DEADLINE_SECONDS:
            return {'status':'unavailable'}
    except (ValueError, TypeError, OSError):
        return {'status':'invalid'}
    start=time.monotonic()
    process=None
    try:
        environment={key:os.environ[key] for key in ('SYSTEMROOT','TEMP','TMP','PYTHONPATH') if key in os.environ}
        if os.name == 'nt':
            # Vosk resolves Path.home() and prepends its DLL directory to PATH.
            for key in ('USERPROFILE', 'HOMEDRIVE', 'HOMEPATH'):
                if key in os.environ:
                    environment[key] = os.environ[key]
            environment['PATH'] = ''
        environment.update(AGENDA_STT_MODEL=str(model),PYTHONIOENCODING='utf-8')
        process=subprocess.Popen([sys.executable,'-P','-s','-B','-m','agenda_nlu.stt_turn'],stdin=subprocess.PIPE,
                                 stdout=subprocess.PIPE,stderr=subprocess.DEVNULL,env=environment)
        remaining=timeout-(time.monotonic()-start)
        if remaining<=0:
            raise subprocess.TimeoutExpired(process.args,timeout)
        output,_=process.communicate(input=wav,timeout=remaining)
        elapsed=time.monotonic()-start
        if elapsed>=timeout or process.returncode!=0 or len(output)>65536:
            return {'status':'unavailable'}
        value=json.loads(output.decode('utf-8'))
        if (not isinstance(value,dict) or set(value)!={'status','text'} or
                value['status']!='review_required' or not isinstance(value['text'],str) or
                not value['text'].strip() or len(value['text'])>512):
            return {'status':'unavailable'}
        result=metrics(reference,value['text'],critical)
        return {'status':'ok',**result,'duration_seconds':duration,'latency_seconds':elapsed,
                'real_time_factor':elapsed/duration}
    except (OSError, ValueError, TypeError, UnicodeError, subprocess.SubprocessError):
        if process is not None and process.poll() is None:
            process.kill()
            process.communicate()
        return {'status':'unavailable'}


def _read_with_deadline(stream, cap, timeout):
    """A stalled producer cannot keep the benchmark process alive indefinitely."""
    result=queue.Queue(maxsize=1)
    def read():
        # Read the file descriptor to avoid holding the buffered stdin lock
        # if the producer stalls and Python exits while this thread is alive.
        chunks = []
        remaining = cap + 1
        try:
            while remaining:
                chunk = os.read(stream.fileno(), min(65536, remaining))
                if not chunk:
                    break
                chunks.append(chunk)
                remaining -= len(chunk)
            result.put((True,b''.join(chunks)))
        except OSError:
            result.put((False,None))
    threading.Thread(target=read,daemon=True).start()
    try: ok,data=result.get(timeout=timeout)
    except queue.Empty: return None
    return data if ok else None


def main():
    parser=argparse.ArgumentParser(description='Benchmark local STT con WAV ficticio por stdin.')
    parser.add_argument('--model',type=Path,required=True)
    parser.add_argument('--reference',required=True)
    parser.add_argument('--critical',action='append',default=[])
    parser.add_argument('--max-bytes',type=int,default=MAX_WAV_BYTES)
    args=parser.parse_args()
    if os.name == 'nt':
        import msvcrt
        msvcrt.setmode(sys.stdin.fileno(), os.O_BINARY)
    start=time.monotonic()
    if not _HEADER.size < args.max_bytes <= MAX_WAV_BYTES:
        result={'status':'invalid'}
    else:
        data=_read_with_deadline(sys.stdin.buffer,args.max_bytes,DEADLINE_SECONDS)
        remaining=DEADLINE_SECONDS-(time.monotonic()-start)
        if data is None or remaining<=0:
            result={'status':'unavailable'}
        else:
            result=benchmark(data,args.model,args.reference,args.critical,cap=args.max_bytes,timeout=remaining)
    sys.stdout.write(json.dumps(result,ensure_ascii=False,separators=(',',':'),allow_nan=False)+'\n')


if __name__=='__main__': main()
