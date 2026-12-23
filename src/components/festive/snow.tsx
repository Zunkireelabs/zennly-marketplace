"use client";

import { useEffect, useRef } from "react";
import { useChristmas } from "./christmas";

/** Light white snow with depth, fading as it falls. three.js is fetched only when it will actually show. */
export function Snow() {
  const canvas = useRef<HTMLCanvasElement>(null);
  const on = useChristmas();

  useEffect(() => {
    const el = canvas.current;
    if (!on || !el || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let stop = () => {};
    let gone = false;
    import("three").then((THREE) => {
      if (gone) return;
      let renderer: InstanceType<typeof THREE.WebGLRenderer>;
      try {
        renderer = new THREE.WebGLRenderer({ canvas: el, alpha: true, antialias: false });
      } catch {
        return; // no WebGL: no snow
      }
      const count = innerWidth < 640 ? 55 : 120;
      const positions = new Float32Array(count * 3);
      for (let i = 0; i < count; i++) positions.set([Math.random() * 24 - 12, Math.random() * 14 - 7, Math.random() * 8 - 4], i * 3);
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
      const material = new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        uniforms: { time: { value: 0 }, scale: { value: 1 } },
        vertexShader: `
          uniform float time; uniform float scale; varying float fade; varying float star;
          void main() {
            vec3 p = position;
            p.y = mod(p.y - time * (0.55 + 0.05 * p.z) + 7.0, 14.0) - 7.0;
            p.x += sin(time * 0.6 + position.y * 2.0) * 0.25;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
            float twinkle = pow(max(0.0, sin(time * 3.0 + position.x * 7.0 + position.y * 5.0)), 6.0);
            star = step(0.4, twinkle);
            float dust = 1.6 + 2.8 * fract(position.x * 13.0); // diameter in CSS pixels
            gl_PointSize = scale * mix(dust, 4.0 + 12.0 * twinkle, star);
            fade = smoothstep(-0.9, 0.6, gl_Position.y / gl_Position.w);
          }`,
        // Glitter dust: tiny flakes that flash into four-point stars. The silver edge keeps white visible on white.
        fragmentShader: `
          varying float fade; varying float star;
          void main() {
            vec2 uv = (gl_PointCoord - 0.5) * 2.0;
            float pinched = sqrt(abs(uv.x)) + sqrt(abs(uv.y));
            float d = mix(length(uv), pinched * pinched, star);
            float white = 1.0 - smoothstep(0.45, 0.75, d);
            vec3 edge = mix(vec3(0.77, 0.79, 0.81), vec3(0.62, 0.65, 0.69), star);
            gl_FragColor = vec4(mix(edge, vec3(1.0), white), (1.0 - smoothstep(0.8, 1.0, d)) * fade);
          }`,
      });
      const points = new THREE.Points(geometry, material);
      const scene = new THREE.Scene().add(points);
      const camera = new THREE.PerspectiveCamera(60, 1, 0.1, 50);
      camera.position.z = 10;
      const resize = () => {
        renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
        renderer.setSize(innerWidth, innerHeight, false);
        camera.aspect = innerWidth / innerHeight;
        camera.updateProjectionMatrix();
        points.scale.x = Math.min(1, camera.aspect / 1.6); // a tall phone screen is narrow: keep the flakes on it
        material.uniforms.scale.value = Math.min(devicePixelRatio, 2);
      };
      resize();
      addEventListener("resize", resize);
      renderer.setAnimationLoop((ms) => {
        material.uniforms.time.value = ms / 1000;
        renderer.render(scene, camera);
      });
      stop = () => {
        removeEventListener("resize", resize);
        renderer.setAnimationLoop(null);
        geometry.dispose();
        material.dispose();
        renderer.dispose();
      };
    });
    return () => {
      gone = true;
      stop();
    };
  }, [on]);

  if (!on) return null;
  return <canvas ref={canvas} aria-hidden style={{ position: "fixed", inset: 0, width: "100%", height: "100%", pointerEvents: "none", zIndex: 40 }} />;
}
