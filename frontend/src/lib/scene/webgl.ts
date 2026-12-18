/**
 * Whether this browser should draw the WebGL forms at all. Only hardware-accelerated
 * WebGL 2 counts: a software renderer (SwiftShader, llvmpipe) draws on the CPU and makes
 * the page stutter, which is worse than no motion. Checked once per page load.
 */

const SOFTWARE_RENDERER = /swiftshader|llvmpipe|softpipe|software|basic render/i;

let cached: boolean | undefined;

export function gpuWebGL(): boolean {
  if (cached !== undefined) return cached;
  cached = false;
  try {
    const canvas = document.createElement("canvas");
    const gl = canvas.getContext("webgl2", { failIfMajorPerformanceCaveat: true });
    if (!gl) return false;
    const info = gl.getExtension("WEBGL_debug_renderer_info");
    const renderer = info ? String(gl.getParameter(info.UNMASKED_RENDERER_WEBGL)) : "";
    cached = !SOFTWARE_RENDERER.test(renderer);
    gl.getExtension("WEBGL_lose_context")?.loseContext();
  } catch {
    cached = false;
  }
  return cached;
}

/** For `useSyncExternalStore`: the answer never changes after load. */
export const noSubscribe = () => () => {};

/** Compile and link a WebGL 2 program, or throw with the driver's message. */
export function program(gl: WebGL2RenderingContext, vertex: string, fragment: string): WebGLProgram {
  const compile = (type: number, source: string) => {
    const shader = gl.createShader(type);
    if (!shader) throw new Error("WebGL: could not create a shader");
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      throw new Error(`WebGL shader: ${gl.getShaderInfoLog(shader) ?? "unknown error"}`);
    }
    return shader;
  };
  const prog = gl.createProgram();
  if (!prog) throw new Error("WebGL: could not create a program");
  gl.attachShader(prog, compile(gl.VERTEX_SHADER, vertex));
  gl.attachShader(prog, compile(gl.FRAGMENT_SHADER, fragment));
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
    throw new Error(`WebGL link: ${gl.getProgramInfoLog(prog) ?? "unknown error"}`);
  }
  return prog;
}
