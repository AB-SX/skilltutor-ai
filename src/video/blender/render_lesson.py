"""Run with system Python from repository root; requires ffmpeg and Blender."""
import argparse
import array
import json
import math
import os
from pathlib import Path
import re
import shutil
import subprocess
import tempfile
import wave

p=argparse.ArgumentParser()
p.add_argument('lesson')
p.add_argument('--segments',type=int,default=0,help='Limit to first N segments for testing')
p.add_argument('--blender',default=os.environ.get('BLENDER','/Applications/Blender.app/Contents/MacOS/Blender'))
args=p.parse_args()
if not re.fullmatch(r'[A-Za-z0-9_-]+',args.lesson) or args.segments<0:
    p.error('Invalid lesson or segment count')
source=Path('build')/args.lesson
script=json.loads((source/'script.json').read_text())
segments=script['segments'][:args.segments or None]
if not segments: raise ValueError('No segments')
out=Path('build/blender-lessons')/args.lesson
out.mkdir(parents=True,exist_ok=True)
def run(*cmd):
    subprocess.run([str(x) for x in cmd],check=True)
frames=[]
pcm=bytearray()
subtitles=[]
def stamp(frame):
    ms=round(frame*1000/24)
    return f'{ms//3600000:02}:{ms//60000%60:02}:{ms//1000%60:02},{ms%1000:03}'
for i,seg in enumerate(segments):
    speaker=seg.get('speaker')
    if speaker not in ('tutor','learner'):
        raise ValueError(f'Segment {i} needs tutor or learner speaker')
    audio=source/f'narration-{i:02}.mp3'
    raw=subprocess.check_output(['ffmpeg','-v','error','-i',str(audio),'-f','s16le','-ac','1','-ar','24000','-'])
    if not raw: raise ValueError(f'Empty audio: {audio}')
    samples=array.array('h',raw)
    if __import__('sys').byteorder!='little': samples.byteswap()
    start=len(frames)
    levels=[]
    for j in range(0,len(samples),1000):
        block=samples[j:j+1000]
        rms=math.sqrt(sum(v*v for v in block)/len(block))
        levels.append(rms)
    peak=max(500,max(levels))
    for rms in levels:
        frames.append({'speaker':speaker,'level':min(1,max(0,(rms-100)/peak)*1.5)})
    pcm.extend(raw)
    pcm.extend(bytes(len(levels)*2000-len(raw)))
    caption=seg.get('subtitle') or seg['narration']
    subtitles.append(f'{i+1}\n{stamp(start)} --> {stamp(len(frames))}\n{caption}\n')
(out/'timeline.json').write_text(json.dumps({'frames':frames}))
(out/'captions.srt').write_text('\n'.join(subtitles),encoding='utf-8')
with wave.open(str(out/'dialogue.wav'),'wb') as w:
    w.setnchannels(1);w.setsampwidth(2);w.setframerate(24000);w.writeframes(pcm)
with tempfile.TemporaryDirectory(prefix='frames-',dir=out) as tmp:
    run(args.blender,'--background','--python-exit-code','1','--python','src/video/blender/cinematic.py','--','--timeline',out/'timeline.json','--out',tmp)
    target=out/'lesson.mp4'
    run('ffmpeg','-y','-framerate','24','-start_number','1','-i',Path(tmp)/'frame-%04d.png','-i',out/'dialogue.wav','-i',out/'captions.srt','-map','0:v','-map','1:a','-map','2:s','-c:v','libx264','-pix_fmt','yuv420p','-c:a','aac','-c:s','mov_text','-movflags','+faststart','-shortest',target)
    shutil.copy2(Path(tmp)/'cinematic.blend',out/'cinematic.blend')
print(f'Video: {target} ({len(frames)/24:.1f} seconds). No API calls made.')
