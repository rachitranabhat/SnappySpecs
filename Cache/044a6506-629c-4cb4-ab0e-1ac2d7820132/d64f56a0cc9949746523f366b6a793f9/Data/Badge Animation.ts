// BadgeEarnedAnimation.ts
// Zooms a badge/image out from centre with a full spin + burst rays.
// Mimics the "badge earned" feel from mobile games.
//
// HOW TO USE:
//   1. Attach this script to any SceneObject.
//   2. Wire up the inputs in the Inspector.
//   3. Call  script.api.play()  from another script to trigger the animation.
//   4. Optionally enable  playOnStart  to fire immediately when the Lens opens.
//
// SCENE HIERARCHY (recommended):
//   BadgeRoot  (SceneObject — wire as `badgeObject`)
//   ├── BadgeImage  (Image component — wire as `badgeImage`)
//   ├── RaysRoot   (SceneObject — wire as `raysObject`)
//   │   └── … your ray sprites or a single ray sprite that you duplicate
//   └── RingPulse  (SceneObject — wire as `ringObject`)

// ─── Inspector inputs ─────────────────────────────────────────────────────────
//@input SceneObject badgeObject          // root that contains badge + rays
//@input Component.Image badgeImage       // the badge image component
//@input SceneObject raysObject           // burst-ray sprite SceneObject
//@input SceneObject ringObject           // ring-pulse SceneObject
//@input bool       playOnStart  = true
//@input float      spinDegrees  = 540    // total degrees the badge rotates in
//@input float      duration     = 0.75   // seconds for the main badge pop
//@input float      rayDuration  = 0.65   // seconds for rays to expand
//@input float      ringDuration = 0.50   // seconds for ring pulse to fade

// ─── Easing functions ─────────────────────────────────────────────────────────

/** Classic ease-out cubic. */
function easeOut(t: number): number {
    return 1 - Math.pow(1 - t, 3);
}

/**
 * Spring easing — overshoots then settles naturally.
 * decay  controls how fast oscillations die (higher = tighter).
 * freq   controls oscillation speed (higher = more wobble).
 */
function easeSpring(t: number, decay: number = 6, freq: number = 8): number {
    return 1 - Math.exp(-decay * t) * Math.cos(freq * Math.PI * t);
}

/** Linear interpolate between a and b. */
function lerp(a: number, b: number, t: number): number {
    return a + (b - a) * t;
}

// ─── Animation runner ─────────────────────────────────────────────────────────

interface AnimHandle {
    cancel: () => void;
}

/**
 * Runs a frame callback every update for `durationSec` seconds.
 * `onFrame(t)` receives a normalized time value in [0, 1].
 * Returns a handle with a cancel() method.
 */
function runAnimation(
    durationSec: number,
    onFrame: (t: number) => void,
    onComplete?: () => void
): AnimHandle {
    let elapsed = 0;
    let cancelled = false;

    const updateEvent = script.createEvent("UpdateEvent");
    updateEvent.bind((eventData: UpdateEvent) => {
        if (cancelled) return;

        elapsed += getDeltaTime();
        const t = Math.min(elapsed / durationSec, 1);
        onFrame(t);

        if (t >= 1) {
            updateEvent.enabled = false;
            if (onComplete) onComplete();
        }
    });

    return {
        cancel: () => {
            cancelled = true;
            updateEvent.enabled = false;
        }
    };
}

// ─── State ────────────────────────────────────────────────────────────────────

let activeHandles: AnimHandle[] = [];

