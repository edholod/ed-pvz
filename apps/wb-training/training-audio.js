'use strict';

window.trainingAudio = (() => {
  const baseUrl = new URL('audio/', document.currentScript.src);
  let current;

  function preference(key, fallback) {
    try {
      return localStorage.getItem('wb-training-voice-' + key) ?? fallback;
    } catch {
      return fallback;
    }
  }

  function play(clip, { setting, speed } = {}) {
    if (!clip || (setting && preference(setting, 'true') !== 'true')) return;
    current?.pause();
    const audio = new Audio(new URL(clip + '.mp3', baseUrl));
    if (speed !== undefined) audio.playbackRate = speed;
    current = audio;
    audio.play().catch(() => {});
  }

  return { play };
})();
