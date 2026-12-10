export function instrument() {
  const refs = new WeakMap();
  const st = (window.counts = { live: 0, peak: 0, charge: 0, peakCharge: 0, clones: 0, hits: 0, formats: {}, fail: false, reads: 0, readMs: 0, errors: [] });
  const proto = VideoFrame.prototype;
  const clone = proto.clone;
  proto.clone = function () {
    if (st.fail) throw Error('simulated clone failure');
    const copy = clone.call(this);
    const bpp = ['NV12', 'I420'].includes(this.format) ? 2 : 4;
    const charge = Math.ceil(this.codedWidth / 64) * Math.ceil(this.codedHeight / 64) * 4096 * bpp;
    refs.set(copy, charge);
    st.charge += charge;
    st.peakCharge = Math.max(st.peakCharge, st.charge);
    st.clones++;
    st.peak = Math.max(st.peak, ++st.live);
    st.formats[this.format] = (st.formats[this.format] ?? 0) + 1;
    return copy;
  };
  const close = proto.close;
  proto.close = function () {
    if (refs.has(this)) {
      st.live--;
      st.charge -= refs.get(this);
      refs.delete(this);
    }
    close.call(this);
  };
  const read = CanvasRenderingContext2D.prototype.getImageData;
  CanvasRenderingContext2D.prototype.getImageData = function (...args) {
    const start = performance.now();
    const image = read.apply(this, args);
    if (this.canvas.className === 'baked') {
      st.reads++;
      st.readMs += performance.now() - start;
    }
    return image;
  };
  const draw = CanvasRenderingContext2D.prototype.drawImage;
  CanvasRenderingContext2D.prototype.drawImage = function (frame, ...rest) {
    if (refs.has(frame)) st.hits++;
    return draw.call(this, frame, ...rest);
  };
  window.nsh = {
    postMessage(data) {
      const msg = JSON.parse(data);
      if (msg.type === 'error') st.errors.push(msg.message);
      window.dispatchEvent(new CustomEvent('bench-reply', { detail: msg }));
    },
  };
  window.ask = (msg, reply) =>
    new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(Error('Stage timeout ' + JSON.stringify(msg))), 8000);
      const listener = ({ detail }) => {
        if (detail.type !== reply) return;
        clearTimeout(timer);
        window.removeEventListener('bench-reply', listener);
        if (msg.request !== undefined && detail.request !== msg.request) reject(Error('wrong frame acknowledgement'));
        resolve(detail);
      };
      window.addEventListener('bench-reply', listener);
      window.postMessage(JSON.stringify(msg), '*');
    });
  window.visible = () => document.querySelector('canvas.baked')?.style.display === '';
  window.settle = async () => {
    const end = performance.now() + 5000;
    while (!visible()) {
      if (performance.now() > end) throw Error('no exact frame');
      await new Promise(requestAnimationFrame);
    }
  };
}