function cancelAll(): void {
    for (const h of activeHandles) h.cancel();
    activeHandles = [];
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

function setScale(obj: SceneObject, s: number): void {
    if (!obj) return;
    obj.getTransform().setLocalScale(new vec3(s, s, s));
}

function setRotZ(obj: SceneObject, deg: number): void {
    if (!obj) return;
    const rad = (deg * Math.PI) / 180;
    obj.getTransform().setLocalRotation(quat.fromEulerAngles(0, 0, rad));
}

function setOpacity(img: Component.Image, alpha: number): void {
    if (!img) return;
    const mat = img.mainMaterial;
    if (mat) {
        mat.mainPass.baseColor = new vec4(1, 1, 1, Math.max(0, Math.min(1, alpha)));
    }
}

// ─── Reset to hidden state ────────────────────────────────────────────────────

function resetAll(): void {
    cancelAll();

    if (script.badgeObject) {
        setScale(script.badgeObject, 0);
        setRotZ(script.badgeObject, -script.spinDegrees);
        setOpacity(script.badgeImage, 0);
    }
    if (script.raysObject) {
        setScale(script.raysObject, 0);
        setRotZ(script.raysObject, 0);
        script.raysObject.enabled = false;
    }
    if (script.ringObject) {
        setScale(script.ringObject, 0);
        script.ringObject.enabled = false;
    }
}

// ─── Main animation sequence ──────────────────────────────────────────────────

function play(): void {
    resetAll();

    // Small one-frame delay so reset values are applied before animating.
    const startDelay = script.createEvent("DelayedCallbackEvent");
    startDelay.reset(0.05);
    startDelay.bind(() => {

        // ── Phase 1: Badge zooms in from scale(0) with a full spin ──────────
        // Uses spring easing so it naturally overshoots and settles.

        const startRotation = -script.spinDegrees; // negative = counter-clockwise start

        const badgeHandle = runAnimation(
            script.duration,
            (t) => {
                const scaledT = easeSpring(t, 5.5, 7);
                const s = Math.max(0, scaledT); // no negative scale

                const rot = lerp(startRotation, 0, easeOut(t));

                setScale(script.badgeObject, s);
                setRotZ(script.badgeObject, rot);
                setOpacity(script.badgeImage, Math.min(t * 5, 1)); // fade in fast
            },
            () => {
                // Ensure final state is exact
                setScale(script.badgeObject, 1);
                setRotZ(script.badgeObject, 0);
                setOpacity(script.badgeImage, 1);

                // ── Phase 2: Rays burst out once badge lands ─────────────────
                if (script.raysObject) {
                    script.raysObject.enabled = true;

                    const rayHandle = runAnimation(
                        script.rayDuration,
                        (t) => {
                            const s = easeOut(t) * 1.1;       // slight overshoot
                            const rot = t * 20;                 // slow clockwise drift

                            setScale(script.raysObject, s);
                            setRotZ(script.raysObject, rot);

                            // Rays appear quickly, then slowly fade out at the end
                            const alpha = t < 0.3
                                ? t / 0.3
                                : 1 - ((t - 0.3) / 0.7) * 0.6;
                            // Note: set opacity on raysObject's image component if you have one
                            // Otherwise animate its child images individually
                        },
                        () => {
                            if (script.raysObject) script.raysObject.enabled = false;
                        }
                    );
                    activeHandles.push(rayHandle);
                }

                // ── Phase 3: Ring pulse expands and fades ────────────────────
                if (script.ringObject) {
                    script.ringObject.enabled = true;

                    const ringHandle = runAnimation(
                        script.ringDuration,
                        (t) => {
                            const s = easeOut(t) * 1.4;    // expand past badge edge
                            setScale(script.ringObject, s);
                            // Ring fades out as it expands
                            // Set opacity on ring's image component if wired
                        },
                        () => {
                            if (script.ringObject) script.ringObject.enabled = false;
                        }
                    );
                    activeHandles.push(ringHandle);
                }

                // ── Phase 4: Subtle settle bounce on the badge ───────────────
                // A tiny secondary scale pulse to make it feel alive after landing.
                const bounceHandle = runAnimation(0.30, (t) => {
                    const bounce = 1 + Math.sin(t * Math.PI) * 0.06; // +6% mid pulse
                    setScale(script.badgeObject, bounce);
                });
                activeHandles.push(bounceHandle);
            }
        );

        activeHandles.push(badgeHandle);
    });
}

// ─── Public API ───────────────────────────────────────────────────────────────
// Call  script.api.play()  from any other script to trigger the animation.

script.api.play = play;
script.api.reset = resetAll;

// ─── Auto-play on start ───────────────────────────────────────────────────────

script.createEvent("OnStartEvent").bind(() => {
    resetAll();

    if (script.playOnStart) {
        // Short delay so the scene fully initializes before the animation fires.
        const initDelay = script.createEvent("DelayedCallbackEvent");
        initDelay.reset(0.3);
        initDelay.bind(() => play());
    }
});