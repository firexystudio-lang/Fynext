'use strict';

// A separate process, so that recognizing speech never blocks the interface.
// Sound comes in on stdin (16 kHz, 16 bit, mono); results go out as messages.
if (process.argv[2] === 'serve' && process.send) {
  const { directory, prefix, vad: vadFile, language, threads } = JSON.parse(process.argv[3]);
  const path = require('path');
  const WINDOW = 512;
  let sherpa;
  try {
    sherpa = require('sherpa-onnx-node');
  } catch (err) {
    process.send({ type: 'error', message: `The speech package is missing or does not work here. Run "npm install" in the Fynext folder. (${String(err.message).split('\n')[0].slice(0, 200)})` }, () => process.exit(1));
    return;
  }
  const file = (name) => path.join(directory, `${prefix}-${name}`);
  const recognizer = new sherpa.OfflineRecognizer({
    featConfig: { sampleRate: 16000, featureDim: 80 },
    modelConfig: {
      whisper: { encoder: file('encoder.int8.onnx'), decoder: file('decoder.int8.onnx'), language, task: 'transcribe', tailPaddings: -1 },
      tokens: file('tokens.txt'), numThreads: threads, provider: 'cpu', debug: 0
    }
  });
  const makeVad = () => new sherpa.Vad({
    sileroVad: { model: vadFile, threshold: 0.5, minSilenceDuration: 0.9, minSpeechDuration: 0.3, maxSpeechDuration: 26, windowSize: WINDOW },
    sampleRate: 16000, numThreads: 1, provider: 'cpu', debug: 0
  }, 60);
  let vad = makeVad();
  let rest = Buffer.alloc(0);
  let speaking = false;
  let levelAt = 0;

  const drain = () => {
    while (!vad.isEmpty()) {
      const { samples } = vad.front(false);
      vad.pop();
      process.send({ type: 'busy' });
      const stream = recognizer.createStream();
      stream.acceptWaveform({ sampleRate: 16000, samples });
      recognizer.decode(stream);
      process.send({ type: 'text', text: recognizer.getResult(stream).text, seconds: samples.length / 16000 });
    }
  };
  process.stdin.on('data', (chunk) => {
    rest = rest.length ? Buffer.concat([rest, chunk]) : chunk;
    while (rest.length >= WINDOW * 2) {
      const samples = new Float32Array(WINDOW);
      let energy = 0;
      for (let i = 0; i < WINDOW; i += 1) {
        samples[i] = rest.readInt16LE(i * 2) / 32768;
        energy += samples[i] * samples[i];
      }
      rest = rest.subarray(WINDOW * 2);
      vad.acceptWaveform(samples);
      if (vad.isDetected() !== speaking) {
        speaking = !speaking;
        process.send({ type: 'speech', on: speaking });
      }
      if (Date.now() - levelAt > 90) {
        levelAt = Date.now();
        process.send({ type: 'level', value: Math.min(1, Math.sqrt(energy / WINDOW) * 9) });
      }
      drain();
    }
  });
  process.on('message', (message) => {
    if (message.type !== 'reset') return;
    // What was said before the microphone was turned on again does not count.
    vad = makeVad();
    rest = Buffer.alloc(0);
    speaking = false;
  });
  process.on('disconnect', () => process.exit(0));
  process.send({ type: 'ready' });
}
