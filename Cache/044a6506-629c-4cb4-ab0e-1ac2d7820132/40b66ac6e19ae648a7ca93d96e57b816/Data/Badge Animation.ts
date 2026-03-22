// BadgeEarnedAnimation.ts
// Badge "earned" animation — zooms from centre with full spin + burst rays.
// Lens Studio TypeScript — uses @component decorator pattern (no bare `script`).
//
// SCENE SETUP:
//   1. Attach this script to any SceneObject.
//   2. Wire badgeObject, raysObject, ringObject in the Inspector.
//   3. Enable playOnStart, or call  anim.api.play()  from another script.
//
// CALL FROM ANOTHER SCRIPT:
//   const anim = badgeSceneObject.getComponent("Component.ScriptComponent");
//   anim.api.play();
//   anim.api.reset();

@component
export class BadgeEarnedAnimation extends BaseScriptComponent {

    // ─── Inspector inputs ─────────────────────────────────────────────────
    @input badgeObject: SceneObject;   // your badge image SceneObject
    @input raysObject:  SceneObject;   // burst-ray sprite SceneObject
    @input ringObject:  SceneObject;   // ring/circle SceneObject

    @input('bool')  playOnStart:   boolean = true;
    @input('float') spinDegrees:   number  = 540;   // total rotation on zoom-in
    @input('float') badgeDuration: number  = 0.75;  // seconds for badge pop
    @input('float') rayDuration:   number  = 0.70;  // seconds for ray burst
    @input('float') ringDuration:  number  = 0.50;  // seconds for ring pulse

    // ─── Private state ────────────────────────────────────────────────────
    private handles: Array<{ cancel: () => void }> = [];

    // ─── Lifecycle ────────────────────────────────────────────────────────
    onAwake(): void {
        this.api.play  = this.play.bind(this);
        this.api.reset = this.resetAll.bind(this);

        this.resetAll();

        if (this.playOnStart) {
            this.delay(0.3, () => this.play());
        }
    }

    // ─── Easing ───────────────────────────────────────────────────────────

    private easeOut(t: number): number {
        return 1 - Math.pow(1 - t, 3);
    }

    // Spring: zooms past 1.0 then settles — the "game badge" feel
    private easeSpring(t: number): number {
        if (t >= 1) return 1;
        return 1 - Math.exp(-5.5 * t) * Math.cos(7 * Math.PI * t);
    }

    private lerp(a: number, b: number, t: number): number {
        return a + (b - a) * t;
    }

    private clamp01(v: number): number {
        return Math.max(0, Math.min(1, v));
    }

    // ─── Transform helpers ────────────────────────────────────────────────

    private setScale(obj: SceneObject, s: number): void {
        if (!obj) return;
        obj.getTransform().setLocalScale(new vec3(s, s, s));
    }

    private setRotateZ(obj: SceneObject, degrees: number): void {
        if (!obj) return;
        const rad = degrees * (Math.PI / 180);
        obj.getTransform().setLocalRotation(
            quat.fromEulerAngles(0, 0, rad)
        );
    }

    // Works on both Image (2D sprite) and RenderMeshVisual (3D mesh)
    private setOpacity(obj: SceneObject, alpha: number): void {
        if (!obj) return;
        const a = this.clamp01(alpha);

        const img = obj.getComponent("Component.Image") as Image;
        if (img && img.mainMaterial) {
            const c = img.mainMaterial.mainPass.baseColor;
            img.mainMaterial.mainPass.baseColor = new vec4(c.r, c.g, c.b, a);
            return;
        }

        const mesh = obj.getComponent("Component.RenderMeshVisual") as RenderMeshVisual;
        if (mesh && mesh.mainMaterial) {
            const c = mesh.mainMaterial.mainPass.baseColor;
            mesh.mainMaterial.mainPass.baseColor = new vec4(c.r, c.g, c.b, a);
        }
    }

    // ─── Animation runner ─────────────────────────────────────────────────
    // Drives onFrame(t) every frame for `duration` seconds via UpdateEvent.
    // Calls onDone() when finished. Returns { cancel() } handle.

