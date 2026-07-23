let _hlsPromise: Promise<any> | null = null;

export async function loadHlsLib() {
  if (!_hlsPromise) {
    _hlsPromise = import('hls.js').then(m => m.default).catch(() => null);
  }
  return _hlsPromise;
}
