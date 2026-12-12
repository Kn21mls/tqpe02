"""Mix Kenney CC0 source stems into a small mono sprite. See docs/GOAL_PROGRESS.md.
Usage: python3 tools/bake-school-foley.py directory-with-ogg-files
"""
from array import array
from functools import lru_cache
from pathlib import Path
from subprocess import run
import sys

source = Path(sys.argv[1])
hz = 24000
mix = array('f')
slot = int(hz * .72)
ffmpeg = ['ffmpeg','-v','error','-nostdin']
pcm = ['-ar',str(hz),'-ac','1','-f','f32le']

@lru_cache(None)
def sound(name):
    raw = run(ffmpeg + ['-i',str(source / (name+'.ogg')),'-af','highpass=f=70,lowpass=f=9400',
                       *pcm,'-'],check=True,capture_output=True)
    data = array('f',raw.stdout)
    peak = max(map(abs,data))
    start = next(i for i,v in enumerate(data) if abs(v) > peak*.029)
    return array('f',(v/peak for v in data[max(0,start-80):]))

def cue(*layers):
    out = array('f',[0])*slot
    for name, level, offset in layers:
        head = int((.028+offset)*hz)
        for i,v in enumerate(sound(name)[:slot-head-960]):
            t = i+head
            out[t] += v*level * min(1,i/22,(slot-t-960)/1500)
    scale = .73/max(map(abs,out))
    mix.extend(v*scale for v in out)

for mat in ('concrete','wood','carpet','sport'):
    for i in range(4):
        shoe = 'footstep_'+('concrete' if mat=='sport' else mat)+'_00'+str(i)
        cue((shoe,.55 if mat=='sport' else .95,.003),
            ('footstep_'+str(i+2),.67 if mat=='sport' else .32,.029+i*.003),
            ('cloth_'+str(1+i),.047,0))
for i in (1,2):
    cue(('door_open_'+str(i),.76,.028),('metal_click',.38,0))
for i in (1,2):
    cue(('door_close_'+str(i),.8,.01),('metal_latch',.24,.047))
cue(('metal_latch',.8,0),('impactMetal_light_002',.39,.038))
cue(('impactTin_medium_000',.45,.016),('metal_click',.65,0))
for i in (1,2):
    cue(('cloth_'+str(i),.85,0),('cloth_'+str(i+2),.24,.041))
for material in ('impactSoft_heavy','impactTin_medium','impactWood_light'):
    for i in (0,1):
        cue((material+'_00'+str(i),1,0))
for i in (1,2):
    cue(('book_flip_'+str(i),.86,0),('cloth_'+str(i),.15,.02))
assert len(mix)==32*slot
run(ffmpeg+['-y',*pcm,'-i','-','-b:a','80k','-map_metadata','-1','dist/audio/foley.mp3'],
    input=mix.tobytes(),check=True)
