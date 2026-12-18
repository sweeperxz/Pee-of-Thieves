// Hardware / WebGL capability detection. Does not rely on GPU name alone:
// combines renderer features, texture limits, MSAA, cores, memory and DPR.
export class QualityDetector {
  static detect(renderer) {
    const info = {
      webgl2: false,
      gpu: 'unknown',
      vendor: 'unknown',
      maxTextureSize: 0,
      maxSamples: 0,
      maxAnisotropy: 1,
      dpr: (typeof window !== 'undefined' && window.devicePixelRatio) || 1,
      cores: (typeof navigator !== 'undefined' && navigator.hardwareConcurrency) || 4,
      memory: (typeof navigator !== 'undefined' && navigator.deviceMemory) || 4,
      software: false,
      score: 0,
      recommended: 'medium',
    };
    const gl = renderer?.getContext?.();
    if (!gl) return info;

    try {
      info.webgl2 = typeof WebGL2RenderingContext !== 'undefined' && gl instanceof WebGL2RenderingContext;
      const dbg = gl.getExtension('WEBGL_debug_renderer_info');
      if (dbg) {
        info.gpu = String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) || 'unknown');
        info.vendor = String(gl.getParameter(dbg.UNMASKED_VENDOR_WEBGL) || 'unknown');
      } else {
        info.gpu = String(gl.getParameter(gl.RENDERER) || 'unknown');
        info.vendor = String(gl.getParameter(gl.VENDOR) || 'unknown');
      }
      info.maxTextureSize = gl.getParameter(gl.MAX_TEXTURE_SIZE) || 0;
      info.maxSamples = info.webgl2 ? (gl.getParameter(gl.MAX_SAMPLES) || 0) : 0;
      info.maxAnisotropy = renderer.capabilities?.getMaxAnisotropy?.() || 1;
    } catch (e) { /* keep safe defaults */ }

    const g = info.gpu.toLowerCase();
    info.software = /swiftshader|llvmpipe|softpipe|software|basic render|microsoft basic/.test(g);

    let score = 0;
    if (info.software) {
      score = -100;
    } else {
      if (/rtx\s*\d{4}|radeon\s*rx\s*\d{4}|rx\s*\d{4}|geforce\s*(gtx|rtx)\s*\d{3,4}|apple\s*m[1-9]|arc\s*a\d{3}/.test(g)) score += 70;
      else if (/iris|arc|vega|radeon|geforce|quadro|adreno\s*7|mali-g7|apple gpu/.test(g)) score += 32;
      else if (/intel.*(hd|uhd) graphics/.test(g)) score += 8;
      if (info.maxTextureSize >= 16384) score += 14;
      else if (info.maxTextureSize >= 8192) score += 7;
      if (info.maxSamples >= 4) score += 8;
      if (info.cores >= 12) score += 8;
      else if (info.cores >= 8) score += 6;
      else if (info.cores >= 4) score += 2;
      if (info.memory >= 16) score += 8;
      else if (info.memory >= 8) score += 5;
      else if (info.memory >= 4) score += 2;
      if (info.dpr >= 2.5) score -= 15;
      else if (info.dpr <= 1.25) score += 4;
    }
    info.score = score;

    let rec;
    if (info.software || !info.webgl2) rec = 'low';
    else if (score < 30) rec = 'low';
    else if (score < 62) rec = 'medium';
    else if (score < 96) rec = 'high';
    else rec = 'ultra';
    info.recommended = rec;
    return info;
  }
}
