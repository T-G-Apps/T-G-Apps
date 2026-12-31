/* Loads the Canasta engine (canasta.wasm, built by build_canasta_wasm.sh) in a
 * worker, a page or Node. HEAP32 is read afresh each time: memory can grow. */
var createCanasta = (() => {
  const here = typeof document !== 'undefined' && document.currentScript
    ? document.currentScript.src
    : typeof self !== 'undefined' && self.location ? self.location.href : '';
  const bytes = async () => {
    if (typeof process !== 'undefined' && process.versions && process.versions.node) {
      return require('fs').readFileSync(require('path').join(__dirname, 'canasta.wasm'));
    }
    const answer = await fetch(new URL('canasta.wasm', here));
    if (!answer.ok) throw Error(`canasta.wasm: ${answer.status}`);
    return answer.arrayBuffer();
  };
  return async () => {
    const {instance} = await WebAssembly.instantiate(await bytes(), {
      env: {now: () => performance.now(), pow: Math.pow, exp: Math.exp},
    });
    const c = instance.exports;
    return {
      get HEAP32() { return new Int32Array(c.memory.buffer); },
      _malloc: c.malloc,
      _free: c.free,
      _cai_canasta_decide: c.cai_canasta_decide,
      _cai_canasta_advise: c.cai_canasta_advise,
      _cai_canasta_apply: c.cai_canasta_apply,
    };
  };
})();
if (typeof module !== 'undefined') module.exports = createCanasta;
