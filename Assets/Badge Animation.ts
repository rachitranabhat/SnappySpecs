// BadgeEarnedAnimation.ts
// Badge "earned" animation — zooms from centre with full spin + settle bounce.
// No rays. No ring. Just the badge.
//
// SCENE SETUP:
//   1. Attach this script to any SceneObject.
//   2. Wire badgeObject in the Inspector (your image/sprite SceneObject).
//   3. Enable playOnStart, or trigger via anim.api.play() from another script.
//
// CALL FROM ANOTHER SCRIPT:
//   const anim = badgeSceneObject.getComponent("Component.ScriptComponent");
//   anim.api.play();
//   anim.api.reset();

@component
export class BadgeEarnedAnimation extends BaseScriptComponent {

    // ─── Inspector inputs ─────────────────────────────────────────────────
    @input badgeObject: SceneObject;   // your badge image SceneObject

    @input('bool')  playOnStart:   boolean = true;
    @input('float') spinDegrees:   number  = 540;  // total rotation on zoom-in
    @input('float') badgeDuration: number  = 0.75; // seconds for the pop+spin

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

    // Spring: zooms past 1.0 then settles — classic game badge feel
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

    private setOpacity(obj: SceneObject, alpha: number): void {
        if (!obj) return;
        const a = this.clamp01(alpha);

        // Try Image component first (2D sprite)
        const img = obj.getComponent("Component.Image") as Image;
        if (img && img.mainMaterial) {
            const c = img.mainMaterial.mainPass.baseColor;
            img.mainMaterial.mainPass.baseColor = new vec4(c.r, c.g, c.b, a);
            return;
        }

        // Fall back to RenderMeshVisual (3D mesh)
        const mesh = obj.getComponent("Component.RenderMeshVisual") as RenderMeshVisual;
        if (mesh && mesh.mainMaterial) {
            const c = mesh.mainMaterial.mainPass.baseColor;
            mesh.mainMaterial.mainPass.baseColor = new vec4(c.r, c.g, c.b, a);
        }
    }

    // ─── Animation runner ─────────────────────────────────────────────────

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

    private delay(seconds: number, cb: () => void): void {
        const ev = this.createEvent("DelayedCallbackEvent");
        ev.reset(seconds);
        ev.bind(cb);
    }

    // ─── Cancel all active animations ─────────────────────────────────────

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
    }

    // ─── Play ─────────────────────────────────────────────────────────────

    play(): void {
        this.resetAll();

        this.delay(0.05, () => {

            // ── Phase 1: Badge zooms from scale(0) with spin ──────────────
            // Spring easing → overshoots past scale(1) → snaps back to settle
            const h1 = this.animate(
                this.badgeDuration,
                (t) => {
                    const s    = Math.max(0, this.easeSpring(t));
                    const rot  = this.lerp(-this.spinDegrees, 0, this.easeOut(t));
                    const fade = this.clamp01(t * 6); // fades in fast

                    this.setScale(this.badgeObject, s);
                    this.setRotateZ(this.badgeObject, rot);
                    this.setOpacity(this.badgeObject, fade);
                },
                () => {
                    // Snap to exact final values — no floating point drift
                    this.setScale(this.badgeObject, 1);
                    this.setRotateZ(this.badgeObject, 0);
                    this.setOpacity(this.badgeObject, 1);

                    // ── Phase 2: Micro-bounce after landing ───────────────
                    // Single sine arc — makes the landing feel alive
                    const h2 = this.animate(
                        0.35,
                        (t) => {
                            this.setScale(
                                this.badgeObject,
                                1 + Math.sin(t * Math.PI) * 0.07
                            );
                        },
                        () => {
                            this.setScale(this.badgeObject, 1);
                        }
                    );
                    this.handles.push(h2);
                }
            );

            this.handles.push(h1);
        });
    }
}