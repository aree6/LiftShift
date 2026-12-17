import React, { useRef, useEffect, useState } from 'react';
import { Renderer, Program, Triangle, Mesh } from 'ogl';
import type { LightRaysProps, Uniforms, RaysOrigin } from './lightRaysTypes';
import { DEFAULT_RAYS_COLOR } from './lightRaysTypes';
import { FRAG_SHADER, VERT_SHADER } from './lightRaysShaders';
import { getAnchorAndDir, hexToRgb } from './lightRaysUtils';

// Keep probe attributes aligned with OGL's Renderer defaults so the second
// getContext() call reuses the context we already verified.
const WEBGL_CONTEXT_ATTRIBUTES: WebGLContextAttributes = {
  alpha: true,
  depth: true,
  stencil: false,
  antialias: false,
  premultipliedAlpha: false,
  preserveDrawingBuffer: false,
  powerPreference: 'default'
};

const createRenderableCanvas = (): HTMLCanvasElement | null => {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  try {
    const gl =
      canvas.getContext('webgl2', WEBGL_CONTEXT_ATTRIBUTES) ||
      canvas.getContext('webgl', WEBGL_CONTEXT_ATTRIBUTES);
    if (!gl) return null;
  } catch {
    return null;
  }
  return canvas;
};

const LightRays: React.FC<LightRaysProps> = ({
  raysOrigin = 'top-center' as RaysOrigin,
  raysColor = DEFAULT_RAYS_COLOR,
  raysSpeed = 1,
  lightSpread = 1,
  rayLength = 2,
  pulsating = false,
  fadeDistance = 1.0,
  saturation = 1.0,
  followMouse = true,
  mouseInfluence = 0.1,
  noiseAmount = 0.0,
  distortion = 0.0,
  className = ''
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const uniformsRef = useRef<Uniforms | null>(null);
  const rendererRef = useRef<Renderer | null>(null);
  const mouseRef = useRef({ x: 0.5, y: 0.5 });
  const smoothMouseRef = useRef({ x: 0.5, y: 0.5 });
  const animationIdRef = useRef<number | null>(null);
  const meshRef = useRef<Mesh | null>(null);
  // Effect-time accumulator so hidden-tab gaps don't fast-forward the shader.
  const visibleTimeRef = useRef(0);
  const lastVisibleTRef = useRef<number | null>(null);
  const cleanupFunctionRef = useRef<(() => void) | null>(null);
  const [isVisible, setIsVisible] = useState(false);
  const observerRef = useRef<IntersectionObserver | null>(null);

  useEffect(() => {
    if (!containerRef.current) return;

    observerRef.current = new IntersectionObserver(
      entries => {
        const entry = entries[0];
        setIsVisible(entry.isIntersecting);
      },
      { threshold: 0.1 }
    );

    observerRef.current.observe(containerRef.current);

    return () => {
      if (observerRef.current) {
        observerRef.current.disconnect();
        observerRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    if (!isVisible || !containerRef.current) return;

    if (cleanupFunctionRef.current) {
      cleanupFunctionRef.current();
      cleanupFunctionRef.current = null;
    }

    let cancelled = false;

    const initializeWebGL = async () => {
      if (!containerRef.current) return;

      await new Promise(resolve => setTimeout(resolve, 10));

      if (cancelled || !containerRef.current) return;

      // Probe WebGL support before constructing OGL's Renderer. When context
      // creation fails OGL logs 'unable to create webgl context' and then
      // throws on `gl.renderer = this` ("Cannot set properties of null").
      const canvas = createRenderableCanvas();
      if (!canvas) return;

      let renderer: Renderer;
      try {
        renderer = new Renderer({
          canvas,
          // Cap DPR: fullscreen fragment shader at DPR 2 is pure GPU cost
          // with no visible gain for soft light rays.
          dpr: Math.min(window.devicePixelRatio, 1.5),
          alpha: true
        });
      } catch {
        return;
      }
      rendererRef.current = renderer;

      try {
        const gl = renderer.gl;
        gl.canvas.style.width = '100%';
        gl.canvas.style.height = '100%';

        while (containerRef.current.firstChild) {
          containerRef.current.removeChild(containerRef.current.firstChild);
        }
        containerRef.current.appendChild(gl.canvas);

        const uniforms: Uniforms = {
          iTime: { value: 0 },
          iResolution: { value: [1, 1] },

          rayPos: { value: [0, 0] },
          rayDir: { value: [0, 1] },

          raysColor: { value: hexToRgb(raysColor) },
          raysSpeed: { value: raysSpeed },
          lightSpread: { value: lightSpread },
          rayLength: { value: rayLength },
          pulsating: { value: pulsating ? 1.0 : 0.0 },
          fadeDistance: { value: fadeDistance },
          saturation: { value: saturation },
          mousePos: { value: [0.5, 0.5] },
          mouseInfluence: { value: mouseInfluence },
          noiseAmount: { value: noiseAmount },
          distortion: { value: distortion }
        };
        uniformsRef.current = uniforms;

        const geometry = new Triangle(gl);
        const program = new Program(gl, {
          vertex: VERT_SHADER,
          fragment: FRAG_SHADER,
          uniforms
        });
        const mesh = new Mesh(gl, { geometry, program });
        meshRef.current = mesh;

        const updatePlacement = () => {
          if (!containerRef.current || !renderer) return;

          renderer.dpr = Math.min(window.devicePixelRatio, 1.5);

          const { clientWidth: wCSS, clientHeight: hCSS } = containerRef.current;
          renderer.setSize(wCSS, hCSS);

          const dpr = renderer.dpr;
          const w = wCSS * dpr;
          const h = hCSS * dpr;

          uniforms.iResolution.value = [w, h];

          const { anchor, dir } = getAnchorAndDir(raysOrigin, w, h);
          uniforms.rayPos.value = anchor;
          uniforms.rayDir.value = dir;
        };

        const loop = (t: number) => {
          if (!rendererRef.current || !uniformsRef.current || !meshRef.current) {
            return;
          }

          // Hidden tab: skip GPU work, keep the rAF chain alive for resume.
          // Freeze effect time too — wall-clock rAF timestamps leap across the
          // hidden gap and would otherwise cause a visible time skip on return.
          if (document.hidden) {
            lastVisibleTRef.current = t;
            animationIdRef.current = requestAnimationFrame(loop);
            return;
          }
          if (lastVisibleTRef.current !== null) {
            visibleTimeRef.current += Math.min(t - lastVisibleTRef.current, 100);
          }
          lastVisibleTRef.current = t;

          uniforms.iTime.value = visibleTimeRef.current * 0.001;

          if (followMouse && mouseInfluence > 0.0) {
            const smoothing = 0.92;

            smoothMouseRef.current.x = smoothMouseRef.current.x * smoothing + mouseRef.current.x * (1 - smoothing);
            smoothMouseRef.current.y = smoothMouseRef.current.y * smoothing + mouseRef.current.y * (1 - smoothing);

            uniforms.mousePos.value = [smoothMouseRef.current.x, smoothMouseRef.current.y];
          }

          try {
            renderer.render({ scene: mesh });
            animationIdRef.current = requestAnimationFrame(loop);
          } catch (error) {
            console.warn('WebGL rendering error:', error);
            return;
          }
        };

        window.addEventListener('resize', updatePlacement);
        updatePlacement();
        animationIdRef.current = requestAnimationFrame(loop);

        cleanupFunctionRef.current = () => {
          if (animationIdRef.current) {
            cancelAnimationFrame(animationIdRef.current);
            animationIdRef.current = null;
          }

          window.removeEventListener('resize', updatePlacement);

          if (renderer) {
            try {
              const canvas = renderer.gl.canvas;
              const loseContextExt = renderer.gl.getExtension('WEBGL_lose_context');
              if (loseContextExt) {
                loseContextExt.loseContext();
              }

              if (canvas && canvas.parentNode) {
                canvas.parentNode.removeChild(canvas);
              }
            } catch (error) {
              console.warn('Error during WebGL cleanup:', error);
            }
          }

          rendererRef.current = null;
          uniformsRef.current = null;
          meshRef.current = null;
        };
      } catch {
        // Tear down a partially initialized renderer so the page keeps working
        // without WebGL (older devices, blocked contexts, shader failures).
        try {
          const gl = renderer.gl;
          if (gl) {
            const loseContextExt = gl.getExtension('WEBGL_lose_context');
            if (loseContextExt) loseContextExt.loseContext();
            if (gl.canvas?.parentNode) gl.canvas.parentNode.removeChild(gl.canvas);
          }
        } catch {
          // ignore cleanup failure
        }
        rendererRef.current = null;
        uniformsRef.current = null;
        meshRef.current = null;
      }
    };

    initializeWebGL().catch(() => {});

    return () => {
      cancelled = true;
      if (cleanupFunctionRef.current) {
        cleanupFunctionRef.current();
        cleanupFunctionRef.current = null;
      }
    };
  }, [
    isVisible,
    raysOrigin,
    raysColor,
    raysSpeed,
    lightSpread,
    rayLength,
    pulsating,
    fadeDistance,
    saturation,
    followMouse,
    mouseInfluence,
    noiseAmount,
    distortion
  ]);

  useEffect(() => {
    if (!uniformsRef.current || !containerRef.current || !rendererRef.current) return;

    const u = uniformsRef.current;
    const renderer = rendererRef.current;

    u.raysColor.value = hexToRgb(raysColor);
    u.raysSpeed.value = raysSpeed;
    u.lightSpread.value = lightSpread;
    u.rayLength.value = rayLength;
    u.pulsating.value = pulsating ? 1.0 : 0.0;
    u.fadeDistance.value = fadeDistance;
    u.saturation.value = saturation;
    u.mouseInfluence.value = mouseInfluence;
    u.noiseAmount.value = noiseAmount;
    u.distortion.value = distortion;

    const { clientWidth: wCSS, clientHeight: hCSS } = containerRef.current;
    const dpr = renderer.dpr;
    const { anchor, dir } = getAnchorAndDir(raysOrigin, wCSS * dpr, hCSS * dpr);
    u.rayPos.value = anchor;
    u.rayDir.value = dir;
  }, [
    raysColor,
    raysSpeed,
    lightSpread,
    raysOrigin,
    rayLength,
    pulsating,
    fadeDistance,
    saturation,
    mouseInfluence,
    noiseAmount,
    distortion
  ]);

  useEffect(() => {
    const handleMouseMove = (e: MouseEvent) => {
      if (!containerRef.current || !rendererRef.current) return;
      const rect = containerRef.current.getBoundingClientRect();
      const x = (e.clientX - rect.left) / rect.width;
      const y = (e.clientY - rect.top) / rect.height;
      mouseRef.current = { x, y };
    };

    if (followMouse) {
      window.addEventListener('mousemove', handleMouseMove, { passive: true });
      return () => window.removeEventListener('mousemove', handleMouseMove);
    }
  }, [followMouse]);

  return (
    <div
      ref={containerRef}
      className={`w-full h-full pointer-events-none z-[3] overflow-hidden relative ${className}`.trim()}
    />
  );
};

export default LightRays;
