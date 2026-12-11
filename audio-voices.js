// Reserve slots for important feedback, while bounding the total playing effects.
export function createVoiceBudget(limit = 12, reserved = 2) {
  const voices = new Set();
  let normalCount = 0;

  function release(voice, stop) {
    if (!voices.delete(voice)) return;
    if (!voice.important) normalCount--;
    voice.source.onended = null;
    if (stop) voice.source.stop();
    for (const node of voice.nodes) node.disconnect();
  }

  return {
    play(important, makeVoice) {
      if (!important && normalCount >= limit - reserved) return false;
      if (voices.size >= limit) {
        if (!important) return false;
        let oldestNormal;
        for (const voice of voices) {
          if (!voice.important) { oldestNormal = voice; break; }
        }
        if (!oldestNormal) return false;
        release(oldestNormal, true);
      }
      const voice = {...makeVoice(), important};
      voices.add(voice);
      if (!important) normalCount++;
      voice.source.onended = () => release(voice, false);
      try { voice.source.start(); }
      catch (error) {
        release(voice, false);
        throw error;
      }
      return true;
    },
    clear() {
      for (const voice of voices) release(voice, true);
    },
  };
}
