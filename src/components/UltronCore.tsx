"use client";

import React, { useEffect, useRef } from "react";

export type CoreMode = "idle" | "wake_armed" | "listening" | "thinking" | "speaking";

interface UltronCoreProps {
  mode: CoreMode;
  audioLevelRef: React.MutableRefObject<number>;
  subcaption?: string;
}

interface Shockwave {
  radius: number;
  alpha: number;
  speed: number;
}

const MODE_LABELS: Record<CoreMode, string> = {
  idle: "CORE STANDBY",
  wake_armed: 'WAKE ARMED — SAY "HEY ULTRON"',
  listening: "ACOUSTIC CAPTURE ACTIVE",
  thinking: "NEURAL MATRIX EXECUTING",
  speaking: "VOICE SYNTHESIS ONLINE",
};

const EQ_BAR_COUNT = 16;

export function UltronCore({ mode, audioLevelRef, subcaption }: UltronCoreProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const eqRefs = useRef<Array<HTMLSpanElement | null>>([]);
  const modeRef = useRef<CoreMode>(mode);

  useEffect(() => {
    modeRef.current = mode;
  }, [mode]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    let animationId = 0;
    let smoothedLevel = 0.08;
    let phase = 0;
    let lastWaveTime = 0;
    const shockwaves: Shockwave[] = [];

    const resize = () => {
      const rect = canvas.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = Math.max(200, Math.round(rect.width));
      const h = Math.max(200, Math.round(rect.height));
      if (canvas.width !== w * dpr || canvas.height !== h * dpr) {
        canvas.width = w * dpr;
        canvas.height = h * dpr;
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    resize();
    window.addEventListener("resize", resize);

    const draw = (now: number) => {
      const rect = canvas.getBoundingClientRect();
      const width = rect.width || 248;
      const height = rect.height || 248;
      const cx = width / 2;
      const cy = height / 2;
      const baseR = Math.min(width, height) * 0.22;

      const currentMode = modeRef.current;
      const rawAudio = Math.max(0, Math.min(1, audioLevelRef.current || 0));

      let targetEnergy = 0.08;
      let rotSpeed = 0.008;

      if (currentMode === "wake_armed") {
        targetEnergy = 0.16 + 0.05 * Math.sin(now * 0.0025);
        rotSpeed = 0.012;
      } else if (currentMode === "listening") {
        targetEnergy = 0.34 + 0.14 * Math.sin(now * 0.007) + rawAudio * 0.45;
        rotSpeed = 0.022;
      } else if (currentMode === "thinking") {
        targetEnergy = 0.44 + 0.18 * Math.sin(now * 0.011);
        rotSpeed = 0.048;
      } else if (currentMode === "speaking") {
        targetEnergy = 0.25 + rawAudio * 0.78;
        rotSpeed = 0.026 + rawAudio * 0.036;
      } else {
        targetEnergy = 0.09 + 0.04 * Math.sin(now * 0.002);
        rotSpeed = 0.007;
      }

      smoothedLevel += (targetEnergy - smoothedLevel) * 0.24;
      phase += rotSpeed;

      // Spawn acoustic shockwaves on speaking peaks or thinking pulses
      if (
        (currentMode === "speaking" && rawAudio > 0.24 && now - lastWaveTime > 180) ||
        (currentMode === "thinking" && now - lastWaveTime > 650)
      ) {
        lastWaveTime = now;
        shockwaves.push({
          radius: baseR * (1.05 + smoothedLevel * 0.35),
          alpha: currentMode === "speaking" ? 0.52 + rawAudio * 0.35 : 0.34,
          speed: currentMode === "speaking" ? 1.55 + rawAudio * 1.4 : 1.1,
        });
      }

      ctx.clearRect(0, 0, width, height);

      // 1. Deep Ambient Crimson Aura
      const auraRadius = baseR * (2.15 + smoothedLevel * 0.75);
      const aura = ctx.createRadialGradient(cx, cy, baseR * 0.25, cx, cy, auraRadius);
      aura.addColorStop(0, `rgba(255, 42, 60, ${0.42 + smoothedLevel * 0.45})`);
      aura.addColorStop(0.42, `rgba(185, 16, 36, ${0.2 + smoothedLevel * 0.22})`);
      aura.addColorStop(1, "rgba(18, 4, 6, 0)");
      ctx.fillStyle = aura;
      ctx.beginPath();
      ctx.arc(cx, cy, auraRadius, 0, Math.PI * 2);
      ctx.fill();

      // 2. Expanding Acoustic Shockwaves
      for (let i = shockwaves.length - 1; i >= 0; i--) {
        const sw = shockwaves[i];
        sw.radius += sw.speed;
        sw.alpha *= 0.945;
        if (sw.alpha < 0.02 || sw.radius > width * 0.49) {
          shockwaves.splice(i, 1);
          continue;
        }
        ctx.strokeStyle = `rgba(255, 76, 88, ${sw.alpha})`;
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.arc(cx, cy, sw.radius, 0, Math.PI * 2);
        ctx.stroke();
      }

      // 3. Outer Azimuth Tick Ring
      const outerR = Math.min(width, height) * 0.455;
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(phase * 0.25);
      for (let i = 0; i < 48; i++) {
        const ang = (i / 48) * Math.PI * 2;
        const isMajor = i % 6 === 0;
        const len = isMajor ? 8 : 4;
        const inner = outerR - len;
        ctx.strokeStyle = isMajor
          ? `rgba(255, 108, 118, ${0.45 + smoothedLevel * 0.4})`
          : `rgba(255, 64, 78, ${0.18 + smoothedLevel * 0.22})`;
        ctx.lineWidth = isMajor ? 1.6 : 1;
        ctx.beginPath();
        ctx.moveTo(Math.cos(ang) * inner, Math.sin(ang) * inner);
        ctx.lineTo(Math.cos(ang) * outerR, Math.sin(ang) * outerR);
        ctx.stroke();
      }
      ctx.restore();

      // 4. Counter-Rotating Containment Arcs
      const arcR1 = Math.min(width, height) * 0.39;
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(-phase * 0.85);
      ctx.strokeStyle = `rgba(255, 58, 72, ${0.45 + smoothedLevel * 0.48})`;
      ctx.lineWidth = 2.4;
      for (let k = 0; k < 3; k++) {
        const start = k * ((Math.PI * 2) / 3) + 0.22;
        const end = start + Math.PI * 0.42;
        ctx.beginPath();
        ctx.arc(0, 0, arcR1, start, end);
        ctx.stroke();
      }
      ctx.restore();

      const arcR2 = Math.min(width, height) * 0.325;
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(phase * 1.25);
      ctx.strokeStyle = `rgba(255, 128, 74, ${0.35 + smoothedLevel * 0.55})`;
      ctx.lineWidth = 1.8;
      for (let k = 0; k < 4; k++) {
        const start = k * (Math.PI / 2) + 0.14;
        const end = start + Math.PI * 0.28;
        ctx.beginPath();
        ctx.arc(0, 0, arcR2, start, end);
        ctx.stroke();
      }
      ctx.restore();

      // 5. Plasma Corona Filaments (React to Speech Amplitude)
      const filamentR = baseR * (1.2 + smoothedLevel * 0.42);
      ctx.save();
      ctx.translate(cx, cy);
      for (let ring = 0; ring < 2; ring++) {
        ctx.beginPath();
        const steps = 72;
        for (let s = 0; s <= steps; s++) {
          const theta = (s / steps) * Math.PI * 2;
          const wave =
            Math.sin(theta * (5 + ring * 3) + phase * (ring === 0 ? 3.2 : -2.6)) *
              (3 + smoothedLevel * 12) +
            Math.cos(theta * 9 - now * 0.006) * (smoothedLevel * 5);
          const r = filamentR + ring * 7 + wave;
          const x = Math.cos(theta) * r;
          const y = Math.sin(theta) * r;
          if (s === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.closePath();
        ctx.strokeStyle =
          ring === 0
            ? `rgba(255, 92, 98, ${0.52 + smoothedLevel * 0.44})`
            : `rgba(255, 148, 86, ${0.28 + smoothedLevel * 0.42})`;
        ctx.lineWidth = ring === 0 ? 1.8 : 1.1;
        ctx.stroke();
      }
      ctx.restore();

      // 6. Central Molten Crimson Nucleus
      const nucleusR = baseR * (0.76 + smoothedLevel * 0.34);
      const coreGrad = ctx.createRadialGradient(
        cx - nucleusR * 0.16,
        cy - nucleusR * 0.16,
        nucleusR * 0.08,
        cx,
        cy,
        nucleusR
      );
      coreGrad.addColorStop(0, `rgba(255, 224, 220, ${0.86 + smoothedLevel * 0.14})`);
      coreGrad.addColorStop(0.28, "rgba(255, 74, 78, 0.96)");
      coreGrad.addColorStop(0.68, "rgba(182, 12, 32, 0.92)");
      coreGrad.addColorStop(1, "rgba(92, 4, 16, 0.88)");

      ctx.save();
      ctx.shadowColor = `rgba(255, 36, 56, ${0.65 + smoothedLevel * 0.35})`;
      ctx.shadowBlur = 18 + smoothedLevel * 28;
      ctx.fillStyle = coreGrad;
      ctx.beginPath();
      ctx.arc(cx, cy, nucleusR, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      // Specular inner aperture ring
      ctx.strokeStyle = `rgba(255, 196, 190, ${0.32 + smoothedLevel * 0.45})`;
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      ctx.arc(cx, cy, nucleusR * 0.62, 0, Math.PI * 2);
      ctx.stroke();

      // 7. Update Equalizer Bars smoothly without React re-renders
      for (let b = 0; b < EQ_BAR_COUNT; b++) {
        const el = eqRefs.current[b];
        if (!el) continue;
        const centerDist = Math.abs(b - (EQ_BAR_COUNT - 1) / 2) / ((EQ_BAR_COUNT - 1) / 2);
        const envelope = 1 - centerDist * 0.55;
        const harmonic =
          0.45 +
          0.55 *
            Math.abs(
              Math.sin(now * 0.0085 + b * 0.65) * Math.cos(now * 0.004 - b * 0.35)
            );
        const barPct =
          currentMode === "idle"
            ? 0.16 + 0.08 * harmonic
            : Math.min(1, 0.18 + smoothedLevel * envelope * (0.65 + harmonic * 0.7));
        el.style.height = `${Math.round(3 + barPct * 16)}px`;
        el.style.opacity = `${0.35 + barPct * 0.65}`;
      }

      animationId = requestAnimationFrame(draw);
    };

    animationId = requestAnimationFrame(draw);

    return () => {
      cancelAnimationFrame(animationId);
      window.removeEventListener("resize", resize);
    };
  }, [audioLevelRef]);

  return (
    <div className="core-visual-container" data-mode={mode}>
      <div className="core-visual-wrap" style={{ margin: "0 auto" }}>
        <canvas
          id="ultron-core-canvas"
          ref={canvasRef}
          className="core-canvas"
          aria-label={`Ultron Core status: ${MODE_LABELS[mode]}`}
        />
      </div>

      <div className="core-mode-readout">
        <div className="core-mode-label" id="ultron-mode-label">
          {MODE_LABELS[mode]}
        </div>

        <div className="core-eq-bars" aria-hidden="true">
          {Array.from({ length: EQ_BAR_COUNT }).map((_, i) => (
            <span
              key={i}
              ref={(el) => {
                eqRefs.current[i] = el;
              }}
              className="core-eq-bar"
              style={{ height: "4px" }}
            />
          ))}
        </div>

        <div className="core-subcaption" id="ultron-subcaption">
          {subcaption || "Awaiting voice directive or tactical text input."}
        </div>
      </div>
    </div>
  );
}
