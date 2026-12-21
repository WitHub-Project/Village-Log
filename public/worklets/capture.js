/* global AudioWorkletProcessor, registerProcessor, sampleRate */
// マイクの音を16kHz・モノラルにして、押している間だけ speech Worker へ渡す（REAL-11）。
// 押していない間の音はどこにも渡さず、その場で捨てる。音は保存しない。
const FRAME = 512; // 32ms

class VillageLogCapture extends AudioWorkletProcessor {
  constructor() {
    super();
    this.out = null;
    this.active = 0; // 押している回の番号（0 は押していない）
    this.closed = false;
    this.reset();
    this.port.onmessage = ({ data }) => {
      if (data.port) this.out = data.port;
      else if (data.begin) {
        this.reset();
        this.active = data.begin;
        this.out.postMessage({ begin: data.begin });
      } else if (data.end) {
        if (this.active === data.end && this.n > 0) this.send(this.buf.slice(0, this.n));
        this.active = 0;
        this.reset();
        this.out.postMessage({ end: data.end });
      } else if (data.close) this.closed = true;
    };
  }

  reset() {
    this.buf = new Float32Array(FRAME);
    this.n = 0;
    this.pos = 0;
    this.sum = 0;
    this.count = 0;
  }

  send(frame) {
    this.out.postMessage(frame, [frame.buffer]);
  }

  push(sample) {
    this.buf[this.n++] = sample;
    if (this.n < FRAME) return;
    this.send(this.buf);
    this.buf = new Float32Array(FRAME);
    this.n = 0;
  }

  process(inputs) {
    const input = inputs[0] && inputs[0][0];
    if (this.active && input) {
      const ratio = sampleRate / 16000;
      for (let i = 0; i < input.length; i++) {
        // 平均で間引く（簡単なローパスを兼ねる。16kHz ならそのまま）
        this.sum += input[i];
        this.count++;
        this.pos++;
        if (this.pos >= ratio) {
          this.pos -= ratio;
          this.push(this.sum / this.count);
          this.sum = 0;
          this.count = 0;
        }
      }
    }
    return !this.closed;
  }
}

registerProcessor('village-log-capture', VillageLogCapture);
