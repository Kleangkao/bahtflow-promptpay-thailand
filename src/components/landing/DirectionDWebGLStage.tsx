"use client";

import { useEffect, useRef } from "react";
import * as THREE from "three";

export function DirectionDWebGLStage() {
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const prefersReducedMotion =
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    let renderer: THREE.WebGLRenderer | null = null;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: true,
        alpha: true,
        powerPreference: "high-performance",
      });
    } catch {
      return;
    }

    const width = container.clientWidth || window.innerWidth;
    const height = container.clientHeight || 720;

    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(width, height);
    renderer.domElement.style.width = "100%";
    renderer.domElement.style.height = "100%";
    renderer.domElement.style.display = "block";
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(48, width / height, 0.1, 100);
    camera.position.set(0, 0, 7.5);

    // 1. Subtle 3D liquidity bridge torus knot (wireframe)
    const torusGeom = new THREE.TorusKnotGeometry(1.75, 0.42, 140, 24, 2, 3);
    const torusMat = new THREE.MeshBasicMaterial({
      color: 0xffdd00,
      wireframe: true,
      transparent: true,
      opacity: 0.11,
    });
    const torus = new THREE.Mesh(torusGeom, torusMat);
    torus.position.set(1.6, 0.1, -1.2);
    scene.add(torus);

    // 2. Outer orbital ring
    const ringGeom = new THREE.TorusGeometry(2.85, 0.015, 12, 120);
    const ringMat = new THREE.MeshBasicMaterial({
      color: 0xfaf9f2,
      transparent: true,
      opacity: 0.16,
    });
    const ring = new THREE.Mesh(ringGeom, ringMat);
    ring.position.set(1.6, 0.1, -1.2);
    ring.rotation.x = Math.PI * 0.38;
    scene.add(ring);

    // 3. Particle flowfield (crypto -> baht liquidity stream)
    const particleCount = 720;
    const positions = new Float32Array(particleCount * 3);
    const colors = new Float32Array(particleCount * 3);

    const cYellow = new THREE.Color(0xffdd00);
    const cCream = new THREE.Color(0xfaf9f2);
    const cEmerald = new THREE.Color(0x10b981);

    for (let i = 0; i < particleCount; i++) {
      const angle = (i / particleCount) * Math.PI * 8;
      const radius = 1.4 + ((i * 73) % 100) / 28;
      positions[i * 3] = Math.cos(angle) * radius + 0.8;
      positions[i * 3 + 1] = (Math.sin(angle * 1.5) * radius) * 0.55;
      positions[i * 3 + 2] = (((i * 37) % 100) / 100 - 0.5) * 4.5;

      const pick = i % 10;
      const col = pick < 5 ? cYellow : pick < 9 ? cCream : cEmerald;
      colors[i * 3] = col.r;
      colors[i * 3 + 1] = col.g;
      colors[i * 3 + 2] = col.b;
    }

    const pGeom = new THREE.BufferGeometry();
    pGeom.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    pGeom.setAttribute("color", new THREE.BufferAttribute(colors, 3));

    const pMat = new THREE.PointsMaterial({
      size: 0.045,
      vertexColors: true,
      transparent: true,
      opacity: 0.85,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const points = new THREE.Points(pGeom, pMat);
    scene.add(points);

    let pointerX = 0;
    let pointerY = 0;
    let targetX = 0;
    let targetY = 0;

    const onPointerMove = (e: PointerEvent) => {
      const rect = container.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      targetX = ((e.clientX - rect.left) / rect.width - 0.5) * 2;
      targetY = ((e.clientY - rect.top) / rect.height - 0.5) * -2;
    };

    window.addEventListener("pointermove", onPointerMove, { passive: true });

    const onResize = () => {
      if (!container || !renderer) return;
      const w = container.clientWidth || window.innerWidth;
      const h = container.clientHeight || 720;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    };
    window.addEventListener("resize", onResize);

    let rafId = 0;
    const clock = new THREE.Clock();

    const renderFrame = () => {
      const t = clock.getElapsedTime();
      pointerX += (targetX - pointerX) * 0.05;
      pointerY += (targetY - pointerY) * 0.05;

      if (!prefersReducedMotion) {
        torus.rotation.x = t * 0.14 + pointerY * 0.25;
        torus.rotation.y = t * 0.2 + pointerX * 0.35;
        ring.rotation.z = t * 0.1;
        ring.rotation.y = pointerX * 0.22;
        points.rotation.y = t * 0.055 + pointerX * 0.18;
        points.rotation.x = pointerY * 0.12;
      }

      camera.position.x = pointerX * 0.35;
      camera.position.y = pointerY * 0.25;
      camera.lookAt(0.4, 0, 0);

      renderer?.render(scene, camera);
      if (!prefersReducedMotion) {
        rafId = window.requestAnimationFrame(renderFrame);
      }
    };

    renderFrame();

    return () => {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("resize", onResize);
      torusGeom.dispose();
      torusMat.dispose();
      ringGeom.dispose();
      ringMat.dispose();
      pGeom.dispose();
      pMat.dispose();
      if (renderer) {
        renderer.dispose();
        renderer.domElement.remove();
      }
    };
  }, []);

  return (
    <div
      ref={containerRef}
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 overflow-hidden"
    />
  );
}
