import {createBodyContact} from './body-contact-foley.js';

// Layout of tools/bake-school-foley.py. The original synth is the immediate
// fallback during download, on offline devices and on decode errors.
const banks = {hard:[0,4], wood:[4,4], soft:[8,4], sport:[12,4],
  open:[16,2], close:[18,2], unlock:[20,1], latch:[21,1], sleeve:[22,2],
  thump:[24,2], tin:[26,2], tap:[28,2], paper:[30,2]};

export function splitFoley(context, decoded, random = Math.random) {
  const data = decoded.getChannelData(0);
  const span = Math.round(decoded.sampleRate*.72);
  if (data.length < 32*span-64) return null;
  const clips = Array.from({length:32}, (_,index) => {
    const slice=data.subarray(index*span,(index+1)*span);
    const clip=context.createBuffer(1,slice.length,decoded.sampleRate);
    clip.getChannelData(0).set(slice);
    return clip;
  });
  const last = new Map();
  const bodyClips = [];
  return name => {
    // Body contact has its own alternation, never a draw from either bank.
    const bank = name === 'body' ? 'thump' : name;
    if (!Object.hasOwn(banks,bank)) return null;
    const [start,n] = banks[bank];
    const prev = last.get(name);
    const choice = prev === undefined ? Math.floor(random()*n) : (prev+1+Math.floor(random()*(n-1)))%n;
    last.set(name,choice);
    if (name === 'body') {
      return bodyClips[choice] ??= createBodyContact(context, clips[start+choice], clips[banks.sleeve[0]+choice]);
    }
    return clips[start+choice];
  };
}

export async function loadFoley(context) {
  try {
    const response=await fetch('audio/foley.mp3');
    if (!response.ok) return null;
    return splitFoley(context,await context.decodeAudioData(await response.arrayBuffer()));
  } catch { return null; }
}
