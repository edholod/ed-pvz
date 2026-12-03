'use strict';

window.trainingAudio = (() => {
  const baseUrl = new URL('audio/', document.currentScript.src);
  let current;
  const recordedCells = new Set([5, 71, 82, 123, 162, 163, 181, 194, 215, 252, 284, 286, 297, 305, 351, 370]);

  function preference(key, fallback) {
    try {
      return localStorage.getItem('wb-training-voice-' + key) ?? fallback;
    } catch {
      return fallback;
    }
  }

  function play(clip, { setting, speed, onFinished } = {}) {
    if (!clip || (setting && preference(setting, 'true') !== 'true')) return;
    current?.pause();
    const audio = new Audio(new URL(clip + '.mp3', baseUrl));
    if (speed !== undefined) audio.playbackRate = speed;
    current = audio;
    let finished = false;
    function finish() {
      if (finished) return;
      finished = true;
      onFinished?.();
    }
    if (onFinished) {
      audio.addEventListener('ended', finish, { once: true });
      audio.addEventListener('error', finish, { once: true });
    }
    audio.play().catch(finish);
  }

  function playCell(cell, options = {}) {
    const number = Number(cell);
    if (!recordedCells.has(number) || (options.setting && preference(options.setting, 'true') !== 'true')) return false;
    play('woman/cells/' + number, options);
    return true;
  }

  return { play, playCell };
})();