    private animate(
        duration: number,
        onFrame: (t: number) => void,
        onDone?: () => void
    ): { cancel: () => void } {
        let elapsed = 0;
        let finished = false;

        const ev = this.createEvent("UpdateEvent");
        ev.bind((_e: UpdateEvent) => {
            if (finished) return;
            elapsed += getDeltaTime();
            let t = elapsed / duration;
            if (t >= 1) { t = 1; finished = true; }
            onFrame(t);
            if (finished) {
                ev.enabled = false;
                if (onDone) onDone();
            }
        });

        return { cancel: () => { finished = true; ev.enabled = false; } };
    }

    // One-shot delay using DelayedCallbackEvent
    private delay(seconds: number, cb: () => void): void {
        const ev = this.createEvent("DelayedCallbackEvent");
        ev.reset(seconds);
        ev.bind(cb);
    }

    // ─── Cancel all active animations ────────────────────────────────────

    private cancelAll(): void {
        for (const h of this.handles) h.cancel();
        this.handles = [];
    }

    // ─── Reset to fully hidden ────────────────────────────────────────────

    resetAll(): void {
        this.cancelAll();

        if (this.badgeObject) {
            this.setScale(this.badgeObject, 0);
            this.setRotateZ(this.badgeObject, -this.spinDegrees);
            this.setOpacity(this.badgeObject, 0);
        }
        if (this.raysObject) {
            this.setScale(this.raysObject, 0);
            this.setRotateZ(this.raysObject, 0);
            this.setOpacity(this.raysObject, 0);
        }
        if (this.ringObject) {
            this.setScale(this.ringObject, 0);
            this.setOpacity(this.ringObject, 0);
        }
    }

    // ─── Play ─────────────────────────────────────────────────────────────

    play(): void {
        this.resetAll();

        // Small delay so reset values propagate before animation starts
        this.delay(0.05, () => {

            // ── Phase 1: Badge zooms from scale(0) with spin ──────────────
            // spring easing → overshoots → settles at scale(1)
            // rotation eases from -spinDegrees → 0

            const h1 = this.animate(
                this.badgeDuration,
                (t) => {
                    const s    = Math.max(0, this.easeSpring(t));
                    const rot  = this.lerp(-this.spinDegrees, 0, this.easeOut(t));
                    const fade = this.clamp01(t * 6); // fast fade-in

                    this.setScale(this.badgeObject, s);
                    this.setRotateZ(this.badgeObject, rot);
                    this.setOpacity(this.badgeObject, fade);
                },
                () => {
                    // Snap exact so floating point doesn't leave tiny offset
                    this.setScale(this.badgeObject, 1);
                    this.setRotateZ(this.badgeObject, 0);
                    this.setOpacity(this.badgeObject, 1);

                    // ── Phase 2: Burst rays expand and drift ──────────────
                    const h2 = this.animate(
                        this.rayDuration,
                        (t) => {
                            const s     = this.easeOut(t) * 1.15;
                            const rot   = t * 22; // slow clockwise drift
                            const alpha = t < 0.3
                                ? t / 0.3
                                : this.lerp(1, 0.1, (t - 0.3) / 0.7);

                            this.setScale(this.raysObject, s);
                            this.setRotateZ(this.raysObject, rot);
                            this.setOpacity(this.raysObject, alpha);
                        },
                        () => {
                            this.setScale(this.raysObject, 0);
                            this.setOpacity(this.raysObject, 0);
                        }
                    );
                    this.handles.push(h2);

                    // ── Phase 3: Ring expands and fades like a shockwave ──
                    const h3 = this.animate(
                        this.ringDuration,
                        (t) => {
                            this.setScale(this.ringObject, this.easeOut(t) * 1.6);
                            this.setOpacity(this.ringObject, 1 - this.easeOut(t));
                        },
                        () => {
                            this.setScale(this.ringObject, 0);
                            this.setOpacity(this.ringObject, 0);
                        }
                    );
                    this.handles.push(h3);

                    // ── Phase 4: Micro-bounce on badge after landing ───────
                    // A single sine arc — barely perceptible, makes it feel alive
                    const h4 = this.animate(
                        0.35,
                        (t) => {
                            this.setScale(
                                this.badgeObject,
                                1 + Math.sin(t * Math.PI) * 0.07
                            );
                        },
                        () => { this.setScale(this.badgeObject, 1); }
                    );
                    this.handles.push(h4);
                }
            );

            this.handles.push(h1);
        });
    }
}