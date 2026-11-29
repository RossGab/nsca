// Build-time/static CSS conversion: no per-task DOM observer or relayout loop.
export function scaleFontDeclarations(text) {
  return text.replace(/font-size\s*:\s*(\d+(?:\.\d+)?)px/gi,
    (_, px) => `font-size:calc(${px}px * var(--apk-font-scale, 1))`)
    .replace(/(\bfont\s*:\s*(?:(?:normal|italic|oblique|bold|bolder|lighter|[1-9]00)\s+)*)(\d+(?:\.\d+)?)px/gi,
      (_, prefix, px) => `${prefix}calc(${px}px * var(--apk-font-scale, 1))`);
}
